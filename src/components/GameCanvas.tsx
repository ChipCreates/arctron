import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { World, STATE, stateName, type GameStateName } from '../engine/wasm';
import { render } from '../engine/render';
import type { InputManager } from '../platform/input';
import { drainEvents, containsHitEvent } from '../platform/audio';
import { haptics } from '../platform';
import { recordEvents, recordTick, resetLevelTrackers, type AchievementId } from '../platform/achievements';
import { jogWheelDebug } from './chrome/jogWheelDebug'; // TEMPORARY, see that file

// difficulty matches Rust's difficulty_from_code (0=Casual, 1=Classic, 2=Insane).
// seed: 0 = "no override" (reseed live from the running rng, the original
// retry behavior); any value > 0 pins the run deterministically (daily challenge).
export interface StartOptions {
  difficulty: 0 | 1 | 2;
  seed: number;
}

export interface GameCanvasHandle {
  requestStart: (opts: StartOptions) => void;
  togglePause: () => void;
  quitToMenu: () => void;
}

export interface HudSnapshot {
  score: number;
  level: number;
  zaps: number;
  lives: number;
  killsThisLevel: number;
  killsNeeded: number;
  comboKills: number;
  comboMultiplier: number;
  doubleFireT: number;
  wardensKilledThisRun: number;
  powerUpsCollectedThisRun: number;
  energy: number;
  shieldCharges: number;
}

interface GameCanvasProps {
  onHud: (hud: HudSnapshot) => void;
  onGameState: (state: GameStateName) => void;
  onPauseChange: (paused: boolean) => void;
  inputManager: InputManager;
  startOptions: StartOptions;
  onAchievementUnlock: (ids: AchievementId[]) => void;
  isTouch: boolean;
}

// Baked-in fixed simulation step, mirroring engine/src/game.rs's FIXED_DT.
const FIXED_DT = 1 / 60;
// Caps how many catch-up ticks run in one real frame, so a backgrounded
// tab/slow frame can't spiral into simulating minutes of game time at once.
const MAX_STEPS_PER_FRAME = 5;
// Hit-stop (Phase 5, new): real-time freeze on an enemy kill. Shorter than
// engine/src/game.rs's HIT_FLASH_DUR (0.08s) on purpose — the flash stays
// fully visible through the whole freeze, then fades over a few more real
// frames once ticking resumes, instead of fading mid-freeze.
const HIT_STOP_MS = 40;

interface Viewport {
  w: number;
  h: number;
  isTouch: boolean;
}

const GameCanvas = forwardRef<GameCanvasHandle, GameCanvasProps>(function GameCanvas(
  { onHud, onGameState, onPauseChange, inputManager, startOptions, onAchievementUnlock, isTouch },
  ref,
) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const debugRef = useRef<HTMLPreElement | null>(null); // TEMPORARY, see loop()
  const worldRef = useRef<World | null>(null);
  const viewportRef = useRef<Viewport>({ w: 0, h: 0, isTouch: false });
  // Owned by the effect below (it needs to reset the accumulator/last-frame
  // vars on resume); the imperative handle just reads/calls through these.
  const pausedRef = useRef(false);
  const setPausedRef = useRef<(next: boolean) => void>(() => {});
  // Read by the fire/start-key path (onActivate, below) which is a closure
  // set up once per effect mount and so can't receive fresh args per
  // keystroke — the current start selection reaches it via this ref instead.
  const startOptionsRef = useRef(startOptions);
  startOptionsRef.current = startOptions;

  useImperativeHandle(ref, () => ({
    requestStart(opts: StartOptions) {
      const { w, h, isTouch } = viewportRef.current;
      worldRef.current?.start_game(w, h, isTouch, opts.difficulty, opts.seed);
    },
    togglePause() {
      setPausedRef.current(!pausedRef.current);
    },
    quitToMenu() {
      const { w, h, isTouch } = viewportRef.current;
      worldRef.current?.quit_to_menu(w, h, isTouch);
      // quit_to_menu() drops the world back to STATE.START synchronously;
      // unpause too, so a paused-then-quit run doesn't leave the start
      // screen's music/stars frozen behind the (now-hidden) pause overlay.
      setPausedRef.current(false);
    },
  }));

  useEffect(() => {
    const board = boardRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!board || !canvas || !ctx) return;

    // DPR-aware resize, ported from vortex.html's resize() — measures the
    // #board grid cell (App.css), not the window, so the game board sizes to
    // whatever space the surrounding chrome (header/side panels) leaves it.
    function resize() {
      const rect = board!.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = rect.width, h = rect.height;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      canvas!.style.width = w + 'px';
      canvas!.style.height = h + 'px';
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      viewportRef.current = { w, h, isTouch };
    }
    resize();
    // Catches any change in #board's own box (chrome panels resizing,
    // orientation changes, window resizes) — a superset of a bare window
    // resize listener.
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(board);
    // Mobile browsers sometimes report a stale layout mid-rotation; redundant
    // with the observer above but cheap insurance.
    const onOrientationChange = () => setTimeout(resize, 150);
    window.addEventListener('orientationchange', onOrientationChange);

    // Activation (fire-or-start on Space/Control/Enter, per vortex.html's
    // handleFireOrStart) is the one bit of input handling that needs access
    // to the World/viewport, so it stays here rather than in InputManager.
    function onActivate() {
      const world = worldRef.current;
      const s = world ? stateName(world.state()) : null;
      if (world && (s === STATE.START || s === STATE.OVER)) {
        const { w, h, isTouch: touch } = viewportRef.current;
        const opts = startOptionsRef.current;
        world.start_game(w, h, touch, opts.difficulty, opts.seed);
      }
    }
    // Pause (Phase 5, new — not in the original). Gated to only take effect
    // while actually playing, and resuming discards accumulator/last-frame
    // state so no catch-up burst of ticks happens for time spent paused.
    function setPaused(next: boolean) {
      if (next === pausedRef.current) return;
      if (next) {
        const w = worldRef.current;
        if (!w || stateName(w.state()) !== STATE.PLAY) return;
      } else {
        accumulator = 0;
        last = performance.now();
      }
      pausedRef.current = next;
      onPauseChange(next);
    }
    setPausedRef.current = setPaused;
    function onVisibilityChange() {
      if (document.hidden) setPaused(true);
    }
    function onBlur() {
      setPaused(true);
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);

    const detachInput = inputManager.attach(onActivate, () => setPaused(!pausedRef.current));

    // Boot into the idle start-screen state — a star field with no tube yet,
    // matching the prototype's `game = newGame(); initStars(game);` before
    // any input has happened.
    const world = new World(Date.now());
    world.init_stars(viewportRef.current.w, viewportRef.current.h, isTouch);
    worldRef.current = world;
    let lastState: GameStateName = stateName(world.state());
    onGameState(lastState);

    let raf = 0;
    let last = performance.now();
    let accumulator = 0;
    let hudAccum = 0;
    let hitStopUntil = 0;
    let lastDebugLog = 0; // TEMPORARY, see loop()'s debug block

    function loop(now: number) {
      const frameDt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const w = worldRef.current;
      if (w) {
        const { w: vw, h: vh, isTouch: touch } = viewportRef.current;

        const { dir, fLaneDelta, firing, zapQueued, padActive } = inputManager.sample();
        w.set_input(dir, fLaneDelta, firing, zapQueued, padActive);

        // Manual pause and hit-stop both work the same way: skip
        // accumulating real time and skip ticking, so simulation time
        // simply doesn't pass while frozen — no catch-up burst either way.
        if (!pausedRef.current && now >= hitStopUntil) {
          // Fixed-timestep accumulator: step the simulation in fixed 1/60s
          // chunks regardless of display refresh rate (AGENTS.md).
          accumulator += frameDt;
          let steps = 0;
          while (accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
            w.tick(vw, vh, touch);
            accumulator -= FIXED_DT;
            steps++;
          }
          if (steps === MAX_STEPS_PER_FRAME) accumulator = 0;

          // Drained once per real frame (not per tick) — a single frame can
          // run several fixed ticks, and events from all of them queue up
          // together in World until this call clears them.
          const events = w.take_events();
          if (events.length > 0) {
            drainEvents(events, haptics);
            if (containsHitEvent(events)) hitStopUntil = now + HIT_STOP_MS;
            onAchievementUnlock(recordEvents(events));
          }
        }

        render(w, ctx!, { w: vw, h: vh });

        // TEMPORARY diagnostic overlay for the jog-wheel responsiveness
        // investigation — remove once resolved. Written imperatively
        // (never useState) since it updates every real frame.
        if (debugRef.current) {
          debugRef.current.textContent =
            `dir:${dir} padActive:${padActive}\n` +
            `fLaneDelta:${fLaneDelta.toFixed(3)}\n` +
            `f_lane:${w.player_f_lane().toFixed(3)} lane:${w.player_lane()}\n` +
            `grace:${w.input_grace().toFixed(3)}\n` +
            `wheel active:${jogWheelDebug.active} touchEv:${jogWheelDebug.touchEvents} mouseEv:${jogWheelDebug.mouseEvents}\n` +
            `wheel lastDx:${jogWheelDebug.lastDx.toFixed(1)} totalDx:${jogWheelDebug.totalDx.toFixed(1)}`;
        }
        // TEMPORARY: mirror the same numbers to console (visible via `adb
        // logcat`) so this can be read off-device, throttled to ~10Hz and
        // only while the wheel is actually being dragged to avoid flooding.
        if (jogWheelDebug.active && now - lastDebugLog > 100) {
          lastDebugLog = now;
          // eslint-disable-next-line no-console
          console.log(
            `[JOGDEBUG] dir=${dir} padActive=${padActive} fLaneDelta=${fLaneDelta.toFixed(3)} ` +
              `f_lane=${w.player_f_lane().toFixed(3)} lane=${w.player_lane()} grace=${w.input_grace().toFixed(3)} ` +
              `touchEv=${jogWheelDebug.touchEvents} mouseEv=${jogWheelDebug.mouseEvents} ` +
              `lastDx=${jogWheelDebug.lastDx.toFixed(1)} totalDx=${jogWheelDebug.totalDx.toFixed(1)}`,
          );
        }

        const currentState = stateName(w.state());
        const stateChanged = currentState !== lastState;
        if (stateChanged) {
          lastState = currentState;
          onGameState(currentState);
          // Covers both a fresh run (Start/Over -> Play) and every
          // subsequent level (Trans -> Play) — the latter is a harmless
          // no-op re-reset since Level events already reset these trackers.
          if (currentState === STATE.PLAY) resetLevelTrackers();
        }

        hudAccum += frameDt;
        // also push immediately (bypassing the throttle) on a state change,
        // so e.g. the game-over overlay never shows a stale pre-death score
        if (stateChanged || hudAccum >= 0.1) {
          hudAccum = 0;
          const comboMultiplier = w.combo_multiplier();
          onHud({
            score: w.score(),
            level: w.level(),
            zaps: w.zaps(),
            lives: w.lives(),
            killsThisLevel: w.kills_this_level(),
            killsNeeded: w.kills_needed(),
            comboKills: w.combo_kills(),
            comboMultiplier,
            doubleFireT: w.double_fire_t(),
            wardensKilledThisRun: w.wardens_killed_this_run(),
            powerUpsCollectedThisRun: w.power_ups_collected_this_run(),
            energy: w.energy(),
            shieldCharges: w.shield_charges(),
          });
          onAchievementUnlock(recordTick(comboMultiplier));
        }
      }
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener('orientationchange', onOrientationChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      detachInput();
      worldRef.current?.free();
      worldRef.current = null;
    };
  }, [onHud, onGameState, onPauseChange, inputManager, onAchievementUnlock, isTouch]);

  return (
    <div id="board" ref={boardRef}>
      <canvas ref={canvasRef} id="c" />
      {/* TEMPORARY diagnostic overlay, see loop() above — remove together. */}
      <pre
        ref={debugRef}
        style={{
          position: 'fixed',
          top: 4,
          left: 4,
          zIndex: 999,
          margin: 0,
          padding: '4px 6px',
          background: 'rgba(0,0,0,0.75)',
          color: '#0f0',
          fontSize: 10,
          lineHeight: 1.3,
          pointerEvents: 'none',
          whiteSpace: 'pre',
        }}
      />
    </div>
  );
});

export default GameCanvas;

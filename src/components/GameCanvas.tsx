import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { World, STATE, stateName, type GameStateName } from '../engine/wasm';
import { render } from '../engine/render';
import { isTouchDevice, type InputManager } from '../platform/input';
import { drainEvents } from '../platform/audio';
import { haptics } from '../platform';

export interface GameCanvasHandle {
  requestStart: () => void;
}

export interface HudSnapshot {
  score: number;
  level: number;
  zaps: number;
  lives: number;
}

interface GameCanvasProps {
  onHud: (hud: HudSnapshot) => void;
  onGameState: (state: GameStateName) => void;
  inputManager: InputManager;
}

// Baked-in fixed simulation step, mirroring engine/src/game.rs's FIXED_DT.
const FIXED_DT = 1 / 60;
// Caps how many catch-up ticks run in one real frame, so a backgrounded
// tab/slow frame can't spiral into simulating minutes of game time at once.
const MAX_STEPS_PER_FRAME = 5;

interface Viewport {
  w: number;
  h: number;
  isTouch: boolean;
}

const GameCanvas = forwardRef<GameCanvasHandle, GameCanvasProps>(function GameCanvas(
  { onHud, onGameState, inputManager },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<World | null>(null);
  const viewportRef = useRef<Viewport>({ w: 0, h: 0, isTouch: false });

  useImperativeHandle(ref, () => ({
    requestStart() {
      const { w, h, isTouch } = viewportRef.current;
      worldRef.current?.start_game(w, h, isTouch);
    },
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const isTouch = isTouchDevice();

    // DPR-aware resize, ported from vortex.html's resize().
    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth, h = window.innerHeight;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      canvas!.style.width = w + 'px';
      canvas!.style.height = h + 'px';
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      viewportRef.current = { w, h, isTouch };
    }
    resize();
    window.addEventListener('resize', resize);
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
        world.start_game(w, h, touch);
      }
    }
    const detachInput = inputManager.attach(onActivate);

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

    function loop(now: number) {
      const frameDt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const w = worldRef.current;
      if (w) {
        const { w: vw, h: vh, isTouch: touch } = viewportRef.current;

        const { dir, fLaneDelta, firing, zapQueued } = inputManager.sample();
        w.set_input(dir, fLaneDelta, firing, zapQueued);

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
        if (events.length > 0) drainEvents(events, haptics);

        render(w, ctx!, { w: vw, h: vh });

        const currentState = stateName(w.state());
        const stateChanged = currentState !== lastState;
        if (stateChanged) {
          lastState = currentState;
          onGameState(currentState);
        }

        hudAccum += frameDt;
        // also push immediately (bypassing the throttle) on a state change,
        // so e.g. the game-over overlay never shows a stale pre-death score
        if (stateChanged || hudAccum >= 0.1) {
          hudAccum = 0;
          onHud({ score: w.score(), level: w.level(), zaps: w.zaps(), lives: w.lives() });
        }
      }
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', onOrientationChange);
      detachInput();
      worldRef.current?.free();
      worldRef.current = null;
    };
  }, [onHud, onGameState, inputManager]);

  return <canvas ref={canvasRef} id="c" />;
});

export default GameCanvas;

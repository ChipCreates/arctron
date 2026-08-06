import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { World, STATE, stateName, type GameStateName } from '../engine/wasm';
import { render } from '../engine/render';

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
}

// Keys that both move/act in-game and would otherwise scroll the page.
const PREVENT_DEFAULT_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ']);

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
  { onHud, onGameState },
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

    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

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

    // Temporary inline keyboard-only input for this phase's render/engine
    // verification. Phase 3 replaces this with the full input abstraction
    // (keyboard + swipe + mouse + gamepad feeding one merged per-frame
    // snapshot) — see PLAN.md.
    const keys: Record<string, boolean> = {};
    let zapQueued = false;

    function onKeyDown(e: KeyboardEvent) {
      if (PREVENT_DEFAULT_KEYS.has(e.key)) e.preventDefault();
      keys[e.key] = true;
      if (e.key === 'Shift') zapQueued = true;
      if (e.key === ' ' || e.key === 'Control' || e.key === 'Enter') {
        const world = worldRef.current;
        const s = world ? stateName(world.state()) : null;
        if (world && (s === STATE.START || s === STATE.OVER)) {
          const { w, h, isTouch: touch } = viewportRef.current;
          world.start_game(w, h, touch);
        }
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      keys[e.key] = false;
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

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

        const left = keys['ArrowLeft'] || keys['a'] || keys['A'];
        const right = keys['ArrowRight'] || keys['d'] || keys['D'];
        const dir = left && right ? 0 : left ? -1 : right ? 1 : 0;
        w.set_input(dir, !!keys[' '], zapQueued);
        zapQueued = false; // consumed once per real frame, same as the prototype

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
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      worldRef.current?.free();
      worldRef.current = null;
    };
  }, [onHud, onGameState]);

  return <canvas ref={canvasRef} id="c" />;
});

export default GameCanvas;

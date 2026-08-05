import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { newGame, initStars, STATE, type GameState, type GameStateName } from '../engine/entities';
import { startGame, update, type EngineInput } from '../engine/game';
import { render } from '../engine/render';
import type { Viewport } from '../engine/tube';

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

const GameCanvas = forwardRef<GameCanvasHandle, GameCanvasProps>(function GameCanvas(
  { onHud, onGameState },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const viewportRef = useRef<Viewport>({ w: 0, h: 0, isTouch: false });

  useImperativeHandle(ref, () => ({
    requestStart() {
      gameRef.current = startGame(viewportRef.current);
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
        const g = gameRef.current;
        if (g && (g.state === STATE.START || g.state === STATE.OVER)) {
          gameRef.current = startGame(viewportRef.current);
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
    const initial = newGame();
    initStars(initial, viewportRef.current);
    gameRef.current = initial;
    let lastState: GameStateName = initial.state;
    onGameState(initial.state);

    let raf = 0;
    let last = performance.now();
    let hudAccum = 0;

    function loop(now: number) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const game = gameRef.current;
      if (game) {
        const left = keys['ArrowLeft'] || keys['a'] || keys['A'];
        const right = keys['ArrowRight'] || keys['d'] || keys['D'];
        const dir: -1 | 0 | 1 = left && right ? 0 : left ? -1 : right ? 1 : 0;
        const input: EngineInput = { dir, firing: !!keys[' '], zapQueued };
        zapQueued = false; // consumed once per frame, same as the prototype

        update(game, dt, input, viewportRef.current);
        render(ctx!, game, viewportRef.current);

        const stateChanged = game.state !== lastState;
        if (stateChanged) {
          lastState = game.state;
          onGameState(game.state);
        }

        hudAccum += dt;
        // also push immediately (bypassing the throttle) on a state change,
        // so e.g. the game-over overlay never shows a stale pre-death score
        if (stateChanged || hudAccum >= 0.1) {
          hudAccum = 0;
          onHud({ score: game.score, level: game.level, zaps: game.zaps, lives: game.lives });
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
    };
  }, [onHud, onGameState]);

  return <canvas ref={canvasRef} id="c" />;
});

export default GameCanvas;

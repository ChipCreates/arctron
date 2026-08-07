// Merged input abstraction for Phase 3. Keyboard, swipe/mouse (via
// TouchControls), and gamepad all feed one InputManager instance; GameCanvas
// samples it once per real frame and passes the result into
// `world.set_input(...)`. The engine (Rust/WASM) never reads input globals
// itself — see AGENTS.md.
import { ensureAudio } from './audio';

export interface InputSnapshot {
  dir: -1 | 0 | 1;
  fLaneDelta: number;
  firing: boolean;
  zapQueued: boolean;
  padActive: boolean;
}

// Keys that both move/act in-game and would otherwise scroll the page.
const PREVENT_DEFAULT_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ']);

// Keys that fire/start (vortex.html:539,541: ' '/Control fire-or-start, Enter start-only).
const ACTIVATE_KEYS = new Set([' ', 'Control', 'Enter']);

// Pause toggle (new — not in the original, Phase 5 Step 5.3).
const PAUSE_KEYS = new Set(['Escape', 'p', 'P']);

// vortex.html:572 — lower = faster rotation per pixel of swipe. Unchanged.
const PX_PER_LANE = 22;

// vortex.html:338
export function isTouchDevice(): boolean {
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

const GAMEPAD_DEADZONE = 0.25;

export class InputManager {
  private keys: Record<string, boolean> = {};
  private keyZapQueued = false;
  private padFLaneDelta = 0;
  private padActive = false;
  private touchFiring = false;
  private touchZapQueued = false;
  private gamepadZapHeld = false; // previous-poll state, for edge detection

  /** Attaches window keyboard listeners; returns a cleanup function. */
  attach(onActivate: () => void, onPauseToggle: () => void): () => void {
    const onKeyDown = (e: KeyboardEvent) => {
      ensureAudio();
      if (PREVENT_DEFAULT_KEYS.has(e.key)) e.preventDefault();
      this.keys[e.key] = true;
      if (e.key === 'Shift') this.keyZapQueued = true;
      if (ACTIVATE_KEYS.has(e.key)) onActivate();
      if (PAUSE_KEYS.has(e.key) && !e.repeat) onPauseToggle();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.keys[e.key] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }

  /** Fed by TouchControls' swipe pad / mouse-drag fallback (raw drag pixels). */
  addPadDeltaPixels(dxPixels: number): void {
    this.padFLaneDelta += dxPixels / PX_PER_LANE;
  }

  /**
   * Fed by the jog-wheel's drag start/end (held for the whole gesture, not
   * just ticks with a fresh delta) — the engine's snap-to-lane ease needs
   * this to know the pad is still actively being dragged even on ticks
   * that didn't produce a delta (a slow drag, or a pause mid-gesture),
   * see engine/src/game.rs's INPUT_GRACE_S.
   */
  setPadHeld(v: boolean): void {
    this.padActive = v;
  }

  /** Fed by TouchControls' on-screen fire button hold state. */
  setTouchFiring(v: boolean): void {
    this.touchFiring = v;
  }

  /** Fed by TouchControls' on-screen zap button press. */
  queueTouchZap(): void {
    this.touchZapQueued = true;
  }

  /** Samples all sources and clears the per-frame/edge-triggered ones. Call once per real frame. */
  sample(): InputSnapshot {
    const left = this.keys['ArrowLeft'] || this.keys['a'] || this.keys['A'];
    const right = this.keys['ArrowRight'] || this.keys['d'] || this.keys['D'];
    const keyDir: -1 | 0 | 1 = left && right ? 0 : left ? -1 : right ? 1 : 0;

    const gp = this.pollGamepad();
    const dir: -1 | 0 | 1 = keyDir !== 0 ? keyDir : gp.dir;

    const fLaneDelta = this.padFLaneDelta;
    this.padFLaneDelta = 0;

    const firing = !!this.keys[' '] || !!this.keys['Control'] || this.touchFiring || gp.firing;

    const zapQueued = this.keyZapQueued || this.touchZapQueued || gp.zapQueued;
    this.keyZapQueued = false;
    this.touchZapQueued = false;

    return { dir, fLaneDelta, firing, zapQueued, padActive: this.padActive };
  }

  private pollGamepad(): { dir: -1 | 0 | 1; firing: boolean; zapQueued: boolean } {
    const pads = navigator.getGamepads?.();
    const gp = pads && pads[0];
    if (!gp) {
      this.gamepadZapHeld = false;
      return { dir: 0, firing: false, zapQueued: false };
    }
    const axisX = gp.axes[0] ?? 0;
    const dpadLeft = gp.buttons[14]?.pressed ?? false;
    const dpadRight = gp.buttons[15]?.pressed ?? false;
    let dir: -1 | 0 | 1 = 0;
    if (dpadLeft || axisX < -GAMEPAD_DEADZONE) dir = -1;
    else if (dpadRight || axisX > GAMEPAD_DEADZONE) dir = 1;

    // A / right trigger to fire, B / right bumper to zap (standard "Standard
    // Gamepad" mapping button indices) — held-vs-edge mirrors keyboard/touch.
    const firing = (gp.buttons[0]?.pressed ?? false) || (gp.buttons[7]?.pressed ?? false);
    const zapHeld = (gp.buttons[1]?.pressed ?? false) || (gp.buttons[5]?.pressed ?? false);
    const zapQueued = zapHeld && !this.gamepadZapHeld;
    this.gamepadZapHeld = zapHeld;

    return { dir, firing, zapQueued };
  }
}

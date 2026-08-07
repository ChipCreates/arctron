import { useEffect, useRef } from "react";
import type { InputManager } from "../../platform/input";
import { haptics } from "../../platform";
import { ensureAudio } from "../../platform/audio";
import { jogWheelDebug } from "./jogWheelDebug"; // TEMPORARY, see that file

interface JogWheelProps {
  inputManager: InputManager;
}

// Visual/haptic rework of the old invisible #swipePad drag zone — the
// underlying input contract (InputManager.addPadDeltaPixels, a raw relative
// pixel delta, unbounded and not rate-scaled by dt in Rust: see
// engine/src/game.rs) is unchanged. Only what the control looks and feels
// like changes, to read as a spinner/potentiometer knob rather than an
// invisible drag-anywhere zone.
const DEG_PER_PIXEL = 1.2; // purely visual — independent of input.ts's PX_PER_LANE
const DETENT_DEG = 12; // haptic tick every N degrees of accumulated rotation
const INERTIA_DECAY = 0.92; // per animation frame
const INERTIA_MIN_VELOCITY = 0.05; // px/ms, below which inertia stops
const INERTIA_MAX_MS = 600;

export default function JogWheel({ inputManager }: JogWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const dialRef = useRef<HTMLDivElement | null>(null);
  // Per-frame-updating rotation lives in a ref + imperative style write
  // (AGENTS.md: never useState for a value that updates on every drag/
  // inertia frame), mirroring GameCanvas's render-loop pattern.
  const rotationDeg = useRef(0);
  const lastHapticDeg = useRef(0);

  useEffect(() => {
    const wheel = wheelRef.current;
    const dial = dialRef.current;
    if (!wheel || !dial) return;

    let touchId: number | null = null;
    let mouseDown = false;
    let lastX = 0;
    let lastMoveTime = 0;
    let recentVelocity = 0; // px/ms, exponentially smoothed
    let inertiaRaf = 0;

    function applyRotation() {
      dial!.style.transform = `rotate(${rotationDeg.current}deg)`;
    }

    function feedDelta(dxPixels: number) {
      inputManager.addPadDeltaPixels(dxPixels);
      rotationDeg.current += dxPixels * DEG_PER_PIXEL;
      applyRotation();
      if (Math.abs(rotationDeg.current - lastHapticDeg.current) >= DETENT_DEG) {
        lastHapticDeg.current = rotationDeg.current;
        haptics.impact("light");
      }
    }

    function stopInertia() {
      if (inertiaRaf) {
        cancelAnimationFrame(inertiaRaf);
        inertiaRaf = 0;
      }
    }

    function dragStart(clientX: number) {
      stopInertia();
      ensureAudio();
      wheel!.classList.add("touched");
      inputManager.setPadHeld(true);
      lastX = clientX;
      lastMoveTime = performance.now();
      recentVelocity = 0;
      // TEMPORARY, see jogWheelDebug.ts
      jogWheelDebug.active = true;
      jogWheelDebug.totalDx = 0;
    }

    function dragMove(clientX: number) {
      const now = performance.now();
      const dt = Math.max(1, now - lastMoveTime);
      const dx = clientX - lastX;
      lastX = clientX;
      lastMoveTime = now;
      // Smoothed so a single jittery sample right before release doesn't
      // dominate the inertia estimate.
      recentVelocity = recentVelocity * 0.7 + (dx / dt) * 0.3;
      // TEMPORARY, see jogWheelDebug.ts
      jogWheelDebug.lastDx = dx;
      jogWheelDebug.totalDx += dx;
      feedDelta(dx);
    }

    function dragEnd() {
      wheel!.classList.remove("touched");
      // Inertia's own per-frame deltas keep refreshing the engine's grace
      // window (moving_by_pad) on their own, so it's correct to drop the
      // held flag right away rather than waiting for inertia to finish.
      inputManager.setPadHeld(false);
      jogWheelDebug.active = false; // TEMPORARY, see jogWheelDebug.ts
      let velocity = recentVelocity;
      if (Math.abs(velocity) < INERTIA_MIN_VELOCITY) return;
      const inertiaStart = performance.now();
      function step(now: number) {
        if (now - inertiaStart > INERTIA_MAX_MS || Math.abs(velocity) < INERTIA_MIN_VELOCITY) {
          inertiaRaf = 0;
          return;
        }
        feedDelta(velocity * 16); // ~one frame's worth of pixels at this velocity
        velocity *= INERTIA_DECAY;
        inertiaRaf = requestAnimationFrame(step);
      }
      inertiaRaf = requestAnimationFrame(step);
    }

    function onTouchStart(e: TouchEvent) {
      e.preventDefault();
      const t = e.changedTouches[0];
      touchId = t.identifier;
      jogWheelDebug.touchEvents = 0; // TEMPORARY, see jogWheelDebug.ts
      dragStart(t.clientX);
    }
    function onTouchMove(e: TouchEvent) {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === touchId) {
          jogWheelDebug.touchEvents++; // TEMPORARY, see jogWheelDebug.ts
          dragMove(t.clientX);
        }
      }
    }
    function onTouchEnd(e: TouchEvent) {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === touchId) {
          touchId = null;
          dragEnd();
        }
      }
    }
    function onMouseDown(e: MouseEvent) {
      mouseDown = true;
      jogWheelDebug.mouseEvents = 0; // TEMPORARY, see jogWheelDebug.ts
      dragStart(e.clientX);
    }
    function onWindowMouseMove(e: MouseEvent) {
      if (mouseDown) {
        jogWheelDebug.mouseEvents++; // TEMPORARY, see jogWheelDebug.ts
        dragMove(e.clientX);
      }
    }
    function onWindowMouseUp() {
      if (mouseDown) {
        mouseDown = false;
        dragEnd();
      }
    }

    wheel.addEventListener("touchstart", onTouchStart, { passive: false });
    wheel.addEventListener("touchmove", onTouchMove, { passive: false });
    wheel.addEventListener("touchend", onTouchEnd, { passive: false });
    wheel.addEventListener("touchcancel", onTouchEnd, { passive: false });
    wheel.addEventListener("mousedown", onMouseDown);
    window.addEventListener("mousemove", onWindowMouseMove);
    window.addEventListener("mouseup", onWindowMouseUp);

    return () => {
      stopInertia();
      // If this unmounts mid-drag (e.g. the run pauses or ends while a
      // finger is still down — TouchControls now only mounts during PLAY/
      // TRANS), dragEnd's setPadHeld(false) never runs. Without this, the
      // held flag would stay stuck true and permanently suppress the
      // snap-to-lane ease for the rest of the InputManager's lifetime.
      inputManager.setPadHeld(false);
      wheel.removeEventListener("touchstart", onTouchStart);
      wheel.removeEventListener("touchmove", onTouchMove);
      wheel.removeEventListener("touchend", onTouchEnd);
      wheel.removeEventListener("touchcancel", onTouchEnd);
      wheel.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onWindowMouseMove);
      window.removeEventListener("mouseup", onWindowMouseUp);
    };
  }, [inputManager]);

  return (
    <div id="jogWheel" className="jog-wheel" ref={wheelRef}>
      <div className="jog-wheel-dial" ref={dialRef}>
        <span className="jog-wheel-indicator" />
      </div>
    </div>
  );
}

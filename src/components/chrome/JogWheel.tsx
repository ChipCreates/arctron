import { useEffect, useRef } from "react";
import type { InputManager } from "../../platform/input";
import { haptics } from "../../platform";
import { ensureAudio } from "../../platform/audio";
import { jogWheelDebug } from "./jogWheelDebug"; // TEMPORARY, see that file

interface JogWheelProps {
  inputManager: InputManager;
}

// Visual/haptic rework of the old invisible #swipePad drag zone. The
// underlying engine input contract (InputManager.addPadDeltaPixels, a raw
// relative pixel delta, unbounded and not rate-scaled by dt: see
// engine/src/game.rs) is unchanged — what changed here is that this control
// is a circular dial with tick marks, which invites tracing an arc around
// its rim rather than a flat left-right swipe. Tracking only horizontal
// clientX (the original approach) nets close to zero delta for that motion
// — a full or partial circle returns clientX close to where it started.
// This tracks the actual angle from the wheel's center instead, and
// converts angular delta to an equivalent arc-length in pixels
// (radius * radians) so it can still feed the existing pixel-based
// contract/sensitivity (PX_PER_LANE in input.ts) without a second tunable.
const DEAD_ZONE_PX = 14; // ignore angle readings too close to center (unstable atan2)
const DETENT_DEG = 12; // haptic tick every N degrees of accumulated rotation
const INERTIA_DECAY = 0.92; // per animation frame
const INERTIA_MIN_ANGULAR_VELOCITY = 0.0006; // rad/ms, below which inertia stops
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
    let centerX = 0;
    let centerY = 0;
    let radiusPx = 1;
    let lastAngle = 0;
    let lastMoveTime = 0;
    let recentAngularVelocity = 0; // rad/ms, exponentially smoothed
    let inertiaRaf = 0;

    function applyRotation() {
      dial!.style.transform = `rotate(${rotationDeg.current}deg)`;
    }

    // dxPixels is an arc-length-equivalent distance (radiusPx * deltaAngle),
    // deltaAngleRad is the raw angle change — the visual dial rotates 1:1
    // with the traced angle, while the engine still sees a plain pixel
    // delta through the existing contract.
    function feedDelta(dxPixels: number, deltaAngleRad: number) {
      inputManager.addPadDeltaPixels(dxPixels);
      rotationDeg.current += deltaAngleRad * (180 / Math.PI);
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

    function angleAt(clientX: number, clientY: number): number {
      return Math.atan2(clientY - centerY, clientX - centerX);
    }

    function dragStart(clientX: number, clientY: number) {
      stopInertia();
      ensureAudio();
      wheel!.classList.add("touched");
      inputManager.setPadHeld(true);
      const rect = wheel!.getBoundingClientRect();
      centerX = rect.left + rect.width / 2;
      centerY = rect.top + rect.height / 2;
      radiusPx = Math.min(rect.width, rect.height) / 2;
      lastAngle = angleAt(clientX, clientY);
      lastMoveTime = performance.now();
      recentAngularVelocity = 0;
      // TEMPORARY, see jogWheelDebug.ts
      jogWheelDebug.active = true;
      jogWheelDebug.totalDx = 0;
    }

    function dragMove(clientX: number, clientY: number) {
      const now = performance.now();
      const dt = Math.max(1, now - lastMoveTime);
      const dx = clientX - centerX;
      const dy = clientY - centerY;
      if (Math.hypot(dx, dy) < DEAD_ZONE_PX) {
        // Too close to center for a stable angle — don't update lastAngle
        // either, so the next real sample computes delta from the last
        // good reading rather than from a jittery near-center one.
        lastMoveTime = now;
        return;
      }
      const angle = Math.atan2(dy, dx);
      let deltaAngle = angle - lastAngle;
      // Normalize to (-pi, pi] so crossing the wraparound point (e.g. -179deg
      // to +179deg) reads as a small delta, not a near-full-circle jump.
      if (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      else if (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
      lastAngle = angle;
      lastMoveTime = now;
      // Smoothed so a single jittery sample right before release doesn't
      // dominate the inertia estimate.
      recentAngularVelocity = recentAngularVelocity * 0.7 + (deltaAngle / dt) * 0.3;
      const arcPixels = deltaAngle * radiusPx;
      // TEMPORARY, see jogWheelDebug.ts
      jogWheelDebug.lastDx = arcPixels;
      jogWheelDebug.totalDx += arcPixels;
      feedDelta(arcPixels, deltaAngle);
    }

    function dragEnd() {
      wheel!.classList.remove("touched");
      // Inertia's own per-frame deltas keep refreshing the engine's grace
      // window (moving_by_pad) on their own, so it's correct to drop the
      // held flag right away rather than waiting for inertia to finish.
      inputManager.setPadHeld(false);
      jogWheelDebug.active = false; // TEMPORARY, see jogWheelDebug.ts
      let angularVelocity = recentAngularVelocity;
      if (Math.abs(angularVelocity) < INERTIA_MIN_ANGULAR_VELOCITY) return;
      const inertiaStart = performance.now();
      function step(now: number) {
        if (now - inertiaStart > INERTIA_MAX_MS || Math.abs(angularVelocity) < INERTIA_MIN_ANGULAR_VELOCITY) {
          inertiaRaf = 0;
          return;
        }
        const deltaAngle = angularVelocity * 16; // ~one frame's worth at this angular velocity
        feedDelta(deltaAngle * radiusPx, deltaAngle);
        angularVelocity *= INERTIA_DECAY;
        inertiaRaf = requestAnimationFrame(step);
      }
      inertiaRaf = requestAnimationFrame(step);
    }

    function onTouchStart(e: TouchEvent) {
      e.preventDefault();
      const t = e.changedTouches[0];
      touchId = t.identifier;
      jogWheelDebug.touchEvents = 0; // TEMPORARY, see jogWheelDebug.ts
      dragStart(t.clientX, t.clientY);
    }
    function onTouchMove(e: TouchEvent) {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === touchId) {
          jogWheelDebug.touchEvents++; // TEMPORARY, see jogWheelDebug.ts
          dragMove(t.clientX, t.clientY);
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
      dragStart(e.clientX, e.clientY);
    }
    function onWindowMouseMove(e: MouseEvent) {
      if (mouseDown) {
        jogWheelDebug.mouseEvents++; // TEMPORARY, see jogWheelDebug.ts
        dragMove(e.clientX, e.clientY);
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

import { useEffect, useRef } from 'react';
import type { InputManager } from '../platform/input';
import { ensureAudio } from '../platform/audio';

interface TouchControlsProps {
  inputManager: InputManager;
}

// Verbatim port of vortex.html:566-624's swipe pad (relative-motion rotation,
// applied immediately on each move rather than a polled snapshot — see
// InputManager.addPadDeltaPixels) and the fire/zap hold buttons
// (vortex.html:552-564). Only mounted when isTouchDevice() (App.tsx), same
// as the original's `#touch.active` gate.
export default function TouchControls({ inputManager }: TouchControlsProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const fireRef = useRef<HTMLDivElement | null>(null);
  const zapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const pad = padRef.current;
    const fireBtn = fireRef.current;
    const zapBtn = zapRef.current;
    if (!pad || !fireBtn || !zapBtn) return;

    let padTouchId: number | null = null;
    let padLastX = 0;
    let padMouseDown = false;

    function padStart(clientX: number) {
      ensureAudio();
      pad!.classList.add('touched');
      padLastX = clientX;
    }
    function padMove(clientX: number) {
      const dx = clientX - padLastX;
      padLastX = clientX;
      inputManager.addPadDeltaPixels(dx);
    }
    function padEndVisual() {
      pad!.classList.remove('touched');
    }

    function onPadTouchStart(e: TouchEvent) {
      e.preventDefault();
      const t = e.changedTouches[0];
      padTouchId = t.identifier;
      padStart(t.clientX);
    }
    function onPadTouchMove(e: TouchEvent) {
      e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === padTouchId) padMove(t.clientX);
      }
    }
    function onPadTouchEnd(e: TouchEvent) {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === padTouchId) {
          padTouchId = null;
          padEndVisual();
        }
      }
    }
    function onPadMouseDown(e: MouseEvent) {
      padMouseDown = true;
      padStart(e.clientX);
    }
    function onWindowMouseMove(e: MouseEvent) {
      if (padMouseDown) padMove(e.clientX);
    }
    function onWindowMouseUp() {
      if (padMouseDown) {
        padMouseDown = false;
        padEndVisual();
      }
    }

    pad.addEventListener('touchstart', onPadTouchStart, { passive: false });
    pad.addEventListener('touchmove', onPadTouchMove, { passive: false });
    pad.addEventListener('touchend', onPadTouchEnd, { passive: false });
    pad.addEventListener('touchcancel', onPadTouchEnd, { passive: false });
    pad.addEventListener('mousedown', onPadMouseDown);
    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);

    function bindHold(el: HTMLElement, onDown: () => void, onUp: () => void) {
      const down = (e: Event) => {
        e.preventDefault();
        ensureAudio();
        onDown();
      };
      const up = (e: Event) => {
        e.preventDefault();
        onUp();
      };
      el.addEventListener('touchstart', down, { passive: false });
      el.addEventListener('touchend', up, { passive: false });
      el.addEventListener('touchcancel', up, { passive: false });
      el.addEventListener('mousedown', down);
      el.addEventListener('mouseup', up);
      return () => {
        el.removeEventListener('touchstart', down);
        el.removeEventListener('touchend', up);
        el.removeEventListener('touchcancel', up);
        el.removeEventListener('mousedown', down);
        el.removeEventListener('mouseup', up);
      };
    }
    const unbindFire = bindHold(
      fireBtn,
      () => inputManager.setTouchFiring(true),
      () => inputManager.setTouchFiring(false),
    );
    const unbindZap = bindHold(
      zapBtn,
      () => inputManager.queueTouchZap(),
      () => {},
    );

    return () => {
      pad.removeEventListener('touchstart', onPadTouchStart);
      pad.removeEventListener('touchmove', onPadTouchMove);
      pad.removeEventListener('touchend', onPadTouchEnd);
      pad.removeEventListener('touchcancel', onPadTouchEnd);
      pad.removeEventListener('mousedown', onPadMouseDown);
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
      unbindFire();
      unbindZap();
    };
  }, [inputManager]);

  return (
    <div id="touch" className="active">
      <div id="swipePad" ref={padRef} />
      <div className="tbtn" id="btnZap" ref={zapRef}>
        ZAP
      </div>
      <div className="tbtn" id="btnFire" ref={fireRef}>
        ●
      </div>
    </div>
  );
}

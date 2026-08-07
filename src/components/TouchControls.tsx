import { useEffect, useRef } from 'react';
import type { InputManager } from '../platform/input';
import { ensureAudio } from '../platform/audio';
import JogWheel from './chrome/JogWheel';
import { TargetIcon } from './chrome/icons';

interface TouchControlsProps {
  inputManager: InputManager;
}

// Fire/zap hold buttons, ported from vortex.html:552-564. The rotation
// control itself (formerly an invisible swipe pad here, verbatim from
// vortex.html:566-624) is now JogWheel — same InputManager.addPadDeltaPixels
// contract, reworked visual/haptic presentation. Only mounted when
// isTouchDevice() (App.tsx), same as the original's `#touch.active` gate.
export default function TouchControls({ inputManager }: TouchControlsProps) {
  const fireRef = useRef<HTMLDivElement | null>(null);
  const zapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const fireBtn = fireRef.current;
    const zapBtn = zapRef.current;
    if (!fireBtn || !zapBtn) return;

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
      unbindFire();
      unbindZap();
    };
  }, [inputManager]);

  return (
    <div id="touch" className="active">
      <JogWheel inputManager={inputManager} />
      <div className="tbtn" id="btnZap" ref={zapRef}>
        ZAP
      </div>
      <div className="tbtn" id="btnFire" ref={fireRef}>
        <TargetIcon />
      </div>
    </div>
  );
}

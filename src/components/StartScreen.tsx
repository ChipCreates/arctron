interface StartScreenProps {
  onStart: () => void;
}

export default function StartScreen({ onStart }: StartScreenProps) {
  return (
    <div id="overlay" onClick={onStart}>
      <h1>VORTEX</h1>
      <p>an original vector tube shooter</p>
      <p>KEYBOARD: ◀ ▶ or A/D to move &middot; SPACE to fire &middot; SHIFT to zap</p>
      <p>TOUCH: swipe the left pad to rotate &middot; ● to fire &middot; ZAP to bomb</p>
      <div className="big">TAP OR PRESS FIRE TO START</div>
    </div>
  );
}

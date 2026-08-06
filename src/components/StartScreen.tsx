interface StartScreenProps {
  onStart: () => void;
  lastScore: number;
  bestScore: number;
}

export default function StartScreen({ onStart, lastScore, bestScore }: StartScreenProps) {
  return (
    <div id="overlay" onClick={onStart}>
      <h1>ARCTRON</h1>
      <p>an original vector tube shooter</p>
      <p>KEYBOARD: ◀ ▶ or A/D to move &middot; SPACE to fire &middot; SHIFT to zap</p>
      <p>TOUCH: swipe the left pad to rotate &middot; ● to fire &middot; ZAP to bomb</p>
      {bestScore > 0 && (
        <p>
          LAST {lastScore} &middot; BEST {bestScore}
        </p>
      )}
      <div className="big">TAP OR PRESS FIRE TO START</div>
    </div>
  );
}

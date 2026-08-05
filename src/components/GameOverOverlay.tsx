interface GameOverOverlayProps {
  score: number;
  onRetry: () => void;
}

export default function GameOverOverlay({ score, onRetry }: GameOverOverlayProps) {
  return (
    <div id="overlay" onClick={onRetry}>
      <h1>GAME OVER</h1>
      <p>an original vector tube shooter</p>
      <div className="big">SCORE {score} &middot; TAP TO RETRY</div>
    </div>
  );
}

interface PauseOverlayProps {
  onResume: () => void;
}

export default function PauseOverlay({ onResume }: PauseOverlayProps) {
  return (
    <div id="overlay" onClick={onResume}>
      <h1>PAUSED</h1>
      <div className="big">TAP OR PRESS ESC/P TO RESUME</div>
    </div>
  );
}

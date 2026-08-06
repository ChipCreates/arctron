interface HudProps {
  score: number;
  level: number;
  zaps: number;
  lives: number;
  muted: boolean;
  paused: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
}

export default function Hud({ score, level, zaps, lives, muted, paused, onToggleMute, onTogglePause }: HudProps) {
  return (
    <>
      <div id="hud">
        <div>SCORE {score}</div>
        <div>LEVEL {level}</div>
        <div className="zap">ZAP {zaps}</div>
        <div className="lives">LIVES {lives}</div>
      </div>
      <div id="hud-controls">
        <button className="hud-btn" onClick={onToggleMute}>
          {muted ? 'UNMUTE' : 'MUTE'}
        </button>
        <button className="hud-btn" onClick={onTogglePause}>
          {paused ? 'RESUME' : 'PAUSE'}
        </button>
      </div>
    </>
  );
}

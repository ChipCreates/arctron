interface HudProps {
  score: number;
  level: number;
  zaps: number;
  lives: number;
  killsThisLevel: number;
  killsNeeded: number;
  comboMultiplier: number;
  doubleFireT: number;
  muted: boolean;
  paused: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
}

export default function Hud({
  score,
  level,
  zaps,
  lives,
  killsThisLevel,
  killsNeeded,
  comboMultiplier,
  doubleFireT,
  muted,
  paused,
  onToggleMute,
  onTogglePause,
}: HudProps) {
  const pct = killsNeeded > 0 ? Math.min(100, (killsThisLevel / killsNeeded) * 100) : 0;
  return (
    <>
      <div id="hud">
        <div>SCORE {score}</div>
        <div>LEVEL {level}</div>
        <div className="zap">ZAP {zaps}</div>
        <div className="lives">LIVES {lives}</div>
      </div>
      <div id="kill-progress-row">
        <div className="kill-progress-label">KILLS {killsThisLevel}/{killsNeeded}</div>
        <div className="kill-progress">
          <div className="kill-progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {comboMultiplier > 1 && <div className="combo-indicator">COMBO x{comboMultiplier}</div>}
      {doubleFireT > 0 && <div className="double-fire-indicator">DOUBLE FIRE {Math.ceil(doubleFireT)}s</div>}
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

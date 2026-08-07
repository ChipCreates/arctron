import StatCard from "./StatCard";

interface DesktopLeftPanelProps {
  score: number;
  comboMultiplier: number;
}

export function DesktopLeftPanel({ score, comboMultiplier }: DesktopLeftPanelProps) {
  return (
    <div className="chrome-side-panel">
      <StatCard label="SYSTEM_SCORE" tone="cyan">
        {score.toLocaleString()}
      </StatCard>
      <StatCard label="MULTIPLIER_RATE" tone="mag">
        x{comboMultiplier.toFixed(1)}
      </StatCard>
    </div>
  );
}

interface DesktopRightPanelProps {
  lives: number;
  // Wired to the real combo-fed shield mechanic in Phase 5 — the panel
  // shell ships now so Phase 5 only needs to pass real numbers in, not
  // touch layout.
  energy?: number; // 0..1
  shieldReady?: boolean;
}

export function DesktopRightPanel({ lives, energy = 0, shieldReady = false }: DesktopRightPanelProps) {
  return (
    <div className="chrome-side-panel">
      <StatCard label="CORE_INTEGRITY" tone="amber">
        <div className="shield-row">
          {/* lives is i32 in Rust and can go transiently negative for one
              tick right before the engine flips to game-over (game.rs). */}
          {Array.from({ length: Math.max(0, lives) }, (_, i) => (
            <span key={i} className="shield-icon" aria-hidden="true">
              &#9974;
            </span>
          ))}
        </div>
      </StatCard>
      <StatCard label="ENERGY" tone="cyan">
        <div className={`energy-bar${shieldReady ? " ready" : ""}`}>
          <div className="energy-bar-fill" style={{ width: `${Math.round(energy * 100)}%` }} />
        </div>
      </StatCard>
    </div>
  );
}

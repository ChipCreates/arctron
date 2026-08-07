import StatCard from "./StatCard";

interface DesktopLeftPanelProps {
  score: number;
  comboMultiplier: number;
  // Desktop has no on-screen Fire/Zap buttons (that's the touch-only
  // TouchControls) — zap fires on SHIFT, per InputManager/HelpOverlay. This
  // card is what previously showed as the always-on "ZAP n" HUD text
  // before the chrome redesign, so desktop keyboard players still have a
  // visible zap count instead of relying on the mobile-only ZapPanel tab.
  zaps: number;
  doubleFireT: number;
}

export function DesktopLeftPanel({ score, comboMultiplier, zaps, doubleFireT }: DesktopLeftPanelProps) {
  return (
    <div className="chrome-side-panel">
      <StatCard label="SYSTEM_SCORE" tone="cyan">
        {score.toLocaleString()}
      </StatCard>
      <StatCard label="MULTIPLIER_RATE" tone="mag">
        x{comboMultiplier.toFixed(1)}
      </StatCard>
      <StatCard label="ZAP (SHIFT)" tone="mag">
        {zaps}
        {doubleFireT > 0 && <span className="stat-card-note">2X {Math.ceil(doubleFireT)}s</span>}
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

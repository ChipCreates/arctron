import StatCard from "./StatCard";

interface MobileStatRowProps {
  score: number;
  level: number;
  comboMultiplier: number;
  lives: number;
  energy: number;
  shieldCharges: number;
}

// STATUS has no dedicated backend concept — it's derived from state that
// already exists (lives/combo), same reasoning as the rest of this phase:
// reskin existing data rather than invent a new one for a purely cosmetic
// readout.
function deriveStatus(lives: number, comboMultiplier: number): { label: string; tone: "cyan" | "mag" | "amber" } {
  if (lives <= 1) return { label: "CRITICAL", tone: "amber" };
  if (comboMultiplier > 1) return { label: "COMBO ACTIVE", tone: "mag" };
  return { label: "NOMINAL", tone: "cyan" };
}

export default function MobileStatRow({
  score,
  level,
  comboMultiplier,
  lives,
  energy,
  shieldCharges,
}: MobileStatRowProps) {
  const status = deriveStatus(lives, comboMultiplier);
  return (
    <div className="chrome-mobile-stat-row">
      <StatCard label="SCORE" tone="cyan">
        {score.toLocaleString()}
      </StatCard>
      <StatCard label="WAVE" tone="mag">
        {String(level).padStart(2, "0")}
      </StatCard>
      <StatCard label="STATUS" tone={status.tone}>
        <span className={`status-dot status-dot-${status.tone}`} aria-hidden="true" />
        {status.label}
      </StatCard>
      {/* Always-visible, matching DesktopRightPanel's ENERGY card — the
          PILOT tab's SHIELD row/bar duplicates this for anyone who wants
          the detail view, but energy shouldn't require a tab tap to see
          at a glance the way desktop's side panel doesn't. */}
      <StatCard label="SHIELD" tone="cyan" className="stat-card-narrow">
        <div className={`energy-bar${shieldCharges > 0 ? " ready" : ""}`}>
          <div className="energy-bar-fill" style={{ width: `${Math.round(energy * 100)}%` }} />
        </div>
      </StatCard>
    </div>
  );
}

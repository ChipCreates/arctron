import type { DifficultyKey } from "../../platform/storage";

interface MissionPanelProps {
  level: number;
  killsThisLevel: number;
  killsNeeded: number;
  difficulty: DifficultyKey;
  dailyMode: boolean;
}

// Reskin of the old #kill-progress-row bar (App.css) plus run-config
// context that previously had no in-run display at all.
export default function MissionPanel({
  level,
  killsThisLevel,
  killsNeeded,
  difficulty,
  dailyMode,
}: MissionPanelProps) {
  const pct = killsNeeded > 0 ? Math.min(100, (killsThisLevel / killsNeeded) * 100) : 0;
  return (
    <div className="chrome-panel chrome-mission-panel">
      <div className="chrome-panel-row">
        <span>SECTOR</span>
        <span>{level}</span>
      </div>
      <div className="chrome-panel-row">
        <span>MODE</span>
        <span>{dailyMode ? "DAILY" : difficulty.toUpperCase()}</span>
      </div>
      <div className="mission-progress-label">
        TARGETS {killsThisLevel}/{killsNeeded}
      </div>
      <div className="mission-progress">
        <div className="mission-progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

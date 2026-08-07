import type { DifficultyKey } from "../../platform/storage";
import AchievementList from "../AchievementList";

interface StatsPanelProps {
  score: number;
  wardensKilledThisRun: number;
  powerUpsCollectedThisRun: number;
  highScores: Record<DifficultyKey, number>;
  dailyBest: number | null;
  unlockedAchievements: Partial<Record<string, string>>;
}

// Absorbs AchievementsOverlay's row list (via the shared AchievementList)
// rather than duplicating it, alongside run stats and persistent
// high-score/daily-best numbers already threaded through App.tsx.
export default function StatsPanel({
  score,
  wardensKilledThisRun,
  powerUpsCollectedThisRun,
  highScores,
  dailyBest,
  unlockedAchievements,
}: StatsPanelProps) {
  return (
    <div className="chrome-panel chrome-stats-panel">
      <div className="chrome-panel-row">
        <span>RUN SCORE</span>
        <span>{score.toLocaleString()}</span>
      </div>
      <div className="chrome-panel-row">
        <span>WARDENS DOWN</span>
        <span>{wardensKilledThisRun}</span>
      </div>
      <div className="chrome-panel-row">
        <span>POWER-UPS</span>
        <span>{powerUpsCollectedThisRun}</span>
      </div>
      <div className="chrome-panel-row">
        <span>BEST CASUAL</span>
        <span>{highScores.casual.toLocaleString()}</span>
      </div>
      <div className="chrome-panel-row">
        <span>BEST CLASSIC</span>
        <span>{highScores.classic.toLocaleString()}</span>
      </div>
      <div className="chrome-panel-row">
        <span>BEST INSANE</span>
        <span>{highScores.insane.toLocaleString()}</span>
      </div>
      {dailyBest !== null && (
        <div className="chrome-panel-row">
          <span>DAILY BEST</span>
          <span>{dailyBest.toLocaleString()}</span>
        </div>
      )}
      <AchievementList unlocked={unlockedAchievements} />
    </div>
  );
}

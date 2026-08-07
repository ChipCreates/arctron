import { ACHIEVEMENTS } from "../platform/achievements";

interface AchievementListProps {
  unlocked: Partial<Record<string, string>>;
}

// Shared row-rendering between the modal AchievementsOverlay and the
// non-modal desktop StatsPanel tab, so unlock styling/copy stays in sync.
export default function AchievementList({ unlocked }: AchievementListProps) {
  return (
    <div className="achievement-list">
      {ACHIEVEMENTS.map((a) => {
        const at = unlocked[a.id];
        return (
          <div key={a.id} className={`achievement-row ${at ? "unlocked" : "locked"}`}>
            <div className="achievement-row-name">{a.name}</div>
            <div className="achievement-row-desc">{at ? a.description : "???"}</div>
            {at && <div className="achievement-row-date">{new Date(at).toLocaleDateString()}</div>}
          </div>
        );
      })}
    </div>
  );
}

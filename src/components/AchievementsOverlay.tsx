import { ACHIEVEMENTS } from "../platform/achievements";

interface AchievementsOverlayProps {
  unlocked: Partial<Record<string, string>>;
  onClose: () => void;
}

export default function AchievementsOverlay({ unlocked, onClose }: AchievementsOverlayProps) {
  return (
    <div id="overlay" onClick={onClose}>
      <h1>Achievements</h1>
      <div className="achievement-list" onClick={(e) => e.stopPropagation()}>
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
      <button className="achievements-btn" onClick={onClose}>
        BACK
      </button>
    </div>
  );
}

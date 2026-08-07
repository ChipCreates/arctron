import AchievementList from "./AchievementList";

interface AchievementsOverlayProps {
  unlocked: Partial<Record<string, string>>;
  onClose: () => void;
}

export default function AchievementsOverlay({ unlocked, onClose }: AchievementsOverlayProps) {
  return (
    <div id="overlay" onClick={onClose}>
      <h1>Achievements</h1>
      <div onClick={(e) => e.stopPropagation()}>
        <AchievementList unlocked={unlocked} />
      </div>
      <button className="achievements-btn" onClick={onClose}>
        BACK
      </button>
    </div>
  );
}

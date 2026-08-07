import type { DifficultyKey } from "../platform/storage";

interface StartScreenProps {
  onStart: () => void;
  lastScore: number;
  bestScore: number; // best for the currently-selected difficulty
  difficulty: DifficultyKey;
  dailyMode: boolean;
  onOpenSettings: () => void;
  onOpenAchievements: () => void;
  onOpenHelp: () => void;
}

export default function StartScreen({
  onStart,
  lastScore,
  bestScore,
  difficulty,
  dailyMode,
  onOpenSettings,
  onOpenAchievements,
  onOpenHelp,
}: StartScreenProps) {
  return (
    <div id="overlay" onClick={onStart}>
      <img src={`${import.meta.env.BASE_URL}pwa-512.png`} alt="Arctron" className="start-logo" />
      <h1 className="brand-title">Arctron</h1>
      <p>an original vector tube shooter</p>

      {bestScore > 0 && (
        <p>
          {dailyMode ? "DAILY" : difficulty.toUpperCase()} &middot; LAST {lastScore} &middot; BEST {bestScore}
        </p>
      )}

      <div className="start-menu-row" onClick={(e) => e.stopPropagation()}>
        <button className="achievements-btn" onClick={onOpenSettings}>
          SETTINGS
        </button>
        <button className="achievements-btn" onClick={onOpenAchievements}>
          ACHIEVEMENTS
        </button>
        <button className="achievements-btn" onClick={onOpenHelp}>
          HELP
        </button>
      </div>

      <div className="big">TAP OR PRESS FIRE TO START</div>
    </div>
  );
}

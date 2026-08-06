import type { DifficultyKey } from "../platform/storage";
import { todayDateKey } from "../platform/dailySeed";

interface StartScreenProps {
  onStart: () => void;
  lastScore: number;
  bestScore: number; // best for the currently-selected difficulty
  dailyBest: number | null; // null = no run recorded today
  difficulty: DifficultyKey;
  onDifficultyChange: (d: DifficultyKey) => void;
  dailyMode: boolean;
  onDailyModeChange: (on: boolean) => void;
  onOpenAchievements: () => void;
}

const DIFFICULTIES: { key: DifficultyKey; label: string }[] = [
  { key: "casual", label: "CASUAL" },
  { key: "classic", label: "CLASSIC" },
  { key: "insane", label: "INSANE" },
];

export default function StartScreen({
  onStart,
  lastScore,
  bestScore,
  dailyBest,
  difficulty,
  onDifficultyChange,
  dailyMode,
  onDailyModeChange,
  onOpenAchievements,
}: StartScreenProps) {
  return (
    <div id="overlay" onClick={onStart}>
      <h1>Arctron</h1>
      <p>an original vector tube shooter</p>
      <p>KEYBOARD: ◀ ▶ or A/D to move &middot; SPACE to fire &middot; SHIFT to zap</p>
      <p>TOUCH: swipe the left pad to rotate &middot; ● to fire &middot; ZAP to bomb</p>

      <div className="difficulty-picker" onClick={(e) => e.stopPropagation()}>
        {DIFFICULTIES.map(({ key, label }) => (
          <button
            key={key}
            className={`difficulty-btn${difficulty === key ? " active" : ""}`}
            disabled={dailyMode}
            onClick={() => onDifficultyChange(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <button
        className={`daily-toggle${dailyMode ? " active" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          onDailyModeChange(!dailyMode);
        }}
      >
        {dailyMode ? "DAILY CHALLENGE: ON" : "DAILY CHALLENGE: OFF"}
      </button>

      {dailyMode ? (
        <p>
          DAILY &mdash; {todayDateKey()} &middot; TODAY'S BEST {dailyBest ?? "—"}
        </p>
      ) : (
        bestScore > 0 && (
          <p>
            LAST {lastScore} &middot; BEST {bestScore}
          </p>
        )
      )}

      <button
        className="achievements-btn"
        onClick={(e) => {
          e.stopPropagation();
          onOpenAchievements();
        }}
      >
        ACHIEVEMENTS
      </button>

      <div className="big">TAP OR PRESS FIRE TO START</div>
    </div>
  );
}

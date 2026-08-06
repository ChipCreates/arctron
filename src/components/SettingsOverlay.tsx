import type { DifficultyKey } from "../platform/storage";
import { todayDateKey } from "../platform/dailySeed";

interface SettingsOverlayProps {
  difficulty: DifficultyKey;
  onDifficultyChange: (d: DifficultyKey) => void;
  dailyMode: boolean;
  onDailyModeChange: (on: boolean) => void;
  dailyBest: number | null;
  muted: boolean;
  onToggleMute: () => void;
  onClose: () => void;
}

const DIFFICULTIES: { key: DifficultyKey; label: string }[] = [
  { key: "casual", label: "CASUAL" },
  { key: "classic", label: "CLASSIC" },
  { key: "insane", label: "INSANE" },
];

export default function SettingsOverlay({
  difficulty,
  onDifficultyChange,
  dailyMode,
  onDailyModeChange,
  dailyBest,
  muted,
  onToggleMute,
  onClose,
}: SettingsOverlayProps) {
  return (
    <div id="overlay" onClick={onClose}>
      <h1>Settings</h1>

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

      {dailyMode && (
        <p>
          DAILY &mdash; {todayDateKey()} &middot; TODAY'S BEST {dailyBest ?? "—"}
        </p>
      )}

      <button className="daily-toggle" onClick={onToggleMute}>
        {muted ? "SOUND: OFF" : "SOUND: ON"}
      </button>

      <button className="achievements-btn" onClick={onClose}>
        BACK
      </button>
    </div>
  );
}

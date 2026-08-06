import { useEffect, useState } from "react";
import { ACHIEVEMENTS, type AchievementId } from "../platform/achievements";

interface QueuedToast {
  key: number;
  id: AchievementId;
}

interface AchievementToastProps {
  unlockedIds: AchievementId[];
}

let nextKey = 0;

export default function AchievementToast({ unlockedIds }: AchievementToastProps) {
  const [queue, setQueue] = useState<QueuedToast[]>([]);

  useEffect(() => {
    if (unlockedIds.length === 0) return;
    setQueue((prev) => [...prev, ...unlockedIds.map((id) => ({ key: nextKey++, id }))]);
  }, [unlockedIds]);

  useEffect(() => {
    if (queue.length === 0) return;
    const timers = queue.map((t) =>
      setTimeout(() => {
        setQueue((prev) => prev.filter((q) => q.key !== t.key));
      }, 3500),
    );
    return () => timers.forEach(clearTimeout);
  }, [queue]);

  if (queue.length === 0) return null;

  return (
    <div className="achievement-toast-stack">
      {queue.map(({ key, id }) => {
        const def = ACHIEVEMENTS.find((a) => a.id === id);
        if (!def) return null;
        return (
          <div key={key} className="achievement-toast">
            <div className="achievement-toast-title">ACHIEVEMENT UNLOCKED</div>
            <div className="achievement-toast-name">{def.name}</div>
          </div>
        );
      })}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GameCanvas, { type GameCanvasHandle, type HudSnapshot, type StartOptions } from "./components/GameCanvas";
import Hud from "./components/Hud";
import StartScreen from "./components/StartScreen";
import GameOverOverlay from "./components/GameOverOverlay";
import PauseOverlay from "./components/PauseOverlay";
import TouchControls from "./components/TouchControls";
import AchievementToast from "./components/AchievementToast";
import AchievementsOverlay from "./components/AchievementsOverlay";
import HelpOverlay from "./components/HelpOverlay";
import { STATE, type GameStateName } from "./engine/wasm";
import { InputManager, isTouchDevice } from "./platform/input";
import { ensureAudio, initMusicAutoplay, setMuted as setAudioMuted } from "./platform/audio";
import { storage } from "./platform";
import { SAVE_KEY, DAILY_KEY, normalizeSaveData, type SaveData, type DifficultyKey, type DailyBestV1 } from "./platform/storage";
import { todayDateKey, dailySeed } from "./platform/dailySeed";
import {
  initAchievements,
  recordRunStart,
  recordRunEnd,
  getUnlockedSnapshot,
  type AchievementId,
} from "./platform/achievements";
import "./App.css";

const DIFFICULTY_CODE: Record<DifficultyKey, 0 | 1 | 2> = { casual: 0, classic: 1, insane: 2 };

function App() {
  const canvasRef = useRef<GameCanvasHandle>(null);
  const inputManagerRef = useRef<InputManager>(new InputManager());
  const [hud, setHud] = useState<HudSnapshot>({
    score: 0,
    level: 1,
    zaps: 2,
    lives: 3,
    killsThisLevel: 0,
    killsNeeded: 12,
    comboKills: 0,
    comboMultiplier: 1,
    doubleFireT: 0,
    wardensKilledThisRun: 0,
    powerUpsCollectedThisRun: 0,
  });
  const [gameState, setGameState] = useState<GameStateName>(STATE.START);
  const [isTouch] = useState(isTouchDevice);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [highScores, setHighScores] = useState<Record<DifficultyKey, number>>({ casual: 0, classic: 0, insane: 0 });
  const [lastScore, setLastScore] = useState(0);
  const [difficulty, setDifficulty] = useState<DifficultyKey>("classic");
  const [dailyMode, setDailyMode] = useState(false);
  const [dailyBest, setDailyBest] = useState<number | null>(null);
  const [showAchievements, setShowAchievements] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [unlockedAchievements, setUnlockedAchievements] = useState<Partial<Record<string, string>>>({});
  const [pendingUnlocks, setPendingUnlocks] = useState<AchievementId[]>([]);

  // Captured at the moment a run actually starts (requestStart), not read
  // live at game-over — the difficulty/daily picker is only interactable
  // pre-game, but this is a safety net against any theoretical race.
  const activeRunRef = useRef<{ difficulty: DifficultyKey; dailyMode: boolean }>({
    difficulty: "classic",
    dailyMode: false,
  });

  const reportUnlocks = useCallback((ids: AchievementId[]) => {
    if (ids.length === 0) return;
    setPendingUnlocks(ids);
    setUnlockedAchievements(getUnlockedSnapshot());
  }, []);

  // Load persisted save data once on mount.
  useEffect(() => {
    let cancelled = false;
    void storage.get<Partial<SaveData>>(SAVE_KEY).then((loaded) => {
      if (cancelled) return;
      const data = normalizeSaveData(loaded);
      setHighScores(data.highScores);
      setDifficulty(data.defaultDifficulty);
      setMuted(data.muted);
      setAudioMuted(data.muted);
    });
    void storage.get<Partial<DailyBestV1>>(DAILY_KEY).then((loaded) => {
      if (cancelled || !loaded) return;
      if (loaded.date === todayDateKey() && typeof loaded.score === "number") {
        setDailyBest(loaded.score);
      }
    });
    void initAchievements(storage).then((save) => {
      if (cancelled) return;
      setUnlockedAchievements(save.unlocked);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Start background music as close to "the splash screen has loaded" as
  // the browser's autoplay policy allows — see initMusicAutoplay's comment
  // for the immediate-attempt + first-gesture-fallback strategy.
  useEffect(() => {
    initMusicAutoplay();
  }, []);

  // On game-over, remember this run's score, persist a new high score for
  // the run's difficulty, update the daily-best if this was a daily run,
  // and evaluate run-summary achievements.
  // Keyed on gameState alone: this should fire once per PLAY -> OVER
  // transition, not on every hud/highScores update while the game-over
  // screen stays up.
  useEffect(() => {
    if (gameState !== STATE.OVER) return;
    setLastScore(hud.score);
    const { difficulty: runDifficulty, dailyMode: wasDaily } = activeRunRef.current;

    setHighScores((prev) => {
      if (hud.score <= prev[runDifficulty]) return prev;
      const next = { ...prev, [runDifficulty]: hud.score };
      void storage.set<SaveData>(SAVE_KEY, {
        version: 2,
        highScores: next,
        defaultDifficulty: difficulty,
        muted,
      });
      return next;
    });

    if (wasDaily) {
      const today = todayDateKey();
      setDailyBest((prev) => {
        const priorToday = prev ?? 0;
        if (hud.score <= priorToday) return prev;
        void storage.set<DailyBestV1>(DAILY_KEY, { version: 1, date: today, score: hud.score });
        return hud.score;
      });
    }

    reportUnlocks(
      recordRunEnd(
        {
          score: hud.score,
          level: hud.level,
          wardensKilledThisRun: hud.wardensKilledThisRun,
          powerUpsCollectedThisRun: hud.powerUpsCollectedThisRun,
        },
        runDifficulty,
      ),
    );
    // gameState is the only intended dependency — see comment above.
  }, [gameState]);

  const startOptions: StartOptions = useMemo(
    () => ({
      difficulty: DIFFICULTY_CODE[dailyMode ? "classic" : difficulty],
      seed: dailyMode ? dailySeed() : 0,
    }),
    [difficulty, dailyMode],
  );

  const handleStart = useCallback(() => {
    ensureAudio();
    activeRunRef.current = { difficulty: dailyMode ? "classic" : difficulty, dailyMode };
    reportUnlocks(recordRunStart(dailyMode));
    canvasRef.current?.requestStart(startOptions);
  }, [difficulty, dailyMode, startOptions, reportUnlocks]);

  const handleDifficultyChange = useCallback(
    (next: DifficultyKey) => {
      setDifficulty(next);
      void storage.set<SaveData>(SAVE_KEY, {
        version: 2,
        highScores,
        defaultDifficulty: next,
        muted,
      });
    },
    [highScores, muted],
  );

  const handleDailyModeChange = useCallback((on: boolean) => {
    setDailyMode(on);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setAudioMuted(next);
      void storage.set<SaveData>(SAVE_KEY, {
        version: 2,
        highScores,
        defaultDifficulty: difficulty,
        muted: next,
      });
      return next;
    });
  }, [highScores, difficulty]);

  const handleTogglePause = useCallback(() => {
    canvasRef.current?.togglePause();
  }, []);

  return (
    <div id="stage">
      <GameCanvas
        ref={canvasRef}
        onHud={setHud}
        onGameState={setGameState}
        onPauseChange={setPaused}
        inputManager={inputManagerRef.current}
        startOptions={startOptions}
        onAchievementUnlock={reportUnlocks}
      />
      <Hud
        score={hud.score}
        level={hud.level}
        zaps={hud.zaps}
        lives={hud.lives}
        killsThisLevel={hud.killsThisLevel}
        killsNeeded={hud.killsNeeded}
        comboMultiplier={hud.comboMultiplier}
        doubleFireT={hud.doubleFireT}
        muted={muted}
        paused={paused}
        onToggleMute={handleToggleMute}
        onTogglePause={handleTogglePause}
      />
      <AchievementToast unlockedIds={pendingUnlocks} />
      {isTouch && <TouchControls inputManager={inputManagerRef.current} />}
      {gameState === STATE.START && !showAchievements && !showHelp && (
        <StartScreen
          onStart={handleStart}
          lastScore={lastScore}
          bestScore={highScores[difficulty]}
          dailyBest={dailyBest}
          difficulty={difficulty}
          onDifficultyChange={handleDifficultyChange}
          dailyMode={dailyMode}
          onDailyModeChange={handleDailyModeChange}
          onOpenAchievements={() => setShowAchievements(true)}
          onOpenHelp={() => setShowHelp(true)}
        />
      )}
      {showAchievements && (
        <AchievementsOverlay unlocked={unlockedAchievements} onClose={() => setShowAchievements(false)} />
      )}
      {showHelp && <HelpOverlay onClose={() => setShowHelp(false)} />}
      {gameState === STATE.OVER && <GameOverOverlay score={hud.score} onRetry={handleStart} />}
      {paused && gameState === STATE.PLAY && <PauseOverlay onResume={handleTogglePause} />}
    </div>
  );
}

export default App;

import { useCallback, useEffect, useRef, useState } from "react";
import GameCanvas, { type GameCanvasHandle, type HudSnapshot } from "./components/GameCanvas";
import Hud from "./components/Hud";
import StartScreen from "./components/StartScreen";
import GameOverOverlay from "./components/GameOverOverlay";
import PauseOverlay from "./components/PauseOverlay";
import TouchControls from "./components/TouchControls";
import { STATE, type GameStateName } from "./engine/wasm";
import { InputManager, isTouchDevice } from "./platform/input";
import { ensureAudio, setMuted as setAudioMuted } from "./platform/audio";
import { storage } from "./platform";
import { SAVE_KEY, normalizeSaveData, type SaveData } from "./platform/storage";
import "./App.css";

function App() {
  const canvasRef = useRef<GameCanvasHandle>(null);
  const inputManagerRef = useRef<InputManager>(new InputManager());
  const [hud, setHud] = useState<HudSnapshot>({ score: 0, level: 1, zaps: 2, lives: 3 });
  const [gameState, setGameState] = useState<GameStateName>(STATE.START);
  const [isTouch] = useState(isTouchDevice);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [highScore, setHighScore] = useState(0);
  const [lastScore, setLastScore] = useState(0);

  // Load persisted save data once on mount.
  useEffect(() => {
    let cancelled = false;
    void storage.get<Partial<SaveData>>(SAVE_KEY).then((loaded) => {
      if (cancelled) return;
      const data = normalizeSaveData(loaded);
      setHighScore(data.highScore);
      setMuted(data.muted);
      setAudioMuted(data.muted);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // On game-over, remember this run's score and persist a new high score.
  // Keyed on gameState alone: this should fire once per PLAY -> OVER
  // transition, not on every hud/highScore update while the game-over
  // screen stays up.
  useEffect(() => {
    if (gameState !== STATE.OVER) return;
    setLastScore(hud.score);
    if (hud.score > highScore) {
      setHighScore(hud.score);
      void storage.set<SaveData>(SAVE_KEY, { version: 1, highScore: hud.score, muted });
    }
    // gameState is the only intended dependency — see comment above.
  }, [gameState]);

  const handleStart = useCallback(() => {
    ensureAudio();
    canvasRef.current?.requestStart();
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setAudioMuted(next);
      void storage.set<SaveData>(SAVE_KEY, { version: 1, highScore, muted: next });
      return next;
    });
  }, [highScore]);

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
      />
      <Hud
        score={hud.score}
        level={hud.level}
        zaps={hud.zaps}
        lives={hud.lives}
        muted={muted}
        paused={paused}
        onToggleMute={handleToggleMute}
        onTogglePause={handleTogglePause}
      />
      {isTouch && <TouchControls inputManager={inputManagerRef.current} />}
      {gameState === STATE.START && (
        <StartScreen onStart={handleStart} lastScore={lastScore} bestScore={highScore} />
      )}
      {gameState === STATE.OVER && <GameOverOverlay score={hud.score} onRetry={handleStart} />}
      {paused && gameState === STATE.PLAY && <PauseOverlay onResume={handleTogglePause} />}
    </div>
  );
}

export default App;

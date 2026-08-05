import { useCallback, useRef, useState } from "react";
import GameCanvas, { type GameCanvasHandle, type HudSnapshot } from "./components/GameCanvas";
import Hud from "./components/Hud";
import StartScreen from "./components/StartScreen";
import GameOverOverlay from "./components/GameOverOverlay";
import { STATE, type GameStateName } from "./engine/entities";
import "./App.css";

function App() {
  const canvasRef = useRef<GameCanvasHandle>(null);
  const [hud, setHud] = useState<HudSnapshot>({ score: 0, level: 1, zaps: 2, lives: 3 });
  const [gameState, setGameState] = useState<GameStateName>(STATE.START);

  const handleStart = useCallback(() => {
    canvasRef.current?.requestStart();
  }, []);

  return (
    <div id="stage">
      <GameCanvas ref={canvasRef} onHud={setHud} onGameState={setGameState} />
      <Hud score={hud.score} level={hud.level} zaps={hud.zaps} lives={hud.lives} />
      {gameState === STATE.START && <StartScreen onStart={handleStart} />}
      {gameState === STATE.OVER && <GameOverOverlay score={hud.score} onRetry={handleStart} />}
    </div>
  );
}

export default App;

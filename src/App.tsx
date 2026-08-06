import { useCallback, useRef, useState } from "react";
import GameCanvas, { type GameCanvasHandle, type HudSnapshot } from "./components/GameCanvas";
import Hud from "./components/Hud";
import StartScreen from "./components/StartScreen";
import GameOverOverlay from "./components/GameOverOverlay";
import TouchControls from "./components/TouchControls";
import { STATE, type GameStateName } from "./engine/wasm";
import { InputManager, isTouchDevice } from "./platform/input";
import { ensureAudio } from "./platform/audio";
import "./App.css";

function App() {
  const canvasRef = useRef<GameCanvasHandle>(null);
  const inputManagerRef = useRef<InputManager>(new InputManager());
  const [hud, setHud] = useState<HudSnapshot>({ score: 0, level: 1, zaps: 2, lives: 3 });
  const [gameState, setGameState] = useState<GameStateName>(STATE.START);
  const [isTouch] = useState(isTouchDevice);

  const handleStart = useCallback(() => {
    ensureAudio();
    canvasRef.current?.requestStart();
  }, []);

  return (
    <div id="stage">
      <GameCanvas
        ref={canvasRef}
        onHud={setHud}
        onGameState={setGameState}
        inputManager={inputManagerRef.current}
      />
      <Hud score={hud.score} level={hud.level} zaps={hud.zaps} lives={hud.lives} />
      {isTouch && <TouchControls inputManager={inputManagerRef.current} />}
      {gameState === STATE.START && <StartScreen onStart={handleStart} />}
      {gameState === STATE.OVER && <GameOverOverlay score={hud.score} onRetry={handleStart} />}
    </div>
  );
}

export default App;

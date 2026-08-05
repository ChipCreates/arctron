interface HudProps {
  score: number;
  level: number;
  zaps: number;
  lives: number;
}

export default function Hud({ score, level, zaps, lives }: HudProps) {
  return (
    <div id="hud">
      <div>SCORE {score}</div>
      <div>LEVEL {level}</div>
      <div className="zap">ZAP {zaps}</div>
      <div className="lives">LIVES {lives}</div>
    </div>
  );
}

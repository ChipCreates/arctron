import type { ReactNode } from "react";
import licenseText from "../../LICENSE?raw";
import talonImg from "../../docs/images/enemy-talon.png";
import bulwarkImg from "../../docs/images/enemy-bulwark.png";
import lancerImg from "../../docs/images/enemy-lancer.png";
import wardenImg from "../../docs/images/enemy-warden.png";
import striderImg from "../../docs/images/enemy-strider.png";
import doubleFireImg from "../../docs/images/power-double-fire.png";
import bonusZapImg from "../../docs/images/power-bonus-zap.png";

interface HelpOverlayProps {
  onClose: () => void;
}

// Shield/ExtraLife/ScoreSurge are original to Arctron (not in the source
// README's pre-existing PNG art), so they get inline SVGs instead — drawn
// with the same shapes as their in-game render.ts equivalents (hexagon,
// plus, sparkle) so the Help entry visually matches what you see in-run.
function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true">
      <polygon
        points="12,2 20,7 20,17 12,22 4,17 4,7"
        fill="none"
        stroke="#ffb020"
        strokeWidth="2"
      />
    </svg>
  );
}

function ExtraLifeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true">
      <path d="M12 3v18M3 12h18" fill="none" stroke="#4dff88" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function ScoreSurgeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true">
      <path
        d="M12 2 L15 9 L22 9 L16.5 13.5 L18.5 21 L12 16.5 L5.5 21 L7.5 13.5 L2 9 L9 9 Z"
        fill="#ffd700"
      />
    </svg>
  );
}

const ENEMIES = [
  { img: talonImg, name: "Talon", points: 150, desc: "Climbs a lane, then hunts you along the rim." },
  { img: bulwarkImg, name: "Bulwark", points: 100, desc: "Splits into two Talons if it reaches the rim unshot." },
  {
    img: lancerImg,
    name: "Lancer",
    points: 50,
    desc: "Plants a permanent spike hazard in its lane while climbing, then sits at the rim as a stationary target that must be shot down.",
  },
  { img: wardenImg, name: "Warden", points: 250, desc: "Armored — takes two hits to destroy — then hunts like a Talon." },
  {
    img: striderImg,
    name: "Strider",
    points: 175,
    desc: "Shifts erratically between adjacent lanes while climbing, then hunts like a Talon once it reaches the rim.",
  },
];

interface PowerUpEntry {
  name: string;
  desc: string;
  img?: string;
  icon?: ReactNode;
}

const POWER_UPS: PowerUpEntry[] = [
  { img: doubleFireImg, name: "Double Fire", desc: "Faster fire rate and a higher bullet cap for 6 seconds." },
  { img: bonusZapImg, name: "Bonus Zap", desc: "+1 zap charge." },
  {
    icon: <ShieldIcon />,
    name: "Shield",
    desc: "Grants a shield charge (if you don't already have one banked) — absorbs your next hit instead of costing a life.",
  },
  { icon: <ExtraLifeIcon />, name: "Extra Life", desc: "+1 life. The rarest drop." },
  { icon: <ScoreSurgeIcon />, name: "Score Surge", desc: "An instant +500 point bonus." },
];

const KEYBOARD_CONTROLS = [
  { key: "◀ ▶ / A D", action: "Move" },
  { key: "Space (or Ctrl)", action: "Fire" },
  { key: "Shift", action: "Zap (screen-clear bomb)" },
  { key: "P / Esc", action: "Pause" },
];

const TOUCH_CONTROLS = [
  { key: "Jog wheel", action: "Trace an arc around it to rotate" },
  { key: "◎ (target) button", action: "Fire" },
  { key: "ZAP button", action: "Zap (screen-clear bomb)" },
];

const MODES = [
  { name: "Casual", speed: "Slower", lives: 4, zaps: 3 },
  { name: "Classic", speed: "Standard", lives: 3, zaps: 2 },
  { name: "Insane", speed: "Faster", lives: 2, zaps: 1 },
];

export default function HelpOverlay({ onClose }: HelpOverlayProps) {
  return (
    <div id="overlay" className="help-overlay" onClick={onClose}>
      <h1>Help</h1>
      <div className="help-content" onClick={(e) => e.stopPropagation()}>
        <section className="help-section">
          <h2>About</h2>
          <p>
            Arctron is an original vector tube shooter. Pilot a marker around the rim of a
            rotating tube, blast enemies climbing out of its center before they reach you, and
            clear each wave's kill quota to advance — the tube reshapes into one of a dozen
            forms (circle, box, star, diamond, spike, triangle, hexagon, cross, gear,
            figure-eight, and two extra-wide shapes on landscape/desktop) as you go.
          </p>
        </section>

        <section className="help-section">
          <h2>Controls</h2>
          <table className="help-kbd-table">
            <caption>Keyboard</caption>
            <tbody>
              {KEYBOARD_CONTROLS.map((c) => (
                <tr key={c.key}>
                  <td className="help-kbd-key">{c.key}</td>
                  <td>{c.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="help-kbd-table">
            <caption>Touch</caption>
            <tbody>
              {TOUCH_CONTROLS.map((c) => (
                <tr key={c.key}>
                  <td className="help-kbd-key">{c.key}</td>
                  <td>{c.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Pausing (P/Esc, or the header's pause icon) opens RESUME / MENU / QUIT, plus SETTINGS
            / ACHIEVEMENTS / HELP. MENU abandons the run back to the start screen; QUIT closes
            the app. On Android, the back button follows the same order automatically: close a
            menu, pause, then quit to the start screen, then exit the app.
          </p>
        </section>

        <section className="help-section">
          <h2>Enemies</h2>
          <div className="help-icon-table">
            {ENEMIES.map((e) => (
              <div className="help-icon-row" key={e.name}>
                <img src={e.img} alt={e.name} className="help-icon-img" width={48} height={48} />
                <div>
                  <div className="help-icon-name">
                    {e.name} <span className="help-icon-points">{e.points} pts</span>
                  </div>
                  <div className="help-icon-desc">{e.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="help-section">
          <h2>Power-ups</h2>
          <p>
            Rare drops from direct-fire kills — zap kills never drop one. Double Fire and Bonus
            Zap are the most common; Score Surge less so; Shield uncommon; Extra Life rarest of
            all.
          </p>
          <div className="help-icon-table">
            {POWER_UPS.map((p) => (
              <div className="help-icon-row" key={p.name}>
                {p.img ? (
                  <img src={p.img} alt={p.name} className="help-icon-img" width={48} height={48} />
                ) : (
                  <div className="help-icon-img help-icon-svg">{p.icon}</div>
                )}
                <div>
                  <div className="help-icon-name">{p.name}</div>
                  <div className="help-icon-desc">{p.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="help-section">
          <h2>Scoring &amp; Tactics</h2>
          <p>
            Chaining direct-fire kills within 2.5 seconds builds a combo streak — every 3 kills
            steps the multiplier up, capping at x5. Taking damage resets it immediately. Zap
            kills don't build or break a combo. Zap clears every enemy on screen instantly but is
            limited per level; any zaps left unused when you clear a level convert to bonus
            points instead of being discarded.
          </p>
        </section>

        <section className="help-section">
          <h2>Modes</h2>
          <table className="help-kbd-table">
            <thead>
              <tr>
                <th>Mode</th>
                <th>Speed</th>
                <th>Lives</th>
                <th>Zaps/level</th>
              </tr>
            </thead>
            <tbody>
              {MODES.map((m) => (
                <tr key={m.name}>
                  <td className="help-kbd-key">{m.name}</td>
                  <td>{m.speed}</td>
                  <td>{m.lives}</td>
                  <td>{m.zaps}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Enemy composition doesn't change between modes, only speed, spawn pacing, lives, and
            zap allotment. Daily Challenge seeds every player with the same run for the day,
            always at Classic tuning. Milestones unlock locally as Achievements.
          </p>
        </section>

        <section className="help-section">
          <h2>License</h2>
          <pre className="help-license">{licenseText}</pre>
        </section>
      </div>
      <button className="achievements-btn" onClick={onClose}>
        BACK
      </button>
    </div>
  );
}

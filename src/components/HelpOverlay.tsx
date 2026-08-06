import licenseText from "../../LICENSE?raw";

interface HelpOverlayProps {
  onClose: () => void;
}

export default function HelpOverlay({ onClose }: HelpOverlayProps) {
  return (
    <div id="overlay" onClick={onClose}>
      <h1>Help</h1>
      <div className="help-content" onClick={(e) => e.stopPropagation()}>
        <section className="help-section">
          <h2>About</h2>
          <p>
            Arctron is an original vector tube shooter. Pilot a marker around the rim of a
            rotating tube, blast enemies climbing out of its center before they reach you,
            and clear each wave to advance through five shifting tube shapes.
          </p>
        </section>

        <section className="help-section">
          <h2>Controls</h2>
          <p>KEYBOARD: ◀ ▶ or A/D to move &middot; SPACE to fire &middot; SHIFT to zap &middot; P/ESC to pause</p>
          <p>TOUCH: swipe the left pad to rotate &middot; ● to fire &middot; ZAP to bomb</p>
          <p>
            Pausing opens RESUME/MENU/QUIT &mdash; MENU abandons the run back to the start
            screen, QUIT closes the app. On Android, the back button does the same thing in
            order: close a menu, pause, then quit to menu.
          </p>
        </section>

        <section className="help-section">
          <h2>Enemies</h2>
          <p>
            <strong>Talon</strong> &mdash; climbs and hunts you along the rim.
            <br />
            <strong>Bulwark</strong> &mdash; splits into two Talons if it reaches the rim
            unshot.
            <br />
            <strong>Lancer</strong> &mdash; plants a permanent spike hazard in its lane while
            climbing, then sits at the rim as a stationary target that must be shot down.
            <br />
            <strong>Warden</strong> &mdash; armored, takes two hits to destroy, hunts like a
            Talon.
            <br />
            <strong>Strider</strong> &mdash; shifts erratically between adjacent lanes while
            climbing, then hunts like a Talon once it reaches the rim.
          </p>
        </section>

        <section className="help-section">
          <h2>Scoring &amp; Tactics</h2>
          <p>
            Chaining kills within a couple of seconds builds a combo multiplier, up to x5
            &mdash; taking damage resets it. Zap clears the screen instantly but is limited
            per level; unused zaps convert to bonus points when you clear a level. Rare
            power-ups drop from kills: Double Fire (faster, more bullets) and Bonus Zap.
          </p>
        </section>

        <section className="help-section">
          <h2>Modes</h2>
          <p>
            CASUAL/CLASSIC/INSANE change enemy speed, spawn pacing, lives, and zap
            allotment. Daily Challenge seeds every player with the same run for the day, at
            Classic tuning. Milestones unlock locally as Achievements.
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

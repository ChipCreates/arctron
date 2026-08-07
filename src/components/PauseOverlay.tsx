interface PauseOverlayProps {
  onResume: () => void;
  onQuitToMenu: () => void;
  onQuitApp: (() => void) | null; // null when the build has no window to close (web/PWA)
  onOpenSettings: () => void;
  onOpenAchievements: () => void;
  onOpenHelp: () => void;
}

export default function PauseOverlay({
  onResume,
  onQuitToMenu,
  onQuitApp,
  onOpenSettings,
  onOpenAchievements,
  onOpenHelp,
}: PauseOverlayProps) {
  return (
    <div id="overlay" onClick={onResume}>
      <h1>PAUSED</h1>
      <div className="start-menu-row" onClick={(e) => e.stopPropagation()}>
        <button className="achievements-btn" onClick={onResume}>
          RESUME
        </button>
        <button className="achievements-btn" onClick={onQuitToMenu}>
          MENU
        </button>
        {onQuitApp && (
          <button className="achievements-btn" onClick={onQuitApp}>
            QUIT
          </button>
        )}
      </div>
      <div className="start-menu-row" onClick={(e) => e.stopPropagation()}>
        <button className="achievements-btn" onClick={onOpenSettings}>
          SETTINGS
        </button>
        <button className="achievements-btn" onClick={onOpenAchievements}>
          ACHIEVEMENTS
        </button>
        <button className="achievements-btn" onClick={onOpenHelp}>
          HELP
        </button>
      </div>
      <div className="big">TAP TO RESUME</div>
    </div>
  );
}

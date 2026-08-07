import { SpeakerIcon, PauseIcon, SettingsIcon, HelpIcon } from "./icons";
import DesktopTabNav, { type DesktopTab } from "./DesktopTabNav";

interface ChromeHeaderProps {
  isTouch: boolean;
  muted: boolean;
  paused: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  activeTab: DesktopTab;
  onTabChange: (tab: DesktopTab) => void;
}

export default function ChromeHeader({
  isTouch,
  muted,
  paused,
  onToggleMute,
  onTogglePause,
  onOpenSettings,
  onOpenHelp,
  activeTab,
  onTabChange,
}: ChromeHeaderProps) {
  return (
    <div className="chrome-header-inner">
      <div className="chrome-brand">
        <span className="chrome-brand-mark" aria-hidden="true">
          &#9670;
        </span>
        <span className="chrome-brand-title">ARCTRON</span>
      </div>
      {!isTouch && <DesktopTabNav active={activeTab} onChange={onTabChange} />}
      <div className="chrome-header-actions">
        <button className="hud-btn hud-icon-btn" onClick={onToggleMute} aria-label={muted ? "Unmute" : "Mute"}>
          <SpeakerIcon muted={muted} />
        </button>
        <button className="hud-btn hud-icon-btn" onClick={onTogglePause} aria-label={paused ? "Resume" : "Pause"}>
          <PauseIcon paused={paused} />
        </button>
        {/* Desktop-only direct shortcuts — mobile keeps its existing MENU
            tab -> PauseOverlay -> SETTINGS/HELP path, no room to spare in a
            smaller header for two more icons there. */}
        {!isTouch && (
          <>
            <button className="hud-btn hud-icon-btn" onClick={onOpenSettings} aria-label="Settings">
              <SettingsIcon />
            </button>
            <button className="hud-btn hud-icon-btn" onClick={onOpenHelp} aria-label="Help">
              <HelpIcon />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

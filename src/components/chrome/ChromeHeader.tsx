import { SpeakerIcon, PauseIcon } from "./icons";
import DesktopTabNav, { type DesktopTab } from "./DesktopTabNav";

interface ChromeHeaderProps {
  isTouch: boolean;
  muted: boolean;
  paused: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
  activeTab: DesktopTab;
  onTabChange: (tab: DesktopTab) => void;
}

export default function ChromeHeader({
  isTouch,
  muted,
  paused,
  onToggleMute,
  onTogglePause,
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
      </div>
    </div>
  );
}

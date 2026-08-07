export type MobileTab = "pilot" | "zap" | "grid";

interface MobileTabBarProps {
  active: MobileTab;
  onChange: (tab: MobileTab) => void;
  onOpenMenu: () => void;
}

const TABS: { key: MobileTab; label: string; icon: string }[] = [
  { key: "pilot", label: "PILOT", icon: "◈" },
  { key: "zap", label: "ZAP", icon: "⚡" },
  { key: "grid", label: "GRID", icon: "▦" },
];

// MENU isn't a `mobileTab` selection — it opens PauseOverlay directly (same
// modal every pause path lands on), so it's rendered outside the TABS map
// with its own onOpenMenu callback instead of an `active` state.
export default function MobileTabBar({ active, onChange, onOpenMenu }: MobileTabBarProps) {
  return (
    <nav className="chrome-mobile-tabbar">
      {TABS.map(({ key, label, icon }) => (
        <button
          key={key}
          className={`chrome-mobile-tab${active === key ? " active" : ""}`}
          onClick={() => onChange(key)}
        >
          <span className="chrome-mobile-tab-icon" aria-hidden="true">
            {icon}
          </span>
          <span className="chrome-mobile-tab-label">{label}</span>
        </button>
      ))}
      <button className="chrome-mobile-tab" onClick={onOpenMenu}>
        <span className="chrome-mobile-tab-icon" aria-hidden="true">
          &#9776;
        </span>
        <span className="chrome-mobile-tab-label">MENU</span>
      </button>
    </nav>
  );
}

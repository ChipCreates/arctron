export type DesktopTab = "hud" | "mission" | "stats";

interface DesktopTabNavProps {
  active: DesktopTab;
  onChange: (tab: DesktopTab) => void;
}

const TABS: { key: DesktopTab; label: string }[] = [
  { key: "hud", label: "HUD" },
  { key: "mission", label: "MISSION" },
  { key: "stats", label: "STATS" },
];

export default function DesktopTabNav({ active, onChange }: DesktopTabNavProps) {
  return (
    <nav className="chrome-tab-nav">
      {TABS.map(({ key, label }) => (
        <button
          key={key}
          className={`chrome-tab-btn${active === key ? " active" : ""}`}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

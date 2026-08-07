interface PilotPanelProps {
  lives: number;
  wardensKilledThisRun: number;
  powerUpsCollectedThisRun: number;
  comboMultiplier: number;
  energy: number;
  shieldCharges: number;
}

// Anchored below the mobile stat row (see .chrome-panel in App.css), never
// a bottom sheet — this is an action game, so a panel opened via the tab
// bar must never cover the jog-wheel or Fire hit zones.
//
// Surfaces the combo-fed shield status here rather than as its own mobile
// tab — PILOT already covers "run stats" conceptually, and a 5th tab would
// be sprawl on a small screen.
export default function PilotPanel({
  lives,
  wardensKilledThisRun,
  powerUpsCollectedThisRun,
  comboMultiplier,
  energy,
  shieldCharges,
}: PilotPanelProps) {
  return (
    <div className="chrome-panel chrome-pilot-panel">
      <div className="chrome-panel-row">
        <span>LIVES</span>
        <span>{lives}</span>
      </div>
      <div className="chrome-panel-row">
        <span>WARDENS DOWN</span>
        <span>{wardensKilledThisRun}</span>
      </div>
      <div className="chrome-panel-row">
        <span>POWER-UPS</span>
        <span>{powerUpsCollectedThisRun}</span>
      </div>
      <div className="chrome-panel-row">
        <span>COMBO</span>
        <span>x{comboMultiplier}</span>
      </div>
      <div className="chrome-panel-row">
        <span>SHIELD</span>
        <span>{shieldCharges > 0 ? "READY" : `${Math.round(energy * 100)}%`}</span>
      </div>
      {/* Same visual language as DesktopRightPanel's ENERGY card — mobile
          previously only had the text readout above, no equivalent bar. */}
      <div className={`energy-bar${shieldCharges > 0 ? " ready" : ""}`}>
        <div className="energy-bar-fill" style={{ width: `${Math.round(energy * 100)}%` }} />
      </div>
    </div>
  );
}

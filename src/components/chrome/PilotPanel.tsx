interface PilotPanelProps {
  lives: number;
  wardensKilledThisRun: number;
  powerUpsCollectedThisRun: number;
  comboMultiplier: number;
}

// Anchored below the mobile stat row (see .chrome-panel in App.css), never
// a bottom sheet — this is an action game, so a panel opened via the tab
// bar must never cover the jog-wheel or Fire hit zones.
export default function PilotPanel({
  lives,
  wardensKilledThisRun,
  powerUpsCollectedThisRun,
  comboMultiplier,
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
    </div>
  );
}

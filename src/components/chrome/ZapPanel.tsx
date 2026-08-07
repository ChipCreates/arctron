interface ZapPanelProps {
  zaps: number;
  doubleFireT: number;
}

// Read-only status, deliberately: firing stays exclusively on the existing
// hold-to-zap button (TouchControls' #btnZap) so there's only one affordance
// for the same action, not two.
export default function ZapPanel({ zaps, doubleFireT }: ZapPanelProps) {
  return (
    <div className="chrome-panel chrome-zap-panel">
      <div className="chrome-panel-row">
        <span>ZAPS READY</span>
        <span>{zaps}</span>
      </div>
      {doubleFireT > 0 && (
        <div className="chrome-panel-row">
          <span>DOUBLE FIRE</span>
          <span>{Math.ceil(doubleFireT)}s</span>
        </div>
      )}
      <p className="chrome-panel-note">Hold the ZAP button to fire.</p>
    </div>
  );
}

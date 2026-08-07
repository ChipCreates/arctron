// TEMPORARY diagnostic bus for the jog-wheel responsiveness investigation —
// delete this file and its two call sites (JogWheel.tsx, GameCanvas.tsx)
// once resolved. A plain mutable module-level object rather than React
// state/props since it's written up to 60x/sec from two different
// components and is purely a debug readout, not app state.
export const jogWheelDebug = {
  touchEvents: 0,
  mouseEvents: 0,
  lastDx: 0,
  totalDx: 0,
  active: false,
};

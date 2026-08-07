import { useState } from "react";
import type { HudSnapshot } from "../GameCanvas";
import type { DifficultyKey } from "../../platform/storage";
import ChromeHeader from "./ChromeHeader";
import MobileStatRow from "./MobileStatRow";
import MobileTabBar, { type MobileTab } from "./MobileTabBar";
import PilotPanel from "./PilotPanel";
import ZapPanel from "./ZapPanel";
import { type DesktopTab } from "./DesktopTabNav";
import { DesktopLeftPanel, DesktopRightPanel } from "./DesktopSidePanels";
import MissionPanel from "./MissionPanel";
import StatsPanel from "./StatsPanel";

interface GameChromeProps {
  isTouch: boolean;
  hud: HudSnapshot;
  paused: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  difficulty: DifficultyKey;
  dailyMode: boolean;
  highScores: Record<DifficultyKey, number>;
  dailyBest: number | null;
  unlockedAchievements: Partial<Record<string, string>>;
}

// Top-level chrome: owns only which tab/panel is selected (pure UI nav
// state, not per-frame — fine under AGENTS.md's no-per-frame-React-state
// rule). Tab selections never pause the sim or touch App.tsx's
// activeOverlay — they're non-modal view-swaps layered over the always-
// ticking canvas, the same pattern AchievementToast already uses safely.
// Rendered as a fragment (not a wrapping div) so #chrome-header/#chrome-
// left/#chrome-right land as direct children of #stage's CSS grid.
export default function GameChrome({
  isTouch,
  hud,
  paused,
  muted,
  onToggleMute,
  onTogglePause,
  onOpenSettings,
  onOpenHelp,
  difficulty,
  dailyMode,
  highScores,
  dailyBest,
  unlockedAchievements,
}: GameChromeProps) {
  const [mobileTab, setMobileTab] = useState<MobileTab>("grid");
  const [desktopTab, setDesktopTab] = useState<DesktopTab>("hud");

  return (
    <>
      <header id="chrome-header">
        <ChromeHeader
          isTouch={isTouch}
          muted={muted}
          paused={paused}
          onToggleMute={onToggleMute}
          onTogglePause={onTogglePause}
          onOpenSettings={onOpenSettings}
          onOpenHelp={onOpenHelp}
          activeTab={desktopTab}
          onTabChange={setDesktopTab}
        />
      </header>

      {isTouch ? (
        <>
          <MobileStatRow
            score={hud.score}
            level={hud.level}
            comboMultiplier={hud.comboMultiplier}
            lives={hud.lives}
            energy={hud.energy}
            shieldCharges={hud.shieldCharges}
          />
          {mobileTab === "pilot" && (
            <PilotPanel
              lives={hud.lives}
              wardensKilledThisRun={hud.wardensKilledThisRun}
              powerUpsCollectedThisRun={hud.powerUpsCollectedThisRun}
              comboMultiplier={hud.comboMultiplier}
              energy={hud.energy}
              shieldCharges={hud.shieldCharges}
            />
          )}
          {mobileTab === "zap" && <ZapPanel zaps={hud.zaps} doubleFireT={hud.doubleFireT} />}
          <MobileTabBar active={mobileTab} onChange={setMobileTab} onOpenMenu={onTogglePause} />
        </>
      ) : (
        <>
          <aside id="chrome-left">
            <DesktopLeftPanel
              score={hud.score}
              comboMultiplier={hud.comboMultiplier}
              zaps={hud.zaps}
              doubleFireT={hud.doubleFireT}
            />
          </aside>
          <aside id="chrome-right">
            <DesktopRightPanel lives={hud.lives} energy={hud.energy} shieldReady={hud.shieldCharges > 0} />
          </aside>
          {desktopTab === "mission" && (
            <MissionPanel
              level={hud.level}
              killsThisLevel={hud.killsThisLevel}
              killsNeeded={hud.killsNeeded}
              difficulty={difficulty}
              dailyMode={dailyMode}
            />
          )}
          {desktopTab === "stats" && (
            <StatsPanel
              score={hud.score}
              wardensKilledThisRun={hud.wardensKilledThisRun}
              powerUpsCollectedThisRun={hud.powerUpsCollectedThisRun}
              highScores={highScores}
              dailyBest={dailyBest}
              unlockedAchievements={unlockedAchievements}
            />
          )}
        </>
      )}
    </>
  );
}

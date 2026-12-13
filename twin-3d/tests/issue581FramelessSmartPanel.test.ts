import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { FloorPlanStudioEngine, parseEeveeInboundMessage } from '../src/eevee';
import {
  HERO_PANEL_EXPAND_BREAKPOINT_PX,
  resolveHudChromeMode,
  shouldCollapseSmartPanelByDefault,
  shouldFadeHideSmartControlPanel,
  shouldHideAllUiControls,
  shouldRenderLegacyHudOverlay,
  shouldRenderSmartControlPanel,
} from '../src/viewer/client3dBootPolicy';
import {
  formatSmartControlStatusSummary,
  isLightSmartPanelTheme,
} from '../src/viewer/SmartControlPanel';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('Issue #581: Frameless Architectural Gallery SmartControlPanel + embed=hero + hud=frameless', () => {
  it('enforces completely frameless container CSS with zero dark box, zero backdrop blur, and 4-theme adaptive contrast', () => {
    const css = readFileSync(resolve(__dirname, '../src/viewer/smartControl.css'), 'utf8');
    expect(css).toContain('background: transparent;');
    expect(css).toContain('border: none;');
    expect(css).toContain('box-shadow: none;');
    expect(css).toContain('backdrop-filter: none;');
    expect(css).toContain('left: 24px;');
    expect(css).toContain('top: 68px;');
    expect(css).toContain('width: 248px;');
    expect(css).toContain('max-height: calc(100vh - 180px);');
    expect(css).toContain('height: 1.5px;');
    expect(css).not.toContain('backdrop-filter: blur(');

    // 4-theme light/dark classification: sunny & mist -> light surface; night & sunset -> dark surface
    expect(isLightSmartPanelTheme('sunny')).toBe(true);
    expect(isLightSmartPanelTheme('mist')).toBe(true);
    expect(isLightSmartPanelTheme('night')).toBe(false);
    expect(isLightSmartPanelTheme('sunset')).toBe(false);
  });

  it('enables SmartControlPanel on embed=hero with desktop >= 1024px expanded and < 1024px collapsed while honoring ui=0/controls=0', () => {
    expect(HERO_PANEL_EXPAND_BREAKPOINT_PX).toBe(1024);

    // embed=hero desktop expands by default; narrow/mobile collapses by default
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'hero', shareMode: 'none', viewportWidth: 1440 })).toBe(false);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'hero', shareMode: 'none', viewportWidth: 1024 })).toBe(false);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'hero', shareMode: 'none', viewportWidth: 1023 })).toBe(true);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'hero', shareMode: 'none', viewportWidth: 390 })).toBe(true);

    // hud=frameless on share also expands on desktop >= 1024px and collapses on mobile < 1024px
    expect(
      shouldCollapseSmartPanelByDefault({
        embedMode: 'share',
        shareMode: 'sandbox',
        hudMode: 'frameless',
        viewportWidth: 1440,
      })
    ).toBe(false);
    expect(
      shouldCollapseSmartPanelByDefault({
        embedMode: 'share',
        shareMode: 'sandbox',
        hudMode: 'frameless',
        viewportWidth: 390,
      })
    ).toBe(true);

    // ui=0 / controls=0 hides all UI controls cleanly
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&ui=0'))).toBe(true);
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&controls=0'))).toBe(true);
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&controls=false'))).toBe(true);
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&view=3d'))).toBe(false);

    expect(shouldRenderSmartControlPanel({ embedMode: 'hero', awaitHostProject: false, hideAllUi: false })).toBe(true);
    expect(shouldRenderSmartControlPanel({ embedMode: 'hero', awaitHostProject: false, hideAllUi: true })).toBe(false);
    expect(shouldRenderSmartControlPanel({ embedMode: 'design', awaitHostProject: true, hideAllUi: false })).toBe(false);
  });

  it('hides legacy boxed HudOverlay when embed=hero or hud=frameless while preserving SmartControlPanel', () => {
    expect(resolveHudChromeMode(new URLSearchParams('embed=share&hud=frameless'))).toBe('frameless');
    expect(resolveHudChromeMode(new URLSearchParams('embed=share&hud=FRAMELESS'))).toBe('frameless');
    expect(resolveHudChromeMode(new URLSearchParams('embed=share'))).toBe('default');

    expect(
      shouldRenderLegacyHudOverlay({
        embedMode: 'hero',
        hudMode: 'default',
        awaitHostProject: false,
        hideAllUi: false,
      })
    ).toBe(false);
    expect(
      shouldRenderLegacyHudOverlay({
        embedMode: 'share',
        hudMode: 'frameless',
        awaitHostProject: false,
        hideAllUi: false,
      })
    ).toBe(false);
    expect(
      shouldRenderLegacyHudOverlay({
        embedMode: 'share',
        hudMode: 'default',
        awaitHostProject: false,
        hideAllUi: false,
      })
    ).toBe(true);
    expect(
      shouldRenderLegacyHudOverlay({
        embedMode: 'standalone',
        hudMode: 'default',
        awaitHostProject: false,
        hideAllUi: true,
      })
    ).toBe(false);
  });

  it('auto-fades SmartControlPanel during 2D blueprint mode and 2D->3D morphing, revealing smoothly in 3D steady state', () => {
    expect(
      shouldFadeHideSmartControlPanel({
        embedMode: 'hero',
        hudMode: 'default',
        viewDimension: '2d',
        isMorphing: false,
        heroInBlueprintOrMorph: false,
      })
    ).toBe(true);
    expect(
      shouldFadeHideSmartControlPanel({
        embedMode: 'hero',
        hudMode: 'default',
        viewDimension: '3d',
        isMorphing: true,
        heroInBlueprintOrMorph: false,
      })
    ).toBe(true);
    expect(
      shouldFadeHideSmartControlPanel({
        embedMode: 'hero',
        hudMode: 'default',
        viewDimension: '3d',
        isMorphing: false,
        heroInBlueprintOrMorph: true,
      })
    ).toBe(true);
    expect(
      shouldFadeHideSmartControlPanel({
        embedMode: 'hero',
        hudMode: 'default',
        viewDimension: '3d',
        isMorphing: false,
        heroInBlueprintOrMorph: false,
      })
    ).toBe(false);
    expect(
      shouldFadeHideSmartControlPanel({
        embedMode: 'share',
        hudMode: 'frameless',
        viewDimension: '2d',
        isMorphing: false,
        heroInBlueprintOrMorph: false,
      })
    ).toBe(true);
    expect(
      shouldFadeHideSmartControlPanel({
        embedMode: 'share',
        hudMode: 'frameless',
        viewDimension: '3d',
        isMorphing: false,
        heroInBlueprintOrMorph: false,
      })
    ).toBe(false);
  });

  it('handles host postMessage controls including eevee:toggle_smart_panel, eevee:set_hud_mode, weather, solarHour, apply_scene, and toggle_wifi', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
      initialTheme: 'night',
      initialWifiCoverageVisible: true,
    });

    expect(parseEeveeInboundMessage({ kind: 'eevee:toggle_smart_panel' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:toggle_smart_panel', collapsed: true }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_hud_mode', hud: 'frameless' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_weather', weather: 'rain' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_solar_hour', solarHour: 13.5 }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:apply_scene', sceneId: 'cinema' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:toggle_wifi' }).ok).toBe(true);

    engine.receiveRawMessage({ kind: 'eevee:set_hud_mode', hud: 'frameless' });
    expect(engine.getSnapshot().hudModeOverride).toBe('frameless');

    engine.receiveRawMessage({ kind: 'eevee:toggle_smart_panel', collapsed: true });
    expect(engine.getSnapshot().smartPanelToggleRequest).toEqual({ seq: 1, collapsed: true });

    engine.receiveRawMessage({ kind: 'eevee:toggle_smart_panel' });
    expect(engine.getSnapshot().smartPanelToggleRequest).toEqual({ seq: 2, collapsed: undefined });

    engine.receiveRawMessage({ kind: 'eevee:set_weather', weather: 'snow' });
    expect(engine.getSnapshot().weather).toBe('snow');

    engine.receiveRawMessage({ kind: 'eevee:set_solar_hour', solarHour: 11.2 });
    expect(engine.getSnapshot().solarHour).toBe(11.2);
    expect(engine.getSnapshot().theme).toBe('sunny');

    engine.receiveRawMessage({ kind: 'eevee:apply_scene', sceneId: 'cinema' });
    expect(engine.getSnapshot().smartState.activeScene).toBe('cinema');
    expect(formatSmartControlStatusSummary(engine.getSnapshot().smartState)).toContain('家庭影院');

    engine.receiveRawMessage({ kind: 'eevee:toggle_wifi' });
    expect(engine.getSnapshot().wifiCoverageVisible).toBe(false);
    engine.receiveRawMessage({ kind: 'eevee:toggle_wifi', visible: true });
    expect(engine.getSnapshot().wifiCoverageVisible).toBe(true);

    engine.dispose();
  });
});

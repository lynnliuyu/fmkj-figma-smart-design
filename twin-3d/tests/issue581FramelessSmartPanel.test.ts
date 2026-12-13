import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { FloorPlanStudioEngine, MockLocalTransport, parseEeveeInboundMessage } from '../src/eevee';
import {
  HERO_PANEL_EXPAND_BREAKPOINT_PX,
  resolveHudChromeMode,
  shouldCollapseSmartPanelByDefault,
  shouldFadeHideSmartControlPanel,
  shouldHideAllUiControls,
  shouldHideOwnSmartPanelTrigger,
  shouldRenderLegacyHudOverlay,
  shouldRenderSmartControlPanel,
} from '../src/viewer/client3dBootPolicy';
import {
  SMART_PANEL_TABS,
  SmartControlPanel,
  formatSmartControlStatusSummary,
  isLightSmartPanelTheme,
} from '../src/viewer/SmartControlPanel';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const NOOP = () => {};

function renderPanelHtml(
  engine: FloorPlanStudioEngine,
  overrides: Partial<React.ComponentProps<typeof SmartControlPanel>> = {}
): string {
  const snap = engine.getSnapshot();
  return renderToStaticMarkup(
    React.createElement(SmartControlPanel, {
      compiled: snap.compiled,
      smartState: snap.smartState,
      theme: snap.theme,
      activeRoomId: 'all',
      onSelectRoom: NOOP,
      onToggleLightStrip: NOOP,
      onChangeLightStrip: NOOP,
      onToggleAllLights: NOOP,
      onToggleLight: NOOP,
      onChangeLight: NOOP,
      onChangeCurtain: NOOP,
      onToggleAllCurtains: NOOP,
      onToggleAc: NOOP,
      onChangeAc: NOOP,
      onToggleFloorHeating: NOOP,
      onChangeFloorHeatingTemp: NOOP,
      onToggleAllFloorHeating: NOOP,
      onToggleTv: NOOP,
      onSetArmMode: NOOP,
      onToggleLock: NOOP,
      onToggleCamera: NOOP,
      onClearAlert: NOOP,
      onChangeGarageDoor: NOOP,
      onToggleEvCharger: NOOP,
      ...overrides,
    })
  );
}

describe('Issue #581 / #589: Right-Anchored Ultra-Minimal Frameless SmartControlPanel + Unified Host Rail', () => {
  it('enforces right-anchored frameless CSS with zero dark box, zero backdrop blur, and 4-theme adaptive contrast', () => {
    const css = readFileSync(resolve(__dirname, '../src/viewer/smartControl.css'), 'utf8');
    expect(css).toContain('background: transparent;');
    expect(css).toContain('border: none;');
    expect(css).toContain('box-shadow: none;');
    expect(css).toContain('backdrop-filter: none;');
    expect(css).toContain('left: auto;');
    expect(css).toContain('right: 24px;');
    expect(css).toContain('top: 112px;');
    expect(css).toContain('width: 256px;');
    expect(css).toContain('height: 1.5px;');
    expect(css).not.toContain('left: 24px;');
    expect(css).not.toContain('backdrop-filter: blur(');
    expect(css).not.toContain('.sh-car-home');
    expect(css).not.toContain('.sh-scene-strip');
    expect(css).not.toContain('.sh-energy-hero');

    // 4-theme light/dark classification: sunny & mist -> light surface; night & sunset -> dark surface
    expect(isLightSmartPanelTheme('sunny')).toBe(true);
    expect(isLightSmartPanelTheme('mist')).toBe(true);
    expect(isLightSmartPanelTheme('night')).toBe(false);
    expect(isLightSmartPanelTheme('sunset')).toBe(false);
  });

  it('defaults SmartControlPanel to collapsed and hides own trigger on embed=hero / hud=frameless while keeping standalone right-edge control', () => {
    expect(HERO_PANEL_EXPAND_BREAKPOINT_PX).toBe(1024);

    // #589: embed=hero & hud=frameless start collapsed on ALL viewports (controlled by host right rail)
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'hero', shareMode: 'none', viewportWidth: 1440 })).toBe(true);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'hero', shareMode: 'none', viewportWidth: 390 })).toBe(true);
    expect(
      shouldCollapseSmartPanelByDefault({
        embedMode: 'share',
        shareMode: 'sandbox',
        hudMode: 'frameless',
        viewportWidth: 1440,
      })
    ).toBe(true);
    expect(
      shouldCollapseSmartPanelByDefault({
        embedMode: 'standalone',
        shareMode: 'none',
        viewportWidth: 1440,
      })
    ).toBe(false);
    expect(
      shouldCollapseSmartPanelByDefault({
        embedMode: 'standalone',
        shareMode: 'none',
        viewportWidth: 390,
      })
    ).toBe(true);

    // Host rail owns the trigger on embed=hero and hud=frameless -> no duplicate trigger button
    expect(shouldHideOwnSmartPanelTrigger({ embedMode: 'hero', hudMode: 'default' })).toBe(true);
    expect(shouldHideOwnSmartPanelTrigger({ embedMode: 'share', hudMode: 'frameless' })).toBe(true);
    expect(shouldHideOwnSmartPanelTrigger({ embedMode: 'standalone', hudMode: 'default' })).toBe(false);
    expect(shouldHideOwnSmartPanelTrigger({ embedMode: 'design', hudMode: 'default' })).toBe(false);

    // ui=0 / controls=0 hides all UI controls cleanly
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&ui=0'))).toBe(true);
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&controls=0'))).toBe(true);
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&controls=false'))).toBe(true);
    expect(shouldHideAllUiControls(new URLSearchParams('embed=hero&view=3d'))).toBe(false);

    expect(shouldRenderSmartControlPanel({ embedMode: 'hero', awaitHostProject: false, hideAllUi: false })).toBe(true);
    expect(shouldRenderSmartControlPanel({ embedMode: 'hero', awaitHostProject: false, hideAllUi: true })).toBe(false);
    expect(shouldRenderSmartControlPanel({ embedMode: 'design', awaitHostProject: true, hideAllUi: false })).toBe(false);
  });

  it('renders zero DOM when collapsed with hideOwnTrigger=true, and renders minimal 2 tabs (灯光/设备) with zero 人车家/场景/能耗 modules', () => {
    const engine110 = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
      initialTheme: 'night',
    });

    expect(SMART_PANEL_TABS.map((t) => t.label)).toEqual(['灯光', '设备']);

    // embed=hero collapsed -> zero trigger button in iframe
    expect(renderPanelHtml(engine110, { collapsed: true, hideOwnTrigger: true })).toBe('');
    // standalone collapsed -> single right-edge frameless trigger
    const standaloneCollapsed = renderPanelHtml(engine110, { collapsed: true, hideOwnTrigger: false });
    expect(standaloneCollapsed).toContain('data-action="smart-panel-toggle"');
    expect(standaloneCollapsed).toContain('智控');

    // expanded -> only 灯光 / 设备 tabs, 全开 / 全关, zero redundant scene grid / energy / design-mode / 人车家
    const expanded110 = renderPanelHtml(engine110, { collapsed: false, hideOwnTrigger: true });
    expect(expanded110).toContain('data-tab="lighting"');
    expect(expanded110).toContain('data-tab="devices"');
    expect(expanded110).toContain('全开');
    expect(expanded110).toContain('全关');
    expect(expanded110).not.toMatch(/人\s*·?\s*车\s*·?\s*家|car-home-ecosystem|照明方案|空调方案|能耗|分时用电/);
    expect(expanded110).not.toContain('sh-scene-strip');

    // 180㎡ villa expanded -> zero 人车家 standalone module anywhere
    const engine180 = new FloorPlanStudioEngine({
      initialPlan: VILLA_GARAGE_180_PLAN,
      initialScene: 'home',
      initialTheme: 'night',
    });
    const expanded180 = renderPanelHtml(engine180, { collapsed: false, hideOwnTrigger: true });
    expect(expanded180).not.toMatch(/人\s*·?\s*车\s*·?\s*家|car-home-ecosystem|在库待命|闭门安全预温/);

    const panelSrc = readFileSync(resolve(__dirname, '../src/viewer/SmartControlPanel.tsx'), 'utf8');
    expect(panelSrc).not.toMatch(/人\s*·?\s*车\s*·?\s*家|car-home-ecosystem/);
    expect(panelSrc).toContain('data-device-kind="garage-door"');
    expect(panelSrc).toContain('data-device-kind="ev-charger"');

    engine110.dispose();
    engine180.dispose();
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

  it('handles bidirectional smart panel protocol (eevee:set_smart_panel_open & eevee:smart_panel_state) plus existing host controls', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
      initialTheme: 'night',
      initialWifiCoverageVisible: true,
    });
    const transport = new MockLocalTransport();
    engine.connectTransport(transport);

    expect(parseEeveeInboundMessage({ kind: 'eevee:set_smart_panel_open', open: true }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_smart_panel_open', open: false }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:toggle_smart_panel' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:toggle_smart_panel', collapsed: true }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_hud_mode', hud: 'frameless' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_weather', weather: 'rain' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_solar_hour', solarHour: 13.5 }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:apply_scene', sceneId: 'cinema' }).ok).toBe(true);
    expect(parseEeveeInboundMessage({ kind: 'eevee:toggle_wifi' }).ok).toBe(true);

    engine.receiveRawMessage({ kind: 'eevee:set_smart_panel_open', open: true });
    expect(engine.getSnapshot().smartPanelToggleRequest).toEqual({ seq: 1, collapsed: false });

    engine.receiveRawMessage({ kind: 'eevee:set_smart_panel_open', open: false });
    expect(engine.getSnapshot().smartPanelToggleRequest).toEqual({ seq: 2, collapsed: true });

    engine.notifySmartPanelState(true);
    engine.notifySmartPanelState(false);
    const panelStateMsgs = transport.sentMessages.filter((m) => m.kind === 'eevee:smart_panel_state');
    expect(panelStateMsgs).toEqual([
      { protocol: '1.0', kind: 'eevee:smart_panel_state', open: true },
      { protocol: '1.0', kind: 'eevee:smart_panel_state', open: false },
    ]);

    engine.receiveRawMessage({ kind: 'eevee:set_hud_mode', hud: 'frameless' });
    expect(engine.getSnapshot().hudModeOverride).toBe('frameless');

    engine.receiveRawMessage({ kind: 'eevee:toggle_smart_panel', collapsed: true });
    expect(engine.getSnapshot().smartPanelToggleRequest).toEqual({ seq: 3, collapsed: true });

    engine.receiveRawMessage({ kind: 'eevee:toggle_smart_panel' });
    expect(engine.getSnapshot().smartPanelToggleRequest).toEqual({ seq: 4, collapsed: undefined });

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

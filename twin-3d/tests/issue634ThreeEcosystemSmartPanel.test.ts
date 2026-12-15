import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { FloorPlanStudioEngine } from '../src/eevee';
import {
  DEFAULT_SMART_PANEL_STYLE,
  loadSmartPanelStyle,
  parseSmartPanelStyle,
  saveSmartPanelStyle,
  SMART_PANEL_STYLE_STORAGE_KEY,
  SMART_PANEL_STYLES,
  SmartControlPanel,
  type ControlDomainTab,
  type SmartPanelEcoStyle,
} from '../src/viewer/SmartControlPanel';
import { SmartPanelEcoBody } from '../src/viewer/SmartPanelEcoBody';
import {
  computeAverageHumidity,
  computeAverageIndoorTemp,
  getAirPurifiers,
  type SmartPanelViewModel,
} from '../src/viewer/smartPanelShared';

const NOOP = () => {};

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

/** 递归查找 React 元素树中满足断言的所有元素，便于在 Node 环境下直接触发真实交互回调 */
function collectElements(
  node: unknown,
  predicate: (el: React.ReactElement<Record<string, unknown>>) => boolean,
  out: Array<React.ReactElement<Record<string, unknown>>> = []
): Array<React.ReactElement<Record<string, unknown>>> {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, predicate, out);
    return out;
  }
  if (React.isValidElement<Record<string, unknown>>(node)) {
    if (predicate(node)) out.push(node);
    if (typeof node.type === 'function') {
      const rendered = (node.type as (props: Record<string, unknown>) => React.ReactNode)(node.props);
      collectElements(rendered, predicate, out);
    }
    const children = node.props?.children as React.ReactNode;
    if (children) collectElements(children, predicate, out);
  }
  return out;
}

function buildViewModel(
  engine: FloorPlanStudioEngine,
  overrides: Partial<SmartPanelViewModel> = {}
): SmartPanelViewModel {
  const snap = engine.getSnapshot();
  const roomMetricById = new Map(snap.compiled.roomMetrics.map((r) => [r.id, r]));
  const litLightsCount = snap.smartState.lights.filter((l) => l.on).length;
  const litStripsCount = snap.smartState.lightStrips.filter((s) => s.on).length;
  const totalLightUnits = snap.smartState.lights.length + snap.smartState.lightStrips.length;
  const litTotalUnits = litLightsCount + litStripsCount;
  const litRoomsCount = new Set(snap.smartState.lights.filter((l) => l.on).map((l) => l.roomId)).size;
  const activeFloorHeatingCount = snap.smartState.floorHeating.filter((f) => f.on).length;
  return {
    compiled: snap.compiled,
    smartState: snap.smartState,
    activeTab: 'overview',
    onChangeTab: NOOP,
    roomMetricById,
    focusedRoomName: null,
    readOnly: false,
    pendingCount: 0,
    litLightsCount,
    litStripsCount,
    totalLightUnits,
    litTotalUnits,
    litRoomsCount,
    allLightsOn: totalLightUnits > 0 && litTotalUnits === totalLightUnits,
    allLightsOff: litTotalUnits === 0,
    focusedLightId: null,
    focusedStripId: null,
    setFocusedLightId: NOOP,
    setFocusedStripId: NOOP,
    activeFloorHeatingCount,
    allFloorHeatingOn:
      snap.smartState.floorHeating.length > 0 && activeFloorHeatingCount === snap.smartState.floorHeating.length,
    allCurtainsOpen: snap.smartState.curtains.every((c) => c.openPercent >= 95),
    allCurtainsClosed: snap.smartState.curtains.every((c) => c.openPercent <= 0),
    avgIndoorTempC: computeAverageIndoorTemp(snap.smartState),
    avgHumidityPct: computeAverageHumidity(snap.smartState),
    airPurifiers: getAirPurifiers(snap.smartState),
    wifiCoverageVisible: snap.wifiCoverageVisible,
    translucentMode: snap.translucentMode,
    onSelectRoom: NOOP,
    onApplyScene: NOOP,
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
    onToggleAppliance: NOOP,
    onToggleWifiCoverage: NOOP,
    onToggleTranslucent: NOOP,
    onToggleTv: NOOP,
    onSetArmMode: NOOP,
    onToggleLock: NOOP,
    onToggleCamera: NOOP,
    onChangeGarageDoor: NOOP,
    onToggleEvCharger: NOOP,
    ...overrides,
  };
}

describe('Issue #634 / #636: 1:1 Authentic Mi Home, Apple Home & Home Assistant Smart Panels', () => {
  it('parses, persists, and safely falls back on invalid or throwing localStorage values', () => {
    expect(SMART_PANEL_STYLES.map((s) => s.id)).toEqual(['mihome', 'applehome', 'ha']);
    expect(SMART_PANEL_STYLES.map((s) => s.label)).toEqual(['米家', 'Apple Home', 'HA']);

    expect(parseSmartPanelStyle('mihome')).toBe('mihome');
    expect(parseSmartPanelStyle('AppleHome')).toBe('applehome');
    expect(parseSmartPanelStyle(' HA ')).toBe('ha');
    expect(parseSmartPanelStyle('invalid_theme')).toBe(DEFAULT_SMART_PANEL_STYLE);
    expect(parseSmartPanelStyle(null)).toBe(DEFAULT_SMART_PANEL_STYLE);
    expect(parseSmartPanelStyle(123)).toBe(DEFAULT_SMART_PANEL_STYLE);

    const store = createMemoryStorage();
    expect(loadSmartPanelStyle(DEFAULT_SMART_PANEL_STYLE, store)).toBe(DEFAULT_SMART_PANEL_STYLE);

    saveSmartPanelStyle('applehome', store);
    expect(store.dump()[SMART_PANEL_STYLE_STORAGE_KEY]).toBe('applehome');
    expect(loadSmartPanelStyle(DEFAULT_SMART_PANEL_STYLE, store)).toBe('applehome');

    saveSmartPanelStyle('ha', store);
    expect(loadSmartPanelStyle(DEFAULT_SMART_PANEL_STYLE, store)).toBe('ha');

    // Corrupt storage value safely downgrades
    const corruptStore = createMemoryStorage({ [SMART_PANEL_STYLE_STORAGE_KEY]: '{"bad":true}' });
    expect(loadSmartPanelStyle('mihome', corruptStore)).toBe('mihome');

    // Throwing storage (private browsing / restricted sandbox) never throws
    const throwingStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(loadSmartPanelStyle('applehome', throwingStore)).toBe('applehome');
    expect(() => saveSmartPanelStyle('ha', throwingStore)).not.toThrow();
  });

  it('renders 1:1 authentic official App structures with slim single-row top switcher (no legacy double header)', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
      initialTheme: 'night',
    });
    const snap = engine.getSnapshot();
    const baseProps: React.ComponentProps<typeof SmartControlPanel> = {
      compiled: snap.compiled,
      smartState: snap.smartState,
      theme: 'night',
      activeRoomId: 'all',
      onSelectRoom: NOOP,
      onApplyScene: NOOP,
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
      onToggleAppliance: NOOP,
      wifiCoverageVisible: true,
      onToggleWifiCoverage: NOOP,
      translucentMode: true,
      onToggleTranslucent: NOOP,
      onToggleTv: NOOP,
      onSetArmMode: NOOP,
      onToggleLock: NOOP,
      onToggleCamera: NOOP,
      onClearAlert: NOOP,
      collapsed: false,
      hideOwnTrigger: true,
    };

    // 1. Mi Home inside Titanium iPhone Frame + floating switcher above bezel
    const miNight = renderToStaticMarkup(
      React.createElement(SmartControlPanel, { ...baseProps, ecoStyle: 'mihome', theme: 'night' })
    );
    expect(miNight).toContain('data-eco-style="mihome"');
    expect(miNight).toContain('data-tone="dark"');
    expect(miNight).toContain('sh-phone-float-bar');
    expect(miNight).toContain('data-slot="iphone-device-frame"');
    expect(miNight).toContain('data-slot="iphone-screen"');
    expect(miNight).toContain('data-slot="ios-status-bar"');
    expect(miNight).toContain('data-slot="ios-dynamic-island"');
    expect(miNight).toContain('9:41');
    expect(miNight).toContain('data-slot="ios-home-indicator"');
    expect(miNight.indexOf('sh-phone-float-bar')).toBeLessThan(miNight.indexOf('sh-iphone-frame'));
    expect(miNight).not.toContain('sh-header-dot');
    expect(miNight).toContain('我的家');
    expect(miNight).toContain('sh-mi-stat-grid');
    expect(miNight).toContain('sh-mi-scene-card');
    expect(miNight).toContain('sh-mi-alloff-btn');
    expect(miNight).toContain('sh-mi-room-card');
    expect(miNight).toContain('data-device-kind="wifi"');
    expect(miNight).toContain('data-device-kind="wall-translucent"');

    // 2. Apple Home: oval dark glass category pills + scenes + Bento 2x2/2x1 grid + 3-icon frosted bottom tabbar
    const appleDay = renderToStaticMarkup(
      React.createElement(SmartControlPanel, { ...baseProps, ecoStyle: 'applehome', theme: 'sunny' })
    );
    expect(appleDay).toContain('data-eco-style="applehome"');
    expect(appleDay).toContain('data-tone="light"');
    expect(appleDay).toContain('我的家');
    expect(appleDay).toContain('sh-ah-cat-strip');
    expect(appleDay).toContain('sh-ah-scene-bar');
    expect(appleDay).toContain('sh-ah-bento');
    expect(appleDay).toContain('sh-ah-bento-big');
    expect(appleDay).toContain('sh-ah-orb is-yellow');
    expect(appleDay).toContain('sh-ah-tabbar');

    // 3. Home Assistant: HA Blue appbar + native badges + Tile cards + thick rounded sliders + mini sparkline card
    const haNight = renderToStaticMarkup(
      React.createElement(SmartControlPanel, { ...baseProps, ecoStyle: 'ha', theme: 'night' })
    );
    expect(haNight).toContain('data-eco-style="ha"');
    expect(haNight).toContain('sh-ha-appbar');
    expect(haNight).toContain('Home Assistant');
    expect(haNight).toContain('data-slot="ha-chips-bar"');
    expect(haNight).toContain('sh-ha-tile');
    expect(haNight).toContain('sh-ha-thick-slider');
    expect(haNight).toContain('sh-ha-sparkline');

    // Verify all 3 tabs render cleanly for all 3 styles
    const styles: SmartPanelEcoStyle[] = ['mihome', 'applehome', 'ha'];
    const tabs: ControlDomainTab[] = ['overview', 'lighting', 'devices'];
    for (const style of styles) {
      for (const tab of tabs) {
        const html = renderToStaticMarkup(
          React.createElement(SmartControlPanel, { ...baseProps, ecoStyle: style, initialTab: tab })
        );
        expect(html).toContain(`data-eco-style="${style}"`);
        expect(html).toContain(`data-panel-tab="${tab}"`);
      }
    }

    engine.dispose();
  });

  it('invokes real 3D control callbacks (light, curtain, AC, floor heating, purifier, Wi-Fi, wall, scenes) in all 3 ecosystem views', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: VILLA_GARAGE_180_PLAN,
      initialScene: 'home',
      initialTheme: 'night',
      initialWifiCoverageVisible: true,
      initialTranslucent: true,
    });

    const styles: SmartPanelEcoStyle[] = ['mihome', 'applehome', 'ha'];

    for (const ecoStyle of styles) {
      const spies = {
        onApplyScene: vi.fn(),
        onToggleAllLights: vi.fn(),
        onToggleLight: vi.fn(),
        onToggleAllCurtains: vi.fn(),
        onChangeCurtain: vi.fn(),
        onToggleAc: vi.fn(),
        onToggleAllFloorHeating: vi.fn(),
        onToggleAppliance: vi.fn(),
        onToggleWifiCoverage: vi.fn(),
        onToggleTranslucent: vi.fn(),
        onChangeGarageDoor: vi.fn(),
        onToggleEvCharger: vi.fn(),
      };

      // Overview tab interactive controls: verify ALL 5 core whole-house scenes (Issue #655)
      const overviewVm = buildViewModel(engine, { activeTab: 'overview', ...spies });
      const overviewTree = SmartPanelEcoBody({ ecoStyle, vm: overviewVm });

      const expectedScenes = ['home', 'away', 'bright', 'cinema', 'night'] as const;
      for (const sceneId of expectedScenes) {
        const sceneBtn = collectElements(overviewTree, (el) => el.props['data-scene-id'] === sceneId)[0];
        expect(sceneBtn, `${ecoStyle} must expose scene ${sceneId}`).toBeDefined();
        (sceneBtn.props.onClick as () => void)();
        expect(spies.onApplyScene).toHaveBeenCalledWith(sceneId);
      }

      const lightControl = collectElements(overviewTree, (el) => el.props['data-device-kind'] === 'light')[0];
      expect(lightControl).toBeDefined();
      (lightControl.props.onClick as () => void)();
      expect(spies.onToggleAllLights.mock.calls.length + spies.onToggleLight.mock.calls.length).toBeGreaterThan(0);

      const curtainControl = collectElements(overviewTree, (el) => el.props['data-device-kind'] === 'curtain')[0];
      expect(curtainControl).toBeDefined();
      (curtainControl.props.onClick as () => void)();
      expect(spies.onToggleAllCurtains.mock.calls.length + spies.onChangeCurtain.mock.calls.length).toBeGreaterThan(0);

      const wifiControl = collectElements(overviewTree, (el) => el.props['data-device-kind'] === 'wifi')[0];
      expect(wifiControl).toBeDefined();
      (wifiControl.props.onClick as () => void)();
      expect(spies.onToggleWifiCoverage).toHaveBeenCalledTimes(1);

      const wallControl = collectElements(
        overviewTree,
        (el) => el.props['data-device-kind'] === 'wall-translucent'
      )[0];
      expect(wallControl).toBeDefined();
      (wallControl.props.onClick as () => void)();
      expect(spies.onToggleTranslucent).toHaveBeenCalledTimes(1);

      const purifierControl = collectElements(
        overviewTree,
        (el) => el.props['data-device-kind'] === 'air-purifier'
      )[0];
      expect(purifierControl).toBeDefined();
      (purifierControl.props.onClick as () => void)();
      expect(spies.onToggleAppliance).toHaveBeenCalledTimes(1);

      // Devices tab villa controls (garage door + EV charger)
      const devicesVm = buildViewModel(engine, { activeTab: 'devices', ...spies });
      const devicesTree = SmartPanelEcoBody({ ecoStyle, vm: devicesVm });

      const garageControl = collectElements(devicesTree, (el) => el.props['data-device-kind'] === 'garage-door')[0];
      expect(garageControl).toBeDefined();
      (garageControl.props.onClick as () => void)();
      expect(spies.onChangeGarageDoor).toHaveBeenCalledTimes(1);

      const evControl = collectElements(devicesTree, (el) => el.props['data-device-kind'] === 'ev-charger')[0];
      expect(evControl).toBeDefined();
      (evControl.props.onClick as () => void)();
      expect(spies.onToggleEvCharger).toHaveBeenCalledTimes(1);
    }

    engine.dispose();
  });
});

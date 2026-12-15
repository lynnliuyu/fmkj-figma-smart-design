import React, { useEffect, useMemo, useState } from 'react';
import { Siren, Smartphone, X } from 'lucide-react';
import type { AcDesignMode, CompiledFloorPlan, LightingDesignMode, StudioTheme } from '../core/types';
import type { EeveeQuoteContext } from '../eevee';
import type { AcMode, SecurityArmMode, SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';
import { SmartPanelEcoBody } from './SmartPanelEcoBody';
import {
  ARM_MODE_SUMMARY,
  computeAverageHumidity,
  computeAverageIndoorTemp,
  getAirPurifiers,
  SMART_PANEL_TABS,
  stopEvent,
  type ControlDomainTab,
  type SmartPanelViewModel,
} from './smartPanelShared';
import {
  DEFAULT_SMART_PANEL_STYLE,
  loadSmartPanelStyle,
  parseSmartPanelStyle,
  saveSmartPanelStyle,
  SMART_PANEL_STYLE_STORAGE_KEY,
  SMART_PANEL_STYLES,
  type SmartPanelEcoStyle,
} from './smartPanelStyle';
import './smartControl.css';

export {
  DEFAULT_SMART_PANEL_STYLE,
  loadSmartPanelStyle,
  parseSmartPanelStyle,
  saveSmartPanelStyle,
  SMART_PANEL_STYLE_STORAGE_KEY,
  SMART_PANEL_STYLES,
  SMART_PANEL_TABS,
};
export type { ControlDomainTab, SmartPanelEcoStyle };

export interface SmartControlPanelProps {
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  theme?: StudioTheme;
  hidden?: boolean;
  /** 嵌入首页 / 无框分享页时由宿主右侧纵列统一开关，隐藏面板自带折叠按钮，杜绝双入口 */
  hideOwnTrigger?: boolean;
  activeRoomId: string | 'all';
  onSelectRoom: (roomId: string | 'all') => void;
  onApplyScene?: (sceneId: SmartSceneId) => void;
  onChangeLightingDesignMode?: (mode: LightingDesignMode) => void;
  onChangeAcDesignMode?: (mode: AcDesignMode) => void;
  onToggleLightStrip: (stripId: string) => void;
  onChangeLightStrip: (stripId: string, patch: { brightness?: number; kelvin?: number }) => void;
  onToggleAllLights: (on: boolean) => void;
  onToggleLight: (lightId: string) => void;
  onChangeLight: (lightId: string, patch: { brightness?: number; kelvin?: number }) => void;
  onChangeCurtain: (curtainId: string, openPercent: number) => void;
  onToggleAllCurtains: (openPercent: number) => void;
  onToggleAc: (acId: string) => void;
  onChangeAc: (acId: string, patch: { targetTemp?: number; mode?: AcMode }) => void;
  onToggleFloorHeating: (zoneId: string) => void;
  onChangeFloorHeatingTemp: (zoneId: string, targetTemp: number) => void;
  onToggleAllFloorHeating: (on: boolean) => void;
  onToggleFloorHeatingPipeVisible?: (visible: boolean) => void;
  onToggleAppliance?: (applianceId: string) => void;
  wifiCoverageVisible?: boolean;
  onToggleWifiCoverage?: () => void;
  translucentMode?: boolean;
  onToggleTranslucent?: () => void;
  onToggleTv: (tvId: string) => void;
  onSetArmMode: (mode: SecurityArmMode) => void;
  onToggleLock: (lockId: string) => void;
  onToggleContact?: (contactId: string) => void;
  onToggleCamera: (cameraId: string) => void;
  onTogglePresence?: (presenceId: string) => void;
  onToggleHazardAlert?: (hazardId?: string) => void;
  onClearAlert: () => void;
  onChangeGarageDoor?: (doorId: string, openPercent: number) => void;
  onToggleEvCharger?: (chargerId: string, powerKw?: number) => void;
  onVehicleArrive?: (vehicleId: string) => void;
  onVehicleDepart?: (vehicleId: string) => void;
  onVehiclePrecondition?: (vehicleId: string, mode: 'off' | 'cooling' | 'heating', targetTempC?: number) => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** 可选：受控或默认生态风格（米家 / Apple Home / HA） */
  ecoStyle?: SmartPanelEcoStyle;
  defaultEcoStyle?: SmartPanelEcoStyle;
  onEcoStyleChange?: (style: SmartPanelEcoStyle) => void;
  initialTab?: ControlDomainTab;
  readOnly?: boolean;
  sandboxMode?: boolean;
  quoteContext?: EeveeQuoteContext | null;
  pendingCount?: number;
}

export const ACTIVE_SCENE_STATUS_LABEL: Record<SmartSceneId, string> = {
  home: '归家欢迎',
  warm_vibe: '暖居氛围',
  soft_glow: '柔光氛围',
  cinema: '家庭影院',
  bright: '亲友会客',
  night: '柔和起夜',
  away: '离家布防',
};

export function formatSmartControlStatusSummary(
  smartState: Pick<SmartHomeState, 'activeScene' | 'lights' | 'security'>
): string {
  const litLightsCount = smartState.lights.filter((l) => l.on).length;
  const modeLabel =
    smartState.activeScene !== 'custom'
      ? ACTIVE_SCENE_STATUS_LABEL[smartState.activeScene]
      : ARM_MODE_SUMMARY[smartState.security.armMode];
  return `灯 ${litLightsCount} 开 · ${modeLabel}`;
}

export function isLightSmartPanelTheme(theme: StudioTheme): boolean {
  return theme === 'sunny' || theme === 'mist';
}

export const SmartControlPanel: React.FC<SmartControlPanelProps> = ({
  compiled,
  smartState,
  theme = 'night',
  hidden = false,
  hideOwnTrigger = false,
  activeRoomId,
  onSelectRoom,
  onApplyScene,
  onToggleLightStrip,
  onChangeLightStrip,
  onToggleAllLights,
  onToggleLight,
  onChangeLight,
  onChangeCurtain,
  onToggleAllCurtains,
  onToggleAc,
  onChangeAc,
  onToggleFloorHeating,
  onChangeFloorHeatingTemp,
  onToggleAllFloorHeating,
  onToggleAppliance,
  wifiCoverageVisible = true,
  onToggleWifiCoverage,
  translucentMode = true,
  onToggleTranslucent,
  onToggleTv,
  onSetArmMode,
  onToggleLock,
  onToggleCamera,
  onClearAlert,
  onChangeGarageDoor,
  onToggleEvCharger,
  collapsed,
  onToggleCollapsed,
  ecoStyle: controlledEcoStyle,
  defaultEcoStyle,
  onEcoStyleChange,
  initialTab = 'overview',
  readOnly = false,
  sandboxMode = false,
  pendingCount = 0,
}) => {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<ControlDomainTab>(initialTab);
  const [internalEcoStyle, setInternalEcoStyle] = useState<SmartPanelEcoStyle>(() =>
    defaultEcoStyle
      ? parseSmartPanelStyle(defaultEcoStyle)
      : loadSmartPanelStyle(DEFAULT_SMART_PANEL_STYLE)
  );
  const [focusedLightId, setFocusedLightId] = useState<string | null>(null);
  const [focusedStripId, setFocusedStripId] = useState<string | null>(null);

  useEffect(() => {
    setFocusedLightId(null);
    setFocusedStripId(null);
  }, [compiled]);

  const ecoStyle = controlledEcoStyle ? parseSmartPanelStyle(controlledEcoStyle) : internalEcoStyle;
  const handleSelectEcoStyle = (nextStyle: SmartPanelEcoStyle) => {
    const safeStyle = parseSmartPanelStyle(nextStyle);
    if (!controlledEcoStyle) {
      setInternalEcoStyle(safeStyle);
    }
    saveSmartPanelStyle(safeStyle);
    onEcoStyleChange?.(safeStyle);
  };

  const isCollapsed = collapsed ?? internalCollapsed;
  const isLightTheme = isLightSmartPanelTheme(theme);
  const handleToggleCollapse = () =>
    onToggleCollapsed ? onToggleCollapsed() : setInternalCollapsed((v) => !v);

  const roomMetricById = useMemo(
    () => new Map(compiled.roomMetrics.map((rm) => [rm.id, rm])),
    [compiled.roomMetrics]
  );

  const focusedRoomName =
    activeRoomId === 'all'
      ? null
      : (roomMetricById.get(activeRoomId)?.name ?? smartState.rooms[activeRoomId]?.roomName ?? null);

  const litLightsCount = useMemo(() => smartState.lights.filter((l) => l.on).length, [smartState.lights]);
  const litStripsCount = useMemo(() => smartState.lightStrips.filter((s) => s.on).length, [smartState.lightStrips]);
  const totalLightUnits = smartState.lights.length + smartState.lightStrips.length;
  const litTotalUnits = litLightsCount + litStripsCount;
  const litRoomsCount = useMemo(
    () => new Set(smartState.lights.filter((l) => l.on).map((l) => l.roomId)).size,
    [smartState.lights]
  );
  const allLightsOn = totalLightUnits > 0 && litTotalUnits === totalLightUnits;
  const allLightsOff = litTotalUnits === 0;

  const activeFloorHeatingCount = useMemo(
    () => smartState.floorHeating.filter((f) => f.on).length,
    [smartState.floorHeating]
  );
  const allFloorHeatingOn =
    smartState.floorHeating.length > 0 && activeFloorHeatingCount === smartState.floorHeating.length;
  const allCurtainsOpen = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent >= 95);
  const allCurtainsClosed = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent <= 0);
  const avgIndoorTempC = useMemo(() => computeAverageIndoorTemp(smartState), [smartState]);
  const avgHumidityPct = useMemo(() => computeAverageHumidity(smartState), [smartState]);
  const airPurifiers = useMemo(() => getAirPurifiers(smartState), [smartState]);

  const activeAlert = smartState.security.activeAlert;
  const armMode = smartState.security.armMode;
  const statusSummary = formatSmartControlStatusSummary(smartState);
  const headerDotClass = activeAlert ? 'is-alert' : armMode === 'disarmed' ? 'is-disarmed' : 'is-safe';

  // 宿主右侧纵列统一控制模式（embed=hero / hud=frameless）：收起态零 DOM，绝不渲染第二个开关按钮
  if (isCollapsed && hideOwnTrigger) {
    return null;
  }

  const viewModel: SmartPanelViewModel = {
    compiled,
    smartState,
    activeTab,
    onChangeTab: setActiveTab,
    roomMetricById,
    focusedRoomName,
    readOnly,
    pendingCount,
    litLightsCount,
    litStripsCount,
    totalLightUnits,
    litTotalUnits,
    litRoomsCount,
    allLightsOn,
    allLightsOff,
    focusedLightId,
    focusedStripId,
    setFocusedLightId,
    setFocusedStripId,
    activeFloorHeatingCount,
    allFloorHeatingOn,
    allCurtainsOpen,
    allCurtainsClosed,
    avgIndoorTempC,
    avgHumidityPct,
    airPurifiers,
    wifiCoverageVisible,
    translucentMode,
    onSelectRoom,
    onApplyScene,
    onToggleLightStrip,
    onChangeLightStrip,
    onToggleAllLights,
    onToggleLight,
    onChangeLight,
    onChangeCurtain,
    onToggleAllCurtains,
    onToggleAc,
    onChangeAc,
    onToggleFloorHeating,
    onChangeFloorHeatingTemp,
    onToggleAllFloorHeating,
    onToggleAppliance,
    onToggleWifiCoverage,
    onToggleTranslucent,
    onToggleTv,
    onSetArmMode,
    onToggleLock,
    onToggleCamera,
    onChangeGarageDoor,
    onToggleEvCharger,
  };

  return (
    <aside
      className={`sh-control-deck sh-eco-${ecoStyle} sh-theme-${theme} ${isLightTheme ? 'is-light-surface' : 'is-dark-surface'} ${isCollapsed ? 'is-collapsed' : ''} ${hidden ? 'is-hidden' : ''} ${activeAlert ? 'has-alert' : ''} ${readOnly ? 'is-readonly' : ''} ${sandboxMode ? 'is-sandbox' : ''}`}
      data-slot="smart-control-deck"
      data-eco-style={ecoStyle}
      data-theme={theme}
      data-tone={isLightTheme ? 'light' : 'dark'}
      data-collapsed={isCollapsed ? 'true' : 'false'}
      data-hidden={hidden ? 'true' : 'false'}
      data-sandbox={sandboxMode ? 'true' : 'false'}
      aria-label="智控面板"
      aria-hidden={hidden || undefined}
    >
      {isCollapsed ? (
        <button
          type="button"
          className="sh-collapsed-trigger"
          data-action="smart-panel-toggle"
          onClick={handleToggleCollapse}
          aria-expanded={false}
          aria-label="展开智控面板"
          title={activeAlert ? `告警 · ${activeAlert.message}` : statusSummary}
        >
          <span className="sh-collapsed-caret" aria-hidden="true">◂</span>
          <Smartphone size={13} aria-hidden="true" />
          <span className={`sh-header-dot ${headerDotClass}`} aria-hidden="true" />
          <span>智控</span>
          {activeAlert && <span className="sh-collapsed-alert">· 告警</span>}
        </button>
      ) : (
        <>
          {/* 悬浮于 iPhone 机身正上方的极简生态切换轻胶囊栏，让手机屏内 100% 纯粹呈现原生 App */}
          <div className="sh-phone-float-bar" data-slot="eco-topbar">
            <div
              className="sh-eco-switcher"
              data-slot="eco-style-switcher"
              role="radiogroup"
              aria-label="智控面板生态风格"
            >
              {SMART_PANEL_STYLES.map((opt) => {
                const active = ecoStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-eco-option={opt.id}
                    className={`sh-eco-option ${active ? 'is-active' : ''}`}
                    onClick={() => handleSelectEcoStyle(opt.id)}
                    title={`切换为 ${opt.label}（${opt.subtitle}）风格`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="sh-collapse-btn"
              data-action="smart-panel-toggle"
              onClick={handleToggleCollapse}
              aria-expanded={true}
              aria-label="收起智控面板"
              title="收起智控面板"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>

          {/* 极简高定钛金属 iPhone 真机机身与 OLED 屏幕 */}
          <div className="sh-iphone-frame" data-slot="iphone-device-frame">
            <span className="sh-iphone-hw-btn sh-iphone-hw-action" aria-hidden="true" />
            <span className="sh-iphone-hw-btn sh-iphone-hw-vol-up" aria-hidden="true" />
            <span className="sh-iphone-hw-btn sh-iphone-hw-vol-down" aria-hidden="true" />
            <span className="sh-iphone-hw-btn sh-iphone-hw-power" aria-hidden="true" />

            <div className="sh-iphone-screen" data-slot="iphone-screen">
              {/* iOS 顶栏状态栏：9:41 + 居中黑色灵动岛 + 信号 / Wi-Fi / 电量 */}
              <div className="sh-ios-statusbar" data-slot="ios-status-bar" aria-hidden="true">
                <span className="sh-ios-time">9:41</span>
                <span className="sh-ios-island" data-slot="ios-dynamic-island">
                  <span className="sh-ios-island-lens" />
                </span>
                <span className="sh-ios-indicators">
                  <svg className="sh-ios-sig" viewBox="0 0 15 10" width="15" height="10" fill="currentColor">
                    <rect x="0" y="6.5" width="2.4" height="3.5" rx="0.7" />
                    <rect x="3.8" y="4.5" width="2.4" height="5.5" rx="0.7" />
                    <rect x="7.6" y="2.2" width="2.4" height="7.8" rx="0.7" />
                    <rect x="11.4" y="0" width="2.4" height="10" rx="0.7" />
                  </svg>
                  <svg className="sh-ios-wifi" viewBox="0 0 14 10" width="14" height="10" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round">
                    <path d="M1.2 3.2C4.4 0.4 9.6 0.4 12.8 3.2" />
                    <path d="M3.4 5.8C5.4 4.0 8.6 4.0 10.6 5.8" />
                    <circle cx="7" cy="8.4" r="1.05" fill="currentColor" stroke="none" />
                  </svg>
                  <svg className="sh-ios-bat" viewBox="0 0 22 11" width="22" height="11" fill="none">
                    <rect x="0.75" y="0.75" width="18" height="9.5" rx="2.7" stroke="currentColor" strokeWidth="1.2" opacity="0.52" />
                    <rect x="2.4" y="2.4" width="13.5" height="6.2" rx="1.4" fill="currentColor" />
                    <path d="M20.2 3.6V7.4C21.0 7.1 21.5 6.4 21.5 5.5C21.5 4.6 21.0 3.9 20.2 3.6Z" fill="currentColor" opacity="0.55" />
                  </svg>
                </span>
              </div>

              {activeAlert && (
                <div
                  className="sh-alert-banner"
                  role="alert"
                  onClick={() => onSelectRoom(activeAlert.roomId)}
                  title="点击定位告警所在房间"
                >
                  <div className="sh-alert-main">
                    <Siren size={12} className="sh-alert-icon" />
                    <span className="sh-alert-text">{activeAlert.message}</span>
                  </div>
                  <button
                    type="button"
                    className="sh-alert-clear-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClearAlert();
                    }}
                    onKeyDown={stopEvent}
                  >
                    解除
                  </button>
                </div>
              )}

              <SmartPanelEcoBody ecoStyle={ecoStyle} vm={viewModel} />

              {/* iOS 底部 Home 指示横条 */}
              <div className="sh-ios-home-indicator" data-slot="ios-home-indicator" aria-hidden="true">
                <span className="sh-ios-home-bar" />
              </div>
            </div>
          </div>
        </>
      )}
    </aside>
  );
};

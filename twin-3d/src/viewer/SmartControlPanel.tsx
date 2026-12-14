import React, { useEffect, useMemo, useState } from 'react';
import { Siren, X } from 'lucide-react';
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
          <span className={`sh-header-dot ${headerDotClass}`} aria-hidden="true" />
          <span>智控</span>
          {activeAlert && <span className="sh-collapsed-alert">· 告警</span>}
        </button>
      ) : (
        <>
          <div className="sh-eco-topbar">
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
              <X size={12} aria-hidden="true" />
            </button>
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
        </>
      )}
    </aside>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { clamp } from '../core/geometryUtils';
import { Minus, Plus, Siren, SlidersHorizontal, X } from 'lucide-react';
import type { AcDesignMode, CompiledFloorPlan, LightingDesignMode, StudioTheme } from '../core/types';
import type { EeveeQuoteContext } from '../eevee';
import type { AcMode, SecurityArmMode, SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';
import './smartControl.css';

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
  readOnly?: boolean;
  sandboxMode?: boolean;
  quoteContext?: EeveeQuoteContext | null;
  pendingCount?: number;
}

export type ControlDomainTab = 'lighting' | 'devices';

export const SMART_PANEL_TABS: ReadonlyArray<{ id: ControlDomainTab; label: string }> = [
  { id: 'lighting', label: '灯光' },
  { id: 'devices', label: '设备' },
];

const KELVIN_PRESETS = [
  { kelvin: 2700, label: '暖光' },
  { kelvin: 3500, label: '柔光' },
  { kelvin: 5000, label: '日光' },
] as const;

const AC_MODE_META: Record<AcMode, { label: string; dotClass: string; readingClass: string }> = {
  cool: { label: '制冷', dotClass: 'is-cool', readingClass: 'is-cool' },
  heat: { label: '制热', dotClass: 'is-heat', readingClass: 'is-heat' },
  fan: { label: '送风', dotClass: 'is-safe', readingClass: 'is-safe' },
};
const AC_MODE_ORDER: AcMode[] = ['cool', 'heat', 'fan'];

const ARM_MODE_OPTIONS: ReadonlyArray<{ mode: SecurityArmMode; label: string }> = [
  { mode: 'disarmed', label: '撤防' },
  { mode: 'home_armed', label: '居家' },
  { mode: 'away_armed', label: '离家' },
];
const ARM_MODE_SUMMARY: Record<SecurityArmMode, string> = {
  disarmed: '已撤防',
  home_armed: '居家布防',
  away_armed: '离家布防',
};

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

const STRIP_ZONE_SHORT: Record<string, string> = {
  ceiling_cove: '吊顶灯槽',
  tv_backdrop: '电视背墙',
  bed_headboard: '卧室床头',
};

const getClosestKelvinPreset = (k: number) => (k <= 3100 ? 2700 : k <= 4250 ? 3500 : 5000);
const stopEvent = (e: React.SyntheticEvent) => e.stopPropagation();
const handleRowKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, onActivate: () => void) => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    onActivate();
  }
};

const LightFinetuneStrip: React.FC<{
  name: string;
  kelvinGroupLabel: string;
  brightness: number;
  kelvin: number;
  onChange: (patch: { brightness?: number; kelvin?: number }) => void;
}> = ({ name, kelvinGroupLabel, brightness, kelvin, onChange }) => (
  <div
    className="sh-finetune"
    role="region"
    aria-label={`${name}调光`}
    onClick={stopEvent}
    onPointerDown={stopEvent}
    onKeyDown={stopEvent}
  >
    <input
      type="range"
      className="sh-range"
      aria-label={`${name}亮度`}
      min={10}
      max={100}
      value={brightness}
      style={{ '--sh-pct': `${((brightness - 10) / 90) * 100}%` } as React.CSSProperties}
      onChange={(e) => onChange({ brightness: Number(e.target.value) })}
    />
    <div className="sh-kelvin-row" role="group" aria-label={kelvinGroupLabel}>
      {KELVIN_PRESETS.map((preset) => {
        const active = getClosestKelvinPreset(kelvin) === preset.kelvin;
        return (
          <button
            key={preset.kelvin}
            type="button"
            aria-label={`${preset.label} ${preset.kelvin}K`}
            aria-pressed={active}
            className={`sh-seg-btn ${active ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange({ kelvin: preset.kelvin });
            }}
          >
            {preset.label}
          </button>
        );
      })}
    </div>
  </div>
);

export const SmartControlPanel: React.FC<SmartControlPanelProps> = ({
  compiled,
  smartState,
  theme = 'night',
  hidden = false,
  hideOwnTrigger = false,
  activeRoomId,
  onSelectRoom,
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
  onToggleTv,
  onSetArmMode,
  onToggleLock,
  onToggleCamera,
  onClearAlert,
  onChangeGarageDoor,
  onToggleEvCharger,
  collapsed,
  onToggleCollapsed,
  readOnly = false,
  sandboxMode = false,
  pendingCount = 0,
}) => {
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<ControlDomainTab>('lighting');
  const [focusedLightId, setFocusedLightId] = useState<string | null>(null);
  const [focusedStripId, setFocusedStripId] = useState<string | null>(null);

  useEffect(() => {
    setFocusedLightId(null);
    setFocusedStripId(null);
  }, [compiled]);

  const isCollapsed = collapsed ?? internalCollapsed;
  const isLightTheme = isLightSmartPanelTheme(theme);
  const handleToggleCollapse = () =>
    onToggleCollapsed ? onToggleCollapsed() : setInternalCollapsed((v) => !v);

  const roomMetricById = useMemo(
    () => new Map(compiled.roomMetrics.map((rm) => [rm.id, rm])),
    [compiled.roomMetrics]
  );

  const formatLightDisplayName = (light: SmartHomeState['lights'][number]): string => {
    const rm = roomMetricById.get(light.roomId);
    if (rm?.name) return rm.name;
    return light.name.replace(/(主灯|吸顶灯|吊灯|防眩筒灯|轨道射灯|轨道筒射|线性轨道|磁吸轨道)$/, '') || light.name;
  };

  const focusedRoomName =
    activeRoomId === 'all'
      ? null
      : (roomMetricById.get(activeRoomId)?.name ?? smartState.rooms[activeRoomId]?.roomName ?? null);

  const litLightsCount = useMemo(() => smartState.lights.filter((l) => l.on).length, [smartState.lights]);
  const litStripsCount = useMemo(() => smartState.lightStrips.filter((s) => s.on).length, [smartState.lightStrips]);
  const totalLightUnits = smartState.lights.length + smartState.lightStrips.length;
  const litTotalUnits = litLightsCount + litStripsCount;
  const allLightsOn = totalLightUnits > 0 && litTotalUnits === totalLightUnits;
  const allLightsOff = litTotalUnits === 0;

  const focusedActiveStrip = useMemo(() => {
    const t = focusedStripId ? smartState.lightStrips.find((s) => s.id === focusedStripId) : null;
    return t?.on ? t : null;
  }, [smartState.lightStrips, focusedStripId]);

  const focusedActiveLight = useMemo(() => {
    if (focusedActiveStrip) return null;
    if (focusedLightId !== null) {
      const t = smartState.lights.find((l) => l.id === focusedLightId);
      return t?.on ? t : null;
    }
    return null;
  }, [smartState.lights, focusedLightId, focusedActiveStrip]);

  const activeFloorHeatingCount = useMemo(
    () => smartState.floorHeating.filter((f) => f.on).length,
    [smartState.floorHeating]
  );
  const allFloorHeatingOn =
    smartState.floorHeating.length > 0 && activeFloorHeatingCount === smartState.floorHeating.length;
  const allCurtainsOpen = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent >= 95);
  const allCurtainsClosed = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent <= 0);

  const activeAlert = smartState.security.activeAlert;
  const armMode = smartState.security.armMode;
  const statusSummary = formatSmartControlStatusSummary(smartState);
  const headerDotClass = activeAlert ? 'is-alert' : armMode === 'disarmed' ? 'is-disarmed' : 'is-safe';

  const hasExtraDevices =
    smartState.garageDoors.length > 0 || smartState.evChargers.length > 0 || smartState.tvs.length > 0;

  // 宿主右侧纵列统一控制模式（embed=hero / hud=frameless）：收起态零 DOM，绝不渲染第二个开关按钮
  if (isCollapsed && hideOwnTrigger) {
    return null;
  }

  return (
    <aside
      className={`sh-control-deck sh-theme-${theme} ${isLightTheme ? 'is-light-surface' : 'is-dark-surface'} ${isCollapsed ? 'is-collapsed' : ''} ${hidden ? 'is-hidden' : ''} ${activeAlert ? 'has-alert' : ''} ${readOnly ? 'is-readonly' : ''} ${sandboxMode ? 'is-sandbox' : ''}`}
      data-slot="smart-control-deck"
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

          <div className="sh-deck-header">
            <div className="sh-domain-tabs" role="tablist" aria-label="智控分组">
              <span className={`sh-header-dot ${headerDotClass}`} aria-hidden="true" />
              {SMART_PANEL_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  data-tab={tab.id}
                  aria-selected={activeTab === tab.id}
                  className={`sh-domain-tab ${activeTab === tab.id ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'devices' && activeAlert && (
                    <span className="sh-tab-alert-dot" aria-label="安防告警中" />
                  )}
                </button>
              ))}
              {readOnly && <span className="sh-tag-text">只读</span>}
              {!readOnly && pendingCount > 0 && <span className="sh-tag-text is-sync">同步</span>}
            </div>

            <div className="sh-deck-header-actions">
              {focusedRoomName && (
                <button
                  type="button"
                  className="sh-focus-reset-btn"
                  onClick={() => onSelectRoom('all')}
                  title="返回全屋视角"
                >
                  <span>{focusedRoomName}</span>
                  <X size={10} />
                </button>
              )}
              <button
                type="button"
                className="sh-collapse-btn"
                data-action="smart-panel-toggle"
                onClick={handleToggleCollapse}
                aria-expanded={true}
                aria-label="收起智控面板"
                title="收起智控面板"
              >
                <span>收起</span>
              </button>
            </div>
          </div>

          <div className="sh-tab-scroll">
            {activeTab === 'lighting' && (
              <div className="sh-tab-pane" data-panel-tab="lighting">
                <div className="sh-group">
                  <div className="sh-section-bar">
                    <span className="sh-section-title">
                      照明 · {litTotalUnits}/{totalLightUnits}
                    </span>
                    <div className="sh-quick-actions">
                      <button
                        type="button"
                        className={`sh-mini-action ${allLightsOn ? 'is-active' : ''}`}
                        onClick={() => {
                          setFocusedLightId(null);
                          setFocusedStripId(null);
                          onToggleAllLights(true);
                        }}
                      >
                        全开
                      </button>
                      <span className="sh-action-sep" aria-hidden="true">·</span>
                      <button
                        type="button"
                        className={`sh-mini-action ${allLightsOff ? 'is-active' : ''}`}
                        onClick={() => {
                          setFocusedLightId(null);
                          setFocusedStripId(null);
                          onToggleAllLights(false);
                        }}
                      >
                        全关
                      </button>
                    </div>
                  </div>

                  {smartState.lights.map((light) => {
                    const isTuneFocused = focusedActiveLight?.id === light.id;
                    const displayName = formatLightDisplayName(light);
                    const toggle = () => {
                      onToggleLight(light.id);
                      setFocusedStripId(null);
                      setFocusedLightId(light.on ? null : light.id);
                    };
                    return (
                      <React.Fragment key={light.id}>
                        <div
                          role="button"
                          tabIndex={0}
                          aria-pressed={light.on}
                          data-device-kind="light"
                          className={`sh-row ${light.on ? 'is-on' : ''}`}
                          onClick={toggle}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onSelectRoom(light.roomId);
                          }}
                          onKeyDown={(e) => handleRowKeyDown(e, toggle)}
                          title={`${light.name}（单击开关）`}
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${light.on ? 'is-warm' : ''}`} aria-hidden="true" />
                              <span className="sh-row-name" title={light.name}>
                                {displayName}
                              </span>
                            </div>
                            <div className="sh-row-right">
                              <span className={`sh-row-reading ${light.on ? 'is-accent' : ''}`}>
                                {light.on ? `${light.brightness}%` : '已关'}
                              </span>
                              {light.on && (
                                <button
                                  type="button"
                                  className={`sh-micro-icon-btn ${isTuneFocused ? 'is-active' : ''}`}
                                  aria-label={`调光${displayName}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFocusedStripId(null);
                                    setFocusedLightId(isTuneFocused ? null : light.id);
                                  }}
                                  onPointerDown={stopEvent}
                                  onKeyDown={stopEvent}
                                >
                                  <SlidersHorizontal size={11} />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                        {isTuneFocused && (
                          <LightFinetuneStrip
                            name={displayName}
                            kelvinGroupLabel="快捷色温"
                            brightness={light.brightness}
                            kelvin={light.kelvin}
                            onChange={(patch) => onChangeLight(light.id, patch)}
                          />
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>

                {smartState.lightStrips.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">
                        灯带 · {litStripsCount}/{smartState.lightStrips.length}
                      </span>
                    </div>
                    {smartState.lightStrips.map((strip) => {
                      const isFocused = focusedActiveStrip?.id === strip.id;
                      const label = strip.eeveePointId ? strip.name : (STRIP_ZONE_SHORT[strip.zone] ?? '展柜柜体');
                      const toggle = () => {
                        onToggleLightStrip(strip.id);
                        setFocusedLightId(null);
                        setFocusedStripId(strip.on ? null : strip.id);
                      };
                      return (
                        <React.Fragment key={strip.id}>
                          <div
                            role="button"
                            tabIndex={0}
                            aria-pressed={strip.on}
                            data-device-kind="light-strip"
                            className={`sh-row ${strip.on ? 'is-on' : ''}`}
                            onClick={toggle}
                            onKeyDown={(e) => handleRowKeyDown(e, toggle)}
                            title={`${strip.name}（单击开关）`}
                          >
                            <div className="sh-row-main">
                              <div className="sh-row-left">
                                <span className={`sh-dot ${strip.on ? 'is-warm' : ''}`} aria-hidden="true" />
                                <span className="sh-row-name">{label}</span>
                              </div>
                              <div className="sh-row-right">
                                <span className={`sh-row-reading ${strip.on ? 'is-accent' : ''}`}>
                                  {strip.on ? `${strip.brightness}%` : '已关'}
                                </span>
                                {strip.on && (
                                  <button
                                    type="button"
                                    className={`sh-micro-icon-btn ${isFocused ? 'is-active' : ''}`}
                                    aria-label={`调光${label}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setFocusedLightId(null);
                                      setFocusedStripId(isFocused ? null : strip.id);
                                    }}
                                    onPointerDown={stopEvent}
                                    onKeyDown={stopEvent}
                                  >
                                    <SlidersHorizontal size={11} />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                          {isFocused && (
                            <LightFinetuneStrip
                              name={label}
                              kelvinGroupLabel="灯带色温"
                              brightness={strip.brightness}
                              kelvin={strip.kelvin}
                              onChange={(patch) => onChangeLightStrip(strip.id, patch)}
                            />
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'devices' && (
              <div className="sh-tab-pane" data-panel-tab="devices">
                {smartState.acs.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">空调</span>
                    </div>
                    {smartState.acs.map((ac) => {
                      const modeMeta = AC_MODE_META[ac.mode];
                      return (
                        <div
                          key={ac.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={ac.on}
                          data-device-kind="ac"
                          className={`sh-row ${ac.on ? 'is-on' : ''}`}
                          onClick={() => onToggleAc(ac.id)}
                          onKeyDown={(e) => handleRowKeyDown(e, () => onToggleAc(ac.id))}
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${ac.on ? modeMeta.dotClass : ''}`} aria-hidden="true" />
                              <span className="sh-row-name" title={ac.name}>
                                {ac.name}
                              </span>
                            </div>
                            <span className={`sh-row-reading ${ac.on ? modeMeta.readingClass : ''}`}>
                              {ac.on ? `${modeMeta.label} ${ac.targetTemp}°` : '已关'}
                            </span>
                          </div>
                          {ac.on && (
                            <div className="sh-row-sub" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                              <div className="sh-stepper" role="group" aria-label="设定温度">
                                <button
                                  type="button"
                                  className="sh-step-btn"
                                  disabled={ac.targetTemp <= 16}
                                  aria-label="降低温度"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp - 1, 16, 30) });
                                  }}
                                >
                                  <Minus size={11} />
                                </button>
                                <span className="sh-temp-val">{ac.targetTemp}°</span>
                                <button
                                  type="button"
                                  className="sh-step-btn"
                                  disabled={ac.targetTemp >= 30}
                                  aria-label="升高温度"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + 1, 16, 30) });
                                  }}
                                >
                                  <Plus size={11} />
                                </button>
                              </div>
                              <div className="sh-inline-seg" role="group" aria-label="空调模式">
                                {AC_MODE_ORDER.map((mode) => (
                                  <button
                                    key={mode}
                                    type="button"
                                    aria-pressed={ac.mode === mode}
                                    className={`sh-seg-btn ${ac.mode === mode ? 'active' : ''}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onChangeAc(ac.id, { mode });
                                    }}
                                  >
                                    {AC_MODE_META[mode].label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {smartState.floorHeating.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">地暖</span>
                      <div className="sh-quick-actions">
                        <button
                          type="button"
                          className={`sh-mini-action ${allFloorHeatingOn ? 'is-active' : ''}`}
                          onClick={() => onToggleAllFloorHeating(true)}
                        >
                          全开
                        </button>
                        <span className="sh-action-sep" aria-hidden="true">·</span>
                        <button
                          type="button"
                          className={`sh-mini-action ${activeFloorHeatingCount === 0 ? 'is-active' : ''}`}
                          onClick={() => onToggleAllFloorHeating(false)}
                        >
                          全关
                        </button>
                      </div>
                    </div>
                    {smartState.floorHeating.map((fh) => (
                      <div
                        key={fh.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={fh.on}
                        data-device-kind="floor-heating"
                        className={`sh-row ${fh.on ? 'is-on' : ''}`}
                        onClick={() => onToggleFloorHeating(fh.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, () => onToggleFloorHeating(fh.id))}
                      >
                        <div className="sh-row-main">
                          <div className="sh-row-left">
                            <span className={`sh-dot ${fh.on ? 'is-heat' : ''}`} aria-hidden="true" />
                            <span className="sh-row-name" title={fh.name}>
                              {fh.name.replace(/地暖$/, '')}
                            </span>
                          </div>
                          {fh.on ? (
                            <div className="sh-stepper" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                              <button
                                type="button"
                                className="sh-step-btn"
                                disabled={fh.targetTemp <= 16}
                                aria-label={`降低${fh.name}温度`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onChangeFloorHeatingTemp(fh.id, fh.targetTemp - 1);
                                }}
                              >
                                <Minus size={11} />
                              </button>
                              <span className="sh-temp-val">{fh.targetTemp}°</span>
                              <button
                                type="button"
                                className="sh-step-btn"
                                disabled={fh.targetTemp >= 30}
                                aria-label={`升高${fh.name}温度`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onChangeFloorHeatingTemp(fh.id, fh.targetTemp + 1);
                                }}
                              >
                                <Plus size={11} />
                              </button>
                            </div>
                          ) : (
                            <span className="sh-row-reading">已关</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {smartState.curtains.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">窗帘</span>
                      <div className="sh-quick-actions">
                        <button
                          type="button"
                          className={`sh-mini-action ${allCurtainsOpen ? 'is-active-cool' : ''}`}
                          onClick={() => onToggleAllCurtains(100)}
                        >
                          全开
                        </button>
                        <span className="sh-action-sep" aria-hidden="true">·</span>
                        <button
                          type="button"
                          className={`sh-mini-action ${allCurtainsClosed ? 'is-active' : ''}`}
                          onClick={() => onToggleAllCurtains(0)}
                        >
                          全关
                        </button>
                      </div>
                    </div>
                    {smartState.curtains.map((curtain) => {
                      const isOpen = curtain.openPercent > 0;
                      const toggleCurtain = () => onChangeCurtain(curtain.id, isOpen ? 0 : 100);
                      return (
                        <div
                          key={curtain.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isOpen}
                          data-device-kind="curtain"
                          className={`sh-row ${isOpen ? 'is-on' : ''}`}
                          onClick={toggleCurtain}
                          onKeyDown={(e) => handleRowKeyDown(e, toggleCurtain)}
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${isOpen ? 'is-cool' : ''}`} aria-hidden="true" />
                              <span className="sh-row-name" title={curtain.name}>
                                {curtain.name}
                              </span>
                            </div>
                            <span className={`sh-row-reading ${isOpen ? 'is-cool' : ''}`}>
                              {isOpen ? '已开' : '闭合'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="sh-group">
                  <div className="sh-section-bar">
                    <span className="sh-section-title">门锁 · 安防</span>
                    <div className="sh-inline-seg" role="group" aria-label="布防模式">
                      {ARM_MODE_OPTIONS.map((opt) => (
                        <button
                          key={opt.mode}
                          type="button"
                          aria-pressed={armMode === opt.mode}
                          className={`sh-seg-btn ${armMode === opt.mode ? 'active' : ''}`}
                          onClick={() => onSetArmMode(opt.mode)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {smartState.security.locks.map((lock) => (
                    <div
                      key={lock.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={lock.locked}
                      data-device-kind="lock"
                      className="sh-row is-on"
                      onClick={() => onToggleLock(lock.id)}
                      onKeyDown={(e) => handleRowKeyDown(e, () => onToggleLock(lock.id))}
                    >
                      <div className="sh-row-main">
                        <div className="sh-row-left">
                          <span className={`sh-dot ${lock.locked ? 'is-safe' : 'is-heat'}`} aria-hidden="true" />
                          <span className="sh-row-name">{lock.name}</span>
                        </div>
                        <span className={`sh-row-reading ${lock.locked ? 'is-safe' : 'is-heat'}`}>
                          {lock.locked ? '已反锁' : '未上锁'}
                        </span>
                      </div>
                    </div>
                  ))}
                  {smartState.security.cameras.map((cam) => (
                    <div
                      key={cam.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={cam.on}
                      data-device-kind="camera"
                      className={`sh-row ${cam.on ? 'is-on' : ''}`}
                      onClick={() => onToggleCamera(cam.id)}
                      onKeyDown={(e) => handleRowKeyDown(e, () => onToggleCamera(cam.id))}
                    >
                      <div className="sh-row-main">
                        <div className="sh-row-left">
                          <span className={`sh-dot ${cam.on ? 'is-cool' : ''}`} aria-hidden="true" />
                          <span className="sh-row-name" title={cam.name}>
                            {cam.name}
                          </span>
                        </div>
                        <span className={`sh-row-reading ${cam.on ? 'is-cool' : ''}`}>
                          {cam.on ? '巡航中' : '休眠'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                {hasExtraDevices && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">设施</span>
                    </div>
                    {smartState.garageDoors.map((gd) => {
                      const isOpen = gd.openPercent > 50;
                      const toggleGarage = () => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100);
                      return (
                        <div
                          key={gd.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={isOpen}
                          data-device-kind="garage-door"
                          className={`sh-row ${isOpen ? 'is-on' : ''}`}
                          onClick={toggleGarage}
                          onKeyDown={(e) => handleRowKeyDown(e, toggleGarage)}
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${isOpen ? 'is-warm' : ''}`} aria-hidden="true" />
                              <span className="sh-row-name" title={gd.name}>
                                {gd.name || '车库门'}
                              </span>
                            </div>
                            <span className={`sh-row-reading ${isOpen ? 'is-accent' : ''}`}>
                              {isOpen ? '已开启' : '已关闭'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    {smartState.evChargers.map((ch) => {
                      const toggleCharge = () => onToggleEvCharger?.(ch.id, ch.ratedKw || 11);
                      return (
                        <div
                          key={ch.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={ch.charging}
                          data-device-kind="ev-charger"
                          className={`sh-row ${ch.charging ? 'is-on' : ''}`}
                          onClick={toggleCharge}
                          onKeyDown={(e) => handleRowKeyDown(e, toggleCharge)}
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${ch.charging ? 'is-safe' : ''}`} aria-hidden="true" />
                              <span className="sh-row-name" title={ch.name}>
                                {ch.name || '充电桩'}
                              </span>
                            </div>
                            <span className={`sh-row-reading ${ch.charging ? 'is-safe' : ''}`}>
                              {ch.charging ? `充电 ${ch.powerKw || ch.ratedKw || 11}kW` : `待机 ${ch.socPct}%`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    {smartState.tvs.map((tv) => (
                      <div
                        key={tv.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={tv.on}
                        data-device-kind="tv"
                        className={`sh-row ${tv.on ? 'is-on' : ''}`}
                        onClick={() => onToggleTv(tv.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, () => onToggleTv(tv.id))}
                      >
                        <div className="sh-row-main">
                          <div className="sh-row-left">
                            <span className={`sh-dot ${tv.on ? 'is-warm' : ''}`} aria-hidden="true" />
                            <span className="sh-row-name" title={tv.name}>
                              {tv.name}
                            </span>
                          </div>
                          <span className={`sh-row-reading ${tv.on ? 'is-accent' : ''}`}>
                            {tv.on ? '已开启' : '待机'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};

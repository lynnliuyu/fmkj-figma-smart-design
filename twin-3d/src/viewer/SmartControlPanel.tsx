import React, { useEffect, useMemo, useState } from 'react';
import { clamp } from '../core/geometryUtils';
import { LocateFixed, Lock, Minus, Plus, Siren, SlidersHorizontal, X } from 'lucide-react';
import type { AcDesignMode, CompiledFloorPlan, LightingDesignMode, StudioTheme } from '../core/types';
import type { EeveeQuoteContext } from '../eevee';
import { SMART_SCENE_PRESETS } from '../smart/smartHomeEngine';
import type { AcMode, SecurityArmMode, SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';
import './smartControl.css';

export interface SmartControlPanelProps {
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  theme?: StudioTheme;
  hidden?: boolean;
  activeRoomId: string | 'all';
  onSelectRoom: (roomId: string | 'all') => void;
  onApplyScene: (sceneId: SmartSceneId) => void;
  onChangeLightingDesignMode: (mode: LightingDesignMode) => void;
  onChangeAcDesignMode: (mode: AcDesignMode) => void;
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
  onToggleFloorHeatingPipeVisible: (visible: boolean) => void;
  onToggleTv: (tvId: string) => void;
  onSetArmMode: (mode: SecurityArmMode) => void;
  onToggleLock: (lockId: string) => void;
  onToggleContact: (contactId: string) => void;
  onToggleCamera: (cameraId: string) => void;
  onTogglePresence: (presenceId: string) => void;
  onToggleHazardAlert: (hazardId?: string) => void;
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

type ControlDomainTab = 'lighting' | 'environment' | 'security' | 'energy';

const DOMAIN_TABS: Array<{ id: ControlDomainTab; label: string }> = [
  { id: 'lighting', label: '灯光' },
  { id: 'environment', label: '环境' },
  { id: 'security', label: '安防' },
  { id: 'energy', label: '能耗' },
];

const SCENE_SHORT_LABELS: Record<SmartSceneId, string> = {
  home: '回家',
  warm_vibe: '暖居',
  soft_glow: '柔光',
  cinema: '影院',
  bright: '全亮',
  night: '起夜',
  away: '离家',
};

const KELVIN_PRESETS = [
  { kelvin: 2700, label: '暖光 2700K' },
  { kelvin: 3500, label: '柔光 3500K' },
  { kelvin: 5000, label: '日光 5000K' },
] as const;

const AC_MODE_META: Record<AcMode, { label: string; dotClass: string; readingClass: string }> = {
  cool: { label: '制冷', dotClass: 'is-cool', readingClass: 'is-cool' },
  heat: { label: '制热', dotClass: 'is-heat', readingClass: 'is-heat' },
  fan: { label: '送风', dotClass: 'is-safe', readingClass: 'is-safe' },
};
const AC_MODE_ORDER: AcMode[] = ['cool', 'heat', 'fan'];

const ARM_MODE_OPTIONS: Array<{ mode: SecurityArmMode; label: string }> = [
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

const STANDBY_WATTS = 42;
const HOURLY_LABELS = ['00', '03', '06', '09', '12', '15', '18', '21'];
const STRIP_ZONE_SHORT: Record<string, string> = {
  ceiling_cove: '吊顶灯槽',
  tv_backdrop: '电视背墙',
  bed_headboard: '卧室床头',
};

const getClosestKelvinPreset = (k: number) => (k <= 3100 ? 2700 : k <= 4250 ? 3500 : 5000);
const formatKelvinShort = (k: number) => (k <= 3100 ? '暖光' : k <= 4250 ? '柔光' : '日光');
const formatCurtainStatus = (pct: number) => (pct <= 0 ? '闭合' : pct >= 99 ? '全开' : `${Math.round(pct)}%`);
const getPmGrade = (pm25: number) => (pm25 <= 35 ? '优' : pm25 <= 75 ? '良' : '中');
const stopEvent = (e: React.SyntheticEvent) => e.stopPropagation();
const handleRowKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, onActivate: () => void) => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    onActivate();
  }
};

const InlineDesignModeRow: React.FC<{
  title: string;
  lockSlot: string;
  locked: boolean;
  disabled: boolean;
  hint: string;
  options: Array<{ active: boolean; label: string; onClick: () => void }>;
}> = ({ title, lockSlot, locked, disabled, hint, options }) => (
  <div className="sh-mode-row" role="group" aria-label={title} title={hint}>
    <div className="sh-mode-label-wrap">
      <span className="sh-section-title">{title}</span>
      {locked && (
        <span className="sh-lock-inline" data-slot={lockSlot} title={hint}>
          <Lock size={9} /> 已锁
        </span>
      )}
    </div>
    <div className="sh-inline-seg">
      {options.map((opt) => (
        <button
          key={opt.label}
          type="button"
          disabled={disabled}
          className={`sh-seg-btn ${opt.active ? 'active' : ''}`}
          aria-pressed={opt.active}
          onClick={opt.onClick}
        >
          {opt.label}
        </button>
      ))}
    </div>
  </div>
);

const LightFinetuneStrip: React.FC<{
  name: string;
  displayName?: string;
  kelvinGroupLabel: string;
  brightness: number;
  kelvin: number;
  onChange: (patch: { brightness?: number; kelvin?: number }) => void;
}> = ({ name, displayName, kelvinGroupLabel, brightness, kelvin, onChange }) => (
  <div
    className="sh-finetune"
    role="region"
    aria-label={`${name}细调条`}
    onClick={stopEvent}
    onPointerDown={stopEvent}
    onKeyDown={stopEvent}
  >
    <div className="sh-finetune-head">
      <span className="sh-finetune-name" title={displayName ?? name}>
        {displayName ?? name}
      </span>
      <span>{brightness}%</span>
    </div>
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
            title={preset.label}
            aria-label={preset.label}
            aria-pressed={active}
            className={`sh-seg-btn ${active ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange({ kelvin: preset.kelvin });
            }}
          >
            {preset.label.split(' ')[0]}
          </button>
        );
      })}
    </div>
  </div>
);

const HourlyEnergyChart: React.FC<{ series: number[] }> = ({ series }) => {
  const chartData = useMemo(() => {
    const raw = series.length > 0 ? series.slice(-8) : [0.42, 0.38, 0.55, 0.92, 1.18, 0.86, 1.45, 1.24];
    const maxVal = Math.max(...raw, 0.2);
    return {
      maxVal,
      bars: raw.map((val, idx) => ({
        val,
        label: HOURLY_LABELS[idx] ?? `${idx * 3}`,
        ratio: clamp(val / maxVal, 0.12, 1),
        isPeak: val >= maxVal - 0.001,
      })),
    };
  }, [series]);

  const svgWidth = 228;
  const svgHeight = 76;
  const topPad = 14;
  const plotHeight = svgHeight - topPad - 15;
  const colWidth = svgWidth / chartData.bars.length;
  const barWidth = 8;

  return (
    <div className="sh-chart-block">
      <div className="sh-section-bar">
        <span className="sh-section-title">分时用电趋势</span>
        <span className="sh-section-meta">峰值 {chartData.maxVal.toFixed(2)} kWh</span>
      </div>
      <svg className="sh-chart-svg" viewBox={`0 0 ${svgWidth} ${svgHeight}`} role="img" aria-label="8 时段能耗柱状图">
        {[0.5, 1].map((lineRatio, idx) => {
          const y = topPad + plotHeight * (1 - lineRatio);
          return <line key={idx} x1={0} y1={y} x2={svgWidth} y2={y} className="sh-chart-gridline" />;
        })}
        {chartData.bars.map((bar, idx) => {
          const barH = Math.max(5, Math.round(bar.ratio * plotHeight));
          const x = idx * colWidth + (colWidth - barWidth) / 2;
          const y = topPad + plotHeight - barH;
          const cx = x + barWidth / 2;
          return (
            <g key={idx}>
              <title>{`${bar.label}:00 · ${bar.val.toFixed(2)} kWh`}</title>
              <rect
                x={x}
                y={y}
                width={barWidth}
                height={barH}
                rx={1.5}
                ry={1.5}
                className={`sh-chart-bar ${bar.isPeak ? 'is-peak' : ''}`}
              />
              {bar.isPeak && (
                <text x={cx} y={y - 4} textAnchor="middle" className="sh-chart-peak-val">
                  {bar.val.toFixed(1)}
                </text>
              )}
              <text x={cx} y={svgHeight - 2} textAnchor="middle" className="sh-chart-axis-text">
                {bar.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const SmartControlPanel: React.FC<SmartControlPanelProps> = ({
  compiled,
  smartState,
  theme = 'night',
  hidden = false,
  activeRoomId,
  onSelectRoom,
  onApplyScene,
  onChangeLightingDesignMode,
  onChangeAcDesignMode,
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
  onToggleFloorHeatingPipeVisible,
  onToggleTv,
  onSetArmMode,
  onToggleLock,
  onToggleContact,
  onToggleCamera,
  onTogglePresence,
  onToggleHazardAlert,
  onClearAlert,
  onChangeGarageDoor,
  onToggleEvCharger,
  onVehicleArrive,
  onVehicleDepart,
  onVehiclePrecondition,
  collapsed,
  onToggleCollapsed,
  readOnly = false,
  sandboxMode = false,
  quoteContext = null,
  pendingCount = 0,
}) => {
  const designModesLocked = Boolean(readOnly || quoteContext?.lockDesignModes);
  const designStageHint = quoteContext?.isFinalized
    ? quoteContext.lockReason || '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    : quoteContext && !readOnly
      ? '方案对比预览，最终以点位图与定稿报价为准'
      : null;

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
    if (smartState.lightingDesignMode !== 'no_main_light') return light.name;
    const rm = roomMetricById.get(light.roomId);
    const label = rm?.name ?? light.name;
    if (rm?.type === 'living' || rm?.type === 'living_dining') return `${label}磁吸轨道`;
    if (rm?.type === 'dining') return `${label}线性轨道`;
    if (rm?.type === 'master_bedroom' || rm?.type === 'bedroom') return `${label}轨道筒射`;
    if (rm?.type === 'study') return `${label}轨道射灯`;
    return `${label}防眩筒灯`;
  };

  const focusedRoomName =
    activeRoomId === 'all'
      ? null
      : (roomMetricById.get(activeRoomId)?.name ?? smartState.rooms[activeRoomId]?.roomName ?? null);
  const litLightsCount = useMemo(() => smartState.lights.filter((l) => l.on).length, [smartState.lights]);
  const litStripsCount = useMemo(() => smartState.lightStrips.filter((s) => s.on).length, [smartState.lightStrips]);
  const allLightsOn = smartState.lights.length > 0 && litLightsCount === smartState.lights.length;
  const allLightsOff = litLightsCount === 0 && litStripsCount === 0;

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

  const activeAcCount = useMemo(() => smartState.acs.filter((ac) => ac.on).length, [smartState.acs]);
  const activeFloorHeatingCount = useMemo(
    () => smartState.floorHeating.filter((f) => f.on).length,
    [smartState.floorHeating]
  );
  const allFloorHeatingOn =
    smartState.floorHeating.length > 0 && activeFloorHeatingCount === smartState.floorHeating.length;
  const allCurtainsOpen = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent >= 95);
  const allCurtainsClosed = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent <= 0);

  const wholeHomeStats = useMemo(() => {
    const entries = Object.values(smartState.rooms);
    if (entries.length === 0) return { tempC: 24.8, humidityPct: 50, pm25: 12 };
    let temp = 0;
    let hum = 0;
    let pm = 0;
    for (const r of entries) {
      temp += r.tempC;
      hum += r.humidityPct;
      pm += r.pm25;
    }
    return {
      tempC: Number((temp / entries.length).toFixed(1)),
      humidityPct: Math.round(hum / entries.length),
      pm25: Math.round(pm / entries.length),
    };
  }, [smartState.rooms]);

  const energyBreakdown = useMemo(() => {
    let acWatts = 0;
    for (const ac of smartState.acs) {
      if (ac.on) {
        const mf = ac.mode === 'fan' ? 0.14 : ac.mode === 'heat' ? 1.12 : 0.92;
        acWatts += Math.round(ac.ratedWatts * mf * clamp(1 + Math.abs(25 - ac.targetTemp) * 0.06, 0.55, 1.25));
      }
    }
    let fhWatts = 0;
    for (const fh of smartState.floorHeating) {
      if (fh.on) fhWatts += Math.round(fh.ratedWatts * clamp(0.72 + (fh.targetTemp - 18) * 0.055, 0.5, 1.25));
    }
    let lightingWatts = 0;
    for (const l of smartState.lights) if (l.on) lightingWatts += Math.round((l.ratedWatts * l.brightness) / 100);
    let mediaWatts = smartState.baseboardStrip.on
      ? Math.round((smartState.baseboardStrip.ratedWatts * smartState.baseboardStrip.brightness) / 100)
      : 0;
    for (const s of smartState.lightStrips) if (s.on) mediaWatts += Math.round((s.ratedWatts * s.brightness) / 100);
    for (const tv of smartState.tvs) if (tv.on) mediaWatts += tv.ratedWatts;
    let secWatts = STANDBY_WATTS;
    for (const cam of smartState.security.cameras) if (cam.on) secWatts += 8;

    const total = Math.max(1, smartState.totalPowerW || acWatts + fhWatts + lightingWatts + mediaWatts + secWatts);
    const makeRow = (key: string, label: string, watts: number, barClass: string) => ({
      key,
      label,
      watts,
      pct: Math.round((watts / total) * 100),
      barClass,
    });
    return [
      makeRow('ac', '空调', acWatts, 'is-cool'),
      ...(fhWatts > 0 || smartState.floorHeating.length > 0 ? [makeRow('floor_heating', '水地暖', fhWatts, 'is-heat')] : []),
      makeRow('lighting', '照明', lightingWatts, 'is-accent'),
      makeRow('media', '灯带影音', mediaWatts, 'is-accent'),
      makeRow('security', '安防待机', secWatts, 'is-safe'),
    ];
  }, [
    smartState.acs,
    smartState.floorHeating,
    smartState.lights,
    smartState.lightStrips,
    smartState.baseboardStrip,
    smartState.tvs,
    smartState.security.cameras,
    smartState.totalPowerW,
  ]);

  const activeAlert = smartState.security.activeAlert;
  const armMode = smartState.security.armMode;
  const openContactsCount = smartState.security.contacts.filter((c) => c.open).length;
  const isKw = smartState.totalPowerW >= 1000;
  const powerDisplayVal = isKw ? (smartState.totalPowerW / 1000).toFixed(2) : String(Math.round(smartState.totalPowerW));
  const statusSummary = formatSmartControlStatusSummary(smartState);
  const veh0 = smartState.vehicles[0];
  const gd0 = smartState.garageDoors[0];
  const ch0 = smartState.evChargers[0];
  const headerDotClass = activeAlert ? 'is-alert' : armMode === 'disarmed' ? 'is-disarmed' : 'is-safe';

  return (
    <aside
      className={`sh-control-deck sh-theme-${theme} ${isLightTheme ? 'is-light-surface' : 'is-dark-surface'} ${isCollapsed ? 'is-collapsed' : ''} ${hidden ? 'is-hidden' : ''} ${activeAlert ? 'has-alert' : ''} ${readOnly ? 'is-readonly' : ''} ${sandboxMode ? 'is-sandbox' : ''}`}
      data-slot="smart-control-deck"
      data-theme={theme}
      data-tone={isLightTheme ? 'light' : 'dark'}
      data-collapsed={isCollapsed ? 'true' : 'false'}
      data-hidden={hidden ? 'true' : 'false'}
      data-sandbox={sandboxMode ? 'true' : 'false'}
      aria-label="全屋智控面板"
      aria-hidden={hidden || undefined}
    >
      {isCollapsed ? (
        <button
          type="button"
          className="sh-collapsed-trigger"
          data-action="smart-panel-toggle"
          onClick={handleToggleCollapse}
          aria-expanded={false}
          aria-label="展开全屋智控面板"
          title={activeAlert ? `告警 · ${activeAlert.message}` : statusSummary}
        >
          <span className={`sh-header-dot ${headerDotClass}`} aria-hidden="true" />
          <span>全屋智控</span>
          {activeAlert && <span className="sh-collapsed-alert">· 告警</span>}
          <span className="sh-collapsed-caret" aria-hidden="true">▸</span>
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
                <Siren size={13} className="sh-alert-icon" />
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
            <div className="sh-deck-title-group">
              <div className="sh-deck-title">
                <span className={`sh-header-dot ${headerDotClass}`} aria-hidden="true" />
                <span>全屋智控</span>
                {readOnly && <span className="sh-tag-text">· 只读</span>}
                {!readOnly && sandboxMode && (
                  <span className="sh-tag-text is-sandbox" title="纯前端 3D 沙盒试玩 · 零回写">
                    · 沙盒
                  </span>
                )}
                {!readOnly && pendingCount > 0 && <span className="sh-tag-text is-sync">· 确认中</span>}
              </div>
              <div
                className="sh-deck-summary"
                data-slot="smart-control-summary"
                data-active-scene={smartState.activeScene}
                title={activeAlert ? activeAlert.message : statusSummary}
              >
                {statusSummary}
              </div>
            </div>

            <div className="sh-deck-header-actions">
              {focusedRoomName && (
                <button
                  type="button"
                  className="sh-focus-reset-btn"
                  onClick={() => onSelectRoom('all')}
                  title="退出房间聚焦，返回全屋轴测视角"
                >
                  <span>{focusedRoomName}</span>
                  <X size={11} />
                </button>
              )}
              <button
                type="button"
                className="sh-collapse-btn"
                data-action="smart-panel-toggle"
                onClick={handleToggleCollapse}
                aria-expanded={true}
                aria-label="收起全屋智控面板"
                title="收起全屋智控面板"
              >
                <span>收起</span>
                <span aria-hidden="true">⌃</span>
              </button>
            </div>
          </div>

          <div className="sh-scene-strip" role="group" aria-label="智能场景模式">
            {SMART_SCENE_PRESETS.map((scene) => {
              const isActive = smartState.activeScene === scene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  className={`sh-scene-pill ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setFocusedLightId(null);
                    onApplyScene(scene.id);
                  }}
                  title={`${scene.nameZh}：${scene.description}`}
                  aria-pressed={isActive}
                >
                  {SCENE_SHORT_LABELS[scene.id]}
                </button>
              );
            })}
          </div>

          {(gd0 || ch0 || veh0) && (
            <div className="sh-car-home" data-slot="car-home-ecosystem-card" role="region" aria-label="人车家全生态智控">
              <div className="sh-car-home-head">
                <span className="sh-car-home-title">人 · 车 · 家</span>
                {veh0 && (
                  <span className="sh-car-home-status">
                    {veh0.presence === 'arriving'
                      ? '入库联动中'
                      : veh0.presence === 'departing'
                        ? '出库布防中'
                        : veh0.presence === 'away'
                          ? '已离家'
                          : veh0.cabinPrecondition === 'heating'
                            ? `预热 ${veh0.targetCabinTempC}°C`
                            : veh0.cabinPrecondition === 'cooling'
                              ? `预冷 ${veh0.targetCabinTempC}°C`
                              : '在库待命'}
                  </span>
                )}
              </div>
              <div className="sh-car-home-actions">
                {gd0 && (
                  <button
                    type="button"
                    disabled={readOnly}
                    data-slot="car-home-garage-door-btn"
                    className={`sh-seg-btn ${gd0.openPercent > 50 ? 'active' : ''}`}
                    onClick={() => onChangeGarageDoor?.(gd0.id, gd0.openPercent > 50 ? 0 : 100)}
                  >
                    车库门 {Math.round(gd0.openPercent)}%
                  </button>
                )}
                {ch0 && (
                  <button
                    type="button"
                    disabled={readOnly}
                    data-slot="car-home-ev-charge-btn"
                    className={`sh-seg-btn ${ch0.charging ? 'active' : ''}`}
                    onClick={() => onToggleEvCharger?.(ch0.id, ch0.ratedKw || 11)}
                  >
                    {ch0.charging ? `充电 ${ch0.powerKw}kW` : `充电 ${ch0.socPct}%`}
                  </button>
                )}
              </div>
              {veh0 && (
                <div className="sh-car-home-actions">
                  <button
                    type="button"
                    disabled={readOnly}
                    data-slot="car-home-arrive-btn"
                    className={`sh-seg-btn ${veh0.presence === 'arriving' ? 'active' : ''}`}
                    onClick={() => onVehicleArrive?.(veh0.id)}
                  >
                    回家
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    data-slot="car-home-depart-btn"
                    className={`sh-seg-btn ${veh0.presence === 'departing' || veh0.presence === 'away' ? 'active' : ''}`}
                    onClick={() => onVehicleDepart?.(veh0.id)}
                  >
                    离家
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    data-slot="car-home-preheat-btn"
                    className={`sh-seg-btn ${veh0.cabinPrecondition === 'heating' ? 'active' : ''}`}
                    onClick={() =>
                      onVehiclePrecondition?.(veh0.id, veh0.cabinPrecondition === 'heating' ? 'off' : 'heating', 24)
                    }
                    title="闭门安全预温 · 冬季制热 24°C"
                  >
                    预热
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    data-slot="car-home-precool-btn"
                    className={`sh-seg-btn ${veh0.cabinPrecondition === 'cooling' ? 'active' : ''}`}
                    onClick={() =>
                      onVehiclePrecondition?.(veh0.id, veh0.cabinPrecondition === 'cooling' ? 'off' : 'cooling', 22)
                    }
                    title="闭门安全预温 · 夏季制冷 22°C"
                  >
                    预冷
                  </button>
                </div>
              )}
              {smartState.lastCommandRejection?.code === 'GARAGE_DOOR_OPEN' && (
                <div className="sh-car-home-rejection" role="alert" data-slot="car-home-rejection-alert">
                  {smartState.lastCommandRejection.reason}
                </div>
              )}
            </div>
          )}

          <div className="sh-domain-tabs" role="tablist" aria-label="设备控制域">
            {DOMAIN_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`sh-domain-tab ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                {tab.id === 'security' && activeAlert && <span className="sh-tab-alert-dot" aria-label="安防告警中" />}
              </button>
            ))}
          </div>

          <div className="sh-tab-scroll">
            {activeTab === 'lighting' && (
              <div className="sh-tab-pane">
                <InlineDesignModeRow
                  title="照明方案"
                  lockSlot="lighting-design-locked"
                  locked={Boolean(quoteContext?.lockDesignModes)}
                  disabled={designModesLocked}
                  hint={
                    designStageHint ??
                    (smartState.lightingDesignMode === 'no_main_light'
                      ? '防眩筒射灯 + 磁吸轨道 + 暗藏线性灯带'
                      : '吸顶/吊灯主照明 + 暗藏辅助灯带')
                  }
                  options={[
                    {
                      active: smartState.lightingDesignMode === 'main_light',
                      label: '有主灯',
                      onClick: () => onChangeLightingDesignMode('main_light'),
                    },
                    {
                      active: smartState.lightingDesignMode === 'no_main_light',
                      label: '无主灯',
                      onClick: () => onChangeLightingDesignMode('no_main_light'),
                    },
                  ]}
                />

                <div className="sh-group">
                  <div className="sh-section-bar">
                    <span className="sh-section-title">
                      暗藏灯带 · {litStripsCount}/{smartState.lightStrips.length}
                    </span>
                  </div>
                  {smartState.lightStrips.map((strip) => {
                    const isFocused = focusedActiveStrip?.id === strip.id;
                    const label = strip.eeveePointId ? strip.name : (STRIP_ZONE_SHORT[strip.zone] ?? '展柜柜体');
                    const toggle = () => {
                      onToggleLightStrip(strip.id);
                      setFocusedStripId(strip.on ? null : strip.id);
                    };
                    return (
                      <React.Fragment key={strip.id}>
                        <div
                          role="button"
                          tabIndex={0}
                          aria-pressed={strip.on}
                          className={`sh-row ${strip.on ? 'is-on' : ''}`}
                          onClick={toggle}
                          onKeyDown={(e) => handleRowKeyDown(e, toggle)}
                          title={`${strip.name}（点击开关）`}
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${strip.on ? 'is-warm' : ''}`} aria-hidden="true" />
                              <span className="sh-row-name">{label}</span>
                            </div>
                            <div className="sh-row-right">
                              <span className={`sh-row-reading ${strip.on ? 'is-accent' : ''}`}>
                                {strip.on ? `${strip.brightness}% · ${strip.kelvin}K` : '已关'}
                              </span>
                              {strip.on && (
                                <button
                                  type="button"
                                  className={`sh-micro-icon-btn ${isFocused ? 'is-active' : ''}`}
                                  aria-label={`细调${strip.name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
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
                            name={strip.name}
                            displayName={label}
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

                <div className="sh-group">
                  <div className="sh-section-bar">
                    <span className="sh-section-title">
                      {smartState.lightingDesignMode === 'no_main_light'
                        ? `筒射轨道 · ${litLightsCount}/${smartState.lights.length}`
                        : `全屋主灯 · ${litLightsCount}/${smartState.lights.length}`}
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
                    const isRoomFocused = activeRoomId === light.roomId;
                    const isTuneFocused = focusedActiveLight?.id === light.id;
                    const roomLabel = roomMetricById.get(light.roomId)?.name ?? light.name;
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
                          className={`sh-row ${light.on ? 'is-on' : ''}`}
                          onClick={toggle}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onSelectRoom(light.roomId);
                          }}
                          onKeyDown={(e) => handleRowKeyDown(e, toggle)}
                          title="单击开关，双击定位房间"
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${light.on ? 'is-warm' : ''}`} aria-hidden="true" />
                              <span className="sh-row-name" title={displayName}>
                                {displayName}
                              </span>
                            </div>
                            <div className="sh-row-right">
                              <span className={`sh-row-reading ${light.on ? 'is-accent' : ''}`}>
                                {light.on ? `${light.brightness}% · ${formatKelvinShort(light.kelvin)}` : '已关'}
                              </span>
                              {light.on && (
                                <button
                                  type="button"
                                  className={`sh-micro-icon-btn ${isTuneFocused ? 'is-active' : ''}`}
                                  aria-label={`细调${light.name}`}
                                  title={`细调 ${light.name}`}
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
                              <button
                                type="button"
                                className={`sh-micro-icon-btn ${isRoomFocused ? 'is-active-cool' : ''}`}
                                aria-label={isRoomFocused ? `取消聚焦${roomLabel}` : `聚焦${roomLabel}`}
                                title={isRoomFocused ? '返回全屋视角' : `聚焦 ${roomLabel}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectRoom(isRoomFocused ? 'all' : light.roomId);
                                }}
                                onPointerDown={stopEvent}
                                onKeyDown={stopEvent}
                              >
                                <LocateFixed size={11} />
                              </button>
                            </div>
                          </div>
                        </div>
                        {isTuneFocused && (
                          <LightFinetuneStrip
                            name={light.name}
                            displayName={displayName}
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
              </div>
            )}

            {activeTab === 'environment' && (
              <div className="sh-tab-pane">
                <InlineDesignModeRow
                  title="空调方案"
                  lockSlot="ac-design-locked"
                  locked={Boolean(quoteContext?.lockDesignModes)}
                  disabled={designModesLocked}
                  hint={
                    designStageHint ??
                    (smartState.acDesignMode === 'central'
                      ? '超薄嵌入式无边框线性风口'
                      : '客卧高位挂装分体壁挂室内机')
                  }
                  options={[
                    {
                      active: smartState.acDesignMode === 'central',
                      label: '中央',
                      onClick: () => onChangeAcDesignMode('central'),
                    },
                    {
                      active: smartState.acDesignMode === 'wall_split',
                      label: '挂机',
                      onClick: () => onChangeAcDesignMode('wall_split'),
                    },
                  ]}
                />

                {smartState.acs.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">
                        空调 · {activeAcCount}/{smartState.acs.length} 运行
                      </span>
                    </div>
                    {smartState.acs.map((ac) => {
                      const modeMeta = AC_MODE_META[ac.mode];
                      return (
                        <div
                          key={ac.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={ac.on}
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
                              {ac.on ? `${modeMeta.label} · ${ac.targetTemp}°` : `已关 · ${ac.targetTemp}°`}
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
                      <span className="sh-section-title">
                        水地暖 · {activeFloorHeatingCount}/{smartState.floorHeating.length}
                      </span>
                      <div className="sh-quick-actions">
                        <button
                          type="button"
                          className={`sh-mini-action ${smartState.floorHeatingPipeVisible ? 'is-active' : ''}`}
                          aria-pressed={smartState.floorHeatingPipeVisible}
                          onClick={() => onToggleFloorHeatingPipeVisible(!smartState.floorHeatingPipeVisible)}
                          title="开启或关闭全屋 3D 地暖 PEX 盘管铺设透视"
                        >
                          透视
                        </button>
                        <button
                          type="button"
                          className={`sh-mini-action ${allFloorHeatingOn ? 'is-active' : ''}`}
                          onClick={() => onToggleAllFloorHeating(true)}
                        >
                          全开
                        </button>
                        <button
                          type="button"
                          className={`sh-mini-action ${activeFloorHeatingCount === 0 ? 'is-active' : ''}`}
                          onClick={() => onToggleAllFloorHeating(false)}
                        >
                          全关
                        </button>
                      </div>
                    </div>
                    {smartState.floorHeating.map((fh) => {
                      const isRoomFocused = activeRoomId === fh.roomId;
                      return (
                        <div
                          key={fh.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={fh.on}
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
                            <div className="sh-row-right">
                              <span className={`sh-row-reading ${fh.on ? 'is-heat' : ''}`}>
                                {fh.on ? `供水 ${fh.waterTempC}°` : `待机 · ${fh.targetTemp}°`}
                              </span>
                              <button
                                type="button"
                                className={`sh-micro-icon-btn ${isRoomFocused ? 'is-active-cool' : ''}`}
                                aria-label={`聚焦${fh.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectRoom(isRoomFocused ? 'all' : fh.roomId);
                                }}
                                onPointerDown={stopEvent}
                                onKeyDown={stopEvent}
                              >
                                <LocateFixed size={11} />
                              </button>
                            </div>
                          </div>
                          {fh.on && (
                            <div className="sh-row-sub" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                              <span className="sh-section-meta">设定室温</span>
                              <div className="sh-stepper">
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
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {smartState.curtains.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">电动窗帘</span>
                      <div className="sh-quick-actions">
                        <button
                          type="button"
                          className={`sh-mini-action ${allCurtainsOpen ? 'is-active-cool' : ''}`}
                          onClick={() => onToggleAllCurtains(100)}
                        >
                          全开
                        </button>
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
                              {formatCurtainStatus(curtain.openPercent)}
                            </span>
                          </div>
                          <div className="sh-row-sub" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                            <input
                              type="range"
                              className="sh-range is-cool"
                              aria-label={`${curtain.name}开合度`}
                              min={0}
                              max={100}
                              value={curtain.openPercent}
                              style={{ '--sh-pct': `${curtain.openPercent}%` } as React.CSSProperties}
                              onChange={(e) => onChangeCurtain(curtain.id, Number(e.target.value))}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {smartState.tvs.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">智慧屏</span>
                    </div>
                    {smartState.tvs.map((tv) => (
                      <div
                        key={tv.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={tv.on}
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
                            {tv.on ? '观影中' : '待机'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'security' && (
              <div className="sh-tab-pane">
                <div className="sh-mode-row" role="group" aria-label="布防模式切换">
                  <span className="sh-section-title">安防布防</span>
                  <div className="sh-inline-seg">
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

                {(smartState.security.locks.length > 0 || smartState.security.cameras.length > 0) && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">门锁与监控</span>
                    </div>
                    {smartState.security.locks.map((lock) => (
                      <div
                        key={lock.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={lock.locked}
                        className={`sh-row is-on`}
                        onClick={() => onToggleLock(lock.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, () => onToggleLock(lock.id))}
                      >
                        <div className="sh-row-main">
                          <div className="sh-row-left">
                            <span className={`sh-dot ${lock.locked ? 'is-safe' : 'is-heat'}`} aria-hidden="true" />
                            <span className="sh-row-name">{lock.name}</span>
                          </div>
                          <span className={`sh-row-reading ${lock.locked ? 'is-safe' : 'is-heat'}`}>
                            {lock.batteryPct}% · {lock.locked ? '已反锁' : '未上锁'}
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
                            {cam.on ? (cam.motionDetected ? '侦测移动' : '巡航中') : '休眠'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {smartState.security.contacts.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">门窗磁传感</span>
                      <span className="sh-section-meta">
                        {openContactsCount > 0 ? `${openContactsCount} 处开启` : '全部闭合'}
                      </span>
                    </div>
                    {smartState.security.contacts.map((c) => (
                      <div
                        key={c.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={c.open}
                        className={`sh-row ${c.open ? 'is-on' : ''}`}
                        onClick={() => onToggleContact(c.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, () => onToggleContact(c.id))}
                      >
                        <div className="sh-row-main">
                          <div className="sh-row-left">
                            <span
                              className={`sh-dot ${c.open ? (armMode !== 'disarmed' ? 'is-alert' : 'is-heat') : 'is-safe'}`}
                              aria-hidden="true"
                            />
                            <span className="sh-row-name">{c.name}</span>
                          </div>
                          <span
                            className={`sh-row-reading ${c.open ? (armMode !== 'disarmed' ? 'is-alert' : 'is-heat') : ''}`}
                          >
                            {c.open ? '开启' : '闭合'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {smartState.security.presence.length > 0 && (
                  <div className="sh-group">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">存在雷达</span>
                      <span className="sh-section-meta">毫米波</span>
                    </div>
                    {smartState.security.presence.map((s) => (
                      <div
                        key={s.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={s.occupied}
                        className={`sh-row ${s.occupied ? 'is-on' : ''}`}
                        onClick={() => onTogglePresence(s.id)}
                        onKeyDown={(e) => handleRowKeyDown(e, () => onTogglePresence(s.id))}
                      >
                        <div className="sh-row-main">
                          <div className="sh-row-left">
                            <span className={`sh-dot ${s.occupied ? 'is-cool' : ''}`} aria-hidden="true" />
                            <span className="sh-row-name">{s.name}</span>
                          </div>
                          <span className={`sh-row-reading ${s.occupied ? 'is-cool' : ''}`}>
                            {s.occupied ? '有人' : '无人'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="sh-group">
                  {smartState.security.hazards.length > 0 && (
                    <>
                      <div className="sh-section-bar">
                        <span className="sh-section-title">环境哨兵 · 24h</span>
                      </div>
                      {smartState.security.hazards.map((h) => (
                        <div
                          key={h.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={h.triggered}
                          className={`sh-row ${h.triggered ? 'is-on' : ''}`}
                          onClick={() => onToggleHazardAlert(h.id)}
                          onKeyDown={(e) => handleRowKeyDown(e, () => onToggleHazardAlert(h.id))}
                        >
                          <div className="sh-row-main">
                            <div className="sh-row-left">
                              <span className={`sh-dot ${h.triggered ? 'is-alert' : 'is-safe'}`} aria-hidden="true" />
                              <span className="sh-row-name">{h.name}</span>
                            </div>
                            <span className={`sh-row-reading ${h.triggered ? 'is-alert' : 'is-safe'}`}>
                              {h.triggered ? '告警' : '正常'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                  <button
                    type="button"
                    className={`sh-drill-btn ${activeAlert ? 'is-clear' : ''}`}
                    onClick={() => (activeAlert ? onClearAlert() : onToggleHazardAlert())}
                  >
                    <Siren size={12} />
                    <span>{activeAlert ? '解除告警' : '演练告警'}</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'energy' && (
              <div className="sh-tab-pane">
                <div className="sh-energy-hero">
                  <div className="sh-metric-col">
                    <span className="sh-stat-label">实时功耗</span>
                    <div className="sh-stat-value">
                      <span className="sh-stat-num is-accent">{powerDisplayVal}</span>
                      <span className="sh-stat-unit">{isKw ? 'kW' : 'W'}</span>
                    </div>
                  </div>
                  <div className="sh-metric-col">
                    <span className="sh-stat-label">今日累计</span>
                    <div className="sh-stat-value">
                      <span className="sh-stat-num">{smartState.todayEnergyKwh.toFixed(1)}</span>
                      <span className="sh-stat-unit">kWh</span>
                    </div>
                  </div>
                </div>

                <div className="sh-climate-ribbon">
                  <div className="sh-climate-cell">
                    <span className="sh-climate-k">均温</span>
                    <span className="sh-climate-v">{wholeHomeStats.tempC.toFixed(1)}°</span>
                  </div>
                  <div className="sh-climate-cell">
                    <span className="sh-climate-k">湿度</span>
                    <span className="sh-climate-v">{wholeHomeStats.humidityPct}%</span>
                  </div>
                  <div className="sh-climate-cell">
                    <span className="sh-climate-k">PM2.5</span>
                    <span className="sh-climate-v is-safe">
                      {wholeHomeStats.pm25} {getPmGrade(wholeHomeStats.pm25)}
                    </span>
                  </div>
                </div>

                <div className="sh-group">
                  <div className="sh-section-bar">
                    <span className="sh-section-title">分项功率占比</span>
                    <span className="sh-section-meta">{Math.round(smartState.totalPowerW)} W</span>
                  </div>
                  <div className="sh-breakdown-list">
                    {energyBreakdown.map((item) => (
                      <div key={item.key} className="sh-breakdown-row">
                        <div className="sh-breakdown-meta">
                          <span className="sh-breakdown-label">
                            <span className={`sh-dot ${item.barClass}`} aria-hidden="true" />
                            <span>{item.label}</span>
                          </span>
                          <span className="sh-breakdown-val">
                            {item.watts}W · {item.pct}%
                          </span>
                        </div>
                        <div className="sh-breakdown-track">
                          <div
                            className={`sh-breakdown-fill ${item.barClass}`}
                            style={{ width: `${clamp(item.pct, item.watts > 0 ? 4 : 0, 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <HourlyEnergyChart series={smartState.hourlyEnergySeries} />
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};

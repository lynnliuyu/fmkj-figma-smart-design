import React, { useEffect, useId, useMemo, useState } from 'react';
import { clamp } from '../core/geometryUtils';
import {
  AirVent, AppWindow, BarChart3, Battery, Blinds, Car, ChevronDown, ChevronUp,
  DoorClosed, DoorOpen, Droplets, Film, Flame, Home, Lightbulb, LocateFixed,
  Lock, LogOut, Minus, Moon, Plus, Power, Radar, ShieldAlert, ShieldCheck,
  ShieldOff, Siren, SlidersHorizontal, Snowflake, Sparkles, Sun, Tv, Unlock,
  Video, VideoOff, Wind, X, Zap,
} from 'lucide-react';
import type { AcDesignMode, CompiledFloorPlan, LightingDesignMode } from '../core/types';
import type { EeveeQuoteContext } from '../eevee';
import { SMART_SCENE_PRESETS } from '../smart/smartHomeEngine';
import type { AcMode, SecurityArmMode, SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';
import './smartControl.css';

export interface SmartControlPanelProps {
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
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

const DOMAIN_TABS: Array<{ id: ControlDomainTab; label: string; icon: React.ReactNode }> = [
  { id: 'lighting', label: '灯光', icon: <Lightbulb size={12} strokeWidth={1.9} /> },
  { id: 'environment', label: '环境', icon: <AirVent size={12} strokeWidth={1.9} /> },
  { id: 'security', label: '安防', icon: <ShieldCheck size={12} strokeWidth={1.9} /> },
  { id: 'energy', label: '能耗', icon: <BarChart3 size={12} strokeWidth={1.9} /> },
];

const SCENE_SHORT_LABELS: Record<SmartSceneId, string> = {
  home: '回家', warm_vibe: '暖居', soft_glow: '柔光', cinema: '影院', bright: '全亮', night: '起夜', away: '离家',
};

const SCENE_ICONS: Record<SmartSceneId, React.ReactNode> = {
  home: <Home size={13} strokeWidth={1.9} />,
  warm_vibe: <Flame size={13} strokeWidth={1.9} />,
  soft_glow: <Sparkles size={13} strokeWidth={1.9} />,
  cinema: <Film size={13} strokeWidth={1.9} />,
  bright: <Sun size={13} strokeWidth={1.9} />,
  night: <Moon size={13} strokeWidth={1.9} />,
  away: <LogOut size={13} strokeWidth={1.9} />,
};

const KELVIN_PRESETS = [
  { kelvin: 2700, label: '暖光 2700K', dotClass: 'k-warm' },
  { kelvin: 3500, label: '柔光 3500K', dotClass: 'k-soft' },
  { kelvin: 5000, label: '日光 5000K', dotClass: 'k-cool' },
] as const;

const AC_MODE_META: Record<AcMode, { label: string; toneClass: string; icon: React.ReactNode }> = {
  cool: { label: '制冷', toneClass: 'sh-tone-cool', icon: <Snowflake size={11} strokeWidth={1.9} /> },
  heat: { label: '制热', toneClass: 'sh-tone-heat', icon: <Flame size={11} strokeWidth={1.9} /> },
  fan: { label: '送风', toneClass: 'sh-tone-mint', icon: <Wind size={11} strokeWidth={1.9} /> },
};
const AC_MODE_ORDER: AcMode[] = ['cool', 'heat', 'fan'];

const ARM_MODE_OPTIONS: Array<{ mode: SecurityArmMode; label: string; toneClass: string; icon: React.ReactNode }> = [
  { mode: 'disarmed', label: '撤防', toneClass: 'arm-disarmed', icon: <ShieldOff size={12} strokeWidth={1.9} /> },
  { mode: 'home_armed', label: '居家', toneClass: 'arm-home', icon: <ShieldCheck size={12} strokeWidth={1.9} /> },
  { mode: 'away_armed', label: '离家', toneClass: 'arm-away', icon: <ShieldAlert size={12} strokeWidth={1.9} /> },
];
const ARM_MODE_SUMMARY: Record<SecurityArmMode, string> = { disarmed: '已撤防', home_armed: '居家布防', away_armed: '离家布防' };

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

const STANDBY_WATTS = 42;
const HOURLY_LABELS = ['00', '03', '06', '09', '12', '15', '18', '21'];
const STRIP_ZONE_SHORT: Record<string, string> = {
  ceiling_cove: '吊顶灯槽', tv_backdrop: '电视背墙', bed_headboard: '卧室床头',
};

const getClosestKelvinPreset = (k: number) => (k <= 3100 ? 2700 : k <= 4250 ? 3500 : 5000);
const formatKelvinShort = (k: number) => (k <= 3100 ? '暖光' : k <= 4250 ? '柔光' : '日光');
const formatCurtainStatus = (pct: number) => (pct <= 0 ? '已合拢' : pct >= 99 ? '全开' : `${Math.round(pct)}%`);
const getPmGrade = (pm25: number) => (pm25 <= 35 ? '优' : pm25 <= 75 ? '良' : '中');
const stopCardEvent = (e: React.SyntheticEvent) => e.stopPropagation();
const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, onActivate: () => void) => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    onActivate();
  }
};

const DesignModeCard: React.FC<{
  title: string;
  badgeText: string;
  lockSlot: string;
  locked: boolean;
  disabled: boolean;
  hint: string;
  lockTooltip?: string;
  options: Array<{ active: boolean; label: string; onClick: () => void }>;
}> = ({ title, badgeText, lockSlot, locked, disabled, hint, lockTooltip, options }) => (
  <div className="sh-lighting-mode-card" role="group" aria-label={title}>
    <div className="sh-lighting-mode-head">
      <span className="sh-section-title">{title}</span>
      <div className="sh-lighting-mode-badges">
        {locked && (
          <span className="sh-lighting-lock-chip" data-slot={lockSlot} title={lockTooltip}>
            <Lock size={10} /> 已锁定
          </span>
        )}
        <span className="sh-lighting-mode-badge">{badgeText}</span>
      </div>
    </div>
    <div className="sh-lighting-mode-seg">
      {options.map((opt) => (
        <button
          key={opt.label}
          type="button"
          disabled={disabled}
          className={`sh-lighting-mode-btn ${opt.active ? 'active' : ''}`}
          aria-pressed={opt.active}
          onClick={opt.onClick}
        >
          {opt.label}
        </button>
      ))}
    </div>
    <div className="sh-lighting-mode-hint">{hint}</div>
  </div>
);

const LightFinetuneBar: React.FC<{
  badge: string;
  name: string;
  displayName?: string;
  kelvinGroupLabel: string;
  brightness: number;
  kelvin: number;
  onChange: (patch: { brightness?: number; kelvin?: number }) => void;
}> = ({ badge, name, displayName, kelvinGroupLabel, brightness, kelvin, onChange }) => (
  <div className="sh-light-finetune" role="region" aria-label={`${name}细调条`}>
    <div className="sh-finetune-head">
      <div className="sh-finetune-title-wrap">
        <span className="sh-finetune-badge">{badge}</span>
        <span className="sh-finetune-name" title={displayName ?? name}>{displayName ?? name}</span>
      </div>
      <span className="sh-finetune-value">{brightness}%</span>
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
    <div className="sh-kelvin-pills" role="group" aria-label={kelvinGroupLabel}>
      {KELVIN_PRESETS.map((preset) => {
        const active = getClosestKelvinPreset(kelvin) === preset.kelvin;
        return (
          <button
            key={preset.kelvin}
            type="button"
            title={preset.label}
            aria-label={preset.label}
            aria-pressed={active}
            className={`sh-kelvin-chip ${active ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange({ kelvin: preset.kelvin });
            }}
          >
            <span className={`sh-kelvin-dot ${preset.dotClass}`} />
            <span>{preset.label}</span>
          </button>
        );
      })}
    </div>
  </div>
);

const SensorChip: React.FC<{
  pressed: boolean;
  toneClass: string;
  icon: React.ReactNode;
  name: string;
  status: string;
  title: string;
  onClick: () => void;
}> = ({ pressed, toneClass, icon, name, status, title, onClick }) => (
  <button type="button" aria-pressed={pressed} className={`sh-sensor-chip ${toneClass}`} onClick={onClick} title={title}>
    <span className="sh-sensor-icon">{icon}</span>
    <span className="sh-sensor-body">
      <span className="sh-sensor-name">{name}</span>
      <span className="sh-sensor-status">{status}</span>
    </span>
  </button>
);

/** 8 时段极简柔光 SVG 能耗柱状图 */
const HourlyEnergyChart: React.FC<{ series: number[] }> = ({ series }) => {
  const uid = useId().replace(/:/g, '');
  const chartData = useMemo(() => {
    const raw = series.length > 0 ? series.slice(-8) : [0.42, 0.38, 0.55, 0.92, 1.18, 0.86, 1.45, 1.24];
    const maxVal = Math.max(...raw, 0.2);
    return {
      maxVal,
      bars: raw.map((val, idx) => ({
        val, label: HOURLY_LABELS[idx] ?? `${idx * 3}`, ratio: clamp(val / maxVal, 0.12, 1), isPeak: val >= maxVal - 0.001,
      })),
    };
  }, [series]);

  const svgWidth = 240;
  const svgHeight = 90;
  const topPad = 16;
  const plotHeight = svgHeight - topPad - 17;
  const colWidth = svgWidth / chartData.bars.length;
  const barWidth = 11;

  return (
    <div className="sh-chart-card">
      <div className="sh-chart-head">
        <span className="sh-chart-title">分时用电趋势</span>
        <span className="sh-chart-peak">峰值 {chartData.maxVal.toFixed(2)} kWh</span>
      </div>
      <svg className="sh-chart-svg" viewBox={`0 0 ${svgWidth} ${svgHeight}`} role="img" aria-label="8 时段能耗柱状图">
        <defs>
          <linearGradient id={`sh-bar-norm-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#bae6fd" stopOpacity="0.14" />
          </linearGradient>
          <linearGradient id={`sh-bar-peak-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffecd1" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#ffd092" stopOpacity="0.24" />
          </linearGradient>
        </defs>
        {[0.3, 0.65, 1].map((lineRatio, idx) => {
          const y = topPad + plotHeight * (1 - lineRatio);
          return <line key={idx} x1={4} y1={y} x2={svgWidth - 4} y2={y} className="sh-chart-gridline" />;
        })}
        {chartData.bars.map((bar, idx) => {
          const barH = Math.max(8, Math.round(bar.ratio * plotHeight));
          const x = idx * colWidth + (colWidth - barWidth) / 2;
          const y = topPad + plotHeight - barH;
          const cx = x + barWidth / 2;
          return (
            <g key={idx}>
              <title>{`${bar.label}:00 · ${bar.val.toFixed(2)} kWh`}</title>
              <rect x={x} y={y} width={barWidth} height={barH} rx={5.5} ry={5.5} fill={bar.isPeak ? `url(#sh-bar-peak-${uid})` : `url(#sh-bar-norm-${uid})`} />
              {bar.isPeak && <text x={cx} y={y - 5} textAnchor="middle" className="sh-chart-peak-val">{bar.val.toFixed(1)}</text>}
              <text x={cx} y={svgHeight - 3} textAnchor="middle" className="sh-chart-axis-text">{bar.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const SmartControlPanel: React.FC<SmartControlPanelProps> = ({
  compiled, smartState, activeRoomId, onSelectRoom, onApplyScene,
  onChangeLightingDesignMode, onChangeAcDesignMode, onToggleLightStrip, onChangeLightStrip,
  onToggleAllLights, onToggleLight, onChangeLight, onChangeCurtain, onToggleAllCurtains,
  onToggleAc, onChangeAc, onToggleFloorHeating, onChangeFloorHeatingTemp, onToggleAllFloorHeating,
  onToggleFloorHeatingPipeVisible, onToggleTv, onSetArmMode, onToggleLock, onToggleContact,
  onToggleCamera, onTogglePresence, onToggleHazardAlert, onClearAlert, onChangeGarageDoor,
  onToggleEvCharger, onVehicleArrive, onVehicleDepart, onVehiclePrecondition,
  collapsed, onToggleCollapsed, readOnly = false, sandboxMode = false, quoteContext = null, pendingCount = 0,
}) => {
  const designModesLocked = Boolean(readOnly || quoteContext?.lockDesignModes);
  const designStageHint = quoteContext?.isFinalized
    ? quoteContext.lockReason || '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    : quoteContext && !readOnly ? '方案对比预览，最终以点位图与定稿报价为准' : null;
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<ControlDomainTab>('lighting');
  const [focusedLightId, setFocusedLightId] = useState<string | null>(null);
  const [focusedStripId, setFocusedStripId] = useState<string | null>(null);

  useEffect(() => {
    setFocusedLightId(null);
    setFocusedStripId(null);
  }, [compiled]);

  const isCollapsed = collapsed ?? internalCollapsed;
  const handleToggleCollapse = () => (onToggleCollapsed ? onToggleCollapsed() : setInternalCollapsed((v) => !v));

  const roomMetricById = useMemo(() => new Map(compiled.roomMetrics.map((rm) => [rm.id, rm])), [compiled.roomMetrics]);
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

  const focusedRoomName = activeRoomId === 'all' ? null : (roomMetricById.get(activeRoomId)?.name ?? smartState.rooms[activeRoomId]?.roomName ?? null);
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
    return smartState.lights.find((l) => l.on) ?? null;
  }, [smartState.lights, focusedLightId, focusedActiveStrip]);

  const activeAcCount = useMemo(() => smartState.acs.filter((ac) => ac.on).length, [smartState.acs]);
  const activeFloorHeatingCount = useMemo(() => smartState.floorHeating.filter((f) => f.on).length, [smartState.floorHeating]);
  const allFloorHeatingOn = smartState.floorHeating.length > 0 && activeFloorHeatingCount === smartState.floorHeating.length;
  const allCurtainsOpen = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent >= 95);
  const allCurtainsClosed = smartState.curtains.length > 0 && smartState.curtains.every((c) => c.openPercent <= 0);

  const wholeHomeStats = useMemo(() => {
    const entries = Object.values(smartState.rooms);
    if (entries.length === 0) return { tempC: 24.8, humidityPct: 50, pm25: 12 };
    let temp = 0; let hum = 0; let pm = 0;
    for (const r of entries) { temp += r.tempC; hum += r.humidityPct; pm += r.pm25; }
    return { tempC: Number((temp / entries.length).toFixed(1)), humidityPct: Math.round(hum / entries.length), pm25: Math.round(pm / entries.length) };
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
    for (const fh of smartState.floorHeating) if (fh.on) fhWatts += Math.round(fh.ratedWatts * clamp(0.72 + (fh.targetTemp - 18) * 0.055, 0.5, 1.25));
    let lightingWatts = 0;
    for (const l of smartState.lights) if (l.on) lightingWatts += Math.round((l.ratedWatts * l.brightness) / 100);
    let mediaWatts = smartState.baseboardStrip.on ? Math.round((smartState.baseboardStrip.ratedWatts * smartState.baseboardStrip.brightness) / 100) : 0;
    for (const s of smartState.lightStrips) if (s.on) mediaWatts += Math.round((s.ratedWatts * s.brightness) / 100);
    for (const tv of smartState.tvs) if (tv.on) mediaWatts += tv.ratedWatts;
    let secWatts = STANDBY_WATTS;
    for (const cam of smartState.security.cameras) if (cam.on) secWatts += 8;

    const total = Math.max(1, smartState.totalPowerW || acWatts + fhWatts + lightingWatts + mediaWatts + secWatts);
    const makeRow = (key: string, label: string, watts: number, barClass: string) => ({ key, label, watts, pct: Math.round((watts / total) * 100), barClass });
    return [
      makeRow('ac', '空调', acWatts, 'is-cyan'),
      ...(fhWatts > 0 || smartState.floorHeating.length > 0 ? [makeRow('floor_heating', '水地暖', fhWatts, 'is-terracotta')] : []),
      makeRow('lighting', '照明', lightingWatts, 'is-amber'),
      makeRow('media', '灯带影音', mediaWatts, 'is-indigo'),
      makeRow('security', '安防待机', secWatts, 'is-mint'),
    ];
  }, [smartState.acs, smartState.floorHeating, smartState.lights, smartState.lightStrips, smartState.baseboardStrip, smartState.tvs, smartState.security.cameras, smartState.totalPowerW]);

  const activeAlert = smartState.security.activeAlert;
  const armMode = smartState.security.armMode;
  const openContactsCount = smartState.security.contacts.filter((c) => c.open).length;
  const isKw = smartState.totalPowerW >= 1000;
  const powerDisplayVal = isKw ? (smartState.totalPowerW / 1000).toFixed(2) : String(Math.round(smartState.totalPowerW));
  const statusSummary = formatSmartControlStatusSummary(smartState);
  const veh0 = smartState.vehicles[0];
  const gd0 = smartState.garageDoors[0];
  const ch0 = smartState.evChargers[0];

  return (
    <aside
      className={`sh-control-deck ${isCollapsed ? 'is-collapsed' : ''} ${activeAlert ? 'has-alert' : ''} ${readOnly ? 'is-readonly' : ''} ${sandboxMode ? 'is-sandbox' : ''}`}
      data-slot="smart-control-deck"
      data-collapsed={isCollapsed ? 'true' : 'false'}
      data-sandbox={sandboxMode ? 'true' : 'false'}
      aria-label="全屋智控面板"
    >
      {!isCollapsed && activeAlert && (
        <div className="sh-alert-banner" role="alert" onClick={() => onSelectRoom(activeAlert.roomId)} title="点击定位告警所在房间">
          <div className="sh-alert-main">
            <Siren size={14} className="sh-alert-icon" />
            <span className="sh-alert-text">{activeAlert.message}</span>
          </div>
          <button type="button" className="sh-alert-clear-btn" onClick={(e) => { e.stopPropagation(); onClearAlert(); }} onKeyDown={stopCardEvent}>解除告警</button>
        </div>
      )}

      <div className="sh-deck-header">
        <div className="sh-deck-title-group">
          <div className="sh-deck-title">
            <span className={`sh-header-dot ${activeAlert ? 'is-alert' : armMode === 'disarmed' ? 'is-disarmed' : 'is-safe'}`} />
            <span>全屋智控</span>
            {readOnly && <span className="sh-readonly-chip">只读</span>}
            {!readOnly && sandboxMode && <span className="sh-sandbox-chip" title="纯前端 3D 沙盒试玩 · 零回写">沙盒</span>}
            {!readOnly && pendingCount > 0 && <span className="sh-sync-chip">确认中</span>}
          </div>
          <div
            className="sh-deck-summary"
            data-slot="smart-control-summary"
            data-active-scene={smartState.activeScene}
            title={activeAlert ? activeAlert.message : statusSummary}
          >
            {isCollapsed && activeAlert ? `告警 · ${activeAlert.message}` : statusSummary}
          </div>
        </div>
        <div className="sh-deck-header-actions">
          {!isCollapsed && focusedRoomName && (
            <button type="button" className="sh-focus-reset-pill" onClick={() => onSelectRoom('all')} title="退出房间聚焦，返回全屋轴测视角">
              <span>{focusedRoomName}</span>
              <X size={11} />
            </button>
          )}
          <button
            type="button"
            className="sh-collapse-btn"
            data-action="smart-panel-toggle"
            onClick={handleToggleCollapse}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? '展开全屋智控面板' : '收起全屋智控面板'}
            title={isCollapsed ? '展开面板' : '收起为悬浮胶囊'}
          >
            {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <>
          <div className="sh-scene-strip" role="group" aria-label="智能场景模式">
            {SMART_SCENE_PRESETS.map((scene) => {
              const isActive = smartState.activeScene === scene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  className={`sh-scene-pill ${isActive ? 'active' : ''}`}
                  onClick={() => { setFocusedLightId(null); onApplyScene(scene.id); }}
                  title={`${scene.nameZh}：${scene.description}`}
                  aria-pressed={isActive}
                >
                  {SCENE_ICONS[scene.id]}
                  <span>{SCENE_SHORT_LABELS[scene.id]}</span>
                </button>
              );
            })}
          </div>

          {(gd0 || ch0 || veh0) && (
            <div className="sh-car-home-card" data-slot="car-home-ecosystem-card" role="region" aria-label="人车家全生态智控">
              <div className="sh-car-home-head">
                <span className="sh-car-home-title"><Car size={13} strokeWidth={2} />人 · 车 · 家</span>
                {veh0 && (
                  <span className="sh-car-home-status">
                    {veh0.presence === 'arriving' ? '入库联动中' : veh0.presence === 'departing' ? '出库布防中' : veh0.presence === 'away' ? '已离家' : veh0.cabinPrecondition === 'heating' ? `预热 ${veh0.targetCabinTempC}°C` : veh0.cabinPrecondition === 'cooling' ? `预冷 ${veh0.targetCabinTempC}°C` : '在库待命'}
                  </span>
                )}
              </div>
              <div className="sh-car-home-row">
                {gd0 && (
                  <button type="button" disabled={readOnly} data-slot="car-home-garage-door-btn" className={`sh-ch-chip ${gd0.openPercent > 50 ? 'is-active' : ''}`} onClick={() => onChangeGarageDoor?.(gd0.id, gd0.openPercent > 50 ? 0 : 100)}>
                    {gd0.openPercent > 50 ? <DoorOpen size={12} /> : <DoorClosed size={12} />}
                    <span>车库门 {Math.round(gd0.openPercent)}%</span>
                  </button>
                )}
                {ch0 && (
                  <button type="button" disabled={readOnly} data-slot="car-home-ev-charge-btn" className={`sh-ch-chip ${ch0.charging ? 'is-eco' : ''}`} onClick={() => onToggleEvCharger?.(ch0.id, ch0.ratedKw || 11)}>
                    <Zap size={12} />
                    <span>{ch0.charging ? `充电中 ${ch0.powerKw}kW` : `车位充电 ${ch0.socPct}%`}</span>
                  </button>
                )}
              </div>
              {veh0 && (
                <div className="sh-car-home-actions">
                  <button type="button" disabled={readOnly} data-slot="car-home-arrive-btn" className={`sh-ch-act-btn ${veh0.presence === 'arriving' ? 'is-active' : ''}`} onClick={() => onVehicleArrive?.(veh0.id)}>车辆回家</button>
                  <button type="button" disabled={readOnly} data-slot="car-home-depart-btn" className={`sh-ch-act-btn ${veh0.presence === 'departing' || veh0.presence === 'away' ? 'is-active' : ''}`} onClick={() => onVehicleDepart?.(veh0.id)}>车辆离家</button>
                  <button type="button" disabled={readOnly} data-slot="car-home-preheat-btn" className={`sh-ch-act-btn ${veh0.cabinPrecondition === 'heating' ? 'is-warm' : ''}`} onClick={() => onVehiclePrecondition?.(veh0.id, veh0.cabinPrecondition === 'heating' ? 'off' : 'heating', 24)} title="闭门安全预温 · 冬季制热 24°C">备车预热</button>
                  <button type="button" disabled={readOnly} data-slot="car-home-precool-btn" className={`sh-ch-act-btn ${veh0.cabinPrecondition === 'cooling' ? 'is-cool' : ''}`} onClick={() => onVehiclePrecondition?.(veh0.id, veh0.cabinPrecondition === 'cooling' ? 'off' : 'cooling', 22)} title="闭门安全预温 · 夏季制冷 22°C">备车预冷</button>
                </div>
              )}
              {smartState.lastCommandRejection?.code === 'GARAGE_DOOR_OPEN' && (
                <div className="sh-car-home-rejection" role="alert" data-slot="car-home-rejection-alert">{smartState.lastCommandRejection.reason}</div>
              )}
            </div>
          )}

          <div className="sh-domain-tabs" role="tablist" aria-label="设备控制域">
            {DOMAIN_TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} className={`sh-domain-tab ${activeTab === tab.id ? 'active' : ''}`} onClick={() => setActiveTab(tab.id)}>
                {tab.icon}
                <span>{tab.label}</span>
                {tab.id === 'security' && activeAlert && <span className="sh-tab-alert-dot" aria-label="安防告警中" />}
              </button>
            ))}
          </div>

          <div className="sh-tab-scroll">
            {activeTab === 'lighting' && (
              <div className="sh-tab-pane">
                <DesignModeCard
                  title="照明设计方案"
                  badgeText={smartState.lightingDesignMode === 'no_main_light' ? '无主灯' : '有主灯'}
                  lockSlot="lighting-design-locked"
                  locked={Boolean(quoteContext?.lockDesignModes)}
                  disabled={designModesLocked}
                  lockTooltip={designStageHint ?? undefined}
                  hint={designStageHint ?? (smartState.lightingDesignMode === 'no_main_light' ? '隐藏传统吸顶主灯 · 启用防眩深杯筒射灯 + 嵌入式磁吸轨道 + 暗藏灯带' : '保留传统吸顶/吊灯主照明 + 分区暗藏线性辅助灯带')}
                  options={[
                    { active: smartState.lightingDesignMode === 'main_light', label: '有主灯设计', onClick: () => onChangeLightingDesignMode('main_light') },
                    { active: smartState.lightingDesignMode === 'no_main_light', label: '无主灯设计', onClick: () => onChangeLightingDesignMode('no_main_light') },
                  ]}
                />

                <div className="sh-section-bar">
                  <span className="sh-section-title">暗藏线性灯带 · {litStripsCount}/{smartState.lightStrips.length}</span>
                </div>
                <div className="sh-strip-grid">
                  {smartState.lightStrips.map((strip) => {
                    const isFocused = focusedActiveStrip?.id === strip.id;
                    const toggle = () => { onToggleLightStrip(strip.id); setFocusedStripId(strip.on ? null : strip.id); };
                    return (
                      <div key={strip.id} role="button" tabIndex={0} aria-pressed={strip.on} className={`sh-strip-chip ${strip.on ? 'is-on' : ''} ${isFocused ? 'is-focused' : ''}`} onClick={toggle} onKeyDown={(e) => handleCardKeyDown(e, toggle)} title={`${strip.name}（点击开关，也可直接在 3D 场景点击灯带直控）`}>
                        <div className="sh-strip-chip-top">
                          <span className={`sh-strip-dot ${strip.on ? 'is-on' : ''}`} />
                          <span className="sh-strip-name">
                            {strip.eeveePointId ? strip.name : (STRIP_ZONE_SHORT[strip.zone] ?? '展柜柜体')}
                          </span>
                          {strip.on && (
                            <button type="button" className={`sh-tile-micro-btn ${isFocused ? 'active-warm' : ''}`} aria-label={`细调${strip.name}`} onClick={(e) => { e.stopPropagation(); setFocusedStripId(isFocused ? null : strip.id); }} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                              <SlidersHorizontal size={10} />
                            </button>
                          )}
                        </div>
                        <div className="sh-strip-sub">{strip.on ? `${strip.brightness}% · ${strip.kelvin}K` : '已关'}</div>
                      </div>
                    );
                  })}
                </div>

                {focusedActiveStrip && (
                  <LightFinetuneBar badge="灯带" name={focusedActiveStrip.name} kelvinGroupLabel="灯带色温" brightness={focusedActiveStrip.brightness} kelvin={focusedActiveStrip.kelvin} onChange={(patch) => onChangeLightStrip(focusedActiveStrip.id, patch)} />
                )}

                <div className="sh-section-bar">
                  <span className="sh-section-title">
                    {smartState.lightingDesignMode === 'no_main_light' ? `分区筒射/轨道 · ${litLightsCount}/${smartState.lights.length}` : `全屋主照明 · ${litLightsCount}/${smartState.lights.length}`}
                  </span>
                  <div className="sh-quick-actions">
                    <button type="button" className={`sh-mini-action ${allLightsOn ? 'is-active-amber' : ''}`} onClick={() => { setFocusedLightId(null); setFocusedStripId(null); onToggleAllLights(true); }}>全开</button>
                    <button type="button" className={`sh-mini-action ${allLightsOff ? 'is-active-muted' : ''}`} onClick={() => { setFocusedLightId(null); setFocusedStripId(null); onToggleAllLights(false); }}>全关</button>
                  </div>
                </div>

                {focusedActiveLight && (
                  <LightFinetuneBar badge="细调" name={focusedActiveLight.name} displayName={formatLightDisplayName(focusedActiveLight)} kelvinGroupLabel="快捷色温" brightness={focusedActiveLight.brightness} kelvin={focusedActiveLight.kelvin} onChange={(patch) => onChangeLight(focusedActiveLight.id, patch)} />
                )}

                <div className="sh-two-col-grid">
                  {smartState.lights.map((light) => {
                    const isRoomFocused = activeRoomId === light.roomId;
                    const isTuneFocused = focusedActiveLight?.id === light.id;
                    const roomLabel = roomMetricById.get(light.roomId)?.name ?? light.name;
                    const displayName = formatLightDisplayName(light);
                    return (
                      <div
                        key={light.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={light.on}
                        className={`sh-tile sh-light-tile ${light.on ? 'is-on sh-tone-warm' : ''} ${isRoomFocused ? 'is-room-focused' : ''} ${isTuneFocused ? 'is-tune-focused' : ''}`}
                        onClick={() => { onToggleLight(light.id); setFocusedStripId(null); setFocusedLightId(light.id); }}
                        onDoubleClick={(e) => { e.stopPropagation(); onSelectRoom(light.roomId); }}
                        onKeyDown={(e) => handleCardKeyDown(e, () => { onToggleLight(light.id); setFocusedLightId(light.id); })}
                        title="单击开关并聚焦细调，双击定位房间"
                      >
                        <div className="sh-tile-top">
                          <div className="sh-tile-icon-wrap"><Lightbulb size={15} strokeWidth={1.85} /></div>
                          <div className="sh-tile-top-right">
                            {light.on && (
                              <button type="button" className={`sh-tile-micro-btn ${isTuneFocused ? 'active-warm' : ''}`} aria-label={`细调${light.name}`} title={`细调 ${light.name}`} onClick={(e) => { e.stopPropagation(); setFocusedStripId(null); setFocusedLightId(light.id); }} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                                <SlidersHorizontal size={11} />
                              </button>
                            )}
                            <button type="button" className={`sh-tile-micro-btn ${isRoomFocused ? 'active-cool' : ''}`} aria-label={isRoomFocused ? `取消聚焦${roomLabel}` : `聚焦${roomLabel}`} title={isRoomFocused ? '返回全屋视角' : `聚焦 ${roomLabel}`} onClick={(e) => { e.stopPropagation(); onSelectRoom(isRoomFocused ? 'all' : light.roomId); }} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                              <LocateFixed size={11} />
                            </button>
                          </div>
                        </div>
                        <div className="sh-tile-meta">
                          <div className="sh-tile-name" title={displayName}>{displayName}</div>
                          <div className="sh-tile-sub">{light.on ? `${light.brightness}% · ${formatKelvinShort(light.kelvin)}` : '已关'}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'environment' && (
              <div className="sh-tab-pane">
                <DesignModeCard
                  title="空调配置方案"
                  badgeText={smartState.acDesignMode === 'central' ? '中央空调' : '挂机空调'}
                  lockSlot="ac-design-locked"
                  locked={Boolean(quoteContext?.lockDesignModes)}
                  disabled={designModesLocked}
                  lockTooltip={designStageHint ?? undefined}
                  hint={designStageHint ?? (smartState.acDesignMode === 'central' ? '隐藏壁挂内机 · 启用超薄嵌入式无边框线性风口（自动避让吊顶灯带）' : '客卧实体墙面高位挂装极简流线瓷白分体壁挂室内机')}
                  options={[
                    { active: smartState.acDesignMode === 'central', label: '中央空调', onClick: () => onChangeAcDesignMode('central') },
                    { active: smartState.acDesignMode === 'wall_split', label: '挂机空调', onClick: () => onChangeAcDesignMode('wall_split') },
                  ]}
                />

                {smartState.acs.length > 0 && (
                  <div className="sh-group-block">
                    <div className="sh-section-bar"><span className="sh-section-title">空调控制 · {activeAcCount}/{smartState.acs.length} 运行</span></div>
                    <div className="sh-stack-list">
                      {smartState.acs.map((ac) => {
                        const modeMeta = AC_MODE_META[ac.mode];
                        return (
                          <div key={ac.id} role="button" tabIndex={0} aria-pressed={ac.on} className={`sh-tile sh-ac-card ${ac.on ? `is-on ${modeMeta.toneClass}` : ''}`} onClick={() => onToggleAc(ac.id)} onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(ac.id))}>
                            <div className="sh-ac-header">
                              <div className="sh-ac-left">
                                <div className="sh-tile-icon-wrap"><AirVent size={15} strokeWidth={1.85} /></div>
                                <div className="sh-tile-meta">
                                  <div className="sh-tile-name" title={ac.name}>{ac.name}</div>
                                  <div className="sh-tile-sub">{ac.on ? `${modeMeta.label}运行` : `已关机 · 预设 ${ac.targetTemp}°`}</div>
                                </div>
                              </div>
                              <button type="button" className={`sh-ac-power-pill ${ac.on ? 'is-on' : ''}`} aria-label={ac.on ? `关闭${ac.name}` : `开启${ac.name}`} onClick={(e) => { e.stopPropagation(); onToggleAc(ac.id); }} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                                <Power size={10} /><span>{ac.on ? '运行' : '关闭'}</span>
                              </button>
                            </div>
                            {ac.on && (
                              <div className="sh-ac-controls" onClick={stopCardEvent} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                                <div className="sh-temp-hero" role="group" aria-label="设定温度">
                                  <button type="button" className="sh-temp-circle-btn" disabled={ac.targetTemp <= 16} aria-label="降低温度" onClick={(e) => { e.stopPropagation(); onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp - 1, 16, 30) }); }}><Minus size={13} strokeWidth={1.9} /></button>
                                  <span className="sh-temp-display">{ac.targetTemp}°</span>
                                  <button type="button" className="sh-temp-circle-btn" disabled={ac.targetTemp >= 30} aria-label="升高温度" onClick={(e) => { e.stopPropagation(); onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + 1, 16, 30) }); }}><Plus size={13} strokeWidth={1.9} /></button>
                                </div>
                                <div className="sh-mode-capsule" role="group" aria-label="空调模式">
                                  {AC_MODE_ORDER.map((mode) => {
                                    const meta = AC_MODE_META[mode];
                                    const active = ac.mode === mode;
                                    return (
                                      <button key={mode} type="button" aria-pressed={active} className={`sh-mode-btn ${active ? 'active' : ''}`} onClick={(e) => { e.stopPropagation(); onChangeAc(ac.id, { mode }); }}>
                                        {meta.icon}<span>{meta.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {smartState.floorHeating.length > 0 && (
                  <div className="sh-group-block">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">水地暖 · {activeFloorHeatingCount}/{smartState.floorHeating.length}</span>
                      <div className="sh-quick-actions">
                        <button type="button" className={`sh-mini-action ${smartState.floorHeatingPipeVisible ? 'is-active-amber' : ''}`} aria-pressed={smartState.floorHeatingPipeVisible} onClick={() => onToggleFloorHeatingPipeVisible(!smartState.floorHeatingPipeVisible)} title="开启或关闭全屋 3D 地暖 PEX 盘管铺设透视">透视</button>
                        <button type="button" className={`sh-mini-action ${allFloorHeatingOn ? 'is-active-amber' : ''}`} onClick={() => onToggleAllFloorHeating(true)}>全开</button>
                        <button type="button" className={`sh-mini-action ${activeFloorHeatingCount === 0 ? 'is-active-muted' : ''}`} onClick={() => onToggleAllFloorHeating(false)}>全关</button>
                      </div>
                    </div>
                    <div className="sh-fh-grid">
                      {smartState.floorHeating.map((fh) => {
                        const isRoomFocused = activeRoomId === fh.roomId;
                        return (
                          <div key={fh.id} role="button" tabIndex={0} aria-pressed={fh.on} className={`sh-tile sh-fh-card ${fh.on ? 'is-on sh-tone-heat' : ''}`} onClick={() => onToggleFloorHeating(fh.id)} onKeyDown={(e) => handleCardKeyDown(e, () => onToggleFloorHeating(fh.id))}>
                            <div className="sh-fh-top">
                              <div className="sh-fh-name-wrap">
                                <span className={`sh-fh-dot ${fh.on ? 'is-on' : ''}`} />
                                <span className="sh-fh-name" title={fh.name}>{fh.name.replace(/地暖$/, '')}</span>
                              </div>
                              <button type="button" className={`sh-tile-micro-btn ${isRoomFocused ? 'active-cool' : ''}`} aria-label={`聚焦${fh.name}`} title={isRoomFocused ? '返回全屋视角' : `聚焦${fh.name}`} onClick={(e) => { e.stopPropagation(); onSelectRoom(isRoomFocused ? 'all' : fh.roomId); }} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                                <LocateFixed size={11} />
                              </button>
                            </div>
                            <div className="sh-fh-meta">
                              {fh.on ? <span className="sh-fh-water">供水 {fh.waterTempC}°C</span> : <span className="sh-fh-off">待机 · {fh.targetTemp}°</span>}
                            </div>
                            {fh.on && (
                              <div className="sh-fh-stepper" onClick={stopCardEvent} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                                <button type="button" className="sh-fh-step-btn" disabled={fh.targetTemp <= 16} aria-label={`降低${fh.name}温度`} onClick={(e) => { e.stopPropagation(); onChangeFloorHeatingTemp(fh.id, fh.targetTemp - 1); }}><Minus size={11} /></button>
                                <span className="sh-fh-temp">{fh.targetTemp}°</span>
                                <button type="button" className="sh-fh-step-btn" disabled={fh.targetTemp >= 30} aria-label={`升高${fh.name}温度`} onClick={(e) => { e.stopPropagation(); onChangeFloorHeatingTemp(fh.id, fh.targetTemp + 1); }}><Plus size={11} /></button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {smartState.curtains.length > 0 && (
                  <div className="sh-group-block">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">电动窗帘</span>
                      <div className="sh-quick-actions">
                        <button type="button" className={`sh-mini-action ${allCurtainsOpen ? 'is-active-cyan' : ''}`} onClick={() => onToggleAllCurtains(100)}>全开</button>
                        <button type="button" className={`sh-mini-action ${allCurtainsClosed ? 'is-active-muted' : ''}`} onClick={() => onToggleAllCurtains(0)}>全关</button>
                      </div>
                    </div>
                    <div className="sh-two-col-grid">
                      {smartState.curtains.map((curtain) => {
                        const isOpen = curtain.openPercent > 0;
                        const toggleCurtain = () => onChangeCurtain(curtain.id, isOpen ? 0 : 100);
                        return (
                          <div key={curtain.id} role="button" tabIndex={0} aria-pressed={isOpen} className={`sh-tile sh-curtain-tile ${isOpen ? 'is-on sh-tone-cool' : ''}`} onClick={toggleCurtain} onKeyDown={(e) => handleCardKeyDown(e, toggleCurtain)}>
                            <div className="sh-tile-top">
                              <div className="sh-tile-icon-wrap"><Blinds size={15} strokeWidth={1.85} /></div>
                              <span className="sh-tile-status-tag">{formatCurtainStatus(curtain.openPercent)}</span>
                            </div>
                            <div className="sh-tile-meta"><div className="sh-tile-name" title={curtain.name}>{curtain.name}</div></div>
                            <div className="sh-inline-controls" onClick={stopCardEvent} onPointerDown={stopCardEvent} onKeyDown={stopCardEvent}>
                              <input type="range" className="sh-range sh-range-slim is-cool" aria-label={`${curtain.name}开合度`} min={0} max={100} value={curtain.openPercent} style={{ '--sh-pct': `${curtain.openPercent}%` } as React.CSSProperties} onChange={(e) => onChangeCurtain(curtain.id, Number(e.target.value))} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {smartState.tvs.length > 0 && (
                  <div className="sh-group-block">
                    <div className="sh-section-bar"><span className="sh-section-title">客厅智慧屏</span></div>
                    <div className="sh-stack-list">
                      {smartState.tvs.map((tv) => (
                        <div key={tv.id} role="button" tabIndex={0} aria-pressed={tv.on} className={`sh-tile sh-tv-row ${tv.on ? 'is-on sh-tone-indigo' : ''}`} onClick={() => onToggleTv(tv.id)} onKeyDown={(e) => handleCardKeyDown(e, () => onToggleTv(tv.id))}>
                          <div className="sh-tv-left">
                            <div className="sh-tile-icon-wrap"><Tv size={15} strokeWidth={1.85} /></div>
                            <div className="sh-tile-meta">
                              <div className="sh-tile-name" title={tv.name}>{tv.name}</div>
                              <div className="sh-tile-sub">{tv.on ? '观影光效已开启' : '待机休眠'}</div>
                            </div>
                          </div>
                          <span className={`sh-apple-switch is-lavender ${tv.on ? 'is-on' : ''}`} aria-hidden="true"><span className="sh-apple-switch-thumb" /></span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'security' && (
              <div className="sh-tab-pane">
                <div className="sh-group-block">
                  <div className="sh-section-bar">
                    <span className="sh-section-title">安防布防</span>
                    <span className={`sh-arm-state-tag ${activeAlert ? 'is-alert' : armMode === 'disarmed' ? 'is-disarmed' : 'is-armed'}`}>
                      {activeAlert ? '异常告警中' : ARM_MODE_SUMMARY[armMode]}
                    </span>
                  </div>
                  <div className="sh-arm-capsule" role="group" aria-label="布防模式切换">
                    {ARM_MODE_OPTIONS.map((opt) => (
                      <button key={opt.mode} type="button" aria-pressed={armMode === opt.mode} className={`sh-arm-btn ${opt.toneClass} ${armMode === opt.mode ? 'active' : ''}`} onClick={() => onSetArmMode(opt.mode)}>
                        {opt.icon}<span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {(smartState.security.locks.length > 0 || smartState.security.cameras.length > 0) && (
                  <div className="sh-group-block">
                    <div className="sh-section-bar"><span className="sh-section-title">门锁与看护监控</span></div>
                    <div className="sh-stack-list">
                      {smartState.security.locks.map((lock) => (
                        <div key={lock.id} role="button" tabIndex={0} aria-pressed={lock.locked} className={`sh-tile sh-lock-row ${lock.locked ? 'is-on sh-tone-mint' : 'is-on sh-tone-warn-orange'}`} onClick={() => onToggleLock(lock.id)} onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLock(lock.id))}>
                          <div className="sh-lock-left">
                            <div className="sh-tile-icon-wrap">{lock.locked ? <Lock size={15} strokeWidth={1.85} /> : <Unlock size={15} strokeWidth={1.85} />}</div>
                            <div className="sh-tile-meta">
                              <div className="sh-tile-name">{lock.name}</div>
                              <div className="sh-tile-sub">{lock.locked ? '门舌已落锁防护' : '门锁未反锁'}</div>
                            </div>
                          </div>
                          <div className="sh-lock-right">
                            <span className="sh-battery-pill" title={`电池电量 ${lock.batteryPct}%`}><Battery size={11} />{lock.batteryPct}%</span>
                            <span className={`sh-sec-pill ${lock.locked ? 'is-safe' : 'is-warn'}`}>{lock.locked ? '已反锁' : '未上锁'}</span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {smartState.security.cameras.length > 0 && (
                      <div className={smartState.security.cameras.length > 1 ? 'sh-two-col-grid' : 'sh-stack-list'}>
                        {smartState.security.cameras.map((cam) => (
                          <div key={cam.id} role="button" tabIndex={0} aria-pressed={cam.on} className={`sh-tile sh-camera-tile ${cam.on ? 'is-on sh-tone-cool' : ''}`} onClick={() => onToggleCamera(cam.id)} onKeyDown={(e) => handleCardKeyDown(e, () => onToggleCamera(cam.id))} title={cam.on ? '巡航监控中（3D 青蓝视锥已开启，点击进入隐私休眠）' : '隐私休眠（点击开启 3D 巡航监控视锥）'}>
                            <div className="sh-tile-top">
                              <div className="sh-tile-icon-wrap">{cam.on ? <Video size={15} strokeWidth={1.85} /> : <VideoOff size={15} strokeWidth={1.85} />}</div>
                              <span className={`sh-status-dot ${cam.on ? 'is-cool' : ''}`} aria-hidden="true" />
                            </div>
                            <div className="sh-tile-meta">
                              <div className="sh-tile-name" title={cam.name}>{cam.name}</div>
                              <div className="sh-tile-sub">{cam.on ? (cam.motionDetected ? '巡航 · 移动侦测' : '巡航监控') : '隐私休眠'}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {smartState.security.contacts.length > 0 && (
                  <div className="sh-group-block">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">门窗磁传感</span>
                      <span className="sh-section-meta">{openContactsCount > 0 ? `${openContactsCount} 处开启` : '全部闭合'}</span>
                    </div>
                    <div className="sh-two-col-grid">
                      {smartState.security.contacts.map((c) => (
                        <SensorChip
                          key={c.id}
                          pressed={c.open}
                          toneClass={c.open ? (armMode !== 'disarmed' ? 'is-on sh-tone-crimson' : 'is-on sh-tone-warn-orange') : 'sh-sensor-safe'}
                          icon={c.kind === 'door' ? (c.open ? <DoorOpen size={13} strokeWidth={1.85} /> : <DoorClosed size={13} strokeWidth={1.85} />) : <AppWindow size={13} strokeWidth={1.85} />}
                          name={c.name}
                          status={c.open ? '开启' : '闭合'}
                          title="点击模拟门窗开合状态"
                          onClick={() => onToggleContact(c.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {smartState.security.presence.length > 0 && (
                  <div className="sh-group-block">
                    <div className="sh-section-bar">
                      <span className="sh-section-title">人体存在雷达</span>
                      <span className="sh-section-meta">毫米波监测</span>
                    </div>
                    <div className="sh-two-col-grid">
                      {smartState.security.presence.map((s) => (
                        <SensorChip
                          key={s.id}
                          pressed={s.occupied}
                          toneClass={s.occupied ? 'is-on sh-tone-cool' : ''}
                          icon={<Radar size={13} strokeWidth={1.85} />}
                          name={s.name}
                          status={s.occupied ? '有人 · 雷达' : '无人'}
                          title={s.occupied ? '检测到人体存在（3D 青色雷达波纹），点击切换' : '当前无人，点击模拟人体进入'}
                          onClick={() => onTogglePresence(s.id)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="sh-group-block">
                  {smartState.security.hazards.length > 0 && (
                    <>
                      <div className="sh-section-bar"><span className="sh-section-title">环境哨兵 · 24h 守护</span></div>
                      <div className="sh-two-col-grid">
                        {smartState.security.hazards.map((h) => (
                          <SensorChip
                            key={h.id}
                            pressed={h.triggered}
                            toneClass={h.triggered ? 'is-on sh-tone-crimson' : 'sh-sensor-safe'}
                            icon={h.kind === 'smoke' ? <Flame size={13} strokeWidth={1.85} /> : <Droplets size={13} strokeWidth={1.85} />}
                            name={h.name}
                            status={h.triggered ? '告警' : '正常'}
                            title="点击切换该传感器告警状态"
                            onClick={() => onToggleHazardAlert(h.id)}
                          />
                        ))}
                      </div>
                    </>
                  )}
                  <button type="button" className={`sh-drill-btn ${activeAlert ? 'is-clear' : ''}`} onClick={() => (activeAlert ? onClearAlert() : onToggleHazardAlert())}>
                    <Siren size={13} strokeWidth={1.9} />
                    <span>{activeAlert ? '解除告警' : '演练告警'}</span>
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'energy' && (
              <div className="sh-tab-pane">
                <div className="sh-energy-hero">
                  <div className="sh-stat-card is-champagne">
                    <span className="sh-stat-label">实时功耗</span>
                    <div className="sh-stat-value"><span className="sh-stat-num">{powerDisplayVal}</span><span className="sh-stat-unit">{isKw ? 'kW' : 'W'}</span></div>
                    <span className="sh-stat-sub">动态实时负载</span>
                  </div>
                  <div className="sh-stat-card is-glacial">
                    <span className="sh-stat-label">今日累计</span>
                    <div className="sh-stat-value"><span className="sh-stat-num">{smartState.todayEnergyKwh.toFixed(1)}</span><span className="sh-stat-unit">kWh</span></div>
                    <span className="sh-stat-sub">全屋总用电</span>
                  </div>
                </div>

                <div className="sh-climate-ribbon">
                  <div className="sh-climate-cell"><span className="sh-climate-k">均温</span><span className="sh-climate-v">{wholeHomeStats.tempC.toFixed(1)}°C</span></div>
                  <span className="sh-climate-sep" aria-hidden="true" />
                  <div className="sh-climate-cell"><span className="sh-climate-k">湿度</span><span className="sh-climate-v">{wholeHomeStats.humidityPct}%</span></div>
                  <span className="sh-climate-sep" aria-hidden="true" />
                  <div className="sh-climate-cell"><span className="sh-climate-k">空气</span><span className="sh-climate-v is-mint">PM2.5 {wholeHomeStats.pm25} · {getPmGrade(wholeHomeStats.pm25)}</span></div>
                </div>

                <div className="sh-breakdown-card">
                  <div className="sh-breakdown-head">
                    <span className="sh-chart-title">分项功率占比</span>
                    <span className="sh-section-meta">总计 {smartState.totalPowerW} W</span>
                  </div>
                  <div className="sh-breakdown-list">
                    {energyBreakdown.map((item) => (
                      <div key={item.key} className="sh-breakdown-row">
                        <div className="sh-breakdown-meta">
                          <span className="sh-breakdown-label"><span className={`sh-breakdown-dot ${item.barClass}`} /><span>{item.label}</span></span>
                          <span className="sh-breakdown-val">{item.watts} W · {item.pct}%</span>
                        </div>
                        <div className="sh-breakdown-track">
                          <div className={`sh-breakdown-fill ${item.barClass}`} style={{ width: `${clamp(item.pct, item.watts > 0 ? 4 : 0, 100)}%` }} />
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

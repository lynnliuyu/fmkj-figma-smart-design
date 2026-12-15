import React from 'react';
import {
  AirVent, Blinds, Film, Flame, Home, Lightbulb, Lock, LogOut, Minus, Moon, Plus,
  Power, SlidersHorizontal, Sparkles, Sun, Tv, Unlock, Video, Warehouse, Zap,
} from 'lucide-react';
import { clamp } from '../core/geometryUtils';
import type { CompiledFloorPlan } from '../core/types';
import type { AcMode, SecurityArmMode, SmartApplianceState, SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';
import type { SmartPanelEcoStyle } from './smartPanelStyle';

export type RoomMetricEntry = CompiledFloorPlan['roomMetrics'][number];
export type ControlDomainTab = 'overview' | 'lighting' | 'devices';

export const SMART_PANEL_TABS: ReadonlyArray<{ id: ControlDomainTab; label: string }> = [
  { id: 'overview', label: '总览' }, { id: 'lighting', label: '灯光' }, { id: 'devices', label: '设备' },
];
export const QUICK_SCENES: ReadonlyArray<{ id: SmartSceneId; label: string; accent: 'green' | 'amber' | 'indigo' | 'blue' | 'slate' }> = [
  { id: 'home', label: '回家', accent: 'green' }, { id: 'away', label: '离家', accent: 'slate' },
  { id: 'bright', label: '会客', accent: 'amber' }, { id: 'cinema', label: '影院', accent: 'indigo' },
  { id: 'night', label: '起夜', accent: 'blue' },
];
export const SceneGlyph: React.FC<{ id: SmartSceneId; size?: number }> = ({ id, size = 12 }) =>
  id === 'bright' ? <Sun size={size} aria-hidden="true" />
    : id === 'cinema' ? <Film size={size} aria-hidden="true" />
      : id === 'night' ? <Moon size={size} aria-hidden="true" />
        : id === 'away' ? <LogOut size={size} aria-hidden="true" />
          : <Home size={size} aria-hidden="true" />;

export const KELVIN_PRESETS = [{ kelvin: 2700, label: '暖光' }, { kelvin: 3500, label: '柔光' }, { kelvin: 5000, label: '日光' }] as const;
export const AC_MODE_META: Record<AcMode, { label: string; dotClass: string; readingClass: string }> = {
  cool: { label: '制冷', dotClass: 'is-cool', readingClass: 'is-cool' },
  heat: { label: '制热', dotClass: 'is-heat', readingClass: 'is-heat' },
  fan: { label: '送风', dotClass: 'is-safe', readingClass: 'is-safe' },
};
export const AC_MODE_ORDER: AcMode[] = ['cool', 'heat', 'fan'];
export const ARM_MODE_OPTIONS: ReadonlyArray<{ mode: SecurityArmMode; label: string }> = [
  { mode: 'disarmed', label: '撤防' }, { mode: 'home_armed', label: '居家' }, { mode: 'away_armed', label: '离家' },
];
export const ARM_MODE_SUMMARY: Record<SecurityArmMode, string> = { disarmed: '已撤防', home_armed: '居家布防', away_armed: '离家布防' };
export const ARM_MODE_SHORT: Record<SecurityArmMode, string> = { disarmed: '撤防', home_armed: '居家', away_armed: '离家' };
export const STRIP_ZONE_SHORT: Record<string, string> = { ceiling_cove: '吊顶灯槽', tv_backdrop: '电视背墙', bed_headboard: '卧室床头' };
export const getClosestKelvinPreset = (k: number): 2700 | 3500 | 5000 => (k <= 3100 ? 2700 : k <= 4250 ? 3500 : 5000);
export const stopEvent = (e: React.SyntheticEvent): void => { e.stopPropagation(); };
export const STOP_EVENTS = { onClick: stopEvent, onPointerDown: stopEvent, onKeyDown: stopEvent } as const;
export const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>, onActivate: () => void): void => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onActivate(); }
};
export const cycleArmMode = (cur: SecurityArmMode): SecurityArmMode =>
  cur === 'disarmed' ? 'home_armed' : cur === 'home_armed' ? 'away_armed' : 'disarmed';

export function formatLightDisplayName(light: SmartHomeState['lights'][number], roomMetricById: Map<string, RoomMetricEntry>): string {
  return roomMetricById.get(light.roomId)?.name ??
    (light.name.replace(/(主灯|吸顶灯|吊灯|防眩筒灯|轨道射灯|轨道筒射|线性轨道|磁吸轨道)$/, '') || light.name);
}
export function computeAverageIndoorTemp(smartState: SmartHomeState): number {
  const temps = Object.values(smartState.rooms).map((r) => r.tempC).filter(Number.isFinite);
  if (temps.length > 0) return Math.round((temps.reduce((a, b) => a + b, 0) / temps.length) * 10) / 10;
  return (smartState.acs.find((a) => a.on) ?? smartState.acs[0])?.targetTemp ?? 24;
}
export function computeAverageHumidity(smartState: SmartHomeState): number {
  const vals = Object.values(smartState.rooms).map((r) => r.humidityPct).filter(Number.isFinite);
  return vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 48;
}
export const getAirPurifiers = (smartState: SmartHomeState): SmartApplianceState[] =>
  smartState.appliances.filter((a) => a.kind === 'air_purifier');

export interface RoomLightingCluster {
  roomId: string; roomName: string; lights: SmartHomeState['lights']; litCount: number; isLiving: boolean;
}
export function buildTopRoomLightClusters(smartState: SmartHomeState, roomMetricById: Map<string, RoomMetricEntry>): RoomLightingCluster[] {
  const byRoom = new Map<string, SmartHomeState['lights']>();
  for (const l of smartState.lights) { const arr = byRoom.get(l.roomId) ?? []; arr.push(l); byRoom.set(l.roomId, arr); }
  const clusters: RoomLightingCluster[] = [];
  for (const [roomId, lights] of byRoom.entries()) {
    const roomName = roomMetricById.get(roomId)?.name ?? smartState.rooms[roomId]?.roomName ?? formatLightDisplayName(lights[0], roomMetricById);
    clusters.push({ roomId, roomName, lights, litCount: lights.filter((l) => l.on).length, isLiving: /living|客厅|客餐厅/i.test(`${roomId} ${roomName}`) });
  }
  const score = (c: RoomLightingCluster) => {
    const t = `${c.roomId} ${c.roomName}`;
    return c.isLiving ? 4 : /bath|卫|wc|toilet/i.test(t) ? 0 : /master|主卧/i.test(t) ? 3 : /bed|卧/i.test(t) ? 2 : 1;
  };
  return clusters.sort((a, b) => score(b) - score(a)).slice(0, 2);
}

export interface SmartPanelViewModel {
  compiled: CompiledFloorPlan; smartState: SmartHomeState; activeTab: ControlDomainTab; onChangeTab: (tab: ControlDomainTab) => void;
  roomMetricById: Map<string, RoomMetricEntry>; focusedRoomName: string | null; readOnly: boolean; pendingCount: number;
  litLightsCount: number; litStripsCount: number; totalLightUnits: number; litTotalUnits: number; litRoomsCount: number;
  allLightsOn: boolean; allLightsOff: boolean; focusedLightId: string | null; focusedStripId: string | null;
  setFocusedLightId: React.Dispatch<React.SetStateAction<string | null>>; setFocusedStripId: React.Dispatch<React.SetStateAction<string | null>>;
  activeFloorHeatingCount: number; allFloorHeatingOn: boolean; allCurtainsOpen: boolean; allCurtainsClosed: boolean;
  avgIndoorTempC: number; avgHumidityPct: number; airPurifiers: SmartApplianceState[]; wifiCoverageVisible: boolean; translucentMode: boolean;
  onSelectRoom: (roomId: string | 'all') => void; onApplyScene?: (sceneId: SmartSceneId) => void;
  onToggleLightStrip: (stripId: string) => void; onChangeLightStrip: (stripId: string, patch: { brightness?: number; kelvin?: number }) => void;
  onToggleAllLights: (on: boolean) => void; onToggleLight: (lightId: string) => void; onChangeLight: (lightId: string, patch: { brightness?: number; kelvin?: number }) => void;
  onChangeCurtain: (curtainId: string, openPercent: number) => void; onToggleAllCurtains: (openPercent: number) => void;
  onToggleAc: (acId: string) => void; onChangeAc: (acId: string, patch: { targetTemp?: number; mode?: AcMode }) => void;
  onToggleFloorHeating: (zoneId: string) => void; onChangeFloorHeatingTemp: (zoneId: string, targetTemp: number) => void;
  onToggleAllFloorHeating: (on: boolean) => void; onToggleAppliance?: (applianceId: string) => void;
  onToggleWifiCoverage?: () => void; onToggleTranslucent?: () => void; onToggleTv: (tvId: string) => void;
  onSetArmMode: (mode: SecurityArmMode) => void; onToggleLock: (lockId: string) => void; onToggleCamera: (cameraId: string) => void;
  onChangeGarageDoor?: (doorId: string, openPercent: number) => void; onToggleEvCharger?: (chargerId: string, powerKw?: number) => void;
}

export function deriveEcoSummary(vm: SmartPanelViewModel) {
  const { smartState, litTotalUnits, activeFloorHeatingCount, airPurifiers } = vm;
  const pick = <T extends { roomId: string; on?: boolean }>(list: T[], preferOn: boolean): T | null =>
    (preferOn ? list.find((x) => x.on && x.roomId.includes('living')) ?? list.find((x) => x.on) : list.find((x) => x.roomId.includes('living'))) ?? list[0] ?? null;
  const litLights = smartState.lights.filter((l) => l.on);
  return {
    primaryLight: pick(smartState.lights, true),
    primaryAc: pick(smartState.acs, true),
    primaryCurtain: pick(smartState.curtains, false),
    primaryPurifier: airPurifiers[0] ?? null,
    primaryLock: smartState.security.locks[0] ?? null,
    anyLightOn: litTotalUnits > 0,
    anyCurtainOpen: smartState.curtains.some((c) => c.openPercent > 0),
    anyFloorHeatOn: activeFloorHeatingCount > 0,
    avgBrightness: litTotalUnits > 0 ? Math.round(litLights.reduce((s, l) => s + l.brightness, 0) / Math.max(1, litLights.length)) : 0,
    armMode: smartState.security.armMode,
    hasExtraDevices: smartState.garageDoors.length > 0 || smartState.evChargers.length > 0 || smartState.tvs.length > 0,
  };
}

export const EcoTile: React.FC<{
  pressed: boolean; kind: string; className: string; onToggle: () => void;
  onDoubleClick?: React.MouseEventHandler<HTMLDivElement>; children: React.ReactNode;
}> = ({ pressed, kind, className, onToggle, onDoubleClick, children }) => (
  <div role="button" tabIndex={0} aria-pressed={pressed} data-device-kind={kind} className={className}
    onClick={onToggle} onDoubleClick={onDoubleClick} onKeyDown={(e) => handleCardKeyDown(e, onToggle)}>
    {children}
  </div>
);

export const EcoTempStepper: React.FC<{
  skin: SmartPanelEcoStyle; temp: number; valText?: string; decLabel?: string; incLabel?: string; onStep: (nextTemp: number) => void;
}> = ({ skin, temp, valText, decLabel = '降低温度', incLabel = '升高温度', onStep }) => {
  const wrapCls = skin === 'mihome' ? 'sh-mi-stepper' : skin === 'applehome' ? 'sh-ah-mini-stepper' : 'sh-ha-stepper';
  const btnCls = skin === 'mihome' ? 'sh-mi-step-btn' : skin === 'applehome' ? 'sh-ah-step-btn' : 'sh-ha-step-btn';
  const sz = skin === 'applehome' ? 10 : 11;
  return (
    <div className={wrapCls} {...STOP_EVENTS}>
      <button type="button" className={btnCls} disabled={temp <= 16} aria-label={decLabel} onClick={(e) => { e.stopPropagation(); onStep(clamp(temp - 1, 16, 30)); }}><Minus size={sz} /></button>
      {valText && <span className={skin === 'mihome' ? 'sh-mi-temp-val' : 'sh-ha-temp-val'}>{valText}</span>}
      <button type="button" className={btnCls} disabled={temp >= 30} aria-label={incLabel} onClick={(e) => { e.stopPropagation(); onStep(clamp(temp + 1, 16, 30)); }}><Plus size={sz} /></button>
    </div>
  );
};

export const HaThickSlider: React.FC<{
  color: 'is-amber' | 'is-purple'; label: string; min: number; max: number; step?: number; value: number; onChange: (val: number) => void;
}> = ({ color, label, min, max, step, value, onChange }) => (
  <div className="sh-ha-thick-slider-wrap" {...STOP_EVENTS}>
    <input type="range" className={`sh-ha-thick-slider ${color}`} aria-label={label} min={min} max={max} step={step} value={value}
      style={{ '--sh-pct': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
  </div>
);

export const LightFinetuneStrip: React.FC<{
  name: string; kelvinGroupLabel: string; brightness: number; kelvin: number; onChange: (patch: { brightness?: number; kelvin?: number }) => void;
}> = ({ name, kelvinGroupLabel, brightness, kelvin, onChange }) => (
  <div className="sh-finetune" role="region" aria-label={`${name}调光`} {...STOP_EVENTS}>
    <div className="sh-finetune-head"><span className="sh-finetune-label">{name} · {brightness}%</span><span className="sh-finetune-kelvin">{kelvin}K</span></div>
    <input type="range" className="sh-range sh-range-light" aria-label={`${name}亮度`} min={10} max={100} value={brightness}
      style={{ '--sh-pct': `${((brightness - 10) / 90) * 100}%` } as React.CSSProperties} onChange={(e) => onChange({ brightness: Number(e.target.value) })} />
    <div className="sh-kelvin-row" role="group" aria-label={kelvinGroupLabel}>
      {KELVIN_PRESETS.map((p) => {
        const active = getClosestKelvinPreset(kelvin) === p.kelvin;
        return (
          <button key={p.kelvin} type="button" aria-label={`${p.label} ${p.kelvin}K`} aria-pressed={active}
            className={`sh-seg-btn ${active ? 'active' : ''}`} onClick={(e) => { e.stopPropagation(); onChange({ kelvin: p.kelvin }); }}>{p.label}</button>
        );
      })}
    </div>
  </div>
);

const SKIN_CFG = {
  mihome: { body: 'sh-mi-body', secBar: 'sh-mi-sec-head', secTitle: 'sh-mi-sec-title', actions: 'sh-mi-inline-pills', pill: 'sh-mi-glass-pill', pillActive: 'is-active', grid: 'sh-mi-dev-grid', stack: 'sh-mi-stack', modeWrap: 'sh-mi-mode-row', modeBtn: 'sh-mi-mode-chip' },
  applehome: { body: 'sh-ah-body', secBar: 'sh-ah-sec-bar', secTitle: 'sh-ah-sec-title', actions: 'sh-ah-inline-actions', pill: 'sh-ah-seg-pill', pillActive: 'active', grid: 'sh-ah-grid-2', stack: 'sh-ah-stack', modeWrap: 'sh-ah-mode-row', modeBtn: 'sh-ah-mode-pill' },
  ha: { body: 'sh-ha-body', secBar: 'sh-ha-sec-bar', secTitle: 'sh-ha-section-title', actions: 'sh-ha-inline-actions', pill: 'sh-ha-txt-btn', pillActive: 'is-active', grid: 'sh-ha-grid-2', stack: 'sh-ha-body', modeWrap: 'sh-ha-mode-bar', modeBtn: 'sh-ha-mode-btn' },
} as const;

const EcoBatchToggle: React.FC<{ skin: SmartPanelEcoStyle; onActive: boolean; offActive: boolean; onAllOn: () => void; onAllOff: () => void }> =
  ({ skin, onActive, offActive, onAllOn, onAllOff }) => {
    const c = SKIN_CFG[skin];
    return (
      <div className={c.actions}>
        <button type="button" className={`${c.pill} ${onActive ? c.pillActive : ''}`} onClick={onAllOn}>全开</button>
        <button type="button" className={`${c.pill} ${offActive ? c.pillActive : ''}`} onClick={onAllOff}>全关</button>
      </div>
    );
  };

const EcoSectionHead: React.FC<{ skin: SmartPanelEcoStyle; title: string }> = ({ skin, title }) =>
  skin === 'mihome' ? <div className="sh-mi-sec-head"><span className="sh-mi-sec-title">{title}</span></div>
    : skin === 'applehome' ? <div className="sh-ah-sec-title"><span>{title}</span></div>
      : <div className="sh-ha-section-title">{title}</div>;

interface SimpleCardSpec {
  id: string; kind: string; active: boolean; miForceOn?: boolean; name: string; sub: string;
  icon: React.ReactNode; ahOrb: string; haCircle: string; onToggle: () => void;
}
const renderSimpleCard = (skin: SmartPanelEcoStyle, s: SimpleCardSpec): React.ReactNode =>
  skin === 'mihome' ? (
    <EcoTile key={s.id} pressed={s.active} kind={s.kind} className={`sh-mi-dev-card ${s.miForceOn || s.active ? 'is-on' : ''}`} onToggle={s.onToggle}>
      <div className="sh-mi-dev-top">{s.icon}<span className={`sh-mi-pwr ${s.active ? 'is-on' : ''}`} aria-hidden="true"><Power size={11} /></span></div>
      <div className="sh-mi-dev-text"><span className="sh-mi-dev-name">{s.name}</span><span className="sh-mi-dev-sub">{s.sub}</span></div>
    </EcoTile>
  ) : skin === 'applehome' ? (
    <EcoTile key={s.id} pressed={s.active} kind={s.kind} className={`sh-ah-tile sh-ah-tile-row ${s.active ? 'is-active' : ''}`} onToggle={s.onToggle}>
      <span className={`sh-ah-orb ${s.ahOrb}`}>{s.icon}</span>
      <div className="sh-ah-tile-text"><span className="sh-ah-tile-name">{s.name}</span><span className="sh-ah-tile-status">{s.sub}</span></div>
    </EcoTile>
  ) : (
    <EcoTile key={s.id} pressed={s.active} kind={s.kind} className="sh-ha-tile sh-ha-tile-compact" onToggle={s.onToggle}>
      <span className={`sh-ha-circle is-sm ${s.haCircle}`}>{s.icon}</span>
      <div className="sh-ha-tile-meta"><span className="sh-ha-tile-name">{s.name}</span><span className="sh-ha-tile-sub">{s.sub}</span></div>
    </EcoTile>
  );

export const EcoLightingTab: React.FC<{ skin: SmartPanelEcoStyle; vm: SmartPanelViewModel }> = ({ skin, vm }) => {
  const { smartState, roomMetricById, litTotalUnits, totalLightUnits, litStripsCount, allLightsOn, allLightsOff,
    focusedLightId, focusedStripId, setFocusedLightId, setFocusedStripId, onSelectRoom, onToggleAllLights,
    onToggleLight, onChangeLight, onToggleLightStrip, onChangeLightStrip } = vm;
  const c = SKIN_CFG[skin];
  const offWord = skin === 'mihome' ? '已关' : skin === 'applehome' ? '关闭' : 'Off';
  const titleText = `${skin === 'mihome' ? '全屋照明' : skin === 'applehome' ? '照明' : '照明实体'} · ${litTotalUnits}/${totalLightUnits}`;
  const toggleAll = (on: boolean) => { if (skin !== 'ha') { setFocusedLightId(null); setFocusedStripId(null); } onToggleAllLights(on); };

  const renderUnit = (u: {
    id: string; kind: 'light' | 'light-strip'; name: string; on: boolean; brightness: number; kelvin: number;
    sub: string; focused: boolean; isStrip?: boolean; onToggle: () => void;
    onDoubleClick?: React.MouseEventHandler<HTMLDivElement>; onFocus: () => void;
    onChange: (p: { brightness?: number; kelvin?: number }) => void;
  }) => {
    const Icon = u.isStrip ? Sparkles : Lightbulb;
    if (skin === 'ha') {
      return (
        <EcoTile key={u.id} pressed={u.on} kind={u.kind} className="sh-ha-tile" onToggle={u.onToggle} onDoubleClick={u.onDoubleClick}>
          <div className="sh-ha-tile-head">
            <span className={`sh-ha-circle ${u.on ? 'is-amber' : ''}`}><Icon size={15} /></span>
            <div className="sh-ha-tile-meta"><span className="sh-ha-tile-name">{u.name}</span><span className="sh-ha-tile-sub">{u.sub}</span></div>
            {u.on && !u.isStrip && (
              <div className="sh-ha-inline-actions" {...STOP_EVENTS}>
                {KELVIN_PRESETS.map((p) => (
                  <button key={p.kelvin} type="button" aria-label={`${p.label} ${p.kelvin}K`} aria-pressed={getClosestKelvinPreset(u.kelvin) === p.kelvin}
                    className={`sh-ha-txt-btn ${getClosestKelvinPreset(u.kelvin) === p.kelvin ? 'is-active' : ''}`} onClick={() => u.onChange({ kelvin: p.kelvin })}>{p.label}</button>
                ))}
              </div>
            )}
          </div>
          {u.on && <HaThickSlider color="is-amber" label={`${u.name}亮度`} min={10} max={100} value={u.brightness} onChange={(brightness) => u.onChange({ brightness })} />}
        </EcoTile>
      );
    }
    if (skin === 'mihome') {
      return (
        <EcoTile key={u.id} pressed={u.on} kind={u.kind} className={`sh-mi-dev-card ${u.on ? 'is-on' : ''}`} onToggle={u.onToggle} onDoubleClick={u.onDoubleClick}>
          <div className="sh-mi-dev-top">
            <Icon size={u.isStrip ? 15 : 16} className={u.on ? 'sh-mi-ico-amber' : 'sh-mi-ico-off'} />
            <div className="sh-mi-dev-actions">
              {u.on && (
                <button type="button" className={`sh-mi-mini-circle ${u.focused ? 'is-on' : ''}`} aria-label={`调光${u.name}`}
                  onClick={(e) => { e.stopPropagation(); u.onFocus(); }} onPointerDown={stopEvent} onKeyDown={stopEvent}><SlidersHorizontal size={11} /></button>
              )}
              <span className={`sh-mi-pwr ${u.on ? 'is-on is-amber' : ''}`} aria-hidden="true"><Power size={11} /></span>
            </div>
          </div>
          <div className="sh-mi-dev-text"><span className="sh-mi-dev-name">{u.name}</span><span className="sh-mi-dev-sub">{u.sub}</span></div>
        </EcoTile>
      );
    }
    return (
      <EcoTile key={u.id} pressed={u.on} kind={u.kind} className={`sh-ah-tile sh-ah-tile-row ${u.on ? 'is-active' : ''}`} onToggle={u.onToggle} onDoubleClick={u.onDoubleClick}>
        <span className={`sh-ah-orb ${u.on ? 'is-yellow' : 'is-off-yellow'}`}><Icon size={14} /></span>
        <div className="sh-ah-tile-text"><span className="sh-ah-tile-name">{u.name}</span><span className="sh-ah-tile-status">{u.sub}</span></div>
        {u.on && (
          <button type="button" className={`sh-ah-tune-btn ${u.focused ? 'is-active' : ''}`} aria-label={`调光${u.name}`}
            onClick={(e) => { e.stopPropagation(); u.onFocus(); }} onPointerDown={stopEvent} onKeyDown={stopEvent}><SlidersHorizontal size={10} /></button>
        )}
      </EcoTile>
    );
  };

  const focusedLight = skin !== 'ha' && focusedLightId ? smartState.lights.find((l) => l.id === focusedLightId && l.on) : null;
  const focusedStrip = skin !== 'ha' && focusedStripId ? smartState.lightStrips.find((s) => s.id === focusedStripId && s.on) : null;
  const lightNodes = smartState.lights.map((l) => {
    const name = formatLightDisplayName(l, roomMetricById);
    const focused = focusedLightId === l.id && l.on;
    return renderUnit({
      id: l.id, kind: 'light', name, on: l.on, brightness: l.brightness, kelvin: l.kelvin, focused,
      sub: l.on ? (skin === 'applehome' ? `${l.brightness}%` : `${l.brightness}% · ${l.kelvin}K`) : offWord,
      onToggle: () => { onToggleLight(l.id); if (skin !== 'ha') { setFocusedStripId(null); setFocusedLightId(l.on ? null : l.id); } },
      onDoubleClick: (e) => { e.stopPropagation(); onSelectRoom(l.roomId); },
      onFocus: () => { setFocusedStripId(null); setFocusedLightId(focused ? null : l.id); },
      onChange: (p) => onChangeLight(l.id, p),
    });
  });
  const stripNodes = smartState.lightStrips.map((s) => {
    const name = s.eeveePointId ? s.name : (STRIP_ZONE_SHORT[s.zone] ?? '展柜灯带');
    const focused = focusedStripId === s.id && s.on;
    return renderUnit({
      id: s.id, kind: 'light-strip', name, on: s.on, brightness: s.brightness, kelvin: s.kelvin, focused, isStrip: true,
      sub: s.on ? `${s.brightness}%` : offWord,
      onToggle: () => { onToggleLightStrip(s.id); if (skin !== 'ha') { setFocusedLightId(null); setFocusedStripId(s.on ? null : s.id); } },
      onFocus: () => { setFocusedLightId(null); setFocusedStripId(focused ? null : s.id); },
      onChange: (p) => onChangeLightStrip(s.id, p),
    });
  });

  return (
    <div className={c.body} data-panel-tab="lighting">
      <div className={c.secBar}>
        {skin === 'mihome' ? <div className="sh-mi-sec-link"><span className={c.secTitle}>{titleText}</span></div> : <span className={c.secTitle}>{titleText}</span>}
        <EcoBatchToggle skin={skin} onActive={allLightsOn} offActive={allLightsOff} onAllOn={() => toggleAll(true)} onAllOff={() => toggleAll(false)} />
      </div>
      {skin === 'ha' ? lightNodes : <div className={c.grid}>{lightNodes}</div>}
      {focusedLight && <LightFinetuneStrip name={formatLightDisplayName(focusedLight, roomMetricById)} kelvinGroupLabel="快捷色温" brightness={focusedLight.brightness} kelvin={focusedLight.kelvin} onChange={(p) => onChangeLight(focusedLight.id, p)} />}
      {smartState.lightStrips.length > 0 && (
        <>
          <EcoSectionHead skin={skin} title={`氛围灯带 · ${litStripsCount}/${smartState.lightStrips.length}`} />
          {skin === 'ha' ? stripNodes : <div className={c.grid}>{stripNodes}</div>}
          {focusedStrip && <LightFinetuneStrip name={focusedStrip.eeveePointId ? focusedStrip.name : (STRIP_ZONE_SHORT[focusedStrip.zone] ?? '灯带')} kelvinGroupLabel="灯带色温" brightness={focusedStrip.brightness} kelvin={focusedStrip.kelvin} onChange={(p) => onChangeLightStrip(focusedStrip.id, p)} />}
        </>
      )}
    </div>
  );
};

export const EcoDevicesTab: React.FC<{ skin: SmartPanelEcoStyle; vm: SmartPanelViewModel }> = ({ skin, vm }) => {
  const { smartState, activeFloorHeatingCount, allFloorHeatingOn, allCurtainsOpen, allCurtainsClosed,
    onToggleAc, onChangeAc, onToggleFloorHeating, onChangeFloorHeatingTemp, onToggleAllFloorHeating,
    onChangeCurtain, onToggleAllCurtains, onSetArmMode, onToggleLock, onToggleCamera, onChangeGarageDoor, onToggleEvCharger, onToggleTv } = vm;
  const c = SKIN_CFG[skin];
  const armMode = smartState.security.armMode;
  const hasExtra = smartState.garageDoors.length > 0 || smartState.evChargers.length > 0 || smartState.tvs.length > 0;
  const icoSize = skin === 'mihome' ? 15 : 14;
  const miCls = (on: boolean) => (skin === 'mihome' ? (on ? 'sh-mi-ico-blue' : 'sh-mi-ico-off') : undefined);

  const acCards = smartState.acs.map((ac) => {
    const modeRow = (
      <div className={c.modeWrap} {...STOP_EVENTS}>
        {AC_MODE_ORDER.map((m) => (
          <button key={m} type="button" aria-pressed={ac.mode === m} className={`${c.modeBtn} ${ac.mode === m ? 'active' : ''}`} onClick={() => onChangeAc(ac.id, { mode: m })}>{AC_MODE_META[m].label}</button>
        ))}
      </div>
    );
    if (skin === 'mihome') {
      return (
        <EcoTile key={ac.id} pressed={ac.on} kind="ac" className={`sh-mi-dev-card sh-mi-dev-wide ${ac.on ? 'is-on' : ''}`} onToggle={() => onToggleAc(ac.id)}>
          <div className="sh-mi-dev-top">
            <div className="sh-mi-wide-left"><AirVent size={16} className={miCls(ac.on)} /><div className="sh-mi-dev-text"><span className="sh-mi-dev-name">{ac.name}</span><span className="sh-mi-dev-sub">{ac.on ? `${AC_MODE_META[ac.mode].label} · ${ac.targetTemp}°C` : '已关闭'}</span></div></div>
            <span className={`sh-mi-pwr ${ac.on ? 'is-on' : ''}`} aria-hidden="true"><Power size={11} /></span>
          </div>
          {ac.on && <div className="sh-mi-climate-bar" {...STOP_EVENTS}><EcoTempStepper skin="mihome" temp={ac.targetTemp} valText={`${ac.targetTemp}°C`} onStep={(targetTemp) => onChangeAc(ac.id, { targetTemp })} />{modeRow}</div>}
        </EcoTile>
      );
    }
    if (skin === 'applehome') {
      return (
        <EcoTile key={ac.id} pressed={ac.on} kind="ac" className={`sh-ah-tile sh-ah-tile-wide ${ac.on ? 'is-active' : ''}`} onToggle={() => onToggleAc(ac.id)}>
          <div className="sh-ah-wide-head">
            <span className={`sh-ah-orb ${ac.on ? (ac.mode === 'heat' ? 'is-red' : 'is-blue') : 'is-off-blue'}`}><AirVent size={14} /></span>
            <div className="sh-ah-tile-text"><span className="sh-ah-tile-name">{ac.name}</span><span className="sh-ah-tile-status">{ac.on ? `${AC_MODE_META[ac.mode].label}至 ${ac.targetTemp}°` : '关闭'}</span></div>
            {ac.on && <EcoTempStepper skin="applehome" temp={ac.targetTemp} onStep={(targetTemp) => onChangeAc(ac.id, { targetTemp })} />}
          </div>
          {ac.on && modeRow}
        </EcoTile>
      );
    }
    return (
      <EcoTile key={ac.id} pressed={ac.on} kind="ac" className="sh-ha-tile" onToggle={() => onToggleAc(ac.id)}>
        <div className="sh-ha-tile-head">
          <span className={`sh-ha-circle ${ac.on ? (ac.mode === 'heat' ? 'is-orange' : 'is-blue') : ''}`}><AirVent size={15} /></span>
          <div className="sh-ha-tile-meta"><span className="sh-ha-tile-name">{ac.name}</span><span className="sh-ha-tile-sub">{ac.on ? `${AC_MODE_META[ac.mode].label} · ${ac.targetTemp}°C` : 'Off'}</span></div>
          {ac.on && <EcoTempStepper skin="ha" temp={ac.targetTemp} valText={`${ac.targetTemp}°`} onStep={(targetTemp) => onChangeAc(ac.id, { targetTemp })} />}
        </div>
        {ac.on && modeRow}
      </EcoTile>
    );
  });

  const fhCards = smartState.floorHeating.map((fh) => {
    const stepper = <EcoTempStepper skin={skin} temp={fh.targetTemp} valText={skin === 'applehome' ? undefined : `${fh.targetTemp}°`} decLabel={`降低${fh.name}温度`} incLabel={`升高${fh.name}温度`} onStep={(t) => onChangeFloorHeatingTemp(fh.id, t)} />;
    if (skin === 'mihome') {
      return (
        <EcoTile key={fh.id} pressed={fh.on} kind="floor-heating" className={`sh-mi-dev-card sh-mi-dev-wide ${fh.on ? 'is-on' : ''}`} onToggle={() => onToggleFloorHeating(fh.id)}>
          <div className="sh-mi-dev-top">
            <div className="sh-mi-wide-left"><Flame size={15} className={fh.on ? 'sh-mi-ico-amber' : 'sh-mi-ico-off'} /><div className="sh-mi-dev-text"><span className="sh-mi-dev-name">{fh.name}</span><span className="sh-mi-dev-sub">{fh.on ? `采暖 ${fh.targetTemp}°C` : '已关闭'}</span></div></div>
            {fh.on ? stepper : <span className="sh-mi-pwr" aria-hidden="true"><Power size={11} /></span>}
          </div>
        </EcoTile>
      );
    }
    if (skin === 'applehome') {
      return (
        <EcoTile key={fh.id} pressed={fh.on} kind="floor-heating" className={`sh-ah-tile sh-ah-tile-row ${fh.on ? 'is-active' : ''}`} onToggle={() => onToggleFloorHeating(fh.id)}>
          <span className={`sh-ah-orb ${fh.on ? 'is-red' : 'is-off-red'}`}><Flame size={14} /></span>
          <div className="sh-ah-tile-text"><span className="sh-ah-tile-name">{fh.name.replace(/地暖$/, '')}地暖</span><span className="sh-ah-tile-status">{fh.on ? `${fh.targetTemp}°` : '关闭'}</span></div>
          {fh.on && stepper}
        </EcoTile>
      );
    }
    return (
      <EcoTile key={fh.id} pressed={fh.on} kind="floor-heating" className="sh-ha-tile" onToggle={() => onToggleFloorHeating(fh.id)}>
        <div className="sh-ha-tile-head">
          <span className={`sh-ha-circle ${fh.on ? 'is-orange' : ''}`}><Flame size={15} /></span>
          <div className="sh-ha-tile-meta"><span className="sh-ha-tile-name">{fh.name}</span><span className="sh-ha-tile-sub">{fh.on ? `${fh.targetTemp}°C` : 'Off'}</span></div>
          {fh.on && stepper}
        </div>
      </EcoTile>
    );
  });

  const securitySpecs: SimpleCardSpec[] = [
    ...smartState.security.locks.map((l) => ({
      id: l.id, kind: 'lock', active: l.locked, miForceOn: true, name: l.name,
      sub: skin === 'ha' ? (l.locked ? 'Locked' : 'Unlocked') : l.locked ? '已反锁' : '未上锁',
      icon: l.locked ? <Lock size={icoSize} className={miCls(true)} /> : <Unlock size={icoSize} className={skin === 'mihome' ? 'sh-mi-ico-amber' : undefined} />,
      ahOrb: l.locked ? 'is-teal' : 'is-off-yellow', haCircle: l.locked ? 'is-green' : 'is-amber', onToggle: () => onToggleLock(l.id),
    })),
    ...smartState.security.cameras.map((cam) => ({
      id: cam.id, kind: 'camera', active: cam.on, name: cam.name,
      sub: skin === 'ha' ? (cam.on ? 'Recording' : 'Idle') : cam.on ? '巡航中' : '休眠',
      icon: <Video size={icoSize} className={miCls(cam.on)} />,
      ahOrb: cam.on ? 'is-indigo' : 'is-off-blue', haCircle: cam.on ? 'is-blue' : '', onToggle: () => onToggleCamera(cam.id),
    })),
  ];

  const extraSpecs: SimpleCardSpec[] = [
    ...smartState.garageDoors.map((gd) => {
      const open = gd.openPercent > 50;
      return {
        id: gd.id, kind: 'garage-door', active: open, name: gd.name || '车库门',
        sub: skin === 'ha' ? (open ? 'Open' : 'Closed') : open ? '已开启' : '已关闭',
        icon: <Warehouse size={icoSize} className={miCls(open)} />,
        ahOrb: open ? 'is-yellow' : 'is-off-yellow', haCircle: open ? 'is-purple' : '',
        onToggle: () => onChangeGarageDoor?.(gd.id, open ? 0 : 100),
      };
    }),
    ...smartState.evChargers.map((ch) => ({
      id: ch.id, kind: 'ev-charger', active: ch.charging, name: ch.name || '充电桩',
      sub: ch.charging ? `${ch.powerKw || ch.ratedKw || 11}kW` : skin === 'mihome' ? `待机 ${ch.socPct}%` : `${ch.socPct}%`,
      icon: <Zap size={icoSize} className={miCls(ch.charging)} />,
      ahOrb: ch.charging ? 'is-green' : 'is-off-green', haCircle: ch.charging ? 'is-green' : '',
      onToggle: () => onToggleEvCharger?.(ch.id, ch.ratedKw || 11),
    })),
    ...smartState.tvs.map((tv) => ({
      id: tv.id, kind: 'tv', active: tv.on, name: tv.name,
      sub: skin === 'ha' ? (tv.on ? 'On' : 'Standby') : tv.on ? '已开启' : '待机',
      icon: <Tv size={icoSize} className={miCls(tv.on)} />,
      ahOrb: tv.on ? 'is-indigo' : 'is-off-blue', haCircle: tv.on ? 'is-amber' : '', onToggle: () => onToggleTv(tv.id),
    })),
  ];

  return (
    <div className={c.body} data-panel-tab="devices">
      {smartState.acs.length > 0 && (
        <>
          <EcoSectionHead skin={skin} title={skin === 'mihome' ? '空调温控' : skin === 'applehome' ? '气候 · 空调' : 'Climate · 空调'} />
          {skin === 'ha' ? acCards : <div className={c.stack}>{acCards}</div>}
        </>
      )}
      {smartState.floorHeating.length > 0 && (
        <>
          <div className={c.secBar}>
            <span className={c.secTitle}>{skin === 'ha' ? 'Heating · 水地暖' : '水地暖'}</span>
            <EcoBatchToggle skin={skin} onActive={allFloorHeatingOn} offActive={activeFloorHeatingCount === 0} onAllOn={() => onToggleAllFloorHeating(true)} onAllOff={() => onToggleAllFloorHeating(false)} />
          </div>
          {skin === 'ha' ? fhCards : <div className={skin === 'applehome' ? 'sh-ah-grid-2' : 'sh-mi-stack'}>{fhCards}</div>}
        </>
      )}
      {smartState.curtains.length > 0 && (
        <>
          <div className={c.secBar}>
            <span className={c.secTitle}>{skin === 'mihome' ? '电动窗帘' : skin === 'applehome' ? '遮阳 · 窗帘' : 'Cover · 窗帘'}</span>
            <EcoBatchToggle skin={skin} onActive={allCurtainsOpen} offActive={allCurtainsClosed} onAllOn={() => onToggleAllCurtains(100)} onAllOff={() => onToggleAllCurtains(0)} />
          </div>
          {skin === 'ha' ? smartState.curtains.map((cur) => {
            const open = cur.openPercent > 0;
            return (
              <EcoTile key={cur.id} pressed={open} kind="curtain" className="sh-ha-tile" onToggle={() => onChangeCurtain(cur.id, open ? 0 : 100)}>
                <div className="sh-ha-tile-head">
                  <span className={`sh-ha-circle ${open ? 'is-purple' : ''}`}><Blinds size={15} /></span>
                  <div className="sh-ha-tile-meta"><span className="sh-ha-tile-name">{cur.name}</span><span className="sh-ha-tile-sub">{open ? `Open · ${cur.openPercent}%` : 'Closed'}</span></div>
                </div>
                <HaThickSlider color="is-purple" label={`${cur.name}开度`} min={0} max={100} step={5} value={cur.openPercent} onChange={(v) => onChangeCurtain(cur.id, v)} />
              </EcoTile>
            );
          }) : (
            <div className={c.grid}>
              {smartState.curtains.map((cur) => {
                const open = cur.openPercent > 0;
                return renderSimpleCard(skin, {
                  id: cur.id, kind: 'curtain', active: open, name: cur.name,
                  sub: skin === 'mihome' ? (open ? `开度 ${cur.openPercent}%` : '已闭合') : (open ? `${cur.openPercent}%` : '闭合'),
                  icon: <Blinds size={icoSize} className={miCls(open)} />,
                  ahOrb: open ? 'is-green' : 'is-off-green', haCircle: '', onToggle: () => onChangeCurtain(cur.id, open ? 0 : 100),
                });
              })}
            </div>
          )}
        </>
      )}
      <div className={c.secBar}>
        <span className={c.secTitle}>{skin === 'ha' ? 'Security · 安防' : '安防 · 门锁'}</span>
        <div className={c.actions} role="group" aria-label="布防模式">
          {ARM_MODE_OPTIONS.map((o) => (
            <button key={o.mode} type="button" aria-pressed={armMode === o.mode} className={`${c.pill} ${armMode === o.mode ? c.pillActive : ''}`} onClick={() => onSetArmMode(o.mode)}>{o.label}</button>
          ))}
        </div>
      </div>
      <div className={c.grid}>{securitySpecs.map((s) => renderSimpleCard(skin, s))}</div>
      {hasExtra && (
        <>
          <EcoSectionHead skin={skin} title={skin === 'ha' ? 'Entities · 设施' : '设施 · 影音'} />
          <div className={c.grid}>{extraSpecs.map((s) => renderSimpleCard(skin, s))}</div>
        </>
      )}
    </div>
  );
};

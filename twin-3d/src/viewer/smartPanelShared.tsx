import React from 'react';
import { Film, Home, LogOut, Moon, Sun } from 'lucide-react';
import type { CompiledFloorPlan } from '../core/types';
import type {
  AcMode,
  SecurityArmMode,
  SmartApplianceState,
  SmartHomeState,
  SmartSceneId,
} from '../smart/smartHomeTypes';

export type RoomMetricEntry = CompiledFloorPlan['roomMetrics'][number];

export type ControlDomainTab = 'overview' | 'lighting' | 'devices';

export const SMART_PANEL_TABS: ReadonlyArray<{ id: ControlDomainTab; label: string }> = [
  { id: 'overview', label: '总览' },
  { id: 'lighting', label: '灯光' },
  { id: 'devices', label: '设备' },
];

export const QUICK_SCENES: ReadonlyArray<{
  id: SmartSceneId;
  label: string;
  accent: 'green' | 'amber' | 'indigo' | 'blue' | 'slate';
}> = [
  { id: 'home', label: '归家', accent: 'green' },
  { id: 'bright', label: '会客', accent: 'amber' },
  { id: 'cinema', label: '影院', accent: 'indigo' },
  { id: 'night', label: '起夜', accent: 'blue' },
  { id: 'away', label: '离家', accent: 'slate' },
];

export const SceneGlyph: React.FC<{ id: SmartSceneId; size?: number }> = ({ id, size = 12 }) => {
  switch (id) {
    case 'bright':
      return <Sun size={size} aria-hidden="true" />;
    case 'cinema':
      return <Film size={size} aria-hidden="true" />;
    case 'night':
      return <Moon size={size} aria-hidden="true" />;
    case 'away':
      return <LogOut size={size} aria-hidden="true" />;
    default:
      return <Home size={size} aria-hidden="true" />;
  }
};

export const KELVIN_PRESETS = [
  { kelvin: 2700, label: '暖光' },
  { kelvin: 3500, label: '柔光' },
  { kelvin: 5000, label: '日光' },
] as const;

export const AC_MODE_META: Record<AcMode, { label: string; dotClass: string; readingClass: string }> = {
  cool: { label: '制冷', dotClass: 'is-cool', readingClass: 'is-cool' },
  heat: { label: '制热', dotClass: 'is-heat', readingClass: 'is-heat' },
  fan: { label: '送风', dotClass: 'is-safe', readingClass: 'is-safe' },
};
export const AC_MODE_ORDER: AcMode[] = ['cool', 'heat', 'fan'];

export const ARM_MODE_OPTIONS: ReadonlyArray<{ mode: SecurityArmMode; label: string }> = [
  { mode: 'disarmed', label: '撤防' },
  { mode: 'home_armed', label: '居家' },
  { mode: 'away_armed', label: '离家' },
];

export const ARM_MODE_SUMMARY: Record<SecurityArmMode, string> = {
  disarmed: '已撤防',
  home_armed: '居家布防',
  away_armed: '离家布防',
};

export const ARM_MODE_SHORT: Record<SecurityArmMode, string> = {
  disarmed: '撤防',
  home_armed: '居家',
  away_armed: '离家',
};

export const STRIP_ZONE_SHORT: Record<string, string> = {
  ceiling_cove: '吊顶灯槽',
  tv_backdrop: '电视背墙',
  bed_headboard: '卧室床头',
};

export const getClosestKelvinPreset = (k: number): 2700 | 3500 | 5000 =>
  k <= 3100 ? 2700 : k <= 4250 ? 3500 : 5000;

export const stopEvent = (e: React.SyntheticEvent): void => {
  e.stopPropagation();
};

export const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>, onActivate: () => void): void => {
  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    onActivate();
  }
};

export function cycleArmMode(current: SecurityArmMode): SecurityArmMode {
  if (current === 'disarmed') return 'home_armed';
  if (current === 'home_armed') return 'away_armed';
  return 'disarmed';
}

export function formatLightDisplayName(
  light: SmartHomeState['lights'][number],
  roomMetricById: Map<string, RoomMetricEntry>
): string {
  const rm = roomMetricById.get(light.roomId);
  if (rm?.name) return rm.name;
  return (
    light.name.replace(/(主灯|吸顶灯|吊灯|防眩筒灯|轨道射灯|轨道筒射|线性轨道|磁吸轨道)$/, '') || light.name
  );
}

export function computeAverageIndoorTemp(smartState: SmartHomeState): number {
  const roomTemps = Object.values(smartState.rooms)
    .map((r) => r.tempC)
    .filter((t) => Number.isFinite(t));
  if (roomTemps.length > 0) {
    const avg = roomTemps.reduce((acc, v) => acc + v, 0) / roomTemps.length;
    return Math.round(avg * 10) / 10;
  }
  const activeAc = smartState.acs.find((a) => a.on) ?? smartState.acs[0];
  return activeAc ? activeAc.targetTemp : 24;
}

export function getAirPurifiers(smartState: SmartHomeState): SmartApplianceState[] {
  return smartState.appliances.filter((a) => a.kind === 'air_purifier');
}

export interface SmartPanelViewModel {
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  activeTab: ControlDomainTab;
  onChangeTab: (tab: ControlDomainTab) => void;
  roomMetricById: Map<string, RoomMetricEntry>;
  litLightsCount: number;
  litStripsCount: number;
  totalLightUnits: number;
  litTotalUnits: number;
  allLightsOn: boolean;
  allLightsOff: boolean;
  focusedLightId: string | null;
  focusedStripId: string | null;
  setFocusedLightId: React.Dispatch<React.SetStateAction<string | null>>;
  setFocusedStripId: React.Dispatch<React.SetStateAction<string | null>>;
  activeFloorHeatingCount: number;
  allFloorHeatingOn: boolean;
  allCurtainsOpen: boolean;
  allCurtainsClosed: boolean;
  avgIndoorTempC: number;
  airPurifiers: SmartApplianceState[];
  wifiCoverageVisible: boolean;
  translucentMode: boolean;
  onSelectRoom: (roomId: string | 'all') => void;
  onApplyScene?: (sceneId: SmartSceneId) => void;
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
  onToggleAppliance?: (applianceId: string) => void;
  onToggleWifiCoverage?: () => void;
  onToggleTranslucent?: () => void;
  onToggleTv: (tvId: string) => void;
  onSetArmMode: (mode: SecurityArmMode) => void;
  onToggleLock: (lockId: string) => void;
  onToggleCamera: (cameraId: string) => void;
  onChangeGarageDoor?: (doorId: string, openPercent: number) => void;
  onToggleEvCharger?: (chargerId: string, powerKw?: number) => void;
}

export const LightFinetuneStrip: React.FC<{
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
    <div className="sh-finetune-head">
      <span className="sh-finetune-label">亮度 · {brightness}%</span>
      <span className="sh-finetune-kelvin">{kelvin}K</span>
    </div>
    <input
      type="range"
      className="sh-range sh-range-light"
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

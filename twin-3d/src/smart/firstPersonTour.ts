import { clamp, mm } from '../core/geometryUtils';
import { getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, RoomType } from '../core/types';
import type { EeveeDeviceCommand } from './eeveeBridge';
import type { SmartHomeState } from './smartHomeTypes';

export type FirstPersonTourStatus = 'idle' | 'playing' | 'paused' | 'completed';
export type FirstPersonTourActKey = 'approach_entry' | 'enter_home' | 'sofa_cinema' | 'corridor_motion' | 'master_welcome' | 'bed_sleep';
export type FirstPersonTourSmartCueKey = FirstPersonTourActKey | 'enter_home_entry' | 'enter_home_dining';

export interface FirstPersonTourActSpec {
  index: number; badge: string; key: FirstPersonTourActKey; title: string; subtitle: string;
  startSec: number; endSec: number; smartTriggerSec: number;
}
export interface TourCameraKeyframe {
  t: number; pos: readonly [number, number, number]; target: readonly [number, number, number]; fov: number;
}
export interface TourDoorWindow {
  openingId: string; openStartSec: number; openFullSec: number;
  closeStartSec: number; closeDoneSec: number; maxOpenScale: number;
}
export interface FirstPersonTourScript {
  planId: string; durationSec: number; acts: readonly FirstPersonTourActSpec[];
  keyframes: readonly TourCameraKeyframe[]; doorWindows: readonly TourDoorWindow[];
}
export interface FirstPersonTourPose {
  timeSec: number; durationSec: number; actIndex: number; act: FirstPersonTourActSpec;
  position: [number, number, number]; target: [number, number, number]; fov: number;
  doorOverrides: ReadonlyMap<string, number>;
}
export interface FirstPersonTourHudSnapshot {
  active: boolean; status: FirstPersonTourStatus; mode?: 'story' | 'freewalk';
  activeRoomId?: 'entry' | 'living' | 'dining' | 'master' | null;
  roomJumps?: ReadonlyArray<{ id: 'entry' | 'living' | 'dining' | 'master'; label: string }>;
  actIndex: number; actBadge: string; actTitle: string; actSubtitle: string;
  elapsedSec: number; durationSec: number;
  acts: ReadonlyArray<{ index: number; badge: string; title: string; subtitle: string; startSec: number }>;
}

const STANDARD_TOUR_ACTS: readonly FirstPersonTourActSpec[] = [
  { index: 0, badge: '①', key: 'approach_entry', title: '远景俯冲 · 抵达入户门', subtitle: '离家布防暗态 · 平滑降至人眼视角', startSec: 0, endSec: 4.5, smartTriggerSec: 0 },
  { index: 1, badge: '②', key: 'enter_home', title: '推门入户 · 逐屋渐亮', subtitle: '智能门锁推门 · 玄关 → 餐厅 → 客厅错峰暖光渐亮', startSec: 4.5, endSec: 9.5, smartTriggerSec: 7.35 },
  { index: 2, badge: '③', key: 'sofa_cinema', title: '落座沙发 · 家庭影院', subtitle: '主灯柔灭 · 窗帘闭拢 · 75寸巨幕与背墙氛围光亮起', startSec: 9.5, endSec: 16.0, smartTriggerSec: 11.85 },
  { index: 3, badge: '④', key: 'corridor_motion', title: '步入过道 · 感应亮灯', subtitle: '毫米波人体感应 · 过道精准分区亮灯，客厅保持低照度', startSec: 16.0, endSec: 20.5, smartTriggerSec: 17.5 },
  { index: 4, badge: '⑤', key: 'master_welcome', title: '推门进卧 · 主卧亮灯', subtitle: '主卧门平滑开启 · 无主灯、床头与玻璃展柜暖光渐亮', startSec: 20.5, endSec: 25.5, smartTriggerSec: 21.3 },
  { index: 5, badge: '⑥', key: 'bed_sleep', title: '上床入眠 · 睡眠模式', subtitle: '全屋主灯柔灭 · 窗帘闭拢 · 仅留 2700K 起夜微光', startSec: 25.5, endSec: 30.5, smartTriggerSec: 27.1 },
] as const;

const VILLA_TOUR_ACTS: readonly FirstPersonTourActSpec[] = STANDARD_TOUR_ACTS.map((act) =>
  act.key === 'sofa_cinema' ? { ...act, subtitle: '主灯柔灭 · 落地窗帘闭拢 · 85寸巨幕与背墙氛围光亮起' } : act);

const STANDARD_DOOR_WINDOWS: readonly TourDoorWindow[] = [
  { openingId: 'D_ENTRY', openStartSec: 4.55, openFullSec: 5.55, closeStartSec: 7.45, closeDoneSec: 8.75, maxOpenScale: 1.18 },
  { openingId: 'D_MASTER', openStartSec: 20.55, openFullSec: 21.55, closeStartSec: 23.15, closeDoneSec: 24.45, maxOpenScale: 1.32 },
];

type KfRow = readonly [number, number, number, number, number, number, number, number];
const toKeyframes = (rows: readonly KfRow[]): TourCameraKeyframe[] =>
  rows.map(([t, px, py, pz, tx, ty, tz, fov]) => ({ t, pos: [px, py, pz] as const, target: [tx, ty, tz] as const, fov }));

const RESIDENCE_110_SCRIPT: FirstPersonTourScript = {
  planId: 'reference_residence_110', durationSec: 30.5, acts: STANDARD_TOUR_ACTS, doorWindows: STANDARD_DOOR_WINDOWS,
  keyframes: toKeyframes([
    [0.0, 3.65, 7.80, 16.40, 5.20, 1.25, 6.80, 44], [2.3, 4.15, 3.35, 12.65, 4.30, 1.45, 9.10, 53], [4.5, 4.30, 1.60, 10.55, 4.30, 1.42, 8.65, 60],
    [5.65, 4.30, 1.60, 10.22, 4.45, 1.45, 8.20, 60], [7.0, 4.30, 1.60, 8.45, 5.65, 1.44, 6.45, 60], [8.4, 5.42, 1.60, 7.36, 7.65, 1.38, 5.55, 60], [9.5, 6.12, 1.60, 6.60, 8.55, 1.28, 5.60, 60],
    [10.4, 7.06, 1.60, 6.54, 8.95, 1.22, 5.30, 60], [11.35, 8.92, 1.60, 6.28, 9.15, 1.15, 4.85, 60], [12.15, 9.34, 1.60, 5.48, 8.80, 1.20, 5.85, 60], [12.85, 8.98, 1.54, 4.94, 8.50, 1.26, 7.02, 60],
    [13.75, 8.86, 1.08, 4.76, 8.50, 1.22, 7.03, 58], [15.0, 8.82, 1.08, 4.78, 8.50, 1.22, 7.03, 58], [16.0, 8.86, 1.08, 4.76, 8.50, 1.22, 7.03, 58],
    [17.0, 8.38, 1.60, 4.96, 5.40, 1.48, 4.35, 60], [18.2, 6.96, 1.62, 4.98, 4.05, 1.52, 4.10, 60], [19.35, 6.56, 1.62, 4.14, 3.65, 1.50, 3.92, 58], [20.5, 6.28, 1.60, 4.00, 6.25, 1.44, 2.95, 60],
    [21.6, 6.32, 1.60, 3.98, 6.55, 1.44, 2.55, 60], [22.9, 6.42, 1.60, 2.74, 8.45, 1.28, 1.65, 60], [24.2, 7.28, 1.60, 2.56, 9.15, 1.18, 1.45, 60], [25.5, 7.34, 1.58, 2.28, 9.25, 1.18, 1.65, 60],
    [26.6, 7.26, 1.38, 2.52, 8.92, 0.92, 1.48, 60], [27.9, 7.18, 1.06, 2.64, 8.96, 0.72, 1.38, 60], [29.3, 7.18, 1.06, 2.64, 8.96, 0.72, 1.38, 60], [30.5, 7.18, 1.06, 2.64, 8.96, 0.72, 1.38, 60],
  ]),
};

const VILLA_180_SCRIPT: FirstPersonTourScript = {
  planId: 'villa_garage_180', durationSec: 30.5, acts: VILLA_TOUR_ACTS, doorWindows: STANDARD_DOOR_WINDOWS,
  keyframes: toKeyframes([
    [0.0, 10.40, 9.20, 25.40, 8.65, 1.50, 14.20, 44], [2.3, 9.10, 3.60, 20.80, 8.65, 1.48, 16.50, 53], [4.5, 8.65, 1.60, 18.00, 8.65, 1.44, 15.80, 60],
    [5.65, 8.65, 1.60, 17.65, 8.65, 1.45, 14.90, 60], [7.1, 8.65, 1.60, 15.35, 9.05, 1.48, 12.20, 60], [8.4, 8.65, 1.60, 13.20, 10.85, 1.42, 10.20, 60], [9.5, 9.10, 1.60, 11.45, 11.95, 1.32, 8.65, 60],
    [10.8, 10.85, 1.60, 10.15, 12.40, 1.25, 7.65, 60], [12.0, 12.75, 1.60, 9.10, 11.10, 1.32, 7.60, 60], [12.85, 13.35, 1.55, 7.80, 9.57, 1.48, 7.53, 60],
    [13.8, 13.62, 1.08, 7.65, 9.57, 1.42, 7.53, 58], [15.0, 13.60, 1.08, 7.68, 9.57, 1.42, 7.53, 58], [16.0, 13.62, 1.08, 7.65, 9.57, 1.42, 7.53, 58],
    [17.0, 12.60, 1.60, 9.25, 9.10, 1.48, 9.60, 60], [18.1, 9.65, 1.60, 9.60, 7.85, 1.48, 7.60, 60], [19.2, 7.95, 1.60, 7.32, 4.85, 1.46, 7.25, 60], [20.5, 4.62, 1.60, 6.75, 4.45, 1.46, 4.10, 60],
    [21.55, 4.45, 1.60, 3.95, 2.60, 1.42, 3.60, 60], [22.9, 3.15, 1.60, 3.92, 1.45, 1.18, 2.35, 60], [24.2, 2.75, 1.60, 3.35, 1.22, 1.10, 2.25, 60], [25.5, 2.65, 1.58, 2.85, 1.45, 1.15, 4.45, 60],
    [26.6, 2.78, 1.36, 3.22, 1.32, 0.88, 2.22, 60], [27.9, 2.95, 1.08, 3.55, 1.38, 0.72, 2.20, 60], [29.3, 2.95, 1.08, 3.55, 1.38, 0.72, 2.20, 60], [30.5, 2.95, 1.08, 3.55, 1.38, 0.72, 2.20, 60],
  ]),
};

function smoothstep01(e0: number, e1: number, x: number): number {
  if (e1 <= e0) return x >= e1 ? 1 : 0;
  const u = clamp((x - e0) / (e1 - e0), 0, 1);
  return u * u * (3 - 2 * u);
}

function buildGenericTourScript(compiled: CompiledFloorPlan): FirstPersonTourScript {
  const cx = mm(compiled.boundsMm.centerX), cz = mm(compiled.boundsMm.centerY);
  const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 8);
  const entryDoor = compiled.spec.openings.find((o) => o.type === 'entry_door');
  let entryX = cx, entryZ = mm(compiled.boundsMm.maxY), inNx = 0, inNz = -1;
  if (entryDoor) {
    const w = compiled.spec.walls.find((x) => x.id === entryDoor.wallId);
    if (w) {
      const g = getWallGeometry(w, compiled.standards);
      entryX = mm(w.start[0] + g.tx * entryDoor.offsetAlongWall);
      entryZ = mm(w.start[1] + g.ty * entryDoor.offsetAlongWall);
      const n = (cx - entryX) * g.normalRight[0] + (cz - entryZ) * g.normalRight[1] >= 0 ? g.normalRight : g.normalLeft;
      inNx = n[0]; inNz = n[1];
    }
  }
  const living = compiled.roomMetrics.find((r) => r.type === 'living' || r.type === 'living_dining') ?? compiled.roomMetrics[0];
  const master = compiled.roomMetrics.find((r) => r.type === 'master_bedroom' || r.type === 'bedroom') ?? compiled.roomMetrics[compiled.roomMetrics.length - 1];
  const lx = living ? mm(living.centroidMm[0]) : cx, lz = living ? mm(living.centroidMm[1]) : cz;
  const mx = master ? mm(master.centroidMm[0]) : cx, mz = master ? mm(master.centroidMm[1]) : cz;

  return {
    planId: compiled.spec.meta.id, durationSec: 30.5, acts: STANDARD_TOUR_ACTS,
    doorWindows: entryDoor ? [{ openingId: entryDoor.id, openStartSec: 4.55, openFullSec: 5.55, closeStartSec: 7.45, closeDoneSec: 8.75, maxOpenScale: 1.18 }] : [],
    keyframes: toKeyframes([
      [0.0, entryX - inNx * span * 0.72, 7.6, entryZ - inNz * span * 0.72, cx, 1.3, cz, 44],
      [4.5, entryX - inNx * 1.45, 1.6, entryZ - inNz * 1.45, entryX + inNx * 1.2, 1.42, entryZ + inNz * 1.2, 60],
      [5.65, entryX - inNx * 1.1, 1.6, entryZ - inNz * 1.1, entryX + inNx * 1.6, 1.42, entryZ + inNz * 1.6, 60],
      [8.0, entryX + inNx * 1.2, 1.6, entryZ + inNz * 1.2, lx, 1.35, lz, 60],
      [13.5, lx, 1.08, lz, lx + inNx * 2.2, 1.25, lz + inNz * 2.2, 58],
      [16.0, lx, 1.08, lz, lx + inNx * 2.2, 1.25, lz + inNz * 2.2, 58],
      [19.5, (lx + mx) * 0.5, 1.6, (lz + mz) * 0.5, mx, 1.45, mz, 60],
      [24.0, mx, 1.6, mz, mx + 1.2, 1.15, mz + 0.8, 60],
      [28.0, mx, 0.98, mz, mx + 1.4, 1.35, mz + 1.0, 60],
      [30.5, mx, 0.98, mz, mx + 1.4, 1.35, mz + 1.0, 60],
    ]),
  };
}

export function resolveFirstPersonTourScript(compiled: CompiledFloorPlan): FirstPersonTourScript {
  if (compiled.spec.meta.id === 'reference_residence_110') return RESIDENCE_110_SCRIPT;
  if (compiled.spec.meta.id === 'villa_garage_180') return VILLA_180_SCRIPT;
  return buildGenericTourScript(compiled);
}

function sampleMonotoneHermiteScalar(times: readonly number[], values: readonly number[], t: number, segIdx: number): number {
  const n = times.length, t0 = times[segIdx], dt = Math.max(1e-5, times[segIdx + 1] - t0);
  const v0 = values[segIdx], v1 = values[segIdx + 1], slope = (v1 - v0) / dt;
  const tangentAt = (i: number): number => {
    if (i <= 0) return (values[1] - values[0]) / Math.max(1e-5, times[1] - times[0]);
    if (i >= n - 1) return (values[n - 1] - values[n - 2]) / Math.max(1e-5, times[n - 1] - times[n - 2]);
    const sp = (values[i] - values[i - 1]) / Math.max(1e-5, times[i] - times[i - 1]);
    const sn = (values[i + 1] - values[i]) / Math.max(1e-5, times[i + 1] - times[i]);
    return sp * sn <= 0 ? 0 : (2 * sp * sn) / (sp + sn);
  };
  let m0 = tangentAt(segIdx), m1 = tangentAt(segIdx + 1);
  if (Math.abs(slope) < 1e-6) { m0 = 0; m1 = 0; }
  else {
    const a = m0 / slope, b = m1 / slope, h = Math.hypot(a, b);
    if (h > 3) { const s = (3 / h) * slope; m0 = s * a; m1 = s * b; }
  }
  const u = clamp((t - t0) / dt, 0, 1), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * dt * m0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * dt * m1;
}

export function evaluateFirstPersonTour(script: FirstPersonTourScript, rawTimeSec: number): FirstPersonTourPose {
  const timeSec = clamp(rawTimeSec, 0, script.durationSec);
  const kfs = script.keyframes;
  const times = kfs.map((k) => k.t);
  let segIdx = 0;
  for (let i = 0; i < kfs.length - 1; i++) if (timeSec >= kfs[i].t) segIdx = i;
  const sample = (pick: (k: TourCameraKeyframe) => number) => sampleMonotoneHermiteScalar(times, kfs.map(pick), timeSec, segIdx);

  let act = script.acts[0];
  for (const a of script.acts) if (timeSec >= a.startSec - 1e-4) act = a;

  const doorOverrides = new Map<string, number>();
  for (const dw of script.doorWindows) {
    let frac = 0;
    if (timeSec >= dw.openStartSec && timeSec <= dw.closeDoneSec) {
      frac = timeSec < dw.openFullSec ? smoothstep01(dw.openStartSec, dw.openFullSec, timeSec)
        : timeSec <= dw.closeStartSec ? 1 : 1 - smoothstep01(dw.closeStartSec, dw.closeDoneSec, timeSec);
    }
    doorOverrides.set(dw.openingId, frac * dw.maxOpenScale);
  }
  return {
    timeSec, durationSec: script.durationSec, actIndex: act.index, act,
    position: [sample((k) => k.pos[0]), sample((k) => k.pos[1]), sample((k) => k.pos[2])],
    target: [sample((k) => k.target[0]), sample((k) => k.target[1]), sample((k) => k.target[2])],
    fov: sample((k) => k.fov), doorOverrides,
  };
}

export function buildTourActCommands(
  actKey: FirstPersonTourSmartCueKey, compiled: CompiledFloorPlan, smartState: SmartHomeState,
): EeveeDeviceCommand[] {
  const roomTypeById = new Map<string, RoomType>(compiled.spec.rooms.map((r) => [r.id, r.type]));
  const cmds: EeveeDeviceCommand[] = [];
  type LitCfg = { on: boolean; brightness?: number; kelvin?: number };
  const setLights = (pred: (rt: RoomType | undefined) => LitCfg) => {
    for (const l of smartState.lights) {
      const c = pred(roomTypeById.get(l.roomId));
      cmds.push({ type: 'light', id: l.id, on: c.on, ...(c.brightness !== undefined ? { brightness: c.brightness } : {}), ...(c.kelvin !== undefined ? { kelvin: c.kelvin } : {}) });
    }
  };
  const setCurtains = (openPercent: number, filter?: (rt: RoomType | undefined) => boolean) => {
    for (const c of smartState.curtains) if (!filter || filter(roomTypeById.get(c.roomId))) cmds.push({ type: 'curtain', id: c.id, openPercent });
  };
  const setTvs = (on: boolean) => { for (const tv of smartState.tvs) cmds.push({ type: 'tv', id: tv.id, on }); };
  const setStrips = (fn: (zone: SmartHomeState['lightStrips'][number]['zone']) => LitCfg) => {
    for (const s of smartState.lightStrips) {
      const c = fn(s.zone);
      cmds.push({ type: 'light_strip', id: s.id, on: c.on, ...(c.brightness !== undefined ? { brightness: c.brightness } : {}), ...(c.kelvin !== undefined ? { kelvin: c.kelvin } : {}) });
    }
  };
  const setLocks = (locked: boolean) => { for (const lk of smartState.security.locks) cmds.push({ type: 'security.lock', id: lk.id, locked }); };

  switch (actKey) {
    case 'approach_entry':
      cmds.push({ type: 'scene', sceneId: 'away' }); setTvs(false); setCurtains(0); setLocks(true);
      cmds.push({ type: 'baseboard', on: false, brightness: 0 });
      return cmds;
    case 'enter_home_entry':
      cmds.push({ type: 'security.arm', armMode: 'disarmed' }); setLocks(false);
      setLights((rt) => (rt === 'entry' ? { on: true, brightness: 88, kelvin: 2850 } : { on: false }));
      setTvs(false);
      setStrips((z) => (z === 'cabinet_under' ? { on: true, brightness: 68, kelvin: 2850 } : { on: false }));
      cmds.push({ type: 'baseboard', on: true, brightness: 36 });
      return cmds;
    case 'enter_home_dining':
      cmds.push({ type: 'security.arm', armMode: 'disarmed' }); setLocks(false);
      setLights((rt) => rt === 'entry' ? { on: true, brightness: 86, kelvin: 2900 }
        : rt === 'dining' || rt === 'hallway' ? { on: true, brightness: 84, kelvin: 2950 }
        : rt === 'kitchen' ? { on: true, brightness: 26, kelvin: 3000 } : { on: false });
      setCurtains(32); setTvs(false);
      setStrips((z) => (z === 'ceiling_cove' || z === 'cabinet_under' ? { on: true, brightness: 74, kelvin: 2900 } : { on: false }));
      cmds.push({ type: 'baseboard', on: true, brightness: 42 });
      return cmds;
    case 'enter_home':
      cmds.push({ type: 'scene', sceneId: 'home' }, { type: 'security.arm', armMode: 'disarmed' }); setLocks(false);
      setLights((rt) => rt === 'entry' ? { on: true, brightness: 86, kelvin: 2950 }
        : rt === 'living' || rt === 'living_dining' || rt === 'dining' || rt === 'hallway' ? { on: true, brightness: 84, kelvin: 2950 }
        : rt === 'kitchen' ? { on: true, brightness: 34, kelvin: 3000 } : { on: false });
      setCurtains(78); setTvs(false);
      setStrips((z) => (z === 'ceiling_cove' || z === 'cabinet_under' || z === 'tv_backdrop' ? { on: true, brightness: 78, kelvin: 2900 } : { on: false }));
      cmds.push({ type: 'baseboard', on: true, brightness: 44 });
      return cmds;
    case 'sofa_cinema':
      cmds.push({ type: 'scene', sceneId: 'cinema' }, { type: 'security.arm', armMode: 'home_armed' });
      setLights(() => ({ on: false })); setCurtains(0); setTvs(true);
      setStrips((z) => z === 'tv_backdrop' ? { on: true, brightness: 96, kelvin: 2700 }
        : z === 'ceiling_cove' ? { on: true, brightness: 36, kelvin: 2700 }
        : z === 'cabinet_under' ? { on: true, brightness: 28, kelvin: 2700 } : { on: false });
      cmds.push({ type: 'baseboard', on: true, brightness: 48 });
      return cmds;
    case 'corridor_motion': {
      setTvs(false);
      const hasHall = compiled.spec.rooms.some((r) => r.type === 'hallway');
      setLights((rt) => hasHall
        ? (rt === 'hallway' ? { on: true, brightness: 86, kelvin: 3000 } : rt === 'living' || rt === 'living_dining' ? { on: true, brightness: 12, kelvin: 2700 } : { on: false })
        : (rt === 'dining' ? { on: true, brightness: 84, kelvin: 3000 }
          : rt === 'kitchen' ? { on: true, brightness: 28, kelvin: 2950 }
          : rt === 'entry' ? { on: true, brightness: 24, kelvin: 2800 }
          : rt === 'living' || rt === 'living_dining' ? { on: true, brightness: 12, kelvin: 2700 } : { on: false }));
      setStrips((z) => z === 'ceiling_cove' ? { on: true, brightness: 62, kelvin: 2950 } : z === 'cabinet_under' ? { on: true, brightness: 48, kelvin: 2900 } : { on: false });
      cmds.push({ type: 'baseboard', on: true, brightness: 62 });
      return cmds;
    }
    case 'master_welcome':
      setTvs(false);
      setLights((rt) => rt === 'master_bedroom' ? { on: true, brightness: 84, kelvin: 2950 } : rt === 'hallway' || rt === 'dining' ? { on: true, brightness: 20, kelvin: 2750 } : { on: false });
      setCurtains(58, (rt) => rt === 'master_bedroom');
      setStrips((z) => z === 'bed_headboard' ? { on: true, brightness: 86, kelvin: 2800 } : z === 'cabinet_under' ? { on: true, brightness: 88, kelvin: 3000 } : z === 'ceiling_cove' ? { on: true, brightness: 68, kelvin: 2950 } : { on: false });
      cmds.push({ type: 'baseboard', on: true, brightness: 36 });
      return cmds;
    case 'bed_sleep':
      cmds.push({ type: 'scene', sceneId: 'night' }); setTvs(false); setLights(() => ({ on: false })); setCurtains(0);
      setStrips((z) => z === 'bed_headboard' ? { on: true, brightness: 68, kelvin: 2700 } : z === 'ceiling_cove' ? { on: true, brightness: 18, kelvin: 2700 } : { on: false });
      cmds.push({ type: 'baseboard', on: true, brightness: 30 });
      return cmds;
  }
}

export { validateTourRouteClearances, type TourRouteValidationResult } from './firstPersonTourValidation';

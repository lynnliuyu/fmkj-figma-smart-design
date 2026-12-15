import { clamp, mm } from '../core/geometryUtils';
import { getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, RoomType } from '../core/types';
import type { EeveeDeviceCommand } from './eeveeBridge';
import type { SmartHomeState } from './smartHomeTypes';

export type FirstPersonTourStatus = 'idle' | 'playing' | 'paused' | 'completed';

export type FirstPersonTourActKey =
  | 'approach_entry'
  | 'enter_home'
  | 'sofa_cinema'
  | 'corridor_motion'
  | 'master_welcome'
  | 'bed_sleep';

/** 含第 2 幕「归家欢迎」玄关 → 餐厅 → 客厅顺序错峰逐屋渐亮（对标参考 2） */
export type FirstPersonTourSmartCueKey =
  | FirstPersonTourActKey
  | 'enter_home_entry'
  | 'enter_home_dining';

export interface FirstPersonTourActSpec {
  index: number;
  badge: string;
  key: FirstPersonTourActKey;
  title: string;
  subtitle: string;
  startSec: number;
  endSec: number;
  /** 本幕触达的智能场景指令触发时刻（相对整段漫游 0..durationSec） */
  smartTriggerSec: number;
}

export interface TourCameraKeyframe {
  t: number;
  /** 相机世界坐标（米）：[x, y, z] */
  pos: readonly [number, number, number];
  /** 相机注视目标世界坐标（米）：[x, y, z] */
  target: readonly [number, number, number];
  /** 水平/垂直视场角（度），室内舒适广角约 58°–62° */
  fov: number;
}

export interface TourDoorWindow {
  openingId: string;
  /** 开始平滑推开门时刻（秒） */
  openStartSec: number;
  /** 门扇完全推开到位时刻（秒，须早于相机跨过门槛时刻） */
  openFullSec: number;
  /** 开始背后缓合时刻（秒） */
  closeStartSec: number;
  /** 门扇完全归位闭合时刻（秒） */
  closeDoneSec: number;
  /** 相对默认 openRad 的开度倍率（约 1.15–1.35，使门扇优雅开至 ~82°–85°） */
  maxOpenScale: number;
}

export interface FirstPersonTourScript {
  planId: string;
  durationSec: number;
  acts: readonly FirstPersonTourActSpec[];
  keyframes: readonly TourCameraKeyframe[];
  doorWindows: readonly TourDoorWindow[];
}

export interface FirstPersonTourPose {
  timeSec: number;
  durationSec: number;
  actIndex: number;
  act: FirstPersonTourActSpec;
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  doorOverrides: ReadonlyMap<string, number>;
}

export interface FirstPersonTourHudSnapshot {
  active: boolean;
  status: FirstPersonTourStatus;
  mode?: 'story' | 'freewalk';
  activeRoomId?: 'entry' | 'living' | 'dining' | 'master' | null;
  roomJumps?: ReadonlyArray<{ id: 'entry' | 'living' | 'dining' | 'master'; label: string }>;
  actIndex: number;
  actBadge: string;
  actTitle: string;
  actSubtitle: string;
  elapsedSec: number;
  durationSec: number;
  acts: ReadonlyArray<{
    index: number;
    badge: string;
    title: string;
    subtitle: string;
    startSec: number;
  }>;
}

const STANDARD_TOUR_ACTS: readonly FirstPersonTourActSpec[] = [
  {
    index: 0,
    badge: '①',
    key: 'approach_entry',
    title: '远景俯冲 · 抵达入户门',
    subtitle: '离家布防暗态 · 平滑降至人眼视角',
    startSec: 0,
    endSec: 4.5,
    smartTriggerSec: 0,
  },
  {
    index: 1,
    badge: '②',
    key: 'enter_home',
    title: '推门入户 · 逐屋渐亮',
    subtitle: '智能门锁推门 · 玄关 → 餐厅 → 客厅错峰暖光渐亮',
    startSec: 4.5,
    endSec: 9.5,
    smartTriggerSec: 7.35,
  },
  {
    index: 2,
    badge: '③',
    key: 'sofa_cinema',
    title: '落座沙发 · 家庭影院',
    subtitle: '主灯柔灭 · 窗帘闭拢 · 75寸巨幕与背墙氛围光亮起',
    startSec: 9.5,
    endSec: 16.0,
    // 提前在转身面朝电视墙瞬间利落点亮影院模式与 4K 巨幕，避免落座后仍见黑屏
    smartTriggerSec: 11.85,
  },
  {
    index: 3,
    badge: '④',
    key: 'corridor_motion',
    title: '步入过道 · 感应亮灯',
    subtitle: '毫米波人体感应 · 过道精准分区亮灯，客厅保持低照度',
    startSec: 16.0,
    endSec: 20.5,
    smartTriggerSec: 17.5,
  },
  {
    index: 4,
    badge: '⑤',
    key: 'master_welcome',
    title: '推门进卧 · 主卧亮灯',
    subtitle: '主卧门平滑开启 · 无主灯、床头与玻璃展柜暖光渐亮',
    startSec: 20.5,
    endSec: 25.5,
    smartTriggerSec: 21.3,
  },
  {
    index: 5,
    badge: '⑥',
    key: 'bed_sleep',
    title: '上床入眠 · 睡眠模式',
    subtitle: '全屋主灯柔灭 · 窗帘闭拢 · 仅留 2700K 起夜微光',
    startSec: 25.5,
    endSec: 30.5,
    smartTriggerSec: 27.1,
  },
] as const;

const VILLA_TOUR_ACTS: readonly FirstPersonTourActSpec[] = STANDARD_TOUR_ACTS.map((act) =>
  act.key === 'sofa_cinema'
    ? { ...act, subtitle: '主灯柔灭 · 落地窗帘闭拢 · 85寸巨幕与背墙氛围光亮起' }
    : act,
);

/**
 * 110㎡ 示范户型（reference_residence_110）毫米级校验 6 幕第一人称动线：
 * - D_ENTRY 中心 [4.30, 9.15]，门扇向北内开（合页西侧）
 * - 玄关艺术台 [5.12, 8.45]、景观树槽 [6.35, 7.62]、餐客隔断矮柜 [4.48, 6.73]
 * - 弧形沙发中心 [9.03, 4.66] 朝向西南/南，75 寸壁挂电视 [8.50, 7.03]（背墙 W_TV_DIV）
 * - D_MASTER 中心 [6.20, 3.60]，门扇向北内开（合页西侧），主卧 King 大床 [8.68, 1.20]
 */
const RESIDENCE_110_SCRIPT: FirstPersonTourScript = {
  planId: 'reference_residence_110',
  durationSec: 30.5,
  acts: STANDARD_TOUR_ACTS,
  doorWindows: [
    {
      openingId: 'D_ENTRY',
      openStartSec: 4.55,
      openFullSec: 5.55,
      closeStartSec: 7.45,
      closeDoneSec: 8.75,
      maxOpenScale: 1.18,
    },
    {
      openingId: 'D_MASTER',
      openStartSec: 20.55,
      openFullSec: 21.55,
      closeStartSec: 23.15,
      closeDoneSec: 24.45,
      maxOpenScale: 1.32,
    },
  ],
  keyframes: [
    // ① 远景高机位俯冲至入户门正前方人眼高度 (0.0 – 4.5s)
    { t: 0.0, pos: [3.65, 7.80, 16.40], target: [5.20, 1.25, 6.80], fov: 44 },
    { t: 2.3, pos: [4.15, 3.35, 12.65], target: [4.30, 1.45, 9.10], fov: 53 },
    { t: 4.5, pos: [4.30, 1.60, 10.55], target: [4.30, 1.42, 8.65], fov: 60 },
    // ② 停步开门 → 穿过敞开的 D_ENTRY 步入玄关并迎来归家暖光 (4.5 – 9.5s)
    { t: 5.65, pos: [4.30, 1.60, 10.22], target: [4.45, 1.45, 8.20], fov: 60 },
    { t: 7.0, pos: [4.30, 1.60, 8.45], target: [5.65, 1.44, 6.45], fov: 60 },
    { t: 8.4, pos: [5.42, 1.60, 7.36], target: [7.65, 1.38, 5.55], fov: 60 },
    { t: 9.5, pos: [6.12, 1.60, 6.60], target: [8.55, 1.28, 5.60], fov: 60 },
    // ③ 沿客厅前侧无障碍通道绕茶几步入 → 弧形沙发前转身平滑落座正对 75 寸壁挂电视 (9.5 – 16.0s)
    { t: 10.4, pos: [7.06, 1.60, 6.54], target: [8.95, 1.22, 5.30], fov: 60 },
    { t: 11.35, pos: [8.92, 1.60, 6.28], target: [9.15, 1.15, 4.85], fov: 60 },
    { t: 12.15, pos: [9.34, 1.60, 5.48], target: [8.80, 1.20, 5.85], fov: 60 },
    { t: 12.85, pos: [8.98, 1.54, 4.94], target: [8.50, 1.26, 7.02], fov: 60 },
    { t: 13.75, pos: [8.86, 1.08, 4.76], target: [8.50, 1.22, 7.03], fov: 58 },
    { t: 15.0, pos: [8.82, 1.08, 4.78], target: [8.50, 1.22, 7.03], fov: 58 },
    { t: 16.0, pos: [8.86, 1.08, 4.76], target: [8.50, 1.22, 7.03], fov: 58 },
    // ④ 起身离开客厅 → 避开前景餐椅步入客餐厅通往卧区过道，展现清晰过道纵深与远端开放厨房柔光 (16.0 – 20.5s)
    { t: 17.0, pos: [8.38, 1.60, 4.96], target: [5.40, 1.48, 4.35], fov: 60 },
    { t: 18.2, pos: [6.96, 1.62, 4.98], target: [4.05, 1.52, 4.10], fov: 60 },
    { t: 19.35, pos: [6.56, 1.62, 4.14], target: [3.65, 1.50, 3.92], fov: 58 },
    { t: 20.5, pos: [6.28, 1.60, 4.00], target: [6.25, 1.44, 2.95], fov: 60 },
    // ⑤ 停步推开主卧门 D_MASTER → 步入主卧点亮暖光并环顾大床、飘窗与玻璃展柜 (20.5 – 25.5s)
    { t: 21.6, pos: [6.32, 1.60, 3.98], target: [6.55, 1.44, 2.55], fov: 60 },
    { t: 22.9, pos: [6.42, 1.60, 2.74], target: [8.45, 1.28, 1.65], fov: 60 },
    { t: 24.2, pos: [7.28, 1.60, 2.56], target: [9.15, 1.18, 1.45], fov: 60 },
    { t: 25.5, pos: [7.34, 1.58, 2.28], target: [9.25, 1.18, 1.65], fov: 60 },
    // ⑥ 步至床尾低位斜拍主卧睡眠模式（清晰呈现 2700K 床底环绕地洗微光、哑光胡桃木格栅与柔褶闭合窗帘，零窗帘遮挡） (25.5 – 30.5s)
    { t: 26.6, pos: [7.26, 1.38, 2.52], target: [8.92, 0.92, 1.48], fov: 60 },
    { t: 27.9, pos: [7.18, 1.06, 2.64], target: [8.96, 0.72, 1.38], fov: 60 },
    { t: 29.3, pos: [7.18, 1.06, 2.64], target: [8.96, 0.72, 1.38], fov: 60 },
    { t: 30.5, pos: [7.18, 1.06, 2.64], target: [8.96, 0.72, 1.38], fov: 60 },
  ],
};

/**
 * 180㎡ 双车位人车家独栋别墅（villa_garage_180）毫米级校验 6 幕第一人称动线：
 * - D_ENTRY 中心 [8.65, 16.56]（入户门廊 z: 16.56..19.36），门扇向北内开
 * - 玄关中央通道 x = 8.65（宽 1.84m），门厅过厅 x: 7.22..9.45
 * - 客厅 L 型转角沙发中心 [14.01, 7.65] 朝西正对 85 寸巨幕屏 [9.57, 7.53]
 * - 卧室走廊通道 z = 7.30（x: 4.50..8.35）转北 leg x = 4.55（z: 3.95..7.30）
 * - D_MASTER 中心 [3.80, 3.90]，门扇向西内开，主卧 King 大床 [1.22, 2.25] 朝东
 */
const VILLA_180_SCRIPT: FirstPersonTourScript = {
  planId: 'villa_garage_180',
  durationSec: 30.5,
  acts: VILLA_TOUR_ACTS,
  doorWindows: [
    {
      openingId: 'D_ENTRY',
      openStartSec: 4.55,
      openFullSec: 5.55,
      closeStartSec: 7.45,
      closeDoneSec: 8.75,
      maxOpenScale: 1.18,
    },
    {
      openingId: 'D_MASTER',
      openStartSec: 20.55,
      openFullSec: 21.55,
      closeStartSec: 23.15,
      closeDoneSec: 24.45,
      maxOpenScale: 1.32,
    },
  ],
  keyframes: [
    // ① 远景高机位俯冲至独栋入户门廊正前方 (0.0 – 4.5s)
    { t: 0.0, pos: [10.40, 9.20, 25.40], target: [8.65, 1.50, 14.20], fov: 44 },
    { t: 2.3, pos: [9.10, 3.60, 20.80], target: [8.65, 1.48, 16.50], fov: 53 },
    { t: 4.5, pos: [8.65, 1.60, 18.00], target: [8.65, 1.44, 15.80], fov: 60 },
    // ② 推开 D_ENTRY 步入玄关迎来归家欢迎 (4.5 – 9.5s)
    { t: 5.65, pos: [8.65, 1.60, 17.65], target: [8.65, 1.45, 14.90], fov: 60 },
    { t: 7.1, pos: [8.65, 1.60, 15.35], target: [9.05, 1.48, 12.20], fov: 60 },
    { t: 8.4, pos: [8.65, 1.60, 13.20], target: [10.85, 1.42, 10.20], fov: 60 },
    { t: 9.5, pos: [9.10, 1.60, 11.45], target: [11.95, 1.32, 8.65], fov: 60 },
    // ③ 步入宽敞客餐客厅并落座 L 型大沙发正对 85 寸巨幕影院 (9.5 – 16.0s)
    { t: 10.8, pos: [10.85, 1.60, 10.15], target: [12.40, 1.25, 7.65], fov: 60 },
    { t: 12.0, pos: [12.75, 1.60, 9.10], target: [11.10, 1.32, 7.60], fov: 60 },
    { t: 12.85, pos: [13.35, 1.55, 7.80], target: [9.57, 1.48, 7.53], fov: 60 },
    { t: 13.8, pos: [13.62, 1.08, 7.65], target: [9.57, 1.42, 7.53], fov: 58 },
    { t: 15.0, pos: [13.60, 1.08, 7.68], target: [9.57, 1.42, 7.53], fov: 58 },
    { t: 16.0, pos: [13.62, 1.08, 7.65], target: [9.57, 1.42, 7.53], fov: 58 },
    // ④ 起身步入过厅与卧室长廊，人到灯亮 (16.0 – 20.5s)
    { t: 17.0, pos: [12.60, 1.60, 9.25], target: [9.10, 1.48, 9.60], fov: 60 },
    { t: 18.1, pos: [9.65, 1.60, 9.60], target: [7.85, 1.48, 7.60], fov: 60 },
    { t: 19.2, pos: [7.95, 1.60, 7.32], target: [4.85, 1.46, 7.25], fov: 60 },
    { t: 20.5, pos: [4.62, 1.60, 6.75], target: [4.45, 1.46, 4.10], fov: 60 },
    // ⑤ 抵达主卧门 D_MASTER 推门进入主卧亮灯环顾 (20.5 – 25.5s)
    { t: 21.55, pos: [4.45, 1.60, 3.95], target: [2.60, 1.42, 3.60], fov: 60 },
    { t: 22.9, pos: [3.15, 1.60, 3.92], target: [1.45, 1.18, 2.35], fov: 60 },
    { t: 24.2, pos: [2.75, 1.60, 3.35], target: [1.22, 1.10, 2.25], fov: 60 },
    { t: 25.5, pos: [2.65, 1.58, 2.85], target: [1.45, 1.15, 4.45], fov: 60 },
    // ⑥ 退至床尾低位斜拍主卧睡眠模式，完整呈现 2700K 床底地洗与暖光格栅
    { t: 26.6, pos: [2.78, 1.36, 3.22], target: [1.32, 0.88, 2.22], fov: 60 },
    { t: 27.9, pos: [2.95, 1.08, 3.55], target: [1.38, 0.72, 2.20], fov: 60 },
    { t: 29.3, pos: [2.95, 1.08, 3.55], target: [1.38, 0.72, 2.20], fov: 60 },
    { t: 30.5, pos: [2.95, 1.08, 3.55], target: [1.38, 0.72, 2.20], fov: 60 },
  ],
};

function smoothstep01(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const u = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return u * u * (3 - 2 * u);
}

/** 根据任意未硬编码户型动态推导通用 6 幕第一人称动线（兼容未来扩展示例项目） */
function buildGenericTourScript(compiled: CompiledFloorPlan): FirstPersonTourScript {
  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 8);

  const entryDoor = compiled.spec.openings.find((o) => o.type === 'entry_door');
  let entryX = cx;
  let entryZ = mm(compiled.boundsMm.maxY);
  let inNx = 0;
  let inNz = -1;
  if (entryDoor) {
    const w = compiled.spec.walls.find((x) => x.id === entryDoor.wallId);
    if (w) {
      const g = getWallGeometry(w, compiled.standards);
      entryX = mm(w.start[0] + g.tx * entryDoor.offsetAlongWall);
      entryZ = mm(w.start[1] + g.ty * entryDoor.offsetAlongWall);
      const dotR = (cx - entryX) * g.normalRight[0] + (cz - entryZ) * g.normalRight[1];
      inNx = dotR >= 0 ? g.normalRight[0] : g.normalLeft[0];
      inNz = dotR >= 0 ? g.normalRight[1] : g.normalLeft[1];
    }
  }

  const living =
    compiled.roomMetrics.find((r) => r.type === 'living' || r.type === 'living_dining') ??
    compiled.roomMetrics[0];
  const master =
    compiled.roomMetrics.find((r) => r.type === 'master_bedroom' || r.type === 'bedroom') ??
    compiled.roomMetrics[compiled.roomMetrics.length - 1];
  const lx = living ? mm(living.centroidMm[0]) : cx;
  const lz = living ? mm(living.centroidMm[1]) : cz;
  const mx = master ? mm(master.centroidMm[0]) : cx;
  const mz = master ? mm(master.centroidMm[1]) : cz;
  const hallX = (lx + mx) * 0.5;
  const hallZ = (lz + mz) * 0.5;

  return {
    planId: compiled.spec.meta.id,
    durationSec: 30.5,
    acts: STANDARD_TOUR_ACTS,
    doorWindows: entryDoor
      ? [
          {
            openingId: entryDoor.id,
            openStartSec: 4.55,
            openFullSec: 5.55,
            closeStartSec: 7.45,
            closeDoneSec: 8.75,
            maxOpenScale: 1.18,
          },
        ]
      : [],
    keyframes: [
      { t: 0.0, pos: [entryX - inNx * span * 0.72, 7.6, entryZ - inNz * span * 0.72], target: [cx, 1.3, cz], fov: 44 },
      { t: 4.5, pos: [entryX - inNx * 1.45, 1.6, entryZ - inNz * 1.45], target: [entryX + inNx * 1.2, 1.42, entryZ + inNz * 1.2], fov: 60 },
      { t: 5.65, pos: [entryX - inNx * 1.1, 1.6, entryZ - inNz * 1.1], target: [entryX + inNx * 1.6, 1.42, entryZ + inNz * 1.6], fov: 60 },
      { t: 8.0, pos: [entryX + inNx * 1.2, 1.6, entryZ + inNz * 1.2], target: [lx, 1.35, lz], fov: 60 },
      { t: 13.5, pos: [lx, 1.08, lz], target: [lx + inNx * 2.2, 1.25, lz + inNz * 2.2], fov: 58 },
      { t: 16.0, pos: [lx, 1.08, lz], target: [lx + inNx * 2.2, 1.25, lz + inNz * 2.2], fov: 58 },
      { t: 19.5, pos: [hallX, 1.6, hallZ], target: [mx, 1.45, mz], fov: 60 },
      { t: 24.0, pos: [mx, 1.6, mz], target: [mx + 1.2, 1.15, mz + 0.8], fov: 60 },
      { t: 28.0, pos: [mx, 0.98, mz], target: [mx + 1.4, 1.35, mz + 1.0], fov: 60 },
      { t: 30.5, pos: [mx, 0.98, mz], target: [mx + 1.4, 1.35, mz + 1.0], fov: 60 },
    ],
  };
}

/** 返回指定户型的第一人称 6 幕脚本 */
export function resolveFirstPersonTourScript(compiled: CompiledFloorPlan): FirstPersonTourScript {
  if (compiled.spec.meta.id === 'reference_residence_110') return RESIDENCE_110_SCRIPT;
  if (compiled.spec.meta.id === 'villa_garage_180') return VILLA_180_SCRIPT;
  return buildGenericTourScript(compiled);
}

/** 单调保形 Catmull-Rom / 有限差分 Hermite 插值（杜绝转弯过冲撞墙，同时保持电影级丝滑连续） */
function sampleMonotoneHermiteScalar(
  times: readonly number[],
  values: readonly number[],
  t: number,
  segIdx: number,
): number {
  const n = times.length;
  const t0 = times[segIdx];
  const t1 = times[segIdx + 1];
  const dt = Math.max(1e-5, t1 - t0);
  const v0 = values[segIdx];
  const v1 = values[segIdx + 1];
  const slope = (v1 - v0) / dt;

  const tangentAt = (i: number): number => {
    if (i <= 0) return (values[1] - values[0]) / Math.max(1e-5, times[1] - times[0]);
    if (i >= n - 1) return (values[n - 1] - values[n - 2]) / Math.max(1e-5, times[n - 1] - times[n - 2]);
    const sPrev = (values[i] - values[i - 1]) / Math.max(1e-5, times[i] - times[i - 1]);
    const sNext = (values[i + 1] - values[i]) / Math.max(1e-5, times[i + 1] - times[i]);
    if (sPrev * sNext <= 0) return 0;
    return (2 * sPrev * sNext) / (sPrev + sNext);
  };

  let m0 = tangentAt(segIdx);
  let m1 = tangentAt(segIdx + 1);
  // Fritsch-Carlson 单调钳位：严格不产生过冲
  if (Math.abs(slope) < 1e-6) {
    m0 = 0;
    m1 = 0;
  } else {
    const alpha = m0 / slope;
    const beta = m1 / slope;
    const h = Math.hypot(alpha, beta);
    if (h > 3) {
      const scale = 3 / h;
      m0 = scale * alpha * slope;
      m1 = scale * beta * slope;
    }
  }

  const u = clamp((t - t0) / dt, 0, 1);
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * v0 + h10 * dt * m0 + h01 * v1 + h11 * dt * m1;
}

/** 按时间点采样第一人称相机位姿、视场角、当前幕与门扇实时开度 */
export function evaluateFirstPersonTour(
  script: FirstPersonTourScript,
  rawTimeSec: number,
): FirstPersonTourPose {
  const timeSec = clamp(rawTimeSec, 0, script.durationSec);
  const kfs = script.keyframes;
  const times = kfs.map((k) => k.t);

  let segIdx = 0;
  for (let i = 0; i < kfs.length - 1; i++) {
    if (timeSec >= kfs[i].t) segIdx = i;
  }

  const position: [number, number, number] = [
    sampleMonotoneHermiteScalar(times, kfs.map((k) => k.pos[0]), timeSec, segIdx),
    sampleMonotoneHermiteScalar(times, kfs.map((k) => k.pos[1]), timeSec, segIdx),
    sampleMonotoneHermiteScalar(times, kfs.map((k) => k.pos[2]), timeSec, segIdx),
  ];
  const target: [number, number, number] = [
    sampleMonotoneHermiteScalar(times, kfs.map((k) => k.target[0]), timeSec, segIdx),
    sampleMonotoneHermiteScalar(times, kfs.map((k) => k.target[1]), timeSec, segIdx),
    sampleMonotoneHermiteScalar(times, kfs.map((k) => k.target[2]), timeSec, segIdx),
  ];
  const fov = sampleMonotoneHermiteScalar(times, kfs.map((k) => k.fov), timeSec, segIdx);

  let act = script.acts[0];
  for (let i = 0; i < script.acts.length; i++) {
    if (timeSec >= script.acts[i].startSec - 1e-4) act = script.acts[i];
  }

  const doorOverrides = new Map<string, number>();
  for (const dw of script.doorWindows) {
    let frac = 0;
    if (timeSec >= dw.openStartSec && timeSec <= dw.closeDoneSec) {
      if (timeSec < dw.openFullSec) {
        frac = smoothstep01(dw.openStartSec, dw.openFullSec, timeSec);
      } else if (timeSec <= dw.closeStartSec) {
        frac = 1;
      } else {
        frac = 1 - smoothstep01(dw.closeStartSec, dw.closeDoneSec, timeSec);
      }
    }
    doorOverrides.set(dw.openingId, frac * dw.maxOpenScale);
  }

  return {
    timeSec,
    durationSec: script.durationSec,
    actIndex: act.index,
    act,
    position,
    target,
    fov,
    doorOverrides,
  };
}

/** 构建单幕/分拍对应的智能家居联动指令（支持第 2 幕玄关→餐厅→客厅错峰逐屋渐亮） */
export function buildTourActCommands(
  actKey: FirstPersonTourSmartCueKey,
  compiled: CompiledFloorPlan,
  smartState: SmartHomeState,
): EeveeDeviceCommand[] {
  const roomTypeById = new Map<string, RoomType>(compiled.spec.rooms.map((r) => [r.id, r.type]));
  const cmds: EeveeDeviceCommand[] = [];

  const setLightsByPredicate = (
    pred: (roomId: string, rt: RoomType | undefined) => { on: boolean; brightness?: number; kelvin?: number },
  ) => {
    for (const light of smartState.lights) {
      const cfg = pred(light.roomId, roomTypeById.get(light.roomId));
      cmds.push({
        type: 'light',
        id: light.id,
        on: cfg.on,
        ...(cfg.brightness !== undefined ? { brightness: cfg.brightness } : {}),
        ...(cfg.kelvin !== undefined ? { kelvin: cfg.kelvin } : {}),
      });
    }
  };

  const setCurtains = (openPercent: number, roomFilter?: (rt: RoomType | undefined) => boolean) => {
    for (const curtain of smartState.curtains) {
      if (roomFilter && !roomFilter(roomTypeById.get(curtain.roomId))) continue;
      cmds.push({ type: 'curtain', id: curtain.id, openPercent });
    }
  };

  const setTvs = (on: boolean) => {
    for (const tv of smartState.tvs) {
      cmds.push({ type: 'tv', id: tv.id, on });
    }
  };

  const setStrips = (
    fn: (zone: SmartHomeState['lightStrips'][number]['zone']) => { on: boolean; brightness?: number; kelvin?: number },
  ) => {
    for (const strip of smartState.lightStrips) {
      const cfg = fn(strip.zone);
      cmds.push({
        type: 'light_strip',
        id: strip.id,
        on: cfg.on,
        ...(cfg.brightness !== undefined ? { brightness: cfg.brightness } : {}),
        ...(cfg.kelvin !== undefined ? { kelvin: cfg.kelvin } : {}),
      });
    }
  };

  const setEntryLocks = (locked: boolean) => {
    for (const lock of smartState.security.locks) {
      cmds.push({ type: 'security.lock', id: lock.id, locked });
    }
  };

  switch (actKey) {
    case 'approach_entry': {
      // ① 室外远景抵达入户门：全屋离家布防暗态
      cmds.push({ type: 'scene', sceneId: 'away' });
      setTvs(false);
      setCurtains(0);
      setEntryLocks(true);
      cmds.push({ type: 'baseboard', on: false, brightness: 0 });
      return cmds;
    }

    case 'enter_home_entry': {
      // ②-a 推门瞬间（4.95s）：门锁解锁，玄关首先点亮 2850K 归家迎宾暖光
      cmds.push({ type: 'security.arm', armMode: 'disarmed' });
      setEntryLocks(false);
      setLightsByPredicate((_roomId, rt) => {
        if (rt === 'entry') return { on: true, brightness: 88, kelvin: 2850 };
        return { on: false };
      });
      setTvs(false);
      setStrips((zone) =>
        zone === 'cabinet_under' ? { on: true, brightness: 68, kelvin: 2850 } : { on: false },
      );
      cmds.push({ type: 'baseboard', on: true, brightness: 36 });
      return cmds;
    }

    case 'enter_home_dining': {
      // ②-b 步入玄关（6.15s）：餐厅/过道与飞碟吊灯顺次点亮暖金，客厅留待下一步渐亮
      cmds.push({ type: 'security.arm', armMode: 'disarmed' });
      setEntryLocks(false);
      setLightsByPredicate((_roomId, rt) => {
        if (rt === 'entry') return { on: true, brightness: 86, kelvin: 2900 };
        if (rt === 'dining' || rt === 'hallway') return { on: true, brightness: 84, kelvin: 2950 };
        if (rt === 'kitchen') return { on: true, brightness: 26, kelvin: 3000 };
        return { on: false };
      });
      setCurtains(32);
      setTvs(false);
      setStrips((zone) =>
        zone === 'ceiling_cove' || zone === 'cabinet_under'
          ? { on: true, brightness: 74, kelvin: 2900 }
          : { on: false },
      );
      cmds.push({ type: 'baseboard', on: true, brightness: 42 });
      return cmds;
    }

    case 'enter_home': {
      // ②-c 迈向客餐厅（7.35s）：客厅暖光、电视壁灯与落地窗帘全开，完成全屋归家迎宾渐亮
      cmds.push({ type: 'scene', sceneId: 'home' });
      cmds.push({ type: 'security.arm', armMode: 'disarmed' });
      setEntryLocks(false);
      setLightsByPredicate((_roomId, rt) => {
        if (rt === 'entry') return { on: true, brightness: 86, kelvin: 2950 };
        if (rt === 'living' || rt === 'living_dining' || rt === 'dining' || rt === 'hallway') {
          return { on: true, brightness: 84, kelvin: 2950 };
        }
        if (rt === 'kitchen') return { on: true, brightness: 34, kelvin: 3000 };
        return { on: false };
      });
      setCurtains(78);
      setTvs(false);
      setStrips((zone) =>
        zone === 'ceiling_cove' || zone === 'cabinet_under' || zone === 'tv_backdrop'
          ? { on: true, brightness: 78, kelvin: 2900 }
          : { on: false },
      );
      cmds.push({ type: 'baseboard', on: true, brightness: 44 });
      return cmds;
    }

    case 'sofa_cinema': {
      // ③ 落座沙发 · 家庭影院：主灯熄灭、落地窗帘闭拢、电视屏亮起 + 2700K 背墙氛围灯带
      cmds.push({ type: 'scene', sceneId: 'cinema' });
      cmds.push({ type: 'security.arm', armMode: 'home_armed' });
      setLightsByPredicate(() => ({ on: false }));
      setCurtains(0);
      setTvs(true);
      setStrips((zone) => {
        if (zone === 'tv_backdrop') return { on: true, brightness: 96, kelvin: 2700 };
        if (zone === 'ceiling_cove') return { on: true, brightness: 36, kelvin: 2700 };
        if (zone === 'cabinet_under') return { on: true, brightness: 28, kelvin: 2700 };
        return { on: false };
      });
      cmds.push({ type: 'baseboard', on: true, brightness: 48 });
      return cmds;
    }

    case 'corridor_motion': {
      // ④ 走到过道 · 感应亮灯：精准分区点亮过道/餐客通道暖光，客厅保持低照度而非全屋傻亮
      setTvs(false);
      const hasDedicatedHallway = compiled.spec.rooms.some((r) => r.type === 'hallway');
      setLightsByPredicate((_roomId, rt) => {
        if (hasDedicatedHallway) {
          if (rt === 'hallway') return { on: true, brightness: 86, kelvin: 3000 };
          if (rt === 'living' || rt === 'living_dining') return { on: true, brightness: 12, kelvin: 2700 };
          return { on: false };
        }
        // 110㎡ 开放式餐客过道：精准点亮餐厅/过道通道区，开放厨房给柔和基础暖光，客厅保持极低照度
        if (rt === 'dining') return { on: true, brightness: 84, kelvin: 3000 };
        if (rt === 'kitchen') return { on: true, brightness: 28, kelvin: 2950 };
        if (rt === 'entry') return { on: true, brightness: 24, kelvin: 2800 };
        if (rt === 'living' || rt === 'living_dining') return { on: true, brightness: 12, kelvin: 2700 };
        return { on: false };
      });
      setStrips((zone) => {
        if (zone === 'ceiling_cove') return { on: true, brightness: 62, kelvin: 2950 };
        if (zone === 'cabinet_under') return { on: true, brightness: 48, kelvin: 2900 };
        return { on: false };
      });
      cmds.push({ type: 'baseboard', on: true, brightness: 62 });
      return cmds;
    }

    case 'master_welcome': {
      // ⑤ 推门进主卧 · 亮灯：主卧暖光无主灯 + 床头/玻璃衣帽柜灯带亮起
      setTvs(false);
      setLightsByPredicate((_roomId, rt) => {
        if (rt === 'master_bedroom') return { on: true, brightness: 84, kelvin: 2950 };
        if (rt === 'hallway' || rt === 'dining') return { on: true, brightness: 20, kelvin: 2750 };
        return { on: false };
      });
      setCurtains(58, (rt) => rt === 'master_bedroom');
      setStrips((zone) => {
        if (zone === 'bed_headboard') return { on: true, brightness: 86, kelvin: 2800 };
        if (zone === 'cabinet_under') return { on: true, brightness: 88, kelvin: 3000 };
        if (zone === 'ceiling_cove') return { on: true, brightness: 68, kelvin: 2950 };
        return { on: false };
      });
      cmds.push({ type: 'baseboard', on: true, brightness: 36 });
      return cmds;
    }

    case 'bed_sleep': {
      // ⑥ 睡眠模式：主卧与全屋顶灯柔灭、主卧窗帘闭合、清晰保留 2700K 地脚与床底环绕起夜暖光
      cmds.push({ type: 'scene', sceneId: 'night' });
      setTvs(false);
      setLightsByPredicate(() => ({ on: false }));
      setCurtains(0);
      setStrips((zone) => {
        if (zone === 'bed_headboard') return { on: true, brightness: 68, kelvin: 2700 };
        if (zone === 'ceiling_cove') return { on: true, brightness: 18, kelvin: 2700 };
        return { on: false };
      });
      cmds.push({ type: 'baseboard', on: true, brightness: 30 });
      return cmds;
    }
  }
}

export {
  validateTourRouteClearances,
  type TourRouteValidationResult,
} from './firstPersonTourValidation';

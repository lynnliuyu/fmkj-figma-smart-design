import * as THREE from 'three';
import tvBlockbusterWallpaperUrl from '../assets/tv-blockbuster.jpg';
import {
  buildRisingThermalWispsGeometry,
  buildStardustPointsGeometry,
  createMicroStardustShaderMaterial,
  createThermalConvectionShaderMaterial,
} from '../assets/poweredFxShaders';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch, mergeGroupMeshesByMaterial } from '../core/meshMerge';
import {
  facingToRotationY,
  getOpeningDimensions,
  getWallGeometry,
  type WallGeometryInfo,
} from '../core/placementSolver';
import type {
  CompiledFloorPlan,
  OpeningSpec,
  ResolvedItem,
  RoomSpec,
  RoomType,
  StudioTheme,
  Vec2Mm,
  WallSpec,
} from '../core/types';
import { kelvinToHex } from './smartHomeEngine';
import { clipCameraFovPolygonToWalls } from './visibilityGeometry';
import type {
  AcMode,
  DoorWindowSensorState,
  HazardSensorState,
  SecurityCameraState,
  SmartHomeState,
  SmartLightStripZone,
  SmartLockState,
} from './smartHomeTypes';

export interface SolarBeamContext {
  /** Unit vector pointing FROM scene center TOWARD the sun/moon (world Y >= 0 when above horizon) */
  sunDir: THREE.Vector3;
  /** Elevation angle in degrees (-10..85) */
  elevationDeg: number;
  /** Direct sun/moon beam color hex */
  colorHex: number;
  /** Beam visibility intensity (0..1) */
  intensity: number;
  /** Weather attenuation (1 = clear, ~0.35 = cloudy, ~0.12 = rain/snow) */
  weatherFactor: number;
}

export type SmartInteractiveKind =
  | 'curtain'
  | 'camera'
  | 'lock'
  | 'contact'
  | 'hazard'
  | 'light_strip'
  | 'no_main_light'
  | 'ac_unit'
  | 'floor_heating'
  | 'garage_door'
  | 'ev_charger'
  | 'vehicle';

export interface SelectedSmartDevice {
  kind: SmartInteractiveKind;
  entityId: string;
  segmentName?: string;
  itemId?: string;
}

export type RoomShadowQualityTier = 'auto' | 'high' | 'balanced' | 'lite';

export interface RoomShadowBudget {
  tier: 'high' | 'balanced' | 'lite';
  maxShadowLights: number;
  shadowMapSize: number;
}

export interface SmartEffectsControllerOptions {
  qualityTier?: RoomShadowQualityTier;
  /** 官网展厅极致性能模式：禁用 PointLight 立方体阴影遍、核心大房间池化点光源、跳过永久隐藏的旧版底网/贴花 */
  heroMode?: boolean;
}

/**
 * 全屋无主灯光学统一单一常量配置（Issue #397 项 9）：
 * - 全屋防眩筒灯严格垂直向下（tiltRad = 0），统一 18° 半光束角（36° 全角）与 0.72 柔边羽化；
 * - 磁吸轨道射灯严格垂直向下（tiltRad = 0，彻底消除左右歪斜三角），统一 14° 半光束角（28° 全角）与 0.68 柔边羽化。
 */
export const DOWNLIGHT_BEAM_SPEC = {
  tiltRad: 0,
  halfAngleRad: THREE.MathUtils.degToRad(18),
  penumbra: 0.72,
  apertureTopRadiusM: 0.02,
  poolRadiusFactor: 1.22,
} as const;

export const SPOTLIGHT_BEAM_SPEC = {
  tiltRad: 0,
  halfAngleRad: THREE.MathUtils.degToRad(14),
  penumbra: 0.68,
  apertureTopRadiusM: 0.015,
  poolRadiusFactor: 1.26,
} as const;

/**
 * 3D 动效柔化时长单一常量配置（Issue #397 项 4）：
 * - 灯光与模式渐变 ≥ 1.2s（1.35s easeInOutCubic）
 * - 电动窗帘静音开合 ≥ 3.0s（3.2s easeInOutCubic）
 * - 特效淡入淡出 ≥ 1.2s（1.25s 平滑过渡）
 */
export const LIGHT_TRANSITION_DURATION_SEC = 1.35;
export const CURTAIN_TRANSITION_DURATION_SEC = 3.2;
export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

interface ScalarEaseTrack {
  from: number;
  to: number;
  current: number;
  elapsed: number;
  duration: number;
}

function createScalarEaseTrack(initial = 0, duration = LIGHT_TRANSITION_DURATION_SEC): ScalarEaseTrack {
  return {
    from: initial,
    to: initial,
    current: initial,
    elapsed: duration,
    duration,
  };
}

function stepScalarEaseTrack(
  track: ScalarEaseTrack,
  target: number,
  dtSec: number,
  durationSec: number,
  snapImmediate: boolean
): number {
  if (snapImmediate) {
    track.from = target;
    track.to = target;
    track.current = target;
    track.elapsed = durationSec;
    track.duration = durationSec;
    return target;
  }
  if (Math.abs(target - track.to) > 1e-4) {
    track.from = track.current;
    track.to = target;
    track.elapsed = 0;
    track.duration = Math.max(0.05, durationSec);
  }
  if (track.elapsed < track.duration) {
    track.elapsed = Math.min(track.duration, track.elapsed + Math.max(0, dtSec));
    const u = easeInOutCubic(track.elapsed / track.duration);
    track.current = track.from + (track.to - track.from) * u;
  } else {
    track.current = track.to;
  }
  return track.current;
}

/**
 * 解析房间主光源受控阴影池预算：
 * - high：最多 4 盏亮灯主房间同步投射 512² 阴影贴图；
 * - balanced（默认桌面端）：最多 2 盏 × 256²，兼顾单/双房亮灯零跨墙泛光与高帧率；
 * - lite（移动/低核/窄屏）：最多 1 盏 × 256²，防止低端 WebGL GPU 爆显存或掉帧。
 */
export function resolveRoomShadowBudget(
  qualityTier: RoomShadowQualityTier = 'auto'
): RoomShadowBudget {
  const effective: 'high' | 'balanced' | 'lite' = (() => {
    if (qualityTier !== 'auto') return qualityTier;
    if (typeof window === 'undefined') return 'balanced';
    const narrow = window.innerWidth <= 900;
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 8) : 8;
    const touch =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (narrow || touch || cores <= 4) return 'lite';
    return 'balanced';
  })();

  if (effective === 'high') {
    return { tier: 'high', maxShadowLights: 4, shadowMapSize: 512 };
  }
  if (effective === 'lite') {
    return { tier: 'lite', maxShadowLights: 1, shadowMapSize: 256 };
  }
  return { tier: 'balanced', maxShadowLights: 2, shadowMapSize: 256 };
}

export interface SmartEffectsController {
  root: THREE.Group;
  update: (
    state: SmartHomeState,
    dtSec: number,
    elapsedSec: number,
    theme: StudioTheme,
    cutWallIds: Set<string>,
    solar?: SolarBeamContext,
    wifiCoverageVisible?: boolean,
    qualityTier?: RoomShadowQualityTier
  ) => void;
  /** 返回所有可在 3D 视口直接点击交互的智能设备实体（窗帘 / 摄像头 / 智能门锁 / 门窗磁 / 烟感水浸 / 暗藏灯带 / 无主灯具） */
  getInteractivePickables: () => THREE.Object3D[];
  /** 根据类型与实体 ID 查找对应的 3D 硬件分组（用于渲染选中框） */
  getDeviceObject: (
    kind: SmartInteractiveKind,
    entityId: string,
    segmentName?: string
  ) => THREE.Object3D | null;
  dispose: () => void;
}

const ROOM_SUBTITLES: Record<RoomType, string> = {
  living: 'LIVING',
  dining: 'DINING',
  living_dining: 'LIVING & DINING',
  bedroom: 'BEDROOM',
  master_bedroom: 'MASTER',
  study: 'STUDY',
  kitchen: 'KITCHEN',
  bathroom: 'BATHROOM',
  entry: 'ENTRANCE',
  balcony: 'BALCONY',
  hallway: 'HALLWAY',
  garage: 'GARAGE',
  terrace: 'TERRACE',
  porch: 'PORCH',
  laundry: 'LAUNDRY',
  utility: 'UTILITY',
  closet: 'CLOSET',
};

const AC_MODE_COLORS: Record<AcMode, number> = {
  cool: 0x7bc6e8,
  heat: 0xfb923c,
  fan: 0xa7f3d0,
};

function expLerpFactor(speed: number, dtSec: number): number {
  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 1) : 0;
  return 1 - Math.exp(-speed * safeDt);
}

function raySegmentDistance2D(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number | null {
  const sx = bx - ax;
  const sy = by - ay;
  const det = dy * sx - dx * sy;
  if (Math.abs(det) < 1e-6) return null;
  const rx = ax - ox;
  const ry = ay - oy;
  const t = (ry * sx - rx * sy) / det;
  const u = (dx * ry - dy * rx) / det;
  if (t > 0 && u >= -0.02 && u <= 1.02) {
    return t;
  }
  return null;
}

function isWallCutHidden(
  hostWallId: string | undefined,
  bottomMm: number,
  cutWallIds: Set<string>,
  cutHeightMm: number
): boolean {
  return Boolean(hostWallId && cutWallIds.has(hostWallId)) && bottomMm >= cutHeightMm - 40;
}

function isPointInPolygon(x: number, y: number, polygon: Vec2Mm[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findRoomAtProbe(
  px: number,
  py: number,
  normal: Vec2Mm,
  wallThickness: number,
  rooms: RoomSpec[]
): RoomSpec | undefined {
  for (const offset of [wallThickness / 2 + 170, wallThickness / 2 + 85]) {
    const tx = px + normal[0] * offset;
    const ty = py + normal[1] * offset;
    for (const room of rooms) {
      if (isPointInPolygon(tx, ty, room.polygon)) {
        return room;
      }
    }
  }
  return undefined;
}

function resolveWallInteriorSide(
  geo: WallGeometryInfo,
  px: number,
  py: number,
  rooms: RoomSpec[],
  boundsCenter: Vec2Mm
): {
  inwardNormal: Vec2Mm;
  outwardNormal: Vec2Mm;
  interiorRoom: RoomSpec | undefined;
} {
  const rightRoom = findRoomAtProbe(px, py, geo.normalRight, geo.thickness, rooms);
  const leftRoom = findRoomAtProbe(px, py, geo.normalLeft, geo.thickness, rooms);

  if (rightRoom && !leftRoom) {
    return {
      inwardNormal: geo.normalRight,
      outwardNormal: geo.normalLeft,
      interiorRoom: rightRoom,
    };
  }
  if (leftRoom && !rightRoom) {
    return {
      inwardNormal: geo.normalLeft,
      outwardNormal: geo.normalRight,
      interiorRoom: leftRoom,
    };
  }

  // 兜底：朝向户型中心一侧为室内侧
  const vx = boundsCenter[0] - px;
  const vy = boundsCenter[1] - py;
  const dotR = vx * geo.normalRight[0] + vy * geo.normalRight[1];
  const inwardIsRight = dotR >= 0;
  return {
    inwardNormal: inwardIsRight ? geo.normalRight : geo.normalLeft,
    outwardNormal: inwardIsRight ? geo.normalLeft : geo.normalRight,
    interiorRoom: inwardIsRight ? rightRoom : leftRoom,
  };
}

function getRoomCeilingHeightMm(
  room: RoomSpec | undefined,
  compiled: CompiledFloorPlan
): number {
  if (!room) return compiled.standards.architecture.ceilingHeight;
  if (room.ceilingHeight !== undefined) return room.ceilingHeight;
  if (room.isWetArea || room.type === 'kitchen' || room.type === 'bathroom') {
    return compiled.standards.architecture.wetAreaCeilingHeight;
  }
  return compiled.standards.architecture.ceilingHeight;
}

function createCanvas2D(
  width: number,
  height: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function createPlinthPlaqueTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(1024, 192);
  if (!created) return null;
  const { canvas, ctx } = created;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // 两侧建筑角标线
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.lineWidth = 3;
  const padX = 34;
  const padY = 38;
  const bracket = 22;

  ctx.beginPath();
  // 左上 / 左下
  ctx.moveTo(padX + bracket, padY);
  ctx.lineTo(padX, padY);
  ctx.lineTo(padX, canvas.height - padY);
  ctx.lineTo(padX + bracket, canvas.height - padY);
  // 右上 / 右下
  ctx.moveTo(canvas.width - padX - bracket, padY);
  ctx.lineTo(canvas.width - padX, padY);
  ctx.lineTo(canvas.width - padX, canvas.height - padY);
  ctx.lineTo(canvas.width - padX - bracket, canvas.height - padY);
  ctx.stroke();

  // 主标题
  ctx.save();
  ctx.font = '600 32px "JetBrains Mono", "SF Mono", "Consolas", "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(56, 189, 248, 0.45)';
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(224, 242, 254, 0.94)';
  ctx.fillText('HOME PLAN  //  SMART DIGITAL TWIN', canvas.width / 2, canvas.height / 2 - 6);
  ctx.restore();

  // 底部科技细线
  const lineGrad = ctx.createLinearGradient(160, 0, canvas.width - 160, 0);
  lineGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
  lineGrad.addColorStop(0.25, 'rgba(56, 189, 248, 0.5)');
  lineGrad.addColorStop(0.5, 'rgba(125, 211, 252, 0.85)');
  lineGrad.addColorStop(0.75, 'rgba(56, 189, 248, 0.5)');
  lineGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = lineGrad;
  ctx.fillRect(160, canvas.height / 2 + 28, canvas.width - 320, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function drawTrackedCenteredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  trackingPx: number
): void {
  const chars = Array.from(text);
  if (chars.length === 0) return;
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW =
    widths.reduce((sum, w) => sum + w, 0) + trackingPx * Math.max(0, chars.length - 1);
  let cursorX = cx - totalW / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cursorX, cy);
    cursorX += widths[i] + trackingPx;
  }
}

function createRoomDecalTexture(roomName: string, subtitle: string): THREE.CanvasTexture | null {
  const created = createCanvas2D(512, 216);
  if (!created) return null;
  const { canvas, ctx } = created;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // 中文房间名（纯白渐变透明度绘制，便于后续按主题通过 material.color 精准染色）
  const titleSize = clamp(Math.floor(420 / Math.max(2, roomName.length)), 30, 54);
  ctx.font = `600 ${titleSize}px "PingFang SC", "Microsoft YaHei", "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fillText(roomName, canvas.width / 2, 86);

  // 细分隔线
  ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.fillRect(canvas.width / 2 - 54, 128, 108, 2);

  // 英文建筑副标题
  ctx.font = '600 20px "Inter", "SF Pro Display", "Segoe UI", sans-serif';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.66)';
  drawTrackedCenteredText(ctx, subtitle, canvas.width / 2, 160, 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createRadialGlowTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(128, 128);
  if (!created) return null;
  const { canvas, ctx } = created;

  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.94)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.56)');
  grad.addColorStop(0.58, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(0.84, 'rgba(255, 255, 255, 0.04)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBaseboardWashTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(64, 128);
  if (!created) return null;
  const { canvas, ctx } = created;

  // y=0 (UV v=1 -> 墙脚 -Z 边缘) 最亮，向室内 +Z 柔和衰减
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.78)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.05)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createMoonlightTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(128, 128);
  if (!created) return null;
  const { canvas, ctx } = created;

  // 窗边月光向室内逐渐消散
  const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.82)');
  vGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.42)');
  vGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0.12)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 128);

  // 左右羽化遮罩
  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.18, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.82, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createAirflowRibbonTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(128, 32);
  if (!created) return null;
  const { canvas, ctx } = created;

  const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.2, 'rgba(255, 255, 255, 0.92)');
  hGrad.addColorStop(0.65, 'rgba(255, 255, 255, 0.72)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 128, 32);

  ctx.globalCompositeOperation = 'destination-in';
  const vGrad = ctx.createLinearGradient(0, 0, 0, 32);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.15)');
  vGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.15)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTvCinemaTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(512, 288);
  if (!created) return null;
  const { canvas, ctx } = created;

  // 科幻电影大片宽银幕程序化兜底画面（星际行星 + 金橙朝阳 + 雪山湖面倒影 + 2.39:1 电影上下黑边）
  const sky = ctx.createLinearGradient(0, 32, 0, 185);
  sky.addColorStop(0.0, '#04121f');
  sky.addColorStop(0.45, '#0b2f45');
  sky.addColorStop(0.82, '#8a4618');
  sky.addColorStop(1.0, '#ffae42');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 512, 288);

  // 巨大带光环气态行星
  ctx.save();
  ctx.beginPath();
  ctx.arc(218, 96, 62, 0, Math.PI * 2);
  const planetGrad = ctx.createLinearGradient(156, 52, 278, 138);
  planetGrad.addColorStop(0.0, '#f8d2a6');
  planetGrad.addColorStop(0.42, '#c97a46');
  planetGrad.addColorStop(0.76, '#1f2837');
  planetGrad.addColorStop(1.0, '#060c14');
  ctx.fillStyle = planetGrad;
  ctx.fill();
  ctx.restore();

  // 行星光环
  ctx.save();
  ctx.translate(218, 96);
  ctx.rotate(-0.46);
  ctx.strokeStyle = 'rgba(246, 214, 174, 0.55)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.ellipse(0, 0, 128, 22, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 地平线炽金太阳光晕
  const sunGlow = ctx.createRadialGradient(318, 152, 4, 318, 152, 118);
  sunGlow.addColorStop(0.0, 'rgba(255, 250, 224, 1.0)');
  sunGlow.addColorStop(0.22, 'rgba(255, 174, 62, 0.85)');
  sunGlow.addColorStop(0.6, 'rgba(210, 92, 24, 0.25)');
  sunGlow.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 32, 512, 224);

  // 电影变形宽银幕青蓝横向眩光 (Anamorphic Lens Flare)
  const flare = ctx.createLinearGradient(40, 0, 480, 0);
  flare.addColorStop(0.0, 'rgba(56, 189, 248, 0.0)');
  flare.addColorStop(0.32, 'rgba(56, 189, 248, 0.72)');
  flare.addColorStop(0.62, 'rgba(255, 244, 214, 0.95)');
  flare.addColorStop(0.84, 'rgba(56, 189, 248, 0.65)');
  flare.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
  ctx.fillStyle = flare;
  ctx.fillRect(40, 150, 440, 5);

  // 远山剪影
  ctx.fillStyle = '#08121c';
  ctx.beginPath();
  ctx.moveTo(0, 176);
  ctx.lineTo(82, 156);
  ctx.lineTo(138, 140);
  ctx.lineTo(192, 162);
  ctx.lineTo(256, 154);
  ctx.lineTo(318, 160);
  ctx.lineTo(372, 146);
  ctx.lineTo(440, 130);
  ctx.lineTo(512, 148);
  ctx.lineTo(512, 178);
  ctx.lineTo(0, 178);
  ctx.closePath();
  ctx.fill();

  // 暗镜湖面与金色倒影
  const water = ctx.createLinearGradient(0, 176, 0, 256);
  water.addColorStop(0.0, '#102230');
  water.addColorStop(1.0, '#040a11');
  ctx.fillStyle = water;
  ctx.fillRect(0, 176, 512, 82);

  const refl = ctx.createRadialGradient(318, 186, 6, 318, 214, 96);
  refl.addColorStop(0.0, 'rgba(255, 212, 118, 0.82)');
  refl.addColorStop(0.45, 'rgba(218, 114, 34, 0.36)');
  refl.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = refl;
  ctx.fillRect(0, 176, 512, 82);

  // 2.39:1 宽银幕电影黑边
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 32);
  ctx.fillRect(0, 256, 512, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHazardColumnTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(32, 128);
  if (!created) return null;
  const { canvas, ctx } = created;

  // Canvas y=0 对应 CylinderGeometry 顶部 (v=1)，y=128 对应底部 (v=0)
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(0.38, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.96)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSolarPatchTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(256, 256);
  if (!created) return null;
  const { canvas, ctx } = created;

  // y=0 (v=1 靠窗端) 光斑凝实柔和，向室内 y=256 (v=0) 渐隐消散
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  vGrad.addColorStop(0.08, 'rgba(255, 255, 255, 0.92)');
  vGrad.addColorStop(0.36, 'rgba(255, 255, 255, 0.62)');
  vGrad.addColorStop(0.72, 'rgba(255, 255, 255, 0.22)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 256, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.16, 'rgba(255, 255, 255, 0.88)');
  hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.84, 'rgba(255, 255, 255, 0.88)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSolarShaftTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(256, 256);
  if (!created) return null;
  const { canvas, ctx } = created;

  // 窗框顶部 (v=1 -> y=0) 柔和起光，沿 3D 光束向地面 (v=0 -> y=256) 渐变消散
  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.12)');
  vGrad.addColorStop(0.16, 'rgba(255, 255, 255, 0.84)');
  vGrad.addColorStop(0.54, 'rgba(255, 255, 255, 0.36)');
  vGrad.addColorStop(0.88, 'rgba(255, 255, 255, 0.08)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 256, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.18, 'rgba(255, 255, 255, 0.86)');
  hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.82, 'rgba(255, 255, 255, 0.86)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createVerticalWispTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(64, 128);
  if (!created) return null;
  const { canvas, ctx } = created;

  const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  vGrad.addColorStop(0.24, 'rgba(255, 255, 255, 0.72)');
  vGrad.addColorStop(0.62, 'rgba(255, 255, 255, 0.86)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 64, 128);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 64, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.35, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.65, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createShowerMistTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(128, 128);
  if (!created) return null;
  const { canvas, ctx } = created;

  const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.85)');
  vGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.56)');
  vGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0.24)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 128);

  // 细腻水丝纵向微纹理
  ctx.globalCompositeOperation = 'destination-in';
  const maskGrad = ctx.createLinearGradient(0, 0, 128, 0);
  for (let i = 0; i <= 16; i++) {
    const stop = i / 16;
    const alpha = i % 2 === 0 ? 0.52 : 0.96;
    maskGrad.addColorStop(stop, `rgba(255, 255, 255, ${alpha})`);
  }
  ctx.fillStyle = maskGrad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 建筑暗藏线性灯带柔光洗墙/洗地贴图（纵向上强下渐隐 + 横向两端柔化，无生硬矩形边界） */
function createLinearWashTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(256, 128);
  if (!created) return null;
  const { canvas, ctx } = created;

  const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  vGrad.addColorStop(0.18, 'rgba(255, 255, 255, 0.56)');
  vGrad.addColorStop(0.52, 'rgba(255, 255, 255, 0.19)');
  vGrad.addColorStop(0.84, 'rgba(255, 255, 255, 0.04)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 256, 128);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 256, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.09, 'rgba(255, 255, 255, 0.92)');
  hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.91, 'rgba(255, 255, 255, 0.92)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 256, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 防眩筒射灯克制光学圆台渐变贴图（顶口按真实灯口半径柔亮出光 -> 柔边羽化自然衰减，彻底消除生硬纸筒边） */
function createDownlightBeamTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(64, 256);
  if (!created) return null;
  const { canvas, ctx } = created;

  const vGrad = ctx.createLinearGradient(0, 0, 0, 256);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.34)');
  vGrad.addColorStop(0.16, 'rgba(255, 255, 255, 0.24)');
  vGrad.addColorStop(0.46, 'rgba(255, 255, 255, 0.1)');
  vGrad.addColorStop(0.78, 'rgba(255, 255, 255, 0.022)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 埋地水地暖柔和透光盘管高斯断面贴图（支持 Apple 硬件热力剖面流动脉动波纹） */
function createSubFloorPipeTexture(sigma = 0.16, withThermalPulse = false): THREE.CanvasTexture | null {
  const created = createCanvas2D(128, 64);
  if (!created) return null;
  const { canvas, ctx } = created;
  const img = ctx.createImageData(128, 64);
  const data = img.data;

  for (let y = 0; y < 64; y++) {
    const v = (y + 0.5) / 64;
    const dy = (v - 0.5) / sigma;
    const crossAlpha = Math.exp(-dy * dy * 1.15);
    // 软化极边缘归零，避免任何硬边矩形截断
    const edgeFade = smoothstep(0.0, 0.12, v) * smoothstep(0.0, 0.12, 1 - v);
    for (let x = 0; x < 128; x++) {
      const u = (x + 0.5) / 128;
      const axialFactor = withThermalPulse
        ? 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(u * Math.PI * 6))
        : smoothstep(0.0, 0.035, u) * smoothstep(0.0, 0.035, 1 - u);
      const a = clamp(crossAlpha * edgeFade * axialFactor, 0, 1);
      const idx = (y * 128 + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = withThermalPulse ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** 开放 3D 光学细弧两端柔羽化贴图（u=0/1 两端淡出至 0，中段清透锐利，彻底消除管端硬切口） */
function createArcTipFadeTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(128, 16);
  if (!created) return null;
  const { canvas, ctx } = created;
  const grad = ctx.createLinearGradient(0, 0, 128, 0);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(0.16, 'rgba(255, 255, 255, 0.88)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.84, 'rgba(255, 255, 255, 0.88)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 16);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** 安防摄像头光学 FOV 深度渐变贴图（v=0 镜头端清透凝聚 -> v=1 远端渐隐至 0，两侧柔和羽化） */
function createCameraFovGradientTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(128, 128);
  if (!created) return null;
  const { canvas, ctx } = created;
  // Three.js 默认 flipY=true：y=128 为 v=0（镜头近端），y=0 为 v=1（远端归零）
  const vGrad = ctx.createLinearGradient(0, 128, 0, 0);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.96)');
  vGrad.addColorStop(0.24, 'rgba(255, 255, 255, 0.64)');
  vGrad.addColorStop(0.56, 'rgba(255, 255, 255, 0.26)');
  vGrad.addColorStop(0.84, 'rgba(255, 255, 255, 0.07)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 128, 128);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 128, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.42)');
  hGrad.addColorStop(0.12, 'rgba(255, 255, 255, 0.96)');
  hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.88, 'rgba(255, 255, 255, 0.96)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.42)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** 安防巡航极细扫光片贴图（中轴锐利激光核心 + 两侧柔雾羽化 + 远端柔和消隐） */
function createOpticalSweepBeamTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(64, 128);
  if (!created) return null;
  const { canvas, ctx } = created;
  // PlaneGeometry rotateX(-PI/2) 后 v=1 在近端 (z=0)，v=0 在远端 (z=rangeM)
  const vGrad = ctx.createLinearGradient(0, 0, 0, 128);
  vGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  vGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.62)');
  vGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0.22)');
  vGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, 64, 128);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, 64, 0);
  hGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
  hGrad.addColorStop(0.34, 'rgba(255, 255, 255, 0.45)');
  hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
  hGrad.addColorStop(0.66, 'rgba(255, 255, 255, 0.45)');
  hGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** 计算房间质心到多边形最近墙边的内切安全半径（米），严格约束安防雷达波纹不越界溢出屋外 */
function computeRoomInscribedRadiusM(centroidMm: Vec2Mm, polygon: readonly Vec2Mm[]): number {
  if (polygon.length < 3) return 0.72;
  const [cx, cy] = centroidMm;
  let minDistMm = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[(i + 1) % polygon.length];
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    const t = abLenSq > 1e-6 ? clamp(((cx - ax) * abx + (cy - ay) * aby) / abLenSq, 0, 1) : 0;
    const px = ax + abx * t;
    const py = ay + aby * t;
    const d = Math.hypot(cx - px, cy - py);
    if (d < minDistMm) minDistMm = d;
  }
  return clamp(mm(minDistMm) - 0.24, 0.5, 1.32);
}

function buildDynamicQuadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(12);
  const uvs = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  return geo;
}

function setQuadPositions(
  geo: THREE.BufferGeometry,
  p0x: number,
  p0y: number,
  p0z: number,
  p1x: number,
  p1y: number,
  p1z: number,
  p2x: number,
  p2y: number,
  p2z: number,
  p3x: number,
  p3y: number,
  p3z: number
): void {
  const attr = geo.getAttribute('position') as THREE.BufferAttribute;
  attr.setXYZ(0, p0x, p0y, p0z);
  attr.setXYZ(1, p1x, p1y, p1z);
  attr.setXYZ(2, p2x, p2y, p2z);
  attr.setXYZ(3, p3x, p3y, p3z);
  attr.needsUpdate = true;
}

function buildClippedCameraSectorGeometry(
  polygonMm: readonly Vec2Mm[],
  originMm: Vec2Mm,
  rangeMm = 4500
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const boundary = polygonMm.slice(1);
  if (boundary.length < 2) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([], 2));
    return geo;
  }
  const verts: number[] = [];
  const uvs: number[] = [];
  const [ox, oy] = originMm;
  const maxR = Math.max(800, rangeMm);
  const segCount = Math.max(1, boundary.length - 1);
  for (let i = 0; i < boundary.length - 1; i++) {
    const a = boundary[i];
    const b = boundary[i + 1];
    const da = clamp(Math.hypot(a[0] - ox, a[1] - oy) / maxR, 0.08, 1.0);
    const db = clamp(Math.hypot(b[0] - ox, b[1] - oy) / maxR, 0.08, 1.0);
    const ua = i / segCount;
    const ub = (i + 1) / segCount;
    const uMid = (ua + ub) * 0.5;
    verts.push(0, 0, 0, mm(a[0] - ox), 0, mm(a[1] - oy), mm(b[0] - ox), 0, mm(b[1] - oy));
    uvs.push(uMid, 0, ua, da, ub, db);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function buildClippedCameraConeLinesGeometry(
  polygonMm: readonly Vec2Mm[],
  originMm: Vec2Mm,
  podY: number,
  sectorY: number
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const boundary = polygonMm.slice(1);
  if (boundary.length < 2) {
    geo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
    return geo;
  }
  const verts: number[] = [];
  const [ox, oy] = originMm;

  const ribCount = Math.min(5, boundary.length);
  for (let r = 0; r < ribCount; r++) {
    const idx =
      ribCount === 1
        ? 0
        : Math.round((r / (ribCount - 1)) * (boundary.length - 1));
    const pt = boundary[idx];
    const ax = mm(pt[0] - ox);
    const az = mm(pt[1] - oy);
    verts.push(0, podY, 0, ax, sectorY, az);
    if (r === 0 || r === ribCount - 1) {
      verts.push(0, sectorY, 0, ax, sectorY, az);
    }
  }

  for (let i = 0; i < boundary.length - 1; i++) {
    const a = boundary[i];
    const b = boundary[i + 1];
    verts.push(
      mm(a[0] - ox),
      sectorY + 0.001,
      mm(a[1] - oy),
      mm(b[0] - ox),
      sectorY + 0.001,
      mm(b[1] - oy)
    );
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

interface ExteriorSeg2DMm {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/** 2D 射线与建筑外墙线段集最近正向交点距离（mm） */
function computeRayDistToExteriorMm(
  originMm: Vec2Mm,
  dirX: number,
  dirY: number,
  segments: readonly ExteriorSeg2DMm[]
): number {
  let minHit = Infinity;
  const ox = originMm[0];
  const oy = originMm[1];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const sx = seg.bx - seg.ax;
    const sy = seg.by - seg.ay;
    const cross = dirX * sy - dirY * sx;
    if (Math.abs(cross) < 1e-8) continue;
    const qpx = seg.ax - ox;
    const qpy = seg.ay - oy;
    const t = (qpx * sy - qpy * sx) / cross;
    const u = (qpx * dirY - qpy * dirX) / cross;
    if (t > 1 && u >= -1e-4 && u <= 1 + 1e-4 && t < minHit) {
      minHit = t;
    }
  }
  return minHit;
}

/** 计算沿世界 XZ 方向 (worldDirX, worldDirZ) 收束于建筑外轮廓内的最大半径（m） */
function computeExteriorRayLimitM(
  originMm: Vec2Mm,
  worldDirX: number,
  worldDirZ: number,
  maxRadiusM: number,
  segments: readonly ExteriorSeg2DMm[],
  insetMm = 95
): number {
  const len = Math.hypot(worldDirX, worldDirZ);
  if (len < 1e-6) return maxRadiusM;
  const hitMm = computeRayDistToExteriorMm(originMm, worldDirX / len, worldDirZ / len, segments);
  if (!Number.isFinite(hitMm)) return maxRadiusM;
  return Math.max(0.16, Math.min(maxRadiusM, (hitMm - insetMm) / 1000));
}

/**
 * 逐顶点安全钳位：确保经过 CatmullRom 样条与 TubeGeometry 半径外扩后，
 * 任何 Wi-Fi 光弧网格在任意时刻缩放都不越出建筑外墙且不穿透楼板/吊顶。
 */
function clampWifiGeometryToBuilding(
  geo: THREE.BufferGeometry,
  emitterWorldOriginMm: Vec2Mm,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[],
  insetMm = 75,
  scaleYWithRadius = true
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  if (!pos) return geo;
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const minDeltaY = floorYM - emitterWorldYM;
  const maxDeltaY = ceilYM - emitterWorldYM;
  for (let i = 0; i < pos.count; i++) {
    let lx = pos.getX(i);
    let ly = pos.getY(i);
    let lz = pos.getZ(i);
    const dxM = (lx * cosR + lz * sinR) * maxRadiusM;
    const dzM = (-lx * sinR + lz * cosR) * maxRadiusM;
    const horizDistM = Math.hypot(dxM, dzM);
    if (horizDistM > 1e-5) {
      const limitM = computeExteriorRayLimitM(
        emitterWorldOriginMm,
        dxM / horizDistM,
        dzM / horizDistM,
        Infinity,
        segments,
        insetMm
      );
      if (horizDistM > limitM) {
        const shrink = limitM / horizDistM;
        lx *= shrink;
        lz *= shrink;
      }
    }
    if (scaleYWithRadius) {
      const dyM = ly * maxRadiusM;
      if (dyM < minDeltaY) ly = minDeltaY / maxRadiusM;
      else if (dyM > maxDeltaY) ly = maxDeltaY / maxRadiusM;
    } else {
      if (ly < minDeltaY) ly = minDeltaY;
      else if (ly > maxDeltaY) ly = maxDeltaY;
    }
    pos.setXYZ(i, lx, ly, lz);
  }
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

/** 柔和半透明 Wi-Fi 空间覆盖光域贴图（中心柔亮、中段清透柔和、外缘丝滑渐隐至 0，彻底告别蜘蛛网与硬边油漆块） */
function createWifiVeilFieldTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // 横向 u ∈ [0,1] 表示由设备发射点到外边界的归一化径向距离 r / maxRadius
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.18, 'rgba(225, 245, 255, 0.72)');
  grad.addColorStop(0.55, 'rgba(180, 230, 255, 0.42)');
  grad.addColorStop(0.84, 'rgba(140, 215, 255, 0.24)');
  grad.addColorStop(0.94, 'rgba(180, 232, 255, 0.34)');
  grad.addColorStop(1.0, 'rgba(140, 215, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** 按真实建筑外轮廓裁剪的柔和半透明 Wi-Fi 空间覆盖光域面片（0 越界、0 穿地板、零蜘蛛网） */
function buildClippedWifiCoverageFieldGeometry(
  emitterWorldOriginMm: Vec2Mm,
  fieldWorldYM: number,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  halfAngleRad: number | null,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[]
): THREE.BufferGeometry {
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const localY = fieldWorldYM - emitterWorldYM;
  const isFullCircle = halfAngleRad === null;
  const angularSteps = isFullCircle ? 40 : 24;
  const radialRings = 3;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // 中心发射顶点 (index 0)
  positions.push(0, localY, 0);
  uvs.push(0, 0.5);

  const ringCount = angularSteps + 1;
  for (let ri = 1; ri <= radialRings; ri++) {
    const radialFrac = ri / radialRings;
    for (let ai = 0; ai <= angularSteps; ai++) {
      const t = ai / angularSteps;
      let lx: number;
      let lz: number;
      if (isFullCircle) {
        const a = t * Math.PI * 2;
        lx = Math.cos(a);
        lz = Math.sin(a);
      } else {
        const a = THREE.MathUtils.lerp(-halfAngleRad, halfAngleRad, t);
        lx = Math.sin(a);
        lz = Math.cos(a);
      }
      const wx = lx * cosR + lz * sinR;
      const wz = -lx * sinR + lz * cosR;
      const limitM = computeExteriorRayLimitM(
        emitterWorldOriginMm,
        wx,
        wz,
        maxRadiusM,
        segments,
        95
      );
      const rM = limitM * radialFrac;
      positions.push(lx * rM, localY, lz * rM);
      // UV.x 按实际距离/额定最大半径映射，外墙截断处依然保留自然光域衰减，无突兀白边
      uvs.push(Math.min(1, rM / maxRadiusM), t);
    }
  }

  // 内圈扇形三角片（连接中心点 0 到第 1 环）
  for (let ai = 0; ai < angularSteps; ai++) {
    indices.push(0, 1 + ai, 1 + ai + 1);
  }
  // 外围同心环带
  for (let ri = 1; ri < radialRings; ri++) {
    const baseA = 1 + (ri - 1) * ringCount;
    const baseB = 1 + ri * ringCount;
    for (let ai = 0; ai < angularSteps; ai++) {
      const a0 = baseA + ai;
      const a1 = baseA + ai + 1;
      const b0 = baseB + ai;
      const b1 = baseB + ai + 1;
      indices.push(a0, b0, b1);
      indices.push(a0, b1, a1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return clampWifiGeometryToBuilding(
    geo,
    emitterWorldOriginMm,
    emitterWorldYM,
    rotYRad,
    1,
    floorYM,
    ceilYM,
    segments,
    75,
    false
  );
}

/** 沿水平 3D 轮廓点列生成双面柔边扁平光带（2 顶点/步，较 3D 细管压降 75% 三角面且俯视更锐利） */
function buildHorizontalWaveRibbonGeometry(
  points: THREE.Vector3[],
  halfWidth: number,
  closed: boolean
): THREE.BufferGeometry {
  const n = points.length;
  const segCount = closed ? n : Math.max(1, n - 1);
  const vertRows = closed ? n + 1 : n;
  const positions = new Float32Array(vertRows * 2 * 3);
  const uvs = new Float32Array(vertRows * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < vertRows; i++) {
    const idx = closed ? i % n : i;
    const p = points[idx];
    const prev = points[closed ? (idx - 1 + n) % n : Math.max(0, idx - 1)];
    const next = points[closed ? (idx + 1) % n : Math.min(n - 1, idx + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    // 水平法向 (-tz, tx)
    const nx = (-tz / tLen) * halfWidth;
    const nz = (tx / tLen) * halfWidth;
    const vi = i * 2;
    positions[vi * 3] = p.x - nx;
    positions[vi * 3 + 1] = p.y;
    positions[vi * 3 + 2] = p.z - nz;
    positions[(vi + 1) * 3] = p.x + nx;
    positions[(vi + 1) * 3 + 1] = p.y;
    positions[(vi + 1) * 3 + 2] = p.z + nz;

    const u = i / segCount;
    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = 0;
    uvs[(vi + 1) * 2] = u;
    uvs[(vi + 1) * 2 + 1] = 1;

    if (i < vertRows - 1) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 按真实建筑外轮廓逐方位角裁剪的水平闭合 Wi-Fi 柔波环（单位化到 maxRadiusM） */
function buildClippedWifiHorizontalRingGeometry(
  emitterWorldOriginMm: Vec2Mm,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[],
  tubeRadiusM = 0.022
): THREE.BufferGeometry {
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const pts: THREE.Vector3[] = [];
  const steps = 40;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const lx = Math.cos(a);
    const lz = Math.sin(a);
    const wx = lx * cosR + lz * sinR;
    const wz = -lx * sinR + lz * cosR;
    const limitM = computeExteriorRayLimitM(emitterWorldOriginMm, wx, wz, maxRadiusM, segments, 95);
    const u = limitM / maxRadiusM;
    pts.push(new THREE.Vector3(lx * u, 0, lz * u));
  }
  const geo = buildHorizontalWaveRibbonGeometry(pts, (tubeRadiusM * 1.15) / maxRadiusM, true);
  return clampWifiGeometryToBuilding(
    geo,
    emitterWorldOriginMm,
    emitterWorldYM,
    rotYRad,
    maxRadiusM,
    floorYM,
    ceilYM,
    segments,
    75,
    false
  );
}

/** 86 墙面面板 AP 按建筑外轮廓 + 楼板/吊顶真实裁剪的 3D 前向 (+Z) 水平扇形柔波（单位化到 maxRadiusM） */
function buildClippedForwardFanArcGeometry(
  axis: 'horizontal' | 'vertical',
  halfAngleRad: number,
  emitterWorldOriginMm: Vec2Mm,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[],
  tubeRadiusM = 0.019
): THREE.BufferGeometry {
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const minDeltaY = floorYM - emitterWorldYM;
  const maxDeltaY = ceilYM - emitterWorldYM;
  const pts: THREE.Vector3[] = [];
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = THREE.MathUtils.lerp(-halfAngleRad, halfAngleRad, t);
    const lx = axis === 'horizontal' ? Math.sin(a) : 0;
    const ly = axis === 'vertical' ? Math.sin(a) : 0;
    const lz = Math.cos(a);
    const wx = lx * cosR + lz * sinR;
    const wz = -lx * sinR + lz * cosR;
    const horizLen = Math.hypot(wx, wz);
    let rLimit = maxRadiusM;
    if (horizLen > 1e-5) {
      const extLimitM = computeExteriorRayLimitM(
        emitterWorldOriginMm,
        wx / horizLen,
        wz / horizLen,
        Infinity,
        segments,
        95
      );
      rLimit = Math.min(rLimit, extLimitM / horizLen);
    }
    if (ly < -1e-5) {
      rLimit = Math.min(rLimit, minDeltaY / ly);
    } else if (ly > 1e-5) {
      rLimit = Math.min(rLimit, maxDeltaY / ly);
    }
    const u = Math.max(0.05, rLimit) / maxRadiusM;
    pts.push(new THREE.Vector3(lx * u, ly * u, lz * u));
  }
  const geo = buildHorizontalWaveRibbonGeometry(pts, (tubeRadiusM * 1.15) / maxRadiusM, false);
  return clampWifiGeometryToBuilding(
    geo,
    emitterWorldOriginMm,
    emitterWorldYM,
    rotYRad,
    maxRadiusM,
    floorYM,
    ceilYM,
    segments,
    75,
    true
  );
}

function buildChevronGeometry(): THREE.ShapeGeometry {
  // Shape 平面 (sx, sy) 经 rotateX(-PI/2) 后映射为 (sx, 0, -sy)，因此 sy < 0 指向 +Z（室内）
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.1);
  shape.lineTo(-0.24, 0.065);
  shape.lineTo(-0.24, 0.125);
  shape.lineTo(0, -0.04);
  shape.lineTo(0.24, 0.125);
  shape.lineTo(0.24, 0.065);
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildPleatedDrapeGeometry(
  xStart: number,
  xEnd: number,
  curtainHeightM: number
): THREE.BufferGeometry {
  // 单面双渲染光滑百褶垂帘带（40 面/翼替代 292 面挤压实体，零视觉损耗且法线更柔顺）
  const steps = 20;
  const waveAmp = 0.022;
  const h = Math.max(0.1, curtainHeightM);
  const positions = new Float32Array((steps + 1) * 2 * 3);
  const uvs = new Float32Array((steps + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = xStart + (xEnd - xStart) * u;
    const z = Math.sin(u * Math.PI * 9) * waveAmp;
    const vi = i * 2;
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = 0;
    positions[vi * 3 + 2] = z;
    positions[(vi + 1) * 3] = x;
    positions[(vi + 1) * 3 + 1] = h;
    positions[(vi + 1) * 3 + 2] = z;

    uvs[vi * 2] = u;
    uvs[vi * 2 + 1] = 0;
    uvs[(vi + 1) * 2] = u;
    uvs[(vi + 1) * 2 + 1] = 1;

    if (i < steps) {
      const a = vi;
      const b = vi + 1;
      const c = vi + 2;
      const d = vi + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedAirflowGeometry(
  lengthM = 0.96,
  widthM = 0.056,
  dropM = 0.54
): THREE.BufferGeometry {
  const segments = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const z = lengthM * t;
    const y = -dropM * Math.pow(t, 1.35);
    const halfW = widthM * 0.5 * (0.78 + 0.38 * Math.sin(t * Math.PI));

    positions.push(-halfW, y, z, halfW, y, z);
    uvs.push(t, 0, t, 1);
  }

  for (let i = 0; i < segments; i++) {
    const a = 2 * i;
    const b = 2 * i + 1;
    const c = 2 * (i + 1);
    const d = 2 * (i + 1) + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 按房间真实多边形裁剪地面柔光光池（局部坐标系以 centroidMm 为原点、经 rotation.x=-PI/2 映射至世界 XZ 平面），
 * 防止 AdditiveBlending 光池越过隔墙溢散到相邻未开灯的暗房地面。
 */
function buildRoomClippedFloorPoolGeometry(
  polygon: Vec2Mm[] | undefined,
  centroidMm: Vec2Mm,
  poolRadiusM: number
): THREE.BufferGeometry {
  if (!polygon || polygon.length < 3) {
    return new THREE.PlaneGeometry(poolRadiusM * 2, poolRadiusM * 2);
  }
  const shape = new THREE.Shape();
  polygon.forEach(([px, py], idx) => {
    const lx = mm(px - centroidMm[0]);
    const ly = -mm(py - centroidMm[1]);
    if (idx === 0) shape.moveTo(lx, ly);
    else shape.lineTo(lx, ly);
  });
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape);
  const pos = geo.getAttribute('position');
  const uvs = new Float32Array(pos.count * 2);
  const invSpan = 1 / Math.max(0.2, poolRadiusM * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = 0.5 + pos.getX(i) * invSpan;
    uvs[i * 2 + 1] = 0.5 + pos.getY(i) * invSpan;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

interface RoomLightRig {
  roomId: string;
  areaSqm: number;
  pointLight: THREE.PointLight | null;
  floorPoolMesh: THREE.Mesh | null;
  floorPoolMat: THREE.MeshBasicMaterial | null;
  ceilingHaloMesh: THREE.Mesh | null;
  ceilingHaloMat: THREE.MeshBasicMaterial | null;
  targetFactor: number;
  levelTrack: ScalarEaseTrack;
  currentIntensity: number;
  currentPoolOpacity: number;
  currentHaloOpacity: number;
  currentColor: THREE.Color;
}

interface CurtainRig {
  openingId: string;
  wallId: string;
  roomType: string;
  rootGroup: THREE.Group;
  rodGroup: THREE.Group;
  wingsGroup: THREE.Group;
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
  drapeMat: THREE.MeshStandardMaterial;
  moonlightMesh: THREE.Mesh | null;
  moonlightMat: THREE.MeshBasicMaterial | null;
  bottomYmm: number;
  fullHeightMm: number;
  openTrack: ScalarEaseTrack;
  currentOpenPercent: number;
  currentMoonOpacity: number;
}

interface AcRibbonSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  dirX: number;
  dirZ: number;
  phaseOffset: number;
}

interface AcRig {
  itemId?: string;
  roomId: string;
  hostWallId?: string;
  group: THREE.Group;
  airflowGroup?: THREE.Group;
  ledMat: THREE.MeshBasicMaterial;
  ribbons: AcRibbonSlot[];
  currentPower: number;
  currentColor: THREE.Color;
}

interface TvRig {
  itemId: string;
  hostWallId?: string;
  bottomMm: number;
  group: THREE.Group;
  screenMat: THREE.MeshBasicMaterial;
  cinemaLight: THREE.PointLight;
  floorBounceMesh: THREE.Mesh | null;
  floorBounceMat: THREE.MeshBasicMaterial | null;
  currentPower: number;
}

interface BaseboardSegment {
  wallId: string;
  stripTopMm: number;
  stripMesh: THREE.Mesh;
  washMesh: THREE.Mesh | null;
}

interface RoomDecalRig {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
}

interface EntryChevronItem {
  material: THREE.MeshBasicMaterial;
}

interface SecurityCameraRig {
  id: string;
  itemId?: string;
  group: THREE.Group;
  panGroup: THREE.Group;
  podMat: THREE.MeshBasicMaterial;
  podRingMesh: THREE.Mesh;
  sectorMesh: THREE.Mesh;
  sectorMat: THREE.MeshBasicMaterial;
  coneLines: THREE.LineSegments;
  coneLineMat: THREE.LineBasicMaterial;
  sweepPivot: THREE.Group;
  sweepBeamMesh: THREE.Mesh;
  sweepMat: THREE.MeshBasicMaterial;
  groundArcMesh: THREE.Mesh;
  groundArcMat: THREE.MeshBasicMaterial;
  clippedRadiiM: number[];
  sweepBaseRangeM: number;
  fovDeg: number;
  rangeMm: number;
  sectorY: number;
  podY: number;
  lastClippedYawKey: string;
  currentPower: number;
  currentColor: THREE.Color;
}

interface WifiWaveArcSlot {
  node: THREE.Object3D;
  materials: THREE.MeshBasicMaterial[];
  phaseOffset: number;
  minRadiusM: number;
  maxRadiusM: number;
  capDropM?: number;
  baseTiltX?: number;
  baseTiltZ?: number;
}

interface WifiCoverageRig {
  group: THREE.Group;
  deviceKind: 'wifi_ac_router' | 'wifi_ceiling_ap' | 'wifi_ap_panel';
  waveArcs: WifiWaveArcSlot[];
  fieldMat: THREE.MeshBasicMaterial | null;
  hardwareLedMat: THREE.MeshBasicMaterial;
  hardwareHaloMat: THREE.MeshBasicMaterial | null;
}

interface SecurityLockRig {
  id: string;
  wallId: string;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  outerWaveMesh: THREE.Mesh;
  outerWaveMat: THREE.MeshBasicMaterial;
  dotMat: THREE.MeshBasicMaterial;
  baseX: number;
  baseZ: number;
  floorY: number;
  currentColor: THREE.Color;
}

interface SecurityContactRig {
  id: string;
  wallId: string;
  group: THREE.Group;
  barMat: THREE.MeshBasicMaterial;
  perimeterGroup: THREE.Group;
  perimeterMat: THREE.MeshBasicMaterial;
  warnRingMesh: THREE.Mesh;
  warnRingMat: THREE.MeshBasicMaterial;
  baseX: number;
  baseZ: number;
  fullY: number;
  currentColor: THREE.Color;
}

interface SecurityRadarRig {
  group: THREE.Group;
  maxRadiusM: number;
  rings: Array<{
    mesh: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
    phaseOffset: number;
  }>;
}

interface SecurityHazardRig {
  id: string;
  roomId: string;
  kind: 'smoke' | 'water_leak';
  group: THREE.Group;
  dotMesh: THREE.Mesh;
  dotMat: THREE.MeshBasicMaterial;
  columnMesh: THREE.Mesh;
  columnMat: THREE.MeshBasicMaterial;
  alarmRings: Array<{
    mesh: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
    phaseOffset: number;
  }>;
  alarmLight: THREE.PointLight;
  floorY: number;
  currentTriggerLevel: number;
}

interface FridgeSpecialRig {
  kind: 'fridge_double';
  group: THREE.Group;
  seamMat: THREE.MeshBasicMaterial;
  freshBarMat: THREE.MeshBasicMaterial;
  floorGlowMesh: THREE.Mesh | null;
  floorGlowMat: THREE.MeshBasicMaterial | null;
}

interface WasherSpecialRig {
  kind: 'washer_dryer';
  itemId: string;
  group: THREE.Group;
  haloMat: THREE.MeshBasicMaterial;
  arcMesh: THREE.Mesh;
  arcMat: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

interface RangeHoodWispSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  baseX: number;
  phaseOffset: number;
}

interface RangeHoodSpecialRig {
  kind: 'range_hood';
  itemId: string;
  group: THREE.Group;
  hostWallId?: string;
  bottomMm: number;
  ledMat: THREE.MeshBasicMaterial;
  frontLipMat: THREE.MeshBasicMaterial;
  cooktopGlowMesh: THREE.Mesh | null;
  cooktopGlowMat: THREE.MeshBasicMaterial | null;
  wisps: RangeHoodWispSlot[];
  travelH: number;
}

interface AirPurifierStreamSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  angleOffset: number;
  phaseOffset: number;
}

interface AirPurifierSpecialRig {
  kind: 'air_purifier';
  itemId: string;
  group: THREE.Group;
  aqiRingMat: THREE.MeshBasicMaterial;
  oledDotMat: THREE.MeshBasicMaterial;
  topGlowMat: THREE.MeshBasicMaterial | null;
  streams: AirPurifierStreamSlot[];
  topY: number;
  radiusM: number;
  phaseOffset: number;
}

interface ToiletSpecialRig {
  kind: 'toilet_standard';
  group: THREE.Group;
  roomId: string;
  floorHaloMesh: THREE.Mesh | null;
  floorHaloMat: THREE.MeshBasicMaterial | null;
  seatDotMat: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

interface ShowerShimmerRingSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

interface ShowerSpecialRig {
  kind: 'shower_set';
  group: THREE.Group;
  hostWallId?: string;
  bottomMm: number;
  mistConeMat: THREE.MeshBasicMaterial;
  shimmerRings: ShowerShimmerRingSlot[];
  discBottomY: number;
  fallHeight: number;
  valveRingMat: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

interface PanelBoxSpecialRig {
  kind: 'panel_box';
  group: THREE.Group;
  hostWallId?: string;
  bottomMm: number;
  ledMats: THREE.MeshBasicMaterial[];
  rippleMesh: THREE.Mesh;
  rippleMat: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

interface SwitchSpecialRig {
  kind: 'switch';
  group: THREE.Group;
  roomId: string;
  hostWallId?: string;
  bottomMm: number;
  ledMat: THREE.MeshBasicMaterial;
  currentOnLevel: number;
  currentColor: THREE.Color;
}

interface SmartScreenSpecialRig {
  kind: 'smart_screen';
  group: THREE.Group;
  roomId: string;
  hostWallId?: string;
  bottomMm: number;
  screenMat: THREE.MeshBasicMaterial;
  accentMat: THREE.MeshBasicMaterial;
  phaseOffset: number;
}

type DeviceSpecialRig =
  | FridgeSpecialRig
  | WasherSpecialRig
  | RangeHoodSpecialRig
  | AirPurifierSpecialRig
  | ToiletSpecialRig
  | ShowerSpecialRig
  | PanelBoxSpecialRig
  | SwitchSpecialRig
  | SmartScreenSpecialRig;

interface SolarBeamRig {
  openingId: string;
  wallId: string;
  wxMm: number;
  wyMm: number;
  inwardNormal: Vec2Mm;
  wallHalfThickMm: number;
  sillHeightMm: number;
  floorY: number;
  winWidthM: number;
  sillAboveFloorM: number;
  windowTopAboveFloorM: number;
  rootGroup: THREE.Group;
  floorPatchMesh: THREE.Mesh;
  floorPatchGeo: THREE.BufferGeometry;
  floorPatchMat: THREE.MeshBasicMaterial;
  shaftMesh: THREE.Mesh;
  shaftGeo: THREE.BufferGeometry;
  shaftMat: THREE.MeshBasicMaterial;
  currentStrength: number;
  currentColor: THREE.Color;
  hasSolarState: boolean;
}

interface ArchLightStripSegment {
  group: THREE.Group;
  wallId?: string;
  elevMm: number;
  noMainOnly?: boolean;
  /** 若该房间在中央空调模式下显示嵌入式风口，则自动隐藏此灯槽重叠区段（切回挂机模式后自动补齐） */
  hideWhenCentralAcRoomId?: string;
}

interface ArchLightStripAccentLight {
  light: THREE.PointLight;
  baseIntensity: number;
  segGroup: THREE.Group;
}

interface ArchLightStripRig {
  id: string;
  zone: SmartLightStripZone;
  group: THREE.Group;
  diffuserMat: THREE.MeshStandardMaterial;
  bloomMat: THREE.MeshBasicMaterial | null;
  washMat: THREE.MeshBasicMaterial | null;
  segments: ArchLightStripSegment[];
  accentLights: ArchLightStripAccentLight[];
  levelTrack: ScalarEaseTrack;
  currentLevel: number;
  currentColor: THREE.Color;
}

interface NoMainRoomRig {
  roomId: string;
  group: THREE.Group;
  lensMat: THREE.MeshStandardMaterial;
  slotMat: THREE.MeshStandardMaterial;
  beamMat: THREE.MeshBasicMaterial | null;
  spotPoolMat: THREE.MeshBasicMaterial | null;
  beamMeshes: THREE.Mesh[];
  poolMeshes: THREE.Mesh[];
  levelTrack: ScalarEaseTrack;
  currentLevel: number;
  currentColor: THREE.Color;
}

interface FloorHeatingWispSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  phaseOffset: number;
}

interface FloorHeatingZoneRig {
  zoneId: string;
  roomId: string;
  /** 可交互点击根组（包含埋地盘管热区 + 墙面 86 型智能温控器） */
  group: THREE.Group;
  coilGroup: THREE.Group;
  coilHitMesh: THREE.Mesh;
  coreRibbonMat: THREE.MeshBasicMaterial;
  haloRibbonMat: THREE.MeshBasicMaterial;
  heatWashMesh: THREE.Mesh;
  heatWashMat: THREE.MeshBasicMaterial;
  wisps: FloorHeatingWispSlot[];
  thermalWispsMesh: THREE.Mesh | null;
  thermalWispsMat: THREE.ShaderMaterial | null;
  thermalDustPoints: THREE.Points | null;
  thermalDustMat: THREE.ShaderMaterial | null;
  thermostatGroup: THREE.Group | null;
  thermostatWallId?: string;
  thermostatElevMm: number;
  thermostatRingMat: THREE.MeshBasicMaterial | null;
  currentHeatLevel: number;
  currentXrayLevel: number;
  currentColor: THREE.Color;
}

/**
 * 解析圆弧蛇形水地暖盘管中心线（2D mm 坐标）：
 * - 每个 180° 折弯均为 16 步精确数学半圆弧（C¹ 切线连续）
 * - 遇 L 型台阶缺口采用 8 步精确 90° 圆角过渡
 * - 彻底告别低多边形折角与棱角锯齿感，严格内缩于房间多边形内部
 */
function buildFloorHeatingSerpentineArcs2D(
  polygon: Vec2Mm[],
  spacingMm = 280,
  insetMm = 270
): Vec2Mm[] {
  if (polygon.length < 3) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [px, py] of polygon) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (spanX < insetMm * 2 + 300 || spanY < insetMm * 2 + 300) return [];

  const swapAxes = spanY > spanX * 1.12;
  const polyWork: Vec2Mm[] = swapAxes ? polygon.map(([x, y]) => [y, x]) : polygon;

  const wMinY = swapAxes ? minX : minY;
  const wMaxY = swapAxes ? maxX : maxY;

  interface ScanRow {
    y: number;
    x0: number;
    x1: number;
  }
  const rows: ScanRow[] = [];
  for (let y = wMinY + insetMm; y <= wMaxY - insetMm + 1; y += spacingMm) {
    const xs: number[] = [];
    for (let i = 0, j = polyWork.length - 1; i < polyWork.length; j = i++) {
      const [xi, yi] = polyWork[i];
      const [xj, yj] = polyWork[j];
      if ((yi > y) !== (yj > y)) {
        const ix = xj + ((y - yj) * (xi - xj)) / (yi - yj);
        xs.push(ix);
      }
    }
    xs.sort((a, b) => a - b);
    let bestSpan: [number, number] | null = null;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const s0 = xs[k] + insetMm;
      const s1 = xs[k + 1] - insetMm;
      if (s1 - s0 >= 380) {
        if (!bestSpan || s1 - s0 > bestSpan[1] - bestSpan[0]) {
          bestSpan = [s0, s1];
        }
      }
    }
    if (bestSpan) {
      rows.push({ y, x0: bestSpan[0], x1: bestSpan[1] });
    }
  }

  if (rows.length < 2) return [];

  const pts2d: Vec2Mm[] = [];
  const pushWorkPt = (u: number, v: number) => {
    const wx = swapAxes ? v : u;
    const wy = swapAxes ? u : v;
    const prev = pts2d[pts2d.length - 1];
    if (prev && Math.hypot(prev[0] - wx, prev[1] - wy) < 12) return;
    pts2d.push([wx, wy]);
  };

  const pushArc = (
    cx: number,
    cy: number,
    radius: number,
    aStart: number,
    aEnd: number,
    steps: number
  ) => {
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const a = aStart + (aEnd - aStart) * t;
      pushWorkPt(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    }
  };

  const pushStraight = (u0: number, v0: number, u1: number, v1: number) => {
    const dist = Math.hypot(u1 - u0, v1 - v0);
    const segs = Math.max(1, Math.ceil(dist / 260));
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      pushWorkPt(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t);
    }
  };

  let curStartX = rows[0].x0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const goingRight = i % 2 === 0;
    const dir = goingRight ? 1 : -1;
    const rowEndX = goingRight ? row.x1 : row.x0;

    if (i + 1 >= rows.length) {
      pushStraight(curStartX, row.y, rowEndX, row.y);
      break;
    }

    const next = rows[i + 1];
    const nextSideX = goingRight ? next.x1 : next.x0;
    const dy = next.y - row.y;
    const midY = (row.y + next.y) * 0.5;
    const halfDy = dy * 0.5;

    if (Math.abs(rowEndX - nextSideX) <= 55) {
      // 标准平滑 180° 半圆 U 形弯头（16 段精确圆弧，丝滑无折角）
      const turnOuterX = goingRight ? Math.min(rowEndX, nextSideX) : Math.max(rowEndX, nextSideX);
      const R = Math.min(halfDy, Math.abs(turnOuterX - curStartX) * 0.42);
      const arcCx = turnOuterX - dir * R;
      pushStraight(curStartX, row.y, arcCx, row.y);
      if (goingRight) {
        pushArc(arcCx, midY, R, -Math.PI / 2, Math.PI / 2, 16);
      } else {
        pushArc(arcCx, midY, R, -Math.PI / 2, -Math.PI * 1.5, 16);
      }
      curStartX = arcCx;
    } else {
      // L 型错位转折：采用两个对称 8 段精确 90° 圆角过渡，严格贴合异形室内边界
      const safeX = goingRight ? Math.min(rowEndX, nextSideX) : Math.max(rowEndX, nextSideX);
      const nextOppositeX = goingRight ? next.x0 : next.x1;
      const r = Math.min(halfDy * 0.88, 110);
      const cx1 = safeX - dir * r;
      pushStraight(curStartX, row.y, cx1, row.y);

      if (goingRight) {
        pushArc(cx1, row.y + r, r, -Math.PI / 2, 0, 8);
      } else {
        pushArc(cx1, row.y + r, r, -Math.PI / 2, -Math.PI, 8);
      }

      // 下拐角根据下一段流向平滑衔接
      const nextGoingDir = nextOppositeX >= safeX ? 1 : -1;
      const cx2 = safeX + nextGoingDir * r;
      if (nextGoingDir < 0) {
        pushArc(cx2, next.y - r, r, 0, Math.PI / 2, 8);
      } else {
        pushArc(cx2, next.y - r, r, Math.PI, Math.PI / 2, 8);
      }
      curStartX = cx2;
    }
  }

  return pts2d;
}

/**
 * 基于解析平滑 2D 中心线构建贴地柔光盘管网格（自带供水暖橘 -> 回水暖金渐变顶点色），
 * 搭配高斯断面羽化贴图，呈现出真正的「埋藏在地板下方柔和透热」质感。
 */
function buildSubFloorThermalRibbonGeometry(
  ptsMm: Vec2Mm[],
  widthM: number,
  yM: number
): THREE.BufferGeometry {
  const n = ptsMm.length;
  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const colors = new Float32Array(n * 2 * 3);
  const indices: number[] = [];

  const cumDist = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    cumDist[i] =
      cumDist[i - 1] + Math.hypot(ptsMm[i][0] - ptsMm[i - 1][0], ptsMm[i][1] - ptsMm[i - 1][1]);
  }
  const totalDist = Math.max(1, cumDist[n - 1]);
  const halfW = widthM * 0.5;

  // 供水端暖珊瑚橘 -> 中段温润琥珀 -> 回水端柔光金（Apple 硬件热力剖面高级感）
  const cSupply = new THREE.Color(0xff6b35);
  const cMid = new THREE.Color(0xff9b48);
  const cReturn = new THREE.Color(0xffcf75);
  const cTmp = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const px = mm(ptsMm[i][0]);
    const pz = mm(ptsMm[i][1]);

    let tx = 1;
    let tz = 0;
    if (i === 0) {
      tx = ptsMm[1][0] - ptsMm[0][0];
      tz = ptsMm[1][1] - ptsMm[0][1];
    } else if (i === n - 1) {
      tx = ptsMm[n - 1][0] - ptsMm[n - 2][0];
      tz = ptsMm[n - 1][1] - ptsMm[n - 2][1];
    } else {
      const ax = ptsMm[i][0] - ptsMm[i - 1][0];
      const az = ptsMm[i][1] - ptsMm[i - 1][1];
      const al = Math.hypot(ax, az) || 1;
      const bx = ptsMm[i + 1][0] - ptsMm[i][0];
      const bz = ptsMm[i + 1][1] - ptsMm[i][1];
      const bl = Math.hypot(bx, bz) || 1;
      tx = ax / al + bx / bl;
      tz = az / al + bz / bl;
    }
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;

    const nx = -tz;
    const nz = tx;

    const u = cumDist[i] / totalDist;
    if (u <= 0.5) {
      cTmp.copy(cSupply).lerp(cMid, u * 2);
    } else {
      cTmp.copy(cMid).lerp(cReturn, (u - 0.5) * 2);
    }

    const v0 = i * 2;
    const v1 = v0 + 1;

    positions[v0 * 3] = px - nx * halfW;
    positions[v0 * 3 + 1] = yM;
    positions[v0 * 3 + 2] = pz - nz * halfW;

    positions[v1 * 3] = px + nx * halfW;
    positions[v1 * 3 + 1] = yM;
    positions[v1 * 3 + 2] = pz + nz * halfW;

    uvs[v0 * 2] = u;
    uvs[v0 * 2 + 1] = 0;
    uvs[v1 * 2] = u;
    uvs[v1 * 2 + 1] = 1;

    colors[v0 * 3] = cTmp.r;
    colors[v0 * 3 + 1] = cTmp.g;
    colors[v0 * 3 + 2] = cTmp.b;
    colors[v1 * 3] = cTmp.r;
    colors[v1 * 3 + 1] = cTmp.g;
    colors[v1 * 3 + 2] = cTmp.b;

    if (i + 1 < n) {
      const next0 = (i + 1) * 2;
      const next1 = next0 + 1;
      indices.push(v0, next0, v1, v1, next0, next1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

export function createSmartEffectsController(
  compiled: CompiledFloorPlan,
  options?: SmartEffectsControllerOptions
): SmartEffectsController {
  const root = new THREE.Group();
  root.name = 'smart_effects_root';
  const heroMode = Boolean(options?.heroMode);
  let activeShadowBudget = heroMode
    ? { tier: 'lite' as const, maxShadowLights: 0, shadowMapSize: 256 }
    : resolveRoomShadowBudget(options?.qualityTier ?? 'auto');

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    trackedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture | null>(t: T): T => {
    if (t) trackedTexs.push(t);
    return t;
  };
  const untrackAndDisposeGeo = (g: THREE.BufferGeometry): void => {
    const idx = trackedGeos.indexOf(g);
    if (idx !== -1) trackedGeos.splice(idx, 1);
    g.dispose();
  };

  const standards = compiled.standards;
  const bounds = compiled.boundsMm;
  const boundsCenter: Vec2Mm = [bounds.centerX, bounds.centerY];

  const wallMap = new Map<string, WallSpec>();
  const wallGeoMap = new Map<string, WallGeometryInfo>();
  for (const wall of compiled.spec.walls) {
    wallMap.set(wall.id, wall);
    wallGeoMap.set(wall.id, getWallGeometry(wall, standards));
  }

  const roomMap = new Map<string, RoomSpec>();
  for (const room of compiled.spec.rooms) {
    roomMap.set(room.id, room);
  }

  const roomMetricMap = new Map<string, (typeof compiled.roomMetrics)[number]>();
  for (const rm of compiled.roomMetrics) {
    roomMetricMap.set(rm.id, rm);
  }

  const openingMap = new Map<string, OpeningSpec>();
  const openingsByWall = new Map<string, OpeningSpec[]>();
  for (const opening of compiled.spec.openings) {
    openingMap.set(opening.id, opening);
    const list = openingsByWall.get(opening.wallId) ?? [];
    list.push(opening);
    openingsByWall.set(opening.wallId, list);
  }

  // 共享程序化贴图（Node/SSR 环境下安全返回 null；heroMode 跳过永久隐藏的旧版踢脚线洗地贴图）
  const radialGlowTex = trackTex(createRadialGlowTexture());
  const baseboardWashTex = heroMode ? null : trackTex(createBaseboardWashTexture());
  const moonlightTex = trackTex(createMoonlightTexture());
  const airflowTex = trackTex(createAirflowRibbonTexture());
  let isDisposed = false;
  const tvCinemaTex = trackTex(createTvCinemaTexture());
  let tvBlockbusterImg: HTMLImageElement | null = null;
  const hazardColumnTex = trackTex(createHazardColumnTexture());
  const solarPatchTex = trackTex(createSolarPatchTexture());
  const solarShaftTex = trackTex(createSolarShaftTexture());
  const verticalWispTex = trackTex(createVerticalWispTexture());
  const showerMistTex = trackTex(createShowerMistTexture());
  const linearWashTex = trackTex(createLinearWashTexture());
  const downlightBeamTex = trackTex(createDownlightBeamTexture());
  const floorPipeCoreTex = trackTex(createSubFloorPipeTexture(0.18, true));
  const floorPipeHaloTex = trackTex(createSubFloorPipeTexture(0.3));
  const cameraFovGradTex = trackTex(createCameraFovGradientTexture());
  const opticalSweepBeamTex = trackTex(createOpticalSweepBeamTexture());

  // =========================================================================
  // 1. 科技感坐标底网 & 底座建筑铭牌
  // =========================================================================
  const techGridGroup = new THREE.Group();
  techGridGroup.name = 'fx_tech_grid';
  const gridY = -mm(standards.architecture.plinthThickness) - 0.026;
  const plinthMargin = standards.architecture.plinthMargin;

  const pMinX = mm(bounds.minX - plinthMargin);
  const pMaxX = mm(bounds.maxX + plinthMargin);
  const pMinZ = mm(bounds.minY - plinthMargin);
  const pMaxZ = mm(bounds.maxY + plinthMargin);

  const gridPadM = 1.8;
  const gMinX = pMinX - gridPadM;
  const gMaxX = pMaxX + gridPadM;
  const gMinZ = pMinZ - gridPadM;
  const gMaxZ = pMaxZ + gridPadM;
  const cxM = mm(bounds.centerX);
  const czM = mm(bounds.centerY);

  const gridVertices: number[] = [];
  const stepM = 0.5;
  const xStepsNeg = Math.floor((cxM - gMinX) / stepM);
  const xStepsPos = Math.floor((gMaxX - cxM) / stepM);
  for (let i = -xStepsNeg; i <= xStepsPos; i++) {
    const x = cxM + i * stepM;
    gridVertices.push(x, gridY, gMinZ, x, gridY, gMaxZ);
  }
  const zStepsNeg = Math.floor((czM - gMinZ) / stepM);
  const zStepsPos = Math.floor((gMaxZ - czM) / stepM);
  for (let i = -zStepsNeg; i <= zStepsPos; i++) {
    const z = czM + i * stepM;
    gridVertices.push(gMinX, gridY, z, gMaxX, gridY, z);
  }
  // 补充外边框线
  gridVertices.push(
    gMinX, gridY, gMinZ, gMaxX, gridY, gMinZ,
    gMaxX, gridY, gMinZ, gMaxX, gridY, gMaxZ,
    gMaxX, gridY, gMaxZ, gMinX, gridY, gMaxZ,
    gMinX, gridY, gMaxZ, gMinX, gridY, gMinZ
  );

  const gridGeo = trackGeo(new THREE.BufferGeometry());
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVertices, 3));
  const gridMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const gridLines = new THREE.LineSegments(gridGeo, gridMat);
  gridLines.renderOrder = 1;
  techGridGroup.add(gridLines);

  // 底座四角 & 外围十字校准标尺
  const tickVertices: number[] = [];
  const addCrossTick = (x: number, z: number, arm: number) => {
    tickVertices.push(
      x - arm, gridY + 0.001, z, x + arm, gridY + 0.001, z,
      x, gridY + 0.001, z - arm, x, gridY + 0.001, z + arm
    );
  };
  for (const px of [pMinX, pMaxX]) {
    for (const pz of [pMinZ, pMaxZ]) {
      addCrossTick(px, pz, 0.16);
    }
  }
  for (const gx of [gMinX, gMaxX]) {
    for (const gz of [gMinZ, gMaxZ]) {
      addCrossTick(gx, gz, 0.22);
    }
  }

  const tickGeo = trackGeo(new THREE.BufferGeometry());
  tickGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickVertices, 3));
  const tickMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const tickLines = new THREE.LineSegments(tickGeo, tickMat);
  tickLines.renderOrder = 1;
  techGridGroup.add(tickLines);

  const plaqueTex = heroMode ? null : trackTex(createPlinthPlaqueTexture());
  let plaqueMat: THREE.MeshBasicMaterial | null = null;
  if (plaqueTex) {
    const plaqueW = clamp(mm(bounds.width) * 0.42, 2.5, 4.1);
    const plaqueH = plaqueW * (192 / 1024);
    const plaqueGeo = trackGeo(new THREE.PlaneGeometry(plaqueW, plaqueH));
    plaqueMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: plaqueTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const plaqueMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
    plaqueMesh.rotation.x = -Math.PI / 2;
    plaqueMesh.position.set(cxM, gridY + 0.004, pMaxZ + 0.44);
    plaqueMesh.renderOrder = 2;
    techGridGroup.add(plaqueMesh);
  }
  root.add(techGridGroup);

  // =========================================================================
  // 2. 地面房间名 & 英文建筑排版贴花
  // =========================================================================
  const decalsGroup = new THREE.Group();
  decalsGroup.name = 'fx_room_decals';
  const roomDecals: RoomDecalRig[] = [];

  for (const rm of heroMode ? [] : compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    const subtitle =
      rm.type === 'balcony' && (rm.name.includes('家政') || rm.name.includes('衣帽'))
        ? 'UTILITY'
        : ROOM_SUBTITLES[rm.type];
    const tex = trackTex(createRoomDecalTexture(rm.name, subtitle));
    if (!tex) continue;

    const decalW = clamp(Math.sqrt(Math.max(1, rm.areaSqm)) * 0.36, 0.72, 1.55);
    const decalH = decalW * (216 / 512);
    const geo = trackGeo(new THREE.PlaneGeometry(decalW, decalH));
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: tex,
        color: 0xf1f5f9,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(
      mm(rm.centroidMm[0]),
      mm(roomSpec?.floorElevationMm ?? 0) + 0.016,
      mm(rm.centroidMm[1])
    );
    mesh.renderOrder = 2;
    decalsGroup.add(mesh);
    roomDecals.push({ mesh, material: mat });
  }
  root.add(decalsGroup);

  // =========================================================================
  // 3. 入户门外地面脉冲引导箭头（3 级顺序流入）
  // =========================================================================
  const entryGuideGroup = new THREE.Group();
  entryGuideGroup.name = 'fx_entry_guides';
  const entryChevrons: EntryChevronItem[] = [];
  const chevronGeo = trackGeo(buildChevronGeometry());

  for (const opening of compiled.spec.openings) {
    if (opening.type !== 'entry_door') continue;
    const wall = wallMap.get(opening.wallId);
    const wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) continue;

    const ox = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const oy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal } = resolveWallInteriorSide(
      wallGeo,
      ox,
      oy,
      compiled.spec.rooms,
      boundsCenter
    );

    const doorGroup = new THREE.Group();
    doorGroup.position.set(mm(ox), 0.022, mm(oy));
    doorGroup.rotation.y = facingToRotationY(inwardNormal[0], inwardNormal[1]);

    // 3 枚箭头位于入户门室外侧（-Z 方向），按从外到内顺序脉冲点亮
    const offsetsFromOuterFace = [0.54, 0.36, 0.18];
    const halfThickM = mm(wallGeo.thickness / 2);
    for (const dOut of offsetsFromOuterFace) {
      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xffab40,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        })
      );
      const mesh = new THREE.Mesh(chevronGeo, mat);
      mesh.position.set(0, 0, -(halfThickM + dOut));
      mesh.renderOrder = 5;
      doorGroup.add(mesh);
      entryChevrons.push({ material: mat });
    }
    entryGuideGroup.add(doorGroup);
  }
  root.add(entryGuideGroup);

  // =========================================================================
  // 4. 全屋踢脚线暖琥珀色 LED 灯带（自动避让门洞，支持抬高地台）
  // =========================================================================
  const baseboardGroup = new THREE.Group();
  baseboardGroup.name = 'fx_baseboard_leds';
  baseboardGroup.userData = {
    selectableType: 'smart_device',
    deviceKind: 'light_strip' as SmartInteractiveKind,
    entityId: 'baseboard_strip',
  };
  const baseboardSegments: BaseboardSegment[] = [];

  const baseboardMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xff9c42,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const baseboardWashMat = baseboardWashTex
    ? trackMat(
        new THREE.MeshBasicMaterial({
          map: baseboardWashTex,
          color: 0xff9c42,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      )
    : null;

  for (const wall of compiled.spec.walls) {
    const geo = wallGeoMap.get(wall.id);
    if (!geo) continue;

    // 仅避让落地门洞（窗台高 >= 60mm 的窗户下方墙面仍保留连续踢脚线灯带）
    const wallOpenings = (openingsByWall.get(wall.id) ?? [])
      .map((o) => ({ opening: o, dim: getOpeningDimensions(o, standards) }))
      .filter((x) => x.dim.sillHeight < 60)
      .map((x): [number, number] => [
        Math.max(0, x.opening.offsetAlongWall - x.dim.width / 2 - 14),
        Math.min(geo.length, x.opening.offsetAlongWall + x.dim.width / 2 + 14),
      ])
      .sort((a, b) => a[0] - b[0]);

    const mergedBlocked: Array<[number, number]> = [];
    for (const [b0, b1] of wallOpenings) {
      const last = mergedBlocked[mergedBlocked.length - 1];
      if (last && b0 <= last[1]) {
        last[1] = Math.max(last[1], b1);
      } else {
        mergedBlocked.push([b0, b1]);
      }
    }

    const freeIntervals: Array<[number, number]> = [];
    let cursor = 14;
    const endLimit = Math.max(14, geo.length - 14);
    for (const [b0, b1] of mergedBlocked) {
      if (b0 > cursor) freeIntervals.push([cursor, Math.min(b0, endLimit)]);
      cursor = Math.max(cursor, b1);
    }
    if (cursor < endLimit) freeIntervals.push([cursor, endLimit]);

    for (const [segStart, segEnd] of freeIntervals) {
      const segLen = segEnd - segStart;
      if (segLen < 60) continue;

      const midS = (segStart + segEnd) / 2;
      const midX = wall.start[0] + geo.tx * midS;
      const midY = wall.start[1] + geo.ty * midS;

      const rightRoom = findRoomAtProbe(
        midX,
        midY,
        geo.normalRight,
        geo.thickness,
        compiled.spec.rooms
      );
      const leftRoom = findRoomAtProbe(
        midX,
        midY,
        geo.normalLeft,
        geo.thickness,
        compiled.spec.rooms
      );

      const sidesToBuild: Array<{ normal: Vec2Mm; floorElevMm: number }> = [];
      if (wall.type === 'exterior') {
        if (rightRoom && !leftRoom) {
          sidesToBuild.push({
            normal: geo.normalRight,
            floorElevMm: rightRoom.floorElevationMm ?? 0,
          });
        } else if (leftRoom && !rightRoom) {
          sidesToBuild.push({
            normal: geo.normalLeft,
            floorElevMm: leftRoom.floorElevationMm ?? 0,
          });
        } else if (rightRoom && leftRoom) {
          sidesToBuild.push({
            normal: geo.normalRight,
            floorElevMm: rightRoom.floorElevationMm ?? 0,
          });
        } else {
          // 无房间多边形兜底：仅取朝向户型几何中心一侧
          const vx = boundsCenter[0] - midX;
          const vy = boundsCenter[1] - midY;
          const dotR = vx * geo.normalRight[0] + vy * geo.normalRight[1];
          sidesToBuild.push({
            normal: dotR >= 0 ? geo.normalRight : geo.normalLeft,
            floorElevMm: 0,
          });
        }
      } else {
        if (rightRoom || leftRoom) {
          if (rightRoom) {
            sidesToBuild.push({
              normal: geo.normalRight,
              floorElevMm: rightRoom.floorElevationMm ?? 0,
            });
          }
          if (leftRoom) {
            sidesToBuild.push({
              normal: geo.normalLeft,
              floorElevMm: leftRoom.floorElevationMm ?? 0,
            });
          }
        } else {
          sidesToBuild.push(
            { normal: geo.normalRight, floorElevMm: 0 },
            { normal: geo.normalLeft, floorElevMm: 0 }
          );
        }
      }

      const stripGeo = trackGeo(new THREE.BoxGeometry(mm(segLen), mm(18), mm(8)));
      const washGeo = baseboardWashTex
        ? trackGeo(new THREE.PlaneGeometry(mm(segLen), 0.14))
        : null;

      for (const sideInfo of sidesToBuild) {
        const stripOutMm = geo.thickness / 2 + 5;
        const sx = midX + sideInfo.normal[0] * stripOutMm;
        const sz = midY + sideInfo.normal[1] * stripOutMm;
        const stripCenterYmm = sideInfo.floorElevMm + 26;

        const stripMesh = new THREE.Mesh(stripGeo, baseboardMat);
        stripMesh.position.set(mm(sx), mm(stripCenterYmm), mm(sz));
        stripMesh.rotation.y = geo.rotationY;
        stripMesh.renderOrder = 2;
        baseboardGroup.add(stripMesh);

        let washMesh: THREE.Mesh | null = null;
        if (washGeo && baseboardWashMat) {
          const washOutMm = geo.thickness / 2 + 72;
          const wx = midX + sideInfo.normal[0] * washOutMm;
          const wz = midY + sideInfo.normal[1] * washOutMm;
          const holder = new THREE.Group();
          holder.position.set(mm(wx), mm(sideInfo.floorElevMm) + 0.012, mm(wz));
          holder.rotation.y = facingToRotationY(sideInfo.normal[0], sideInfo.normal[1]);
          washMesh = new THREE.Mesh(washGeo, baseboardWashMat);
          washMesh.rotation.x = -Math.PI / 2;
          washMesh.renderOrder = 1;
          washMesh.raycast = () => {};
          holder.add(washMesh);
          baseboardGroup.add(holder);
        }

        baseboardSegments.push({
          wallId: wall.id,
          stripTopMm: stripCenterYmm + 9,
          stripMesh,
          washMesh,
        });
      }
    }
  }
  root.add(baseboardGroup);

  // =========================================================================
  // 5. 分房间实时智能光效组（PointLight + 地面光晕池 + 顶灯微光晕环）
  // =========================================================================
  const roomLightsGroup = new THREE.Group();
  roomLightsGroup.name = 'fx_room_lights';
  const roomLightRigs: RoomLightRig[] = [];

  // 官网 heroMode 下仅为主面积前 4 间核心大房间分配真实 PointLight（压低 PBR 片元着色器 NUM_POINT_LIGHTS 循环），
  // 其余次要房间使用零光源循环开销的地面光池 + 顶灯辉光盘 + 实体灯罩自发光，视觉与暖光氛围完整一致。
  const heroCoreLightRoomIds = heroMode
    ? new Set(
        [...compiled.roomMetrics]
          .sort((a, b) => b.areaSqm - a.areaSqm || a.id.localeCompare(b.id))
          .slice(0, 4)
          .map((r) => r.id)
      )
    : null;

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    const floorElevMm = roomSpec?.floorElevationMm ?? 0;
    const lightDistance = clamp(Math.sqrt(rm.areaSqm) * 1.62, 3.8, 6.2);

    let pointLight: THREE.PointLight | null = null;
    if (!heroCoreLightRoomIds || heroCoreLightRoomIds.has(rm.id)) {
      pointLight = new THREE.PointLight(0xffcf94, 0, lightDistance, 1.65);
      pointLight.name = `room_light_${rm.id}`;
      pointLight.userData = { roomId: rm.id, areaSqm: rm.areaSqm };
      pointLight.castShadow = false;
      pointLight.shadow.mapSize.set(
        activeShadowBudget.shadowMapSize,
        activeShadowBudget.shadowMapSize
      );
      pointLight.shadow.camera.near = 0.15;
      pointLight.shadow.camera.far = lightDistance;
      pointLight.shadow.bias = -0.0015;
      pointLight.shadow.normalBias = 0.018;
      pointLight.shadow.radius = 2;
      pointLight.visible = false;
      pointLight.position.set(
        mm(rm.centroidMm[0]),
        mm(Math.min(2300, rm.ceilingHeightMm - 350)),
        mm(rm.centroidMm[1])
      );
      roomLightsGroup.add(pointLight);
    }

    let floorPoolMesh: THREE.Mesh | null = null;
    let floorPoolMat: THREE.MeshBasicMaterial | null = null;
    if (radialGlowTex) {
      const poolRadius = Math.max(1.3, Math.sqrt(rm.areaSqm) * 0.72);
      const poolGeo = trackGeo(
        buildRoomClippedFloorPoolGeometry(roomSpec?.polygon, rm.centroidMm, poolRadius)
      );
      floorPoolMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: radialGlowTex,
          color: 0xffcf94,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        })
      );
      floorPoolMesh = new THREE.Mesh(poolGeo, floorPoolMat);
      floorPoolMesh.rotation.x = -Math.PI / 2;
      floorPoolMesh.position.set(mm(rm.centroidMm[0]), mm(floorElevMm) + 0.020, mm(rm.centroidMm[1]));
      floorPoolMesh.renderOrder = 4;
      floorPoolMesh.visible = false;
      roomLightsGroup.add(floorPoolMesh);
    }

    // 绑定实体吸顶灯 / 吊灯的房间额外挂载温和顶面光晕圆盘
    const boundFixture = compiled.resolvedItems.find(
      (i) =>
        i.spec.roomId === rm.id &&
        (i.asset.id === 'ceiling_light' || i.asset.id === 'pendant_light')
    );
    let ceilingHaloMesh: THREE.Mesh | null = null;
    let ceilingHaloMat: THREE.MeshBasicMaterial | null = null;
    if (boundFixture && radialGlowTex) {
      const haloRadius = boundFixture.asset.id === 'pendant_light' ? 0.54 : 0.44;
      const haloYmm =
        boundFixture.asset.id === 'pendant_light'
          ? Math.max(1850, boundFixture.elevationMm - boundFixture.size.height - 20)
          : rm.ceilingHeightMm - 120;
      const haloGeo = trackGeo(new THREE.PlaneGeometry(haloRadius * 2, haloRadius * 2));
      ceilingHaloMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: radialGlowTex,
          color: 0xffcf94,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      ceilingHaloMesh = new THREE.Mesh(haloGeo, ceilingHaloMat);
      ceilingHaloMesh.rotation.x = -Math.PI / 2;
      ceilingHaloMesh.position.set(
        mm(boundFixture.worldCenterMm.x),
        mm(haloYmm),
        mm(boundFixture.worldCenterMm.z)
      );
      ceilingHaloMesh.renderOrder = 3;
      ceilingHaloMesh.visible = false;
      roomLightsGroup.add(ceilingHaloMesh);
    }

    roomLightRigs.push({
      roomId: rm.id,
      areaSqm: rm.areaSqm,
      pointLight,
      floorPoolMesh,
      floorPoolMat,
      ceilingHaloMesh,
      ceilingHaloMat,
      targetFactor: 0,
      levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC),
      currentIntensity: 0,
      currentPoolOpacity: 0,
      currentHaloOpacity: 0,
      currentColor: new THREE.Color(0xffcf94),
    });
  }
  root.add(roomLightsGroup);

  // =========================================================================
  // 6. 3D 电动开合百褶窗帘 + 夜间窗边月光溢散贴花
  // =========================================================================
  const curtainsGroup = new THREE.Group();
  curtainsGroup.name = 'fx_curtains';
  const curtainRigs: CurtainRig[] = [];

  const rodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x9e9d9a,
      roughness: 0.45,
      metalness: 0.42,
    })
  );

  for (const opening of compiled.spec.openings) {
    if (
      opening.type !== 'floor_window' &&
      opening.type !== 'bay_window' &&
      opening.type !== 'standard_window'
    ) {
      continue;
    }
    const dim = getOpeningDimensions(opening, standards);
    if (opening.type === 'standard_window' && dim.width < 1300) continue;

    const wall = wallMap.get(opening.wallId);
    const wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) continue;

    const wx = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const wy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(
      wallGeo,
      wx,
      wy,
      compiled.spec.rooms,
      boundsCenter
    );

    const floorElevMm = interiorRoom?.floorElevationMm ?? 0;
    const ceilingMm = getRoomCeilingHeightMm(interiorRoom, compiled);
    const rodYmm = Math.min(ceilingMm - 80, dim.sillHeight + dim.height + 80);
    const bottomYmm = dim.sillHeight > 300 ? dim.sillHeight + 36 : floorElevMm + 22;
    const fullHeightMm = Math.max(240, rodYmm - bottomYmm);

    const rootGroup = new THREE.Group();
    rootGroup.name = `fx_curtain_${opening.id}`;
    rootGroup.position.set(mm(wx), 0, mm(wy));
    rootGroup.rotation.y = facingToRotationY(inwardNormal[0], inwardNormal[1]);
    rootGroup.userData = {
      selectableType: 'smart_device',
      deviceKind: 'curtain' as SmartInteractiveKind,
      entityId: `curtain_${opening.id}`,
      openingId: opening.id,
    };

    const mountZm = mm(wallGeo.thickness / 2 + 56);
    const rodWidthM = mm(dim.width + 240);
    const wingSpanM = rodWidthM * 0.5;
    const fullHeightM = mm(fullHeightMm);

    // 窗帘导轨杆 + 支架 + 端头装饰
    const rodGroup = new THREE.Group();
    rodGroup.position.set(0, mm(rodYmm), 0);

    const rodGeo = trackGeo(new THREE.CylinderGeometry(0.011, 0.011, rodWidthM, 10));
    const rodMesh = new THREE.Mesh(rodGeo, rodMat);
    rodMesh.rotation.z = Math.PI / 2;
    rodMesh.position.set(0, 0, mountZm);
    rodGroup.add(rodMesh);

    const bracketDepthM = Math.max(0.02, mountZm - mm(wallGeo.thickness / 2));
    const bracketGeo = trackGeo(new THREE.BoxGeometry(0.016, 0.024, bracketDepthM));
    for (const bx of [-wingSpanM + 0.06, wingSpanM - 0.06]) {
      const bracket = new THREE.Mesh(bracketGeo, rodMat);
      bracket.position.set(bx, 0, mm(wallGeo.thickness / 2) + bracketDepthM * 0.5);
      rodGroup.add(bracket);
    }

    const finialGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.024, 8));
    for (const fx of [-wingSpanM - 0.012, wingSpanM + 0.012]) {
      const finial = new THREE.Mesh(finialGeo, rodMat);
      finial.rotation.z = Math.PI / 2;
      finial.position.set(fx, 0, mountZm);
      rodGroup.add(finial);
    }
    rootGroup.add(rodGroup);

    // 左右对开百褶窗帘翼（枢轴锚定外侧窗框柱，通过 scale.x 压缩开合）
    const wingsGroup = new THREE.Group();
    wingsGroup.position.set(0, mm(bottomYmm), mountZm);

    const drapeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeae7e1,
        roughness: 0.9,
        metalness: 0.02,
        side: THREE.DoubleSide,
      })
    );

    const leftPivot = new THREE.Group();
    leftPivot.position.set(-wingSpanM, 0, 0);
    const leftGeo = trackGeo(buildPleatedDrapeGeometry(0, wingSpanM, fullHeightM));
    const leftMesh = new THREE.Mesh(leftGeo, drapeMat);
    leftMesh.castShadow = false;
    leftMesh.receiveShadow = true;
    leftPivot.add(leftMesh);
    wingsGroup.add(leftPivot);

    const rightPivot = new THREE.Group();
    rightPivot.position.set(wingSpanM, 0, 0);
    const rightGeo = trackGeo(buildPleatedDrapeGeometry(-wingSpanM, 0, fullHeightM));
    const rightMesh = new THREE.Mesh(rightGeo, drapeMat);
    rightMesh.castShadow = false;
    rightMesh.receiveShadow = true;
    rightPivot.add(rightMesh);
    wingsGroup.add(rightPivot);

    rootGroup.add(wingsGroup);

    // 夜间窗边冷色月光溢散贴花
    let moonlightMesh: THREE.Mesh | null = null;
    let moonlightMat: THREE.MeshBasicMaterial | null = null;
    if (moonlightTex) {
      const spillDepthM = clamp(mm(dim.height) * 0.72, 0.95, 1.85);
      const spillWidthM = mm(dim.width) * 0.94;
      const spillGeo = trackGeo(new THREE.PlaneGeometry(spillWidthM, spillDepthM));
      moonlightMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: moonlightTex,
          color: 0xe4e5e8,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        })
      );
      moonlightMesh = new THREE.Mesh(spillGeo, moonlightMat);
      moonlightMesh.rotation.x = -Math.PI / 2;
      moonlightMesh.position.set(
        0,
        mm(floorElevMm) + 0.024,
        mm(wallGeo.thickness / 2) + spillDepthM * 0.5 + 0.02
      );
      moonlightMesh.renderOrder = 6;
      moonlightMesh.visible = false;
      moonlightMesh.raycast = () => {};
      rootGroup.add(moonlightMesh);
    }

    curtainsGroup.add(rootGroup);
    curtainRigs.push({
      openingId: opening.id,
      wallId: opening.wallId,
      roomType: interiorRoom?.type ?? 'living',
      rootGroup,
      rodGroup,
      wingsGroup,
      leftPivot,
      rightPivot,
      drapeMat,
      moonlightMesh,
      moonlightMat,
      bottomYmm,
      fullHeightMm,
      openTrack: createScalarEaseTrack(35, CURTAIN_TRANSITION_DURATION_SEC),
      currentOpenPercent: 35,
      currentMoonOpacity: 0,
    });
  }
  root.add(curtainsGroup);
  const curtainRigByOpeningId = new Map<string, CurtainRig>();
  for (const cRig of curtainRigs) {
    curtainRigByOpeningId.set(cRig.openingId, cRig);
  }

  // =========================================================================
  // 7. 3D 空调硬件与送风系统（支持「中央空调吊顶线性风口 / 壁挂式分体空调」双模式实时切换）
  // =========================================================================
  const acGroup = new THREE.Group();
  acGroup.name = 'fx_ac_airflow';
  const acRigsByItemId = new Map<string, AcRig>();
  const centralAcRigsByRoomId = new Map<string, AcRig>();
  const splitFallbackAcRigsByRoomId = new Map<string, AcRig>();
  const sharedRibbonGeo = trackGeo(buildCurvedAirflowGeometry(0.92, 0.052, 0.4));

  const acSoffitMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262a33,
      roughness: 0.36,
      metalness: 0.48,
    })
  );
  const acVentSlotMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0e1116,
      roughness: 0.42,
      metalness: 0.38,
    })
  );
  const acSplitBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f2ed,
      roughness: 0.28,
      metalness: 0.06,
    })
  );
  const acSplitTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb2b8c0,
      roughness: 0.28,
      metalness: 0.72,
    })
  );
  const acHitMat = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
      side: THREE.DoubleSide,
    })
  );

  /** 记录中央空调嵌入式线性风口沿墙占用的区间，供吊顶暗藏灯槽自动分段避让（零重叠） */
  const centralAcBlockedByWall = new Map<
    string,
    Array<{ roomId: string; s0: number; s1: number }>
  >();

  /** 为房间自动挑选最合理、无大窗遮挡且贴实墙的空调安装位（用于中央空调线性风口与客厅壁挂机） */
  const findBestAcWallMount = (
    roomId: string,
    centroidMm: Vec2Mm
  ): {
    wallId: string;
    mountSMm: number;
    xMm: number;
    yMm: number;
    normal: Vec2Mm;
    rotationY: number;
    usableLenMm: number;
  } | null => {
    // 若该房间 JSON 中已摆放壁挂空调，优先复用其所在实墙与定位（中央空调出风口同步对齐此实墙顶部）
    const existingWallAc = compiled.resolvedItems.find(
      (i) =>
        i.asset.id === 'ac_wall_indoor' &&
        i.spec.roomId === roomId &&
        i.spec.placement.mode === 'wall_attach'
    );
    if (existingWallAc && existingWallAc.spec.placement.mode === 'wall_attach') {
      const wId = existingWallAc.spec.placement.wallId;
      const wall = wallMap.get(wId);
      const wg = wallGeoMap.get(wId);
      if (wall && wg) {
        const nx = Math.sin(existingWallAc.rotationRad);
        const ny = Math.cos(existingWallAc.rotationRad);
        const mountSMm = clamp(
          (existingWallAc.xMm - wall.start[0]) * wg.tx +
            (existingWallAc.yMm - wall.start[1]) * wg.ty,
          420,
          wg.length - 420
        );
        return {
          wallId: wId,
          mountSMm,
          xMm: existingWallAc.xMm,
          yMm: existingWallAc.yMm,
          normal: [nx, ny],
          rotationY: existingWallAc.rotationRad,
          usableLenMm: Math.min(wg.length - 360, 1450),
        };
      }
    }

    let best: {
      score: number;
      wallId: string;
      mountSMm: number;
      xMm: number;
      yMm: number;
      normal: Vec2Mm;
      rotationY: number;
      usableLenMm: number;
    } | null = null;

    for (const wall of compiled.spec.walls) {
      if (wall.type === 'half') continue;
      const geo = wallGeoMap.get(wall.id);
      if (!geo || geo.length < 1300) continue;

      // 找出该墙上避开所有门窗洞口后的最长完整实墙区段
      const blocked = (openingsByWall.get(wall.id) ?? [])
        .map((o) => {
          const d = getOpeningDimensions(o, standards);
          return [
            Math.max(0, o.offsetAlongWall - d.width / 2 - 150),
            Math.min(geo.length, o.offsetAlongWall + d.width / 2 + 150),
          ] as [number, number];
        })
        .sort((a, b) => a[0] - b[0]);

      const merged: Array<[number, number]> = [];
      for (const [b0, b1] of blocked) {
        const last = merged[merged.length - 1];
        if (last && b0 <= last[1]) last[1] = Math.max(last[1], b1);
        else merged.push([b0, b1]);
      }

      const spans: Array<[number, number]> = [];
      let cur = 220;
      const lim = geo.length - 220;
      for (const [b0, b1] of merged) {
        if (b0 > cur) spans.push([cur, Math.min(b0, lim)]);
        cur = Math.max(cur, b1);
      }
      if (cur < lim) spans.push([cur, lim]);

      for (const [s0, s1] of spans) {
        const spanLen = s1 - s0;
        if (spanLen < 1100) continue;
        // 取最靠近房间质心的安装中点（限制在实墙段内）
        const projS =
          (centroidMm[0] - wall.start[0]) * geo.tx + (centroidMm[1] - wall.start[1]) * geo.ty;
        const mountS = clamp(projS, s0 + 520, s1 - 520);
        const mx = wall.start[0] + geo.tx * mountS;
        const my = wall.start[1] + geo.ty * mountS;

        const rightRoom = findRoomAtProbe(mx, my, geo.normalRight, geo.thickness, compiled.spec.rooms);
        const leftRoom = findRoomAtProbe(mx, my, geo.normalLeft, geo.thickness, compiled.spec.rooms);

        const matchNormal =
          rightRoom?.id === roomId
            ? geo.normalRight
            : leftRoom?.id === roomId
              ? geo.normalLeft
              : null;
        if (!matchNormal) continue;

        const distToCentroid = Math.hypot(mx - centroidMm[0], my - centroidMm[1]);
        // 优先室内实体背墙（如客厅北墙 W_MASTER_S），更贴合真实中央空调吊顶边吊与挂机落位
        const interiorBonus = wall.type === 'interior' ? 1200 : wall.type === 'partition' ? 700 : 0;
        // 优先面向室内南/东向（从默认东南轴测镜头清晰可见）
        const viewBonus = matchNormal[0] * 360 + matchNormal[1] * 420;
        const score = interiorBonus + viewBonus + Math.min(spanLen, 2600) * 0.35 - distToCentroid * 0.4;

        if (!best || score > best.score) {
          const surfaceOffset = geo.thickness / 2;
          best = {
            score,
            wallId: wall.id,
            mountSMm: mountS,
            xMm: mx + matchNormal[0] * surfaceOffset,
            yMm: my + matchNormal[1] * surfaceOffset,
            normal: matchNormal,
            rotationY: facingToRotationY(matchNormal[0], matchNormal[1]),
            usableLenMm: spanLen,
          };
        }
      }
    }

    return best;
  };

  const createAcRibbonArray = (
    parent: THREE.Group,
    widthM: number,
    yOffsetM: number,
    zOffsetM: number,
    count: number
  ): AcRibbonSlot[] => {
    const ribbons: AcRibbonSlot[] = [];
    for (let idx = 0; idx < count; idx++) {
      const ribbonMat = trackMat(
        new THREE.MeshBasicMaterial({
          ...(airflowTex ? { map: airflowTex } : {}),
          color: AC_MODE_COLORS.cool,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const mesh = new THREE.Mesh(sharedRibbonGeo, ribbonMat);
      mesh.rotation.order = 'YXZ';
      mesh.raycast = () => {};
      const frac = count === 1 ? 0 : -0.36 + (0.72 * idx) / (count - 1);
      const bx = widthM * frac;
      mesh.position.set(bx, yOffsetM, zOffsetM);
      mesh.renderOrder = 4;
      parent.add(mesh);
      ribbons.push({
        mesh,
        material: ribbonMat,
        baseX: bx,
        baseY: yOffsetM,
        baseZ: zOffsetM,
        dirX: 0,
        dirZ: 1,
        phaseOffset: idx * 0.25,
      });
    }
    return ribbons;
  };

  const createAcRigForWallUnit = (resolved: ResolvedItem): AcRig => {
    const g = new THREE.Group();
    g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
    g.rotation.y = resolved.rotationRad;

    const hostWallId =
      resolved.spec.placement.mode === 'wall_attach'
        ? resolved.spec.placement.wallId
        : undefined;

    const ledGeo = trackGeo(
      new THREE.BoxGeometry(mm(resolved.size.width * 0.14), 0.011, 0.008)
    );
    const ledMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: AC_MODE_COLORS.cool,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const ledMesh = new THREE.Mesh(ledGeo, ledMat);
    ledMesh.position.set(
      mm(resolved.size.width * 0.32),
      mm(resolved.size.height * 0.45),
      mm(resolved.size.depth) + 0.005
    );
    ledMesh.renderOrder = 3;
    ledMesh.raycast = () => {};
    g.add(ledMesh);

    const ribbons = createAcRibbonArray(
      g,
      mm(resolved.size.width),
      mm(resolved.size.height * 0.06),
      mm(resolved.size.depth * 0.88),
      4
    );

    g.visible = false;
    acGroup.add(g);
    return {
      itemId: resolved.spec.id,
      roomId: resolved.spec.roomId ?? '',
      hostWallId,
      group: g,
      ledMat,
      ribbons,
      currentPower: 0,
      currentColor: new THREE.Color(AC_MODE_COLORS.cool),
    };
  };

  /**
   * 构建极简建筑级暗藏式无边框中央空调线性风口：
   * - 告别笨重突兀的 24cm 白色石膏大块，改为仅 34mm 超薄贴墙嵌入式阳极铝微边双槽风口
   * - 与吊顶灯槽位于同一 2650mm 建筑水平基准线，并自动登记避让区段，灯带在其两侧 150mm 优雅收口（零重叠）
   */
  const createCentralAcRig = (
    roomId: string,
    roomType: RoomType,
    centroidMm: Vec2Mm,
    ceilingHeightMm: number
  ): AcRig | null => {
    const mount = findBestAcWallMount(roomId, centroidMm);
    if (!mount) return null;

    const g = new THREE.Group();
    g.name = `ac_central_${roomId}`;
    g.userData = {
      selectableType: 'smart_device',
      deviceKind: 'ac_unit' as SmartInteractiveKind,
      entityId: roomId,
    };

    const frameH = 0.076;
    const frameD = 0.034;
    const targetLenM =
      roomType === 'living' || roomType === 'living_dining'
        ? clamp(mm(mount.usableLenMm * 0.44), 1.08, 1.32)
        : clamp(mm(mount.usableLenMm * 0.44), 0.78, 1.02);

    // 登记该墙面风口占用区间（含左右 150mm 建筑收口留白），供吊顶灯槽自动避让
    const halfReserveMm = Math.round((targetLenM * 1000) * 0.5) + 150;
    const blockedList = centralAcBlockedByWall.get(mount.wallId) ?? [];
    blockedList.push({
      roomId,
      s0: mount.mountSMm - halfReserveMm,
      s1: mount.mountSMm + halfReserveMm,
    });
    centralAcBlockedByWall.set(mount.wallId, blockedList);

    // 与吊顶回型暗藏灯槽对齐同一建筑水平基准线（ceil - 150mm），视觉干净整洁
    const mountYm = mm(ceilingHeightMm - 150);
    g.position.set(mm(mount.xMm), mountYm, mm(mount.yMm));
    g.rotation.y = mount.rotationY;

    // 1. 极窄嵌入式阳极铝微边框（仅 34mm 超薄贴墙，随昼夜切换哑光深石墨/浅石膏银，完全不突兀）
    const bezelGeo = trackGeo(new THREE.BoxGeometry(targetLenM + 0.048, frameH, frameD));
    const bezelMesh = new THREE.Mesh(bezelGeo, acSoffitMat);
    bezelMesh.position.set(0, 0, frameD * 0.5);
    bezelMesh.castShadow = false;
    bezelMesh.receiveShadow = true;
    g.add(bezelMesh);

    // 2. 深凹哑光黑曜线性风道腔体
    const ventH = 0.048;
    const ventFrameGeo = trackGeo(new THREE.BoxGeometry(targetLenM, ventH, 0.012));
    const ventFrameMesh = new THREE.Mesh(ventFrameGeo, acVentSlotMat);
    ventFrameMesh.position.set(0, -0.002, frameD + 0.002);
    g.add(ventFrameMesh);

    // 3. 双层极细拉丝钛灰线性导流叶片 + 中央微分隔筋
    const bladeGeo = trackGeo(new THREE.BoxGeometry(targetLenM - 0.036, 0.0055, 0.014));
    const bladeTop = new THREE.Mesh(bladeGeo, acSplitTrimMat);
    bladeTop.position.set(0, 0.008, frameD + 0.005);
    g.add(bladeTop);
    const bladeBot = new THREE.Mesh(bladeGeo, acSplitTrimMat);
    bladeBot.position.set(0, -0.012, frameD + 0.005);
    g.add(bladeBot);

    const dividerGeo = trackGeo(new THREE.BoxGeometry(0.007, ventH - 0.006, 0.014));
    const dividerMesh = new THREE.Mesh(dividerGeo, acSoffitMat);
    dividerMesh.position.set(0, -0.002, frameD + 0.005);
    g.add(dividerMesh);

    // 4. 右侧极细呼吸状态光缝（冷蓝/暖橙/柔青）
    const ledGeo = trackGeo(new THREE.BoxGeometry(0.044, 0.0045, 0.006));
    const ledMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: AC_MODE_COLORS.cool,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const ledMesh = new THREE.Mesh(ledGeo, ledMat);
    ledMesh.position.set(targetLenM * 0.44, frameH * 0.38, frameD + 0.004);
    ledMesh.renderOrder = 3;
    ledMesh.raycast = () => {};
    g.add(ledMesh);

    // 隐形点击热区（点击 3D 风口即弹出空调直控卡）
    const hitGeo = trackGeo(new THREE.BoxGeometry(targetLenM + 0.16, frameH + 0.16, frameD + 0.16));
    const hitMesh = new THREE.Mesh(hitGeo, acHitMat);
    hitMesh.position.set(0, 0, frameD * 0.5 + 0.03);
    g.add(hitMesh);

    // 5. 克制顺向 Coanda 柔和气流飘带（从超薄线性风口正向柔和吹出）
    const airflowGroup = new THREE.Group();
    const ribbons = createAcRibbonArray(
      airflowGroup,
      targetLenM * 0.84,
      -0.008,
      frameD + 0.02,
      3
    );
    airflowGroup.visible = false;
    g.add(airflowGroup);

    g.visible = false;
    acGroup.add(g);
    return {
      roomId,
      hostWallId: mount.wallId,
      group: g,
      airflowGroup,
      ledMat,
      ribbons,
      currentPower: 0,
      currentColor: new THREE.Color(AC_MODE_COLORS.cool),
    };
  };

  /** 为无预设壁挂机的房间（如客厅）在「挂机空调」模式下自动挂装实体极简瓷白壁挂空调室内机 */
  const createFallbackWallSplitAcRig = (
    roomId: string,
    centroidMm: Vec2Mm
  ): AcRig | null => {
    const mount = findBestAcWallMount(roomId, centroidMm);
    if (!mount) return null;

    const g = new THREE.Group();
    g.name = `ac_split_${roomId}`;
    g.userData = {
      selectableType: 'smart_device',
      deviceKind: 'ac_unit' as SmartInteractiveKind,
      entityId: roomId,
    };
    g.position.set(mm(mount.xMm), mm(2150), mm(mount.yMm));
    g.rotation.y = mount.rotationY;

    const wM = 0.98;
    const hM = 0.3;
    const dM = 0.23;

    // 极简流线斜面壁挂机本体（与 mep.ts ac_wall_indoor 同款建筑白模语言）
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0, hM);
    shape.lineTo(dM * 0.8, hM);
    shape.lineTo(dM * 0.95, hM * 0.76);
    shape.lineTo(dM * 0.98, hM * 0.24);
    shape.lineTo(dM * 0.88, hM * 0.13);
    shape.lineTo(dM * 0.72, hM * 0.13);
    shape.lineTo(dM * 0.72, 0);
    shape.closePath();

    const bodyGeo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: wM, bevelEnabled: false }));
    bodyGeo.translate(0, 0, -wM / 2);
    bodyGeo.rotateY(-Math.PI / 2);
    const bodyMesh = new THREE.Mesh(bodyGeo, acSplitBodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    g.add(bodyMesh);

    const louverGeo = trackGeo(new THREE.BoxGeometry(wM * 0.86, 0.01, dM * 0.18));
    const louverMesh = new THREE.Mesh(louverGeo, acSplitTrimMat);
    louverMesh.position.set(0, hM * 0.06, dM * 0.82);
    g.add(louverMesh);

    const trimGeo = trackGeo(new THREE.BoxGeometry(wM * 0.92, 0.008, 0.008));
    const trimMesh = new THREE.Mesh(trimGeo, acSplitTrimMat);
    trimMesh.position.set(0, hM * 0.32, dM * 0.975);
    g.add(trimMesh);

    const ledGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.011, 0.008));
    const ledMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: AC_MODE_COLORS.cool,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const ledMesh = new THREE.Mesh(ledGeo, ledMat);
    ledMesh.position.set(wM * 0.3, hM * 0.56, dM * 0.97);
    ledMesh.renderOrder = 3;
    ledMesh.raycast = () => {};
    g.add(ledMesh);

    const hitGeo = trackGeo(new THREE.BoxGeometry(wM + 0.14, hM + 0.14, dM + 0.14));
    const hitMesh = new THREE.Mesh(hitGeo, acHitMat);
    hitMesh.position.set(0, hM * 0.5, dM * 0.5);
    g.add(hitMesh);

    const airflowGroup = new THREE.Group();
    const ribbons = createAcRibbonArray(airflowGroup, wM * 0.86, hM * 0.06, dM * 0.88, 4);
    airflowGroup.visible = false;
    g.add(airflowGroup);

    g.visible = false;
    acGroup.add(g);
    return {
      roomId,
      hostWallId: mount.wallId,
      group: g,
      airflowGroup,
      ledMat,
      ribbons,
      currentPower: 0,
      currentColor: new THREE.Color(AC_MODE_COLORS.cool),
    };
  };

  const roomsWithJsonWallAc = new Set<string>();
  for (const resolved of compiled.resolvedItems) {
    if (resolved.asset.id === 'ac_wall_indoor') {
      const rig = createAcRigForWallUnit(resolved);
      acRigsByItemId.set(resolved.spec.id, rig);
      if (resolved.spec.roomId) roomsWithJsonWallAc.add(resolved.spec.roomId);
    }
  }
  for (const rm of compiled.roomMetrics) {
    const centralRig = createCentralAcRig(rm.id, rm.type, rm.centroidMm, rm.ceilingHeightMm);
    if (centralRig) centralAcRigsByRoomId.set(rm.id, centralRig);
    if (!roomsWithJsonWallAc.has(rm.id)) {
      const splitRig = createFallbackWallSplitAcRig(rm.id, rm.centroidMm);
      if (splitRig) splitFallbackAcRigsByRoomId.set(rm.id, splitRig);
    }
  }
  root.add(acGroup);

  // =========================================================================
  // 8. 电视智慧屏环境影院光晕（屏幕叠加层 + 前向柔光点光源）
  // =========================================================================
  const tvGroup = new THREE.Group();
  tvGroup.name = 'fx_tv_cinema';
  const tvRigsByItemId = new Map<string, TvRig>();

  for (const resolved of compiled.resolvedItems) {
    if (resolved.asset.id !== 'tv_wall') continue;

    const g = new THREE.Group();
    g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
    g.rotation.y = resolved.rotationRad;

    const bezel = clamp(Math.min(resolved.size.width, resolved.size.height) * 0.015, 8, 16);
    const innerW = Math.max(40, resolved.size.width - 2 * bezel);
    const innerH = Math.max(40, resolved.size.height - 2 * bezel);

    const screenGeo = trackGeo(new THREE.PlaneGeometry(mm(innerW), mm(innerH)));
    const screenMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(tvCinemaTex ? { map: tvCinemaTex } : {}),
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const screenMesh = new THREE.Mesh(screenGeo, screenMat);
    screenMesh.position.set(0, 0, mm(resolved.size.depth) + 0.003);
    screenMesh.renderOrder = 3;
    g.add(screenMesh);

    const cinemaLight = new THREE.PointLight(0xffb56b, 0, 5.6, 1.65);
    cinemaLight.castShadow = false;
    cinemaLight.position.set(0, 0, mm(resolved.size.depth) + 0.52);
    g.add(cinemaLight);

    // 客厅地毯与沙发前的影院银幕柔和环境反光投影（观影模式层次感倍增）
    let floorBounceMesh: THREE.Mesh | null = null;
    let floorBounceMat: THREE.MeshBasicMaterial | null = null;
    if (radialGlowTex) {
      const bounceGeo = trackGeo(new THREE.PlaneGeometry(2.5, 2.2));
      bounceGeo.rotateX(-Math.PI / 2);
      floorBounceMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: radialGlowTex,
          color: 0x6cb8e6,
          transparent: true,
          opacity: 0,
          blending: THREE.NormalBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      floorBounceMesh = new THREE.Mesh(bounceGeo, floorBounceMat);
      floorBounceMesh.position.set(
        0,
        -mm(resolved.elevationMm) + 0.022,
        mm(resolved.size.depth) + 1.15
      );
      floorBounceMesh.renderOrder = 3;
      floorBounceMesh.raycast = () => {};
      g.add(floorBounceMesh);
    }

    g.visible = false;
    tvGroup.add(g);

    const hostWallId =
      resolved.spec.placement.mode === 'wall_attach'
        ? resolved.spec.placement.wallId
        : undefined;

    tvRigsByItemId.set(resolved.spec.id, {
      itemId: resolved.spec.id,
      hostWallId,
      bottomMm: resolved.elevationMm - resolved.size.height / 2,
      group: g,
      screenMat,
      cinemaLight,
      floorBounceMesh,
      floorBounceMat,
      currentPower: 0,
    });
  }
  if (
    tvRigsByItemId.size > 0 &&
    typeof window !== 'undefined' &&
    typeof Image !== 'undefined' &&
    tvBlockbusterWallpaperUrl
  ) {
    tvBlockbusterImg = new Image();
    tvBlockbusterImg.crossOrigin = 'anonymous';
    tvBlockbusterImg.onload = () => {
      if (isDisposed || !tvBlockbusterImg) return;
      const hiResTex = trackTex(new THREE.Texture(tvBlockbusterImg));
      if (!hiResTex) return;
      hiResTex.colorSpace = THREE.SRGBColorSpace;
      hiResTex.minFilter = THREE.LinearMipmapLinearFilter;
      hiResTex.magFilter = THREE.LinearFilter;
      hiResTex.anisotropy = 4;
      hiResTex.needsUpdate = true;
      for (const rig of tvRigsByItemId.values()) {
        rig.screenMat.map = hiResTex;
        rig.screenMat.needsUpdate = true;
      }
    };
    tvBlockbusterImg.src = tvBlockbusterWallpaperUrl;
  }
  root.add(tvGroup);

  // =========================================================================
  // 9. 智能安防全息态势层 (fx_security):
  //    摄像头 3D 巡航视锥 + 智能门锁信标 + 门窗磁胶囊 + 毫米波存在雷达 + 烟感/水浸告警光柱
  // =========================================================================
  const securityGroup = new THREE.Group();
  securityGroup.name = 'fx_security';
  root.add(securityGroup);

  const cameraRigs = new Map<string, SecurityCameraRig>();
  const lockRigs = new Map<string, SecurityLockRig>();
  const contactRigs = new Map<string, SecurityContactRig>();
  const hazardRigs = new Map<string, SecurityHazardRig>();

  const camPodCollarGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.076, 0.062, 12));
  const camPodLensGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.046, 0.095, 10));
  camPodLensGeo.rotateX(Math.PI / 2);
  const camPodAccentRingGeo = trackGeo(new THREE.TorusGeometry(0.039, 0.0065, 5, 14));
  const camPodLedGeo = trackGeo(new THREE.SphereGeometry(0.036, 8, 6));
  const camPodRingGeo = trackGeo(new THREE.RingGeometry(0.11, 0.165, 16));
  camPodRingGeo.rotateX(-Math.PI / 2);
  // 旗舰安防摄像头独立三色材质：珠光陶瓷白机身 + 黑曜光学镜头 + 阳极玫瑰铜金镜头环（轻量 MeshStandardMaterial）
  const camPodBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf1eee9,
      roughness: 0.24,
      metalness: 0.08,
    })
  );
  const camPodLensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b1d22,
      roughness: 0.14,
      metalness: 0.42,
    })
  );
  const camPodAccentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb8bec6,
      roughness: 0.22,
      metalness: 0.84,
    })
  );

  const invisibleHitMat = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const camHitGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.38, 0.38));

  // 智能门锁硬件 + 极细光学布防守护光环与严控室内外扩脉冲波纹
  const lockBodyGeo = trackGeo(new THREE.BoxGeometry(0.044, 0.25, 0.026));
  const lockFpRingGeo = trackGeo(new THREE.RingGeometry(0.011, 0.0155, 14));
  const lockLedSlitGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.005, 0.004));
  const lockRingGeo = trackGeo(new THREE.RingGeometry(0.115, 0.132, 24));
  lockRingGeo.rotateX(-Math.PI / 2);
  const lockOuterWaveGeo = trackGeo(new THREE.RingGeometry(0.145, 0.16, 24));
  lockOuterWaveGeo.rotateX(-Math.PI / 2);
  const lockHitGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.34, 0.16));

  // 门窗磁传感器对 + 离家布防极细周界光学激光细线与两端微光珠
  const contactMainGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.016, 0.014));
  const contactMagGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.013, 0.012));
  const contactLedGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.004, 0.003));
  const contactPerimeterGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.014, 0.014));
  const contactBeadGeo = trackGeo(new THREE.SphereGeometry(0.018, 6, 5));
  const contactWarnRingGeo = trackGeo(new THREE.RingGeometry(0.11, 0.14, 18));
  contactWarnRingGeo.rotateX(-Math.PI / 2);
  const contactHitGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.16, 0.14));

  // 真实工业设计感水浸/烟感微硬件（哑光陶瓷白圆盘 + 钛银饰环，彻底取消悬浮大绿球！）
  const leakBodyGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.05, 0.016, 12));
  const leakRingGeo = trackGeo(new THREE.RingGeometry(0.032, 0.039, 14));
  leakRingGeo.rotateX(-Math.PI / 2);
  const smokeBodyGeo = trackGeo(new THREE.CylinderGeometry(0.064, 0.06, 0.026, 12));
  const smokeVentGeo = trackGeo(new THREE.RingGeometry(0.037, 0.046, 14));
  smokeVentGeo.rotateX(-Math.PI / 2);
  const hazardPinLedGeo = trackGeo(new THREE.SphereGeometry(0.006, 6, 5));
  const hazardHitGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.36, 0.36));
  const hazardColumnGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.34, 2.2, 14, 1, true));
  const hazardRingGeo = trackGeo(new THREE.RingGeometry(0.88, 1.0, 28));
  hazardRingGeo.rotateX(-Math.PI / 2);

  const sensorWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xefede8,
      roughness: 0.28,
      metalness: 0.06,
    })
  );
  const lockEscutcheonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262930,
      roughness: 0.24,
      metalness: 0.52,
    })
  );
  const sensorDarkVentMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3e45,
      roughness: 0.55,
      metalness: 0.25,
    })
  );

  const resolveOpeningPose = (openingId: string) => {
    const opening = openingMap.get(openingId);
    if (!opening) return null;
    const wall = wallMap.get(opening.wallId);
    const wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) return null;
    const ox = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const oy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(
      wallGeo,
      ox,
      oy,
      compiled.spec.rooms,
      boundsCenter
    );
    const dim = getOpeningDimensions(opening, standards);
    const floorElevMm = interiorRoom?.floorElevationMm ?? 0;
    return {
      opening,
      wall,
      wallGeo,
      ox,
      oy,
      inwardNormal,
      dim,
      floorElevMm,
      rotationY: facingToRotationY(inwardNormal[0], inwardNormal[1]),
    };
  };

  const ensureCameraRig = (cam: SecurityCameraState, initialPower: number): SecurityCameraRig => {
    const existing = cameraRigs.get(cam.id);
    const floorY = mm(roomMap.get(cam.roomId)?.floorElevationMm ?? 0);
    const sectorY = floorY + 0.045;
    const podY = cam.itemId ? 2.25 : 2.05;

    if (existing) {
      if (
        existing.fovDeg !== cam.fovDeg ||
        existing.rangeMm !== cam.rangeMm ||
        existing.sectorY !== sectorY
      ) {
        existing.fovDeg = cam.fovDeg;
        existing.rangeMm = cam.rangeMm;
        existing.sectorY = sectorY;
        existing.sectorMesh.position.y = sectorY;
        existing.lastClippedYawKey = '';
      }
      return existing;
    }

    const g = new THREE.Group();
    g.name = `sec_cam_${cam.id}`;
    g.position.set(mm(cam.positionMm[0]), 0, mm(cam.positionMm[1]));
    g.userData = {
      selectableType: 'smart_device',
      deviceKind: 'camera' as SmartInteractiveKind,
      entityId: cam.id,
      ...(cam.itemId ? { itemId: cam.itemId } : {}),
    };

    const panGroup = new THREE.Group();
    panGroup.rotation.y = THREE.MathUtils.degToRad(cam.facingDeg);
    g.add(panGroup);

    if (!cam.itemId) {
      // 示范户型自带独立摄像头机身；真实点位投影时由 sceneCompiler 的 smart_camera 呈现机身
      const collarMesh = new THREE.Mesh(camPodCollarGeo, camPodBodyMat);
      collarMesh.position.set(0, podY + 0.03, 0);
      panGroup.add(collarMesh);

      const lensBodyMesh = new THREE.Mesh(camPodLensGeo, camPodLensMat);
      lensBodyMesh.position.set(0, podY, 0.024);
      panGroup.add(lensBodyMesh);

      const accentRingMesh = new THREE.Mesh(camPodAccentRingGeo, camPodAccentMat);
      accentRingMesh.position.set(0, podY, 0.062);
      panGroup.add(accentRingMesh);
    }

    // 隐形点击热球，保证俯视全景下也能一击即中
    const camHitMesh = new THREE.Mesh(camHitGeo, invisibleHitMat);
    camHitMesh.layers.set(2);
    camHitMesh.position.set(0, podY, 0.01);
    panGroup.add(camHitMesh);

    const podMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xe2e5ea,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const ledMesh = new THREE.Mesh(camPodLedGeo, podMat);
    ledMesh.position.set(0, podY, 0.072);
    ledMesh.scale.setScalar(1.0);
    ledMesh.renderOrder = 8;
    panGroup.add(ledMesh);

    const podRingMesh = new THREE.Mesh(camPodRingGeo, podMat);
    podRingMesh.position.set(0, podY + 0.02, 0);
    podRingMesh.visible = false;
    podRingMesh.raycast = () => {};
    podRingMesh.renderOrder = 8;
    panGroup.add(podRingMesh);

    // 地面光学渐变 3D 巡航扇区（镜头近端清透凝聚 -> 远端自然羽化归零，彻底告别死板平涂绿三角）
    const initialPoly = clipCameraFovPolygonToWalls({
      originMm: cam.positionMm,
      facingDeg: cam.facingDeg,
      fovDeg: cam.fovDeg,
      rangeMm: cam.rangeMm,
      walls: compiled.spec.walls,
      openings: compiled.spec.openings,
      standards: compiled.standards,
    });
    const sectorGeo = trackGeo(
      buildClippedCameraSectorGeometry(initialPoly, cam.positionMm, cam.rangeMm)
    );
    const sectorMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(cameraFovGradTex ? { map: cameraFovGradTex } : {}),
        color: 0x059669,
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    const sectorMesh = new THREE.Mesh(sectorGeo, sectorMat);
    sectorMesh.position.set(0, sectorY, 0);
    sectorMesh.renderOrder = 8;
    sectorMesh.visible = false;
    sectorMesh.raycast = () => {};
    g.add(sectorMesh);

    // 机头 (y=podY) 下投到地面实墙裁切边界的极细银翠视锥棱线
    const coneGeo = trackGeo(
      buildClippedCameraConeLinesGeometry(initialPoly, cam.positionMm, podY, sectorY)
    );
    const coneLineMat = trackMat(
      new THREE.LineBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const coneLines = new THREE.LineSegments(coneGeo, coneLineMat);
    coneLines.renderOrder = 9;
    coneLines.visible = false;
    coneLines.raycast = () => {};
    g.add(coneLines);

    // 动态往复极细羽化扫光片 + 极细光学弧线（随摄像头巡航轻盈扫过）
    const rangeM = Math.max(1.2, mm(cam.rangeMm) * 0.84);
    const sweepPivot = new THREE.Group();
    sweepPivot.position.set(0, sectorY + 0.014, 0);
    sweepPivot.visible = false;
    const sweepBeamGeo = trackGeo(new THREE.PlaneGeometry(0.052, rangeM));
    sweepBeamGeo.rotateX(-Math.PI / 2);
    sweepBeamGeo.translate(0, 0, rangeM * 0.5);
    const sweepMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(opticalSweepBeamTex ? { map: opticalSweepBeamTex } : {}),
        color: 0x10b981,
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      })
    );
    const sweepBeamMesh = new THREE.Mesh(sweepBeamGeo, sweepMat);
    sweepBeamMesh.renderOrder = 9;
    sweepBeamMesh.raycast = () => {};
    sweepPivot.add(sweepBeamMesh);
    panGroup.add(sweepPivot);

    const fovRad = THREE.MathUtils.degToRad(Math.max(24, Math.min(130, cam.fovDeg)));
    const arcGeo = trackGeo(
      new THREE.RingGeometry(
        Math.max(0.5, rangeM * 0.915),
        Math.max(0.54, rangeM * 0.935),
        32,
        1,
        Math.PI * 0.5 - fovRad * 0.5,
        fovRad
      )
    );
    arcGeo.rotateX(-Math.PI / 2);
    const groundArcMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0,
        blending: THREE.NormalBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      })
    );
    const groundArcMesh = new THREE.Mesh(arcGeo, groundArcMat);
    groundArcMesh.position.set(0, sectorY + 0.012, 0);
    groundArcMesh.renderOrder = 9;
    groundArcMesh.visible = false;
    groundArcMesh.raycast = () => {};
    panGroup.add(groundArcMesh);

    const initialClippedRadiiM = initialPoly
      .slice(1)
      .map((pt) => mm(Math.hypot(pt[0] - cam.positionMm[0], pt[1] - cam.positionMm[1])));

    securityGroup.add(g);
    const rig: SecurityCameraRig = {
      id: cam.id,
      itemId: cam.itemId,
      group: g,
      panGroup,
      podMat,
      podRingMesh,
      sectorMesh,
      sectorMat,
      coneLines,
      coneLineMat,
      sweepPivot,
      sweepBeamMesh,
      sweepMat,
      groundArcMesh,
      groundArcMat,
      clippedRadiiM: initialClippedRadiiM,
      sweepBaseRangeM: rangeM,
      fovDeg: cam.fovDeg,
      rangeMm: cam.rangeMm,
      sectorY,
      podY,
      lastClippedYawKey: `${Math.round(cam.facingDeg)}:${cam.positionMm[0]}:${cam.positionMm[1]}`,
      currentPower: initialPower,
      currentColor: new THREE.Color(0x059669),
    };
    cameraRigs.set(cam.id, rig);
    return rig;
  };

  const ensureLockRig = (
    lock: SmartLockState,
    cutWallIds: Set<string>
  ): SecurityLockRig | null => {
    const existing = lockRigs.get(lock.id);
    if (existing) return existing;
    const pose = resolveOpeningPose(lock.openingId);
    if (!pose) return null;

    const hingeAt = pose.opening.hingeAt ?? 'start';
    const latchSign = hingeAt === 'start' ? 1 : -1;
    const latchAlongMm = latchSign * Math.max(120, pose.dim.width * 0.34);
    const outOffMm = pose.wallGeo.thickness * 0.5 + 36;
    const baseX = mm(
      pose.ox + pose.wallGeo.tx * latchAlongMm + pose.inwardNormal[0] * outOffMm
    );
    const baseZ = mm(
      pose.oy + pose.wallGeo.ty * latchAlongMm + pose.inwardNormal[1] * outOffMm
    );
    const floorY = mm(pose.floorElevMm);
    const initialY = floorY + (cutWallIds.has(pose.wall.id) ? 0.5 : 1.04);

    const g = new THREE.Group();
    g.name = `sec_lock_${lock.id}`;
    g.position.set(baseX, initialY, baseZ);
    g.rotation.y = pose.rotationY;
    g.userData = {
      selectableType: 'smart_device',
      deviceKind: 'lock' as SmartInteractiveKind,
      entityId: lock.id,
    };

    // 真实极简智能门锁机身 + 银色指纹环 + 隐形点击热区（告别悬浮霓虹绿环！）
    const bodyMesh = new THREE.Mesh(lockBodyGeo, lockEscutcheonMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    g.add(bodyMesh);

    const fpRing = new THREE.Mesh(lockFpRingGeo, camPodAccentMat);
    fpRing.position.set(0, 0.036, 0.014);
    g.add(fpRing);

    const lockHitMesh = new THREE.Mesh(lockHitGeo, invisibleHitMat);
    lockHitMesh.layers.set(2);
    g.add(lockHitMesh);

    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x059669,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const ringMesh = new THREE.Mesh(lockRingGeo, ringMat);
    ringMesh.position.set(0, floorY - initialY + 0.036, 0.38);
    ringMesh.visible = false;
    ringMesh.raycast = () => {};
    ringMesh.renderOrder = 9;
    g.add(ringMesh);

    const outerWaveMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x059669,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const outerWaveMesh = new THREE.Mesh(lockOuterWaveGeo, outerWaveMat);
    outerWaveMesh.position.set(0, floorY - initialY + 0.034, 0.38);
    outerWaveMesh.visible = false;
    outerWaveMesh.raycast = () => {};
    outerWaveMesh.renderOrder = 9;
    g.add(outerWaveMesh);

    // 门锁顶部极细状态灯缝（已锁=翡翠青绿/柔白 / 未锁=琥珀橙 / 告警=红）
    const dotMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: lock.locked ? 0xdde0e5 : 0xf59e0b,
        transparent: true,
        opacity: lock.locked ? 0.62 : 0.92,
        depthWrite: false,
      })
    );
    const dotMesh = new THREE.Mesh(lockLedSlitGeo, dotMat);
    dotMesh.position.set(0, 0.095, 0.014);
    dotMesh.renderOrder = 8;
    g.add(dotMesh);

    securityGroup.add(g);
    const rig: SecurityLockRig = {
      id: lock.id,
      wallId: pose.wall.id,
      group: g,
      ringMesh,
      ringMat,
      outerWaveMesh,
      outerWaveMat,
      dotMat,
      baseX,
      baseZ,
      floorY,
      currentColor: new THREE.Color(lock.locked ? 0xdde0e5 : 0xf59e0b),
    };
    lockRigs.set(lock.id, rig);
    return rig;
  };

  const ensureContactRig = (
    contact: DoorWindowSensorState,
    cutWallIds: Set<string>,
    cutHeightMm: number
  ): SecurityContactRig | null => {
    const existing = contactRigs.get(contact.id);
    if (existing) return existing;
    const pose = resolveOpeningPose(contact.openingId);
    if (!pose) return null;

    const outOffMm = pose.wallGeo.thickness * 0.5 + 16;
    const baseX = mm(pose.ox + pose.inwardNormal[0] * outOffMm);
    const baseZ = mm(pose.oy + pose.inwardNormal[1] * outOffMm);
    const floorY = mm(pose.floorElevMm);
    const openingTopMm = pose.dim.sillHeight + pose.dim.height;
    const fullY = Math.max(floorY + 0.5, mm(openingTopMm) - 0.04);
    const initialY = cutWallIds.has(pose.wall.id)
      ? Math.min(fullY, mm(cutHeightMm) + 0.04)
      : fullY;

    const g = new THREE.Group();
    g.name = `sec_contact_${contact.id}`;
    g.position.set(baseX, initialY, baseZ);
    g.rotation.y = pose.rotationY;
    g.userData = {
      selectableType: 'smart_device',
      deviceKind: 'contact' as SmartInteractiveKind,
      entityId: contact.id,
    };

    // 真实极简白色门窗磁传感器对（主传感块 + 磁条 + 隐形点击热区，绝不再是发绿胶囊！）
    const mainBlock = new THREE.Mesh(contactMainGeo, sensorWhiteMat);
    mainBlock.position.set(-0.012, 0, 0);
    g.add(mainBlock);

    const magBlock = new THREE.Mesh(contactMagGeo, sensorWhiteMat);
    magBlock.position.set(0.032, 0, 0);
    g.add(magBlock);

    const contactHit = new THREE.Mesh(contactHitGeo, invisibleHitMat);
    contactHit.layers.set(2);
    g.add(contactHit);

    const barMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd4d7dc,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      })
    );
    const barMesh = new THREE.Mesh(contactLedGeo, barMat);
    barMesh.position.set(-0.012, 0, 0.008);
    barMesh.renderOrder = 8;
    g.add(barMesh);

    // 离家布防周界极细激光光丝 + 两端微型光珠（优雅精致，告别粗大色块！）
    const perimeterMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x059669,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const perimeterGroup = new THREE.Group();
    perimeterGroup.position.set(0, 0.028, 0.014);
    perimeterGroup.visible = false;

    const perimeterLine = new THREE.Mesh(contactPerimeterGeo, perimeterMat);
    perimeterLine.raycast = () => {};
    perimeterLine.renderOrder = 9;
    perimeterGroup.add(perimeterLine);

    const beadLeft = new THREE.Mesh(contactBeadGeo, perimeterMat);
    beadLeft.position.set(-0.23, 0, 0);
    beadLeft.raycast = () => {};
    beadLeft.renderOrder = 9;
    perimeterGroup.add(beadLeft);

    const beadRight = new THREE.Mesh(contactBeadGeo, perimeterMat);
    beadRight.position.set(0.23, 0, 0);
    beadRight.raycast = () => {};
    beadRight.renderOrder = 9;
    perimeterGroup.add(beadRight);

    g.add(perimeterGroup);

    const warnRingMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const warnRingMesh = new THREE.Mesh(contactWarnRingGeo, warnRingMat);
    warnRingMesh.renderOrder = 8;
    warnRingMesh.visible = false;
    warnRingMesh.raycast = () => {};
    g.add(warnRingMesh);

    securityGroup.add(g);
    const rig: SecurityContactRig = {
      id: contact.id,
      wallId: pose.wall.id,
      group: g,
      barMat,
      perimeterGroup,
      perimeterMat,
      warnRingMesh,
      warnRingMat,
      baseX,
      baseZ,
      fullY,
      currentColor: new THREE.Color(contact.open ? 0xef4444 : 0xd4d7dc),
    };
    contactRigs.set(contact.id, rig);
    return rig;
  };

  const ensureHazardRig = (
    hazard: HazardSensorState,
    initialTrig: number
  ): SecurityHazardRig | null => {
    const existing = hazardRigs.get(hazard.id);
    if (existing) return existing;
    const rm = roomMetricMap.get(hazard.roomId);
    if (!rm) return null;
    const roomSpec = roomMap.get(hazard.roomId);
    const floorY = mm(roomSpec?.floorElevationMm ?? 0);
    const isSmoke = hazard.kind === 'smoke';
    const sensorY = isSmoke ? 2.32 : 0.008;

    const g = new THREE.Group();
    g.name = `sec_hazard_${hazard.id}`;
    g.position.set(mm(rm.centroidMm[0]), floorY, mm(rm.centroidMm[1]));
    g.userData = {
      selectableType: 'smart_device',
      deviceKind: 'hazard' as SmartInteractiveKind,
      entityId: hazard.id,
    };

    // 真实极简智能传感器硬件（水浸贴地陶瓷白圆饼 / 烟感吸顶陶瓷白圆盘，彻底取消奇异浮空绿球！）
    const bodyMesh = new THREE.Mesh(isSmoke ? smokeBodyGeo : leakBodyGeo, sensorWhiteMat);
    bodyMesh.position.set(0, sensorY, 0);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    g.add(bodyMesh);

    const trimRing = new THREE.Mesh(
      isSmoke ? smokeVentGeo : leakRingGeo,
      isSmoke ? sensorDarkVentMat : camPodAccentMat
    );
    trimRing.position.set(0, isSmoke ? sensorY - 0.011 : sensorY + 0.009, 0);
    g.add(trimRing);

    const hitMesh = new THREE.Mesh(hazardHitGeo, invisibleHitMat);
    hitMesh.layers.set(2);
    hitMesh.position.set(0, isSmoke ? sensorY : 0.04, 0);
    g.add(hitMesh);

    // 极细 6mm 状态针点：常态熄灭为微银白（零绿点！），仅告警触发时亮红闪烁
    const dotMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xd8dce0,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
    );
    const dotMesh = new THREE.Mesh(hazardPinLedGeo, dotMat);
    dotMesh.position.set(0, isSmoke ? sensorY - 0.014 : sensorY + 0.011, 0);
    dotMesh.renderOrder = 8;
    g.add(dotMesh);

    const columnMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(hazardColumnTex ? { map: hazardColumnTex } : {}),
        color: 0xef4444,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const columnMesh = new THREE.Mesh(hazardColumnGeo, columnMat);
    columnMesh.position.set(0, 1.12, 0);
    columnMesh.renderOrder = 9;
    columnMesh.visible = false;
    columnMesh.raycast = () => {};
    g.add(columnMesh);

    const alarmRings: SecurityHazardRig['alarmRings'] = [];
    for (let k = 0; k < 2; k++) {
      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        })
      );
      const mesh = new THREE.Mesh(hazardRingGeo, mat);
      mesh.position.set(0, 0.032 + k * 0.001, 0);
      mesh.renderOrder = 8;
      mesh.visible = false;
      mesh.raycast = () => {};
      g.add(mesh);
      alarmRings.push({ mesh, material: mat, phaseOffset: k * 0.5 });
    }

    const alarmLight = new THREE.PointLight(0xef4444, 0, 5.8, 1.6);
    alarmLight.castShadow = false;
    alarmLight.position.set(0, 1.25, 0);
    alarmLight.visible = false;
    g.add(alarmLight);

    securityGroup.add(g);
    const rig: SecurityHazardRig = {
      id: hazard.id,
      roomId: hazard.roomId,
      kind: hazard.kind,
      group: g,
      dotMesh,
      dotMat,
      columnMesh,
      columnMat,
      alarmRings,
      alarmLight,
      floorY,
      currentTriggerLevel: initialTrig,
    };
    hazardRigs.set(hazard.id, rig);
    return rig;
  };

  // =========================================================================
  // 10. 功能驱动智能家电与机电设备 3D 特效层 (fx_device_specials)
  // =========================================================================
  const deviceSpecialsGroup = new THREE.Group();
  deviceSpecialsGroup.name = 'fx_device_specials';
  root.add(deviceSpecialsGroup);

  const deviceSpecialRigs: DeviceSpecialRig[] = [];
  const sharedPanelLedGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.007, 0.004));
  const sharedPanelRippleGeo = trackGeo(new THREE.RingGeometry(0.018, 0.026, 16));
  const sharedToiletDotGeo = trackGeo(new THREE.SphereGeometry(0.011, 6, 5));
  const sharedShowerValveRingGeo = trackGeo(new THREE.RingGeometry(0.014, 0.022, 14));
  const sharedWispGeo = trackGeo(new THREE.PlaneGeometry(0.085, 0.28));

  // 官网 heroMode 跳过微观 1-2px 级装饰子特效（开关微小 LED/花洒微环/油烟机微汽），压降 ~120 Draw Calls
  for (let idx = 0; !heroMode && idx < compiled.resolvedItems.length; idx++) {
    const resolved = compiled.resolvedItems[idx];
    const assetId = resolved.asset.id;
    const wM = mm(resolved.size.width);
    const dM = mm(resolved.size.depth);
    const hM = mm(resolved.size.height);
    const frontZ = resolved.asset.pivotZ === 'back' ? dM : dM * 0.5;
    const hostWallId =
      resolved.spec.placement.mode === 'wall_attach'
        ? resolved.spec.placement.wallId
        : undefined;
    const roomFloorElevMm =
      (resolved.spec.roomId ? roomMap.get(resolved.spec.roomId)?.floorElevationMm : undefined) ?? 0;
    const bottomMm =
      resolved.asset.pivotY === 'center'
        ? resolved.elevationMm - resolved.size.height * 0.5
        : resolved.asset.pivotY === 'top'
          ? resolved.elevationMm - resolved.size.height
          : resolved.elevationMm;

    if (assetId === 'fridge_double') {
      const g = new THREE.Group();
      g.name = `fx_fridge_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      const seamGeo = trackGeo(new THREE.BoxGeometry(0.008, hM * 0.78, 0.004));
      const seamMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xebeae6,
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
        })
      );
      const seamMesh = new THREE.Mesh(seamGeo, seamMat);
      seamMesh.position.set(0, hM * 0.49, frontZ + 0.004);
      seamMesh.renderOrder = 4;
      g.add(seamMesh);

      const freshBarGeo = trackGeo(new THREE.BoxGeometry(wM * 0.44, 0.008, 0.004));
      const freshBarMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xf2f0eb,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        })
      );
      const freshBarMesh = new THREE.Mesh(freshBarGeo, freshBarMat);
      freshBarMesh.position.set(0, hM * 0.89, frontZ + 0.004);
      freshBarMesh.renderOrder = 4;
      g.add(freshBarMesh);

      let floorGlowMesh: THREE.Mesh | null = null;
      let floorGlowMat: THREE.MeshBasicMaterial | null = null;
      if (radialGlowTex) {
        const glowGeo = trackGeo(new THREE.PlaneGeometry(wM * 1.35, 0.72));
        floorGlowMat = trackMat(
          new THREE.MeshBasicMaterial({
            map: radialGlowTex,
            color: 0xe8e6e1,
            transparent: true,
            opacity: 0.08,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3,
          })
        );
        floorGlowMesh = new THREE.Mesh(glowGeo, floorGlowMat);
        floorGlowMesh.rotation.x = -Math.PI / 2;
        floorGlowMesh.position.set(0, 0.014, frontZ + 0.14);
        floorGlowMesh.renderOrder = 3;
        g.add(floorGlowMesh);
      }

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'fridge_double',
        group: g,
        seamMat,
        freshBarMat,
        floorGlowMesh,
        floorGlowMat,
      });
      continue;
    }

    if (assetId === 'washer_dryer') {
      const g = new THREE.Group();
      g.name = `fx_washer_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      // 精准对齐真 washer_dryer.glb 滚筒门心 462.2mm（0.5438 * h）与玻璃前缘
      const drumY = hM * 0.5438;
      const drumR = Math.min(wM, hM) * 0.285;

      const haloGeo = trackGeo(new THREE.RingGeometry(drumR * 0.89, drumR * 0.93, 48));
      const haloMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe8dfd0,
          transparent: true,
          opacity: 0.3,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.name = `fx_washer_halo_${resolved.spec.id}`;
      haloMesh.position.set(0, drumY, frontZ + 0.004);
      haloMesh.renderOrder = 4;
      g.add(haloMesh);

      const arcGeo = trackGeo(
        new THREE.RingGeometry(drumR * 0.88, drumR * 0.94, 32, 1, 0, Math.PI * 0.58)
      );
      const arcMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe2e6ec,
          transparent: true,
          opacity: 0.52,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const arcMesh = new THREE.Mesh(arcGeo, arcMat);
      arcMesh.name = `fx_washer_arc_${resolved.spec.id}`;
      arcMesh.position.set(0, drumY, frontZ + 0.006);
      arcMesh.renderOrder = 5;
      g.add(arcMesh);

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'washer_dryer',
        itemId: resolved.spec.id,
        group: g,
        haloMat,
        arcMesh,
        arcMat,
        phaseOffset: idx * 0.41,
      });
      continue;
    }

    if (assetId === 'air_purifier') {
      const g = new THREE.Group();
      g.name = `fx_purifier_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      // 精准贴合巴慕达 air_purifier.glb（preserveAspect 机身半宽 ≈ 0.1845*h = 118.1mm，顶沿实测高度 639.492mm，顶面格栅半径 ≈ 101.6mm）
      const bodyHalfM = Math.min(wM * 0.5, dM * 0.5, hM * 0.1845);
      const grilleR = Math.min(bodyHalfM * 0.86, hM * 0.159);
      const topY = hM - 0.0003;

      // 紧贴真实机身顶面 y = hM - 0.0003（639.7mm，距实测 639.492mm 顶沿间隙仅 0.208mm < 0.5mm，零穿模、零外伸）的扁平翡翠 AQI 顶环
      const aqiRingGeo = trackGeo(new THREE.RingGeometry(grilleR * 0.93, grilleR * 1.02, 32));
      aqiRingGeo.rotateX(-Math.PI / 2);
      const aqiRingMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x10b981,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const aqiRingMesh = new THREE.Mesh(aqiRingGeo, aqiRingMat);
      aqiRingMesh.name = `fx_purifier_aqi_ring_${resolved.spec.id}`;
      aqiRingMesh.position.set(0, topY, 0);
      aqiRingMesh.renderOrder = 6;
      g.add(aqiRingMesh);

      // 前置 OLED PM2.5 状态微点（紧贴巴慕达真实前表面，不悬空）
      const oledDotGeo = trackGeo(new THREE.CircleGeometry(bodyHalfM * 0.14, 12));
      const oledDotMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
      );
      const oledDotMesh = new THREE.Mesh(oledDotGeo, oledDotMat);
      oledDotMesh.position.set(0, hM * 0.78, bodyHalfM + 0.002);
      oledDotMesh.renderOrder = 6;
      g.add(oledDotMesh);

      let topGlowMat: THREE.MeshBasicMaterial | null = null;
      if (radialGlowTex) {
        topGlowMat = trackMat(
          new THREE.MeshBasicMaterial({
            map: radialGlowTex,
            color: 0x34d399,
            transparent: true,
            opacity: 0.22,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const topGlowGeo = trackGeo(new THREE.PlaneGeometry(bodyHalfM * 1.92, bodyHalfM * 1.92));
        topGlowGeo.rotateX(-Math.PI / 2);
        const topGlowMesh = new THREE.Mesh(topGlowGeo, topGlowMat);
        topGlowMesh.position.set(0, topY + 0.001, 0);
        topGlowMesh.renderOrder = 5;
        g.add(topGlowMesh);
      }

      // 顶部 4 道螺旋上升层流洁净气流丝带（从真实顶面格栅内部升起）
      const streams: AirPurifierStreamSlot[] = [];
      for (let sIdx = 0; sIdx < 4; sIdx++) {
        const sMat = trackMat(
          new THREE.MeshBasicMaterial({
            ...(verticalWispTex ? { map: verticalWispTex } : {}),
            color: 0x67e8f9,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const sMesh = new THREE.Mesh(sharedWispGeo, sMat);
        sMesh.position.set(0, topY + 0.08, 0);
        sMesh.renderOrder = 6;
        g.add(sMesh);
        streams.push({
          mesh: sMesh,
          material: sMat,
          angleOffset: (sIdx * Math.PI) / 2,
          phaseOffset: sIdx * 0.25,
        });
      }

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'air_purifier',
        itemId: resolved.spec.id,
        group: g,
        aqiRingMat,
        oledDotMat,
        topGlowMat,
        streams,
        topY,
        radiusM: grilleR,
        phaseOffset: idx * 0.37,
      });
      continue;
    }

    if (assetId === 'range_hood') {
      const g = new THREE.Group();
      g.name = `fx_hood_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      // 底部照明灯带（贴合烟机底面下沿，避免被实体集烟罩几何体遮挡）
      const ledGeo = trackGeo(new THREE.BoxGeometry(wM * 0.72, 0.006, 0.028));
      const ledMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfef3c7,
          transparent: true,
          opacity: 0.8,
          depthWrite: false,
        })
      );
      const ledMesh = new THREE.Mesh(ledGeo, ledMat);
      ledMesh.position.set(0, -0.003, dM * 0.24);
      ledMesh.renderOrder = 4;
      g.add(ledMesh);

      // 前沿下缘微亮灯条（y = itemBottom + 0.01）
      const frontLipGeo = trackGeo(new THREE.BoxGeometry(wM * 0.44, 0.006, 0.004));
      const frontLipMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xfde68a,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
        })
      );
      const frontLipMesh = new THREE.Mesh(frontLipGeo, frontLipMat);
      frontLipMesh.position.set(0, 0.01, frontZ + 0.003);
      frontLipMesh.renderOrder = 4;
      g.add(frontLipMesh);

      const stoveTopLocalY = mm(
        roomFloorElevMm + standards.ergonomics.kitchenCounterHeight - resolved.elevationMm
      );
      const travelH = clamp(-stoveTopLocalY, 0.28, 0.92);

      let cooktopGlowMesh: THREE.Mesh | null = null;
      let cooktopGlowMat: THREE.MeshBasicMaterial | null = null;
      if (radialGlowTex) {
        const cGlowGeo = trackGeo(new THREE.PlaneGeometry(wM * 0.85, dM * 0.9));
        cooktopGlowMat = trackMat(
          new THREE.MeshBasicMaterial({
            map: radialGlowTex,
            color: 0xfde68a,
            transparent: true,
            opacity: 0.16,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3,
          })
        );
        cooktopGlowMesh = new THREE.Mesh(cGlowGeo, cooktopGlowMat);
        cooktopGlowMesh.rotation.x = -Math.PI / 2;
        cooktopGlowMesh.position.set(0, -travelH + 0.016, dM * 0.54);
        cooktopGlowMesh.renderOrder = 4;
        g.add(cooktopGlowMesh);
      }

      const wisps: RangeHoodWispSlot[] = [];
      const xFactors = [-0.21, -0.07, 0.07, 0.21];
      const yAngles = [-0.46, -0.15, 0.15, 0.46];
      for (let wIdx = 0; wIdx < xFactors.length; wIdx++) {
        const wispMat = trackMat(
          new THREE.MeshBasicMaterial({
            ...(verticalWispTex ? { map: verticalWispTex } : {}),
            color: 0xe2e8f0,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const wispMesh = new THREE.Mesh(sharedWispGeo, wispMat);
        const bx = wM * xFactors[wIdx];
        wispMesh.position.set(bx, -travelH * 0.5, dM * 0.52);
        wispMesh.rotation.y = yAngles[wIdx];
        wispMesh.renderOrder = 5;
        g.add(wispMesh);
        wisps.push({
          mesh: wispMesh,
          material: wispMat,
          baseX: bx,
          phaseOffset: wIdx * 0.25,
        });
      }

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'range_hood',
        itemId: resolved.spec.id,
        group: g,
        hostWallId,
        bottomMm,
        ledMat,
        frontLipMat,
        cooktopGlowMesh,
        cooktopGlowMat,
        wisps,
        travelH,
      });
      continue;
    }

    if (assetId === 'toilet_standard') {
      const g = new THREE.Group();
      g.name = `fx_toilet_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      const tankD = Math.min(180, resolved.size.depth * 0.27);
      const seatH = Math.min(410, resolved.size.height * 0.56);

      let floorHaloMesh: THREE.Mesh | null = null;
      let floorHaloMat: THREE.MeshBasicMaterial | null = null;
      if (radialGlowTex) {
        const haloGeo = trackGeo(new THREE.PlaneGeometry(wM * 1.65, dM * 1.15));
        floorHaloMat = trackMat(
          new THREE.MeshBasicMaterial({
            map: radialGlowTex,
            color: 0xfde68a,
            transparent: true,
            opacity: 0.2,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -3,
          })
        );
        floorHaloMesh = new THREE.Mesh(haloGeo, floorHaloMat);
        floorHaloMesh.rotation.x = -Math.PI / 2;
        floorHaloMesh.position.set(0, 0.015, dM * 0.56);
        floorHaloMesh.renderOrder = 3;
        g.add(floorHaloMesh);
      }

      const seatDotMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe8eae6,
          transparent: true,
          opacity: 0.68,
          depthWrite: false,
        })
      );
      const seatDotMesh = new THREE.Mesh(sharedToiletDotGeo, seatDotMat);
      seatDotMesh.position.set(
        mm(resolved.size.width * 0.44) + 0.006,
        mm(seatH - 12),
        mm(tankD + 55)
      );
      seatDotMesh.renderOrder = 4;
      g.add(seatDotMesh);

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'toilet_standard',
        group: g,
        roomId: resolved.spec.roomId ?? '',
        floorHaloMesh,
        floorHaloMat,
        seatDotMat,
        phaseOffset: idx * 0.53,
      });
      continue;
    }

    if (assetId === 'shower_set') {
      const g = new THREE.Group();
      g.name = `fx_shower_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      const valveSpan = Math.min(resolved.size.width, 250);
      const escX = Math.min(75, valveSpan * 0.34);
      const showerR = Math.min(resolved.size.width * 0.4, resolved.size.depth * 0.31, 108);
      const showerZ = Math.min(
        resolved.size.depth - showerR,
        Math.max(54 + showerR + 30, 240)
      );
      const discY = resolved.size.height - 62;
      const discBottomY = mm(discY - 12);
      const floorLocalY = mm(roomFloorElevMm - resolved.elevationMm);
      const fallHeight = Math.max(0.65, discBottomY - (floorLocalY + 0.08));

      const mistConeGeo = trackGeo(
        new THREE.CylinderGeometry(
          mm(showerR * 0.84),
          mm(showerR * 1.56),
          fallHeight,
          24,
          1,
          true
        )
      );
      const mistConeMat = trackMat(
        new THREE.MeshBasicMaterial({
          ...(showerMistTex ? { map: showerMistTex } : {}),
          color: 0xf3efe8,
          transparent: true,
          opacity: 0.11,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const mistConeMesh = new THREE.Mesh(mistConeGeo, mistConeMat);
      mistConeMesh.position.set(0, discBottomY - fallHeight * 0.5, mm(showerZ));
      mistConeMesh.renderOrder = 5;
      g.add(mistConeMesh);

      const shimmerRingGeo = trackGeo(
        new THREE.RingGeometry(mm(showerR * 0.58), mm(showerR * 1.05), 24)
      );
      shimmerRingGeo.rotateX(-Math.PI / 2);
      const shimmerRings: ShowerShimmerRingSlot[] = [];
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const sMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xf3efe8,
            transparent: true,
            opacity: 0.1,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const sMesh = new THREE.Mesh(shimmerRingGeo, sMat);
        sMesh.position.set(0, discBottomY - fallHeight * 0.4, mm(showerZ));
        sMesh.renderOrder = 5;
        g.add(sMesh);
        shimmerRings.push({
          mesh: sMesh,
          material: sMat,
          phaseOffset: sIdx * 0.5,
        });
      }

      const valveRingMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe4e8ec,
          transparent: true,
          opacity: 0.58,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const valveRingMesh = new THREE.Mesh(sharedShowerValveRingGeo, valveRingMat);
      valveRingMesh.position.set(mm(escX), 0.025, 0.073);
      valveRingMesh.renderOrder = 4;
      g.add(valveRingMesh);

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'shower_set',
        group: g,
        hostWallId,
        bottomMm,
        mistConeMat,
        shimmerRings,
        discBottomY,
        fallHeight,
        valveRingMat,
        phaseOffset: idx * 0.37,
      });
      continue;
    }

    if (assetId === 'distribution_box' || assetId === 'weak_current_box') {
      const isWeak = assetId === 'weak_current_box';
      const g = new THREE.Group();
      g.name = `fx_panel_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      const ledY = isWeak ? hM * 0.8 : hM * 0.56;
      const ledColors = [0xdde0e5, 0xeae8e2, 0xdde0e5];
      const ledXs = [-0.036, 0, 0.036];
      const ledMats: THREE.MeshBasicMaterial[] = [];

      for (let b = 0; b < 3; b++) {
        const ledMat = trackMat(
          new THREE.MeshBasicMaterial({
            color: ledColors[b],
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          })
        );
        const ledMesh = new THREE.Mesh(sharedPanelLedGeo, ledMat);
        ledMesh.position.set(ledXs[b], ledY, frontZ + 0.004);
        ledMesh.renderOrder = 4;
        g.add(ledMesh);
        ledMats.push(ledMat);
      }

      const rippleMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe2e5ea,
          transparent: true,
          opacity: 0.14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const rippleMesh = new THREE.Mesh(sharedPanelRippleGeo, rippleMat);
      rippleMesh.position.set(0, isWeak ? hM * 0.46 : hM * 0.34, frontZ + 0.005);
      rippleMesh.renderOrder = 5;
      g.add(rippleMesh);

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'panel_box',
        group: g,
        hostWallId,
        bottomMm,
        ledMats,
        rippleMesh,
        rippleMat,
        phaseOffset: idx * 0.31,
      });
      continue;
    }

    if (
      assetId === 'smart_control_panel' ||
      assetId === 'smart_panel_10' ||
      assetId === 'smart_panel_4'
    ) {
      const g = new THREE.Group();
      g.name = `fx_screen_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      const isTenInch = assetId === 'smart_panel_10';
      const screenW = wM * (isTenInch ? 0.84 : 0.78);
      const screenH = hM * (isTenInch ? 0.8 : 0.74);
      const screenMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const screenGeo = trackGeo(new THREE.PlaneGeometry(screenW, screenH));
      const screenMesh = new THREE.Mesh(screenGeo, screenMat);
      screenMesh.position.set(0, hM * (isTenInch ? 0.015 : 0.02), frontZ + 0.0038);
      screenMesh.renderOrder = 5;
      g.add(screenMesh);

      const accentMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.56,
          depthWrite: false,
        })
      );
      const accentGeo = trackGeo(
        new THREE.BoxGeometry(screenW * (isTenInch ? 0.42 : 0.54), 0.0055, 0.0025)
      );
      const accentMesh = new THREE.Mesh(accentGeo, accentMat);
      accentMesh.position.set(-screenW * 0.14, screenH * 0.28, frontZ + 0.0046);
      accentMesh.renderOrder = 6;
      g.add(accentMesh);

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'smart_screen',
        group: g,
        roomId: resolved.spec.roomId ?? '',
        hostWallId,
        bottomMm,
        screenMat,
        accentMat,
        phaseOffset: idx * 0.29,
      });
      continue;
    }

    const switchLayouts: Record<
      string,
      { barWidthRatio: number; points: Array<[number, number]> }
    > = {
      switch_single: { barWidthRatio: 0.42, points: [[0, -0.24]] },
      switch_double: {
        barWidthRatio: 0.24,
        points: [
          [-0.195, -0.24],
          [0.195, -0.24],
        ],
      },
      switch_triple: {
        barWidthRatio: 0.16,
        points: [
          [-0.27, -0.24],
          [0, -0.24],
          [0.27, -0.24],
        ],
      },
      switch_quad: {
        barWidthRatio: 0.18,
        points: [
          [-0.2, 0.105],
          [0.2, 0.105],
          [-0.2, -0.295],
          [0.2, -0.295],
        ],
      },
    };
    const switchLayout = switchLayouts[assetId];
    if (switchLayout) {
      const g = new THREE.Group();
      g.name = `fx_switch_${resolved.spec.id}`;
      g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
      g.rotation.y = resolved.rotationRad;

      const ledMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xd4d0c8,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        })
      );

      const barGeo = trackGeo(new THREE.BoxGeometry(wM * switchLayout.barWidthRatio, 0.0055, 0.003));
      for (const [rx, ry] of switchLayout.points) {
        const barMesh = new THREE.Mesh(barGeo, ledMat);
        barMesh.position.set(wM * rx, hM * ry, frontZ + 0.003);
        barMesh.renderOrder = 4;
        g.add(barMesh);
      }

      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({
        kind: 'switch',
        group: g,
        roomId: resolved.spec.roomId ?? '',
        hostWallId,
        bottomMm,
        ledMat,
        currentOnLevel: 0,
        currentColor: new THREE.Color(0xd4d0c8),
      });
    }
  }

  // =========================================================================
  // 11. 物理方向感太阳光/月光束层 (fx_solar_beams)
  // =========================================================================
  const solarBeamsGroup = new THREE.Group();
  solarBeamsGroup.name = 'fx_solar_beams';
  solarBeamsGroup.visible = false;
  root.add(solarBeamsGroup);

  const solarBeamRigs: SolarBeamRig[] = [];
  for (const opening of compiled.spec.openings) {
    if (
      opening.type !== 'standard_window' &&
      opening.type !== 'bay_window' &&
      opening.type !== 'floor_window'
    ) {
      continue;
    }
    const wall = wallMap.get(opening.wallId);
    const wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) continue;

    const dim = getOpeningDimensions(opening, standards);
    const wx = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const wy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(
      wallGeo,
      wx,
      wy,
      compiled.spec.rooms,
      boundsCenter
    );

    const floorElevMm = interiorRoom?.floorElevationMm ?? 0;
    const floorY = mm(floorElevMm);
    const sillAboveFloorM = mm(Math.max(0, dim.sillHeight - floorElevMm));
    const windowTopAboveFloorM = mm(Math.max(300, dim.sillHeight + dim.height - floorElevMm));

    const rootGroup = new THREE.Group();
    rootGroup.name = `solar_beam_${opening.id}`;
    rootGroup.position.set(mm(wx), 0, mm(wy));
    rootGroup.rotation.y = facingToRotationY(inwardNormal[0], inwardNormal[1]);
    rootGroup.visible = false;

    const floorPatchGeo = trackGeo(buildDynamicQuadGeometry());
    const floorPatchMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(solarPatchTex ? { map: solarPatchTex } : {}),
        color: 0xffcf88,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const floorPatchMesh = new THREE.Mesh(floorPatchGeo, floorPatchMat);
    floorPatchMesh.renderOrder = 5;
    floorPatchMesh.frustumCulled = false;
    rootGroup.add(floorPatchMesh);

    const shaftGeo = trackGeo(buildDynamicQuadGeometry());
    const shaftMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(solarShaftTex ? { map: solarShaftTex } : {}),
        color: 0xffcf88,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const shaftMesh = new THREE.Mesh(shaftGeo, shaftMat);
    shaftMesh.renderOrder = 6;
    shaftMesh.frustumCulled = false;
    rootGroup.add(shaftMesh);

    solarBeamsGroup.add(rootGroup);
    solarBeamRigs.push({
      openingId: opening.id,
      wallId: opening.wallId,
      wxMm: wx,
      wyMm: wy,
      inwardNormal,
      wallHalfThickMm: wallGeo.thickness * 0.5,
      sillHeightMm: dim.sillHeight,
      floorY,
      winWidthM: mm(dim.width),
      sillAboveFloorM,
      windowTopAboveFloorM,
      rootGroup,
      floorPatchMesh,
      floorPatchGeo,
      floorPatchMat,
      shaftMesh,
      shaftGeo,
      shaftMat,
      currentStrength: 0,
      currentColor: new THREE.Color(0xffcf88),
      hasSolarState: false,
    });
  }

  // =========================================================================
  // 12. 建筑级暗藏线性灯带层 (fx_arch_light_strips)：
  //     吊顶回型灯槽 / 电视背景墙悬浮灯带 / 卧室床头及悬浮床底 / 厨玄卫柜底与镜背线性光
  // =========================================================================
  const archStripsGroup = new THREE.Group();
  archStripsGroup.name = 'fx_arch_light_strips';
  root.add(archStripsGroup);

  const archStripRigs = new Map<string, ArchLightStripRig>();
  const archChannelMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x353941,
      roughness: 0.42,
      metalness: 0.58,
    })
  );

  const ensureArchStripRig = (
    id: string,
    zone: SmartLightStripZone,
    defaultKelvin: number
  ): ArchLightStripRig => {
    const existing = archStripRigs.get(id);
    if (existing) return existing;
    const grp = new THREE.Group();
    grp.name = `fx_${id}`;
    grp.userData = {
      selectableType: 'smart_device',
      deviceKind: 'light_strip' as SmartInteractiveKind,
      entityId: id,
    };
    archStripsGroup.add(grp);

    const initHex = kelvinToHex(defaultKelvin);
    const diffuserMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xfcf9f2,
        emissive: new THREE.Color(initHex),
        emissiveIntensity: 0,
        roughness: 0.24,
        metalness: 0.04,
      })
    );
    const bloomMat = floorPipeCoreTex
      ? trackMat(
          new THREE.MeshBasicMaterial({
            map: floorPipeCoreTex,
            color: initHex,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        )
      : null;
    const washMat = linearWashTex
      ? trackMat(
          new THREE.MeshBasicMaterial({
            map: linearWashTex,
            color: initHex,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          })
        )
      : null;

    const rig: ArchLightStripRig = {
      id,
      zone,
      group: grp,
      diffuserMat,
      bloomMat,
      washMat,
      segments: [],
      accentLights: [],
      levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC),
      currentLevel: 0,
      currentColor: new THREE.Color(initHex),
    };
    archStripRigs.set(id, rig);
    return rig;
  };

  /** 为灯带分区挂载本地低开销真实补光点光源（heroMode 跳过额外点光源以控制 NUM_POINT_LIGHTS，保留灯芯+光晕+洗墙幕） */
  const addStripAccentLight = (
    parent: THREE.Group,
    rig: ArchLightStripRig,
    pos: [number, number, number],
    baseIntensity: number,
    distance = 3.2,
    decay = 1.75
  ): void => {
    if (heroMode) return;
    const pt = new THREE.PointLight(rig.currentColor.getHex(), 0, distance, decay);
    pt.castShadow = false;
    pt.position.set(pos[0], pos[1], pos[2]);
    pt.visible = false;
    parent.add(pt);
    rig.accentLights.push({ light: pt, baseIntensity, segGroup: parent });
  };

  /**
   * 在本地坐标构建一条暗藏铝槽灯带（建筑灯槽）或纯光学氛围洗墙/点击热区（家具模型已自带实体铝槽与硅胶灯芯时设 embeddedGeometry=true）
   */
  const addLinearBar = (
    parent: THREE.Group,
    rig: ArchLightStripRig,
    lenM: number,
    pos: [number, number, number],
    opts?: {
      vertical?: boolean;
      rotY?: number;
      washDir?: 'down' | 'up' | 'floor_out' | 'back_halo';
      washDepthM?: number;
      bloomWidthM?: number;
      hitPadM?: number;
      /** true 表示该段灯带的实体铝槽与发光灯芯已内嵌在家具 3D 模型本体中，此处仅挂载柔光漫射/洗墙光幕与点击热区 */
      embeddedGeometry?: boolean;
    }
  ): void => {
    if (lenM < 0.16) return;
    const segHolder = new THREE.Group();
    segHolder.position.set(pos[0], pos[1], pos[2]);
    if (opts?.rotY) segHolder.rotation.y = opts.rotY;

    const isVert = Boolean(opts?.vertical);
    if (!opts?.embeddedGeometry) {
      const chanGeo = trackGeo(
        isVert
          ? new THREE.BoxGeometry(0.018, lenM, 0.016)
          : new THREE.BoxGeometry(lenM, 0.016, 0.018)
      );
      const chanMesh = new THREE.Mesh(chanGeo, archChannelMat);
      segHolder.add(chanMesh);

      // 14mm 饱满柔光硅胶灯芯（远景轴测视角下依然拥有清晰柔和的线性光感）
      const diffGeo = trackGeo(
        isVert
          ? new THREE.BoxGeometry(0.014, Math.max(0.1, lenM - 0.01), 0.013)
          : new THREE.BoxGeometry(Math.max(0.1, lenM - 0.01), 0.014, 0.013)
      );
      const diffMesh = new THREE.Mesh(diffGeo, rig.diffuserMat);
      diffMesh.position.z = 0.005;
      segHolder.add(diffMesh);
    }

    // 紧贴灯芯的高斯柔光辉光带（正面 + 顶/斜双面正交，无论俯视还是平视都有润泽发光体量感）
    if (rig.bloomMat) {
      const bw = opts?.bloomWidthM ?? (opts?.embeddedGeometry ? 0.095 : 0.115);
      const bloomLen = opts?.embeddedGeometry ? lenM : lenM + 0.04;
      const bloomGeo = trackGeo(new THREE.PlaneGeometry(bloomLen, bw));
      const bloomFront = new THREE.Mesh(bloomGeo, rig.bloomMat);
      if (isVert) bloomFront.rotation.z = Math.PI / 2;
      bloomFront.position.z = opts?.embeddedGeometry ? 0.004 : 0.013;
      bloomFront.renderOrder = 3;
      bloomFront.raycast = () => {};
      segHolder.add(bloomFront);

      if (!isVert) {
        const bloomCross = new THREE.Mesh(bloomGeo, rig.bloomMat);
        bloomCross.rotation.x = Math.PI / 2;
        bloomCross.position.z = opts?.embeddedGeometry ? 0.004 : 0.013;
        bloomCross.renderOrder = 3;
        bloomCross.raycast = () => {};
        segHolder.add(bloomCross);
      }
    }

    const hitPad = opts?.hitPadM ?? 0.11;
    const hitGeo = trackGeo(
      isVert
        ? new THREE.BoxGeometry(hitPad, lenM + 0.04, hitPad)
        : new THREE.BoxGeometry(lenM + 0.04, hitPad, hitPad)
    );
    const hitMesh = new THREE.Mesh(hitGeo, invisibleHitMat);
    segHolder.add(hitMesh);

    if (rig.washMat && opts?.washDir) {
      const washDepth = opts.washDepthM ?? 0.48;
      const washGeo = trackGeo(new THREE.PlaneGeometry(lenM * 1.06, washDepth));
      const washMesh = new THREE.Mesh(washGeo, rig.washMat);
      washMesh.raycast = () => {};
      washMesh.renderOrder = 2;

      if (opts.washDir === 'down') {
        washMesh.position.set(0, -washDepth * 0.5 - 0.004, 0.011);
      } else if (opts.washDir === 'up') {
        washMesh.rotation.z = Math.PI;
        washMesh.position.set(0, washDepth * 0.5 + 0.004, 0.011);
      } else if (opts.washDir === 'floor_out') {
        washMesh.rotation.x = -Math.PI / 2;
        washMesh.position.set(0, -0.022, washDepth * 0.5);
      } else if (opts.washDir === 'back_halo') {
        if (isVert) {
          washMesh.rotation.z = Math.PI / 2;
        }
        washMesh.position.set(0, 0, -0.006);
      }
      segHolder.add(washMesh);
    }

    parent.add(segHolder);
  };

  // 12.1 吊顶回型暗藏灯槽 (strip_ceiling_cove)：自动沿主要空间无窗内墙顶部铺设
  const coveRig = ensureArchStripRig('strip_ceiling_cove', 'ceiling_cove', 3400);
  const covePrimaryRoomTypes = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom']);
  const coveNoMainExtraRoomTypes = new Set<RoomType>(['bedroom', 'study', 'entry']);

  for (const wall of compiled.spec.walls) {
    const geo = wallGeoMap.get(wall.id);
    if (!geo || geo.length < 1100) continue;

    // 避让高窗洞（窗顶高出吊顶灯槽线的区段不铺灯槽，杜绝跨窗悬空）
    const blockedHigh = (openingsByWall.get(wall.id) ?? [])
      .map((o) => ({ o, dim: getOpeningDimensions(o, standards) }))
      .filter(
        (x) =>
          x.o.type !== 'interior_door' &&
          x.o.type !== 'entry_door' &&
          x.dim.sillHeight + x.dim.height > 2150
      )
      .map((x): [number, number] => [
        Math.max(0, x.o.offsetAlongWall - x.dim.width / 2 - 120),
        Math.min(geo.length, x.o.offsetAlongWall + x.dim.width / 2 + 120),
      ])
      .sort((a, b) => a[0] - b[0]);

    const merged: Array<[number, number]> = [];
    for (const [b0, b1] of blockedHigh) {
      const last = merged[merged.length - 1];
      if (last && b0 <= last[1]) last[1] = Math.max(last[1], b1);
      else merged.push([b0, b1]);
    }

    const freeSpans: Array<[number, number]> = [];
    let cur = 180;
    const endLim = geo.length - 180;
    for (const [b0, b1] of merged) {
      if (b0 > cur) freeSpans.push([cur, Math.min(b0, endLim)]);
      cur = Math.max(cur, b1);
    }
    if (cur < endLim) freeSpans.push([cur, endLim]);

    for (const [s0, s1] of freeSpans) {
      const spanLen = s1 - s0;
      if (spanLen < 900) continue;
      const midS = (s0 + s1) / 2;
      const midX = wall.start[0] + geo.tx * midS;
      const midY = wall.start[1] + geo.ty * midS;

      const rightRoom = findRoomAtProbe(midX, midY, geo.normalRight, geo.thickness, compiled.spec.rooms);
      const leftRoom = findRoomAtProbe(midX, midY, geo.normalLeft, geo.thickness, compiled.spec.rooms);
      const candidates: Array<{ room: RoomSpec; normal: Vec2Mm }> = [];
      if (rightRoom) candidates.push({ room: rightRoom, normal: geo.normalRight });
      if (leftRoom && wall.type !== 'exterior') candidates.push({ room: leftRoom, normal: geo.normalLeft });

      for (const { room, normal } of candidates) {
        const isPrimary = covePrimaryRoomTypes.has(room.type);
        const isExtraNoMain = coveNoMainExtraRoomTypes.has(room.type);
        if (!isPrimary && !isExtraNoMain) continue;

        const ceilMm = getRoomCeilingHeightMm(room, compiled);
        const coveYmm = ceilMm - 150;
        const insetOutMm = geo.thickness / 2 + 28;

        // 检查该墙同房间是否挂载了中央空调嵌入式线性风口，若重叠则自动拆分灯槽：
        // - 风口两侧区段常显，在风口边缘 150mm 干净收口
        // - 风口正对区段标记 hideWhenCentralAc=true（中央空调模式下自动隐藏，切回挂机模式自动补齐连续灯槽）
        const acBlocks = (centralAcBlockedByWall.get(wall.id) ?? []).filter(
          (b) => b.roomId === room.id && b.s1 > s0 && b.s0 < s1
        );

        const subSpans: Array<{ a: number; b: number; hideWhenCentralAc: boolean }> = [];
        if (acBlocks.length === 0) {
          subSpans.push({ a: s0, b: s1, hideWhenCentralAc: false });
        } else {
          const sortedBlocks = [...acBlocks].sort((x, y) => x.s0 - y.s0);
          let cursorS = s0;
          for (const blk of sortedBlocks) {
            const ov0 = Math.max(cursorS, blk.s0);
            const ov1 = Math.min(s1, blk.s1);
            if (ov0 - cursorS >= 420) {
              subSpans.push({ a: cursorS, b: ov0, hideWhenCentralAc: false });
            }
            if (ov1 - ov0 >= 300) {
              subSpans.push({ a: ov0, b: ov1, hideWhenCentralAc: true });
            }
            cursorS = Math.max(cursorS, ov1);
          }
          if (s1 - cursorS >= 420) {
            subSpans.push({ a: cursorS, b: s1, hideWhenCentralAc: false });
          }
        }

        for (const sub of subSpans) {
          const subLen = sub.b - sub.a;
          const subMidS = (sub.a + sub.b) / 2;
          const subMidX = wall.start[0] + geo.tx * subMidS;
          const subMidY = wall.start[1] + geo.ty * subMidS;
          const cx = subMidX + normal[0] * insetOutMm;
          const cz = subMidY + normal[1] * insetOutMm;

          const segGroup = new THREE.Group();
          segGroup.position.set(mm(cx), mm(coveYmm), mm(cz));
          segGroup.rotation.y = facingToRotationY(normal[0], normal[1]);

          addLinearBar(segGroup, coveRig, mm(subLen), [0, 0, 0], {
            washDir: 'down',
            washDepthM: 0.68,
            bloomWidthM: 0.135,
            hitPadM: 0.14,
          });
          // 主要空间长灯槽附带真实局部漫反射补光（仅在灯槽段可见且开启时照亮墙面）
          if (isPrimary && subLen >= 1350 && !sub.hideWhenCentralAc) {
            addStripAccentLight(segGroup, coveRig, [0, -0.22, 0.32], 2.1, 4.0, 1.75);
          }

          coveRig.group.add(segGroup);
          segGroup.name = `${coveRig.id}_seg_${coveRig.segments.length}`;
          segGroup.userData = {
            selectableType: 'smart_device',
            deviceKind: 'light_strip' as SmartInteractiveKind,
            entityId: coveRig.id,
            segmentName: segGroup.name,
          };
          coveRig.segments.push({
            group: segGroup,
            wallId: wall.id,
            elevMm: coveYmm,
            noMainOnly: !isPrimary,
            hideWhenCentralAcRoomId: sub.hideWhenCentralAc ? room.id : undefined,
          });
        }
      }
    }
  }

  // 12.2 电视背景墙悬浮灯带 (strip_tv_backdrop) + 卧室床头/床底 (strip_bed_headboard) + 厨玄卫柜底 (strip_cabinet_under)
  const hasKitchenWallCab = compiled.resolvedItems.some((i) => i.asset.id === 'kitchen_wall_cabinet');

  for (const item of compiled.resolvedItems) {
    const assetId = item.asset.id;
    const hostWallId =
      item.spec.placement.mode === 'wall_attach' ? item.spec.placement.wallId : undefined;
    const wM = mm(item.size.width);
    const dM = mm(item.size.depth);
    const hM = mm(item.size.height);
    const backZ = item.asset.pivotZ === 'back' ? 0 : -dM / 2;
    const frontZ = item.asset.pivotZ === 'back' ? dM : dM / 2;
    const bottomY = item.asset.pivotY === 'center' ? -hM / 2 : 0;
    const topY = item.asset.pivotY === 'center' ? hM / 2 : hM;

    if (assetId === 'tv_wall') {
      const rig = ensureArchStripRig('strip_tv_backdrop', 'tv_backdrop', 3000);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      const centerY = (bottomY + topY) / 2;

      // 电视背板左右竖向 + 上下暗藏灯带（贴墙置于屏幕后方，不遮挡正面点选电视）
      const sideX = wM * 0.5 + 0.028;
      addLinearBar(segGroup, rig, hM * 1.08, [-sideX, centerY, backZ + 0.012], {
        vertical: true,
        bloomWidthM: 0.13,
        hitPadM: 0.1,
      });
      addLinearBar(segGroup, rig, hM * 1.08, [sideX, centerY, backZ + 0.012], {
        vertical: true,
        bloomWidthM: 0.13,
        hitPadM: 0.1,
      });
      addLinearBar(segGroup, rig, wM * 1.06, [0, topY + 0.022, backZ + 0.012], {
        washDir: 'up',
        washDepthM: 0.52,
        bloomWidthM: 0.135,
        hitPadM: 0.1,
      });
      addLinearBar(segGroup, rig, wM * 1.06, [0, bottomY - 0.022, backZ + 0.012], {
        washDir: 'down',
        washDepthM: 0.48,
        bloomWidthM: 0.135,
        hitPadM: 0.1,
      });
      addStripAccentLight(segGroup, rig, [0, centerY, backZ + 0.24], 3.1, 3.6, 1.75);

      // 电视背后柔光漫射晕染光面（无射线拦截）
      if (radialGlowTex && rig.washMat) {
        const haloGeo = trackGeo(new THREE.PlaneGeometry(wM * 1.78, hM * 1.95));
        const haloMat = trackMat(
          new THREE.MeshBasicMaterial({
            map: radialGlowTex,
            color: rig.currentColor.getHex(),
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const haloMesh = new THREE.Mesh(haloGeo, haloMat);
        haloMesh.position.set(0, centerY, backZ + 0.008);
        haloMesh.renderOrder = 2;
        haloMesh.raycast = () => {};
        haloMesh.userData.__tvHaloMat = haloMat;
        segGroup.add(haloMesh);
      }

      rig.group.add(segGroup);
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm });
    } else if (assetId === 'tv_console') {
      const rig = ensureArchStripRig('strip_tv_backdrop', 'tv_backdrop', 3000);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      // 电视柜自身已内嵌实体铝槽灯带（居中设备格顶槽 + 悬浮柜底洗地槽），此处仅对齐柔光洗地与热区
      const legHM = clamp(hM * 0.27, 0.06, 0.13);
      const topTM = clamp(Math.max(0.14, hM - legHM) * 0.075, 0.016, 0.024);
      const centerWM = clamp(Math.max(0.2, wM - 0.04) * 0.34, 0.24, 0.76);
      addLinearBar(segGroup, rig, Math.max(0.18, centerWM - 0.044), [0, topY - topTM - 0.005, backZ + dM * 0.44], {
        washDir: 'down',
        washDepthM: 0.18,
        bloomWidthM: 0.07,
        hitPadM: 0.1,
        embeddedGeometry: true,
      });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.1), [0, bottomY + legHM - 0.006, frontZ - 0.046], {
        washDir: 'floor_out',
        washDepthM: 0.48,
        bloomWidthM: 0.095,
        hitPadM: 0.12,
        embeddedGeometry: true,
      });
      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm + 45 });
    } else if (
      assetId === 'bed_double' ||
      assetId === 'bed_single' ||
      assetId === 'bed_master_king' ||
      assetId === 'bed_guest_minimal'
    ) {
      const rig = ensureArchStripRig('strip_bed_headboard', 'bed_headboard', 2800);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;

      // 床体自身已内嵌床头后槽与床架底三边悬浮铝槽灯带，此处严格对齐床体真实尺寸挂载柔光洗墙与床底漫射
      const legHM =
        assetId === 'bed_double' || assetId === 'bed_master_king' || assetId === 'bed_guest_minimal'
          ? clamp(hM * 0.058, 0.048, 0.066)
          : clamp(hM * 0.078, 0.062, 0.085);
      const headboardDM = clamp(dM * 0.082, 0.125, 0.175);
      const frameDM = dM - headboardDM + 0.016;
      const frameCenterZ = backZ + headboardDM - 0.016 + frameDM * 0.5;
      const headStripY = topY - 0.018;
      const underLedY = Math.max(0.022, legHM - 0.01);

      addLinearBar(segGroup, rig, Math.max(0.36, wM - 0.16), [0, headStripY, backZ + 0.012], {
        washDir: 'up',
        washDepthM: 0.62,
        bloomWidthM: 0.115,
        hitPadM: 0.14,
        embeddedGeometry: true,
      });
      addStripAccentLight(segGroup, rig, [0, headStripY + 0.2, backZ + 0.34], 2.6, 3.2, 1.8);

      // 悬浮床架底三边柔和漫射洗地光幕（精确收拢在床架圆角以内）
      addLinearBar(segGroup, rig, Math.max(0.32, wM - 0.16), [0, underLedY, frontZ - 0.058], {
        washDir: 'floor_out',
        washDepthM: 0.34,
        bloomWidthM: 0.085,
        hitPadM: 0.09,
        embeddedGeometry: true,
      });
      addLinearBar(segGroup, rig, Math.max(0.42, frameDM - 0.18), [-(wM * 0.5 - 0.058), underLedY, frameCenterZ], {
        rotY: -Math.PI / 2,
        washDir: 'floor_out',
        washDepthM: 0.3,
        bloomWidthM: 0.08,
        hitPadM: 0.09,
        embeddedGeometry: true,
      });
      addLinearBar(segGroup, rig, Math.max(0.42, frameDM - 0.18), [wM * 0.5 - 0.058, underLedY, frameCenterZ], {
        rotY: Math.PI / 2,
        washDir: 'floor_out',
        washDepthM: 0.3,
        bloomWidthM: 0.08,
        hitPadM: 0.09,
        embeddedGeometry: true,
      });

      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (assetId === 'wardrobe' || assetId === 'bookshelf') {
      // 仅对带玻璃陈列舱的定制展柜 (params.showcase===true) 与开放书柜挂载内置光幕与热区，普通封闭衣柜保持零灯带
      const isShowcaseWardrobe = assetId === 'bookshelf' || item.spec.params?.showcase === true;
      if (!isShowcaseWardrobe) continue;

      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;

      if (assetId === 'wardrobe') {
        // 严格对齐 wardrobe 模型居中玻璃展柜舱的真实宽度与 3 层展示层板高度
        const toeHM = Math.min(0.08, hM * 0.045);
        const topTM = 0.018;
        const sideTM = 0.018;
        const innerSpanM = wM - sideTM * 2;
        const doorCount = Math.max(2, Math.round(item.size.width / 500));
        const scCount = doorCount >= 6 ? 3 : doorCount >= 4 ? 2 : 1;
        const scStartIdx = Math.floor((doorCount - scCount) / 2);
        const scEndIdx = scStartIdx + scCount;
        const bayUnitM = innerSpanM / doorCount;
        const scStartX = -wM * 0.5 + sideTM + scStartIdx * bayUnitM + (scStartIdx > 0 ? sideTM : 0);
        const scEndX = -wM * 0.5 + sideTM + scEndIdx * bayUnitM - (scEndIdx < doorCount ? sideTM : 0);
        const scCenterX = (scStartX + scEndX) * 0.5;
        const scLen = Math.max(0.24, scEndX - scStartX - 0.03);
        const spanHM = hM - toeHM - topTM;
        const innerDM = Math.max(0.12, dM - 0.044);
        const ledZ = backZ + 0.02 + Math.min(innerDM - 0.036, Math.max(0.044, innerDM * 0.34));

        for (const frac of [0.28, 0.54, 0.78, 0.995]) {
          const sy = bottomY + toeHM + spanHM * frac - 0.012;
          addLinearBar(segGroup, rig, scLen, [scCenterX, sy, ledZ], {
            washDir: 'down',
            washDepthM: 0.36,
            bloomWidthM: 0.075,
            hitPadM: 0.14,
            embeddedGeometry: true,
          });
        }
        // 展柜玻璃舱内部真实暖光，直接照亮舱内层板与摆件并透出烟熏玻璃门
        addStripAccentLight(
          segGroup,
          rig,
          [scCenterX, bottomY + hM * 0.54, backZ + 0.02 + innerDM * 0.55],
          2.6,
          2.9,
          1.75
        );
      } else {
        // 开放书柜 5 层书架内置柔光洗照
        const innerW = Math.max(0.32, wM - 0.076);
        const ledZ = backZ + 0.012 + (dM - 0.012) * 0.34;
        for (const frac of [0.42, 0.62, 0.82, 0.96]) {
          addLinearBar(segGroup, rig, innerW, [0, bottomY + hM * frac, ledZ], {
            washDir: 'down',
            washDepthM: 0.32,
            bloomWidthM: 0.075,
            hitPadM: 0.12,
            embeddedGeometry: true,
          });
        }
        addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.55, frontZ + 0.16], 1.7, 2.4, 1.85);
      }

      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'wardrobe_l_corner') {
      if (item.spec.params?.showcase !== true) continue;
      // 主卧步入式 L 型衣帽玻璃展柜：与后翼、侧翼实际展示舱对齐柔光洗照
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      const wingSide = item.spec.params?.wingSide === 'right' ? 'right' : 'left';
      const sideSign = wingSide === 'left' ? -1 : 1;
      const innerDir = -sideSign;
      const armDM = Math.min(0.6, wM * 0.55, dM * 0.55);
      const toeHM = Math.min(0.08, hM * 0.045);
      const spanHM = hM - toeHM - 0.018;

      const backStart = wingSide === 'left' ? -wM * 0.5 + armDM + 0.024 : -wM * 0.5 + 0.02;
      const backEnd = wingSide === 'left' ? wM * 0.5 - 0.02 : wM * 0.5 - armDM - 0.024;
      const backSpan = backEnd - backStart;
      if (backSpan > 0.22) {
        const bx = (backStart + backEnd) * 0.5;
        const bz = backZ + 0.02 + Math.max(0.06, (armDM - 0.044) * 0.34);
        for (const frac of [0.54, 0.78]) {
          addLinearBar(segGroup, rig, Math.max(0.18, backSpan - 0.03), [bx, bottomY + toeHM + spanHM * frac - 0.01, bz], {
            washDir: 'down',
            washDepthM: 0.34,
            bloomWidthM: 0.075,
            hitPadM: 0.14,
            embeddedGeometry: true,
          });
        }
      }

      const sideStartZ = backZ + armDM + 0.026;
      const sideEndZ = frontZ - 0.02;
      const sideSpan = sideEndZ - sideStartZ;
      if (sideSpan > 0.22) {
        const sz = (sideStartZ + sideEndZ) * 0.5;
        const outerX = sideSign * (wM * 0.5);
        const sx = outerX - sideSign * (0.02 + Math.max(0.06, (armDM - 0.044) * 0.34));
        const rotY = innerDir > 0 ? Math.PI / 2 : -Math.PI / 2;
        for (const frac of [0.54, 0.78]) {
          addLinearBar(segGroup, rig, Math.max(0.18, sideSpan - 0.03), [sx, bottomY + toeHM + spanHM * frac - 0.01, sz], {
            rotY,
            washDir: 'down',
            washDepthM: 0.34,
            bloomWidthM: 0.075,
            hitPadM: 0.14,
            embeddedGeometry: true,
          });
        }
      }
      addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.56, backZ + armDM + 0.18], 1.75, 2.4, 1.85);
      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'sideboard') {
      // 餐边展示矮柜：台面下槽与踢脚洗地槽已内嵌于模型本体，此处对齐柔光漫射与热区
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      const kickHM = clamp(hM * 0.095, 0.05, 0.085);
      const topTM = clamp(hM * 0.03, 0.018, 0.026);
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.036), [0, topY - topTM - 0.004, frontZ - 0.012], {
        washDir: 'down',
        washDepthM: 0.32,
        bloomWidthM: 0.085,
        hitPadM: 0.12,
        embeddedGeometry: true,
      });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.048), [0, bottomY + kickHM - 0.004, frontZ - 0.02], {
        washDir: 'floor_out',
        washDepthM: 0.36,
        bloomWidthM: 0.085,
        hitPadM: 0.12,
        embeddedGeometry: true,
      });
      addStripAccentLight(segGroup, rig, [0, topY + 0.1, frontZ + 0.18], 1.7, 2.4, 1.85);
      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm + 60 });
    } else if (assetId === 'art_pedestal') {
      // 玄关艺术端景展示台：精确对齐台帽下方的四边内置灯槽（非顶部花瓶口）
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3000);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      const pedHM = clamp(hM * 0.72, 0.46, hM - 0.12);
      const capHM = clamp(pedHM * 0.04, 0.018, 0.03);
      const ringY = bottomY + pedHM - capHM - 0.004;
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, dM * 0.44], {
        washDir: 'down',
        washDepthM: 0.38,
        bloomWidthM: 0.08,
        hitPadM: 0.12,
        embeddedGeometry: true,
      });
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, -dM * 0.44], {
        rotY: Math.PI,
        washDir: 'down',
        washDepthM: 0.38,
        bloomWidthM: 0.08,
        hitPadM: 0.12,
        embeddedGeometry: true,
      });
      addStripAccentLight(segGroup, rig, [0, bottomY + pedHM + 0.18, 0], 1.65, 2.2, 1.85);
      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (
      assetId === 'kitchen_wall_cabinet' ||
      assetId === 'kitchen_tall_cabinet' ||
      (!hasKitchenWallCab &&
        (assetId === 'kitchen_base_cabinet' || assetId === 'kitchen_sink_cabinet'))
    ) {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      const isEmbeddedKitchenCab =
        assetId === 'kitchen_wall_cabinet' || assetId === 'kitchen_tall_cabinet';
      const tallNicheTopM = Math.min(hM - 0.36, hM * 0.7);
      const barY =
        assetId === 'kitchen_wall_cabinet'
          ? bottomY + 0.012
          : assetId === 'kitchen_tall_cabinet'
            ? bottomY + tallNicheTopM - 0.013
            : topY + 0.48;
      const barZ =
        assetId === 'kitchen_wall_cabinet'
          ? backZ + Math.min(Math.max(0.12, dM - 0.02) - 0.028, Math.max(0.046, (dM - 0.02) * 0.36))
          : assetId === 'kitchen_tall_cabinet'
            ? frontZ - 0.022
            : backZ + 0.02;
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.048), [0, barY, barZ], {
        washDir: 'down',
        washDepthM: assetId === 'kitchen_tall_cabinet' ? 0.36 : 0.52,
        bloomWidthM: 0.09,
        hitPadM: 0.12,
        embeddedGeometry: isEmbeddedKitchenCab,
      });
      if (assetId === 'kitchen_wall_cabinet') {
        addStripAccentLight(segGroup, rig, [0, barY - 0.16, barZ + 0.18], 2.0, 2.6, 1.85);
      }
      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({
        group: segGroup,
        wallId: hostWallId,
        elevMm: item.elevationMm + Math.round(barY * 1000),
      });
    } else if (assetId === 'entry_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      // 玄关柜自身已内嵌中部开放展示格顶槽与底部常鞋位洗地槽，严格按模型真实几何尺寸对齐柔光与热区
      const kickHM = clamp(hM * 0.055, 0.095, 0.145);
      const nicheBottomM = clamp(hM * (950 / 2400), kickHM + 0.35, hM * 0.48);
      const nicheTopM = clamp(hM * (1350 / 2400), nicheBottomM + 0.24, hM - 0.38);
      const kickDM = Math.max(0.08, dM * 0.62);

      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.072), [0, bottomY + nicheTopM - 0.026, backZ + 0.02 + (dM - 0.02) * 0.38], {
        washDir: 'down',
        washDepthM: 0.38,
        bloomWidthM: 0.09,
        hitPadM: 0.13,
        embeddedGeometry: true,
      });
      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.064), [0, bottomY + kickHM - 0.004, backZ + kickDM + (dM - kickDM) * 0.48], {
        washDir: 'floor_out',
        washDepthM: 0.38,
        bloomWidthM: 0.085,
        hitPadM: 0.12,
        embeddedGeometry: true,
      });
      addStripAccentLight(segGroup, rig, [0, bottomY + (nicheBottomM + nicheTopM) * 0.5, frontZ + 0.16], 2.0, 2.6, 1.85);
      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm + 80 });
    } else if (assetId === 'mirror_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = new THREE.Group();
      segGroup.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
      segGroup.rotation.y = item.rotationRad;
      // 卫浴镜柜本体已内嵌顶/底补光灯槽，此处对齐上下洗墙漫射与热区
      const boxDM = Math.max(0.06, dM - 0.02);
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, topY - 0.005, backZ + 0.016], {
        washDir: 'up',
        washDepthM: 0.32,
        bloomWidthM: 0.085,
        hitPadM: 0.1,
        embeddedGeometry: true,
      });
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, bottomY + 0.012, backZ + Math.min(0.044, boxDM * 0.42)], {
        washDir: 'down',
        washDepthM: 0.36,
        bloomWidthM: 0.085,
        hitPadM: 0.1,
        embeddedGeometry: true,
      });
      rig.group.add(segGroup);
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
      rig.segments.push({ group: segGroup, wallId: hostWallId, elevMm: item.elevationMm });
    }
  }

  // =========================================================================
  // 13. 无主灯照明系统层 (fx_no_main_lighting)：
  //     极简哑光黑嵌入式磁吸轨道 + 可调角轨道射灯 + 防眩深杯筒射灯阵列 + 克制光学光锥与光斑
  // =========================================================================
  const noMainLightingGroup = new THREE.Group();
  noMainLightingGroup.name = 'fx_no_main_lighting';
  noMainLightingGroup.visible = false;
  root.add(noMainLightingGroup);

  const noMainLightRigs = new Map<string, NoMainRoomRig>();

  // 顶面无主灯结构件采用极细微透雾灰材质，在无顶板鸟瞰剖切视角下轻盈隐形，不抢戏也不遮挡室内家具
  const trackRailMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4048,
      roughness: 0.48,
      metalness: 0.32,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    })
  );
  const downlightTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb8bcc4,
      roughness: 0.56,
      metalness: 0.1,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  const downlightBaffleMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2c3038,
      roughness: 0.62,
      metalness: 0.2,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    })
  );

  const downlightBezelGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.005, 10));
  const downlightCupGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.013, 0.01, 8));
  const downlightLensGeo = trackGeo(new THREE.CircleGeometry(0.013, 8));
  downlightLensGeo.rotateX(Math.PI / 2);
  const trackHeadBodyGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.038, 8));
  const trackHeadStemGeo = trackGeo(new THREE.BoxGeometry(0.009, 0.012, 0.014));
  const downlightHitGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.1, 0.22));

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    if (!roomSpec) continue;

    let rMinX = Infinity;
    let rMaxX = -Infinity;
    let rMinY = Infinity;
    let rMaxY = -Infinity;
    for (const [px, py] of roomSpec.polygon) {
      if (px < rMinX) rMinX = px;
      if (px > rMaxX) rMaxX = px;
      if (py < rMinY) rMinY = py;
      if (py > rMaxY) rMaxY = py;
    }
    const spanXmm = Math.max(800, rMaxX - rMinX);
    const spanYmm = Math.max(800, rMaxY - rMinY);
    const floorElevMm = roomSpec.floorElevationMm ?? 0;
    const ceilY = mm(rm.ceilingHeightMm) - 0.016;
    const floorY = mm(floorElevMm) + 0.022;

    const roomGrp = new THREE.Group();
    roomGrp.name = `no_main_${rm.id}`;
    roomGrp.userData = {
      selectableType: 'smart_device',
      deviceKind: 'no_main_light' as SmartInteractiveKind,
      entityId: rm.id,
    };
    noMainLightingGroup.add(roomGrp);

    const lensMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf7f2e8,
        emissive: new THREE.Color(0xffdfa8),
        emissiveIntensity: 0,
        roughness: 0.32,
        metalness: 0.04,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const slotMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe6e0d4,
        emissive: new THREE.Color(0xffdfa8),
        emissiveIntensity: 0,
        roughness: 0.42,
        metalness: 0.05,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      })
    );
    const beamMat = downlightBeamTex
      ? trackMat(
          new THREE.MeshBasicMaterial({
            map: downlightBeamTex,
            color: 0xffdfa8,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        )
      : null;
    const spotPoolMat = radialGlowTex
      ? trackMat(
          new THREE.MeshBasicMaterial({
            map: radialGlowTex,
            color: 0xffdfa8,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          })
        )
      : null;

    const beamMeshes: THREE.Mesh[] = [];
    const poolMeshes: THREE.Mesh[] = [];

    const addDownlight = (xMm: number, yMm: number) => {
      const x = mm(xMm);
      const z = mm(yMm);
      const unit = new THREE.Group();
      unit.position.set(x, ceilY, z);
      unit.rotation.set(DOWNLIGHT_BEAM_SPEC.tiltRad, 0, 0);
      unit.userData = {
        fixtureKind: 'downlight',
        tiltRad: DOWNLIGHT_BEAM_SPEC.tiltRad,
        halfAngleRad: DOWNLIGHT_BEAM_SPEC.halfAngleRad,
        penumbra: DOWNLIGHT_BEAM_SPEC.penumbra,
      };

      const bezel = new THREE.Mesh(downlightBezelGeo, downlightTrimMat);
      unit.add(bezel);
      const cup = new THREE.Mesh(downlightCupGeo, downlightBaffleMat);
      cup.position.y = -0.0025;
      unit.add(cup);
      const lens = new THREE.Mesh(downlightLensGeo, lensMat);
      lens.position.y = -0.006;
      unit.add(lens);

      const hit = new THREE.Mesh(downlightHitGeo, invisibleHitMat);
      unit.add(hit);
      // 全屋筒灯统一按 DOWNLIGHT_BEAM_SPEC 单一常量派生垂直光束半径与地面光斑（同高同斑、零歪斜）
      const dropH = Math.max(1.1, ceilY - floorY - 0.12);
      const apertureTopR = DOWNLIGHT_BEAM_SPEC.apertureTopRadiusM;
      const beamRadiusM = clamp(
        apertureTopR + Math.tan(DOWNLIGHT_BEAM_SPEC.halfAngleRad) * dropH,
        0.34,
        0.64
      );
      const poolRadiusM = beamRadiusM * DOWNLIGHT_BEAM_SPEC.poolRadiusFactor;
      unit.rotation.set(DOWNLIGHT_BEAM_SPEC.tiltRad, 0, 0);
      unit.userData = {
        ...unit.userData,
        beamKind: 'downlight',
        tiltRad: DOWNLIGHT_BEAM_SPEC.tiltRad,
        halfAngleRad: DOWNLIGHT_BEAM_SPEC.halfAngleRad,
        penumbra: DOWNLIGHT_BEAM_SPEC.penumbra,
        beamRadiusM,
        poolRadiusM,
      };
      roomGrp.add(unit);
      if (beamMat) {
        const frustumGeo = trackGeo(
          new THREE.CylinderGeometry(apertureTopR, beamRadiusM, dropH, 12, 1, true)
        );
        const coneMesh = new THREE.Mesh(frustumGeo, beamMat);
        coneMesh.position.set(x, ceilY - 0.006 - dropH * 0.5, z);
        coneMesh.rotation.set(DOWNLIGHT_BEAM_SPEC.tiltRad, 0, 0);
        coneMesh.userData = {
          beamKind: 'downlight',
          tiltRad: DOWNLIGHT_BEAM_SPEC.tiltRad,
          halfAngleRad: DOWNLIGHT_BEAM_SPEC.halfAngleRad,
          penumbra: DOWNLIGHT_BEAM_SPEC.penumbra,
          beamRadiusM,
        };
        coneMesh.renderOrder = 3;
        coneMesh.raycast = () => {};
        coneMesh.visible = false;
        roomGrp.add(coneMesh);
        beamMeshes.push(coneMesh);
      }
      if (spotPoolMat) {
        const pGeo = trackGeo(new THREE.PlaneGeometry(poolRadiusM * 2, poolRadiusM * 2));
        const pMesh = new THREE.Mesh(pGeo, spotPoolMat);
        pMesh.rotation.x = -Math.PI / 2;
        pMesh.position.set(x, floorY, z);
        pMesh.userData = {
          poolKind: 'downlight',
          poolRadiusM,
        };
        pMesh.renderOrder = 4;
        pMesh.raycast = () => {};
        pMesh.visible = false;
        roomGrp.add(pMesh);
        poolMeshes.push(pMesh);
      }
    };

    const addMagneticTrack = (
      cxMm: number,
      cyMm: number,
      lengthMm: number,
      axis: 'x' | 'z',
      spotCount: number,
      poolElevM = floorY
    ) => {
      const lenM = clamp(mm(lengthMm), 0.9, 3.2);
      const trackGrp = new THREE.Group();
      trackGrp.position.set(mm(cxMm), ceilY - 0.008, mm(cyMm));
      if (axis === 'z') trackGrp.rotation.y = Math.PI / 2;

      // 极细嵌入式预埋磁吸微轨（14mm 宽 × 10mm 高，微透雾灰不抢视线）
      const railGeo = trackGeo(new THREE.BoxGeometry(lenM, 0.01, 0.014));
      const railMesh = new THREE.Mesh(railGeo, trackRailMat);
      trackGrp.add(railMesh);

      // 中段极克制暗藏微泛光条（使用独立弱化 slotMat，避免浮空过亮白条）
      const floodLen = Math.min(lenM * 0.34, 0.44);
      const floodGeo = trackGeo(new THREE.BoxGeometry(floodLen, 0.004, 0.007));
      const floodMesh = new THREE.Mesh(floodGeo, slotMat);
      floodMesh.position.y = -0.0055;
      trackGrp.add(floodMesh);

      // 整条磁吸轨道统一隐形点击热区
      const trackHitGeo = trackGeo(new THREE.BoxGeometry(lenM + 0.08, 0.14, 0.18));
      const trackHit = new THREE.Mesh(trackHitGeo, invisibleHitMat);
      trackGrp.add(trackHit);

      // 磁吸轨道射灯头统一按 SPOTLIGHT_BEAM_SPEC 垂直向下（tiltRad = 0），彻底杜绝左右歪斜光锥
      const headDropH = Math.max(0.95, ceilY - poolElevM - 0.12);
      const spotTopR = SPOTLIGHT_BEAM_SPEC.apertureTopRadiusM;
      const spotBottomR = clamp(
        spotTopR + Math.tan(SPOTLIGHT_BEAM_SPEC.halfAngleRad) * headDropH,
        0.28,
        0.54
      );
      const spotPoolDiameterM = spotBottomR * SPOTLIGHT_BEAM_SPEC.poolRadiusFactor * 2;
      for (let i = 0; i < spotCount; i++) {
        const t = spotCount === 1 ? 0 : -0.38 + (0.76 * i) / (spotCount - 1);
        const localX = t * lenM;
        const headHolder = new THREE.Group();
        headHolder.position.set(localX, -0.01, 0);

        const stem = new THREE.Mesh(trackHeadStemGeo, trackRailMat);
        headHolder.add(stem);

        const headTilt = new THREE.Group();
        headTilt.position.y = -0.018;
        const tiltRad = SPOTLIGHT_BEAM_SPEC.tiltRad;
        headTilt.rotation.x = tiltRad;
        headTilt.userData = {
          beamKind: 'spotlight',
          tiltRad: SPOTLIGHT_BEAM_SPEC.tiltRad,
          halfAngleRad: SPOTLIGHT_BEAM_SPEC.halfAngleRad,
          penumbra: SPOTLIGHT_BEAM_SPEC.penumbra,
          beamRadiusM: spotBottomR,
          poolRadiusM: spotPoolDiameterM * 0.5,
        };
        const body = new THREE.Mesh(trackHeadBodyGeo, trackRailMat);
        headTilt.add(body);
        const headLens = new THREE.Mesh(downlightLensGeo, lensMat);
        headLens.position.y = -0.0195;
        headTilt.add(headLens);

        if (beamMat) {
          const spotFrustumGeo = trackGeo(
            new THREE.CylinderGeometry(spotTopR, spotBottomR, headDropH, 12, 1, true)
          );
          const spotBeamMesh = new THREE.Mesh(spotFrustumGeo, beamMat);
          spotBeamMesh.position.set(0, -0.0195 - headDropH * 0.5, 0);
          spotBeamMesh.userData = {
            beamKind: 'spotlight',
            tiltRad: SPOTLIGHT_BEAM_SPEC.tiltRad,
            halfAngleRad: SPOTLIGHT_BEAM_SPEC.halfAngleRad,
            penumbra: SPOTLIGHT_BEAM_SPEC.penumbra,
            beamRadiusM: spotBottomR,
          };
          spotBeamMesh.renderOrder = 3;
          spotBeamMesh.raycast = () => {};
          spotBeamMesh.visible = false;
          headTilt.add(spotBeamMesh);
          beamMeshes.push(spotBeamMesh);
        }

        headHolder.add(headTilt);
        trackGrp.add(headHolder);

        const worldX = mm(cxMm) + (axis === 'x' ? localX : 0);
        const worldZ = mm(cyMm) + (axis === 'z' ? localX : 0);
        if (spotPoolMat) {
          const pGeo = trackGeo(new THREE.PlaneGeometry(spotPoolDiameterM, spotPoolDiameterM));
          const pMesh = new THREE.Mesh(pGeo, spotPoolMat);
          pMesh.rotation.x = -Math.PI / 2;
          pMesh.position.set(worldX, poolElevM, worldZ);
          pMesh.userData = {
            poolKind: 'spotlight',
            poolRadiusM: spotPoolDiameterM * 0.5,
          };
          pMesh.renderOrder = 4;
          pMesh.raycast = () => {};
          pMesh.visible = false;
          roomGrp.add(pMesh);
          poolMeshes.push(pMesh);
        }
      }

      roomGrp.add(trackGrp);
    };

    const cxMm = rm.centroidMm[0];
    const cyMm = rm.centroidMm[1];
    const alongX = spanXmm >= spanYmm;

    if (rm.type === 'living' || rm.type === 'living_dining') {
      const trackLen = Math.min(2600, (alongX ? spanXmm : spanYmm) * 0.56);
      const offsetMm = Math.min(820, (alongX ? spanYmm : spanXmm) * 0.22);
      if (alongX) {
        addMagneticTrack(cxMm, cyMm - offsetMm, trackLen, 'x', 2);
        addMagneticTrack(cxMm, cyMm + offsetMm, trackLen, 'x', 2);
        addDownlight(cxMm - trackLen * 0.48, cyMm);
        addDownlight(cxMm + trackLen * 0.48, cyMm);
      } else {
        addMagneticTrack(cxMm - offsetMm, cyMm, trackLen, 'z', 2);
        addMagneticTrack(cxMm + offsetMm, cyMm, trackLen, 'z', 2);
        addDownlight(cxMm, cyMm - trackLen * 0.48);
        addDownlight(cxMm, cyMm + trackLen * 0.48);
      }
    } else if (rm.type === 'dining') {
      const diningItem = compiled.resolvedItems.find(
        (i) =>
          i.spec.roomId === rm.id &&
          (i.asset.id === 'dining_table' || i.asset.id === 'island_dining_combo')
      );
      const tx = diningItem ? diningItem.worldCenterMm.x : cxMm;
      const ty = diningItem ? diningItem.worldCenterMm.z : cyMm;
      const dAxis: 'x' | 'z' =
        diningItem && Math.abs(Math.sin(diningItem.rotationRad)) > 0.7 ? 'z' : 'x';
      addMagneticTrack(tx, ty, 1750, dAxis, 3, floorY);
    } else if (rm.type === 'master_bedroom' || rm.type === 'bedroom') {
      const bed = compiled.resolvedItems.find(
        (i) =>
          i.spec.roomId === rm.id &&
          (i.asset.id === 'bed_double' ||
            i.asset.id === 'bed_single' ||
            i.asset.id === 'bed_master_king' ||
            i.asset.id === 'bed_guest_minimal')
      );
      if (bed) {
        const sinR = Math.sin(bed.rotationRad);
        const cosR = Math.cos(bed.rotationRad);
        const bedAxis: 'x' | 'z' = Math.abs(sinR) > 0.7 ? 'z' : 'x';
        const footShift = bed.size.depth * 0.52;
        const railX = bed.xMm + sinR * footShift;
        const railY = bed.yMm + cosR * footShift;
        addMagneticTrack(railX, railY, Math.min(2050, bed.size.width * 1.05), bedAxis, 2);

        const sideHalf = bed.size.width * 0.44;
        const headDepth = 360;
        const rightVecX = cosR;
        const rightVecY = -sinR;
        addDownlight(
          bed.xMm + sinR * headDepth - rightVecX * sideHalf,
          bed.yMm + cosR * headDepth - rightVecY * sideHalf
        );
        addDownlight(
          bed.xMm + sinR * headDepth + rightVecX * sideHalf,
          bed.yMm + cosR * headDepth + rightVecY * sideHalf
        );
      } else {
        addMagneticTrack(cxMm, cyMm, Math.min(1800, spanXmm * 0.55), alongX ? 'x' : 'z', 2);
      }
    } else if (rm.type === 'study') {
      const trackLen = Math.min(1650, (alongX ? spanXmm : spanYmm) * 0.52);
      addMagneticTrack(cxMm, cyMm, trackLen, alongX ? 'x' : 'z', 2);
      addDownlight(cxMm + (alongX ? 0 : 480), cyMm + (alongX ? 480 : 0));
    } else {
      const dx = Math.min(580, spanXmm * 0.24);
      const dy = Math.min(580, spanYmm * 0.24);
      if (rm.areaSqm >= 4.2) {
        addDownlight(cxMm - dx, cyMm - dy);
        addDownlight(cxMm + dx, cyMm - dy);
        addDownlight(cxMm - dx, cyMm + dy);
        addDownlight(cxMm + dx, cyMm + dy);
      } else {
        addDownlight(cxMm - (alongX ? dx : 0), cyMm - (alongX ? 0 : dy));
        addDownlight(cxMm + (alongX ? dx : 0), cyMm + (alongX ? 0 : dy));
      }
    }

    noMainLightRigs.set(rm.id, {
      roomId: rm.id,
      group: roomGrp,
      lensMat,
      slotMat,
      beamMat,
      spotPoolMat,
      beamMeshes,
      poolMeshes,
      levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC),
      currentLevel: 0,
      currentColor: new THREE.Color(0xffdba8),
    });
  }

  // =========================================================================
  // 14. 全屋水地暖系统与 3D 盘管热力展示层 (fx_floor_heating)：
  //     真实蛇形 PEX 盘管 + 地面柔暖辐射热场 + 微升暖流热晕 + 墙面 86 型黑曜地暖温控器 + 厨房分集水器
  // =========================================================================
  const floorHeatingGroup = new THREE.Group();
  floorHeatingGroup.name = 'fx_floor_heating';
  root.add(floorHeatingGroup);

  const floorHeatingRigsByZoneId = new Map<string, FloorHeatingZoneRig>();
  const heatedRoomTypes = new Set<RoomType>([
    'living',
    'living_dining',
    'dining',
    'master_bedroom',
    'bedroom',
    'study',
  ]);

  const thermostatBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1d24,
      roughness: 0.18,
      metalness: 0.34,
    })
  );
  const thermostatFrameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc2b6a3,
      roughness: 0.34,
      metalness: 0.68,
    })
  );
  const thermostatFrameGeo = trackGeo(new THREE.BoxGeometry(0.094, 0.094, 0.011));
  const thermostatFaceGeo = trackGeo(new THREE.BoxGeometry(0.084, 0.084, 0.008));
  const thermostatRingGeo = trackGeo(new THREE.RingGeometry(0.019, 0.025, 16));
  const thermostatHitGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.14));
  const fhWispGeo = trackGeo(new THREE.PlaneGeometry(0.32, 0.36));

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    if (!roomSpec || !heatedRoomTypes.has(roomSpec.type)) continue;

    const zoneId = `fh_${rm.id}`;
    const floorElevMm = roomSpec.floorElevationMm ?? 0;
    const pts2d = buildFloorHeatingSerpentineArcs2D(roomSpec.polygon);
    if (pts2d.length < 6) continue;

    const zoneGroup = new THREE.Group();
    zoneGroup.name = `fx_${zoneId}`;
    zoneGroup.userData = {
      selectableType: 'smart_device',
      deviceKind: 'floor_heating' as SmartInteractiveKind,
      entityId: zoneId,
    };

    const coilGroup = new THREE.Group();
    coilGroup.name = `coil_${zoneId}`;

    // 14.1 埋地双层柔光盘管（精确解析圆弧 + 高斯断面羽化 + 供回水温差渐变色，贴于 y=+2~3mm 位于地毯与家具底部下方）
    const floorBaseM = mm(floorElevMm);
    const haloRibbonGeo = trackGeo(
      buildSubFloorThermalRibbonGeometry(pts2d, 0.165, floorBaseM + 0.0022)
    );
    const haloRibbonMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(floorPipeHaloTex ? { map: floorPipeHaloTex } : {}),
        color: 0xffffff,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const haloRibbonMesh = new THREE.Mesh(haloRibbonGeo, haloRibbonMat);
    haloRibbonMesh.renderOrder = 1;
    haloRibbonMesh.raycast = () => {};
    coilGroup.add(haloRibbonMesh);

    const coreRibbonGeo = trackGeo(
      buildSubFloorThermalRibbonGeometry(pts2d, 0.058, floorBaseM + 0.003)
    );
    const coreRibbonMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(floorPipeCoreTex ? { map: floorPipeCoreTex } : {}),
        color: 0xffa058,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const coreRibbonMesh = new THREE.Mesh(coreRibbonGeo, coreRibbonMat);
    coreRibbonMesh.renderOrder = 1;
    coilGroup.add(coreRibbonMesh);

    // 14.2 地面多边形底层均匀辐射热晕（隔着地砖/木地板向外弥散柔和暖意）
    const shape = new THREE.Shape();
    roomSpec.polygon.forEach(([px, py], i) => {
      if (i === 0) shape.moveTo(mm(px), -mm(py));
      else shape.lineTo(mm(px), -mm(py));
    });
    shape.closePath();
    const washGeo = trackGeo(new THREE.ShapeGeometry(shape));
    washGeo.rotateX(-Math.PI / 2);
    const heatWashMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xff7a33,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const heatWashMesh = new THREE.Mesh(washGeo, heatWashMat);
    heatWashMesh.position.y = floorBaseM + 0.0015;
    heatWashMesh.renderOrder = 1;
    heatWashMesh.raycast = () => {};
    coilGroup.add(heatWashMesh);

    // 隐形地暖地面点击热区（仅在地暖开启或盘管透视可见时参与射线拾取，常态绝不误拦其他点击）
    const coilHitMesh = new THREE.Mesh(washGeo, invisibleHitMat);
    coilHitMesh.position.y = floorBaseM + 0.008;
    coilHitMesh.visible = false;
    coilGroup.add(coilHitMesh);

    // 14.3 极克制的地面上升热流光丝（仅采暖开启时缓缓上升）
    const wisps: FloorHeatingWispSlot[] = [];
    if (verticalWispTex) {
      const wispOffsets: Array<[number, number]> = [
        [-0.38, -0.22],
        [0.42, 0.18],
        [0, 0.34],
      ];
      wispOffsets.forEach(([ox, oz], wIdx) => {
        const wxMm = rm.centroidMm[0] + ox * 1000;
        const wyMm = rm.centroidMm[1] + oz * 1000;
        if (!isPointInPolygon(wxMm, wyMm, roomSpec.polygon)) return;
        const wMat = trackMat(
          new THREE.MeshBasicMaterial({
            map: verticalWispTex,
            color: 0xff9a52,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const wMesh = new THREE.Mesh(fhWispGeo, wMat);
        wMesh.position.set(mm(wxMm), mm(floorElevMm) + 0.18, mm(wyMm));
        wMesh.rotation.y = wIdx * 1.1;
        wMesh.renderOrder = 4;
        wMesh.raycast = () => {};
        wMesh.visible = false;
        coilGroup.add(wMesh);
        wisps.push({
          mesh: wMesh,
          material: wMat,
          baseX: mm(wxMm),
          baseY: mm(floorElevMm) + 0.14,
          baseZ: mm(wyMm),
          phaseOffset: wIdx * 0.33,
        });
      });
    }

    // 14.3b Custom GLSL 暖气升腾微丝与微光热尘（开启地暖或地暖透视时，在盘管上方 0.05m–0.55m 轻盈向上消散）
    let thermalWispsMesh: THREE.Mesh | null = null;
    let thermalWispsMat: THREE.ShaderMaterial | null = null;
    let thermalDustPoints: THREE.Points | null = null;
    let thermalDustMat: THREE.ShaderMaterial | null = null;

    const wispCount = clamp(Math.floor(pts2d.length / 7), 8, 18);
    const thermalAnchors: Array<{ x: number; yBase: number; z: number; height: number; phase: number }> = [];
    const thermalDustParticles: Array<{
      pos: [number, number, number];
      phase: number;
      size: number;
      param: [number, number, number];
    }> = [];

    for (let wi = 0; wi < wispCount; wi++) {
      const sampleIdx = Math.min(
        pts2d.length - 1,
        Math.floor(((wi + 0.5) / wispCount) * pts2d.length)
      );
      const [pxMm, pyMm] = pts2d[sampleIdx];
      if (!isPointInPolygon(pxMm, pyMm, roomSpec.polygon)) continue;
      const wx = mm(pxMm);
      const wz = mm(pyMm);
      const phase = ((wi * 0.6180339) % 1 + 1) % 1;
      // 高度严格克制在离地 0.05m -> 0.43m..0.53m（绝不超过 0.55m）
      const riseH = 0.38 + (wi % 4) * 0.032;
      thermalAnchors.push({
        x: wx,
        yBase: floorBaseM + 0.05,
        z: wz,
        height: riseH,
        phase,
      });

      // 每条微丝附近配 2 颗微光暖琥珀热尘缓缓上升消散
      for (let dj = 0; dj < 2; dj++) {
        const ang = (wi * 2.39996 + dj * 3.14159) % (Math.PI * 2);
        const rad = 0.05 + dj * 0.07;
        thermalDustParticles.push({
          pos: [wx + Math.cos(ang) * rad, floorBaseM + 0.05, wz + Math.sin(ang) * rad],
          phase: (phase + dj * 0.47) % 1,
          size: 7.5 + ((wi + dj) % 3) * 2.2,
          param: [0.028 + dj * 0.012, 0.36 + ((wi + dj) % 3) * 0.045, ang],
        });
      }
    }

    if (thermalAnchors.length > 0) {
      const thermalGeo = trackGeo(buildRisingThermalWispsGeometry(thermalAnchors, 0.062, 14));
      thermalWispsMat = trackMat(
        createThermalConvectionShaderMaterial({
          coreColor: 0xffe8c2,
          haloColor: 0xff8534,
          opacity: 0,
          riseSpeed: 0.44,
          intensity: 1.56,
        })
      );
      thermalWispsMesh = new THREE.Mesh(thermalGeo, thermalWispsMat);
      thermalWispsMesh.name = `thermal_wisps_${zoneId}`;
      thermalWispsMesh.renderOrder = 5;
      thermalWispsMesh.raycast = () => {};
      thermalWispsMesh.visible = false;
      coilGroup.add(thermalWispsMesh);
    }

    if (thermalDustParticles.length > 0) {
      const dustGeo = trackGeo(buildStardustPointsGeometry(thermalDustParticles));
      dustGeo.computeBoundingSphere();
      if (dustGeo.boundingSphere) {
        dustGeo.boundingSphere.radius += 0.65;
      }
      thermalDustMat = trackMat(
        createMicroStardustShaderMaterial({
          coreColor: 0xfff0d4,
          haloColor: 0xff8c3a,
          opacity: 0,
          sizeScale: 16,
          speed: 0.26,
          flowMode: 6,
          intensity: 1.52,
        })
      );
      thermalDustPoints = new THREE.Points(dustGeo, thermalDustMat);
      thermalDustPoints.name = `thermal_dust_${zoneId}`;
      thermalDustPoints.renderOrder = 6;
      thermalDustPoints.raycast = () => {};
      thermalDustPoints.visible = false;
      coilGroup.add(thermalDustPoints);
    }

    coilGroup.visible = false;
    zoneGroup.add(coilGroup);

    // 14.4 墙面 86 型黑曜玻璃地暖智能温控面板（贴实墙 1380mm 人体工学高度，始终可点选）
    const wallMount = findBestAcWallMount(rm.id, rm.centroidMm);
    let thermostatGroup: THREE.Group | null = null;
    let thermostatRingMat: THREE.MeshBasicMaterial | null = null;
    const thermostatElevMm = floorElevMm + 1380;

    if (wallMount) {
      const tg = new THREE.Group();
      tg.name = `thermostat_${zoneId}`;
      tg.position.set(mm(wallMount.xMm), mm(thermostatElevMm), mm(wallMount.yMm));
      tg.rotation.y = wallMount.rotationY;

      const frame = new THREE.Mesh(thermostatFrameGeo, thermostatFrameMat);
      frame.position.z = 0.006;
      tg.add(frame);

      const face = new THREE.Mesh(thermostatFaceGeo, thermostatBodyMat);
      face.position.z = 0.011;
      tg.add(face);

      thermostatRingMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x6b7280,
          transparent: true,
          opacity: 0.45,
          depthWrite: false,
        })
      );
      const ring = new THREE.Mesh(thermostatRingGeo, thermostatRingMat);
      ring.position.set(0, 0.004, 0.0165);
      ring.renderOrder = 4;
      tg.add(ring);

      const hit = new THREE.Mesh(thermostatHitGeo, invisibleHitMat);
      hit.position.z = 0.03;
      tg.add(hit);

      zoneGroup.add(tg);
      thermostatGroup = tg;
    }

    floorHeatingGroup.add(zoneGroup);
    floorHeatingRigsByZoneId.set(zoneId, {
      zoneId,
      roomId: rm.id,
      group: zoneGroup,
      coilGroup,
      coilHitMesh,
      coreRibbonMat,
      haloRibbonMat,
      heatWashMesh,
      heatWashMat,
      wisps,
      thermalWispsMesh,
      thermalWispsMat,
      thermalDustPoints,
      thermalDustMat,
      thermostatGroup,
      thermostatWallId: wallMount?.wallId,
      thermostatElevMm,
      thermostatRingMat,
      currentHeatLevel: 0,
      currentXrayLevel: 0,
      currentColor: new THREE.Color(0xff7d38),
    });
  }

  // 14.5 厨房/家政区壁挂暗装水地暖分集水器面板（任意分区采暖时呈现柔和冷热分流微光条）
  let manifoldGroup: THREE.Group | null = null;
  let manifoldWallId: string | undefined;
  let manifoldSupplyMat: THREE.MeshBasicMaterial | null = null;
  let manifoldReturnMat: THREE.MeshBasicMaterial | null = null;
  const kitchenRoomMetric =
    compiled.roomMetrics.find((r) => r.type === 'kitchen') ??
    compiled.roomMetrics.find((r) => r.type === 'entry');
  if (kitchenRoomMetric) {
    const mMount = findBestAcWallMount(kitchenRoomMetric.id, kitchenRoomMetric.centroidMm);
    if (mMount) {
      const mg = new THREE.Group();
      mg.name = 'fx_floor_heating_manifold';
      mg.position.set(mm(mMount.xMm), 0.62, mm(mMount.yMm));
      mg.rotation.y = mMount.rotationY;

      const boxGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.24, 0.036));
      const boxMesh = new THREE.Mesh(boxGeo, acSplitBodyMat);
      boxMesh.position.z = 0.018;
      mg.add(boxMesh);

      const barGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.012, 0.008));
      manifoldSupplyMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xff6b2b,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        })
      );
      const supplyBar = new THREE.Mesh(barGeo, manifoldSupplyMat);
      supplyBar.position.set(0, 0.042, 0.038);
      mg.add(supplyBar);

      manifoldReturnMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
        })
      );
      const returnBar = new THREE.Mesh(barGeo, manifoldReturnMat);
      returnBar.position.set(0, -0.042, 0.038);
      mg.add(returnBar);

      floorHeatingGroup.add(mg);
      manifoldGroup = mg;
      manifoldWallId = mMount.wallId;
    }
  }

  // =========================================================================
  // 15. 全屋柔和半透明空间 Wi-Fi 光域覆盖 + 克制 2 道柔波 + 真实硬件呼吸灯 (fx_wifi_coverage)
  //     彻底淘汰交叉蜘蛛网细线：每节点仅渲染「1 层外轮廓裁剪柔边光域面 + 2 道平滑扩散柔波」；
  //     全链路按 compiled.spec.walls 建筑外轮廓 + 房间楼板/吊顶真实 3D 射线裁剪（0 越界、0 穿地板、10/10 全覆盖）。
  // =========================================================================
  const wifiCoverageGroup = new THREE.Group();
  wifiCoverageGroup.name = 'fx_wifi_coverage';
  wifiCoverageGroup.visible = false;
  const wifiHardwareLedGroup = new THREE.Group();
  wifiHardwareLedGroup.name = 'fx_wifi_hardware_leds';
  const wifiHardwareHaloGroup = new THREE.Group();
  wifiHardwareHaloGroup.name = 'fx_wifi_hardware_halos';
  wifiHardwareHaloGroup.visible = false;
  const sharedWifiLedMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] = [
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    ),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    ),
  ];
  const sharedWifiHaloMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] | null =
    radialGlowTex
      ? [
          trackMat(
            new THREE.MeshBasicMaterial({
              map: radialGlowTex,
              color: 0x0ea5e9,
              transparent: true,
              opacity: 0,
              blending: THREE.NormalBlending,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          ),
          trackMat(
            new THREE.MeshBasicMaterial({
              map: radialGlowTex,
              color: 0x0ea5e9,
              transparent: true,
              opacity: 0,
              blending: THREE.NormalBlending,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          ),
        ]
      : null;
  const wifiRigs: WifiCoverageRig[] = [];
  const wifiCoverageBuilders: Array<() => void> = [];
  const wifiCoverageGeos: THREE.BufferGeometry[] = [];
  const wifiCoverageMats: THREE.Material[] = [];
  const trackWifiGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    wifiCoverageGeos.push(geo);
    return geo;
  };
  const trackWifiMat = <T extends THREE.Material>(mat: T): T => {
    wifiCoverageMats.push(mat);
    return mat;
  };
  let wifiCoverageBuilt = false;
  let wifiVeilFieldTex: THREE.CanvasTexture | null = null;
  let arcTipFadeTex: THREE.CanvasTexture | null = null;
  const ensureWifiCoverageBuilt = () => {
    if (wifiCoverageBuilt) return;
    wifiCoverageBuilt = true;
    wifiVeilFieldTex = createWifiVeilFieldTexture();
    arcTipFadeTex = createArcTipFadeTexture();
    for (const buildNodeCoverage of wifiCoverageBuilders) {
      buildNodeCoverage();
    }
  };
  const disposeWifiCoverage = () => {
    if (!wifiCoverageBuilt) return;
    wifiCoverageBuilt = false;
    for (const wr of wifiRigs) {
      wr.group.clear();
      wr.waveArcs.length = 0;
      wr.fieldMat = null;
    }
    wifiCoverageGroup.clear();
    for (const g of wifiCoverageGeos) g.dispose();
    wifiCoverageGeos.length = 0;
    for (const m of wifiCoverageMats) m.dispose();
    wifiCoverageMats.length = 0;
    if (wifiVeilFieldTex) {
      wifiVeilFieldTex.dispose();
      wifiVeilFieldTex = null;
    }
    if (arcTipFadeTex) {
      arcTipFadeTex.dispose();
      arcTipFadeTex = null;
    }
  };

  // 提取建筑外墙轮廓线段用于 3D Wi-Fi 真实射线裁剪（若无 exterior 墙则回退全墙集）
  const exteriorWallSegmentsMm: ExteriorSeg2DMm[] = compiled.spec.walls
    .filter((w) => w.type === 'exterior')
    .map((w) => ({
      ax: w.start[0],
      ay: w.start[1],
      bx: w.end[0],
      by: w.end[1],
    }));
  const wifiBoundarySegmentsMm: ExteriorSeg2DMm[] =
    exteriorWallSegmentsMm.length > 0
      ? exteriorWallSegmentsMm
      : compiled.spec.walls.map((w) => ({
          ax: w.start[0],
          ay: w.start[1],
          bx: w.end[0],
          by: w.end[1],
        }));
  const defaultCeilingHeightM = mm(compiled.standards.architecture.ceilingHeight);

  // 真实设备本体极简呼吸指示灯与克制微光点缀
  const ceilingLedRingGeo = trackGeo(new THREE.RingGeometry(0.085, 0.099, 16));
  ceilingLedRingGeo.rotateX(Math.PI / 2);
  const hardwareMicroHaloGeo = trackGeo(new THREE.PlaneGeometry(0.28, 0.28));
  hardwareMicroHaloGeo.rotateX(-Math.PI / 2);
  const panelMicroHaloGeo = trackGeo(new THREE.PlaneGeometry(0.22, 0.22));
  const routerLedBarGeo = trackGeo(new THREE.BoxGeometry(0.19, 0.011, 0.01));
  const routerAntTipGeo = trackGeo(new THREE.SphereGeometry(0.0105, 8, 6));
  const panelLedBarGeo = trackGeo(new THREE.BoxGeometry(0.078, 0.009, 0.008));

  for (const item of compiled.resolvedItems) {
    const isWifi =
      item.asset.id === 'wifi_ac_router' ||
      item.asset.id === 'wifi_ceiling_ap' ||
      item.asset.id === 'wifi_ap_panel' ||
      Boolean(item.spec.params?.eeveeWifiSource);
    if (!isWifi) continue;

    const deviceKind: WifiCoverageRig['deviceKind'] =
      item.asset.id === 'wifi_ac_router'
        ? 'wifi_ac_router'
        : item.asset.id === 'wifi_ceiling_ap'
          ? 'wifi_ceiling_ap'
          : 'wifi_ap_panel';

    const originMm: Vec2Mm = [item.xMm, item.yMm];
    const deviceWorldY = mm(item.elevationMm);
    const wM = mm(item.size.width);
    const dM = mm(item.size.depth);
    const hM = mm(item.size.height);
    const hostRoomSpec = item.spec.roomId ? roomMap.get(item.spec.roomId) : undefined;
    const nodeFloorYM = mm(hostRoomSpec?.floorElevationMm ?? 0) + 0.055;
    const nodeCeilYM = Math.max(nodeFloorYM + 1.2, defaultCeilingHeightM - 0.06);

    const hwGroup = new THREE.Group();
    hwGroup.position.set(mm(originMm[0]), deviceWorldY, mm(originMm[1]));
    hwGroup.rotation.y = item.rotationRad;

    const hwHaloGroup = new THREE.Group();
    hwHaloGroup.position.set(mm(originMm[0]), deviceWorldY, mm(originMm[1]));
    hwHaloGroup.rotation.y = item.rotationRad;

    const wg = new THREE.Group();
    wg.position.set(mm(originMm[0]), deviceWorldY, mm(originMm[1]));
    wg.rotation.y = item.rotationRad;

    const wifiPhaseIdx = wifiRigs.length % 2;
    const hardwareLedMat = sharedWifiLedMats[wifiPhaseIdx];
    const hardwareHaloMat = sharedWifiHaloMats ? sharedWifiHaloMats[wifiPhaseIdx] : null;
    const waveArcs: WifiWaveArcSlot[] = [];

    const customCoverageMm =
      typeof item.spec.params?.eeveeCoverageRadiusMm === 'number' &&
      item.spec.params.eeveeCoverageRadiusMm >= 800
        ? item.spec.params.eeveeCoverageRadiusMm
        : undefined;

    const createWifiFieldMat = () =>
      trackWifiMat(
        new THREE.MeshBasicMaterial({
          ...(wifiVeilFieldTex ? { map: wifiVeilFieldTex } : {}),
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.16,
          blending: THREE.NormalBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );

    const wifiRig: WifiCoverageRig = {
      group: wg,
      deviceKind,
      waveArcs,
      fieldMat: null,
      hardwareLedMat,
      hardwareHaloMat: null,
    };

    if (deviceKind === 'wifi_ceiling_ap') {
      const maxRadiusM = customCoverageMm
        ? THREE.MathUtils.clamp(customCoverageMm / 1000, 2.2, 6.2)
        : 3.6;
      const capDropM = 1.02;
      const emitY = -hM - 0.006;
      const emitWorldYM = deviceWorldY + emitY;

      const ledRing = new THREE.Mesh(ceilingLedRingGeo, hardwareLedMat);
      ledRing.position.set(0, emitY + 0.002, 0);
      ledRing.renderOrder = 9;
      ledRing.raycast = () => {};
      hwGroup.add(ledRing);

      if (hardwareHaloMat) {
        const haloMesh = new THREE.Mesh(hardwareMicroHaloGeo, hardwareHaloMat);
        haloMesh.position.set(0, emitY - 0.002, 0);
        haloMesh.renderOrder = 8;
        haloMesh.raycast = () => {};
        hwHaloGroup.add(haloMesh);
      }

      wifiCoverageBuilders.push(() => {
        const fieldMat = createWifiFieldMat();
        wifiRig.fieldMat = fieldMat;
        wifiCoverageGroup.add(wg);
        const emitterRoot = new THREE.Group();
        emitterRoot.position.set(0, emitY, 0);
        wg.add(emitterRoot);

        // 柔和半透明覆盖光域（离地 0.075m，按建筑外轮廓真实裁剪，零蜘蛛网）
        const fieldGeo = trackWifiGeo(
          buildClippedWifiCoverageFieldGeometry(
            originMm,
            nodeFloorYM + 0.02,
            emitWorldYM,
            item.rotationRad,
            maxRadiusM,
            null,
            nodeFloorYM,
            nodeCeilYM,
            wifiBoundarySegmentsMm
          )
        );
        const fieldMesh = new THREE.Mesh(fieldGeo, fieldMat);
        fieldMesh.renderOrder = 6;
        fieldMesh.raycast = () => {};
        emitterRoot.add(fieldMesh);

        // 仅 2 道克制平滑扩散柔波环（零经线网格、零交叉杂线）
        const nodeRingGeo = trackWifiGeo(
          buildClippedWifiHorizontalRingGeometry(
            originMm,
            emitWorldYM,
            item.rotationRad,
            maxRadiusM,
            nodeFloorYM,
            nodeCeilYM,
            wifiBoundarySegmentsMm,
            0.024
          )
        );
        for (let i = 0; i < 2; i++) {
          const ringMat = trackWifiMat(
            new THREE.MeshBasicMaterial({
              color: 0x38bdf8,
              transparent: true,
              opacity: 0,
              blending: THREE.NormalBlending,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          );
          const ringMesh = new THREE.Mesh(nodeRingGeo, ringMat);
          ringMesh.renderOrder = 8;
          ringMesh.raycast = () => {};
          emitterRoot.add(ringMesh);
          waveArcs.push({
            node: ringMesh,
            materials: [ringMat],
            phaseOffset: i / 2,
            minRadiusM: 0.28,
            maxRadiusM,
            capDropM,
          });
        }
      });
    } else if (deviceKind === 'wifi_ac_router') {
      const maxRadiusM = customCoverageMm
        ? THREE.MathUtils.clamp(customCoverageMm / 1000, 2.1, 6.0)
        : 3.45;
      const bodyH = hM * 0.44;
      const bodyCenterY = -hM * 0.22;
      const antCenterY = bodyCenterY + bodyH * 0.5 + hM * 0.34;
      const antCenterZ = dM * 0.22;
      const emitWorldOriginMm: Vec2Mm = [
        originMm[0] + Math.sin(item.rotationRad) * antCenterZ * 1000,
        originMm[1] + Math.cos(item.rotationRad) * antCenterZ * 1000,
      ];
      const emitWorldYM = deviceWorldY + antCenterY;

      const ledBar = new THREE.Mesh(routerLedBarGeo, hardwareLedMat);
      ledBar.position.set(0, bodyCenterY + bodyH * 0.14, dM + 0.004);
      ledBar.renderOrder = 9;
      ledBar.raycast = () => {};
      hwGroup.add(ledBar);

      const antTips: Array<[number, number, number]> = [
        [-wM * 0.39, bodyCenterY + bodyH * 0.5 + hM * 0.62, dM * 0.24],
        [-wM * 0.15, bodyCenterY + bodyH * 0.5 + hM * 0.54, dM * 0.2],
        [wM * 0.15, bodyCenterY + bodyH * 0.5 + hM * 0.54, dM * 0.2],
        [wM * 0.39, bodyCenterY + bodyH * 0.5 + hM * 0.62, dM * 0.24],
      ];
      for (const [ax, ay, az] of antTips) {
        const tipMesh = new THREE.Mesh(routerAntTipGeo, hardwareLedMat);
        tipMesh.position.set(ax, ay + 0.004, az);
        tipMesh.renderOrder = 9;
        tipMesh.raycast = () => {};
        hwGroup.add(tipMesh);
      }

      if (hardwareHaloMat) {
        const haloMesh = new THREE.Mesh(hardwareMicroHaloGeo, hardwareHaloMat);
        haloMesh.position.set(0, bodyCenterY - bodyH * 0.5, dM * 0.5);
        haloMesh.renderOrder = 8;
        haloMesh.raycast = () => {};
        hwHaloGroup.add(haloMesh);
      }

      wifiCoverageBuilders.push(() => {
        const fieldMat = createWifiFieldMat();
        wifiRig.fieldMat = fieldMat;
        wifiCoverageGroup.add(wg);
        const emitterRoot = new THREE.Group();
        emitterRoot.position.set(0, antCenterY, antCenterZ);
        wg.add(emitterRoot);

        // 柔和半透明主路由覆盖光域（离地 0.08m，外轮廓裁剪）
        const fieldGeo = trackWifiGeo(
          buildClippedWifiCoverageFieldGeometry(
            emitWorldOriginMm,
            nodeFloorYM + 0.025,
            emitWorldYM,
            item.rotationRad,
            maxRadiusM,
            null,
            nodeFloorYM,
            nodeCeilYM,
            wifiBoundarySegmentsMm
          )
        );
        const fieldMesh = new THREE.Mesh(fieldGeo, fieldMat);
        fieldMesh.renderOrder = 6;
        fieldMesh.raycast = () => {};
        emitterRoot.add(fieldMesh);

        // 仅 2 道克制水平平滑柔波环（零交叉倾角笼与拱弧）
        const nodeRingGeo = trackWifiGeo(
          buildClippedWifiHorizontalRingGeometry(
            emitWorldOriginMm,
            emitWorldYM,
            item.rotationRad,
            maxRadiusM,
            nodeFloorYM,
            nodeCeilYM,
            wifiBoundarySegmentsMm,
            0.022
          )
        );
        for (let i = 0; i < 2; i++) {
          const ringMat = trackWifiMat(
            new THREE.MeshBasicMaterial({
              color: 0x38bdf8,
              transparent: true,
              opacity: 0,
              blending: THREE.NormalBlending,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          );
          const ringMesh = new THREE.Mesh(nodeRingGeo, ringMat);
          ringMesh.renderOrder = 8;
          ringMesh.raycast = () => {};
          emitterRoot.add(ringMesh);
          waveArcs.push({
            node: ringMesh,
            materials: [ringMat],
            phaseOffset: i / 2,
            minRadiusM: 0.24,
            maxRadiusM,
          });
        }
      });
    } else {
      // wifi_ap_panel：86 墙面面板顶部状态灯条 + 柔边扇形光域 + 2 道水平前向柔波（零垂直交叉线）
      const maxRadiusM = customCoverageMm
        ? THREE.MathUtils.clamp(customCoverageMm / 1000, 1.8, 4.8)
        : 2.85;
      const emitZ = dM + 0.008;
      const emitWorldOriginMm: Vec2Mm = [
        originMm[0] + Math.sin(item.rotationRad) * emitZ * 1000,
        originMm[1] + Math.cos(item.rotationRad) * emitZ * 1000,
      ];
      const emitWorldYM = deviceWorldY;

      const ledBar = new THREE.Mesh(panelLedBarGeo, hardwareLedMat);
      ledBar.position.set(0, hM * 0.32, dM + 0.003);
      ledBar.renderOrder = 9;
      ledBar.raycast = () => {};
      hwGroup.add(ledBar);

      if (hardwareHaloMat) {
        const haloMesh = new THREE.Mesh(panelMicroHaloGeo, hardwareHaloMat);
        haloMesh.position.set(0, 0, dM + 0.005);
        haloMesh.renderOrder = 8;
        haloMesh.raycast = () => {};
        hwHaloGroup.add(haloMesh);
      }

      wifiCoverageBuilders.push(() => {
        const fieldMat = createWifiFieldMat();
        wifiRig.fieldMat = fieldMat;
        wifiCoverageGroup.add(wg);
        const emitterRoot = new THREE.Group();
        emitterRoot.position.set(0, 0, emitZ);
        wg.add(emitterRoot);

        // ±70° 前向柔和扇形覆盖光域（离地 0.07m，按外墙多边形精确裁剪）
        const fieldGeo = trackWifiGeo(
          buildClippedWifiCoverageFieldGeometry(
            emitWorldOriginMm,
            nodeFloorYM + 0.015,
            emitWorldYM,
            item.rotationRad,
            maxRadiusM,
            THREE.MathUtils.degToRad(70),
            nodeFloorYM,
            nodeCeilYM,
            wifiBoundarySegmentsMm
          )
        );
        const fieldMesh = new THREE.Mesh(fieldGeo, fieldMat);
        fieldMesh.renderOrder = 6;
        fieldMesh.raycast = () => {};
        emitterRoot.add(fieldMesh);

        // 仅 2 道水平前向平滑扩散柔波（移除垂直穿插线，彻底消除蜘蛛网感）
        const nodeHorizArcGeo = trackWifiGeo(
          buildClippedForwardFanArcGeometry(
            'horizontal',
            THREE.MathUtils.degToRad(70),
            emitWorldOriginMm,
            emitWorldYM,
            item.rotationRad,
            maxRadiusM,
            nodeFloorYM,
            nodeCeilYM,
            wifiBoundarySegmentsMm,
            0.02
          )
        );
        for (let i = 0; i < 2; i++) {
          const hMat = trackWifiMat(
            new THREE.MeshBasicMaterial({
              ...(arcTipFadeTex ? { map: arcTipFadeTex } : {}),
              color: 0x38bdf8,
              transparent: true,
              opacity: 0,
              blending: THREE.NormalBlending,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          );
          const hMesh = new THREE.Mesh(nodeHorizArcGeo, hMat);
          hMesh.renderOrder = 8;
          hMesh.raycast = () => {};
          emitterRoot.add(hMesh);
          waveArcs.push({
            node: hMesh,
            materials: [hMat],
            phaseOffset: i / 2,
            minRadiusM: 0.2,
            maxRadiusM,
          });
        }
      });
    }

    wifiRig.hardwareHaloMat = hardwareHaloMat;
    wifiHardwareLedGroup.add(hwGroup);
    if (hwHaloGroup.children.length > 0) {
      wifiHardwareHaloGroup.add(hwHaloGroup);
    }
    wifiRigs.push(wifiRig);
  }
  mergeGroupMeshesByMaterial(wifiHardwareLedGroup, {
    disposeOriginals: false,
    onCreatedGeometry: trackGeo,
  });
  mergeGroupMeshesByMaterial(wifiHardwareHaloGroup, {
    disposeOriginals: false,
    onCreatedGeometry: trackGeo,
  });
  root.add(wifiHardwareLedGroup);
  root.add(wifiHardwareHaloGroup);
  root.add(wifiCoverageGroup);

  // =========================================================================
  // 15.5 离家布防玄关/客厅安防极细雷达波纹层 (fx_security_radar，严格内切于室内房间，绝不越墙外溢)
  // =========================================================================
  const securityRadarGroup = new THREE.Group();
  securityRadarGroup.name = 'fx_security_radar';
  securityRadarGroup.visible = false;
  const securityRadarRigs: SecurityRadarRig[] = [];
  const securityRadarRingGeo = trackGeo(new THREE.RingGeometry(0.955, 1.0, 48));
  securityRadarRingGeo.rotateX(-Math.PI / 2);

  const radarAnchorRooms = compiled.roomMetrics.filter((rm) => {
    const t = roomMap.get(rm.id)?.type;
    return t === 'entry' || t === 'living' || t === 'living_dining';
  });
  for (const rm of radarAnchorRooms.slice(0, 2)) {
    const roomSpec = roomMap.get(rm.id);
    const floorY = mm(roomSpec?.floorElevationMm ?? 0) + 0.04;
    const maxRadiusM = roomSpec
      ? computeRoomInscribedRadiusM(rm.centroidMm, roomSpec.polygon)
      : 0.85;
    const rg = new THREE.Group();
    rg.position.set(mm(rm.centroidMm[0]), floorY, mm(rm.centroidMm[1]));
    const rings: SecurityRadarRig['rings'] = [];
    for (let i = 0; i < 2; i++) {
      const mat = trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x059669,
          transparent: true,
          opacity: 0.5,
          blending: THREE.NormalBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        })
      );
      const mesh = new THREE.Mesh(securityRadarRingGeo, mat);
      mesh.position.y = i * 0.0015;
      mesh.renderOrder = 8;
      mesh.raycast = () => {};
      rg.add(mesh);
      rings.push({ mesh, material: mat, phaseOffset: i * 0.5 });
    }
    securityRadarGroup.add(rg);
    securityRadarRigs.push({ group: rg, maxRadiusM, rings });
  }
  securityGroup.add(securityRadarGroup);

  // =========================================================================
  // 静态特效硬件合批 + 隐形点击热区移至 Layer 2（不参与 WebGL 渲染遍，仅参与 Raycaster 射线拾取）
  // =========================================================================
  for (const curtain of curtainRigs) {
    mergeGroupMeshesByMaterial(curtain.rodGroup, {
      disposeOriginals: false,
      onCreatedGeometry: trackGeo,
    });
  }
  for (const rig of centralAcRigsByRoomId.values()) {
    mergeGroupMeshesByMaterial(rig.group, {
      keepPredicate: (mesh) =>
        mesh.material === rig.ledMat ||
        Boolean(rig.airflowGroup && mesh.parent === rig.airflowGroup),
      disposeOriginals: false,
      onCreatedGeometry: trackGeo,
    });
  }
  // 踢脚线灯带按材质/宿主墙合批：heroMode 压降至 2 Draw Calls，独立模式按 (wallId, stripTopMm) 同墙合批
  if (heroMode) {
    mergeGroupMeshesByMaterial(baseboardGroup, {
      disposeOriginals: false,
      onCreatedGeometry: trackGeo,
    });
    baseboardSegments.length = 0;
  } else if (baseboardSegments.length >= 2) {
    const bbBuckets = new Map<string, BaseboardSegment[]>();
    for (const seg of baseboardSegments) {
      const k = `${seg.wallId}|${seg.stripTopMm}`;
      const list = bbBuckets.get(k);
      if (list) list.push(seg);
      else bbBuckets.set(k, [seg]);
    }
    const mergedBbSegments: BaseboardSegment[] = [];
    for (const list of bbBuckets.values()) {
      if (list.length < 2) {
        mergedBbSegments.push(list[0]);
        continue;
      }
      const strips = list.map((s) => s.stripMesh);
      const washes = list.map((s) => s.washMesh).filter((m): m is THREE.Mesh => m !== null);
      const stripBatch = buildNonDestructiveMergedBatch(strips, baseboardGroup);
      let mergedStrip = list[0].stripMesh;
      if (stripBatch.group.children.length === 1 && stripBatch.group.children[0] instanceof THREE.Mesh) {
        for (const g of stripBatch.createdGeometries) trackGeo(g);
        for (const m of stripBatch.batchedSources) m.parent?.remove(m);
        mergedStrip = stripBatch.group.children[0];
        baseboardGroup.add(mergedStrip);
      } else {
        for (const g of stripBatch.createdGeometries) g.dispose();
        mergedBbSegments.push(...list);
        continue;
      }
      let mergedWash: THREE.Mesh | null = list[0].washMesh;
      if (washes.length >= 2) {
        const washBatch = buildNonDestructiveMergedBatch(washes, baseboardGroup);
        if (washBatch.group.children.length === 1 && washBatch.group.children[0] instanceof THREE.Mesh) {
          for (const g of washBatch.createdGeometries) trackGeo(g);
          for (const m of washBatch.batchedSources) m.parent?.remove(m);
          mergedWash = washBatch.group.children[0];
          baseboardGroup.add(mergedWash);
        } else {
          for (const g of washBatch.createdGeometries) g.dispose();
        }
      }
      mergedBbSegments.push({
        wallId: list[0].wallId,
        stripTopMm: list[0].stripTopMm,
        stripMesh: mergedStrip,
        washMesh: mergedWash,
      });
    }
    baseboardSegments.length = 0;
    baseboardSegments.push(...mergedBbSegments);
  }
  for (const rig of archStripRigs.values()) {
    if (heroMode) {
      // 官网展厅全墙体模式下，将同灯带分区内所有静态段跨墙合批为每材质 1 个 Mesh，压降 ~120 Draw Calls
      const staticSegs = rig.segments.filter(
        (seg) => !seg.noMainOnly && !seg.hideWhenCentralAcRoomId
      );
      const staticMeshes: THREE.Mesh[] = [];
      for (const seg of staticSegs) {
        seg.group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          if (obj.material === invisibleHitMat || obj.material === acHitMat) return;
          if (obj.userData?.__tvHaloMat) return;
          staticMeshes.push(obj);
        });
      }
      if (staticMeshes.length >= 2) {
        const batch = buildNonDestructiveMergedBatch(staticMeshes, rig.group);
        for (const g of batch.createdGeometries) trackGeo(g);
        for (const m of batch.batchedSources) m.parent?.remove(m);
        for (const ch of [...batch.group.children]) {
          rig.group.add(ch);
        }
      }
      for (const seg of rig.segments) {
        if (!seg.noMainOnly && !seg.hideWhenCentralAcRoomId) continue;
        mergeGroupMeshesByMaterial(seg.group, {
          keepPredicate: (mesh) => Boolean(mesh.userData?.__tvHaloMat),
          disposeOriginals: false,
          onCreatedGeometry: trackGeo,
        });
      }
    } else {
      // 独立交互模式下按 (wallId, elevMm, noMainOnly, hideWhenCentralAcRoomId) 同可见域合批，兼顾剖切显隐与 Draw Calls 压降
      const segBuckets = new Map<string, ArchLightStripSegment[]>();
      for (const seg of rig.segments) {
        const k = `${seg.wallId ?? '__free__'}|${Math.round(seg.elevMm / 50)}|${seg.noMainOnly ? 1 : 0}|${seg.hideWhenCentralAcRoomId ?? ''}`;
        const list = segBuckets.get(k);
        if (list) list.push(seg);
        else segBuckets.set(k, [seg]);
      }
      for (const list of segBuckets.values()) {
        if (list.length < 2) {
          mergeGroupMeshesByMaterial(list[0].group, {
            keepPredicate: (mesh) => Boolean(mesh.userData?.__tvHaloMat),
            disposeOriginals: false,
            onCreatedGeometry: trackGeo,
          });
          continue;
        }
        const hostGroup = list[0].group;
        const staticMeshes: THREE.Mesh[] = [];
        for (const seg of list) {
          seg.group.traverse((obj: THREE.Object3D) => {
            if (!(obj instanceof THREE.Mesh)) return;
            if (obj.material === invisibleHitMat || obj.material === acHitMat) return;
            if (obj.userData?.__tvHaloMat) return;
            staticMeshes.push(obj);
          });
        }
        if (staticMeshes.length >= 2) {
          const batch = buildNonDestructiveMergedBatch(staticMeshes, hostGroup);
          for (const g of batch.createdGeometries) trackGeo(g);
          for (const m of batch.batchedSources) m.parent?.remove(m);
          for (const ch of [...batch.group.children]) {
            hostGroup.add(ch);
          }
        }
      }
    }
  }
  for (const rig of noMainLightRigs.values()) {
    mergeGroupMeshesByMaterial(rig.group, {
      keepPredicate: (mesh) => mesh.material === rig.beamMat || mesh.material === rig.spotPoolMat,
      disposeOriginals: false,
      onCreatedGeometry: trackGeo,
    });
    // 将同房间全部筒射灯光束圆台合批为 1 个 Mesh、全部光斑圆盘合批为 1 个 Mesh
    if (rig.beamMeshes.length >= 2) {
      const bBatch = buildNonDestructiveMergedBatch(rig.beamMeshes, rig.group);
      if (bBatch.group.children.length > 0) {
        for (const g of bBatch.createdGeometries) trackGeo(g);
        for (const m of bBatch.batchedSources) m.parent?.remove(m);
        const mergedBeams: THREE.Mesh[] = [];
        for (const ch of [...bBatch.group.children]) {
          if (ch instanceof THREE.Mesh) {
            ch.visible = false;
            rig.group.add(ch);
            mergedBeams.push(ch);
          }
        }
        rig.beamMeshes.length = 0;
        rig.beamMeshes.push(...mergedBeams);
      }
    }
    if (rig.poolMeshes.length >= 2) {
      const pBatch = buildNonDestructiveMergedBatch(rig.poolMeshes, rig.group);
      if (pBatch.group.children.length > 0) {
        for (const g of pBatch.createdGeometries) trackGeo(g);
        for (const m of pBatch.batchedSources) m.parent?.remove(m);
        const mergedPools: THREE.Mesh[] = [];
        for (const ch of [...pBatch.group.children]) {
          if (ch instanceof THREE.Mesh) {
            ch.visible = false;
            rig.group.add(ch);
            mergedPools.push(ch);
          }
        }
        rig.poolMeshes.length = 0;
        rig.poolMeshes.push(...mergedPools);
      }
    }
  }
  // 跨房间合批无主灯静态顶面五金（导轨/筒灯外框/防眩杯）：全屋 10 间共用 3 套全局材质，
  // 非破坏性合批至 noMainLightingGroup，原网格移至 Layer 2 保持各房间点击拾取与 beamKind 契约 100% 不变
  {
    const noMainStaticMats = new Set<THREE.Material>([
      trackRailMat,
      downlightTrimMat,
      downlightBaffleMat,
    ]);
    const noMainStaticMeshes: THREE.Mesh[] = [];
    for (const rig of noMainLightRigs.values()) {
      rig.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
        if (Array.isArray(obj.material) || !noMainStaticMats.has(obj.material)) return;
        noMainStaticMeshes.push(obj);
      });
    }
    if (noMainStaticMeshes.length >= 2) {
      const batch = buildNonDestructiveMergedBatch(noMainStaticMeshes, noMainLightingGroup);
      for (const g of batch.createdGeometries) trackGeo(g);
      for (const m of batch.batchedSources) m.layers.set(2);
      noMainLightingGroup.add(batch.group);
    }
  }
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && (obj.material === invisibleHitMat || obj.material === acHitMat)) {
      obj.layers.set(2);
    }
  });

  // =========================================================================
  // 非破坏性动态静态合批管理器（全墙未剖切时合并跨房间/跨设备静态同材质硬件，剖切或集合变化时零残影回退 Layer 0）
  // =========================================================================
  interface DynamicStaticBatch {
    signature: string;
    active: boolean;
    group: THREE.Group | null;
    sources: THREE.Mesh[];
    geos: THREE.BufferGeometry[];
  }
  const createDynamicStaticBatch = (): DynamicStaticBatch => ({
    signature: '',
    active: false,
    group: null,
    sources: [],
    geos: [],
  });
  const clearDynamicStaticBatch = (batch: DynamicStaticBatch, parent: THREE.Object3D): void => {
    if (batch.active) {
      for (const m of batch.sources) m.layers.set(0);
      batch.active = false;
    }
    if (batch.group) {
      parent.remove(batch.group);
      batch.group = null;
    }
    for (const g of batch.geos) g.dispose();
    batch.geos = [];
    batch.sources = [];
    batch.signature = '';
  };
  const syncDynamicStaticBatch = (
    batch: DynamicStaticBatch,
    parent: THREE.Object3D,
    shouldEnable: boolean,
    signature: string,
    collectSources: () => THREE.Mesh[]
  ): void => {
    if (!shouldEnable) {
      if (batch.active) {
        for (const m of batch.sources) m.layers.set(0);
        if (batch.group) batch.group.visible = false;
        batch.active = false;
      }
      return;
    }
    if (batch.group && batch.signature === signature) {
      if (!batch.active) {
        for (const m of batch.sources) m.layers.set(2);
        batch.group.visible = true;
        batch.active = true;
      }
      return;
    }
    clearDynamicStaticBatch(batch, parent);
    const candidates = collectSources();
    if (candidates.length < 2) return;
    const builtBatch = buildNonDestructiveMergedBatch(candidates, parent);
    if (builtBatch.batchedSources.length < 2) {
      for (const g of builtBatch.createdGeometries) g.dispose();
      return;
    }
    batch.group = builtBatch.group;
    batch.sources = builtBatch.batchedSources;
    batch.geos = builtBatch.createdGeometries;
    batch.signature = signature;
    for (const m of batch.sources) m.layers.set(2);
    parent.add(batch.group);
    batch.active = true;
  };

  const securityStaticBatch = createDynamicStaticBatch();
  const centralAcStaticBatch = createDynamicStaticBatch();
  const thermostatStaticBatch = createDynamicStaticBatch();
  const curtainRodStaticBatch = createDynamicStaticBatch();
  const baseboardFullStaticBatch = createDynamicStaticBatch();
  const archStripsFullStaticBatch = createDynamicStaticBatch();
  const securityStaticMats = new Set<THREE.Material>([
    sensorWhiteMat,
    sensorDarkVentMat,
    lockEscutcheonMat,
    camPodAccentMat,
  ]);
  const centralAcStaticMats = new Set<THREE.Material>([acSoffitMat, acVentSlotMat]);
  const thermostatStaticMats = new Set<THREE.Material>([thermostatFrameMat, thermostatBodyMat]);

  // =========================================================================
  // 状态更新辅助色对象（零每帧 GC 分配）
  // =========================================================================
  const tmpColorA = new THREE.Color();
  const tmpColorB = new THREE.Color();
  const chevronCyan = new THREE.Color(0x7bc6e8);
  const chevronAmber = new THREE.Color(0xff9c42);
  const tvColorBlue = new THREE.Color(0xffb56b);
  const tvColorIndigo = new THREE.Color(0x52a8d8);
  const switchOnColor = new THREE.Color(0xf6d89c);
  const switchOffColor = new THREE.Color(0xd4d0c8);
  const washerCyanColor = new THREE.Color(0xdce2ea);
  const washerVioletColor = new THREE.Color(0xedf0f4);
  const toiletWarmColor = new THREE.Color(0xf7dfa8);
  const toiletAquaColor = new THREE.Color(0xf0e4cf);

  // 预分配每帧复用集合与累加器（彻底消除热循环 GC 抖动）
  const shadowWinnerIds = new Set<string>();
  const shadowCandidates: RoomLightRig[] = [];
  const curtainStateByOpeningId = new Map<string, SmartHomeState['curtains'][number]>();
  const roomAcStateMap = new Map<string, SmartHomeState['acs'][number]>();
  const activeWallAcIds = new Set<string>();
  const activeTvIds = new Set<string>();
  const seenCamIds = new Set<string>();
  const seenLockIds = new Set<string>();
  const seenContactIds = new Set<string>();
  const seenHazardIds = new Set<string>();
  const hazardsByRoom = new Map<string, HazardSensorState[]>();
  const litRoomIds = new Set<string>();
  const stripStateById = new Map<string, SmartHomeState['lightStrips'][number]>();
  const fhStateById = new Map<string, SmartHomeState['floorHeating'][number]>();
  const roomLightStats = new Map<string, { count: number; sumB: number; sumK: number }>();

  let initialized = false;
  const baseboardTrack = createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC);

  const update = (
    state: SmartHomeState,
    dtSec: number,
    elapsedSec: number,
    theme: StudioTheme,
    cutWallIds: Set<string>,
    solar?: SolarBeamContext,
    wifiCoverageVisible = true,
    qualityTier?: RoomShadowQualityTier
  ): void => {
    if (!heroMode && qualityTier !== undefined) {
      const nextBudget = resolveRoomShadowBudget(qualityTier);
      if (
        nextBudget.maxShadowLights !== activeShadowBudget.maxShadowLights ||
        nextBudget.shadowMapSize !== activeShadowBudget.shadowMapSize
      ) {
        const sizeChanged = nextBudget.shadowMapSize !== activeShadowBudget.shadowMapSize;
        activeShadowBudget = nextBudget;
        if (sizeChanged) {
          for (const rig of roomLightRigs) {
            if (!rig.pointLight) continue;
            rig.pointLight.shadow.mapSize.set(
              activeShadowBudget.shadowMapSize,
              activeShadowBudget.shadowMapSize
            );
            rig.pointLight.shadow.map?.dispose();
            rig.pointLight.shadow.map = null;
          }
        }
      }
    }
    const isFirstFrame = !initialized;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const lerpFast = initialized ? expLerpFactor(4.5, dtSec) : 1;
    const lerpSmooth = initialized ? expLerpFactor(2.4, dtSec) : 1;
    initialized = true;

    const isNight = theme === 'night';
    const isMist = theme === 'mist';
    const isSunny = theme === 'sunny';
    const isSunset = theme === 'sunset';
    const isDark = isNight || isSunset;
    const cutHeightMm = standards.architecture.cutawayWallHeight;

    // -----------------------------------------------------------------------
    // 1~3. 仿米家 3D 极致纯净画风：隐藏杂乱科技网格、地面文字贴花与地面箭头
    // -----------------------------------------------------------------------
    techGridGroup.visible = false;
    decalsGroup.visible = false;
    entryGuideGroup.visible = false;
    void gridMat;
    void tickMat;
    void plaqueMat;
    void roomDecals;
    void entryChevrons;
    void chevronCyan;
    void chevronAmber;

    // -----------------------------------------------------------------------
    // 4. 2700K 极克制踢脚线低位微光（与吊顶灯槽/筒射灯/洗墙光形成 4 层无主灯纵深层次）
    // -----------------------------------------------------------------------
    const targetBaseboardLevel =
      state.baseboardStrip.on && isDark ? clamp(state.baseboardStrip.brightness / 100, 0, 1) : 0;
    const curBaseboard = stepScalarEaseTrack(
      baseboardTrack,
      targetBaseboardLevel,
      dtSec,
      LIGHT_TRANSITION_DURATION_SEC,
      isFirstFrame
    );
    const baseboardVisible = curBaseboard > 0.008;
    baseboardGroup.visible = baseboardVisible;
    if (baseboardVisible) {
      baseboardMat.color.setHex(0xffc685);
      baseboardMat.opacity = clamp(curBaseboard * (isNight ? 0.34 : 0.2), 0, 0.4);
      if (baseboardWashMat) {
        baseboardWashMat.color.setHex(0xffb870);
        baseboardWashMat.opacity = clamp(curBaseboard * (isNight ? 0.16 : 0.09), 0, 0.22);
      }
      for (const seg of baseboardSegments) {
        const hiddenByCut = cutWallIds.has(seg.wallId) && seg.stripTopMm > cutHeightMm;
        seg.stripMesh.visible = !hiddenByCut;
        if (seg.washMesh) seg.washMesh.visible = !hiddenByCut;
      }
    }
    if (!heroMode && baseboardSegments.length >= 2) {
      syncDynamicStaticBatch(
        baseboardFullStaticBatch,
        baseboardGroup,
        baseboardVisible && cutWallIds.size === 0,
        `bb:${baseboardSegments.length}`,
        () => {
          const out: THREE.Mesh[] = [];
          for (const seg of baseboardSegments) {
            if (seg.stripMesh.visible) out.push(seg.stripMesh);
            if (seg.washMesh && seg.washMesh.visible) out.push(seg.washMesh);
          }
          return out;
        }
      );
    }

    // -----------------------------------------------------------------------
    // 5. 分房间实时照明与柔光晕（单次遍历预聚合，零每帧 .filter()/.reduce() 分配）
    // -----------------------------------------------------------------------
    roomLightStats.clear();
    for (let i = 0; i < state.lights.length; i++) {
      const l = state.lights[i];
      if (!l.on) continue;
      let acc = roomLightStats.get(l.roomId);
      if (!acc) {
        acc = { count: 0, sumB: 0, sumK: 0 };
        roomLightStats.set(l.roomId, acc);
      }
      acc.count += 1;
      acc.sumB += clamp(l.brightness, 10, 100);
      acc.sumK += l.kelvin;
    }

    const isNoMainMode = state.lightingDesignMode === 'no_main_light';
    // 暗夜无主灯主次层次：收敛过曝峰值（2.85），让 2700K-3000K 暖光精准点亮活动区而不过曝发白
    const lightThemeFactor = isNight ? 2.85 : isSunset ? 1.15 : isMist ? 0.36 : 0.18;
    const poolThemeFactor =
      (isNight ? 0.38 : isSunset ? 0.2 : isMist ? 0.08 : 0.04) * (isNoMainMode ? 0.62 : 1);
    const haloThemeFactor = isNoMainMode ? 0 : isNight ? 0.72 : isSunset ? 0.38 : 0.18;

    for (const rig of roomLightRigs) {
      const stats = roomLightStats.get(rig.roomId);

      let targetFactor = 0;
      let targetHex = 0xffdba8;
      if (stats && stats.count > 0) {
        targetFactor = stats.sumB / stats.count / 100;
        targetHex = kelvinToHex(stats.sumK / stats.count);
      }

      const smoothedFactor = stepScalarEaseTrack(
        rig.levelTrack,
        targetFactor,
        dtSec,
        LIGHT_TRANSITION_DURATION_SEC,
        isFirstFrame
      );
      rig.currentIntensity = 2.65 * smoothedFactor * lightThemeFactor;
      rig.currentPoolOpacity = smoothedFactor * poolThemeFactor * (rig.pointLight ? 1 : 1.18);
      rig.currentHaloOpacity = smoothedFactor * haloThemeFactor;

      tmpColorA.setHex(targetHex);
      if (isFirstFrame) {
        rig.currentColor.copy(tmpColorA);
      } else {
        rig.currentColor.lerp(tmpColorA, lerpSmooth);
      }

      rig.targetFactor = targetFactor;
      if (rig.pointLight) {
        rig.pointLight.intensity = rig.currentIntensity;
        rig.pointLight.color.copy(rig.currentColor);
        rig.pointLight.visible = rig.currentIntensity > 0.01;
      }

      if (rig.floorPoolMesh && rig.floorPoolMat) {
        rig.floorPoolMat.color.copy(rig.currentColor);
        rig.floorPoolMat.opacity = rig.currentPoolOpacity;
        rig.floorPoolMesh.visible = rig.currentPoolOpacity > 0.004;
      }
      if (rig.ceilingHaloMesh && rig.ceilingHaloMat) {
        rig.ceilingHaloMat.color.copy(rig.currentColor);
        rig.ceilingHaloMat.opacity = rig.currentHaloOpacity;
        rig.ceilingHaloMesh.visible = rig.currentHaloOpacity > 0.004;
      }
    }

    // 受控房间主光阴影池：heroMode 下 maxShadowLights=0（零 PointLight 立方体阴影遍）；
    // 常规工作台按画质档位上限（lite=1 / balanced=2 / high=4）仅为主要亮灯房间开启 PointLight 阴影。
    if (activeShadowBudget.maxShadowLights > 0 && isDark) {
      shadowCandidates.length = 0;
      for (const rig of roomLightRigs) {
        if (rig.pointLight && rig.pointLight.visible && rig.currentIntensity > 0.05) {
          shadowCandidates.push(rig);
        }
      }
      shadowCandidates.sort((a, b) => {
        const activeDiff = (b.targetFactor > 0 ? 1 : 0) - (a.targetFactor > 0 ? 1 : 0);
        if (activeDiff !== 0) return activeDiff;
        if (Math.abs(b.areaSqm - a.areaSqm) > 0.01) return b.areaSqm - a.areaSqm;
        if (Math.abs(b.targetFactor - a.targetFactor) > 0.001) {
          return b.targetFactor - a.targetFactor;
        }
        return a.roomId.localeCompare(b.roomId);
      });
      shadowWinnerIds.clear();
      const limit = Math.min(shadowCandidates.length, activeShadowBudget.maxShadowLights);
      for (let i = 0; i < limit; i++) {
        shadowWinnerIds.add(shadowCandidates[i].roomId);
      }
      for (const rig of roomLightRigs) {
        if (!rig.pointLight) continue;
        const shouldCast = shadowWinnerIds.has(rig.roomId);
        if (rig.pointLight.castShadow !== shouldCast) {
          rig.pointLight.castShadow = shouldCast;
        }
      }
    } else {
      for (const rig of roomLightRigs) {
        if (rig.pointLight && rig.pointLight.castShadow) {
          rig.pointLight.castShadow = false;
        }
      }
    }

    // -----------------------------------------------------------------------
    // 6. 3D 电动开合百褶窗帘 + 月光溢散
    // -----------------------------------------------------------------------
    curtainStateByOpeningId.clear();
    for (const c of state.curtains) {
      curtainStateByOpeningId.set(c.openingId, c);
    }

    // 窗帘按房间区分面料色系（客餐厅暖米亚麻 / 主卧燕麦驼亚麻 / 次卧与书房柔雾浅灰绿亚麻）
    for (const curtain of curtainRigs) {
      const cState = curtainStateByOpeningId.get(curtain.openingId);
      if (!cState) {
        curtain.rootGroup.visible = false;
        continue;
      }
      curtain.rootGroup.visible = true;

      const targetOpen = clamp(cState.openPercent, 0, 100);
      curtain.currentOpenPercent = stepScalarEaseTrack(
        curtain.openTrack,
        targetOpen,
        dtSec,
        CURTAIN_TRANSITION_DURATION_SEC,
        isFirstFrame
      );
      const openFrac = curtain.currentOpenPercent / 100;
      const wingScaleX = 1.0 - openFrac * 0.82;
      curtain.leftPivot.scale.x = wingScaleX;
      curtain.rightPivot.scale.x = wingScaleX;
      const drapeColorHex =
        curtain.roomType === 'master_bedroom'
          ? isNight
            ? 0x6f6963
            : 0xeae0d3
          : curtain.roomType === 'bedroom' || curtain.roomType === 'study'
            ? isNight
              ? 0x656c69
              : 0xe0e8e3
            : isNight
              ? 0x736f6a
              : 0xf4efe8;
      curtain.drapeMat.color.setHex(drapeColorHex);

      // 剖切墙体防悬空处理
      const isWallCut = cutWallIds.has(curtain.wallId);
      if (isWallCut) {
        curtain.rodGroup.visible = false;
        if (curtain.bottomYmm >= cutHeightMm - 30) {
          curtain.wingsGroup.visible = false;
        } else {
          curtain.wingsGroup.visible = true;
          const clampedHeightMm = Math.max(40, cutHeightMm - curtain.bottomYmm);
          curtain.wingsGroup.scale.y = clamp(clampedHeightMm / curtain.fullHeightMm, 0.05, 1);
        }
      } else {
        curtain.rodGroup.visible = true;
        curtain.wingsGroup.visible = true;
        curtain.wingsGroup.scale.y = 1;
      }

      // 窗外自然光/月光/落日金光自然透射进室内地面（当 solar 实时光束启用时自动退隐，避免双层重影刺眼）
      if (curtain.moonlightMesh && curtain.moonlightMat) {
        const beamHex = isNight
          ? 0xe4e5e8
          : isMist
            ? 0xf2f3f5
            : isSunny
              ? 0xffffff
              : 0xffcf88;
        const maxBeamOp = isNight ? 0.44 : isMist ? 0.52 : isSunny ? 0.66 : 0.58;
        const rawBeamStrength =
          curtain.currentOpenPercent > 5
            ? ((curtain.currentOpenPercent - 5) / 95) * maxBeamOp
            : 0;
        const beamStrength = solar ? 0 : rawBeamStrength;
        curtain.currentMoonOpacity = THREE.MathUtils.lerp(
          curtain.currentMoonOpacity,
          beamStrength,
          lerpSmooth
        );
        if (curtain.currentMoonOpacity < 0.004) {
          curtain.moonlightMesh.visible = false;
        } else {
          curtain.moonlightMesh.visible = true;
          curtain.moonlightMat.color.setHex(beamHex);
          curtain.moonlightMat.opacity = curtain.currentMoonOpacity;
          curtain.moonlightMesh.scale.x = 0.42 + 0.58 * openFrac;
        }
      }
    }
    syncDynamicStaticBatch(
      curtainRodStaticBatch,
      curtainsGroup,
      cutWallIds.size === 0 && curtainRigs.length >= 2,
      `rods:${curtainRigs.length}`,
      () => {
        const out: THREE.Mesh[] = [];
        for (const curtain of curtainRigs) {
          if (!curtain.rootGroup.visible || !curtain.rodGroup.visible) continue;
          curtain.rodGroup.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.visible && obj.material === rodMat) {
              out.push(obj);
            }
          });
        }
        return out;
      }
    );

    // -----------------------------------------------------------------------
    // 7. 3D 空调系统（中央空调线性出风口 / 壁挂式分体室内机双方案联动）
    // -----------------------------------------------------------------------
    const isCentralAc = state.acDesignMode === 'central';
    roomAcStateMap.clear();
    for (const ac of state.acs) {
      const prev = roomAcStateMap.get(ac.roomId);
      if (!prev || (!prev.on && ac.on)) {
        roomAcStateMap.set(ac.roomId, ac);
      }
    }

    // 嵌入式线性风口微边框随昼夜主题无缝融入建筑墙体语言（夜晚深石墨金属 / 日间浅哑光石膏银）
    if (isSunny || isMist) {
      acSoffitMat.color.setHex(0xd8d4cc);
      acSoffitMat.metalness = 0.22;
      acSoffitMat.roughness = 0.48;
    } else {
      acSoffitMat.color.setHex(0x262a33);
      acSoffitMat.metalness = 0.5;
      acSoffitMat.roughness = 0.36;
    }

    // 7.1 JSON 预设壁挂空调送风（仅在「挂机空调」模式生效）
    activeWallAcIds.clear();
    for (const ac of state.acs) {
      if (!isCentralAc && ac.itemId && acRigsByItemId.has(ac.itemId)) {
        activeWallAcIds.add(ac.itemId);
        updateSingleAcRig(
          acRigsByItemId.get(ac.itemId)!,
          true,
          ac.on,
          ac.mode,
          safeElapsed,
          lerpSmooth,
          isNight,
          cutWallIds
        );
      }
    }
    for (const [itemId, rig] of acRigsByItemId.entries()) {
      if (!activeWallAcIds.has(itemId)) {
        updateSingleAcRig(rig, false, false, 'cool', safeElapsed, lerpSmooth, isNight, cutWallIds);
      }
    }

    // 7.2 中央空调吊顶线性出风口（仅在「中央空调」模式对有空调的房间常显且可点击）
    for (const [roomId, rig] of centralAcRigsByRoomId.entries()) {
      const ac = roomAcStateMap.get(roomId);
      const showHardware = isCentralAc && Boolean(ac);
      updateSingleAcRig(
        rig,
        showHardware,
        showHardware && Boolean(ac?.on),
        ac ? ac.mode : 'cool',
        safeElapsed,
        lerpSmooth,
        isNight,
        cutWallIds
      );
    }
    {
      let centralSig = '';
      if (isCentralAc && cutWallIds.size === 0) {
        for (const [roomId, rig] of centralAcRigsByRoomId.entries()) {
          if (rig.group.visible) centralSig += `${roomId}|`;
        }
      }
      syncDynamicStaticBatch(
        centralAcStaticBatch,
        acGroup,
        isCentralAc && cutWallIds.size === 0 && centralSig.length > 0,
        centralSig,
        () => {
          const out: THREE.Mesh[] = [];
          for (const rig of centralAcRigsByRoomId.values()) {
            if (!rig.group.visible) continue;
            rig.group.traverse((obj) => {
              if (
                obj instanceof THREE.Mesh &&
                obj.visible &&
                !Array.isArray(obj.material) &&
                centralAcStaticMats.has(obj.material)
              ) {
                out.push(obj);
              }
            });
          }
          return out;
        }
      );
    }

    // 7.3 客厅等无预设挂机房间的自动挂装实体壁挂机（仅在「挂机空调」模式常显且可点击）
    for (const [roomId, rig] of splitFallbackAcRigsByRoomId.entries()) {
      const ac = roomAcStateMap.get(roomId);
      const showHardware = !isCentralAc && Boolean(ac);
      updateSingleAcRig(
        rig,
        showHardware,
        showHardware && Boolean(ac?.on),
        ac ? ac.mode : 'cool',
        safeElapsed,
        lerpSmooth,
        isNight,
        cutWallIds
      );
    }

    // -----------------------------------------------------------------------
    // 8. 电视智慧屏环境影院光晕
    // -----------------------------------------------------------------------
    activeTvIds.clear();
    for (const tv of state.tvs) {
      const rig = tvRigsByItemId.get(tv.itemId);
      if (!rig) continue;
      activeTvIds.add(tv.itemId);
      updateSingleTvRig(rig, tv.on, safeElapsed, lerpSmooth, isNight, isSunset, cutWallIds, cutHeightMm);
    }
    for (const [itemId, rig] of tvRigsByItemId.entries()) {
      if (!activeTvIds.has(itemId)) {
        updateSingleTvRig(rig, false, safeElapsed, lerpSmooth, isNight, isSunset, cutWallIds, cutHeightMm);
      }
    }

    // -----------------------------------------------------------------------
    // 9. 智能安防全息态势层 (fx_security)
    // -----------------------------------------------------------------------
    const security = state.security;
    const hasSecurityAlert = Boolean(security.activeAlert);

    // 9.1 智能监控摄像头 + 3D 巡航 FOV 扇区视锥
    seenCamIds.clear();
    for (let idx = 0; idx < security.cameras.length; idx++) {
      const cam = security.cameras[idx];
      seenCamIds.add(cam.id);
      const rig = ensureCameraRig(cam, isFirstFrame && cam.on ? 1 : 0);
      rig.group.visible = true;
      rig.group.position.set(mm(cam.positionMm[0]), 0, mm(cam.positionMm[1]));

      const targetPower = cam.on ? 1 : 0;
      rig.currentPower = THREE.MathUtils.lerp(rig.currentPower, targetPower, lerpSmooth);
      const panRad = cam.on ? Math.sin(safeElapsed * 0.85 + idx) * 0.36 : 0;
      const worldYawRad = THREE.MathUtils.degToRad(cam.facingDeg) + panRad;
      rig.panGroup.rotation.y = worldYawRad;

      const worldYawDeg = THREE.MathUtils.radToDeg(worldYawRad);
      const yawKey = `${Math.round(worldYawDeg)}:${cam.positionMm[0]}:${cam.positionMm[1]}`;
      if (rig.lastClippedYawKey !== yawKey) {
        rig.lastClippedYawKey = yawKey;
        const poly = clipCameraFovPolygonToWalls({
          originMm: cam.positionMm,
          facingDeg: worldYawDeg,
          fovDeg: cam.fovDeg,
          rangeMm: cam.rangeMm,
          walls: compiled.spec.walls,
          openings: compiled.spec.openings,
          standards: compiled.standards,
        });
        const oldSector = rig.sectorMesh.geometry;
        const oldCone = rig.coneLines.geometry;
        rig.sectorMesh.geometry = trackGeo(
          buildClippedCameraSectorGeometry(poly, cam.positionMm, cam.rangeMm)
        );
        rig.coneLines.geometry = trackGeo(
          buildClippedCameraConeLinesGeometry(poly, cam.positionMm, rig.podY, rig.sectorY)
        );
        rig.clippedRadiiM = poly
          .slice(1)
          .map((pt) => mm(Math.hypot(pt[0] - cam.positionMm[0], pt[1] - cam.positionMm[1])));
        untrackAndDisposeGeo(oldSector);
        untrackAndDisposeGeo(oldCone);
      }

      const isCamAlert = hasSecurityAlert || cam.motionDetected;
      const isLightBg = isSunny || isMist;

      if (rig.currentPower < 0.01) {
        rig.sectorMesh.visible = false;
        rig.coneLines.visible = false;
        rig.sweepPivot.visible = false;
        rig.groundArcMesh.visible = false;
        rig.podRingMesh.visible = false;
        if (isCamAlert) {
          const flash = 0.5 + 0.5 * Math.sin(safeElapsed * 9.0);
          rig.podMat.color.setHex(0xef4444);
          rig.podMat.opacity = 0.65 + 0.35 * flash;
        } else {
          rig.podMat.color.setHex(0x64748b);
          rig.podMat.opacity = isNight ? 0.55 : 0.35;
        }
      } else {
        rig.sectorMesh.visible = true;
        rig.coneLines.visible = true;
        rig.sweepPivot.visible = true;
        // 严禁未裁切圆弧穿墙溢出屋外，实墙裁切边界由 coneLines 精准呈现
        rig.groundArcMesh.visible = false;
        rig.podRingMesh.visible = true;

        const fovRad = THREE.MathUtils.degToRad(Math.max(24, Math.min(130, cam.fovDeg)));
        const halfSweepRad = THREE.MathUtils.degToRad(Math.max(12, cam.fovDeg * 0.42));
        const sweepYaw = Math.sin(safeElapsed * 2.15 + idx * 1.1) * halfSweepRad;
        rig.sweepPivot.rotation.y = sweepYaw;
        if (rig.clippedRadiiM.length >= 2) {
          const frac = clamp(0.5 + sweepYaw / Math.max(0.1, fovRad), 0, 1);
          const rIdx = Math.min(
            rig.clippedRadiiM.length - 1,
            Math.max(0, Math.round(frac * (rig.clippedRadiiM.length - 1)))
          );
          const clippedLen = Math.max(0.25, rig.clippedRadiiM[rIdx] - 0.08);
          rig.sweepBeamMesh.scale.z = clamp(clippedLen / Math.max(0.4, rig.sweepBaseRangeM), 0.08, 1.0);
        }

        if (isCamAlert) {
          const flash = 0.5 + 0.5 * Math.sin(safeElapsed * 9.0);
          tmpColorA.setHex(0xef4444);
          rig.currentColor.lerp(tmpColorA, lerpFast);
          rig.sectorMat.opacity = rig.currentPower * (0.24 + 0.22 * flash);
          rig.coneLineMat.opacity = rig.currentPower * (0.62 + 0.24 * flash);
          rig.sweepMat.opacity = rig.currentPower * (0.65 + 0.22 * flash);
          rig.groundArcMat.opacity = rig.currentPower * (0.52 + 0.26 * flash);
          rig.podMat.opacity = 0.78 + 0.22 * flash;
        } else {
          const scanPulse = 0.9 + 0.1 * Math.sin(safeElapsed * 2.8 + idx);
          const breatheRing = 0.5 + 0.5 * Math.sin(safeElapsed * 3.2 + idx * 0.9);
          // 建筑光学渐隐翡翠视锥（镜头近端清透凝聚 -> 远端平滑归零，永不死板平涂）
          tmpColorA.setHex(isLightBg ? 0x059669 : 0x34d399);
          rig.currentColor.lerp(tmpColorA, lerpFast);
          rig.sectorMat.opacity =
            rig.currentPower * (isLightBg ? 0.25 : 0.28) * scanPulse;
          rig.coneLineMat.opacity =
            rig.currentPower * (isLightBg ? 0.48 : 0.56);
          rig.sweepMat.opacity =
            rig.currentPower * (isLightBg ? 0.58 : 0.68) * scanPulse;
          rig.groundArcMat.opacity =
            rig.currentPower * (0.34 + 0.18 * breatheRing);
          rig.podMat.opacity = 0.78 + 0.18 * breatheRing;
          rig.podRingMesh.scale.setScalar(1.0 + 0.24 * breatheRing);
        }

        rig.sectorMat.color.copy(rig.currentColor);
        rig.coneLineMat.color.setHex(
          isCamAlert ? 0xef4444 : isLightBg ? 0x10b981 : 0x6ee7b7
        );
        rig.sweepMat.color.setHex(
          isCamAlert ? 0xf87171 : isLightBg ? 0x059669 : 0x6ee7b7
        );
        rig.groundArcMat.color.copy(rig.coneLineMat.color);
        rig.podMat.color.copy(rig.coneLineMat.color);
      }
    }
    for (const [id, rig] of cameraRigs.entries()) {
      if (!seenCamIds.has(id)) rig.group.visible = false;
    }

    // 9.15 全屋柔和半透明空间 Wi-Fi 光域覆盖 + 克制 2 道柔波 + 真实硬件呼吸指示灯更新
    //      按需懒创建；关闭覆盖层时立即 dispose 全部 21 个网格的几何、材质与贴图，GPU 内存精确回落至冷启动基线
    const showWifiField = wifiCoverageVisible && wifiRigs.length > 0;
    if (showWifiField && !wifiCoverageBuilt) {
      ensureWifiCoverageBuilt();
    } else if (!showWifiField && wifiCoverageBuilt) {
      disposeWifiCoverage();
    }
    wifiCoverageGroup.visible = showWifiField;
    wifiHardwareLedGroup.visible = wifiRigs.length > 0;
    wifiHardwareHaloGroup.visible = showWifiField && wifiRigs.length > 0;
    if (wifiRigs.length > 0) {
      const isWifiLightBg = isSunny || isMist;
      const primaryHex = isWifiLightBg ? 0x0284c7 : 0x38bdf8;
      const fieldHex = isWifiLightBg ? 0x0ea5e9 : 0x22d3ee;
      const peakArcOpacity = isWifiLightBg ? 0.54 : 0.62;
      const baseFieldOpacity = isWifiLightBg ? 0.15 : 0.2;

      // 真实硬件本体呼吸灯（2 组错峰相位）常驻清晰点亮；外围微光晕仅在 Wi-Fi 覆盖开启时显示，OFF 态零隐形 Draw Call
      for (let phaseIdx = 0; phaseIdx < 2; phaseIdx++) {
        const ledPulse = 0.5 + 0.5 * Math.sin(safeElapsed * 2.5 + phaseIdx * 1.65);
        const ledMat = sharedWifiLedMats[phaseIdx];
        ledMat.color.setHex(showWifiField ? primaryHex : 0x38bdf8);
        ledMat.opacity = showWifiField
          ? 0.92 + 0.08 * ledPulse
          : (isWifiLightBg ? 0.62 : 0.78) + 0.16 * ledPulse;
        if (sharedWifiHaloMats && showWifiField) {
          const haloMat = sharedWifiHaloMats[phaseIdx];
          haloMat.color.setHex(fieldHex);
          haloMat.opacity = (isWifiLightBg ? 0.11 : 0.15) + 0.04 * ledPulse;
        }
      }

      for (let wIdx = 0; wIdx < wifiRigs.length; wIdx++) {
        const wr = wifiRigs[wIdx];
        if (!showWifiField) continue;

        // 柔和半透明空间覆盖光域：缓慢呼吸脉动，保留底层家具与地面通透质感
        if (wr.fieldMat) {
          wr.fieldMat.color.setHex(fieldHex);
          wr.fieldMat.opacity =
            baseFieldOpacity * (0.88 + 0.12 * Math.sin(safeElapsed * 1.4 + wIdx * 0.9));
        }

        // 每节点仅 2 道平滑扩散柔波（零蜘蛛网、零外墙越界）
        for (let aIdx = 0; aIdx < wr.waveArcs.length; aIdx++) {
          const arc = wr.waveArcs[aIdx];
          const cycle = (safeElapsed * 0.34 + arc.phaseOffset + wIdx * 0.17) % 1;
          const env = Math.pow(Math.sin(cycle * Math.PI), 0.7) * (1 - 0.18 * cycle);
          const arcOpacity = env * peakArcOpacity;

          if (wr.deviceKind === 'wifi_ceiling_ap') {
            const phi = THREE.MathUtils.lerp(0.16, 1.04, cycle);
            const sinMax = Math.sin(1.04);
            const r = THREE.MathUtils.lerp(arc.minRadiusM, arc.maxRadiusM, Math.sin(phi) / sinMax);
            const drop = (arc.capDropM ?? 1.02) * ((1 - Math.cos(phi)) / (1 - Math.cos(1.04)));
            arc.node.position.y = -drop;
            arc.node.scale.set(r, 1, r);
          } else if (wr.deviceKind === 'wifi_ac_router') {
            const r = THREE.MathUtils.lerp(arc.minRadiusM, arc.maxRadiusM, cycle);
            arc.node.scale.set(r, 1, r);
          } else {
            const r = THREE.MathUtils.lerp(arc.minRadiusM, arc.maxRadiusM, cycle);
            arc.node.scale.setScalar(r);
          }

          for (let mi = 0; mi < arc.materials.length; mi++) {
            const mat = arc.materials[mi];
            mat.color.setHex(primaryHex);
            mat.opacity = arcOpacity;
          }
        }
      }
    }

    // 9.2 智能门锁实体状态（离家布防 away_armed 极细光学守护环，严格收束在玄关室内）
    const isAwayArmed = security.armMode === 'away_armed';
    const isSecLightBg = isSunny || isMist;
    seenLockIds.clear();
    for (const lock of security.locks) {
      const rig = ensureLockRig(lock, cutWallIds);
      if (!rig) continue;
      seenLockIds.add(lock.id);
      rig.group.visible = true;

      const isWallCut = cutWallIds.has(rig.wallId);
      const targetY = rig.floorY + (isWallCut ? 0.5 : 1.04);
      rig.group.position.set(rig.baseX, targetY, rig.baseZ);
      const floorLocalY = rig.floorY - targetY + 0.036;
      rig.ringMesh.position.y = floorLocalY;
      rig.outerWaveMesh.position.y = floorLocalY - 0.002;

      if (hasSecurityAlert) {
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 8.5);
        tmpColorA.setHex(0xef4444);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.ringMesh.visible = true;
        rig.ringMesh.scale.setScalar(1.08 + 0.22 * pulse);
        rig.ringMat.opacity = 0.62 + 0.3 * pulse;
        rig.outerWaveMesh.visible = true;
        const wCycle = (safeElapsed * 1.3) % 1;
        rig.outerWaveMesh.scale.setScalar(THREE.MathUtils.lerp(0.95, 2.25, wCycle));
        rig.outerWaveMat.opacity = Math.sin(wCycle * Math.PI) * 0.78;
        rig.dotMat.opacity = 0.85 + 0.15 * pulse;
      } else if (lock.locked && isAwayArmed) {
        // 离家布防锁闭态：克制精致的翡翠青绿双层光学守护细环，绝不越出门框
        const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 2.8);
        const wCycle = (safeElapsed * 0.62) % 1;
        tmpColorA.setHex(isSecLightBg ? 0x059669 : 0x34d399);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.ringMesh.visible = true;
        rig.ringMesh.scale.setScalar(1.0 + 0.09 * breathe);
        rig.ringMat.opacity = 0.48 + 0.22 * breathe;
        rig.outerWaveMesh.visible = true;
        rig.outerWaveMesh.scale.setScalar(THREE.MathUtils.lerp(0.92, 2.2, wCycle));
        rig.outerWaveMat.opacity =
          Math.pow(Math.sin(wCycle * Math.PI), 1.3) * (isSecLightBg ? 0.56 : 0.66);
        rig.dotMat.opacity = 0.94;
      } else if (lock.locked) {
        tmpColorA.setHex(0xdde0e5);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.ringMesh.visible = false;
        rig.ringMat.opacity = 0;
        rig.outerWaveMesh.visible = false;
        rig.outerWaveMat.opacity = 0;
        rig.dotMat.opacity = isNight ? 0.62 : 0.45;
      } else {
        const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 4.0);
        tmpColorA.setHex(0xf59e0b);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.ringMesh.visible = true;
        rig.ringMesh.scale.setScalar(1.0 + 0.12 * breathe);
        rig.ringMat.opacity = 0.5 + 0.22 * breathe;
        rig.outerWaveMesh.visible = false;
        rig.outerWaveMat.opacity = 0;
        rig.dotMat.opacity = 0.95;
      }
      rig.ringMat.color.copy(rig.currentColor);
      rig.outerWaveMat.color.copy(rig.currentColor);
      rig.dotMat.color.copy(rig.currentColor);
    }
    for (const [id, rig] of lockRigs.entries()) {
      if (!seenLockIds.has(id)) rig.group.visible = false;
    }

    // 9.3 门窗磁传感器对（离家布防 away_armed 全屋门窗点亮极细周界光学激光细线 + 两端微光珠）
    seenContactIds.clear();
    for (let idx = 0; idx < security.contacts.length; idx++) {
      const contact = security.contacts[idx];
      const rig = ensureContactRig(contact, cutWallIds, cutHeightMm);
      if (!rig) continue;
      seenContactIds.add(contact.id);
      rig.group.visible = true;

      const isWallCut = cutWallIds.has(rig.wallId);
      const targetY = isWallCut ? Math.min(rig.fullY, mm(cutHeightMm) + 0.04) : rig.fullY;
      rig.group.position.set(rig.baseX, targetY, rig.baseZ);

      if (contact.open && security.armMode !== 'disarmed') {
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 7.5 + idx * 0.7);
        tmpColorA.setHex(0xf59e0b);
        tmpColorB.setHex(0xef4444);
        tmpColorA.lerp(tmpColorB, 0.35 + 0.65 * pulse);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.barMat.color.copy(rig.currentColor);
        rig.barMat.opacity = 0.85 + 0.15 * pulse;
        rig.perimeterGroup.visible = true;
        rig.perimeterMat.color.copy(rig.currentColor);
        rig.perimeterMat.opacity = 0.78 + 0.18 * pulse;

        rig.warnRingMesh.visible = true;
        const ringCycle = (safeElapsed * 1.1 + idx * 0.23) % 1;
        const ringScale = THREE.MathUtils.lerp(0.9, 2.2, ringCycle);
        rig.warnRingMesh.scale.set(ringScale, 1, ringScale);
        rig.warnRingMat.opacity = Math.sin(ringCycle * Math.PI) * 0.82;
      } else if (contact.open) {
        // 撤防常态下开窗/开门仅呈现克制的天青微光状态，不误报红色警戒圈
        tmpColorA.setHex(0x38bdf8);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.barMat.color.copy(rig.currentColor);
        rig.barMat.opacity = 0.72;
        rig.perimeterGroup.visible = false;
        rig.perimeterMat.opacity = 0;
        rig.warnRingMesh.visible = false;
      } else if (isAwayArmed) {
        const guardPulse = 0.86 + 0.14 * Math.sin(safeElapsed * 2.6 + idx * 0.65);
        tmpColorA.setHex(isSecLightBg ? 0x059669 : 0x34d399);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.barMat.color.copy(rig.currentColor);
        rig.barMat.opacity = 0.9;
        rig.perimeterGroup.visible = true;
        rig.perimeterMat.color.setHex(isSecLightBg ? 0x059669 : 0x6ee7b7);
        rig.perimeterMat.opacity = (isSecLightBg ? 0.78 : 0.84) * guardPulse;
        rig.warnRingMesh.visible = false;
      } else {
        tmpColorA.setHex(0xd4d7dc);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.barMat.color.copy(rig.currentColor);
        rig.barMat.opacity = 0.28;
        rig.perimeterGroup.visible = false;
        rig.perimeterMat.opacity = 0;
        rig.warnRingMesh.visible = false;
      }
    }
    for (const [id, rig] of contactRigs.entries()) {
      if (!seenContactIds.has(id)) rig.group.visible = false;
    }

    // 9.4 入户/客厅离家布防安防极细雷达波纹（严格约束在各房间内切安全半径内，绝不越墙外溢到沙盘）
    securityRadarGroup.visible = isAwayArmed && securityRadarRigs.length > 0;
    if (securityRadarGroup.visible) {
      const radarHex = isSecLightBg ? 0x059669 : 0x34d399;
      for (let rIdx = 0; rIdx < securityRadarRigs.length; rIdx++) {
        const rr = securityRadarRigs[rIdx];
        for (const ring of rr.rings) {
          const cycle = (safeElapsed * 0.48 + ring.phaseOffset + rIdx * 0.25) % 1;
          const sc = THREE.MathUtils.lerp(0.2 * rr.maxRadiusM, rr.maxRadiusM, cycle);
          ring.mesh.scale.set(sc, 1, sc);
          ring.material.color.setHex(radarHex);
          ring.material.opacity =
            Math.pow(Math.sin(cycle * Math.PI), 1.35) * (isSecLightBg ? 0.52 : 0.62);
        }
      }
    }

    // 9.5 烟雾 & 水浸传感器（常态呼吸绿点 / 告警红光柱 + 脉冲环 + 点光源）
    hazardsByRoom.clear();
    for (const h of security.hazards) {
      let list = hazardsByRoom.get(h.roomId);
      if (!list) {
        list = [];
        hazardsByRoom.set(h.roomId, list);
      }
      list.push(h);
    }

    seenHazardIds.clear();
    for (let idx = 0; idx < security.hazards.length; idx++) {
      const hazard = security.hazards[idx];
      const rig = ensureHazardRig(hazard, isFirstFrame && hazard.triggered ? 1 : 0);
      if (!rig) continue;
      seenHazardIds.add(hazard.id);
      rig.group.visible = true;

      const rm = roomMetricMap.get(hazard.roomId);
      if (rm) {
        const roomHazards = hazardsByRoom.get(hazard.roomId) ?? [hazard];
        let offX = 0;
        let offZ = 0;
        if (roomHazards.length === 2) {
          if (hazard.kind === 'smoke') {
            offX = -0.28;
            offZ = -0.18;
          } else if (hazard.kind === 'water_leak') {
            offX = 0.28;
            offZ = 0.18;
          } else {
            const slotIdx = roomHazards.indexOf(hazard);
            offX = slotIdx === 0 ? -0.28 : 0.28;
          }
        } else if (roomHazards.length > 2) {
          const slotIdx = Math.max(0, roomHazards.indexOf(hazard));
          const angle = (slotIdx / roomHazards.length) * Math.PI * 2;
          offX = Math.cos(angle) * 0.32;
          offZ = Math.sin(angle) * 0.24;
        }
        rig.group.position.set(mm(rm.centroidMm[0]) + offX, rig.floorY, mm(rm.centroidMm[1]) + offZ);
      }

      const targetTrig = hazard.triggered ? 1 : 0;
      rig.currentTriggerLevel = THREE.MathUtils.lerp(
        rig.currentTriggerLevel,
        targetTrig,
        lerpFast
      );

      if (rig.currentTriggerLevel < 0.01) {
        // 正常待机：保持极简工业白硬件外观，彻底杜绝怪异荧光绿球！
        rig.dotMat.color.setHex(0xd8dce0);
        rig.dotMat.opacity = 0.28;
        rig.dotMesh.scale.setScalar(1);
        rig.columnMesh.visible = false;
        rig.alarmLight.visible = false;
        rig.alarmLight.intensity = 0;
        for (const slot of rig.alarmRings) slot.mesh.visible = false;
      } else {
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 7.5 + idx);
        rig.dotMat.color.setHex(0xef4444);
        rig.dotMat.opacity = 0.8 + 0.2 * pulse;
        rig.dotMesh.scale.setScalar(1.0 + 0.28 * pulse);

        rig.columnMesh.visible = true;
        rig.columnMat.opacity = rig.currentTriggerLevel * (0.52 + 0.38 * pulse);
        const colScale = 1.0 + 0.22 * pulse;
        rig.columnMesh.scale.set(colScale, 1, colScale);

        for (const slot of rig.alarmRings) {
          slot.mesh.visible = true;
          const cycle = (safeElapsed * 1.35 + slot.phaseOffset) % 1;
          const rScale = THREE.MathUtils.lerp(0.22, 1.85, cycle);
          slot.mesh.scale.set(rScale, 1, rScale);
          slot.material.opacity = rig.currentTriggerLevel * Math.sin(cycle * Math.PI) * 0.95;
        }

        rig.alarmLight.visible = true;
        rig.alarmLight.intensity = rig.currentTriggerLevel * (3.8 + 3.2 * pulse);
      }
    }
    for (const [id, rig] of hazardRigs.entries()) {
      if (!seenHazardIds.has(id)) {
        rig.group.visible = false;
        rig.alarmLight.visible = false;
        rig.alarmLight.intensity = 0;
      }
    }
    // 全墙未剖切时，将门锁/门窗磁/烟感水浸的静态外壳网格跨设备非破坏性合批（不含云台旋转摄像头）
    {
      let secSig = '';
      if (cutWallIds.size === 0) {
        let visLocks = 0;
        let visContacts = 0;
        let visHazards = 0;
        for (const r of lockRigs.values()) if (r.group.visible) visLocks += 1;
        for (const r of contactRigs.values()) if (r.group.visible) visContacts += 1;
        for (const r of hazardRigs.values()) if (r.group.visible) visHazards += 1;
        secSig = `${visLocks}|${visContacts}|${visHazards}`;
      }
      syncDynamicStaticBatch(
        securityStaticBatch,
        securityGroup,
        cutWallIds.size === 0 && secSig.length > 0,
        secSig,
        () => {
          const out: THREE.Mesh[] = [];
          const collectFrom = (grp: THREE.Group) => {
            if (!grp.visible) return;
            grp.traverse((obj) => {
              if (
                obj instanceof THREE.Mesh &&
                obj.visible &&
                !Array.isArray(obj.material) &&
                securityStaticMats.has(obj.material)
              ) {
                out.push(obj);
              }
            });
          };
          for (const r of lockRigs.values()) collectFrom(r.group);
          for (const r of contactRigs.values()) collectFrom(r.group);
          for (const r of hazardRigs.values()) collectFrom(r.group);
          return out;
        }
      );
    }

    // -----------------------------------------------------------------------
    // 10. 功能驱动智能家电与机电设备 3D 特效层 (fx_device_specials)
    // -----------------------------------------------------------------------
    litRoomIds.clear();
    for (const light of state.lights) {
      if (light.on) litRoomIds.add(light.roomId);
    }

    for (const rig of deviceSpecialRigs) {
      if (rig.kind === 'fridge_double') {
        const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 1.9);
        rig.seamMat.opacity = (isNight ? 0.4 : isDark ? 0.32 : 0.24) + 0.12 * breath;
        rig.freshBarMat.opacity = (isNight ? 0.34 : isDark ? 0.26 : 0.2) + 0.1 * breath;
        if (rig.floorGlowMesh && rig.floorGlowMat) {
          rig.floorGlowMat.opacity = (isNight ? 0.1 : isDark ? 0.07 : 0.04) + 0.03 * breath;
        }
        continue;
      }

      if (rig.kind === 'washer_dryer') {
        const appState = state.appliances?.find((a) => a.itemId === rig.itemId);
        const isRunning = appState ? appState.on : false;
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 3.0 + rig.phaseOffset);
        if (isRunning) {
          rig.haloMat.color.setHex(0x38bdf8);
          rig.haloMat.opacity = (isNight ? 0.72 : isDark ? 0.56 : 0.4) + 0.18 * pulse;
          rig.arcMesh.visible = true;
          rig.arcMesh.rotation.z = -safeElapsed * 3.4 - rig.phaseOffset;
          rig.arcMat.color.copy(washerCyanColor).lerp(washerVioletColor, 0.35 + 0.45 * pulse);
          rig.arcMat.opacity = (isNight ? 0.94 : isDark ? 0.82 : 0.68) + 0.06 * pulse;
        } else {
          rig.haloMat.color.setHex(0x64748b);
          rig.haloMat.opacity = isNight ? 0.2 : 0.12;
          rig.arcMesh.visible = false;
        }
        continue;
      }

      if (rig.kind === 'air_purifier') {
        const appState = state.appliances?.find((a) => a.itemId === rig.itemId);
        const isRunning = appState ? appState.on : true;
        const isBoost = appState?.mode === 'boost';
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * (isBoost ? 3.8 : 2.2) + rig.phaseOffset);
        if (isRunning) {
          // 净化运行：翡翠青绿 AQI 环灯 + 顶部螺旋层流上升气流
          rig.aqiRingMat.color.setHex(isBoost ? 0x38bdf8 : 0x10b981);
          rig.aqiRingMat.opacity = (isNight ? 0.96 : 0.86) + 0.04 * pulse;
          rig.oledDotMat.color.setHex(0x34d399);
          rig.oledDotMat.opacity = 0.9 + 0.1 * pulse;
          if (rig.topGlowMat) {
            rig.topGlowMat.color.setHex(isBoost ? 0x38bdf8 : 0x34d399);
            rig.topGlowMat.opacity = (isNight ? 0.55 : isDark ? 0.4 : 0.28) + 0.12 * pulse;
          }
          const speed = isBoost ? 0.88 : 0.58;
          const streamBaseOp = isNight ? 0.68 : isDark ? 0.52 : 0.4;
          for (let sIdx = 0; sIdx < rig.streams.length; sIdx++) {
            const slot = rig.streams[sIdx];
            slot.mesh.visible = true;
            const cycle = (safeElapsed * speed + slot.phaseOffset) % 1;
            const fade = Math.sin(cycle * Math.PI);
            const spiralAngle = slot.angleOffset + cycle * Math.PI * 1.45;
            const spiralR = rig.radiusM * (0.28 + 0.65 * cycle);
            slot.mesh.position.set(
              Math.cos(spiralAngle) * spiralR,
              rig.topY + 0.04 + cycle * 0.78,
              Math.sin(spiralAngle) * spiralR
            );
            slot.mesh.rotation.y = -spiralAngle;
            slot.mesh.scale.set(0.65 + 0.45 * fade, 0.95 + 0.55 * fade, 1);
            slot.material.color.setHex(isBoost ? 0x7dd3fc : 0x6ee7b7);
            slot.material.opacity = streamBaseOp * fade;
          }
        } else {
          // 待机态：柔和琥珀 AQI 待机指示，关闭气流
          rig.aqiRingMat.color.setHex(0xf59e0b);
          rig.aqiRingMat.opacity = (isNight ? 0.56 : 0.42) + 0.1 * pulse;
          rig.oledDotMat.color.setHex(0xfbbf24);
          rig.oledDotMat.opacity = 0.52;
          if (rig.topGlowMat) rig.topGlowMat.opacity = 0.04;
          for (let sIdx = 0; sIdx < rig.streams.length; sIdx++) {
            rig.streams[sIdx].mesh.visible = false;
            rig.streams[sIdx].material.opacity = 0;
          }
        }
        continue;
      }

      if (rig.kind === 'range_hood') {
        const hidden = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
        rig.group.visible = !hidden;
        if (hidden) continue;

        const appState = state.appliances?.find((a) => a.itemId === rig.itemId);
        const isRunning = appState ? appState.on : false;
        const glowBreath = 0.88 + 0.12 * Math.sin(safeElapsed * 2.1);

        if (isRunning) {
          rig.ledMat.opacity = (isNight ? 0.96 : isDark ? 0.88 : 0.76) * glowBreath;
          rig.frontLipMat.opacity = (isNight ? 0.9 : isDark ? 0.76 : 0.64) * glowBreath;
          if (rig.cooktopGlowMesh && rig.cooktopGlowMat) {
            rig.cooktopGlowMesh.visible = true;
            rig.cooktopGlowMat.opacity = (isNight ? 0.56 : isDark ? 0.38 : 0.24) * glowBreath;
          }

          const wispBaseOp = isNight ? 0.62 : isDark ? 0.46 : 0.34;
          for (let wIdx = 0; wIdx < rig.wisps.length; wIdx++) {
            const slot = rig.wisps[wIdx];
            slot.mesh.visible = true;
            const cycle = (safeElapsed * 0.72 + slot.phaseOffset) % 1;
            const fade = Math.sin(cycle * Math.PI);
            const yPos = THREE.MathUtils.lerp(-rig.travelH + 0.08, -0.02, cycle);
            const swayX = Math.sin(safeElapsed * 2.8 + wIdx * 1.7) * 0.022;
            slot.mesh.position.x = slot.baseX + swayX;
            slot.mesh.position.y = yPos;
            const xScale = 1.18 - 0.48 * cycle;
            const yScale = 0.88 + 0.42 * fade;
            slot.mesh.scale.set(xScale, yScale, 1);
            slot.material.opacity = wispBaseOp * fade;
          }
        } else {
          rig.ledMat.opacity = isNight ? 0.16 : 0.08;
          rig.frontLipMat.opacity = isNight ? 0.24 : 0.14;
          if (rig.cooktopGlowMesh && rig.cooktopGlowMat) {
            rig.cooktopGlowMesh.visible = false;
            rig.cooktopGlowMat.opacity = 0;
          }
          for (let wIdx = 0; wIdx < rig.wisps.length; wIdx++) {
            rig.wisps[wIdx].mesh.visible = false;
            rig.wisps[wIdx].material.opacity = 0;
          }
        }
        continue;
      }

      if (rig.kind === 'toilet_standard') {
        const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 1.8 + rig.phaseOffset);
        if (rig.floorHaloMesh && rig.floorHaloMat) {
          const roomLit = rig.roomId ? litRoomIds.has(rig.roomId) : false;
          const baseOp = isNight ? (roomLit ? 0.34 : 0.44) : isSunset ? 0.22 : 0.11;
          rig.floorHaloMat.color
            .copy(toiletWarmColor)
            .lerp(toiletAquaColor, isNight ? 0.18 : 0.45);
          rig.floorHaloMat.opacity = baseOp + 0.06 * breath;
        }
        rig.seatDotMat.opacity = (isNight ? 0.88 : 0.68) + 0.12 * breath;
        continue;
      }

      if (rig.kind === 'shower_set') {
        const hidden = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
        rig.group.visible = !hidden;
        if (hidden) continue;

        const shimmer = 0.5 + 0.5 * Math.sin(safeElapsed * 3.4 + rig.phaseOffset);
        const coneBase = isNight ? 0.11 : isDark ? 0.09 : 0.08;
        rig.mistConeMat.opacity = coneBase + 0.04 * shimmer;

        for (const ring of rig.shimmerRings) {
          const cycle = (safeElapsed * 0.68 + rig.phaseOffset + ring.phaseOffset) % 1;
          const yPos = THREE.MathUtils.lerp(
            rig.discBottomY - 0.06,
            rig.discBottomY - rig.fallHeight + 0.08,
            cycle
          );
          const rScale = THREE.MathUtils.lerp(0.76, 1.38, cycle);
          ring.mesh.position.y = yPos;
          ring.mesh.scale.set(rScale, 1, rScale);
          ring.material.opacity = Math.sin(cycle * Math.PI) * (isNight ? 0.12 : 0.09);
        }

        rig.valveRingMat.opacity = (isNight ? 0.65 : 0.5) + 0.12 * shimmer;
        continue;
      }

      if (rig.kind === 'panel_box') {
        const hidden = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
        rig.group.visible = !hidden;
        if (hidden) continue;

        for (let b = 0; b < rig.ledMats.length; b++) {
          const speed = 2.6 + b * 0.9;
          const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * speed + rig.phaseOffset + b * 1.4);
          rig.ledMats[b].opacity = (isNight ? 0.58 : 0.44) + 0.38 * pulse;
        }

        const rippleCycle = (safeElapsed * 0.55 + rig.phaseOffset) % 1;
        const rippleScale = THREE.MathUtils.lerp(0.72, 1.95, rippleCycle);
        rig.rippleMesh.scale.set(rippleScale, rippleScale, 1);
        rig.rippleMat.opacity =
          Math.sin(rippleCycle * Math.PI) * (isNight ? 0.44 : isDark ? 0.34 : 0.24);
        continue;
      }

      if (rig.kind === 'smart_screen') {
        const hidden = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
        rig.group.visible = !hidden;
        if (hidden) continue;

        const isRoomLit = rig.roomId ? litRoomIds.has(rig.roomId) : false;
        const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 2.1 + rig.phaseOffset);
        rig.screenMat.color.setHex(isNight ? 0x38bdf8 : isRoomLit ? 0x0ea5e9 : 0x60a5fa);
        rig.screenMat.opacity =
          (isNight ? 0.48 : isDark ? 0.36 : 0.28) +
          (isRoomLit ? 0.12 : 0.04) +
          0.05 * breathe;
        rig.accentMat.opacity =
          (isNight ? 0.88 : isDark ? 0.72 : 0.56) + 0.12 * breathe;
        continue;
      }

      if (rig.kind === 'switch') {
        const hidden = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
        rig.group.visible = !hidden;
        if (hidden) continue;

        const isRoomLit = rig.roomId ? litRoomIds.has(rig.roomId) : false;
        rig.currentOnLevel = THREE.MathUtils.lerp(
          rig.currentOnLevel,
          isRoomLit ? 1 : 0,
          lerpFast
        );
        tmpColorA.copy(switchOffColor).lerp(switchOnColor, rig.currentOnLevel);
        rig.currentColor.lerp(tmpColorA, lerpFast);
        rig.ledMat.color.copy(rig.currentColor);

        const standbyOp = isNight ? 0.52 : 0.32;
        const activeOp = isNight ? 0.98 : isDark ? 0.86 : 0.74;
        rig.ledMat.opacity = THREE.MathUtils.lerp(standbyOp, activeOp, rig.currentOnLevel);
      }
    }

    // -----------------------------------------------------------------------
    // 11. 物理方向感太阳光/月光束层 (fx_solar_beams)
    // -----------------------------------------------------------------------
    if (!solar) {
      solarBeamsGroup.visible = false;
      for (const beam of solarBeamRigs) {
        beam.currentStrength = 0;
        beam.hasSolarState = false;
        beam.rootGroup.visible = false;
      }
    } else {
      const sunX = Number.isFinite(solar.sunDir.x) ? solar.sunDir.x : 0;
      const sunY = Number.isFinite(solar.sunDir.y) ? solar.sunDir.y : 0;
      const sunZ = Number.isFinite(solar.sunDir.z) ? solar.sunDir.z : 0;
      const elevDeg = Number.isFinite(solar.elevationDeg) ? solar.elevationDeg : 0;
      const baseIntensity = Number.isFinite(solar.intensity) ? clamp(solar.intensity, 0, 1.5) : 0;
      const weatherAtten = Number.isFinite(solar.weatherFactor)
        ? clamp(solar.weatherFactor, 0, 1.5)
        : 1;
      const elevFade = elevDeg <= 0 || sunY < -0.02 ? 0 : smoothstep(0, 5, elevDeg);
      const tanElev = Math.tan(THREE.MathUtils.degToRad(clamp(elevDeg, 10, 75)));

      solarBeamsGroup.visible = true;
      tmpColorA.setHex(solar.colorHex);

      for (const beam of solarBeamRigs) {
        const inwardDot = -(sunX * beam.inwardNormal[0] + sunZ * beam.inwardNormal[1]);
        const dirFactor = smoothstep(0.05, 0.45, inwardDot);

        const cState = curtainStateByOpeningId.get(beam.openingId);
        const curtainRig = curtainRigByOpeningId.get(beam.openingId);
        const openPercent = cState
          ? curtainRig
            ? curtainRig.currentOpenPercent
            : clamp(cState.openPercent, 0, 100)
          : 100;
        const openFrac = clamp(openPercent / 100, 0, 1);
        const curtainOpenFactor = 0.08 + 0.92 * openFrac;

        const targetStrength =
          dirFactor * elevFade * curtainOpenFactor * baseIntensity * weatherAtten;
        const beamAlpha = beam.hasSolarState ? lerpSmooth : 1;
        beam.hasSolarState = true;
        beam.currentStrength = THREE.MathUtils.lerp(
          beam.currentStrength,
          targetStrength,
          beamAlpha
        );
        beam.currentColor.lerp(tmpColorA, beamAlpha);

        if (beam.currentStrength < 0.004) {
          beam.rootGroup.visible = false;
          continue;
        }
        beam.rootGroup.visible = true;

        // 局部 +X 轴世界方向 = (inwardNormal[1], -inwardNormal[0])
        const localXx = beam.inwardNormal[1];
        const localXz = -beam.inwardNormal[0];
        const latDot = -sunX * localXx - sunZ * localXz;
        const latSlope = clamp(latDot / Math.max(0.08, inwardDot), -0.95, 0.95);
        const slopeHypot = Math.hypot(latSlope, 1);

        // 沿水平光线方向做室内墙体裁剪，防止穿墙溢散到相邻封闭房间
        const rayLocalX = latSlope / slopeHypot;
        const rayLocalZ = 1 / slopeHypot;
        const rayWorldX = localXx * rayLocalX + beam.inwardNormal[0] * rayLocalZ;
        const rayWorldZ = localXz * rayLocalX + beam.inwardNormal[1] * rayLocalZ;
        const rayOriginX = beam.wxMm + beam.inwardNormal[0] * (beam.wallHalfThickMm + 20);
        const rayOriginY = beam.wyMm + beam.inwardNormal[1] * (beam.wallHalfThickMm + 20);

        let maxWallReachM = 4.6;
        for (const w of compiled.spec.walls) {
          if (w.id === beam.wallId) continue;
          const hitMm = raySegmentDistance2D(
            rayOriginX,
            rayOriginY,
            rayWorldX,
            rayWorldZ,
            w.start[0],
            w.start[1],
            w.end[0],
            w.end[1]
          );
          if (hitMm !== null && hitMm > 220) {
            const wThick = wallGeoMap.get(w.id)?.thickness ?? 120;
            const clearM = mm(hitMm - wThick * 0.5 - 60);
            if (clearM < maxWallReachM) {
              maxWallReachM = clearM;
            }
          }
        }

        const rawReachM = clamp(beam.windowTopAboveFloorM / tanElev, 0.65, 4.6);
        const reachM = Math.min(rawReachM, Math.max(0.5, maxWallReachM));
        const zReachM = reachM / slopeHypot;
        const xShiftM = zReachM * latSlope;

        const wallInnerZ = mm(beam.wallHalfThickMm);
        const halfOpenW = cState
          ? beam.winWidthM * 0.5 * (0.14 + 0.86 * openFrac)
          : beam.winWidthM * 0.48;
        const farHalfW = halfOpenW * 1.08;

        const nearZOffset = clamp(
          (beam.sillAboveFloorM / tanElev) * 0.16,
          0.02,
          Math.min(0.28, zReachM * 0.25)
        );
        const nearShiftX = nearZOffset * latSlope;
        const floorPatchY = beam.floorY + 0.017;

        setQuadPositions(
          beam.floorPatchGeo,
          -halfOpenW + nearShiftX,
          floorPatchY,
          wallInnerZ + nearZOffset,
          halfOpenW + nearShiftX,
          floorPatchY,
          wallInnerZ + nearZOffset,
          -farHalfW + xShiftM,
          floorPatchY,
          wallInnerZ + zReachM,
          farHalfW + xShiftM,
          floorPatchY,
          wallInnerZ + zReachM
        );
        beam.floorPatchMat.color.copy(beam.currentColor);
        beam.floorPatchMat.opacity = clamp(beam.currentStrength * 0.48, 0, 0.62);

        const isWallCut = cutWallIds.has(beam.wallId);
        if (isWallCut && beam.sillHeightMm >= cutHeightMm - 30) {
          beam.shaftMesh.visible = false;
        } else {
          beam.shaftMesh.visible = true;
          const fullTopY = beam.floorY + beam.windowTopAboveFloorM - 0.04;
          const shaftTopY = isWallCut
            ? Math.max(beam.floorY + 0.24, Math.min(fullTopY, mm(cutHeightMm) - 0.02))
            : fullTopY;
          const shaftFarZOffset = Math.max(nearZOffset + 0.2, zReachM * 0.92);
          const shaftFarShiftX = shaftFarZOffset * latSlope;

          setQuadPositions(
            beam.shaftGeo,
            -halfOpenW,
            shaftTopY,
            wallInnerZ + 0.01,
            halfOpenW,
            shaftTopY,
            wallInnerZ + 0.01,
            -farHalfW + shaftFarShiftX,
            beam.floorY + 0.02,
            wallInnerZ + shaftFarZOffset,
            farHalfW + shaftFarShiftX,
            beam.floorY + 0.02,
            wallInnerZ + shaftFarZOffset
          );
          beam.shaftMat.color.copy(beam.currentColor);
          const cutAtten = isWallCut ? 0.45 : 1;
          beam.shaftMat.opacity = clamp(beam.currentStrength * 0.22 * cutAtten, 0, 0.28);
        }
      }
    }

    // -----------------------------------------------------------------------
    // 12. 建筑级暗藏线性灯带实时联动更新 (fx_arch_light_strips)
    // -----------------------------------------------------------------------
    // 日间/晨曦模式将嵌入式铝槽切为哑光浅石膏银白，避免在浅色通透墙体上出现生硬黑线
    if (isSunny || isMist) {
      archChannelMat.color.setHex(0xd6d2ca);
      archChannelMat.metalness = 0.16;
      archChannelMat.roughness = 0.54;
    } else {
      archChannelMat.color.setHex(0x3c414a);
      archChannelMat.metalness = 0.48;
      archChannelMat.roughness = 0.42;
    }

    stripStateById.clear();
    for (const s of state.lightStrips) {
      stripStateById.set(s.id, s);
    }
    const stripEmissiveGain = isNight ? 2.45 : isSunset ? 1.75 : isMist ? 0.96 : 0.68;
    const stripBloomGain = isNight ? 0.44 : isSunset ? 0.34 : isMist ? 0.19 : 0.14;
    const stripWashGain = isNight ? 0.58 : isSunset ? 0.42 : isMist ? 0.22 : 0.16;
    const stripLightGain = isNight ? 1.35 : isSunset ? 0.62 : isMist ? 0.22 : 0.12;

    for (const rig of archStripRigs.values()) {
      const stripState = stripStateById.get(rig.id);
      const targetLevel =
        stripState && stripState.on ? clamp(stripState.brightness / 100, 0.08, 1) : 0;
      const targetHex = kelvinToHex(stripState?.kelvin ?? 2850);
      rig.currentLevel = stepScalarEaseTrack(
        rig.levelTrack,
        targetLevel,
        dtSec,
        LIGHT_TRANSITION_DURATION_SEC,
        isFirstFrame
      );
      tmpColorA.setHex(targetHex);
      if (isFirstFrame) {
        rig.currentColor.copy(tmpColorA);
      } else {
        rig.currentColor.lerp(tmpColorA, lerpSmooth);
      }

      const zoneBoost = rig.zone === 'ceiling_cove' && isNoMainMode ? 1.24 : 1.05;
      const effectiveLevel = clamp(rig.currentLevel * zoneBoost, 0, 1.3);

      rig.diffuserMat.emissive.copy(rig.currentColor);
      rig.diffuserMat.emissiveIntensity = effectiveLevel * stripEmissiveGain;
      rig.diffuserMat.color.setHex(effectiveLevel > 0.03 ? 0xfffdf8 : 0xc8c3ba);

      if (rig.bloomMat) {
        rig.bloomMat.color.copy(rig.currentColor);
        rig.bloomMat.opacity = clamp(effectiveLevel * stripBloomGain, 0, 0.92);
      }

      if (rig.washMat) {
        rig.washMat.color.copy(rig.currentColor);
        rig.washMat.opacity = clamp(effectiveLevel * stripWashGain, 0, 0.94);
      }

      let anySegVisible = false;
      for (const seg of rig.segments) {
        if (seg.noMainOnly && !isNoMainMode) {
          seg.group.visible = false;
          continue;
        }
        if (
          seg.hideWhenCentralAcRoomId &&
          isCentralAc &&
          roomAcStateMap.has(seg.hideWhenCentralAcRoomId)
        ) {
          seg.group.visible = false;
          continue;
        }
        const hiddenByCut = isWallCutHidden(seg.wallId, seg.elevMm, cutWallIds, cutHeightMm);
        seg.group.visible = !hiddenByCut;
        if (!hiddenByCut) {
          anySegVisible = true;
          for (const ch of seg.group.children) {
            const tvHaloMat = ch.userData?.__tvHaloMat as THREE.MeshBasicMaterial | undefined;
            if (tvHaloMat) {
              tvHaloMat.color.copy(rig.currentColor);
              tvHaloMat.opacity = clamp(
                effectiveLevel * (isNight ? 0.42 : isSunset ? 0.26 : 0.1),
                0,
                0.56
              );
              ch.visible = tvHaloMat.opacity > 0.005;
            }
          }
        }
      }

      // 实时同步灯带本地 PBR 真实补光点光源（展柜内部/电视背墙/床头/吊顶槽真正照亮周边材质）
      for (const acc of rig.accentLights) {
        const active = anySegVisible && acc.segGroup.visible && effectiveLevel > 0.02;
        acc.light.visible = active;
        if (active) {
          acc.light.color.copy(rig.currentColor);
          acc.light.intensity = acc.baseIntensity * effectiveLevel * stripLightGain;
        } else {
          acc.light.intensity = 0;
        }
      }

      rig.group.visible = anySegVisible;
    }
    // 全墙未剖切时，将建筑暗藏线性灯带（含吊顶槽 noMainOnly 与中央空调避让段）跨段非破坏性合批，
    // 保留各段点击热区、TV 背光晕与剖切回退能力，大幅压降 Draw Calls
    {
      let archSig = '';
      if (cutWallIds.size === 0) {
        let visSegCount = 0;
        for (const rig of archStripRigs.values()) {
          if (!rig.group.visible) continue;
          for (const seg of rig.segments) {
            if (seg.group.visible) visSegCount += 1;
          }
        }
        archSig = `${isNoMainMode ? 1 : 0}|${isCentralAc ? 1 : 0}|${visSegCount}`;
      }
      syncDynamicStaticBatch(
        archStripsFullStaticBatch,
        archStripsGroup,
        cutWallIds.size === 0 && archSig.length > 0,
        archSig,
        () => {
          const out: THREE.Mesh[] = [];
          for (const rig of archStripRigs.values()) {
            if (!rig.group.visible) continue;
            rig.group.traverse((obj) => {
              if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
              if (obj.material === invisibleHitMat || obj.material === acHitMat) return;
              if (obj.userData?.__tvHaloMat) return;
              let p: THREE.Object3D | null = obj.parent;
              while (p && p !== rig.group) {
                if (!p.visible) return;
                p = p.parent;
              }
              out.push(obj);
            });
          }
          return out;
        }
      );
    }

    // -----------------------------------------------------------------------
    // 13. 无主灯照明系统实时联动更新 (fx_no_main_lighting)
    // -----------------------------------------------------------------------
    noMainLightingGroup.visible = isNoMainMode;
    if (isNoMainMode) {
      // 顶面无主灯本体随昼夜柔和淡化，突出下方的柔光束与空间光影氛围，不喧宾夺主
      trackRailMat.color.setHex(isNight ? 0x3b4048 : 0x8b9099);
      trackRailMat.opacity = isNight ? 0.28 : 0.34;
      downlightTrimMat.color.setHex(isNight ? 0x9aa0a8 : 0xc6cacf);
      downlightTrimMat.opacity = isNight ? 0.26 : 0.34;
      downlightBaffleMat.opacity = isNight ? 0.24 : 0.3;

      const noMainLensGain = isNight ? 1.55 : isSunset ? 0.82 : isMist ? 0.42 : 0.28;
      const noMainSlotGain = isNight ? 0.58 : isSunset ? 0.32 : isMist ? 0.16 : 0.12;
      const noMainBeamGain = isNight ? 0.11 : isSunset ? 0.08 : isMist ? 0.03 : 0.015;
      const noMainPoolGain = isNight ? 0.54 : isSunset ? 0.26 : isMist ? 0.065 : 0.035;

      for (const rig of noMainLightRigs.values()) {
        const stats = roomLightStats.get(rig.roomId);
        let targetLevel = 0;
        let targetHex = 0xffdba8;
        if (stats && stats.count > 0) {
          targetLevel = stats.sumB / stats.count / 100;
          targetHex = kelvinToHex(stats.sumK / stats.count);
        }

        rig.currentLevel = stepScalarEaseTrack(
          rig.levelTrack,
          targetLevel,
          dtSec,
          LIGHT_TRANSITION_DURATION_SEC,
          isFirstFrame
        );
        tmpColorA.setHex(targetHex);
        if (isFirstFrame) {
          rig.currentColor.copy(tmpColorA);
        } else {
          rig.currentColor.lerp(tmpColorA, lerpSmooth);
        }

        rig.lensMat.emissive.copy(rig.currentColor);
        rig.lensMat.emissiveIntensity = rig.currentLevel * noMainLensGain;
        rig.lensMat.color.setHex(rig.currentLevel > 0.03 ? 0xfff8ea : 0x62666e);
        rig.lensMat.opacity = 0.24 + rig.currentLevel * 0.44;

        rig.slotMat.emissive.copy(rig.currentColor);
        rig.slotMat.emissiveIntensity = rig.currentLevel * noMainSlotGain;
        rig.slotMat.opacity = 0.08 + rig.currentLevel * 0.22;

        const beamOp = rig.currentLevel * noMainBeamGain;
        if (rig.beamMat) {
          rig.beamMat.color.copy(rig.currentColor);
          rig.beamMat.opacity = beamOp;
        }
        for (const bm of rig.beamMeshes) {
          bm.visible = beamOp > 0.004;
        }

        const poolOp = rig.currentLevel * noMainPoolGain;
        if (rig.spotPoolMat) {
          rig.spotPoolMat.color.copy(rig.currentColor);
          rig.spotPoolMat.opacity = poolOp;
        }
        for (const pm of rig.poolMeshes) {
          pm.visible = poolOp > 0.004;
        }
      }
    }

    // -----------------------------------------------------------------------
    // 14. 全屋水地暖系统与 3D 盘管热力实时更新 (fx_floor_heating)
    // -----------------------------------------------------------------------
    fhStateById.clear();
    let anyFloorHeatingOn = false;
    for (const fh of state.floorHeating) {
      fhStateById.set(fh.id, fh);
      if (fh.on) anyFloorHeatingOn = true;
    }

    const pipeXrayAll = Boolean(state.floorHeatingPipeVisible);
    const coreThemeGain = isNight ? 0.96 : isSunset ? 0.88 : isMist ? 0.78 : 0.76;
    const haloThemeGain = isNight ? 0.68 : isSunset ? 0.56 : isMist ? 0.44 : 0.42;
    const washThemeGain = isNight ? 0.3 : isSunset ? 0.24 : isMist ? 0.17 : 0.15;
    const wispThemeGain = isNight ? 0.28 : isSunset ? 0.2 : 0.14;
    const thermalConvectionGain = isNight ? 0.78 : isSunset ? 0.62 : isMist ? 0.46 : 0.42;
    const thermalDustGain = isNight ? 0.82 : isSunset ? 0.64 : isMist ? 0.48 : 0.44;

    // 沿蛇形 PEX 盘管缓缓流动的暖橙红/琥珀热力脉冲波（黑夜/日间一眼直观且不过曝）
    if (floorPipeCoreTex && anyFloorHeatingOn) {
      floorPipeCoreTex.offset.x = -((safeElapsed * 0.22) % 1);
    }

    for (const rig of floorHeatingRigsByZoneId.values()) {
      const zoneState = fhStateById.get(rig.zoneId);
      const isOn = Boolean(zoneState?.on);
      const tempFactor = zoneState
        ? clamp((zoneState.targetTemp - 16) / 14, 0.25, 1)
        : 0.55;

      const targetHeat = isOn ? 0.58 + 0.42 * tempFactor : 0;
      const targetXray = isOn || pipeXrayAll ? 1 : 0;
      rig.currentHeatLevel = THREE.MathUtils.lerp(rig.currentHeatLevel, targetHeat, lerpSmooth);
      rig.currentXrayLevel = THREE.MathUtils.lerp(rig.currentXrayLevel, targetXray, lerpSmooth);

      // 温度越高色相越偏炽暖珊瑚橙红，低温保温偏温润琥珀金
      tmpColorA.setHex(0xff9f45);
      tmpColorB.setHex(0xff4d1a);
      tmpColorA.lerp(tmpColorB, tempFactor);
      rig.currentColor.lerp(tmpColorA, lerpSmooth);

      // 14.1 埋地强暖感蛇形 PEX 盘管与底层热辐射
      const showCoils = rig.currentHeatLevel > 0.01 || rig.currentXrayLevel > 0.02;
      rig.coilGroup.visible = showCoils;
      rig.coilHitMesh.visible = showCoils;

      if (showCoils) {
        const pulse = 0.92 + 0.08 * Math.sin(safeElapsed * 2.1 + rig.roomId.length * 0.7);
        if (rig.currentHeatLevel > 0.02) {
          // 采暖中：暖橙红/琥珀自发光盘管 + 饱满柔和地面热辐射层，不过曝发白
          rig.coreRibbonMat.color.copy(rig.currentColor).lerp(tmpColorA.setHex(0xffd6a0), 0.22);
          rig.coreRibbonMat.opacity = clamp(rig.currentHeatLevel * coreThemeGain * pulse, 0, 0.94);
          rig.haloRibbonMat.color.copy(rig.currentColor).lerp(tmpColorA.setHex(0xffbe7a), 0.35);
          rig.haloRibbonMat.opacity = clamp(rig.currentHeatLevel * haloThemeGain * pulse, 0, 0.66);
        } else {
          // 仅透视模式（未开启采暖）：温润暖铜琥珀埋地盘管清晰可见，不再发灰隐形
          rig.coreRibbonMat.color.setHex(isNight ? 0xe0824a : 0xc86432);
          rig.coreRibbonMat.opacity = rig.currentXrayLevel * (isNight ? 0.56 : 0.46);
          rig.haloRibbonMat.color.setHex(0xff9850);
          rig.haloRibbonMat.opacity = rig.currentXrayLevel * (isNight ? 0.22 : 0.16);
        }

        const washOp = rig.currentHeatLevel * washThemeGain * pulse;
        rig.heatWashMesh.visible = washOp > 0.004;
        rig.heatWashMat.color.copy(rig.currentColor);
        rig.heatWashMat.opacity = washOp;

        for (let i = 0; i < rig.wisps.length; i++) {
          const w = rig.wisps[i];
          if (rig.currentHeatLevel < 0.05) {
            w.mesh.visible = false;
            continue;
          }
          w.mesh.visible = true;
          const cycle = (safeElapsed * 0.34 + w.phaseOffset) % 1;
          const env = Math.sin(cycle * Math.PI);
          w.mesh.position.set(
            w.baseX + Math.sin(safeElapsed * 1.4 + i) * 0.035,
            w.baseY + cycle * 0.34,
            w.baseZ
          );
          w.material.color.copy(rig.currentColor);
          w.material.opacity = rig.currentHeatLevel * wispThemeGain * env;
        }

        // 14.1b Custom GLSL 暖气升腾微丝与微光热尘（开启地暖采暖或地暖透视均优雅呈现，关闭严格 0 残留）
        const thermalLevel = Math.max(rig.currentHeatLevel, rig.currentXrayLevel * 0.9);
        const showThermal = thermalLevel > 0.03;
        if (rig.thermalWispsMesh && rig.thermalWispsMat) {
          rig.thermalWispsMesh.visible = showThermal;
          if (showThermal) {
            rig.thermalWispsMat.uniforms.uTime.value = safeElapsed;
            rig.thermalWispsMat.uniforms.uHaloColor.value.copy(rig.currentColor);
            rig.thermalWispsMat.uniforms.uOpacity.value = clamp(
              thermalLevel * thermalConvectionGain * pulse,
              0,
              0.84
            );
          }
        }
        if (rig.thermalDustPoints && rig.thermalDustMat) {
          rig.thermalDustPoints.visible = showThermal;
          if (showThermal) {
            rig.thermalDustMat.uniforms.uTime.value = safeElapsed;
            rig.thermalDustMat.uniforms.uHaloColor.value.copy(rig.currentColor);
            rig.thermalDustMat.uniforms.uOpacity.value = clamp(
              thermalLevel * thermalDustGain * pulse,
              0,
              0.86
            );
          }
        }
      } else {
        if (rig.thermalWispsMesh) rig.thermalWispsMesh.visible = false;
        if (rig.thermalDustPoints) rig.thermalDustPoints.visible = false;
      }

      // 14.2 墙面 86 型黑曜地暖温控面板（随墙体剖切自动隐显）
      if (rig.thermostatGroup && rig.thermostatRingMat) {
        const hideStat = isWallCutHidden(
          rig.thermostatWallId,
          rig.thermostatElevMm - 50,
          cutWallIds,
          cutHeightMm
        );
        rig.thermostatGroup.visible = !hideStat;
        if (!hideStat) {
          if (isOn) {
            const breathe = 0.85 + 0.15 * Math.sin(safeElapsed * 3.0);
            rig.thermostatRingMat.color.copy(rig.currentColor);
            rig.thermostatRingMat.opacity = 0.92 * breathe;
          } else {
            rig.thermostatRingMat.color.setHex(0x64748b);
            rig.thermostatRingMat.opacity = isNight ? 0.42 : 0.28;
          }
        }
      }
    }
    syncDynamicStaticBatch(
      thermostatStaticBatch,
      floorHeatingGroup,
      cutWallIds.size === 0 && floorHeatingRigsByZoneId.size >= 2,
      `fh_stats:${floorHeatingRigsByZoneId.size}`,
      () => {
        const out: THREE.Mesh[] = [];
        for (const rig of floorHeatingRigsByZoneId.values()) {
          if (!rig.thermostatGroup || !rig.thermostatGroup.visible) continue;
          rig.thermostatGroup.traverse((obj) => {
            if (
              obj instanceof THREE.Mesh &&
              obj.visible &&
              !Array.isArray(obj.material) &&
              thermostatStaticMats.has(obj.material)
            ) {
              out.push(obj);
            }
          });
        }
        return out;
      }
    );

    // 14.3 分集水器供回水微光指示
    if (manifoldGroup && manifoldSupplyMat && manifoldReturnMat) {
      const hideManifold = Boolean(manifoldWallId && cutWallIds.has(manifoldWallId));
      manifoldGroup.visible = !hideManifold;
      if (!hideManifold) {
        const flowPulse = 0.84 + 0.16 * Math.sin(safeElapsed * 2.6);
        manifoldSupplyMat.opacity = anyFloorHeatingOn ? 0.9 * flowPulse : 0.18;
        manifoldReturnMat.opacity = anyFloorHeatingOn ? 0.72 * flowPulse : 0.14;
      }
    }
  };

  function updateSingleAcRig(
    rig: AcRig,
    showHardware: boolean,
    on: boolean,
    mode: AcMode,
    elapsed: number,
    alpha: number,
    isNight: boolean,
    cutWallIds: Set<string>
  ): void {
    const isWallCut = Boolean(rig.hostWallId && cutWallIds.has(rig.hostWallId));
    const targetPower = showHardware && on && !isWallCut ? 1 : 0;
    rig.currentPower = THREE.MathUtils.lerp(rig.currentPower, targetPower, alpha);

    tmpColorB.setHex(AC_MODE_COLORS[mode]);
    rig.currentColor.lerp(tmpColorB, alpha);

    // 若包含实体硬件组（中央空调风口 / 实体挂机），硬件本体在对应模式下常显，仅气流组随开关显隐
    if (rig.airflowGroup) {
      if (!showHardware || isWallCut) {
        rig.group.visible = false;
        rig.airflowGroup.visible = false;
        return;
      }
      rig.group.visible = true;
      rig.ledMat.color.copy(rig.currentColor);
      rig.ledMat.opacity = rig.currentPower > 0.02 ? rig.currentPower * (isNight ? 0.92 : 0.72) : 0.14;
      if (rig.currentPower < 0.01) {
        rig.airflowGroup.visible = false;
        return;
      }
      rig.airflowGroup.visible = true;
    } else {
      if (!showHardware || rig.currentPower < 0.01 || isWallCut) {
        rig.group.visible = false;
        return;
      }
      rig.group.visible = true;
      rig.ledMat.color.copy(rig.currentColor);
      rig.ledMat.opacity = rig.currentPower * (isNight ? 0.92 : 0.72);
    }

    const baseOpacity = rig.currentPower * (isNight ? 0.44 : 0.34);

    for (let i = 0; i < rig.ribbons.length; i++) {
      const slot = rig.ribbons[i];
      const cycle = (elapsed * 0.68 + slot.phaseOffset) % 1;
      const travel = cycle * 0.48;
      const fadeEnvelope = Math.pow(Math.sin(cycle * Math.PI), 1.2);
      const sway = Math.sin(elapsed * 2.9 + i * 1.4) * 0.042;
      slot.material.color.copy(rig.currentColor);
      slot.material.opacity = baseOpacity * fadeEnvelope;
      slot.mesh.scale.set(0.72 + 0.16 * fadeEnvelope, 0.68, 0.82 + 0.2 * fadeEnvelope);
      slot.mesh.position.set(
        slot.baseX + slot.dirX * travel,
        slot.baseY - cycle * 0.22,
        slot.baseZ + slot.dirZ * travel
      );
      slot.mesh.rotation.x = sway;
    }
  }

  function updateSingleTvRig(
    rig: TvRig,
    on: boolean,
    elapsed: number,
    alpha: number,
    isNight: boolean,
    isSunset: boolean,
    cutWallIds: Set<string>,
    cutHeightMm: number
  ): void {
    const isHiddenByCut = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
    const targetPower = on && !isHiddenByCut ? 1 : 0;
    rig.currentPower = THREE.MathUtils.lerp(rig.currentPower, targetPower, alpha);

    if (rig.currentPower < 0.01 || isHiddenByCut) {
      rig.group.visible = false;
      rig.cinemaLight.intensity = 0;
      if (rig.floorBounceMesh) rig.floorBounceMesh.visible = false;
      return;
    }

    rig.group.visible = true;
    const flicker = 0.92 + 0.05 * Math.sin(elapsed * 3.1) + 0.03 * Math.sin(elapsed * 6.4);
    const colorMix = 0.5 + 0.5 * Math.sin(elapsed * 0.9);
    rig.cinemaLight.color.copy(tvColorBlue).lerp(tvColorIndigo, colorMix);
    rig.cinemaLight.intensity =
      rig.currentPower * (isNight ? 4.4 : isSunset ? 2.6 : 1.35) * flicker;

    if (rig.floorBounceMesh && rig.floorBounceMat) {
      rig.floorBounceMesh.visible = true;
      rig.floorBounceMat.color.copy(rig.cinemaLight.color);
      rig.floorBounceMat.opacity =
        rig.currentPower * (isNight ? 0.24 : isSunset ? 0.18 : 0.09) * flicker;
    }

    rig.screenMat.opacity = rig.currentPower * (isNight ? 0.97 : 0.91);
  }

  const dispose = (): void => {
    isDisposed = true;
    if (tvBlockbusterImg) {
      tvBlockbusterImg.onload = null;
      tvBlockbusterImg = null;
    }
    for (const rig of roomLightRigs) {
      if (rig.pointLight) {
        rig.pointLight.shadow.map?.dispose();
        rig.pointLight.shadow.map = null;
      }
    }
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    for (const t of trackedTexs) t.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
    trackedTexs.length = 0;
    cameraRigs.clear();
    lockRigs.clear();
    contactRigs.clear();
    hazardRigs.clear();
    curtainRigByOpeningId.clear();
    archStripRigs.clear();
    noMainLightRigs.clear();
    centralAcRigsByRoomId.clear();
    splitFallbackAcRigsByRoomId.clear();
    floorHeatingRigsByZoneId.clear();
    disposeWifiCoverage();
    clearDynamicStaticBatch(securityStaticBatch, securityGroup);
    clearDynamicStaticBatch(centralAcStaticBatch, acGroup);
    clearDynamicStaticBatch(thermostatStaticBatch, floorHeatingGroup);
    clearDynamicStaticBatch(curtainRodStaticBatch, curtainsGroup);
    clearDynamicStaticBatch(baseboardFullStaticBatch, baseboardGroup);
    clearDynamicStaticBatch(archStripsFullStaticBatch, archStripsGroup);
    wifiCoverageBuilders.length = 0;
    wifiRigs.length = 0;
    securityRadarRigs.length = 0;
    deviceSpecialRigs.length = 0;
    solarBeamRigs.length = 0;
    root.clear();
  };

  const getInteractivePickables = (): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [];
    for (const rig of cameraRigs.values()) {
      if (rig.group.visible) out.push(rig.group);
    }
    for (const rig of lockRigs.values()) {
      if (rig.group.visible) out.push(rig.group);
    }
    for (const rig of contactRigs.values()) {
      if (rig.group.visible) out.push(rig.group);
    }
    for (const rig of hazardRigs.values()) {
      if (rig.group.visible) out.push(rig.group);
    }
    for (const rig of curtainRigs) {
      if (rig.rootGroup.visible) out.push(rig.rootGroup);
    }
    for (const rig of archStripRigs.values()) {
      if (rig.group.visible) out.push(rig.group);
    }
    if (noMainLightingGroup.visible) {
      for (const rig of noMainLightRigs.values()) {
        if (rig.group.visible) out.push(rig.group);
      }
    }
    for (const rig of centralAcRigsByRoomId.values()) {
      if (rig.group.visible) out.push(rig.group);
    }
    for (const rig of splitFallbackAcRigsByRoomId.values()) {
      if (rig.group.visible) out.push(rig.group);
    }
    for (const rig of floorHeatingRigsByZoneId.values()) {
      if (rig.coilGroup.visible || rig.thermostatGroup?.visible) {
        out.push(rig.group);
      }
    }
    return out;
  };

  const getDeviceObject = (
    kind: SmartInteractiveKind,
    entityId: string,
    segmentName?: string
  ): THREE.Object3D | null => {
    if (kind === 'camera') return cameraRigs.get(entityId)?.group ?? null;
    if (kind === 'lock') return lockRigs.get(entityId)?.group ?? null;
    if (kind === 'contact') return contactRigs.get(entityId)?.group ?? null;
    if (kind === 'hazard') return hazardRigs.get(entityId)?.group ?? null;
    if (kind === 'curtain') {
      return (
        curtainRigByOpeningId.get(entityId)?.rootGroup ??
        curtainRigByOpeningId.get(entityId.replace(/^curtain_/, ''))?.rootGroup ??
        null
      );
    }
    if (kind === 'light_strip') {
      if (entityId === 'baseboard_strip') return baseboardGroup;
      const rig = archStripRigs.get(entityId);
      if (!rig) return null;
      if (segmentName) {
        const seg = rig.segments.find((s) => s.group.name === segmentName);
        if (seg) return seg.group;
      }
      return rig.group;
    }
    if (kind === 'no_main_light') return noMainLightRigs.get(entityId)?.group ?? null;
    if (kind === 'ac_unit') {
      const central = centralAcRigsByRoomId.get(entityId);
      if (central?.group.visible) return central.group;
      const split = splitFallbackAcRigsByRoomId.get(entityId);
      if (split?.group.visible) return split.group;
      return central?.group ?? split?.group ?? null;
    }
    if (kind === 'floor_heating') {
      const rig = floorHeatingRigsByZoneId.get(entityId);
      if (!rig) return null;
      return rig.coilGroup.visible ? rig.coilGroup : rig.thermostatGroup ?? rig.group;
    }
    return null;
  };

  return {
    root,
    update,
    getInteractivePickables,
    getDeviceObject,
    dispose,
  };
}

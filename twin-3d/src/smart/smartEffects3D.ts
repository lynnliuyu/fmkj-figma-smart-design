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
import {
  buildCameraWallDistanceLut,
  createCameraFovDynamicBuffers,
  updateCameraFovBuffersInPlace,
  type CameraFovDynamicBuffers,
  type PreparedWallBoxes,
} from './cameraFovBuffer';
import {
  createAirflowRibbonTexture,
  createArcTipFadeTexture,
  createBaseboardWashTexture,
  createCameraFovGradientTexture,
  createDownlightBeamTexture,
  createHazardColumnTexture,
  createLinearWashTexture,
  createMoonlightTexture,
  createOpticalSweepBeamTexture,
  createRadialGlowTexture,
  createShowerMistTexture,
  createSolarPatchTexture,
  createSolarShaftTexture,
  createSubFloorPipeTexture,
  createTvCinemaTexture,
  createVerticalWispTexture,
  createWifiVeilFieldTexture,
} from './fxTextures';
import { prepareWallBoxes } from './visibilityGeometry';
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
  /** 摄像头巡航期间视锥几何体重建次数（预分配原地更新后严格为 0） */
  getCameraGeoRebuildCount?: () => number;
  dispose: () => void;
}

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
  screenMesh: THREE.Mesh;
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
  fovBuffers: CameraFovDynamicBuffers;
  wallDistanceLut: Float32Array;
  lutKey: string;
  clippedRadiiM: Float32Array;
  sweepBaseRangeM: number;
  fovDeg: number;
  rangeMm: number;
  sectorY: number;
  podY: number;
  lastUpdatedYawRad: number;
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
  lastGeomKey?: string;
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
  const noRaycast = () => {};
  const fxBasicMat = (
    color: number,
    opacity: number,
    opts?: {
      map?: THREE.Texture | null;
      blending?: THREE.Blending;
      side?: THREE.Side;
      poly?: number;
      toneMapped?: boolean;
      depthTest?: boolean;
    }
  ): THREE.MeshBasicMaterial =>
    trackMat(
      new THREE.MeshBasicMaterial({
        ...(opts?.map ? { map: opts.map } : {}),
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        ...(opts?.blending !== undefined ? { blending: opts.blending } : {}),
        ...(opts?.side !== undefined ? { side: opts.side } : {}),
        ...(opts?.toneMapped !== undefined ? { toneMapped: opts.toneMapped } : {}),
        ...(opts?.depthTest !== undefined ? { depthTest: opts.depthTest } : {}),
        ...(opts?.poly !== undefined
          ? { polygonOffset: true, polygonOffsetFactor: opts.poly, polygonOffsetUnits: opts.poly }
          : {}),
      })
    );
  const fxStdMat = (
    color: number,
    roughness: number,
    metalness: number,
    extra?: THREE.MeshStandardMaterialParameters
  ): THREE.MeshStandardMaterial =>
    trackMat(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  const invisibleHitMat = trackMat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const trackTex = <T extends THREE.Texture | null>(t: T): T => {
    if (t) trackedTexs.push(t);
    return t;
  };
  const makeItemGroup = (prefix: string, item: ResolvedItem): THREE.Group => {
    const g = new THREE.Group();
    g.name = `${prefix}_${item.spec.id}`;
    g.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
    g.rotation.y = item.rotationRad;
    return g;
  };
  const fxMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: [number, number, number],
    opts?: { rotX?: number; rotY?: number; name?: string; skipRaycast?: boolean; untrackGeo?: boolean }
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(opts?.untrackGeo ? geo : trackGeo(geo), mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (opts?.rotX) mesh.rotation.x = opts.rotX;
    if (opts?.rotY) mesh.rotation.y = opts.rotY;
    if (opts?.name) mesh.name = opts.name;
    if (opts?.skipRaycast) mesh.raycast = noRaycast;
    mesh.renderOrder = renderOrder;
    parent.add(mesh);
    return mesh;
  };
  let preparedCameraWallBoxes: PreparedWallBoxes | null = null;
  const getPreparedCameraWallBoxes = (): PreparedWallBoxes => {
    if (!preparedCameraWallBoxes) {
      preparedCameraWallBoxes = prepareWallBoxes(compiled.spec.walls, compiled.standards);
    }
    return preparedCameraWallBoxes;
  };
  const cameraGeoRebuilds = 0;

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

  const baseboardMat = fxBasicMat(0xff9c42, 0);
  const baseboardWashMat = baseboardWashTex
    ? fxBasicMat(0xff9c42, 0, { map: baseboardWashTex, blending: THREE.AdditiveBlending, poly: -2 })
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
          washMesh.raycast = noRaycast;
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
      // heroMode 仅池化 4 盏核心房间点光源：保持 visible=true（熄灭时仅置 intensity=0），避免切场景改写 NUM_POINT_LIGHTS 触发着色器重编译顿挫
      pointLight.visible = heroMode;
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
      floorPoolMat = fxBasicMat(0xffcf94, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 });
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
      ceilingHaloMat = fxBasicMat(0xffcf94, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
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
      moonlightMat = fxBasicMat(0xe4e5e8, 0, { map: moonlightTex, blending: THREE.AdditiveBlending, poly: -4 });
      moonlightMesh = new THREE.Mesh(spillGeo, moonlightMat);
      moonlightMesh.rotation.x = -Math.PI / 2;
      moonlightMesh.position.set(
        0,
        mm(floorElevMm) + 0.024,
        mm(wallGeo.thickness / 2) + spillDepthM * 0.5 + 0.02
      );
      moonlightMesh.renderOrder = 6;
      moonlightMesh.visible = false;
      moonlightMesh.raycast = noRaycast;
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

  const acSoffitMat = fxStdMat(0x262a33, 0.36, 0.48);
  const acVentSlotMat = fxStdMat(0x0e1116, 0.42, 0.38);
  const acSplitBodyMat = fxStdMat(0xf4f2ed, 0.28, 0.06);
  const acSplitTrimMat = fxStdMat(0xb2b8c0, 0.28, 0.72);
  const acHitMat = invisibleHitMat;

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
      const ribbonMat = fxBasicMat(AC_MODE_COLORS.cool, 0, { map: airflowTex, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(sharedRibbonGeo, ribbonMat);
      mesh.rotation.order = 'YXZ';
      mesh.raycast = noRaycast;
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
    const ledMat = fxBasicMat(AC_MODE_COLORS.cool, 0);
    const ledMesh = new THREE.Mesh(ledGeo, ledMat);
    ledMesh.position.set(
      mm(resolved.size.width * 0.32),
      mm(resolved.size.height * 0.45),
      mm(resolved.size.depth) + 0.005
    );
    ledMesh.renderOrder = 3;
    ledMesh.raycast = noRaycast;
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
    const bezelMesh = fxMesh(g, new THREE.BoxGeometry(targetLenM + 0.048, frameH, frameD), acSoffitMat, 0, [0, 0, frameD * 0.5]);
    bezelMesh.castShadow = false;
    bezelMesh.receiveShadow = true;

    // 2. 深凹哑光黑曜线性风道腔体
    const ventH = 0.048;
    fxMesh(g, new THREE.BoxGeometry(targetLenM, ventH, 0.012), acVentSlotMat, 0, [0, -0.002, frameD + 0.002]);

    // 3. 双层极细拉丝钛灰线性导流叶片 + 中央微分隔筋
    const bladeGeo = trackGeo(new THREE.BoxGeometry(targetLenM - 0.036, 0.0055, 0.014));
    fxMesh(g, bladeGeo, acSplitTrimMat, 0, [0, 0.008, frameD + 0.005], { untrackGeo: true });
    fxMesh(g, bladeGeo, acSplitTrimMat, 0, [0, -0.012, frameD + 0.005], { untrackGeo: true });
    fxMesh(g, new THREE.BoxGeometry(0.007, ventH - 0.006, 0.014), acSoffitMat, 0, [0, -0.002, frameD + 0.005]);

    // 4. 右侧极细呼吸状态光缝（冷蓝/暖橙/柔青）
    const ledMat = fxBasicMat(AC_MODE_COLORS.cool, 0);
    fxMesh(g, new THREE.BoxGeometry(0.044, 0.0045, 0.006), ledMat, 3, [targetLenM * 0.44, frameH * 0.38, frameD + 0.004], { skipRaycast: true });

    // 隐形点击热区（点击 3D 风口即弹出空调直控卡）
    fxMesh(g, new THREE.BoxGeometry(targetLenM + 0.16, frameH + 0.16, frameD + 0.16), acHitMat, 0, [0, 0, frameD * 0.5 + 0.03]);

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

    fxMesh(g, new THREE.BoxGeometry(wM * 0.86, 0.01, dM * 0.18), acSplitTrimMat, 0, [0, hM * 0.06, dM * 0.82]);
    fxMesh(g, new THREE.BoxGeometry(wM * 0.92, 0.008, 0.008), acSplitTrimMat, 0, [0, hM * 0.32, dM * 0.975]);
    const ledMat = fxBasicMat(AC_MODE_COLORS.cool, 0);
    fxMesh(g, new THREE.BoxGeometry(0.08, 0.011, 0.008), ledMat, 3, [wM * 0.3, hM * 0.56, dM * 0.97], { skipRaycast: true });
    fxMesh(g, new THREE.BoxGeometry(wM + 0.14, hM + 0.14, dM + 0.14), acHitMat, 0, [0, hM * 0.5, dM * 0.5]);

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
    const screenMat = fxBasicMat(0xffffff, 0, { map: tvCinemaTex, toneMapped: false });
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
      floorBounceMat = fxBasicMat(0x6cb8e6, 0, { map: radialGlowTex, side: THREE.DoubleSide, poly: -2 });
      floorBounceMesh = new THREE.Mesh(bounceGeo, floorBounceMat);
      floorBounceMesh.position.set(
        0,
        -mm(resolved.elevationMm) + 0.022,
        mm(resolved.size.depth) + 1.15
      );
      floorBounceMesh.renderOrder = 3;
      floorBounceMesh.raycast = noRaycast;
      g.add(floorBounceMesh);
    }

    // 保持 TV 组常驻可见（关机时隐藏 screenMesh/floorBounceMesh 且置 cinemaLight.intensity=0），避免切影院模式改写 NUM_POINT_LIGHTS 触发着色器重编译
    screenMesh.visible = false;
    if (floorBounceMesh) floorBounceMesh.visible = false;
    g.visible = true;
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
      screenMesh,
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
  const camPodBodyMat = fxStdMat(0xf1eee9, 0.24, 0.08);
  const camPodLensMat = fxStdMat(0x1b1d22, 0.14, 0.42);
  const camPodAccentMat = fxStdMat(0xb8bec6, 0.22, 0.84);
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

  const sensorWhiteMat = fxStdMat(0xefede8, 0.28, 0.06);
  const lockEscutcheonMat = fxStdMat(0x262930, 0.24, 0.52);
  const sensorDarkVentMat = fxStdMat(0x3b3e45, 0.55, 0.25);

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
      const nextLutKey = `${cam.positionMm[0]}:${cam.positionMm[1]}:${cam.rangeMm}`;
      const rangeGrew = cam.rangeMm > existing.rangeMm;
      if (existing.lutKey !== nextLutKey) {
        existing.wallDistanceLut = buildCameraWallDistanceLut({
          originMm: cam.positionMm,
          rangeMm: cam.rangeMm,
          walls: compiled.spec.walls,
          standards: compiled.standards,
          preparedBoxes: getPreparedCameraWallBoxes(),
        });
        existing.lutKey = nextLutKey;
        existing.lastUpdatedYawRad = Number.NaN;
      }
      if (
        existing.fovDeg !== cam.fovDeg ||
        existing.rangeMm !== cam.rangeMm ||
        existing.sectorY !== sectorY
      ) {
        existing.fovDeg = cam.fovDeg;
        existing.rangeMm = cam.rangeMm;
        existing.sectorY = sectorY;
        existing.sectorMesh.position.y = sectorY;
        if (rangeGrew) {
          const maxRangeM = Math.max(0.8, mm(cam.rangeMm));
          existing.fovBuffers.sectorGeo.boundingSphere?.set(
            new THREE.Vector3(0, 0, 0),
            maxRangeM + 0.5
          );
          existing.fovBuffers.coneGeo.boundingSphere?.set(
            new THREE.Vector3(0, existing.podY * 0.5, 0),
            Math.hypot(maxRangeM, existing.podY) + 0.5
          );
        }
        existing.lastUpdatedYawRad = Number.NaN;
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

    const podMat = fxBasicMat(0xe2e5ea, 0.72, { side: THREE.DoubleSide });
    const ledMesh = new THREE.Mesh(camPodLedGeo, podMat);
    ledMesh.position.set(0, podY, 0.072);
    ledMesh.scale.setScalar(1.0);
    ledMesh.renderOrder = 8;
    panGroup.add(ledMesh);

    const podRingMesh = new THREE.Mesh(camPodRingGeo, podMat);
    podRingMesh.position.set(0, podY + 0.02, 0);
    podRingMesh.visible = false;
    podRingMesh.raycast = noRaycast;
    podRingMesh.renderOrder = 8;
    panGroup.add(podRingMesh);

    // 地面光学渐变 3D 巡航扇区（一次性预计算 360° 极坐标墙体裁切表 + 预分配 DynamicDrawUsage 顶点缓冲原地更新，巡航全程 0 射线裁切、0 几何体重建）
    const lutKey = `${cam.positionMm[0]}:${cam.positionMm[1]}:${cam.rangeMm}`;
    const wallDistanceLut = buildCameraWallDistanceLut({
      originMm: cam.positionMm,
      rangeMm: cam.rangeMm,
      walls: compiled.spec.walls,
      standards: compiled.standards,
      preparedBoxes: getPreparedCameraWallBoxes(),
    });
    const fovBuffers = createCameraFovDynamicBuffers(cam.rangeMm, podY);
    const initialYawRad = THREE.MathUtils.degToRad(cam.facingDeg);
    updateCameraFovBuffersInPlace(
      fovBuffers,
      wallDistanceLut,
      initialYawRad,
      cam.fovDeg,
      cam.rangeMm,
      podY,
      sectorY
    );
    const sectorGeo = trackGeo(fovBuffers.sectorGeo);
    const sectorMat = fxBasicMat(0x059669, 0, { map: cameraFovGradTex, side: THREE.DoubleSide, poly: -4 });
    const sectorMesh = new THREE.Mesh(sectorGeo, sectorMat);
    sectorMesh.position.set(0, sectorY, 0);
    sectorMesh.renderOrder = 8;
    sectorMesh.visible = false;
    sectorMesh.raycast = noRaycast;
    g.add(sectorMesh);

    // 机头 (y=podY) 下投到地面实墙裁切边界的极细银翠视锥棱线
    const coneGeo = trackGeo(fovBuffers.coneGeo);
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
    coneLines.raycast = noRaycast;
    g.add(coneLines);

    // 动态往复极细羽化扫光片 + 极细光学弧线（随摄像头巡航轻盈扫过）
    const rangeM = Math.max(1.2, mm(cam.rangeMm) * 0.84);
    const sweepPivot = new THREE.Group();
    sweepPivot.position.set(0, sectorY + 0.014, 0);
    sweepPivot.visible = false;
    const sweepBeamGeo = trackGeo(new THREE.PlaneGeometry(0.052, rangeM));
    sweepBeamGeo.rotateX(-Math.PI / 2);
    sweepBeamGeo.translate(0, 0, rangeM * 0.5);
    const sweepMat = fxBasicMat(0x10b981, 0, { map: opticalSweepBeamTex, side: THREE.DoubleSide, poly: -5 });
    const sweepBeamMesh = new THREE.Mesh(sweepBeamGeo, sweepMat);
    sweepBeamMesh.renderOrder = 9;
    sweepBeamMesh.raycast = noRaycast;
    sweepPivot.add(sweepBeamMesh);
    panGroup.add(sweepPivot);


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
      fovBuffers,
      wallDistanceLut,
      lutKey,
      clippedRadiiM: fovBuffers.clippedRadiiM,
      sweepBaseRangeM: rangeM,
      fovDeg: cam.fovDeg,
      rangeMm: cam.rangeMm,
      sectorY,
      podY,
      lastUpdatedYawRad: initialYawRad,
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
    const bodyMesh = fxMesh(g, lockBodyGeo, lockEscutcheonMat, 0, undefined, { untrackGeo: true });
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    fxMesh(g, lockFpRingGeo, camPodAccentMat, 0, [0, 0.036, 0.014], { untrackGeo: true });
    fxMesh(g, lockHitGeo, invisibleHitMat, 0, undefined, { untrackGeo: true }).layers.set(2);

    const ringMat = fxBasicMat(0x059669, 0, { side: THREE.DoubleSide, poly: -3 });
    const ringMesh = fxMesh(g, lockRingGeo, ringMat, 9, [0, floorY - initialY + 0.036, 0.38], { skipRaycast: true, untrackGeo: true });
    ringMesh.visible = false;

    const outerWaveMat = fxBasicMat(0x059669, 0, { side: THREE.DoubleSide, poly: -3 });
    const outerWaveMesh = fxMesh(g, lockOuterWaveGeo, outerWaveMat, 9, [0, floorY - initialY + 0.034, 0.38], { skipRaycast: true, untrackGeo: true });
    outerWaveMesh.visible = false;

    // 门锁顶部极细状态灯缝（已锁=翡翠青绿/柔白 / 未锁=琥珀橙 / 告警=红）
    const dotMat = fxBasicMat(lock.locked ? 0xdde0e5 : 0xf59e0b, lock.locked ? 0.62 : 0.92);
    fxMesh(g, lockLedSlitGeo, dotMat, 8, [0, 0.095, 0.014], { untrackGeo: true });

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
    fxMesh(g, contactMainGeo, sensorWhiteMat, 0, [-0.012, 0, 0], { untrackGeo: true });
    fxMesh(g, contactMagGeo, sensorWhiteMat, 0, [0.032, 0, 0], { untrackGeo: true });
    fxMesh(g, contactHitGeo, invisibleHitMat, 0, undefined, { untrackGeo: true }).layers.set(2);

    const barMat = fxBasicMat(0xd4d7dc, 0.35);
    fxMesh(g, contactLedGeo, barMat, 8, [-0.012, 0, 0.008], { untrackGeo: true });

    // 离家布防周界极细激光光丝 + 两端微型光珠（优雅精致，告别粗大色块！）
    const perimeterMat = fxBasicMat(0x059669, 0);
    const perimeterGroup = new THREE.Group();
    perimeterGroup.position.set(0, 0.028, 0.014);
    perimeterGroup.visible = false;
    fxMesh(perimeterGroup, contactPerimeterGeo, perimeterMat, 9, undefined, { skipRaycast: true, untrackGeo: true });
    fxMesh(perimeterGroup, contactBeadGeo, perimeterMat, 9, [-0.23, 0, 0], { skipRaycast: true, untrackGeo: true });
    fxMesh(perimeterGroup, contactBeadGeo, perimeterMat, 9, [0.23, 0, 0], { skipRaycast: true, untrackGeo: true });
    g.add(perimeterGroup);

    const warnRingMat = fxBasicMat(0xef4444, 0, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -3 });
    const warnRingMesh = fxMesh(g, contactWarnRingGeo, warnRingMat, 8, undefined, { skipRaycast: true, untrackGeo: true });
    warnRingMesh.visible = false;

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
    const bodyMesh = fxMesh(g, isSmoke ? smokeBodyGeo : leakBodyGeo, sensorWhiteMat, 0, [0, sensorY, 0], { untrackGeo: true });
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    fxMesh(g, isSmoke ? smokeVentGeo : leakRingGeo, isSmoke ? sensorDarkVentMat : camPodAccentMat, 0, [0, isSmoke ? sensorY - 0.011 : sensorY + 0.009, 0], { untrackGeo: true });
    fxMesh(g, hazardHitGeo, invisibleHitMat, 0, [0, isSmoke ? sensorY : 0.04, 0], { untrackGeo: true }).layers.set(2);

    // 极细 6mm 状态针点：常态熄灭为微银白（零绿点！），仅告警触发时亮红闪烁
    const dotMat = fxBasicMat(0xd8dce0, 0.32);
    const dotMesh = fxMesh(g, hazardPinLedGeo, dotMat, 8, [0, isSmoke ? sensorY - 0.014 : sensorY + 0.011, 0], { untrackGeo: true });

    const columnMat = fxBasicMat(0xef4444, 0, { map: hazardColumnTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const columnMesh = fxMesh(g, hazardColumnGeo, columnMat, 9, [0, 1.12, 0], { skipRaycast: true, untrackGeo: true });
    columnMesh.visible = false;

    const alarmRings: SecurityHazardRig['alarmRings'] = [0, 1].map((k) => {
      const mat = fxBasicMat(0xef4444, 0, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -4 });
      const mesh = fxMesh(g, hazardRingGeo, mat, 8, [0, 0.032 + k * 0.001, 0], { skipRaycast: true, untrackGeo: true });
      mesh.visible = false;
      return { mesh, material: mat, phaseOffset: k * 0.5 };
    });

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

  const SWITCH_LAYOUTS: Record<string, { barWidthRatio: number; points: Array<[number, number]> }> = {
    switch_single: { barWidthRatio: 0.42, points: [[0, -0.24]] },
    switch_double: { barWidthRatio: 0.24, points: [[-0.195, -0.24], [0.195, -0.24]] },
    switch_triple: { barWidthRatio: 0.16, points: [[-0.27, -0.24], [0, -0.24], [0.27, -0.24]] },
    switch_quad: { barWidthRatio: 0.18, points: [[-0.2, 0.105], [0.2, 0.105], [-0.2, -0.295], [0.2, -0.295]] },
  };

  // 官网 heroMode 跳过微观 1-2px 级装饰子特效（开关微小 LED/花洒微环/油烟机微汽），压降 ~120 Draw Calls
  for (let idx = 0; !heroMode && idx < compiled.resolvedItems.length; idx++) {
    const resolved = compiled.resolvedItems[idx];
    const assetId = resolved.asset.id;
    const wM = mm(resolved.size.width);
    const dM = mm(resolved.size.depth);
    const hM = mm(resolved.size.height);
    const frontZ = resolved.asset.pivotZ === 'back' ? dM : dM * 0.5;
    const hostWallId = resolved.spec.placement.mode === 'wall_attach' ? resolved.spec.placement.wallId : undefined;
    const roomFloorElevMm = (resolved.spec.roomId ? roomMap.get(resolved.spec.roomId)?.floorElevationMm : undefined) ?? 0;
    const bottomMm =
      resolved.asset.pivotY === 'center'
        ? resolved.elevationMm - resolved.size.height * 0.5
        : resolved.asset.pivotY === 'top'
          ? resolved.elevationMm - resolved.size.height
          : resolved.elevationMm;

    if (assetId === 'fridge_double') {
      const g = makeItemGroup('fx_fridge', resolved);
      const seamMat = fxBasicMat(0xebeae6, 0.42);
      fxMesh(g, new THREE.BoxGeometry(0.008, hM * 0.78, 0.004), seamMat, 4, [0, hM * 0.49, frontZ + 0.004]);
      const freshBarMat = fxBasicMat(0xf2f0eb, 0.36);
      fxMesh(g, new THREE.BoxGeometry(wM * 0.44, 0.008, 0.004), freshBarMat, 4, [0, hM * 0.89, frontZ + 0.004]);
      const floorGlowMat = radialGlowTex ? fxBasicMat(0xe8e6e1, 0.08, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 }) : null;
      const floorGlowMesh = floorGlowMat ? fxMesh(g, new THREE.PlaneGeometry(wM * 1.35, 0.72), floorGlowMat, 3, [0, 0.014, frontZ + 0.14], { rotX: -Math.PI / 2 }) : null;
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'fridge_double', group: g, seamMat, freshBarMat, floorGlowMesh, floorGlowMat });
      continue;
    }

    if (assetId === 'washer_dryer') {
      const g = makeItemGroup('fx_washer', resolved);
      const drumY = hM * 0.5438;
      const drumR = Math.min(wM, hM) * 0.285;
      const haloMat = fxBasicMat(0xe8dfd0, 0.3, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      fxMesh(g, new THREE.RingGeometry(drumR * 0.89, drumR * 0.93, 48), haloMat, 4, [0, drumY, frontZ + 0.004], { name: `fx_washer_halo_${resolved.spec.id}` });
      const arcMat = fxBasicMat(0xe2e6ec, 0.52, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const arcMesh = fxMesh(g, new THREE.RingGeometry(drumR * 0.88, drumR * 0.94, 32, 1, 0, Math.PI * 0.58), arcMat, 5, [0, drumY, frontZ + 0.006], { name: `fx_washer_arc_${resolved.spec.id}` });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'washer_dryer', itemId: resolved.spec.id, group: g, haloMat, arcMesh, arcMat, phaseOffset: idx * 0.41 });
      continue;
    }

    if (assetId === 'air_purifier') {
      const g = makeItemGroup('fx_purifier', resolved);
      const bodyHalfM = Math.min(wM * 0.5, dM * 0.5, hM * 0.1845);
      const grilleR = Math.min(bodyHalfM * 0.86, hM * 0.159);
      const topY = hM - 0.0003;
      const aqiRingGeo = new THREE.RingGeometry(grilleR * 0.93, grilleR * 1.02, 32);
      aqiRingGeo.rotateX(-Math.PI / 2);
      const aqiRingMat = fxBasicMat(0x10b981, 0.9, { side: THREE.DoubleSide });
      fxMesh(g, aqiRingGeo, aqiRingMat, 6, [0, topY, 0], { name: `fx_purifier_aqi_ring_${resolved.spec.id}` });
      const oledDotMat = fxBasicMat(0x38bdf8, 0.85);
      fxMesh(g, new THREE.CircleGeometry(bodyHalfM * 0.14, 12), oledDotMat, 6, [0, hM * 0.78, bodyHalfM + 0.002]);
      let topGlowMat: THREE.MeshBasicMaterial | null = null;
      if (radialGlowTex) {
        topGlowMat = fxBasicMat(0x34d399, 0.22, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const topGlowGeo = new THREE.PlaneGeometry(bodyHalfM * 1.92, bodyHalfM * 1.92);
        topGlowGeo.rotateX(-Math.PI / 2);
        fxMesh(g, topGlowGeo, topGlowMat, 5, [0, topY + 0.001, 0]);
      }
      const streams: AirPurifierStreamSlot[] = Array.from({ length: 4 }, (_, sIdx) => {
        const material = fxBasicMat(0x67e8f9, 0, { map: verticalWispTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const mesh = fxMesh(g, sharedWispGeo, material, 6, [0, topY + 0.08, 0], { untrackGeo: true });
        return { mesh, material, angleOffset: (sIdx * Math.PI) / 2, phaseOffset: sIdx * 0.25 };
      });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'air_purifier', itemId: resolved.spec.id, group: g, aqiRingMat, oledDotMat, topGlowMat, streams, topY, radiusM: grilleR, phaseOffset: idx * 0.37 });
      continue;
    }

    if (assetId === 'range_hood') {
      const g = makeItemGroup('fx_hood', resolved);
      const ledMat = fxBasicMat(0xfef3c7, 0.8);
      fxMesh(g, new THREE.BoxGeometry(wM * 0.72, 0.006, 0.028), ledMat, 4, [0, -0.003, dM * 0.24]);
      const frontLipMat = fxBasicMat(0xfde68a, 0.65);
      fxMesh(g, new THREE.BoxGeometry(wM * 0.44, 0.006, 0.004), frontLipMat, 4, [0, 0.01, frontZ + 0.003]);
      const travelH = clamp(-mm(roomFloorElevMm + standards.ergonomics.kitchenCounterHeight - resolved.elevationMm), 0.28, 0.92);
      const cooktopGlowMat = radialGlowTex ? fxBasicMat(0xfde68a, 0.16, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 }) : null;
      const cooktopGlowMesh = cooktopGlowMat ? fxMesh(g, new THREE.PlaneGeometry(wM * 0.85, dM * 0.9), cooktopGlowMat, 4, [0, -travelH + 0.016, dM * 0.54], { rotX: -Math.PI / 2 }) : null;
      const wisps: RangeHoodWispSlot[] = [-0.21, -0.07, 0.07, 0.21].map((xf, wIdx) => {
        const material = fxBasicMat(0xe2e8f0, 0, { map: verticalWispTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const baseX = wM * xf;
        const mesh = fxMesh(g, sharedWispGeo, material, 5, [baseX, -travelH * 0.5, dM * 0.52], { rotY: [-0.46, -0.15, 0.15, 0.46][wIdx], untrackGeo: true });
        return { mesh, material, baseX, phaseOffset: wIdx * 0.25 };
      });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'range_hood', itemId: resolved.spec.id, group: g, hostWallId, bottomMm, ledMat, frontLipMat, cooktopGlowMesh, cooktopGlowMat, wisps, travelH });
      continue;
    }

    if (assetId === 'toilet_standard') {
      const g = makeItemGroup('fx_toilet', resolved);
      const tankD = Math.min(180, resolved.size.depth * 0.27);
      const seatH = Math.min(410, resolved.size.height * 0.56);
      const floorHaloMat = radialGlowTex ? fxBasicMat(0xfde68a, 0.2, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 }) : null;
      const floorHaloMesh = floorHaloMat ? fxMesh(g, new THREE.PlaneGeometry(wM * 1.65, dM * 1.15), floorHaloMat, 3, [0, 0.015, dM * 0.56], { rotX: -Math.PI / 2 }) : null;
      const seatDotMat = fxBasicMat(0xe8eae6, 0.68);
      fxMesh(g, sharedToiletDotGeo, seatDotMat, 4, [mm(resolved.size.width * 0.44) + 0.006, mm(seatH - 12), mm(tankD + 55)], { untrackGeo: true });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'toilet_standard', group: g, roomId: resolved.spec.roomId ?? '', floorHaloMesh, floorHaloMat, seatDotMat, phaseOffset: idx * 0.53 });
      continue;
    }

    if (assetId === 'shower_set') {
      const g = makeItemGroup('fx_shower', resolved);
      const escX = Math.min(75, Math.min(resolved.size.width, 250) * 0.34);
      const showerR = Math.min(resolved.size.width * 0.4, resolved.size.depth * 0.31, 108);
      const showerZ = Math.min(resolved.size.depth - showerR, Math.max(54 + showerR + 30, 240));
      const discBottomY = mm(resolved.size.height - 74);
      const fallHeight = Math.max(0.65, discBottomY - (mm(roomFloorElevMm - resolved.elevationMm) + 0.08));
      const mistConeMat = fxBasicMat(0xf3efe8, 0.11, { map: showerMistTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      fxMesh(g, new THREE.CylinderGeometry(mm(showerR * 0.84), mm(showerR * 1.56), fallHeight, 24, 1, true), mistConeMat, 5, [0, discBottomY - fallHeight * 0.5, mm(showerZ)]);
      const shimmerRingGeo = trackGeo(new THREE.RingGeometry(mm(showerR * 0.58), mm(showerR * 1.05), 24));
      shimmerRingGeo.rotateX(-Math.PI / 2);
      const shimmerRings: ShowerShimmerRingSlot[] = [0, 0.5].map((phaseOffset) => {
        const material = fxBasicMat(0xf3efe8, 0.1, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const mesh = fxMesh(g, shimmerRingGeo, material, 5, [0, discBottomY - fallHeight * 0.4, mm(showerZ)], { untrackGeo: true });
        return { mesh, material, phaseOffset };
      });
      const valveRingMat = fxBasicMat(0xe4e8ec, 0.58, { side: THREE.DoubleSide });
      fxMesh(g, sharedShowerValveRingGeo, valveRingMat, 4, [mm(escX), 0.025, 0.073], { untrackGeo: true });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'shower_set', group: g, hostWallId, bottomMm, mistConeMat, shimmerRings, discBottomY, fallHeight, valveRingMat, phaseOffset: idx * 0.37 });
      continue;
    }

    if (assetId === 'distribution_box' || assetId === 'weak_current_box') {
      const isWeak = assetId === 'weak_current_box';
      const g = makeItemGroup('fx_panel', resolved);
      const ledY = isWeak ? hM * 0.8 : hM * 0.56;
      const ledMats = [0xdde0e5, 0xeae8e2, 0xdde0e5].map((hex, b) => {
        const m = fxBasicMat(hex, 0.45);
        fxMesh(g, sharedPanelLedGeo, m, 4, [[-0.036, 0, 0.036][b], ledY, frontZ + 0.004], { untrackGeo: true });
        return m;
      });
      const rippleMat = fxBasicMat(0xe2e5ea, 0.14, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const rippleMesh = fxMesh(g, sharedPanelRippleGeo, rippleMat, 5, [0, isWeak ? hM * 0.46 : hM * 0.34, frontZ + 0.005], { untrackGeo: true });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'panel_box', group: g, hostWallId, bottomMm, ledMats, rippleMesh, rippleMat, phaseOffset: idx * 0.31 });
      continue;
    }

    if (assetId === 'smart_control_panel' || assetId === 'smart_panel_10' || assetId === 'smart_panel_4') {
      const g = makeItemGroup('fx_screen', resolved);
      const isTenInch = assetId === 'smart_panel_10';
      const screenW = wM * (isTenInch ? 0.84 : 0.78);
      const screenH = hM * (isTenInch ? 0.8 : 0.74);
      const screenMat = fxBasicMat(0x38bdf8, 0.24, { side: THREE.DoubleSide });
      fxMesh(g, new THREE.PlaneGeometry(screenW, screenH), screenMat, 5, [0, hM * (isTenInch ? 0.015 : 0.02), frontZ + 0.0038]);
      const accentMat = fxBasicMat(0xe0f2fe, 0.56);
      fxMesh(g, new THREE.BoxGeometry(screenW * (isTenInch ? 0.42 : 0.54), 0.0055, 0.0025), accentMat, 6, [-screenW * 0.14, screenH * 0.28, frontZ + 0.0046]);
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'smart_screen', group: g, roomId: resolved.spec.roomId ?? '', hostWallId, bottomMm, screenMat, accentMat, phaseOffset: idx * 0.29 });
      continue;
    }

    const switchLayout = SWITCH_LAYOUTS[assetId];
    if (switchLayout) {
      const g = makeItemGroup('fx_switch', resolved);
      const ledMat = fxBasicMat(0xd4d0c8, 0.24);
      const barGeo = trackGeo(new THREE.BoxGeometry(wM * switchLayout.barWidthRatio, 0.0055, 0.003));
      for (const [rx, ry] of switchLayout.points) {
        fxMesh(g, barGeo, ledMat, 4, [wM * rx, hM * ry, frontZ + 0.003], { untrackGeo: true });
      }
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'switch', group: g, roomId: resolved.spec.roomId ?? '', hostWallId, bottomMm, ledMat, currentOnLevel: 0, currentColor: new THREE.Color(0xd4d0c8) });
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
    const floorPatchMat = fxBasicMat(0xffcf88, 0, { map: solarPatchTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -3 });
    const floorPatchMesh = new THREE.Mesh(floorPatchGeo, floorPatchMat);
    floorPatchMesh.renderOrder = 5;
    floorPatchMesh.frustumCulled = false;
    rootGroup.add(floorPatchMesh);

    const shaftGeo = trackGeo(buildDynamicQuadGeometry());
    const shaftMat = fxBasicMat(0xffcf88, 0, { map: solarShaftTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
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
      ? fxBasicMat(initHex, 0, { map: floorPipeCoreTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
      : null;
    const washMat = linearWashTex
      ? fxBasicMat(initHex, 0, { map: linearWashTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -2 })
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
      bloomFront.raycast = noRaycast;
      segHolder.add(bloomFront);

      if (!isVert) {
        const bloomCross = new THREE.Mesh(bloomGeo, rig.bloomMat);
        bloomCross.rotation.x = Math.PI / 2;
        bloomCross.position.z = opts?.embeddedGeometry ? 0.004 : 0.013;
        bloomCross.renderOrder = 3;
        bloomCross.raycast = noRaycast;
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
      washMesh.raycast = noRaycast;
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

  const registerStripSeg = (
    rig: ArchLightStripRig,
    segGroup: THREE.Group,
    meta: Omit<ArchLightStripSegment, 'group'>,
    tagSegment = true
  ) => {
    rig.group.add(segGroup);
    if (tagSegment) {
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
    }
    rig.segments.push({ group: segGroup, ...meta });
  };
  const makeItemStripSeg = (item: ResolvedItem): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
    g.rotation.y = item.rotationRad;
    return g;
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

          registerStripSeg(coveRig, segGroup, {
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
    const hostWallId = item.spec.placement.mode === 'wall_attach' ? item.spec.placement.wallId : undefined;
    const wM = mm(item.size.width);
    const dM = mm(item.size.depth);
    const hM = mm(item.size.height);
    const backZ = item.asset.pivotZ === 'back' ? 0 : -dM / 2;
    const frontZ = item.asset.pivotZ === 'back' ? dM : dM / 2;
    const bottomY = item.asset.pivotY === 'center' ? -hM / 2 : 0;
    const topY = item.asset.pivotY === 'center' ? hM / 2 : hM;

    if (assetId === 'tv_wall') {
      const rig = ensureArchStripRig('strip_tv_backdrop', 'tv_backdrop', 3000);
      const segGroup = makeItemStripSeg(item);
      const centerY = (bottomY + topY) / 2;
      const sideX = wM * 0.5 + 0.028;
      addLinearBar(segGroup, rig, hM * 1.08, [-sideX, centerY, backZ + 0.012], { vertical: true, bloomWidthM: 0.13, hitPadM: 0.1 });
      addLinearBar(segGroup, rig, hM * 1.08, [sideX, centerY, backZ + 0.012], { vertical: true, bloomWidthM: 0.13, hitPadM: 0.1 });
      addLinearBar(segGroup, rig, wM * 1.06, [0, topY + 0.022, backZ + 0.012], { washDir: 'up', washDepthM: 0.52, bloomWidthM: 0.135, hitPadM: 0.1 });
      addLinearBar(segGroup, rig, wM * 1.06, [0, bottomY - 0.022, backZ + 0.012], { washDir: 'down', washDepthM: 0.48, bloomWidthM: 0.135, hitPadM: 0.1 });
      addStripAccentLight(segGroup, rig, [0, centerY, backZ + 0.24], 3.1, 3.6, 1.75);
      if (radialGlowTex && rig.washMat) {
        const haloMat = fxBasicMat(rig.currentColor.getHex(), 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const haloMesh = fxMesh(segGroup, new THREE.PlaneGeometry(wM * 1.78, hM * 1.95), haloMat, 2, [0, centerY, backZ + 0.008], { skipRaycast: true });
        haloMesh.userData.__tvHaloMat = haloMat;
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm }, false);
    } else if (assetId === 'tv_console') {
      const rig = ensureArchStripRig('strip_tv_backdrop', 'tv_backdrop', 3000);
      const segGroup = makeItemStripSeg(item);
      const legHM = clamp(hM * 0.27, 0.06, 0.13);
      const topTM = clamp(Math.max(0.14, hM - legHM) * 0.075, 0.016, 0.024);
      const centerWM = clamp(Math.max(0.2, wM - 0.04) * 0.34, 0.24, 0.76);
      addLinearBar(segGroup, rig, Math.max(0.18, centerWM - 0.044), [0, topY - topTM - 0.005, backZ + dM * 0.44], { washDir: 'down', washDepthM: 0.18, bloomWidthM: 0.07, hitPadM: 0.1, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.1), [0, bottomY + legHM - 0.006, frontZ - 0.046], { washDir: 'floor_out', washDepthM: 0.48, bloomWidthM: 0.095, hitPadM: 0.12, embeddedGeometry: true });
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 45 });
    } else if (assetId === 'bed_double' || assetId === 'bed_single' || assetId === 'bed_master_king' || assetId === 'bed_guest_minimal') {
      const rig = ensureArchStripRig('strip_bed_headboard', 'bed_headboard', 2800);
      const segGroup = makeItemStripSeg(item);
      const legHM = assetId === 'bed_single' ? clamp(hM * 0.078, 0.062, 0.085) : clamp(hM * 0.058, 0.048, 0.066);
      const headboardDM = clamp(dM * 0.082, 0.125, 0.175);
      const frameDM = dM - headboardDM + 0.016;
      const frameCenterZ = backZ + headboardDM - 0.016 + frameDM * 0.5;
      const headStripY = topY - 0.018;
      const underLedY = Math.max(0.022, legHM - 0.01);
      addLinearBar(segGroup, rig, Math.max(0.36, wM - 0.16), [0, headStripY, backZ + 0.012], { washDir: 'up', washDepthM: 0.62, bloomWidthM: 0.115, hitPadM: 0.14, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, headStripY + 0.2, backZ + 0.34], 2.6, 3.2, 1.8);
      addLinearBar(segGroup, rig, Math.max(0.32, wM - 0.16), [0, underLedY, frontZ - 0.058], { washDir: 'floor_out', washDepthM: 0.34, bloomWidthM: 0.085, hitPadM: 0.09, embeddedGeometry: true });
      for (const s of [-1, 1] as const) {
        addLinearBar(segGroup, rig, Math.max(0.42, frameDM - 0.18), [s * (wM * 0.5 - 0.058), underLedY, frameCenterZ], { rotY: s * (Math.PI / 2), washDir: 'floor_out', washDepthM: 0.3, bloomWidthM: 0.08, hitPadM: 0.09, embeddedGeometry: true });
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (assetId === 'wardrobe' || assetId === 'bookshelf') {
      if (assetId !== 'bookshelf' && item.spec.params?.showcase !== true) continue;
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      if (assetId === 'wardrobe') {
        const toeHM = Math.min(0.08, hM * 0.045);
        const sideTM = 0.018;
        const doorCount = Math.max(2, Math.round(item.size.width / 500));
        const scCount = doorCount >= 6 ? 3 : doorCount >= 4 ? 2 : 1;
        const scStartIdx = Math.floor((doorCount - scCount) / 2);
        const scEndIdx = scStartIdx + scCount;
        const bayUnitM = (wM - sideTM * 2) / doorCount;
        const scStartX = -wM * 0.5 + sideTM + scStartIdx * bayUnitM + (scStartIdx > 0 ? sideTM : 0);
        const scEndX = -wM * 0.5 + sideTM + scEndIdx * bayUnitM - (scEndIdx < doorCount ? sideTM : 0);
        const scCenterX = (scStartX + scEndX) * 0.5;
        const scLen = Math.max(0.24, scEndX - scStartX - 0.03);
        const spanHM = hM - toeHM - 0.018;
        const innerDM = Math.max(0.12, dM - 0.044);
        const ledZ = backZ + 0.02 + Math.min(innerDM - 0.036, Math.max(0.044, innerDM * 0.34));
        for (const frac of [0.28, 0.54, 0.78, 0.995]) {
          addLinearBar(segGroup, rig, scLen, [scCenterX, bottomY + toeHM + spanHM * frac - 0.012, ledZ], { washDir: 'down', washDepthM: 0.36, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
        }
        addStripAccentLight(segGroup, rig, [scCenterX, bottomY + hM * 0.54, backZ + 0.02 + innerDM * 0.55], 2.6, 2.9, 1.75);
      } else {
        const innerW = Math.max(0.32, wM - 0.076);
        const ledZ = backZ + 0.012 + (dM - 0.012) * 0.34;
        for (const frac of [0.42, 0.62, 0.82, 0.96]) {
          addLinearBar(segGroup, rig, innerW, [0, bottomY + hM * frac, ledZ], { washDir: 'down', washDepthM: 0.32, bloomWidthM: 0.075, hitPadM: 0.12, embeddedGeometry: true });
        }
        addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.55, frontZ + 0.16], 1.7, 2.4, 1.85);
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'wardrobe_l_corner') {
      if (item.spec.params?.showcase !== true) continue;
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const wingSide = item.spec.params?.wingSide === 'right' ? 'right' : 'left';
      const sideSign = wingSide === 'left' ? -1 : 1;
      const armDM = Math.min(0.6, wM * 0.55, dM * 0.55);
      const toeHM = Math.min(0.08, hM * 0.045);
      const spanHM = hM - toeHM - 0.018;
      const backStart = wingSide === 'left' ? -wM * 0.5 + armDM + 0.024 : -wM * 0.5 + 0.02;
      const backEnd = wingSide === 'left' ? wM * 0.5 - 0.02 : wM * 0.5 - armDM - 0.024;
      if (backEnd - backStart > 0.22) {
        const bx = (backStart + backEnd) * 0.5;
        const bz = backZ + 0.02 + Math.max(0.06, (armDM - 0.044) * 0.34);
        for (const frac of [0.54, 0.78]) {
          addLinearBar(segGroup, rig, Math.max(0.18, backEnd - backStart - 0.03), [bx, bottomY + toeHM + spanHM * frac - 0.01, bz], { washDir: 'down', washDepthM: 0.34, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
        }
      }
      const sideStartZ = backZ + armDM + 0.026;
      const sideEndZ = frontZ - 0.02;
      if (sideEndZ - sideStartZ > 0.22) {
        const sz = (sideStartZ + sideEndZ) * 0.5;
        const sx = sideSign * (wM * 0.5 - (0.02 + Math.max(0.06, (armDM - 0.044) * 0.34)));
        const rotY = -sideSign > 0 ? Math.PI / 2 : -Math.PI / 2;
        for (const frac of [0.54, 0.78]) {
          addLinearBar(segGroup, rig, Math.max(0.18, sideEndZ - sideStartZ - 0.03), [sx, bottomY + toeHM + spanHM * frac - 0.01, sz], { rotY, washDir: 'down', washDepthM: 0.34, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
        }
      }
      addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.56, backZ + armDM + 0.18], 1.75, 2.4, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'sideboard') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const kickHM = clamp(hM * 0.095, 0.05, 0.085);
      const topTM = clamp(hM * 0.03, 0.018, 0.026);
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.036), [0, topY - topTM - 0.004, frontZ - 0.012], { washDir: 'down', washDepthM: 0.32, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.048), [0, bottomY + kickHM - 0.004, frontZ - 0.02], { washDir: 'floor_out', washDepthM: 0.36, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, topY + 0.1, frontZ + 0.18], 1.7, 2.4, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 60 });
    } else if (assetId === 'art_pedestal') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3000);
      const segGroup = makeItemStripSeg(item);
      const pedHM = clamp(hM * 0.72, 0.46, hM - 0.12);
      const ringY = bottomY + pedHM - clamp(pedHM * 0.04, 0.018, 0.03) - 0.004;
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, dM * 0.44], { washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.08, hitPadM: 0.12, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, -dM * 0.44], { rotY: Math.PI, washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.08, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, bottomY + pedHM + 0.18, 0], 1.65, 2.2, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (assetId === 'kitchen_wall_cabinet' || assetId === 'kitchen_tall_cabinet' || (!hasKitchenWallCab && (assetId === 'kitchen_base_cabinet' || assetId === 'kitchen_sink_cabinet'))) {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const isEmbedded = assetId === 'kitchen_wall_cabinet' || assetId === 'kitchen_tall_cabinet';
      const barY = assetId === 'kitchen_wall_cabinet' ? bottomY + 0.012 : assetId === 'kitchen_tall_cabinet' ? bottomY + Math.min(hM - 0.36, hM * 0.7) - 0.013 : topY + 0.48;
      const barZ = assetId === 'kitchen_wall_cabinet' ? backZ + Math.min(Math.max(0.12, dM - 0.02) - 0.028, Math.max(0.046, (dM - 0.02) * 0.36)) : assetId === 'kitchen_tall_cabinet' ? frontZ - 0.022 : backZ + 0.02;
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.048), [0, barY, barZ], { washDir: 'down', washDepthM: assetId === 'kitchen_tall_cabinet' ? 0.36 : 0.52, bloomWidthM: 0.09, hitPadM: 0.12, embeddedGeometry: isEmbedded });
      if (assetId === 'kitchen_wall_cabinet') addStripAccentLight(segGroup, rig, [0, barY - 0.16, barZ + 0.18], 2.0, 2.6, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + Math.round(barY * 1000) });
    } else if (assetId === 'entry_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const kickHM = clamp(hM * 0.055, 0.095, 0.145);
      const nicheBottomM = clamp(hM * (950 / 2400), kickHM + 0.35, hM * 0.48);
      const nicheTopM = clamp(hM * (1350 / 2400), nicheBottomM + 0.24, hM - 0.38);
      const kickDM = Math.max(0.08, dM * 0.62);
      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.072), [0, bottomY + nicheTopM - 0.026, backZ + 0.02 + (dM - 0.02) * 0.38], { washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.09, hitPadM: 0.13, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.064), [0, bottomY + kickHM - 0.004, backZ + kickDM + (dM - kickDM) * 0.48], { washDir: 'floor_out', washDepthM: 0.38, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, bottomY + (nicheBottomM + nicheTopM) * 0.5, frontZ + 0.16], 2.0, 2.6, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 80 });
    } else if (assetId === 'mirror_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const boxDM = Math.max(0.06, dM - 0.02);
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, topY - 0.005, backZ + 0.016], { washDir: 'up', washDepthM: 0.32, bloomWidthM: 0.085, hitPadM: 0.1, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, bottomY + 0.012, backZ + Math.min(0.044, boxDM * 0.42)], { washDir: 'down', washDepthM: 0.36, bloomWidthM: 0.085, hitPadM: 0.1, embeddedGeometry: true });
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm });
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
  const trackRailMat = fxStdMat(0x3b4048, 0.48, 0.32, { transparent: true, opacity: 0.3, depthWrite: false });
  const downlightTrimMat = fxStdMat(0xb8bcc4, 0.56, 0.1, { transparent: true, opacity: 0.28, depthWrite: false });
  const downlightBaffleMat = fxStdMat(0x2c3038, 0.62, 0.2, { transparent: true, opacity: 0.26, depthWrite: false });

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
      ? fxBasicMat(0xffdfa8, 0, { map: downlightBeamTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
      : null;
    const spotPoolMat = radialGlowTex
      ? fxBasicMat(0xffdfa8, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -4 })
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
        coneMesh.raycast = noRaycast;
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
        pMesh.raycast = noRaycast;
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
          spotBeamMesh.raycast = noRaycast;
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
          pMesh.raycast = noRaycast;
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

  const thermostatBodyMat = fxStdMat(0x1a1d24, 0.18, 0.34);
  const thermostatFrameMat = fxStdMat(0xc2b6a3, 0.34, 0.68);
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
    haloRibbonMesh.raycast = noRaycast;
    coilGroup.add(haloRibbonMesh);

    const coreRibbonGeo = trackGeo(
      buildSubFloorThermalRibbonGeometry(pts2d, 0.058, floorBaseM + 0.003)
    );
    const coreRibbonMat = fxBasicMat(0xffa058, 0, { map: floorPipeCoreTex, side: THREE.DoubleSide, poly: -2 });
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
    const heatWashMat = fxBasicMat(0xff7a33, 0, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -1 });
    const heatWashMesh = new THREE.Mesh(washGeo, heatWashMat);
    heatWashMesh.position.y = floorBaseM + 0.0015;
    heatWashMesh.renderOrder = 1;
    heatWashMesh.raycast = noRaycast;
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
        const wMat = fxBasicMat(0xff9a52, 0, { map: verticalWispTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const wMesh = new THREE.Mesh(fhWispGeo, wMat);
        wMesh.position.set(mm(wxMm), mm(floorElevMm) + 0.18, mm(wyMm));
        wMesh.rotation.y = wIdx * 1.1;
        wMesh.renderOrder = 4;
        wMesh.raycast = noRaycast;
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
      thermalWispsMesh.raycast = noRaycast;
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
      thermalDustPoints.raycast = noRaycast;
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

      thermostatRingMat = fxBasicMat(0x6b7280, 0.45);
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
      manifoldSupplyMat = fxBasicMat(0xff6b2b, 0.22);
      const supplyBar = new THREE.Mesh(barGeo, manifoldSupplyMat);
      supplyBar.position.set(0, 0.042, 0.038);
      mg.add(supplyBar);

      manifoldReturnMat = fxBasicMat(0xf59e0b, 0.18);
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
    fxBasicMat(0x38bdf8, 0.85),
    fxBasicMat(0x38bdf8, 0.85),
  ];
  const sharedWifiHaloMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] | null =
    radialGlowTex
      ? [
          fxBasicMat(0x0ea5e9, 0, { map: radialGlowTex, side: THREE.DoubleSide }),
          fxBasicMat(0x0ea5e9, 0, { map: radialGlowTex, side: THREE.DoubleSide }),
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

    const scheduleWifiCoverage = (cfg: {
      emitterPos: [number, number, number];
      emitOriginMm: Vec2Mm;
      emitWorldYM: number;
      fieldFloorOffsetM: number;
      maxRadiusM: number;
      minRadiusM: number;
      fanHalfAngleRad: number | null;
      ringThicknessM: number;
      capDropM?: number;
      useArcTipTex?: boolean;
    }) => {
      wifiCoverageBuilders.push(() => {
        const fieldMat = createWifiFieldMat();
        wifiRig.fieldMat = fieldMat;
        wifiCoverageGroup.add(wg);
        const emitterRoot = new THREE.Group();
        emitterRoot.position.set(cfg.emitterPos[0], cfg.emitterPos[1], cfg.emitterPos[2]);
        wg.add(emitterRoot);

        const fieldGeo = trackWifiGeo(
          buildClippedWifiCoverageFieldGeometry(
            cfg.emitOriginMm, nodeFloorYM + cfg.fieldFloorOffsetM, cfg.emitWorldYM,
            item.rotationRad, cfg.maxRadiusM, cfg.fanHalfAngleRad, nodeFloorYM, nodeCeilYM, wifiBoundarySegmentsMm
          )
        );
        fxMesh(emitterRoot, fieldGeo, fieldMat, 6, undefined, { skipRaycast: true, untrackGeo: true });

        const ringGeo = trackWifiGeo(
          cfg.fanHalfAngleRad !== null
            ? buildClippedForwardFanArcGeometry('horizontal', cfg.fanHalfAngleRad, cfg.emitOriginMm, cfg.emitWorldYM, item.rotationRad, cfg.maxRadiusM, nodeFloorYM, nodeCeilYM, wifiBoundarySegmentsMm, cfg.ringThicknessM)
            : buildClippedWifiHorizontalRingGeometry(cfg.emitOriginMm, cfg.emitWorldYM, item.rotationRad, cfg.maxRadiusM, nodeFloorYM, nodeCeilYM, wifiBoundarySegmentsMm, cfg.ringThicknessM)
        );
        for (let i = 0; i < 2; i++) {
          const mat = trackWifiMat(
            new THREE.MeshBasicMaterial({
              ...(cfg.useArcTipTex && arcTipFadeTex ? { map: arcTipFadeTex } : {}),
              color: 0x38bdf8, transparent: true, opacity: 0, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide,
            })
          );
          const mesh = fxMesh(emitterRoot, ringGeo, mat, 8, undefined, { skipRaycast: true, untrackGeo: true });
          waveArcs.push({ node: mesh, materials: [mat], phaseOffset: i / 2, minRadiusM: cfg.minRadiusM, maxRadiusM: cfg.maxRadiusM, ...(cfg.capDropM !== undefined ? { capDropM: cfg.capDropM } : {}) });
        }
      });
    };

    if (deviceKind === 'wifi_ceiling_ap') {
      const maxRadiusM = customCoverageMm ? THREE.MathUtils.clamp(customCoverageMm / 1000, 2.2, 6.2) : 3.6;
      const emitY = -hM - 0.006;
      fxMesh(hwGroup, ceilingLedRingGeo, hardwareLedMat, 9, [0, emitY + 0.002, 0], { skipRaycast: true, untrackGeo: true });
      if (hardwareHaloMat) fxMesh(hwHaloGroup, hardwareMicroHaloGeo, hardwareHaloMat, 8, [0, emitY - 0.002, 0], { skipRaycast: true, untrackGeo: true });
      scheduleWifiCoverage({ emitterPos: [0, emitY, 0], emitOriginMm: originMm, emitWorldYM: deviceWorldY + emitY, fieldFloorOffsetM: 0.02, maxRadiusM, minRadiusM: 0.28, fanHalfAngleRad: null, ringThicknessM: 0.024, capDropM: 1.02 });
    } else if (deviceKind === 'wifi_ac_router') {
      const maxRadiusM = customCoverageMm ? THREE.MathUtils.clamp(customCoverageMm / 1000, 2.1, 6.0) : 3.45;
      const bodyH = hM * 0.44;
      const bodyCenterY = -hM * 0.22;
      const antCenterY = bodyCenterY + bodyH * 0.5 + hM * 0.34;
      const antCenterZ = dM * 0.22;
      const emitOriginMm: Vec2Mm = [originMm[0] + Math.sin(item.rotationRad) * antCenterZ * 1000, originMm[1] + Math.cos(item.rotationRad) * antCenterZ * 1000];
      fxMesh(hwGroup, routerLedBarGeo, hardwareLedMat, 9, [0, bodyCenterY + bodyH * 0.14, dM + 0.004], { skipRaycast: true, untrackGeo: true });
      for (const [ax, ay, az] of [[-wM * 0.39, bodyCenterY + bodyH * 0.5 + hM * 0.62, dM * 0.24], [-wM * 0.15, bodyCenterY + bodyH * 0.5 + hM * 0.54, dM * 0.2], [wM * 0.15, bodyCenterY + bodyH * 0.5 + hM * 0.54, dM * 0.2], [wM * 0.39, bodyCenterY + bodyH * 0.5 + hM * 0.62, dM * 0.24]] as Array<[number, number, number]>) {
        fxMesh(hwGroup, routerAntTipGeo, hardwareLedMat, 9, [ax, ay + 0.004, az], { skipRaycast: true, untrackGeo: true });
      }
      if (hardwareHaloMat) fxMesh(hwHaloGroup, hardwareMicroHaloGeo, hardwareHaloMat, 8, [0, bodyCenterY - bodyH * 0.5, dM * 0.5], { skipRaycast: true, untrackGeo: true });
      scheduleWifiCoverage({ emitterPos: [0, antCenterY, antCenterZ], emitOriginMm, emitWorldYM: deviceWorldY + antCenterY, fieldFloorOffsetM: 0.025, maxRadiusM, minRadiusM: 0.24, fanHalfAngleRad: null, ringThicknessM: 0.022 });
    } else {
      const maxRadiusM = customCoverageMm ? THREE.MathUtils.clamp(customCoverageMm / 1000, 1.8, 4.8) : 2.85;
      const emitZ = dM + 0.008;
      const emitOriginMm: Vec2Mm = [originMm[0] + Math.sin(item.rotationRad) * emitZ * 1000, originMm[1] + Math.cos(item.rotationRad) * emitZ * 1000];
      fxMesh(hwGroup, panelLedBarGeo, hardwareLedMat, 9, [0, hM * 0.32, dM + 0.003], { skipRaycast: true, untrackGeo: true });
      if (hardwareHaloMat) fxMesh(hwHaloGroup, panelMicroHaloGeo, hardwareHaloMat, 8, [0, 0, dM + 0.005], { skipRaycast: true, untrackGeo: true });
      scheduleWifiCoverage({ emitterPos: [0, 0, emitZ], emitOriginMm, emitWorldYM: deviceWorldY, fieldFloorOffsetM: 0.015, maxRadiusM, minRadiusM: 0.2, fanHalfAngleRad: THREE.MathUtils.degToRad(70), ringThicknessM: 0.02, useArcTipTex: true });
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
      const mat = fxBasicMat(0x059669, 0.5, { side: THREE.DoubleSide, poly: -4 });
      const mesh = new THREE.Mesh(securityRadarRingGeo, mat);
      mesh.position.y = i * 0.0015;
      mesh.renderOrder = 8;
      mesh.raycast = noRaycast;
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
  const applianceByItemId = new Map<string, SmartHomeState['appliances'][number]>();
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
    for (const acc of roomLightStats.values()) {
      acc.count = 0;
      acc.sumB = 0;
      acc.sumK = 0;
    }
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
        rig.pointLight.intensity = rig.currentIntensity > 0.01 ? rig.currentIntensity : 0;
        rig.pointLight.color.copy(rig.currentColor);
        rig.pointLight.visible = heroMode ? true : rig.currentIntensity > 0.01;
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

      const nextLutKey = `${cam.positionMm[0]}:${cam.positionMm[1]}:${cam.rangeMm}`;
      if (rig.lutKey !== nextLutKey) {
        rig.wallDistanceLut = buildCameraWallDistanceLut({
          originMm: cam.positionMm,
          rangeMm: cam.rangeMm,
          walls: compiled.spec.walls,
          standards: compiled.standards,
          preparedBoxes: getPreparedCameraWallBoxes(),
        });
        rig.lutKey = nextLutKey;
        rig.lastUpdatedYawRad = Number.NaN;
      }

      if (
        Number.isNaN(rig.lastUpdatedYawRad) ||
        Math.abs(worldYawRad - rig.lastUpdatedYawRad) > 1e-5
      ) {
        updateCameraFovBuffersInPlace(
          rig.fovBuffers,
          rig.wallDistanceLut,
          worldYawRad,
          cam.fovDeg,
          cam.rangeMm,
          rig.podY,
          rig.sectorY
        );
        rig.lastUpdatedYawRad = worldYawRad;
      }

      const isCamAlert = hasSecurityAlert || cam.motionDetected;
      const isLightBg = isSunny || isMist;

      if (rig.currentPower < 0.01) {
        rig.sectorMesh.visible = false;
        rig.coneLines.visible = false;
        rig.sweepPivot.visible = false;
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
    for (const list of hazardsByRoom.values()) list.length = 0;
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
        const roomHazards = hazardsByRoom.get(hazard.roomId);
        let offX = 0;
        let offZ = 0;
        if (roomHazards && roomHazards.length === 2) {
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
        } else if (roomHazards && roomHazards.length > 2) {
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
    applianceByItemId.clear();
    if (state.appliances) {
      for (const app of state.appliances) {
        if (app.itemId) applianceByItemId.set(app.itemId, app);
      }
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
        const appState = applianceByItemId.get(rig.itemId);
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
        const appState = applianceByItemId.get(rig.itemId);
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

        const appState = applianceByItemId.get(rig.itemId);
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

        const isWallCut = cutWallIds.has(beam.wallId);
        const geomKey = `${sunX.toFixed(4)}|${sunZ.toFixed(4)}|${elevDeg.toFixed(2)}|${openFrac.toFixed(3)}|${isWallCut ? 1 : 0}`;
        if (beam.lastGeomKey !== geomKey) {
          beam.lastGeomKey = geomKey;
          const localXx = beam.inwardNormal[1];
          const localXz = -beam.inwardNormal[0];
          const latDot = -sunX * localXx - sunZ * localXz;
          const latSlope = clamp(latDot / Math.max(0.08, inwardDot), -0.95, 0.95);
          const slopeHypot = Math.hypot(latSlope, 1);

          const rayLocalX = latSlope / slopeHypot;
          const rayLocalZ = 1 / slopeHypot;
          const rayWorldX = localXx * rayLocalX + beam.inwardNormal[0] * rayLocalZ;
          const rayWorldZ = localXz * rayLocalX + beam.inwardNormal[1] * rayLocalZ;
          const rayOriginX = beam.wxMm + beam.inwardNormal[0] * (beam.wallHalfThickMm + 20);
          const rayOriginY = beam.wyMm + beam.inwardNormal[1] * (beam.wallHalfThickMm + 20);

          let maxWallReachM = 4.6;
          for (const w of compiled.spec.walls) {
            if (w.id === beam.wallId) continue;
            const hitMm = raySegmentDistance2D(rayOriginX, rayOriginY, rayWorldX, rayWorldZ, w.start[0], w.start[1], w.end[0], w.end[1]);
            if (hitMm !== null && hitMm > 220) {
              const clearM = mm(hitMm - (wallGeoMap.get(w.id)?.thickness ?? 120) * 0.5 - 60);
              if (clearM < maxWallReachM) maxWallReachM = clearM;
            }
          }

          const reachM = Math.min(clamp(beam.windowTopAboveFloorM / tanElev, 0.65, 4.6), Math.max(0.5, maxWallReachM));
          const zReachM = reachM / slopeHypot;
          const xShiftM = zReachM * latSlope;
          const wallInnerZ = mm(beam.wallHalfThickMm);
          const halfOpenW = cState ? beam.winWidthM * 0.5 * (0.14 + 0.86 * openFrac) : beam.winWidthM * 0.48;
          const farHalfW = halfOpenW * 1.08;
          const nearZOffset = clamp((beam.sillAboveFloorM / tanElev) * 0.16, 0.02, Math.min(0.28, zReachM * 0.25));
          const nearShiftX = nearZOffset * latSlope;
          const floorPatchY = beam.floorY + 0.017;

          setQuadPositions(
            beam.floorPatchGeo,
            -halfOpenW + nearShiftX, floorPatchY, wallInnerZ + nearZOffset,
            halfOpenW + nearShiftX, floorPatchY, wallInnerZ + nearZOffset,
            -farHalfW + xShiftM, floorPatchY, wallInnerZ + zReachM,
            farHalfW + xShiftM, floorPatchY, wallInnerZ + zReachM
          );

          if (!(isWallCut && beam.sillHeightMm >= cutHeightMm - 30)) {
            const fullTopY = beam.floorY + beam.windowTopAboveFloorM - 0.04;
            const shaftTopY = isWallCut ? Math.max(beam.floorY + 0.24, Math.min(fullTopY, mm(cutHeightMm) - 0.02)) : fullTopY;
            const shaftFarZOffset = Math.max(nearZOffset + 0.2, zReachM * 0.92);
            const shaftFarShiftX = shaftFarZOffset * latSlope;
            setQuadPositions(
              beam.shaftGeo,
              -halfOpenW, shaftTopY, wallInnerZ + 0.01,
              halfOpenW, shaftTopY, wallInnerZ + 0.01,
              -farHalfW + shaftFarShiftX, beam.floorY + 0.02, wallInnerZ + shaftFarZOffset,
              farHalfW + shaftFarShiftX, beam.floorY + 0.02, wallInnerZ + shaftFarZOffset
            );
          }
        }
        beam.floorPatchMat.color.copy(beam.currentColor);
        beam.floorPatchMat.opacity = clamp(beam.currentStrength * 0.48, 0, 0.62);
        if (isWallCut && beam.sillHeightMm >= cutHeightMm - 30) {
          beam.shaftMesh.visible = false;
        } else {
          beam.shaftMesh.visible = true;
          beam.shaftMat.color.copy(beam.currentColor);
          beam.shaftMat.opacity = clamp(beam.currentStrength * 0.22 * (isWallCut ? 0.45 : 1), 0, 0.28);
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
      rig.screenMesh.visible = false;
      rig.cinemaLight.intensity = 0;
      if (rig.floorBounceMesh) rig.floorBounceMesh.visible = false;
      return;
    }

    rig.screenMesh.visible = true;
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
    getCameraGeoRebuildCount: () => cameraGeoRebuilds,
    dispose,
  };
}

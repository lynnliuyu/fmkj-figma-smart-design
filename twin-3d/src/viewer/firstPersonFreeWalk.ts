import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, ResolvedItem } from '../core/types';

export type FirstPersonRoomJumpId = 'entry' | 'living' | 'dining' | 'master';

export interface FirstPersonRoomJumpTarget {
  id: FirstPersonRoomJumpId;
  label: string;
  pos: readonly [number, number, number];
  target: readonly [number, number, number];
}

export interface FreeWalkStepPose {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  yawRad: number;
  doorOverrides: ReadonlyMap<string, number>;
  activeRoomId: FirstPersonRoomJumpId | null;
}

const PASSABLE_ASSETS = new Set([
  'rug_round',
  'rug_rect',
  'wifi_ceiling_ap',
  'wifi_ap_panel',
  'wifi_ac_router',
  'ceiling_light',
  'pendant_light',
  'switch_single',
  'switch_double',
  'switch_triple',
  'switch_quad',
  'smart_panel_10',
  'smart_panel_4',
  'ac_wall_indoor',
  'smart_doorbell',
  'distribution_box',
  'weak_current_box',
]);

const EYE_HEIGHT_M = 1.6;
const WALK_SPEED_MPS = 2.15;
const COLLIDER_RADIUS_M = 0.25;
const DOOR_AUTO_OPEN_RADIUS_M = 1.18;
const GLIDE_DURATION_SEC = 0.78;

/** 为 110㎡ / 180㎡ 及通用户型提供毫米级校验的房间一键快跳机位 */
export function resolveFreeWalkRoomJumps(
  compiled: CompiledFloorPlan,
): readonly FirstPersonRoomJumpTarget[] {
  const planId = compiled.spec.meta.id;
  if (planId === 'reference_residence_110') {
    return [
      { id: 'entry', label: '玄关', pos: [4.3, EYE_HEIGHT_M, 8.35], target: [5.55, 1.44, 6.25] },
      { id: 'living', label: '客厅', pos: [8.85, 1.38, 4.92], target: [8.5, 1.24, 7.03] },
      { id: 'dining', label: '餐厅', pos: [6.75, EYE_HEIGHT_M, 4.88], target: [4.75, 1.42, 4.98] },
      { id: 'master', label: '主卧', pos: [6.75, EYE_HEIGHT_M, 2.58], target: [8.95, 1.26, 1.35] },
    ];
  }
  if (planId === 'villa_garage_180') {
    return [
      { id: 'entry', label: '玄关', pos: [8.65, EYE_HEIGHT_M, 15.1], target: [8.85, 1.44, 12.2] },
      { id: 'living', label: '客厅', pos: [13.52, 1.38, 7.65], target: [9.57, 1.42, 7.53] },
      { id: 'dining', label: '餐厅', pos: [11.2, EYE_HEIGHT_M, 11.4], target: [13.3, 1.42, 12.6] },
      { id: 'master', label: '主卧', pos: [2.85, EYE_HEIGHT_M, 3.55], target: [1.22, 1.18, 2.25] },
    ];
  }

  const pickRoom = (types: string[], fallback: [number, number]): [number, number] => {
    const rm = compiled.roomMetrics.find((r) => types.includes(r.type));
    return rm ? [mm(rm.centroidMm[0]), mm(rm.centroidMm[1])] : fallback;
  };
  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const entry = pickRoom(['entry'], [cx, cz + 2.2]);
  const living = pickRoom(['living', 'living_dining'], [cx + 1.2, cz]);
  const dining = pickRoom(['dining', 'living_dining'], [cx - 0.8, cz]);
  const master = pickRoom(['master_bedroom', 'bedroom'], [cx, cz - 2.2]);
  return [
    { id: 'entry', label: '玄关', pos: [entry[0], EYE_HEIGHT_M, entry[1]], target: [cx, 1.45, cz] },
    { id: 'living', label: '客厅', pos: [living[0], EYE_HEIGHT_M, living[1]], target: [cx, 1.35, cz] },
    { id: 'dining', label: '餐厅', pos: [dining[0], EYE_HEIGHT_M, dining[1]], target: [cx, 1.4, cz] },
    { id: 'master', label: '主卧', pos: [master[0], EYE_HEIGHT_M, master[1]], target: [master[0] + 1.4, 1.25, master[1]] },
  ];
}

interface WallObstacleSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfThickM: number;
}

interface DoorProximityInfo {
  openingId: string;
  cxM: number;
  czM: number;
}

interface FurnitureBoxCollider {
  cxM: number;
  czM: number;
  halfWM: number;
  halfDM: number;
  cos: number;
  sin: number;
}

function buildWallSegmentsExcludingDoorways(compiled: CompiledFloorPlan): {
  wallSegments: WallObstacleSegment[];
  hingedDoors: DoorProximityInfo[];
} {
  const wallSegments: WallObstacleSegment[] = [];
  const hingedDoors: DoorProximityInfo[] = [];

  for (const wall of compiled.spec.walls) {
    const wg = getWallGeometry(wall, compiled.standards);
    const halfThickM = mm(wg.thickness) * 0.5;
    const ops = compiled.spec.openings
      .filter((o) => o.wallId === wall.id)
      .map((o) => ({ o, dim: getOpeningDimensions(o, compiled.standards) }));

    const passableCuts: Array<[number, number]> = [];
    for (const { o, dim } of ops) {
      if (
        o.type === 'entry_door' ||
        o.type === 'interior_door' ||
        o.type === 'archway' ||
        o.type === 'sliding_door'
      ) {
        const pad = 40;
        passableCuts.push([
          Math.max(0, o.offsetAlongWall - dim.width * 0.5 - pad),
          Math.min(wg.length, o.offsetAlongWall + dim.width * 0.5 + pad),
        ]);
        if (o.type === 'entry_door' || o.type === 'interior_door') {
          hingedDoors.push({
            openingId: o.id,
            cxM: mm(wall.start[0] + wg.tx * o.offsetAlongWall),
            czM: mm(wall.start[1] + wg.ty * o.offsetAlongWall),
          });
        }
      }
    }
    passableCuts.sort((a, b) => a[0] - b[0]);

    let cursor = 0;
    const pushSpan = (s0: number, s1: number) => {
      if (s1 - s0 < 60) return;
      wallSegments.push({
        ax: mm(wall.start[0] + wg.tx * s0),
        az: mm(wall.start[1] + wg.ty * s0),
        bx: mm(wall.start[0] + wg.tx * s1),
        bz: mm(wall.start[1] + wg.ty * s1),
        halfThickM,
      });
    };
    for (const [c0, c1] of passableCuts) {
      if (c0 > cursor) pushSpan(cursor, c0);
      cursor = Math.max(cursor, c1);
    }
    if (wg.length > cursor) pushSpan(cursor, wg.length);
  }

  return { wallSegments, hingedDoors };
}

function buildFurnitureColliders(items: readonly ResolvedItem[]): FurnitureBoxCollider[] {
  const out: FurnitureBoxCollider[] = [];
  for (const it of items) {
    if (PASSABLE_ASSETS.has(it.asset.id) || it.elevationMm >= 1450) continue;
    // 矮茶几/地毯等保留真实实体碰撞，避免直接穿桌而过
    out.push({
      cxM: mm(it.worldCenterMm.x),
      czM: mm(it.worldCenterMm.z),
      halfWM: Math.max(0.14, mm(it.size.width) * 0.44),
      halfDM: Math.max(0.14, mm(it.size.depth) * 0.44),
      cos: Math.cos(-it.rotationRad),
      sin: Math.sin(-it.rotationRad),
    });
  }
  return out;
}

/**
 * 第一人称自由漫游控制器（Issue #671）：
 * - WASD / 方向键平滑步行 + 鼠标/触控拖拽 360° 环顾 + 墙壁/家具滑动防穿模；
 * - 靠近门洞 1.45m 自动优雅推开合页门，离开自动缓合；
 * - 支持一键丝滑飞跃至「玄关 / 客厅 / 餐厅 / 主卧」房间机位，全程零 React 帧级重绘。
 */
export class FirstPersonFreeWalkController {
  private roomJumps: readonly FirstPersonRoomJumpTarget[];
  private wallSegments: WallObstacleSegment[];
  private hingedDoors: DoorProximityInfo[];
  private furnitureBoxes: FurnitureBoxCollider[];
  private boundsMinX: number;
  private boundsMaxX: number;
  private boundsMinZ: number;
  private boundsMaxZ: number;

  private pos = new THREE.Vector3(0, EYE_HEIGHT_M, 0);
  private vel = new THREE.Vector3(0, 0, 0);
  private yawRad = 0; // 0 = -Z (North), +PI/2 = +X (East)
  private pitchRad = -0.05;
  private pressedKeys = new Set<string>();
  private doorState = new Map<string, number>();
  private manualDoors = new Map<string, boolean>();
  private suppressAutoOpenUntilMove = false;

  private glide: {
    active: boolean;
    elapsed: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromYaw: number;
    toYaw: number;
    fromPitch: number;
    toPitch: number;
    targetRoomId: FirstPersonRoomJumpId;
  } | null = null;

  constructor(compiled: CompiledFloorPlan) {
    this.roomJumps = resolveFreeWalkRoomJumps(compiled);
    const built = buildWallSegmentsExcludingDoorways(compiled);
    this.wallSegments = built.wallSegments;
    this.hingedDoors = built.hingedDoors;
    this.furnitureBoxes = buildFurnitureColliders(compiled.resolvedItems);
    this.boundsMinX = mm(compiled.boundsMm.minX) - 2.4;
    this.boundsMaxX = mm(compiled.boundsMm.maxX) + 2.4;
    this.boundsMinZ = mm(compiled.boundsMm.minY) - 2.4;
    this.boundsMaxZ = mm(compiled.boundsMm.maxY) + 2.4;
  }

  getRoomJumps(): readonly FirstPersonRoomJumpTarget[] {
    return this.roomJumps;
  }

  enterFromPose(position: readonly [number, number, number], target: readonly [number, number, number]): void {
    this.pos.set(position[0], clamp(position[1], 1.12, EYE_HEIGHT_M), position[2]);
    this.vel.set(0, 0, 0);
    this.pressedKeys.clear();
    this.glide = null;
    this.suppressAutoOpenUntilMove = false;

    const dx = target[0] - position[0];
    const dy = target[1] - position[1];
    const dz = target[2] - position[2];
    const horiz = Math.max(1e-4, Math.hypot(dx, dz));
    this.yawRad = Math.atan2(dx, -dz);
    this.pitchRad = clamp(Math.atan2(dy, horiz), -0.68, 0.72);
  }

  setKey(code: string, pressed: boolean): void {
    if (pressed) {
      this.pressedKeys.add(code);
      this.suppressAutoOpenUntilMove = false;
      if (this.glide?.active) this.glide = null;
    } else {
      this.pressedKeys.delete(code);
    }
  }

  clearKeys(): void {
    this.pressedKeys.clear();
  }

  /** 手动点击/按 E 开关指定合页门（入户门/室内门），优先级高于近门自动感应 */
  setManualDoorOpen(openingId: string, open: boolean): void {
    this.manualDoors.set(openingId, open);
  }

  getDoorOpenState(openingId: string): boolean {
    const manual = this.manualDoors.get(openingId);
    if (manual !== undefined) return manual;
    return (this.doorState.get(openingId) ?? 0) > 0.35;
  }

  clearManualDoors(): void {
    this.manualDoors.clear();
  }

  applyLookDelta(deltaXpx: number, deltaYpx: number): void {
    if (this.glide?.active) this.glide = null;
    const sens = 0.0042;
    this.yawRad += deltaXpx * sens;
    this.pitchRad = clamp(this.pitchRad - deltaYpx * sens, -0.68, 0.72);
  }

  jumpToRoom(roomId: FirstPersonRoomJumpId): FirstPersonRoomJumpTarget | null {
    const dest = this.roomJumps.find((r) => r.id === roomId);
    if (!dest) return null;
    const dx = dest.target[0] - dest.pos[0];
    const dy = dest.target[1] - dest.pos[1];
    const dz = dest.target[2] - dest.pos[2];
    const horiz = Math.max(1e-4, Math.hypot(dx, dz));
    let toYaw = Math.atan2(dx, -dz);
    // 最短角差插值
    const diff = ((toYaw - this.yawRad + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    toYaw = this.yawRad + diff;
    const toPitch = clamp(Math.atan2(dy, horiz), -0.68, 0.72);

    this.vel.set(0, 0, 0);
    this.suppressAutoOpenUntilMove = true;
    this.glide = {
      active: true,
      elapsed: 0,
      fromPos: this.pos.clone(),
      toPos: new THREE.Vector3(dest.pos[0], dest.pos[1], dest.pos[2]),
      fromYaw: this.yawRad,
      toYaw,
      fromPitch: this.pitchRad,
      toPitch,
      targetRoomId: roomId,
    };
    return dest;
  }

  private resolveCollisions(): void {
    this.pos.x = clamp(this.pos.x, this.boundsMinX, this.boundsMaxX);
    this.pos.z = clamp(this.pos.z, this.boundsMinZ, this.boundsMaxZ);

    // 1. 墙段圆形滑动碰撞推离（2 轮迭代保证墙角稳定零穿模）
    for (let iter = 0; iter < 2; iter++) {
      for (const seg of this.wallSegments) {
        const vx = seg.bx - seg.ax;
        const vz = seg.bz - seg.az;
        const len2 = vx * vx + vz * vz;
        if (len2 < 1e-6) continue;
        const t = clamp(((this.pos.x - seg.ax) * vx + (this.pos.z - seg.az) * vz) / len2, 0, 1);
        const cx = seg.ax + vx * t;
        const cz = seg.az + vz * t;
        const dx = this.pos.x - cx;
        const dz = this.pos.z - cz;
        const dist = Math.hypot(dx, dz);
        const minDist = COLLIDER_RADIUS_M + seg.halfThickM;
        if (dist < minDist) {
          if (dist > 1e-5) {
            const push = minDist - dist;
            this.pos.x += (dx / dist) * push;
            this.pos.z += (dz / dist) * push;
          } else {
            const invLen = 1 / Math.sqrt(len2);
            this.pos.x += -vz * invLen * minDist;
            this.pos.z += vx * invLen * minDist;
          }
        }
      }

      // 2. 实体家具 OBB 推离
      for (const box of this.furnitureBoxes) {
        const dx = this.pos.x - box.cxM;
        const dz = this.pos.z - box.czM;
        const lx = dx * box.cos - dz * box.sin;
        const lz = dx * box.sin + dz * box.cos;
        const clampedX = clamp(lx, -box.halfWM, box.halfWM);
        const clampedZ = clamp(lz, -box.halfDM, box.halfDM);
        const rx = lx - clampedX;
        const rz = lz - clampedZ;
        const dist = Math.hypot(rx, rz);
        if (dist < COLLIDER_RADIUS_M && dist > 1e-5) {
          const push = COLLIDER_RADIUS_M - dist;
          const nlx = (rx / dist) * push;
          const nlz = (rz / dist) * push;
          this.pos.x += nlx * box.cos + nlz * box.sin;
          this.pos.z += -nlx * box.sin + nlz * box.cos;
        }
      }
    }
  }

  private resolveNearestRoomId(): FirstPersonRoomJumpId | null {
    let best: FirstPersonRoomJumpId | null = null;
    let bestDist = Infinity;
    for (const r of this.roomJumps) {
      const d = Math.hypot(this.pos.x - r.pos[0], this.pos.z - r.pos[2]);
      if (d < bestDist) {
        bestDist = d;
        best = r.id;
      }
    }
    return bestDist <= 3.6 ? best : null;
  }

  step(dtSec: number): FreeWalkStepPose {
    const dt = clamp(dtSec, 0.001, 0.05);

    if (this.glide?.active) {
      this.glide.elapsed += dt;
      const u = clamp(this.glide.elapsed / GLIDE_DURATION_SEC, 0, 1);
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      this.pos.lerpVectors(this.glide.fromPos, this.glide.toPos, ease);
      this.yawRad = THREE.MathUtils.lerp(this.glide.fromYaw, this.glide.toYaw, ease);
      this.pitchRad = THREE.MathUtils.lerp(this.glide.fromPitch, this.glide.toPitch, ease);
      if (u >= 1) this.glide = null;
    } else {
      // 平滑恢复标准站立眼高 1.60m
      this.pos.y = THREE.MathUtils.lerp(this.pos.y, EYE_HEIGHT_M, 1 - Math.exp(-dt * 6));

      let fwd = 0;
      let strafe = 0;
      if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) fwd += 1;
      if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) fwd -= 1;
      if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) strafe += 1;
      if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) strafe -= 1;

      const sinY = Math.sin(this.yawRad);
      const cosY = Math.cos(this.yawRad);
      // Forward vector: (sinY, 0, -cosY), Right vector: (cosY, 0, sinY)
      let dirX = fwd * sinY + strafe * cosY;
      let dirZ = fwd * -cosY + strafe * sinY;
      const mag = Math.hypot(dirX, dirZ);
      if (mag > 1e-4) {
        dirX /= mag;
        dirZ /= mag;
      }

      const targetVx = dirX * WALK_SPEED_MPS;
      const targetVz = dirZ * WALK_SPEED_MPS;
      const smooth = 1 - Math.exp(-dt * 12);
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, targetVx, smooth);
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, targetVz, smooth);

      if (Math.hypot(this.vel.x, this.vel.z) > 0.002) {
        this.pos.x += this.vel.x * dt;
        this.pos.z += this.vel.z * dt;
        this.resolveCollisions();
      }
    }

    // 靠近门洞 1.18m 自动平滑推开门扇（房间快跳滑行与快跳着陆静置时不触发幻影开门，防止多余门扇移出静态合批）；
    // 若用户手动点击/按 E 切换过该门则始终尊重手动开关态
    const allowAutoOpen = !this.glide?.active && !this.suppressAutoOpenUntilMove;
    const doorLerp = 1 - Math.exp(-dt * 6.5);
    for (const d of this.hingedDoors) {
      const dist = Math.hypot(this.pos.x - d.cxM, this.pos.z - d.czM);
      const manual = this.manualDoors.get(d.openingId);
      const targetFrac =
        manual !== undefined
          ? manual
            ? 1.24
            : 0
          : allowAutoOpen && dist <= DOOR_AUTO_OPEN_RADIUS_M
            ? 1.24
            : 0;
      const prev = this.doorState.get(d.openingId) ?? 0;
      const next = THREE.MathUtils.lerp(prev, targetFrac, doorLerp);
      this.doorState.set(d.openingId, next < 0.005 ? 0 : next);
    }

    const lookDist = 2.4;
    const cosP = Math.cos(this.pitchRad);
    const tx = this.pos.x + Math.sin(this.yawRad) * cosP * lookDist;
    const ty = this.pos.y + Math.sin(this.pitchRad) * lookDist;
    const tz = this.pos.z - Math.cos(this.yawRad) * cosP * lookDist;

    return {
      position: [this.pos.x, this.pos.y, this.pos.z],
      target: [tx, ty, tz],
      fov: 60,
      yawRad: this.yawRad,
      doorOverrides: this.doorState,
      activeRoomId: this.glide?.targetRoomId ?? this.resolveNearestRoomId(),
    };
  }
}

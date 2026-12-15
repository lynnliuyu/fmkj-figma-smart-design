import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, ResolvedItem } from '../core/types';

export type FirstPersonRoomJumpId = 'entry' | 'living' | 'dining' | 'master';
export interface FirstPersonRoomJumpTarget {
  id: FirstPersonRoomJumpId; label: string;
  pos: readonly [number, number, number]; target: readonly [number, number, number];
}
export interface FreeWalkStepPose {
  position: [number, number, number]; target: [number, number, number]; fov: number; yawRad: number;
  doorOverrides: ReadonlyMap<string, number>; activeRoomId: FirstPersonRoomJumpId | null;
}

const PASSABLE_ASSETS = new Set([
  'rug_round', 'rug_rect', 'wifi_ceiling_ap', 'wifi_ap_panel', 'wifi_ac_router',
  'ceiling_light', 'pendant_light', 'switch_single', 'switch_double', 'switch_triple', 'switch_quad',
  'smart_panel_10', 'smart_panel_4', 'ac_wall_indoor', 'smart_doorbell', 'distribution_box', 'weak_current_box',
]);
const EYE_HEIGHT_M = 1.6;
const WALK_SPEED_MPS = 2.15;
const COLLIDER_RADIUS_M = 0.25;
const DOOR_AUTO_OPEN_RADIUS_M = 1.18;
const GLIDE_DURATION_SEC = 0.78;

export function resolveFreeWalkRoomJumps(compiled: CompiledFloorPlan): readonly FirstPersonRoomJumpTarget[] {
  const id = compiled.spec.meta.id;
  if (id === 'reference_residence_110') {
    return [
      { id: 'entry', label: '玄关', pos: [4.3, EYE_HEIGHT_M, 8.35], target: [5.55, 1.44, 6.25] },
      { id: 'living', label: '客厅', pos: [8.85, 1.38, 4.92], target: [8.5, 1.24, 7.03] },
      { id: 'dining', label: '餐厅', pos: [6.75, EYE_HEIGHT_M, 4.88], target: [4.75, 1.42, 4.98] },
      { id: 'master', label: '主卧', pos: [6.75, EYE_HEIGHT_M, 2.58], target: [8.95, 1.26, 1.35] },
    ];
  }
  if (id === 'villa_garage_180') {
    return [
      { id: 'entry', label: '玄关', pos: [8.65, EYE_HEIGHT_M, 15.1], target: [8.85, 1.44, 12.2] },
      { id: 'living', label: '客厅', pos: [13.52, 1.38, 7.65], target: [9.57, 1.42, 7.53] },
      { id: 'dining', label: '餐厅', pos: [11.2, EYE_HEIGHT_M, 11.4], target: [13.3, 1.42, 12.6] },
      { id: 'master', label: '主卧', pos: [2.85, EYE_HEIGHT_M, 3.55], target: [1.22, 1.18, 2.25] },
    ];
  }
  const [cx, cz] = [mm(compiled.boundsMm.centerX), mm(compiled.boundsMm.centerY)];
  const pick = (types: string[], fb: [number, number]): [number, number] => {
    const rm = compiled.roomMetrics.find((r) => types.includes(r.type));
    return rm ? [mm(rm.centroidMm[0]), mm(rm.centroidMm[1])] : fb;
  };
  const [entry, living, dining, master] = [
    pick(['entry'], [cx, cz + 2.2]), pick(['living', 'living_dining'], [cx + 1.2, cz]),
    pick(['dining', 'living_dining'], [cx - 0.8, cz]), pick(['master_bedroom', 'bedroom'], [cx, cz - 2.2]),
  ];
  return [
    { id: 'entry', label: '玄关', pos: [entry[0], EYE_HEIGHT_M, entry[1]], target: [cx, 1.45, cz] },
    { id: 'living', label: '客厅', pos: [living[0], EYE_HEIGHT_M, living[1]], target: [cx, 1.35, cz] },
    { id: 'dining', label: '餐厅', pos: [dining[0], EYE_HEIGHT_M, dining[1]], target: [cx, 1.4, cz] },
    { id: 'master', label: '主卧', pos: [master[0], EYE_HEIGHT_M, master[1]], target: [master[0] + 1.4, 1.25, master[1]] },
  ];
}

interface WallObstacleSegment { ax: number; az: number; bx: number; bz: number; halfThickM: number; }
interface DoorProximityInfo { openingId: string; cxM: number; czM: number; }
interface FurnitureBoxCollider { cxM: number; czM: number; halfWM: number; halfDM: number; cos: number; sin: number; }

function buildWallSegmentsExcludingDoorways(compiled: CompiledFloorPlan) {
  const wallSegments: WallObstacleSegment[] = [];
  const hingedDoors: DoorProximityInfo[] = [];
  for (const wall of compiled.spec.walls) {
    const wg = getWallGeometry(wall, compiled.standards);
    const halfThickM = mm(wg.thickness) * 0.5;
    const cuts: Array<[number, number]> = [];
    for (const o of compiled.spec.openings) {
      if (o.wallId !== wall.id) continue;
      if (o.type !== 'entry_door' && o.type !== 'interior_door' && o.type !== 'archway' && o.type !== 'sliding_door') continue;
      const half = getOpeningDimensions(o, compiled.standards).width * 0.5 + 40;
      cuts.push([Math.max(0, o.offsetAlongWall - half), Math.min(wg.length, o.offsetAlongWall + half)]);
      if (o.type === 'entry_door' || o.type === 'interior_door') {
        hingedDoors.push({ openingId: o.id, cxM: mm(wall.start[0] + wg.tx * o.offsetAlongWall), czM: mm(wall.start[1] + wg.ty * o.offsetAlongWall) });
      }
    }
    cuts.sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    const push = (s0: number, s1: number) => {
      if (s1 - s0 < 60) return;
      wallSegments.push({ ax: mm(wall.start[0] + wg.tx * s0), az: mm(wall.start[1] + wg.ty * s0), bx: mm(wall.start[0] + wg.tx * s1), bz: mm(wall.start[1] + wg.ty * s1), halfThickM });
    };
    for (const [c0, c1] of cuts) { if (c0 > cursor) push(cursor, c0); cursor = Math.max(cursor, c1); }
    if (wg.length > cursor) push(cursor, wg.length);
  }
  return { wallSegments, hingedDoors };
}

function buildFurnitureColliders(items: readonly ResolvedItem[]): FurnitureBoxCollider[] {
  return items
    .filter((it) => !PASSABLE_ASSETS.has(it.asset.id) && it.elevationMm < 1450)
    .map((it) => ({
      cxM: mm(it.worldCenterMm.x), czM: mm(it.worldCenterMm.z),
      halfWM: Math.max(0.14, mm(it.size.width) * 0.44), halfDM: Math.max(0.14, mm(it.size.depth) * 0.44),
      cos: Math.cos(-it.rotationRad), sin: Math.sin(-it.rotationRad),
    }));
}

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
  private vel = new THREE.Vector3();
  private yawRad = 0;
  private pitchRad = -0.05;
  private pressedKeys = new Set<string>();
  private doorState = new Map<string, number>();
  private manualDoors = new Map<string, boolean>();
  private suppressAutoOpenUntilMove = false;
  private glide: {
    active: boolean; elapsed: number; fromPos: THREE.Vector3; toPos: THREE.Vector3;
    fromYaw: number; toYaw: number; fromPitch: number; toPitch: number; targetRoomId: FirstPersonRoomJumpId;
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

  getRoomJumps(): readonly FirstPersonRoomJumpTarget[] { return this.roomJumps; }

  enterFromPose(position: readonly [number, number, number], target: readonly [number, number, number]): void {
    this.pos.set(position[0], clamp(position[1], 1.12, EYE_HEIGHT_M), position[2]);
    this.vel.set(0, 0, 0);
    this.pressedKeys.clear();
    this.glide = null;
    this.suppressAutoOpenUntilMove = false;
    const [dx, dy, dz] = [target[0] - position[0], target[1] - position[1], target[2] - position[2]];
    this.yawRad = Math.atan2(dx, -dz);
    this.pitchRad = clamp(Math.atan2(dy, Math.max(1e-4, Math.hypot(dx, dz))), -0.68, 0.72);
  }

  setKey(code: string, pressed: boolean): void {
    if (pressed) {
      this.pressedKeys.add(code);
      this.suppressAutoOpenUntilMove = false;
      if (this.glide?.active) this.glide = null;
    } else this.pressedKeys.delete(code);
  }
  clearKeys(): void { this.pressedKeys.clear(); }
  setManualDoorOpen(openingId: string, open: boolean): void { this.manualDoors.set(openingId, open); }
  getDoorOpenState(openingId: string): boolean { return this.manualDoors.get(openingId) ?? (this.doorState.get(openingId) ?? 0) > 0.35; }
  clearManualDoors(): void { this.manualDoors.clear(); }

  applyLookDelta(deltaXpx: number, deltaYpx: number): void {
    if (this.glide?.active) this.glide = null;
    this.yawRad += deltaXpx * 0.0042;
    this.pitchRad = clamp(this.pitchRad - deltaYpx * 0.0042, -0.68, 0.72);
  }

  jumpToRoom(roomId: FirstPersonRoomJumpId): FirstPersonRoomJumpTarget | null {
    const dest = this.roomJumps.find((r) => r.id === roomId);
    if (!dest) return null;
    const [dx, dy, dz] = [dest.target[0] - dest.pos[0], dest.target[1] - dest.pos[1], dest.target[2] - dest.pos[2]];
    const rawYaw = Math.atan2(dx, -dz);
    const toYaw = this.yawRad + (((rawYaw - this.yawRad + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    this.vel.set(0, 0, 0);
    this.suppressAutoOpenUntilMove = true;
    this.glide = {
      active: true, elapsed: 0, fromPos: this.pos.clone(), toPos: new THREE.Vector3(...dest.pos),
      fromYaw: this.yawRad, toYaw, fromPitch: this.pitchRad,
      toPitch: clamp(Math.atan2(dy, Math.max(1e-4, Math.hypot(dx, dz))), -0.68, 0.72), targetRoomId: roomId,
    };
    return dest;
  }

  private resolveCollisions(): void {
    this.pos.x = clamp(this.pos.x, this.boundsMinX, this.boundsMaxX);
    this.pos.z = clamp(this.pos.z, this.boundsMinZ, this.boundsMaxZ);
    for (let iter = 0; iter < 2; iter++) {
      for (const seg of this.wallSegments) {
        const [vx, vz] = [seg.bx - seg.ax, seg.bz - seg.az];
        const len2 = vx * vx + vz * vz;
        if (len2 < 1e-6) continue;
        const t = clamp(((this.pos.x - seg.ax) * vx + (this.pos.z - seg.az) * vz) / len2, 0, 1);
        const [dx, dz] = [this.pos.x - (seg.ax + vx * t), this.pos.z - (seg.az + vz * t)];
        const [dist, minDist] = [Math.hypot(dx, dz), COLLIDER_RADIUS_M + seg.halfThickM];
        if (dist < minDist) {
          if (dist > 1e-5) { const p = (minDist - dist) / dist; this.pos.x += dx * p; this.pos.z += dz * p; }
          else { const inv = minDist / Math.sqrt(len2); this.pos.x += -vz * inv; this.pos.z += vx * inv; }
        }
      }
      for (const b of this.furnitureBoxes) {
        const [dx, dz] = [this.pos.x - b.cxM, this.pos.z - b.czM];
        const [lx, lz] = [dx * b.cos - dz * b.sin, dx * b.sin + dz * b.cos];
        const [rx, rz] = [lx - clamp(lx, -b.halfWM, b.halfWM), lz - clamp(lz, -b.halfDM, b.halfDM)];
        const dist = Math.hypot(rx, rz);
        if (dist < COLLIDER_RADIUS_M && dist > 1e-5) {
          const [nlx, nlz] = [(rx / dist) * (COLLIDER_RADIUS_M - dist), (rz / dist) * (COLLIDER_RADIUS_M - dist)];
          this.pos.x += nlx * b.cos + nlz * b.sin;
          this.pos.z += -nlx * b.sin + nlz * b.cos;
        }
      }
    }
  }

  private resolveNearestRoomId(): FirstPersonRoomJumpId | null {
    let best: FirstPersonRoomJumpId | null = null;
    let bestDist = Infinity;
    for (const r of this.roomJumps) {
      const d = Math.hypot(this.pos.x - r.pos[0], this.pos.z - r.pos[2]);
      if (d < bestDist) { bestDist = d; best = r.id; }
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
      this.pos.y = THREE.MathUtils.lerp(this.pos.y, EYE_HEIGHT_M, 1 - Math.exp(-dt * 6));
      const fwd = (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp') ? 1 : 0) - (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown') ? 1 : 0);
      const strafe = (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight') ? 1 : 0) - (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft') ? 1 : 0);
      const [sinY, cosY] = [Math.sin(this.yawRad), Math.cos(this.yawRad)];
      let [dirX, dirZ] = [fwd * sinY + strafe * cosY, fwd * -cosY + strafe * sinY];
      const mag = Math.hypot(dirX, dirZ);
      if (mag > 1e-4) { dirX /= mag; dirZ /= mag; }
      const smooth = 1 - Math.exp(-dt * 12);
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, dirX * WALK_SPEED_MPS, smooth);
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, dirZ * WALK_SPEED_MPS, smooth);
      if (Math.hypot(this.vel.x, this.vel.z) > 0.002) {
        this.pos.x += this.vel.x * dt;
        this.pos.z += this.vel.z * dt;
        this.resolveCollisions();
      }
    }

    const allowAutoOpen = !this.glide?.active && !this.suppressAutoOpenUntilMove;
    const doorLerp = 1 - Math.exp(-dt * 6.5);
    for (const d of this.hingedDoors) {
      const manual = this.manualDoors.get(d.openingId);
      const targetFrac = manual !== undefined ? (manual ? 1.24 : 0) : (allowAutoOpen && Math.hypot(this.pos.x - d.cxM, this.pos.z - d.czM) <= DOOR_AUTO_OPEN_RADIUS_M ? 1.24 : 0);
      const next = THREE.MathUtils.lerp(this.doorState.get(d.openingId) ?? 0, targetFrac, doorLerp);
      this.doorState.set(d.openingId, next < 0.005 ? 0 : next);
    }

    const cosP = Math.cos(this.pitchRad);
    return {
      position: [this.pos.x, this.pos.y, this.pos.z],
      target: [this.pos.x + Math.sin(this.yawRad) * cosP * 2.4, this.pos.y + Math.sin(this.pitchRad) * 2.4, this.pos.z - Math.cos(this.yawRad) * cosP * 2.4],
      fov: 60, yawRad: this.yawRad, doorOverrides: this.doorState,
      activeRoomId: this.glide?.targetRoomId ?? this.resolveNearestRoomId(),
    };
  }
}

import * as THREE from 'three';
import { mm } from './geometryUtils';
import type { CinemaCameraPresetId, CompiledFloorPlan } from './types';

export interface CinemaCameraPresetMeta {
  id: CinemaCameraPresetId;
  labelZh: string;
  shortLabelZh: string;
  descriptionZh: string;
}

export const CINEMA_CAMERA_PRESETS: readonly CinemaCameraPresetMeta[] = [
  { id: 'overview', labelZh: '全景沙盘', shortLabelZh: '全景沙盘', descriptionZh: '黄金 45° 建筑样板间全景构图' },
  { id: 'living_golden', labelZh: '客厅黄金角', shortLabelZh: '客厅黄金角', descriptionZh: '客厅弧形沙发、茶几、影音墙与岛台纵深视角' },
  { id: 'master_mood', labelZh: '主卧氛围', shortLabelZh: '主卧氛围', descriptionZh: '主卧套房、飘窗与无主灯暖光层次特写' },
  { id: 'kitchen_bath', labelZh: '厨卫特写', shortLabelZh: '厨卫特写', descriptionZh: 'U 型厨房家电与卫浴洁具细节特写' },
] as const;

export interface CinemaCameraPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  durationMs: number;
}

export function overviewDirection(compiled: CompiledFloorPlan, portrait: boolean): THREE.Vector3 {
  const { width, depth } = compiled.boundsMm;
  const bias = THREE.MathUtils.clamp((width - depth) / Math.max(width, depth, 1), -0.5, 0.5);
  const azimuth = THREE.MathUtils.degToRad(36 + bias * (portrait ? 35 : -14));
  return new THREE.Vector3(Math.sin(azimuth), portrait ? 0.92 : 0.746, Math.cos(azimuth)).normalize();
}

function findRoomCentroidM(
  compiled: CompiledFloorPlan,
  predicate: (r: CompiledFloorPlan['roomMetrics'][number]) => boolean
): THREE.Vector3 | null {
  const found = compiled.roomMetrics.find(predicate);
  return found ? new THREE.Vector3(mm(found.centroidMm[0]), 0, mm(found.centroidMm[1])) : null;
}

export function computeCinemaCameraPose(
  compiled: CompiledFloorPlan,
  preset: CinemaCameraPresetId,
  options?: { overviewOverride?: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } }
): CinemaCameraPose {
  const cx = mm(compiled.boundsMm.centerX), cz = mm(compiled.boundsMm.centerY);
  const houseW = mm(compiled.boundsMm.width), houseD = mm(compiled.boundsMm.depth);
  const span = Math.max(houseW, houseD, 6);

  if (preset === 'overview') {
    if (options?.overviewOverride) {
      return {
        pos: options.overviewOverride.pos.clone(),
        target: options.overviewOverride.target.clone(),
        fov: options.overviewOverride.fov,
        durationMs: 1200,
      };
    }
    const target = new THREE.Vector3(cx, 0.24, cz);
    return { pos: target.clone().addScaledVector(overviewDirection(compiled, false), span * 2.05), target, fov: 32, durationMs: 1200 };
  }

  if (preset === 'living_golden') {
    const living = findRoomCentroidM(compiled, (r) => r.id === 'living_room' || r.type === 'living' || r.type === 'living_dining')
      ?? new THREE.Vector3(cx + houseW * 0.2, 0, cz + houseD * 0.05);
    const dining = findRoomCentroidM(compiled, (r) => r.id === 'dining_room' || r.type === 'dining');
    const tx = dining ? living.x * 0.7 + dining.x * 0.3 : living.x;
    const tz = dining ? living.z * 0.78 + dining.z * 0.22 : living.z;
    return { pos: new THREE.Vector3(tx + 5.1, 6.7, tz + 5.3), target: new THREE.Vector3(tx - 0.15, 0.58, tz + 0.05), fov: 35, durationMs: 1280 };
  }

  if (preset === 'master_mood') {
    const master = findRoomCentroidM(compiled, (r) => r.id === 'master_bedroom' || r.type === 'master_bedroom')
      ?? findRoomCentroidM(compiled, (r) => r.type === 'bedroom')
      ?? new THREE.Vector3(cx + houseW * 0.22, 0, cz - houseD * 0.26);
    return { pos: new THREE.Vector3(master.x + 5.3, 7.3, master.z + 5.1), target: new THREE.Vector3(master.x + 0.65, 0.56, master.z - 0.25), fov: 35, durationMs: 1280 };
  }

  const kitchen = findRoomCentroidM(compiled, (r) => r.id === 'kitchen' || r.type === 'kitchen') ?? new THREE.Vector3(cx - houseW * 0.28, 0, cz);
  const bath = findRoomCentroidM(compiled, (r) => r.id === 'public_bath' || r.type === 'bathroom') ?? new THREE.Vector3(cx - houseW * 0.1, 0, cz - houseD * 0.28);
  const tx = kitchen.x * 0.55 + bath.x * 0.45;
  const tz = kitchen.z * 0.55 + bath.z * 0.45;
  return { pos: new THREE.Vector3(tx + 4.9, 7.5, tz + 5.6), target: new THREE.Vector3(tx + 0.2, 0.72, tz - 0.3), fov: 36, durationMs: 1280 };
}

export function applyBreathingCameraPose(
  basePos: THREE.Vector3,
  baseTarget: THREE.Vector3,
  elapsedSec: number,
  outPos: THREE.Vector3
): THREE.Vector3 {
  const offsetX = basePos.x - baseTarget.x, offsetZ = basePos.z - baseTarget.z;
  const yawRad = Math.sin(elapsedSec * 0.39) * THREE.MathUtils.degToRad(1.65);
  const cosY = Math.cos(yawRad), sinY = Math.sin(yawRad);
  return outPos.set(
    baseTarget.x + offsetX * cosY - offsetZ * sinY,
    basePos.y + Math.sin(elapsedSec * 0.3 + 0.7) * 0.075,
    baseTarget.z + offsetX * sinY + offsetZ * cosY
  );
}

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
  {
    id: 'overview',
    labelZh: '全景沙盘',
    shortLabelZh: '全景沙盘',
    descriptionZh: '黄金 45° 建筑样板间全景构图',
  },
  {
    id: 'living_golden',
    labelZh: '客厅黄金角',
    shortLabelZh: '客厅黄金角',
    descriptionZh: '客厅弧形沙发、茶几、影音墙与岛台纵深视角',
  },
  {
    id: 'master_mood',
    labelZh: '主卧氛围',
    shortLabelZh: '主卧氛围',
    descriptionZh: '主卧套房、飘窗与无主灯暖光层次特写',
  },
  {
    id: 'kitchen_bath',
    labelZh: '厨卫特写',
    shortLabelZh: '厨卫特写',
    descriptionZh: 'U 型厨房家电与卫浴洁具细节特写',
  },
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
  if (!found) return null;
  return new THREE.Vector3(mm(found.centroidMm[0]), 0, mm(found.centroidMm[1]));
}

/**
 * 计算建筑样板间级四电影机位位姿（兼容参考三居及任意自定义声明式户型）：
 * - overview: 黄金 45° 全景沙盘
 * - living_golden: 客厅黄金角（沙发 + 茶几 + 电视墙 + 餐厨纵深）
 * - master_mood: 主卧氛围（床品 + 飘窗 + 暖光氛围）
 * - kitchen_bath: 厨卫特写（厨房冰箱/烟机/岛台 + 卫浴洁具）
 */
export function computeCinemaCameraPose(
  compiled: CompiledFloorPlan,
  preset: CinemaCameraPresetId,
  options?: { overviewOverride?: { pos: THREE.Vector3; target: THREE.Vector3; fov: number } }
): CinemaCameraPose {
  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const houseW = mm(compiled.boundsMm.width);
  const houseD = mm(compiled.boundsMm.depth);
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
    return {
      pos: target.clone().addScaledVector(overviewDirection(compiled, false), span * 2.05),
      target,
      fov: 32,
      durationMs: 1200,
    };
  }

  if (preset === 'living_golden') {
    const living =
      findRoomCentroidM(compiled, (r) => r.id === 'living_room' || r.type === 'living' || r.type === 'living_dining') ??
      new THREE.Vector3(cx + houseW * 0.2, 0, cz + houseD * 0.05);
    const dining = findRoomCentroidM(compiled, (r) => r.id === 'dining_room' || r.type === 'dining');

    const tx = dining ? living.x * 0.7 + dining.x * 0.3 : living.x;
    const tz = dining ? living.z * 0.78 + dining.z * 0.22 : living.z;
    const target = new THREE.Vector3(tx - 0.15, 0.58, tz + 0.05);
    // 黄金建筑俯角完整呈现弧形沙发、单椅、圆茶几、75寸壁挂电视、空气净化器与餐岛纵深
    const pos = new THREE.Vector3(tx + 5.1, 6.7, tz + 5.3);
    return { pos, target, fov: 35, durationMs: 1280 };
  }

  if (preset === 'master_mood') {
    const master =
      findRoomCentroidM(compiled, (r) => r.id === 'master_bedroom' || r.type === 'master_bedroom') ??
      findRoomCentroidM(compiled, (r) => r.type === 'bedroom') ??
      new THREE.Vector3(cx + houseW * 0.22, 0, cz - houseD * 0.26);
    // 焦点向主卧大床中心微调，拉出建筑画册式呼吸感，完整收容双人床、双侧床头柜、飘窗与主卫套房
    const target = new THREE.Vector3(master.x + 0.65, 0.56, master.z - 0.25);
    const pos = new THREE.Vector3(master.x + 5.3, 7.3, master.z + 5.1);
    return { pos, target, fov: 35, durationMs: 1280 };
  }

  // kitchen_bath: 厨卫特写
  const kitchen =
    findRoomCentroidM(compiled, (r) => r.id === 'kitchen' || r.type === 'kitchen') ??
    new THREE.Vector3(cx - houseW * 0.28, 0, cz);
  const bath =
    findRoomCentroidM(compiled, (r) => r.id === 'public_bath' || r.type === 'bathroom') ??
    new THREE.Vector3(cx - houseW * 0.1, 0, cz - houseD * 0.28);

  const tx = kitchen.x * 0.55 + bath.x * 0.45;
  const tz = kitchen.z * 0.55 + bath.z * 0.45;
  const target = new THREE.Vector3(tx + 0.2, 0.72, tz - 0.3);
  // 从东南开放餐岛侧高位俯瞰，正对双开门冰箱正面、超薄烟机光锥与公卫/主卫智能洁具，零背墙遮挡
  const pos = new THREE.Vector3(tx + 4.9, 7.5, tz + 5.6);
  return { pos, target, fov: 36, durationMs: 1280 };
}

/**
 * 极轻缓呼吸感微运镜偏移量（绕锚定目标做微小方位角与俯仰振幅游移，绝不眩晕）：
 * - 水平方位角 ±1.6°（周期 ~16s）
 * - 垂直高度 ±0.075m（周期 ~21s）
 */
export function applyBreathingCameraPose(
  basePos: THREE.Vector3,
  baseTarget: THREE.Vector3,
  elapsedSec: number,
  outPos: THREE.Vector3
): THREE.Vector3 {
  const offsetX = basePos.x - baseTarget.x;
  const offsetZ = basePos.z - baseTarget.z;
  const yawRad = Math.sin(elapsedSec * 0.39) * THREE.MathUtils.degToRad(1.65);
  const cosY = Math.cos(yawRad);
  const sinY = Math.sin(yawRad);
  const rotX = offsetX * cosY - offsetZ * sinY;
  const rotZ = offsetX * sinY + offsetZ * cosY;
  const bobY = Math.sin(elapsedSec * 0.3 + 0.7) * 0.075;

  outPos.set(baseTarget.x + rotX, basePos.y + bobY, baseTarget.z + rotZ);
  return outPos;
}

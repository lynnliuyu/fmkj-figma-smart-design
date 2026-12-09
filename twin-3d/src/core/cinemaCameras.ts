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
        durationMs: 920,
      };
    }
    const dist = span * 1.62;
    return {
      pos: new THREE.Vector3(cx + dist * 0.65, dist * 0.72, cz + dist * 0.74),
      target: new THREE.Vector3(cx - span * 0.1, 0.24, cz + span * 0.04),
      fov: 32,
      durationMs: 920,
    };
  }

  if (preset === 'living_golden') {
    const living =
      findRoomCentroidM(compiled, (r) => r.id === 'living_room' || r.type === 'living' || r.type === 'living_dining') ??
      new THREE.Vector3(cx + houseW * 0.2, 0, cz + houseD * 0.05);
    const dining = findRoomCentroidM(compiled, (r) => r.id === 'dining_room' || r.type === 'dining');

    const tx = dining ? living.x * 0.74 + dining.x * 0.26 : living.x;
    const tz = dining ? living.z * 0.8 + dining.z * 0.2 : living.z;
    const target = new THREE.Vector3(tx, 0.55, tz);
    // 抬高至 5.8m 黄金建筑俯角，确保实墙与玻璃墙双模式下均越过 2.8m 外墙零遮挡，完整呈现弧形沙发、茶几、电视墙与餐岛纵深
    const pos = new THREE.Vector3(tx + 4.1, 5.8, tz + 4.2);
    return { pos, target, fov: 35, durationMs: 980 };
  }

  if (preset === 'master_mood') {
    const master =
      findRoomCentroidM(compiled, (r) => r.id === 'master_bedroom' || r.type === 'master_bedroom') ??
      findRoomCentroidM(compiled, (r) => r.type === 'bedroom') ??
      new THREE.Vector3(cx + houseW * 0.22, 0, cz - houseD * 0.26);
    const target = new THREE.Vector3(master.x + 0.1, 0.58, master.z - 0.1);
    // 6.2m 黄金俯角越过南侧隔墙与东侧飘窗墙，零遮挡展现主卧双人床、飘窗与无主灯暖光氛围
    const pos = new THREE.Vector3(master.x + 4.0, 6.2, master.z + 3.6);
    return { pos, target, fov: 34, durationMs: 980 };
  }

  // kitchen_bath: 厨卫特写
  const kitchen =
    findRoomCentroidM(compiled, (r) => r.id === 'kitchen' || r.type === 'kitchen') ??
    new THREE.Vector3(cx - houseW * 0.28, 0, cz);
  const bath =
    findRoomCentroidM(compiled, (r) => r.id === 'public_bath' || r.type === 'bathroom') ??
    new THREE.Vector3(cx - houseW * 0.1, 0, cz - houseD * 0.28);

  const tx = kitchen.x * 0.62 + bath.x * 0.38;
  const tz = kitchen.z * 0.58 + bath.z * 0.42;
  const target = new THREE.Vector3(tx, 0.65, tz);
  // 6.1m 高位特写俯角越过西外墙与厨房南墙，完整展示 U 型厨房冰箱/油烟机/岛台与公卫洁具
  const pos = new THREE.Vector3(tx - 3.6, 6.1, tz + 4.2);
  return { pos, target, fov: 35, durationMs: 980 };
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

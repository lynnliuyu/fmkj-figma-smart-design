import * as THREE from 'three';
import type { ResidentialStandards, Vec2Mm, WallSpec } from '../core/types';
import { clipRayToWallsMm, prepareWallBoxes } from './visibilityGeometry';

export type PreparedWallBoxes = ReturnType<typeof prepareWallBoxes>;

/** 全周 360° 极坐标墙体裁切距离表槽位数（720 槽 = 0.5° 精度，单摄像头仅占 2.88 KB） */
export const CAMERA_WALL_LUT_SLOTS = 720;

/** 巡航扇区预分配固定分段数（36 段 = 37 个边界点，全程原地覆写顶点、0 分配 0 重建） */
export const CAMERA_FOV_ARC_SEGMENTS = 36;

const TWO_PI = Math.PI * 2;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 一次性预计算摄像头在 originMm 处全周 360° 的实墙裁切极坐标距离查找表（mm）。
 * 巡航动画期间直接按连续弧度线性插值查表，0 次射线-墙段求交。
 */
export function buildCameraWallDistanceLut(opts: {
  originMm: Vec2Mm;
  rangeMm: number;
  walls: readonly WallSpec[];
  standards?: ResidentialStandards;
  preparedBoxes?: PreparedWallBoxes;
  slots?: number;
}): Float32Array {
  const slots = Math.max(180, Math.round(opts.slots ?? CAMERA_WALL_LUT_SLOTS));
  const maxRangeMm = Math.max(300, opts.rangeMm);
  const boxes = opts.preparedBoxes ?? prepareWallBoxes(opts.walls, opts.standards);
  const lut = new Float32Array(slots);

  for (let i = 0; i < slots; i++) {
    const worldAngle = (i / slots) * TWO_PI;
    const dx = Math.sin(worldAngle);
    const dy = Math.cos(worldAngle);
    lut[i] = clipRayToWallsMm(
      opts.originMm,
      dx,
      dy,
      maxRangeMm,
      opts.walls,
      opts.standards,
      boxes
    );
  }
  return lut;
}

/**
 * 按任意连续弧度从全周极坐标墙体距离表做周期线性插值（彻底消除 1° 阶梯量化跳动）。
 */
export function sampleCameraWallDistanceMm(lut: Float32Array, worldAngleRad: number): number {
  const slots = lut.length;
  if (slots === 0) return 0;
  let wrapped = worldAngleRad % TWO_PI;
  if (wrapped < 0) wrapped += TWO_PI;
  const exactIdx = (wrapped / TWO_PI) * slots;
  const i0 = Math.floor(exactIdx) % slots;
  const i1 = i0 + 1 < slots ? i0 + 1 : 0;
  const frac = exactIdx - Math.floor(exactIdx);
  return lut[i0] + (lut[i1] - lut[i0]) * frac;
}

export interface CameraFovDynamicBuffers {
  segments: number;
  sectorGeo: THREE.BufferGeometry;
  sectorPosAttr: THREE.BufferAttribute;
  sectorUvAttr: THREE.BufferAttribute;
  coneGeo: THREE.BufferGeometry;
  conePosAttr: THREE.BufferAttribute;
  clippedRadiiM: Float32Array;
  boundaryXM: Float32Array;
  boundaryZM: Float32Array;
}

export interface CameraOptics {
  sectorMesh: THREE.Mesh;
  sectorMat: THREE.ShaderMaterial;
  arc: THREE.LineSegments;
  arcMat: THREE.LineBasicMaterial;
  podMat: THREE.MeshBasicMaterial;
}

export function updateCameraOptics(
  rig: CameraOptics, power: number, alert: boolean, daylight: boolean, elapsed: number
) {
  const active = power >= 0.01;
  rig.sectorMesh.visible = rig.arc.visible = rig.podMat.visible = active;
  if (!active) return;
  const pulse = alert ? 0.75 + 0.25 * Math.sin(elapsed * 9) : 1;
  const uniforms = rig.sectorMat.uniforms;
  uniforms.uTime.value = elapsed;
  uniforms.uIntensity.value = power * pulse * (alert ? 1.65 : daylight ? 0.85 : 0.58);
  uniforms.uColorA.value.setHex(alert ? 0xff6958 : 0xa9e6de).convertLinearToSRGB();
  rig.arcMat.color.setHex(alert ? 0xff725f : daylight ? 0x287978 : 0x9ad6d4);
  rig.arcMat.opacity = power * pulse * (alert ? 0.78 : 0.36);
  rig.podMat.color.copy(rig.arcMat.color);
  rig.podMat.opacity = power * pulse * 0.84;
}

/**
 * 预分配固定顶点数 DynamicDrawUsage 的光学扇面与地面弧线 BufferGeometry。
 * 整个巡航生命周期内仅原地修改 TypedArray 並置 needsUpdate = true，0 new BufferGeometry / 0 dispose。
 */
export function createCameraFovDynamicBuffers(
  maxRangeMm: number,
  podY: number,
  segments = CAMERA_FOV_ARC_SEGMENTS
): CameraFovDynamicBuffers {
  const segCount = Math.max(8, Math.round(segments));
  const maxRangeM = Math.max(0.8, maxRangeMm / 1000);

  // 1. 扇区三角面：segCount 个三角形 = segCount * 3 顶点
  const sectorVertCount = segCount * 3;
  const sectorPosArr = new Float32Array(sectorVertCount * 3);
  const sectorUvArr = new Float32Array(sectorVertCount * 2);
  const sectorNormArr = new Float32Array(sectorVertCount * 3);
  for (let i = 0; i < sectorVertCount; i++) {
    sectorNormArr[i * 3 + 1] = 1;
  }
  const sectorPosAttr = new THREE.BufferAttribute(sectorPosArr, 3);
  sectorPosAttr.setUsage(THREE.DynamicDrawUsage);
  const sectorUvAttr = new THREE.BufferAttribute(sectorUvArr, 2);
  sectorUvAttr.setUsage(THREE.DynamicDrawUsage);

  const sectorGeo = new THREE.BufferGeometry();
  sectorGeo.setAttribute('position', sectorPosAttr);
  sectorGeo.setAttribute('uv', sectorUvAttr);
  sectorGeo.setAttribute('normal', new THREE.BufferAttribute(sectorNormArr, 3));
  sectorGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.max(maxRangeM, podY) + 0.5);

  const conePosArr = new Float32Array(segCount * 2 * 3);
  const conePosAttr = new THREE.BufferAttribute(conePosArr, 3);
  conePosAttr.setUsage(THREE.DynamicDrawUsage);

  const coneGeo = new THREE.BufferGeometry();
  coneGeo.setAttribute('position', conePosAttr);
  const arcColors = new THREE.Float32BufferAttribute(new Float32Array(segCount * 2 * 4), 4);
  for (let vertex = 0; vertex < arcColors.count; vertex++) {
    const phase = Math.ceil(vertex / 2) / segCount;
    arcColors.setXYZW(vertex, 1, 1, 1, Math.sin(phase * Math.PI) ** 2);
  }
  coneGeo.setAttribute('color', arcColors);
  coneGeo.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0, podY * 0.5, 0),
    Math.hypot(maxRangeM, podY) + 0.5
  );

  return {
    segments: segCount,
    sectorGeo,
    sectorPosAttr,
    sectorUvAttr,
    coneGeo,
    conePosAttr,
    clippedRadiiM: new Float32Array(segCount + 1),
    boundaryXM: new Float32Array(segCount + 1),
    boundaryZM: new Float32Array(segCount + 1),
  };
}

/**
 * 按连续平滑弧度 worldYawRad 原地更新摄像头扇面与地面弧线顶点缓冲（零堆分配、零几何体重建）。
 */
export function updateCameraFovBuffersInPlace(
  buffers: CameraFovDynamicBuffers,
  lut: Float32Array,
  worldYawRad: number,
  fovDeg: number,
  rangeMm: number,
  podY: number,
  sectorY: number
): void {
  const segCount = buffers.segments;
  const clampedFov = clamp(fovDeg, 10, 170);
  const halfFov = (clampedFov * Math.PI) / 360;
  const stepAngle = (2 * halfFov) / segCount;

  const radiiM = buffers.clippedRadiiM;
  const bxArr = buffers.boundaryXM;
  const bzArr = buffers.boundaryZM;

  for (let i = 0; i <= segCount; i++) {
    const worldA = worldYawRad - halfFov + stepAngle * i;
    const distMm = sampleCameraWallDistanceMm(lut, worldA);
    const distM = Math.min(distMm, rangeMm) * 0.001;
    radiiM[i] = distM;
    bxArr[i] = Math.sin(worldA) * distM;
    bzArr[i] = Math.cos(worldA) * distM;
  }

  // 1. 原地写入扇区三角面 position + uv
  const sectorPos = buffers.sectorPosAttr.array as Float32Array;
  const sectorUv = buffers.sectorUvAttr.array as Float32Array;
  const invSeg = 1 / segCount;

  let pOff = 0;
  let uvOff = 0;
  for (let i = 0; i < segCount; i++) {
    const ax = bxArr[i];
    const az = bzArr[i];
    const bx = bxArr[i + 1];
    const bz = bzArr[i + 1];

    const ua = i * invSeg;
    const ub = (i + 1) * invSeg;

    sectorPos[pOff++] = 0;
    sectorPos[pOff++] = podY - sectorY;
    sectorPos[pOff++] = 0;
    sectorPos[pOff++] = ax;
    sectorPos[pOff++] = 0;
    sectorPos[pOff++] = az;
    sectorPos[pOff++] = bx;
    sectorPos[pOff++] = 0;
    sectorPos[pOff++] = bz;

    sectorUv[uvOff++] = 0.5;
    sectorUv[uvOff++] = 0;
    sectorUv[uvOff++] = ua;
    sectorUv[uvOff++] = 1;
    sectorUv[uvOff++] = ub;
    sectorUv[uvOff++] = 1;
  }
  buffers.sectorPosAttr.needsUpdate = true;
  buffers.sectorUvAttr.needsUpdate = true;

  const conePos = buffers.conePosAttr.array as Float32Array;
  let cOff = 0;
  const arcY = sectorY + 0.001;
  for (let i = 0; i < segCount; i++) {
    conePos[cOff++] = bxArr[i];
    conePos[cOff++] = arcY;
    conePos[cOff++] = bzArr[i];
    conePos[cOff++] = bxArr[i + 1];
    conePos[cOff++] = arcY;
    conePos[cOff++] = bzArr[i + 1];
  }
  buffers.conePosAttr.needsUpdate = true;
}

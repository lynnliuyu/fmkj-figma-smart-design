import * as THREE from 'three';
import { clamp } from '../core/geometryUtils';
import type { ResidentialStandards, Vec2Mm, WallSpec } from '../core/types';
import { clipRayToWallsMm, prepareWallBoxes } from './visibilityGeometry';

export type PreparedWallBoxes = ReturnType<typeof prepareWallBoxes>;
export const CAMERA_WALL_LUT_SLOTS = 720;
export const CAMERA_FOV_ARC_SEGMENTS = 36;
const TWO_PI = Math.PI * 2;

export function buildCameraWallDistanceLut(opts: {
  originMm: Vec2Mm; rangeMm: number; walls: readonly WallSpec[];
  standards?: ResidentialStandards; preparedBoxes?: PreparedWallBoxes; slots?: number;
}): Float32Array {
  const slots = Math.max(180, Math.round(opts.slots ?? CAMERA_WALL_LUT_SLOTS));
  const maxRangeMm = Math.max(300, opts.rangeMm);
  const boxes = opts.preparedBoxes ?? prepareWallBoxes(opts.walls, opts.standards);
  const lut = new Float32Array(slots);
  for (let i = 0; i < slots; i++) {
    const a = (i / slots) * TWO_PI;
    lut[i] = clipRayToWallsMm(opts.originMm, Math.sin(a), Math.cos(a), maxRangeMm, opts.walls, opts.standards, boxes);
  }
  return lut;
}

export function sampleCameraWallDistanceMm(lut: Float32Array, worldAngleRad: number): number {
  const slots = lut.length;
  if (slots === 0) return 0;
  let wrapped = worldAngleRad % TWO_PI;
  if (wrapped < 0) wrapped += TWO_PI;
  const exactIdx = (wrapped / TWO_PI) * slots;
  const i0 = Math.floor(exactIdx) % slots;
  const i1 = i0 + 1 < slots ? i0 + 1 : 0;
  return lut[i0] + (lut[i1] - lut[i0]) * (exactIdx - Math.floor(exactIdx));
}

export interface CameraFovDynamicBuffers {
  segments: number;
  sectorGeo: THREE.BufferGeometry;
  sectorPosAttr: THREE.BufferAttribute;
  sectorUvAttr: THREE.BufferAttribute;
  coneGeo: THREE.BufferGeometry;
  conePosAttr: THREE.BufferAttribute;
  boundaryXM: Float32Array;
  boundaryZM: Float32Array;
}

export interface CameraOptics {
  sectorMesh: THREE.Mesh; sectorMat: THREE.ShaderMaterial;
  arc: THREE.LineSegments; arcMat: THREE.LineBasicMaterial; podMat: THREE.MeshBasicMaterial;
}

export function updateCameraOptics(rig: CameraOptics, power: number, alert: boolean, daylight: boolean, elapsed: number) {
  const active = power >= 0.01;
  rig.sectorMesh.visible = rig.arc.visible = rig.podMat.visible = active;
  if (!active) return;
  const pulse = alert ? 0.75 + 0.25 * Math.sin(elapsed * 9) : 1;
  const u = rig.sectorMat.uniforms;
  u.uTime.value = elapsed;
  u.uIntensity.value = power * pulse * (alert ? 1.65 : daylight ? 0.85 : 0.58);
  u.uColorA.value.setHex(alert ? 0xff6958 : 0xa9e6de).convertLinearToSRGB();
  rig.arcMat.color.setHex(alert ? 0xff725f : daylight ? 0x287978 : 0x9ad6d4);
  rig.arcMat.opacity = power * pulse * (alert ? 0.78 : 0.36);
  rig.podMat.color.copy(rig.arcMat.color);
  rig.podMat.opacity = power * pulse * 0.84;
}

export function createCameraFovDynamicBuffers(maxRangeMm: number, podY: number, segments = CAMERA_FOV_ARC_SEGMENTS): CameraFovDynamicBuffers {
  const segCount = Math.max(8, Math.round(segments));
  const maxRangeM = Math.max(0.8, maxRangeMm / 1000);
  const sectorVerts = segCount * 3;
  const sectorNorms = new Float32Array(sectorVerts * 3);
  for (let i = 0; i < sectorVerts; i++) sectorNorms[i * 3 + 1] = 1;
  const sectorPosAttr = new THREE.BufferAttribute(new Float32Array(sectorVerts * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const sectorUvAttr = new THREE.BufferAttribute(new Float32Array(sectorVerts * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const sectorGeo = new THREE.BufferGeometry();
  sectorGeo.setAttribute('position', sectorPosAttr);
  sectorGeo.setAttribute('uv', sectorUvAttr);
  sectorGeo.setAttribute('normal', new THREE.BufferAttribute(sectorNorms, 3));
  sectorGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.max(maxRangeM, podY) + 0.5);

  const conePosAttr = new THREE.BufferAttribute(new Float32Array(segCount * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const coneGeo = new THREE.BufferGeometry();
  coneGeo.setAttribute('position', conePosAttr);
  const arcColors = new THREE.Float32BufferAttribute(new Float32Array(segCount * 8), 4);
  for (let v = 0; v < arcColors.count; v++) arcColors.setXYZW(v, 1, 1, 1, Math.sin((Math.ceil(v / 2) / segCount) * Math.PI) ** 2);
  coneGeo.setAttribute('color', arcColors);
  coneGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, podY * 0.5, 0), Math.hypot(maxRangeM, podY) + 0.5);

  return {
    segments: segCount, sectorGeo, sectorPosAttr, sectorUvAttr, coneGeo, conePosAttr,
    boundaryXM: new Float32Array(segCount + 1), boundaryZM: new Float32Array(segCount + 1),
  };
}

export function updateCameraFovBuffersInPlace(
  buffers: CameraFovDynamicBuffers, lut: Float32Array, worldYawRad: number,
  fovDeg: number, rangeMm: number, podY: number, sectorY: number,
): void {
  const segCount = buffers.segments;
  const halfFov = (clamp(fovDeg, 10, 170) * Math.PI) / 360;
  const step = (2 * halfFov) / segCount;
  const { boundaryXM: bxArr, boundaryZM: bzArr } = buffers;
  for (let i = 0; i <= segCount; i++) {
    const a = worldYawRad - halfFov + step * i;
    const distM = Math.min(sampleCameraWallDistanceMm(lut, a), rangeMm) * 0.001;
    bxArr[i] = Math.sin(a) * distM;
    bzArr[i] = Math.cos(a) * distM;
  }
  const sectorPos = buffers.sectorPosAttr.array as Float32Array;
  const sectorUv = buffers.sectorUvAttr.array as Float32Array;
  const conePos = buffers.conePosAttr.array as Float32Array;
  const invSeg = 1 / segCount, topY = podY - sectorY, arcY = sectorY + 0.001;
  let pOff = 0, uvOff = 0, cOff = 0;
  for (let i = 0; i < segCount; i++) {
    const ax = bxArr[i], az = bzArr[i], bx = bxArr[i + 1], bz = bzArr[i + 1];
    sectorPos[pOff++] = 0; sectorPos[pOff++] = topY; sectorPos[pOff++] = 0;
    sectorPos[pOff++] = ax; sectorPos[pOff++] = 0; sectorPos[pOff++] = az;
    sectorPos[pOff++] = bx; sectorPos[pOff++] = 0; sectorPos[pOff++] = bz;
    sectorUv[uvOff++] = 0.5; sectorUv[uvOff++] = 0;
    sectorUv[uvOff++] = i * invSeg; sectorUv[uvOff++] = 1;
    sectorUv[uvOff++] = (i + 1) * invSeg; sectorUv[uvOff++] = 1;
    conePos[cOff++] = ax; conePos[cOff++] = arcY; conePos[cOff++] = az;
    conePos[cOff++] = bx; conePos[cOff++] = arcY; conePos[cOff++] = bz;
  }
  buffers.sectorPosAttr.needsUpdate = true;
  buffers.sectorUvAttr.needsUpdate = true;
  buffers.conePosAttr.needsUpdate = true;
}

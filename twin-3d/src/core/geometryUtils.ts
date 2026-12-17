import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { WhiteMaterialRole, WhiteModelMaterials } from './types';

export const MM_TO_M = 0.001;

/** `wallBuilder.ts` 全高实体墙俯视模式下的视觉顶面封顶高度 (mm)，保证贴墙顶摄像头顶盘与渲染墙顶 0mm 齐平不浮空 */
export const RENDERED_FULL_WALL_MAX_HEIGHT_MM = 2680;

export function mm(value: number): number {
  return value * MM_TO_M;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Number.isNaN(edge0) || Number.isNaN(edge1) || Number.isNaN(x)) return Number.NaN;
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export interface BoxPartOptions {
  w: number;
  h: number;
  d: number;
  x?: number;
  y?: number;
  z?: number;
  role?: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges?: boolean;
  subtleEdges?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  edgeThresholdDeg?: number;
  radiusMm?: number;
}

const SOFT_ROUNDED_ROLES = new Set<WhiteMaterialRole>(['furnitureSoft']);

export function makeBoxPart(opts: BoxPartOptions): THREE.Mesh {
  const role = opts.role ?? 'furniture';
  const minDim = Math.min(opts.w, opts.h, opts.d);
  let radiusMm = opts.radiusMm ?? 0;
  if (opts.radiusMm === undefined && SOFT_ROUNDED_ROLES.has(role) && minDim >= 28) {
    radiusMm = Math.min(72, Math.max(8, minDim * 0.34));
  }
  const safeRadiusMm = Math.min(radiusMm, minDim * 0.45);
  const geo: THREE.BufferGeometry =
    safeRadiusMm >= 3
      ? new RoundedBoxGeometry(mm(opts.w), mm(opts.h), mm(opts.d), 1, mm(safeRadiusMm))
      : new THREE.BoxGeometry(mm(opts.w), mm(opts.h), mm(opts.d));

  const mesh = new THREE.Mesh(geo, opts.materials.get(role));
  mesh.position.set(mm(opts.x ?? 0), mm(opts.y ?? 0), mm(opts.z ?? 0));
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  if (opts.edges !== false) {
    addEdgeLines(mesh, opts.subtleEdges ? opts.materials.edgeLineSubtle : opts.materials.edgeLine, opts.edgeThresholdDeg ?? 28);
  }
  return mesh;
}

export interface CylinderPartOptions {
  radiusTop: number;
  radiusBottom?: number;
  height: number;
  radialSegments?: number;
  x?: number;
  y?: number;
  z?: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  role?: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges?: boolean;
  subtleEdges?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

export function makeCylinderPart(opts: CylinderPartOptions): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(
    mm(opts.radiusTop),
    mm(opts.radiusBottom ?? opts.radiusTop),
    mm(opts.height),
    Math.max(6, Math.min(14, opts.radialSegments ?? 10))
  );
  const mesh = new THREE.Mesh(geo, opts.materials.get(opts.role ?? 'furniture'));
  mesh.position.set(mm(opts.x ?? 0), mm(opts.y ?? 0), mm(opts.z ?? 0));
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  if (opts.edges !== false) {
    addEdgeLines(mesh, opts.subtleEdges ? opts.materials.edgeLineSubtle : opts.materials.edgeLine, 32);
  }
  return mesh;
}

export function addEdgeLines(
  mesh: THREE.Mesh,
  material: THREE.LineBasicMaterial,
  thresholdAngle = 28
): THREE.LineSegments {
  const line = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, thresholdAngle), material);
  line.userData.isEdgeLine = true;
  line.renderOrder = 2;
  mesh.add(line);
  return line;
}

export function addFourLegs(
  group: THREE.Group,
  widthMm: number,
  depthMm: number,
  legHeightMm: number,
  legSizeMm: number,
  insetMm: number,
  materials: WhiteModelMaterials,
  opts?: { zOrigin?: 'back' | 'center'; role?: WhiteMaterialRole; round?: boolean }
): void {
  const isBack = (opts?.zOrigin ?? 'back') === 'back';
  const xOff = Math.max(0, widthMm / 2 - insetMm - legSizeMm / 2);
  const zFront = (isBack ? depthMm : depthMm / 2) - insetMm - legSizeMm / 2;
  const zBack = (isBack ? 0 : -depthMm / 2) + insetMm + legSizeMm / 2;
  for (const [lx, lz] of [[-xOff, zBack], [xOff, zBack], [-xOff, zFront], [xOff, zFront]] as const) {
    group.add(
      makeCylinderPart({
        radiusTop: legSizeMm / 2,
        radiusBottom: legSizeMm * 0.42,
        height: legHeightMm,
        radialSegments: 10,
        x: lx,
        y: legHeightMm / 2,
        z: lz,
        role: opts?.role ?? 'metal',
        materials,
        subtleEdges: true,
      })
    );
  }
}

export function disposeObjectGeometries(root: THREE.Object3D): void {
  const visit = (obj: THREE.Object3D): void => {
    if (obj.userData?.isGlbAsset === true) return;
    if ('geometry' in obj && obj.geometry && typeof (obj.geometry as THREE.BufferGeometry).dispose === 'function') {
      (obj.geometry as THREE.BufferGeometry).dispose();
    }
    for (let i = 0; i < obj.children.length; i++) visit(obj.children[i]);
  };
  visit(root);
}

export type EmbeddedStripZone = 'bed_headboard' | 'cabinet_under' | 'tv_backdrop';

export interface EmbeddedLedChannelOptions {
  length: number;
  x?: number;
  y?: number;
  z?: number;
  vertical?: boolean;
  rotY?: number;
  facing?: 'down' | 'up' | 'front' | 'back';
  channelWidthMm?: number;
  channelDepthMm?: number;
  zone: EmbeddedStripZone;
  materials: WhiteModelMaterials;
}

export function addEmbeddedLedChannel(group: THREE.Group, opts: EmbeddedLedChannelOptions): THREE.Group | null {
  const len = opts.length;
  if (len < 80) return null;

  const isVert = Boolean(opts.vertical);
  const facing = opts.facing ?? (isVert ? 'front' : 'down');
  const chW = opts.channelWidthMm ?? 16;
  const chD = opts.channelDepthMm ?? 10;
  const diffLen = Math.max(40, len - 8);
  const diffW = Math.max(6, chW - 4);
  const diffD = Math.max(5, chD - 2.5);
  const protrude = 2.4;

  const holder = new THREE.Group();
  holder.name = `embedded_led_${opts.zone}`;
  holder.position.set(mm(opts.x ?? 0), mm(opts.y ?? 0), mm(opts.z ?? 0));
  if (opts.rotY) holder.rotation.y = opts.rotY;

  let hW = len, hH = chD, hD = chW;
  let dW = diffLen, dH = diffD, dD = diffW;
  let dOffX = 0, dOffY = 0, dOffZ = 0;

  if (isVert) {
    hH = len; dH = diffLen;
    if (facing === 'front' || facing === 'back') {
      hW = chW; hD = chD; dW = diffW; dD = diffD;
      dOffZ = facing === 'front' ? protrude : -protrude;
    } else {
      hW = chD; hD = chW; dW = diffD; dD = diffW;
      dOffX = facing === 'up' ? protrude : -protrude;
    }
  } else if (facing === 'front' || facing === 'back') {
    hH = chW; hD = chD; dH = diffW; dD = diffD;
    dOffZ = facing === 'front' ? protrude : -protrude;
  } else {
    dOffY = facing === 'up' ? protrude : -protrude;
  }

  const housingMesh = new THREE.Mesh(new THREE.BoxGeometry(mm(hW), mm(hH), mm(hD)), opts.materials.get('metal'));
  housingMesh.castShadow = false;
  housingMesh.receiveShadow = false;
  housingMesh.renderOrder = 3;
  housingMesh.userData.isEmbeddedLightHousing = true;
  housingMesh.userData.embeddedStripZone = opts.zone;
  holder.add(housingMesh);

  const diffuserMesh = new THREE.Mesh(new THREE.BoxGeometry(mm(dW), mm(dH), mm(dD)), opts.materials.get('mep'));
  diffuserMesh.position.set(mm(dOffX), mm(dOffY), mm(dOffZ));
  diffuserMesh.castShadow = false;
  diffuserMesh.receiveShadow = false;
  diffuserMesh.renderOrder = 3;
  diffuserMesh.userData.isEmbeddedLightStrip = true;
  diffuserMesh.userData.embeddedStripZone = opts.zone;
  holder.add(diffuserMesh);

  group.add(holder);
  return holder;
}

import * as THREE from 'three';
import { mm } from './geometryUtils';
import { EXTERNAL_BLENDER_PACK_URL_PREFIX, getSharedGlbLoader } from './glbAdapter';

export type OpeningGlbKind = 'entry_door' | 'interior_door' | 'sliding_door';

export const OPENING_GLB_URLS: Readonly<Record<OpeningGlbKind, string>> = {
  entry_door: `${EXTERNAL_BLENDER_PACK_URL_PREFIX}smart_entry_door_lock.glb`,
  interior_door: `${EXTERNAL_BLENDER_PACK_URL_PREFIX}interior_flush_door.glb`,
  sliding_door: `${EXTERNAL_BLENDER_PACK_URL_PREFIX}panoramic_sliding_window.glb`,
};

export type OpeningGlbRawLoader = (url: string) => Promise<THREE.Group>;

interface OpeningGlbPart {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  isGlass: boolean;
  isEmissive: boolean;
  preservesVertexColors: boolean;
}

export interface OpeningGlbPrototype {
  kind: OpeningGlbKind;
  url: string;
  nativeSize: THREE.Vector3;
  leafBounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
  frameParts: OpeningGlbPart[];
  leafParts: OpeningGlbPart[];
}

export interface OpeningGlbMountOptions {
  kind: OpeningGlbKind;
  openingId: string;
  fixture: THREE.Group;
  frameContainer: THREE.Group;
  pivot?: THREE.Group | null;
  smartLockBody?: THREE.Group | null;
  fallbackFrameNodes: THREE.Object3D[];
  fallbackLeafNodes: THREE.Object3D[];
  widthMm: number;
  heightMm: number;
  wallThicknessMm: number;
  casingDepthMm: number;
  zCenterMm: number;
  dirFromHinge?: 1 | -1;
  swingSign?: 1 | -1;
  selectMeta?: Record<string, unknown>;
}

const prototypeCache = new Map<OpeningGlbKind, Promise<OpeningGlbPrototype>>();
let customRawLoader: OpeningGlbRawLoader | null = null;
const pendingMountPromises = new Set<Promise<boolean>>();

/** Override raw GLB loader (used by unit tests to inject synthetic/local prototypes). */
export function setOpeningGlbRawLoader(loader: OpeningGlbRawLoader | null): void {
  customRawLoader = loader;
}

/** Clear cached opening GLB prototypes (for unit test isolation). */
export function clearOpeningGlbCacheForTests(): void {
  prototypeCache.clear();
  pendingMountPromises.clear();
}

/** Wait for all currently scheduled opening GLB mounts to settle (handy for tests). */
export async function flushPendingOpeningGlbMounts(): Promise<void> {
  while (pendingMountPromises.size > 0) {
    const batch = Array.from(pendingMountPromises);
    await Promise.allSettled(batch);
  }
}

/** Returns true when async opening GLB enhancement should be scheduled. */
export function canScheduleOpeningGlbUpgrade(): boolean {
  if (customRawLoader !== null) return true;
  return typeof window !== 'undefined' && typeof fetch === 'function';
}

function loadRawOpeningGlb(url: string): Promise<THREE.Group> {
  if (customRawLoader) return customRawLoader(url);
  return new Promise<THREE.Group>((resolve, reject) => {
    const loader = getSharedGlbLoader();
    loader.load(
      url,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err instanceof Error ? err : new Error(`Failed to load opening GLB: ${url}`))
    );
  });
}

function computeUniformVertexColor(geo: THREE.BufferGeometry): THREE.Color | null {
  const colAttr = geo.getAttribute('color');
  if (!colAttr || colAttr.count === 0) return null;
  const r0 = colAttr.getX(0), g0 = colAttr.getY(0), b0 = colAttr.getZ(0);
  let sumR = 0, sumG = 0, sumB = 0;
  let maxDiff = 0;
  for (let i = 0; i < colAttr.count; i++) {
    const r = colAttr.getX(i), g = colAttr.getY(i), b = colAttr.getZ(i);
    sumR += r; sumG += g; sumB += b;
    maxDiff = Math.max(maxDiff, Math.abs(r - r0), Math.abs(g - g0), Math.abs(b - b0));
  }
  if (maxDiff > 0.045) return null;
  return new THREE.Color(sumR / colAttr.count, sumG / colAttr.count, sumB / colAttr.count);
}

function tuneOpeningMaterial(
  sourceMat: THREE.Material,
  kind: OpeningGlbKind,
  partGeo: THREE.BufferGeometry,
  isLeafPart: boolean
): {
  material: THREE.Material;
  isGlass: boolean;
  isEmissive: boolean;
  preservesVertexColors: boolean;
} {
  const name = (sourceMat.name || '').toLowerCase();
  const cloned = sourceMat.clone();
  let isGlass = false;
  let isEmissive = false;
  const hasColorAttr = Boolean(partGeo.getAttribute('color'));
  let preservesVertexColors = false;

  if (cloned instanceof THREE.MeshStandardMaterial) {
    if (cloned.map) cloned.map.colorSpace = THREE.SRGBColorSpace;
    if (cloned.emissiveMap) cloned.emissiveMap.colorSpace = THREE.SRGBColorSpace;

    const phys = cloned as THREE.MeshPhysicalMaterial;
    const hasTransmission = typeof phys.transmission === 'number' && phys.transmission > 0;
    isGlass = kind === 'sliding_door' && (name.includes('glass') || hasTransmission || cloned.transparent);

    const emissiveLum =
      cloned.emissive.r * 0.2126 + cloned.emissive.g * 0.7152 + cloned.emissive.b * 0.0722;
    const isSelfEmissive = name.includes('emissive') || (emissiveLum > 0.05 && (cloned.emissiveIntensity ?? 1) > 0.35);

    if (isGlass) {
      // Strip KHR_materials_transmission to prevent an extra full-scene transmission render pass (#689).
      if ('transmission' in phys) phys.transmission = 0;
      if ('thickness' in phys) phys.thickness = 0;
      cloned.transparent = true;
      cloned.opacity = 0.16;
      cloned.depthWrite = false;
      cloned.roughness = 0.05;
      cloned.metalness = 0.08;
      cloned.color.setHex(0xe2f2f8);
      cloned.envMapIntensity = 1.35;
      if ('clearcoat' in phys) {
        phys.clearcoat = 1.0;
        phys.clearcoatRoughness = 0.04;
      }
      cloned.vertexColors = false;
      cloned.side = THREE.FrontSide;
      cloned.needsUpdate = true;
    } else if (isSelfEmissive) {
      isEmissive = true;
      cloned.color.setHex(0xc8ecff);
      cloned.emissive.setHex(0x7dd3fc);
      cloned.emissiveIntensity = Math.max(cloned.emissiveIntensity || 1.35, 1.35);
      cloned.roughness = 0.24;
      cloned.metalness = 0.05;
      cloned.vertexColors = false;
      cloned.userData.dynamicEmissive = true;
      cloned.needsUpdate = true;
    } else {
      // Fold near-uniform COLOR_0 into material.color on interior doors so stationary_openings_batch merges cleanly with 0 color loss.
      const uniformVCol = hasColorAttr ? computeUniformVertexColor(partGeo) : null;
      if (uniformVCol && (kind === 'interior_door' || isLeafPart)) {
        cloned.color.multiply(uniformVCol);
        cloned.vertexColors = false;
        partGeo.deleteAttribute('color');
        preservesVertexColors = false;
      } else if (hasColorAttr) {
        cloned.vertexColors = true;
        preservesVertexColors = true;
      } else {
        cloned.vertexColors = false;
      }

      const isMetal = name.includes('metal') || name.includes('frame') || cloned.metalness >= 0.45;
      cloned.envMapIntensity = isMetal ? 1.15 : 0.72;
      if (kind === 'interior_door' && name.includes('wood')) {
        cloned.roughness = Math.max(cloned.roughness ?? 0.5, 0.46);
        cloned.envMapIntensity = 0.58;
      }
      // If a mesh has aoMap on channel 1 but will be merged by stationary_openings_batch (which drops uv1), keep aoMap only when uv1 stays intact.
      if (kind === 'interior_door' && isLeafPart && cloned.aoMap) {
        cloned.aoMap = null;
      }
      cloned.side = THREE.FrontSide;
      cloned.needsUpdate = true;
    }
  }

  cloned.userData.sharedCachedMaterial = true;
  cloned.userData.openingGlbMaterial = kind;
  return { material: cloned, isGlass, isEmissive, preservesVertexColors };
}

type TriPredicate = (
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number
) => boolean;

function buildTransformedSplitGeometry(
  srcGeo: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4,
  isLeafTri: TriPredicate,
  mirrorLeafBackTri?: TriPredicate
): { frameGeo: THREE.BufferGeometry | null; leafGeo: THREE.BufferGeometry | null } {
  const posAttr = srcGeo.getAttribute('position');
  if (!posAttr || posAttr.count < 3) return { frameGeo: null, leafGeo: null };
  const normAttr = srcGeo.getAttribute('normal');
  const uvAttr = srcGeo.getAttribute('uv');
  const uv1Attr = srcGeo.getAttribute('uv1') ?? srcGeo.getAttribute('uv2');
  const colorAttr = srcGeo.getAttribute('color');
  const indexAttr = srcGeo.index;
  const vertTotal = indexAttr ? indexAttr.count : posAttr.count;
  if (vertTotal < 3) return { frameGeo: null, leafGeo: null };

  const normalMat = new THREE.Matrix3().getNormalMatrix(worldMatrix);
  const flipWinding = worldMatrix.determinant() < 0;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const n0 = new THREE.Vector3();
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();

  const framePos: number[] = [];
  const frameNorm: number[] = [];
  const frameUv: number[] = [];
  const frameUv1: number[] = [];
  const frameCol: number[] = [];
  const leafPos: number[] = [];
  const leafNorm: number[] = [];
  const leafUv: number[] = [];
  const leafUv1: number[] = [];
  const leafCol: number[] = [];

  const hasNorm = Boolean(normAttr && normAttr.count >= posAttr.count);
  const hasUv = Boolean(uvAttr && uvAttr.count >= posAttr.count);
  const hasUv1 = Boolean(uv1Attr && uv1Attr.count >= posAttr.count);
  const hasColor = Boolean(colorAttr && colorAttr.count >= posAttr.count);

  const pushTri = (
    pArr: number[], nArr: number[], uArr: number[], u1Arr: number[], cArr: number[],
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    nax: number, nay: number, naz: number,
    nbx: number, nby: number, nbz: number,
    ncx: number, ncy: number, ncz: number,
    ua: number, va: number, ub: number, vb: number, uc: number, vc: number,
    u1a: number, v1a: number, u1b: number, v1b: number, u1c: number, v1c: number,
    ra: number, ga: number, ba: number, rb: number, gb: number, bb: number, rc: number, gc: number, bc: number
  ) => {
    pArr.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    if (hasNorm) nArr.push(nax, nay, naz, nbx, nby, nbz, ncx, ncy, ncz);
    if (hasUv) uArr.push(ua, va, ub, vb, uc, vc);
    if (hasUv1) u1Arr.push(u1a, v1a, u1b, v1b, u1c, v1c);
    if (hasColor) cArr.push(ra, ga, ba, rb, gb, bb, rc, gc, bc);
  };

  for (let i = 0; i + 2 < vertTotal; i += 3) {
    const i0 = indexAttr ? indexAttr.getX(i) : i;
    const i1 = indexAttr ? indexAttr.getX(flipWinding ? i + 2 : i + 1) : (flipWinding ? i + 2 : i + 1);
    const i2 = indexAttr ? indexAttr.getX(flipWinding ? i + 1 : i + 2) : (flipWinding ? i + 1 : i + 2);

    v0.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMatrix);
    v1.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMatrix);
    v2.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMatrix);

    if (hasNorm && normAttr) {
      n0.fromBufferAttribute(normAttr, i0).applyMatrix3(normalMat).normalize();
      n1.fromBufferAttribute(normAttr, i1).applyMatrix3(normalMat).normalize();
      n2.fromBufferAttribute(normAttr, i2).applyMatrix3(normalMat).normalize();
      if (flipWinding) { n0.negate(); n1.negate(); n2.negate(); }
    }

    const ua = hasUv && uvAttr ? uvAttr.getX(i0) : 0;
    const va = hasUv && uvAttr ? uvAttr.getY(i0) : 0;
    const ub = hasUv && uvAttr ? uvAttr.getX(i1) : 0;
    const vb = hasUv && uvAttr ? uvAttr.getY(i1) : 0;
    const uc = hasUv && uvAttr ? uvAttr.getX(i2) : 0;
    const vc = hasUv && uvAttr ? uvAttr.getY(i2) : 0;

    const u1a = hasUv1 && uv1Attr ? uv1Attr.getX(i0) : 0;
    const v1a = hasUv1 && uv1Attr ? uv1Attr.getY(i0) : 0;
    const u1b = hasUv1 && uv1Attr ? uv1Attr.getX(i1) : 0;
    const v1b = hasUv1 && uv1Attr ? uv1Attr.getY(i1) : 0;
    const u1c = hasUv1 && uv1Attr ? uv1Attr.getX(i2) : 0;
    const v1c = hasUv1 && uv1Attr ? uv1Attr.getY(i2) : 0;

    const ra = hasColor && colorAttr ? colorAttr.getX(i0) : 1;
    const ga = hasColor && colorAttr ? colorAttr.getY(i0) : 1;
    const ba = hasColor && colorAttr ? colorAttr.getZ(i0) : 1;
    const rb = hasColor && colorAttr ? colorAttr.getX(i1) : 1;
    const gb = hasColor && colorAttr ? colorAttr.getY(i1) : 1;
    const bb = hasColor && colorAttr ? colorAttr.getZ(i1) : 1;
    const rc = hasColor && colorAttr ? colorAttr.getX(i2) : 1;
    const gc = hasColor && colorAttr ? colorAttr.getY(i2) : 1;
    const bc = hasColor && colorAttr ? colorAttr.getZ(i2) : 1;

    const toLeaf = isLeafTri(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    if (toLeaf) {
      pushTri(
        leafPos, leafNorm, leafUv, leafUv1, leafCol,
        v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z,
        n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z,
        ua, va, ub, vb, uc, vc,
        u1a, v1a, u1b, v1b, u1c, v1c,
        ra, ga, ba, rb, gb, bb, rc, gc, bc
      );
      if (mirrorLeafBackTri?.(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z)) {
        // Mirror across Z=0 with reversed winding (v0, v2, v1) so back-face hardware faces -Z cleanly.
        pushTri(
          leafPos, leafNorm, leafUv, leafUv1, leafCol,
          v0.x, v0.y, -v0.z, v2.x, v2.y, -v2.z, v1.x, v1.y, -v1.z,
          n0.x, n0.y, -n0.z, n2.x, n2.y, -n2.z, n1.x, n1.y, -n1.z,
          ua, va, uc, vc, ub, vb,
          u1a, v1a, u1c, v1c, u1b, v1b,
          ra, ga, ba, rc, gc, bc, rb, gb, bb
        );
      }
    } else {
      pushTri(
        framePos, frameNorm, frameUv, frameUv1, frameCol,
        v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z,
        n0.x, n0.y, n0.z, n1.x, n1.y, n1.z, n2.x, n2.y, n2.z,
        ua, va, ub, vb, uc, vc,
        u1a, v1a, u1b, v1b, u1c, v1c,
        ra, ga, ba, rb, gb, bb, rc, gc, bc
      );
    }
  }

  const finalize = (pos: number[], norm: number[], uv: number[], uv1: number[], col: number[]): THREE.BufferGeometry | null => {
    if (pos.length < 9) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (hasNorm && norm.length === pos.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    else g.computeVertexNormals();
    if (hasUv && uv.length * 3 === pos.length * 2) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (hasUv1 && uv1.length * 3 === pos.length * 2) g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
    if (hasColor && col.length === pos.length) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };

  return {
    frameGeo: finalize(framePos, frameNorm, frameUv, frameUv1, frameCol),
    leafGeo: finalize(leafPos, leafNorm, leafUv, leafUv1, leafCol),
  };
}

function classifyEntryDoorTri(
  matName: string,
  x0: number, y0: number, _z0: number,
  x1: number, y1: number, _z1: number,
  x2: number, y2: number, _z2: number
): boolean {
  const lower = matName.toLowerCase();
  if (lower.includes('armor') || lower.includes('emissive') || lower.includes('bell')) return true;
  // Entry_Metal contains both outer jamb (|x|>=0.45 or y<=0.015 or y>=2.16) and moving leaf inlays/lock camera.
  const maxAbsX = Math.max(Math.abs(x0), Math.abs(x1), Math.abs(x2));
  const minY = Math.min(y0, y1, y2);
  const maxY = Math.max(y0, y1, y2);
  return maxAbsX < 0.45 && minY > 0.015 && maxY < 2.16;
}

function classifyInteriorDoorTri(
  matName: string,
  x0: number, y0: number, _z0: number,
  x1: number, y1: number, _z1: number,
  x2: number, y2: number, _z2: number
): boolean {
  const lower = matName.toLowerCase();
  if (lower.includes('wood') || lower.includes('leaf') || lower.includes('panel')) return true;
  // Door_Metal contains both outer flush frame (|x|>=0.41 or y<=0.02 or y>=2.30) and moving lever handle/rosette.
  const maxAbsX = Math.max(Math.abs(x0), Math.abs(x1), Math.abs(x2));
  const minY = Math.min(y0, y1, y2);
  const maxY = Math.max(y0, y1, y2);
  return maxAbsX < 0.41 && minY > 0.02 && maxY < 2.30;
}

function shouldMirrorEntryHardware(
  _x0: number, _y0: number, z0: number,
  _x1: number, _y1: number, z1: number,
  _x2: number, _y2: number, z2: number
): boolean {
  // Mirror only exterior-face smart lock, keypad, bell ring, camera & metal inlays (z >= 0.032) onto the interior face.
  return Math.min(z0, z1, z2) >= 0.0318;
}

function shouldMirrorInteriorHardware(
  _x0: number, _y0: number, z0: number,
  _x1: number, _y1: number, z1: number,
  _x2: number, _y2: number, z2: number
): boolean {
  // Mirror lever handle & keyhole rosette (z >= 0.022) onto both faces of the flush wood door leaf.
  return Math.min(z0, z1, z2) >= 0.022;
}

function buildPrototypeFromRawScene(kind: OpeningGlbKind, url: string, rawRoot: THREE.Group): OpeningGlbPrototype {
  rawRoot.updateMatrixWorld(true);
  const overallBox = new THREE.Box3().setFromObject(rawRoot);
  const nativeSize = new THREE.Vector3();
  overallBox.getSize(nativeSize);
  if (nativeSize.x < 1e-3) nativeSize.x = kind === 'sliding_door' ? 2.8 : kind === 'interior_door' ? 0.9 : 1.0;
  if (nativeSize.y < 1e-3) nativeSize.y = kind === 'sliding_door' ? 2.4 : kind === 'interior_door' ? 2.35 : 2.2;
  if (nativeSize.z < 1e-3) nativeSize.z = kind === 'sliding_door' ? 0.14 : kind === 'interior_door' ? 0.08 : 0.12;

  // Normalize prototype to center X=0, center Z=0, base Y=0 before splitting.
  const centerX = (overallBox.min.x + overallBox.max.x) * 0.5;
  const centerZ = (overallBox.min.z + overallBox.max.z) * 0.5;
  const minY = overallBox.min.y;
  const normOffset = new THREE.Matrix4().makeTranslation(-centerX, -minY, -centerZ);
  const bakedMatrix = new THREE.Matrix4();

  const frameParts: OpeningGlbPart[] = [];
  const leafParts: OpeningGlbPart[] = [];
  const slabBox = new THREE.Box3();

  rawRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry?.getAttribute('position')) return;
    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (!rawMat) return;

    bakedMatrix.multiplyMatrices(normOffset, obj.matrixWorld);
    const matName = rawMat.name || obj.name || '';

    if (kind === 'sliding_door') {
      const { frameGeo } = buildTransformedSplitGeometry(obj.geometry, bakedMatrix, () => false);
      if (frameGeo) {
        const tuned = tuneOpeningMaterial(rawMat, kind, frameGeo, false);
        frameParts.push({
          name: `glb_${kind}_${obj.name || matName || 'part'}`,
          geometry: frameGeo,
          material: tuned.material,
          isGlass: tuned.isGlass,
          isEmissive: tuned.isEmissive,
          preservesVertexColors: tuned.preservesVertexColors,
        });
      }
      return;
    }

    const isLeafPred: TriPredicate = kind === 'entry_door'
      ? (x0, y0, z0, x1, y1, z1, x2, y2, z2) => classifyEntryDoorTri(matName, x0, y0, z0, x1, y1, z1, x2, y2, z2)
      : (x0, y0, z0, x1, y1, z1, x2, y2, z2) => classifyInteriorDoorTri(matName, x0, y0, z0, x1, y1, z1, x2, y2, z2);

    const mirrorPred: TriPredicate = kind === 'entry_door'
      ? shouldMirrorEntryHardware
      : shouldMirrorInteriorHardware;

    const { frameGeo, leafGeo } = buildTransformedSplitGeometry(obj.geometry, bakedMatrix, isLeafPred, mirrorPred);

    if (frameGeo) {
      const tunedFrame = tuneOpeningMaterial(rawMat, kind, frameGeo, false);
      frameParts.push({
        name: `glb_${kind}_frame_${matName || obj.name || 'part'}`,
        geometry: frameGeo,
        material: tunedFrame.material,
        isGlass: false,
        isEmissive: false,
        preservesVertexColors: tunedFrame.preservesVertexColors,
      });
    }
    if (leafGeo) {
      const tunedLeaf = tuneOpeningMaterial(rawMat, kind, leafGeo, true);
      leafParts.push({
        name: `glb_${kind}_leaf_${matName || obj.name || 'part'}`,
        geometry: leafGeo,
        material: tunedLeaf.material,
        isGlass: false,
        isEmissive: tunedLeaf.isEmissive,
        preservesVertexColors: tunedLeaf.preservesVertexColors,
      });
      const lowerMat = matName.toLowerCase();
      if (
        (kind === 'entry_door' && lowerMat.includes('armor')) ||
        (kind === 'interior_door' && (lowerMat.includes('wood') || lowerMat.includes('leaf')))
      ) {
        if (leafGeo.boundingBox) slabBox.union(leafGeo.boundingBox);
      }
    }
  });

  const defaultLeaf = kind === 'entry_door'
    ? { minX: -0.472, maxX: 0.472, minY: 0.012, maxY: 2.17, minZ: -0.0325, maxZ: 0.0325 }
    : kind === 'interior_door'
      ? { minX: -0.427, maxX: 0.427, minY: 0.006, maxY: 2.327, minZ: -0.0225, maxZ: 0.0225 }
      : { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };

  const leafBounds = !slabBox.isEmpty()
    ? {
        minX: slabBox.min.x,
        maxX: slabBox.max.x,
        minY: slabBox.min.y,
        maxY: slabBox.max.y,
        minZ: kind === 'entry_door' ? Math.max(slabBox.min.z, -0.0325) : Math.max(slabBox.min.z, -0.0225),
        maxZ: kind === 'entry_door' ? Math.min(slabBox.max.z, 0.0325) : Math.min(slabBox.max.z, 0.0225),
      }
    : defaultLeaf;

  return { kind, url, nativeSize, leafBounds, frameParts, leafParts };
}

export function loadOpeningGlbPrototype(kind: OpeningGlbKind): Promise<OpeningGlbPrototype> {
  const existing = prototypeCache.get(kind);
  if (existing) return existing;
  const url = OPENING_GLB_URLS[kind];
  const promise = loadRawOpeningGlb(url)
    .then((raw) => buildPrototypeFromRawScene(kind, url, raw))
    .catch((err) => {
      prototypeCache.delete(kind);
      throw err;
    });
  prototypeCache.set(kind, promise);
  return promise;
}

function findAncestorByName(obj: THREE.Object3D, name: string): THREE.Object3D | null {
  for (let p: THREE.Object3D | null = obj; p; p = p.parent) {
    if (p.name === name) return p;
  }
  return null;
}

function invalidateStaleOpeningsBatchIfNeeded(anchor: THREE.Object3D, removedNodes: THREE.Object3D[]): void {
  const wasBakedToLayer2 = removedNodes.some((node) => {
    let baked = false;
    node.traverse((child) => {
      if (child instanceof THREE.Mesh && (child.layers.mask & (1 << 2)) !== 0) baked = true;
    });
    return baked;
  });
  if (!wasBakedToLayer2) return;

  const archRoot = findAncestorByName(anchor, 'architecture_root');
  const sceneRoot = archRoot?.parent;
  const staleBatch = sceneRoot?.getObjectByName('stationary_openings_batch');
  if (staleBatch) staleBatch.visible = false;
  if (archRoot) {
    archRoot.traverse((obj) => {
      if (obj.userData?.openingPivot !== true) return;
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) child.layers.set(0);
      });
    });
  }
}

function createPartMesh(part: OpeningGlbPart, userData?: Record<string, unknown>): THREE.Mesh {
  const mesh = new THREE.Mesh(part.geometry, part.material);
  mesh.name = part.name;
  // Disable shadow casting on detailed GLB opening meshes to protect #689 DC/shadow budget.
  mesh.castShadow = false;
  mesh.receiveShadow = !part.isGlass && !part.isEmissive;
  mesh.renderOrder = part.isGlass ? 4 : part.isEmissive ? 5 : 3;
  // Keep multi-color COLOR_0 / uv1 static meshes unmerged so settled_static_batch never strips vertex colors or AO uv1.
  mesh.userData = {
    ...(userData ?? {}),
    ...(part.preservesVertexColors ? { keepUnmerged: true } : {}),
  };
  return mesh;
}

function applyMountedGlbPrototype(proto: OpeningGlbPrototype, opts: OpeningGlbMountOptions): boolean {
  const {
    kind, openingId, fixture, frameContainer, pivot, smartLockBody,
    fallbackFrameNodes, fallbackLeafNodes,
    widthMm, heightMm, wallThicknessMm, casingDepthMm, zCenterMm,
    dirFromHinge = 1, swingSign = 1, selectMeta,
  } = opts;

  if (kind === 'sliding_door') {
    if (proto.frameParts.length === 0) return false;
    const scaleX = mm(widthMm) / proto.nativeSize.x;
    const scaleY = mm(heightMm) / proto.nativeSize.y;
    const targetDepthMm = Math.min(Math.max(wallThicknessMm + 16, 78), 140);
    const scaleZ = mm(targetDepthMm) / proto.nativeSize.z;

    const holder = new THREE.Group();
    holder.name = `glb_sliding_window_${openingId}`;
    holder.position.set(0, 0, mm(zCenterMm));
    holder.scale.set(scaleX, scaleY, scaleZ);
    holder.userData = { openingGlbMounted: true, openingGlbKind: kind, openingId };

    for (const part of proto.frameParts) {
      holder.add(createPartMesh(part, { selectableType: 'opening', openingId, openingGlbKind: kind }));
    }

    for (const node of fallbackFrameNodes) {
      node.visible = false;
      node.parent?.remove(node);
    }

    frameContainer.add(holder);
    holder.updateMatrix();
    holder.updateMatrixWorld(true);
    holder.traverse((o) => { o.matrixAutoUpdate = false; });
    fixture.userData.openingGlbMounted = true;
    fixture.userData.openingGlbKind = kind;
    return true;
  }

  // Hinged door (entry_door or interior_door)
  if (proto.frameParts.length === 0 || proto.leafParts.length === 0 || !pivot) return false;

  const scaleX = mm(widthMm) / proto.nativeSize.x;
  const scaleY = mm(heightMm) / proto.nativeSize.y;
  const scaleZ = mm(casingDepthMm) / proto.nativeSize.z;

  const frameHolder = new THREE.Group();
  frameHolder.name = `glb_${kind}_frame_${openingId}`;
  frameHolder.position.set(0, 0, mm(zCenterMm));
  frameHolder.scale.set(scaleX, scaleY, scaleZ);
  frameHolder.userData = { openingGlbMounted: true, openingGlbKind: kind, openingId };

  for (const part of proto.frameParts) {
    frameHolder.add(createPartMesh(part, { selectableType: 'opening', openingId, openingGlbKind: kind }));
  }

  const lb = proto.leafBounds;
  const rawSlabDepthM = Math.max(0.02, lb.maxZ - lb.minZ);
  const maxLeafDepthMm = kind === 'entry_door' ? 48 : 40;
  const leafScaleZ = Math.min(scaleZ, mm(maxLeafDepthMm) / rawSlabDepthM);
  const leafHalfDepthM = rawSlabDepthM * 0.5 * leafScaleZ;
  const hingeOffsetM = Math.abs(lb.minX) * scaleX;
  // Inset leaf width by 0.6% (~3mm each side) for a crisp shadow reveal & zero jamb collision during swing.
  const leafScaleX = scaleX * 0.994;

  pivot.position.x = -dirFromHinge * hingeOffsetM;
  pivot.updateMatrix();

  const leafHolder = new THREE.Group();
  leafHolder.name = `glb_${kind}_leaf_${openingId}`;
  leafHolder.position.set(dirFromHinge * hingeOffsetM, 0, -swingSign * leafHalfDepthM);
  leafHolder.scale.set(dirFromHinge * leafScaleX, scaleY, swingSign * leafScaleZ);
  leafHolder.userData = { ...(selectMeta ?? {}), openingGlbMounted: true, openingGlbKind: kind, openingId };

  for (const part of proto.leafParts) {
    leafHolder.add(createPartMesh(part, { ...(selectMeta ?? {}), openingGlbKind: kind, openingId }));
  }

  for (const node of fallbackFrameNodes) {
    node.visible = false;
    node.parent?.remove(node);
  }
  invalidateStaleOpeningsBatchIfNeeded(pivot, fallbackLeafNodes);
  for (const node of fallbackLeafNodes) {
    if (smartLockBody && node === smartLockBody) continue;
    node.visible = false;
    node.parent?.remove(node);
  }

  if (kind === 'entry_door' && smartLockBody) {
    for (const child of [...smartLockBody.children]) {
      child.visible = false;
      smartLockBody.remove(child);
    }
    const lockLocalX = dirFromHinge * (hingeOffsetM + 0.30 * leafScaleX);
    const lockLocalY = 1.12 * scaleY;
    const lockAnchorZ = swingSign * 0.026;
    smartLockBody.position.set(lockLocalX, lockLocalY, 0);
    smartLockBody.userData = {
      ...(smartLockBody.userData ?? {}),
      ...(selectMeta ?? {}),
      smartLockNode: true,
      lockAnchorLocal: new THREE.Vector3(0, 0, lockAnchorZ),
    };
    smartLockBody.updateMatrix();
    frameContainer.userData.lockAnchorLocal = new THREE.Vector3(
      pivot.position.x + lockLocalX,
      lockLocalY,
      pivot.position.z + lockAnchorZ
    );
  }

  frameContainer.add(frameHolder);
  frameHolder.updateMatrix();
  frameHolder.updateMatrixWorld(true);
  frameHolder.traverse((o) => { o.matrixAutoUpdate = false; });

  pivot.add(leafHolder);
  pivot.updateMatrix();
  pivot.updateMatrixWorld(true);
  leafHolder.traverse((o) => { o.matrixAutoUpdate = false; });

  fixture.userData.openingGlbMounted = true;
  fixture.userData.openingGlbKind = kind;
  pivot.userData.openingGlbMounted = true;
  return true;
}

/**
 * Schedule progressive async GLB upgrade for an architectural door or panoramic sliding window.
 * Keeps procedural fallback intact immediately and on any load failure.
 */
export function scheduleOpeningGlbUpgrade(opts: OpeningGlbMountOptions): Promise<boolean> | null {
  if (!canScheduleOpeningGlbUpgrade()) return null;
  // Prevent sceneCompiler's settledBatch from baking temporary procedural static frames before async GLB resolves.
  for (const node of opts.fallbackFrameNodes) {
    node.traverse((child) => {
      if (child instanceof THREE.Mesh) child.userData.keepUnmerged = true;
    });
  }

  const p = loadOpeningGlbPrototype(opts.kind)
    .then((proto) => applyMountedGlbPrototype(proto, opts))
    .catch(() => false);

  pendingMountPromises.add(p);
  void p.finally(() => { pendingMountPromises.delete(p); });
  return p;
}

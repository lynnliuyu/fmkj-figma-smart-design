import * as THREE from 'three';
import { makeBoxPart, makeCylinderPart } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { WhiteMaterialRole, WhiteModelMaterials } from '../core/types';

export function makeProceduralDataTex(
  width: number,
  height: number,
  repeatX: number,
  repeatY: number,
  pixelRgb: (x: number, y: number, u: number, v: number) => [number, number, number],
  srgb = true
): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = (y / height) * Math.PI * 2;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelRgb(x, y, (x / width) * Math.PI * 2, v);
      const off = (y * width + x) * 4;
      data[off] = r; data[off + 1] = g; data[off + 2] = b; data[off + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, width, height);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

export function makeNamedStdMat(name: string, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial(params);
  mat.name = name;
  return mat;
}

export function createCachedPalette<T extends object>(
  anchorRole: WhiteMaterialRole,
  factory: () => T
): (materials: WhiteModelMaterials) => T {
  const cache = new WeakMap<WhiteModelMaterials, T>();
  return (materials: WhiteModelMaterials): T => {
    const existing = cache.get(materials);
    if (existing) return existing;
    const palette = factory();
    cache.set(materials, palette);
    materials.get(anchorRole).addEventListener('dispose', () => {
      for (const val of Object.values(palette)) {
        if (val && typeof val === 'object' && 'dispose' in val && typeof val.dispose === 'function') val.dispose();
        else if (Array.isArray(val)) for (const item of val) item?.dispose?.();
      }
      cache.delete(materials);
    });
    return palette;
  };
}

export function createMaterialPartBuilder(
  group: THREE.Group,
  materials: WhiteModelMaterials,
  defaultRole: WhiteMaterialRole = 'furniture',
  opts?: { studio?: boolean; minDim?: number }
) {
  const studio = opts?.studio ?? true;
  const minDim = opts?.minDim ?? 2;
  return {
    addBox(bw: number, bh: number, bd: number, x: number, y: number, z: number, mat: THREE.Material, radiusMm = 0) {
      if (bw < minDim || bh < minDim || bd < minDim) return null;
      const m = makeBoxPart({ w: bw, h: bh, d: bd, x, y, z, role: defaultRole, materials, edges: false, radiusMm: studio || radiusMm >= 3 ? radiusMm : 0 });
      m.material = mat;
      group.add(m);
      return m;
    },
    addCyl(rTop: number, rBot: number, ch: number, x: number, y: number, z: number, mat: THREE.Material, extra?: { segs?: number; rotX?: number; rotZ?: number }) {
      if (rTop < 1 || rBot < 1 || ch < 2) return null;
      const m = makeCylinderPart({
        radiusTop: rTop, radiusBottom: rBot, height: ch, radialSegments: extra?.segs ?? 12,
        x, y, z, rotX: extra?.rotX, rotZ: extra?.rotZ, role: defaultRole, materials, edges: false,
      });
      m.material = mat;
      group.add(m);
      return m;
    },
  };
}

export function finalizeMergedSubgroup(
  parent: THREE.Group,
  sub: THREE.Group,
  meshName: string,
  opts?: { renderOrder?: number; noShadows?: boolean; userData?: Record<string, unknown> }
): void {
  mergeGroupMeshesByMaterial(sub);
  sub.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.name = meshName;
    if (opts?.noShadows) obj.castShadow = obj.receiveShadow = false;
    if (opts?.renderOrder !== undefined) obj.renderOrder = opts.renderOrder;
    if (opts?.userData) Object.assign(obj.userData, opts.userData);
  });
  parent.add(sub);
}

export function framingDistance(camera: THREE.PerspectiveCamera, bounds: THREE.Box3, fillFactor = 0.8): number {
  const center = bounds.getCenter(new THREE.Vector3());
  const inverse = camera.quaternion.clone().invert();
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * fillFactor;
  const tanX = tanY * Math.max(0.2, camera.aspect);
  let dist = 0;
  for (const x of [bounds.min.x, bounds.max.x])
    for (const y of [bounds.min.y, bounds.max.y])
      for (const z of [bounds.min.z, bounds.max.z]) {
        const p = new THREE.Vector3(x, y, z).sub(center).applyQuaternion(inverse);
        dist = Math.max(dist, p.z + Math.max(Math.abs(p.x) / tanX, Math.abs(p.y) / tanY));
      }
  return Math.max(0.05, dist);
}

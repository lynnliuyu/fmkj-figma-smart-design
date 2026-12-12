import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { addEdgeLines, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext, WhiteMaterialRole } from '../core/types';

export type Profile = Array<[radius: number, y: number]>;

// Close-up finishes use a tileable height field. Mipmaps keep the acoustic knit and
// brushed aluminium stable when orbiting or zooming out to the full collection.
function surfaceGrain(knit: boolean) {
  const n = 64,
    data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      const u = (x * Math.PI) / 4,
        v = (y * Math.PI) / 4;
      const value = knit
        ? 135 + 68 * Math.cos(u + Math.sin(v) * 0.7) + 48 * Math.cos(v * 2)
        : 176 + 40 * Math.sin(v * 3 + Math.sin(u / 8)) + 29 * Math.cos(v * 2 + u / 4);
      data[i] = data[i + 1] = data[i + 2] = value;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.repeat.set(knit ? 22 : 2, knit ? 8 : 12);
  tex.needsUpdate = true;
  return tex;
}

/** Millimetre tooling shared by panels, luminaires and network hardware. The same
 * silhouettes are tessellated more finely on the product turntable. */
export function industrialParts(ctx: AssetBuildContext) {
  const group = new THREE.Group();
  const studio = ctx.params?.assetLabDetail === true;
  const finishes = new Map<WhiteMaterialRole, THREE.Material>();
  const textures: THREE.Texture[] = [];
  let grain: THREE.DataTexture | undefined;
  const finish = (role: WhiteMaterialRole) => {
    if (!studio) return ctx.materials.get(role);
    const cached = finishes.get(role);
    if (cached) return cached;
    let mat: THREE.MeshStandardMaterial;
    if (role === 'deviceAccent') {
      mat = new THREE.MeshPhysicalMaterial({
        color: 0x11151b,
        roughness: 0.17,
        metalness: 0.18,
        clearcoat: 0.92,
        clearcoatRoughness: 0.09,
      });
    } else if (role === 'sofaFabric') {
      const weave = surfaceGrain(true);
      textures.push(weave);
      mat = new THREE.MeshPhysicalMaterial({
        color: 0x98918a,
        roughness: 0.86,
        map: weave,
        bumpMap: weave,
        bumpScale: 0.00032,
        sheen: 0.5,
        sheenColor: 0xd5c9b6,
        sheenRoughness: 0.76,
      });
    } else if (role === 'metal' || role === 'lightingMetal' || role === 'applianceGunmetal') {
      if (!grain) {
        grain = surfaceGrain(false);
        textures.push(grain);
      }
      mat = new THREE.MeshStandardMaterial({
        color: role === 'metal' ? 0xbcc1c6 : role === 'lightingMetal' ? 0xc3aa84 : 0x525861,
        metalness: 0.68,
        roughness: 0.46,
        roughnessMap: grain,
      });
    } else return ctx.materials.get(role);
    finishes.set(role, mat);
    return mat;
  };

  function part(geo: THREE.BufferGeometry, role: WhiteMaterialRole, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geo, finish(role));
    mesh.position.set(mm(x), mm(y), mm(z));
    mesh.castShadow = mesh.receiveShadow = true;
    if (ctx.showEdges && !studio) addEdgeLines(mesh, ctx.materials.edgeLineSubtle, 45);
    group.add(mesh);
    return mesh;
  }

  function box(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    role: WhiteMaterialRole,
    radius = 0
  ) {
    const r = Math.min(radius, Math.min(w, h, d) * 0.49);
    const geometry =
      r > 0 && (studio || r >= 2)
        ? new RoundedBoxGeometry(mm(w), mm(h), mm(d), studio && r > 1 ? 3 : 1, mm(r))
        : new THREE.BoxGeometry(mm(w), mm(h), mm(d));
    return part(geometry, role, x, y, z);
  }

  // Turning the complete section also models the inside of the reflector. Profile
  // travels up the outside wall, down the inside, then back to its starting lip.
  function turn(profile: Profile, role: WhiteMaterialRole, x = 0, y = 0, z = 0) {
    const points = profile.map(([r, height]) => new THREE.Vector2(mm(r), mm(height)));
    return part(new THREE.LatheGeometry(points, studio ? 64 : 16), role, x, y, z);
  }

  function disc(r: number, h: number, x: number, y: number, z: number, role: WhiteMaterialRole) {
    return part(new THREE.CylinderGeometry(mm(r), mm(r), mm(h), studio ? 48 : 12), role, x, y, z);
  }

  function complete() {
    if (studio) {
      mergeGroupMeshesByMaterial(group);
      group.userData.ownedMaterials = [...finishes.values()];
      group.userData.ownedTextures = textures;
    }
    return group;
  }
  return { group, studio, box, turn, disc, complete };
}

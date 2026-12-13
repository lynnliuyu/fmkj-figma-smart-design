import * as THREE from 'three';
import { standbyFace, type Readout } from './poweredEffectsPanel';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { addEdgeLines, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext, WhiteMaterialRole, WhiteModelMaterials } from '../core/types';

type Finish = WhiteMaterialRole | HardwareFinish;
const isHardware = (role: Finish): role is HardwareFinish => role in hardwareFinishes;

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
  const finishes = new Map<Finish | 'readout', THREE.Material>();
  const textures: THREE.Texture[] = [];
  let grain: THREE.DataTexture | undefined;
  let surface: THREE.MeshStandardMaterial | undefined;
  const finish = (role: Finish) => {
    if (!studio) {
      if (!isHardware(role)) return ctx.materials.get(role);
      return surface ??= hardwareSurface(ctx.materials);
    }
    const cached = finishes.get(role);
    if (cached) return cached;
    let mat: THREE.MeshStandardMaterial;
    if (isHardware(role)) {
      const spec = hardwareFinishes[role];
      if (role === 'sapphire' || role === 'iris' || role === 'display') {
        mat = new THREE.MeshPhysicalMaterial({
          ...spec, clearcoat: 0.85, clearcoatRoughness: 0.09, ior: 1.65,
          iridescence: role === 'display' ? 0 : 0.32,
        });
      } else {
        mat = new THREE.MeshStandardMaterial(spec);
        if (role === 'champagne' || role === 'titanium') {
          if (!grain) {
            grain = surfaceGrain(false);
            textures.push(grain);
          }
          mat.roughnessMap = grain;
        } else if (role === 'pilot' || role === 'opal') {
          mat.emissive.setHex(role === 'pilot' ? 0xffd893 : 0xfff4db);
          mat.emissiveIntensity = role === 'pilot' ? 0.55 : 0.14;
        }
      }
    } else if (role === 'deviceAccent') {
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

  function part(geo: THREE.BufferGeometry, role: Finish, x: number, y: number, z: number) {
    if (!studio && isHardware(role)) {
      const uv = geo.getAttribute('uv');
      const u = hardwareU(role);
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u, 0.5);
    }
    const mesh = new THREE.Mesh(geo, finish(role));
    mesh.position.set(mm(x), mm(y), mm(z));
    mesh.castShadow = mesh.receiveShadow = true;
    if (ctx.showEdges && !studio && !isHardware(role)) addEdgeLines(mesh, ctx.materials.edgeLineSubtle, 45);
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
    role: Finish,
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
  function turn(profile: Profile, role: Finish, x = 0, y = 0, z = 0) {
    const points = profile.map(([r, height]) => new THREE.Vector2(mm(r), mm(height)));
    return part(new THREE.LatheGeometry(points, studio ? 64 : 16), role, x, y, z);
  }

  function disc(r: number, h: number, x: number, y: number, z: number, role: Finish) {
    return part(new THREE.CylinderGeometry(mm(r), mm(r), mm(h), studio ? 48 : 12), role, x, y, z);
  }

  function readout(w: number, h: number, y: number, z: number, kind: Readout) {
    if (!studio) return;
    const map = standbyFace(kind, w / h);
    if (!map) return;
    textures.push(map);
    const mat = new THREE.MeshStandardMaterial({
      map, emissiveMap: map, emissive: 0xffffff,
      emissiveIntensity: kind === 'climate' ? 0.04 : 0.28, roughness: 0.34,
    });
    finishes.set('readout', mat);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(mm(w), mm(h)), mat);
    plane.position.set(0, mm(y), mm(z + 0.08));
    group.add(plane);
  }

  function complete() {
    if (studio || surface) mergeGroupMeshesByMaterial(group);
    if (surface) {
      // The house compiler assigns its category material before mounting the
      // group. Restore only the pre-batched hardware shell at that boundary.
      // Leave the separately controlled 'mep' diffusers and glass untouched.
      const shell = group.children.filter((m): m is THREE.Mesh =>
        m instanceof THREE.Mesh && m.material === surface);
      const material = surface;
      const mounted = () => {
        group.removeEventListener('added', mounted);
        for (const mesh of shell) mesh.material = material;
      };
      group.addEventListener('added', mounted);
    }
    if (studio) {
      group.userData.ownedMaterials = [...finishes.values()];
      group.userData.ownedTextures = textures;
    }
    return group;
  }
  return { group, studio, box, turn, disc, readout, complete };
}

// Only the small architectural fittings use these finishes. In room views each
// triangle samples the centre of one texel so a whole device batches as one
// surface, including its inlays. The studio can afford individual PBR finishes.
const hardwareFinishes = {
  porcelain: { color: 0xeeeae2, roughness: 0.44, metalness: 0.06 },
  pearl: { color: 0xe0ded7, roughness: 0.32, metalness: 0.18 },
  champagne: { color: 0xd9c5a6, roughness: 0.36, metalness: 0.64 },
  titanium: { color: 0xb9b7b0, roughness: 0.38, metalness: 0.5 },
  reflector: { color: 0xe3d5bd, roughness: 0.25, metalness: 0.76 },
  opal: { color: 0xfaf6eb, roughness: 0.31, metalness: 0.02 },
  slot: { color: 0x71767a, roughness: 0.56, metalness: 0.16 },
  display: { color: 0x869ba4, roughness: 0.27, metalness: 0.19 },
  sapphire: { color: 0x204a78, roughness: 0.17, metalness: 0.34 },
  iris: { color: 0x102946, roughness: 0.12, metalness: 0.18 },
  pilot: { color: 0xffe4ad, roughness: 0.28, metalness: 0.08 },
};
type HardwareFinish = keyof typeof hardwareFinishes;
const finishKeys = Object.keys(hardwareFinishes) as HardwareFinish[];
const hardwareAtlases = new WeakMap<WhiteModelMaterials, THREE.MeshStandardMaterial>();

function hardwareSurface(materials: WhiteModelMaterials) {
  const cached = hardwareAtlases.get(materials);
  if (cached) return cached;
  const pixels = new Uint8Array(finishKeys.length * 4);
  finishKeys.forEach((key, i) => {
    const { color } = hardwareFinishes[key];
    pixels.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);
  });
  const map = new THREE.DataTexture(pixels, finishKeys.length, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const surface = new THREE.MeshStandardMaterial({
    map, roughness: 0.42, metalness: 0.11,
    // A little diffuse fill keeps the underside readable in the night cutaway.
    emissiveMap: map, emissive: 0xfff5e7, emissiveIntensity: 0.085,
  });
  surface.name = 'architectural_hardware';
  hardwareAtlases.set(materials, surface);
  materials.get('mep').addEventListener('dispose', () => {
    hardwareAtlases.delete(materials);
    map.dispose();
    surface.dispose();
  });
  return surface;
}

function hardwareU(role: HardwareFinish) {
  return (finishKeys.indexOf(role) + 0.5) / finishKeys.length;
}

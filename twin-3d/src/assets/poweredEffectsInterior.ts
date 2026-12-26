import * as THREE from 'three';
import { createTvCinemaTexture } from '../smart/fxTextures';
import * as glsl from './poweredEffectsInteriorShaders';
import type { ModelLocalBounds } from './poweredEffectsLifecycle';
import posterUrl from './tv-blockbuster.jpg';

type Position = [number, number, number];
const NO_RAYCAST = () => {};

function intake(w: number, d: number, height: number) {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 72, 28, true), { position, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    const a = 2 * Math.PI * uv.getX(i), t = uv.getY(i), waist = (1 - t) ** 1.65;
    const swirl = 0.036 * Math.sin(3 * a + 5 * t) * Math.sin(Math.PI * t);
    position.setXYZ(i, w * (0.214 + 0.225 * waist + swirl) * Math.sin(a), (t - 1) * height, d * ((0.184 + 0.215 * waist + swirl) * Math.cos(a) + 0.11 * waist));
  }
  geo.computeVertexNormals();
  return geo;
}

function rainGeometry(radius: number, height: number, drift: number) {
  const segments = 10, count = 137, positions: number[] = [], uvs: number[] = [], travel: number[] = [], seeds: number[] = [], indices: number[] = [];
  for (let k = 0; k < count; k++) {
    const a = k * Math.PI * (3 - Math.sqrt(5)), r = radius * Math.sqrt((k + 0.5) / count), x = r * Math.cos(a), z = r * Math.sin(a);
    const seed = (k * 0.61803398875) % 1, dx = x * 1.24, dz = z * 1.24 + drift;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments, drop = t * (0.58 + 0.42 * t), index = seeds.length;
      for (const side of [0, 1]) { positions.push(x + t * dx, -height * drop, z + t * dz); uvs.push(side, drop); travel.push(dx, -height * (0.58 + 0.84 * t), dz); seeds.push(seed); }
      if (i < segments) indices.push(index, index + 1, index + 2, index + 1, index + 3, index + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aTravel', new THREE.Float32BufferAttribute(travel, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  return g;
}

function ground(width: number, depth: number, lift = 0) {
  const steps = lift ? 24 : 1, g = new THREE.PlaneGeometry(width, depth, steps, steps).rotateX(-Math.PI / 2);
  if (lift) {
    const { position, uv } = g.attributes;
    for (let i = 0; i < position.count; i++) position.setY(i, lift * Math.exp(-((uv.getX(i) - 0.5) ** 2 + (uv.getY(i) - 0.5) ** 2) * 17));
    g.computeVertexNormals();
  }
  return g;
}

function porthole(r: number) {
  const geo = new THREE.RingGeometry(0, r, 80, 10), { position, normal } = geo.attributes, n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) / r, y = position.getY(i) / r;
    position.setZ(i, 0.043 * r * (1 - x * x - y * y));
    n.set(0.086 * x, 0.086 * y, 1).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geo;
}

export function buildInteriorFx(assetId: string, parent: THREE.Group, b: ModelLocalBounds, options: { itemId?: string; receiverY?: number } = {}) {
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  const uTime = { value: 0 }, uOpacity = { value: 0 }, film = { value: null as THREE.Texture | null };
  let glass: THREE.MeshBasicMaterial | undefined, image: HTMLImageElement | undefined;
  const mount = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, at: Position, order: number) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name; mesh.position.set(...at); mesh.renderOrder = order; mesh.raycast = NO_RAYCAST;
    parent.add(mesh); meshes.push(mesh);
  };
  const layer = (kind: string, geo: THREE.BufferGeometry, at: Position, frag: string, name = 'fx_' + kind, vertexShader = glsl.vertex) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime, uOpacity, ...(film.value ? { uFilm: film } : {}) },
      vertexShader, fragmentShader: glsl.optics + frag, blending: THREE.AdditiveBlending,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
    });
    mat.userData.fxShaderKind = kind;
    mount(name, geo, mat, at, 20);
  };
  const substrate = (geo: THREE.BufferGeometry, at: Position) => {
    glass = new THREE.MeshBasicMaterial({ color: 0x03070c, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    mount('fx_smoked_glass', geo, glass, at, 19);
  };

  const { w, h, d, minY, minZ, maxZ, centerY, centerZ } = b, { receiverY, itemId } = options;
  switch (assetId) {
    case 'range_hood': {
      const height = THREE.MathUtils.clamp(minY - (receiverY ?? -0.71), 0.25, 1.16), z = minZ + d * 0.5104;
      layer('hood_extraction', intake(w, d, height), [0, minY, z], glsl.extraction);
      layer('hood_wash', ground(w * 1.24, d * 1.26), [0, minY - height + 0.012, z + d * 0.11], glsl.cooktop);
      break;
    }
    case 'washer_dryer': {
      const r = Math.min(w, h) * 0.265, y = minY + (h > 1.2 ? h * 0.27035 : h * 0.5438);
      substrate(new THREE.CircleGeometry(r, 80), [0, y, maxZ + 0.002]);
      layer('washer_refraction', porthole(r), [0, y, maxZ + 0.003], glsl.washer, itemId ? 'fx_washer_halo_' + itemId : 'fx_washer_inner_hud');
      layer('washer_progress', new THREE.RingGeometry(r * 0.96, r * 1.17, 96), [0, y, maxZ + 0.004], glsl.progress, itemId ? 'fx_washer_arc_' + itemId : 'fx_washer_outer_hud');
      break;
    }
    case 'tv_wall': {
      film.value = createTvCinemaTexture();
      if (film.value && typeof Image !== 'undefined') {
        image = new Image();
        image.onload = () => {
          if (!image) return;
          const tex = new THREE.Texture(image); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
          film.value?.dispose(); film.value = tex;
        };
        image.src = posterUrl;
      }
      const edge = THREE.MathUtils.clamp(Math.min(w, h) * 0.015, 0.0115, 0.016);
      const glassRecess = Math.min(0.0014, d * 0.024);
      const plane = () => new THREE.PlaneGeometry(w - 2 * edge, h - 2 * edge);
      substrate(plane(), [0, centerY, maxZ - glassRecess]);
      layer('screen_luminous', plane(), [0, centerY, maxZ - glassRecess + 0.0007], glsl.screen);
      layer('cinema_ambilight', new THREE.PlaneGeometry(w * 1.52, h * 1.88), [0, centerY, minZ + 0.004], glsl.ambilight);
      break;
    }
    case 'toilet_standard': {
      const y = (receiverY ?? minY) + 0.004;
      layer('porcelain_nightlight', ground(w * 2.85, d * 1.54), [0, y, centerZ], glsl.nightlight);
      layer('porcelain_bounce', ground(w * 1.67, d * 1.05, 0.043), [0, y + 0.001, centerZ - 0.025], glsl.underglow);
      break;
    }
    case 'shower_set': {
      const scale = Math.min(w / 0.28, h / 1.15, d / 0.36);
      const x = 0, y = minY + 1.055 * scale, z = minZ + 0.277 * scale;
      const bottom = receiverY ?? -0.064, height = Math.max(0.15, y - bottom), drift = Math.min(0.24, height * 0.17);
      layer('rain_silk', rainGeometry(0.082 * scale, height, drift), [x, y, z], glsl.jets, 'fx_rain_silk', glsl.jetVertex);
      layer('rain_vapour', ground(0.86 * scale, 0.92 * scale, 0.063), [x, bottom + 0.004, z + drift], glsl.vapour);
      break;
    }
    default: throw new Error('Unsupported interior effect: ' + assetId);
  }

  return {
    update(timeSec: number, power: number, mode?: string) {
      uTime.value = timeSec * (mode === 'boost' ? 1.3 : 1);
      uOpacity.value = power;
      if (glass) glass.opacity = Math.min(1, power) * (assetId === 'tv_wall' ? 0.99 : 0.86);
    },
    dispose() {
      if (image) { image.onload = null; image = undefined; }
      film.value?.dispose(); film.value = null;
      for (const m of meshes) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
      meshes.length = 0;
    },
  };
}

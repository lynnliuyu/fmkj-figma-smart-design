import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DEFAULT_STUDIO_VISUAL_CONFIG, EXTERNAL_BLENDER_PACK_URL_PREFIX, externalBlenderPackGlbSpec, glbSpec } from './assetCatalogConfig';
export { EXTERNAL_BLENDER_PACK_URL_PREFIX };
export { MEP_GLB_ASSET_OVERRIDES, type MepGlbAssetMapping } from './mepGlbInstancer';
import { addEdgeLines, mm } from './geometryUtils';
import { buildNonDestructiveMergedBatch, mergeGroupMeshesByMaterial } from './meshMerge';
import type { DimensionsMm, PivotY, PivotZ, WhiteMaterialRole, WhiteModelMaterials } from './types';

export type GlbMaterialMode = 'luxury_dark' | 'white_sculpture' | 'preserve';
export type GlbMaterialSlot = 'fabric_sofa' | 'warm_wood' | 'brushed_metal' | 'ceramic' | 'foliage' | 'appliance_glass';
export type GlbMaterialTone = 'base' | 'dark' | 'light';

export interface GlbAssetMapping {
  url: string;
  sourceForwardRotationDeg?: number;
  preserveAspect?: boolean;
  materialMode?: GlbMaterialMode;
  materialSlot?: GlbMaterialSlot;
  materialRole?: WhiteMaterialRole;
  edgeThresholdDeg?: number;
  addEdgeLines?: boolean;
  castShadow?: boolean;
  doubleSided?: boolean;
  /** Optional named child node used as scaling & pivot reference (e.g. `Body` for coffee tables with tabletop decor). */
  scaleRefNodeName?: string;
  /** Auto-rotate 90deg around Y when target footprint's long axis is perpendicular to raw mesh's long axis (symmetric rectangular tables). */
  autoAlignLongAxis?: boolean;
}

export interface GlbLoadingProgressSnapshot {
  percent: number;
  stage: string;
  loadedCount: number;
  totalCount: number;
  loadedBytes: number;
  totalBytes: number;
  done: boolean;
  failedCount: number;
}

export interface GlbLoadOptions {
  assetId?: string;
  materialMode?: GlbMaterialMode;
  itemParams?: Record<string, number | string | boolean>;
  onProgress?: (loadedBytes: number, totalBytes: number) => void;
}

export type GlbRawLoadHandler = (url: string, onProgress?: (loadedBytes: number, totalBytes: number) => void) => Promise<THREE.Group>;

const LOCAL_DRACO_DECODER_PATH = './draco/';
let sharedLoader: GLTFLoader | null = null;
let sharedDracoLoader: DRACOLoader | null = null;
let customLoadHandler: GlbRawLoadHandler | null = null;
let sharedCarShadowProxyMat: THREE.MeshBasicMaterial | null = null;

const glbCache = new Map<string, Promise<THREE.Group>>();
const loadedGlbUrlSet = new Set<string>();
const failedGlbUrlSet = new Set<string>();
const luxuryDarkSlotCache = new Map<string, THREE.MeshStandardMaterial>();
const wardrobeFinishes = new Map<string, THREE.MeshStandardMaterial>();
const sanitaryFinishes = new Map<string, THREE.Material>();
const preserveMaterialCache = new WeakMap<THREE.Material, Map<string, THREE.Material>>();
const tunedPreservedMaterialCache = new WeakMap<THREE.Material, Map<GlbMaterialSlot, THREE.Material>>();

const NO_CAST_SHADOW_GLB_IDS = new Set<string>([
  'dining_chair', 'bar_stool', 'nightstand', 'potted_plant', 'indoor_planter', 'side_table_round',
  'coffee_table_round_set', 'shoe_bench', 'office_chair', 'bed_bench', 'floor_lamp', 'art_pedestal',
  'mirror_cabinet', 'toilet_standard', 'shower_set', 'range_hood', 'ac_wall_indoor', 'pendant_light',
  'smart_camera', 'ev_charger_wallbox', 'wall_boiler', 'outdoor_armchair', 'patio_lounge_chair',
  'outdoor_table_round', 'balcony_planter_strip',
  'smart_drying_rack', 'bathroom_heater_ceiling', 'panoramic_sliding_window',
  'walnut_slat_wall_panel', 'stone_tv_feature_wall', 'minimal_baseboard_footlight', 'recessed_curtain_pelmet',
]);

const SKIP_PROTO_MERGE_URLS = new Set<string>([
  './models/car_sedan.glb', `${EXTERNAL_BLENDER_PACK_URL_PREFIX}ev_charger_wallbox.glb`,
  './models/bathtub.glb', './models/wardrobe.glb', './models/wardrobe_l_corner.glb',
  './models/double_vanity.glb', './models/bathroom_vanity.glb',
  `${EXTERNAL_BLENDER_PACK_URL_PREFIX}coffee_table_rect.glb`,
]);

const SANITARY_PRESERVE_IDS = new Set(['bathtub', 'double_vanity', 'bathroom_vanity']);

export function getSharedGlbLoader(): GLTFLoader {
  if (!sharedLoader) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    if (typeof window !== 'undefined' && typeof Worker !== 'undefined') {
      if (!sharedDracoLoader) {
        sharedDracoLoader = new DRACOLoader();
        sharedDracoLoader.setDecoderPath(LOCAL_DRACO_DECODER_PATH);
      }
      loader.setDRACOLoader(sharedDracoLoader);
    }
    sharedLoader = loader;
  }
  return sharedLoader;
}

const SLOT_KEYWORDS: readonly [GlbMaterialSlot, readonly string[]][] = [
  ['foliage', ['plant', 'tree', 'foliage']],
  ['warm_wood', ['outdoor', 'patio']],
  ['fabric_sofa', ['sofa', 'bed', 'armchair', 'chair', 'bench', 'rug', 'curtain']],
  ['ceramic', ['toilet', 'sink', 'basin', 'bath', 'vanity', 'mirror_cabinet', 'boiler']],
  ['appliance_glass', ['fridge', 'washer', 'hood', 'purifier', 'ac_', 'panel', 'speaker', 'router', 'wifi']],
  ['brushed_metal', ['shower', 'faucet', 'light', 'lamp', 'stool', 'ev_charger', 'switch', 'lock', 'sensor', 'camera']],
];

export function inferGlbMaterialSlot(assetId?: string): GlbMaterialSlot {
  if (!assetId) return 'warm_wood';
  const id = assetId.toLowerCase();
  for (const [slot, tokens] of SLOT_KEYWORDS) {
    if (slot === 'appliance_glass' && id.includes('tv') && !id.includes('console')) return 'appliance_glass';
    if (tokens.some((t) => id.includes(t))) return slot;
  }
  return 'warm_wood';
}

const LUXURY_DARK_SLOT_PRESETS: Record<GlbMaterialSlot, { color: number; roughness: number; metalness: number; envMapIntensity: number }> = {
  fabric_sofa: { color: 0x8f8b80, roughness: 0.88, metalness: 0.02, envMapIntensity: 0.36 },
  warm_wood: { color: 0x7a695c, roughness: 0.56, metalness: 0.04, envMapIntensity: 0.44 },
  brushed_metal: { color: 0x6c6d70, roughness: 0.3, metalness: 0.84, envMapIntensity: 0.78 },
  ceramic: { color: 0xc6c3bc, roughness: 0.26, metalness: 0.04, envMapIntensity: 0.5 },
  foliage: { color: 0x525e51, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.26 },
  appliance_glass: { color: 0x1c1f25, roughness: 0.46, metalness: 0.14, envMapIntensity: 0.18 },
};

export function getLuxuryDarkSlotMaterial(
  slot: GlbMaterialSlot,
  tone: GlbMaterialTone = 'base',
  doubleSided = false
): THREE.MeshStandardMaterial {
  const key = `${slot}:${tone}:${doubleSided ? 'ds' : 'fs'}`;
  let mat = luxuryDarkSlotCache.get(key);
  if (!mat) {
    const p = LUXURY_DARK_SLOT_PRESETS[slot];
    const baseColor = new THREE.Color(p.color);
    let { roughness, metalness, envMapIntensity } = p;
    if (tone === 'dark') {
      const isApp = slot === 'appliance_glass';
      baseColor.multiplyScalar(isApp ? 0.62 : 0.42);
      roughness = isApp ? Math.max(0.42, roughness - 0.04) : Math.max(0.24, roughness - 0.14);
      metalness = isApp ? Math.min(0.26, metalness + 0.08) : Math.min(0.82, metalness + 0.22);
      envMapIntensity = isApp ? Math.min(0.24, envMapIntensity + 0.05) : Math.min(0.75, envMapIntensity + 0.14);
    } else if (tone === 'light') {
      baseColor.lerp(new THREE.Color(0xf0ece4), slot === 'appliance_glass' ? 0.48 : 0.28);
      roughness = Math.min(0.92, roughness + 0.04);
    }
    mat = new THREE.MeshStandardMaterial({
      color: baseColor, roughness, metalness, envMapIntensity,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
    mat.userData.glbMaterialSlot = slot;
    mat.userData.glbMaterialTone = tone;
    luxuryDarkSlotCache.set(key, mat);
  }
  return mat;
}

function resolveUntexturedSubTone(mat: THREE.Material | null | undefined, multiSlot: boolean): GlbMaterialTone {
  const color = multiSlot && mat ? (mat as THREE.MeshStandardMaterial).color : undefined;
  if (!color) return 'base';
  const luma = 0.299 * color.r + 0.587 * color.g + 0.114 * color.b;
  return luma < 0.28 ? 'dark' : luma > 0.72 ? 'light' : 'base';
}

function hasSourcePbrTexture(mat: THREE.Material): boolean {
  const std = mat as THREE.MeshStandardMaterial;
  return Boolean(std.map || std.normalMap || std.roughnessMap || std.metalnessMap || std.emissiveMap);
}

const MAQUETTE_HARMONIZE_TINT: Record<GlbMaterialSlot, { tintHex: number; desaturate: number }> = {
  fabric_sofa: { tintHex: 0xd9d4cb, desaturate: 0.8 },
  warm_wood: { tintHex: 0xbab4aa, desaturate: 0.82 },
  brushed_metal: { tintHex: 0xb6b8bc, desaturate: 0.78 },
  ceramic: { tintHex: 0xe6e3dc, desaturate: 0.84 },
  foliage: { tintHex: 0x9aa698, desaturate: 0.55 },
  appliance_glass: { tintHex: 0x9da2aa, desaturate: 0.82 },
};

function tunePreservedPbrMaterial(sourceMat: THREE.Material, slot: GlbMaterialSlot = 'warm_wood'): THREE.Material {
  let bySlot = tunedPreservedMaterialCache.get(sourceMat);
  const cached = bySlot?.get(slot);
  if (cached) return cached;
  const cloned = sourceMat.clone();
  if (cloned instanceof THREE.MeshStandardMaterial) {
    if (cloned.map) cloned.map.colorSpace = THREE.SRGBColorSpace;
    if (cloned.emissiveMap) cloned.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    const emissiveLum = cloned.emissive.r * 0.2126 + cloned.emissive.g * 0.7152 + cloned.emissive.b * 0.0722;
    const isSelfLuminousScreen = Boolean(cloned.emissiveMap) || (emissiveLum > 0.05 && (cloned.emissiveIntensity ?? 1) > 0.35);

    if (!isSelfLuminousScreen) {
      const harm = MAQUETTE_HARMONIZE_TINT[slot];
      const tintColor = new THREE.Color(harm.tintHex);
      const hsl = { h: 0, s: 0, l: 0 };
      cloned.color.getHSL(hsl);
      cloned.color.setHSL(hsl.h, hsl.s * Math.max(0.06, 1 - harm.desaturate * 0.96), Math.min(0.88, Math.max(0.14, hsl.l)));
      cloned.color.lerp(tintColor, 0.36);

      if (cloned.map) {
        const harmUniforms = { uMaquetteTint: { value: tintColor.clone() }, uMaquetteDesat: { value: harm.desaturate } };
        cloned.customProgramCacheKey = () => 'glb_maquette_harm_v2';
        cloned.onBeforeCompile = (shader) => {
          shader.uniforms.uMaquetteTint = harmUniforms.uMaquetteTint;
          shader.uniforms.uMaquetteDesat = harmUniforms.uMaquetteDesat;
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform vec3 uMaquetteTint;\nuniform float uMaquetteDesat;')
            .replace(
              '#include <map_fragment>',
              `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  float glbLuma = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 maquetteMono = vec3( glbLuma ) * uMaquetteTint;
  sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, maquetteMono, uMaquetteDesat );
  diffuseColor *= sampledDiffuseColor;
#endif`
            );
        };
      }
      cloned.userData.glbMaquetteHarmonized = true;
      cloned.userData.glbMaterialSlot = slot;
    }

    if (cloned.metalness < 0.35) {
      cloned.roughness = Math.max(cloned.roughness, 0.42);
      cloned.envMapIntensity = Math.min(Math.max(cloned.envMapIntensity ?? 0.55, 0.38), 0.62);
    } else {
      cloned.roughness = Math.max(cloned.roughness, 0.22);
      cloned.envMapIntensity = Math.min(Math.max(cloned.envMapIntensity ?? 0.78, 0.65), 0.92);
    }
    cloned.userData.glbPreservedPbr = true;
    cloned.needsUpdate = true;
  }
  if (!bySlot) tunedPreservedMaterialCache.set(sourceMat, (bySlot = new Map()));
  bySlot.set(slot, cloned);
  return cloned;
}

function getOrCreateSanitaryFinish(source: THREE.MeshStandardMaterial): THREE.Material {
  let finish = sanitaryFinishes.get(source.name);
  if (finish) return finish;
  if (source.name === 'Bath_MirrorGlass') {
    finish = new THREE.MeshPhysicalMaterial({
      name: source.name, color: 0xdce6f0, emissive: 0x58697a, emissiveIntensity: 0.36,
      metalness: 0.62, roughness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.85,
    });
  } else if (source.name === 'Bath_Water') {
    finish = new THREE.MeshStandardMaterial({
      name: source.name, color: 0x7ad0df, roughness: 0.08, metalness: 0.08,
      envMapIntensity: 1.45, transparent: true, opacity: 0.46, depthWrite: false,
    });
  } else if (source.name === 'Bath_Ceramic') {
    finish = new THREE.MeshStandardMaterial({
      name: source.name, color: 0xf3f0ea, roughness: 0.16, metalness: 0.04, envMapIntensity: 0.78,
    });
  } else {
    finish = source.clone();
  }
  finish.userData.glbPreservedMultiMaterial = true;
  sanitaryFinishes.set(source.name, finish);
  return finish;
}

function tuneAutomotiveMaterial(
  rawMat: THREE.Material,
  preserveCacheKey: string,
  bodyColorParam: string | null,
  doubleSided: boolean | undefined,
  recordedOwned: Set<THREE.Material>,
  ownedMaterials: THREE.Material[]
): THREE.Material {
  const rawName = rawMat.name || '';
  const name = rawName.toLowerCase();
  const targetSide = doubleSided ? THREE.DoubleSide : THREE.FrontSide;
  const isWarmGlow = name.includes('warm_glow');
  if (isWarmGlow && rawMat instanceof THREE.MeshStandardMaterial) {
    const glowClone = rawMat.clone();
    if (doubleSided !== undefined) glowClone.side = targetSide;
    glowClone.shadowSide = THREE.FrontSide;
    glowClone.transparent = false;
    glowClone.opacity = 1.0;
    glowClone.depthWrite = true;
    glowClone.emissiveIntensity = Math.max(glowClone.emissiveIntensity ?? 1.4, 1.4);
    glowClone.envMapIntensity = Math.max(glowClone.envMapIntensity ?? 0.65, 0.65);
    glowClone.userData.dynamicEmissive = true;
    glowClone.userData.isWarmGlowDiffuser = true;
    glowClone.userData.glbPreservedMultiMaterial = true;
    glowClone.userData.sharedCachedMaterial = false;
    glowClone.needsUpdate = true;
    recordedOwned.add(glowClone);
    ownedMaterials.push(glowClone);
    return glowClone;
  }
  const isPerCarDynamicOrPainted = name.includes('carbody') || name.includes('carheadlight') || name.includes('cartaillight');
  const effectiveKey = isPerCarDynamicOrPainted ? preserveCacheKey : `shared_auto_${name}_${targetSide}`;
  let byKey = preserveMaterialCache.get(rawMat);
  const existing = byKey?.get(effectiveKey);
  if (existing) {
    if (!recordedOwned.has(existing)) { recordedOwned.add(existing); ownedMaterials.push(existing); }
    return existing;
  }
  let tuned: THREE.Material;

  if (rawMat instanceof THREE.MeshStandardMaterial && (name.includes('carbody') || name.includes('carglass'))) {
    const isBody = name.includes('carbody');
    tuned = new THREE.MeshPhysicalMaterial({
      name: rawName,
      color: isBody ? new THREE.Color(bodyColorParam ?? 0xeae8e3) : new THREE.Color(0x0b0f16),
      metalness: isBody ? 0.42 : 0.14,
      roughness: isBody ? 0.18 : 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: isBody ? 0.05 : 0.03,
      envMapIntensity: isBody ? 1.35 : 1.45,
      side: targetSide,
      shadowSide: THREE.FrontSide,
    });
    tuned.userData.glbPreservedMultiMaterial = true;
    tuned.needsUpdate = true;
  } else {
    const cloned = rawMat.clone();
    if (cloned instanceof THREE.MeshStandardMaterial) {
      if (doubleSided !== undefined) cloned.side = targetSide;
      cloned.shadowSide = THREE.FrontSide;
      if (cloned.map) cloned.map.colorSpace = THREE.SRGBColorSpace;
      if (cloned.emissiveMap) cloned.emissiveMap.colorSpace = THREE.SRGBColorSpace;
      const isTranslucentGlass = cloned.transparent || cloned.opacity < 0.98 || name.includes('smoked_glass');
      if (name.includes('cartire')) {
        cloned.color.setHex(0x16171a); cloned.metalness = 0.02; cloned.roughness = 0.88; cloned.envMapIntensity = 0.25;
      } else if (name.includes('carrim')) {
        cloned.color.setHex(0x9ca1aa); cloned.metalness = 0.88; cloned.roughness = 0.18; cloned.envMapIntensity = 1.25;
      } else if (name.includes('carheadlight')) {
        cloned.color.setHex(0xf3f7ff); cloned.emissive.setHex(0xe5f4ff); cloned.emissiveIntensity = 0.28; cloned.metalness = 0.06; cloned.roughness = 0.14;
      } else if (name.includes('cartaillight')) {
        cloned.color.setHex(0x7c1420); cloned.emissive.setHex(0xf43f5e); cloned.emissiveIntensity = 0.24; cloned.metalness = 0.08; cloned.roughness = 0.16;
      } else if (isTranslucentGlass) {
        cloned.transparent = true;
        cloned.depthWrite = false;
        cloned.envMapIntensity = Math.max(cloned.envMapIntensity ?? 1.25, 1.35);
      } else if (name.includes('mirror_glass')) {
        cloned.metalness = Math.max(cloned.metalness, 0.96);
        cloned.roughness = Math.min(cloned.roughness, 0.04);
        cloned.envMapIntensity = Math.max(cloned.envMapIntensity ?? 1.55, 1.55);
        cloned.emissive.setHex(0x323b46);
        cloned.emissiveIntensity = 0.3;
      } else {
        if (cloned.aoMap) {
          cloned.aoMapIntensity = Math.min(cloned.aoMapIntensity ?? 1.0, 0.85);
        }
        const isHighClearcoat = cloned instanceof THREE.MeshPhysicalMaterial && cloned.clearcoat > 0.5;
        cloned.envMapIntensity = Math.max(cloned.envMapIntensity ?? (isHighClearcoat ? 1.25 : 0.95), isHighClearcoat ? 1.35 : 0.95);
      }
      cloned.userData.glbPreservedMultiMaterial = true;
      cloned.needsUpdate = true;
    }
    tuned = cloned;
  }

  tuned.userData.sharedCachedMaterial = true;
  if (!byKey) preserveMaterialCache.set(rawMat, (byKey = new Map()));
  byKey.set(effectiveKey, tuned);
  recordedOwned.add(tuned);
  ownedMaterials.push(tuned);
  return tuned;
}

export function applyGlbMaterialMode(
  clone: THREE.Object3D,
  mapping: GlbAssetMapping,
  materials: WhiteModelMaterials,
  assetId?: string,
  itemParams?: Record<string, number | string | boolean>
): { preservedPbrMeshCount: number; slotAssignedMeshCount: number; mode: GlbMaterialMode; ownedMaterials: THREE.Material[] } {
  const mode: GlbMaterialMode = mapping.materialMode ?? DEFAULT_STUDIO_VISUAL_CONFIG.glbMaterialMode ?? 'luxury_dark';
  const threshold = mapping.edgeThresholdDeg ?? 28;
  const castShadow = mapping.castShadow !== undefined ? mapping.castShadow : !(assetId && NO_CAST_SHADOW_GLB_IDS.has(assetId));
  let preservedPbrMeshCount = 0;
  let slotAssignedMeshCount = 0;
  const ownedMaterials: THREE.Material[] = [];

  if (mode === 'preserve' && assetId && SANITARY_PRESERVE_IDS.has(assetId)) {
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const source = child.material;
      if (source instanceof THREE.MeshStandardMaterial && source.name) child.material = getOrCreateSanitaryFinish(source);
      const isTransparentOrGlow = source instanceof THREE.MeshStandardMaterial && (source.transparent || source.name === 'Bath_Water' || source.name === 'Bath_WarmLed');
      child.castShadow = castShadow && !isTransparentOrGlow;
      child.receiveShadow = !isTransparentOrGlow;
      preservedPbrMeshCount += 1;
    });
    return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
  }

  if (mode === 'preserve' && (assetId === 'wardrobe' || assetId === 'wardrobe_l_corner')) {
    const mirrored = assetId === 'wardrobe_l_corner' && itemParams?.wingSide === 'left';
    if (mirrored) clone.scale.x *= -1;
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const source = child.material;
      if (source instanceof THREE.MeshStandardMaterial && source.name) {
        let finish = wardrobeFinishes.get(source.name);
        if (!finish) {
          finish = source.clone();
          finish.userData.glbPreservedMultiMaterial = true;
          wardrobeFinishes.set(source.name, finish);
        }
        child.material = finish;
      }
      if (mirrored) { child.userData.keepUnmerged = true; child.userData.allowSettledBatch = true; }
      child.castShadow = castShadow && !source.transparent;
      child.receiveShadow = !source.transparent;
      preservedPbrMeshCount += 1;
    });
    return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
  }

  if (mode === 'preserve') {
    const bodyColorParam = typeof itemParams?.bodyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(itemParams.bodyColor) ? itemParams.bodyColor : null;
    const preserveCacheKey = `${bodyColorParam ?? ''}|${mapping.doubleSided === undefined ? 'auto' : mapping.doubleSided ? '1' : '0'}`;
    const recordedOwned = new Set<THREE.Material>();
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const rawMat = child.material;
      if (Array.isArray(rawMat)) {
        child.material = rawMat.map((m) => tuneAutomotiveMaterial(m, preserveCacheKey, bodyColorParam, mapping.doubleSided, recordedOwned, ownedMaterials));
      } else if (rawMat) {
        child.material = tuneAutomotiveMaterial(rawMat, preserveCacheKey, bodyColorParam, mapping.doubleSided, recordedOwned, ownedMaterials);
      }
      const assignedMats = Array.isArray(child.material) ? child.material : [child.material];
      const isTranslucent = assignedMats.some((m) => Boolean(m && (m.transparent || m.opacity < 0.98)));
      const isWarmGlow = assignedMats.some((m) => Boolean(m?.userData?.isWarmGlowDiffuser));
      child.castShadow = castShadow && !isTranslucent && !isWarmGlow;
      child.receiveShadow = !isTranslucent && !isWarmGlow;
      if (isWarmGlow) child.userData.keepUnmerged = true;
      preservedPbrMeshCount += 1;
    });
    return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
  }

  if (mode === 'white_sculpture') {
    const targetMat = materials.get(mapping.materialRole ?? 'furniture');
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.material = targetMat;
      child.castShadow = castShadow;
      child.receiveShadow = true;
      if (mapping.addEdgeLines !== false) addEdgeLines(child, materials.edgeLineSubtle, threshold);
      slotAssignedMeshCount += 1;
    });
    return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
  }

  const slot = mapping.materialSlot ?? inferGlbMaterialSlot(assetId);
  const uniqueRawMats = new Set<THREE.Material>();
  clone.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const rawMat = child.material;
    if (Array.isArray(rawMat)) { for (const m of rawMat) if (m) uniqueRawMats.add(m); }
    else if (rawMat) uniqueRawMats.add(rawMat);
  });
  const isMultiSlot = uniqueRawMats.size > 1;
  const ds = Boolean(mapping.doubleSided);

  clone.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = castShadow;
    child.receiveShadow = true;
    const rawMat = child.material;
    if (Array.isArray(rawMat)) {
      let meshHasPbr = false;
      child.material = rawMat.map((m) => {
        if (hasSourcePbrTexture(m)) { meshHasPbr = true; return tunePreservedPbrMaterial(m, slot); }
        return getLuxuryDarkSlotMaterial(slot, resolveUntexturedSubTone(m, isMultiSlot), ds);
      });
      if (meshHasPbr) preservedPbrMeshCount += 1; else slotAssignedMeshCount += 1;
    } else if (rawMat && hasSourcePbrTexture(rawMat)) {
      child.material = tunePreservedPbrMaterial(rawMat, slot);
      preservedPbrMeshCount += 1;
    } else {
      child.material = getLuxuryDarkSlotMaterial(slot, resolveUntexturedSubTone(rawMat, isMultiSlot), ds);
      slotAssignedMeshCount += 1;
    }
    if (mapping.addEdgeLines === true) addEdgeLines(child, materials.edgeLineSubtle, threshold);
  });

  return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
}

async function loadRawGlbScene(url: string, onProgress?: (loadedBytes: number, totalBytes: number) => void): Promise<THREE.Group> {
  if (customLoadHandler) return customLoadHandler(url, onProgress);
  const loader = getSharedGlbLoader();
  return new Promise<THREE.Group>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => resolve(gltf.scene),
      (evt) => {
        if (onProgress && evt) {
          onProgress(Number.isFinite(evt.loaded) ? evt.loaded : 0, evt.lengthComputable && Number.isFinite(evt.total) ? evt.total : 0);
        }
      },
      reject
    );
  });
}

export async function loadCachedRawGlbPrototype(
  url: string,
  onProgress?: (loadedBytes: number, totalBytes: number) => void,
  options?: { skipProtoMerge?: boolean }
): Promise<THREE.Group> {
  let cached = glbCache.get(url);
  if (!cached) {
    cached = loadRawGlbScene(url, onProgress)
      .then((sceneGroup) => {
        if (!options?.skipProtoMerge && !SKIP_PROTO_MERGE_URLS.has(url)) {
          mergeGroupMeshesByMaterial(sceneGroup, { disposeOriginals: true });
        }
        loadedGlbUrlSet.add(url);
        failedGlbUrlSet.delete(url);
        return sceneGroup;
      })
      .catch((err) => {
        failedGlbUrlSet.add(url);
        glbCache.delete(url);
        throw err;
      });
    glbCache.set(url, cached);
  }
  return cached;
}

function swapAttributePair(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, a: number, b: number): void {
  const size = attr.itemSize;
  const x0 = attr.getX(a); attr.setX(a, attr.getX(b)); attr.setX(b, x0);
  if (size >= 2) { const y0 = attr.getY(a); attr.setY(a, attr.getY(b)); attr.setY(b, y0); }
  if (size >= 3) { const z0 = attr.getZ(a); attr.setZ(a, attr.getZ(b)); attr.setZ(b, z0); }
  if (size >= 4) { const w0 = attr.getW(a); attr.setW(a, attr.getW(b)); attr.setW(b, w0); }
}

/** Positive-determinant X-axis mirror: clones mesh geometries, negates X pos/norm, and reverses triangle winding so scale stays > 0 with intact front-face culling. */
function mirrorObjectGeometryX(root: THREE.Object3D, ownedGeometries: THREE.BufferGeometry[]): void {
  root.traverse((obj) => {
    if (obj !== root && obj.position.x !== 0) obj.position.x = -obj.position.x;
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const geo = obj.geometry.clone();
    const pos = geo.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (!pos || pos.itemSize < 3) { geo.dispose(); return; }
    for (let i = 0; i < pos.count; i++) pos.setX(i, -pos.getX(i));
    pos.needsUpdate = true;

    const norm = geo.getAttribute('normal') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (norm && norm.itemSize >= 3) {
      for (let i = 0; i < norm.count; i++) norm.setX(i, -norm.getX(i));
      norm.needsUpdate = true;
    }

    const tangent = geo.getAttribute('tangent') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
    if (tangent && tangent.itemSize >= 3) {
      for (let i = 0; i < tangent.count; i++) {
        tangent.setX(i, -tangent.getX(i));
        if (tangent.itemSize >= 4) tangent.setW(i, -tangent.getW(i));
      }
      tangent.needsUpdate = true;
    }

    const idx = geo.index;
    if (idx) {
      for (let i = 0; i + 2 < idx.count; i += 3) {
        const b = idx.getX(i + 1);
        const c = idx.getX(i + 2);
        idx.setX(i + 1, c);
        idx.setX(i + 2, b);
      }
      idx.needsUpdate = true;
    } else {
      const attrs = Object.values(geo.attributes) as Array<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>;
      for (let i = 0; i + 2 < pos.count; i += 3) {
        for (const attr of attrs) swapAttributePair(attr, i + 1, i + 2);
      }
      for (const attr of attrs) attr.needsUpdate = true;
    }

    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    obj.geometry = geo;
    ownedGeometries.push(geo);
  });
  root.updateMatrixWorld(true);
}

export async function loadNormalizedGlbAsset(
  mapping: GlbAssetMapping,
  targetSize: DimensionsMm,
  pivotY: PivotY,
  pivotZ: PivotZ,
  materials: WhiteModelMaterials,
  options?: GlbLoadOptions
): Promise<THREE.Group> {
  const cached = loadCachedRawGlbPrototype(mapping.url, options?.onProgress);

  const clone = (await cached).clone(true);
  const ownedGeometries: THREE.BufferGeometry[] = [];
  if (options?.assetId === 'sofa_l_shape' && options?.itemParams?.chaiseSide === 'left') {
    mirrorObjectGeometryX(clone, ownedGeometries);
  }
  if (mapping.sourceForwardRotationDeg) {
    clone.rotation.y += THREE.MathUtils.degToRad(mapping.sourceForwardRotationDeg);
    clone.updateMatrixWorld(true);
  }

  const effectiveMapping = options?.materialMode && !mapping.materialMode ? { ...mapping, materialMode: options.materialMode } : mapping;
  const matStats = applyGlbMaterialMode(clone, effectiveMapping, materials, options?.assetId, options?.itemParams);

  const refTarget = (mapping.scaleRefNodeName ? clone.getObjectByName(mapping.scaleRefNodeName) : null) ?? clone;
  let normRoot: THREE.Object3D = clone;
  if (mapping.autoAlignLongAxis) {
    const preRawSize = new THREE.Box3().setFromObject(refTarget).getSize(new THREE.Vector3());
    const rawHasLongAxis = Math.max(preRawSize.x, preRawSize.z) > Math.min(preRawSize.x, preRawSize.z) * 1.15;
    const targetHasLongAxis = Math.max(targetSize.width, targetSize.depth) > Math.min(targetSize.width, targetSize.depth) * 1.15;
    if (rawHasLongAxis && targetHasLongAxis && (preRawSize.x > preRawSize.z) !== (targetSize.width > targetSize.depth)) {
      clone.rotation.y += Math.PI / 2;
      const rotWrapper = new THREE.Group();
      rotWrapper.name = 'glb_axis_align';
      rotWrapper.add(clone);
      normRoot = rotWrapper;
      normRoot.updateMatrixWorld(true);
    }
  }

  const rawSize = new THREE.Box3().setFromObject(refTarget).getSize(new THREE.Vector3());
  const sx = rawSize.x > 1e-5 ? mm(targetSize.width) / rawSize.x : 1;
  const sy = rawSize.y > 1e-5 ? mm(targetSize.height) / rawSize.y : 1;
  const sz = rawSize.z > 1e-5 ? mm(targetSize.depth) / rawSize.z : 1;

  let appliedUniformScale = Math.min(sx, sy, sz);
  if (mapping.preserveAspect) normRoot.scale.multiplyScalar(appliedUniformScale);
  else {
    normRoot.scale.set(normRoot.scale.x * sx, normRoot.scale.y * sy, normRoot.scale.z * sz);
    appliedUniformScale = (sx + sy + sz) / 3;
  }
  normRoot.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(refTarget);
  const center = scaledBox.getCenter(new THREE.Vector3());
  const offsetY = pivotY === 'center' ? -center.y : pivotY === 'top' ? -scaledBox.max.y : -scaledBox.min.y;
  const offsetZ = pivotZ === 'back' ? -scaledBox.min.z : -center.z;
  normRoot.position.set(normRoot.position.x - center.x, normRoot.position.y + offsetY, normRoot.position.z + offsetZ);
  normRoot.updateMatrixWorld(true);

  if (mapping.scaleRefNodeName) {
    mergeGroupMeshesByMaterial(clone, {
      disposeOriginals: false,
      onCreatedGeometry: (g) => { ownedGeometries.push(g); },
    });
  }

  const wrapper = new THREE.Group();
  wrapper.name = `glb:${mapping.url}`;
  wrapper.userData = {
    isGlbAsset: true,
    glbUrl: mapping.url,
    glbMaterialMode: matStats.mode,
    glbPreservedPbrMeshCount: matStats.preservedPbrMeshCount,
    glbSlotAssignedMeshCount: matStats.slotAssignedMeshCount,
    ownedMaterials: [...matStats.ownedMaterials],
    ...(ownedGeometries.length > 0 ? { ownedGeometries } : {}),
  };
  wrapper.add(normRoot);

  bindDynamicGlbAnchors(wrapper, clone, options?.assetId, appliedUniformScale, options?.itemParams);
  return wrapper;
}

function buildBoxVerts(cx: number, cy: number, cz: number, w: number, h: number, d: number): number[] {
  const box = new THREE.BoxGeometry(w, h, d);
  box.translate(cx, cy, cz);
  const nonIndexed = box.toNonIndexed();
  const arr = Array.from(nonIndexed.getAttribute('position').array as Float32Array);
  box.dispose();
  nonIndexed.dispose();
  return arr;
}

function bindDynamicGlbAnchors(
  wrapper: THREE.Group,
  clone: THREE.Object3D,
  assetId: string | undefined,
  uniformScale: number,
  itemParams?: Record<string, number | string | boolean>
): void {
  if (!assetId) return;
  wrapper.updateMatrixWorld(true);
  const localBox = new THREE.Box3().setFromObject(wrapper);
  const localSize = localBox.getSize(new THREE.Vector3());

  if (assetId === 'car_sedan') {
    const wheelMeshes: THREE.Object3D[] = [];
    let headlightMesh: THREE.Object3D | undefined, taillightMesh: THREE.Object3D | undefined;
    let headlightMaterial: THREE.MeshStandardMaterial | undefined, taillightMaterial: THREE.MeshStandardMaterial | undefined;
    let canopyGlassMaterial: THREE.MeshStandardMaterial | undefined;

    const findStdMatByName = (obj: THREE.Object3D, token: string): THREE.MeshStandardMaterial | undefined => {
      let found: THREE.MeshStandardMaterial | undefined;
      obj.traverse((child) => {
        if (found || !(child instanceof THREE.Mesh)) return;
        const list = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of list) if (m instanceof THREE.MeshStandardMaterial && m.name.toLowerCase().includes(token)) { found = m; return; }
        if (!found && list[0] instanceof THREE.MeshStandardMaterial) found = list[0];
      });
      return found;
    };

    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        if (!canopyGlassMaterial) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) if (m instanceof THREE.MeshStandardMaterial && m.name.toLowerCase().includes('carglass')) { canopyGlassMaterial = m; break; }
        }
      }
      const n = obj.name || '';
      if (/^car_wheel_(L|R)_(F|R)$/i.test(n)) wheelMeshes.push(obj);
      else if (n === 'car_headlight_bar') { headlightMesh = obj; headlightMaterial = findStdMatByName(obj, 'headlight'); }
      else if (n === 'car_taillight_bar') { taillightMesh = obj; taillightMaterial = findStdMatByName(obj, 'taillight'); }
    });

    const dynamicCarParts = new Set<THREE.Object3D>(wheelMeshes);
    if (headlightMesh) dynamicCarParts.add(headlightMesh);
    if (taillightMesh) dynamicCarParts.add(taillightMesh);
    const isDynamicCarMesh = (m: THREE.Mesh): boolean => {
      for (let p: THREE.Object3D | null = m; p && p !== clone; p = p.parent) if (dynamicCarParts.has(p)) return true;
      return false;
    };
    const ownedGeos = (wrapper.userData.ownedGeometries as THREE.BufferGeometry[] | undefined) ?? [];
    mergeGroupMeshesByMaterial(clone as THREE.Group, {
      keepPredicate: isDynamicCarMesh, disposeOriginals: false,
      onCreatedGeometry: (g) => { ownedGeos.push(g); },
    });

    const uberMergeSubtree = (host: THREE.Object3D, skipFn?: (m: THREE.Mesh) => boolean) => {
      const candidates: THREE.Mesh[] = [];
      const isSpecial = (m: THREE.Material) => m === canopyGlassMaterial || m === headlightMaterial || m === taillightMaterial;
      host.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || !o.visible || skipFn?.(o)) return;
        if (Array.isArray(o.material) ? o.material.some(isSpecial) : isSpecial(o.material)) return;
        candidates.push(o);
      });
      if (candidates.length < 1 || (candidates.length < 2 && !candidates.some((c) => Array.isArray(c.material)))) return;
      const built = buildNonDestructiveMergedBatch(candidates, host, { enableOpaquePbrUberBatch: true, unifyOpaqueReceiveShadow: true });
      if (built.batchedSources.length >= 1) {
        ownedGeos.push(...built.createdGeometries);
        for (const m of built.batchedSources) m.parent?.remove(m);
        for (const ch of [...built.group.children]) { ch.raycast = THREE.Mesh.prototype.raycast; host.add(ch); }
      } else {
        for (const g of built.createdGeometries) g.dispose();
      }
    };
    uberMergeSubtree(clone, isDynamicCarMesh);
    for (const w of wheelMeshes) uberMergeSubtree(w);
    clone.updateMatrixWorld(true);
    clone.traverse((o) => { if (o !== clone && !wheelMeshes.includes(o)) o.matrixAutoUpdate = false; });

    const lowerH = Math.max(0.25, localSize.y * 0.42), cabinH = Math.max(0.2, localSize.y * 0.36);
    const cx = (localBox.min.x + localBox.max.x) * 0.5, cz = (localBox.min.z + localBox.max.z) * 0.5;
    const proxyPositions = new Float32Array([
      ...buildBoxVerts(cx, localBox.min.y + 0.14 + lowerH * 0.5, cz, Math.max(0.4, localSize.x * 0.86), lowerH, Math.max(0.8, localSize.z * 0.94)),
      ...buildBoxVerts(cx, localBox.min.y + 0.14 + lowerH + cabinH * 0.45, cz - localSize.z * 0.04, Math.max(0.35, localSize.x * 0.72), cabinH, Math.max(0.6, localSize.z * 0.54)),
    ]);
    const shadowProxyGeo = new THREE.BufferGeometry();
    shadowProxyGeo.setAttribute('position', new THREE.BufferAttribute(proxyPositions, 3));
    shadowProxyGeo.computeVertexNormals();
    shadowProxyGeo.computeBoundingBox();
    shadowProxyGeo.computeBoundingSphere();

    if (!sharedCarShadowProxyMat) {
      sharedCarShadowProxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, transparent: true, side: THREE.FrontSide });
      sharedCarShadowProxyMat.name = 'CarShadowProxyMat';
      sharedCarShadowProxyMat.userData.sharedCachedMaterial = true;
    }
    const shadowProxyMesh = new THREE.Mesh(shadowProxyGeo, sharedCarShadowProxyMat);
    shadowProxyMesh.name = 'car_shadow_proxy';
    shadowProxyMesh.castShadow = true;
    shadowProxyMesh.receiveShadow = false;
    shadowProxyMesh.raycast = () => {};
    shadowProxyMesh.userData = { isShadowProxy: true, triangleCount: proxyPositions.length / 9 };
    wrapper.add(shadowProxyMesh);
    ownedGeos.push(shadowProxyGeo);

    const owned = (wrapper.userData.ownedMaterials as THREE.Material[] | undefined) ?? [];
    owned.push(sharedCarShadowProxyMat);
    Object.assign(wrapper.userData, {
      ownedMaterials: owned,
      ownedGeometries: ownedGeos,
      shadowProxyMesh,
      shadowProxyTriangles: proxyPositions.length / 9,
      wheelMeshes,
      wheelRadiusM: 0.333 * Math.max(0.25, uniformScale),
      ...(headlightMesh ? { headlightMesh } : {}),
      ...(taillightMesh ? { taillightMesh } : {}),
      ...(headlightMaterial ? { headlightMaterial } : {}),
      ...(taillightMaterial ? { taillightMaterial } : {}),
      ...(canopyGlassMaterial ? { canopyGlassMaterial } : {}),
      chargePortLocal: new THREE.Vector3((itemParams?.chargePortSide === 'right' ? -1 : 1) * (localSize.x * 0.43 + 0.01), localBox.min.y + localSize.y * 0.54, localBox.min.z + localSize.z * 0.24),
      cabinCenterLocal: new THREE.Vector3(0, localBox.min.y + localSize.y * 0.72, -localSize.z * 0.05),
      cabinSizeM: { w: localSize.x * 0.74, h: localSize.y * 0.42, d: localSize.z * 0.5 },
    });
    return;
  }

  if (assetId === 'ev_charger_wallbox') {
    const statusRingMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e2430, emissive: new THREE.Color(0x000000), emissiveIntensity: 0, roughness: 0.22, metalness: 0.15,
    });
    // Batch 10 ev_charger_wallbox.glb: front ceramic face sits at maxZ - 18.9mm (raw +0.0411), LED recess floor at maxZ - 20.9mm (raw +0.0391), Type-2 socket collar at maxZ (raw +0.0600)
    const statusRingMesh = new THREE.Mesh(new THREE.BoxGeometry(0.014, Math.max(0.11, localSize.y * 0.4), 0.003), statusRingMaterial);
    statusRingMesh.name = 'ev_charger_status_strip';
    statusRingMesh.position.set(0, localBox.min.y + localSize.y * 0.56, localBox.max.z - localSize.z * 0.16);
    statusRingMesh.userData.keepUnmerged = true;
    wrapper.add(statusRingMesh);

    const owned = (wrapper.userData.ownedMaterials as THREE.Material[] | undefined) ?? [];
    owned.push(statusRingMaterial);
    Object.assign(wrapper.userData, {
      ownedMaterials: owned,
      cableAnchorLocal: new THREE.Vector3(0, localBox.min.y + localSize.y * 0.14, localBox.max.z + 0.014),
      statusRingMesh,
      statusRingMaterial,
    });
  }
}

export const isGlbUrlCached = (url: string): boolean => loadedGlbUrlSet.has(url);
export const getLoadedGlbCount = (): number => loadedGlbUrlSet.size;

export function getGlbLoaderStats() {
  return {
    loadedUrlCount: loadedGlbUrlSet.size,
    failedUrlCount: failedGlbUrlSet.size,
    cachedUrlCount: glbCache.size,
    localDracoPath: LOCAL_DRACO_DECODER_PATH,
  };
}

export function setGlbLoadHandlerForTest(handler: GlbRawLoadHandler | null): void {
  customLoadHandler = handler;
}

export function resetGlbAdapterForTest(): void {
  customLoadHandler = null;
  glbCache.clear();
  loadedGlbUrlSet.clear();
  failedGlbUrlSet.clear();
  for (const map of [luxuryDarkSlotCache, wardrobeFinishes, sanitaryFinishes]) {
    for (const mat of map.values()) mat.dispose();
    map.clear();
  }
}

const FINAL_APPLIANCE_GLB_OVERRIDES: Record<string, GlbAssetMapping> = Object.fromEntries([
  externalBlenderPackGlbSpec('ac_wall_indoor', false, false),
  externalBlenderPackGlbSpec('washer_dryer', false, true),
  externalBlenderPackGlbSpec('air_purifier', true, true),
]);

const DRACO_35_PACK_GLB_OVERRIDES: Record<string, GlbAssetMapping> = Object.fromEntries([
  glbSpec('car_sedan', undefined, true, true, { materialMode: 'preserve', doubleSided: false }),
  ...(['bathtub', 'bathroom_vanity', 'double_vanity'] as const).map((id) => glbSpec(id, 'ceramic', false, true, { materialMode: 'preserve' })),
  ...(['wardrobe', 'wardrobe_l_corner'] as const).map((id) => glbSpec(id, undefined, false, true, { materialMode: 'preserve' })),
]);

const BLENDER_5_FURNITURE_GLB_OVERRIDES: Record<string, GlbAssetMapping> = Object.fromEntries([
  glbSpec('screen_partition', undefined, true, true, { materialMode: 'preserve', doubleSided: true }),
  glbSpec('bay_window_seat', undefined, false, true, { materialMode: 'preserve' }),
  glbSpec('shared_long_desk', undefined, false, true, { materialMode: 'preserve' }),
  glbSpec('glass_display_cabinet', undefined, false, true, { materialMode: 'preserve', doubleSided: true }),
  glbSpec('balcony_planter_strip', undefined, false, true, { materialMode: 'preserve' }),
]);

/** Issue #700: 外置按需加载目录 `/models/blender-pack/*.glb`（存放于 Next.js `public/models/blender-pack/`，严守 `public/twin-3d <= 8.0 MiB`） */
export const BLENDER_PACK_EXTERNAL_GLB_OVERRIDES: Record<string, GlbAssetMapping> = Object.fromEntries([
  externalBlenderPackGlbSpec('water_bar_island', false, true),
  externalBlenderPackGlbSpec('laundry_sink_cabinet', false, true),
  externalBlenderPackGlbSpec('oven_tall_cabinet', false, true),
  externalBlenderPackGlbSpec('smart_drying_rack', false, false, { doubleSided: true }),
  externalBlenderPackGlbSpec('interior_flush_door', false, true),
  externalBlenderPackGlbSpec('panoramic_sliding_window', false, false, { doubleSided: true }),
  externalBlenderPackGlbSpec('walnut_slat_wall_panel', false, false),
  externalBlenderPackGlbSpec('stone_tv_feature_wall', false, false),
  externalBlenderPackGlbSpec('minimal_baseboard_footlight', false, false),
  externalBlenderPackGlbSpec('recessed_curtain_pelmet', false, false, { doubleSided: true }),
  // 同时服务 AI 3D 识图卫浴吊顶场景（硬件精模展台已收录）
  externalBlenderPackGlbSpec('bathroom_heater_ceiling', false, false),
  // Issue #709: 5 大旗舰家具 DeepSeek 展厅级精模 Batch 1（外置按需加载，preserve 完整 PBR+AO）
  externalBlenderPackGlbSpec('sofa_l_shape', false, true),
  externalBlenderPackGlbSpec('bed_master_king', false, true),
  externalBlenderPackGlbSpec('coffee_table_rect', false, true, { scaleRefNodeName: 'Body' }),
  externalBlenderPackGlbSpec('tv_console', false, true),
  externalBlenderPackGlbSpec('dining_table', false, true, { autoAlignLongAxis: true }),
  // Issue #711: 5 款高频软装与灯具 DeepSeek 展厅级精模 Batch 2（外置按需加载，preserve 完整 PBR+AO+Warm_Glow）
  externalBlenderPackGlbSpec('dining_chair', true, true),
  externalBlenderPackGlbSpec('sofa_3seat', false, true),
  externalBlenderPackGlbSpec('sideboard', false, true),
  externalBlenderPackGlbSpec('pendant_light', true, false),
  externalBlenderPackGlbSpec('floor_lamp', true, true),
  // Issue #730: 旗舰超薄吸顶半球摄像头 DeepSeek v3（Ø104×64mm，顶盘 y=0.000 贴顶，2 DC，preserve 原生 PBR+AO+Optical_Lens_Glass Clearcoat）
  externalBlenderPackGlbSpec('smart_camera', true, false),
  // Issue #714: 5 大核心家具 DeepSeek 展厅级精模 Batch 3（外置按需加载，preserve 完整 PBR+AO+Warm_Glow）
  externalBlenderPackGlbSpec('armchair', true, true),
  externalBlenderPackGlbSpec('bed_guest_minimal', false, true),
  externalBlenderPackGlbSpec('entry_cabinet', false, true),
  externalBlenderPackGlbSpec('kitchen_island', false, true),
  externalBlenderPackGlbSpec('bookshelf', false, true),
  // Issue #718: 5 款高频配角软装 DeepSeek 展厅级精模 Batch 4（外置按需加载，preserve 完整 PBR+AO，+Z 正向，y=0 贴地）
  externalBlenderPackGlbSpec('nightstand', true, true),
  externalBlenderPackGlbSpec('bar_stool', true, true),
  externalBlenderPackGlbSpec('side_table_round', true, true),
  externalBlenderPackGlbSpec('desk_study', false, true),
  externalBlenderPackGlbSpec('office_chair', true, true),
  // Issue #720: 5 大核心家具与绿植 DeepSeek 展厅级精模 Batch 5（外置按需加载，preserve 完整 PBR+AO+Warm_Glow，+Z 正向，y=0 贴地）
  externalBlenderPackGlbSpec('fridge_double', false, true),
  externalBlenderPackGlbSpec('dressing_table', true, true),
  externalBlenderPackGlbSpec('potted_plant', true, false),
  externalBlenderPackGlbSpec('bed_double', false, true),
  externalBlenderPackGlbSpec('shoe_bench', true, true),
  // Issue #722: 5 大意式雕塑感家具与绿植 DeepSeek 展厅级精模 Batch 6（外置按需加载，preserve 完整 PBR+AO，+Z 正向，y=0 贴地）
  externalBlenderPackGlbSpec('coffee_table_round_set', true, true),
  externalBlenderPackGlbSpec('dining_table_round', true, true),
  externalBlenderPackGlbSpec('sofa_curved', false, true),
  externalBlenderPackGlbSpec('bed_bench', true, true),
  externalBlenderPackGlbSpec('indoor_planter', true, false, { doubleSided: true }),
  // Issue #726: 5 大高频室内件与家电卫浴 DeepSeek 展厅级精模 Batch 7（外置按需加载，preserve 完整 PBR+AO，+Z 正向，y=0 贴地）
  externalBlenderPackGlbSpec('bed_single', false, true),
  externalBlenderPackGlbSpec('tea_table', true, true),
  externalBlenderPackGlbSpec('washer_dryer', false, true),
  externalBlenderPackGlbSpec('toilet_standard', true, false),
  externalBlenderPackGlbSpec('air_purifier', true, true),
  // Issue #732: 5 大庭院与户外 DeepSeek 展厅级精模 Batch 8（外置按需加载，preserve 完整 PBR+AO，+Z 正向，y=0 贴地）
  externalBlenderPackGlbSpec('outdoor_dining_table', false, true, { autoAlignLongAxis: true }),
  externalBlenderPackGlbSpec('patio_lounge_chair', true, true),
  externalBlenderPackGlbSpec('outdoor_table_round', true, true),
  externalBlenderPackGlbSpec('outdoor_armchair', true, true),
  externalBlenderPackGlbSpec('courtyard_tree', true, false, { doubleSided: true }),
  // Issue #735: 5 大高频智能家电与卫浴 DeepSeek 展厅级精模 Batch 9 收官（外置按需加载，preserve 完整 PBR+AO，+Z 正向，y=0 贴地）
  externalBlenderPackGlbSpec('ac_wall_indoor', false, false),
  externalBlenderPackGlbSpec('tv_wall', false, false),
  externalBlenderPackGlbSpec('range_hood', true, false),
  externalBlenderPackGlbSpec('mirror_cabinet', false, false),
  externalBlenderPackGlbSpec('shower_set', true, false),
  // Issue #743: 收官 Batch 10 最后 3 款 DeepSeek 展厅级精模（外置按需加载，preserve 完整 PBR+AO，+Z 正向，y=0 贴地，全库低模清零）
  externalBlenderPackGlbSpec('ev_charger_wallbox', true, false),
  externalBlenderPackGlbSpec('wall_boiler', true, false),
  externalBlenderPackGlbSpec('art_pedestal', true, false),
]);

export const GLB_ASSET_OVERRIDES: Record<string, GlbAssetMapping> = {
  ...Object.assign(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides, FINAL_APPLIANCE_GLB_OVERRIDES),
  ...DRACO_35_PACK_GLB_OVERRIDES,
  ...BLENDER_5_FURNITURE_GLB_OVERRIDES,
  ...BLENDER_PACK_EXTERNAL_GLB_OVERRIDES,
};

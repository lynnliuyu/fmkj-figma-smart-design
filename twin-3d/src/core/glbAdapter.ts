import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DEFAULT_STUDIO_VISUAL_CONFIG, glbSpec } from './assetCatalogConfig';
import { addEdgeLines, mm } from './geometryUtils';
import type { DimensionsMm, PivotY, PivotZ, WhiteMaterialRole, WhiteModelMaterials } from './types';

export type GlbMaterialMode = 'luxury_dark' | 'white_sculpture' | 'preserve';

export type GlbMaterialSlot =
  | 'fabric_sofa'
  | 'warm_wood'
  | 'brushed_metal'
  | 'ceramic'
  | 'foliage'
  | 'appliance_glass';

export interface GlbAssetMapping {
  /** 指向 twin-3d/public/models/... 的相对静态路径（如 `./models/sofa_curved.glb`） */
  url: string;
  /** 外部模型若不是 +Z 正向，可配置 Y 轴修正角（度） */
  sourceForwardRotationDeg?: number;
  /** 是否保持原始长宽比等比缩放，false 表示严格贴合目标包围盒 */
  preserveAspect?: boolean;
  /** 材质模式：默认 'luxury_dark'（保留源 PBR 贴图或按品类赋予暗夜轻奢质感），可选 'white_sculpture' */
  materialMode?: GlbMaterialMode;
  /** 无贴图白模在 'luxury_dark' 模式下的语义材质槽（缺省按 assetId 自动推断） */
  materialSlot?: GlbMaterialSlot;
  /** 'white_sculpture' 模式下统一覆写的白模语义材质槽 */
  materialRole?: WhiteMaterialRole;
  /** 折边线角度阈值（度），默认 28° */
  edgeThresholdDeg?: number;
  /** 是否在 'luxury_dark' 模式下额外叠加描边线（默认 false，保留 PBR 质感） */
  addEdgeLines?: boolean;
  /** 是否投射平行光阴影（默认主家具 true，小饰品可设为 false） */
  castShadow?: boolean;
  /** 是否开启双面渲染（修复部分外部 3dsMax/Blender 导出模型单面法线翻转导致的穿透问题） */
  doubleSided?: boolean;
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

export type GlbRawLoadHandler = (
  url: string,
  onProgress?: (loadedBytes: number, totalBytes: number) => void
) => Promise<THREE.Group>;

const LOCAL_DRACO_DECODER_PATH = './draco/';

let sharedLoader: GLTFLoader | null = null;
let sharedDracoLoader: DRACOLoader | null = null;
let customLoadHandler: GlbRawLoadHandler | null = null;

const glbCache = new Map<string, Promise<THREE.Group>>();
const loadedGlbUrlSet = new Set<string>();
const failedGlbUrlSet = new Set<string>();
const luxuryDarkSlotCache = new Map<string, THREE.MeshStandardMaterial>();
const wardrobeFinishes = new Map<string, THREE.MeshStandardMaterial>();
const sanitaryFinishes = new Map<string, THREE.Material>();
const SANITARY_PRESERVE_IDS = new Set([
  'bathtub',
  'double_vanity',
  'bathroom_vanity',
  'mirror_cabinet',
]);

function createConfiguredGlbLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  // 本地自带 MeshoptDecoder（零外部 CDN）
  loader.setMeshoptDecoder(MeshoptDecoder);
  // 本地自带 Draco 解码器（./draco/，严格零外部 CDN）
  if (typeof window !== 'undefined' && typeof Worker !== 'undefined') {
    if (!sharedDracoLoader) {
      sharedDracoLoader = new DRACOLoader();
      sharedDracoLoader.setDecoderPath(LOCAL_DRACO_DECODER_PATH);
    }
    loader.setDRACOLoader(sharedDracoLoader);
  }
  return loader;
}

export function getSharedGlbLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = createConfiguredGlbLoader();
  }
  return sharedLoader;
}

/** 根据资产 ID 自动推断暗夜轻奢语义材质槽（当外部 GLB 为无贴图白模时启用） */
export function inferGlbMaterialSlot(assetId?: string): GlbMaterialSlot {
  if (!assetId) return 'warm_wood';
  const id = assetId.toLowerCase();
  if (id.includes('plant') || id.includes('tree') || id.includes('foliage')) {
    return 'foliage';
  }
  if (id.includes('outdoor') || id.includes('patio')) {
    return 'warm_wood';
  }
  if (
    id.includes('sofa') ||
    id.includes('bed') ||
    id.includes('armchair') ||
    id.includes('chair') ||
    id.includes('bench') ||
    id.includes('rug') ||
    id.includes('curtain')
  ) {
    return 'fabric_sofa';
  }
  if (
    id.includes('toilet') ||
    id.includes('sink') ||
    id.includes('basin') ||
    id.includes('bath') ||
    id.includes('vanity') ||
    id.includes('mirror_cabinet') ||
    id.includes('boiler')
  ) {
    return 'ceramic';
  }
  if (
    (id.includes('tv') && !id.includes('console')) ||
    id.includes('fridge') ||
    id.includes('washer') ||
    id.includes('hood') ||
    id.includes('purifier') ||
    id.includes('ac_') ||
    id.includes('panel') ||
    id.includes('speaker') ||
    id.includes('router') ||
    id.includes('wifi')
  ) {
    return 'appliance_glass';
  }
  if (
    id.includes('shower') ||
    id.includes('faucet') ||
    id.includes('light') ||
    id.includes('lamp') ||
    id.includes('stool') ||
    id.includes('ev_charger') ||
    id.includes('switch') ||
    id.includes('lock') ||
    id.includes('sensor') ||
    id.includes('camera')
  ) {
    return 'brushed_metal';
  }
  return 'warm_wood';
}

const LUXURY_DARK_SLOT_PRESETS: Record<
  GlbMaterialSlot,
  {
    color: number;
    roughness: number;
    metalness: number;
    envMapIntensity: number;
  }
> = {
  fabric_sofa: {
    color: 0x8f8b80, // 温润亚麻燕麦织物（高定套房柔光受光层次）
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.36,
  },
  warm_wood: {
    color: 0x7a695c, // 温润胡桃木饰面（chromaSpread < 0.25 严格守住基线）
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.44,
  },
  brushed_metal: {
    color: 0x6c6d70, // 哑光深钛金属
    roughness: 0.3,
    metalness: 0.84,
    envMapIntensity: 0.78,
  },
  ceramic: {
    color: 0xc6c3bc, // 素雅暖白瓷
    roughness: 0.26,
    metalness: 0.04,
    envMapIntensity: 0.5,
  },
  foliage: {
    color: 0x525e51, // 克制建筑鼠尾草灰绿
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.26,
  },
  appliance_glass: {
    color: 0x1c1f25, // 低反射抗眩光 OLED 曜石深黑玻璃（杜绝息屏/斜视杂乱高光亮斑）
    roughness: 0.46,
    metalness: 0.14,
    envMapIntensity: 0.18,
  },
};

export type GlbMaterialTone = 'base' | 'dark' | 'light';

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
    let roughness = p.roughness;
    let metalness = p.metalness;
    let envMapIntensity = p.envMapIntensity;

    if (tone === 'dark') {
      // 深邃对比饰件槽（床架、电视边框、冰箱内嵌拉手、椅脚等）
      baseColor.multiplyScalar(slot === 'appliance_glass' ? 0.62 : 0.42);
      roughness = slot === 'appliance_glass' ? Math.max(0.42, roughness - 0.04) : Math.max(0.24, roughness - 0.14);
      metalness = slot === 'appliance_glass' ? Math.min(0.26, metalness + 0.08) : Math.min(0.82, metalness + 0.22);
      envMapIntensity = slot === 'appliance_glass' ? Math.min(0.24, envMapIntensity + 0.05) : Math.min(0.75, envMapIntensity + 0.14);
    } else if (tone === 'light') {
      // 柔和提亮饰件槽（床品抱枕、浅暖桌面、金属银饰等）
      baseColor.lerp(new THREE.Color(0xf0ece4), slot === 'appliance_glass' ? 0.48 : 0.28);
      roughness = Math.min(0.92, roughness + 0.04);
    }

    mat = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness,
      metalness,
      envMapIntensity,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
    mat.userData.glbMaterialSlot = slot;
    mat.userData.glbMaterialTone = tone;
    luxuryDarkSlotCache.set(key, mat);
  }
  return mat;
}

function resolveUntexturedSubTone(mat: THREE.Material | null | undefined, multiSlot: boolean): GlbMaterialTone {
  if (!multiSlot || !mat) return 'base';
  const std = mat as THREE.MeshStandardMaterial;
  if (!std.color) return 'base';
  const luma = 0.299 * std.color.r + 0.587 * std.color.g + 0.114 * std.color.b;
  if (luma < 0.28) return 'dark';
  if (luma > 0.72) return 'light';
  return 'base';
}

function hasSourcePbrTexture(mat: THREE.Material): boolean {
  const std = mat as THREE.MeshStandardMaterial;
  return Boolean(std.map || std.normalMap || std.roughnessMap || std.metalnessMap || std.emissiveMap);
}

const tunedPreservedMaterialCache = new WeakMap<THREE.Material, Map<GlbMaterialSlot, THREE.Material>>();

const MAQUETTE_HARMONIZE_TINT: Record<GlbMaterialSlot, { tintHex: number; desaturate: number }> = {
  fabric_sofa: { tintHex: 0xd9d4cb, desaturate: 0.8 },
  warm_wood: { tintHex: 0xbab4aa, desaturate: 0.82 },
  brushed_metal: { tintHex: 0xb6b8bc, desaturate: 0.78 },
  ceramic: { tintHex: 0xe6e3dc, desaturate: 0.84 },
  foliage: { tintHex: 0x9aa698, desaturate: 0.55 },
  appliance_glass: { tintHex: 0x9da2aa, desaturate: 0.82 },
};

function tunePreservedPbrMaterial(
  sourceMat: THREE.Material,
  slot: GlbMaterialSlot = 'warm_wood'
): THREE.Material {
  let bySlot = tunedPreservedMaterialCache.get(sourceMat);
  const cached = bySlot?.get(slot);
  if (cached) return cached;
  const cloned = sourceMat.clone();
  if (cloned instanceof THREE.MeshStandardMaterial) {
    if (cloned.map) {
      cloned.map.colorSpace = THREE.SRGBColorSpace;
    }
    if (cloned.emissiveMap) {
      cloned.emissiveMap.colorSpace = THREE.SRGBColorSpace;
    }

    const emissiveLum =
      cloned.emissive.r * 0.2126 + cloned.emissive.g * 0.7152 + cloned.emissive.b * 0.0722;
    const isSelfLuminousScreen =
      Boolean(cloned.emissiveMap) || (emissiveLum > 0.05 && (cloned.emissiveIntensity ?? 1) > 0.35);

    // 保留屏幕自发光与灯具发光口；对其余外部杂色 PBR 贴图在 GPU 着色器内做建筑雕塑单色族调和
    if (!isSelfLuminousScreen) {
      const harm = MAQUETTE_HARMONIZE_TINT[slot];
      const tintColor = new THREE.Color(harm.tintHex);
      // 柔和收敛外来材质底色饱和度（保留原有明暗层次，彻底告别高饱和撞色）
      const hsl = { h: 0, s: 0, l: 0 };
      cloned.color.getHSL(hsl);
      cloned.color.setHSL(
        hsl.h,
        hsl.s * Math.max(0.06, 1 - harm.desaturate * 0.96),
        Math.min(0.88, Math.max(0.14, hsl.l))
      );
      cloned.color.lerp(tintColor, 0.36);

      if (cloned.map) {
        const desatStr = harm.desaturate.toFixed(3);
        const tr = tintColor.r.toFixed(4);
        const tg = tintColor.g.toFixed(4);
        const tb = tintColor.b.toFixed(4);
        cloned.customProgramCacheKey = () => `glb_maquette_harm_${slot}_v1`;
        cloned.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  float glbLuma = dot( sampledDiffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 maquetteMono = vec3( glbLuma ) * vec3( ${tr}, ${tg}, ${tb} );
  sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, maquetteMono, ${desatStr} );
  diffuseColor *= sampledDiffuseColor;
#endif`
          );
        };
      }
      cloned.userData.glbMaquetteHarmonized = true;
      cloned.userData.glbMaterialSlot = slot;
    }

    // 校准粗糙度与建筑棚拍柔光箱反射强度（哑光克制 + 金属丝绸转折）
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
  if (!bySlot) {
    bySlot = new Map();
    tunedPreservedMaterialCache.set(sourceMat, bySlot);
  }
  bySlot.set(slot, cloned);
  return cloned;
}

/**
 * 按材质模式处理已克隆的 GLB 场景树：
 * - `luxury_dark`（默认）：保留源模型 PBR 贴图并调优暗夜反射；若为无贴图白模，自动匹配暗夜轻奢语义材质槽；
 * - `preserve`：完整保留源多材质分工（如特斯拉 Model 3 的车漆/烟熏玻璃/轮胎/轮毂/前照灯/尾灯）并微调融入方案 A 棚拍光影；
 * - `white_sculpture`：全量覆写为统一白模哑光材质并叠加建筑折边细线。
 */
export function applyGlbMaterialMode(
  clone: THREE.Object3D,
  mapping: GlbAssetMapping,
  materials: WhiteModelMaterials,
  assetId?: string,
  itemParams?: Record<string, number | string | boolean>
): {
  preservedPbrMeshCount: number;
  slotAssignedMeshCount: number;
  mode: GlbMaterialMode;
  ownedMaterials: THREE.Material[];
} {
  const mode: GlbMaterialMode =
    mapping.materialMode ?? DEFAULT_STUDIO_VISUAL_CONFIG.glbMaterialMode ?? 'luxury_dark';
  const threshold = mapping.edgeThresholdDeg ?? 28;
  const castShadow = mapping.castShadow ?? true;
  let preservedPbrMeshCount = 0;
  let slotAssignedMeshCount = 0;
  const ownedMaterials: THREE.Material[] = [];

  if (mode === 'preserve' && assetId && SANITARY_PRESERVE_IDS.has(assetId)) {
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const source = child.material;
      if (source instanceof THREE.MeshStandardMaterial && source.name) {
        let finish = sanitaryFinishes.get(source.name);
        if (!finish) {
          if (source.name === 'Bath_MirrorGlass') {
            finish = new THREE.MeshPhysicalMaterial({
              name: source.name,
              color: 0xdce6f0,
              emissive: 0x58697a,
              emissiveIntensity: 0.36,
              metalness: 0.62,
              roughness: 0.08,
              clearcoat: 1.0,
              clearcoatRoughness: 0.04,
              envMapIntensity: 1.85,
            });
          } else if (source.name === 'Bath_Water') {
            finish = new THREE.MeshPhysicalMaterial({
              name: source.name,
              color: 0x7ad0df,
              roughness: 0.06,
              metalness: 0.04,
              clearcoat: 1.0,
              clearcoatRoughness: 0.04,
              envMapIntensity: 1.35,
              transparent: true,
              opacity: 0.44,
              depthWrite: false,
            });
          } else if (source.name === 'Bath_Ceramic') {
            finish = new THREE.MeshPhysicalMaterial({
              name: source.name,
              color: 0xf3f0ea,
              roughness: 0.18,
              metalness: 0.02,
              clearcoat: 0.72,
              clearcoatRoughness: 0.12,
              envMapIntensity: 0.68,
            });
          } else {
            finish = source.clone();
          }
          finish.userData.glbPreservedMultiMaterial = true;
          sanitaryFinishes.set(source.name, finish);
        }
        child.material = finish;
      }
      const isTransparentOrGlow =
        source instanceof THREE.MeshStandardMaterial &&
        (source.transparent || source.name === 'Bath_Water' || source.name === 'Bath_WarmLed');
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
      if (mirrored) {
        child.userData.keepUnmerged = true;
        child.userData.allowSettledBatch = true;
      }
      child.castShadow = castShadow && !source.transparent;
      child.receiveShadow = !source.transparent;
      preservedPbrMeshCount += 1;
    });
    return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
  }

  if (mode === 'preserve') {
    const bodyColorParam =
      typeof itemParams?.bodyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(itemParams.bodyColor)
        ? itemParams.bodyColor
        : null;
    const perCloneCache = new Map<THREE.Material, THREE.Material>();

    const tunePreservedAutomotiveMaterial = (rawMat: THREE.Material): THREE.Material => {
      const existing = perCloneCache.get(rawMat);
      if (existing) return existing;
      const rawName = rawMat.name || '';
      const name = rawName.toLowerCase();
      const targetSide = mapping.doubleSided ? THREE.DoubleSide : THREE.FrontSide;
      let tuned: THREE.Material;

      if (rawMat instanceof THREE.MeshStandardMaterial && name.includes('carbody')) {
        // 汽车级双层清漆（MeshPhysicalMaterial clearcoat），单面渲染+单面阴影彻底消除薄壳双面自阴影条纹
        const bodyMat = new THREE.MeshPhysicalMaterial({
          name: rawName,
          color: bodyColorParam ? new THREE.Color(bodyColorParam) : new THREE.Color(0xeae8e3),
          metalness: 0.42,
          roughness: 0.18,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          envMapIntensity: 1.35,
          side: targetSide,
          shadowSide: THREE.FrontSide,
        });
        bodyMat.userData.glbPreservedMultiMaterial = true;
        bodyMat.needsUpdate = true;
        tuned = bodyMat;
      } else if (rawMat instanceof THREE.MeshStandardMaterial && name.includes('carglass')) {
        // 深色高光全景天幕玻璃（双层清漆高光反射）
        const glassMat = new THREE.MeshPhysicalMaterial({
          name: rawName,
          color: new THREE.Color(0x0b0f16),
          metalness: 0.14,
          roughness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          envMapIntensity: 1.45,
          side: targetSide,
          shadowSide: THREE.FrontSide,
        });
        glassMat.userData.glbPreservedMultiMaterial = true;
        glassMat.needsUpdate = true;
        tuned = glassMat;
      } else {
        const cloned = rawMat.clone();
        if (cloned instanceof THREE.MeshStandardMaterial) {
          if (mapping.doubleSided !== undefined) {
            cloned.side = targetSide;
          }
          cloned.shadowSide = THREE.FrontSide;
          if (name.includes('cartire')) {
            cloned.color.setHex(0x16171a);
            cloned.metalness = 0.02;
            cloned.roughness = 0.88;
            cloned.envMapIntensity = 0.25;
          } else if (name.includes('carrim')) {
            cloned.color.setHex(0x9ca1aa);
            cloned.metalness = 0.88;
            cloned.roughness = 0.18;
            cloned.envMapIntensity = 1.25;
          } else if (name.includes('carheadlight')) {
            cloned.color.setHex(0xf3f7ff);
            cloned.emissive.setHex(0xe5f4ff);
            cloned.emissiveIntensity = 0.28;
            cloned.metalness = 0.06;
            cloned.roughness = 0.14;
          } else if (name.includes('cartaillight')) {
            cloned.color.setHex(0x7c1420);
            cloned.emissive.setHex(0xf43f5e);
            cloned.emissiveIntensity = 0.24;
            cloned.metalness = 0.08;
            cloned.roughness = 0.16;
          } else {
            // 完整保留 Blender Cycles 烘焙 AO / Clearcoat / Transmission / Emissive，并确保金属与胡桃木在暗夜/柔光箱下不黑死
            cloned.envMapIntensity = Math.max(cloned.envMapIntensity ?? 0.85, 0.85);
          }
          cloned.userData.glbPreservedMultiMaterial = true;
          cloned.needsUpdate = true;
        }
        tuned = cloned;
      }

      perCloneCache.set(rawMat, tuned);
      ownedMaterials.push(tuned);
      return tuned;
    };

    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = castShadow;
      child.receiveShadow = true;
      const rawMat = child.material;
      if (Array.isArray(rawMat)) {
        child.material = rawMat.map((m) => tunePreservedAutomotiveMaterial(m));
      } else if (rawMat) {
        child.material = tunePreservedAutomotiveMaterial(rawMat);
      }
      preservedPbrMeshCount += 1;
    });
    return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
  }

  if (mode === 'white_sculpture') {
    const targetMat = materials.get(mapping.materialRole ?? 'furniture');
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.material = targetMat;
        child.castShadow = castShadow;
        child.receiveShadow = true;
        if (mapping.addEdgeLines !== false) {
          addEdgeLines(child, materials.edgeLineSubtle, threshold);
        }
        slotAssignedMeshCount += 1;
      }
    });
    return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
  }

  const slot = mapping.materialSlot ?? inferGlbMaterialSlot(assetId);
  const uniqueRawMats = new Set<THREE.Material>();
  clone.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const rawMat = child.material;
    if (Array.isArray(rawMat)) {
      for (const m of rawMat) if (m) uniqueRawMats.add(m);
    } else if (rawMat) {
      uniqueRawMats.add(rawMat);
    }
  });
  const isMultiSlot = uniqueRawMats.size > 1;

  clone.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = castShadow;
    child.receiveShadow = true;

    const rawMat = child.material;
    if (Array.isArray(rawMat)) {
      let meshHasPbr = false;
      child.material = rawMat.map((m) => {
        if (hasSourcePbrTexture(m)) {
          meshHasPbr = true;
          return tunePreservedPbrMaterial(m, slot);
        }
        return getLuxuryDarkSlotMaterial(
          slot,
          resolveUntexturedSubTone(m, isMultiSlot),
          Boolean(mapping.doubleSided)
        );
      });
      if (meshHasPbr) preservedPbrMeshCount += 1;
      else slotAssignedMeshCount += 1;
    } else if (rawMat && hasSourcePbrTexture(rawMat)) {
      child.material = tunePreservedPbrMaterial(rawMat, slot);
      preservedPbrMeshCount += 1;
    } else {
      child.material = getLuxuryDarkSlotMaterial(
        slot,
        resolveUntexturedSubTone(rawMat, isMultiSlot),
        Boolean(mapping.doubleSided)
      );
      slotAssignedMeshCount += 1;
    }

    if (mapping.addEdgeLines === true) {
      addEdgeLines(child, materials.edgeLineSubtle, threshold);
    }
  });

  return { preservedPbrMeshCount, slotAssignedMeshCount, mode, ownedMaterials };
}

async function loadRawGlbScene(
  url: string,
  onProgress?: (loadedBytes: number, totalBytes: number) => void
): Promise<THREE.Group> {
  if (customLoadHandler) {
    return customLoadHandler(url, onProgress);
  }
  const loader = getSharedGlbLoader();
  return new Promise<THREE.Group>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => resolve(gltf.scene),
      (evt) => {
        if (onProgress && evt) {
          const loaded = Number.isFinite(evt.loaded) ? evt.loaded : 0;
          const total = evt.lengthComputable && Number.isFinite(evt.total) ? evt.total : 0;
          onProgress(loaded, total);
        }
      },
      (err) => reject(err)
    );
  });
}

/**
 * 外部 GLB/glTF 高压缩模型标准化热替换加载器
 * 自动完成：
 * 1. 通过本地 Meshopt / Draco 解码器加载并缓存源模型（支持实时字节进度回调）；
 * 2. 旋转修正正向至 +Z；
 * 3. 按 `luxury_dark`（默认）或 `white_sculpture` 规范化材质；
 * 4. 计算包围盒并按毫米目标尺寸归一化缩放；
 * 5. 重置本地原点严格匹配 pivotY ('bottom'|'center'|'top') 与 pivotZ ('back'|'center')，确保 #387 用电设备三态特效完全对齐。
 */
export async function loadNormalizedGlbAsset(
  mapping: GlbAssetMapping,
  targetSize: DimensionsMm,
  pivotY: PivotY,
  pivotZ: PivotZ,
  materials: WhiteModelMaterials,
  options?: GlbLoadOptions
): Promise<THREE.Group> {
  let cached = glbCache.get(mapping.url);
  if (!cached) {
    cached = loadRawGlbScene(mapping.url, options?.onProgress)
      .then((sceneGroup) => {
        loadedGlbUrlSet.add(mapping.url);
        failedGlbUrlSet.delete(mapping.url);
        return sceneGroup;
      })
      .catch((err) => {
        failedGlbUrlSet.add(mapping.url);
        glbCache.delete(mapping.url);
        throw err;
      });
    glbCache.set(mapping.url, cached);
  }

  const source = await cached;
  const clone = source.clone(true);

  if (mapping.sourceForwardRotationDeg) {
    clone.rotation.y += THREE.MathUtils.degToRad(mapping.sourceForwardRotationDeg);
    clone.updateMatrixWorld(true);
  }

  const effectiveMapping: GlbAssetMapping =
    options?.materialMode && !mapping.materialMode
      ? { ...mapping, materialMode: options.materialMode }
      : mapping;

  const matStats = applyGlbMaterialMode(
    clone,
    effectiveMapping,
    materials,
    options?.assetId,
    options?.itemParams
  );

  // 测量源包围盒并缩放至目标毫米尺寸
  const rawBox = new THREE.Box3().setFromObject(clone);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const sx = rawSize.x > 1e-5 ? mm(targetSize.width) / rawSize.x : 1;
  const sy = rawSize.y > 1e-5 ? mm(targetSize.height) / rawSize.y : 1;
  const sz = rawSize.z > 1e-5 ? mm(targetSize.depth) / rawSize.z : 1;

  let appliedUniformScale = Math.min(sx, sy, sz);
  if (mapping.preserveAspect) {
    clone.scale.multiplyScalar(appliedUniformScale);
  } else {
    clone.scale.set(clone.scale.x * sx, clone.scale.y * sy, clone.scale.z * sz);
    appliedUniformScale = (sx + sy + sz) / 3;
  }
  clone.updateMatrixWorld(true);

  // 重置原点严格匹配锚点规范
  const scaledBox = new THREE.Box3().setFromObject(clone);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  const offsetX = -center.x;
  let offsetY = -scaledBox.min.y;
  if (pivotY === 'center') offsetY = -center.y;
  if (pivotY === 'top') offsetY = -scaledBox.max.y;

  const offsetZ = pivotZ === 'back' ? -scaledBox.min.z : -center.z;
  clone.position.set(
    clone.position.x + offsetX,
    clone.position.y + offsetY,
    clone.position.z + offsetZ
  );
  clone.updateMatrixWorld(true);

  const wrapper = new THREE.Group();
  wrapper.name = `glb:${mapping.url}`;
  wrapper.userData = {
    isGlbAsset: true,
    glbUrl: mapping.url,
    glbMaterialMode: matStats.mode,
    glbPreservedPbrMeshCount: matStats.preservedPbrMeshCount,
    glbSlotAssignedMeshCount: matStats.slotAssignedMeshCount,
    ownedMaterials: [...matStats.ownedMaterials],
  };
  wrapper.add(clone);

  // 为需要物理可动关节/锚点的外部 GLB 自动绑定运行时接口（特斯拉 4 轮/前后灯/充电口 + EV 充电桩指示灯与枪口）
  bindDynamicGlbAnchors(
    wrapper,
    clone,
    options?.assetId,
    appliedUniformScale,
    options?.itemParams
  );

  return wrapper;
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
  const localSize = new THREE.Vector3();
  localBox.getSize(localSize);

  if (assetId === 'car_sedan') {
    const wheelMeshes: THREE.Object3D[] = [];
    let headlightMesh: THREE.Object3D | undefined;
    let taillightMesh: THREE.Object3D | undefined;
    let headlightMaterial: THREE.MeshStandardMaterial | undefined;
    let taillightMaterial: THREE.MeshStandardMaterial | undefined;
    let canopyGlassMaterial: THREE.MeshStandardMaterial | undefined;

    const findStdMatByName = (obj: THREE.Object3D, token: string): THREE.MeshStandardMaterial | undefined => {
      let found: THREE.MeshStandardMaterial | undefined;
      obj.traverse((child) => {
        if (found || !(child instanceof THREE.Mesh)) return;
        const list = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of list) {
          if (m instanceof THREE.MeshStandardMaterial && m.name.toLowerCase().includes(token)) {
            found = m;
            return;
          }
        }
        if (!found && list[0] instanceof THREE.MeshStandardMaterial) {
          found = list[0];
        }
      });
      return found;
    };

    clone.traverse((obj) => {
      // Issue #459: 100% 保留 61k 面无减面车身双层清漆外观渲染，但关闭高模逐三角实时投射阴影，
      // 由下方紧贴车身轮廓的轻量低模代理体（<200 面）承接阴影 pass，单车立减 61,000+ 阴影三角面！
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        if (!canopyGlassMaterial) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial && m.name.toLowerCase().includes('carglass')) {
              canopyGlassMaterial = m;
              break;
            }
          }
        }
      }
      const n = obj.name || '';
      if (/^car_wheel_(L|R)_(F|R)$/i.test(n)) {
        wheelMeshes.push(obj);
      } else if (n === 'car_headlight_bar') {
        headlightMesh = obj;
        headlightMaterial = findStdMatByName(obj, 'headlight');
      } else if (n === 'car_taillight_bar') {
        taillightMesh = obj;
        taillightMaterial = findStdMatByName(obj, 'taillight');
      }
    });

    // 构建紧贴底盘与溜背轮廓的轻量低模阴影代理体（双层低模体块仅 24 三角面，严格内接于车身包围盒内不撑大 Box3）
    const proxyLowerW = Math.max(0.4, localSize.x * 0.86);
    const proxyLowerH = Math.max(0.25, localSize.y * 0.42);
    const proxyLowerD = Math.max(0.8, localSize.z * 0.94);
    const proxyCabinW = Math.max(0.35, localSize.x * 0.72);
    const proxyCabinH = Math.max(0.2, localSize.y * 0.36);
    const proxyCabinD = Math.max(0.6, localSize.z * 0.54);

    const buildBoxVerts = (
      cx: number,
      cy: number,
      cz: number,
      w: number,
      h: number,
      d: number
    ): number[] => {
      const box = new THREE.BoxGeometry(w, h, d);
      box.translate(cx, cy, cz);
      const nonIndexed = box.toNonIndexed();
      const arr = Array.from(nonIndexed.getAttribute('position').array as Float32Array);
      box.dispose();
      nonIndexed.dispose();
      return arr;
    };

    const proxyCenterX = (localBox.min.x + localBox.max.x) * 0.5;
    const proxyCenterZ = (localBox.min.z + localBox.max.z) * 0.5;
    const lowerY = localBox.min.y + 0.14 + proxyLowerH * 0.5;
    const cabinY = localBox.min.y + 0.14 + proxyLowerH + proxyCabinH * 0.45;
    const proxyPositions = new Float32Array([
      ...buildBoxVerts(proxyCenterX, lowerY, proxyCenterZ, proxyLowerW, proxyLowerH, proxyLowerD),
      ...buildBoxVerts(
        proxyCenterX,
        cabinY,
        proxyCenterZ - localSize.z * 0.04,
        proxyCabinW,
        proxyCabinH,
        proxyCabinD
      ),
    ]);
    const shadowProxyGeo = new THREE.BufferGeometry();
    shadowProxyGeo.setAttribute('position', new THREE.BufferAttribute(proxyPositions, 3));
    shadowProxyGeo.computeVertexNormals();
    shadowProxyGeo.computeBoundingBox();
    shadowProxyGeo.computeBoundingSphere();

    // colorWrite=false + depthWrite=false：主视角完全不可见（零像素/零深度写入），仅在 directional shadow pass 投射柔和接地影
    const shadowProxyMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    shadowProxyMat.name = 'CarShadowProxyMat';
    const shadowProxyMesh = new THREE.Mesh(shadowProxyGeo, shadowProxyMat);
    shadowProxyMesh.name = 'car_shadow_proxy';
    shadowProxyMesh.castShadow = true;
    shadowProxyMesh.receiveShadow = false;
    shadowProxyMesh.raycast = () => {};
    shadowProxyMesh.userData = {
      isShadowProxy: true,
      triangleCount: proxyPositions.length / 9,
    };
    wrapper.add(shadowProxyMesh);

    const owned = (wrapper.userData.ownedMaterials as THREE.Material[] | undefined) ?? [];
    owned.push(shadowProxyMat);
    wrapper.userData.ownedMaterials = owned;
    wrapper.userData.shadowProxyMesh = shadowProxyMesh;
    wrapper.userData.shadowProxyTriangles = proxyPositions.length / 9;

    const portSideSign = itemParams?.chargePortSide === 'right' ? -1 : 1;
    // 翼子板侧充口锚点（略收进后视镜包络内侧以贴合后翼子板）
    const bodyHalfW = localSize.x * 0.43;
    const chargePortLocal = new THREE.Vector3(
      portSideSign * (bodyHalfW + 0.01),
      localBox.min.y + localSize.y * 0.54,
      localBox.min.z + localSize.z * 0.24
    );

    wrapper.userData.wheelMeshes = wheelMeshes;
    wrapper.userData.wheelRadiusM = 0.333 * Math.max(0.25, uniformScale);
    if (headlightMesh) wrapper.userData.headlightMesh = headlightMesh;
    if (taillightMesh) wrapper.userData.taillightMesh = taillightMesh;
    if (headlightMaterial) wrapper.userData.headlightMaterial = headlightMaterial;
    if (taillightMaterial) wrapper.userData.taillightMaterial = taillightMaterial;
    if (canopyGlassMaterial) wrapper.userData.canopyGlassMaterial = canopyGlassMaterial;
    wrapper.userData.chargePortLocal = chargePortLocal;
    wrapper.userData.cabinCenterLocal = new THREE.Vector3(
      0,
      localBox.min.y + localSize.y * 0.72,
      -localSize.z * 0.05
    );
    wrapper.userData.cabinSizeM = {
      w: localSize.x * 0.74,
      h: localSize.y * 0.42,
      d: localSize.z * 0.5,
    };
    return;
  }

  if (assetId === 'ev_charger_wallbox') {
    const cableAnchorLocal = new THREE.Vector3(
      0,
      localBox.min.y + localSize.y * 0.14,
      localBox.max.z + 0.014
    );
    const statusRingMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0,
      roughness: 0.22,
      metalness: 0.15,
    });
    // Issue #501: 壁挂桩正面极简竖向 LED 状态灯条（对标 Tesla Wall Connector Gen 3 工业设计）
    const stripGeo = new THREE.BoxGeometry(
      0.011,
      Math.max(0.11, localSize.y * 0.44),
      0.009
    );
    const statusRingMesh = new THREE.Mesh(stripGeo, statusRingMaterial);
    statusRingMesh.name = 'ev_charger_status_strip';
    statusRingMesh.position.set(
      0,
      localBox.min.y + localSize.y * 0.56,
      localBox.max.z + 0.006
    );
    wrapper.add(statusRingMesh);

    const owned = (wrapper.userData.ownedMaterials as THREE.Material[] | undefined) ?? [];
    owned.push(statusRingMaterial);
    wrapper.userData.ownedMaterials = owned;
    wrapper.userData.cableAnchorLocal = cableAnchorLocal;
    wrapper.userData.statusRingMesh = statusRingMesh;
    wrapper.userData.statusRingMaterial = statusRingMaterial;
  }
}

/** 返回指定 GLB URL 是否已命中内存缓存（供端上实现二次打开零等待） */
export function isGlbUrlCached(url: string): boolean {
  return loadedGlbUrlSet.has(url);
}

/** 返回已成功加载并缓存的外部 GLB 资产数量（供 __TWIN3D_PERF__ 与验收脚本读取） */
export function getLoadedGlbCount(): number {
  return loadedGlbUrlSet.size;
}

export function getGlbLoaderStats(): {
  loadedUrlCount: number;
  failedUrlCount: number;
  cachedUrlCount: number;
  localDracoPath: string;
} {
  return {
    loadedUrlCount: loadedGlbUrlSet.size,
    failedUrlCount: failedGlbUrlSet.size,
    cachedUrlCount: glbCache.size,
    localDracoPath: LOCAL_DRACO_DECODER_PATH,
  };
}

/** 仅供单测注入轻量模拟 GLB 加载器（零生产副作用） */
export function setGlbLoadHandlerForTest(handler: GlbRawLoadHandler | null): void {
  customLoadHandler = handler;
}

/** 仅供单测清理缓存与计数状态 */
export function resetGlbAdapterForTest(): void {
  customLoadHandler = null;
  glbCache.clear();
  loadedGlbUrlSet.clear();
  failedGlbUrlSet.clear();
  for (const mat of luxuryDarkSlotCache.values()) {
    mat.dispose();
  }
  luxuryDarkSlotCache.clear();
  for (const finish of wardrobeFinishes.values()) finish.dispose();
  wardrobeFinishes.clear();
  for (const finish of sanitaryFinishes.values()) finish.dispose();
  sanitaryFinishes.clear();
}

/** 最后 3 件核心智能家电精模（Issue #411，达成全屋 20/20 全精模） */
const FINAL_APPLIANCE_GLB_OVERRIDES: Record<string, GlbAssetMapping> = Object.fromEntries([
  glbSpec('ac_wall_indoor', 'ceramic', false, false, { doubleSided: true }),
  glbSpec('washer_dryer', 'ceramic', false, true, { doubleSided: true }),
  glbSpec('air_purifier', 'ceramic', true, true, { doubleSided: true }),
]);

/** Issue #439: 新增 35 件 Draco 开源商用精模（20 -> 55 全屋精模覆盖，保留原 20 件零字节改动） */
const DRACO_35_PACK_GLB_OVERRIDES: Record<string, GlbAssetMapping> = Object.fromEntries([
  glbSpec('car_sedan', undefined, true, true, { materialMode: 'preserve', doubleSided: false }),
  glbSpec('ev_charger_wallbox', 'brushed_metal', true, false),
  glbSpec('smart_camera', 'brushed_metal', true, false),
  ...(['bed_master_king', 'bed_guest_minimal', 'bed_single', 'sofa_3seat', 'sofa_l_shape'] as const).map((id) => glbSpec(id, 'fabric_sofa', false, true)),
  ...(['bed_bench', 'shoe_bench'] as const).map((id) => glbSpec(id, 'fabric_sofa', true, true)),
  ...(['bathtub', 'bathroom_vanity', 'double_vanity'] as const).map((id) =>
    glbSpec(id, 'ceramic', false, true, { materialMode: 'preserve' })
  ),
  glbSpec('mirror_cabinet', 'ceramic', false, false, { materialMode: 'preserve' }),
  glbSpec('wall_boiler', 'ceramic', true, false),
  ...(['wardrobe', 'wardrobe_l_corner'] as const).map((id) => glbSpec(id, undefined, false, true, { materialMode: 'preserve' })),
  ...(['dining_table', 'coffee_table_rect', 'tv_console', 'sideboard', 'entry_cabinet', 'bookshelf', 'kitchen_island', 'outdoor_dining_table'] as const).map((id) => glbSpec(id, 'warm_wood', false, true)),
  ...(['dining_table_round', 'tea_table', 'dressing_table', 'outdoor_armchair', 'outdoor_table_round', 'patio_lounge_chair'] as const).map((id) => glbSpec(id, 'warm_wood', true, true)),
  glbSpec('bar_stool', 'brushed_metal', true, true),
  glbSpec('floor_lamp', 'brushed_metal', true, true),
  glbSpec('pendant_light', 'brushed_metal', true, false),
  glbSpec('courtyard_tree', 'foliage', true, false),
]);

/** Issue #685: Windows 4080 Blender 5.2.3 产线 5 款 160㎡ 大平层高定精模家具（保留原生 PBR + Cycles OptiX AO 通道） */
const BLENDER_5_FURNITURE_GLB_OVERRIDES: Record<string, GlbAssetMapping> = Object.fromEntries([
  glbSpec('screen_partition', undefined, true, true, { materialMode: 'preserve', doubleSided: true }),
  glbSpec('bay_window_seat', undefined, false, true, { materialMode: 'preserve' }),
  glbSpec('shared_long_desk', undefined, false, true, { materialMode: 'preserve' }),
  glbSpec('glass_display_cabinet', undefined, false, true, { materialMode: 'preserve', doubleSided: true }),
  glbSpec('balcony_planter_strip', undefined, false, true, { materialMode: 'preserve' }),
]);

export const GLB_ASSET_OVERRIDES: Record<string, GlbAssetMapping> = {
  ...Object.assign(DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides, FINAL_APPLIANCE_GLB_OVERRIDES),
  ...DRACO_35_PACK_GLB_OVERRIDES,
  ...BLENDER_5_FURNITURE_GLB_OVERRIDES,
};

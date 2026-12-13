import * as THREE from 'three';
import { clamp } from '../core/geometryUtils';
import type { WhiteModelMaterials } from '../core/types';


export interface VillaOutdoorPalette {
  limestone: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  bluestone: THREE.MeshStandardMaterial;
  teak: THREE.MeshStandardMaterial;
  charcoalMetal: THREE.MeshStandardMaterial;
  bronzeTrim: THREE.MeshStandardMaterial;
  canopyFabric: THREE.MeshStandardMaterial;
  cushionFabric: THREE.MeshStandardMaterial;
  rattanWeave: THREE.MeshStandardMaterial;
  soil: THREE.MeshStandardMaterial;
  foliageDeep: THREE.MeshStandardMaterial;
  foliageLight: THREE.MeshStandardMaterial;
  gardenGlowWarm: THREE.MeshStandardMaterial;
  gardenGlowOff: THREE.MeshStandardMaterial;
  poolLedAqua: THREE.MeshStandardMaterial;
  poolLedOff: THREE.MeshStandardMaterial;
  textures: THREE.DataTexture[];
}

const villaOutdoorPalettes = new WeakMap<WhiteModelMaterials, VillaOutdoorPalette>();

/** 程序化生成哑光石灰岩/洞石微孔纹理（Node 与浏览器无 Canvas 依赖通用） */
function createStoneGrainTexture(baseLuma: number, contrast: number, repeatX: number, repeatY: number): THREE.DataTexture {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const strata = Math.sin(v * 3 + Math.sin(u * 2) * 0.4) * contrast + Math.cos(u * 5 + v * 2) * (contrast * 0.45);
      const pore = ((x * 59 + y * 101) % 31 === 0) ? -contrast * 1.45 : (((x * 17 + y * 29) % 7) - 3) * 1.2;
      const luma = clamp(Math.round(baseLuma + strata + pore), 120, 248);
      const offset = (y * size + x) * 4;
      data[offset] = luma;
      data[offset + 1] = Math.round(luma * 0.99);
      data[offset + 2] = Math.round(luma * 0.96);
      data[offset + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

/** 程序化生成防腐柚木细木纹纹理（Node/浏览器通用） */
function createTeakGrainTexture(): THREE.DataTexture {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const fiber = Math.sin(u * 14 + Math.sin(v * 2) * 0.7) * 9 + Math.cos(u * 28 + v) * 4;
      const grain = (((x * 13 + y * 37) % 11) - 5) * 1.1;
      const r = clamp(Math.round(218 + fiber + grain), 165, 244);
      const g = clamp(Math.round(196 + fiber * 0.85 + grain), 145, 224);
      const b = clamp(Math.round(166 + fiber * 0.65 + grain), 120, 198);
      const offset = (y * size + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(3, 2);
  tex.needsUpdate = true;
  return tex;
}

export function getVillaOutdoorPalette(materials: WhiteModelMaterials): VillaOutdoorPalette {
  const cached = villaOutdoorPalettes.get(materials);
  if (cached) return cached;

  const limestoneTex = createStoneGrainTexture(232, 6.5, 3, 2);
  const concreteTex = createStoneGrainTexture(212, 8.5, 2, 4);
  const teakTex = createTeakGrainTexture();

  const makeNamed = (
    name: string,
    params: THREE.MeshStandardMaterialParameters
  ): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial(params);
    mat.name = name;
    return mat;
  };

  const palette: VillaOutdoorPalette = {
    limestone: makeNamed('VillaOutdoor_Limestone', {
      color: 0xd5cfc6,
      roughness: 0.66,
      metalness: 0.02,
      map: limestoneTex,
      bumpMap: limestoneTex,
      bumpScale: 0.0014,
    }),
    concrete: makeNamed('VillaOutdoor_Concrete', {
      color: 0xbcb7ae,
      roughness: 0.74,
      metalness: 0.03,
      map: concreteTex,
      bumpMap: concreteTex,
      bumpScale: 0.0018,
    }),
    bluestone: makeNamed('VillaOutdoor_Bluestone', {
      color: 0x626468,
      roughness: 0.68,
      metalness: 0.06,
      map: limestoneTex,
      bumpMap: limestoneTex,
      bumpScale: 0.0012,
    }),
    teak: makeNamed('VillaOutdoor_Teak', {
      color: 0x9b7958,
      roughness: 0.58,
      metalness: 0.03,
      map: teakTex,
      bumpMap: teakTex,
      bumpScale: 0.0016,
    }),
    charcoalMetal: makeNamed('VillaOutdoor_CharcoalMetal', {
      color: 0x2d3138,
      roughness: 0.38,
      metalness: 0.62,
    }),
    bronzeTrim: makeNamed('VillaOutdoor_BronzeTrim', {
      color: 0x4b433a,
      roughness: 0.34,
      metalness: 0.72,
    }),
    canopyFabric: makeNamed('VillaOutdoor_CanopyFabric', {
      color: 0xd9d2c5,
      roughness: 0.88,
      metalness: 0.01,
      side: THREE.DoubleSide,
    }),
    cushionFabric: makeNamed('VillaOutdoor_CushionFabric', {
      color: 0xc2bcb2,
      roughness: 0.9,
      metalness: 0.01,
    }),
    rattanWeave: makeNamed('VillaOutdoor_RattanWeave', {
      color: 0x877a6b,
      roughness: 0.76,
      metalness: 0.02,
    }),
    soil: makeNamed('VillaOutdoor_Soil', {
      color: 0x3b332b,
      roughness: 0.94,
      metalness: 0.01,
    }),
    foliageDeep: makeNamed('VillaOutdoor_FoliageDeep', {
      color: 0x4b5c49,
      roughness: 0.82,
      metalness: 0.02,
    }),
    foliageLight: makeNamed('VillaOutdoor_FoliageLight', {
      color: 0x6b7f64,
      roughness: 0.78,
      metalness: 0.02,
    }),
    gardenGlowWarm: makeNamed('VillaOutdoor_GardenGlowWarm', {
      color: 0xffe6bd,
      emissive: 0xffb75e,
      emissiveIntensity: 1.45,
      roughness: 0.22,
      metalness: 0.02,
    }),
    gardenGlowOff: makeNamed('VillaOutdoor_GardenGlowOff', {
      color: 0xd6d4ce,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.28,
      metalness: 0.04,
    }),
    poolLedAqua: makeNamed('VillaOutdoor_PoolLedAqua', {
      color: 0xbaf2ff,
      emissive: 0x38cef2,
      emissiveIntensity: 1.15,
      roughness: 0.2,
      metalness: 0.02,
    }),
    poolLedOff: makeNamed('VillaOutdoor_PoolLedOff', {
      color: 0x86c5d4,
      emissive: 0x1889a8,
      emissiveIntensity: 0.28,
      roughness: 0.26,
      metalness: 0.04,
    }),
    textures: [limestoneTex, concreteTex, teakTex],
  };

  villaOutdoorPalettes.set(materials, palette);
  materials.get('stoneCounter').addEventListener('dispose', () => {
    palette.limestone.dispose();
    palette.concrete.dispose();
    palette.bluestone.dispose();
    palette.teak.dispose();
    palette.charcoalMetal.dispose();
    palette.bronzeTrim.dispose();
    palette.canopyFabric.dispose();
    palette.cushionFabric.dispose();
    palette.rattanWeave.dispose();
    palette.soil.dispose();
    palette.foliageDeep.dispose();
    palette.foliageLight.dispose();
    palette.gardenGlowWarm.dispose();
    palette.gardenGlowOff.dispose();
    palette.poolLedAqua.dispose();
    palette.poolLedOff.dispose();
    for (const tex of palette.textures) tex.dispose();
    villaOutdoorPalettes.delete(materials);
  });
  return palette;
}


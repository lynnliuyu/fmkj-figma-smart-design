import * as THREE from 'three';
import { clamp } from '../core/geometryUtils';
import { createCachedPalette, makeNamedStdMat, makeProceduralDataTex } from './builderPrimitives';

export interface VillaOutdoorPalette {
  limestone: THREE.MeshStandardMaterial; concrete: THREE.MeshStandardMaterial; bluestone: THREE.MeshStandardMaterial;
  teak: THREE.MeshStandardMaterial; charcoalMetal: THREE.MeshStandardMaterial; bronzeTrim: THREE.MeshStandardMaterial;
  canopyFabric: THREE.MeshStandardMaterial; cushionFabric: THREE.MeshStandardMaterial; rattanWeave: THREE.MeshStandardMaterial;
  soil: THREE.MeshStandardMaterial; foliageDeep: THREE.MeshStandardMaterial; foliageLight: THREE.MeshStandardMaterial;
  gardenGlowWarm: THREE.MeshStandardMaterial; gardenGlowOff: THREE.MeshStandardMaterial;
  poolLedAqua: THREE.MeshStandardMaterial; poolLedOff: THREE.MeshStandardMaterial;
  textures: THREE.DataTexture[];
}

const makeStoneTex = (baseLuma: number, contrast: number, rx: number, ry: number) =>
  makeProceduralDataTex(96, 96, rx, ry, (x, y, u, v) => {
    const strata = Math.sin(v * 3 + Math.sin(u * 2) * 0.4) * contrast + Math.cos(u * 5 + v * 2) * contrast * 0.45;
    const pore = (x * 59 + y * 101) % 31 === 0 ? -contrast * 1.45 : (((x * 17 + y * 29) % 7) - 3) * 1.2;
    const l = clamp(Math.round(baseLuma + strata + pore), 120, 248);
    return [l, Math.round(l * 0.99), Math.round(l * 0.96)];
  });

export const getVillaOutdoorPalette = createCachedPalette<VillaOutdoorPalette>('stoneCounter', () => {
  const limestoneTex = makeStoneTex(232, 6.5, 3, 2);
  const concreteTex = makeStoneTex(212, 8.5, 2, 4);
  const teakTex = makeProceduralDataTex(96, 96, 3, 2, (x, y, u, v) => {
    const fiber = Math.sin(u * 14 + Math.sin(v * 2) * 0.7) * 9 + Math.cos(u * 28 + v) * 4;
    const g = (((x * 13 + y * 37) % 11) - 5) * 1.1;
    return [clamp(Math.round(218 + fiber + g), 165, 244), clamp(Math.round(196 + fiber * 0.85 + g), 145, 224), clamp(Math.round(166 + fiber * 0.65 + g), 120, 198)];
  });
  return {
    limestone: makeNamedStdMat('VillaOutdoor_Limestone', { color: 0xd5cfc6, roughness: 0.72, metalness: 0.02, map: limestoneTex, bumpMap: limestoneTex, bumpScale: 0.0014, roughnessMap: limestoneTex }),
    concrete: makeNamedStdMat('VillaOutdoor_Concrete', { color: 0xbcb7ae, roughness: 0.8, metalness: 0.03, map: concreteTex, bumpMap: concreteTex, bumpScale: 0.0018, roughnessMap: concreteTex }),
    bluestone: makeNamedStdMat('VillaOutdoor_Bluestone', { color: 0x626468, roughness: 0.74, metalness: 0.06, map: limestoneTex, bumpMap: limestoneTex, bumpScale: 0.0012, roughnessMap: limestoneTex }),
    teak: makeNamedStdMat('VillaOutdoor_Teak', { color: 0x9b7958, roughness: 0.64, metalness: 0.03, map: teakTex, bumpMap: teakTex, bumpScale: 0.0016, roughnessMap: teakTex }),
    charcoalMetal: makeNamedStdMat('VillaOutdoor_CharcoalMetal', { color: 0x2d3138, roughness: 0.38, metalness: 0.62 }),
    bronzeTrim: makeNamedStdMat('VillaOutdoor_BronzeTrim', { color: 0x4b433a, roughness: 0.34, metalness: 0.72 }),
    canopyFabric: makeNamedStdMat('VillaOutdoor_CanopyFabric', { color: 0xd9d2c5, roughness: 0.88, metalness: 0.01, side: THREE.DoubleSide }),
    cushionFabric: makeNamedStdMat('VillaOutdoor_CushionFabric', { color: 0xc2bcb2, roughness: 0.9, metalness: 0.01 }),
    rattanWeave: makeNamedStdMat('VillaOutdoor_RattanWeave', { color: 0x877a6b, roughness: 0.76, metalness: 0.02 }),
    soil: makeNamedStdMat('VillaOutdoor_Soil', { color: 0x3b332b, roughness: 0.94, metalness: 0.01 }),
    foliageDeep: makeNamedStdMat('VillaOutdoor_FoliageDeep', { color: 0x4b5c49, roughness: 0.82, metalness: 0.02 }),
    foliageLight: makeNamedStdMat('VillaOutdoor_FoliageLight', { color: 0x6b7f64, roughness: 0.78, metalness: 0.02 }),
    gardenGlowWarm: makeNamedStdMat('VillaOutdoor_GardenGlowWarm', { color: 0xffe6bd, emissive: 0xffb75e, emissiveIntensity: 1.45, roughness: 0.22, metalness: 0.02 }),
    gardenGlowOff: makeNamedStdMat('VillaOutdoor_GardenGlowOff', { color: 0xd6d4ce, emissive: 0x000000, emissiveIntensity: 0, roughness: 0.28, metalness: 0.04 }),
    poolLedAqua: makeNamedStdMat('VillaOutdoor_PoolLedAqua', { color: 0xbaf2ff, emissive: 0x38cef2, emissiveIntensity: 1.15, roughness: 0.2, metalness: 0.02 }),
    poolLedOff: makeNamedStdMat('VillaOutdoor_PoolLedOff', { color: 0x86c5d4, emissive: 0x1889a8, emissiveIntensity: 0.28, roughness: 0.26, metalness: 0.04 }),
    textures: [limestoneTex, concreteTex, teakTex],
  };
});

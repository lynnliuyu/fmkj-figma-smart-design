import * as THREE from 'three';
import {
  cloneLuxuryPbrTextureSet,
  getBedroomOakPlankFloorTextures,
  getCarraraMarbleTextures,
  getLuxuryLinenFabricTextures,
  getSeamlessStoneCounterTextures,
  getWalnutWidePlankFloorTextures,
  getWarmMicroCementWallTextures,
} from '../smart/luxuryPbrMaterials';
import { applyWallFootMicroAoShader } from './architecturalPolish';
import {
  attachFloorCyclesLightmapShader,
  createCyclesLightmapSharedUniforms,
} from './cyclesLightmapSystem';
import type { StudioTheme, WhiteMaterialRole, WhiteModelMaterials } from './types';

interface ThemePalette {
  wallSolid: number; wallGlass: number; wallSheen: number;
  floor: number; floorWood: number; floorWet: number; floorGarage: number; floorDeck: number; floorPorch: number;
  plinth: number; baseboard: number; windowFrame: number; windowFrameUtility: number;
  doorEntry: number; doorInterior: number; lightingMetal: number; lightingDiffuser: number;
  sanitaryCeramic: number; sanitaryMetal: number; fridgeBody: number; fridgeTrim: number;
  applianceMist: number; applianceGunmetal: number;
  bedFrame: number; bedLinens: number; bedThrowMaster: number; bedThrowGuest: number;
  sofaFabric: number; sofaPillow: number; rugFabric: number; stoneCounter: number;
  woodLight: number; woodWalnut: number;
  cabinet: number; cabinetKitchen: number; cabinetWardrobe: number; cabinetWood: number; cabinetAccent: number;
  furniture: number; furnitureSoft: number; furnitureAccent: number;
  device: number; deviceAccent: number; metal: number; windowGlass: number; mep: number; plant: number;
  edge: number; edgeOpacity: number;
}

const PALETTES: Record<StudioTheme, ThemePalette> = {
  night: {
    wallSolid: 0xd5ccc0, wallGlass: 0x626e80, wallSheen: 0xa69f94,
    floor: 0xc2bbb0, floorWood: 0xbab4ac, floorWet: 0xb6bac0, floorGarage: 0x8a909b, floorDeck: 0x90877c, floorPorch: 0x969087,
    plinth: 0x1d1e21, baseboard: 0x3b312a, windowFrame: 0x343840, windowFrameUtility: 0x52565e,
    doorEntry: 0x5c6066, doorInterior: 0xede6da, lightingMetal: 0xc8ae84, lightingDiffuser: 0xd6cfc3,
    sanitaryCeramic: 0xb6b2aa, sanitaryMetal: 0x9c9ea4, fridgeBody: 0x63666d, fridgeTrim: 0x32353b,
    applianceMist: 0x33373f, applianceGunmetal: 0x1e2127,
    bedFrame: 0x5c4f44, bedLinens: 0xbeb7ab, bedThrowMaster: 0x9b7556, bedThrowGuest: 0x867e74,
    sofaFabric: 0x7b756d, sofaPillow: 0x9e7454, rugFabric: 0xbcb3a4, stoneCounter: 0xb4afa7,
    woodLight: 0x9a846c, woodWalnut: 0x6a5342,
    cabinet: 0x4b4c50, cabinetKitchen: 0x45484e, cabinetWardrobe: 0x565452, cabinetWood: 0x4d4a46, cabinetAccent: 0x38393e,
    furniture: 0x7c7974, furnitureSoft: 0x84817b, furnitureAccent: 0x545350, plant: 0x4f5c4e,
    device: 0x2c3038, deviceAccent: 0x15171c, metal: 0x73767d, windowGlass: 0x15171b, mep: 0x2a2f38,
    edge: 0xe2d8c8, edgeOpacity: 0.06,
  },
  mist: {
    wallSolid: 0xe0ddd6, wallGlass: 0xb9b8b3, wallSheen: 0xf8f6f2,
    floor: 0xc2beb6, floorWood: 0xb9b4ab, floorWet: 0xa9a9a8, floorGarage: 0x8d8d8d, floorDeck: 0x95928c, floorPorch: 0x9d9992,
    plinth: 0x46474a, baseboard: 0x62605d, windowFrame: 0x494b50, windowFrameUtility: 0x8f9298,
    doorEntry: 0x50545a, doorInterior: 0xd9d1c4, lightingMetal: 0xcab698, lightingDiffuser: 0xf5f3ee,
    sanitaryCeramic: 0xf6f5f1, sanitaryMetal: 0xcfd2d6, fridgeBody: 0xb9bcc0, fridgeTrim: 0x5c5f65,
    applianceMist: 0xcfd3d8, applianceGunmetal: 0x585c63,
    bedFrame: 0x9c9892, bedLinens: 0xf4f1eb, bedThrowMaster: 0xaea89e, bedThrowGuest: 0x9ca29f,
    sofaFabric: 0xe6e3dc, sofaPillow: 0xa7a298, rugFabric: 0x9a9791, stoneCounter: 0xebe8e1,
    woodLight: 0xc4beb4, woodWalnut: 0x7a756e,
    cabinet: 0x8d8c89, cabinetKitchen: 0x4b4e54, cabinetWardrobe: 0x9d9993, cabinetWood: 0x8b867f, cabinetAccent: 0x747476,
    furniture: 0xd0cdc6, furnitureSoft: 0xd9d6cf, furnitureAccent: 0x8d8a85, plant: 0x7c8c7a,
    device: 0xebeae6, deviceAccent: 0x24262b, metal: 0xbabcc0, windowGlass: 0x2a2c30, mep: 0xedece8,
    edge: 0xffffff, edgeOpacity: 0.14,
  },
  sunny: {
    wallSolid: 0xe9e5dd, wallGlass: 0xc6c4be, wallSheen: 0xfffdf9,
    floor: 0xd1cdc5, floorWood: 0xc8bfb2, floorWet: 0xb8b7b6, floorGarage: 0x9b9b9a, floorDeck: 0xa4a19b, floorPorch: 0xada9a2,
    plinth: 0x4f5053, baseboard: 0x6b6965, windowFrame: 0x47494e, windowFrameUtility: 0x94979d,
    doorEntry: 0x53575c, doorInterior: 0xded7ca, lightingMetal: 0xcfbba0, lightingDiffuser: 0xf8f6f1,
    sanitaryCeramic: 0xf9f8f4, sanitaryMetal: 0xd5d8dc, fridgeBody: 0xc1c4c8, fridgeTrim: 0x62656b,
    applianceMist: 0xd5d9de, applianceGunmetal: 0x5f636b,
    bedFrame: 0xa5a09a, bedLinens: 0xf8f5ef, bedThrowMaster: 0xb6b0a6, bedThrowGuest: 0xa4aaa7,
    sofaFabric: 0xedeae3, sofaPillow: 0xaea99f, rugFabric: 0xbdb7ac, stoneCounter: 0xf1eee7,
    woodLight: 0xccc6bc, woodWalnut: 0x827d75,
    cabinet: 0x969592, cabinetKitchen: 0x5d6168, cabinetWardrobe: 0xa6a29c, cabinetWood: 0x948f88, cabinetAccent: 0x7e7e80,
    furniture: 0xd6d3cc, furnitureSoft: 0xdfdcd5, furnitureAccent: 0x94918c, plant: 0x81917f,
    device: 0x3b4048, deviceAccent: 0x1a1d22, metal: 0xa7aaaf, windowGlass: 0x2c2e33, mep: 0x383e47,
    edge: 0xffffff, edgeOpacity: 0.14,
  },
  sunset: {
    wallSolid: 0xdcd3c8, wallGlass: 0xbaaea2, wallSheen: 0xfff0dc,
    floor: 0xc5bcb0, floorWood: 0xbbb1a4, floorWet: 0xa7a19c, floorGarage: 0x8a8682, floorDeck: 0x938c84, floorPorch: 0x9b948c,
    plinth: 0x282421, baseboard: 0x4c4641, windowFrame: 0x464546, windowFrameUtility: 0x858485,
    doorEntry: 0x524f4e, doorInterior: 0xdad0c2, lightingMetal: 0xd2b994, lightingDiffuser: 0xf5ede1,
    sanitaryCeramic: 0xf5f1eb, sanitaryMetal: 0xcbc7c2, fridgeBody: 0xb5b2ae, fridgeTrim: 0x555352,
    applianceMist: 0xcac9ca, applianceGunmetal: 0x545456,
    bedFrame: 0x968f88, bedLinens: 0xf2ece3, bedThrowMaster: 0xa79e95, bedThrowGuest: 0x949894,
    sofaFabric: 0xe4ddd4, sofaPillow: 0x9e978e, rugFabric: 0x918c87, stoneCounter: 0xe9e2d9,
    woodLight: 0xc1b8ac, woodWalnut: 0x756f68,
    cabinet: 0x7f7973, cabinetKitchen: 0x4d4c50, cabinetWardrobe: 0x8d8680, cabinetWood: 0x7b746d, cabinetAccent: 0x64605c,
    furniture: 0xcdc6be, furnitureSoft: 0xd7d0c8, furnitureAccent: 0x88827c, plant: 0x7b8876,
    device: 0x363a42, deviceAccent: 0x181a1f, metal: 0xa2a2a4, windowGlass: 0x292420, mep: 0x343840,
    edge: 0xffecd2, edgeOpacity: 0.14,
  },
};

const MEP_HIGHLIGHT_COLOR = 0x38bdf8;
const MEP_HIGHLIGHT_EMISSIVE = 0x0284c7;

interface FloorPbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

function createSeededRand(initialSeed: number): () => number {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

let cachedDoorGrain: THREE.DataTexture | null = null;
const floorSetCache = new Map<string, FloorPbrTextureSet>();
let cachedWovenRug: THREE.CanvasTexture | null | undefined;
let cachedStoneCounter: THREE.CanvasTexture | null | undefined;

function createDoorGrain(): THREE.DataTexture {
  if (cachedDoorGrain) return cachedDoorGrain;
  const width = 256, height = 128;
  const random = createSeededRand(543);
  const fibres = Array.from({ length: width }, () => random() * 15);
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const phase = (2 * Math.PI * row) / height;
    for (let col = 0; col < width; col++) {
      const sample = col + width + 0.64 * Math.sin(phase + col * 0.047) + 0.23 * Math.sin(phase * 3);
      const index = Math.floor(sample);
      const fibre = THREE.MathUtils.lerp(fibres[index % width], fibres[(index + 1) % width], sample - index);
      const tone = 224 + fibre + 3 * Math.sin(sample * 0.31) + random() * 6;
      const offset = (row * width + col) * 4;
      data[offset] = data[offset + 1] = data[offset + 2] = tone;
      data[offset + 3] = 255;
    }
  }
  const grain = new THREE.DataTexture(data, width, height);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.magFilter = THREE.LinearFilter;
  grain.needsUpdate = true;
  return (cachedDoorGrain = grain);
}

function createDoorFinishes() {
  return {
    champagne: new THREE.MeshStandardMaterial({ color: 0xd5bc97, metalness: 0.64, roughness: 0.33, emissive: 0x6e5c43 }),
    bronze: new THREE.MeshStandardMaterial({ color: 0x504941, metalness: 0.54, roughness: 0.36, emissive: 0x181513 }),
    smokedGlass: new THREE.MeshPhysicalMaterial({
      color: 0x81918f, metalness: 0.06, roughness: 0.19, clearcoat: 0.56, clearcoatRoughness: 0.17,
      transparent: true, depthWrite: false, opacity: 0.34,
    }),
    biometric: new THREE.MeshStandardMaterial({ color: 0x768d8b, emissive: 0x94e0d2, emissiveIntensity: 0.65, roughness: 0.3 }),
  };
}

const doorFinishes = new WeakMap<THREE.Material, ReturnType<typeof createDoorFinishes>>();

export function getDoorFinishes(materials: WhiteModelMaterials) {
  const owner = materials.get('doorEntry');
  let finishes = doorFinishes.get(owner);
  if (!finishes) {
    finishes = createDoorFinishes();
    doorFinishes.set(owner, finishes);
  }
  return finishes;
}

function makeCanvasPair(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

function configureFloorCanvasTexture(canvas: HTMLCanvasElement, tileWorldMeters: number, colorSpace: THREE.ColorSpace): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / tileWorldMeters, 1 / tileWorldMeters);
  tex.colorSpace = colorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function makeRepeatCanvasTex(canvas: HTMLCanvasElement, repeat: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function applyPbrMaps(mat: THREE.MeshStandardMaterial, set: FloorPbrTextureSet, bumpScale: number): void {
  mat.map = set.map;
  mat.roughnessMap = set.roughnessMap;
  mat.bumpMap = set.bumpMap;
  mat.bumpScale = bumpScale;
  mat.needsUpdate = true;
}

interface FloorPbrSpec {
  size: number; tileWorldMeters: number; seed: number; baseHex: string; baseRough: number; baseBump: number;
  cols: number; rows: number; staggerOddRows?: boolean; toneBase: [number, number, number]; toneSpread: number;
  roughBase: number; roughSpread: number; bumpBase: number; bumpSpread: number;
  clouds?: number; streaks?: number; speckles: number;
  jointColor: string; jointWidth: number; jointRough?: number; jointBump?: number;
  stripeAccent?: boolean; endJoints?: boolean;
}

function buildFloorPbrSet(cfg: FloorPbrSpec): FloorPbrTextureSet | null {
  const { size } = cfg;
  const aPair = makeCanvasPair(size), rPair = makeCanvasPair(size), bPair = makeCanvasPair(size);
  if (!aPair || !rPair || !bPair) return null;
  const { canvas: aCanvas, ctx: aCtx } = aPair;
  const { canvas: rCanvas, ctx: rCtx } = rPair;
  const { canvas: bCanvas, ctx: bCtx } = bPair;

  aCtx.fillStyle = cfg.baseHex; aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = `rgb(${cfg.baseRough},${cfg.baseRough},${cfg.baseRough})`; rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = `rgb(${cfg.baseBump},${cfg.baseBump},${cfg.baseBump})`; bCtx.fillRect(0, 0, size, size);

  const cellW = size / cfg.cols, cellH = size / cfg.rows;
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

  for (let row = 0; row < cfg.rows; row++) {
    const offset = cfg.staggerOddRows && row % 2 === 1 ? cellW * 0.5 : 0;
    for (let col = offset > 0 ? -1 : 0; col < cfg.cols; col++) {
      const wrappedCol = ((col % cfg.cols) + cfg.cols) % cfg.cols;
      const rand = createSeededRand(cfg.seed + row * 131 + (wrappedCol + 2) * 53);
      const x = col * cellW + offset, y = row * cellH;
      const td = (rand() - 0.5) * cfg.toneSpread;
      const r0 = clampByte(cfg.toneBase[0] + td), g0 = clampByte(cfg.toneBase[1] + td), b0 = clampByte(cfg.toneBase[2] + td * 0.95);
      const rv = clampByte(cfg.roughBase + (rand() - 0.5) * cfg.roughSpread);
      const bv = clampByte(cfg.bumpBase + (rand() - 0.5) * cfg.bumpSpread);

      for (const c of [aCtx, rCtx, bCtx]) { c.save(); c.beginPath(); c.rect(x, y, cellW, cellH); c.clip(); }
      const grad = aCtx.createLinearGradient(x, y, x + cellW, y + (cfg.rows === 1 ? 0 : cellH));
      grad.addColorStop(0, `rgb(${clampByte(r0 + 3)},${clampByte(g0 + 2)},${clampByte(b0 + 1)})`);
      grad.addColorStop(0.5, `rgb(${r0},${g0},${b0})`);
      grad.addColorStop(1, `rgb(${clampByte(r0 - 3)},${clampByte(g0 - 3)},${clampByte(b0 - 4)})`);
      aCtx.fillStyle = grad; aCtx.fillRect(x, y, cellW, cellH);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`; rCtx.fillRect(x, y, cellW, cellH);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`; bCtx.fillRect(x, y, cellW, cellH);

      for (let c = 0; c < (cfg.clouds ?? 0); c++) {
        const cx = x + rand() * cellW, cy = y + rand() * cellH, rad = 42 + rand() * 96;
        const gA = aCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
        gA.addColorStop(0, rand() > 0.48 ? 'rgba(255,253,248,0.095)' : 'rgba(110,106,100,0.085)');
        gA.addColorStop(1, 'rgba(220,218,214,0)');
        aCtx.fillStyle = gA; aCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      }
      for (let s = 0; s < (cfg.streaks ?? 0); s++) {
        const sx = x + 4 + rand() * Math.max(4, cellW - 8), bright = rand() > 0.46;
        aCtx.strokeStyle = bright ? 'rgba(255,254,250,0.04)' : 'rgba(116,112,106,0.042)';
        aCtx.lineWidth = 0.8 + rand() * 1.1;
        aCtx.beginPath(); aCtx.moveTo(sx, y);
        const drift = (rand() - 0.5) * 4;
        aCtx.lineTo(sx + drift, y + cellH * 0.35); aCtx.lineTo(sx - drift, y + cellH * 0.75); aCtx.lineTo(sx, y + cellH);
        aCtx.stroke();
        bCtx.strokeStyle = bright ? 'rgba(226,226,226,0.2)' : 'rgba(186,186,186,0.2)';
        bCtx.lineWidth = 1; bCtx.beginPath(); bCtx.moveTo(sx, y); bCtx.lineTo(sx, y + cellH); bCtx.stroke();
      }
      for (let i = 0; i < cfg.speckles; i++) {
        const px = x + rand() * cellW, py = y + rand() * cellH, pr = 0.9 + rand() * 1.4, light = rand() > 0.5;
        aCtx.fillStyle = light ? 'rgba(255,254,250,0.055)' : 'rgba(84,82,78,0.065)'; aCtx.fillRect(px, py, pr, pr);
        bCtx.fillStyle = light ? 'rgba(232,232,232,0.28)' : 'rgba(168,168,168,0.28)'; bCtx.fillRect(px, py, pr, pr);
      }
      if (cfg.endJoints) {
        const ey = ((wrappedCol * 241 + 128) % Math.max(80, size - 160)) + 80;
        aCtx.fillStyle = cfg.jointColor; aCtx.fillRect(x, ey, cellW, 1.6);
        bCtx.fillStyle = 'rgb(138,138,138)'; bCtx.fillRect(x, ey, cellW, 2);
      }
      aCtx.restore(); rCtx.restore(); bCtx.restore();

      const jr = cfg.jointRough ?? 250, jb = cfg.jointBump ?? 100;
      for (const [c, st, lw] of [
        [aCtx, cfg.jointColor, cfg.jointWidth],
        [rCtx, `rgb(${jr},${jr},${jr})`, cfg.jointWidth + 0.6],
        [bCtx, `rgb(${jb},${jb},${jb})`, cfg.jointWidth + 0.4],
      ] as const) {
        c.strokeStyle = st; c.lineWidth = lw; c.beginPath(); c.rect(x, y, cellW, cellH); c.stroke();
      }
    }
  }

  if (cfg.stripeAccent) {
    aCtx.fillStyle = 'rgba(232,236,242,0.28)'; aCtx.fillRect(8, 0, 5, size); aCtx.fillRect(size - 13, 0, 5, size);
    rCtx.fillStyle = 'rgb(138,138,138)'; rCtx.fillRect(8, 0, 5, size); rCtx.fillRect(size - 13, 0, 5, size);
  }

  return {
    map: configureFloorCanvasTexture(aCanvas, cfg.tileWorldMeters, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, cfg.tileWorldMeters, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, cfg.tileWorldMeters, THREE.NoColorSpace),
  };
}

const FLOOR_PBR_SPECS: Record<string, FloorPbrSpec> = {
  largeSlab: {
    size: 1024, tileWorldMeters: 3.6, seed: 3107, baseHex: '#eeece8', baseRough: 228, baseBump: 212,
    cols: 2, rows: 4, staggerOddRows: true, toneBase: [236, 235, 232], toneSpread: 18,
    roughBase: 194, roughSpread: 24, bumpBase: 212, bumpSpread: 12,
    clouds: 9, speckles: 160, jointColor: 'rgba(128,124,118,0.26)', jointWidth: 1.8,
  },
  linearPlank: {
    size: 1024, tileWorldMeters: 1.8, seed: 5821, baseHex: '#e7e4de', baseRough: 228, baseBump: 212,
    cols: 8, rows: 1, toneBase: [238, 232, 223], toneSpread: 22,
    roughBase: 244, roughSpread: 18, bumpBase: 210, bumpSpread: 10,
    streaks: 38, speckles: 140, jointColor: 'rgba(112,108,102,0.3)', jointWidth: 1.8, endJoints: true,
  },
  wetStone: {
    size: 256, tileWorldMeters: 1.6, seed: 4242, baseHex: '#e8eaed', baseRough: 236, baseBump: 210,
    cols: 4, rows: 4, toneBase: [232, 232, 234], toneSpread: 18,
    roughBase: 208, roughSpread: 22, bumpBase: 208, bumpSpread: 12,
    clouds: 2, speckles: 50, jointColor: 'rgba(98,102,108,0.34)', jointWidth: 1.6,
  },
  garageEpoxy: {
    size: 256, tileWorldMeters: 3.2, seed: 9137, baseHex: '#dde0e5', baseRough: 168, baseBump: 206,
    cols: 2, rows: 2, toneBase: [220, 223, 228], toneSpread: 10,
    roughBase: 168, roughSpread: 14, bumpBase: 206, bumpSpread: 10,
    clouds: 4, speckles: 140, jointColor: 'rgba(62,68,76,0.42)', jointWidth: 1.6, stripeAccent: true,
  },
  outdoorDeck: {
    size: 256, tileWorldMeters: 1.44, seed: 7331, baseHex: '#dad8d4', baseRough: 214, baseBump: 212,
    cols: 8, rows: 1, toneBase: [216, 214, 210], toneSpread: 14,
    roughBase: 214, roughSpread: 14, bumpBase: 210, bumpSpread: 10,
    streaks: 6, speckles: 40, jointColor: 'rgba(58,60,64,0.48)', jointWidth: 1.6,
  },
  outdoorPorch: {
    size: 256, tileWorldMeters: 1.8, seed: 5507, baseHex: '#dcdfe4', baseRough: 240, baseBump: 202,
    cols: 3, rows: 6, staggerOddRows: true, toneBase: [224, 225, 227], toneSpread: 20,
    roughBase: 234, roughSpread: 14, bumpBase: 200, bumpSpread: 18,
    speckles: 60, jointColor: 'rgba(58,62,68,0.56)', jointWidth: 1.8, jointBump: 68,
  },
};

function getCachedFloorSet(key: keyof typeof FLOOR_PBR_SPECS): FloorPbrTextureSet | null {
  let cached = floorSetCache.get(key) ?? null;
  if (!cached) {
    cached = buildFloorPbrSet(FLOOR_PBR_SPECS[key]);
    if (cached) floorSetCache.set(key, cached);
  }
  return cloneLuxuryPbrTextureSet(cached);
}

function createWovenRugTexture(): THREE.CanvasTexture | null {
  const pair = makeCanvasPair(256);
  if (!pair) return null;
  const { canvas, ctx } = pair, size = 256;
  ctx.fillStyle = '#ecebe8'; ctx.fillRect(0, 0, size, size);
  const rand = createSeededRand(7711);
  for (let y = 0; y < size; y += 4) {
    const t = 228 + Math.round((rand() - 0.5) * 16);
    ctx.fillStyle = `rgba(${t},${t - 1},${t - 3},0.35)`; ctx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 6) {
    const t = 224 + Math.round((rand() - 0.5) * 18);
    ctx.fillStyle = `rgba(${t},${t - 2},${t - 4},0.28)`; ctx.fillRect(x, 0, 2, size);
  }
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(85,78,70,0.05)';
    ctx.fillRect(rand() * size, rand() * size, 2, 2);
  }
  return makeRepeatCanvasTex(canvas, 4);
}

function createStoneCounterTexture(): THREE.CanvasTexture | null {
  const pair = makeCanvasPair(256);
  if (!pair) return null;
  const { canvas, ctx } = pair, size = 256;
  ctx.fillStyle = '#f5f4f0'; ctx.fillRect(0, 0, size, size);
  const rand = createSeededRand(9091);
  for (let i = 0; i < 14; i++) {
    ctx.strokeStyle = `rgba(175, 168, 158, ${0.06 + rand() * 0.08})`;
    ctx.lineWidth = 1 + rand() * 2.4;
    ctx.beginPath();
    let x = rand() * size, y = rand() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += 28 + rand() * 38;
      y += (rand() - 0.4) * 32;
      ctx.lineTo(x % size, (y + size) % size);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(130,124,116,0.035)';
    ctx.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }
  return makeRepeatCanvasTex(canvas, 2);
}

const FURNITURE_TRANSLUCENCY_ROLES: readonly [WhiteMaterialRole, number][] = [
  ['furniture', 0.88], ['furnitureSoft', 0.91], ['furnitureAccent', 0.92],
  ['woodLight', 0.89], ['woodWalnut', 0.9], ['plant', 0.9],
  ['bedFrame', 0.9], ['bedLinens', 0.92], ['bedThrowMaster', 0.93], ['bedThrowGuest', 0.93],
  ['sofaFabric', 0.91], ['sofaPillow', 0.92], ['rugFabric', 0.94], ['stoneCounter', 0.92],
];

const LINEN_ROLES = ['sofaFabric', 'sofaPillow', 'bedLinens', 'bedThrowMaster', 'bedThrowGuest', 'furnitureSoft'] as const;

const THEME_COLOR_ROLES: readonly (WhiteMaterialRole & keyof ThemePalette)[] = [
  'floor', 'floorWood', 'floorWet', 'floorGarage', 'floorDeck', 'floorPorch',
  'plinth', 'baseboard', 'windowFrame', 'windowFrameUtility', 'doorEntry', 'doorInterior',
  'lightingMetal', 'sanitaryCeramic', 'sanitaryMetal', 'fridgeBody', 'fridgeTrim',
  'applianceMist', 'applianceGunmetal', 'bedFrame', 'bedLinens', 'bedThrowMaster',
  'bedThrowGuest', 'sofaFabric', 'sofaPillow', 'rugFabric', 'stoneCounter',
  'woodWalnut', 'furniture', 'furnitureSoft', 'furnitureAccent', 'woodLight', 'metal', 'plant',
];

export interface WhiteModelMaterialsOptions {
  slimMaterials?: boolean;
}

export function createWhiteModelMaterials(
  initialTheme: StudioTheme = 'night',
  options?: WhiteModelMaterialsOptions
): WhiteModelMaterials {
  let currentTheme = initialTheme;
  let mepHighlighted = false;
  let translucentFactor = 0;
  void options?.slimMaterials;
  const p = PALETTES[currentTheme];

  const makeStd = (color: number, roughness = 0.78, metalness = 0.01, extra?: THREE.MeshStandardMaterialParameters) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const makeSoft = (color: number, roughness: number, opacity: number, metalness = 0) =>
    makeStd(color, roughness, metalness, { transparent: true, opacity, depthWrite: true });
  const makeCabinetMat = (color: number, opacity: number) =>
    makeStd(color, 0.24, 0.06, { transparent: true, opacity, depthWrite: false, side: THREE.FrontSide });
  const makeFloorMat = (color: number, roughness: number, metalness: number) =>
    makeStd(color, roughness, metalness, { transparent: false, opacity: 1, depthWrite: true });
  const makeLine = (color: number, opacity: number) => new THREE.LineBasicMaterial({ color, transparent: true, opacity });

  const {
    uniforms: cyclesLightmapUniforms,
    disposeFallbacks: disposeCyclesLightmapFallbacks,
  } = createCyclesLightmapSharedUniforms();

  const wallMat = new THREE.MeshPhysicalMaterial({
    color: p.wallGlass, roughness: 0.2, metalness: 0.05,
    clearcoat: initialTheme === 'night' ? 0.22 : 0.72, clearcoatRoughness: 0.16,
    sheen: initialTheme === 'night' ? 0.1 : 0.5, sheenColor: new THREE.Color(p.wallSheen), sheenRoughness: 0.42,
    transparent: true, opacity: initialTheme === 'night' ? 0.4 : 0.48, depthWrite: false,
    side: THREE.FrontSide, shadowSide: THREE.DoubleSide,
  });
  const wallFootAoUniforms = applyWallFootMicroAoShader(wallMat, cyclesLightmapUniforms);

  const cabinetMat = makeCabinetMat(p.cabinet, 0.23);
  const cabinetKitchenMat = new THREE.MeshPhysicalMaterial({
    color: p.cabinetKitchen, roughness: 0.34, metalness: 0.08, clearcoat: 0.32, clearcoatRoughness: 0.28,
    envMapIntensity: 0.65, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.FrontSide,
  });
  const cabinetWardrobeMat = makeCabinetMat(p.cabinetWardrobe, 0.22);
  const cabinetWoodMat = makeCabinetMat(p.cabinetWood, 0.26);
  const cabinetAccentMat = new THREE.MeshPhysicalMaterial({
    color: p.cabinetAccent, roughness: 0.2, metalness: 0.1, clearcoat: 0.62, clearcoatRoughness: 0.16,
    transparent: true, opacity: 0.3, depthWrite: false, side: THREE.FrontSide,
  });

  const stoneCounterMat = new THREE.MeshPhysicalMaterial({
    color: p.stoneCounter, roughness: 0.26, metalness: 0.04, clearcoat: 0.65, clearcoatRoughness: 0.18,
    transparent: true, opacity: 0.92, depthWrite: true,
  });
  const doorEntryMat = new THREE.MeshPhysicalMaterial({
    color: p.doorEntry, roughness: 0.43, metalness: 0.36, clearcoat: 0.32, clearcoatRoughness: 0.38,
    emissive: 0x2b2e33, transparent: false, opacity: 1, depthWrite: true,
  });
  const doorInteriorMat = makeStd(p.doorInterior, 0.69, 0.025, { transparent: false, opacity: 1, depthWrite: true });
  const sanitaryCeramicMat = new THREE.MeshPhysicalMaterial({
    color: p.sanitaryCeramic, roughness: 0.12, metalness: 0.04, clearcoat: 0.85, clearcoatRoughness: 0.1,
  });
  const lightingDiffuserMat = makeStd(p.lightingDiffuser, 0.24, 0.02, { emissive: 0, emissiveIntensity: 0 });
  const deviceMat = makeStd(p.device, 0.24, 0.16, { emissive: 0, emissiveIntensity: 0 });
  const deviceAccentMat = makeStd(p.deviceAccent, 0.14, 0.32, { emissive: 0, emissiveIntensity: 0 });
  const mepMat = makeStd(p.mep, 0.28, 0.36, { emissive: 0, emissiveIntensity: 0 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: p.windowGlass, roughness: 0.08, metalness: 0.08, clearcoat: 0.9, clearcoatRoughness: 0.08,
    transparent: true, opacity: 0.24, depthWrite: false,
  });

  const floorSets: Array<FloorPbrTextureSet | null> = [null, null, null, null, null, null];
  const floorSetLoaded = [false, false, false, false, false, false];
  const floorMat = makeFloorMat(p.floor, 0.48, 0.02);
  const floorWoodMat = makeFloorMat(p.floorWood, 0.56, 0.01);
  const floorWetMat = makeFloorMat(p.floorWet, 0.66, 0.02);
  attachFloorCyclesLightmapShader(floorMat, cyclesLightmapUniforms);
  attachFloorCyclesLightmapShader(floorWoodMat, cyclesLightmapUniforms);
  attachFloorCyclesLightmapShader(floorWetMat, cyclesLightmapUniforms);
  const rugFabricMat = makeSoft(p.rugFabric, 0.95, 0.94, 0);
  attachFloorCyclesLightmapShader(rugFabricMat, cyclesLightmapUniforms);
  const floorGarageMat = makeFloorMat(p.floorGarage, 0.83, 0.04);
  const floorDeckMat = makeFloorMat(p.floorDeck, 0.64, 0.02);
  const floorPorchMat = makeFloorMat(p.floorPorch, 0.78, 0.03);
  attachFloorCyclesLightmapShader(floorGarageMat, cyclesLightmapUniforms);
  attachFloorCyclesLightmapShader(floorDeckMat, cyclesLightmapUniforms);
  attachFloorCyclesLightmapShader(floorPorchMat, cyclesLightmapUniforms);
  const lazyFloorConfigs: Partial<Record<WhiteMaterialRole, { idx: number; mat: THREE.MeshStandardMaterial; bumpScale: number; create: () => FloorPbrTextureSet | null }>> = {
    floor: { idx: 0, mat: floorMat, bumpScale: 0.008, create: () => cloneLuxuryPbrTextureSet(getWalnutWidePlankFloorTextures()) ?? getCachedFloorSet('largeSlab') },
    floorWood: { idx: 1, mat: floorWoodMat, bumpScale: 0.01, create: () => cloneLuxuryPbrTextureSet(getBedroomOakPlankFloorTextures()) ?? getCachedFloorSet('linearPlank') },
    floorWet: { idx: 2, mat: floorWetMat, bumpScale: 0.008, create: () => cloneLuxuryPbrTextureSet(getCarraraMarbleTextures()) ?? getCachedFloorSet('wetStone') },
    floorGarage: { idx: 3, mat: floorGarageMat, bumpScale: 0.008, create: () => getCachedFloorSet('garageEpoxy') },
    floorDeck: { idx: 4, mat: floorDeckMat, bumpScale: 0.016, create: () => getCachedFloorSet('outdoorDeck') },
    floorPorch: { idx: 5, mat: floorPorchMat, bumpScale: 0.018, create: () => getCachedFloorSet('outdoorPorch') },
  };
  let wallMicroTexLoaded = false, linenTexApplied = false, rugTexLoaded = false, stoneTexLoaded = false;

  const map: Record<WhiteMaterialRole, THREE.Material> = {
    wall: wallMat, wallCutCap: wallMat,
    floor: floorMat, floorWood: floorWoodMat, floorWet: floorWetMat, floorGarage: floorGarageMat, floorDeck: floorDeckMat, floorPorch: floorPorchMat,
    plinth: makeStd(p.plinth, 0.86, 0.03), baseboard: makeStd(p.baseboard, 0.82, 0.03),
    windowFrame: makeStd(p.windowFrame, 0.32, 0.56), windowFrameUtility: makeStd(p.windowFrameUtility, 0.34, 0.58),
    doorEntry: doorEntryMat, doorInterior: doorInteriorMat,
    lightingMetal: makeStd(p.lightingMetal, 0.24, 0.82), lightingDiffuser: lightingDiffuserMat,
    sanitaryCeramic: sanitaryCeramicMat, sanitaryMetal: makeStd(p.sanitaryMetal, 0.18, 0.86),
    fridgeBody: makeStd(p.fridgeBody, 0.26, 0.58), fridgeTrim: makeStd(p.fridgeTrim, 0.32, 0.52),
    applianceMist: makeStd(p.applianceMist, 0.22, 0.26), applianceGunmetal: makeStd(p.applianceGunmetal, 0.28, 0.66),
    bedFrame: makeSoft(p.bedFrame, 0.84, 0.9), bedLinens: makeSoft(p.bedLinens, 0.86, 0.92),
    bedThrowMaster: makeSoft(p.bedThrowMaster, 0.88, 0.93), bedThrowGuest: makeSoft(p.bedThrowGuest, 0.88, 0.93),
    sofaFabric: makeSoft(p.sofaFabric, 0.88, 0.91), sofaPillow: makeSoft(p.sofaPillow, 0.86, 0.92),
    rugFabric: rugFabricMat, stoneCounter: stoneCounterMat,
    woodWalnut: makeStd(p.woodWalnut, 0.58, 0.02), woodLight: makeStd(p.woodLight, 0.68, 0.01),
    cabinet: cabinetMat, cabinetKitchen: cabinetKitchenMat, cabinetWardrobe: cabinetWardrobeMat, cabinetWood: cabinetWoodMat, cabinetAccent: cabinetAccentMat,
    furniture: makeSoft(p.furniture, 0.62, 0.88, 0.02), furnitureSoft: makeSoft(p.furnitureSoft, 0.82, 0.91),
    furnitureAccent: makeStd(p.furnitureAccent, 0.88, 0.01),
    device: deviceMat, deviceAccent: deviceAccentMat, glass: glassMat, metal: makeStd(p.metal, 0.28, 0.42),
    mep: mepMat,
    mepHighlight: makeStd(MEP_HIGHLIGHT_COLOR, 0.32, 0.22, { emissive: MEP_HIGHLIGHT_EMISSIVE, emissiveIntensity: 0.65 }),
    plant: makeStd(p.plant, 0.82, 0),
  };

  const edgeLine = makeLine(p.edge, p.edgeOpacity);
  const edgeLineSubtle = makeLine(p.edge, p.edgeOpacity * 0.42);
  const mepEdgeLine = makeLine(0x38bdf8, 0.82);
  const clearanceLine = makeLine(0xf59e0b, 0.65);
  const selectionMaterial = makeStd(0x38bdf8, 0.5, 0.05, {
    emissive: 0x0284c7, emissiveIntensity: 0.25, transparent: true, opacity: 0.32, depthWrite: false,
  });

  const applyMepState = () => {
    const palette = PALETTES[currentTheme];
    const setEm = (mat: THREE.MeshStandardMaterial, color: number, em: number, intensity: number) => {
      mat.color.setHex(color); mat.emissive.setHex(em); mat.emissiveIntensity = intensity; mat.needsUpdate = true;
    };
    setEm(mepMat, mepHighlighted ? MEP_HIGHLIGHT_COLOR : palette.mep, mepHighlighted ? MEP_HIGHLIGHT_EMISSIVE : 0, mepHighlighted ? 0.72 : 0);
    setEm(lightingDiffuserMat, mepHighlighted ? MEP_HIGHLIGHT_COLOR : palette.lightingDiffuser, mepHighlighted ? MEP_HIGHLIGHT_EMISSIVE : 0, mepHighlighted ? 0.62 : 0);
    setEm(deviceMat, palette.device, 0, 0);
    setEm(deviceAccentMat, palette.deviceAccent, 0, 0);
  };

  const tmpWallSolidColor = new THREE.Color();
  const tmpWallGlassColor = new THREE.Color();
  const solidFloorAndDoorMats = [floorMat, floorWoodMat, floorWetMat, floorGarageMat, floorDeckMat, floorPorchMat, doorEntryMat, doorInteriorMat];

  const applyTranslucentState = () => {
    const palette = PALETTES[currentTheme];
    const isNight = currentTheme === 'night';
    const t = Math.max(0, Math.min(1, translucentFactor));
    const isTrans = t > 0.005;

    const prevWallTrans = wallMat.transparent;
    wallMat.color.copy(tmpWallSolidColor.setHex(palette.wallSolid)).lerp(tmpWallGlassColor.setHex(palette.wallGlass), t);
    wallMat.transparent = isTrans;
    wallMat.opacity = THREE.MathUtils.lerp(1, isNight ? 0.4 : 0.46, t);
    wallMat.roughness = THREE.MathUtils.lerp(0.89, isNight ? 0.24 : 0.2, t);
    wallMat.metalness = t * 0.05;
    wallMat.sheenColor.setHex(palette.wallSheen);
    wallMat.clearcoat = THREE.MathUtils.lerp(0.08, isNight ? 0.22 : 0.72, t);
    wallMat.clearcoatRoughness = THREE.MathUtils.lerp(0.45, isNight ? 0.18 : 0.14, t);
    wallMat.sheen = THREE.MathUtils.lerp(0, isNight ? 0.1 : 0.5, t);
    wallMat.depthWrite = !isTrans || t < 0.25;
    wallMat.side = THREE.FrontSide;
    wallMat.shadowSide = THREE.DoubleSide;
    wallFootAoUniforms.uWallFootAoStrength.value = THREE.MathUtils.lerp(0.36, 0.14, t);
    if (prevWallTrans !== wallMat.transparent) wallMat.needsUpdate = true;

    for (const [mat, hex, opNight, opDay, keepRough] of [
      [cabinetMat, palette.cabinet, 0.23, 0.27, false],
      [cabinetKitchenMat, palette.cabinetKitchen, 0.24, 0.28, true],
      [cabinetWardrobeMat, palette.cabinetWardrobe, 0.22, 0.26, false],
      [cabinetWoodMat, palette.cabinetWood, 0.26, 0.3, false],
      [cabinetAccentMat, palette.cabinetAccent, 0.3, 0.34, true],
    ] as const) {
      mat.color.setHex(hex);
      const prevTrans = mat.transparent;
      mat.transparent = isTrans;
      mat.opacity = THREE.MathUtils.lerp(1, isNight ? opNight : opDay, t);
      if (!keepRough) mat.roughness = THREE.MathUtils.lerp(0.46, 0.22, t);
      else if (mat === cabinetKitchenMat) {
        mat.roughness = THREE.MathUtils.lerp(0.34, 0.2, t);
        mat.clearcoat = THREE.MathUtils.lerp(0.32, 0.45, t);
      }
      mat.depthWrite = !isTrans || t < 0.35;
      if (prevTrans !== mat.transparent) mat.needsUpdate = true;
    }

    for (const [role, targetOpacity] of FURNITURE_TRANSLUCENCY_ROLES) {
      const m = map[role] as THREE.MeshStandardMaterial;
      const prevTrans = m.transparent;
      m.transparent = isTrans;
      m.opacity = THREE.MathUtils.lerp(1, targetOpacity, t);
      m.depthWrite = true;
      if (prevTrans !== m.transparent) m.needsUpdate = true;
    }

    for (const solidMat of solidFloorAndDoorMats) {
      solidMat.transparent = false; solidMat.opacity = 1; solidMat.depthWrite = true;
    }
  };

  applyTranslucentState();
  applyMepState();

  const ensureRoleTextures = (role: WhiteMaterialRole) => {
    if ((role === 'wall' || role === 'wallCutCap') && !wallMicroTexLoaded) {
      wallMicroTexLoaded = true;
      const micro = getWarmMicroCementWallTextures();
      if (micro) applyPbrMaps(wallMat, micro, 0.011);
    }
    if (!linenTexApplied && (LINEN_ROLES as readonly string[]).includes(role)) {
      linenTexApplied = true;
      const linen = getLuxuryLinenFabricTextures();
      if (linen) for (const r of LINEN_ROLES) applyPbrMaps(map[r] as THREE.MeshStandardMaterial, linen, 0.005);
    }
    if (role === 'doorInterior' && !doorInteriorMat.map) {
      const grain = createDoorGrain();
      doorInteriorMat.map = doorInteriorMat.roughnessMap = doorInteriorMat.bumpMap = grain;
      doorInteriorMat.bumpScale = 0.00085;
    }
    const floorCfg = lazyFloorConfigs[role];
    if (floorCfg && !floorSetLoaded[floorCfg.idx]) {
      floorSetLoaded[floorCfg.idx] = true;
      const set = (floorSets[floorCfg.idx] = floorCfg.create());
      if (set) applyPbrMaps(floorCfg.mat, set, floorCfg.bumpScale);
    } else if (role === 'rugFabric' && !rugTexLoaded) {
      rugTexLoaded = true;
      if (!cachedWovenRug) cachedWovenRug = createWovenRugTexture() ?? undefined;
      if (cachedWovenRug) {
        const rugMat = map.rugFabric as THREE.MeshStandardMaterial;
        rugMat.map = cachedWovenRug; rugMat.needsUpdate = true;
      }
    } else if (role === 'stoneCounter' && !stoneTexLoaded) {
      stoneTexLoaded = true;
      const seamlessStone = getSeamlessStoneCounterTextures();
      if (seamlessStone) {
        applyPbrMaps(stoneCounterMat, seamlessStone, 0.0032);
      } else {
        if (!cachedStoneCounter) cachedStoneCounter = createStoneCounterTexture() ?? undefined;
        if (cachedStoneCounter) { stoneCounterMat.map = cachedStoneCounter; stoneCounterMat.needsUpdate = true; }
      }
    }
  };

  return {
    get: (role) => { ensureRoleTextures(role); return map[role]; },
    edgeLine, edgeLineSubtle, mepEdgeLine, clearanceLine, selectionMaterial,
    cyclesLightmapUniforms,
    setTheme(theme) {
      currentTheme = theme;
      const next = PALETTES[theme];
      for (const role of THEME_COLOR_ROLES) (map[role] as THREE.MeshStandardMaterial).color.setHex(next[role]);
      glassMat.color.setHex(next.windowGlass); glassMat.needsUpdate = true;
      edgeLine.color.setHex(next.edge); edgeLine.opacity = next.edgeOpacity;
      edgeLineSubtle.color.setHex(next.edge); edgeLineSubtle.opacity = next.edgeOpacity * 0.42;
      applyTranslucentState();
      applyMepState();
    },
    setMepHighlight(enabled) { mepHighlighted = enabled; applyMepState(); },
    setTranslucentMode(enabled) { translucentFactor = enabled ? 1 : 0; applyTranslucentState(); },
    setTranslucentBlend(factor) {
      const clamped = Math.max(0, Math.min(1, factor));
      if (Math.abs(clamped - translucentFactor) < 0.002) return;
      translucentFactor = clamped;
      applyTranslucentState();
    },
    dispose() {
      disposeCyclesLightmapFallbacks();
      const finishes = doorFinishes.get(doorEntryMat);
      if (finishes) { Object.values(finishes).forEach((m) => m.dispose()); doorFinishes.delete(doorEntryMat); }
      new Set<THREE.Material>(Object.values(map)).forEach((m) => m.dispose());
      for (const set of floorSets) {
        if (!set) continue;
        set.map.dispose(); set.roughnessMap.dispose(); set.bumpMap.dispose();
      }
      [edgeLine, edgeLineSubtle, mepEdgeLine, clearanceLine, selectionMaterial].forEach((m) => m.dispose());
    },
  };
}

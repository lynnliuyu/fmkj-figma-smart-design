import * as THREE from 'three';
import { applyWallFootMicroAoShader } from './architecturalPolish';
import type { StudioTheme, WhiteMaterialRole, WhiteModelMaterials } from './types';

interface ThemePalette {
  wallSolid: number;
  wallGlass: number;
  wallSheen: number;
  floor: number;
  floorWood: number;
  floorWet: number;
  floorGarage: number;
  floorDeck: number;
  floorPorch: number;
  plinth: number;
  baseboard: number;
  windowFrame: number;
  windowFrameUtility: number;
  doorEntry: number;
  doorInterior: number;
  lightingMetal: number;
  lightingDiffuser: number;
  sanitaryCeramic: number;
  sanitaryMetal: number;
  fridgeBody: number;
  fridgeTrim: number;
  applianceMist: number;
  applianceGunmetal: number;
  bedFrame: number;
  bedLinens: number;
  bedThrowMaster: number;
  bedThrowGuest: number;
  sofaFabric: number;
  sofaPillow: number;
  rugFabric: number;
  stoneCounter: number;
  woodLight: number;
  woodWalnut: number;
  cabinet: number;
  cabinetKitchen: number;
  cabinetWardrobe: number;
  cabinetWood: number;
  cabinetAccent: number;
  furniture: number;
  furnitureSoft: number;
  furnitureAccent: number;
  device: number;
  deviceAccent: number;
  metal: number;
  windowGlass: number;
  mep: number;
  plant: number;
  edge: number;
  edgeOpacity: number;
}

/**
 * 「暖石灰建筑雕塑 · Architectural Maquette」统一通用材质体系（方案 A 旗舰重构）：
 * 1. 六区实心建筑地坪全收束进同一暖石灰 / 深钛炭灰单色族（彻底告别偏黄鱼骨木纹与红棕柚木），
 *    仅以微明度阶差（±4%–9%）与极细低对比建筑拼缝 / 线性压纹优雅区分空间，恒保持 transparent=false, opacity=1, depthWrite=true；
 * 2. 门体与窗框收束为极简哑光曜石深钛灰装甲门（doorEntry）+ 同色族哑光中深暖钛灰隐形门（doorInterior）+ 拉丝香槟金极细饰件（lightingMetal）；
 * 3. 全屋软装、柜体与洁具统一在素雅暖白瓷 / 雾面暖灰织物 / 烟熏灰玻璃 / 哑光深钛金属 / 淡灰鼠尾草绿植的雕塑色板内，浑然一体绝不撞色。
 */
const PALETTES: Record<StudioTheme, ThemePalette> = {
  night: {
    wallSolid: 0xa29e98,
    wallGlass: 0x3b3e45,
    wallSheen: 0x8e95a1,
    // 6 类建筑雕塑单色族地板（微明度阶差 ±5%–9%，彻底去黄去红棕，夜态仍远高于旧版死黑基线）
    floor: 0x696661, // 客餐公区：大板暖石灰
    floorWood: 0x625f59, // 卧室/书房：柔雾中浅暖灰直条压纹
    floorWet: 0x56575a, // 厨卫湿区：深一阶雾面岩灰
    floorGarage: 0x47484c, // 车库：深暖炭灰密封环氧 + 极细浅钛灰标线
    floorDeck: 0x4f4e4b, // 露台：深暖炭灰长条建筑甲板（告别红棕柚木）
    floorPorch: 0x545350, // 门廊：毛面暖岩灰铺装
    plinth: 0x1d1e21,
    baseboard: 0x32312f,
    // 窗框：极窄深钛炭灰铝框 vs 功能窗浅钛灰铝框
    windowFrame: 0x33353a,
    windowFrameUtility: 0x5d6067,
    // 门体实心材质（与墙体清晰分层，告别突兀棕色木门）
    doorEntry: 0x27282b, // 极简哑光曜石深钛灰装甲门
    doorInterior: 0x4d4b48, // 同色族哑光中深暖钛灰极窄隐形门
    // 灯具 / 五金香槟金 / 卫浴暖白瓷 / 烟熏家电
    lightingMetal: 0xbba584, // 拉丝暖香槟金（门框细线/执手/灯具金属）
    lightingDiffuser: 0xc2beb6,
    sanitaryCeramic: 0x9c9a95,
    sanitaryMetal: 0x92969c,
    fridgeBody: 0x63666d,
    fridgeTrim: 0x32353b,
    applianceMist: 0x33373f,
    applianceGunmetal: 0x1e2127,
    // 床品：暖石灰雕塑织物体系（暗夜克制反光，开灯后 2700K 暖光呈现丝绒明暗层次）
    bedFrame: 0x52504d,
    bedLinens: 0x908d87,
    bedThrowMaster: 0x66615a,
    bedThrowGuest: 0x595e5c,
    // 客厅软装与台面：雾面暖灰织物 + 暖石灰岩板 + 烟熏灰木
    sofaFabric: 0x87847e,
    sofaPillow: 0x625f58,
    rugFabric: 0x504f4c,
    stoneCounter: 0x8e8b85,
    woodLight: 0x736f68,
    woodWalnut: 0x4b4844,
    // 柜体：同色族烟熏灰与暖雾灰
    cabinet: 0x4b4c50,
    cabinetKitchen: 0x45484e,
    cabinetWardrobe: 0x565452,
    cabinetWood: 0x4d4a46,
    cabinetAccent: 0x38393e,
    furniture: 0x7c7974,
    furnitureSoft: 0x84817b,
    furnitureAccent: 0x545350,
    plant: 0x4f5c4e,
    device: 0x2c3038,
    deviceAccent: 0x15171c,
    metal: 0x73767d,
    windowGlass: 0x15171b,
    mep: 0x2a2f38,
    edge: 0xe2d8c8,
    edgeOpacity: 0.06,
  },
  mist: {
    wallSolid: 0xe0ddd6,
    wallGlass: 0xb9b8b3,
    wallSheen: 0xf8f6f2,
    floor: 0xc2beb6,
    floorWood: 0xb9b4ab,
    floorWet: 0xa9a9a8,
    floorGarage: 0x8d8d8d,
    floorDeck: 0x95928c,
    floorPorch: 0x9d9992,
    plinth: 0x46474a,
    baseboard: 0x62605d,
    windowFrame: 0x494b50,
    windowFrameUtility: 0x8f9298,
    doorEntry: 0x34363c,
    doorInterior: 0x787570,
    lightingMetal: 0xcab698,
    lightingDiffuser: 0xf5f3ee,
    sanitaryCeramic: 0xf6f5f1,
    sanitaryMetal: 0xcfd2d6,
    fridgeBody: 0xb9bcc0,
    fridgeTrim: 0x5c5f65,
    applianceMist: 0xcfd3d8,
    applianceGunmetal: 0x585c63,
    bedFrame: 0x9c9892,
    bedLinens: 0xf4f1eb,
    bedThrowMaster: 0xaea89e,
    bedThrowGuest: 0x9ca29f,
    sofaFabric: 0xe6e3dc,
    sofaPillow: 0xa7a298,
    rugFabric: 0x9a9791,
    stoneCounter: 0xebe8e1,
    woodLight: 0xc4beb4,
    woodWalnut: 0x7a756e,
    cabinet: 0x8d8c89,
    cabinetKitchen: 0x85888e,
    cabinetWardrobe: 0x9d9993,
    cabinetWood: 0x8b867f,
    cabinetAccent: 0x747476,
    furniture: 0xd0cdc6,
    furnitureSoft: 0xd9d6cf,
    furnitureAccent: 0x8d8a85,
    plant: 0x7c8c7a,
    device: 0xebeae6,
    deviceAccent: 0x24262b,
    metal: 0xbabcc0,
    windowGlass: 0x2a2c30,
    mep: 0xedece8,
    edge: 0xffffff,
    edgeOpacity: 0.14,
  },
  sunny: {
    wallSolid: 0xe9e5dd,
    wallGlass: 0xc6c4be,
    wallSheen: 0xfffdf9,
    floor: 0xd1cdc5,
    floorWood: 0xc7c2b9,
    floorWet: 0xb8b7b6,
    floorGarage: 0x9b9b9a,
    floorDeck: 0xa4a19b,
    floorPorch: 0xada9a2,
    plinth: 0x4f5053,
    baseboard: 0x6b6965,
    windowFrame: 0x47494e,
    windowFrameUtility: 0x94979d,
    doorEntry: 0x37393f,
    doorInterior: 0x817e78,
    lightingMetal: 0xcfbba0,
    lightingDiffuser: 0xf8f6f1,
    sanitaryCeramic: 0xf9f8f4,
    sanitaryMetal: 0xd5d8dc,
    fridgeBody: 0xc1c4c8,
    fridgeTrim: 0x62656b,
    applianceMist: 0xd5d9de,
    applianceGunmetal: 0x5f636b,
    bedFrame: 0xa5a09a,
    bedLinens: 0xf8f5ef,
    bedThrowMaster: 0xb6b0a6,
    bedThrowGuest: 0xa4aaa7,
    sofaFabric: 0xedeae3,
    sofaPillow: 0xaea99f,
    rugFabric: 0xa29f99,
    stoneCounter: 0xf1eee7,
    woodLight: 0xccc6bc,
    woodWalnut: 0x827d75,
    cabinet: 0x969592,
    cabinetKitchen: 0x8e9197,
    cabinetWardrobe: 0xa6a29c,
    cabinetWood: 0x948f88,
    cabinetAccent: 0x7e7e80,
    furniture: 0xd6d3cc,
    furnitureSoft: 0xdfdcd5,
    furnitureAccent: 0x94918c,
    plant: 0x81917f,
    device: 0x3b4048,
    deviceAccent: 0x1a1d22,
    metal: 0xa7aaaf,
    windowGlass: 0x2c2e33,
    mep: 0x383e47,
    edge: 0xffffff,
    edgeOpacity: 0.14,
  },
  sunset: {
    wallSolid: 0xdcd3c8,
    wallGlass: 0xbaaea2,
    wallSheen: 0xfff0dc,
    floor: 0xc5bcb0,
    floorWood: 0xbbb1a4,
    floorWet: 0xa7a19c,
    floorGarage: 0x8a8682,
    floorDeck: 0x938c84,
    floorPorch: 0x9b948c,
    plinth: 0x282421,
    baseboard: 0x4c4641,
    windowFrame: 0x464546,
    windowFrameUtility: 0x858485,
    doorEntry: 0x333234,
    doorInterior: 0x746f69,
    lightingMetal: 0xd2b994,
    lightingDiffuser: 0xf5ede1,
    sanitaryCeramic: 0xf5f1eb,
    sanitaryMetal: 0xcbc7c2,
    fridgeBody: 0xb5b2ae,
    fridgeTrim: 0x555352,
    applianceMist: 0xcac9ca,
    applianceGunmetal: 0x545456,
    bedFrame: 0x968f88,
    bedLinens: 0xf2ece3,
    bedThrowMaster: 0xa79e95,
    bedThrowGuest: 0x949894,
    sofaFabric: 0xe4ddd4,
    sofaPillow: 0x9e978e,
    rugFabric: 0x918c87,
    stoneCounter: 0xe9e2d9,
    woodLight: 0xc1b8ac,
    woodWalnut: 0x756f68,
    cabinet: 0x7f7973,
    cabinetKitchen: 0x76767a,
    cabinetWardrobe: 0x8d8680,
    cabinetWood: 0x7b746d,
    cabinetAccent: 0x64605c,
    furniture: 0xcdc6be,
    furnitureSoft: 0xd7d0c8,
    furnitureAccent: 0x88827c,
    plant: 0x7b8876,
    device: 0x363a42,
    deviceAccent: 0x181a1f,
    metal: 0xa2a2a4,
    windowGlass: 0x292420,
    mep: 0x343840,
    edge: 0xffecd2,
    edgeOpacity: 0.14,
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

function makeCanvasPair(size: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function configureFloorCanvasTexture(
  canvas: HTMLCanvasElement,
  tileWorldMeters: number,
  colorSpace: THREE.ColorSpace
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / tileWorldMeters, 1 / tileWorldMeters);
  tex.colorSpace = colorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function disposeFloorPbrSet(set: FloorPbrTextureSet | null): void {
  if (!set) return;
  set.map.dispose();
  set.roughnessMap.dispose();
  set.bumpMap.dispose();
}

interface FloorPbrSpec {
  size: number;
  tileWorldMeters: number;
  seed: number;
  baseHex: string;
  baseRough: number;
  baseBump: number;
  cols: number;
  rows: number;
  staggerOddRows?: boolean;
  toneBase: [number, number, number];
  toneSpread: number;
  roughBase: number;
  roughSpread: number;
  bumpBase: number;
  bumpSpread: number;
  clouds?: number;
  streaks?: number;
  speckles: number;
  jointColor: string;
  jointWidth: number;
  jointRough?: number;
  jointBump?: number;
  stripeAccent?: boolean;
  endJoints?: boolean;
}

/** 统一程序化生成暖石灰/深钛炭灰建筑雕塑地板 PBR 三通道贴图（Albedo + Roughness + Bump） */
function buildFloorPbrSet(cfg: FloorPbrSpec): FloorPbrTextureSet | null {
  const { size } = cfg;
  const aPair = makeCanvasPair(size);
  const rPair = makeCanvasPair(size);
  const bPair = makeCanvasPair(size);
  if (!aPair || !rPair || !bPair) return null;
  const { canvas: aCanvas, ctx: aCtx } = aPair;
  const { canvas: rCanvas, ctx: rCtx } = rPair;
  const { canvas: bCanvas, ctx: bCtx } = bPair;

  aCtx.fillStyle = cfg.baseHex;
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = `rgb(${cfg.baseRough},${cfg.baseRough},${cfg.baseRough})`;
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = `rgb(${cfg.baseBump},${cfg.baseBump},${cfg.baseBump})`;
  bCtx.fillRect(0, 0, size, size);

  const cellW = size / cfg.cols;
  const cellH = size / cfg.rows;
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

  for (let row = 0; row < cfg.rows; row++) {
    const offset = cfg.staggerOddRows && row % 2 === 1 ? cellW * 0.5 : 0;
    const colStart = offset > 0 ? -1 : 0;
    for (let col = colStart; col < cfg.cols; col++) {
      const wrappedCol = ((col % cfg.cols) + cfg.cols) % cfg.cols;
      const rand = createSeededRand(cfg.seed + row * 131 + (wrappedCol + 2) * 53);
      const x = col * cellW + offset;
      const y = row * cellH;
      const td = (rand() - 0.5) * cfg.toneSpread;
      const r0 = clampByte(cfg.toneBase[0] + td);
      const g0 = clampByte(cfg.toneBase[1] + td);
      const b0 = clampByte(cfg.toneBase[2] + td * 0.95);
      const rv = clampByte(cfg.roughBase + (rand() - 0.5) * cfg.roughSpread);
      const bv = clampByte(cfg.bumpBase + (rand() - 0.5) * cfg.bumpSpread);

      for (const c of [aCtx, rCtx, bCtx]) {
        c.save();
        c.beginPath();
        c.rect(x, y, cellW, cellH);
        c.clip();
      }
      const grad = aCtx.createLinearGradient(x, y, x + cellW, y + (cfg.rows === 1 ? 0 : cellH));
      grad.addColorStop(0, `rgb(${clampByte(r0 + 3)},${clampByte(g0 + 2)},${clampByte(b0 + 1)})`);
      grad.addColorStop(0.5, `rgb(${r0},${g0},${b0})`);
      grad.addColorStop(1, `rgb(${clampByte(r0 - 3)},${clampByte(g0 - 3)},${clampByte(b0 - 4)})`);
      aCtx.fillStyle = grad;
      aCtx.fillRect(x, y, cellW, cellH);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x, y, cellW, cellH);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, cellW, cellH);

      for (let c = 0; c < (cfg.clouds ?? 0); c++) {
        const cx = x + rand() * cellW;
        const cy = y + rand() * cellH;
        const rad = 42 + rand() * 96;
        const bright = rand() > 0.48;
        const gA = aCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
        gA.addColorStop(0, bright ? 'rgba(255,253,248,0.095)' : 'rgba(110,106,100,0.085)');
        gA.addColorStop(1, 'rgba(220,218,214,0)');
        aCtx.fillStyle = gA;
        aCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
      }

      for (let s = 0; s < (cfg.streaks ?? 0); s++) {
        const sx = x + 4 + rand() * Math.max(4, cellW - 8);
        const bright = rand() > 0.46;
        aCtx.strokeStyle = bright ? 'rgba(255,254,250,0.04)' : 'rgba(116,112,106,0.042)';
        aCtx.lineWidth = 0.8 + rand() * 1.1;
        aCtx.beginPath();
        aCtx.moveTo(sx, y);
        aCtx.lineTo(sx, y + cellH);
        aCtx.stroke();
        bCtx.strokeStyle = bright ? 'rgba(226,226,226,0.2)' : 'rgba(186,186,186,0.2)';
        bCtx.lineWidth = 1;
        bCtx.beginPath();
        bCtx.moveTo(sx, y);
        bCtx.lineTo(sx, y + cellH);
        bCtx.stroke();
      }

      for (let i = 0; i < cfg.speckles; i++) {
        const px = x + rand() * cellW;
        const py = y + rand() * cellH;
        const pr = 0.9 + rand() * 1.4;
        const light = rand() > 0.5;
        aCtx.fillStyle = light ? 'rgba(255,254,250,0.055)' : 'rgba(84,82,78,0.065)';
        aCtx.fillRect(px, py, pr, pr);
        bCtx.fillStyle = light ? 'rgba(232,232,232,0.28)' : 'rgba(168,168,168,0.28)';
        bCtx.fillRect(px, py, pr, pr);
      }

      if (cfg.endJoints) {
        const ey = ((wrappedCol * 241 + 128) % Math.max(80, size - 160)) + 80;
        aCtx.fillStyle = cfg.jointColor;
        aCtx.fillRect(x, ey, cellW, 1.6);
        bCtx.fillStyle = 'rgb(138,138,138)';
        bCtx.fillRect(x, ey, cellW, 2);
      }

      aCtx.restore();
      rCtx.restore();
      bCtx.restore();

      for (const [c, st, lw] of [
        [aCtx, cfg.jointColor, cfg.jointWidth],
        [rCtx, `rgb(${cfg.jointRough ?? 250},${cfg.jointRough ?? 250},${cfg.jointRough ?? 250})`, cfg.jointWidth + 0.6],
        [bCtx, `rgb(${cfg.jointBump ?? 100},${cfg.jointBump ?? 100},${cfg.jointBump ?? 100})`, cfg.jointWidth + 0.4],
      ] as const) {
        c.strokeStyle = st;
        c.lineWidth = lw;
        c.beginPath();
        c.rect(x, y, cellW, cellH);
        c.stroke();
      }
    }
  }

  if (cfg.stripeAccent) {
    aCtx.fillStyle = 'rgba(232,236,242,0.28)';
    aCtx.fillRect(8, 0, 5, size);
    aCtx.fillRect(size - 13, 0, 5, size);
    rCtx.fillStyle = 'rgb(138,138,138)';
    rCtx.fillRect(8, 0, 5, size);
    rCtx.fillRect(size - 13, 0, 5, size);
  }

  return {
    map: configureFloorCanvasTexture(aCanvas, cfg.tileWorldMeters, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, cfg.tileWorldMeters, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, cfg.tileWorldMeters, THREE.NoColorSpace),
  };
}

const createLargeSlabStonePbrTextures = () =>
  buildFloorPbrSet({
    size: 1024, tileWorldMeters: 3.6, seed: 3107, baseHex: '#eeece8', baseRough: 228, baseBump: 212,
    cols: 2, rows: 4, staggerOddRows: true, toneBase: [236, 235, 232], toneSpread: 18,
    roughBase: 222, roughSpread: 20, bumpBase: 212, bumpSpread: 12,
    clouds: 9, speckles: 160, jointColor: 'rgba(128,124,118,0.26)', jointWidth: 1.8,
  });

const createLinearMaquettePlankPbrTextures = () =>
  buildFloorPbrSet({
    size: 1024, tileWorldMeters: 1.8, seed: 5821, baseHex: '#e7e4de', baseRough: 228, baseBump: 212,
    cols: 8, rows: 1, toneBase: [232, 229, 224], toneSpread: 14,
    roughBase: 218, roughSpread: 16, bumpBase: 210, bumpSpread: 10,
    streaks: 12, speckles: 140, jointColor: 'rgba(112,108,102,0.3)', jointWidth: 1.8, endJoints: true,
  });

const createWetStoneTilePbrTextures = () =>
  buildFloorPbrSet({
    size: 512, tileWorldMeters: 1.6, seed: 4242, baseHex: '#e8eaed', baseRough: 236, baseBump: 210,
    cols: 4, rows: 4, toneBase: [232, 232, 234], toneSpread: 18,
    roughBase: 228, roughSpread: 18, bumpBase: 208, bumpSpread: 12,
    clouds: 2, speckles: 70, jointColor: 'rgba(98,102,108,0.34)', jointWidth: 2.0,
  });

const createGarageEpoxyPbrTextures = () =>
  buildFloorPbrSet({
    size: 512, tileWorldMeters: 3.2, seed: 9137, baseHex: '#dde0e5', baseRough: 168, baseBump: 206,
    cols: 2, rows: 2, toneBase: [220, 223, 228], toneSpread: 10,
    roughBase: 168, roughSpread: 14, bumpBase: 206, bumpSpread: 10,
    clouds: 5, speckles: 260, jointColor: 'rgba(62,68,76,0.42)', jointWidth: 2.0, stripeAccent: true,
  });

const createOutdoorDeckPbrTextures = () =>
  buildFloorPbrSet({
    size: 512, tileWorldMeters: 1.44, seed: 7331, baseHex: '#dad8d4', baseRough: 214, baseBump: 212,
    cols: 8, rows: 1, toneBase: [216, 214, 210], toneSpread: 14,
    roughBase: 214, roughSpread: 14, bumpBase: 210, bumpSpread: 10,
    streaks: 8, speckles: 60, jointColor: 'rgba(58,60,64,0.48)', jointWidth: 2.2,
  });

const createOutdoorPorchStonePbrTextures = () =>
  buildFloorPbrSet({
    size: 512, tileWorldMeters: 1.8, seed: 5507, baseHex: '#dcdfe4', baseRough: 240, baseBump: 202,
    cols: 3, rows: 6, staggerOddRows: true, toneBase: [224, 225, 227], toneSpread: 20,
    roughBase: 234, roughSpread: 14, bumpBase: 200, bumpSpread: 18,
    speckles: 95, jointColor: 'rgba(58,62,68,0.56)', jointWidth: 2.6, jointBump: 68,
  });

/** 程序化生成细腻地毯编织肌理贴图（Node 环境下安全跳过） */
function createWovenRugTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ecebe8';
  ctx.fillRect(0, 0, size, size);

  let seed = 7711;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 横纵细密梭织纱线层次
  for (let y = 0; y < size; y += 4) {
    const tone = 228 + Math.round((rand() - 0.5) * 16);
    ctx.fillStyle = `rgba(${tone},${tone - 1},${tone - 3},0.35)`;
    ctx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += 6) {
    const tone = 224 + Math.round((rand() - 0.5) * 18);
    ctx.fillStyle = `rgba(${tone},${tone - 2},${tone - 4},0.28)`;
    ctx.fillRect(x, 0, 2, size);
  }
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(85,78,70,0.05)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** 程序化生成哑光雪花白岩板/洞石台面微纹贴图（Node 环境下安全跳过） */
function createStoneCounterTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#f5f4f0';
  ctx.fillRect(0, 0, size, size);

  let seed = 9091;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 柔和洞石/岩板天然斜向云脉
  for (let i = 0; i < 14; i++) {
    ctx.strokeStyle = `rgba(175, 168, 158, ${0.06 + rand() * 0.08})`;
    ctx.lineWidth = 1 + rand() * 2.4;
    ctx.beginPath();
    let x = rand() * size;
    let y = rand() * size;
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface WhiteModelMaterialsOptions {
  /** 官网展厅极致性能模式：墙体也降为轻量 MeshStandardMaterial，彻底消除 MeshPhysicalMaterial 双瓣 BRDF 开销 */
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

  const makeStd = (
    color: number,
    roughness = 0.78,
    metalness = 0.01
  ): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
    });

  // 1. 建筑墙体主角材质（含 embedHero 始终启用 MeshPhysicalMaterial，并注入 0–220mm 墙脚微 AO 着色）
  const wallMat = new THREE.MeshPhysicalMaterial({
    color: p.wallGlass,
    roughness: 0.2,
    metalness: 0.05,
    clearcoat: initialTheme === 'night' ? 0.22 : 0.72,
    clearcoatRoughness: 0.16,
    sheen: initialTheme === 'night' ? 0.1 : 0.5,
    sheenColor: new THREE.Color(p.wallSheen),
    sheenRoughness: 0.42,
    transparent: true,
    opacity: initialTheme === 'night' ? 0.4 : 0.48,
    depthWrite: false,
    side: THREE.FrontSide,
    shadowSide: THREE.DoubleSide,
  });
  const wallFootAoUniforms = applyWallFootMicroAoShader(wallMat);

  // 2. 分区高通透亚克力柜体（次要材质保持轻量 MeshStandardMaterial，玻璃展柜主角启用 MeshPhysicalMaterial）
  const makeCabinetMat = (color: number, opacity: number) =>
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.24,
      metalness: 0.06,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.FrontSide,
    });

  const cabinetMat = makeCabinetMat(p.cabinet, 0.23);
  const cabinetKitchenMat = makeCabinetMat(p.cabinetKitchen, 0.24);
  const cabinetWardrobeMat = makeCabinetMat(p.cabinetWardrobe, 0.22);
  const cabinetWoodMat = makeCabinetMat(p.cabinetWood, 0.26);

  const cabinetAccentMat = new THREE.MeshPhysicalMaterial({
    color: p.cabinetAccent,
    roughness: 0.2,
    metalness: 0.1,
    clearcoat: 0.62,
    clearcoatRoughness: 0.16,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  // 3. 独立软装家居材质体系（床品 / 沙发 / 地毯 / 岩板台面 / 双色原木，全部采用轻量 PBR MeshStandardMaterial）
  const rugTex = createWovenRugTexture();
  const stoneTex = createStoneCounterTexture();

  const furnitureMat = new THREE.MeshStandardMaterial({
    color: p.furniture,
    roughness: 0.62,
    metalness: 0.02,
    transparent: true,
    opacity: 0.88,
    depthWrite: true,
  });

  const furnitureSoftMat = new THREE.MeshStandardMaterial({
    color: p.furnitureSoft,
    roughness: 0.82,
    metalness: 0.0,
    transparent: true,
    opacity: 0.91,
    depthWrite: true,
  });

  const bedFrameMat = new THREE.MeshStandardMaterial({
    color: p.bedFrame,
    roughness: 0.84,
    metalness: 0.0,
    transparent: true,
    opacity: 0.9,
    depthWrite: true,
  });

  const bedLinensMat = new THREE.MeshStandardMaterial({
    color: p.bedLinens,
    roughness: 0.86,
    metalness: 0.0,
    transparent: true,
    opacity: 0.92,
    depthWrite: true,
  });

  const bedThrowMasterMat = new THREE.MeshStandardMaterial({
    color: p.bedThrowMaster,
    roughness: 0.88,
    metalness: 0.0,
    transparent: true,
    opacity: 0.93,
    depthWrite: true,
  });

  const bedThrowGuestMat = new THREE.MeshStandardMaterial({
    color: p.bedThrowGuest,
    roughness: 0.88,
    metalness: 0.0,
    transparent: true,
    opacity: 0.93,
    depthWrite: true,
  });

  const sofaFabricMat = new THREE.MeshStandardMaterial({
    color: p.sofaFabric,
    roughness: 0.88,
    metalness: 0.0,
    transparent: true,
    opacity: 0.91,
    depthWrite: true,
  });

  const sofaPillowMat = new THREE.MeshStandardMaterial({
    color: p.sofaPillow,
    roughness: 0.86,
    metalness: 0.0,
    transparent: true,
    opacity: 0.92,
    depthWrite: true,
  });

  const rugFabricMat = new THREE.MeshStandardMaterial({
    color: p.rugFabric,
    ...(rugTex ? { map: rugTex } : {}),
    roughness: 0.95,
    metalness: 0.0,
    transparent: true,
    opacity: 0.94,
    depthWrite: true,
  });

  const stoneCounterMat = new THREE.MeshPhysicalMaterial({
    color: p.stoneCounter,
    ...(stoneTex ? { map: stoneTex } : {}),
    roughness: 0.26,
    metalness: 0.04,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
    transparent: true,
    opacity: 0.92,
    depthWrite: true,
  });

  const woodWalnutMat = makeStd(p.woodWalnut, 0.58, 0.02);

  // 4. 分品类专属工业设计材质（窗框双色 / 灯具 / 卫浴 / 冰箱 / 洗烘 / 油烟机 / 电视 / 开关）
  const windowFrameMat = new THREE.MeshStandardMaterial({
    color: p.windowFrame,
    roughness: 0.32,
    metalness: 0.56,
  });

  const windowFrameUtilityMat = new THREE.MeshStandardMaterial({
    color: p.windowFrameUtility,
    roughness: 0.34,
    metalness: 0.58,
  });

  // 独立实心门体材质：极简哑光曜石深钛灰装甲入户门 + 同色族哑光中深暖钛灰隐形室内门（透视墙开启时依然保持 100% 实心）
  const doorEntryMat = new THREE.MeshPhysicalMaterial({
    color: p.doorEntry,
    roughness: 0.34,
    metalness: 0.28,
    clearcoat: 0.24,
    clearcoatRoughness: 0.34,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const doorInteriorMat = new THREE.MeshStandardMaterial({
    color: p.doorInterior,
    roughness: 0.58,
    metalness: 0.08,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const lightingMetalMat = new THREE.MeshStandardMaterial({
    color: p.lightingMetal,
    roughness: 0.24,
    metalness: 0.82,
  });

  const lightingDiffuserMat = new THREE.MeshStandardMaterial({
    color: p.lightingDiffuser,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.24,
    metalness: 0.02,
  });

  const sanitaryCeramicMat = new THREE.MeshPhysicalMaterial({
    color: p.sanitaryCeramic,
    roughness: 0.12,
    metalness: 0.04,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
  });

  const sanitaryMetalMat = new THREE.MeshStandardMaterial({
    color: p.sanitaryMetal,
    roughness: 0.18,
    metalness: 0.86,
  });

  const fridgeBodyMat = new THREE.MeshStandardMaterial({
    color: p.fridgeBody,
    roughness: 0.26,
    metalness: 0.58,
  });

  const fridgeTrimMat = new THREE.MeshStandardMaterial({
    color: p.fridgeTrim,
    roughness: 0.32,
    metalness: 0.52,
  });

  const applianceMistMat = new THREE.MeshStandardMaterial({
    color: p.applianceMist,
    roughness: 0.22,
    metalness: 0.26,
  });

  const applianceGunmetalMat = new THREE.MeshStandardMaterial({
    color: p.applianceGunmetal,
    roughness: 0.28,
    metalness: 0.66,
  });

  const deviceMat = new THREE.MeshStandardMaterial({
    color: p.device,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.24,
    metalness: 0.16,
  });

  const deviceAccentMat = new THREE.MeshStandardMaterial({
    color: p.deviceAccent,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.14,
    metalness: 0.32,
  });

  const mepMat = new THREE.MeshStandardMaterial({
    color: p.mep,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.28,
    metalness: 0.36,
  });

  // 落地窗主角材质：MeshPhysicalMaterial + clearcoat 0.9 细腻窗面清透高光
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: p.windowGlass,
    roughness: 0.08,
    metalness: 0.08,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });

  const floorDrySet = createLargeSlabStonePbrTextures();
  const floorWoodSet = createLinearMaquettePlankPbrTextures();
  const floorWetSet = createWetStoneTilePbrTextures();
  const floorGarageSet = createGarageEpoxyPbrTextures();
  const floorDeckSet = createOutdoorDeckPbrTextures();
  const floorPorchSet = createOutdoorPorchStonePbrTextures();

  // 三区实心精装地板：在任何主题与透视墙混合值下恒保持 transparent=false / opacity=1 / depthWrite=true
  const floorMat = new THREE.MeshStandardMaterial({
    color: p.floor,
    ...(floorDrySet
      ? {
          map: floorDrySet.map,
          roughnessMap: floorDrySet.roughnessMap,
          bumpMap: floorDrySet.bumpMap,
          bumpScale: 0.008,
        }
      : {}),
    roughness: 0.48,
    metalness: 0.03,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const floorWoodMat = new THREE.MeshStandardMaterial({
    color: p.floorWood,
    ...(floorWoodSet
      ? {
          map: floorWoodSet.map,
          roughnessMap: floorWoodSet.roughnessMap,
          bumpMap: floorWoodSet.bumpMap,
          bumpScale: 0.012,
        }
      : {}),
    roughness: 0.56,
    metalness: 0.02,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const floorWetMat = new THREE.MeshStandardMaterial({
    color: p.floorWet,
    ...(floorWetSet
      ? {
          map: floorWetSet.map,
          roughnessMap: floorWetSet.roughnessMap,
          bumpMap: floorWetSet.bumpMap,
          bumpScale: 0.014,
        }
      : {}),
    roughness: 0.66,
    metalness: 0.03,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const floorGarageMat = new THREE.MeshStandardMaterial({
    color: p.floorGarage,
    ...(floorGarageSet
      ? {
          map: floorGarageSet.map,
          roughnessMap: floorGarageSet.roughnessMap,
          bumpMap: floorGarageSet.bumpMap,
          bumpScale: 0.01,
        }
      : {}),
    roughness: 0.52,
    metalness: 0.04,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const floorDeckMat = new THREE.MeshStandardMaterial({
    color: p.floorDeck,
    ...(floorDeckSet
      ? {
          map: floorDeckSet.map,
          roughnessMap: floorDeckSet.roughnessMap,
          bumpMap: floorDeckSet.bumpMap,
          bumpScale: 0.016,
        }
      : {}),
    roughness: 0.64,
    metalness: 0.02,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const floorPorchMat = new THREE.MeshStandardMaterial({
    color: p.floorPorch,
    ...(floorPorchSet
      ? {
          map: floorPorchSet.map,
          roughnessMap: floorPorchSet.roughnessMap,
          bumpMap: floorPorchSet.bumpMap,
          bumpScale: 0.018,
        }
      : {}),
    roughness: 0.78,
    metalness: 0.03,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const map: Record<WhiteMaterialRole, THREE.Material> = {
    wall: wallMat,
    wallCutCap: wallMat,
    floor: floorMat,
    floorWood: floorWoodMat,
    floorWet: floorWetMat,
    floorGarage: floorGarageMat,
    floorDeck: floorDeckMat,
    floorPorch: floorPorchMat,
    plinth: makeStd(p.plinth, 0.86, 0.03),
    baseboard: makeStd(p.baseboard, 0.82, 0.03),
    windowFrame: windowFrameMat,
    windowFrameUtility: windowFrameUtilityMat,
    doorEntry: doorEntryMat,
    doorInterior: doorInteriorMat,
    lightingMetal: lightingMetalMat,
    lightingDiffuser: lightingDiffuserMat,
    sanitaryCeramic: sanitaryCeramicMat,
    sanitaryMetal: sanitaryMetalMat,
    fridgeBody: fridgeBodyMat,
    fridgeTrim: fridgeTrimMat,
    applianceMist: applianceMistMat,
    applianceGunmetal: applianceGunmetalMat,
    bedFrame: bedFrameMat,
    bedLinens: bedLinensMat,
    bedThrowMaster: bedThrowMasterMat,
    bedThrowGuest: bedThrowGuestMat,
    sofaFabric: sofaFabricMat,
    sofaPillow: sofaPillowMat,
    rugFabric: rugFabricMat,
    stoneCounter: stoneCounterMat,
    woodWalnut: woodWalnutMat,
    cabinet: cabinetMat,
    cabinetKitchen: cabinetKitchenMat,
    cabinetWardrobe: cabinetWardrobeMat,
    cabinetWood: cabinetWoodMat,
    cabinetAccent: cabinetAccentMat,
    furniture: furnitureMat,
    furnitureSoft: furnitureSoftMat,
    furnitureAccent: makeStd(p.furnitureAccent, 0.88, 0.01),
    woodLight: makeStd(p.woodLight, 0.68, 0.01),
    device: deviceMat,
    deviceAccent: deviceAccentMat,
    glass: glassMat,
    metal: makeStd(p.metal, 0.28, 0.42),
    mep: mepMat,
    mepHighlight: new THREE.MeshStandardMaterial({
      color: MEP_HIGHLIGHT_COLOR,
      emissive: MEP_HIGHLIGHT_EMISSIVE,
      emissiveIntensity: 0.65,
      roughness: 0.32,
      metalness: 0.22,
    }),
    plant: makeStd(p.plant, 0.82, 0.0),
  };

  const edgeLine = new THREE.LineBasicMaterial({
    color: p.edge,
    transparent: true,
    opacity: p.edgeOpacity,
  });

  const edgeLineSubtle = new THREE.LineBasicMaterial({
    color: p.edge,
    transparent: true,
    opacity: p.edgeOpacity * 0.42,
  });

  const mepEdgeLine = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.82,
  });

  const clearanceLine = new THREE.LineBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.65,
  });

  const selectionMaterial = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.25,
    roughness: 0.5,
    metalness: 0.05,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });

  const applyMepState = () => {
    const palette = PALETTES[currentTheme];
    if (mepHighlighted) {
      mepMat.color.setHex(MEP_HIGHLIGHT_COLOR);
      mepMat.emissive.setHex(MEP_HIGHLIGHT_EMISSIVE);
      mepMat.emissiveIntensity = 0.72;
      lightingDiffuserMat.color.setHex(MEP_HIGHLIGHT_COLOR);
      lightingDiffuserMat.emissive.setHex(MEP_HIGHLIGHT_EMISSIVE);
      lightingDiffuserMat.emissiveIntensity = 0.62;
    } else {
      mepMat.color.setHex(palette.mep);
      mepMat.emissive.setHex(0x000000);
      mepMat.emissiveIntensity = 0;
      lightingDiffuserMat.color.setHex(palette.lightingDiffuser);
      lightingDiffuserMat.emissive.setHex(0x000000);
      lightingDiffuserMat.emissiveIntensity = 0;
    }
    deviceMat.color.setHex(palette.device);
    deviceMat.emissive.setHex(0x000000);
    deviceMat.emissiveIntensity = 0;
    deviceAccentMat.color.setHex(palette.deviceAccent);
    deviceAccentMat.emissive.setHex(0x000000);
    deviceAccentMat.emissiveIntensity = 0;
    mepMat.needsUpdate = true;
    lightingDiffuserMat.needsUpdate = true;
    deviceMat.needsUpdate = true;
    deviceAccentMat.needsUpdate = true;
  };

  const tmpWallSolidColor = new THREE.Color();
  const tmpWallGlassColor = new THREE.Color();

  const applyTranslucentState = () => {
    const palette = PALETTES[currentTheme];
    const isNight = currentTheme === 'night';
    const t = Math.max(0, Math.min(1, translucentFactor));
    const isTrans = t > 0.005;

    const setFurnitureTranslucency = (role: WhiteMaterialRole, targetOpacity: number) => {
      const m = map[role] as THREE.MeshStandardMaterial;
      const prevTrans = m.transparent;
      m.transparent = isTrans;
      m.opacity = THREE.MathUtils.lerp(1, targetOpacity, t);
      m.depthWrite = true;
      if (prevTrans !== m.transparent) m.needsUpdate = true;
    };

    const setCabinetStyle = (
      mat: THREE.MeshStandardMaterial,
      colorHex: number,
      transOp: number
    ) => {
      mat.color.setHex(colorHex);
      const prevTrans = mat.transparent;
      mat.transparent = isTrans;
      mat.opacity = THREE.MathUtils.lerp(1, transOp, t);
      mat.roughness = THREE.MathUtils.lerp(0.48, 0.22, t);
      mat.depthWrite = !isTrans || t < 0.35;
      if (prevTrans !== mat.transparent) mat.needsUpdate = true;
    };

    const prevWallTrans = wallMat.transparent;
    tmpWallSolidColor.setHex(palette.wallSolid);
    tmpWallGlassColor.setHex(palette.wallGlass);
    wallMat.color.copy(tmpWallSolidColor).lerp(tmpWallGlassColor, t);
    wallMat.transparent = isTrans;
    wallMat.opacity = THREE.MathUtils.lerp(1, isNight ? 0.4 : 0.46, t);
    wallMat.roughness = THREE.MathUtils.lerp(0.82, isNight ? 0.22 : 0.2, t);
    wallMat.sheenColor.setHex(palette.wallSheen);
    wallMat.clearcoat = THREE.MathUtils.lerp(0.08, isNight ? 0.22 : 0.72, t);
    wallMat.clearcoatRoughness = THREE.MathUtils.lerp(0.45, isNight ? 0.18 : 0.14, t);
    wallMat.sheen = THREE.MathUtils.lerp(0, isNight ? 0.1 : 0.5, t);
    wallMat.depthWrite = !isTrans || t < 0.25;
    wallMat.side = THREE.FrontSide;
    wallMat.shadowSide = THREE.DoubleSide;
    // 实墙模式强化墙脚 0–220mm 微 AO 压暗（0.36），透视玻璃墙模式柔和收敛（0.14）
    wallFootAoUniforms.uWallFootAoStrength.value = THREE.MathUtils.lerp(0.36, 0.14, t);
    if (prevWallTrans !== wallMat.transparent) wallMat.needsUpdate = true;

    setCabinetStyle(cabinetMat, palette.cabinet, isNight ? 0.23 : 0.27);
    setCabinetStyle(cabinetKitchenMat, palette.cabinetKitchen, isNight ? 0.24 : 0.28);
    setCabinetStyle(cabinetWardrobeMat, palette.cabinetWardrobe, isNight ? 0.22 : 0.26);
    setCabinetStyle(cabinetWoodMat, palette.cabinetWood, isNight ? 0.26 : 0.3);

    const prevAccentTrans = cabinetAccentMat.transparent;
    cabinetAccentMat.color.setHex(palette.cabinetAccent);
    cabinetAccentMat.transparent = isTrans;
    cabinetAccentMat.opacity = THREE.MathUtils.lerp(1, isNight ? 0.3 : 0.34, t);
    cabinetAccentMat.depthWrite = !isTrans || t < 0.35;
    if (prevAccentTrans !== cabinetAccentMat.transparent) cabinetAccentMat.needsUpdate = true;

    setFurnitureTranslucency('furniture', 0.88);
    setFurnitureTranslucency('furnitureSoft', 0.91);
    setFurnitureTranslucency('furnitureAccent', 0.92);
    setFurnitureTranslucency('woodLight', 0.89);
    setFurnitureTranslucency('woodWalnut', 0.9);
    setFurnitureTranslucency('plant', 0.9);
    setFurnitureTranslucency('bedFrame', 0.9);
    setFurnitureTranslucency('bedLinens', 0.92);
    setFurnitureTranslucency('bedThrowMaster', 0.93);
    setFurnitureTranslucency('bedThrowGuest', 0.93);
    setFurnitureTranslucency('sofaFabric', 0.91);
    setFurnitureTranslucency('sofaPillow', 0.92);
    setFurnitureTranslucency('rugFabric', 0.94);
    setFurnitureTranslucency('stoneCounter', 0.92);

    // 硬性不透明不变量：六区精装地板与全屋实心门体在任意透视墙混合值下恒为 100% 实心
    for (const solidMat of [
      floorMat,
      floorWoodMat,
      floorWetMat,
      floorGarageMat,
      floorDeckMat,
      floorPorchMat,
      doorEntryMat,
      doorInteriorMat,
    ]) {
      solidMat.transparent = false;
      solidMat.opacity = 1;
      solidMat.depthWrite = true;
    }
  };

  applyTranslucentState();
  applyMepState();

  return {
    get(role) {
      return map[role];
    },
    edgeLine,
    edgeLineSubtle,
    mepEdgeLine,
    clearanceLine,
    selectionMaterial,
    setTheme(theme) {
      currentTheme = theme;
      const next = PALETTES[theme];
      (map.floor as THREE.MeshStandardMaterial).color.setHex(next.floor);
      (map.floorWood as THREE.MeshStandardMaterial).color.setHex(next.floorWood);
      (map.floorWet as THREE.MeshStandardMaterial).color.setHex(next.floorWet);
      (map.floorGarage as THREE.MeshStandardMaterial).color.setHex(next.floorGarage);
      (map.floorDeck as THREE.MeshStandardMaterial).color.setHex(next.floorDeck);
      (map.floorPorch as THREE.MeshStandardMaterial).color.setHex(next.floorPorch);
      (map.plinth as THREE.MeshStandardMaterial).color.setHex(next.plinth);
      (map.baseboard as THREE.MeshStandardMaterial).color.setHex(next.baseboard);
      windowFrameMat.color.setHex(next.windowFrame);
      windowFrameUtilityMat.color.setHex(next.windowFrameUtility);
      doorEntryMat.color.setHex(next.doorEntry);
      doorInteriorMat.color.setHex(next.doorInterior);
      lightingMetalMat.color.setHex(next.lightingMetal);
      sanitaryCeramicMat.color.setHex(next.sanitaryCeramic);
      sanitaryMetalMat.color.setHex(next.sanitaryMetal);
      fridgeBodyMat.color.setHex(next.fridgeBody);
      fridgeTrimMat.color.setHex(next.fridgeTrim);
      applianceMistMat.color.setHex(next.applianceMist);
      applianceGunmetalMat.color.setHex(next.applianceGunmetal);
      bedFrameMat.color.setHex(next.bedFrame);
      bedLinensMat.color.setHex(next.bedLinens);
      bedThrowMasterMat.color.setHex(next.bedThrowMaster);
      bedThrowGuestMat.color.setHex(next.bedThrowGuest);
      sofaFabricMat.color.setHex(next.sofaFabric);
      sofaPillowMat.color.setHex(next.sofaPillow);
      rugFabricMat.color.setHex(next.rugFabric);
      stoneCounterMat.color.setHex(next.stoneCounter);
      woodWalnutMat.color.setHex(next.woodWalnut);
      (map.furniture as THREE.MeshStandardMaterial).color.setHex(next.furniture);
      (map.furnitureSoft as THREE.MeshStandardMaterial).color.setHex(next.furnitureSoft);
      (map.furnitureAccent as THREE.MeshStandardMaterial).color.setHex(next.furnitureAccent);
      (map.woodLight as THREE.MeshStandardMaterial).color.setHex(next.woodLight);
      (map.metal as THREE.MeshStandardMaterial).color.setHex(next.metal);
      (map.plant as THREE.MeshStandardMaterial).color.setHex(next.plant);
      glassMat.color.setHex(next.windowGlass);
      glassMat.needsUpdate = true;
      edgeLine.color.setHex(next.edge);
      edgeLine.opacity = next.edgeOpacity;
      edgeLineSubtle.color.setHex(next.edge);
      edgeLineSubtle.opacity = next.edgeOpacity * 0.42;
      applyTranslucentState();
      applyMepState();
    },
    setMepHighlight(enabled) {
      mepHighlighted = enabled;
      applyMepState();
    },
    setTranslucentMode(enabled) {
      translucentFactor = enabled ? 1 : 0;
      applyTranslucentState();
    },
    setTranslucentBlend(factor) {
      const clamped = Math.max(0, Math.min(1, factor));
      if (Math.abs(clamped - translucentFactor) < 0.002) return;
      translucentFactor = clamped;
      applyTranslucentState();
    },
    dispose() {
      const unique = new Set<THREE.Material>(Object.values(map));
      unique.forEach((m) => m.dispose());
      disposeFloorPbrSet(floorDrySet);
      disposeFloorPbrSet(floorWoodSet);
      disposeFloorPbrSet(floorWetSet);
      disposeFloorPbrSet(floorGarageSet);
      disposeFloorPbrSet(floorDeckSet);
      disposeFloorPbrSet(floorPorchSet);
      rugTex?.dispose();
      stoneTex?.dispose();
      edgeLine.dispose();
      edgeLineSubtle.dispose();
      mepEdgeLine.dispose();
      clearanceLine.dispose();
      selectionMaterial.dispose();
    },
  };
}

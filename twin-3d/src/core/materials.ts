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

/**
 * 程序化生成公区「900×1800mm 温润暖灰大板柔光岩板」PBR 三通道贴图（Albedo + Roughness + Bump）：
 * - 1024×1024 对应 3.6m×3.6m 真实建筑模数（2 列 × 4 行，半砖错缝 8 块独立 1800×900mm 大板）
 * - 柔和意大利洞石/微水泥天然云纹 + 细腻矿物微粒 + 克制发丝级砖缝
 * - roughnessMap 在 0.79–1.00 间微波动（乘以 material.roughness=0.48 呈现 0.38–0.48 丝绒柔光反射），
 *   稳稳映出 2700K–3500K 暖光与家具实影；Node/Vitest 无 document 时安全返回 null。
 */
function createLargeSlabStonePbrTextures(): FloorPbrTextureSet | null {
  const size = 1024;
  const albedoPair = makeCanvasPair(size);
  const roughPair = makeCanvasPair(size);
  const bumpPair = makeCanvasPair(size);
  if (!albedoPair || !roughPair || !bumpPair) return null;

  const { canvas: aCanvas, ctx: aCtx } = albedoPair;
  const { canvas: rCanvas, ctx: rCtx } = roughPair;
  const { canvas: bCanvas, ctx: bCtx } = bumpPair;

  aCtx.fillStyle = '#eeece8';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(228, 228, 228)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(212, 212, 212)';
  bCtx.fillRect(0, 0, size, size);

  const cols = 2;
  const rows = 4;
  const slabW = size / cols; // 512px -> 1800mm
  const slabH = size / rows; // 256px -> 900mm

  const paintSlab = (
    x: number,
    y: number,
    w: number,
    h: number,
    slabSeed: number
  ) => {
    const rand = createSeededRand(slabSeed);
    const toneDelta = Math.round((rand() - 0.5) * 18);
    const base = 236 + toneDelta;
    const roughBase = 222 + Math.round((rand() - 0.5) * 20); // 212..232 (~0.831..0.910)
    const bumpBase = 212 + Math.round((rand() - 0.5) * 12);

    // Albedo 基底 + 柔和暖灰渐变
    aCtx.save();
    aCtx.beginPath();
    aCtx.rect(x, y, w, h);
    aCtx.clip();

    const grad = aCtx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, `rgb(${base + 3}, ${base + 1}, ${base - 2})`);
    grad.addColorStop(0.5, `rgb(${base}, ${base - 1}, ${base - 4})`);
    grad.addColorStop(1, `rgb(${base - 3}, ${base - 4}, ${base - 6})`);
    aCtx.fillStyle = grad;
    aCtx.fillRect(x, y, w, h);

    // Roughness 基底
    rCtx.save();
    rCtx.beginPath();
    rCtx.rect(x, y, w, h);
    rCtx.clip();
    rCtx.fillStyle = `rgb(${roughBase}, ${roughBase}, ${roughBase})`;
    rCtx.fillRect(x, y, w, h);

    // Bump 基底
    bCtx.save();
    bCtx.beginPath();
    bCtx.rect(x, y, w, h);
    bCtx.clip();
    bCtx.fillStyle = `rgb(${bumpBase}, ${bumpBase}, ${bumpBase})`;
    bCtx.fillRect(x, y, w, h);

    // 天然洞石 / 微水泥大尺度柔和云纹
    for (let c = 0; c < 11; c++) {
      const cx = x + rand() * w;
      const cy = y + rand() * h;
      const rad = 55 + rand() * 115;
      const bright = rand() > 0.45;
      const aGrad = aCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      aGrad.addColorStop(
        0,
        bright ? 'rgba(255, 253, 248, 0.115)' : 'rgba(128, 121, 111, 0.105)'
      );
      aGrad.addColorStop(1, 'rgba(236, 233, 228, 0)');
      aCtx.fillStyle = aGrad;
      aCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

      // 柔光微波动（云纹平滑处略润，哑光云斑略粗）
      const rVal = bright ? 204 : 244;
      const rGrad = rCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      rGrad.addColorStop(0, `rgba(${rVal}, ${rVal}, ${rVal}, 0.34)`);
      rGrad.addColorStop(1, `rgba(${roughBase}, ${roughBase}, ${roughBase}, 0)`);
      rCtx.fillStyle = rGrad;
      rCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);

      const bVal = bright ? 224 : 198;
      const bGrad = bCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      bGrad.addColorStop(0, `rgba(${bVal}, ${bVal}, ${bVal}, 0.22)`);
      bGrad.addColorStop(1, `rgba(${bumpBase}, ${bumpBase}, ${bumpBase}, 0)`);
      bCtx.fillStyle = bGrad;
      bCtx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }

    // 柔和斜向意大利洞石羽状石脉
    for (let v = 0; v < 6; v++) {
      const startX = x - 20 + rand() * (w * 0.4);
      const startY = y + rand() * h;
      const veinAlpha = 0.065 + rand() * 0.075;
      const lw = 1.4 + rand() * 2.6;

      aCtx.strokeStyle =
        rand() > 0.35
          ? `rgba(148, 140, 130, ${veinAlpha})`
          : `rgba(255, 252, 246, ${veinAlpha * 0.9})`;
      aCtx.lineWidth = lw;
      aCtx.beginPath();
      let vx = startX;
      let vy = startY;
      aCtx.moveTo(vx, vy);
      for (let s = 0; s < 5; s++) {
        const cx1 = vx + w * (0.08 + rand() * 0.12);
        const cy1 = vy + (rand() - 0.5) * 44;
        vx += w * (0.16 + rand() * 0.14);
        vy += (rand() - 0.45) * 42;
        aCtx.quadraticCurveTo(cx1, cy1, vx, vy);
      }
      aCtx.stroke();
    }

    // 极微弱矿物颗粒（避免死平塑料感）
    for (let i = 0; i < 420; i++) {
      const px = x + rand() * w;
      const py = y + rand() * h;
      const pr = 0.9 + rand() * 1.8;
      const bright = rand() > 0.5;
      aCtx.fillStyle = bright
        ? 'rgba(255, 254, 250, 0.042)'
        : 'rgba(112, 106, 98, 0.044)';
      aCtx.fillRect(px, py, pr, pr);
      if (i % 3 === 0) {
        bCtx.fillStyle = bright ? 'rgba(232,232,232,0.16)' : 'rgba(182,182,182,0.16)';
        bCtx.fillRect(px, py, pr, pr);
      }
    }

    aCtx.restore();
    rCtx.restore();
    bCtx.restore();
  };

  for (let row = 0; row < rows; row++) {
    const y = row * slabH;
    const isStaggered = row % 2 === 1;
    if (!isStaggered) {
      for (let col = 0; col < cols; col++) {
        paintSlab(col * slabW, y, slabW, slabH, 1337 + row * 97 + col * 31);
      }
    } else {
      // 半砖错缝：跨 x=0/1024 边界无缝绘制（左右两半使用同一 slabSeed 保证 100% 像素连续）
      const wrapSeed = 1337 + row * 97 + 19;
      paintSlab(-slabW / 2, y, slabW, slabH, wrapSeed);
      paintSlab(size - slabW / 2, y, slabW, slabH, wrapSeed);
      paintSlab(slabW / 2, y, slabW, slabH, 1337 + row * 97 + 53);
    }
  }

  // 精致发丝级 900×1800mm 大板砖缝（低对比度柔和微水泥填缝 + 细腻凹槽高度与哑光粗糙度）
  const strokeGrout = (
    ctx: CanvasRenderingContext2D,
    color: string,
    width: number
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (let row = 0; row <= rows; row++) {
      const y = row * slabH;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    for (let row = 0; row < rows; row++) {
      const y0 = row * slabH;
      const y1 = y0 + slabH;
      const xs = row % 2 === 0 ? [0, slabW, size] : [slabW / 2, slabW * 1.5];
      for (const gx of xs) {
        ctx.beginPath();
        ctx.moveTo(gx, y0);
        ctx.lineTo(gx, y1);
        ctx.stroke();
      }
    }
  };

  strokeGrout(aCtx, 'rgba(118, 114, 108, 0.28)', 1.8);
  strokeGrout(rCtx, 'rgb(252, 252, 252)', 2.8);
  strokeGrout(bCtx, 'rgb(112, 112, 112)', 2.2);

  return {
    map: configureFloorCanvasTexture(aCanvas, 3.6, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 3.6, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 3.6, THREE.NoColorSpace),
  };
}

/**
 * 程序化生成卧室与多功能房「柔雾中浅暖石灰直条建筑压纹（Architectural Linear Embossed Plank）」PBR 三通道贴图：
 * - 彻底取代旧版土黄 45° 人字木纹，与公区暖石灰大板同属一套暖石灰单色建筑雕塑体系；
 * - 1024×1024 覆盖 1.8m×1.8m（8 列 225mm 宽通长建筑直条板，极低对比 ±4% 柔雾明度微差 + 发丝直条压纹拼缝）；
 * - roughnessMap 配合 material.roughness=0.56，柔雾哑光顺纹微润，Node/Vitest 下安全返回 null。
 */
function createLinearMaquettePlankPbrTextures(): FloorPbrTextureSet | null {
  const size = 1024;
  const albedoPair = makeCanvasPair(size);
  const roughPair = makeCanvasPair(size);
  const bumpPair = makeCanvasPair(size);
  if (!albedoPair || !roughPair || !bumpPair) return null;

  const { canvas: aCanvas, ctx: aCtx } = albedoPair;
  const { canvas: rCanvas, ctx: rCtx } = roughPair;
  const { canvas: bCanvas, ctx: bCtx } = bumpPair;

  aCtx.fillStyle = '#e7e4de';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(228, 228, 228)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(212, 212, 212)';
  bCtx.fillRect(0, 0, size, size);

  const cols = 8; // 225mm 宽建筑长条板
  const colW = size / cols; // 128px

  for (let col = 0; col < cols; col++) {
    const rand = createSeededRand(5821 + col * 389);
    const x = col * colW;
    const toneShift = Math.round((rand() - 0.5) * 14);
    const rTone = Math.min(246, Math.max(214, 232 + toneShift));
    const gTone = Math.min(244, Math.max(211, 229 + toneShift));
    const bTone = Math.min(240, Math.max(206, 224 + Math.round(toneShift * 0.95)));
    const roughBase = 218 + Math.round((rand() - 0.5) * 16);
    const bumpBase = 210 + Math.round((rand() - 0.5) * 10);

    aCtx.save();
    aCtx.beginPath();
    aCtx.rect(x, 0, colW, size);
    aCtx.clip();

    const grad = aCtx.createLinearGradient(x, 0, x + colW, 0);
    grad.addColorStop(0, `rgb(${rTone - 3}, ${gTone - 3}, ${bTone - 3})`);
    grad.addColorStop(0.5, `rgb(${rTone + 2}, ${gTone + 2}, ${bTone + 2})`);
    grad.addColorStop(1, `rgb(${rTone - 2}, ${gTone - 2}, ${bTone - 2})`);
    aCtx.fillStyle = grad;
    aCtx.fillRect(x, 0, colW, size);

    rCtx.save();
    rCtx.beginPath();
    rCtx.rect(x, 0, colW, size);
    rCtx.clip();
    rCtx.fillStyle = `rgb(${roughBase}, ${roughBase}, ${roughBase})`;
    rCtx.fillRect(x, 0, colW, size);

    bCtx.save();
    bCtx.beginPath();
    bCtx.rect(x, 0, colW, size);
    bCtx.clip();
    bCtx.fillStyle = `rgb(${bumpBase}, ${bumpBase}, ${bumpBase})`;
    bCtx.fillRect(x, 0, colW, size);

    // 极细低对比纵向建筑压纹丝线（无黄色/橙色杂色，保留柔和建筑肌理方向感）
    for (let g = 0; g < 14; g++) {
      const gx = x + 6 + rand() * (colW - 12);
      const bright = rand() > 0.45;
      const alpha = 0.028 + rand() * 0.032;
      aCtx.strokeStyle = bright
        ? `rgba(255, 254, 250, ${alpha})`
        : `rgba(124, 120, 114, ${alpha})`;
      aCtx.lineWidth = 0.8 + rand() * 1.2;
      aCtx.beginPath();
      aCtx.moveTo(gx, 0);
      aCtx.lineTo(gx, size);
      aCtx.stroke();

      bCtx.strokeStyle = bright ? 'rgba(226, 226, 226, 0.2)' : 'rgba(188, 188, 188, 0.22)';
      bCtx.lineWidth = 1.0;
      bCtx.beginPath();
      bCtx.moveTo(gx, 0);
      bCtx.lineTo(gx, size);
      bCtx.stroke();
    }

    // 柔和矿物雾面微粒
    for (let i = 0; i < 180; i++) {
      const px = x + rand() * colW;
      const py = rand() * size;
      aCtx.fillStyle =
        rand() > 0.5 ? 'rgba(255, 254, 250, 0.03)' : 'rgba(116, 112, 106, 0.032)';
      aCtx.fillRect(px, py, 1.4, 1.4);
    }

    // 错缝横向端接发丝线（每 1.8m 一道，低对比克制）
    const endJointY = ((col * 241 + 128) % (size - 160)) + 80;
    aCtx.fillStyle = 'rgba(118, 114, 108, 0.24)';
    aCtx.fillRect(x, endJointY, colW, 1.6);
    bCtx.fillStyle = 'rgb(138, 138, 138)';
    bCtx.fillRect(x, endJointY, colW, 2.0);

    aCtx.restore();
    rCtx.restore();
    bCtx.restore();

    // 纵向建筑发丝微凹缝
    aCtx.fillStyle = 'rgba(112, 108, 102, 0.30)';
    aCtx.fillRect(x, 0, 1.8, size);
    rCtx.fillStyle = 'rgb(252, 252, 252)';
    rCtx.fillRect(x, 0, 2.4, size);
    bCtx.fillStyle = 'rgb(104, 104, 104)';
    bCtx.fillRect(x, 0, 2.2, size);
  }

  return {
    map: configureFloorCanvasTexture(aCanvas, 1.8, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 1.8, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 1.8, THREE.NoColorSpace),
  };
}

/**
 * 程序化生成厨卫「400×400mm 深雾灰防滑哑光石砖」PBR 三通道贴图：
 * - 512×512 覆盖 1.6m×1.6m（4×4 = 16 块精准 400mm×400mm 方砖）
 * - 轻微天然页岩脉络 + 防滑细砂肌理 + 清晰规整砖缝，与公区 900×1800 大板和卧室鱼骨拼形成三级清晰区分
 */
function createWetStoneTilePbrTextures(): FloorPbrTextureSet | null {
  const size = 512;
  const albedoPair = makeCanvasPair(size);
  const roughPair = makeCanvasPair(size);
  const bumpPair = makeCanvasPair(size);
  if (!albedoPair || !roughPair || !bumpPair) return null;

  const { canvas: aCanvas, ctx: aCtx } = albedoPair;
  const { canvas: rCanvas, ctx: rCtx } = roughPair;
  const { canvas: bCanvas, ctx: bCtx } = bumpPair;

  aCtx.fillStyle = '#e8eaed';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(236, 236, 236)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(210, 210, 210)';
  bCtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const cell = size / tiles; // 128px -> 400mm

  for (let gy = 0; gy < tiles; gy++) {
    for (let gx = 0; gx < tiles; gx++) {
      const rand = createSeededRand(4242 + gy * 131 + gx * 43);
      const x = gx * cell;
      const y = gy * cell;
      const v = 232 + Math.round((rand() - 0.5) * 18);
      const rVal = 228 + Math.round((rand() - 0.5) * 18);
      const bVal = 208 + Math.round((rand() - 0.5) * 12);

      aCtx.save();
      aCtx.beginPath();
      aCtx.rect(x, y, cell, cell);
      aCtx.clip();
      aCtx.fillStyle = `rgb(${v - 1}, ${v}, ${v + 2})`;
      aCtx.fillRect(x, y, cell, cell);

      rCtx.save();
      rCtx.beginPath();
      rCtx.rect(x, y, cell, cell);
      rCtx.clip();
      rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
      rCtx.fillRect(x, y, cell, cell);

      bCtx.save();
      bCtx.beginPath();
      bCtx.rect(x, y, cell, cell);
      bCtx.clip();
      bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
      bCtx.fillRect(x, y, cell, cell);

      // 轻微天然岩板脉络
      for (let m = 0; m < 3; m++) {
        aCtx.strokeStyle =
          rand() > 0.4
            ? `rgba(118, 124, 134, ${0.06 + rand() * 0.06})`
            : `rgba(255, 255, 255, ${0.04 + rand() * 0.04})`;
        aCtx.lineWidth = 0.9 + rand() * 1.4;
        aCtx.beginPath();
        const sx = x + rand() * cell;
        const sy = y + rand() * cell;
        aCtx.moveTo(sx, sy);
        aCtx.quadraticCurveTo(
          x + rand() * cell,
          y + rand() * cell,
          x + rand() * cell,
          y + rand() * cell
        );
        aCtx.stroke();
      }

      // 防滑哑光细砂微粒
      for (let i = 0; i < 165; i++) {
        const px = x + rand() * cell;
        const py = y + rand() * cell;
        const pr = 0.8 + rand() * 1.4;
        const bright = rand() > 0.5;
        aCtx.fillStyle = bright
          ? 'rgba(255, 255, 255, 0.042)'
          : 'rgba(68, 74, 82, 0.055)';
        aCtx.fillRect(px, py, pr, pr);

        rCtx.fillStyle = bright
          ? 'rgba(222, 222, 222, 0.25)'
          : 'rgba(248, 248, 248, 0.28)';
        rCtx.fillRect(px, py, pr, pr);

        bCtx.fillStyle = bright
          ? 'rgba(232, 232, 232, 0.24)'
          : 'rgba(176, 176, 176, 0.26)';
        bCtx.fillRect(px, py, pr, pr);
      }

      aCtx.restore();
      rCtx.restore();
      bCtx.restore();
    }
  }

  // 清晰规整的 400×400mm 哑光石砖砖缝
  const strokeWetGrid = (
    ctx: CanvasRenderingContext2D,
    color: string,
    width: number
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (let i = 0; i <= tiles; i++) {
      const pos = i * cell;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(size, pos);
      ctx.stroke();
    }
  };

  strokeWetGrid(aCtx, 'rgba(92, 95, 100, 0.32)', 1.8);
  strokeWetGrid(rCtx, 'rgb(252, 252, 252)', 2.8);
  strokeWetGrid(bCtx, 'rgb(108, 108, 108)', 2.2);

  return {
    map: configureFloorCanvasTexture(aCanvas, 1.6, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 1.6, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 1.6, THREE.NoColorSpace),
  };
}

/**
 * 程序化生成车库「深暖灰防滑密封环氧 / 微水泥地坪」PBR 三通道贴图：
 * - 512×512 覆盖 3.2m×3.2m（标准车位宽度模数），带细石英砂防滑颗粒、工业伸缩缝与车位引导线细节
 * - 严格使用零外链 Canvas2D 程序化绘制
 */
function createGarageEpoxyPbrTextures(): FloorPbrTextureSet | null {
  const size = 512;
  const albedoPair = makeCanvasPair(size);
  const roughPair = makeCanvasPair(size);
  const bumpPair = makeCanvasPair(size);
  if (!albedoPair || !roughPair || !bumpPair) return null;

  const { canvas: aCanvas, ctx: aCtx } = albedoPair;
  const { canvas: rCanvas, ctx: rCtx } = roughPair;
  const { canvas: bCanvas, ctx: bCtx } = bumpPair;

  aCtx.fillStyle = '#dde0e5';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(168, 168, 168)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(206, 206, 206)';
  bCtx.fillRect(0, 0, size, size);

  const rand = createSeededRand(9137);

  // 1) 微水泥自流平柔和云状色差斑块
  for (let i = 0; i < 24; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rad = 42 + rand() * 96;
    const grad = aCtx.createRadialGradient(cx, cy, 4, cx, cy, rad);
    const tone = rand() > 0.5 ? 'rgba(255, 255, 255, 0.06)' : 'rgba(72, 78, 88, 0.065)';
    grad.addColorStop(0, tone);
    grad.addColorStop(1, 'rgba(180, 184, 192, 0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(0, 0, size, size);
  }

  // 2) 防滑石英彩砂细颗粒（赋予真实环氧地坪抓地质感）
  for (let i = 0; i < 1200; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const pr = 0.8 + rand() * 1.5;
    const roll = rand();
    aCtx.fillStyle =
      roll > 0.65
        ? 'rgba(248, 250, 252, 0.14)'
        : roll > 0.3
          ? 'rgba(84, 90, 98, 0.13)'
          : 'rgba(138, 130, 118, 0.10)';
    aCtx.fillRect(px, py, pr, pr);

    rCtx.fillStyle = roll > 0.5 ? 'rgba(148, 148, 148, 0.35)' : 'rgba(218, 218, 218, 0.35)';
    rCtx.fillRect(px, py, pr, pr);

    bCtx.fillStyle = roll > 0.5 ? 'rgba(228, 228, 228, 0.32)' : 'rgba(172, 172, 172, 0.30)';
    bCtx.fillRect(px, py, pr, pr);
  }

  // 3) 精密分格伸缩缝（1.6m × 1.6m 工业切割缝）
  const gridStep = size / 2;
  const strokeJoints = (ctx: CanvasRenderingContext2D, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (let i = 0; i <= 2; i++) {
      const pos = i * gridStep;
      ctx.beginPath();
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, pos);
      ctx.lineTo(size, pos);
      ctx.stroke();
    }
  };
  strokeJoints(aCtx, 'rgba(62, 68, 76, 0.42)', 2.0);
  strokeJoints(rCtx, 'rgb(246, 246, 246)', 2.8);
  strokeJoints(bCtx, 'rgb(96, 96, 96)', 2.4);

  // 4) 车库双车位边界淡暖灰标线纹理暗示（沿车位纵轴方向）
  aCtx.fillStyle = 'rgba(232, 236, 242, 0.28)';
  aCtx.fillRect(8, 0, 5, size);
  aCtx.fillRect(size - 13, 0, 5, size);
  rCtx.fillStyle = 'rgb(138, 138, 138)';
  rCtx.fillRect(8, 0, 5, size);
  rCtx.fillRect(size - 13, 0, 5, size);

  return {
    map: configureFloorCanvasTexture(aCanvas, 3.2, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 3.2, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 3.2, THREE.NoColorSpace),
  };
}

/**
 * 程序化生成户外露台「深暖炭灰长条建筑甲板（Architectural Charcoal Composite Deck）」PBR 三通道贴图：
 * - 彻底取消旧版红棕色柚木，与建筑主体暖石灰 / 深钛炭灰单色雕塑体系无缝统一；
 * - 512×512 覆盖 1.44m×1.44m（8 条纵向 180mm 宽哑光炭灰长条板 + 克制排水细缝）。
 */
function createOutdoorDeckPbrTextures(): FloorPbrTextureSet | null {
  const size = 512;
  const albedoPair = makeCanvasPair(size);
  const roughPair = makeCanvasPair(size);
  const bumpPair = makeCanvasPair(size);
  if (!albedoPair || !roughPair || !bumpPair) return null;

  const { canvas: aCanvas, ctx: aCtx } = albedoPair;
  const { canvas: rCanvas, ctx: rCtx } = roughPair;
  const { canvas: bCanvas, ctx: bCtx } = bumpPair;

  aCtx.fillStyle = '#dad8d4';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(214, 214, 214)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(212, 212, 212)';
  bCtx.fillRect(0, 0, size, size);

  const planks = 8;
  const plankW = size / planks; // 64px -> 180mm

  for (let col = 0; col < planks; col++) {
    const rand = createSeededRand(7331 + col * 97);
    const x = col * plankW;
    const toneShift = Math.round((rand() - 0.5) * 14);
    const v = Math.min(240, Math.max(202, 222 + toneShift));
    const rVal = 204 + Math.round((rand() - 0.5) * 18);
    const bVal = 208 + Math.round((rand() - 0.5) * 12);

    aCtx.save();
    aCtx.beginPath();
    aCtx.rect(x, 0, plankW, size);
    aCtx.clip();
    aCtx.fillStyle = `rgb(${v + 1}, ${v}, ${v - 2})`;
    aCtx.fillRect(x, 0, plankW, size);

    rCtx.save();
    rCtx.beginPath();
    rCtx.rect(x, 0, plankW, size);
    rCtx.clip();
    rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
    rCtx.fillRect(x, 0, plankW, size);

    bCtx.save();
    bCtx.beginPath();
    bCtx.rect(x, 0, plankW, size);
    bCtx.clip();
    bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
    bCtx.fillRect(x, 0, plankW, size);

    // 极克制纵向直条拉丝肌理（纯中性暖炭灰，无红棕杂色）
    for (let g = 0; g < 12; g++) {
      const gx = x + 4 + rand() * (plankW - 8);
      const dark = rand() > 0.42;
      aCtx.strokeStyle = dark
        ? `rgba(88, 86, 82, ${0.045 + rand() * 0.055})`
        : `rgba(248, 246, 242, ${0.03 + rand() * 0.035})`;
      aCtx.lineWidth = 0.8 + rand() * 1.1;
      aCtx.beginPath();
      aCtx.moveTo(gx, 0);
      aCtx.lineTo(gx, size);
      aCtx.stroke();

      bCtx.strokeStyle = dark ? 'rgba(182, 182, 182, 0.25)' : 'rgba(228, 228, 228, 0.2)';
      bCtx.lineWidth = 0.9;
      bCtx.beginPath();
      bCtx.moveTo(gx, 0);
      bCtx.lineTo(gx, size);
      bCtx.stroke();
    }

    const endJointY = ((col * 173 + 96) % (size - 80)) + 40;
    aCtx.fillStyle = 'rgba(72, 70, 68, 0.34)';
    aCtx.fillRect(x, endJointY, plankW, 1.6);
    bCtx.fillStyle = 'rgb(112, 112, 112)';
    bCtx.fillRect(x, endJointY, plankW, 2.0);

    aCtx.restore();
    rCtx.restore();
    bCtx.restore();

    // 纵向精致排水凹缝
    aCtx.fillStyle = 'rgba(56, 55, 53, 0.56)';
    aCtx.fillRect(x, 0, 2.4, size);
    rCtx.fillStyle = 'rgb(252, 252, 252)';
    rCtx.fillRect(x, 0, 3.0, size);
    bCtx.fillStyle = 'rgb(74, 74, 74)';
    bCtx.fillRect(x, 0, 3.0, size);
  }

  return {
    map: configureFloorCanvasTexture(aCanvas, 1.44, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 1.44, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 1.44, THREE.NoColorSpace),
  };
}

/**
 * 程序化生成室外门廊「火烧面深石材铺装」PBR 三通道贴图：
 * - 512×512 覆盖 1.8m×1.8m（工字错缝 600×300mm 毛面玄武岩板材）
 * - 高防滑粗糙度与清晰粗砺石材颗粒
 */
function createOutdoorPorchStonePbrTextures(): FloorPbrTextureSet | null {
  const size = 512;
  const albedoPair = makeCanvasPair(size);
  const roughPair = makeCanvasPair(size);
  const bumpPair = makeCanvasPair(size);
  if (!albedoPair || !roughPair || !bumpPair) return null;

  const { canvas: aCanvas, ctx: aCtx } = albedoPair;
  const { canvas: rCanvas, ctx: rCtx } = roughPair;
  const { canvas: bCanvas, ctx: bCtx } = bumpPair;

  aCtx.fillStyle = '#dcdfe4';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(240, 240, 240)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(202, 202, 202)';
  bCtx.fillRect(0, 0, size, size);

  const rows = 6;
  const cols = 3;
  const rowH = size / rows;
  const colW = size / cols;

  for (let row = 0; row < rows; row++) {
    const offset = (row % 2) * (colW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const rand = createSeededRand(5507 + row * 89 + (col + 2) * 31);
      const x = col * colW + offset;
      const y = row * rowH;
      const v = 224 + Math.round((rand() - 0.5) * 20);
      const rVal = 234 + Math.round((rand() - 0.5) * 14);
      const bVal = 200 + Math.round((rand() - 0.5) * 18);

      aCtx.save();
      aCtx.beginPath();
      aCtx.rect(x, y, colW, rowH);
      aCtx.clip();
      aCtx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 3})`;
      aCtx.fillRect(x, y, colW, rowH);

      rCtx.save();
      rCtx.beginPath();
      rCtx.rect(x, y, colW, rowH);
      rCtx.clip();
      rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
      rCtx.fillRect(x, y, colW, rowH);

      bCtx.save();
      bCtx.beginPath();
      bCtx.rect(x, y, colW, rowH);
      bCtx.clip();
      bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
      bCtx.fillRect(x, y, colW, rowH);

      // 毛面火烧石材凹凸颗粒
      for (let i = 0; i < 110; i++) {
        const px = x + rand() * colW;
        const py = y + rand() * rowH;
        const pr = 1.0 + rand() * 1.8;
        const light = rand() > 0.5;
        aCtx.fillStyle = light ? 'rgba(255, 255, 255, 0.06)' : 'rgba(56, 60, 68, 0.09)';
        aCtx.fillRect(px, py, pr, pr);
        bCtx.fillStyle = light ? 'rgba(236, 236, 236, 0.35)' : 'rgba(154, 154, 154, 0.35)';
        bCtx.fillRect(px, py, pr, pr);
      }

      aCtx.restore();
      rCtx.restore();
      bCtx.restore();

      // 室外勾缝
      aCtx.strokeStyle = 'rgba(58, 62, 68, 0.56)';
      aCtx.lineWidth = 2.6;
      aCtx.beginPath();
      aCtx.rect(x, y, colW, rowH);
      aCtx.stroke();

      rCtx.strokeStyle = 'rgb(255, 255, 255)';
      rCtx.lineWidth = 3.2;
      rCtx.beginPath();
      rCtx.rect(x, y, colW, rowH);
      rCtx.stroke();

      bCtx.strokeStyle = 'rgb(68, 68, 68)';
      bCtx.lineWidth = 3.0;
      bCtx.beginPath();
      bCtx.rect(x, y, colW, rowH);
      bCtx.stroke();
    }
  }

  return {
    map: configureFloorCanvasTexture(aCanvas, 1.8, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 1.8, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 1.8, THREE.NoColorSpace),
  };
}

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

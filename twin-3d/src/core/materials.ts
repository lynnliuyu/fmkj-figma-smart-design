import * as THREE from 'three';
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
 * 建筑渲染级全屋独立品类材质体系（每类资产均拥有专属配色、肌理与 PBR 质感，不再一池混用）：
 * 1. 建筑地面 & 台基 (floor / floorWood / floorWet / baseboard / plinth)：
 *    100% 实心三区精装 PBR 地板（900×1800mm 暖灰大板柔光岩板 / 45° 暖橡木鱼骨拼 / 400×400mm 深雾灰哑光石砖）
 * 2. 墙体与门扇 (wall)：纤薄中性磨砂烟熏玻璃，门墙完全统一
 * 3. 窗框双色区分 (windowFrame / windowFrameUtility)：客卧落地窗香槟古铜铝 vs 厨卫功能窗哑光枪灰铝
 * 4. 吸顶灯 / 餐厅吊灯 (lightingMetal / lightingDiffuser)：拉丝香槟暖金 + 按房间独立亮灭色温柔光灯罩
 * 5. 卫浴洁具 (sanitaryCeramic / sanitaryMetal)：高光亮釉白瓷 + 镜面铂镍亮银五金
 * 6. 冰箱 / 洗烘 / 油烟机 / 电视 / 空调：各自独立钛银 / 雾银 / 枪灰 / 黑曜镜面 / 瓷白材质
 * 7. 卧室床品体系 (bedFrame / bedLinens / bedThrowMaster / bedThrowGuest)：
 *    暖亚麻灰驼床架 + 棉麻奶白床品 + 主卧焦糖驼盖毯 vs 次卧灰雾鼠尾草绿盖毯
 * 8. 客厅软装与台面 (sofaFabric / sofaPillow / rugFabric / stoneCounter / woodLight / woodWalnut / plant)：
 *    羊羔绒米白沙发 + 赤陶杏抱枕 + 程序化编织地毯 + 雪花白洞石岩板台面 + 白橡木 + 浅胡桃木 + 鼠尾草绿植
 * 9. 分区高通透柜体 (cabinet / cabinetKitchen / cabinetWardrobe / cabinetWood)：
 *    玄关暖灰 / 厨柜冷岩灰 / 衣柜暖雾杏 / 电视&浴室柜烟熏胡桃（22%~28% 透明不挡视野）
 */
const PALETTES: Record<StudioTheme, ThemePalette> = {
  night: {
    wallSolid: 0x9c9ea4,
    wallGlass: 0x3b404a,
    wallSheen: 0x7c8696,
    floor: 0x625d56,
    floorWood: 0x7a624c,
    floorWet: 0x4c515a,
    floorGarage: 0x484b52,
    floorDeck: 0x866142,
    floorPorch: 0x52565d,
    plinth: 0x1e2024,
    baseboard: 0x353330,
    // 窗框：落地/飘窗深烟熏钛灰铝 vs 厨卫功能窗浅阳极银铝
    windowFrame: 0x363a40,
    windowFrameUtility: 0x626770,
    // 门体与门套专属实心材质（与墙体及透视玻璃墙形成高辨识度分层）
    doorEntry: 0x22262f,
    doorInterior: 0x8f745c,
    // 灯具 / 卫浴 / 冰箱 / 家电（压低暗夜反射底色，仅受暖光照射处温润显形）
    lightingMetal: 0x867d73,
    lightingDiffuser: 0xbbb8b2,
    sanitaryCeramic: 0x989c9e,
    sanitaryMetal: 0x8c939c,
    fridgeBody: 0x6e7178,
    fridgeTrim: 0x3a3d42,
    applianceMist: 0x2e343e,
    applianceGunmetal: 0x1d2128,
    // 床品：深邃夜态降反光，被床头 2700K 暖光灯槽照亮处才显层次
    bedFrame: 0x54514f,
    bedLinens: 0x8e8b85,
    bedThrowMaster: 0x625055,
    bedThrowGuest: 0x4b5f5b,
    // 客厅：压暗未照亮处沙发/岩板/原木，消除关灯后自发亮感
    sofaFabric: 0x84827d,
    sofaPillow: 0x525e4e,
    rugFabric: 0x4d4f54,
    stoneCounter: 0x8c8a85,
    woodLight: 0x766d62,
    woodWalnut: 0x47403b,
    // 分区高通透柜体（深邃烟熏玻璃感，无灰雾）
    cabinet: 0x4a4c52,
    cabinetKitchen: 0x424a54,
    cabinetWardrobe: 0x57535c,
    cabinetWood: 0x4c4845,
    cabinetAccent: 0x393b40,
    furniture: 0x7a7976,
    furnitureSoft: 0x82807c,
    furnitureAccent: 0x4e5054,
    plant: 0x4c614b,
    device: 0x2a303a,
    deviceAccent: 0x14171c,
    metal: 0x6d7580,
    windowGlass: 0x14161a,
    mep: 0x282e38,
    edge: 0xdbe2ee,
    edgeOpacity: 0.06,
  },
  mist: {
    wallSolid: 0xdcdde0,
    wallGlass: 0xb5b7bc,
    wallSheen: 0xf7f8fa,
    floor: 0xb6b2aa,
    floorWood: 0xb09679,
    floorWet: 0x868c94,
    floorGarage: 0x7f838a,
    floorDeck: 0xa67c56,
    floorPorch: 0x7a7e85,
    plinth: 0x47494d,
    baseboard: 0x636362,
    windowFrame: 0x545960,
    windowFrameUtility: 0x9aa0a8,
    doorEntry: 0x3b3532,
    doorInterior: 0x9b8068,
    lightingMetal: 0xc3bab0,
    lightingDiffuser: 0xf4f3f0,
    sanitaryCeramic: 0xf6f8f7,
    sanitaryMetal: 0xd0d6de,
    fridgeBody: 0xc2c5c8,
    fridgeTrim: 0x666a70,
    applianceMist: 0xd5dde4,
    applianceGunmetal: 0x636a74,
    bedFrame: 0x9e9b99,
    bedLinens: 0xf5f4f1,
    bedThrowMaster: 0xa68f95,
    bedThrowGuest: 0x86a29c,
    sofaFabric: 0xe7e6e2,
    sofaPillow: 0x94a48e,
    rugFabric: 0x95979b,
    stoneCounter: 0xebeae6,
    woodLight: 0xc8beb0,
    woodWalnut: 0x7d746d,
    cabinet: 0x8e9094,
    cabinetKitchen: 0x848f9b,
    cabinetWardrobe: 0xa19ca6,
    cabinetWood: 0x8b8682,
    cabinetAccent: 0x76787d,
    furniture: 0xd0cfcc,
    furnitureSoft: 0xd9d8d5,
    furnitureAccent: 0x8c8d91,
    plant: 0x839f81,
    device: 0xf3f4f2,
    deviceAccent: 0x24272c,
    metal: 0xbec2c8,
    windowGlass: 0x2b2e33,
    mep: 0xf4f5f3,
    edge: 0xffffff,
    edgeOpacity: 0.14,
  },
  sunny: {
    wallSolid: 0xe3e4e6,
    wallGlass: 0xc2c4c8,
    wallSheen: 0xffffff,
    floor: 0xc9c4bb,
    floorWood: 0xc2a482,
    floorWet: 0x969ba3,
    floorGarage: 0x8f949c,
    floorDeck: 0xb88b61,
    floorPorch: 0x898d94,
    plinth: 0x515358,
    baseboard: 0x6e6d6b,
    windowFrame: 0x52575e,
    windowFrameUtility: 0xa0a6ae,
    doorEntry: 0x363230,
    doorInterior: 0xa3876e,
    lightingMetal: 0xc7beb4,
    lightingDiffuser: 0xf7f6f3,
    sanitaryCeramic: 0xf9fbfa,
    sanitaryMetal: 0xd6dce4,
    fridgeBody: 0xc8cbcf,
    fridgeTrim: 0x6b6f75,
    applianceMist: 0xdbe3ea,
    applianceGunmetal: 0x686f79,
    bedFrame: 0xa5a2a0,
    bedLinens: 0xf8f7f4,
    bedThrowMaster: 0xad969c,
    bedThrowGuest: 0x8da9a3,
    sofaFabric: 0xecebe7,
    sofaPillow: 0x9aa994,
    rugFabric: 0x9d9fa3,
    stoneCounter: 0xf0efeb,
    woodLight: 0xcec4b6,
    woodWalnut: 0x847b74,
    cabinet: 0x989a9e,
    cabinetKitchen: 0x8e99a5,
    cabinetWardrobe: 0xaba6b0,
    cabinetWood: 0x948f8b,
    cabinetAccent: 0x808287,
    furniture: 0xd3d2cf,
    furnitureSoft: 0xdddcd9,
    furnitureAccent: 0x939498,
    plant: 0x88a486,
    device: 0x3b424d,
    deviceAccent: 0x1a1e24,
    metal: 0xa6aeb8,
    windowGlass: 0x2d3036,
    mep: 0x38404b,
    edge: 0xffffff,
    edgeOpacity: 0.14,
  },
  sunset: {
    wallSolid: 0xd8d0c7,
    wallGlass: 0xb9aba0,
    wallSheen: 0xfff0dc,
    floor: 0xc4b5a2,
    floorWood: 0xc49c74,
    floorWet: 0x8e867e,
    floorGarage: 0x7e7a76,
    floorDeck: 0xae7b4f,
    floorPorch: 0x7d7874,
    plinth: 0x292421,
    baseboard: 0x4e4742,
    windowFrame: 0x4d4a49,
    windowFrameUtility: 0x888787,
    doorEntry: 0x3d332e,
    doorInterior: 0x96795f,
    lightingMetal: 0xc4b5a2,
    lightingDiffuser: 0xf4ece0,
    sanitaryCeramic: 0xf5f2ec,
    sanitaryMetal: 0xcbc8c3,
    fridgeBody: 0xbab6b2,
    fridgeTrim: 0x595654,
    applianceMist: 0xcfd0d2,
    applianceGunmetal: 0x585758,
    bedFrame: 0x978e89,
    bedLinens: 0xf2ece4,
    bedThrowMaster: 0xa4888d,
    bedThrowGuest: 0x7f948c,
    sofaFabric: 0xe3ddd5,
    sofaPillow: 0x8c9882,
    rugFabric: 0x8e8986,
    stoneCounter: 0xe8e2da,
    woodLight: 0xc4b5a2,
    woodWalnut: 0x786c63,
    cabinet: 0x7e7670,
    cabinetKitchen: 0x73767a,
    cabinetWardrobe: 0x8e8389,
    cabinetWood: 0x7a7069,
    cabinetAccent: 0x635d59,
    furniture: 0xccc6bf,
    furnitureSoft: 0xd6d0c9,
    furnitureAccent: 0x87817d,
    plant: 0x829477,
    device: 0x363b44,
    deviceAccent: 0x181a1f,
    metal: 0xa3a5a8,
    windowGlass: 0x2b2420,
    mep: 0x353942,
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

  strokeGrout(aCtx, 'rgba(110, 102, 92, 0.46)', 2.4);
  strokeGrout(rCtx, 'rgb(255, 255, 255)', 3.4);
  strokeGrout(bCtx, 'rgb(84, 84, 84)', 2.8);

  return {
    map: configureFloorCanvasTexture(aCanvas, 3.6, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 3.6, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 3.6, THREE.NoColorSpace),
  };
}

/**
 * 程序化生成卧室与多功能房「45° 暖橡木 / 浅烟熏原木鱼骨拼（Herringbone / French Chevron）地板」PBR 三通道贴图：
 * - 1024×1024 覆盖 1.2m×1.2m 真实建筑尺度（4 列 × 8 行 = 32 块独立 106mm×424mm 45° 鱼骨拼原木板）
 * - 上下左右边界 100% 周期无缝衔接，每块木板独立明暗微差、沿木板 ±45° 走向的真实橡木纤维纹理与微倒角 V 型拼缝
 * - roughnessMap 配合 material.roughness=0.56，木纹顺光微润、倒角拼缝哑光收口；bumpMap 刻画木纹与拼缝凹凸
 */
function createHerringboneWoodPbrTextures(): FloorPbrTextureSet | null {
  const size = 1024;
  const albedoPair = makeCanvasPair(size);
  const roughPair = makeCanvasPair(size);
  const bumpPair = makeCanvasPair(size);
  if (!albedoPair || !roughPair || !bumpPair) return null;

  const { canvas: aCanvas, ctx: aCtx } = albedoPair;
  const { canvas: rCanvas, ctx: rCtx } = roughPair;
  const { canvas: bCanvas, ctx: bCtx } = bumpPair;

  aCtx.fillStyle = '#e7dfd4';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(226, 226, 226)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(208, 208, 208)';
  bCtx.fillRect(0, 0, size, size);

  const cols = 4; // 2 组完整 V 型鱼骨拼，每组 600mm 宽
  const rows = 8; // 垂直节距 150mm -> 单板垂宽 ~106mm、长度 ~424mm
  const colW = size / cols; // 256px
  const rowH = size / rows; // 128px
  const plankLen = Math.SQRT2 * colW + 24;
  const plankWidth = rowH / Math.SQRT2 + 12;

  const tracePlankPath = (
    ctx: CanvasRenderingContext2D,
    col: number,
    row: number
  ) => {
    const x0 = col * colW;
    const x1 = x0 + colW;
    const y0 = row * rowH;
    const isEven = col % 2 === 0;
    ctx.beginPath();
    if (isEven) {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y0 + colW);
      ctx.lineTo(x1, y0 + colW + rowH);
      ctx.lineTo(x0, y0 + rowH);
    } else {
      ctx.moveTo(x0, y0 + colW);
      ctx.lineTo(x1, y0);
      ctx.lineTo(x1, y0 + rowH);
      ctx.lineTo(x0, y0 + colW + rowH);
    }
    ctx.closePath();
  };

  for (let col = 0; col < cols; col++) {
    const x0 = col * colW;
    const isEven = col % 2 === 0;
    const angle = isEven ? Math.PI / 4 : -Math.PI / 4;

    // 纵向扩画 [-2 .. rows+1]，并以 canonicalRow 取模保证 y=0 与 y=1024 像素级无缝闭合
    for (let row = -2; row <= rows + 1; row++) {
      const canonicalRow = ((row % rows) + rows) % rows;
      const rand = createSeededRand(5821 + col * 389 + canonicalRow * 73);

      const cx = x0 + colW * 0.5;
      const cy = row * rowH + colW * 0.5 + rowH * 0.5;

      // 每块原木板自然色差（让鱼骨拼几何节奏在全景与近景均一眼可辨）
      const shadeShift = Math.round((rand() - 0.5) * 34);
      const rTone = Math.min(252, Math.max(202, 235 + shadeShift));
      const gTone = Math.min(246, Math.max(194, 228 + Math.round(shadeShift * 0.94)));
      const bTone = Math.min(238, Math.max(182, 217 + Math.round(shadeShift * 0.86)));

      const roughBase = 212 + Math.round((rand() - 0.5) * 26); // 199..225 (~0.78..0.88)
      const bumpBase = 208 + Math.round((rand() - 0.5) * 14);

      // 1) Albedo 木板基底 + 顺纹木纤维
      aCtx.save();
      tracePlankPath(aCtx, col, row);
      aCtx.clip();
      aCtx.translate(cx, cy);
      aCtx.rotate(angle);

      const plankGrad = aCtx.createLinearGradient(-plankLen / 2, 0, plankLen / 2, 0);
      plankGrad.addColorStop(0, `rgb(${rTone - 5}, ${gTone - 5}, ${bTone - 6})`);
      plankGrad.addColorStop(0.5, `rgb(${rTone + 4}, ${gTone + 3}, ${bTone + 2})`);
      plankGrad.addColorStop(1, `rgb(${rTone - 4}, ${gTone - 4}, ${bTone - 5})`);
      aCtx.fillStyle = plankGrad;
      aCtx.fillRect(-plankLen / 2, -plankWidth / 2, plankLen, plankWidth);

      // Roughness 与 Bump 同样裁切并旋转到木板主轴
      rCtx.save();
      tracePlankPath(rCtx, col, row);
      rCtx.clip();
      rCtx.translate(cx, cy);
      rCtx.rotate(angle);
      rCtx.fillStyle = `rgb(${roughBase}, ${roughBase}, ${roughBase})`;
      rCtx.fillRect(-plankLen / 2, -plankWidth / 2, plankLen, plankWidth);

      bCtx.save();
      tracePlankPath(bCtx, col, row);
      bCtx.clip();
      bCtx.translate(cx, cy);
      bCtx.rotate(angle);
      bCtx.fillStyle = `rgb(${bumpBase}, ${bumpBase}, ${bumpBase})`;
      bCtx.fillRect(-plankLen / 2, -plankWidth / 2, plankLen, plankWidth);

      // 细腻橡木年轮与纤维纹理（严格顺木板长度延伸）
      const grainLines = 18 + Math.floor(rand() * 8);
      for (let g = 0; g < grainLines; g++) {
        const gy = -plankWidth * 0.46 + (g / grainLines) * (plankWidth * 0.92) + (rand() - 0.5) * 4;
        const amp = 1.4 + rand() * 3.8;
        const freq = 0.012 + rand() * 0.015;
        const phase = rand() * Math.PI * 2;
        const darkGrain = rand() > 0.28;
        const alpha = darkGrain ? 0.07 + rand() * 0.11 : 0.045 + rand() * 0.06;
        const lw = 0.8 + rand() * 1.9;

        const drawFiber = (ctx: CanvasRenderingContext2D) => {
          ctx.beginPath();
          for (let lx = -plankLen / 2; lx <= plankLen / 2; lx += 24) {
            const ly = gy + Math.sin(lx * freq + phase) * amp;
            if (lx === -plankLen / 2) ctx.moveTo(lx, ly);
            else ctx.lineTo(lx, ly);
          }
          ctx.stroke();
        };

        aCtx.strokeStyle = darkGrain
          ? `rgba(116, 88, 62, ${alpha})`
          : `rgba(255, 248, 236, ${alpha})`;
        aCtx.lineWidth = lw;
        drawFiber(aCtx);

        // 木纹处柔光微变（亮丝略柔光，深导管略哑）
        rCtx.strokeStyle = darkGrain
          ? `rgba(242, 242, 242, ${alpha * 1.6})`
          : `rgba(196, 196, 196, ${alpha * 1.8})`;
        rCtx.lineWidth = lw * 1.15;
        drawFiber(rCtx);

        bCtx.strokeStyle = darkGrain
          ? `rgba(176, 176, 176, ${alpha * 2.2})`
          : `rgba(232, 232, 232, ${alpha * 1.6})`;
        bCtx.lineWidth = lw;
        drawFiber(bCtx);
      }

      // 细微橡木导管与木射线短纹
      for (let p = 0; p < 34; p++) {
        const px = (rand() - 0.5) * plankLen * 0.92;
        const py = (rand() - 0.5) * plankWidth * 0.86;
        const pw = 6 + rand() * 14;
        aCtx.fillStyle =
          rand() > 0.4 ? 'rgba(108, 82, 58, 0.08)' : 'rgba(255, 246, 232, 0.055)';
        aCtx.fillRect(px, py, pw, 1.1);
      }

      aCtx.restore();
      rCtx.restore();
      bCtx.restore();

      // 2) 极细微倒角拼缝（V-Bevel）：明确勾勒鱼骨拼每块木板的边界立体感
      tracePlankPath(aCtx, col, row);
      aCtx.strokeStyle = 'rgba(78, 58, 40, 0.54)';
      aCtx.lineWidth = 2.4;
      aCtx.stroke();

      tracePlankPath(rCtx, col, row);
      rCtx.strokeStyle = 'rgb(255, 255, 255)';
      rCtx.lineWidth = 3.2;
      rCtx.stroke();

      tracePlankPath(bCtx, col, row);
      bCtx.strokeStyle = 'rgb(74, 74, 74)';
      bCtx.lineWidth = 3.0;
      bCtx.stroke();
    }
  }

  return {
    map: configureFloorCanvasTexture(aCanvas, 1.2, THREE.SRGBColorSpace),
    roughnessMap: configureFloorCanvasTexture(rCanvas, 1.2, THREE.NoColorSpace),
    bumpMap: configureFloorCanvasTexture(bCanvas, 1.2, THREE.NoColorSpace),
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

  strokeWetGrid(aCtx, 'rgba(84, 90, 98, 0.52)', 2.4);
  strokeWetGrid(rCtx, 'rgb(255, 255, 255)', 3.2);
  strokeWetGrid(bCtx, 'rgb(76, 76, 76)', 2.8);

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
 * 程序化生成户外露台「通长防腐柚木甲板」PBR 三通道贴图：
 * - 512×512 覆盖 1.44m×1.44m（8 条纵向 180mm 宽防腐木条 + 清晰排水缝）
 * - 严格贴合图纸 `15. Веранда` 纵向通长木甲板排布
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

  aCtx.fillStyle = '#e4d6c4';
  aCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = 'rgb(206, 206, 206)';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(212, 212, 212)';
  bCtx.fillRect(0, 0, size, size);

  const planks = 8;
  const plankW = size / planks; // 64px -> 180mm

  for (let col = 0; col < planks; col++) {
    const rand = createSeededRand(7331 + col * 97);
    const x = col * plankW;
    const toneShift = Math.round((rand() - 0.5) * 24);
    const baseR = Math.min(250, Math.max(195, 232 + toneShift));
    const baseG = Math.min(242, Math.max(182, 216 + Math.round(toneShift * 0.85)));
    const baseB = Math.min(230, Math.max(166, 198 + Math.round(toneShift * 0.72)));
    const rVal = 192 + Math.round((rand() - 0.5) * 24);
    const bVal = 208 + Math.round((rand() - 0.5) * 14);

    aCtx.save();
    aCtx.beginPath();
    aCtx.rect(x, 0, plankW, size);
    aCtx.clip();
    aCtx.fillStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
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

    // 纵向防腐木纤维纹理（沿 Y 方向拉丝）
    for (let g = 0; g < 18; g++) {
      const gx = x + 3 + rand() * (plankW - 6);
      const dark = rand() > 0.35;
      aCtx.strokeStyle = dark
        ? `rgba(116, 82, 52, ${0.09 + rand() * 0.11})`
        : `rgba(255, 245, 228, ${0.06 + rand() * 0.06})`;
      aCtx.lineWidth = 0.8 + rand() * 1.4;
      aCtx.beginPath();
      aCtx.moveTo(gx, 0);
      aCtx.quadraticCurveTo(gx + (rand() - 0.5) * 6, size * 0.5, gx + (rand() - 0.5) * 4, size);
      aCtx.stroke();

      bCtx.strokeStyle = dark ? 'rgba(176, 176, 176, 0.32)' : 'rgba(232, 232, 232, 0.25)';
      bCtx.lineWidth = 1.0;
      bCtx.beginPath();
      bCtx.moveTo(gx, 0);
      bCtx.lineTo(gx, size);
      bCtx.stroke();
    }

    // 横向错缝对接线（每 1.44m 偶发 1 处木板端接）
    const endJointY = ((col * 173 + 96) % (size - 80)) + 40;
    aCtx.fillStyle = 'rgba(72, 48, 28, 0.45)';
    aCtx.fillRect(x, endJointY, plankW, 2);
    bCtx.fillStyle = 'rgb(88, 88, 88)';
    bCtx.fillRect(x, endJointY, plankW, 2.5);

    aCtx.restore();
    rCtx.restore();
    bCtx.restore();

    // 纵向排水缝（清晰深凹槽）
    aCtx.fillStyle = 'rgba(54, 36, 20, 0.72)';
    aCtx.fillRect(x, 0, 3.2, size);
    rCtx.fillStyle = 'rgb(255, 255, 255)';
    rCtx.fillRect(x, 0, 3.8, size);
    bCtx.fillStyle = 'rgb(52, 52, 52)';
    bCtx.fillRect(x, 0, 3.8, size);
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

  // 1. 建筑墙体主角材质（含 embedHero 始终启用 MeshPhysicalMaterial 呈现苹果级水晶磨砂玻璃高光与边界层次）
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

  // 独立实心门体材质：深胡桃/曜石装甲入户门 + 温润哑光木饰面室内门（透视墙开启时依然保持 100% 实心）
  const doorEntryMat = new THREE.MeshPhysicalMaterial({
    color: p.doorEntry,
    roughness: 0.36,
    metalness: 0.24,
    clearcoat: 0.28,
    clearcoatRoughness: 0.32,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const doorInteriorMat = new THREE.MeshStandardMaterial({
    color: p.doorInterior,
    roughness: 0.62,
    metalness: 0.04,
    transparent: false,
    opacity: 1,
    depthWrite: true,
  });

  const lightingMetalMat = new THREE.MeshStandardMaterial({
    color: p.lightingMetal,
    roughness: 0.24,
    metalness: 0.7,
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
  const floorWoodSet = createHerringboneWoodPbrTextures();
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

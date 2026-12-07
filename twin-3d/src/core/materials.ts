import * as THREE from 'three';
import type { StudioTheme, WhiteMaterialRole, WhiteModelMaterials } from './types';

interface ThemePalette {
  wallSolid: number;
  wallGlass: number;
  wallSheen: number;
  floor: number;
  floorWet: number;
  plinth: number;
  baseboard: number;
  windowFrame: number;
  windowFrameUtility: number;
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
 * 1. 建筑地面 & 台基 (floor / floorWet / baseboard / plinth)：暖米灰微水泥大板 vs 冷雾灰岩厨卫砖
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
    wallSolid: 0xc8c8ca,
    wallGlass: 0x8b8d91,
    wallSheen: 0xf2f3f5,
    floor: 0x464543,
    floorWet: 0x3a3e44,
    plinth: 0x232426,
    baseboard: 0x3e3e40,
    // 窗框：落地/飘窗深烟熏钛灰铝 vs 厨卫功能窗浅阳极银铝（彻底去棕金！）
    windowFrame: 0x484c52,
    windowFrameUtility: 0x8d939b,
    // 灯具（低饱和淡香槟镍，偏银不发黄）/ 卫浴 / 冰箱 / 家电
    lightingMetal: 0xb6aca0,
    lightingDiffuser: 0xeeece8,
    sanitaryCeramic: 0xf3f5f4,
    sanitaryMetal: 0xc5ccd4,
    fridgeBody: 0xb5b7ba,
    fridgeTrim: 0x55585e,
    applianceMist: 0xc9d2da,
    applianceGunmetal: 0x525862,
    // 床品：主卧烟熏灰藕粉 vs 次卧灰雾鼠尾草青（多元高级，彻底去焦糖黄）
    bedFrame: 0x8f8c8a,
    bedLinens: 0xf0efec,
    bedThrowMaster: 0x998288,
    bedThrowGuest: 0x76928c,
    // 客厅：云白羊羔绒沙发 + 莫兰迪苔藓绿抱枕 + 浅烟灰编织地毯 + 雪花白岩板 + 白蜡浅灰木 / 冷烟熏胡桃
    sofaFabric: 0xe0dfdb,
    sofaPillow: 0x85957f,
    rugFabric: 0x87898d,
    stoneCounter: 0xe5e4e0,
    woodLight: 0xbeb4a5,
    woodWalnut: 0x6f665f,
    // 分区高通透柜体（玄关暖灰 / 厨柜冷岩灰 / 衣柜柔雾丁香灰 / 电视浴室烟熏灰木）
    cabinet: 0x6c6d70,
    cabinetKitchen: 0x626c77,
    cabinetWardrobe: 0x86818a,
    cabinetWood: 0x6e6a67,
    cabinetAccent: 0x525458,
    furniture: 0xc9c8c5,
    furnitureSoft: 0xd4d3d0,
    furnitureAccent: 0x7d7e82,
    plant: 0x789476,
    device: 0xeeefed,
    deviceAccent: 0x1c1e22,
    metal: 0xb4b8be,
    windowGlass: 0x191b1e,
    mep: 0xeeefed,
    edge: 0xffffff,
    edgeOpacity: 0.085,
  },
  mist: {
    wallSolid: 0xdcdde0,
    wallGlass: 0xb5b7bc,
    wallSheen: 0xf7f8fa,
    floor: 0x82817e,
    floorWet: 0x6d7279,
    plinth: 0x47494d,
    baseboard: 0x636362,
    windowFrame: 0x545960,
    windowFrameUtility: 0x9aa0a8,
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
    floor: 0x8c8b88,
    floorWet: 0x787e86,
    plinth: 0x515358,
    baseboard: 0x6e6d6b,
    windowFrame: 0x52575e,
    windowFrameUtility: 0xa0a6ae,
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
    device: 0xf6f7f5,
    deviceAccent: 0x22252a,
    metal: 0xc4c8ce,
    windowGlass: 0x2d3036,
    mep: 0xf7f8f6,
    edge: 0xffffff,
    edgeOpacity: 0.14,
  },
  sunset: {
    wallSolid: 0xd8d0c7,
    wallGlass: 0xb9aba0,
    wallSheen: 0xfff0dc,
    floor: 0x685f57,
    floorWet: 0x545250,
    plinth: 0x292421,
    baseboard: 0x4e4742,
    windowFrame: 0x4d4a49,
    windowFrameUtility: 0x888787,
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
    device: 0xf0ede8,
    deviceAccent: 0x212022,
    metal: 0xb7b4b0,
    windowGlass: 0x2b2420,
    mep: 0xf4f0ea,
    edge: 0xffecd2,
    edgeOpacity: 0.14,
  },
};

const MEP_HIGHLIGHT_COLOR = 0x38bdf8;
const MEP_HIGHLIGHT_EMISSIVE = 0x0284c7;

/**
 * 程序化生成细腻建筑地面石材/微水泥贴图（Node/Vitest 下自动安全跳过）：
 * ExtrudeGeometry 顶面 UV 严格等于世界坐标米数，因而可直接按真实建筑模数无缝平铺：
 * - dry（客餐厅/卧室）：900mm 建筑大板微水泥/宽幅哑光石材，带细微颗粒与克制伸缩缝
 * - wet（厨卫/阳台）：400mm 哑光防滑石砖，清晰区分干湿区材质质感
 */
function createArchitecturalFloorTexture(variant: 'dry' | 'wet'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 基准浅暖中性底（乘法叠加 material.color，完美适配全部 4 种日照主题）
  ctx.fillStyle = '#f2f1ee';
  ctx.fillRect(0, 0, size, size);

  // 确定性伪随机，保证每次渲染石材颗粒一致且无闪烁
  let seed = variant === 'dry' ? 1337 : 4242;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (variant === 'dry') {
    // 2×2 建筑微水泥大板（每块约 600mm × 600mm，微弱砖块明暗差 + 细微石粉质感）
    const tiles = 2;
    const cell = size / tiles;
    for (let gy = 0; gy < tiles; gy++) {
      for (let gx = 0; gx < tiles; gx++) {
        const delta = Math.round((rand() - 0.5) * 10);
        const v = 240 + delta;
        ctx.fillStyle = `rgb(${v}, ${v - 1}, ${v - 3})`;
        ctx.fillRect(gx * cell, gy * cell, cell, cell);
      }
    }

    // 柔和微水泥云纹与极细哑光矿物颗粒
    for (let i = 0; i < 2400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.8 + rand() * 2.2;
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.032)' : 'rgba(95,90,84,0.035)';
      ctx.fillRect(x, y, r, r);
    }

    // 极细建筑伸缩缝（低对比度，不抢软装主体）
    ctx.strokeStyle = 'rgba(120, 115, 108, 0.24)';
    ctx.lineWidth = 1.5;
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
  } else {
    // 4×4 哑光防滑石砖（厨卫/阳台约 300mm × 300mm 细格地砖）
    const tiles = 4;
    const cell = size / tiles;
    for (let gy = 0; gy < tiles; gy++) {
      for (let gx = 0; gx < tiles; gx++) {
        const delta = Math.round((rand() - 0.5) * 12);
        const v = 236 + delta;
        ctx.fillStyle = `rgb(${v}, ${v}, ${v - 1})`;
        ctx.fillRect(gx * cell, gy * cell, cell, cell);
      }
    }

    for (let i = 0; i < 2200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.8 + rand() * 1.8;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(70,72,76,0.04)';
      ctx.fillRect(x, y, r, r);
    }

    ctx.strokeStyle = 'rgba(105, 106, 110, 0.34)';
    ctx.lineWidth = 2;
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
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  // 每张 512px 贴图覆盖 1.2m × 1.2m 建筑地面（dry=600mm大板, wet=300mm方砖）
  tex.repeat.set(1 / 1.2, 1 / 1.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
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

export function createWhiteModelMaterials(
  initialTheme: StudioTheme = 'night'
): WhiteModelMaterials {
  let currentTheme = initialTheme;
  let mepHighlighted = false;
  let translucentMode = false;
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

  // 1. 建筑墙体：默认实墙、可切换微磨砂建筑玻璃墙；两种模式均启用双面阻光阴影（shadowSide=DoubleSide）
  const wallMat = new THREE.MeshPhysicalMaterial({
    color: p.wallGlass,
    roughness: 0.24,
    metalness: 0.06,
    clearcoat: initialTheme === 'night' ? 0.36 : 0.72,
    clearcoatRoughness: 0.18,
    sheen: initialTheme === 'night' ? 0.22 : 0.5,
    sheenColor: new THREE.Color(p.wallSheen),
    sheenRoughness: 0.36,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
    side: THREE.FrontSide,
    shadowSide: THREE.DoubleSide,
  });

  // 2. 分区高通透亚克力柜体（玄关暖灰 / 厨柜冷岩灰 / 衣柜暖雾杏 / 电视浴室胡桃，不挡视野）
  const makeCabinetMat = (color: number, opacity: number) =>
    new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.22,
      metalness: 0.06,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
      sheen: 0.4,
      sheenColor: new THREE.Color(p.wallSheen),
      sheenRoughness: 0.38,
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
    roughness: 0.26,
    metalness: 0.12,
    clearcoat: 0.52,
    clearcoatRoughness: 0.2,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  // 3. 独立软装家居材质体系（床品 / 沙发 / 地毯 / 岩板台面 / 双色原木，微透玉石质感）
  const rugTex = createWovenRugTexture();
  const stoneTex = createStoneCounterTexture();

  const furnitureMat = new THREE.MeshPhysicalMaterial({
    color: p.furniture,
    roughness: 0.64,
    metalness: 0.02,
    clearcoat: 0.12,
    clearcoatRoughness: 0.44,
    transparent: true,
    opacity: 0.88,
    depthWrite: true,
  });

  const furnitureSoftMat = new THREE.MeshPhysicalMaterial({
    color: p.furnitureSoft,
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.28,
    sheenColor: new THREE.Color(0xf4efe8),
    sheenRoughness: 0.68,
    transparent: true,
    opacity: 0.91,
    depthWrite: true,
  });

  const bedFrameMat = new THREE.MeshPhysicalMaterial({
    color: p.bedFrame,
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.26,
    sheenColor: new THREE.Color(0xefe8de),
    sheenRoughness: 0.72,
    transparent: true,
    opacity: 0.9,
    depthWrite: true,
  });

  const bedLinensMat = new THREE.MeshPhysicalMaterial({
    color: p.bedLinens,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.3,
    sheenColor: new THREE.Color(0xfffaf2),
    sheenRoughness: 0.66,
    transparent: true,
    opacity: 0.92,
    depthWrite: true,
  });

  const bedThrowMasterMat = new THREE.MeshPhysicalMaterial({
    color: p.bedThrowMaster,
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.34,
    sheenColor: new THREE.Color(0xf8dfc4),
    sheenRoughness: 0.68,
    transparent: true,
    opacity: 0.93,
    depthWrite: true,
  });

  const bedThrowGuestMat = new THREE.MeshPhysicalMaterial({
    color: p.bedThrowGuest,
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.32,
    sheenColor: new THREE.Color(0xdceae6),
    sheenRoughness: 0.68,
    transparent: true,
    opacity: 0.93,
    depthWrite: true,
  });

  const sofaFabricMat = new THREE.MeshPhysicalMaterial({
    color: p.sofaFabric,
    roughness: 0.92,
    metalness: 0.0,
    sheen: 0.44,
    sheenColor: new THREE.Color(0xfffaf2),
    sheenRoughness: 0.62,
    transparent: true,
    opacity: 0.91,
    depthWrite: true,
  });

  const sofaPillowMat = new THREE.MeshPhysicalMaterial({
    color: p.sofaPillow,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.32,
    sheenColor: new THREE.Color(0xffe7d2),
    sheenRoughness: 0.66,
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
    roughness: 0.34,
    metalness: 0.02,
    clearcoat: 0.4,
    clearcoatRoughness: 0.24,
    transparent: true,
    opacity: 0.92,
    depthWrite: true,
  });

  const woodWalnutMat = makeStd(p.woodWalnut, 0.58, 0.02);

  // 4. 分品类专属工业设计材质（窗框双色 / 灯具 / 卫浴 / 冰箱 / 洗烘 / 油烟机 / 电视 / 开关）
  const windowFrameMat = new THREE.MeshPhysicalMaterial({
    color: p.windowFrame,
    roughness: 0.34,
    metalness: 0.54,
    clearcoat: 0.36,
    clearcoatRoughness: 0.28,
  });

  const windowFrameUtilityMat = new THREE.MeshPhysicalMaterial({
    color: p.windowFrameUtility,
    roughness: 0.36,
    metalness: 0.56,
    clearcoat: 0.32,
    clearcoatRoughness: 0.28,
  });

  const lightingMetalMat = new THREE.MeshPhysicalMaterial({
    color: p.lightingMetal,
    roughness: 0.26,
    metalness: 0.68,
    clearcoat: 0.45,
    clearcoatRoughness: 0.22,
  });

  const lightingDiffuserMat = new THREE.MeshPhysicalMaterial({
    color: p.lightingDiffuser,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });

  const sanitaryCeramicMat = new THREE.MeshPhysicalMaterial({
    color: p.sanitaryCeramic,
    roughness: 0.12,
    metalness: 0.02,
    clearcoat: 0.96,
    clearcoatRoughness: 0.06,
  });

  const sanitaryMetalMat = new THREE.MeshPhysicalMaterial({
    color: p.sanitaryMetal,
    roughness: 0.18,
    metalness: 0.84,
    clearcoat: 0.65,
    clearcoatRoughness: 0.12,
  });

  const fridgeBodyMat = new THREE.MeshPhysicalMaterial({
    color: p.fridgeBody,
    roughness: 0.28,
    metalness: 0.56,
    clearcoat: 0.42,
    clearcoatRoughness: 0.2,
  });

  const fridgeTrimMat = new THREE.MeshPhysicalMaterial({
    color: p.fridgeTrim,
    roughness: 0.34,
    metalness: 0.5,
    clearcoat: 0.32,
    clearcoatRoughness: 0.24,
  });

  const applianceMistMat = new THREE.MeshPhysicalMaterial({
    color: p.applianceMist,
    roughness: 0.24,
    metalness: 0.24,
    clearcoat: 0.62,
    clearcoatRoughness: 0.16,
  });

  const applianceGunmetalMat = new THREE.MeshPhysicalMaterial({
    color: p.applianceGunmetal,
    roughness: 0.3,
    metalness: 0.64,
    clearcoat: 0.38,
    clearcoatRoughness: 0.22,
  });

  const deviceMat = new THREE.MeshPhysicalMaterial({
    color: p.device,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.26,
    metalness: 0.14,
    clearcoat: 0.58,
    clearcoatRoughness: 0.18,
  });

  const deviceAccentMat = new THREE.MeshPhysicalMaterial({
    color: p.deviceAccent,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.12,
    metalness: 0.26,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  });

  const mepMat = new THREE.MeshPhysicalMaterial({
    color: p.mep,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.32,
    metalness: 0.1,
    clearcoat: 0.42,
    clearcoatRoughness: 0.22,
  });

  // 窗户轻透中性烟熏玻璃（零蓝调，不挡视线）
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: p.windowGlass,
    roughness: 0.1,
    metalness: 0.08,
    clearcoat: 0.85,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });

  const floorDryTex = createArchitecturalFloorTexture('dry');
  const floorWetTex = createArchitecturalFloorTexture('wet');

  const floorMat = new THREE.MeshStandardMaterial({
    color: p.floor,
    ...(floorDryTex ? { map: floorDryTex } : {}),
    roughness: 0.84,
    metalness: 0.02,
  });

  const floorWetMat = new THREE.MeshStandardMaterial({
    color: p.floorWet,
    ...(floorWetTex ? { map: floorWetTex } : {}),
    roughness: 0.72,
    metalness: 0.04,
  });

  const map: Record<WhiteMaterialRole, THREE.Material> = {
    wall: wallMat,
    wallCutCap: wallMat,
    floor: floorMat,
    floorWet: floorWetMat,
    plinth: makeStd(p.plinth, 0.86, 0.03),
    baseboard: makeStd(p.baseboard, 0.82, 0.03),
    windowFrame: windowFrameMat,
    windowFrameUtility: windowFrameUtilityMat,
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

  const applyTranslucentState = () => {
    const palette = PALETTES[currentTheme];
    const isNight = currentTheme === 'night';

    const setFurnitureTranslucency = (role: WhiteMaterialRole, opacity: number) => {
      const m = map[role] as THREE.MeshStandardMaterial;
      m.transparent = translucentMode;
      m.opacity = translucentMode ? opacity : 1;
      m.depthWrite = true;
      m.needsUpdate = true;
    };

    const setCabinetStyle = (
      mat: THREE.MeshPhysicalMaterial,
      colorHex: number,
      transOp: number
    ) => {
      mat.color.setHex(colorHex);
      mat.sheenColor.setHex(palette.wallSheen);
      if (translucentMode) {
        mat.transparent = true;
        mat.opacity = transOp;
        mat.roughness = 0.22;
        mat.clearcoat = isNight ? 0.36 : 0.65;
        mat.sheen = isNight ? 0.2 : 0.4;
        mat.depthWrite = false;
      } else {
        mat.transparent = false;
        mat.opacity = 1;
        mat.roughness = 0.48;
        mat.clearcoat = 0.22;
        mat.sheen = 0;
        mat.depthWrite = true;
      }
      mat.needsUpdate = true;
    };

    if (translucentMode) {
      wallMat.color.setHex(palette.wallGlass);
      wallMat.sheenColor.setHex(palette.wallSheen);
      wallMat.transparent = true;
      wallMat.opacity = isNight ? 0.46 : 0.48;
      wallMat.roughness = isNight ? 0.24 : 0.26;
      // 夜间玻璃墙收敛 clearcoat / sheen，避免高光雾气感；日间保留通透建筑层次
      wallMat.clearcoat = isNight ? 0.36 : 0.72;
      wallMat.sheen = isNight ? 0.22 : 0.5;
      wallMat.depthWrite = false;
      wallMat.side = THREE.FrontSide;
      wallMat.shadowSide = THREE.DoubleSide;

      setCabinetStyle(cabinetMat, palette.cabinet, isNight ? 0.23 : 0.27);
      setCabinetStyle(cabinetKitchenMat, palette.cabinetKitchen, isNight ? 0.24 : 0.28);
      setCabinetStyle(cabinetWardrobeMat, palette.cabinetWardrobe, isNight ? 0.22 : 0.26);
      setCabinetStyle(cabinetWoodMat, palette.cabinetWood, isNight ? 0.26 : 0.3);

      cabinetAccentMat.color.setHex(palette.cabinetAccent);
      cabinetAccentMat.transparent = true;
      cabinetAccentMat.opacity = isNight ? 0.3 : 0.34;
      cabinetAccentMat.depthWrite = false;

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
    } else {
      wallMat.color.setHex(palette.wallSolid);
      wallMat.transparent = false;
      wallMat.opacity = 1;
      wallMat.roughness = 0.82;
      wallMat.clearcoat = 0.08;
      wallMat.sheen = 0;
      wallMat.depthWrite = true;
      wallMat.side = THREE.FrontSide;
      wallMat.shadowSide = THREE.DoubleSide;

      setCabinetStyle(cabinetMat, palette.cabinet, 1);
      setCabinetStyle(cabinetKitchenMat, palette.cabinetKitchen, 1);
      setCabinetStyle(cabinetWardrobeMat, palette.cabinetWardrobe, 1);
      setCabinetStyle(cabinetWoodMat, palette.cabinetWood, 1);

      cabinetAccentMat.color.setHex(palette.cabinetAccent);
      cabinetAccentMat.transparent = false;
      cabinetAccentMat.opacity = 1;
      cabinetAccentMat.depthWrite = true;

      setFurnitureTranslucency('furniture', 1);
      setFurnitureTranslucency('furnitureSoft', 1);
      setFurnitureTranslucency('furnitureAccent', 1);
      setFurnitureTranslucency('woodLight', 1);
      setFurnitureTranslucency('woodWalnut', 1);
      setFurnitureTranslucency('plant', 1);
      setFurnitureTranslucency('bedFrame', 1);
      setFurnitureTranslucency('bedLinens', 1);
      setFurnitureTranslucency('bedThrowMaster', 1);
      setFurnitureTranslucency('bedThrowGuest', 1);
      setFurnitureTranslucency('sofaFabric', 1);
      setFurnitureTranslucency('sofaPillow', 1);
      setFurnitureTranslucency('rugFabric', 1);
      setFurnitureTranslucency('stoneCounter', 1);
    }
    wallMat.needsUpdate = true;
    cabinetAccentMat.needsUpdate = true;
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
      (map.floorWet as THREE.MeshStandardMaterial).color.setHex(next.floorWet);
      (map.plinth as THREE.MeshStandardMaterial).color.setHex(next.plinth);
      (map.baseboard as THREE.MeshStandardMaterial).color.setHex(next.baseboard);
      windowFrameMat.color.setHex(next.windowFrame);
      windowFrameUtilityMat.color.setHex(next.windowFrameUtility);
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
      translucentMode = enabled;
      applyTranslucentState();
    },
    dispose() {
      const unique = new Set<THREE.Material>(Object.values(map));
      unique.forEach((m) => m.dispose());
      floorDryTex?.dispose();
      floorWetTex?.dispose();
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

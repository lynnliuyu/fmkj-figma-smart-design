import * as THREE from 'three';

export interface LuxuryPbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

function makeSeededRandom(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createCanvas2D(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/** 轻量级 2D 值噪声，用于微水泥/大理石/实木自然肌理，确定性可复现且零外网依赖 */
function buildNoiseGrid(size: number, seed: number): Float32Array {
  const rand = makeSeededRandom(seed);
  const g = new Float32Array(size * size);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return g;
}

function sampleTileNoise(grid: Float32Array, size: number, u: number, v: number): number {
  const x = ((u % size) + size) % size;
  const y = ((v % size) + size) % size;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = (x0 + 1) % size;
  const y1 = (y0 + 1) % size;
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = grid[y0 * size + x0];
  const n10 = grid[y0 * size + x1];
  const n01 = grid[y1 * size + x0];
  const n11 = grid[y1 * size + x1];
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmTile(grid: Float32Array, size: number, u: number, v: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += sampleTileNoise(grid, size, u * freq, v * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

// ============================================================================
// 全局程序化 PBR 纹理单例缓存（同材质全局复用，0 重复创建、0 额外 Draw Call）
// ============================================================================
let cachedMicroCement: LuxuryPbrTextureSet | null | undefined;
let cachedWalnutPlank: LuxuryPbrTextureSet | null | undefined;
let cachedBedroomOakPlank: LuxuryPbrTextureSet | null | undefined;
let cachedCarraraMarble: LuxuryPbrTextureSet | null | undefined;
let cachedWalnutFluted: LuxuryPbrTextureSet | null | undefined;
let cachedLinenWeave: LuxuryPbrTextureSet | null | undefined;
let cachedContactShadow: THREE.CanvasTexture | null | undefined;
let cachedTwilightSky: THREE.CanvasTexture | null | undefined;
let cachedCofferWash: THREE.CanvasTexture | null | undefined;
let cachedGypsumPlaster: THREE.CanvasTexture | null | undefined;
const cachedArtworks = new Map<number, THREE.CanvasTexture | null>();

/**
 * 1. 温润微水泥 / 米白肌理艺术漆墙面 PBR（512px）：
 * 柔和抹刀层次 + 细腻矿物肌理，彻底告别死平塑料灰墙。
 */
export function getWarmMicroCementWallTextures(): LuxuryPbrTextureSet | null {
  if (cachedMicroCement !== undefined) return cachedMicroCement;
  const size = 256;
  const cMap = createCanvas2D(size, size);
  const cRough = createCanvas2D(size, size);
  const cBump = createCanvas2D(size, size);
  if (!cMap || !cRough || !cBump) {
    cachedMicroCement = null;
    return null;
  }

  const gridA = buildNoiseGrid(32, 67101);
  const gridB = buildNoiseGrid(64, 67102);
  const mapImg = cMap.ctx.createImageData(size, size);
  const roughImg = cRough.ctx.createImageData(size, size);
  const bumpImg = cBump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 8;
      const v = (y / size) * 8;
      // 细腻暖灰建筑石材 / 威尼斯微水泥横向纹理与矿物砂感（提升外立面与室内质感，告别泥灰墙面）
      const trowel = fbmTile(gridA, 32, u * 0.52, v * 0.82, 3);
      const micro = fbmTile(gridB, 64, u * 4.2, v * 4.2, 3);
      const strata = Math.sin((v * 2.2 + trowel * 1.4) * Math.PI) * 0.5 + 0.5;
      const jointLine = y % 64 < 2 ? -6 : 0;

      const base = 232 + (trowel - 0.5) * 16 + (micro - 0.5) * 12 + (strata - 0.5) * 7 + jointLine;
      const r = Math.max(204, Math.min(252, Math.round(base + 5)));
      const g = Math.max(198, Math.min(247, Math.round(base + 1)));
      const b = Math.max(189, Math.min(240, Math.round(base - 6)));

      const rough = Math.max(198, Math.min(248, Math.round(226 + (0.5 - trowel) * 18 + (micro - 0.5) * 18)));
      const bump = Math.max(68, Math.min(208, Math.round(128 + (trowel - 0.5) * 48 + (micro - 0.5) * 44 + jointLine * 2)));

      const i = (y * size + x) * 4;
      mapImg.data[i] = r;
      mapImg.data[i + 1] = g;
      mapImg.data[i + 2] = b;
      mapImg.data[i + 3] = 255;

      roughImg.data[i] = roughImg.data[i + 1] = roughImg.data[i + 2] = rough;
      roughImg.data[i + 3] = 255;

      bumpImg.data[i] = bumpImg.data[i + 1] = bumpImg.data[i + 2] = bump;
      bumpImg.data[i + 3] = 255;
    }
  }

  cMap.ctx.putImageData(mapImg, 0, 0);
  cRough.ctx.putImageData(roughImg, 0, 0);
  cBump.ctx.putImageData(bumpImg, 0, 0);

  cachedMicroCement = {
    map: finalizeTexture(cMap.canvas, 0.58, 0.58, true),
    roughnessMap: finalizeTexture(cRough.canvas, 0.58, 0.58, false),
    bumpMap: finalizeTexture(cBump.canvas, 0.58, 0.58, false),
  };
  return cachedMicroCement;
}

function buildWidePlankWoodSet(opts: {
  seed: number;
  baseRgb: [number, number, number];
  grainDarken: number;
  baseRoughness: number;
  repeat: [number, number];
}): LuxuryPbrTextureSet | null {
  const size = 512;
  const cMap = createCanvas2D(size, size);
  const cRough = createCanvas2D(size, size);
  const cBump = createCanvas2D(size, size);
  if (!cMap || !cRough || !cBump) return null;

  const rand = makeSeededRandom(opts.seed);
  const grid = buildNoiseGrid(64, opts.seed + 7);
  const plankCount = 6;
  const plankW = size / plankCount;
  const plankMeta = Array.from({ length: plankCount }, () => ({
    toneShift: (rand() - 0.5) * 26,
    jointY: Math.floor(rand() * size),
    phase: rand() * 18,
    roughShift: (rand() - 0.5) * 22,
  }));

  const mapImg = cMap.ctx.createImageData(size, size);
  const roughImg = cRough.ctx.createImageData(size, size);
  const bumpImg = cBump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const pIdx = Math.min(plankCount - 1, Math.floor(x / plankW));
      const meta = plankMeta[pIdx];
      const localX = x - pIdx * plankW;
      const distEdgeX = Math.min(localX, plankW - 1 - localX);
      const distJointY = Math.min(
        Math.abs(y - meta.jointY),
        size - Math.abs(y - meta.jointY),
      );

      // 宽板实木倒角拼缝（纵向主缝 + 错峰端头缝）
      const seamX = distEdgeX < 2.2 ? (2.2 - distEdgeX) / 2.2 : 0;
      const seamY = distJointY < 1.8 ? (1.8 - distJointY) / 1.8 : 0;
      const seam = Math.max(seamX, seamY * 0.88);

      // 真实宽板胡桃木/橡木年轮与纤维纹理
      const u = (x / size) * 10 + meta.phase;
      const v = (y / size) * 2.2 + meta.phase * 0.35;
      const warp = fbmTile(grid, 64, u * 0.55, v * 0.85, 3);
      const rings = Math.sin((localX * 0.24 + warp * 9.5) * Math.PI * 0.5) * 0.5 + 0.5;
      const fiber = fbmTile(grid, 64, u * 3.2, v * 0.6, 3);
      const grain = (rings * 0.58 + fiber * 0.42 - 0.5) * opts.grainDarken;

      // 板端头两侧自然深浅错色
      const boardSegShift = y > meta.jointY ? 5 : -5;
      const tone = meta.toneShift + boardSegShift + grain - seam * 56;

      const r = Math.max(32, Math.min(242, Math.round(opts.baseRgb[0] + tone)));
      const g = Math.max(26, Math.min(228, Math.round(opts.baseRgb[1] + tone * 0.84)));
      const b = Math.max(20, Math.min(206, Math.round(opts.baseRgb[2] + tone * 0.66)));

      // 半哑丝光实木漆面（低粗糙度 0.34..0.48，木缝更哑，自然倒映 2700K 暖光）
      const rough = Math.max(
        76,
        Math.min(235, Math.round(opts.baseRoughness + meta.roughShift + (0.5 - rings) * 22 + seam * 96)),
      );
      const bump = Math.max(
        24,
        Math.min(220, Math.round(134 + (rings - 0.5) * 34 + (fiber - 0.5) * 26 - seam * 92)),
      );

      const i = (y * size + x) * 4;
      mapImg.data[i] = r;
      mapImg.data[i + 1] = g;
      mapImg.data[i + 2] = b;
      mapImg.data[i + 3] = 255;

      roughImg.data[i] = roughImg.data[i + 1] = roughImg.data[i + 2] = rough;
      roughImg.data[i + 3] = 255;

      bumpImg.data[i] = bumpImg.data[i + 1] = bumpImg.data[i + 2] = bump;
      bumpImg.data[i + 3] = 255;
    }
  }

  cMap.ctx.putImageData(mapImg, 0, 0);
  cRough.ctx.putImageData(roughImg, 0, 0);
  cBump.ctx.putImageData(bumpImg, 0, 0);

  return {
    map: finalizeTexture(cMap.canvas, opts.repeat[0], opts.repeat[1], true),
    roughnessMap: finalizeTexture(cRough.canvas, opts.repeat[0], opts.repeat[1], false),
    bumpMap: finalizeTexture(cBump.canvas, opts.repeat[0], opts.repeat[1], false),
  };
}

/** 基于已缓存离屏画布零开销克隆材质独立的 Texture 包装（支持单实例 dispose，0 重绘开销） */
export function cloneLuxuryPbrTextureSet(
  src: LuxuryPbrTextureSet | null,
): LuxuryPbrTextureSet | null {
  if (!src) return null;
  const cloneOne = (t: THREE.CanvasTexture): THREE.CanvasTexture => {
    const c = t.clone();
    c.needsUpdate = true;
    return c;
  };
  return {
    map: cloneOne(src.map),
    roughnessMap: cloneOne(src.roughnessMap),
    bumpMap: cloneOne(src.bumpMap),
  };
}

/**
 * 2. 浅胡桃宽板实木地板 PBR（客餐厅 / 过道）：
 * 柔和暖胡桃木色 + 细腻拼缝 + 丝光低粗糙度，自然承接室内 2700K 暖光反光（对标参考 1/2）。
 */
export function getWalnutWidePlankFloorTextures(): LuxuryPbrTextureSet | null {
  if (cachedWalnutPlank !== undefined) return cachedWalnutPlank;
  cachedWalnutPlank = buildWidePlankWoodSet({
    seed: 67111,
    baseRgb: [168, 134, 102],
    grainDarken: 38,
    baseRoughness: 102, // ~0.40 丝光暖木反光
    repeat: [0.56, 0.56],
  });
  return cachedWalnutPlank;
}

/**
 * 2b. 卧室浅橡胡桃实木宽板 PBR（主卧 / 次卧 / 书房）：
 * 较客餐厅略温润浅调，赤足木质感细腻柔和。
 */
export function getBedroomOakPlankFloorTextures(): LuxuryPbrTextureSet | null {
  if (cachedBedroomOakPlank !== undefined) return cachedBedroomOakPlank;
  cachedBedroomOakPlank = buildWidePlankWoodSet({
    seed: 67119,
    baseRgb: [182, 150, 118],
    grainDarken: 34,
    baseRoughness: 112,
    repeat: [0.62, 0.62],
  });
  return cachedBedroomOakPlank;
}

/**
 * 3. 卡拉拉白大理石纹 PBR（厨卫地坪 / 岛台台面 / 咖啡茶几 / 防溅墙）：
 * 温润暖白石底 + 斜向多层灰金矿脉 + 抛光低粗糙度。
 */
export function getCarraraMarbleTextures(): LuxuryPbrTextureSet | null {
  if (cachedCarraraMarble !== undefined) return cachedCarraraMarble;
  const size = 512;
  const cMap = createCanvas2D(size, size);
  const cRough = createCanvas2D(size, size);
  const cBump = createCanvas2D(size, size);
  if (!cMap || !cRough || !cBump) {
    cachedCarraraMarble = null;
    return null;
  }

  const gridA = buildNoiseGrid(64, 67131);
  const gridB = buildNoiseGrid(64, 67137);
  const mapImg = cMap.ctx.createImageData(size, size);
  const roughImg = cRough.ctx.createImageData(size, size);
  const bumpImg = cBump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 5;
      const v = (y / size) * 5;
      const turb = fbmTile(gridA, 64, u * 1.15, v * 1.15, 4);
      const fine = fbmTile(gridB, 64, u * 3.1, v * 3.1, 3);

      // 主脉 + 次脉 + 微雾晕
      const primary = Math.pow(1 - Math.abs(Math.sin((u * 0.9 + v * 0.7 + turb * 3.1) * Math.PI)), 7);
      const secondary = Math.pow(1 - Math.abs(Math.sin((u * 1.7 - v * 1.1 + fine * 2.5) * Math.PI)), 10);
      const cloud = (turb - 0.5) * 16;

      // 轻微大板地砖拼缝（仅 2×2 大板）
      const tileEdgeX = Math.min(x % 256, 255 - (x % 256));
      const tileEdgeY = Math.min(y % 256, 255 - (y % 256));
      const grout = tileEdgeX < 1.5 || tileEdgeY < 1.5 ? 1 : 0;

      const vein = Math.min(1, primary * 0.68 + secondary * 0.42);
      const baseR = 237 + cloud - vein * 58 - grout * 24;
      const baseG = 233 + cloud - vein * 61 - grout * 24;
      const baseB = 226 + cloud - vein * 66 - grout * 25;

      const rough = Math.max(54, Math.min(198, Math.round(74 + vein * 46 + (fine - 0.5) * 20 + grout * 92)));
      const bump = Math.max(48, Math.min(200, Math.round(132 - vein * 18 - grout * 68 + (fine - 0.5) * 14)));

      const i = (y * size + x) * 4;
      mapImg.data[i] = Math.max(120, Math.min(250, Math.round(baseR)));
      mapImg.data[i + 1] = Math.max(116, Math.min(246, Math.round(baseG)));
      mapImg.data[i + 2] = Math.max(110, Math.min(240, Math.round(baseB)));
      mapImg.data[i + 3] = 255;

      roughImg.data[i] = roughImg.data[i + 1] = roughImg.data[i + 2] = rough;
      roughImg.data[i + 3] = 255;

      bumpImg.data[i] = bumpImg.data[i + 1] = bumpImg.data[i + 2] = bump;
      bumpImg.data[i + 3] = 255;
    }
  }

  cMap.ctx.putImageData(mapImg, 0, 0);
  cRough.ctx.putImageData(roughImg, 0, 0);
  cBump.ctx.putImageData(bumpImg, 0, 0);

  cachedCarraraMarble = {
    map: finalizeTexture(cMap.canvas, 0.72, 0.72, true),
    roughnessMap: finalizeTexture(cRough.canvas, 0.72, 0.72, false),
    bumpMap: finalizeTexture(cBump.canvas, 0.72, 0.72, false),
  };
  return cachedCarraraMarble;
}

/**
 * 4. 深胡桃木竖向格栅护墙板 PBR（主卧床头背景墙 / 客餐厅重点木饰面）：
 * 立体纵槽阴影 + 温暖胡桃木脊高光（对标参考 1 frame-05 床头胡桃木格栅）。
 */
export function getWalnutFlutedPanelTextures(): LuxuryPbrTextureSet | null {
  if (cachedWalnutFluted !== undefined) return cachedWalnutFluted;
  const size = 512;
  const cMap = createCanvas2D(size, size);
  const cRough = createCanvas2D(size, size);
  const cBump = createCanvas2D(size, size);
  if (!cMap || !cRough || !cBump) {
    cachedWalnutFluted = null;
    return null;
  }

  const grid = buildNoiseGrid(64, 67153);
  const slatCount = 16;
  const slatW = size / slatCount;
  const mapImg = cMap.ctx.createImageData(size, size);
  const roughImg = cRough.ctx.createImageData(size, size);
  const bumpImg = cBump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sIdx = Math.floor(x / slatW);
      const localU = (x % slatW) / slatW; // 0..1 within one flute slat
      // 凹槽占 24%（深阴影缝），凸木条占 76%（微圆弧倒角立体感）
      let profile = 0;
      if (localU > 0.12 && localU < 0.88) {
        const inner = (localU - 0.12) / 0.76; // 0..1 across slat top
        const bevel = Math.min(1, Math.min(inner, 1 - inner) * 6.5);
        profile = 0.25 + 0.75 * bevel;
      }

      const grain = fbmTile(grid, 64, sIdx * 2.3 + localU * 0.9, (y / size) * 4.5, 3);
      const slatVar = ((sIdx * 37) % 11) - 5;

      // 深胡桃木色调 + 凹槽深棕影
      const shade = 0.26 + 0.74 * profile;
      const gShift = (grain - 0.5) * 26 + slatVar * 1.8;
      const r = Math.max(18, Math.min(176, Math.round((118 + gShift) * shade)));
      const g = Math.max(12, Math.min(132, Math.round((80 + gShift * 0.76) * shade)));
      const b = Math.max(8, Math.min(98, Math.round((52 + gShift * 0.56) * shade)));

      // 哑光木蜡油开放漆胡桃木粗糙度（高光克制 0.80..0.96，杜绝床头强暖光直射下的刺眼塑料高光过曝）
      const rough = Math.max(202, Math.min(246, Math.round(238 - profile * 28 + (0.5 - grain) * 16)));
      const bump = Math.max(20, Math.min(238, Math.round(32 + profile * 192 + (grain - 0.5) * 16)));

      const i = (y * size + x) * 4;
      mapImg.data[i] = r;
      mapImg.data[i + 1] = g;
      mapImg.data[i + 2] = b;
      mapImg.data[i + 3] = 255;

      roughImg.data[i] = roughImg.data[i + 1] = roughImg.data[i + 2] = rough;
      roughImg.data[i + 3] = 255;

      bumpImg.data[i] = bumpImg.data[i + 1] = bumpImg.data[i + 2] = bump;
      bumpImg.data[i + 3] = 255;
    }
  }

  cMap.ctx.putImageData(mapImg, 0, 0);
  cRough.ctx.putImageData(roughImg, 0, 0);
  cBump.ctx.putImageData(bumpImg, 0, 0);

  cachedWalnutFluted = {
    map: finalizeTexture(cMap.canvas, 1, 1, true),
    roughnessMap: finalizeTexture(cRough.canvas, 1, 1, false),
    bumpMap: finalizeTexture(cBump.canvas, 1, 1, false),
  };
  return cachedWalnutFluted;
}

/**
 * 5. 高定质感亚麻织物 PBR（沙发 / 抱枕 / 床品 / 垂帘）：
 * 清晰经纬粗纺亚麻纹理，柔和高光漫反射。
 */
export function getLuxuryLinenFabricTextures(): LuxuryPbrTextureSet | null {
  if (cachedLinenWeave !== undefined) return cachedLinenWeave;
  const size = 128;
  const cMap = createCanvas2D(size, size);
  const cRough = createCanvas2D(size, size);
  const cBump = createCanvas2D(size, size);
  if (!cMap || !cRough || !cBump) {
    cachedLinenWeave = null;
    return null;
  }

  const rand = makeSeededRandom(67171);
  const mapImg = cMap.ctx.createImageData(size, size);
  const roughImg = cRough.ctx.createImageData(size, size);
  const bumpImg = cBump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin(x * 1.55) * 0.5 + 0.5;
      const weft = Math.sin(y * 1.55) * 0.5 + 0.5;
      const checker = ((x >> 1) + (y >> 1)) & 1;
      const weave = checker ? warp * 0.65 + weft * 0.35 : weft * 0.65 + warp * 0.35;
      const fuzz = (rand() - 0.5) * 14;
      const v = Math.max(185, Math.min(248, Math.round(216 + (weave - 0.5) * 28 + fuzz)));
      const rVal = Math.max(205, Math.min(250, Math.round(230 - (weave - 0.5) * 18)));
      const bVal = Math.max(60, Math.min(210, Math.round(128 + (weave - 0.5) * 86 + fuzz * 1.2)));

      const i = (y * size + x) * 4;
      mapImg.data[i] = v;
      mapImg.data[i + 1] = v - 2;
      mapImg.data[i + 2] = v - 5;
      mapImg.data[i + 3] = 255;

      roughImg.data[i] = roughImg.data[i + 1] = roughImg.data[i + 2] = rVal;
      roughImg.data[i + 3] = 255;

      bumpImg.data[i] = bumpImg.data[i + 1] = bumpImg.data[i + 2] = bVal;
      bumpImg.data[i + 3] = 255;
    }
  }

  cMap.ctx.putImageData(mapImg, 0, 0);
  cRough.ctx.putImageData(roughImg, 0, 0);
  cBump.ctx.putImageData(bumpImg, 0, 0);

  cachedLinenWeave = {
    map: finalizeTexture(cMap.canvas, 4, 4, true),
    roughnessMap: finalizeTexture(cRough.canvas, 4, 4, false),
    bumpMap: finalizeTexture(cBump.canvas, 4, 4, false),
  };
  return cachedLinenWeave;
}

/**
 * 6. 莫兰迪高定抽象艺术挂画 Canvas 贴图（对标参考 1 frame-03 / frame-04 / frame-07）
 */
export function getMorandiArtworkTexture(variant: 0 | 1 | 2): THREE.CanvasTexture | null {
  if (cachedArtworks.has(variant)) return cachedArtworks.get(variant) ?? null;
  const res = createCanvas2D(384, 512);
  if (!res) {
    cachedArtworks.set(variant, null);
    return null;
  }
  const { canvas, ctx } = res;

  // 温润米白亚麻画布底色 + 内衬留白
  ctx.fillStyle = '#ece5d9';
  ctx.fillRect(0, 0, 384, 512);
  ctx.fillStyle = '#e3d9c8';
  ctx.fillRect(28, 34, 328, 444);

  if (variant === 0) {
    // 莫兰迪赤陶 + 炭墨 + 燕麦几何构图（参考 1 走廊/客厅画风）
    ctx.fillStyle = '#b97b52';
    ctx.beginPath();
    ctx.ellipse(125, 345, 92, 118, -0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#2c2926';
    ctx.beginPath();
    ctx.roundRect(218, 92, 108, 224, 46);
    ctx.fill();

    ctx.fillStyle = '#d3b28e';
    ctx.beginPath();
    ctx.ellipse(238, 355, 86, 102, 0.18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f2ece2';
    ctx.beginPath();
    ctx.ellipse(165, 208, 86, 116, 0.12, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(42, 36, 32, 0.72)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(64, 152);
    ctx.bezierCurveTo(154, 116, 268, 232, 304, 396);
    ctx.stroke();
  } else if (variant === 1) {
    // 暖赭石 + 奶油抽象云块（参考 1 餐厅画风）
    ctx.fillStyle = '#c89267';
    ctx.beginPath();
    ctx.roundRect(42, 62, 182, 238, 34);
    ctx.fill();

    ctx.fillStyle = '#9c6644';
    ctx.beginPath();
    ctx.roundRect(148, 202, 194, 244, 42);
    ctx.fill();

    ctx.fillStyle = '#e7d7c2';
    ctx.beginPath();
    ctx.ellipse(252, 156, 86, 94, 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#404c42';
    ctx.beginPath();
    ctx.ellipse(116, 368, 68, 82, -0.25, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // 墨绿松林 + 琥珀极简弧线（主卧/过厅画风）
    ctx.fillStyle = '#38463b';
    ctx.beginPath();
    ctx.arc(192, 264, 132, Math.PI, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#c89e74';
    ctx.beginPath();
    ctx.ellipse(226, 336, 96, 108, 0.14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#efe8dc';
    ctx.beginPath();
    ctx.arc(138, 186, 56, 0, Math.PI * 2);
    ctx.fill();
  }

  // 细腻画布颗粒叠加
  const rand = makeSeededRandom(67200 + variant * 19);
  ctx.fillStyle = 'rgba(40, 32, 24, 0.035)';
  for (let i = 0; i < 420; i++) {
    ctx.fillRect(rand() * 384, rand() * 512, 2, 2);
  }

  const tex = finalizeTexture(canvas, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  cachedArtworks.set(variant, tex);
  return tex;
}

/**
 * 7. 家具底部极轻量柔和落地接触阴影（Contact AO）贴图（128px，0 GPU 后处理开销）
 */
export function getContactShadowTexture(): THREE.CanvasTexture | null {
  if (cachedContactShadow !== undefined) return cachedContactShadow;
  const size = 128;
  const res = createCanvas2D(size, size);
  if (!res) {
    cachedContactShadow = null;
    return null;
  }
  const { canvas, ctx } = res;
  ctx.clearRect(0, 0, size, size);

  // 圆角柔和羽化接触影：贴合矩形与弧形家具底盘
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0.0, 'rgba(10, 8, 6, 0.68)');
  grad.addColorStop(0.45, 'rgba(12, 9, 7, 0.48)');
  grad.addColorStop(0.75, 'rgba(14, 11, 8, 0.16)');
  grad.addColorStop(1.0, 'rgba(14, 11, 8, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = finalizeTexture(canvas, 1, 1, false);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  cachedContactShadow = tex;
  return tex;
}

/**
 * 8. 蓝调暮色窗外渐变景深贴图（对标参考 2 蓝调暮色冷外景 × 2700K 暖金室内强冷暖对比）
 */
export function getBlueHourTwilightTexture(): THREE.CanvasTexture | null {
  if (cachedTwilightSky !== undefined) return cachedTwilightSky;
  const res = createCanvas2D(256, 256);
  if (!res) {
    cachedTwilightSky = null;
    return null;
  }
  const { canvas, ctx } = res;

  const sky = ctx.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0.0, '#10213d'); // 深钴蓝暮夜天顶
  sky.addColorStop(0.38, '#23426e'); // 蓝调暮色主调
  sky.addColorStop(0.68, '#466894'); // 暮光过渡蓝灰
  sky.addColorStop(0.84, '#8d8da4'); // 地平线冷紫淡金余晖
  sky.addColorStop(1.0, '#1b2638'); // 远景剪影底
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 256, 256);

  // 远景极柔和城市天际线剪影与点点微光（自然透窗而不抢戏）
  const rand = makeSeededRandom(67303);
  ctx.fillStyle = 'rgba(14, 22, 36, 0.74)';
  for (let bx = 0; bx < 256; ) {
    const bw = 12 + Math.floor(rand() * 24);
    const bh = 22 + Math.floor(rand() * 44);
    ctx.fillRect(bx, 256 - bh, bw - 2, bh);
    bx += bw;
  }
  for (let i = 0; i < 36; i++) {
    const wx = Math.floor(rand() * 252);
    const wy = 204 + Math.floor(rand() * 44);
    ctx.fillStyle = rand() > 0.35 ? 'rgba(255, 222, 168, 0.55)' : 'rgba(176, 206, 245, 0.42)';
    ctx.fillRect(wx, wy, 2, 2);
  }

  const tex = finalizeTexture(canvas, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  cachedTwilightSky = tex;
  return tex;
}

/**
 * 9. 内凹圆角回字形灯槽柔和洗顶反射贴图（256px，同时用于 map 与 emissiveMap）：
 * 沿圆角边缘形成真实 2700K 隐形反光灯槽余晖渐变，中心过渡至净润通透的哑光暖白石膏肌理，
 * 彻底消除向下法线在夜间发棕发脏的问题，且 0 GPU 后处理开销。
 */
export function getRecessedCofferWashTexture(): THREE.CanvasTexture | null {
  if (cachedCofferWash !== undefined) return cachedCofferWash;
  const size = 256;
  const res = createCanvas2D(size, size);
  if (!res) {
    cachedCofferWash = null;
    return null;
  }
  const { canvas, ctx } = res;
  const img = ctx.createImageData(size, size);
  const grid = buildNoiseGrid(24, 67701);

  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const py = Math.abs(v - 0.5);
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const px = Math.abs(u - 0.5);

      // 圆角矩形内距离（r = 0.12），让 2700K 洗顶亮带严格沿圆角灯槽四周柔顺包覆
      const cr = 0.12;
      const bx = 0.5 - cr;
      const by = 0.5 - cr;
      const qx = px - bx;
      const qy = py - by;
      const signedDist =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cr;
      const inset = Math.max(0, -signedDist);

      // 外沿 0..0.26 为灯槽向上漫射洗顶高光带，平滑余弦衰减至净白中心石膏
      const rimGlow = Math.exp(-inset * 8.8);
      const midBounce = Math.exp(-inset * 2.6) * 0.34;
      const grain = (fbmTile(grid, 24, u * 10, v * 10, 3) - 0.5) * 6.5;

      // 中心净润暖白石膏 (#e9e4dc) → 槽边柔暖 2700K 反光 (#fff2d8)
      const r = Math.min(255, Math.max(0, Math.round(226 + midBounce * 18 + rimGlow * 29 + grain)));
      const g = Math.min(255, Math.max(0, Math.round(220 + midBounce * 15 + rimGlow * 21 + grain * 0.96)));
      const b = Math.min(255, Math.max(0, Math.round(211 + midBounce * 9 + rimGlow * 5 + grain * 0.9)));

      const idx = (y * size + x) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = finalizeTexture(canvas, 1, 1, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  cachedCofferWash = tex;
  return tex;
}

/**
 * 10. 一体化边吊与平顶专用细腻哑光暖白石膏漆肌理（256px，无脏斑、通透克制）
 */
export function getGypsumPlasterCeilingTexture(): THREE.CanvasTexture | null {
  if (cachedGypsumPlaster !== undefined) return cachedGypsumPlaster;
  const size = 256;
  const res = createCanvas2D(size, size);
  if (!res) {
    cachedGypsumPlaster = null;
    return null;
  }
  const { canvas, ctx } = res;
  const img = ctx.createImageData(size, size);
  const grid = buildNoiseGrid(32, 67709);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n = fbmTile(grid, 32, u * 12, v * 12, 3);
      const delta = (n - 0.5) * 9;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.min(255, Math.max(0, Math.round(240 + delta)));
      img.data[idx + 1] = Math.min(255, Math.max(0, Math.round(236 + delta * 0.96)));
      img.data[idx + 2] = Math.min(255, Math.max(0, Math.round(230 + delta * 0.9)));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = finalizeTexture(canvas, 3.2, 3.2, true);
  cachedGypsumPlaster = tex;
  return tex;
}

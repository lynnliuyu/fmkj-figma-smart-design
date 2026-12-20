import * as THREE from 'three';

export interface LuxuryPbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const clampByte = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

function makeSeededRandom(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function createCanvas2D(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

function finalizeTexture(canvas: HTMLCanvasElement, rx: number, ry: number, isColor: boolean, clampEdge = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildNoiseGrid(size: number, seed: number): Float32Array {
  const rand = makeSeededRandom(seed), g = new Float32Array(size * size);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  return g;
}

function sampleTileNoise(grid: Float32Array, size: number, u: number, v: number): number {
  const x = ((u % size) + size) % size, y = ((v % size) + size) % size;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = (x0 + 1) % size, y1 = (y0 + 1) % size;
  const fx = x - x0, fy = y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const n0 = grid[y0 * size + x0] + (grid[y0 * size + x1] - grid[y0 * size + x0]) * sx;
  const n1 = grid[y1 * size + x0] + (grid[y1 * size + x1] - grid[y1 * size + x0]) * sx;
  return n0 + (n1 - n0) * sy;
}

function fbmTile(grid: Float32Array, size: number, u: number, v: number, octaves = 4): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += sampleTileNoise(grid, size, u * freq, v * freq) * amp;
    norm += amp; amp *= 0.5; freq *= 2;
  }
  return sum / norm;
}

function buildPbrTextureSet(
  size: number, rx: number, ry: number,
  samplePixel: (x: number, y: number, out: [number, number, number, number, number]) => void,
): LuxuryPbrTextureSet | null {
  const cMap = createCanvas2D(size, size), cRough = createCanvas2D(size, size), cBump = createCanvas2D(size, size);
  if (!cMap || !cRough || !cBump) return null;
  const mapImg = cMap.ctx.createImageData(size, size);
  const roughImg = cRough.ctx.createImageData(size, size);
  const bumpImg = cBump.ctx.createImageData(size, size);
  const px: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      samplePixel(x, y, px);
      const i = (y * size + x) * 4;
      mapImg.data[i] = px[0]; mapImg.data[i + 1] = px[1]; mapImg.data[i + 2] = px[2]; mapImg.data[i + 3] = 255;
      roughImg.data[i] = roughImg.data[i + 1] = roughImg.data[i + 2] = px[3]; roughImg.data[i + 3] = 255;
      bumpImg.data[i] = bumpImg.data[i + 1] = bumpImg.data[i + 2] = px[4]; bumpImg.data[i + 3] = 255;
    }
  }
  cMap.ctx.putImageData(mapImg, 0, 0); cRough.ctx.putImageData(roughImg, 0, 0); cBump.ctx.putImageData(bumpImg, 0, 0);
  return {
    map: finalizeTexture(cMap.canvas, rx, ry, true),
    roughnessMap: finalizeTexture(cRough.canvas, rx, ry, false),
    bumpMap: finalizeTexture(cBump.canvas, rx, ry, false),
  };
}

let cachedMicroCement: LuxuryPbrTextureSet | null | undefined;
let cachedWalnutPlank: LuxuryPbrTextureSet | null | undefined;
let cachedBedroomOakPlank: LuxuryPbrTextureSet | null | undefined;
let cachedCarraraMarble: LuxuryPbrTextureSet | null | undefined;
let cachedSeamlessStoneCounter: LuxuryPbrTextureSet | null | undefined;
let cachedWalnutFluted: LuxuryPbrTextureSet | null | undefined;
let cachedLinenWeave: LuxuryPbrTextureSet | null | undefined;
let cachedContactShadow: THREE.CanvasTexture | null | undefined;
let cachedTwilightSky: THREE.CanvasTexture | null | undefined;
let cachedCofferWash: THREE.CanvasTexture | null | undefined;
let cachedDownlightCupHalo: THREE.CanvasTexture | null | undefined;
let cachedGypsumPlaster: THREE.CanvasTexture | null | undefined;
const cachedArtworks = new Map<number, THREE.CanvasTexture | null>();

export function getWarmMicroCementWallTextures(): LuxuryPbrTextureSet | null {
  if (cachedMicroCement !== undefined) return cachedMicroCement;
  // Issue #781: 512px crisp fine-troweled warm limestone / micro-cement plaster (zero horizontal stripe banding or muddy low-res blobs)
  const size = 512, gridA = buildNoiseGrid(32, 67101), gridB = buildNoiseGrid(64, 67102), gridC = buildNoiseGrid(128, 67109);
  return (cachedMicroCement = buildPbrTextureSet(size, 0.82, 0.82, (x, y, out) => {
    const u = (x / size) * 8, v = (y / size) * 8;
    const trowel = fbmTile(gridA, 32, u * 0.58 + v * 0.14, v * 0.64 - u * 0.12, 3);
    const finePlaster = fbmTile(gridB, 64, u * 2.8, v * 2.8, 3);
    const mineralGrain = fbmTile(gridC, 128, u * 8.5, v * 8.5, 2);
    const base = 234 + (trowel - 0.5) * 9.5 + (finePlaster - 0.5) * 7.5 + (mineralGrain - 0.5) * 6.5;
    out[0] = clampByte(base + 4, 212, 250);
    out[1] = clampByte(base + 1, 207, 246);
    out[2] = clampByte(base - 5, 198, 239);
    out[3] = clampByte(228 + (0.5 - trowel) * 12 + (mineralGrain - 0.5) * 16, 206, 246);
    out[4] = clampByte(128 + (trowel - 0.5) * 26 + (finePlaster - 0.5) * 32 + (mineralGrain - 0.5) * 34, 84, 184);
  }));
}

function buildWidePlankWoodSet(opts: {
  seed: number; baseRgb: [number, number, number]; grainDarken: number; baseRoughness: number; repeat: [number, number];
}): LuxuryPbrTextureSet | null {
  const size = 512, plankCount = 6, plankW = size / plankCount;
  const rand = makeSeededRandom(opts.seed), grid = buildNoiseGrid(64, opts.seed + 7);
  const plankMeta = Array.from({ length: plankCount }, () => ({
    toneShift: (rand() - 0.5) * 26, jointY: Math.floor(rand() * size), phase: rand() * 18, roughShift: (rand() - 0.5) * 22,
  }));
  return buildPbrTextureSet(size, opts.repeat[0], opts.repeat[1], (x, y, out) => {
    const pIdx = Math.min(plankCount - 1, Math.floor(x / plankW)), meta = plankMeta[pIdx], localX = x - pIdx * plankW;
    const distEdgeX = Math.min(localX, plankW - 1 - localX);
    const distJointY = Math.min(Math.abs(y - meta.jointY), size - Math.abs(y - meta.jointY));
    const seam = Math.max(distEdgeX < 2.2 ? (2.2 - distEdgeX) / 2.2 : 0, (distJointY < 1.8 ? (1.8 - distJointY) / 1.8 : 0) * 0.88);
    const u = (x / size) * 10 + meta.phase, v = (y / size) * 2.2 + meta.phase * 0.35;
    const warp = fbmTile(grid, 64, u * 0.55, v * 0.85, 3);
    const rings = Math.sin((localX * 0.24 + warp * 9.5) * Math.PI * 0.5) * 0.5 + 0.5;
    const fiber = fbmTile(grid, 64, u * 3.2, v * 0.6, 3);
    const tone = meta.toneShift + (y > meta.jointY ? 5 : -5) + (rings * 0.58 + fiber * 0.42 - 0.5) * opts.grainDarken - seam * 56;
    out[0] = clampByte(opts.baseRgb[0] + tone, 32, 242);
    out[1] = clampByte(opts.baseRgb[1] + tone * 0.84, 26, 228);
    out[2] = clampByte(opts.baseRgb[2] + tone * 0.66, 20, 206);
    out[3] = clampByte(opts.baseRoughness + meta.roughShift + (0.5 - rings) * 22 + seam * 96, 76, 235);
    out[4] = clampByte(134 + (rings - 0.5) * 34 + (fiber - 0.5) * 26 - seam * 92, 24, 220);
  });
}

export function cloneLuxuryPbrTextureSet(src: LuxuryPbrTextureSet | null): LuxuryPbrTextureSet | null {
  if (!src) return null;
  const cloneOne = (t: THREE.CanvasTexture) => { const c = t.clone(); c.needsUpdate = true; return c; };
  return { map: cloneOne(src.map), roughnessMap: cloneOne(src.roughnessMap), bumpMap: cloneOne(src.bumpMap) };
}

export function getWalnutWidePlankFloorTextures(): LuxuryPbrTextureSet | null {
  if (cachedWalnutPlank !== undefined) return cachedWalnutPlank;
  return (cachedWalnutPlank = buildWidePlankWoodSet({ seed: 67111, baseRgb: [168, 134, 102], grainDarken: 38, baseRoughness: 102, repeat: [0.56, 0.56] }));
}

export function getBedroomOakPlankFloorTextures(): LuxuryPbrTextureSet | null {
  if (cachedBedroomOakPlank !== undefined) return cachedBedroomOakPlank;
  return (cachedBedroomOakPlank = buildWidePlankWoodSet({ seed: 67119, baseRgb: [182, 150, 118], grainDarken: 34, baseRoughness: 112, repeat: [0.62, 0.62] }));
}

export function getCarraraMarbleTextures(): LuxuryPbrTextureSet | null {
  if (cachedCarraraMarble !== undefined) return cachedCarraraMarble;
  const size = 512, gridA = buildNoiseGrid(64, 67131), gridB = buildNoiseGrid(64, 67137);
  return (cachedCarraraMarble = buildPbrTextureSet(size, 0.72, 0.72, (x, y, out) => {
    const u = (x / size) * 5, v = (y / size) * 5;
    const turb = fbmTile(gridA, 64, u * 1.15, v * 1.15, 4), fine = fbmTile(gridB, 64, u * 3.1, v * 3.1, 3);
    const primary = Math.pow(1 - Math.abs(Math.sin((u * 0.9 + v * 0.7 + turb * 3.1) * Math.PI)), 7);
    const secondary = Math.pow(1 - Math.abs(Math.sin((u * 1.7 - v * 1.1 + fine * 2.5) * Math.PI)), 10);
    const cloud = (turb - 0.5) * 16;
    const grout = Math.min(x % 256, 255 - (x % 256)) < 1.5 || Math.min(y % 256, 255 - (y % 256)) < 1.5 ? 1 : 0;
    const vein = Math.min(1, primary * 0.68 + secondary * 0.42);
    out[0] = clampByte(237 + cloud - vein * 58 - grout * 24, 120, 250);
    out[1] = clampByte(233 + cloud - vein * 61 - grout * 24, 116, 246);
    out[2] = clampByte(226 + cloud - vein * 66 - grout * 25, 110, 240);
    out[3] = clampByte(74 + vein * 46 + (fine - 0.5) * 20 + grout * 92, 54, 198);
    out[4] = clampByte(132 - vein * 18 - grout * 68 + (fine - 0.5) * 14, 48, 200);
  }));
}

export function getSeamlessStoneCounterTextures(): LuxuryPbrTextureSet | null {
  if (cachedSeamlessStoneCounter !== undefined) return cachedSeamlessStoneCounter;
  // Issue #781: Seamless sintered Calacatta stone slab for kitchen & bath countertops (ZERO tile grout lines!)
  const size = 512, gridA = buildNoiseGrid(64, 67811), gridB = buildNoiseGrid(64, 67819), gridC = buildNoiseGrid(128, 67829);
  return (cachedSeamlessStoneCounter = buildPbrTextureSet(size, 0.52, 0.52, (x, y, out) => {
    const u = (x / size) * 4, v = (y / size) * 4;
    const warp = fbmTile(gridA, 64, u * 0.95, v * 0.95, 4);
    const detail = fbmTile(gridB, 64, u * 2.6, v * 2.6, 3);
    const sparkle = fbmTile(gridC, 128, u * 7.2, v * 7.2, 2);
    const primaryVein = Math.pow(1 - Math.abs(Math.sin((u * 0.72 + v * 0.48 + warp * 2.6) * Math.PI)), 8);
    const wispyVein = Math.pow(1 - Math.abs(Math.sin((u * 1.35 - v * 0.82 + detail * 2.2) * Math.PI)), 12);
    const cloud = (warp - 0.5) * 11 + (sparkle - 0.5) * 4;
    const vein = Math.min(1, primaryVein * 0.52 + wispyVein * 0.34);
    out[0] = clampByte(241 + cloud - vein * 42, 168, 250);
    out[1] = clampByte(237 + cloud - vein * 45, 162, 246);
    out[2] = clampByte(230 + cloud - vein * 49, 154, 240);
    out[3] = clampByte(66 + vein * 34 + (detail - 0.5) * 14 + (sparkle - 0.5) * 10, 48, 128);
    out[4] = clampByte(130 - vein * 12 + (detail - 0.5) * 10 + (sparkle - 0.5) * 8, 96, 168);
  }));
}

export function getWalnutFlutedPanelTextures(): LuxuryPbrTextureSet | null {
  if (cachedWalnutFluted !== undefined) return cachedWalnutFluted;
  const size = 512, grid = buildNoiseGrid(64, 67153), slatW = size / 16;
  return (cachedWalnutFluted = buildPbrTextureSet(size, 1, 1, (x, y, out) => {
    const sIdx = Math.floor(x / slatW), localU = (x % slatW) / slatW;
    let profile = 0;
    if (localU > 0.12 && localU < 0.88) {
      const inner = (localU - 0.12) / 0.76;
      profile = 0.25 + 0.75 * Math.min(1, Math.min(inner, 1 - inner) * 6.5);
    }
    const grain = fbmTile(grid, 64, sIdx * 2.3 + localU * 0.9, (y / size) * 4.5, 3);
    const shade = 0.26 + 0.74 * profile, gShift = (grain - 0.5) * 26 + (((sIdx * 37) % 11) - 5) * 1.8;
    out[0] = clampByte((118 + gShift) * shade, 18, 176);
    out[1] = clampByte((80 + gShift * 0.76) * shade, 12, 132);
    out[2] = clampByte((52 + gShift * 0.56) * shade, 8, 98);
    out[3] = clampByte(238 - profile * 28 + (0.5 - grain) * 16, 202, 246);
    out[4] = clampByte(32 + profile * 192 + (grain - 0.5) * 16, 20, 238);
  }));
}

export function getLuxuryLinenFabricTextures(): LuxuryPbrTextureSet | null {
  if (cachedLinenWeave !== undefined) return cachedLinenWeave;
  const size = 128, rand = makeSeededRandom(67171);
  return (cachedLinenWeave = buildPbrTextureSet(size, 4, 4, (x, y, out) => {
    const warp = Math.sin(x * 1.55) * 0.5 + 0.5, weft = Math.sin(y * 1.55) * 0.5 + 0.5;
    const weave = (((x >> 1) + (y >> 1)) & 1) ? warp * 0.65 + weft * 0.35 : weft * 0.65 + warp * 0.35;
    const fuzz = (rand() - 0.5) * 14, v = clampByte(216 + (weave - 0.5) * 28 + fuzz, 185, 248);
    out[0] = v; out[1] = v - 2; out[2] = v - 5;
    out[3] = clampByte(230 - (weave - 0.5) * 18, 205, 250);
    out[4] = clampByte(128 + (weave - 0.5) * 86 + fuzz * 1.2, 60, 210);
  }));
}

export function getMorandiArtworkTexture(variant: 0 | 1 | 2): THREE.CanvasTexture | null {
  if (cachedArtworks.has(variant)) return cachedArtworks.get(variant) ?? null;
  const res = createCanvas2D(384, 512);
  if (!res) { cachedArtworks.set(variant, null); return null; }
  const { canvas, ctx } = res;
  const fillEllipse = (col: string, cx: number, cy: number, rx: number, ry: number, rot: number) => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); ctx.fill();
  };
  const fillRectR = (col: string, x: number, y: number, w: number, h: number, r: number) => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  };
  ctx.fillStyle = '#ece5d9'; ctx.fillRect(0, 0, 384, 512);
  ctx.fillStyle = '#e3d9c8'; ctx.fillRect(28, 34, 328, 444);
  if (variant === 0) {
    fillEllipse('#b97b52', 125, 345, 92, 118, -0.22);
    fillRectR('#2c2926', 218, 92, 108, 224, 46);
    fillEllipse('#d3b28e', 238, 355, 86, 102, 0.18);
    fillEllipse('#f2ece2', 165, 208, 86, 116, 0.12);
    ctx.strokeStyle = 'rgba(42, 36, 32, 0.72)'; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(64, 152); ctx.bezierCurveTo(154, 116, 268, 232, 304, 396); ctx.stroke();
  } else if (variant === 1) {
    fillRectR('#c89267', 42, 62, 182, 238, 34);
    fillRectR('#9c6644', 148, 202, 194, 244, 42);
    fillEllipse('#e7d7c2', 252, 156, 86, 94, 0.2);
    fillEllipse('#404c42', 116, 368, 68, 82, -0.25);
  } else {
    ctx.fillStyle = '#38463b'; ctx.beginPath(); ctx.arc(192, 264, 132, Math.PI, Math.PI * 2); ctx.fill();
    fillEllipse('#c89e74', 226, 336, 96, 108, 0.14);
    ctx.fillStyle = '#efe8dc'; ctx.beginPath(); ctx.arc(138, 186, 56, 0, Math.PI * 2); ctx.fill();
  }
  const rand = makeSeededRandom(67200 + variant * 19);
  ctx.fillStyle = 'rgba(40, 32, 24, 0.035)';
  for (let i = 0; i < 420; i++) ctx.fillRect(rand() * 384, rand() * 512, 2, 2);
  const tex = finalizeTexture(canvas, 1, 1, true, true);
  cachedArtworks.set(variant, tex);
  return tex;
}

export function getContactShadowTexture(): THREE.CanvasTexture | null {
  if (cachedContactShadow !== undefined) return cachedContactShadow;
  const res = createCanvas2D(128, 128);
  if (!res) return (cachedContactShadow = null);
  const { canvas, ctx } = res;
  ctx.clearRect(0, 0, 128, 128);
  const g = ctx.createRadialGradient(64, 64, 128 * 0.12, 64, 64, 64);
  for (const [p, c] of [[0, 'rgba(10, 8, 6, 0.68)'], [0.45, 'rgba(12, 9, 7, 0.48)'], [0.75, 'rgba(14, 11, 8, 0.16)'], [1, 'rgba(14, 11, 8, 0.0)']] as const) g.addColorStop(p, c);
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  return (cachedContactShadow = finalizeTexture(canvas, 1, 1, false, true));
}

export function getBlueHourTwilightTexture(): THREE.CanvasTexture | null {
  if (cachedTwilightSky !== undefined) return cachedTwilightSky;
  const res = createCanvas2D(256, 256);
  if (!res) return (cachedTwilightSky = null);
  const { canvas, ctx } = res;
  const sky = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [p, c] of [[0, '#10213d'], [0.38, '#23426e'], [0.68, '#466894'], [0.84, '#8d8da4'], [1, '#1b2638']] as const) sky.addColorStop(p, c);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 256, 256);
  const rand = makeSeededRandom(67303);
  ctx.fillStyle = 'rgba(14, 22, 36, 0.74)';
  for (let bx = 0; bx < 256;) { const bw = 12 + Math.floor(rand() * 24), bh = 22 + Math.floor(rand() * 44); ctx.fillRect(bx, 256 - bh, bw - 2, bh); bx += bw; }
  for (let i = 0; i < 36; i++) {
    const wx = Math.floor(rand() * 252), wy = 204 + Math.floor(rand() * 44);
    ctx.fillStyle = rand() > 0.35 ? 'rgba(255, 222, 168, 0.55)' : 'rgba(176, 206, 245, 0.42)';
    ctx.fillRect(wx, wy, 2, 2);
  }
  return (cachedTwilightSky = finalizeTexture(canvas, 1, 1, true, true));
}

export function getRecessedCofferWashTexture(): THREE.CanvasTexture | null {
  if (cachedCofferWash !== undefined) return cachedCofferWash;
  // Issue #781: 512px high-contrast indirect tray ceiling cove light-wash (warm incandescent perimeter lip -> softly shaded mineral center)
  const size = 512, res = createCanvas2D(size, size);
  if (!res) return (cachedCofferWash = null);
  const { canvas, ctx } = res, img = ctx.createImageData(size, size), grid = buildNoiseGrid(48, 67701);
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size, qy = Math.abs(v - 0.5) - 0.38;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size, qx = Math.abs(u - 0.5) - 0.38;
      const inset = Math.max(0, -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.12));
      // Subtle 1.5% crisp shadow reveal right inside the physical lip before the warm cove bounce peaks
      const lipShadow = inset < 0.014 ? 0.84 + (inset / 0.014) * 0.16 : 1;
      const hotRim = Math.exp(-Math.max(0, inset - 0.008) * 13.5);
      const midBounce = Math.exp(-inset * 4.4) * 0.44;
      const softFill = Math.exp(-inset * 1.9) * 0.12;
      const grain = (fbmTile(grid, 48, u * 14, v * 14, 3) - 0.5) * 4.2;
      const idx = (y * size + x) * 4;
      // Neutral-shaded mineral plaster coffer center -> luminous warm golden cove perimeter lip
      img.data[idx] = clampByte((118 + softFill * 22 + midBounce * 72 + hotRim * 112) * lipShadow + grain, 0, 255);
      img.data[idx + 1] = clampByte((116 + softFill * 20 + midBounce * 58 + hotRim * 92) * lipShadow + grain * 0.96, 0, 255);
      img.data[idx + 2] = clampByte((114 + softFill * 16 + midBounce * 34 + hotRim * 52) * lipShadow + grain * 0.9, 0, 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return (cachedCofferWash = finalizeTexture(canvas, 1, 1, true, true));
}

export function getDownlightCupHaloTexture(): THREE.CanvasTexture | null {
  if (cachedDownlightCupHalo !== undefined) return cachedDownlightCupHalo;
  // Issue #781: Restrained warm optical cup-edge soffit halo around recessed anti-glare downlights/spotlights
  const size = 128, res = createCanvas2D(size, size);
  if (!res) return (cachedDownlightCupHalo = null);
  const { canvas, ctx } = res;
  ctx.clearRect(0, 0, size, size);
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, size * 0.04, half, half, half);
  // Subtle luminous warm core transitioning smoothly across the anti-glare bezel onto the plaster soffit
  g.addColorStop(0.0, 'rgba(255, 240, 210, 0.92)');
  g.addColorStop(0.16, 'rgba(255, 224, 172, 0.72)');
  g.addColorStop(0.32, 'rgba(255, 206, 140, 0.36)');
  g.addColorStop(0.56, 'rgba(255, 194, 120, 0.11)');
  g.addColorStop(0.80, 'rgba(255, 186, 110, 0.025)');
  g.addColorStop(1.0, 'rgba(255, 180, 100, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return (cachedDownlightCupHalo = finalizeTexture(canvas, 1, 1, true, true));
}

export function getGypsumPlasterCeilingTexture(): THREE.CanvasTexture | null {
  if (cachedGypsumPlaster !== undefined) return cachedGypsumPlaster;
  const size = 256, res = createCanvas2D(size, size);
  if (!res) return (cachedGypsumPlaster = null);
  const { canvas, ctx } = res, img = ctx.createImageData(size, size), grid = buildNoiseGrid(32, 67709);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const d = (fbmTile(grid, 32, (x / size) * 12, v * 12, 3) - 0.5) * 9, idx = (y * size + x) * 4;
      img.data[idx] = clampByte(240 + d, 0, 255);
      img.data[idx + 1] = clampByte(236 + d * 0.96, 0, 255);
      img.data[idx + 2] = clampByte(230 + d * 0.9, 0, 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return (cachedGypsumPlaster = finalizeTexture(canvas, 3.2, 3.2, true));
}

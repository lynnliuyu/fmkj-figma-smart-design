import * as THREE from 'three';
import { smoothstep } from '../core/geometryUtils';

type AlphaStop = readonly [number, number];
type ColorStop = readonly [number, string];

function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts?: { clampEdge?: boolean; repeatS?: boolean; srgb?: boolean },
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  if (opts?.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  if (opts?.repeatS) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  } else if (opts?.clampEdge) {
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

const fillAlpha = (ctx: CanvasRenderingContext2D, g: CanvasGradient, stops: readonly AlphaStop[], w: number, h: number) => {
  for (const [p, a] of stops) g.addColorStop(p, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
};

const fillColor = (
  ctx: CanvasRenderingContext2D, g: CanvasGradient, stops: readonly ColorStop[],
  x: number, y: number, w: number, h: number,
) => {
  for (const [p, c] of stops) g.addColorStop(p, c);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
};

function makeDualGradTex(
  w: number, h: number, vStops: readonly AlphaStop[], hStops?: readonly AlphaStop[],
  opts?: { flipV?: boolean; horizontalPrimary?: boolean; clampEdge?: boolean },
): THREE.CanvasTexture | null {
  return makeCanvasTex(w, h, (ctx) => {
    const g1 = opts?.horizontalPrimary
      ? ctx.createLinearGradient(0, 0, w, 0)
      : opts?.flipV ? ctx.createLinearGradient(0, h, 0, 0) : ctx.createLinearGradient(0, 0, 0, h);
    fillAlpha(ctx, g1, vStops, w, h);
    if (hStops) {
      ctx.globalCompositeOperation = 'destination-in';
      const g2 = opts?.horizontalPrimary ? ctx.createLinearGradient(0, 0, 0, h) : ctx.createLinearGradient(0, 0, w, 0);
      fillAlpha(ctx, g2, hStops, w, h);
    }
  }, { clampEdge: opts?.clampEdge });
}

export const createRadialGlowTexture = () =>
  makeCanvasTex(128, 128, (ctx, w, h) =>
    fillAlpha(ctx, ctx.createRadialGradient(64, 64, 0, 64, 64, 64),
      [[0, 0.86], [0.15, 0.8], [0.32, 0.53], [0.55, 0.21], [0.76, 0.06], [0.92, 0.009], [1, 0]], w, h));

export const createBaseboardWashTexture = () =>
  makeDualGradTex(64, 128, [[0, 0.78], [0.32, 0.28], [0.75, 0.05], [1, 0]]);

export const createMoonlightTexture = () =>
  makeDualGradTex(128, 128, [[0, 0.82], [0.35, 0.42], [0.75, 0.12], [1, 0]], [[0, 0], [0.18, 1], [0.82, 1], [1, 0]]);

export const createHazardColumnTexture = () =>
  makeDualGradTex(32, 128, [[0, 0], [0.38, 0.28], [0.75, 0.72], [1, 0.96]]);

export const createSolarPatchTexture = () =>
  makeDualGradTex(256, 256, [[0, 0], [0.08, 0.92], [0.36, 0.62], [0.72, 0.22], [1, 0]], [[0, 0], [0.16, 0.88], [0.5, 1], [0.84, 0.88], [1, 0]]);

export const createSolarShaftTexture = () =>
  makeDualGradTex(256, 256, [[0, 0.12], [0.16, 0.84], [0.54, 0.36], [0.88, 0.08], [1, 0]], [[0, 0], [0.18, 0.86], [0.5, 1], [0.82, 0.86], [1, 0]]);

export const createLinearWashTexture = () =>
  makeDualGradTex(256, 128,
    Array.from({ length: 33 }, (_, i) => {
      const d = i / 32;
      return [d, (0.67 * Math.exp(-4.6 * d) + 0.21 * Math.exp(-1.9 * d)) * smoothstep(0, 0.045, d) * (1 - smoothstep(0.68, 1, d))] as const;
    }),
    [[0, 0], [0.045, 0.35], [0.13, 0.88], [0.3, 1], [0.7, 1], [0.87, 0.88], [0.955, 0.35], [1, 0]]);

export const createCoveBloomTexture = () =>
  makeDualGradTex(256, 64,
    [[0, 0], [0.3, 0.09], [0.45, 0.4], [0.5, 0.88], [0.55, 0.4], [0.7, 0.09], [1, 0]],
    [[0, 0], [0.04, 0.64], [0.12, 1], [0.88, 1], [0.96, 0.64], [1, 0]]);

export const createDownlightBeamTexture = () =>
  makeDualGradTex(16, 128, [[0, 0.45], [0.12, 0.32], [0.3, 0.19], [0.58, 0.074], [0.86, 0.016], [1, 0]]);

/** 将最多 6 张程序化 CanvasTexture 打包为 512×512 (2×3) 图集并在源纹理写入 userData.fxAtlasUv */
export function createSmartFxAtlasTexture(textures: ReadonlyArray<THREE.CanvasTexture | null>): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cols = 2, rows = 3, w = 512, h = 512, cellW = 256, cellH = 168, pad = 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  let packed = 0;
  for (let i = 0; i < Math.min(textures.length, cols * rows); i++) {
    const t = textures[i];
    const img = t?.image as HTMLCanvasElement | undefined;
    if (!t || !img) continue;
    const x = (i % cols) * cellW + pad, y = Math.floor(i / cols) * cellH + pad;
    const dw = cellW - pad * 2, dh = cellH - pad * 2;
    ctx.drawImage(img, x, y, dw, dh);
    const vTop = 1 - (y + 0.5) / h, vBot = 1 - (y + dh - 0.5) / h;
    t.userData.fxAtlasUv = [(x + 0.5) / w, vBot, (dw - 1) / w, vTop - vBot] as [number, number, number, number];
    packed += 1;
  }
  if (packed === 0) return null;
  // 底部预留 8px 区域（y=504..512）绘制 6×6 纯白块，供无贴图 AdditiveBlending 静态微光直接合批入加色图集
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(1, 505, 6, 6);
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
  atlas.userData.solidWhiteUv = [4 / w, 1 - 508 / h] as [number, number];
  atlas.needsUpdate = true;
  return atlas;
}

export function softenBeamSilhouette(material: THREE.MeshBasicMaterial) {
  material.forceSinglePass = true;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying float vBeamChord;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvBeamChord = dot(normalize(normalMatrix * normal), normalize(-mvPosition.xyz));',
    );
    shader.fragmentShader = `varying float vBeamChord;\n${shader.fragmentShader}`.replace(
      '#include <map_fragment>',
      '#include <map_fragment>\ndiffuseColor.a *= smoothstep(0.0, 0.92, abs(vBeamChord));',
    );
  };
  return material;
}

export const createArcTipFadeTexture = () =>
  makeDualGradTex(128, 16, [[0, 0], [0.16, 0.88], [0.5, 1], [0.84, 0.88], [1, 0]], undefined, { horizontalPrimary: true, clampEdge: true });

export const createWifiVeilFieldTexture = () =>
  makeCanvasTex(256, 256, (ctx, w, h) =>
    fillColor(ctx, ctx.createLinearGradient(0, 0, w, 0), [
      [0, 'rgba(255,255,255,0.92)'], [0.18, 'rgba(225,245,255,0.72)'], [0.55, 'rgba(180,230,255,0.42)'],
      [0.84, 'rgba(140,215,255,0.24)'], [0.94, 'rgba(180,232,255,0.34)'], [1, 'rgba(140,215,255,0)'],
    ], 0, 0, w, h), { clampEdge: true, srgb: false });

export function createTvCinemaTexture(): THREE.CanvasTexture | null {
  return makeCanvasTex(512, 288, (ctx) => {
    fillColor(ctx, ctx.createLinearGradient(0, 32, 0, 185), [[0, '#04121f'], [0.45, '#0b2f45'], [0.82, '#8a4618'], [1, '#ffae42']], 0, 0, 512, 288);
    ctx.save();
    ctx.beginPath();
    ctx.arc(218, 96, 62, 0, Math.PI * 2);
    const pg = ctx.createLinearGradient(156, 52, 278, 138);
    for (const [p, c] of [[0, '#f8d2a6'], [0.42, '#c97a46'], [0.76, '#1f2837'], [1, '#060c14']] as const) pg.addColorStop(p, c);
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(218, 96);
    ctx.rotate(-0.46);
    ctx.strokeStyle = 'rgba(246,214,174,0.55)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(0, 0, 128, 22, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    fillColor(ctx, ctx.createRadialGradient(318, 152, 4, 318, 152, 118),
      [[0, 'rgba(255,250,224,1)'], [0.22, 'rgba(255,174,62,0.85)'], [0.6, 'rgba(210,92,24,0.25)'], [1, 'rgba(0,0,0,0)']], 0, 32, 512, 224);
    fillColor(ctx, ctx.createLinearGradient(40, 0, 480, 0),
      [[0, 'rgba(56,189,248,0)'], [0.32, 'rgba(56,189,248,0.72)'], [0.62, 'rgba(255,244,214,0.95)'], [0.84, 'rgba(56,189,248,0.65)'], [1, 'rgba(56,189,248,0)']], 40, 150, 440, 5);
    ctx.fillStyle = '#08121c';
    ctx.beginPath();
    ctx.moveTo(0, 176);
    for (const [mx, my] of [[82, 156], [138, 140], [192, 162], [256, 154], [318, 160], [372, 146], [440, 130], [512, 148], [512, 178], [0, 178]]) ctx.lineTo(mx, my);
    ctx.closePath();
    ctx.fill();
    fillColor(ctx, ctx.createLinearGradient(0, 176, 0, 256), [[0, '#102230'], [1, '#040a11']], 0, 176, 512, 82);
    fillColor(ctx, ctx.createRadialGradient(318, 186, 6, 318, 214, 96),
      [[0, 'rgba(255,212,118,0.82)'], [0.45, 'rgba(218,114,34,0.36)'], [1, 'rgba(0,0,0,0)']], 0, 176, 512, 82);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 512, 32);
    ctx.fillRect(0, 256, 512, 32);
  });
}

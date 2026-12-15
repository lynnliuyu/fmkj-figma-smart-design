import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import {
  createAtmosphereBackdrop,
  type BackdropSurroundingsMood,
  type StudioBackdropController,
} from './atmosphereBackdrop3D';

export {
  createAtmosphereBackdrop as createStudioBackdrop,
  type BackdropSurroundingsMood,
  type StudioBackdropController,
};

export interface SandboxPedestalController {
  root: THREE.Group;
  pedestalTopY: number;
  pedestalBottomY: number;
  update: (theme: StudioTheme, weather: WeatherType, elapsedSec: number) => void;
  dispose: () => void;
}

// 严丝合缝托住 55mm 厚户型楼板（楼板底面在 -0.055m，展台顶面在 -0.052m，正咬合 3mm 杜绝穿插与悬空缝隙）
const PEDESTAL_TOP_Y = -0.052;
// 升级为 32.8cm 博物馆级雕塑哑光石材展台（原 16.8cm 偏薄贴底 → 现多层微倒角+暗影收腰+厚实下台座）
export const PEDESTAL_BOTTOM_Y = -0.38;

const DECK_HEIGHT = 0.132; // -0.052m -> -0.184m（上层精切石材主承台）
const DECK_CENTER_Y = PEDESTAL_TOP_Y - DECK_HEIGHT / 2; // -0.118m
export const PEDESTAL_DECK_MARGIN_M = 0.9;
/** 上层石材主台面相对户型外墙的精致退台余量（下层宽大展台再向外挑出 28cm，形成双层博物馆雕塑台阶） */
const UPPER_DECK_MARGIN_M = 0.34;
const DECK_CORNER_RADIUS = 0.068;

const COLLAR_HEIGHT = 0.062; // -0.184m -> -0.246m（深邃退台暗影槽，藏入 3000K 暖金隐藏线性灯槽）
const SHADOW_COLLAR_Y = PEDESTAL_TOP_Y - DECK_HEIGHT - COLLAR_HEIGHT / 2; // -0.215m
const COLLAR_INSET = 0.16;

const RIM_STRIP_Y = PEDESTAL_TOP_Y - DECK_HEIGHT - 0.022; // -0.206m（藏于上台底沿的 3000K 暖金线性灯槽）

const LOWER_HEIGHT = 0.134; // -0.246m -> -0.380m（更宽大的下层石材展台，承接上层暗槽洒下的 3000K 暖金漫射光带）
const LOWER_CENTER_Y = PEDESTAL_BOTTOM_Y + LOWER_HEIGHT / 2; // -0.313m
const LOWER_TOP_Y = PEDESTAL_BOTTOM_Y + LOWER_HEIGHT; // -0.246m

const LOWER_MARKINGS_Y = LOWER_TOP_Y + 0.0018; // -0.2442m（精致刻在下层宽台阶石面上的比例刻度线）

interface PedestalThemeStyle {
  deckColor: number;
  lowerColor: number;
  collarColor: number;
  rimColor: number;
  rimBaseOpacity: number;
  rimPulseAmp: number;
  /** 下层宽石材台阶顶面承接的 3000K 暖金隐藏灯槽漫射光强度 */
  coveWashIntensity: number;
  coveWashColor: number;
  lineColor: number;
  lineOpacity: number;
  compassColor: number;
  compassOpacity: number;
  plaqueTint: number;
  edgeVignetteStrength: number;
}

// 博物馆/一线售楼处高定双层石材展台色板：白天清透暖白石灰华、黄昏琥珀暖石、夜晚深邃哑光玄武岩 + 3000K 暖金底槽灯带
const PEDESTAL_THEME_STYLES: Record<StudioTheme, PedestalThemeStyle> = {
  night: {
    deckColor: 0x2a313e,
    lowerColor: 0x171c26,
    collarColor: 0x07090e,
    rimColor: 0xffd794,
    rimBaseOpacity: 0.92,
    rimPulseAmp: 0.06,
    coveWashIntensity: 1.25,
    coveWashColor: 0xffc66e,
    lineColor: 0xd9ccb6,
    lineOpacity: 0.3,
    compassColor: 0xf4ead8,
    compassOpacity: 0.72,
    plaqueTint: 0xf7efe0,
    edgeVignetteStrength: 0.26,
  },
  mist: {
    deckColor: 0xd8d3c9,
    lowerColor: 0xbcb6aa,
    collarColor: 0x45413c,
    rimColor: 0xffe4b2,
    rimBaseOpacity: 0.54,
    rimPulseAmp: 0.07,
    coveWashIntensity: 0.42,
    coveWashColor: 0xffd28a,
    lineColor: 0xf6f3ec,
    lineOpacity: 0.4,
    compassColor: 0xfdfbf7,
    compassOpacity: 0.74,
    plaqueTint: 0xfaf7f0,
    edgeVignetteStrength: 0.14,
  },
  sunny: {
    deckColor: 0xf1ece2,
    lowerColor: 0xe0d9cc,
    collarColor: 0x6c655c,
    rimColor: 0xffe8be,
    rimBaseOpacity: 0.42,
    rimPulseAmp: 0.05,
    coveWashIntensity: 0.24,
    coveWashColor: 0xffdca0,
    lineColor: 0x8f887d,
    lineOpacity: 0.36,
    compassColor: 0x69635a,
    compassOpacity: 0.72,
    plaqueTint: 0xffffff,
    edgeVignetteStrength: 0.1,
  },
  sunset: {
    deckColor: 0xa48870,
    lowerColor: 0x6e594a,
    collarColor: 0x201712,
    rimColor: 0xffca7a,
    rimBaseOpacity: 0.88,
    rimPulseAmp: 0.08,
    coveWashIntensity: 0.96,
    coveWashColor: 0xffb858,
    lineColor: 0xfae1be,
    lineOpacity: 0.38,
    compassColor: 0xfff0d6,
    compassOpacity: 0.78,
    plaqueTint: 0xfff4e2,
    edgeVignetteStrength: 0.2,
  },
};

const FROST_TINT = new THREE.Color(0xeceff4);

/**
 * 为展台哑光石材顶面注入轻量程序化微石纹与柔和台面受光过渡（零外部贴图、零额外 Draw Call）：
 * - 台面中心承托户型处微柔和受光，靠近展台倒角外缘自然微妙收暗；
 * - 极克制微米级哑光石灰岩颗粒起伏，彻底消除单色塑料感。
 */
function applySculptedStoneDeckShader(
  material: THREE.MeshStandardMaterial,
  deckHalfW: number,
  deckHalfD: number
): { uEdgeVignette: { value: number } } {
  const uniforms = {
    uDeckHalfSize: { value: new THREE.Vector2(Math.max(1, deckHalfW), Math.max(1, deckHalfD)) },
    uEdgeVignette: { value: PEDESTAL_THEME_STYLES.night.edgeVignetteStrength },
  };
  material.customProgramCacheKey = () => 'eevee_sculpted_stone_plinth_v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uDeckHalfSize = uniforms.uDeckHalfSize;
    shader.uniforms.uEdgeVignette = uniforms.uEdgeVignette;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlinthLocalPos;\nvarying vec3 vPlinthLocalNorm;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPlinthLocalPos = position;
        vPlinthLocalNorm = normal;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vPlinthLocalPos;
        varying vec3 vPlinthLocalNorm;
        uniform vec2 uDeckHalfSize;
        uniform float uEdgeVignette;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 plinthNormXZ = vPlinthLocalPos.xz / max(uDeckHalfSize, vec2(0.5));
        float edgeDist = length(max(abs(plinthNormXZ) - vec2(0.76), vec2(0.0))) / 0.34;
        float topMask = smoothstep(0.55, 0.92, vPlinthLocalNorm.y);
        float sideBevel = 1.0 - topMask;
        // 细微哑光石材微粒肌理（低对比高频，无重复格纹）
        vec2 gp = vPlinthLocalPos.xz * 7.5;
        float grain = fract(sin(dot(floor(gp * 6.0), vec2(127.1, 311.7))) * 43758.5453) * 0.5
                    + fract(sin(dot(floor(gp * 2.2), vec2(269.5, 183.3))) * 43758.5453) * 0.5;
        float stoneMod = 0.975 + grain * 0.048;
        // 台面柔和受光过渡 + 侧立面微垂直渐变增强雕塑厚重感
        float topGrad = mix(1.03, 1.0 - uEdgeVignette, clamp(edgeDist * edgeDist, 0.0, 1.0));
        float sideGrad = mix(0.84, 1.04, clamp((vPlinthLocalPos.y + 0.07) / 0.14, 0.0, 1.0));
        diffuseColor.rgb *= stoneMod * mix(sideGrad, topGrad, topMask) * (1.0 - 0.03 * sideBevel);`
      );
  };
  material.needsUpdate = true;
  return uniforms;
}

/**
 * 为下层宽大石材展台注入 3000K 暖金隐藏底槽漫射光带 + 精细哑光洞石肌理（零额外 Draw Call）：
 * - 上层台座悬挑缝隙向四周 28cm 退台石面柔和洒下连续 3000K 暖金光晕（夜/黄昏温润通透、白天克制微暖）；
 * - 侧立面微渐变与倒角高光进一步拉开博物馆双层石材雕塑层次。
 */
function applyLowerPlinthCoveWashShader(
  material: THREE.MeshStandardMaterial,
  upperHalfW: number,
  upperHalfD: number,
  lowerHalfW: number,
  lowerHalfD: number
): {
  uCoveIntensity: { value: number };
  uCoveColor: { value: THREE.Color };
  uEdgeVignette: { value: number };
} {
  const uniforms = {
    uUpperHalfSize: { value: new THREE.Vector2(Math.max(0.5, upperHalfW), Math.max(0.5, upperHalfD)) },
    uLowerHalfSize: { value: new THREE.Vector2(Math.max(1.0, lowerHalfW), Math.max(1.0, lowerHalfD)) },
    uCoveIntensity: { value: PEDESTAL_THEME_STYLES.night.coveWashIntensity },
    uCoveColor: { value: new THREE.Color(PEDESTAL_THEME_STYLES.night.coveWashColor) },
    uEdgeVignette: { value: PEDESTAL_THEME_STYLES.night.edgeVignetteStrength },
  };
  material.customProgramCacheKey = () => 'eevee_lower_plinth_cove_wash_v2';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uUpperHalfSize = uniforms.uUpperHalfSize;
    shader.uniforms.uLowerHalfSize = uniforms.uLowerHalfSize;
    shader.uniforms.uCoveIntensity = uniforms.uCoveIntensity;
    shader.uniforms.uCoveColor = uniforms.uCoveColor;
    shader.uniforms.uEdgeVignette = uniforms.uEdgeVignette;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLowerPos;\nvarying vec3 vLowerNorm;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLowerPos = position;
        vLowerNorm = normal;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLowerPos;
        varying vec3 vLowerNorm;
        uniform vec2 uUpperHalfSize;
        uniform vec2 uLowerHalfSize;
        uniform float uCoveIntensity;
        uniform vec3 uCoveColor;
        uniform float uEdgeVignette;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 lpNorm = vLowerPos.xz / max(uLowerHalfSize, vec2(0.5));
        float lEdgeDist = length(max(abs(lpNorm) - vec2(0.84), vec2(0.0))) / 0.22;
        float lTopMask = smoothstep(0.55, 0.92, vLowerNorm.y);
        vec2 lgp = vLowerPos.xz * 7.2;
        float lGrain = fract(sin(dot(floor(lgp * 5.8), vec2(127.1, 311.7))) * 43758.5453) * 0.5
                     + fract(sin(dot(floor(lgp * 2.1), vec2(269.5, 183.3))) * 43758.5453) * 0.5;
        float lStoneMod = 0.97 + lGrain * 0.055;
        float lTopGrad = mix(1.02, 1.0 - uEdgeVignette * 0.85, clamp(lEdgeDist * lEdgeDist, 0.0, 1.0));
        float lSideGrad = mix(0.80, 1.05, clamp((vLowerPos.y + 0.07) / 0.14, 0.0, 1.0));
        diffuseColor.rgb *= lStoneMod * mix(lSideGrad, lTopGrad, lTopMask);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // 3000K 暖金隐藏底槽向上下退台石面与外倒角投射的柔和线性漫射光带
        vec2 qUp = abs(vLowerPos.xz) - (uUpperHalfSize - vec2(0.02));
        float dFromCove = length(max(qUp, vec2(0.0))) + min(max(qUp.x, qUp.y), 0.0);
        float topSurface = smoothstep(0.55, 0.92, vLowerNorm.y);
        float sideBevel = 1.0 - topSurface;
        // 退台石面主漫射光带：槽口高光核心 + 28cm 石面丝滑指数衰减
        float coveCore = exp(-abs(dFromCove) * 14.5) * 0.72;
        float coveWash = exp(-max(dFromCove, 0.0) * 6.2) * smoothstep(-0.14, 0.02, dFromCove) * 0.58;
        // 下层展台底缘极克制反光呼应，令双层展台具悬浮轻盈感
        float lowerSkirtGlow = sideBevel * smoothstep(0.05, -0.068, vLowerPos.y) * 0.14;
        float totalGlow = (topSurface * (coveCore + coveWash) + lowerSkirtGlow) * uCoveIntensity;
        totalEmissiveRadiance += uCoveColor * totalGlow;`
      );
  };
  material.needsUpdate = true;
  return uniforms;
}

/**
 * 展台底周柔和弥散落地接触阴影（Contact AO Shadow + 方向投射柔和融合，仅 1 Draw Call）
 */
export function createPedestalShadow() {
  const material = new THREE.ShadowMaterial({ opacity: 0.56, depthWrite: false });
  material.customProgramCacheKey = () => 'eevee_pedestal_contact_ao_v2';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDeck;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec2 extent = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
        vDeck = vec4(position.xy * extent, 0.5 * extent - 2.65);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDeck;')
      .replace(
        '#include <tonemapping_fragment>',
        `vec2 q = abs(vDeck.xy) - vDeck.zw;
        float dist = length(max(q, vec2(0.0)));
        // 三层解析落地接触暗影：紧致压缝暗影 + 展台悬挑中距柔影 + 博物馆桌面大半径弥散空气 AO
        float tightCrease = 0.62 * exp(-dist * 7.5);
        float midPenumbra = 0.34 * exp(-dist * dist * 1.15);
        float wideSkirt = 0.16 * exp(-dist * dist * 0.24);
        float ambient = clamp(tightCrease + midPenumbra + wideSkirt, 0.0, 0.96);
        float directionalFade = exp(-dist * 1.45);
        gl_FragColor.a = clamp(opacity * ambient + gl_FragColor.a * 0.26 * directionalFade, 0.0, 0.92);
        #include <tonemapping_fragment>`
      );
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.visible = false;
  return ground;
}

export function fitPedestalShadow(ground: THREE.Mesh, compiled: CompiledFloorPlan) {
  const bounds = compiled.boundsMm;
  const margin = PEDESTAL_DECK_MARGIN_M + 5.2;
  ground.position.set(mm(bounds.centerX), PEDESTAL_BOTTOM_Y - 0.003, mm(bounds.centerY));
  ground.scale.set(mm(bounds.width) + margin, mm(bounds.depth) + margin, 1);
}

/**
 * Builds a RoundedBoxGeometry with a true XZ corner radius even when height < 2 * cornerRadius.
 * Scaling along Y preserves exact XZ corner curvature while Three.js updates vertex normals cleanly.
 */
function createBeveledDeckGeometry(
  width: number,
  height: number,
  depth: number,
  cornerRadius: number,
  segments = 4
): THREE.BufferGeometry {
  const safeRadius = Math.min(cornerRadius, width * 0.4, depth * 0.4);
  const refHeight = Math.max(height, safeRadius * 2);
  const geo = new RoundedBoxGeometry(width, refHeight, depth, segments, safeRadius);
  if (refHeight > height) {
    geo.scale(1, height / refHeight, 1);
  }
  return geo;
}

function createScaleMarkingsGeometry(
  houseHalfW: number,
  houseHalfD: number,
  frameHalfW: number,
  frameHalfD: number,
  y: number
): THREE.BufferGeometry {
  const verts: number[] = [];
  const pushSeg = (x1: number, z1: number, x2: number, z2: number) => {
    verts.push(x1, y, z1, x2, y, z2);
  };

  // Outer hairline framing rectangle
  pushSeg(-frameHalfW, -frameHalfD, frameHalfW, -frameHalfD);
  pushSeg(frameHalfW, -frameHalfD, frameHalfW, frameHalfD);
  pushSeg(frameHalfW, frameHalfD, -frameHalfW, frameHalfD);
  pushSeg(-frameHalfW, frameHalfD, -frameHalfW, -frameHalfD);

  // Subtle corner L-brackets framing the inner house footprint
  const bracketPad = 0.12;
  const bx = Math.min(houseHalfW + bracketPad, frameHalfW - 0.08);
  const bz = Math.min(houseHalfD + bracketPad, frameHalfD - 0.08);
  const arm = 0.18;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * bx;
      const cz = sz * bz;
      pushSeg(cx, cz, cx - sx * arm, cz);
      pushSeg(cx, cz, cx, cz - sz * arm);
    }
  }

  // 1m architectural scale tick notches along the outer rim
  const xTickCount = Math.floor(frameHalfW);
  for (let i = -xTickCount; i <= xTickCount; i++) {
    const tickLen = i === 0 ? 0.12 : 0.075;
    pushSeg(i, -frameHalfD, i, -frameHalfD + tickLen);
    pushSeg(i, frameHalfD, i, frameHalfD - tickLen);
  }
  const zTickCount = Math.floor(frameHalfD);
  for (let i = -zTickCount; i <= zTickCount; i++) {
    const tickLen = i === 0 ? 0.12 : 0.075;
    pushSeg(-frameHalfW, i, -frameHalfW + tickLen, i);
    pushSeg(frameHalfW, i, frameHalfW - tickLen, i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

function createNorthCompassGeometry(cx: number, y: number, cz: number): THREE.BufferGeometry {
  const verts: number[] = [];
  const pushSeg = (x1: number, z1: number, x2: number, z2: number) => {
    verts.push(cx + x1, y, cz + z1, cx + x2, y, cz + z2);
  };

  // Subtle octagonal compass ring
  const ringSegs = 12;
  const ringR = 0.086;
  for (let i = 0; i < ringSegs; i++) {
    const a0 = (i / ringSegs) * Math.PI * 2;
    const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
    pushSeg(Math.cos(a0) * ringR, Math.sin(a0) * ringR, Math.cos(a1) * ringR, Math.sin(a1) * ringR);
  }

  // Crisp North chevron pointing toward -Z
  pushSeg(0, -0.112, -0.048, 0.012);
  pushSeg(0, -0.112, 0.048, 0.012);
  pushSeg(-0.048, 0.012, 0, -0.02);
  pushSeg(0.048, 0.012, 0, -0.02);

  // Geometric 'N' glyph positioned just south of the chevron
  const nTop = 0.028;
  const nBot = 0.074;
  const nHalfW = 0.019;
  pushSeg(-nHalfW, nBot, -nHalfW, nTop);
  pushSeg(-nHalfW, nTop, nHalfW, nBot);
  pushSeg(nHalfW, nBot, nHalfW, nTop);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

function createNameplateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle architectural frame & hairline brackets
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.font = '600 32px "JetBrains Mono", "SF Mono", "Consolas", "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EEVEE 3D TWIN \u00B7 1:50', canvas.width / 2, canvas.height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createSandboxPedestal(compiled: CompiledFloorPlan): SandboxPedestalController {
  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    trackedGeos.push(geo);
    return geo;
  };
  const trackMat = <T extends THREE.Material>(mat: T): T => {
    trackedMats.push(mat);
    return mat;
  };
  const trackTex = <T extends THREE.Texture | null>(tex: T): T => {
    if (tex) trackedTexs.push(tex);
    return tex;
  };

  const bounds = compiled.boundsMm;
  const cxM = mm(bounds.centerX);
  const czM = mm(bounds.centerY);
  const houseW = mm(bounds.width);
  const houseD = mm(bounds.depth);

  const upperW = houseW + UPPER_DECK_MARGIN_M;
  const upperD = houseD + UPPER_DECK_MARGIN_M;
  const lowerW = houseW + PEDESTAL_DECK_MARGIN_M;
  const lowerD = houseD + PEDESTAL_DECK_MARGIN_M;

  const root = new THREE.Group();
  root.name = 'sandbox_pedestal_root';
  root.position.set(cxM, 0, czM);

  // 1. Upper Sculpted Matte Travertine / Basalt Deck (13.2cm 厚精切上层石材主台，严丝合缝托住楼板 -0.052m)
  const deckGeo = trackGeo(
    createBeveledDeckGeometry(upperW, DECK_HEIGHT, upperD, DECK_CORNER_RADIUS, 3)
  );
  const deckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.deckColor,
      roughness: 0.78,
      metalness: 0.04,
    })
  );
  const deckShaderUniforms = applySculptedStoneDeckShader(deckMat, upperW * 0.5, upperD * 0.5);
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.name = 'pedestal_upper_deck';
  deckMesh.position.y = DECK_CENTER_Y;
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  root.add(deckMesh);

  // 2a. Deep Recessed Shadow Reveal Collar（深邃退台暗影槽，凸显上层主台悬浮建筑体量）
  const collarW = Math.max(0.5, upperW - COLLAR_INSET);
  const collarD = Math.max(0.5, upperD - COLLAR_INSET);
  const collarGeo = trackGeo(
    createBeveledDeckGeometry(collarW, COLLAR_HEIGHT, collarD, 0.044, 2)
  );
  const collarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.collarColor,
      roughness: 0.9,
      metalness: 0.06,
    })
  );
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.name = 'pedestal_shadow_collar';
  collarMesh.position.y = SHADOW_COLLAR_Y;
  root.add(collarMesh);

  // 2b. 3000K Warm-Gold Recessed Linear LED Cove Strip（藏于退台缝隙的 3000K 暖金线性灯槽，俯视/斜视皆温润可见）
  const rimW = Math.max(0.5, upperW - 0.025);
  const rimD = Math.max(0.5, upperD - 0.025);
  const rimGeo = trackGeo(
    createBeveledDeckGeometry(rimW, 0.024, rimD, 0.056, 2)
  );
  const rimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: PEDESTAL_THEME_STYLES.night.rimColor,
      transparent: true,
      opacity: PEDESTAL_THEME_STYLES.night.rimBaseOpacity,
      depthWrite: false,
    })
  );
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.name = 'pedestal_luminous_rim';
  rimMesh.position.y = RIM_STRIP_Y;
  root.add(rimMesh);

  // 2c. Wider Sculpted Lower Architectural Exhibition Plinth（向外挑出 28cm 的宽大下层石材展台 + 3000K 暖金漫射光带）
  const lowerGeo = trackGeo(
    createBeveledDeckGeometry(lowerW, LOWER_HEIGHT, lowerD, DECK_CORNER_RADIUS + 0.012, 3)
  );
  const lowerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.lowerColor,
      roughness: 0.82,
      metalness: 0.05,
    })
  );
  const lowerCoveUniforms = applyLowerPlinthCoveWashShader(
    lowerMat,
    upperW * 0.5,
    upperD * 0.5,
    lowerW * 0.5,
    lowerD * 0.5
  );
  const lowerMesh = new THREE.Mesh(lowerGeo, lowerMat);
  lowerMesh.name = 'pedestal_lower_tier';
  lowerMesh.position.y = LOWER_CENTER_Y;
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  root.add(lowerMesh);

  // 3a. Architectural Scale Ticks & Framing Lines on Lower Exhibition Ledge (single LineSegments draw call)
  const frameHalfW = lowerW * 0.5 - 0.065;
  const frameHalfD = lowerD * 0.5 - 0.065;
  const markingsGeo = trackGeo(
    createScaleMarkingsGeometry(upperW * 0.5, upperD * 0.5, frameHalfW, frameHalfD, LOWER_MARKINGS_Y)
  );
  const markingsMat = trackMat(
    new THREE.LineBasicMaterial({
      color: PEDESTAL_THEME_STYLES.night.lineColor,
      transparent: true,
      opacity: PEDESTAL_THEME_STYLES.night.lineOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const markingsLines = new THREE.LineSegments(markingsGeo, markingsMat);
  markingsLines.name = 'pedestal_scale_markings';
  markingsLines.renderOrder = 2;
  root.add(markingsLines);

  // 3b. North Compass Chevron on Lower Exhibition Ledge NW corner
  const compassGeo = trackGeo(
    createNorthCompassGeometry(-lowerW * 0.5 + 0.16, LOWER_MARKINGS_Y, -lowerD * 0.5 + 0.16)
  );
  const compassMat = trackMat(
    new THREE.LineBasicMaterial({
      color: PEDESTAL_THEME_STYLES.night.compassColor,
      transparent: true,
      opacity: PEDESTAL_THEME_STYLES.night.compassOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const compassLines = new THREE.LineSegments(compassGeo, compassMat);
  compassLines.name = 'pedestal_north_compass';
  compassLines.renderOrder = 2;
  root.add(compassLines);

  // 3c. Optional Architectural Nameplate on front-south lower exhibition plinth fascia (DOM-guarded)
  const nameplateTex = trackTex(createNameplateTexture());
  let nameplateMat: THREE.MeshBasicMaterial | null = null;
  let nameplateBezelMat: THREE.MeshStandardMaterial | null = null;
  if (nameplateTex) {
    const plaqueW = clamp(lowerW * 0.22, 0.96, 1.54);
    const plaqueH = Math.min(LOWER_HEIGHT * 0.62, plaqueW * 0.088);
    const bezelD = 0.02;

    const bezelGeo = trackGeo(new THREE.BoxGeometry(plaqueW + 0.024, plaqueH + 0.014, bezelD));
    nameplateBezelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f1218,
        roughness: 0.42,
        metalness: 0.35,
      })
    );
    const bezelMesh = new THREE.Mesh(bezelGeo, nameplateBezelMat);
    bezelMesh.name = 'pedestal_nameplate_bezel';
    const plaqueY = LOWER_CENTER_Y;
    bezelMesh.position.set(0, plaqueY, lowerD / 2 - bezelD * 0.2);
    root.add(bezelMesh);

    const plaqueGeo = trackGeo(new THREE.PlaneGeometry(plaqueW, plaqueH));
    nameplateMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: nameplateTex,
        color: PEDESTAL_THEME_STYLES.night.plaqueTint,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    const plaqueMesh = new THREE.Mesh(plaqueGeo, nameplateMat);
    plaqueMesh.name = 'pedestal_nameplate';
    plaqueMesh.position.set(0, plaqueY, lowerD / 2 + bezelD * 0.3 + 0.001);
    plaqueMesh.renderOrder = 3;
    root.add(plaqueMesh);
  }

  // Pre-allocated scratch colors to prevent per-frame heap allocations
  const targetDeckColor = new THREE.Color();
  const targetLowerColor = new THREE.Color();
  const targetCollarColor = new THREE.Color();
  const targetRimColor = new THREE.Color();
  const targetCoveWashColor = new THREE.Color();
  const targetLineColor = new THREE.Color();
  const targetCompassColor = new THREE.Color();

  let initialized = false;
  let prevElapsedSec = 0;

  const update = (theme: StudioTheme, weather: WeatherType, elapsedSec: number): void => {
    const style = PEDESTAL_THEME_STYLES[theme];

    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const rawDt = safeElapsed - prevElapsedSec;
    prevElapsedSec = safeElapsed;

    // Snap on first call, time resets, or large discrete jumps; smooth exponential lerp in animation loops
    const alpha =
      !initialized || rawDt < 0 || rawDt >= 0.4
        ? 1
        : 1 - Math.exp(-8 * rawDt);
    initialized = true;

    targetDeckColor.setHex(style.deckColor);
    targetLowerColor.setHex(style.lowerColor);
    targetCollarColor.setHex(style.collarColor);
    targetRimColor.setHex(style.rimColor);
    targetCoveWashColor.setHex(style.coveWashColor);
    targetLineColor.setHex(style.lineColor);
    targetCompassColor.setHex(style.compassColor);

    let targetDeckRoughness = 0.78;
    let targetDeckMetalness = 0.04;
    let targetLowerRoughness = 0.82;
    let targetLowerMetalness = 0.05;

    if (weather === 'rain') {
      targetDeckRoughness = 0.24;
      targetDeckMetalness = 0.2;
      targetLowerRoughness = 0.28;
      targetLowerMetalness = 0.16;
      targetDeckColor.multiplyScalar(0.86);
      targetLowerColor.multiplyScalar(0.86);
    } else if (weather === 'snow') {
      targetDeckColor.lerp(FROST_TINT, 0.22);
      targetLowerColor.lerp(FROST_TINT, 0.16);
      targetDeckRoughness = 0.68;
      targetDeckMetalness = 0.06;
    }

    const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 1.45);
    const weatherGlowBoost = weather === 'rain' ? 0.08 : 0;
    const targetCoveWash = style.coveWashIntensity * (0.94 + 0.08 * breathe) + weatherGlowBoost * 0.25;

    if (alpha >= 1) {
      deckMat.color.copy(targetDeckColor);
      lowerMat.color.copy(targetLowerColor);
      collarMat.color.copy(targetCollarColor);
      deckMat.roughness = targetDeckRoughness;
      deckMat.metalness = targetDeckMetalness;
      lowerMat.roughness = targetLowerRoughness;
      lowerMat.metalness = targetLowerMetalness;
      deckShaderUniforms.uEdgeVignette.value = style.edgeVignetteStrength;
      lowerCoveUniforms.uEdgeVignette.value = style.edgeVignetteStrength;
      lowerCoveUniforms.uCoveColor.value.copy(targetCoveWashColor);
      lowerCoveUniforms.uCoveIntensity.value = targetCoveWash;
    } else {
      deckMat.color.lerp(targetDeckColor, alpha);
      lowerMat.color.lerp(targetLowerColor, alpha);
      collarMat.color.lerp(targetCollarColor, alpha);
      deckMat.roughness += (targetDeckRoughness - deckMat.roughness) * alpha;
      deckMat.metalness += (targetDeckMetalness - deckMat.metalness) * alpha;
      lowerMat.roughness += (targetLowerRoughness - lowerMat.roughness) * alpha;
      lowerMat.metalness += (targetLowerMetalness - lowerMat.metalness) * alpha;
      deckShaderUniforms.uEdgeVignette.value +=
        (style.edgeVignetteStrength - deckShaderUniforms.uEdgeVignette.value) * alpha;
      lowerCoveUniforms.uEdgeVignette.value +=
        (style.edgeVignetteStrength - lowerCoveUniforms.uEdgeVignette.value) * alpha;
      lowerCoveUniforms.uCoveColor.value.lerp(targetCoveWashColor, alpha);
      lowerCoveUniforms.uCoveIntensity.value +=
        (targetCoveWash - lowerCoveUniforms.uCoveIntensity.value) * alpha;
    }

    rimMat.color.copy(targetRimColor);
    rimMat.opacity = clamp(
      style.rimBaseOpacity + style.rimPulseAmp * breathe + weatherGlowBoost,
      0.1,
      0.98
    );

    markingsMat.color.copy(targetLineColor);
    markingsMat.opacity = style.lineOpacity;
    compassMat.color.copy(targetCompassColor);
    compassMat.opacity = style.compassOpacity;

    if (nameplateMat) {
      nameplateMat.color.setHex(style.plaqueTint);
    }
    if (nameplateBezelMat) {
      nameplateBezelMat.color.copy(targetCollarColor);
    }
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const geo of trackedGeos) geo.dispose();
    for (const mat of trackedMats) mat.dispose();
    for (const tex of trackedTexs) tex.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
    trackedTexs.length = 0;
    root.clear();
  };

  return {
    root,
    pedestalTopY: PEDESTAL_TOP_Y,
    pedestalBottomY: PEDESTAL_BOTTOM_Y,
    update,
    dispose,
  };
}

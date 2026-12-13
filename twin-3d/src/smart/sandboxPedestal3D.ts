import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import type { PhysicalSolarLighting } from './solarLighting';

export interface SandboxPedestalController {
  root: THREE.Group;
  pedestalTopY: number;
  pedestalBottomY: number;
  update: (theme: StudioTheme, weather: WeatherType, elapsedSec: number) => void;
  dispose: () => void;
}

export interface StudioBackdropController {
  root: THREE.Mesh;
  update: (
    solar: PhysicalSolarLighting,
    centerX: number,
    centerZ: number,
    opacity: number,
    alpha: number
  ) => void;
  dispose: () => void;
}

// 严丝合缝托住 55mm 厚户型楼板（楼板底面在 -0.055m，展台顶面在 -0.052m，正咬合 3mm 杜绝穿插与悬空缝隙）
const PEDESTAL_TOP_Y = -0.052;
// 升级为 32.8cm 博物馆级雕塑哑光石材展台（原 16.8cm 偏薄贴底 → 现多层微倒角+暗影收腰+厚实下台座）
export const PEDESTAL_BOTTOM_Y = -0.38;

const DECK_HEIGHT = 0.124; // -0.052m -> -0.176m
const DECK_CENTER_Y = PEDESTAL_TOP_Y - DECK_HEIGHT / 2; // -0.114m
export const PEDESTAL_DECK_MARGIN_M = 0.9;
const DECK_CORNER_RADIUS = 0.078;

const COLLAR_HEIGHT = 0.068; // -0.176m -> -0.244m（深邃暗影收腰槽，塑造上台面悬挑雕塑感）
const SHADOW_COLLAR_Y = PEDESTAL_TOP_Y - DECK_HEIGHT - COLLAR_HEIGHT / 2; // -0.210m
const COLLAR_INSET = 0.23;

const RIM_STRIP_Y = PEDESTAL_TOP_Y - DECK_HEIGHT - 0.018; // -0.194m（贴近上台面底沿内嵌香槟微光暗槽）

const LOWER_INSET = 0.15; // 下层石材底座略宽于收腰槽，形成阶梯建筑台座体量
const LOWER_HEIGHT = 0.136; // -0.244m -> -0.380m
const LOWER_CENTER_Y = PEDESTAL_BOTTOM_Y + LOWER_HEIGHT / 2; // -0.312m

const TOP_MARKINGS_Y = -0.0505;

interface PedestalThemeStyle {
  deckColor: number;
  lowerColor: number;
  collarColor: number;
  rimColor: number;
  rimBaseOpacity: number;
  rimPulseAmp: number;
  lineColor: number;
  lineOpacity: number;
  compassColor: number;
  compassOpacity: number;
  plaqueTint: number;
  edgeVignetteStrength: number;
}

// 建筑美术馆级哑光石灰岩 / 深玄武岩沙盘配色（告别死板蓝灰与泥棕，突出温润石材质感与香槟微光暗槽）
const PEDESTAL_THEME_STYLES: Record<StudioTheme, PedestalThemeStyle> = {
  night: {
    deckColor: 0x3f4651,
    lowerColor: 0x262b33,
    collarColor: 0x0c0e13,
    rimColor: 0xf4daa8,
    rimBaseOpacity: 0.56,
    rimPulseAmp: 0.08,
    lineColor: 0xbcc0c8,
    lineOpacity: 0.24,
    compassColor: 0xebe6dc,
    compassOpacity: 0.64,
    plaqueTint: 0xf2ece0,
    edgeVignetteStrength: 0.24,
  },
  mist: {
    deckColor: 0x8c929a,
    lowerColor: 0x646a73,
    collarColor: 0x2d323a,
    rimColor: 0xf4e8d6,
    rimBaseOpacity: 0.28,
    rimPulseAmp: 0.08,
    lineColor: 0xf0efeb,
    lineOpacity: 0.34,
    compassColor: 0xfaf9f5,
    compassOpacity: 0.68,
    plaqueTint: 0xf7f5f0,
    edgeVignetteStrength: 0.16,
  },
  sunny: {
    deckColor: 0xcac6bd,
    lowerColor: 0x918c83,
    collarColor: 0x42403c,
    rimColor: 0xfaf5eb,
    rimBaseOpacity: 0.22,
    rimPulseAmp: 0.06,
    lineColor: 0xf7f5f0,
    lineOpacity: 0.38,
    compassColor: 0xffffff,
    compassOpacity: 0.72,
    plaqueTint: 0xffffff,
    edgeVignetteStrength: 0.14,
  },
  sunset: {
    deckColor: 0x6b5c50,
    lowerColor: 0x443931,
    collarColor: 0x1a1410,
    rimColor: 0xf6c37d,
    rimBaseOpacity: 0.62,
    rimPulseAmp: 0.14,
    lineColor: 0xf5dcba,
    lineOpacity: 0.32,
    compassColor: 0xfae7ca,
    compassOpacity: 0.72,
    plaqueTint: 0xfcf2e0,
    edgeVignetteStrength: 0.22,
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
 * 轻量级无边摄影棚柔焦纵深背景（Cyclorama / Atmospheric Studio Backdrop Shader，仅 1 Draw Call、零重度后处理）：
 * - 随 solarHour 与 weather 实时柔和呼吸变色（晨曦微雾青白 / 正午建筑画册暖灰白 / 黄昏琥珀微霞 / 夜晚深蓝曜石静谧雾感）；
 * - 内置径向空间主光晕 + 远处无边摄影棚空气透视纵深消隐 + 克制光学暗角 + 1/255 抖动去色带；
 * - 2D 建筑蓝图态下自动完全消隐（visible = false），零干扰 4K 蓝图清晰度。
 */
const STUDIO_BACKDROP_VERT = /* glsl */ `
varying vec3 vWorldDir;
varying vec2 vScreenNdc;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  vec4 clipPos = projectionMatrix * viewMatrix * wp;
  vScreenNdc = clipPos.xy / max(clipPos.w, 0.0001);
  gl_Position = clipPos;
}
`;

const STUDIO_BACKDROP_FRAG = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uFloorColor;
uniform vec3 uHaloColor;
uniform vec3 uSunDir;
uniform float uHaloStrength;
uniform float uVignetteStrength;
uniform float uOpacity;

varying vec3 vWorldDir;
varying vec2 vScreenNdc;

void main() {
  if (uOpacity <= 0.004) discard;
  vec3 dir = normalize(vWorldDir);
  float elev = clamp(dir.y, -1.0, 1.0);

  // 1. 无边摄影棚弯幕垂直过渡（地面吸光延展 -> 柔和地平线空气雾带 -> 穹顶天光纵深）
  vec3 upperGrad = mix(uHorizonColor, uZenithColor, pow(smoothstep(-0.04, 0.68, elev), 0.78));
  vec3 lowerGrad = mix(uHorizonColor, uFloorColor, pow(smoothstep(0.06, -0.58, elev), 0.72));
  vec3 col = mix(lowerGrad, upperGrad, smoothstep(-0.14, 0.14, elev));

  // 2. 远处空气透视柔焦地平线辉光（消除死板纯色底与硬边界）
  float horizonBelt = exp(-pow((elev + 0.03) * 4.2, 2.0));
  col = mix(col, uHorizonColor * 1.08, horizonBelt * 0.28);

  // 3. 跟随物理太阳/月亮方位的棚拍空间柔光晕 + 中心沙盘舞台聚光呼吸感
  vec3 sunDir = normalize(uSunDir);
  float sunAlign = max(0.0, dot(dir, sunDir));
  float dirHalo = pow(sunAlign, 4.0) * 0.55 + pow(sunAlign, 18.0) * 0.45;
  float stageCenterGlow = exp(-dot(vScreenNdc * vec2(0.88, 1.05), vScreenNdc * vec2(0.88, 1.05)) * 1.65);
  col += uHaloColor * (dirHalo * 0.34 + stageCenterGlow * 0.24) * uHaloStrength;

  // 4. 克制光学暗角（聚焦建筑沙盘主体，绝不发闷死黑）
  float radSq = dot(vScreenNdc * vec2(0.82, 0.92), vScreenNdc * vec2(0.82, 0.92));
  float vig = 1.0 - smoothstep(0.32, 1.55, radSq) * uVignetteStrength;
  col *= vig;

  // 5. 极微 1/255 抖动彻底消除暗夜渐变的 8-bit 色带
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither / 255.0;

  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

export function createStudioBackdrop(): StudioBackdropController {
  const geo = new THREE.SphereGeometry(78, 32, 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: STUDIO_BACKDROP_VERT,
    fragmentShader: STUDIO_BACKDROP_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    toneMapped: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(0x090e18) },
      uHorizonColor: { value: new THREE.Color(0x192538) },
      uFloorColor: { value: new THREE.Color(0x0c121d) },
      uHaloColor: { value: new THREE.Color(0x304968) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.6).normalize() },
      uHaloStrength: { value: 0.44 },
      uVignetteStrength: { value: 0.34 },
      uOpacity: { value: 0 },
    },
  });

  const dome = new THREE.Mesh(geo, mat);
  dome.name = 'studio_cyclorama_backdrop';
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  dome.raycast = () => {};
  dome.visible = false;

  let initialized = false;

  const update: StudioBackdropController['update'] = (solar, centerX, centerZ, opacity, alpha) => {
    const safeOp = clamp(opacity, 0, 1);
    dome.visible = safeOp > 0.005;
    dome.position.set(centerX, 0, centerZ);
    mat.uniforms.uOpacity.value = safeOp;
    if (!dome.visible) return;

    const a = !initialized || alpha >= 1 ? 1 : clamp(alpha, 0, 1);
    initialized = true;
    if (a >= 1) {
      mat.uniforms.uZenithColor.value.copy(solar.backdropZenithColor);
      mat.uniforms.uHorizonColor.value.copy(solar.backdropHorizonColor);
      mat.uniforms.uFloorColor.value.copy(solar.backdropFloorColor);
      mat.uniforms.uHaloColor.value.copy(solar.backdropHaloColor);
      mat.uniforms.uSunDir.value.copy(solar.sunDir);
      mat.uniforms.uHaloStrength.value = solar.backdropHaloStrength;
      mat.uniforms.uVignetteStrength.value = solar.backdropVignetteStrength;
    } else {
      mat.uniforms.uZenithColor.value.lerp(solar.backdropZenithColor, a);
      mat.uniforms.uHorizonColor.value.lerp(solar.backdropHorizonColor, a);
      mat.uniforms.uFloorColor.value.lerp(solar.backdropFloorColor, a);
      mat.uniforms.uHaloColor.value.lerp(solar.backdropHaloColor, a);
      mat.uniforms.uSunDir.value.lerp(solar.sunDir, a).normalize();
      mat.uniforms.uHaloStrength.value +=
        (solar.backdropHaloStrength - mat.uniforms.uHaloStrength.value) * a;
      mat.uniforms.uVignetteStrength.value +=
        (solar.backdropVignetteStrength - mat.uniforms.uVignetteStrength.value) * a;
    }
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    geo.dispose();
    mat.dispose();
  };

  return { root: dome, update, dispose };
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
  const houseHalfW = houseW / 2;
  const houseHalfD = houseD / 2;

  const deckW = houseW + PEDESTAL_DECK_MARGIN_M;
  const deckD = houseD + PEDESTAL_DECK_MARGIN_M;

  const root = new THREE.Group();
  root.name = 'sandbox_pedestal_root';
  root.position.set(cxM, 0, czM);

  // 1. Upper Sculpted Matte Stone Deck (12.4cm 厚微倒角哑光石材台面，严丝合缝托住楼板底面 -0.052m)
  const deckGeo = trackGeo(
    createBeveledDeckGeometry(deckW, DECK_HEIGHT, deckD, DECK_CORNER_RADIUS, 3)
  );
  const deckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.deckColor,
      roughness: 0.8,
      metalness: 0.04,
    })
  );
  const deckShaderUniforms = applySculptedStoneDeckShader(deckMat, deckW * 0.5, deckD * 0.5);
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.name = 'pedestal_upper_deck';
  deckMesh.position.y = DECK_CENTER_Y;
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  root.add(deckMesh);

  // 2a. Deep Recessed Shadow Reveal Collar（深邃暗影收腰槽，凸显上台面建筑悬挑感）
  const collarW = Math.max(0.5, deckW - COLLAR_INSET);
  const collarD = Math.max(0.5, deckD - COLLAR_INSET);
  const collarGeo = trackGeo(
    createBeveledDeckGeometry(collarW, COLLAR_HEIGHT, collarD, 0.048, 2)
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

  // 2b. Warm Champagne Recessed Cove Glow Strip（内嵌香槟金微光暗槽，俯视与低角均可清晰感知层次）
  const rimW = Math.max(0.5, deckW - 0.105);
  const rimD = Math.max(0.5, deckD - 0.105);
  const rimGeo = trackGeo(
    createBeveledDeckGeometry(rimW, 0.015, rimD, 0.056, 2)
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

  // 2c. Chamfered Lower Architectural Stone Plinth（13.6cm 厚实哑光下层石材基座，与收腰形成建筑展馆阶梯层次）
  const lowerW = Math.max(0.5, deckW - LOWER_INSET);
  const lowerD = Math.max(0.5, deckD - LOWER_INSET);
  const lowerGeo = trackGeo(
    createBeveledDeckGeometry(lowerW, LOWER_HEIGHT, lowerD, Math.max(0.065, DECK_CORNER_RADIUS - 0.015), 2)
  );
  const lowerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.lowerColor,
      roughness: 0.84,
      metalness: 0.05,
    })
  );
  const lowerMesh = new THREE.Mesh(lowerGeo, lowerMat);
  lowerMesh.name = 'pedestal_lower_tier';
  lowerMesh.position.y = LOWER_CENTER_Y;
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  root.add(lowerMesh);

  // 3a. Architectural Scale Ticks & Framing Lines (single LineSegments draw call)
  const frameHalfW = houseHalfW + 0.34;
  const frameHalfD = houseHalfD + 0.34;
  const markingsGeo = trackGeo(
    createScaleMarkingsGeometry(houseHalfW, houseHalfD, frameHalfW, frameHalfD, TOP_MARKINGS_Y)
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

  // 3b. North Compass Chevron at NW corner
  const compassGeo = trackGeo(
    createNorthCompassGeometry(-houseHalfW - 0.22, TOP_MARKINGS_Y, -houseHalfD - 0.22)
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

  // 3c. Optional Architectural Nameplate on front-south upper stone fascia (DOM-guarded)
  const nameplateTex = trackTex(createNameplateTexture());
  let nameplateMat: THREE.MeshBasicMaterial | null = null;
  let nameplateBezelMat: THREE.MeshStandardMaterial | null = null;
  if (nameplateTex) {
    const plaqueW = clamp(deckW * 0.22, 0.96, 1.54);
    const plaqueH = Math.min(DECK_HEIGHT * 0.62, plaqueW * 0.088);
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
    const plaqueY = DECK_CENTER_Y;
    bezelMesh.position.set(0, plaqueY, deckD / 2 - bezelD * 0.2);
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
    plaqueMesh.position.set(0, plaqueY, deckD / 2 + bezelD * 0.3 + 0.001);
    plaqueMesh.renderOrder = 3;
    root.add(plaqueMesh);
  }

  // Pre-allocated scratch colors to prevent per-frame heap allocations
  const targetDeckColor = new THREE.Color();
  const targetLowerColor = new THREE.Color();
  const targetCollarColor = new THREE.Color();
  const targetRimColor = new THREE.Color();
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
    targetLineColor.setHex(style.lineColor);
    targetCompassColor.setHex(style.compassColor);

    let targetDeckRoughness = 0.8;
    let targetDeckMetalness = 0.04;
    let targetLowerRoughness = 0.84;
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

    if (alpha >= 1) {
      deckMat.color.copy(targetDeckColor);
      lowerMat.color.copy(targetLowerColor);
      collarMat.color.copy(targetCollarColor);
      deckMat.roughness = targetDeckRoughness;
      deckMat.metalness = targetDeckMetalness;
      lowerMat.roughness = targetLowerRoughness;
      lowerMat.metalness = targetLowerMetalness;
      deckShaderUniforms.uEdgeVignette.value = style.edgeVignetteStrength;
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
    }

    const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 1.45);
    const weatherGlowBoost = weather === 'rain' ? 0.08 : 0;
    rimMat.color.copy(targetRimColor);
    rimMat.opacity = clamp(
      style.rimBaseOpacity + style.rimPulseAmp * breathe + weatherGlowBoost,
      0.1,
      0.96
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

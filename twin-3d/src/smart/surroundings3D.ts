import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import { PEDESTAL_BOTTOM_Y, PEDESTAL_DECK_MARGIN_M } from './sandboxPedestal3D';
import type { PhysicalSolarLighting } from './solarLighting';

export type SceneSurroundingsKind = 'none' | 'city_skyline' | 'villa_garden';

export interface SceneSurroundingsMetadata {
  kind: SceneSurroundingsKind;
  drawCallBudget: number;
  towerCount: number;
  treeCount: number;
  canopyClusterCount: number;
  hedgeCount: number;
  stoneWallCount: number;
  bollardCount: number;
  /** 世界坐标（米）：110㎡ 城市楼宇中心与半径，用于单测零入侵校验 */
  towerFootprintsM: ReadonlyArray<{ x: number; z: number; halfW: number; halfD: number; topY: number }>;
  /** 世界坐标（米）：180㎡ 园林实体包络，用于单测零穿墙/零挡车库/零挡主视角校验 */
  gardenObstaclesM: ReadonlyArray<{
    kind: 'tree' | 'hedge' | 'wall' | 'bollard';
    x: number;
    z: number;
    halfW: number;
    halfD: number;
    height: number;
  }>;
}

export interface SceneSurroundingsController {
  root: THREE.Group;
  kind: SceneSurroundingsKind;
  metadata: SceneSurroundingsMetadata;
  update: (params: {
    solar: PhysicalSolarLighting;
    theme: StudioTheme;
    weather: WeatherType;
    reveal: number;
    alpha: number;
    elapsedSec: number;
  }) => void;
  dispose: () => void;
}

const NO_RAYCAST = () => {};
const GARDEN_GROUND_Y = PEDESTAL_BOTTOM_Y - 0.008; // -0.388m：紧贴展台接触阴影(-0.383m)下方，零 Z-fighting
const CITY_TOWER_BASE_Y = -17.5;
const CITY_FLOOR_MIST_Y = -14.8;

/**
 * 根据户型标识判定首页高定场景氛围类型：
 * - `reference_residence_110` → 高空现代都市天际线远景
 * - `villa_garage_180` → 极简建筑沙盘级私家庭院园林
 * - 其他自定义用户户型/待命占位 → `'none'`（0 draw calls，绝不向用户户型墙内穿模）
 */
export function resolveSurroundingsKind(compiled: CompiledFloorPlan): SceneSurroundingsKind {
  const id = compiled.spec.meta.id;
  if (id === 'reference_residence_110') return 'city_skyline';
  if (id === 'villa_garage_180') return 'villa_garden';
  return 'none';
}

/**
 * 纯函数：统一计算 2D 态纯净隐退与 2D→3D 同步柔和浮现因子（0..1）：
 * - 纯 2D 模式或 `heroProgress < 0.16` 严格返回 0（100% 隐藏，0 额外 draw calls）；
 * - 随 2D→3D 生长过程平滑浮现融入。
 */
export function computeSurroundingsReveal(params: {
  isHeroScrub: boolean;
  heroProgress: number;
  activeViewMode: '2d' | '3d';
  isMorphRunning: boolean;
  morphDirection: 'to_3d' | 'to_2d';
  morphProgress: number;
}): number {
  if (params.isHeroScrub) {
    if (params.heroProgress < 0.16) return 0;
    return smoothstep(0.16, 0.56, params.heroProgress);
  }
  if (params.isMorphRunning) {
    if (params.morphDirection === 'to_2d') {
      return 1 - smoothstep(0.04, 0.42, params.morphProgress);
    }
    if (params.morphProgress < 0.16) return 0;
    return smoothstep(0.16, 0.58, params.morphProgress);
  }
  return params.activeViewMode === '2d' ? 0 : 1;
}

/** 确定性伪随机数发生器（Mulberry32），保证每次编译场景构图 100% 一致可复现 */
function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mergeStaticGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  let hasColor = false;
  for (const g of parts) {
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
    if (g.attributes.color) hasColor = true;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = hasColor ? new Float32Array(totalVerts * 3) : null;
  const indices = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;
  for (const g of parts) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute;
    const col = g.attributes.color as THREE.BufferAttribute | undefined;
    const count = pos.count;

    positions.set(pos.array as Float32Array, vOffset * 3);
    if (norm) {
      normals.set(norm.array as Float32Array, vOffset * 3);
    }
    if (colors) {
      if (col) {
        colors.set(col.array as Float32Array, vOffset * 3);
      } else {
        for (let k = 0; k < count * 3; k++) colors[vOffset * 3 + k] = 1;
      }
    }

    if (g.index) {
      const idxArr = g.index.array;
      for (let i = 0; i < idxArr.length; i++) {
        indices[iOffset + i] = idxArr[i] + vOffset;
      }
      iOffset += idxArr.length;
    } else {
      for (let i = 0; i < count; i++) {
        indices[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }
    vOffset += count;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (colors) {
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

// =========================================================================
// 1. 110㎡ 都市高空城市天际线远景（3 Draw Calls：底层雾气微尘 + 精细高空摩天楼群 + 远景地平线散景带）
// =========================================================================

const CITY_FLOOR_MIST_VERT = /* glsl */ `
varying vec2 vLocalXZ;

void main() {
  vLocalXZ = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CITY_FLOOR_MIST_FRAG = /* glsl */ `
uniform vec3 uBaseColor;
uniform vec3 uGridColor;
uniform vec3 uAvenueGlowColor;
uniform vec3 uCoolBokehColor;
uniform vec3 uSunDir;
uniform vec3 uSunHaloColor;
uniform float uNightFactor;
uniform float uSunsetFactor;
uniform float uOpacity;
uniform float uTime;

varying vec2 vLocalXZ;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  if (uOpacity <= 0.004) discard;
  float dist = length(vLocalXZ);
  float outerFade = 1.0 - smoothstep(34.0, 62.0, dist);
  if (outerFade <= 0.003) discard;

  // 微微偏转 16° 的建筑级俯瞰微缩都市肌理（绝不用生硬粗荧光线条，仅作若隐若现的雾底纵深）
  float c = 0.9613;
  float s = 0.2756;
  vec2 rotXZ = vec2(vLocalXZ.x * c - vLocalXZ.y * s, vLocalXZ.x * s + vLocalXZ.y * c);

  // 极淡都市街区肌理（低对比，仅在离中心 12m..46m 之间隐约可感）
  vec2 majorCell = abs(fract(rotXZ / 7.6 + 0.5) - 0.5) * 7.6;
  float majorHairline = 1.0 - smoothstep(0.03, 0.14, min(majorCell.x, majorCell.y));
  float ringMask = smoothstep(11.5, 22.0, dist) * (1.0 - smoothstep(38.0, 58.0, dist));

  vec3 col = uBaseColor;
  col = mix(col, uGridColor, majorHairline * mix(0.09, 0.18, uNightFactor) * ringMask);

  // 夜间/黄昏极稀疏柔和俯瞰都市微尘散景光点（像从 50 层高空俯瞰城市街灯，克制通透不杂乱）
  float bokehMask = clamp(uNightFactor + uSunsetFactor * 0.28, 0.0, 1.0) * ringMask;
  if (bokehMask > 0.01) {
    vec2 cell = rotXZ * 0.72;
    vec2 id = floor(cell);
    vec2 f = fract(cell) - 0.5;
    float rnd = hash21(id);
    if (rnd > 0.80) {
      float subA = hash21(id + vec2(17.1, 9.3));
      float subB = hash21(id + vec2(41.7, 23.1));
      vec2 off = (vec2(subA, subB) - 0.5) * 0.62;
      float d = length(f - off);
      float pt = smoothstep(0.14, 0.018, d);
      float halo = exp(-d * d * 24.0) * 0.24;
      float twinkle = 0.82 + 0.18 * sin(uTime * 0.5 + rnd * 28.0);
      vec3 ptCol = mix(uCoolBokehColor, uAvenueGlowColor, smoothstep(0.22, 0.78, subA));
      col += ptCol * (pt * 0.36 + halo) * twinkle * bokehMask * 0.42;
    }
  }

  // 随物理太阳方位微弱暮色暖晕铺染
  vec2 dirXZ = normalize(vLocalXZ + vec2(1e-4, 0.0));
  vec2 sunXZ = normalize(uSunDir.xz + vec2(1e-4, 0.0));
  float sunWarm = pow(max(0.0, dot(dirXZ, sunXZ)), 2.2) * (0.25 + 0.75 * uSunsetFactor);
  col += uSunHaloColor * sunWarm * ringMask * 0.14;

  // 主角悬浮平层下方完全柔和通透，绝不干扰展台落地暗影
  float alpha = outerFade * smoothstep(9.0, 20.0, dist) * mix(0.36, 0.86, uNightFactor) * uOpacity;
  if (alpha <= 0.003) discard;
  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(alpha, 0.0, 0.9));
  #include <colorspace_fragment>
}
`;

const CITY_TOWER_VERT = /* glsl */ `
attribute vec4 aTowerSize; // x: width, y: height, z: depth, w: seed

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalNormal;
varying vec2 vFacadeMeters;
varying vec2 vFacadeSpan;
varying float vLocalY;
varying float vTowerSeed;

void main() {
  vTowerSeed = aTowerSize.w;
  vLocalNormal = normal;
  vLocalY = clamp(position.y, 0.0, 1.0);
  float spanU = abs(normal.x) > 0.5 ? aTowerSize.z : aTowerSize.x;
  vFacadeMeters = vec2(uv.x * spanU, uv.y * aTowerSize.y);
  vFacadeSpan = vec2(spanU, aTowerSize.y);

  mat4 instMat = modelMatrix;
  #ifdef USE_INSTANCING
    instMat = modelMatrix * instanceMatrix;
  #endif
  vec4 wp = instMat * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(instMat) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CITY_TOWER_FRAG = /* glsl */ `
uniform vec2 uCenterXZ;
uniform vec3 uSunDir;
uniform vec3 uBodyLitColor;
uniform vec3 uBodyShadowColor;
uniform vec3 uRoofColor;
uniform vec3 uRimColor;
uniform vec3 uFogColor;
uniform vec3 uWarmWindowColor;
uniform vec3 uCoolWindowColor;
uniform float uRimStrength;
uniform float uWindowGlow;
uniform float uDayFacadeDetail;
uniform float uNightFactor;
uniform float uSnowFactor;
uniform float uOpacity;
uniform float uTime;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vLocalNormal;
varying vec2 vFacadeMeters;
varying vec2 vFacadeSpan;
varying float vLocalY;
varying float vTowerSeed;

float hash21(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

void main() {
  if (uOpacity <= 0.004) discard;

  vec2 relXZ = vWorldPos.xz - uCenterXZ;
  float dist = length(relXZ);
  float outerAlpha = 1.0 - smoothstep(42.0, 58.0, dist);
  float innerAlpha = smoothstep(11.5, 15.2, dist);
  float alpha = outerAlpha * innerAlpha * uOpacity;
  if (alpha <= 0.004) discard;

  vec3 N = normalize(vWorldNormal);
  vec3 sunDir = normalize(uSunDir);
  float isRoof = smoothstep(0.55, 0.88, vLocalNormal.y);

  // 1. 高级低对比建筑剪影三面明暗（日间极淡空气透视灰蓝，夜间深邃黑曜石剪影）
  float ndotl = dot(N, sunDir) * 0.5 + 0.5;
  float toneVar = 0.93 + 0.14 * vTowerSeed;
  vec3 facadeBase = mix(uBodyShadowColor, uBodyLitColor, smoothstep(0.18, 0.86, ndotl)) * toneVar;

  // 极细微玻璃幕墙水平层间线（仅 ~3.5% 对比，绝不出现廉价粗网格）
  float floorFreq = 3.45;
  float colFreq = 3.85;
  float floorFrac = fract(vFacadeMeters.y * floorFreq);
  float colFrac = fract(vFacadeMeters.x * colFreq);
  float spandrel = smoothstep(0.16, 0.28, floorFrac) * (1.0 - smoothstep(0.78, 0.90, floorFrac));
  float mullion = smoothstep(0.10, 0.20, colFrac) * (1.0 - smoothstep(0.82, 0.92, colFrac));
  facadeBase *= 1.0 + (spandrel * mullion - 0.5) * 0.048 * uDayFacadeDetail;

  // 屋顶极克制建筑收边 + 飘雪微霜
  vec2 roofEdge = min(vFacadeMeters, max(vec2(0.04), vFacadeSpan - vFacadeMeters));
  float parapet = 1.0 - smoothstep(0.04, 0.12, min(roofEdge.x, roofEdge.y));
  vec3 roofCol = uRoofColor * (1.0 - 0.10 * parapet) * (0.96 + 0.08 * vTowerSeed);
  roofCol = mix(roofCol, vec3(0.78, 0.83, 0.90), uSnowFactor * (1.0 - uNightFactor * 0.68) * 0.36);

  vec3 col = mix(facadeBase, roofCol, isRoof);

  // 2. 太阳方向极克制建筑棱线擦光（黄昏暮色暖铜轮廓尤为精致）
  float sunRim = pow(max(0.0, dot(N, sunDir)), 2.6) * (1.0 - isRoof);
  col += uRimColor * sunRim * uRimStrength * smoothstep(0.22, 0.96, vLocalY);

  // 建筑下部自然沉入高空雾气
  float heightLift = smoothstep(0.04, 0.62, vLocalY);
  col = mix(uFogColor, col, mix(0.18, 1.0, heightLift));

  // 3. 极精细万家灯火（真实 50 层高空俯瞰微光尺度：稀疏暖金 + 微冷白针尖/细带散景，克制高定）
  if (uWindowGlow > 0.008 && isRoof < 0.5) {
    float sideId = abs(vLocalNormal.x) > 0.5
      ? (vLocalNormal.x > 0.0 ? 1.0 : 2.0)
      : (vLocalNormal.z > 0.0 ? 3.0 : 4.0);

    float marginX = smoothstep(0.08, 0.18, vFacadeMeters.x) * smoothstep(0.08, 0.18, vFacadeSpan.x - vFacadeMeters.x);
    float topCutoff = 1.0 - smoothstep(0.90, 0.97, vLocalY);
    float botCutoff = smoothstep(0.22, 0.48, vLocalY);
    float usableFacade = marginX * topCutoff * botCutoff;

    float floorIdx = floor(vFacadeMeters.y * floorFreq);
    float bayIdx = floor(vFacadeMeters.x * colFreq);
    float fLocal = fract(vFacadeMeters.y * floorFreq);
    float bLocal = fract(vFacadeMeters.x * colFreq);

    // 稀疏住宅/办公分段亮灯（高空豪宅俯瞰万家灯火：通透克制、暖金微冷白错落散景，绝不杂乱）
    float suiteIdx = floor(bayIdx * 0.36);
    float floorRand = hash21(vec2(floorIdx + vTowerSeed * 71.3, sideId * 13.7 + vTowerSeed * 19.1));
    float suiteRand = hash21(vec2(suiteIdx + floorIdx * 3.1, sideId * 29.3 + vTowerSeed * 53.7));
    float bayRand = hash21(vec2(bayIdx + floorIdx * 11.3, sideId * 7.1 + vTowerSeed * 97.3));

    float towerOccupancy = mix(0.13, 0.30, smoothstep(0.18, 0.95, vTowerSeed));
    float isLit = step(1.0 - towerOccupancy, floorRand * 0.50 + suiteRand * 0.50) * step(0.36, bayRand);

    float wx = smoothstep(0.10, 0.28, bLocal) * smoothstep(0.10, 0.28, 1.0 - bLocal);
    float wy = smoothstep(0.24, 0.42, fLocal) * smoothstep(0.24, 0.42, 1.0 - fLocal);
    float paneMask = wx * wy;

    float warmPick = smoothstep(0.20, 0.76, hash21(vec2(suiteIdx * 5.7 + floorIdx, vTowerSeed * 41.0)));
    vec3 winCol = mix(uCoolWindowColor, uWarmWindowColor, warmPick);
    float brightness = (0.48 + 0.52 * bayRand) * (0.94 + 0.06 * sin(uTime * 0.42 + bayRand * 25.0));

    // 约 18% 远景地标塔冠有一道极克制建筑顶沿微光
    float isLandmark = step(0.82, vTowerSeed);
    float crownLine = isLandmark * smoothstep(0.952, 0.978, vLocalY) * (1.0 - smoothstep(0.984, 0.996, vLocalY)) * marginX * 0.38;

    float distFade = 1.0 - smoothstep(30.0, 56.0, dist) * 0.44;
    col += winCol * (isLit * paneMask * usableFacade * brightness * 0.96 + crownLine) * uWindowGlow * distFade;
  }

  // 4. 强烈柔和的空气透视径向雾融（日间如远山烟雾般轻淡、夜间柔融于深蓝黑曜石天幕）
  float aerialFog = smoothstep(14.5, 48.0, dist);
  float verticalMist = 1.0 - smoothstep(-16.0, -7.2, vWorldPos.y);
  float baseHaze = mix(0.50, 0.12, uNightFactor);
  float totalFog = clamp(baseHaze + aerialFog * mix(0.48, 0.74, uNightFactor) + verticalMist * 0.46, 0.0, 0.96);
  col = mix(col, uFogColor, totalFog);

  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(alpha, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

const CITY_HORIZON_BAND_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldDir;

void main() {
  vUv = uv;
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CITY_HORIZON_BAND_FRAG = /* glsl */ `
uniform vec3 uSilhouetteColor;
uniform vec3 uHorizonGlowColor;
uniform vec3 uBokehWarmColor;
uniform vec3 uBokehCoolColor;
uniform float uNightFactor;
uniform float uSunsetFactor;
uniform float uOpacity;
uniform float uTime;

varying vec2 vUv;
varying vec3 vWorldDir;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

void main() {
  if (uOpacity <= 0.004) discard;
  float y = vUv.y;

  float ang = vUv.x * 6.2831853;
  float clusterWave = 0.5 + 0.5 * sin(ang * 3.0 + 0.6) * cos(ang * 2.0 - 0.4);
  float colA = floor(vUv.x * 136.0);
  float colB = floor(vUv.x * 78.0 + 0.35);
  float hFar = 0.24 + 0.21 * hash11(colA) * (0.45 + 0.55 * clusterWave);
  float hMid = 0.20 + 0.16 * hash11(colB + 41.0) * (0.5 + 0.5 * sin(ang * 4.0 - 1.1));
  float crest = max(hFar, hMid);

  float bodyMask = 1.0 - smoothstep(crest - 0.012, crest + 0.015, y);
  float bottomFade = smoothstep(0.02, 0.22, y);
  float topGlow = exp(-pow((y - crest) * 11.0, 2.0)) * (0.24 + 0.76 * uSunsetFactor);

  vec3 col = mix(uSilhouetteColor, uHorizonGlowColor, topGlow * 0.52);

  float bokehMask = clamp(uNightFactor + uSunsetFactor * 0.28, 0.0, 1.0);
  if (bokehMask > 0.01 && bodyMask > 0.05) {
    vec2 g = vec2(vUv.x * 220.0, y * 34.0);
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float rnd = hash21(id);
    if (rnd > 0.85) {
      float sub = hash21(id + vec2(11.3, 5.7));
      vec2 off = (vec2(sub, hash21(id + vec2(27.1, 13.9))) - 0.5) * 0.45;
      float d = length(f - off);
      float dotGlow = smoothstep(0.20, 0.02, d) * smoothstep(0.08, 0.26, y) * (1.0 - smoothstep(crest - 0.04, crest, y));
      float twinkle = 0.80 + 0.20 * sin(uTime * 0.65 + rnd * 30.0);
      vec3 bCol = mix(uBokehCoolColor, uBokehWarmColor, smoothstep(0.25, 0.75, sub));
      col += bCol * dotGlow * twinkle * bokehMask * 0.36;
    }
  }

  float bandAlpha = (bodyMask * bottomFade * mix(0.18, 0.62, uNightFactor) + topGlow * 0.18) * uOpacity;
  if (bandAlpha <= 0.003) discard;
  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(bandAlpha, 0.0, 0.74));
  #include <colorspace_fragment>
}
`;

interface CityTowerPlacement {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY: number;
  seed: number;
  topY: number;
}

function generateCitySkylinePlacements(
  cx: number,
  cz: number,
  houseHalfW: number,
  houseHalfD: number
): CityTowerPlacement[] {
  const rand = createSeededRandom(624112);
  const placements: CityTowerPlacement[] = [];
  const cityGridAngle = THREE.MathUtils.degToRad(16);
  // 留足优雅呼吸间距：让 110㎡ 悬浮大平层如高空豪宅般凌驾于远景城市之上，绝不贴脸压迫
  const clearHalfW = houseHalfW + PEDESTAL_DECK_MARGIN_M * 0.5 + 4.2;
  const clearHalfD = houseHalfD + PEDESTAL_DECK_MARGIN_M * 0.5 + 4.2;
  const minCenterDist = Math.hypot(clearHalfW, clearHalfD) + 0.6;

  // 三大有机 CBD 天际线集群方向（西北金融城、东北滨江高楼群、西南商务群）
  const clusterAngles = [-Math.PI * 0.74, -Math.PI * 0.22, Math.PI * 0.80];

  const isClearOfPedestalAndPeers = (
    dx: number,
    dz: number,
    w: number,
    d: number,
    allowSteppedCrown = false
  ): boolean => {
    const r = Math.hypot(dx, dz);
    const footprintR = Math.hypot(w * 0.5, d * 0.5);
    if (r - footprintR < minCenterDist) return false;
    if (Math.abs(dx) - footprintR < clearHalfW && Math.abs(dz) - footprintR < clearHalfD) {
      return false;
    }
    if (allowSteppedCrown) return true;
    const wx = cx + dx;
    const wz = cz + dz;
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      const minGap = (Math.max(w, d) + Math.max(p.w, p.d)) * 0.58 + 0.45;
      if (Math.hypot(wx - p.x, wz - p.z) < minGap) return false;
    }
    return true;
  };

  const clusterGainAtAngle = (ang: number): number => {
    let best = 0;
    for (const ca of clusterAngles) {
      const diff = Math.atan2(Math.sin(ang - ca), Math.cos(ang - ca));
      const g = Math.exp(-(diff * diff) / 0.34);
      if (g > best) best = g;
    }
    return best;
  };

  // 纤细高定微缩都市体量（比平层尺度更精致细腻，立刻拉出 50 层高空俯瞰空间纵深）
  const tiers: ReadonlyArray<{
    count: number;
    rMin: number;
    rMax: number;
    wMin: number;
    wMax: number;
    topMin: number;
    topMax: number;
    seFrontClampY: number;
  }> = [
    // 内圈低矮微缩街区（高度压低在 -11.2m..-6.8m，前景更低沉，营造深邃高空俯视落差）
    { count: 66, rMin: 15.2, rMax: 23.8, wMin: 0.90, wMax: 1.88, topMin: -11.2, topMax: -6.8, seFrontClampY: -10.8 },
    // 中圈修长现代超高层集群（填充左上/右上远景大片留白，层次舒朗）
    { count: 112, rMin: 23.5, rMax: 37.8, wMin: 1.02, wMax: 2.25, topMin: -8.4, topMax: -2.2, seFrontClampY: -9.4 },
    // 外圈地平线地标塔群（柔雾消融进天际线，兼顾低仰角环绕全景）
    { count: 84, rMin: 37.4, rMax: 53.5, wMin: 1.32, wMax: 2.75, topMin: -5.6, topMax: 2.4, seFrontClampY: -6.8 },
  ];

  for (const tier of tiers) {
    let placed = 0;
    let attempts = 0;
    while (placed < tier.count && attempts < tier.count * 12) {
      attempts += 1;
      const ang = (placed / tier.count) * Math.PI * 2 + (rand() - 0.5) * 0.38;
      const r = THREE.MathUtils.lerp(tier.rMin, tier.rMax, Math.pow(rand(), 0.92));
      const dx = Math.cos(ang) * r;
      const dz = Math.sin(ang) * r;
      const w = THREE.MathUtils.lerp(tier.wMin, tier.wMax, rand());
      const d = THREE.MathUtils.lerp(tier.wMin, tier.wMax, rand());

      if (!isClearOfPedestalAndPeers(dx, dz, w, d)) continue;

      const clusterBoost = clusterGainAtAngle(ang);
      const seDot = clamp((dx * 0.58 + dz * 0.81) / Math.max(1, r), -1, 1);
      const isSeForeground = smoothstep(-0.08, 0.72, seDot);
      const rawTopY = THREE.MathUtils.lerp(
        tier.topMin,
        tier.topMax,
        clamp(rand() * 0.62 + clusterBoost * 0.52, 0, 1)
      );
      const topY = THREE.MathUtils.lerp(rawTopY, Math.min(rawTopY, tier.seFrontClampY), isSeForeground);
      const h = Math.max(4.2, topY - CITY_TOWER_BASE_Y);
      const rotY = cityGridAngle + (rand() > 0.72 ? Math.PI * 0.5 : 0) + (rand() - 0.5) * 0.07;
      const seed = rand();

      placements.push({ x: cx + dx, z: cz + dz, w, h, d, rotY, seed, topY });
      placed += 1;

      // 约 26% 集群高楼叠加纤细收分塔冠（同 InstancedMesh 零额外 Draw Call，强化现代天际线辨识度）
      if (clusterBoost > 0.38 && rand() < 0.26 && isSeForeground < 0.42) {
        const crownW = w * (0.54 + rand() * 0.16);
        const crownD = d * (0.54 + rand() * 0.16);
        const crownTopY = topY + 0.75 + rand() * 1.45;
        const crownH = Math.max(1.8, crownTopY - (topY - 0.5));
        placements.push({
          x: cx + dx + (rand() - 0.5) * 0.12,
          z: cz + dz + (rand() - 0.5) * 0.12,
          w: crownW,
          h: crownH,
          d: crownD,
          rotY,
          seed: clamp(seed + 0.11, 0, 0.99),
          topY: crownTopY,
        });
      }
    }
  }

  return placements;
}

function buildCitySkylineSurroundings(
  compiled: CompiledFloorPlan,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): SceneSurroundingsController {
  const root = new THREE.Group();
  root.name = 'surroundings_city_skyline';
  root.visible = false;

  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const houseHalfW = mm(compiled.boundsMm.width) * 0.5;
  const houseHalfD = mm(compiled.boundsMm.depth) * 0.5;

  // Draw Call 1: 底部都市肌理柔雾与微尘散景
  const floorGeo = trackGeo(new THREE.PlaneGeometry(136, 136));
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: CITY_FLOOR_MIST_VERT,
      fragmentShader: CITY_FLOOR_MIST_FRAG,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uBaseColor: { value: new THREE.Color(0x060a12) },
        uGridColor: { value: new THREE.Color(0x162236) },
        uAvenueGlowColor: { value: new THREE.Color(0xf4cb88) },
        uCoolBokehColor: { value: new THREE.Color(0xb8d4f8) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
        uSunHaloColor: { value: new THREE.Color(0x3a4f70) },
        uNightFactor: { value: 1 },
        uSunsetFactor: { value: 0 },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      },
    })
  );
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.name = 'city_urban_floor_mist';
  floorMesh.position.set(cx, CITY_FLOOR_MIST_Y, cz);
  floorMesh.renderOrder = -40;
  floorMesh.frustumCulled = false;
  floorMesh.raycast = NO_RAYCAST;
  root.add(floorMesh);

  // Draw Call 2: 单合批 InstancedMesh 现代高层城市天际线建筑群
  const placements = generateCitySkylinePlacements(cx, cz, houseHalfW, houseHalfD);
  const unitTowerGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  unitTowerGeo.translate(0, 0.5, 0);

  const towerSizes = new Float32Array(placements.length * 4);
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    towerSizes[i * 4] = p.w;
    towerSizes[i * 4 + 1] = p.h;
    towerSizes[i * 4 + 2] = p.d;
    towerSizes[i * 4 + 3] = p.seed;
  }
  unitTowerGeo.setAttribute('aTowerSize', new THREE.InstancedBufferAttribute(towerSizes, 4));

  const towerMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: CITY_TOWER_VERT,
      fragmentShader: CITY_TOWER_FRAG,
      transparent: true,
      depthWrite: true,
      toneMapped: false,
      uniforms: {
        uCenterXZ: { value: new THREE.Vector2(cx, cz) },
        uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
        uBodyLitColor: { value: new THREE.Color(0x141e30) },
        uBodyShadowColor: { value: new THREE.Color(0x080d17) },
        uRoofColor: { value: new THREE.Color(0x111a2a) },
        uRimColor: { value: new THREE.Color(0x4b6894) },
        uFogColor: { value: new THREE.Color(0x090f1b) },
        uWarmWindowColor: { value: new THREE.Color(0xffd694) },
        uCoolWindowColor: { value: new THREE.Color(0xc4dcf8) },
        uRimStrength: { value: 0.22 },
        uWindowGlow: { value: 0.9 },
        uDayFacadeDetail: { value: 0.35 },
        uNightFactor: { value: 1 },
        uSnowFactor: { value: 0 },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      },
    })
  );

  const towersMesh = new THREE.InstancedMesh(unitTowerGeo, towerMat, placements.length);
  towersMesh.name = 'city_skyline_towers';
  towersMesh.renderOrder = -30;
  towersMesh.frustumCulled = false;
  towersMesh.castShadow = false;
  towersMesh.receiveShadow = false;
  towersMesh.raycast = NO_RAYCAST;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const baseY = p.topY - p.h;
    dummy.position.set(p.x, baseY, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(p.w, p.h, p.d);
    dummy.updateMatrix();
    towersMesh.setMatrixAt(i, dummy.matrix);
  }
  towersMesh.instanceMatrix.needsUpdate = true;
  root.add(towersMesh);

  // Draw Call 3: 360° 远景天际线柔雾轮廓与散景环带（低仰角环绕无缝衔接天幕）
  const bandGeo = trackGeo(new THREE.CylinderGeometry(60, 60, 22, 64, 1, true));
  const bandMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: CITY_HORIZON_BAND_VERT,
      fragmentShader: CITY_HORIZON_BAND_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uSilhouetteColor: { value: new THREE.Color(0x0e1626) },
        uHorizonGlowColor: { value: new THREE.Color(0x283a58) },
        uBokehWarmColor: { value: new THREE.Color(0xffd28e) },
        uBokehCoolColor: { value: new THREE.Color(0xbcd6f8) },
        uNightFactor: { value: 1 },
        uSunsetFactor: { value: 0 },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
      },
    })
  );
  const bandMesh = new THREE.Mesh(bandGeo, bandMat);
  bandMesh.name = 'city_horizon_bokeh_band';
  bandMesh.position.set(cx, 0.2, cz);
  bandMesh.renderOrder = -50;
  bandMesh.frustumCulled = false;
  bandMesh.raycast = NO_RAYCAST;
  root.add(bandMesh);

  const targetLit = new THREE.Color();
  const targetShadow = new THREE.Color();
  const targetRoof = new THREE.Color();
  const targetRim = new THREE.Color();
  const targetFog = new THREE.Color();
  const targetFloorBase = new THREE.Color();
  const targetFloorGrid = new THREE.Color();
  const targetBandSil = new THREE.Color();
  const targetBandGlow = new THREE.Color();
  const tmpColorA = new THREE.Color();
  const tmpColorB = new THREE.Color();

  // 克制高级影调：夜间深黑曜石蓝黑剪影、黄昏深紫褐配暖铜擦光、日间极淡空气透视雾蓝灰
  const NIGHT_LIT = new THREE.Color(0x162034);
  const NIGHT_SHADOW = new THREE.Color(0x080d18);
  const NIGHT_ROOF = new THREE.Color(0x121b2c);
  const NIGHT_RIM = new THREE.Color(0x4b6a9a);
  const NIGHT_GRID = new THREE.Color(0x1a2840);

  const SUNSET_LIT = new THREE.Color(0x6e4b4c);
  const SUNSET_SHADOW = new THREE.Color(0x1b1e33);
  const SUNSET_ROOF = new THREE.Color(0x363144);
  const SUNSET_RIM = new THREE.Color(0xffab59);
  const SUNSET_GRID = new THREE.Color(0x3d2f3c);

  const DAY_LIT = new THREE.Color(0xd7dee8);
  const DAY_SHADOW = new THREE.Color(0xc2ccd8);
  const DAY_ROOF = new THREE.Color(0xe3e8ef);
  const DAY_RIM = new THREE.Color(0xf8f6f0);
  const DAY_GRID = new THREE.Color(0xc5ceda);

  const DAWN_LIT = new THREE.Color(0xc3cedc);
  const DAWN_SHADOW = new THREE.Color(0xa9b6c7);
  const DAWN_ROOF = new THREE.Color(0xd5dbe4);
  const DAWN_RIM = new THREE.Color(0xffddb3);
  const DAWN_GRID = new THREE.Color(0xb0bac8);

  let initialized = false;

  const update: SceneSurroundingsController['update'] = ({
    solar,
    theme,
    weather,
    reveal,
    alpha,
    elapsedSec,
  }) => {
    const safeReveal = clamp(reveal, 0, 1);
    root.visible = safeReveal > 0.005;
    if (!root.visible) {
      floorMat.uniforms.uOpacity.value = 0;
      towerMat.uniforms.uOpacity.value = 0;
      bandMat.uniforms.uOpacity.value = 0;
      return;
    }

    const riseOffset = -(1 - safeReveal) * 2.2;
    towersMesh.position.y = riseOffset;
    floorMesh.position.y = CITY_FLOOR_MIST_Y + riseOffset * 0.5;

    const nightFactor = solar.isNightLunar
      ? 1
      : smoothstep(0.82, 0.98, solar.indoorWarmBalance);
    const sunsetFactor =
      !solar.isNightLunar && solar.azimuthDeg > 195
        ? smoothstep(0.32, 0.78, solar.indoorWarmBalance) * (1 - nightFactor)
        : 0;
    const dawnFactor =
      !solar.isNightLunar && solar.azimuthDeg < 125
        ? smoothstep(0.24, 0.62, solar.indoorWarmBalance) * (1 - nightFactor)
        : 0;
    const dayFactor = clamp(1 - nightFactor - sunsetFactor - dawnFactor, 0, 1);

    const blendPalette = (
      out: THREE.Color,
      dayC: THREE.Color,
      dawnC: THREE.Color,
      sunsetC: THREE.Color,
      nightC: THREE.Color
    ) => {
      out.setRGB(
        dayC.r * dayFactor + dawnC.r * dawnFactor + sunsetC.r * sunsetFactor + nightC.r * nightFactor,
        dayC.g * dayFactor + dawnC.g * dawnFactor + sunsetC.g * sunsetFactor + nightC.g * nightFactor,
        dayC.b * dayFactor + dawnC.b * dawnFactor + sunsetC.b * sunsetFactor + nightC.b * nightFactor
      );
      return out;
    };

    blendPalette(targetLit, DAY_LIT, DAWN_LIT, SUNSET_LIT, NIGHT_LIT);
    blendPalette(targetShadow, DAY_SHADOW, DAWN_SHADOW, SUNSET_SHADOW, NIGHT_SHADOW);
    blendPalette(targetRoof, DAY_ROOF, DAWN_ROOF, SUNSET_ROOF, NIGHT_ROOF);
    blendPalette(targetRim, DAY_RIM, DAWN_RIM, SUNSET_RIM, NIGHT_RIM);
    blendPalette(targetFloorGrid, DAY_GRID, DAWN_GRID, SUNSET_GRID, NIGHT_GRID);

    targetFog.copy(solar.backdropFloorColor).lerp(solar.backdropHorizonColor, nightFactor > 0.5 ? 0.34 : 0.48);
    targetFloorBase.copy(solar.backdropFloorColor).lerp(solar.backdropHorizonColor, 0.14);
    targetBandSil.copy(targetShadow).lerp(solar.backdropHorizonColor, nightFactor > 0.5 ? 0.25 : 0.62);
    targetBandGlow.copy(solar.backdropHorizonColor).lerp(solar.backdropHaloColor, 0.42);

    const snowFactor = weather === 'snow' ? 1 : 0;
    if (weather === 'snow') {
      tmpColorA.setHex(nightFactor > 0.5 ? 0x243042 : 0xdce4ee);
      targetLit.lerp(tmpColorA, 0.32);
      targetShadow.lerp(tmpColorA, 0.24);
    } else if (weather === 'rain') {
      targetLit.multiplyScalar(0.84);
      targetShadow.multiplyScalar(0.84);
    } else if (weather === 'cloudy') {
      tmpColorB.copy(solar.backdropHorizonColor);
      targetLit.lerp(tmpColorB, 0.24);
    }

    const targetWindowGlow = clamp(
      nightFactor * 0.96 + sunsetFactor * 0.44 + dawnFactor * 0.06,
      0,
      1
    );
    const targetRimStrength =
      nightFactor * 0.22 + sunsetFactor * 0.68 + dawnFactor * 0.30 + dayFactor * 0.12;
    const targetDayDetail = clamp(
      dayFactor * 0.72 + dawnFactor * 0.58 + sunsetFactor * 0.50 + nightFactor * 0.18,
      0.16,
      0.8
    );

    void theme;

    const safeTime = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const a = !initialized || alpha >= 1 ? 1 : clamp(alpha, 0, 1);
    initialized = true;

    const lerpUniformColor = (u: { value: THREE.Color }, tgt: THREE.Color) => {
      if (a >= 1) u.value.copy(tgt);
      else u.value.lerp(tgt, a);
    };
    const lerpUniformNum = (u: { value: number }, tgt: number) => {
      if (a >= 1) u.value = tgt;
      else u.value += (tgt - u.value) * a;
    };

    lerpUniformColor(towerMat.uniforms.uBodyLitColor, targetLit);
    lerpUniformColor(towerMat.uniforms.uBodyShadowColor, targetShadow);
    lerpUniformColor(towerMat.uniforms.uRoofColor, targetRoof);
    lerpUniformColor(towerMat.uniforms.uRimColor, targetRim);
    lerpUniformColor(towerMat.uniforms.uFogColor, targetFog);
    if (a >= 1) towerMat.uniforms.uSunDir.value.copy(solar.sunDir);
    else towerMat.uniforms.uSunDir.value.lerp(solar.sunDir, a).normalize();
    lerpUniformNum(towerMat.uniforms.uRimStrength, targetRimStrength);
    lerpUniformNum(towerMat.uniforms.uWindowGlow, targetWindowGlow);
    lerpUniformNum(towerMat.uniforms.uDayFacadeDetail, targetDayDetail);
    lerpUniformNum(towerMat.uniforms.uNightFactor, nightFactor);
    lerpUniformNum(towerMat.uniforms.uSnowFactor, snowFactor);
    towerMat.uniforms.uOpacity.value = safeReveal;
    towerMat.uniforms.uTime.value = safeTime;

    lerpUniformColor(floorMat.uniforms.uBaseColor, targetFloorBase);
    lerpUniformColor(floorMat.uniforms.uGridColor, targetFloorGrid);
    lerpUniformColor(floorMat.uniforms.uSunHaloColor, solar.backdropHaloColor);
    if (a >= 1) floorMat.uniforms.uSunDir.value.copy(solar.sunDir);
    else floorMat.uniforms.uSunDir.value.lerp(solar.sunDir, a).normalize();
    lerpUniformNum(floorMat.uniforms.uNightFactor, nightFactor);
    lerpUniformNum(floorMat.uniforms.uSunsetFactor, sunsetFactor);
    floorMat.uniforms.uOpacity.value = safeReveal;
    floorMat.uniforms.uTime.value = safeTime;

    lerpUniformColor(bandMat.uniforms.uSilhouetteColor, targetBandSil);
    lerpUniformColor(bandMat.uniforms.uHorizonGlowColor, targetBandGlow);
    lerpUniformNum(bandMat.uniforms.uNightFactor, nightFactor);
    lerpUniformNum(bandMat.uniforms.uSunsetFactor, sunsetFactor);
    bandMat.uniforms.uOpacity.value = safeReveal;
    bandMat.uniforms.uTime.value = safeTime;
  };

  const metadata: SceneSurroundingsMetadata = {
    kind: 'city_skyline',
    drawCallBudget: 3,
    towerCount: placements.length,
    treeCount: 0,
    canopyClusterCount: 0,
    hedgeCount: 0,
    stoneWallCount: 0,
    bollardCount: 0,
    towerFootprintsM: placements.map((p) => ({
      x: p.x,
      z: p.z,
      halfW: p.w * 0.5,
      halfD: p.d * 0.5,
      topY: p.topY,
    })),
    gardenObstaclesM: [],
  };

  return {
    root,
    kind: 'city_skyline',
    metadata,
    update,
    dispose: () => {},
  };
}

// =========================================================================
// 2. 180㎡ 车家独栋极简建筑沙盘级私家庭院园林（严格 7 Draw Calls）
//    1. 羽化哑光园林地坪 + 车行石板道 + 连续建筑石材庭院步径 + 8 盏 2700K 地脚柔光
//    2. 雕塑多杆常绿乔木树干（InstancedMesh）
//    3. 细腻高模级雕塑云团分层常绿树冠（含宽冠乔木/挺拔柱柏/林下灌木云，InstancedMesh）
//    4. 极简直角微倒角建筑修剪绿篱（InstancedMesh）
//    5. 极简石材微景墙与车行道低矮石缘（InstancedMesh）
//    6. 8 盏纤细哑光深铜矮柱庭院灯灯体（InstancedMesh）
//    7. 8 盏 2700K 暖金庭院灯微光灯槽（InstancedMesh）
// =========================================================================

interface VillaTreeSpec {
  x: number;
  z: number;
  height: number;
  canopySpread: number;
  rotY: number;
  shadeIdx: number;
  silhouette: 'canopy' | 'columnar';
}

interface VillaBoxSpec {
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rotY?: number;
}

// 8 盏极克制 2700K 矮柱庭院地脚灯（沿入户门廊、东南庭院转角、东侧落地窗石径与北侧露台外围分布，严禁进入车库车道 x∈[-0.4, 7.3]）
const VILLA_BOLLARD_COORDS: ReadonlyArray<readonly [number, number]> = [
  [7.55, 20.95],  // 入户门廊西侧（界定车行与步行动线）
  [10.25, 20.95], // 入户门廊东侧
  [10.25, 24.1],  // 入户石径外延东侧
  [14.1, 21.15],  // 东南庭院步径转角
  [16.9, 15.8],   // 东侧餐厨落地窗外庭院步径南段
  [16.9, 10.2],   // 东侧客厅落地窗外庭院步径中段
  [16.9, 4.6],    // 东侧步径北段（通往户外木露台）
  [12.1, -1.35],  // 北侧户外木露台外围庭院路径
];

// 13 株雕塑感建筑级哑光常绿乔木（错落舒展的建筑沙盘多杆云冠乔木，避免“糖葫芦”柱形）：
// 严格避让车库驶入驶出路线（x∈[-0.5, 7.8], z>=19.5）及 45° 东南黄金主视角正面遮挡
const VILLA_TREE_SPECS: ReadonlyArray<VillaTreeSpec> = [
  // 西北静谧主卧与西墙林带
  { x: -3.05, z: 1.35, height: 3.6, canopySpread: 1.38, rotY: 0.4, shadeIdx: 0, silhouette: 'canopy' },
  { x: -5.25, z: 4.65, height: 4.05, canopySpread: 1.18, rotY: 1.9, shadeIdx: 2, silhouette: 'canopy' },
  { x: -2.85, z: 7.75, height: 2.95, canopySpread: 1.12, rotY: 3.1, shadeIdx: 1, silhouette: 'canopy' },
  { x: -5.65, z: 11.2, height: 3.8, canopySpread: 1.44, rotY: 4.5, shadeIdx: 3, silhouette: 'canopy' },
  { x: -3.35, z: 14.95, height: 3.05, canopySpread: 1.16, rotY: 0.9, shadeIdx: 0, silhouette: 'canopy' },
  { x: -5.35, z: 18.85, height: 3.35, canopySpread: 1.24, rotY: 2.6, shadeIdx: 2, silhouette: 'canopy' },
  // 北侧建筑与露台背景林带
  { x: 1.15, z: -3.25, height: 3.45, canopySpread: 1.34, rotY: 5.1, shadeIdx: 1, silhouette: 'canopy' },
  { x: 4.85, z: -4.45, height: 4.15, canopySpread: 1.32, rotY: 1.3, shadeIdx: 3, silhouette: 'canopy' },
  { x: 6.45, z: -2.45, height: 2.75, canopySpread: 1.04, rotY: 3.8, shadeIdx: 0, silhouette: 'canopy' },
  { x: 11.85, z: -3.35, height: 3.5, canopySpread: 1.32, rotY: 2.2, shadeIdx: 2, silhouette: 'canopy' },
  { x: 15.55, z: -2.65, height: 3.85, canopySpread: 1.22, rotY: 4.8, shadeIdx: 1, silhouette: 'canopy' },
  // 东北露台外缘与远东侧景树（距东墙 >= 3.3m，仅框定右侧画面边际，绝不挡客厅落地窗）
  { x: 18.65, z: 1.65, height: 3.35, canopySpread: 1.26, rotY: 0.7, shadeIdx: 0, silhouette: 'canopy' },
  { x: 20.15, z: 6.45, height: 2.95, canopySpread: 1.12, rotY: 3.5, shadeIdx: 3, silhouette: 'canopy' },
];

// 极简线性建筑修剪绿篱（利落几何体量紧贴石材微景墙与路径外缘，东南前景严控 <= 0.36m 绝不挡建筑）
const VILLA_HEDGE_SPECS: ReadonlyArray<VillaBoxSpec> = [
  // 北侧紧贴景墙的长条建筑修剪绿篱
  { x: 1.6, z: -1.88, w: 5.6, h: 0.62, d: 0.56 },
  { x: 12.6, z: -1.96, w: 5.8, h: 0.56, d: 0.52 },
  // 西侧紧贴景墙的长条建筑修剪绿篱
  { x: -3.45, z: 1.8, w: 0.56, h: 0.64, d: 6.6 },
  { x: -3.55, z: 12.8, w: 0.56, h: 0.58, d: 4.8 },
  // 车库车道西侧外缘连续修剪绿篱（严格位于 x = -1.25，距车道边 x=0.18 留足 1.1m 安全余量）
  { x: -1.25, z: 23.2, w: 0.56, h: 0.44, d: 5.2 },
  // 入户门廊东侧极低修剪地被带（紧贴低矮花池石缘，高度 0.32m 丝毫不挡建筑）
  { x: 12.8, z: 22.15, w: 4.4, h: 0.32, d: 0.48 },
  // 东侧庭院步径外缘连续极低建筑地被绿篱（x = 18.05，高度 0.36m 保持客厅落地窗 100% 通透）
  { x: 18.05, z: 12.4, w: 0.52, h: 0.36, d: 8.6 },
  { x: 17.85, z: 2.6, w: 0.52, h: 0.46, d: 3.4 },
];

// 极简建筑石材微景墙与低矮庭院石缘（呼应 1:50 哑光石灰岩展台语言）
const VILLA_STONE_WALL_SPECS: ReadonlyArray<VillaBoxSpec> = [
  // 西北角 L 型极简建筑景墙（安藤式低调水平体量）
  { x: -3.95, z: 1.55, w: 0.24, h: 1.02, d: 7.6 },
  { x: 0.3, z: -2.35, w: 8.7, h: 0.96, d: 0.24 },
  // 户外露台北侧低矮石材挡景墙
  { x: 12.6, z: -2.42, w: 6.4, h: 0.82, d: 0.24 },
  // 东北角低矮衔接矮墙
  { x: 17.45, z: -0.45, w: 0.24, h: 0.68, d: 3.7 },
  // 西侧中段低矮景墙
  { x: -4.08, z: 12.8, w: 0.24, h: 0.86, d: 5.4 },
  // 车行道西侧极简石材矮缘（严格位于 x = -1.78，完全避开车库进出车流）
  { x: -1.78, z: 23.3, w: 0.24, h: 0.44, d: 6.0 },
  // 东南入户转角极简长条花池石缘
  { x: 12.8, z: 22.65, w: 4.8, h: 0.30, d: 0.32 },
];

// 细腻柔滑林下观赏灌木云（全部紧贴景墙拐角与乔木根部，绝不零散孤立，复用树冠 InstancedMesh 0 Draw Call）
const VILLA_UNDERSTORY_MOUNDS: ReadonlyArray<{ x: number; z: number; sx: number; sy: number; sz: number; shadeIdx: number }> = [
  { x: -2.65, z: -1.1, sx: 0.86, sy: 0.44, sz: 0.78, shadeIdx: 1 },
  { x: -3.45, z: 5.8, sx: 0.92, sy: 0.46, sz: 0.82, shadeIdx: 2 },
  { x: -3.35, z: 15.8, sx: 0.84, sy: 0.42, sz: 0.76, shadeIdx: 0 },
  { x: 4.45, z: -2.65, sx: 0.90, sy: 0.46, sz: 0.80, shadeIdx: 1 },
  { x: 8.8, z: -2.15, sx: 0.82, sy: 0.40, sz: 0.72, shadeIdx: 3 },
  { x: 16.55, z: -1.65, sx: 0.86, sy: 0.44, sz: 0.76, shadeIdx: 0 },
  { x: 18.4, z: 5.5, sx: 0.82, sy: 0.38, sz: 0.76, shadeIdx: 2 },
];

/** 构建多杆雕塑感建筑乔木主干（比例沉稳自然，枝干自然伸入树冠核心） */
function createSculptedTreeTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const addBranch = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    rBot: number,
    rTop: number,
    radialSegs = 7
  ) => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const cyl = new THREE.CylinderGeometry(rTop, rBot, len, radialSegs, 1, false);
    const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.clone().normalize()
    );
    const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    cyl.applyMatrix4(mat);
    parts.push(cyl);
  };

  // 根部微扩、自然微倾的雕塑主干（分叉位降低至 0.32，呈现雅致多杆庭院观赏木比例）
  const base = new THREE.Vector3(0, -0.04, 0);
  const fork = new THREE.Vector3(0.015, 0.32, -0.01);
  addBranch(base, fork, 0.088, 0.056, 8);

  const b1Mid = new THREE.Vector3(0.12, 0.56, 0.07);
  const b1Tip = new THREE.Vector3(0.19, 0.76, 0.11);
  addBranch(fork, b1Mid, 0.046, 0.028, 7);
  addBranch(b1Mid, b1Tip, 0.028, 0.014, 6);

  const b2Mid = new THREE.Vector3(-0.13, 0.54, -0.08);
  const b2Tip = new THREE.Vector3(-0.22, 0.72, -0.13);
  addBranch(fork, b2Mid, 0.042, 0.024, 7);
  addBranch(b2Mid, b2Tip, 0.024, 0.012, 6);

  const b3Tip = new THREE.Vector3(0.02, 0.68, -0.18);
  addBranch(new THREE.Vector3(0.01, 0.28, -0.02), b3Tip, 0.034, 0.014, 6);

  const merged = mergeStaticGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

/**
 * 构建建筑摄影级 1:50 柔滑绒面雕塑树冠单簇（采用索引化 SphereGeometry 保证 100% 连续平滑顶点法线，彻底消除低模折面棱角）：
 * - 低频柔和有机曲面起伏 + 微微蓬松的云团比例 + 自然顶亮底暗自遮蔽顶点色。
 */
function createSculptedCanopyClusterGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 22, 14);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);

    // 丝滑低频有机叶团轮廓（索引化平滑法线，零多边形折痕）
    const lobe =
      1.0 +
      0.062 * Math.sin(nx * 2.5 + nz * 2.1) * Math.cos(ny * 2.0) +
      0.036 * Math.sin(nz * 3.6 - nx * 2.3 + 0.9);

    const yProfile = ny >= 0 ? ny * 0.70 : ny * 0.52;
    const xzSpread = ny < 0 ? 1.0 + Math.abs(ny) * 0.06 : 1.0;
    pos.setXYZ(i, nx * lobe * xzSpread, yProfile * lobe, nz * lobe * xzSpread);

    const ao = clamp(0.76 + (ny * 0.5 + 0.5) * 0.34, 0.70, 1.12);
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** 为常绿树冠材质注入建筑模型级微绒面边缘柔光（丝滑哑光，告别生硬多边形暗斑） */
function applyVelvetFoliageShader(material: THREE.MeshStandardMaterial): void {
  material.customProgramCacheKey = () => 'eevee_maquette_velvet_foliage_v1';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      // 柔和绒面微散射：柔化背光暗面，呈现 1:50 高定沙盘植绒常绿质感
      float fView = 1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);
      reflectedLight.indirectDiffuse += diffuseColor.rgb * pow(fView, 2.2) * 0.14;`
    );
  };
  material.needsUpdate = true;
}

/** 构建利落微倒角建筑修剪绿篱单元（极简几何建筑感，拒绝圆润面包条感） */
function createSculptedHedgeGeometry(): THREE.BufferGeometry {
  const geo = new RoundedBoxGeometry(1, 1, 1, 2, 0.045);
  geo.translate(0, 0.5, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = clamp(pos.getY(i), 0, 1);
    const ao = 0.78 + y * 0.28;
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** 为 180㎡ 园林地坪注入程序化莫兰迪苔绿草坪、车库石板车行道、连续建筑石材庭院步径、8 盏 2700K 地脚柔光与柔和径向羽化 */
function applyVillaGardenGroundShader(
  material: THREE.MeshStandardMaterial,
  houseW: number,
  houseD: number,
  bollardCoords: ReadonlyArray<readonly [number, number]>
) {
  const bollardVecs: THREE.Vector2[] = [];
  for (let i = 0; i < 8; i++) {
    const pt = bollardCoords[i] ?? [0, 0];
    bollardVecs.push(new THREE.Vector2(pt[0], pt[1]));
  }

  const uniforms = {
    uHouseSize: { value: new THREE.Vector2(houseW, houseD) },
    uLawnColorA: { value: new THREE.Color(0x212c27) },
    uLawnColorB: { value: new THREE.Color(0x18211d) },
    uBedColor: { value: new THREE.Color(0x191d1e) },
    uDrivewayColor: { value: new THREE.Color(0x262b34) },
    uPathStoneColor: { value: new THREE.Color(0x343a44) },
    uSnowFactor: { value: 0 },
    uRainFactor: { value: 0 },
    uNightFactor: { value: 1 },
    uBollardGlow: { value: 1 },
    uBollardColor: { value: new THREE.Color(0xffc978) },
    uBollards: { value: bollardVecs },
    uMorphOpacity: { value: 0 },
  };

  material.customProgramCacheKey = () => 'eevee_villa_garden_ground_v2';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGardenWorldXZ;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 gardenWp = modelMatrix * vec4(transformed, 1.0);
        vGardenWorldXZ = gardenWp.xz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vGardenWorldXZ;
        uniform vec2 uHouseSize;
        uniform vec3 uLawnColorA;
        uniform vec3 uLawnColorB;
        uniform vec3 uBedColor;
        uniform vec3 uDrivewayColor;
        uniform vec3 uPathStoneColor;
        uniform float uSnowFactor;
        uniform float uRainFactor;
        uniform float uNightFactor;
        uniform float uBollardGlow;
        uniform vec3 uBollardColor;
        uniform vec2 uBollards[8];
        uniform float uMorphOpacity;

        float gHash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float gNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = gHash21(i);
          float b = gHash21(i + vec2(1.0, 0.0));
          float c = gHash21(i + vec2(0.0, 1.0));
          float d = gHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float sdRoundedRect(vec2 p, vec2 b, float r) {
          vec2 q = abs(p) - b + vec2(r);
          return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
        }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 wp = vGardenWorldXZ;
        vec2 hCenter = uHouseSize * 0.5;
        vec2 hHalf = uHouseSize * 0.5;

        // 1. 柔和有机哑光莫兰迪苔绿草坪（双频低对比 fBm，零塑料感与零荧光绿）
        float nLow = gNoise(wp * 0.24);
        float nMid = gNoise(wp * 0.92 + vec2(13.4, 7.2));
        float nFine = gNoise(wp * 4.6 + vec2(3.1, 19.7));
        vec3 baseCol = mix(uLawnColorB, uLawnColorA, clamp(nLow * 0.62 + nMid * 0.38, 0.0, 1.0));
        baseCol *= 0.96 + nFine * 0.08;

        // 2. 沙盘石材底座外缘砾石/种植带微收边
        float plinthDist = sdRoundedRect(wp - hCenter, hHalf + vec2(0.55, 0.55), 0.14);
        float plantingBand = (1.0 - smoothstep(0.0, 1.35, plinthDist)) * step(-0.2, plinthDist);
        baseCol = mix(baseCol, uBedColor * (0.95 + nFine * 0.10), plantingBand * 0.52);

        // 3. 车库门前极简哑光石材车行道（x∈[0.18, 7.22], z∈[19.65, 32.5]），无缝承接汽车进出
        float driveRect = sdRoundedRect(wp - vec2(3.70, 26.2), vec2(3.52, 6.55), 0.14);
        float driveMask = 1.0 - smoothstep(-0.08, 0.10, driveRect);
        float driveCurb = smoothstep(0.18, 0.0, abs(driveRect)) * (1.0 - step(0.16, driveRect));
        vec2 dj = abs(fract((wp - vec2(0.18, 19.7)) / vec2(1.76, 2.35)) - 0.5) * vec2(1.76, 2.35);
        float driveJoint = 1.0 - smoothstep(0.014, 0.032, min(dj.x, dj.y));
        vec3 driveCol = uDrivewayColor * (0.96 + nFine * 0.07) * (1.0 - 0.09 * driveJoint) * (1.0 + 0.06 * driveCurb);
        baseCol = mix(baseCol, driveCol, driveMask);

        // 4. 连续建筑级大尺幅石灰岩石板庭院小径（替代零散虚线方格，配细微暗缝与整石肌理）
        float porchPad = 1.0 - smoothstep(-0.06, 0.08, sdRoundedRect(wp - vec2(8.80, 21.65), vec2(1.42, 2.15), 0.08));
        // 入户南向宽幅大石板步阶（3 块大尺幅踏步石，宽 1.56m × 深 0.88m，精致留缝）
        float southStepX = abs(wp.x - 8.80);
        float southStepRep = abs(fract((wp.y - 23.7) / 1.18) - 0.5) * 1.18;
        float southStep = step(23.75, wp.y) * step(wp.y, 27.6)
                        * (1.0 - smoothstep(0.74, 0.82, southStepX))
                        * (1.0 - smoothstep(0.42, 0.49, southStepRep));
        // 连续 L 型东南+东侧+北侧露台石灰岩庭院游廊石道（宽 1.16m，极简 1.55m 板块细缝）
        float seWalk = 1.0 - smoothstep(-0.05, 0.07, sdRoundedRect(wp - vec2(13.55, 21.15), vec2(3.65, 0.58), 0.06));
        float eastWalk = 1.0 - smoothstep(-0.05, 0.07, sdRoundedRect(wp - vec2(16.75, 10.0), vec2(0.58, 11.72), 0.06));
        float northWalk = 1.0 - smoothstep(-0.05, 0.07, sdRoundedRect(wp - vec2(12.6, -1.32), vec2(4.72, 0.54), 0.06));

        float continuousWalk = clamp(max(max(porchPad, seWalk), max(eastWalk, northWalk)), 0.0, 1.0);
        float pathMask = clamp(max(continuousWalk, southStep), 0.0, 1.0);

        // 大尺幅石板极细微分割缝（1.55m 模数）与每块板微妙天然色差
        vec2 slabId = floor(wp / 1.55);
        float slabTint = 0.96 + 0.08 * gHash21(slabId);
        vec2 pj = abs(fract(wp / 1.55) - 0.5) * 1.55;
        float pathJoint = (1.0 - smoothstep(0.012, 0.028, min(pj.x, pj.y))) * continuousWalk;

        vec3 stoneCol = uPathStoneColor * slabTint * (0.96 + nFine * 0.08) * (1.0 - 0.11 * pathJoint);
        baseCol = mix(baseCol, stoneCol, pathMask * (1.0 - driveMask));

        // 5. 飘雪态柔和冷霜覆盖（草坪霜感略厚、石径略浅）
        if (uSnowFactor > 0.01) {
          vec3 frostCol = mix(vec3(0.84, 0.88, 0.93), vec3(0.24, 0.30, 0.39), uNightFactor);
          float snowCover = mix(0.46, 0.16, clamp(driveMask + pathMask, 0.0, 1.0)) * (0.85 + 0.3 * nMid);
          baseCol = mix(baseCol, frostCol, snowCover * uSnowFactor);
        }

        // 6. 极平滑圆角径向羽化消融（外缘完全透明融入大气背景，杜绝硬切边）
        float outerDist = sdRoundedRect(wp - hCenter, hHalf + vec2(6.2, 6.2), 3.6);
        float radialFeather = 1.0 - smoothstep(0.0, 13.5, outerDist);
        radialFeather = radialFeather * radialFeather * (3.0 - 2.0 * radialFeather);

        baseCol *= 1.0 - uRainFactor * 0.16;

        diffuseColor.rgb = baseCol;
        diffuseColor.a = clamp(radialFeather * uMorphOpacity, 0.0, 1.0);
        if (diffuseColor.a <= 0.004) discard;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // 7. 夜间/黄昏 8 盏 2700K 极克制矮柱庭院地脚灯暖光晕（紧致柔和，呼应而非抢夺室内无主灯）
        if (uBollardGlow > 0.005) {
          float glowSum = 0.0;
          for (int i = 0; i < 8; i++) {
            vec2 d = vGardenWorldXZ - uBollards[i];
            float d2 = dot(d, d);
            float core = exp(-d2 * 4.6) * 0.48;
            float pool = exp(-d2 * 1.18) * 0.22;
            glowSum += core + pool;
          }
          totalEmissiveRadiance += uBollardColor * min(glowSum, 0.95) * uBollardGlow * 0.36;
        }
        // 暗夜极微弱月光地坪托底，保持草坪与石径轮廓优雅可见
        totalEmissiveRadiance += diffuseColor.rgb * (0.048 * uNightFactor);`
      );
  };
  material.needsUpdate = true;
  return uniforms;
}

function buildVillaGardenSurroundings(
  compiled: CompiledFloorPlan,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): SceneSurroundingsController {
  const root = new THREE.Group();
  root.name = 'surroundings_villa_garden';
  root.visible = false;

  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const houseW = mm(compiled.boundsMm.width);
  const houseD = mm(compiled.boundsMm.depth);

  // Draw Call 1: 羽化哑光园林地坪（含车行石道 + 连续建筑石径 + 8 盏 2700K 紧致地脚光晕）
  const groundGeo = trackGeo(new THREE.PlaneGeometry(78, 78));
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.02,
      transparent: true,
      depthWrite: false,
    })
  );
  const groundUniforms = applyVillaGardenGroundShader(groundMat, houseW, houseD, VILLA_BOLLARD_COORDS);
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.name = 'villa_garden_ground';
  groundMesh.position.set(cx, GARDEN_GROUND_Y, cz);
  groundMesh.receiveShadow = true;
  groundMesh.renderOrder = -12;
  groundMesh.frustumCulled = false;
  groundMesh.raycast = NO_RAYCAST;
  root.add(groundMesh);

  // 立体园林要素容器（随 2D→3D 同步从地坪优雅生长）
  const landscapeGroup = new THREE.Group();
  landscapeGroup.name = 'villa_garden_landscape_elements';
  landscapeGroup.position.set(0, GARDEN_GROUND_Y, 0);
  root.add(landscapeGroup);

  const obstacles: SceneSurroundingsMetadata['gardenObstaclesM'][number][] = [];
  const dummy = new THREE.Object3D();

  // Draw Call 2: 雕塑感多杆乔木主干 InstancedMesh
  const trunkGeo = trackGeo(createSculptedTreeTrunkGeometry());
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3530,
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, VILLA_TREE_SPECS.length);
  trunksMesh.name = 'villa_garden_tree_trunks';
  trunksMesh.castShadow = true;
  trunksMesh.receiveShadow = true;
  trunksMesh.frustumCulled = false;
  trunksMesh.raycast = NO_RAYCAST;

  for (let i = 0; i < VILLA_TREE_SPECS.length; i++) {
    const t = VILLA_TREE_SPECS[i];
    const trunkScaleXZ = t.silhouette === 'columnar' ? t.canopySpread * 0.72 : t.canopySpread * 0.92;
    const trunkScaleY = t.silhouette === 'columnar' ? t.height * 0.78 : t.height * 0.86;
    dummy.position.set(t.x, 0, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(trunkScaleXZ, trunkScaleY, trunkScaleXZ);
    dummy.updateMatrix();
    trunksMesh.setMatrixAt(i, dummy.matrix);
    obstacles.push({
      kind: 'tree',
      x: t.x,
      z: t.z,
      halfW: t.canopySpread * 0.72,
      halfD: t.canopySpread * 0.72,
      height: t.height,
    });
  }
  trunksMesh.instanceMatrix.needsUpdate = true;
  landscapeGroup.add(trunksMesh);

  // Draw Call 3: 柔滑植绒感分层雕塑常绿树冠 + 林下柔云灌木（单一 InstancedMesh！）
  const canopyGeo = trackGeo(createSculptedCanopyClusterGeometry());
  const canopyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    })
  );
  applyVelvetFoliageShader(canopyMat);

  // 宽冠乔木采用紧密交融的 7 层有机云团（彻底消除“悬浮圆饼”断裂感）；柱柏采用 6 层收分挺拔垂直冠
  const canopyOffsets: ReadonlyArray<readonly [number, number, number, number, number]> = [
    // [ox, oyFrac, oz, xzScale, yScale]
    [0.0, 0.84, 0.0, 0.76, 0.72],     // 主顶冠心
    [0.24, 0.72, 0.14, 0.66, 0.62],   // 东前副冠
    [-0.26, 0.69, -0.13, 0.68, 0.64], // 西后副冠
    [0.08, 0.64, -0.25, 0.62, 0.58],  // 北侧副冠
    [-0.14, 0.60, 0.22, 0.58, 0.54],  // 南侧副冠
    [0.26, 0.53, -0.12, 0.52, 0.48],  // 下层裙冠 A
    [-0.04, 0.50, 0.02, 0.64, 0.54],  // 承托中心腹冠（包裹主干分叉处，丰满高级）
  ];
  const columnarOffsets: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [0.0, 0.90, 0.0, 0.36, 0.58],
    [0.05, 0.76, -0.04, 0.52, 0.66],
    [-0.05, 0.62, 0.05, 0.62, 0.72],
    [0.04, 0.48, 0.03, 0.68, 0.74],
    [-0.04, 0.35, -0.04, 0.66, 0.68],
    [0.0, 0.23, 0.0, 0.58, 0.56],
  ];

  const totalCanopyInstances =
    VILLA_TREE_SPECS.reduce(
      (sum, t) => sum + (t.silhouette === 'columnar' ? columnarOffsets.length : canopyOffsets.length),
      0
    ) + VILLA_UNDERSTORY_MOUNDS.length;

  const canopiesMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, totalCanopyInstances);
  canopiesMesh.name = 'villa_garden_tree_canopies';
  canopiesMesh.castShadow = true;
  canopiesMesh.receiveShadow = true;
  canopiesMesh.frustumCulled = false;
  canopiesMesh.raycast = NO_RAYCAST;

  const clusterShadeIndices: number[] = [];
  const rand = createSeededRandom(624182);

  let cIdx = 0;
  for (const t of VILLA_TREE_SPECS) {
    const cosR = Math.cos(t.rotY);
    const sinR = Math.sin(t.rotY);
    const profile = t.silhouette === 'columnar' ? columnarOffsets : canopyOffsets;
    for (let k = 0; k < profile.length; k++) {
      const [ox, oyFrac, oz, sXZ, sY] = profile[k];
      const rx = (ox * cosR - oz * sinR) * t.canopySpread;
      const rz = (ox * sinR + oz * cosR) * t.canopySpread;
      const sx = t.canopySpread * sXZ * (0.94 + rand() * 0.12);
      const sz = t.canopySpread * sXZ * (0.93 + rand() * 0.14);
      const sy = t.canopySpread * sY * (0.94 + rand() * 0.12);
      dummy.position.set(t.x + rx, t.height * oyFrac, t.z + rz);
      dummy.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      canopiesMesh.setMatrixAt(cIdx, dummy.matrix);
      clusterShadeIndices.push((t.shadeIdx + k) % 4);
      cIdx += 1;
    }
  }
  for (const m of VILLA_UNDERSTORY_MOUNDS) {
    dummy.position.set(m.x, m.sy * 0.36, m.z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(m.sx, m.sy, m.sz);
    dummy.updateMatrix();
    canopiesMesh.setMatrixAt(cIdx, dummy.matrix);
    clusterShadeIndices.push(m.shadeIdx % 4);
    cIdx += 1;
  }
  canopiesMesh.instanceMatrix.needsUpdate = true;
  landscapeGroup.add(canopiesMesh);

  // Draw Call 4: 利落极简建筑修剪绿篱 InstancedMesh
  const hedgeGeo = trackGeo(createSculptedHedgeGeometry());
  const hedgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    })
  );
  const hedgesMesh = new THREE.InstancedMesh(hedgeGeo, hedgeMat, VILLA_HEDGE_SPECS.length);
  hedgesMesh.name = 'villa_garden_hedges';
  hedgesMesh.castShadow = true;
  hedgesMesh.receiveShadow = true;
  hedgesMesh.frustumCulled = false;
  hedgesMesh.raycast = NO_RAYCAST;

  for (let i = 0; i < VILLA_HEDGE_SPECS.length; i++) {
    const h = VILLA_HEDGE_SPECS[i];
    dummy.position.set(h.x, -0.015, h.z);
    dummy.rotation.set(0, h.rotY ?? 0, 0);
    dummy.scale.set(h.w, h.h, h.d);
    dummy.updateMatrix();
    hedgesMesh.setMatrixAt(i, dummy.matrix);
    obstacles.push({
      kind: 'hedge',
      x: h.x,
      z: h.z,
      halfW: h.w * 0.5,
      halfD: h.d * 0.5,
      height: h.h,
    });
  }
  hedgesMesh.instanceMatrix.needsUpdate = true;
  landscapeGroup.add(hedgesMesh);

  // Draw Call 5: 极简哑光石材微景墙与车行石缘 InstancedMesh
  const wallGeo = trackGeo(new RoundedBoxGeometry(1, 1, 1, 2, 0.025));
  wallGeo.translate(0, 0.5, 0);
  const wallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b4048,
      roughness: 0.86,
      metalness: 0.04,
    })
  );
  const wallsMesh = new THREE.InstancedMesh(wallGeo, wallMat, VILLA_STONE_WALL_SPECS.length);
  wallsMesh.name = 'villa_garden_stone_walls';
  wallsMesh.castShadow = true;
  wallsMesh.receiveShadow = true;
  wallsMesh.frustumCulled = false;
  wallsMesh.raycast = NO_RAYCAST;

  for (let i = 0; i < VILLA_STONE_WALL_SPECS.length; i++) {
    const w = VILLA_STONE_WALL_SPECS[i];
    dummy.position.set(w.x, -0.02, w.z);
    dummy.rotation.set(0, w.rotY ?? 0, 0);
    dummy.scale.set(w.w, w.h, w.d);
    dummy.updateMatrix();
    wallsMesh.setMatrixAt(i, dummy.matrix);
    obstacles.push({
      kind: 'wall',
      x: w.x,
      z: w.z,
      halfW: w.w * 0.5,
      halfD: w.d * 0.5,
      height: w.h,
    });
  }
  wallsMesh.instanceMatrix.needsUpdate = true;
  landscapeGroup.add(wallsMesh);

  // Draw Call 6 & 7: 8 盏纤细建筑级 2700K 暖金矮柱庭院地脚灯
  const bollardBodyParts: THREE.BufferGeometry[] = [];
  const postGeo = new THREE.BoxGeometry(0.082, 0.34, 0.082);
  postGeo.translate(0, 0.17, 0);
  bollardBodyParts.push(postGeo);
  const capGeo = new THREE.BoxGeometry(0.106, 0.036, 0.106);
  capGeo.translate(0, 0.415, 0);
  bollardBodyParts.push(capGeo);
  const bollardBodyGeo = trackGeo(mergeStaticGeometries(bollardBodyParts));
  const bollardBodyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c1e22,
      roughness: 0.48,
      metalness: 0.52,
    })
  );
  const bollardsBodyMesh = new THREE.InstancedMesh(
    bollardBodyGeo,
    bollardBodyMat,
    VILLA_BOLLARD_COORDS.length
  );
  bollardsBodyMesh.name = 'villa_garden_bollards_body';
  bollardsBodyMesh.castShadow = false;
  bollardsBodyMesh.receiveShadow = true;
  bollardsBodyMesh.frustumCulled = false;
  bollardsBodyMesh.raycast = NO_RAYCAST;

  const bollardEmitGeo = trackGeo(new THREE.BoxGeometry(0.068, 0.056, 0.068));
  bollardEmitGeo.translate(0, 0.368, 0);
  const bollardEmitMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd592,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    })
  );
  const bollardsEmitMesh = new THREE.InstancedMesh(
    bollardEmitGeo,
    bollardEmitMat,
    VILLA_BOLLARD_COORDS.length
  );
  bollardsEmitMesh.name = 'villa_garden_bollards_emit';
  bollardsEmitMesh.castShadow = false;
  bollardsEmitMesh.receiveShadow = false;
  bollardsEmitMesh.frustumCulled = false;
  bollardsEmitMesh.raycast = NO_RAYCAST;

  for (let i = 0; i < VILLA_BOLLARD_COORDS.length; i++) {
    const [bx, bz] = VILLA_BOLLARD_COORDS[i];
    dummy.position.set(bx, -0.01, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollardsBodyMesh.setMatrixAt(i, dummy.matrix);
    bollardsEmitMesh.setMatrixAt(i, dummy.matrix);
    obstacles.push({
      kind: 'bollard',
      x: bx,
      z: bz,
      halfW: 0.07,
      halfD: 0.07,
      height: 0.44,
    });
  }
  bollardsBodyMesh.instanceMatrix.needsUpdate = true;
  bollardsEmitMesh.instanceMatrix.needsUpdate = true;
  landscapeGroup.add(bollardsBodyMesh);
  landscapeGroup.add(bollardsEmitMesh);

  // 低饱和建筑沙盘级莫兰迪园林色板
  const SHADE_MULTS: ReadonlyArray<THREE.Color> = [
    new THREE.Color(0.93, 0.97, 0.92),
    new THREE.Color(1.03, 1.02, 0.96),
    new THREE.Color(0.86, 0.92, 0.89),
    new THREE.Color(0.97, 0.95, 0.89),
  ];
  for (let i = 0; i < totalCanopyInstances; i++) {
    canopiesMesh.setColorAt(i, SHADE_MULTS[clusterShadeIndices[i]]);
  }
  if (canopiesMesh.instanceColor) canopiesMesh.instanceColor.needsUpdate = true;

  const DAY_LAWN_A = new THREE.Color(0x9aa493);
  const DAY_LAWN_B = new THREE.Color(0x8c9686);
  const DAY_BED = new THREE.Color(0x84827a);
  const DAY_DRIVE = new THREE.Color(0xa9a69f);
  const DAY_PATH = new THREE.Color(0xbcb8af);
  const DAY_CANOPY = new THREE.Color(0x64725e);
  const DAY_HEDGE = new THREE.Color(0x576654);
  const DAY_TRUNK = new THREE.Color(0x5a5148);
  const DAY_WALL = new THREE.Color(0xb8b3aa);

  const DAWN_LAWN_A = new THREE.Color(0x889388);
  const DAWN_LAWN_B = new THREE.Color(0x78847a);
  const DAWN_BED = new THREE.Color(0x6c6e6a);
  const DAWN_DRIVE = new THREE.Color(0x909398);
  const DAWN_PATH = new THREE.Color(0xa6a8ab);
  const DAWN_CANOPY = new THREE.Color(0x57655a);
  const DAWN_HEDGE = new THREE.Color(0x4b5a50);
  const DAWN_TRUNK = new THREE.Color(0x524c48);
  const DAWN_WALL = new THREE.Color(0x9da0a4);

  const SUNSET_LAWN_A = new THREE.Color(0x656350);
  const SUNSET_LAWN_B = new THREE.Color(0x525142);
  const SUNSET_BED = new THREE.Color(0x474139);
  const SUNSET_DRIVE = new THREE.Color(0x665e56);
  const SUNSET_PATH = new THREE.Color(0x766c61);
  const SUNSET_CANOPY = new THREE.Color(0x4a5240);
  const SUNSET_HEDGE = new THREE.Color(0x404839);
  const SUNSET_TRUNK = new THREE.Color(0x473c34);
  const SUNSET_WALL = new THREE.Color(0x75685d);

  const NIGHT_LAWN_A = new THREE.Color(0x27352f);
  const NIGHT_LAWN_B = new THREE.Color(0x1a2420);
  const NIGHT_BED = new THREE.Color(0x1a1e22);
  const NIGHT_DRIVE = new THREE.Color(0x2c323c);
  const NIGHT_PATH = new THREE.Color(0x383f4a);
  const NIGHT_CANOPY = new THREE.Color(0x34483f);
  const NIGHT_HEDGE = new THREE.Color(0x2c3e36);
  const NIGHT_TRUNK = new THREE.Color(0x2f3136);
  const NIGHT_WALL = new THREE.Color(0x3c434f);

  const targetLawnA = new THREE.Color();
  const targetLawnB = new THREE.Color();
  const targetBed = new THREE.Color();
  const targetDrive = new THREE.Color();
  const targetPath = new THREE.Color();
  const targetCanopy = new THREE.Color();
  const targetHedge = new THREE.Color();
  const targetTrunk = new THREE.Color();
  const targetWall = new THREE.Color();
  const frostTint = new THREE.Color();
  const nightEmissiveCanopy = new THREE.Color(0x0c1411);
  const nightEmissiveWall = new THREE.Color(0x090c12);
  const zeroEmissive = new THREE.Color(0x000000);

  let initialized = false;

  const update: SceneSurroundingsController['update'] = ({
    solar,
    theme,
    weather,
    reveal,
    alpha,
    elapsedSec,
  }) => {
    const safeReveal = clamp(reveal, 0, 1);
    root.visible = safeReveal > 0.005;
    if (!root.visible) {
      groundUniforms.uMorphOpacity.value = 0;
      return;
    }

    const growY = Math.max(0.015, safeReveal);
    landscapeGroup.visible = safeReveal > 0.02;
    landscapeGroup.scale.set(1, growY, 1);

    const nightFactor = solar.isNightLunar
      ? 1
      : smoothstep(0.82, 0.98, solar.indoorWarmBalance);
    const sunsetFactor =
      !solar.isNightLunar && solar.azimuthDeg > 195
        ? smoothstep(0.32, 0.78, solar.indoorWarmBalance) * (1 - nightFactor)
        : 0;
    const dawnFactor =
      !solar.isNightLunar && solar.azimuthDeg < 125
        ? smoothstep(0.24, 0.62, solar.indoorWarmBalance) * (1 - nightFactor)
        : 0;
    const dayFactor = clamp(1 - nightFactor - sunsetFactor - dawnFactor, 0, 1);

    const blend4 = (
      out: THREE.Color,
      dC: THREE.Color,
      dwC: THREE.Color,
      sC: THREE.Color,
      nC: THREE.Color
    ) => {
      out.setRGB(
        dC.r * dayFactor + dwC.r * dawnFactor + sC.r * sunsetFactor + nC.r * nightFactor,
        dC.g * dayFactor + dwC.g * dawnFactor + sC.g * sunsetFactor + nC.g * nightFactor,
        dC.b * dayFactor + dwC.b * dawnFactor + sC.b * sunsetFactor + nC.b * nightFactor
      );
      return out;
    };

    blend4(targetLawnA, DAY_LAWN_A, DAWN_LAWN_A, SUNSET_LAWN_A, NIGHT_LAWN_A);
    blend4(targetLawnB, DAY_LAWN_B, DAWN_LAWN_B, SUNSET_LAWN_B, NIGHT_LAWN_B);
    blend4(targetBed, DAY_BED, DAWN_BED, SUNSET_BED, NIGHT_BED);
    blend4(targetDrive, DAY_DRIVE, DAWN_DRIVE, SUNSET_DRIVE, NIGHT_DRIVE);
    blend4(targetPath, DAY_PATH, DAWN_PATH, SUNSET_PATH, NIGHT_PATH);
    blend4(targetCanopy, DAY_CANOPY, DAWN_CANOPY, SUNSET_CANOPY, NIGHT_CANOPY);
    blend4(targetHedge, DAY_HEDGE, DAWN_HEDGE, SUNSET_HEDGE, NIGHT_HEDGE);
    blend4(targetTrunk, DAY_TRUNK, DAWN_TRUNK, SUNSET_TRUNK, NIGHT_TRUNK);
    blend4(targetWall, DAY_WALL, DAWN_WALL, SUNSET_WALL, NIGHT_WALL);

    const snowFactor = weather === 'snow' ? 1 : 0;
    const rainFactor = weather === 'rain' ? 1 : 0;
    if (weather === 'snow') {
      frostTint.setHex(nightFactor > 0.5 ? 0x5c6d82 : 0xd0dae6);
      targetCanopy.lerp(frostTint, 0.36);
      targetHedge.lerp(frostTint, 0.30);
      targetWall.lerp(frostTint, 0.22);
    } else if (weather === 'rain') {
      targetCanopy.multiplyScalar(0.86);
      targetHedge.multiplyScalar(0.86);
      targetWall.multiplyScalar(0.84);
    }

    const safeTime = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const breathe = 0.94 + 0.06 * Math.sin(safeTime * 1.15);
    const targetBollardGlow = clamp(
      (nightFactor * 1.0 + sunsetFactor * 0.42 + dawnFactor * 0.12) * breathe,
      0,
      1.05
    );
    const targetEmitOpacity = clamp(
      (0.12 + nightFactor * 0.84 + sunsetFactor * 0.54 + dawnFactor * 0.14) * safeReveal,
      0,
      0.96
    );

    const targetGroundRoughness = weather === 'rain' ? 0.34 : 0.92;
    const targetWallRoughness = weather === 'rain' ? 0.38 : 0.86;

    void theme;

    const a = !initialized || alpha >= 1 ? 1 : clamp(alpha, 0, 1);
    initialized = true;

    const syncCol = (dst: THREE.Color, src: THREE.Color) => {
      if (a >= 1) dst.copy(src);
      else dst.lerp(src, a);
    };
    const syncNum = (u: { value: number }, tgt: number) => {
      if (a >= 1) u.value = tgt;
      else u.value += (tgt - u.value) * a;
    };

    syncCol(groundUniforms.uLawnColorA.value, targetLawnA);
    syncCol(groundUniforms.uLawnColorB.value, targetLawnB);
    syncCol(groundUniforms.uBedColor.value, targetBed);
    syncCol(groundUniforms.uDrivewayColor.value, targetDrive);
    syncCol(groundUniforms.uPathStoneColor.value, targetPath);
    syncNum(groundUniforms.uSnowFactor, snowFactor);
    syncNum(groundUniforms.uRainFactor, rainFactor);
    syncNum(groundUniforms.uNightFactor, nightFactor);
    syncNum(groundUniforms.uBollardGlow, targetBollardGlow * safeReveal);
    groundUniforms.uMorphOpacity.value = safeReveal;
    groundMat.roughness += (targetGroundRoughness - groundMat.roughness) * a;

    syncCol(canopyMat.color, targetCanopy);
    syncCol(hedgeMat.color, targetHedge);
    syncCol(trunkMat.color, targetTrunk);
    syncCol(wallMat.color, targetWall);
    wallMat.roughness += (targetWallRoughness - wallMat.roughness) * a;

    const nightLift = nightFactor * 0.78;
    canopyMat.emissive.copy(zeroEmissive).lerp(nightEmissiveCanopy, nightLift);
    hedgeMat.emissive.copy(zeroEmissive).lerp(nightEmissiveCanopy, nightLift * 0.85);
    wallMat.emissive.copy(zeroEmissive).lerp(nightEmissiveWall, nightLift * 0.8);

    bollardEmitMat.opacity = targetEmitOpacity;
    bollardsEmitMesh.visible = safeReveal > 0.14;
  };

  const metadata: SceneSurroundingsMetadata = {
    kind: 'villa_garden',
    drawCallBudget: 7,
    towerCount: 0,
    treeCount: VILLA_TREE_SPECS.length,
    canopyClusterCount: totalCanopyInstances,
    hedgeCount: VILLA_HEDGE_SPECS.length,
    stoneWallCount: VILLA_STONE_WALL_SPECS.length,
    bollardCount: VILLA_BOLLARD_COORDS.length,
    towerFootprintsM: [],
    gardenObstaclesM: obstacles,
  };

  return {
    root,
    kind: 'villa_garden',
    metadata,
    update,
    dispose: () => {},
  };
}

/**
 * 创建首页高定建筑环境氛围控制器（单入口，零外链资产，极低 Draw Call）：
 * - `reference_residence_110`: 3 Draw Calls 高空现代都市天际线远景
 * - `villa_garage_180`: 7 Draw Calls 极简建筑沙盘级私家庭院园林
 * - 其他自定义户型: 0 Draw Calls 空壳（严守安全边界，绝不穿模）
 */
export function createSceneSurroundings(compiled: CompiledFloorPlan): SceneSurroundingsController {
  const kind = resolveSurroundingsKind(compiled);

  if (kind === 'none') {
    const emptyRoot = new THREE.Group();
    emptyRoot.name = 'surroundings_none';
    emptyRoot.visible = false;
    return {
      root: emptyRoot,
      kind: 'none',
      metadata: {
        kind: 'none',
        drawCallBudget: 0,
        towerCount: 0,
        treeCount: 0,
        canopyClusterCount: 0,
        hedgeCount: 0,
        stoneWallCount: 0,
        bollardCount: 0,
        towerFootprintsM: [],
        gardenObstaclesM: [],
      },
      update: () => {},
      dispose: () => {},
    };
  }

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    trackedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMats.push(m);
    return m;
  };

  const impl =
    kind === 'city_skyline'
      ? buildCitySkylineSurroundings(compiled, trackGeo, trackMat)
      : buildVillaGardenSurroundings(compiled, trackGeo, trackMat);

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
    impl.root.clear();
  };

  return {
    root: impl.root,
    kind: impl.kind,
    metadata: impl.metadata,
    update: impl.update,
    dispose,
  };
}

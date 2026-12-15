import * as THREE from 'three';
import { clamp, smoothstep } from '../core/geometryUtils';
import type { PhysicalSolarLighting } from './solarLighting';

export type BackdropSurroundingsMood = 'none' | 'city_skyline' | 'villa_garden';

export interface StudioBackdropController {
  root: THREE.Mesh;
  update: (
    solar: PhysicalSolarLighting,
    centerX: number,
    centerZ: number,
    opacity: number,
    alpha: number,
    elapsedSec?: number,
    surroundingsMood?: BackdropSurroundingsMood
  ) => void;
  dispose: () => void;
}

/**
 * 建筑杂志级高定大气天空穹顶着色器（单 Draw Call，零后处理，零额外粒子开销）：
 * - 夜间：深邃黑曜石蓝黑顶穹 (#05070D) -> 远景柔和夜幕地平线蓝雾 (#131E32)
 *         + 极克制若隐若现的 3D 球面远景微星 + 沙盘下方柔雅冷暖展厅托光；
 * - 日间/晨曦/黄昏：真实垂直天光渐变层次 + 随物理太阳方位联动的方向性天光散射，
 *         兼顾俯视轴测（vScreenNdc）与低仰角环绕（vWorldDir.y）的全视角连贯表现；
 * - 2D 建筑蓝图态下自动完全消隐（visible = false），零干扰 4K 蓝图清晰度。
 */
const ATMOSPHERE_BACKDROP_VERT = /* glsl */ `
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

/**
 * 共享极简建筑摄影棚天幕 GLSL 核心函数：
 * 供「纯净无影棚（atmosphereBackdrop3D）」与「电子沙盘地坪（surroundings3D）」共用同一套连续昼/黄昏/夜天光与暗夜微星算法，
 * 保证地坪径向柔雾边缘与无影棚天幕 100% 无缝衔接、零色差与零硬切边。
 */
export const CYCLORAMA_SKY_GLSL = /* glsl */ `
float cycHash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec3 cycSampleStarLayer(vec2 sphUv, float scale, float threshold, float sizeScale, float brightness, float timeSec) {
  vec2 gv = sphUv * scale;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;
  float rnd = cycHash21(id);
  if (rnd < threshold) return vec3(0.0);

  float subA = cycHash21(id + vec2(17.3, 9.1));
  float subB = cycHash21(id + vec2(43.7, 29.4));
  vec2 offset = (vec2(subA, subB) - 0.5) * 0.62;
  float dist = length(f - offset);
  float radius = mix(0.018, 0.042, (rnd - threshold) / (1.0 - threshold)) * sizeScale;
  float core = smoothstep(radius, radius * 0.12, dist);
  float glow = exp(-dist / max(0.014, radius * 0.72)) * 0.09;
  float twinkle = 0.74 + 0.26 * sin(timeSec * (0.42 + subA * 0.8) + subB * 6.2831853);

  // 克制星光色温（冷蓝白 / 暖象牙白）
  vec3 tint = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.94, 0.85), smoothstep(0.35, 0.85, subB));
  return tint * (core + glow) * twinkle * brightness;
}

vec3 evalStudioCyclorama(
  vec3 dir,
  vec2 screenNdc,
  vec3 zenithColor,
  vec3 horizonColor,
  vec3 floorColor,
  vec3 haloColor,
  vec3 sunDir,
  float haloStrength,
  float vignetteStrength,
  float nightFactor,
  float starStrength,
  float timeSec,
  float cityMood,
  float gardenMood
) {
  float elev = clamp(dir.y, -1.0, 1.0);

  // 融合建筑俯视轴测的屏幕垂直天幕（screenY）与低仰角环绕的真实球面仰角（elev）
  float screenY = clamp(screenNdc.y * 0.5 + 0.5, 0.0, 1.0);
  float physSky = clamp(elev * 0.82 + 0.46, 0.0, 1.0);
  float skyBand = mix(screenY, physSky, smoothstep(-0.08, 0.36, elev));

  // 1. 三段建筑天光垂直渐变（深沉地坪延展 -> 建筑天际线空气带 -> 顶穹深空/天光）
  vec3 upperGrad = mix(horizonColor, zenithColor, pow(smoothstep(0.52, 0.96, skyBand), 0.84));
  vec3 lowerGrad = mix(horizonColor, floorColor, pow(smoothstep(0.54, 0.16, skyBand), 0.76));
  vec3 col = mix(lowerGrad, upperGrad, smoothstep(0.44, 0.62, skyBand));

  // 2. 远景柔和地平线空气微雾带（锚定在建筑天际线上方，不把底部展厅染灰或染橙）
  float horizonRibbon = exp(-pow((skyBand - 0.56) * 5.2, 2.0));
  col = mix(col, horizonColor * mix(1.1, 1.05, nightFactor), horizonRibbon * mix(0.28, 0.22, nightFactor));

  // 2b. 场景氛围地平线衔接增强（都市沙盘微暖蓝天际氤氲 / 园林沙盘外缘柔和托底）
  if (cityMood > 0.005) {
    float cityHaze = exp(-pow((skyBand - 0.52) * 3.8, 2.0));
    vec3 nightCityMist = mix(vec3(0.08, 0.13, 0.23), vec3(0.26, 0.19, 0.12), 0.34);
    col += nightCityMist * cityHaze * 0.22 * nightFactor * cityMood;
  }
  if (gardenMood > 0.005) {
    float lowerGroundBand = 1.0 - smoothstep(0.22, 0.60, skyBand);
    vec3 gardenBlend = mix(vec3(0.56, 0.59, 0.54), vec3(0.06, 0.09, 0.08), nightFactor);
    col = mix(col, mix(col, gardenBlend, 0.14), lowerGroundBand * gardenMood);
  }

  // 3. 跟随真实太阳/月亮方位的方向性天光散射（水平方位角 + 三维朝向融合，俯视同样可见黄昏西霞与晨曦东光）
  vec3 normSunDir = normalize(sunDir);
  float sunAlign = max(0.0, dot(dir, normSunDir));
  vec2 dirXZ = normalize(dir.xz + vec2(1e-5, 0.0));
  vec2 sunXZ = normalize(normSunDir.xz + vec2(1e-5, 0.0));
  float sunAzAlign = max(0.0, dot(dirXZ, sunXZ));
  float dirHalo = pow(sunAlign, 4.0) * 0.4 + pow(sunAlign, 18.0) * 0.34;
  float azHalo = pow(sunAzAlign, 2.8) * horizonRibbon * 0.58;
  float stageCenterGlow = exp(-dot(screenNdc * vec2(0.85, 1.08), screenNdc * vec2(0.85, 1.08)) * 1.75);
  col += haloColor * (dirHalo * 0.34 + azHalo * 0.42 + stageCenterGlow * 0.12) * haloStrength;

  // 4. 黑曜石暗夜专属：沙盘下方柔雅冷暖展厅托光（烘托 2700K–3000K 全屋暖光立体悬浮感）
  if (nightFactor > 0.01) {
    vec2 cradleP = (screenNdc - vec2(0.0, -0.06)) * vec2(0.92, 1.48);
    float cradleDistSq = dot(cradleP, cradleP);
    float coolCradle = exp(-cradleDistSq * 2.1) * 0.16;
    float warmCore = exp(-cradleDistSq * 5.8) * 0.14;
    col += vec3(0.075, 0.12, 0.21) * coolCradle * nightFactor;
    col += vec3(0.28, 0.19, 0.105) * warmCore * nightFactor;
  }

  // 5. 极克制若隐若现的远景 3D 球面精细针尖微星（世界方向锁定，环绕不漂移；仅晴朗暗夜顶穹微现）
  float starMask = starStrength * smoothstep(0.48, 0.88, skyBand);
  if (starMask > 0.005) {
    float lon = atan(dir.z, dir.x) * 0.15915494 + 0.5;
    float lat = asin(elev) * 0.31830989 + 0.5;
    vec2 sphUv = vec2(lon * 2.0, lat);
    vec3 stars = vec3(0.0);
    stars += cycSampleStarLayer(sphUv, 86.0, 0.968, 1.0, 0.32, timeSec);
    stars += cycSampleStarLayer(sphUv + vec2(0.37, 0.19), 152.0, 0.976, 0.85, 0.2, timeSec * 1.25);
    col += stars * starMask;
  }

  // 6. 克制光学暗角（聚焦建筑主体，保留通透边缘层次）
  float radSq = dot(screenNdc * vec2(0.8, 0.9), screenNdc * vec2(0.8, 0.9));
  float vig = 1.0 - smoothstep(0.38, 1.62, radSq) * vignetteStrength;
  col *= vig;

  return col;
}
`;

const ATMOSPHERE_BACKDROP_FRAG = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uFloorColor;
uniform vec3 uHaloColor;
uniform vec3 uSunDir;
uniform float uHaloStrength;
uniform float uVignetteStrength;
uniform float uOpacity;
uniform float uNightFactor;
uniform float uStarStrength;
uniform float uTime;
uniform float uCityMood;
uniform float uGardenMood;

varying vec3 vWorldDir;
varying vec2 vScreenNdc;
${CYCLORAMA_SKY_GLSL}

void main() {
  if (uOpacity <= 0.004) discard;
  vec3 col = evalStudioCyclorama(
    normalize(vWorldDir),
    vScreenNdc,
    uZenithColor,
    uHorizonColor,
    uFloorColor,
    uHaloColor,
    uSunDir,
    uHaloStrength,
    uVignetteStrength,
    uNightFactor,
    uStarStrength,
    uTime,
    uCityMood,
    uGardenMood
  );

  // 7. 极微 1/255 抖动消除暗夜深空 8-bit 色带
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither / 255.0;

  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

export function createAtmosphereBackdrop(): StudioBackdropController {
  const geo = new THREE.SphereGeometry(160, 36, 22);
  const mat = new THREE.ShaderMaterial({
    vertexShader: ATMOSPHERE_BACKDROP_VERT,
    fragmentShader: ATMOSPHERE_BACKDROP_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    toneMapped: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(0x05070d) },
      uHorizonColor: { value: new THREE.Color(0x131e32) },
      uFloorColor: { value: new THREE.Color(0x060910) },
      uHaloColor: { value: new THREE.Color(0x263b5c) },
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.6).normalize() },
      uHaloStrength: { value: 0.48 },
      uVignetteStrength: { value: 0.34 },
      uOpacity: { value: 0 },
      uNightFactor: { value: 1 },
      uStarStrength: { value: 1 },
      uTime: { value: 0 },
      uCityMood: { value: 0 },
      uGardenMood: { value: 0 },
    },
  });

  const dome = new THREE.Mesh(geo, mat);
  dome.name = 'studio_cyclorama_backdrop';
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  dome.raycast = () => {};
  dome.visible = false;

  let initialized = false;

  const update: StudioBackdropController['update'] = (
    solar,
    centerX,
    centerZ,
    opacity,
    alpha,
    elapsedSec = 0,
    surroundingsMood = 'none'
  ) => {
    const safeOp = clamp(opacity, 0, 1);
    dome.visible = safeOp > 0.005;
    dome.position.set(centerX, 0, centerZ);
    mat.uniforms.uOpacity.value = safeOp;
    if (!dome.visible) return;

    const targetNight = solar.isNightLunar
      ? 1
      : smoothstep(0.84, 0.98, solar.indoorWarmBalance);
    const targetStars = targetNight * smoothstep(0.16, 0.82, solar.weatherFactor);
    const targetCityMood = surroundingsMood === 'city_skyline' ? 1 : 0;
    const targetGardenMood = surroundingsMood === 'villa_garden' ? 1 : 0;
    mat.uniforms.uTime.value = Number.isFinite(elapsedSec) ? elapsedSec : 0;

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
      mat.uniforms.uNightFactor.value = targetNight;
      mat.uniforms.uStarStrength.value = targetStars;
      mat.uniforms.uCityMood.value = targetCityMood;
      mat.uniforms.uGardenMood.value = targetGardenMood;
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
      mat.uniforms.uNightFactor.value += (targetNight - mat.uniforms.uNightFactor.value) * a;
      mat.uniforms.uStarStrength.value += (targetStars - mat.uniforms.uStarStrength.value) * a;
      mat.uniforms.uCityMood.value += (targetCityMood - mat.uniforms.uCityMood.value) * a;
      mat.uniforms.uGardenMood.value += (targetGardenMood - mat.uniforms.uGardenMood.value) * a;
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

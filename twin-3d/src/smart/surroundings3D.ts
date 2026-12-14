import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import { PEDESTAL_BOTTOM_Y } from './sandboxPedestal3D';
import type { PhysicalSolarLighting } from './solarLighting';

export type BackdropStyle = 'pure' | 'city' | 'garden';

export const BACKDROP_STYLES: ReadonlyArray<BackdropStyle> = ['pure', 'city', 'garden'];
export const BACKDROP_STYLE_STORAGE_KEY = 'eevee_home_backdrop_style';

export type BackdropTimeSlot = 'day' | 'sunset' | 'night';

export interface BackdropTimeWeights {
  day: number;
  sunset: number;
  night: number;
}

export type SceneSurroundingsKind = 'none' | 'city_skyline' | 'villa_garden';

export interface SceneSurroundingsMetadata {
  kind: SceneSurroundingsKind;
  drawCallBudget: number;
  domeRadiusM: number;
  groundRadiusM: number;
  groundY: number;
  towerCount: number;
  treeCount: number;
  canopyClusterCount: number;
  hedgeCount: number;
  stoneWallCount: number;
  bollardCount: number;
  towerFootprintsM: ReadonlyArray<{ x: number; z: number; halfW: number; halfD: number; topY: number }>;
  gardenObstaclesM: ReadonlyArray<{
    kind: 'tree' | 'hedge' | 'wall' | 'bollard';
    x: number;
    z: number;
    halfW: number;
    halfD: number;
    height: number;
  }>;
}

export interface SceneSurroundingsUpdateParams {
  solar: PhysicalSolarLighting;
  solarHour?: number;
  backdropStyle?: BackdropStyle;
  theme: StudioTheme;
  weather: WeatherType;
  reveal: number;
  alpha: number;
  elapsedSec: number;
  centerX?: number;
  centerZ?: number;
  cameraPitchRad?: number;
}

export interface SceneSurroundingsController {
  root: THREE.Group;
  kind: SceneSurroundingsKind;
  metadata: SceneSurroundingsMetadata;
  update: (params: SceneSurroundingsUpdateParams) => void;
  dispose: () => void;
}

const VALID_BACKDROP_STYLES = new Set<string>(BACKDROP_STYLES);

export const PANORAMA_DOME_RADIUS_M = 118;
export const PANORAMA_GROUND_RADIUS_M = 28;
export const PANORAMA_GROUND_Y = PEDESTAL_BOTTOM_Y - 0.008;

export function parseBackdropStyle(raw: unknown, fallback: BackdropStyle = 'pure'): BackdropStyle {
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (VALID_BACKDROP_STYLES.has(normalized)) {
      return normalized as BackdropStyle;
    }
  }
  return fallback;
}

/** 默认首页示范户型背景偏好：110㎡ 默认都市远景、180㎡ 独栋默认静谧园林、其他自定义项目保持纯净 */
export function defaultBackdropStyleForPlan(planId: string | undefined | null): BackdropStyle {
  if (planId === 'reference_residence_110') return 'city';
  if (planId === 'villa_garage_180') return 'garden';
  return 'pure';
}

export function resolveBackdropAssetUrl(
  style: Exclude<BackdropStyle, 'pure'>,
  slot: BackdropTimeSlot
): string {
  return `./backdrops/${style}-${slot}.webp`;
}

/**
 * 连续日照时段跨图融合权重（day + sunset + night = 1）：
 * - 08:30 ~ 16:00：纯日间清透平视底图；
 * - 05:30 ~ 08:30（晨曦）与 16:00 ~ 19:30（黄昏）：柔和融入暖金暮色过渡图；
 * - 19:30 ~ 05:30（夜景）：静谧低饱和黑曜石夜景平视底图。
 */
export function computeBackdropTimeWeights(solarHour: number, theme?: StudioTheme): BackdropTimeWeights {
  const h = Number.isFinite(solarHour)
    ? ((solarHour % 24) + 24) % 24
    : theme === 'sunny'
      ? 11.2
      : theme === 'sunset'
        ? 17.6
        : 21.3;

  const dayIn = smoothstep(6.75, 8.5, h);
  const dayOut = 1 - smoothstep(15.8, 17.35, h);
  const dayRaw = clamp(dayIn * dayOut, 0, 1);

  const dawnPeak = smoothstep(5.0, 6.4, h) * (1 - smoothstep(6.7, 8.3, h));
  const duskPeak = smoothstep(15.8, 17.35, h) * (1 - smoothstep(17.9, 19.6, h));
  const sunsetRaw = clamp(Math.max(dawnPeak, duskPeak), 0, 1);

  const nightRaw = clamp(1 - dayRaw - sunsetRaw, 0, 1);
  const total = dayRaw + sunsetRaw + nightRaw;
  if (total <= 1e-5) {
    return { day: 0, sunset: 0, night: 1 };
  }
  return {
    day: dayRaw / total,
    sunset: sunsetRaw / total,
    night: nightRaw / total,
  };
}

/**
 * 计算 360° 全景穹顶的自适应水平线仰角（弧度）：
 * - 低仰角平视环绕（cameraPitch ≈ 0°）：地平线严格贴合真实水平面 0°；
 * - 黄金俯视轴测（cameraPitch ≈ -36.7°）：将远景天际线优雅锚定在建筑左右肩后方（~ -32.5°），
 *   水平 360° 环绕时高度恒定，让远方城市楼宇/园林树影与天空随镜头真实 360° 同步环绕移动。
 */
export function computeSurroundHorizonElevRad(cameraPitchRad: number): number {
  const safePitch = Number.isFinite(cameraPitchRad) ? clamp(cameraPitchRad, -1.35, 0.25) : -0.64;
  const pitchRatio = smoothstep(-0.06, -0.46, safePitch);
  return clamp(safePitch * 0.88 * pitchRatio, -0.58, 0);
}

/** 保持兼容导出：按户型标识解析推荐环境类型 */
export function resolveSurroundingsKind(compiled: CompiledFloorPlan): SceneSurroundingsKind {
  const id = compiled.spec.meta.id;
  if (id === 'reference_residence_110') return 'city_skyline';
  if (id === 'villa_garage_180') return 'villa_garden';
  return 'none';
}

/**
 * 纯函数：统一计算 2D 态纯净隐退与 2D→3D 同步柔和浮现因子（0..1）：
 * - 纯 2D 模式或 `heroProgress < 0.16` 严格返回 0（100% 隐退，4K 蓝图绝对纯净）；
 * - 随 2D→3D 生长过程平滑浮现融入 3D 360° 环绕立体环境。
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

// ============================================================================
// 一体化 1-Draw-Call 3D 360° 环绕立体全景穹顶 + 解析接地柔雾台面着色器
// - 水平方位角 az = atan(viewDir.z, viewDir.x) 严格锁定世界 3D 坐标：镜头围绕房子 360° 转动时
//   远方城市天际线 / 园林远景、天空渐变与落日辉晕 1:1 真实同步环绕；
// - 解析射线-平面相交（y = PEDESTAL_BOTTOM_Y - 0.008）：建筑台座周边形成真实 3D 透视接地哑光地坪，
//   径向柔和羽化消隐进远景雾色，彻底消除 2D 海报硬地平线切痕与 Z-fighting，且相比纯天空穹顶 0 新增 Draw Call！
// ============================================================================
const SURROUND_UNIFIED_VERT = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SURROUND_UNIFIED_FRAG = /* glsl */ `
uniform sampler2D uPanoDay;
uniform sampler2D uPanoSunset;
uniform sampler2D uPanoNight;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uHasTexture;
uniform float uOpacity;
uniform float uHorizonElev;
uniform float uAzimuthOffset;
uniform float uGroundY;
uniform vec2 uCenterXZ;
uniform float uInnerRadius;
uniform float uTime;
uniform float uNightFactor;
uniform float uStarStrength;
uniform float uHaloStrength;
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uHorizonMistColor;
uniform vec3 uGroundColor;
uniform vec3 uNearTintColor;
uniform vec3 uHaloColor;

varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec3 samplePano(vec2 uv) {
  vec3 cDay = texture2D(uPanoDay, uv).rgb;
  vec3 cSet = texture2D(uPanoSunset, uv).rgb;
  vec3 cNgt = texture2D(uPanoNight, uv).rgb;
  return cDay * uDayWeight + cSet * uSunsetWeight + cNgt * uNightWeight;
}

vec3 sampleStarField(vec2 sphUv, float scale, float threshold, float brightness, float t) {
  vec2 gv = sphUv * scale;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;
  float rnd = hash21(id);
  if (rnd < threshold) return vec3(0.0);
  float a = hash21(id + vec2(17.3, 9.1));
  float b = hash21(id + vec2(43.7, 29.4));
  vec2 off = (vec2(a, b) - 0.5) * 0.6;
  float d = length(f - off);
  float r = mix(0.018, 0.038, (rnd - threshold) / (1.0 - threshold));
  float core = smoothstep(r, r * 0.14, d);
  float tw = 0.76 + 0.24 * sin(t * (0.4 + a * 0.7) + b * 6.2831853);
  vec3 tint = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.95, 0.86), b);
  return tint * core * tw * brightness;
}

void main() {
  if (uOpacity <= 0.004) discard;

  // 真实 3D 观察射线（世界坐标锁定：镜头围绕房子 360° 旋转时远景城市/园林 1:1 真实环绕移动）
  vec3 viewDir = normalize(vWorldPos - cameraPosition);
  float rayElev = asin(clamp(viewDir.y, -1.0, 1.0));

  // 360° 镜像无缝水平映射：2 个完整镜像周期（每 90° 横贯完整远景，全 360° 零拼缝）
  float az = atan(viewDir.z, viewDir.x) / 6.28318530718 + 0.5 + uAzimuthOffset;
  float rep = fract(az * 2.0);
  float uMirror = 1.0 - abs(rep * 2.0 - 1.0);
  float u = mix(0.016, 0.984, uMirror);

  // 垂直映射：WebP 天际线（v ≈ 0.46）锚定于 uHorizonElev，建筑左右上肩清晰呈现远景楼宇/树影
  float relElev = rayElev - uHorizonElev;
  float v = clamp(0.46 + relElev / 0.42, 0.018, 0.982);

  // 纹理异步解码前的零闪烁物理渐变兜底
  vec3 fallbackUpper = mix(uHorizonMistColor, uZenithColor, smoothstep(0.0, 0.36, relElev));
  vec3 fallbackCol = mix(uGroundColor, fallbackUpper, smoothstep(-0.12, 0.05, relElev));
  vec3 col = mix(fallbackCol, samplePano(vec2(u, v)), uHasTexture);

  // 1. 地平线接触缝极柔空气微雾（精准羽化 WebP 下沿接缝而不遮暗上方城市楼宇与园林树冠）
  float seamMist = exp(-pow((relElev + 0.036) / 0.052, 2.0));
  col = mix(col, uHorizonMistColor, seamMist * mix(0.22, 0.16, uNightFactor));

  // 2. 下半球远景平滑过渡至哑光地坪基色
  float lowerFar = smoothstep(-0.045, -0.25, relElev);
  col = mix(col, uGroundColor, lowerFar * 0.86);

  // 3. 顶部高穹顶自然融进物理天顶天光色（避免大仰角触及纹理边缘）
  float highSky = smoothstep(0.25, 0.56, relElev);
  col = mix(col, uZenithColor, highSky * 0.68);

  // 3b. 暗夜远景暖金散景微提亮（凸显高层窗外克制万家灯火层次，不抢主角建筑）
  if (uNightFactor > 0.25) {
    float skylineBand = exp(-pow((relElev - 0.015) / 0.085, 2.0));
    col *= 1.0 + skylineBand * 0.22 * uNightFactor;
  }

  // 4. 真实太阳方位 360° 方向性天光辉晕（随世界方位锁定，环绕一周光影方位真实变化）
  vec3 sunDir = normalize(uSunDir);
  vec2 dirXZ = normalize(viewDir.xz + vec2(1e-5, 0.0));
  vec2 sunXZ = normalize(sunDir.xz + vec2(1e-5, 0.0));
  float sunAz = max(0.0, dot(dirXZ, sunXZ));
  float sunAlign = max(0.0, dot(viewDir, sunDir));
  float horizonGlow = exp(-pow((relElev - 0.04) / 0.13, 2.0)) * pow(sunAz, 2.6);
  float directGlow = pow(sunAlign, 10.0) * smoothstep(-0.06, 0.16, relElev);
  col += uHaloColor * (horizonGlow * 0.38 + directGlow * 0.22) * uHaloStrength;

  // 5. 晴朗暗夜天穹极克制微星（世界方向锁定）
  float starMask = uStarStrength * smoothstep(0.09, 0.30, relElev);
  if (starMask > 0.005) {
    float lon = atan(viewDir.z, viewDir.x) * 0.15915494 + 0.5;
    float lat = asin(clamp(viewDir.y, -1.0, 1.0)) * 0.31830989 + 0.5;
    col += sampleStarField(vec2(lon * 2.0, lat), 94.0, 0.972, 0.26, uTime) * starMask;
  }

  // 6. 解析 3D 接地延展台面（与房子底座底面 y = PEDESTAL_BOTTOM_Y - 0.008 严格齐平）
  //    仅覆盖建筑台座周边近景（r < 2.25 * innerRadius），向外柔雾平滑消隐进 360° 远景地平线，
  //    绝不遮挡上方城市楼宇/园林远景，且 0 Z-fighting、0 额外 Draw Call！
  if (viewDir.y < -0.002) {
    float tPlane = (uGroundY - cameraPosition.y) / viewDir.y;
    if (tPlane > 0.0 && tPlane < 110.0) {
      vec3 hitPos = cameraPosition + viewDir * tPlane;
      vec2 localXZ = hitPos.xz - uCenterXZ;
      float gDist = length(localXZ);
      float groundMask = 1.0 - smoothstep(uInnerRadius * 1.02, uInnerRadius * 2.12, gDist);
      groundMask = groundMask * groundMask;

      if (groundMask > 0.002) {
        float nearT = 1.0 - smoothstep(uInnerRadius * 0.68, uInnerRadius * 1.9, gDist);
        vec3 gCol = mix(uGroundColor, uNearTintColor, nearT * 0.45);
        gCol = mix(gCol, uHorizonMistColor, (1.0 - groundMask) * 0.28);

        // 世界坐标锁定微哑光石材肌理（旋转镜头时地面与底座 1:1 真实相对位移）
        vec2 tileP = localXZ * 0.55;
        float grain = hash21(floor(tileP * 11.0)) * 0.5 + hash21(floor(tileP * 4.2)) * 0.5;
        float joint = smoothstep(0.014, 0.0, abs(fract(localXZ.x * 0.22) - 0.5)) * 0.012
                    + smoothstep(0.014, 0.0, abs(fract(localXZ.y * 0.22) - 0.5)) * 0.012;
        gCol *= (0.985 + grain * 0.028) - joint * groundMask;

        // 暗夜台座四周柔暖建筑反光托底
        if (uNightFactor > 0.01) {
          float bounce = exp(-pow(gDist / max(uInnerRadius * 1.38, 6.0), 2.0));
          gCol += vec3(0.11, 0.085, 0.055) * bounce * 0.30 * uNightFactor;
        }
        col = mix(col, gCol, groundMask);
      }
    }
  }

  // 7. 极微 1/255 抖动消除暗部色带
  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither / 255.0;

  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

interface SurroundPalette {
  groundDay: THREE.Color;
  groundSunset: THREE.Color;
  groundNight: THREE.Color;
  nearDay: THREE.Color;
  nearSunset: THREE.Color;
  nearNight: THREE.Color;
  mistDay: THREE.Color;
  mistSunset: THREE.Color;
  mistNight: THREE.Color;
}

const SURROUND_PALETTES: Record<Exclude<BackdropStyle, 'pure'>, SurroundPalette> = {
  city: {
    groundDay: new THREE.Color(0xcbd1d8),
    groundSunset: new THREE.Color(0x524844),
    groundNight: new THREE.Color(0x0f141c),
    nearDay: new THREE.Color(0xd7dce2),
    nearSunset: new THREE.Color(0x63554d),
    nearNight: new THREE.Color(0x161d28),
    mistDay: new THREE.Color(0xd7e1ec),
    mistSunset: new THREE.Color(0xa0785e),
    mistNight: new THREE.Color(0x141e2e),
  },
  garden: {
    groundDay: new THREE.Color(0xc2c8be),
    groundSunset: new THREE.Color(0x4c4438),
    groundNight: new THREE.Color(0x0f1512),
    nearDay: new THREE.Color(0xd1d6cb),
    nearSunset: new THREE.Color(0x5e5244),
    nearNight: new THREE.Color(0x161f1a),
    mistDay: new THREE.Color(0xdbe3dc),
    mistSunset: new THREE.Color(0xaa7f5a),
    mistNight: new THREE.Color(0x14201c),
  },
};

const SNOW_GROUND_TINT = new THREE.Color(0xdce4ed);
const SNOW_NEAR_TINT = new THREE.Color(0xe6edf5);
const SNOW_MIST_TINT = new THREE.Color(0xe0e8f0);

function createFallbackTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Issue #642：一体化 1-Draw-Call 3D 360° 环绕立体全景穹顶 + 底座齐平无接缝柔雾接地延展地面。
 * - 彻底告别静止 2D `<img>` 海报感与硬地平线切痕；
 * - 镜头围绕房子 360° 旋转/俯仰时，远景城市天际线/园林远景、落日辉晕与延展地面真实 1:1 透视同步环绕；
 * - 依然严格零 3D 假树、零脚底悬空高楼、2D 蓝图自动完全隐退、`pure` 模式下 0 Draw Calls；
 * - 相比纯天空穹顶净增量 0 Draw Calls（1 替代 1）。
 */
export function createSceneSurroundings(
  compiled: CompiledFloorPlan,
  options?: { onTextureReady?: () => void }
): SceneSurroundingsController {
  const kind = resolveSurroundingsKind(compiled);
  const root = new THREE.Group();
  root.name = `scene_surroundings_${kind}`;
  root.visible = false;

  const defaultCx = mm(compiled.boundsMm.centerX);
  const defaultCz = mm(compiled.boundsMm.centerY);
  const houseSpan = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth));
  const innerRadius = Math.max(6.8, houseSpan * 0.56);

  const fallbackTex = createFallbackTexture();
  const textureCache = new Map<string, THREE.Texture>();
  const loadingKeys = new Set<string>();
  const loader =
    typeof document !== 'undefined' && typeof Image !== 'undefined' ? new THREE.TextureLoader() : null;

  let disposed = false;

  const domeGeo = new THREE.SphereGeometry(PANORAMA_DOME_RADIUS_M, 56, 28);
  const domeMat = new THREE.ShaderMaterial({
    vertexShader: SURROUND_UNIFIED_VERT,
    fragmentShader: SURROUND_UNIFIED_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    toneMapped: false,
    uniforms: {
      uPanoDay: { value: fallbackTex },
      uPanoSunset: { value: fallbackTex },
      uPanoNight: { value: fallbackTex },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uHasTexture: { value: 0 },
      uOpacity: { value: 0 },
      uHorizonElev: { value: -0.56 },
      uAzimuthOffset: { value: 0.14 },
      uGroundY: { value: PANORAMA_GROUND_Y },
      uCenterXZ: { value: new THREE.Vector2(defaultCx, defaultCz) },
      uInnerRadius: { value: innerRadius },
      uTime: { value: 0 },
      uNightFactor: { value: 1 },
      uStarStrength: { value: 0.6 },
      uHaloStrength: { value: 0.4 },
      uSunDir: { value: new THREE.Vector3(0.5, 0.5, 0.5).normalize() },
      uZenithColor: { value: new THREE.Color(0x060910) },
      uHorizonMistColor: { value: new THREE.Color(0x141e2e) },
      uGroundColor: { value: new THREE.Color(0x0f141c) },
      uNearTintColor: { value: new THREE.Color(0x161d28) },
      uHaloColor: { value: new THREE.Color(0x2a3f62) },
    },
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  domeMesh.name = 'surround_panorama_dome_360';
  domeMesh.renderOrder = -95;
  domeMesh.frustumCulled = false;
  domeMesh.raycast = () => {};
  root.add(domeMesh);

  const scratchGround = new THREE.Color();
  const scratchNear = new THREE.Color();
  const scratchMist = new THREE.Color();
  let activeLoadedStyle: Exclude<BackdropStyle, 'pure'> | null = null;
  let initialized = false;

  const ensureStyleTextures = (style: Exclude<BackdropStyle, 'pure'>, weights: BackdropTimeWeights) => {
    const slots: BackdropTimeSlot[] = ['day', 'sunset', 'night'];
    for (const slot of slots) {
      const key = `${style}:${slot}`;
      if (textureCache.has(key) || !loader || loadingKeys.has(key)) continue;
      loadingKeys.add(key);
      const url = resolveBackdropAssetUrl(style, slot);
      loader.load(
        url,
        (tex) => {
          loadingKeys.delete(key);
          if (disposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = 4;
          tex.generateMipmaps = true;
          tex.needsUpdate = true;
          textureCache.set(key, tex);
          options?.onTextureReady?.();
        },
        undefined,
        () => {
          loadingKeys.delete(key);
        }
      );
    }

    const dayTex = textureCache.get(`${style}:day`);
    const sunsetTex = textureCache.get(`${style}:sunset`);
    const nightTex = textureCache.get(`${style}:night`);
    const dominantReady =
      (weights.night >= 0.5 && Boolean(nightTex)) ||
      (weights.sunset >= 0.45 && Boolean(sunsetTex)) ||
      (weights.day >= 0.45 && Boolean(dayTex)) ||
      Boolean(dayTex && sunsetTex && nightTex);
    if (dominantReady) {
      domeMat.uniforms.uPanoDay.value = dayTex ?? sunsetTex ?? nightTex ?? fallbackTex;
      domeMat.uniforms.uPanoSunset.value = sunsetTex ?? dayTex ?? nightTex ?? fallbackTex;
      domeMat.uniforms.uPanoNight.value = nightTex ?? sunsetTex ?? dayTex ?? fallbackTex;
      domeMat.uniforms.uHasTexture.value = 1;
    } else {
      domeMat.uniforms.uHasTexture.value = 0;
    }
  };

  const metadata: SceneSurroundingsMetadata = {
    kind,
    drawCallBudget: 1,
    domeRadiusM: PANORAMA_DOME_RADIUS_M,
    groundRadiusM: PANORAMA_GROUND_RADIUS_M,
    groundY: PANORAMA_GROUND_Y,
    towerCount: 0,
    treeCount: 0,
    canopyClusterCount: 0,
    hedgeCount: 0,
    stoneWallCount: 0,
    bollardCount: 0,
    towerFootprintsM: [],
    gardenObstaclesM: [],
  };

  const update: SceneSurroundingsController['update'] = (params) => {
    if (disposed) return;
    const style = params.backdropStyle ?? defaultBackdropStyleForPlan(compiled.spec.meta.id);
    const safeReveal = style === 'pure' ? 0 : clamp(params.reveal, 0, 1);
    const visible = safeReveal > 0.005;
    root.visible = visible;
    domeMesh.visible = visible;
    domeMat.uniforms.uOpacity.value = safeReveal;
    if (!visible || style === 'pure') return;

    if (activeLoadedStyle !== style) {
      activeLoadedStyle = style;
      // 调校默认起始方位角，使初始 45° 主视角左右肩均呈现饱满层次的城市楼宇 / 园林树影
      domeMat.uniforms.uAzimuthOffset.value = style === 'city' ? 0.08 : 0.18;
    }

    const cx = params.centerX ?? defaultCx;
    const cz = params.centerZ ?? defaultCz;
    domeMesh.position.set(cx, PANORAMA_GROUND_Y, cz);
    (domeMat.uniforms.uCenterXZ.value as THREE.Vector2).set(cx, cz);

    const weights = computeBackdropTimeWeights(
      params.solarHour ?? (params.theme === 'sunny' ? 11.2 : params.theme === 'sunset' ? 17.6 : 21.3),
      params.theme
    );
    ensureStyleTextures(style, weights);

    const palette = SURROUND_PALETTES[style];
    scratchGround.setRGB(
      palette.groundDay.r * weights.day +
        palette.groundSunset.r * weights.sunset +
        palette.groundNight.r * weights.night,
      palette.groundDay.g * weights.day +
        palette.groundSunset.g * weights.sunset +
        palette.groundNight.g * weights.night,
      palette.groundDay.b * weights.day +
        palette.groundSunset.b * weights.sunset +
        palette.groundNight.b * weights.night
    );

    scratchNear.setRGB(
      palette.nearDay.r * weights.day +
        palette.nearSunset.r * weights.sunset +
        palette.nearNight.r * weights.night,
      palette.nearDay.g * weights.day +
        palette.nearSunset.g * weights.sunset +
        palette.nearNight.g * weights.night,
      palette.nearDay.b * weights.day +
        palette.nearSunset.b * weights.sunset +
        palette.nearNight.b * weights.night
    );

    scratchMist.setRGB(
      palette.mistDay.r * weights.day +
        palette.mistSunset.r * weights.sunset +
        palette.mistNight.r * weights.night,
      palette.mistDay.g * weights.day +
        palette.mistSunset.g * weights.sunset +
        palette.mistNight.g * weights.night,
      palette.mistDay.b * weights.day +
        palette.mistSunset.b * weights.sunset +
        palette.mistNight.b * weights.night
    );

    if (params.weather === 'snow') {
      const snowLift = weights.night > 0.65 ? 0.08 : 0.22;
      scratchGround.lerp(SNOW_GROUND_TINT, snowLift);
      scratchNear.lerp(SNOW_NEAR_TINT, snowLift);
      scratchMist.lerp(SNOW_MIST_TINT, snowLift * 0.8);
    }

    const targetNight = params.solar.isNightLunar
      ? 1
      : smoothstep(0.84, 0.98, params.solar.indoorWarmBalance);
    const targetStars = targetNight * smoothstep(0.16, 0.82, params.solar.weatherFactor);
    const targetHorizonElev = computeSurroundHorizonElevRad(params.cameraPitchRad ?? -0.64);

    const a = !initialized || params.alpha >= 1 ? 1 : clamp(params.alpha, 0, 1);
    initialized = true;

    domeMat.uniforms.uTime.value = Number.isFinite(params.elapsedSec) ? params.elapsedSec : 0;
    domeMat.uniforms.uDayWeight.value = weights.day;
    domeMat.uniforms.uSunsetWeight.value = weights.sunset;
    domeMat.uniforms.uNightWeight.value = weights.night;
    domeMat.uniforms.uHorizonElev.value =
      a >= 1
        ? targetHorizonElev
        : domeMat.uniforms.uHorizonElev.value + (targetHorizonElev - domeMat.uniforms.uHorizonElev.value) * a;

    if (a >= 1) {
      domeMat.uniforms.uZenithColor.value.copy(params.solar.backdropZenithColor);
      domeMat.uniforms.uHorizonMistColor.value.copy(scratchMist);
      domeMat.uniforms.uGroundColor.value.copy(scratchGround);
      domeMat.uniforms.uNearTintColor.value.copy(scratchNear);
      domeMat.uniforms.uHaloColor.value.copy(params.solar.backdropHaloColor);
      domeMat.uniforms.uSunDir.value.copy(params.solar.sunDir);
      domeMat.uniforms.uHaloStrength.value = params.solar.backdropHaloStrength;
      domeMat.uniforms.uNightFactor.value = targetNight;
      domeMat.uniforms.uStarStrength.value = targetStars;
    } else {
      domeMat.uniforms.uZenithColor.value.lerp(params.solar.backdropZenithColor, a);
      domeMat.uniforms.uHorizonMistColor.value.lerp(scratchMist, a);
      domeMat.uniforms.uGroundColor.value.lerp(scratchGround, a);
      domeMat.uniforms.uNearTintColor.value.lerp(scratchNear, a);
      domeMat.uniforms.uHaloColor.value.lerp(params.solar.backdropHaloColor, a);
      domeMat.uniforms.uSunDir.value.lerp(params.solar.sunDir, a).normalize();
      domeMat.uniforms.uHaloStrength.value +=
        (params.solar.backdropHaloStrength - domeMat.uniforms.uHaloStrength.value) * a;
      domeMat.uniforms.uNightFactor.value += (targetNight - domeMat.uniforms.uNightFactor.value) * a;
      domeMat.uniforms.uStarStrength.value += (targetStars - domeMat.uniforms.uStarStrength.value) * a;
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    root.clear();
    domeGeo.dispose();
    domeMat.dispose();
    fallbackTex.dispose();
    for (const tex of textureCache.values()) {
      tex.dispose();
    }
    textureCache.clear();
    loadingKeys.clear();
  };

  return { root, kind, metadata, update, dispose };
}

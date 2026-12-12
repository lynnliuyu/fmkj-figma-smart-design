import * as THREE from 'three';
import type { PoweredFxShaderKind } from './poweredFxShaders';

/**
 * 扩展精密光学 GLSL 着色器（Issue #488）：
 * 1. `footprint_contour_glow`：按模型真实投影包围盒长宽比（uAspect）自适应贴合的圆角轮廓微光底环
 *    - mode = 0（hover）：柔和贴合模型轮廓/底座的轻泛光引导
 *    - mode = 1（selected）：精雕双层微光底环 + 四角聚焦锚标 + 慢速周界流光（零穿模、零 Z-fighting）
 * 2. `pool_caustics`：泳池水下蔚蓝池底光、动态焦散光网与点击扩散水波纹
 */

const STD_UV_VERT = /* glsl */ `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;

function makeExtraFxShaderMat(
  kind: PoweredFxShaderKind,
  uniforms: Record<string, THREE.IUniform>,
  fragmentShader: string,
  polygonOffsetFactor = -3
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: STD_UV_VERT,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor,
    polygonOffsetUnits: polygonOffsetFactor,
  });
  mat.userData.fxShaderKind = kind;
  return mat;
}

export interface FootprintContourGlowShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  /** 投影长宽比 width / depth，确保矩形/细长模型（如轿车、车库门、泳池）严密贴合 */
  aspect?: number;
  /** 归一化圆角半径 (0.04..0.48) */
  cornerRadius?: number;
  /** 0 = hover 柔和底座泛光引导；1 = selected 精雕双微光底环 + 锚点聚焦呼吸 */
  mode?: 0 | 1;
  intensity?: number;
}

const FOOTPRINT_CONTOUR_GLOW_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uAspect;
uniform float uCornerRadius;
uniform float uMode;
uniform float uIntensity;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  float aspect = clamp(uAspect, 0.2, 5.0);
  vec2 halfExt = aspect >= 1.0 ? vec2(1.0, 1.0 / aspect) : vec2(aspect, 1.0);
  vec2 p = (vUv * 2.0 - 1.0) * halfExt;
  float minHalf = min(halfExt.x, halfExt.y);
  vec2 boxHalf = halfExt * 0.72;
  float rCorner = clamp(uCornerRadius, 0.05, 0.48) * minHalf * 0.72;

  float d = sdRoundBox(p, boxHalf, rCorner);
  float outerClip = smoothstep(0.0, -0.08 * minHalf, sdRoundBox(p, halfExt * 0.98, rCorner * 1.1));
  float ang = atan(p.y, p.x);

  float signal = 0.0;
  float coreSig = 0.0;

  if (uMode < 0.5) {
    // Hover: 贴合模型底座的柔和轻泛光 + 极细轮廓呼吸引导线
    float rimWidth = 0.032 * minHalf;
    float rimCore = exp(-(d * d) / max(1e-5, 2.0 * rimWidth * rimWidth));
    float softHalo = exp(-abs(d) / max(1e-4, 0.14 * minHalf)) * 0.42;
    float innerWash = smoothstep(0.06 * minHalf, -0.26 * minHalf, d) * 0.14;
    float breath = 0.86 + 0.14 * sin(uTime * 2.6);
    float glide = 0.84 + 0.16 * sin(ang * 2.0 - uTime * 1.9);
    signal = (rimCore * 0.88 + softHalo + innerWash) * breath * glide;
    coreSig = rimCore * 0.72 * breath;
  } else {
    // Selected: 精雕双层微光底环 + 慢速周界追光 + 四角锚点聚焦微刻
    float w1 = 0.017 * minHalf;
    float outerRim = exp(-(d * d) / max(1e-5, 2.0 * w1 * w1));
    float outerHalo = exp(-abs(d) / max(1e-4, 0.085 * minHalf)) * 0.44;
    float dInner = sdRoundBox(p, boxHalf * 0.88, rCorner * 0.88);
    float w2 = 0.012 * minHalf;
    float innerRim = exp(-(dInner * dInner) / max(1e-5, 2.0 * w2 * w2)) * 0.65;

    // 慢速相干追光沿周界流动
    float sweep = pow(0.5 + 0.5 * sin(ang - uTime * 1.55), 5.0);
    float sweep2 = pow(0.5 + 0.5 * sin(ang + 3.14159 - uTime * 1.55), 5.0);
    float travelBoost = 0.68 + 0.52 * (sweep + sweep2 * 0.65);

    // 45° 四角锚点聚焦刻度强化
    float cornerMask = pow(abs(sin(ang * 2.0)), 6.0);
    float cornerTick = exp(-abs(d) / max(1e-4, 0.042 * minHalf)) * cornerMask * 0.68;

    // 贴底极轻托底柔晕
    float floorWash = smoothstep(0.05 * minHalf, -0.35 * minHalf, d) * 0.11;
    float breath = 0.9 + 0.1 * sin(uTime * 2.3);

    signal = ((outerRim * 1.05 + outerHalo) * travelBoost + innerRim + cornerTick + floorWash) * breath;
    coreSig = (outerRim * travelBoost + innerRim * 0.72 + cornerTick * 0.82) * breath;
  }

  float coreMix = clamp(coreSig * 1.25, 0.0, 1.0);
  vec3 col = mix(uHaloColor, uCoreColor, coreMix) * (uIntensity * (1.0 + 0.42 * clamp(coreSig, 0.0, 1.0)));
  float alpha = clamp(signal * outerClip * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export function createFootprintContourGlowShaderMaterial(
  options: FootprintContourGlowShaderOptions = {}
): THREE.ShaderMaterial {
  return makeExtraFxShaderMat(
    'footprint_contour_glow',
    {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? 0xe8f8ff) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? 0x38d9ff) },
      uOpacity: { value: options.opacity ?? 0.85 },
      uAspect: { value: options.aspect ?? 1.0 },
      uCornerRadius: { value: options.cornerRadius ?? 0.24 },
      uMode: { value: options.mode ?? 0 },
      uIntensity: { value: options.intensity ?? 1.45 },
    },
    FOOTPRINT_CONTOUR_GLOW_FRAG,
    -3
  );
}

export interface PoolCausticsShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  intensity?: number;
  speed?: number;
}

const POOL_CAUSTICS_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uIntensity;
uniform float uSpeed;
uniform float uPulseProgress;
uniform float uPulseStrength;

float causticLayer(vec2 uv, float t) {
  vec2 p = uv * 6.2831853;
  float a = sin(p.x * 1.35 + t * 0.95 + cos(p.y * 1.15 - t * 0.72) * 0.9);
  float b = cos(p.y * 1.45 - t * 0.82 + sin(p.x * 1.25 + t * 0.64) * 0.9);
  float c = sin((p.x + p.y) * 0.95 + t * 0.58);
  float ridge = 1.0 - min(abs(a + b * 0.55), abs(b - c * 0.55));
  return pow(clamp(ridge, 0.0, 1.0), 4.2);
}

void main() {
  vec2 centered = vUv * 2.0 - 1.0;
  vec2 edgeDist = 1.0 - abs(centered);
  float borderFade = smoothstep(0.0, 0.14, min(edgeDist.x, edgeDist.y));

  float t = uTime * uSpeed;
  float c1 = causticLayer(vUv * 1.65 + vec2(t * 0.04, -t * 0.03), t);
  float c2 = causticLayer(vUv * 2.25 - vec2(t * 0.032, t * 0.042), t * 1.18 + 1.7);
  float web = clamp(c1 * 0.72 + c2 * 0.56, 0.0, 1.0);

  // 池壁内沿水下池底灯柔光漫射（四角+四边柔和渐变）
  float perimeterGlow = smoothstep(0.45, 0.05, min(edgeDist.x, edgeDist.y)) * borderFade * 0.62;
  float centerPool = exp(-dot(centered, centered) * 1.4) * 0.28;

  // 点击瞬时触发的水面涟漪光圈
  float r = length(centered);
  float pT = clamp(uPulseProgress, 0.0, 1.0);
  float waveR = mix(0.08, 0.96, 1.0 - pow(1.0 - pT, 2.4));
  float waveBand = exp(-pow((r - waveR) / 0.055, 2.0)) * smoothstep(0.0, 0.08, pT) * pow(1.0 - pT, 1.3) * uPulseStrength;

  float total = (web * 0.88 + perimeterGlow + centerPool) * borderFade + waveBand * 1.25;
  float coreMix = clamp(web * 0.85 + waveBand * 1.1, 0.0, 1.0);
  vec3 col = mix(uHaloColor, uCoreColor, coreMix) * (uIntensity * (0.95 + 0.6 * coreMix));
  float alpha = clamp(total * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export function createPoolCausticsShaderMaterial(
  options: PoolCausticsShaderOptions = {}
): THREE.ShaderMaterial {
  return makeExtraFxShaderMat(
    'pool_caustics',
    {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? 0xd8f8ff) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? 0x18b4ee) },
      uOpacity: { value: options.opacity ?? 0.82 },
      uIntensity: { value: options.intensity ?? 1.48 },
      uSpeed: { value: options.speed ?? 0.92 },
      uPulseProgress: { value: 1 },
      uPulseStrength: { value: 0 },
    },
    POOL_CAUSTICS_FRAG,
    -2
  );
}

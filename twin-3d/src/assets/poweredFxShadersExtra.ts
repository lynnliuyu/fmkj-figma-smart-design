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

uniform float uAspect;

// The local area change of a refracted grid concentrates light along folds.
// Two wave scales drift independently in metre-proportional coordinates.
float focus(vec2 p,float t){
  vec2 a=p+vec2(sin(p.y*.84+t),cos(p.x*.78-t))*.77;
  a+=.51*vec2(cos(a.x+a.y*.67+t*.64),sin(a.y-a.x*.48-t*.72));
  vec2 dx=dFdx(a),dy=dFdy(a);
  float area=abs(dx.x*dy.y-dx.y*dy.x)/max(1.e-9,abs(dFdx(p).x*dFdy(p).y-dFdx(p).y*dFdy(p).x));
  return exp(-abs(area-.37)*9.);
}

void main(){
  vec2 p=(vUv*2.-1.)*vec2(uAspect,1.);
  float t=uTime*uSpeed;
  vec2 q=p*9.;
  float web=.46*focus(q,t)+.23*focus(mat2(1.36,.73,-.73,1.36)*q,-t*1.23);
  vec2 border=(1.-abs(2.*vUv-1.))*vec2(uAspect,1.);
  float edge=min(border.x,border.y);
  float bounce=.27*exp(-4.*edge)*(.77+.23*cos(7.*p.x));
  float wave=length(p)-1.35*(1.-pow(1.-uPulseProgress,2.));
  float pulse=exp(-wave*wave*900.)*uPulseStrength*(1.-uPulseProgress);
  float light=(web+bounce+.48*pulse)*smoothstep(0.,.044,edge);
  gl_FragColor=vec4(mix(uHaloColor,uCoreColor,web+.25*pulse)*uIntensity,light*uOpacity);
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
      uAspect: { value: 1 },
      uPulseProgress: { value: 1 },
      uPulseStrength: { value: 0 },
    },
    POOL_CAUSTICS_FRAG,
    -2
  );
}

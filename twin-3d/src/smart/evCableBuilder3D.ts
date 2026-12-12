import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHoloHudRingShaderMaterial, OPTICAL_PALETTES } from '../assets/poweredFxShaders';

/**
 * Issue #501 高定车家互联光学与物理线缆共享构建模块：
 * - 统一服务住宅 3D 车库（vehicleFxShaders.ts）、/asset-lab 展台（poweredEffectsVehiclePool.ts）与设备特写窗（deviceShowcaseController.ts）；
 * - 特斯拉 Model 3：多层柔羽化地面前照投射光束 + 贯穿式宝石红尾灯由中向两侧扫光 + 全景玻璃天幕与车窗内部柔光漫反射 + 车门两侧克制迎宾贴地光池（彻底移除车顶外部悬浮水草丝线与过曝荧光绿框）；
 * - 11kW 智能充电桩：哑光黑实体柔性悬链线充电缆（TubeGeometry）+ 精致枪头/插头 + 沿缆体表面流淌的翡翠青→纯白能量脉冲光波（彻底移除乱飞火星点点）。
 */

const STD_UV_VERT = /* glsl */ `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const NORMAL_FRESNEL_VERT = /* glsl */ `varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}`;

function makeAdditiveShader(
  kind: string,
  vertexShader: string,
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
  opts?: { side?: THREE.Side; polygonOffsetFactor?: number }
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: opts?.side ?? THREE.DoubleSide,
    toneMapped: false,
    ...(opts?.polygonOffsetFactor !== undefined
      ? {
          polygonOffset: true,
          polygonOffsetFactor: opts.polygonOffsetFactor,
          polygonOffsetUnits: opts.polygonOffsetFactor,
        }
      : {}),
  });
  mat.userData.vehicleShaderKind = kind;
  mat.userData.fxShaderKind = kind;
  return mat;
}

// ============================================================================
// 1. 特斯拉 Model 3 高定多层柔羽化迎宾前照灯（地面柔光毯 + 柔和空气体积光束 + 灯口冰白星晕）
// ============================================================================

const HEADLAMP_GROUND_CARPET_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor;
void main() {
  // vUv.y = 0 近灯口, 1 远端渐隐; vUv.x = 0..1 横向
  float fwd = clamp(vUv.y, 0.0, 1.0);
  // 随投射距离自然张开的柔和光束宽度（无硬边梯形轮廓）
  float spread = mix(0.24, 0.92, pow(fwd, 0.72));
  float lat = abs(vUv.x * 2.0 - 1.0) / max(0.08, spread);
  float outerClip = smoothstep(1.0, 0.78, abs(vUv.x * 2.0 - 1.0));
  float latGauss = exp(-lat * lat * 2.65) * smoothstep(1.12, 0.25, lat);
  // 近灯口冰白高亮核心 + 向前柔和指数羽化衰减贴地
  float nearPunch = exp(-fwd * 4.8) * exp(-lat * lat * 5.2) * 0.92;
  float midCarpet = smoothstep(0.0, 0.07, fwd) * pow(max(0.0, 1.0 - fwd), 1.85) * latGauss * 0.54;
  float farVeil = smoothstep(0.04, 0.22, fwd) * pow(max(0.0, 1.0 - fwd), 1.35) * exp(-lat * lat * 1.45) * 0.22;
  float breath = 0.96 + 0.04 * sin(uTime * 2.2 - fwd * 3.5);
  float energy = (nearPunch + midCarpet + farVeil) * outerClip * breath;
  vec3 iceCore = mix(uColor, vec3(1.0, 1.0, 1.0), clamp(nearPunch * 0.85 + latGauss * (1.0 - fwd) * 0.35, 0.0, 1.0));
  float alpha = clamp(energy * uIntensity * 0.62, 0.0, 0.78);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(iceCore * (0.95 + nearPunch * 0.45), alpha);
}`;

const HEADLAMP_VOLUMETRIC_HAZE_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor;
void main() {
  float fwd = clamp(vUv.y, 0.0, 1.0);
  float lat = abs(vUv.x * 2.0 - 1.0);
  float edgeZero = smoothstep(1.0, 0.36, lat);
  float coreBeam = exp(-lat * lat * 5.6) * edgeZero;
  float softVeil = exp(-lat * lat * 1.9) * edgeZero * 0.48;
  float axial = smoothstep(0.0, 0.06, fwd) * pow(max(0.0, 1.0 - fwd), 2.15);
  float shimmer = 0.95 + 0.05 * sin(uTime * 2.6 - fwd * 4.2);
  float energy = (coreBeam * 0.52 + softVeil * 0.34) * axial * shimmer;
  vec3 col = mix(uColor, vec3(1.0), clamp(coreBeam * (1.0 - fwd * 0.65) * 0.72, 0.0, 1.0));
  float alpha = clamp(energy * uIntensity * 0.36, 0.0, 0.48);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const LAMP_APERTURE_BLOOM_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(vec2(p.x * 0.78, p.y * 1.15));
  if (r > 1.0) discard;
  float core = exp(-r * r * 11.5);
  float halo = exp(-r * 3.4) * 0.46 * smoothstep(1.0, 0.62, r);
  float flare = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 3.0) * 0.42 * smoothstep(1.0, 0.65, abs(p.x));
  float breath = 0.94 + 0.06 * sin(uTime * 2.4);
  vec3 col = mix(uColor, vec3(1.0), clamp(core * 1.15 + flare * 0.6, 0.0, 1.0));
  float alpha = clamp((core * 0.92 + halo + flare) * breath * uIntensity * 0.68, 0.0, 0.92);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export function createLuxuryHeadlampGroundShaderMaterial(opts?: {
  color?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader(
    'headlamp_cone',
    STD_UV_VERT,
    HEADLAMP_GROUND_CARPET_FRAG,
    {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(opts?.color ?? 0xe8f6ff) },
      uIntensity: { value: opts?.intensity ?? 0 },
    },
    { polygonOffsetFactor: -3 }
  );
}

export function createLuxuryHeadlampVolumetricShaderMaterial(opts?: {
  color?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader('headlamp_cone', STD_UV_VERT, HEADLAMP_VOLUMETRIC_HAZE_FRAG, {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(opts?.color ?? 0xe4f5ff) },
    uIntensity: { value: opts?.intensity ?? 0 },
  });
}

export function createLampApertureBloomShaderMaterial(opts?: {
  color?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader('headlamp_cone', STD_UV_VERT, LAMP_APERTURE_BLOOM_FRAG, {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(opts?.color ?? 0xf0f9ff) },
    uIntensity: { value: opts?.intensity ?? 0 },
  });
}

/**
 * 构建柔和弧形空气体积光束几何（拱面横截面，非生硬平面梯形卡板）
 */
export function buildFeatheredBeamArchGeometry(
  lengthM: number,
  startW: number,
  endW: number,
  dropY: number,
  archRiseM = 0.09
): THREE.BufferGeometry {
  const segsX = 12;
  const segsZ = 8;
  const cols = segsX + 1;
  const rows = segsZ + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  const indices: number[] = [];

  for (let r = 0; r <= segsZ; r++) {
    const v = r / segsZ;
    const z = v * lengthM;
    const w = startW + (endW - startW) * Math.pow(v, 0.85);
    const baseY = -dropY * Math.pow(v, 0.92);
    for (let c = 0; c <= segsX; c++) {
      const u = c / segsX;
      const lat = u * 2 - 1;
      const x = lat * w * 0.5;
      // 柔和向下贴地的穹顶微弧，斜角与俯视角皆呈现体积柔光层次
      const arch = Math.cos(lat * Math.PI * 0.5) * archRiseM * (0.25 + 0.75 * v);
      const vi = r * cols + c;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = baseY + arch;
      positions[vi * 3 + 2] = z;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
    }
  }

  for (let r = 0; r < segsZ; r++) {
    for (let c = 0; c < segsX; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 构建贴地柔羽化光毯网格（y = 0 局部平面，沿 +Z 向前延展）
 */
export function buildGroundLightCarpetGeometry(widthM: number, lengthM: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(widthM, lengthM, 1, 1);
  geo.rotateX(-Math.PI * 0.5);
  // rotateX(-PI/2) 后本地 vUv.y=0 在 +Z 远端，翻转 Z 轴映射使 vUv.y=0 对齐灯口近端、vUv.y=1 对齐远端
  geo.translate(0, 0, lengthM * 0.5);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, 1 - uv.getY(i));
  }
  uv.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// 2. 特斯拉贯穿式宝石红尾灯由中向两侧流畅扫光 + 尾后地面极柔绯红倒影
// ============================================================================

const TAILLIGHT_RUBY_SWEEP_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uCoreColor;
uniform vec3 uRubyColor;
void main() {
  // vUv.x: 0 左端 -> 0.5 车尾正中 -> 1 右端; distFromCenter: 0 中心 -> 1 两侧翼子板
  float distFromCenter = abs(vUv.x * 2.0 - 1.0);
  float across = abs(vUv.y * 2.0 - 1.0);
  float endFade = smoothstep(1.0, 0.90, distFromCenter);
  float vertCore = exp(-across * across * 16.0);
  float vertHalo = exp(-across * 4.6) * 0.55 * smoothstep(1.0, 0.55, across);

  // 由中向两侧流畅扩散的迎宾扫光波（双层相干波纹，丝滑不闪烁）
  float sweep1 = fract(distFromCenter * 0.95 - uTime * 0.68);
  float wave1 = smoothstep(0.0, 0.14, sweep1) * smoothstep(0.62, 0.16, sweep1);
  float crest1 = pow(max(0.0, 1.0 - abs(sweep1 - 0.16) * 7.5), 2.4);

  // 两侧 C 形尾灯尾翼微微提亮强化辨识度
  float wingAccent = smoothstep(0.55, 0.92, distFromCenter) * 0.34;
  float energy = (0.48 + 0.58 * wave1 + 0.72 * crest1 + wingAccent) * endFade;

  vec3 col = mix(uRubyColor, uCoreColor, clamp(vertCore * (0.42 + 0.52 * crest1), 0.0, 1.0));
  float alpha = clamp((vertCore * 1.15 + vertHalo) * energy * uIntensity, 0.0, 0.96);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col * (1.05 + 0.35 * crest1), alpha);
}`;

const RUBY_FLOOR_WASH_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uRubyColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(vec2(p.x * 0.85, p.y * 1.1));
  if (r > 1.0) discard;
  float centerSweep = 0.88 + 0.12 * sin(uTime * 1.8 - abs(p.x) * 2.6);
  float pool = exp(-r * r * 3.8) * smoothstep(1.0, 0.35, r);
  float alpha = clamp(pool * centerSweep * uIntensity * 0.24, 0.0, 0.36);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uRubyColor, alpha);
}`;

export function createRubyTaillightSweepShaderMaterial(opts?: {
  coreColor?: number;
  rubyColor?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader('taillight_ruby_sweep', STD_UV_VERT, TAILLIGHT_RUBY_SWEEP_FRAG, {
    uTime: { value: 0 },
    uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xffdde3) },
    uRubyColor: { value: new THREE.Color(opts?.rubyColor ?? 0xdc143c) },
    uIntensity: { value: opts?.intensity ?? 0 },
  });
}

export function createRubyFloorWashShaderMaterial(opts?: {
  rubyColor?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader(
    'taillight_ruby_sweep',
    STD_UV_VERT,
    RUBY_FLOOR_WASH_FRAG,
    {
      uTime: { value: 0 },
      uRubyColor: { value: new THREE.Color(opts?.rubyColor ?? 0xc81538) },
      uIntensity: { value: opts?.intensity ?? 0 },
    },
    { polygonOffsetFactor: -3 }
  );
}

/**
 * 构建贴合车尾微弧轮廓的贯穿式尾灯带几何（沿 X 横跨车尾，略向两端后收贴合翼子板）
 */
export function buildCurvedTaillightBarGeometry(
  spanW: number,
  heightM = 0.044,
  curveBackM = 0.055,
  segs = 28
): THREE.BufferGeometry {
  const cols = segs + 1;
  const positions = new Float32Array(cols * 2 * 3);
  const uvs = new Float32Array(cols * 2 * 2);
  const indices: number[] = [];
  const halfH = heightM * 0.5;

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const t = u * 2 - 1; // -1..1
    const x = t * spanW * 0.5;
    const z = t * t * curveBackM; // 两侧略向前弧收紧贴车身后角
    const vi = i * 2;
    positions.set([x, -halfH, z, x, halfH, z], vi * 3);
    uvs.set([u, 0, u, 1], vi * 2);
    if (i < segs) {
      indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// 3. 座舱预热/预冷：全景玻璃天幕与车窗内部克制氛围漫反射光（零车顶外部悬浮水草丝线）
// ============================================================================

const CABIN_INTERIOR_GLOW_FRAG = /* glsl */ `varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
void main() {
  // 柔软内部漫反射：从座舱内部中下段柔和渐升至全景天幕，边缘自然消隐，绝不刺眼过曝
  float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
  float interiorBody = pow(clamp(ndv, 0.0, 1.0), 0.72);
  float softRim = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.8) * 0.36;
  float verticalGrad = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
  float breath = 0.88 + 0.12 * sin(uTime * 1.45 - vUv.y * 1.8);
  vec3 col = mix(uHaloColor, uCoreColor, clamp(interiorBody * 0.55 + (1.0 - vUv.y) * 0.25, 0.0, 1.0));
  float alpha = clamp((interiorBody * 0.44 + softRim) * verticalGrad * breath * uIntensity * 0.58, 0.0, 0.62);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export function createCabinInteriorGlowShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader(
    'cabin_interior_glow',
    NORMAL_FRESNEL_VERT,
    CABIN_INTERIOR_GLOW_FRAG,
    {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xffe0ad) },
      uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0xd97d26) },
      uIntensity: { value: opts?.intensity ?? 0 },
    },
    { polygonOffsetFactor: -2 }
  );
}

/**
 * 构建严格内嵌于 Model 3 溜背全景玻璃天幕与侧窗轮廓内部的柔光内壳几何：
 * - 所有顶点严格约束在座舱高度与车顶轮廓以内（零车顶上方外凸丝线）；
 * - 前风挡倾角 + 全景穹顶 + 溜背后窗 + 收窄侧窗柔和贴合汽车比例。
 */
export function buildCabinInnerShellGeometry(
  cabinW: number,
  cabinH: number,
  cabinD: number
): THREE.BufferGeometry {
  // 通过多截面放样构建流线溜背温室曲面（5 层高度截面 × 20 环向分段），严禁使用 SphereGeometry
  const rings = 5;
  const radSegs = 20;
  const cols = radSegs + 1;
  const positions = new Float32Array((rings + 1) * cols * 3);
  const uvs = new Float32Array((rings + 1) * cols * 2);
  const indices: number[] = [];

  // 截面轮廓：[归一化高度 v, X 宽度倍率, Z 长度倍率, Z 中心偏移倍率]
  const profiles: Array<[number, number, number, number]> = [
    [0.0, 0.47, 0.49, 0.02],   // 车窗下沿腰线（严格收于车身内侧）
    [0.28, 0.44, 0.46, 0.0],   // 侧窗中段
    [0.62, 0.38, 0.40, -0.02], // 侧窗上沿收窄
    [0.88, 0.30, 0.30, -0.04], // 全景天幕肩线
    [0.97, 0.16, 0.18, -0.04], // 天幕穹顶内顶
    [1.0, 0.01, 0.02, -0.04],  // 穹顶中心收口（仍低于车顶玻璃外表面）
  ];

  for (let r = 0; r <= rings; r++) {
    const [v, rxMult, rzMult, zBias] = profiles[r];
    const y = (v - 0.5) * cabinH;
    const rx = cabinW * rxMult;
    const rz = cabinD * rzMult;
    const zShift = cabinD * zBias;
    for (let c = 0; c <= radSegs; c++) {
      const u = c / radSegs;
      const ang = u * Math.PI * 2;
      // 圆角矩形超椭圆轮廓（p=2.6），完美贴合汽车温室侧窗与前后风挡
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.78);
      const sz = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78);
      const vi = r * cols + c;
      positions[vi * 3] = sx * rx;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = sz * rz + zShift;
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < radSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 同步驱动特斯拉 61k 面真实 GLB / 程序化模型的 `CarGlass` 全景天幕与车窗内部柔光漫反射着色：
 * - 预热：温润琥珀暖光从深色天幕玻璃内部柔和透出，保留双层清漆反射质感；
 * - 预冷：清透冰湛蓝冷光从全景天幕与侧窗内侧克制泛出；
 * - 关闭：严格归零为黑曜石深色玻璃。
 */
export function applyCarCanopyPreconditionGlow(
  carModel: THREE.Object3D | undefined | null,
  mode: 'off' | 'heating' | 'cooling',
  strength: number,
  elapsedSec: number
): void {
  if (!carModel) return;
  const glassMat = carModel.userData?.canopyGlassMaterial as THREE.MeshStandardMaterial | undefined;
  if (!glassMat) return;
  if (mode === 'off' || strength <= 0.004) {
    glassMat.emissive.setHex(0x000000);
    glassMat.emissiveIntensity = 0;
    return;
  }
  const breath = 0.88 + 0.12 * Math.sin(elapsedSec * 1.65);
  if (mode === 'heating') {
    glassMat.emissive.setHex(0xc96e20);
    glassMat.emissiveIntensity = 0.36 * strength * breath;
  } else {
    glassMat.emissive.setHex(0x2688d4);
    glassMat.emissiveIntensity = 0.36 * strength * breath;
  }
}

// ============================================================================
// 4. 迎宾底光：车门两侧极克制贴地柔光光池（告别过曝荧光绿青方框）
// ============================================================================

const WELCOME_PUDDLE_FRAG = /* glsl */ `varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uCoreColor;
uniform vec3 uEdgeColor;
void main() {
  // 贴近车门下沿的柔椭圆形迎宾照地光池（无生硬矩形边框）
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(vec2(p.x * 1.12, p.y * 0.92));
  if (r > 1.0) discard;
  float softCore = exp(-r * r * 4.2);
  float softFalloff = exp(-r * r * 1.85) * smoothstep(1.0, 0.25, r);
  float breath = 0.94 + 0.06 * sin(uTime * 1.8);
  vec3 col = mix(uEdgeColor, uCoreColor, clamp(softCore * 0.85, 0.0, 1.0));
  float alpha = clamp((softCore * 0.42 + softFalloff * 0.34) * breath * uIntensity * 0.42, 0.0, 0.48);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export function createWelcomePuddleShaderMaterial(opts?: {
  coreColor?: number;
  edgeColor?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader(
    'welcome_puddle',
    STD_UV_VERT,
    WELCOME_PUDDLE_FRAG,
    {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xf3f7fb) },
      uEdgeColor: { value: new THREE.Color(opts?.edgeColor ?? 0xaec6dc) },
      uIntensity: { value: opts?.intensity ?? 0 },
    },
    { polygonOffsetFactor: -3 }
  );
}

// ============================================================================
// 5. 11kW 充电桩实体哑光黑悬链线柔性充电缆 + 枪头/插头 + 沿缆翡翠青→纯白脉冲光波
// ============================================================================

const EV_CABLE_PULSE_SHEATH_FRAG = /* glsl */ `varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
uniform float uTime;
uniform float uIntensity;
uniform float uSpeed;
uniform float uPhase;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
void main() {
  // vUv.x = 0 桩端 -> 1 车端充口; 脉冲光波贴附在哑光黑实体缆身表面丝滑流淌，间隔段透明以完整展现黑色实缆质感
  float endFade = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
  float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
  // 柔滑的柱面光带包裹感（中心清晰 + 边缘微亮轮廓）
  float surfaceWrap = 0.58 + 0.42 * pow(1.0 - clamp(ndv, 0.0, 1.0), 1.45);

  // 主脉冲光波（克制 2 段宽间距翡翠青 -> 纯白流光波峰，柔和尾迹）
  float p1 = fract(vUv.x * 1.45 - uTime * uSpeed + uPhase);
  float tail1 = smoothstep(0.0, 0.06, p1) * smoothstep(0.46, 0.07, p1);
  float crest1 = pow(max(0.0, 1.0 - abs(p1 - 0.07) * 11.5), 2.8);

  // 次级轻盈辅助波（错相柔光跟进，增强丝滑电流感）
  float p2 = fract(vUv.x * 1.45 - uTime * uSpeed + uPhase + 0.52);
  float tail2 = smoothstep(0.0, 0.07, p2) * smoothstep(0.34, 0.08, p2) * 0.48;
  float crest2 = pow(max(0.0, 1.0 - abs(p2 - 0.08) * 13.0), 2.6) * 0.55;

  // 极淡底流（保证黑缆主体沉稳可见，脉冲波峰清晰流淌，绝不变成荧光绿棒）
  float baseSheen = 0.06;
  float wave = baseSheen + tail1 * 0.82 + crest1 * 1.38 + tail2 + crest2;
  float whiteMix = clamp(crest1 * 0.94 + crest2 * 0.72, 0.0, 1.0);
  vec3 col = mix(uHaloColor, uCoreColor, whiteMix) * (1.05 + 0.65 * whiteMix);
  float alpha = clamp(wave * surfaceWrap * endFade * uIntensity * 0.84, 0.0, 0.96);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export function createEvCablePulseSheathShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  speed?: number;
  phase?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeAdditiveShader(
    'ev_energy_flow',
    NORMAL_FRESNEL_VERT,
    EV_CABLE_PULSE_SHEATH_FRAG,
    {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xf4fffc) },
      uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0x18d69c) },
      uIntensity: { value: opts?.intensity ?? 1.0 },
      uSpeed: { value: opts?.speed ?? 0.58 },
      uPhase: { value: opts?.phase ?? 0 },
    },
    { side: THREE.FrontSide }
  );
}

/**
 * 构建壁挂充电桩与车尾充电口之间的真实重力悬链线（Catenary）柔性路径：
 * - 从壁挂桩底部/下沿顺滑垂出，中段在重力作用下自然下垂（贴近地面而不穿地 `y >= minFloorY`）；
 * - 末端柔顺抬升并以自然入角插入特斯拉后翼子板充电口。
 */
export function buildCatenaryCableCurve(
  startWorld: THREE.Vector3,
  endWorld: THREE.Vector3,
  opts?: { minFloorY?: number; sagFactor?: number; segments?: number }
): THREE.CatmullRomCurve3 {
  const minFloorY = opts?.minFloorY ?? 0.048;
  const dist = startWorld.distanceTo(endWorld);
  const sag = Math.max(0.24, Math.min(0.68, dist * (opts?.sagFactor ?? 0.34)));
  const sampleCount = opts?.segments ?? 10;

  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount;
    const p = startWorld.clone().lerp(endWorld, t);
    // 双曲余弦近似重力悬链线（cosh 形态，比二次抛物线更接近重型 Type-2/NACS 实缆垂坠曲线）
    const s = t * 2 - 1; // -1..1
    const catenaryDrop = (Math.cosh(1.65) - Math.cosh(s * 1.65)) / (Math.cosh(1.65) - 1);
    // 起止两端稍作垂直垂出/平滑入枪缓冲
    const endEase = Math.sin(t * Math.PI);
    p.y = Math.max(minFloorY, p.y - sag * (0.72 * catenaryDrop + 0.28 * endEase));
    pts.push(p);
  }
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
}

/**
 * 展台模式（/asset-lab）单桩陈列时的精致悬垂枪线 J 形悬链曲线：
 * 从桩体底部出线口自然垂挂成优雅弧线，回弯至右侧挂枪座枪头处。
 */
export function buildShowcaseHangingCableCurve(bounds: {
  w: number;
  h: number;
  d: number;
  minY: number;
  centerY: number;
  maxZ: number;
}): { curve: THREE.CatmullRomCurve3; nozzlePos: THREE.Vector3; exitPos: THREE.Vector3 } {
  const exitPos = new THREE.Vector3(0, bounds.minY + 0.015, bounds.maxZ * 0.56);
  const nozzlePos = new THREE.Vector3(bounds.w * 0.5 + 0.022, bounds.centerY - bounds.h * 0.14, bounds.maxZ * 0.68 + 0.018);
  const lowY = bounds.minY - Math.max(0.13, bounds.h * 0.32);

  const curve = new THREE.CatmullRomCurve3(
    [
      exitPos.clone(),
      new THREE.Vector3(bounds.w * 0.08, bounds.minY - bounds.h * 0.18, bounds.maxZ * 0.72),
      new THREE.Vector3(bounds.w * 0.36, lowY, bounds.maxZ * 0.92),
      new THREE.Vector3(bounds.w * 0.64, lowY + 0.04, bounds.maxZ * 0.88),
      new THREE.Vector3(bounds.w * 0.6, bounds.centerY - bounds.h * 0.3, bounds.maxZ * 0.78),
      nozzlePos.clone(),
    ],
    false,
    'centripetal',
    0.5
  );
  return { curve, nozzlePos, exitPos };
}

/**
 * 构建精致一体化充电枪头/插头几何（+Y 为插入方向，原点位于枪头插接端）：
 * 哑光黑手柄主体 + 尾端柔性护套 + 精密金属卡环（合并单几何，零 Torus/Sphere）
 */
export function buildChargingPlugGeometry(scale = 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const s = Math.max(0.5, scale);

  // 插入车口的精密插头前段
  const tip = new THREE.CylinderGeometry(0.017 * s, 0.019 * s, 0.044 * s, 14);
  tip.translate(0, -0.022 * s, 0);
  parts.push(tip);

  // 哑光金属收口装饰环
  const collar = new THREE.CylinderGeometry(0.023 * s, 0.022 * s, 0.014 * s, 14);
  collar.translate(0, -0.048 * s, 0);
  parts.push(collar);

  // 人体工学充电枪握柄躯干
  const body = new THREE.CylinderGeometry(0.021 * s, 0.018 * s, 0.072 * s, 14);
  body.translate(0, -0.09 * s, 0);
  parts.push(body);

  // 尾部柔性橡胶防折弯护套（与实体黑缆自然过渡）
  const boot = new THREE.CylinderGeometry(0.0165 * s, 0.0125 * s, 0.042 * s, 12);
  boot.translate(0, -0.145 * s, 0);
  parts.push(boot);

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) return new THREE.CylinderGeometry(0.018 * s, 0.014 * s, 0.14 * s, 12);
  merged.computeBoundingSphere();
  return merged;
}

export interface PhysicalEvCableAssembly {
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  shaderMats: THREE.ShaderMaterial[];
  pulseMat: THREE.ShaderMaterial;
  portRingMat: THREE.ShaderMaterial | null;
  wallRingMat: THREE.ShaderMaterial | null;
  cableMesh: THREE.Mesh;
  pulseMesh: THREE.Mesh;
  plugMesh: THREE.Mesh;
}

/**
 * 在给定悬链曲线上构建完整的「实体哑光黑柔性充电缆 + 精致枪头/护套 + 沿缆翡翠青→纯白脉冲光波 + 微光环」装配体
 */
export function buildPhysicalEvCableAssembly(opts: {
  parent: THREE.Object3D;
  curve: THREE.CatmullRomCurve3;
  cableRadiusM?: number;
  tubularSegments?: number;
  pulseSpeed?: number;
  initialPulseIntensity?: number;
  plugScale?: number;
  includePortRing?: boolean;
  includeWallRing?: boolean;
  ringSizeM?: number;
  cableMeshName?: string;
  pulseMeshName?: string;
  plugMeshName?: string;
  portRingName?: string;
  wallRingName?: string;
  renderOrderBase?: number;
  disableRaycast?: boolean;
}): PhysicalEvCableAssembly {
  const {
    parent,
    curve,
    cableRadiusM = 0.0115,
    tubularSegments = 56,
    pulseSpeed = 0.56,
    initialPulseIntensity = 0,
    plugScale = 1,
    includePortRing = true,
    includeWallRing = false,
    ringSizeM = 0.15,
    cableMeshName = 'ev_solid_catenary_cable',
    pulseMeshName = 'ev_cable_pulse_sheath',
    plugMeshName = 'ev_charging_gun_plug',
    portRingName = 'ev_charge_port_micro_ring',
    wallRingName = 'ev_wallbox_gland_ring',
    renderOrderBase = 7,
    disableRaycast = false,
  } = opts;

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const shaderMats: THREE.ShaderMaterial[] = [];
  const noRaycast = () => {};

  const attach = (mesh: THREE.Mesh, ro: number, name: string) => {
    mesh.name = name;
    mesh.renderOrder = ro;
    if (disableRaycast) mesh.raycast = noRaycast;
    parent.add(mesh);
    return mesh;
  };

  // 1. 哑光黑实体柔性悬链线电缆（TubeGeometry）
  const cableGeo = new THREE.TubeGeometry(curve, tubularSegments, cableRadiusM, 14, false);
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x15171b,
    roughness: 0.74,
    metalness: 0.08,
  });
  geos.push(cableGeo);
  mats.push(cableMat);
  const cableMesh = attach(new THREE.Mesh(cableGeo, cableMat), renderOrderBase, cableMeshName);
  cableMesh.castShadow = false;
  cableMesh.receiveShadow = true;

  // 2. 贴合实体缆身表面的翡翠青→纯白脉冲光波外鞘（同轴 TubeGeometry，略宽 2.2mm）
  const pulseGeo = new THREE.TubeGeometry(curve, tubularSegments, cableRadiusM + 0.0022, 14, false);
  const pulseMat = createEvCablePulseSheathShaderMaterial({
    coreColor: 0xf4fffc,
    haloColor: 0x18d69c,
    speed: pulseSpeed,
    intensity: initialPulseIntensity,
  });
  geos.push(pulseGeo);
  mats.push(pulseMat);
  shaderMats.push(pulseMat);
  const pulseMesh = attach(new THREE.Mesh(pulseGeo, pulseMat), renderOrderBase + 1, pulseMeshName);

  // 3. 车口端精致枪头/插头 + 桩端橡胶护套
  const plugGeo = buildChargingPlugGeometry(plugScale);
  const plugMat = new THREE.MeshStandardMaterial({
    color: 0x20242c,
    roughness: 0.36,
    metalness: 0.42,
  });
  geos.push(plugGeo);
  mats.push(plugMat);

  const endPt = curve.getPoint(1);
  const endTan = curve.getTangent(1).normalize();
  const upVec = new THREE.Vector3(0, 1, 0);
  const plugMesh = attach(new THREE.Mesh(plugGeo, plugMat), renderOrderBase, plugMeshName);
  plugMesh.position.copy(endPt);
  if (endTan.lengthSq() > 1e-6) {
    plugMesh.quaternion.setFromUnitVectors(upVec, endTan);
  }

  // 桩端防折弯出线护套（小尺寸圆柱，与黑缆同材零新增材质）
  const startPt = curve.getPoint(0);
  const startTan = curve.getTangent(0).normalize();
  const glandGeo = new THREE.CylinderGeometry(cableRadiusM * 1.45, cableRadiusM * 1.18, 0.044 * plugScale, 12);
  geos.push(glandGeo);
  const glandMesh = attach(new THREE.Mesh(glandGeo, plugMat), renderOrderBase, 'ev_wallbox_strain_gland');
  glandMesh.position.copy(startPt);
  if (startTan.lengthSq() > 1e-6) {
    glandMesh.quaternion.setFromUnitVectors(upVec, startTan);
  }

  // 4. 车口极简微光呼吸环（小巧克制，与壁挂桩竖向 LED 灯条同步温柔呼吸）
  const makeMicroRing = (
    size: number,
    pos: THREE.Vector3,
    lookAtPt: THREE.Vector3,
    name: string
  ): THREE.ShaderMaterial => {
    const g = new THREE.PlaneGeometry(size, size);
    const m = createHoloHudRingShaderMaterial({
      coreColor: OPTICAL_PALETTES.eco.core,
      haloColor: 0x18d69c,
      opacity: 0,
      radius1: 0.72,
      thickness1: 0.016,
      radius2: 0,
      tickCount: 0,
      sweepArc: 0,
      sweepFill: 0,
      expandMode: 0,
      intensity: 1.24,
    });
    geos.push(g);
    mats.push(m);
    shaderMats.push(m);
    const mesh = attach(new THREE.Mesh(g, m), renderOrderBase + 2, name);
    mesh.position.copy(pos);
    mesh.lookAt(lookAtPt.x, pos.y, lookAtPt.z);
    return m;
  };

  const portRingMat = includePortRing
    ? makeMicroRing(ringSizeM, endPt, startPt, portRingName)
    : null;
  const wallRingMat = includeWallRing
    ? makeMicroRing(ringSizeM * 0.85, startPt, endPt, wallRingName)
    : null;

  return {
    geos,
    mats,
    shaderMats,
    pulseMat,
    portRingMat,
    wallRingMat,
    cableMesh,
    pulseMesh,
    plugMesh,
  };
}

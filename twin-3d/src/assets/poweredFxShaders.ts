import * as THREE from 'three';

/**
 * 精密光学科技感 GLSL 着色体系（Issue #415）
 * 对标 Apple Vision Pro / Dyson 风洞实验室 / 全息建筑 CAD 光学美学：
 * - 极细（毫米级丝状流线、极细双层激光环、星尘级微粒，零粗圆环/零大圆球）
 * - 明显（纯白/冰白高光核芯 + 紧致光学羽化晕 + 高速定向相干脉冲，远看一眼可辨，近看手术刀般锐利）
 * - 全部纯数学 GLSL 生成（零 CanvasTexture 依赖，Node/Vitest 无 WebGL 上下文安全创建，随 rig.dispose 完整释放）
 */

export type PoweredFxShaderKind =
  | 'laser_stream'
  | 'holo_hud_ring'
  | 'micro_stardust'
  | 'soft_volumetric_cone'
  | 'holo_screen_scan';

export interface OpticalPalette {
  core: number;
  halo: number;
}

/** 精密科技色阶（高光冰白/玉白/暖白细核 + 紧致激光外晕） */
export const OPTICAL_PALETTES = {
  /** 冷风 / 洗烘 / 网络 / 制冷 / 淋浴 */
  cool: { core: 0xe8f8ff, halo: 0x38d9ff },
  /** 空气净化 / 生态 / 门锁 / 安防传感 */
  eco: { core: 0xe6fff5, halo: 0x22e5a8 },
  /** 制热 / 油烟机 / 窗帘 / 开关 / 灯具 / 夜灯 */
  warm: { core: 0xfff7e6, halo: 0xf5c77e },
  /** 电视影音 / 中控屏 / 语音音箱 */
  media: { core: 0xedf2ff, halo: 0x60a5fa },
  /** 警戒 / 烟感 */
  alert: { core: 0xfff1f2, halo: 0xfb7185 },
} as const satisfies Record<string, OpticalPalette>;

/** 将任意主题色映射为「高光白热细核 + 紧致科技激光晕」双色对 */
export function deriveOpticalColors(accentHex: number): { core: THREE.Color; halo: THREE.Color } {
  const halo = new THREE.Color(accentHex);
  const core = halo.clone().lerp(new THREE.Color(0xffffff), 0.78);
  return { core, halo };
}

// ============================================================================
// 1. 精密几何构建器（正交十字超窄流丝带 & 8 角全息取景细角标）
// ============================================================================

/**
 * 沿自定义 CatmullRomCurve3 生成无扭曲正交十字双窄带（`+` 截面）。
 * 确保俯视全景、斜 45° 等轴测与近景平视任意角度都保持极细且不断裂。
 * UV 约定：u = 沿流线方向 [0..1]，v = 跨流丝宽度 [0..1]（中心 0.5）。
 */
export function buildCrossedRibbonGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  width: number,
  segments = 44
): THREE.BufferGeometry {
  const segs = Math.max(8, Math.floor(segments));
  const halfW = Math.max(0.0015, width * 0.5);
  const pts = curve.getPoints(segs);

  // Rotation Minimizing Frame（平行输运标架），彻底规避 Frenet 拐点翻转扭结
  const tangents: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const tan = curve.getTangent(t).normalize();
    if (tan.lengthSq() < 1e-8) tan.set(0, 1, 0);
    tangents.push(tan);
  }

  const normals: THREE.Vector3[] = [];
  const binormals: THREE.Vector3[] = [];
  const initRef = Math.abs(tangents[0].y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const n0 = new THREE.Vector3().crossVectors(tangents[0], initRef).normalize();
  const b0 = new THREE.Vector3().crossVectors(tangents[0], n0).normalize();
  normals.push(n0);
  binormals.push(b0);

  const axis = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  for (let i = 1; i <= segs; i++) {
    const prevT = tangents[i - 1];
    const curT = tangents[i];
    const nextN = normals[i - 1].clone();
    axis.crossVectors(prevT, curT);
    const sinA = axis.length();
    if (sinA > 1e-6) {
      axis.normalize();
      const cosA = THREE.MathUtils.clamp(prevT.dot(curT), -1, 1);
      quat.setFromAxisAngle(axis, Math.atan2(sinA, cosA));
      nextN.applyQuaternion(quat).normalize();
    }
    // Gram-Schmidt 正交化保持绝对正交
    nextN.addScaledVector(curT, -nextN.dot(curT)).normalize();
    const nextB = new THREE.Vector3().crossVectors(curT, nextN).normalize();
    normals.push(nextN);
    binormals.push(nextB);
  }

  // 两片正交窄带：片 A 沿 normal 展开，片 B 沿 binormal 展开
  const vertsPerStrip = (segs + 1) * 2;
  const positions = new Float32Array(vertsPerStrip * 2 * 3);
  const uvs = new Float32Array(vertsPerStrip * 2 * 2);
  const indices: number[] = [];

  for (let strip = 0; strip < 2; strip++) {
    const vOffset = strip * vertsPerStrip;
    for (let i = 0; i <= segs; i++) {
      const p = pts[i];
      const sideDir = strip === 0 ? normals[i] : binormals[i];
      const u = i / segs;

      const idx0 = vOffset + i * 2;
      const idx1 = idx0 + 1;

      positions[idx0 * 3] = p.x - sideDir.x * halfW;
      positions[idx0 * 3 + 1] = p.y - sideDir.y * halfW;
      positions[idx0 * 3 + 2] = p.z - sideDir.z * halfW;

      positions[idx1 * 3] = p.x + sideDir.x * halfW;
      positions[idx1 * 3 + 1] = p.y + sideDir.y * halfW;
      positions[idx1 * 3 + 2] = p.z + sideDir.z * halfW;

      uvs[idx0 * 2] = u;
      uvs[idx0 * 2 + 1] = 0;
      uvs[idx1 * 2] = u;
      uvs[idx1 * 2 + 1] = 1;

      if (i < segs) {
        const a = idx0;
        const b = idx1;
        const c = idx0 + 2;
        const d = idx1 + 2;
        indices.push(a, b, c, b, d, c);
      }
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
 * 构建精密 8 角全息取景细角标（Holographic Corner Brackets，24 段 L 形激光角标），
 * 取代笨重的整盒 12 边线框，呈现 Apple Vision Pro / 建筑 CAD 空间锁焦质感。
 */
export function buildHoloCornerBracketsGeometry(
  width: number,
  height: number,
  depth: number,
  cornerFraction = 0.24
): THREE.BufferGeometry {
  const hx = Math.max(0.02, width * 0.5);
  const hy = Math.max(0.02, height * 0.5);
  const hz = Math.max(0.02, depth * 0.5);
  const lx = Math.min(hx * 0.65, Math.max(0.024, width * cornerFraction));
  const ly = Math.min(hy * 0.65, Math.max(0.024, height * cornerFraction));
  const lz = Math.min(hz * 0.65, Math.max(0.024, depth * cornerFraction));

  // 8 corners × 3 segments × 2 vertices × 3 floats = 144 floats
  const verts: number[] = [];
  const signs = [-1, 1];
  for (const sx of signs) {
    for (const sy of signs) {
      for (const sz of signs) {
        const cx = sx * hx;
        const cy = sy * hy;
        const cz = sz * hz;
        // X tick inward
        verts.push(cx, cy, cz, cx - sx * lx, cy, cz);
        // Y tick inward
        verts.push(cx, cy, cz, cx, cy - sy * ly, cz);
        // Z tick inward
        verts.push(cx, cy, cz, cx, cy, cz - sz * lz);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// 2. Shader 1：精密空气动力学微流丝（Laser Stream ShaderMaterial）
// ============================================================================

export interface LaserStreamShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  speed?: number;
  pulseFreq?: number;
  phase?: number;
  corePower?: number;
  haloFalloff?: number;
  baseVisibility?: number;
  intensity?: number;
}

const LASER_STREAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LASER_STREAM_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uSpeed;
uniform float uPulseFreq;
uniform float uPhase;
uniform float uCorePower;
uniform float uHaloFalloff;
uniform float uBaseVisibility;
uniform float uIntensity;

void main() {
  float across = abs(vUv.y * 2.0 - 1.0);
  // 边缘零硬切保障
  float edgeMask = smoothstep(1.0, 0.72, across);
  // 极亮白热细核 + 紧致科技光学外晕
  float core = pow(max(0.0, 1.0 - across), uCorePower) * edgeMask;
  float halo = exp(-across * uHaloFalloff) * 0.48 * edgeMask;

  // 首尾自然羽化（零硬切边）
  float alongFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.82, vUv.x);

  // 高速定向相干流光脉冲波（锋利脉冲头 + 丝滑拖尾）
  float travel = fract(vUv.x * uPulseFreq - uTime * uSpeed + uPhase);
  float comet = smoothstep(0.0, 0.11, travel) * smoothstep(0.84, 0.14, travel);
  float spear = pow(max(0.0, 1.0 - abs(travel - 0.13) * 7.2), 2.8);
  float pulse = uBaseVisibility + 0.72 * comet + 0.65 * spear;

  // 细微相干干涉微闪
  float shimmer = 0.93 + 0.07 * sin(uTime * 4.8 + vUv.x * 16.0 + uPhase * 6.2831853);

  float coreMix = clamp(core * 1.45 + spear * core * 0.5, 0.0, 1.0);
  vec3 col = mix(uHaloColor, uCoreColor, coreMix) * (uIntensity * (1.0 + 0.55 * core + 0.42 * spear));
  float alpha = clamp((core * 0.98 + halo * 0.9) * alongFade * pulse * shimmer * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createLaserStreamShaderMaterial(
  options: LaserStreamShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? OPTICAL_PALETTES.cool.core) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? OPTICAL_PALETTES.cool.halo) },
      uOpacity: { value: options.opacity ?? 0.96 },
      uSpeed: { value: options.speed ?? 1.25 },
      uPulseFreq: { value: options.pulseFreq ?? 2.2 },
      uPhase: { value: options.phase ?? 0 },
      uCorePower: { value: options.corePower ?? 6.5 },
      uHaloFalloff: { value: options.haloFalloff ?? 5.2 },
      uBaseVisibility: { value: options.baseVisibility ?? 0.34 },
      uIntensity: { value: options.intensity ?? 1.42 },
    },
    vertexShader: LASER_STREAM_VERT,
    fragmentShader: LASER_STREAM_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'laser_stream' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 3. Shader 2：全息精密雷达 / HUD 细环（Holo HUD Ring ShaderMaterial）
// ============================================================================

export interface HoloHudRingShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  /** 外环归一化半径 (0..0.92) */
  radius1?: number;
  /** 外环高斯核宽（极细推荐 0.012~0.022） */
  thickness1?: number;
  /** 内环归一化半径（<= 0 关闭双环） */
  radius2?: number;
  /** 内环高斯核宽 */
  thickness2?: number;
  /** 外环精密微刻度段数（0 为连续激光环，如 36 为洗衣机 HUD 刻度） */
  tickCount?: number;
  /** 微刻度占空比 (0..1) */
  tickDuty?: number;
  /** 外环旋转角速度 (rad/s，负值逆时针) */
  rotSpeed1?: number;
  /** 内环 / 相干扫描光弧角速度 (rad/s) */
  rotSpeed2?: number;
  /** 相干高亮扫描光弧弧度长度（0 关闭，推荐 1.3~2.4） */
  sweepArc?: number;
  /** 极轻扫描扇区微光强度 (0..0.28) */
  sweepFill?: number;
  /** 中心精密激光微点半径（0 关闭，推荐 0.032~0.055） */
  centerDot?: number;
  /** 模式：0 = HUD/雷达双细环；1 = 持续外扩双雷达波环；2 = 点击单发激光冲击波 */
  expandMode?: 0 | 1 | 2;
  /** 持续外扩模式波速（Hz） */
  expandSpeed?: number;
  /** 整体亮度增益 */
  intensity?: number;
}

const HOLO_HUD_RING_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HOLO_HUD_RING_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uRadius1;
uniform float uThickness1;
uniform float uRadius2;
uniform float uThickness2;
uniform float uTickCount;
uniform float uTickDuty;
uniform float uRotSpeed1;
uniform float uRotSpeed2;
uniform float uSweepArc;
uniform float uSweepFill;
uniform float uCenterDot;
uniform float uExpandMode;
uniform float uExpandSpeed;
uniform float uProgress;
uniform float uIntensity;

const float PI = 3.14159265359;
const float TWO_PI = 6.28318530718;

float ringProfile(float r, float targetR, float sigma) {
  float d = abs(r - targetR);
  float core = exp(-(d * d) / max(1e-5, 2.0 * sigma * sigma));
  float halo = exp(-d / max(1e-4, sigma * 2.55)) * 0.36;
  return core + halo;
}

float ringCoreOnly(float r, float targetR, float sigma) {
  float d = abs(r - targetR);
  return exp(-(d * d) / max(1e-5, 2.0 * sigma * sigma));
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float outerClip = smoothstep(1.0, 0.91, r);
  float ang = atan(p.y, p.x);

  float totalSignal = 0.0;
  float totalCore = 0.0;

  if (uExpandMode < 0.5) {
    // ---- 模式 0：精密双层全息 HUD 环 + 切段微刻度 + 旋转相干扫描光弧 ----
    float p1 = ringProfile(r, uRadius1, uThickness1);
    float c1 = ringCoreOnly(r, uRadius1, uThickness1);

    float mod1 = 1.0;
    if (uTickCount > 0.5) {
      float a1 = ang + uTime * uRotSpeed1;
      float phase = fract((a1 + PI) / TWO_PI * uTickCount);
      float tick = smoothstep(0.0, 0.06, phase) * smoothstep(uTickDuty + 0.06, uTickDuty, phase);
      // 保留发丝底环 + 锋利切段精密刻度（如瑞士精密仪器/Vision Pro 刻度环）
      mod1 = 0.22 + 0.92 * tick;
    } else if (uSweepArc > 0.05 && uRadius2 <= 0.01) {
      // 单环扫描高光脉冲
      float aScan = mod(ang - uTime * uRotSpeed2 + TWO_PI * 8.0, TWO_PI);
      float arcTail = smoothstep(uSweepArc, 0.0, aScan);
      float leadSpot = exp(-aScan * aScan * 18.0);
      mod1 = 0.45 + 0.65 * arcTail + 0.65 * leadSpot;
    }

    totalSignal += p1 * mod1;
    totalCore += c1 * mod1;

    if (uRadius2 > 0.01) {
      float p2 = ringProfile(r, uRadius2, uThickness2);
      float c2 = ringCoreOnly(r, uRadius2, uThickness2);
      float mod2 = 1.0;
      if (uSweepArc > 0.05) {
        float a2 = mod(ang - uTime * uRotSpeed2 + TWO_PI * 8.0, TWO_PI);
        float arcTail = smoothstep(uSweepArc, 0.0, a2);
        float leadSpot = exp(-a2 * a2 * 22.0);
        // 内圈高速相干扫描水波光弧 + 连续微弱基准线
        mod2 = 0.22 + 0.92 * pow(arcTail, 1.35) + 0.85 * leadSpot;

        // 极轻的径向扫描扇面光幕（仅在内环内侧薄弱扫过，强化雷达/HUD 科技感）
        if (uSweepFill > 0.001 && r < uRadius2) {
          float radialFade = smoothstep(uRadius2 * 0.2, uRadius2, r) * smoothstep(uRadius2 + 0.01, uRadius2 - 0.02, r);
          totalSignal += arcTail * radialFade * uSweepFill;
        }
      }
      totalSignal += p2 * mod2;
      totalCore += c2 * mod2;
    }

    // 4 个正交发丝定位小刻度（在悬停/仪表 HUD 时极显精密）
    if (uTickCount > 0.5 && uTickCount <= 8.5) {
      float card = abs(sin(ang * 2.0));
      float crossHair = exp(-card * 38.0) * smoothstep(uRadius1 - 0.12, uRadius1 - 0.06, r) * smoothstep(uRadius1 + 0.09, uRadius1 + 0.03, r);
      totalSignal += crossHair * 0.72;
      totalCore += crossHair * 0.65;
    }
  } else if (uExpandMode < 1.5) {
    // ---- 模式 1：持续外扩精密雷达双细环 + 旋转相干扫描光弧 ----
    float baseGuide = ringProfile(r, uRadius1, uThickness1 * 0.85) * 0.36;
    float aScan = mod(ang - uTime * uRotSpeed2 + TWO_PI * 8.0, TWO_PI);
    float scanBoost = 0.35 + 0.75 * smoothstep(max(0.6, uSweepArc), 0.0, aScan);
    totalSignal += baseGuide * scanBoost;
    totalCore += ringCoreOnly(r, uRadius1, uThickness1 * 0.85) * 0.34 * scanBoost;

    for (int i = 0; i < 2; i++) {
      float cyc = fract(uTime * uExpandSpeed + float(i) * 0.5);
      float waveR = mix(0.14, 0.92, 1.0 - pow(1.0 - cyc, 1.8));
      float waveFade = smoothstep(0.0, 0.12, cyc) * pow(1.0 - cyc, 1.35);
      float wSig = ringProfile(r, waveR, uThickness1 * (0.85 + 0.35 * cyc));
      float wCore = ringCoreOnly(r, waveR, uThickness1 * 0.9);
      // 叠加方向性雷达扫描调制，告别单调死圈
      float dirMod = 0.65 + 0.45 * smoothstep(max(1.2, uSweepArc), 0.0, aScan);
      totalSignal += wSig * waveFade * dirMod * 1.15;
      totalCore += wCore * waveFade * dirMod * 1.1;
    }
  } else {
    // ---- 模式 2：高速外扩点击激光冲击波细环（uProgress 0 -> 1）----
    float t = clamp(uProgress, 0.0, 1.0);
    float eased1 = 1.0 - pow(1.0 - t, 3.0);
    float rWave1 = mix(0.20, 0.93, eased1);
    float fade1 = smoothstep(0.0, 0.06, t) * pow(1.0 - t, 1.45);
    totalSignal += ringProfile(r, rWave1, uThickness1) * fade1 * 1.35;
    totalCore += ringCoreOnly(r, rWave1, uThickness1) * fade1 * 1.35;

    // 第二道紧随的精密微刻度谐波环
    float t2 = clamp((t - 0.10) / 0.90, 0.0, 1.0);
    if (t2 > 0.0) {
      float eased2 = 1.0 - pow(1.0 - t2, 2.6);
      float rWave2 = mix(0.16, 0.84, eased2);
      float fade2 = smoothstep(0.0, 0.08, t2) * pow(1.0 - t2, 1.65);
      float seg = 0.45 + 0.55 * step(0.32, fract((ang + PI) / TWO_PI * 24.0));
      totalSignal += ringProfile(r, rWave2, uThickness2) * fade2 * seg * 0.95;
      totalCore += ringCoreOnly(r, rWave2, uThickness2) * fade2 * seg * 0.95;
    }
  }

  // 可选精密中心光学核点（替代粗球体）
  if (uCenterDot > 0.002) {
    float dc = r / uCenterDot;
    float dotCore = exp(-dc * dc * 3.2);
    float dotHalo = exp(-dc * 1.35) * 0.48;
    float beat = 0.82 + 0.18 * sin(uTime * 3.2);
    totalSignal += (dotCore + dotHalo) * beat;
    totalCore += dotCore * beat;
  }

  float coreMix = clamp(totalCore * 1.25, 0.0, 1.0);
  vec3 col = mix(uHaloColor, uCoreColor, coreMix) * (uIntensity * (1.0 + 0.5 * clamp(totalCore, 0.0, 1.0)));
  float alpha = clamp(totalSignal * outerClip * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createHoloHudRingShaderMaterial(
  options: HoloHudRingShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? OPTICAL_PALETTES.cool.core) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? OPTICAL_PALETTES.cool.halo) },
      uOpacity: { value: options.opacity ?? 0.95 },
      uRadius1: { value: options.radius1 ?? 0.82 },
      uThickness1: { value: options.thickness1 ?? 0.015 },
      uRadius2: { value: options.radius2 ?? 0.62 },
      uThickness2: { value: options.thickness2 ?? 0.012 },
      uTickCount: { value: options.tickCount ?? 0 },
      uTickDuty: { value: options.tickDuty ?? 0.44 },
      uRotSpeed1: { value: options.rotSpeed1 ?? -0.45 },
      uRotSpeed2: { value: options.rotSpeed2 ?? 2.4 },
      uSweepArc: { value: options.sweepArc ?? 1.75 },
      uSweepFill: { value: options.sweepFill ?? 0.14 },
      uCenterDot: { value: options.centerDot ?? 0 },
      uExpandMode: { value: options.expandMode ?? 0 },
      uExpandSpeed: { value: options.expandSpeed ?? 0.48 },
      uProgress: { value: 0 },
      uIntensity: { value: options.intensity ?? 1.4 },
    },
    vertexShader: HOLO_HUD_RING_VERT,
    fragmentShader: HOLO_HUD_RING_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'holo_hud_ring' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 4. Shader 3：精密星尘微光粒子（Micro Stardust Points ShaderMaterial）
// ============================================================================

export type StardustFlowMode = 0 | 1 | 2 | 3 | 4 | 5;

export interface MicroStardustShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  sizeScale?: number;
  speed?: number;
  /**
   * 0 = 原地微闪；
   * 1 = 净化器上升螺旋星尘；
   * 2 = 空调弧垂前吹高速星尘；
   * 3 = 冰箱冷气缓沉星尘；
   * 4 = 油烟机收束上升星尘；
   * 5 = 花洒垂直水幕微光滴
   */
  flowMode?: StardustFlowMode;
  intensity?: number;
}

const MICRO_STARDUST_VERT = /* glsl */ `
attribute float aPhase;
attribute float aSize;
attribute vec3 aParam;

uniform float uTime;
uniform float uSpeed;
uniform float uSizeScale;
uniform float uFlowMode;

varying float vAlpha;

void main() {
  vec3 pos = position;
  float alpha = 1.0;

  if (uFlowMode < 0.5) {
    // Mode 0: 精密微光呼吸闪烁
    alpha = 0.55 + 0.45 * sin(uTime * (2.6 * uSpeed) + aPhase * 6.2831853);
  } else if (uFlowMode < 1.5) {
    // Mode 1: 净化器上升螺旋玉白星尘 (position = center base, aParam = [radius, riseH, angle0])
    float cyc = fract(uTime * uSpeed + aPhase);
    float ang = aParam.z + cyc * 4.4;
    float rad = aParam.x * (0.48 + 0.72 * cyc);
    pos.x += cos(ang) * rad;
    pos.y += cyc * aParam.y;
    pos.z += sin(ang) * rad;
    alpha = smoothstep(0.0, 0.18, cyc) * smoothstep(1.0, 0.72, cyc);
  } else if (uFlowMode < 2.5) {
    // Mode 2: 空调弧垂高速前吹星尘 (aParam = [reachZ, dropY, spreadX])
    float cyc = fract(uTime * uSpeed + aPhase);
    float curveDrop = pow(cyc, 1.55) * aParam.y;
    pos.x += aParam.z * cyc + sin(cyc * 7.5 + aPhase * 6.283) * 0.015;
    pos.y -= curveDrop;
    pos.z += cyc * aParam.x;
    alpha = smoothstep(0.0, 0.14, cyc) * smoothstep(1.0, 0.74, cyc);
  } else if (uFlowMode < 3.5) {
    // Mode 3: 冰箱门缝冷气下沉冰晶星尘 (aParam = [driftZ, dropY, swayX])
    float cyc = fract(uTime * uSpeed + aPhase);
    pos.x += sin(uTime * 1.4 + aPhase * 6.283) * aParam.z;
    pos.y -= cyc * aParam.y;
    pos.z += cyc * aParam.x;
    alpha = smoothstep(0.0, 0.18, cyc) * smoothstep(1.0, 0.76, cyc);
  } else if (uFlowMode < 4.5) {
    // Mode 4: 油烟机向内收束上升微粒 (aParam = [startX, riseH, startZ])
    float cyc = fract(uTime * uSpeed + aPhase);
    float converge = 1.0 - cyc * 0.68;
    pos.x += aParam.x * converge + sin(uTime * 2.2 + aPhase * 6.283) * 0.014;
    pos.y += cyc * aParam.y;
    pos.z += aParam.z * converge;
    alpha = smoothstep(0.0, 0.16, cyc) * smoothstep(1.0, 0.78, cyc);
  } else {
    // Mode 5: 花洒垂直光丝微光滴 (aParam = [spreadX, dropH, spreadZ])
    float cyc = fract(uTime * uSpeed + aPhase);
    pos.x += aParam.x * (0.55 + 0.55 * cyc);
    pos.y -= cyc * aParam.y;
    pos.z += aParam.z * (0.55 + 0.55 * cyc);
    alpha = smoothstep(0.0, 0.12, cyc) * smoothstep(1.0, 0.80, cyc);
  }

  vAlpha = alpha;
  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float dist = max(0.35, -mvPosition.z);
  gl_PointSize = clamp(aSize * (uSizeScale / dist), 1.8, 15.0);
}
`;

const MICRO_STARDUST_FRAG = /* glsl */ `
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uIntensity;

varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;

  float edgeMask = smoothstep(1.0, 0.72, r);
  float core = exp(-r * r * 18.0);
  float halo = exp(-r * 5.2) * 0.46 * edgeMask;
  // 极细十字光学星芒
  float star = (exp(-abs(c.x) * 30.0) * exp(-abs(c.y) * 6.5) + exp(-abs(c.y) * 30.0) * exp(-abs(c.x) * 6.5)) * 0.28 * edgeMask;

  float energy = core * 1.25 + halo + star;
  vec3 col = mix(uHaloColor, uCoreColor, clamp(core * 1.45, 0.0, 1.0)) * uIntensity;
  float alpha = clamp(energy * vAlpha * uOpacity, 0.0, 1.0);
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createMicroStardustShaderMaterial(
  options: MicroStardustShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? OPTICAL_PALETTES.cool.core) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? OPTICAL_PALETTES.cool.halo) },
      uOpacity: { value: options.opacity ?? 0.94 },
      uSizeScale: { value: options.sizeScale ?? 28.0 },
      uSpeed: { value: options.speed ?? 0.58 },
      uFlowMode: { value: options.flowMode ?? 0 },
      uIntensity: { value: options.intensity ?? 1.45 },
    },
    vertexShader: MICRO_STARDUST_VERT,
    fragmentShader: MICRO_STARDUST_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'micro_stardust' satisfies PoweredFxShaderKind;
  return mat;
}

/** 创建带标准 aPhase / aSize / aParam 属性的星尘 Points BufferGeometry */
export function buildStardustPointsGeometry(
  particles: Array<{
    pos: [number, number, number];
    phase: number;
    size: number;
    param: [number, number, number];
  }>
): THREE.BufferGeometry {
  const count = particles.length;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);
  const params = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const p = particles[i];
    positions[i * 3] = p.pos[0];
    positions[i * 3 + 1] = p.pos[1];
    positions[i * 3 + 2] = p.pos[2];
    phases[i] = p.phase;
    sizes[i] = p.size;
    params[i * 3] = p.param[0];
    params[i * 3 + 1] = p.param[1];
    params[i * 3 + 2] = p.param[2];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aParam', new THREE.BufferAttribute(params, 3));
  // 留出宽裕包围球以覆盖 GPU 顶点动画位移，避免视锥误裁剪
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2.5);
  return geo;
}

// ============================================================================
// 5. Shader 4：柔羽化光幕 / 氛围光场（Soft Volumetric Cone & Field ShaderMaterial）
// ============================================================================

export type VolumetricShapeMode = 0 | 1 | 2;

export interface SoftVolumetricConeShaderOptions {
  colorA?: number;
  colorB?: number;
  opacity?: number;
  /** 0 = 体积光锥/光幕（轴向+Fresnel 边缘消隐）；1 = 圆角矩形柔光场（电视溢彩/面板背光）；2 = 径向柔光池 */
  shapeMode?: VolumetricShapeMode;
  fresnelPower?: number;
  falloff?: number;
  intensity?: number;
}

const SOFT_VOLUMETRIC_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;

void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SOFT_VOLUMETRIC_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;

uniform float uTime;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uOpacity;
uniform float uShapeMode;
uniform float uFresnelPower;
uniform float uFalloff;
uniform float uIntensity;

void main() {
  float mask = 0.0;
  float colorMix = 0.5 + 0.5 * sin(uTime * 0.55 + vUv.x * 2.2);

  if (uShapeMode < 0.5) {
    // Mode 0: 体积光锥/光幕 — 顶部平滑过渡、底部柔散 + Fresnel 侧缘彻底消隐（零硬边）
    float axial = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
    float topBias = mix(0.45, 1.0, vUv.y);
    float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
    float fresnelSoft = pow(clamp(ndotv, 0.0, 1.0), uFresnelPower);
    float microShimmer = 0.94 + 0.06 * sin(uTime * 1.6 + vUv.y * 8.0);
    mask = axial * topBias * fresnelSoft * microShimmer;
    colorMix = vUv.y;
  } else if (uShapeMode < 1.5) {
    // Mode 1: 圆角矩形超羽化氛围光场（Ambilight / 门缝冷光幕）
    vec2 q = abs(vUv * 2.0 - 1.0);
    // 超椭圆距离，四边与四角在边界前 100% 归零
    float d = pow(pow(q.x, 3.0) + pow(q.y, 3.0), 1.0 / 3.0);
    float edgeZero = smoothstep(1.0, 0.78, max(q.x, q.y));
    mask = exp(-d * d * uFalloff) * edgeZero;
    colorMix = 0.5 + 0.5 * sin(uTime * 0.6 + vUv.x * 3.14159 - vUv.y * 1.8);
  } else {
    // Mode 2: 径向高斯光学柔光池（零 CanvasTexture）
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    mask = exp(-r * r * uFalloff) * smoothstep(1.0, 0.68, r);
    colorMix = 1.0 - r;
  }

  float breathe = 0.92 + 0.08 * sin(uTime * 1.35);
  vec3 col = mix(uColorA, uColorB, clamp(colorMix, 0.0, 1.0)) * uIntensity;
  float alpha = clamp(mask * breathe * uOpacity, 0.0, 1.0);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createSoftVolumetricConeShaderMaterial(
  options: SoftVolumetricConeShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(options.colorA ?? OPTICAL_PALETTES.warm.halo) },
      uColorB: { value: new THREE.Color(options.colorB ?? OPTICAL_PALETTES.warm.core) },
      uOpacity: { value: options.opacity ?? 0.34 },
      uShapeMode: { value: options.shapeMode ?? 0 },
      uFresnelPower: { value: options.fresnelPower ?? 1.85 },
      uFalloff: { value: options.falloff ?? 3.2 },
      uIntensity: { value: options.intensity ?? 1.15 },
    },
    vertexShader: SOFT_VOLUMETRIC_VERT,
    fragmentShader: SOFT_VOLUMETRIC_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'soft_volumetric_cone' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 6. Shader 5：全息微框与屏幕相干扫描光（Holo Screen Scan ShaderMaterial）
// ============================================================================

export interface HoloScreenScanShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  borderWidth?: number;
  scanSpeed?: number;
  /** 0 = 水平/对角扫描 + 极细全息边框；1 = 垂直生物识别激光扫线（门锁） */
  scanAxis?: 0 | 1;
  intensity?: number;
}

const HOLO_SCREEN_SCAN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HOLO_SCREEN_SCAN_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uBorderWidth;
uniform float uScanSpeed;
uniform float uScanAxis;
uniform float uIntensity;

void main() {
  vec2 dEdge = min(vUv, 1.0 - vUv);
  float minEdge = min(dEdge.x, dEdge.y);

  // 发丝级全息微边框 + 四角加亮角标
  float borderCore = exp(-pow(minEdge / max(0.004, uBorderWidth), 2.0));
  float borderHalo = exp(-minEdge / max(0.008, uBorderWidth * 3.5)) * 0.36;
  float cornerDist = max(dEdge.x, dEdge.y);
  float cornerAccent = smoothstep(0.18, 0.04, cornerDist) * borderCore * 0.7;

  // 相干激光扫描光带
  float scanSignal = 0.0;
  float scanCore = 0.0;
  if (uScanAxis < 0.5) {
    // 斜向高频优雅扫描流光（电视 / 中控屏 / 开关面板）
    float diag = fract((vUv.x * 0.72 + vUv.y * 0.48) - uTime * uScanSpeed);
    float bandDist = abs(diag - 0.5);
    scanCore = exp(-bandDist * bandDist * 420.0);
    float scanTail = smoothstep(0.24, 0.0, diag) * 0.16;
    scanSignal = scanCore * 0.58 + scanTail;
  } else {
    // 上下往复生物识别激光细线（智能门锁）
    float sweepY = 0.14 + 0.72 * (0.5 + 0.5 * sin(uTime * uScanSpeed * 3.2));
    float dy = abs(vUv.y - sweepY);
    float xMask = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    scanCore = exp(-dy * dy * 1400.0) * xMask;
    float scanHalo = exp(-dy * 24.0) * 0.42 * xMask;
    scanSignal = scanCore * 1.15 + scanHalo;
  }

  // 细微 OLED 水平扫描纹理感
  float microLine = 0.92 + 0.08 * sin(vUv.y * 90.0 + uTime * 3.0);
  float totalCore = clamp(borderCore + cornerAccent + scanCore, 0.0, 1.2);
  float totalSig = (borderCore * 0.85 + borderHalo + cornerAccent + scanSignal) * microLine;

  vec3 col = mix(uHaloColor, uCoreColor, clamp(totalCore * 1.15, 0.0, 1.0)) * uIntensity;
  float alpha = clamp(totalSig * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createHoloScreenScanShaderMaterial(
  options: HoloScreenScanShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? OPTICAL_PALETTES.cool.core) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? OPTICAL_PALETTES.cool.halo) },
      uOpacity: { value: options.opacity ?? 0.88 },
      uBorderWidth: { value: options.borderWidth ?? 0.018 },
      uScanSpeed: { value: options.scanSpeed ?? 0.34 },
      uScanAxis: { value: options.scanAxis ?? 0 },
      uIntensity: { value: options.intensity ?? 1.38 },
    },
    vertexShader: HOLO_SCREEN_SCAN_VERT,
    fragmentShader: HOLO_SCREEN_SCAN_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'holo_screen_scan' satisfies PoweredFxShaderKind;
  return mat;
}

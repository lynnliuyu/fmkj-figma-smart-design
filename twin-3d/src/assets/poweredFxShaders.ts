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
  | 'holo_screen_scan'
  | 'wifi_signal_arc'
  | 'camera_fov_scan'
  | 'smart_lock_icon'
  | 'music_eq_bars'
  | 'screen_luminous'
  | 'thermal_convection';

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
    // ---- 模式 1：持续外扩细环（uSweepArc > 0.05 时带方向扫描，<= 0.05 时为纯洁对称声波/涟漪细环） ----
    bool hasSweep = uSweepArc > 0.05;
    float aScan = hasSweep ? mod(ang - uTime * uRotSpeed2 + TWO_PI * 8.0, TWO_PI) : 0.0;
    if (hasSweep) {
      float baseGuide = ringProfile(r, uRadius1, uThickness1 * 0.85) * 0.36;
      float scanBoost = 0.35 + 0.75 * smoothstep(max(0.6, uSweepArc), 0.0, aScan);
      totalSignal += baseGuide * scanBoost;
      totalCore += ringCoreOnly(r, uRadius1, uThickness1 * 0.85) * 0.34 * scanBoost;
    }

    for (int i = 0; i < 2; i++) {
      float cyc = fract(uTime * uExpandSpeed + float(i) * 0.5);
      float waveR = mix(0.16, 0.92, 1.0 - pow(1.0 - cyc, 1.65));
      float waveFade = smoothstep(0.0, 0.14, cyc) * pow(1.0 - cyc, 1.45);
      float wSig = ringProfile(r, waveR, uThickness1 * (0.85 + 0.32 * cyc));
      float wCore = ringCoreOnly(r, waveR, uThickness1 * 0.9);
      float dirMod = hasSweep ? (0.65 + 0.45 * smoothstep(max(1.2, uSweepArc), 0.0, aScan)) : 1.0;
      totalSignal += wSig * waveFade * dirMod * 1.12;
      totalCore += wCore * waveFade * dirMod * 1.08;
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

export type StardustFlowMode = 0 | 1 | 2 | 3 | 4 | 5 | 6;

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
   * 5 = 花洒垂直水幕微光滴；
   * 6 = 地暖暖气升腾微光热尘（离地轻盈上升并柔缓摆动消散）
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
  } else if (uFlowMode < 5.5) {
    // Mode 5: 花洒垂直光丝微光滴 (aParam = [spreadX, dropH, spreadZ])
    float cyc = fract(uTime * uSpeed + aPhase);
    pos.x += aParam.x * (0.55 + 0.55 * cyc);
    pos.y -= cyc * aParam.y;
    pos.z += aParam.z * (0.55 + 0.55 * cyc);
    alpha = smoothstep(0.0, 0.12, cyc) * smoothstep(1.0, 0.80, cyc);
  } else {
    // Mode 6: 地暖轻盈升腾热尘 (aParam = [swayAmp, riseH, angle0])
    float cyc = fract(uTime * uSpeed + aPhase);
    float sway = sin(uTime * 1.65 + cyc * 5.2 + aParam.z) * aParam.x * (0.4 + 0.6 * cyc);
    pos.x += cos(aParam.z) * sway;
    pos.y += cyc * aParam.y;
    pos.z += sin(aParam.z) * sway;
    alpha = smoothstep(0.0, 0.22, cyc) * smoothstep(1.0, 0.62, cyc);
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

// ============================================================================
// 7. Shader 6：真实屏幕柔光自发光（中控屏 UI 光面 / 电视动态影院画面光）
// ============================================================================

export interface ScreenLuminousShaderOptions {
  colorA?: number;
  colorB?: number;
  coreColor?: number;
  opacity?: number;
  /** 0 = 智能中控屏（纯净微亮暖白/冰白玻璃 UI 光面）；1 = 壁挂电视（柔和动态影院色彩光面） */
  variant?: 0 | 1;
  intensity?: number;
}

const SCREEN_LUMINOUS_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SCREEN_LUMINOUS_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uCoreColor;
uniform float uOpacity;
uniform float uVariant;
uniform float uIntensity;

float sdRoundRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float cornerR = uVariant < 0.5 ? 0.10 : 0.04;
  float d = sdRoundRect(p, vec2(0.96, 0.94), cornerR);
  // 柔和贴合屏幕有效显示区，无生硬外框线
  float mask = smoothstep(0.03, -0.04, d);
  if (mask < 0.004) discard;

  // 轻微真实屏幕边缘衰减（玻璃微暗角，防止生硬裁切）
  float vignette = smoothstep(1.38, 0.35, length(p * vec2(0.88, 1.0)));

  vec3 col;
  float alpha;
  if (uVariant < 0.5) {
    // 10"/4" 中控屏：干净柔和的磨砂玻璃 UI 发光面 + 极轻顶部状态亮度层次 + 柔和微光呼吸
    float sheen = exp(-pow((vUv.x * 0.85 - vUv.y * 0.65 + 0.18), 2.0) * 6.5) * 0.22;
    // 极轻的 UI 卡片排版亮度暗示（不凌乱、一眼看出是点亮的智能屏幕）
    float topBar = smoothstep(0.76, 0.84, vUv.y) * smoothstep(0.94, 0.88, vUv.y) * 0.14;
    float leftCard = smoothstep(0.08, 0.12, vUv.x) * smoothstep(0.49, 0.45, vUv.x)
      * smoothstep(0.14, 0.18, vUv.y) * smoothstep(0.70, 0.66, vUv.y) * 0.12;
    float rightCard = smoothstep(0.53, 0.57, vUv.x) * smoothstep(0.92, 0.88, vUv.x)
      * smoothstep(0.14, 0.18, vUv.y) * smoothstep(0.70, 0.66, vUv.y) * 0.10;
    float grad = clamp(0.35 + 0.45 * vUv.y + 0.20 * (1.0 - vUv.x), 0.0, 1.0);
    float breathe = 0.94 + 0.06 * sin(uTime * 1.25);

    vec3 baseCol = mix(uColorA, uColorB, grad);
    col = mix(baseCol, uCoreColor, clamp(0.42 + sheen + topBar + leftCard + rightCard, 0.0, 1.0));
    col *= uIntensity * breathe;
    alpha = clamp(mask * (0.64 + 0.24 * vignette + sheen * 0.4) * uOpacity, 0.0, 1.0);
  } else {
    // 电视屏幕：清晰细腻的动态影院柔光画面（暖金地平线 + 深空冰蓝流动光感，无边框线）
    float wave1 = 0.5 + 0.5 * sin(vUv.x * 3.1 + uTime * 0.42 + sin(vUv.y * 2.4 - uTime * 0.28));
    float wave2 = 0.5 + 0.5 * cos(vUv.y * 3.6 - uTime * 0.35 + vUv.x * 1.8);
    float horizon = exp(-pow((vUv.y - (0.44 + 0.06 * sin(uTime * 0.32))), 2.0) * 14.0);
    float centerFocus = exp(-dot(p * vec2(0.75, 1.15), p * vec2(0.75, 1.15)) * 1.6);

    vec3 cinema = mix(uColorA, uColorB, wave1 * 0.68 + wave2 * 0.32);
    cinema = mix(cinema, uCoreColor, clamp(horizon * 0.58 + centerFocus * 0.28, 0.0, 1.0));
    float shimmer = 0.94 + 0.06 * sin(uTime * 1.6 + vUv.x * 2.5);
    col = cinema * uIntensity * shimmer;
    alpha = clamp(mask * (0.44 + 0.36 * vignette + horizon * 0.22) * uOpacity, 0.0, 1.0);
  }

  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createScreenLuminousShaderMaterial(
  options: ScreenLuminousShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorA: { value: new THREE.Color(options.colorA ?? 0xd8ecff) },
      uColorB: { value: new THREE.Color(options.colorB ?? 0xfff5e4) },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? 0xffffff) },
      uOpacity: { value: options.opacity ?? 0.9 },
      uVariant: { value: options.variant ?? 0 },
      uIntensity: { value: options.intensity ?? 1.28 },
    },
    vertexShader: SCREEN_LUMINOUS_VERT,
    fragmentShader: SCREEN_LUMINOUS_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'screen_luminous' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 8. Shader 7：路由器 / AP 真实 Wi-Fi 信号弧形波纹（Wifi Signal Arc ShaderMaterial）
// ============================================================================

export interface WifiSignalArcShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  /** 0 = 360° 同心柔和无线波纹；1 = 经典扇形向外发射 Wi-Fi 弧形波纹（从底部原点向上/外发散） */
  fanMode?: 0 | 1;
  /** 扇形半角弧度（fanMode = 1 时生效，默认 0.95 rad ≈ ±54°） */
  halfAngle?: number;
  /** 发射波层数（推荐 3..4） */
  waveCount?: number;
  /** 外扩速率（Hz） */
  speed?: number;
  /** 弧线发丝核宽 */
  thickness?: number;
  intensity?: number;
}

const WIFI_SIGNAL_ARC_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WIFI_SIGNAL_ARC_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uFanMode;
uniform float uHalfAngle;
uniform float uWaveCount;
uniform float uSpeed;
uniform float uThickness;
uniform float uIntensity;

float arcLine(float r, float targetR, float sigma) {
  float d = abs(r - targetR);
  float core = exp(-(d * d) / max(1e-5, 2.0 * sigma * sigma));
  float halo = exp(-d / max(1e-4, sigma * 2.8)) * 0.42;
  return core + halo;
}

float arcCore(float r, float targetR, float sigma) {
  float d = abs(r - targetR);
  return exp(-(d * d) / max(1e-5, 2.0 * sigma * sigma));
}

void main() {
  float sig = 0.0;
  float coreSig = 0.0;

  if (uFanMode > 0.5) {
    // 扇形 Wi-Fi 发射波：原点位于底部中点 (0.5, 0.08)，沿 +Y 呈经典扇形弧连续向外发射
    vec2 p = vec2((vUv.x - 0.5) * 2.0, (vUv.y - 0.08) / 0.92);
    if (p.y < -0.06) discard;
    float r = length(p);
    if (r > 1.0) discard;
    float ang = abs(atan(p.x, max(0.0001, p.y)));
    float fanMask = smoothstep(uHalfAngle + 0.09, uHalfAngle - 0.08, ang);
    if (fanMask < 0.002 && r > 0.12) discard;

    // 发射源极小中心信号点
    float dotR = r / 0.055;
    float emitter = exp(-dotR * dotR * 2.8) * (0.85 + 0.15 * sin(uTime * 4.0));
    sig += emitter * 1.1;
    coreSig += emitter * 1.1;

    // 连续向外扩散的 4 层极细 Wi-Fi 弧形波纹
    for (int i = 0; i < 4; i++) {
      if (float(i) >= uWaveCount) break;
      float cyc = fract(uTime * uSpeed + float(i) / max(1.0, uWaveCount));
      float targetR = mix(0.14, 0.94, cyc);
      float fade = smoothstep(0.0, 0.14, cyc) * pow(1.0 - cyc, 1.15);
      float w = arcLine(r, targetR, uThickness * (0.9 + 0.25 * cyc));
      float c = arcCore(r, targetR, uThickness * 0.92);
      sig += w * fade * fanMask * 1.15;
      coreSig += c * fade * fanMask * 1.12;
    }
  } else {
    // 360° 全向极细无线信号涟漪（水平扩散）
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float outerClip = smoothstep(1.0, 0.88, r);
    float ang = atan(p.y, p.x);
    // 轻微对称四瓣信号呼吸，纯发丝波纹无生硬刻度
    float lobe = 0.78 + 0.22 * cos(ang * 2.0 - uTime * 0.8);

    for (int i = 0; i < 4; i++) {
      if (float(i) >= uWaveCount) break;
      float cyc = fract(uTime * uSpeed + float(i) / max(1.0, uWaveCount));
      float targetR = mix(0.18, 0.93, 1.0 - pow(1.0 - cyc, 1.5));
      float fade = smoothstep(0.0, 0.15, cyc) * pow(1.0 - cyc, 1.3);
      float w = arcLine(r, targetR, uThickness * (0.88 + 0.3 * cyc));
      float c = arcCore(r, targetR, uThickness * 0.9);
      sig += w * fade * lobe * outerClip * 1.05;
      coreSig += c * fade * lobe * outerClip * 1.02;
    }
  }

  float coreMix = clamp(coreSig * 1.25, 0.0, 1.0);
  vec3 col = mix(uHaloColor, uCoreColor, coreMix) * (uIntensity * (1.0 + 0.42 * clamp(coreSig, 0.0, 1.0)));
  float alpha = clamp(sig * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createWifiSignalArcShaderMaterial(
  options: WifiSignalArcShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? OPTICAL_PALETTES.cool.core) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? OPTICAL_PALETTES.cool.halo) },
      uOpacity: { value: options.opacity ?? 0.95 },
      uFanMode: { value: options.fanMode ?? 1 },
      uHalfAngle: { value: options.halfAngle ?? 0.96 },
      uWaveCount: { value: options.waveCount ?? 3 },
      uSpeed: { value: options.speed ?? 0.56 },
      uThickness: { value: options.thickness ?? 0.011 },
      uIntensity: { value: options.intensity ?? 1.58 },
    },
    vertexShader: WIFI_SIGNAL_ARC_VERT,
    fragmentShader: WIFI_SIGNAL_ARC_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'wifi_signal_arc' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 9. Shader 8：摄像头正前方扇形 FOV 区域扫描光幕（Camera FOV Scan ShaderMaterial）
// ============================================================================

export interface CameraFovScanShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  /** FOV 扇区半角弧度（默认 0.58 rad ≈ ±33°） */
  halfFov?: number;
  /** 内部极细高亮扫描线来回摆动角频率 */
  sweepSpeed?: number;
  /** 扇面柔和填充可见度 (0..0.45) */
  veilOpacity?: number;
  intensity?: number;
}

const CAMERA_FOV_SCAN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CAMERA_FOV_SCAN_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uHalfFov;
uniform float uSweepSpeed;
uniform float uVeilOpacity;
uniform float uIntensity;

void main() {
  // 原点 (0.5, 0.0) 严格贴在摄像头镜头正前方，vUv.y 沿正前方 (+Z) 延伸，绝不穿墙
  vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
  float r = length(p);
  if (r > 1.0 || r < 0.015) discard;

  float ang = atan(p.x, max(0.0001, p.y));
  float absAng = abs(ang);
  float insideSector = smoothstep(uHalfFov + 0.025, uHalfFov - 0.012, absAng);
  if (insideSector < 0.002) discard;

  // 径向距离渐变：镜头近端凝聚清晰，远端柔和消散
  float radialFade = smoothstep(0.02, 0.14, r) * smoothstep(0.96, 0.22, r);
  float farArcClip = smoothstep(0.96, 0.88, r);

  // 1. 扇形区域极淡透光幕 + 极细等距微弧参考线
  float veil = uVeilOpacity * radialFade * insideSector;
  float rangeArc1 = exp(-pow((r - 0.48) / 0.0042, 2.0)) * 0.24 * insideSector;
  float rangeArc2 = exp(-pow((r - 0.90) / 0.0048, 2.0)) * 0.68 * insideSector;

  // 2. 发丝级左右视锥边线（FOV 边界射线）
  float dSide = abs(absAng - uHalfFov) * max(0.28, r);
  float sideLine = exp(-(dSide * dSide) / 0.000022) * smoothstep(0.03, 0.10, r) * smoothstep(0.94, 0.86, r);
  float sideHalo = exp(-dSide / 0.011) * 0.26 * insideSector * smoothstep(0.03, 0.10, r) * smoothstep(0.94, 0.86, r);

  // 3. 左右往复巡检的极细高亮扫描射线 + 柔和余辉拖尾
  float phase = uTime * uSweepSpeed;
  float scanAng = sin(phase) * (uHalfFov * 0.88);
  float scanVelDir = cos(phase) >= 0.0 ? 1.0 : -1.0;
  float dScan = (ang - scanAng) * scanVelDir;
  float perpDist = abs(ang - scanAng) * max(0.30, r);
  float scanBeamCore = exp(-(perpDist * perpDist) / 0.000028) * insideSector * smoothstep(0.03, 0.12, r) * farArcClip;
  float scanBeamHalo = exp(-perpDist / 0.014) * 0.34 * insideSector * smoothstep(0.03, 0.12, r) * farArcClip;
  // 扫描线后方的细腻余辉扇面
  float trail = smoothstep(-0.32, 0.0, dScan) * smoothstep(0.012, -0.004, dScan) * insideSector * radialFade * 0.42;

  float totalCore = clamp(sideLine * 0.9 + scanBeamCore * 1.15 + rangeArc2 * 0.65, 0.0, 1.1);
  float totalSig = veil + rangeArc1 + rangeArc2 * 0.72 + sideLine * 0.78 + sideHalo + scanBeamCore * 1.08 + scanBeamHalo + trail;

  vec3 col = mix(uHaloColor, uCoreColor, clamp(totalCore, 0.0, 1.0)) * (uIntensity * (1.0 + 0.32 * clamp(scanBeamCore, 0.0, 1.0)));
  float alpha = clamp(totalSig * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createCameraFovScanShaderMaterial(
  options: CameraFovScanShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? OPTICAL_PALETTES.eco.core) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? OPTICAL_PALETTES.eco.halo) },
      uOpacity: { value: options.opacity ?? 0.94 },
      uHalfFov: { value: options.halfFov ?? 0.58 },
      uSweepSpeed: { value: options.sweepSpeed ?? 1.25 },
      uVeilOpacity: { value: options.veilOpacity ?? 0.22 },
      uIntensity: { value: options.intensity ?? 1.52 },
    },
    vertexShader: CAMERA_FOV_SCAN_VERT,
    fragmentShader: CAMERA_FOV_SCAN_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'camera_fov_scan' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 10. Shader 9：智能门锁极细发光「锁形图标开锁小动画」（Smart Lock Icon ShaderMaterial）
// ============================================================================

export interface SmartLockIconShaderOptions {
  lockedCoreColor?: number;
  lockedHaloColor?: number;
  unlockedCoreColor?: number;
  unlockedHaloColor?: number;
  opacity?: number;
  /** 开锁动画循环周期速率（Hz，默认 0.28 ≈ 3.57s 一循环） */
  cycleSpeed?: number;
  /** 几何线条极细核宽 */
  lineWidth?: number;
  intensity?: number;
}

const SMART_LOCK_ICON_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SMART_LOCK_ICON_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uLockedCore;
uniform vec3 uLockedHalo;
uniform vec3 uUnlockedCore;
uniform vec3 uUnlockedHalo;
uniform float uOpacity;
uniform float uCycleSpeed;
uniform float uLineWidth;
uniform float uIntensity;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(1e-5, dot(ba, ba)), 0.0, 1.0);
  return length(pa - ba * h);
}

// 锁梁 U 形圆弧（圆心 (0, 0.17)，半径 R=0.165，左右直脚下探至 y=0.0）
float sdShackle(vec2 p) {
  float R = 0.165;
  float archY = 0.17;
  // 上半圆弧
  vec2 qa = p - vec2(0.0, archY);
  float dArch = qa.y >= 0.0
    ? abs(length(qa) - R)
    : min(length(qa - vec2(-R, 0.0)), length(qa - vec2(R, 0.0)));
  // 左脚与右脚
  float dLeft = sdSegment(p, vec2(-R, 0.0), vec2(-R, archY));
  float dRight = sdSegment(p, vec2(R, 0.0), vec2(R, archY));
  return min(dArch, min(dLeft, dRight));
}

float strokeProfile(float d, float w) {
  float core = exp(-(d * d) / max(1e-5, 2.0 * w * w));
  float halo = exp(-d / max(1e-4, w * 2.9)) * 0.44;
  return core + halo;
}

float strokeCore(float d, float w) {
  return exp(-(d * d) / max(1e-5, 2.0 * w * w));
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float rCenter = length(p);
  if (rCenter > 1.0) discard;

  // 优雅开锁循环：锁闭(暖琥珀) -> 锁梁向上弹起并轻微侧转打开(转玉白/冰青 + 解锁确认波) -> 停留 -> 回位
  float cyc = fract(uTime * uCycleSpeed + 0.32);
  float openRise = smoothstep(0.14, 0.34, cyc) * (1.0 - smoothstep(0.76, 0.92, cyc));
  float openSwing = smoothstep(0.22, 0.42, cyc) * (1.0 - smoothstep(0.74, 0.88, cyc));
  float unlockColorMix = smoothstep(0.18, 0.38, cyc) * (1.0 - smoothstep(0.76, 0.92, cyc));

  vec3 curCore = mix(uLockedCore, uUnlockedCore, unlockColorMix);
  vec3 curHalo = mix(uLockedHalo, uUnlockedHalo, unlockColorMix);

  // 1. 锁体圆角矩形轮廓 + 内部极淡通透底光 + 锁孔图标
  vec2 bodyP = p - vec2(0.0, -0.22);
  float dBodySigned = sdRoundBox(bodyP, vec2(0.27, 0.21), 0.055);
  float dBodyOutline = abs(dBodySigned);
  float bodyFill = smoothstep(0.015, -0.025, dBodySigned) * 0.14;

  // 锁孔（小圆 + 竖槽）
  float dKeyHead = abs(length(p - vec2(0.0, -0.18)) - 0.044);
  float dKeyStem = sdSegment(p, vec2(0.0, -0.225), vec2(0.0, -0.315));
  float dKey = min(dKeyHead, dKeyStem);

  // 2. 可活动锁梁（向上弹起 + 绕右脚枢轴向右上轻转打开）
  vec2 sp = p - vec2(0.0, openRise * 0.155);
  vec2 pivot = vec2(0.165, 0.02);
  float rotAng = openSwing * 0.44;
  float cs = cos(rotAng);
  float sn = sin(rotAng);
  vec2 rel = sp - pivot;
  vec2 spRot = vec2(rel.x * cs - rel.y * sn, rel.x * sn + rel.y * cs) + pivot;
  float dShackle = sdShackle(spRot);
  // 锁梁插入锁体内部的部分裁剪干净，不交叉重叠
  float shackleClip = smoothstep(-0.025, 0.008, dBodySigned);

  float lw = uLineWidth;
  float sigBody = strokeProfile(dBodyOutline, lw) + bodyFill;
  float coreBody = strokeCore(dBodyOutline, lw);

  float sigKey = strokeProfile(dKey, lw * 0.82) * 0.95;
  float coreKey = strokeCore(dKey, lw * 0.82) * 0.95;

  float sigShackle = strokeProfile(dShackle, lw) * shackleClip;
  float coreShackle = strokeCore(dShackle, lw) * shackleClip;

  // 3. 解锁瞬间一道极细确认光波轻扩
  float waveT = clamp((cyc - 0.28) / 0.38, 0.0, 1.0);
  float sigWave = 0.0;
  float coreWave = 0.0;
  if (waveT > 0.0 && waveT < 1.0) {
    float waveR = mix(0.36, 0.94, 1.0 - pow(1.0 - waveT, 2.2));
    float waveFade = smoothstep(0.0, 0.10, waveT) * pow(1.0 - waveT, 1.5);
    float dWave = abs(length(p - vec2(0.0, -0.04)) - waveR);
    sigWave = strokeProfile(dWave, lw * 0.72) * waveFade * 0.95;
    coreWave = strokeCore(dWave, lw * 0.72) * waveFade * 0.92;
  }

  float totalCore = clamp(coreBody + coreKey + coreShackle + coreWave, 0.0, 1.3);
  float totalSig = sigBody + sigKey + sigShackle + sigWave;

  float outerClip = smoothstep(1.0, 0.92, rCenter);
  vec3 col = mix(curHalo, curCore, clamp(totalCore * 1.15, 0.0, 1.0)) * (uIntensity * (1.0 + 0.45 * clamp(totalCore, 0.0, 1.0)));
  float alpha = clamp(totalSig * outerClip * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createSmartLockIconShaderMaterial(
  options: SmartLockIconShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLockedCore: { value: new THREE.Color(options.lockedCoreColor ?? OPTICAL_PALETTES.warm.core) },
      uLockedHalo: { value: new THREE.Color(options.lockedHaloColor ?? OPTICAL_PALETTES.warm.halo) },
      uUnlockedCore: { value: new THREE.Color(options.unlockedCoreColor ?? OPTICAL_PALETTES.eco.core) },
      uUnlockedHalo: { value: new THREE.Color(options.unlockedHaloColor ?? OPTICAL_PALETTES.eco.halo) },
      uOpacity: { value: options.opacity ?? 0.98 },
      uCycleSpeed: { value: options.cycleSpeed ?? 0.28 },
      uLineWidth: { value: options.lineWidth ?? 0.015 },
      uIntensity: { value: options.intensity ?? 1.62 },
    },
    vertexShader: SMART_LOCK_ICON_VERT,
    fragmentShader: SMART_LOCK_ICON_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'smart_lock_icon' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 11. Shader 10：智能音箱 3D 音乐播放 EQ 律动条（Music EQ Bars Geometry & Shader）
// ============================================================================

/**
 * 构建 5–7 根极细 3D 正交十字音频柱 EQ 几何（沿轻微弧形排布在音箱顶部上方），
 * 单 Draw Call，全视角（俯视/正视/45°）均呈现立体清晰发光柱体。
 */
export function buildMusicEqBarsGeometry(
  barCount = 7,
  spanWidth = 0.16,
  maxHeight = 0.15,
  barWidth = 0.014,
  arcDepth = 0.022
): THREE.BufferGeometry {
  const count = Math.max(5, Math.min(9, Math.floor(barCount)));
  const halfW = Math.max(0.003, barWidth * 0.5);
  // 每根柱子由 2 片正交竖直窄片组成（+ 截面），每片 4 顶点、6 索引
  const vertsPerBar = 8;
  const positions = new Float32Array(count * vertsPerBar * 3);
  const uvs = new Float32Array(count * vertsPerBar * 2);
  const barIds = new Float32Array(count * vertsPerBar);
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : i / (count - 1);
    const u = frac * 2 - 1; // -1 .. +1
    const cx = u * (spanWidth * 0.5);
    // 轻微朝前优雅弧排
    const cz = (1 - u * u) * arcDepth - arcDepth * 0.4;

    const baseV = i * vertsPerBar;
    // Strip 0: along X; Strip 1: along Z
    for (let s = 0; s < 2; s++) {
      const dx = s === 0 ? halfW : 0;
      const dz = s === 1 ? halfW : 0;
      const v0 = baseV + s * 4;

      // bottom-left, bottom-right, top-left, top-right
      positions[v0 * 3] = cx - dx;
      positions[v0 * 3 + 1] = 0;
      positions[v0 * 3 + 2] = cz - dz;

      positions[(v0 + 1) * 3] = cx + dx;
      positions[(v0 + 1) * 3 + 1] = 0;
      positions[(v0 + 1) * 3 + 2] = cz + dz;

      positions[(v0 + 2) * 3] = cx - dx;
      positions[(v0 + 2) * 3 + 1] = maxHeight;
      positions[(v0 + 2) * 3 + 2] = cz - dz;

      positions[(v0 + 3) * 3] = cx + dx;
      positions[(v0 + 3) * 3 + 1] = maxHeight;
      positions[(v0 + 3) * 3 + 2] = cz + dz;

      uvs[v0 * 2] = 0;
      uvs[v0 * 2 + 1] = 0;
      uvs[(v0 + 1) * 2] = 1;
      uvs[(v0 + 1) * 2 + 1] = 0;
      uvs[(v0 + 2) * 2] = 0;
      uvs[(v0 + 2) * 2 + 1] = 1;
      uvs[(v0 + 3) * 2] = 1;
      uvs[(v0 + 3) * 2 + 1] = 1;

      barIds[v0] = frac;
      barIds[v0 + 1] = frac;
      barIds[v0 + 2] = frac;
      barIds[v0 + 3] = frac;

      indices.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aBarFrac', new THREE.BufferAttribute(barIds, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export interface MusicEqBarsShaderOptions {
  coreColor?: number;
  haloColor?: number;
  peakColor?: number;
  opacity?: number;
  tempo?: number;
  intensity?: number;
}

const MUSIC_EQ_BARS_VERT = /* glsl */ `
attribute float aBarFrac;
varying vec2 vUv;
varying float vBarFrac;

void main() {
  vUv = uv;
  vBarFrac = aBarFrac;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MUSIC_EQ_BARS_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vBarFrac;

uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform vec3 uPeakColor;
uniform float uOpacity;
uniform float uTempo;
uniform float uIntensity;

void main() {
  float across = abs(vUv.x * 2.0 - 1.0);
  float edgeMask = smoothstep(1.0, 0.72, across);
  // 中央柱体偏高、两侧略低的自然音乐频谱包络
  float centerBias = 1.0 - pow(abs(vBarFrac * 2.0 - 1.0), 1.45) * 0.34;
  float idx = vBarFrac * 6.0;
  float t = uTime * uTempo;
  float beat1 = 0.5 + 0.5 * sin(t * 3.8 + idx * 1.45);
  float beat2 = 0.5 + 0.5 * sin(t * 6.4 - idx * 2.15 + 0.8);
  float bass = 0.5 + 0.5 * sin(t * 2.2 + 0.35);
  float barH = clamp((0.24 + 0.50 * beat1 + 0.22 * beat2 + 0.10 * bass) * centerBias, 0.16, 0.94);

  // 胶囊状垂直音频柱（底部柔和落地 + 顶部平滑圆头）
  float bottomMask = smoothstep(0.0, 0.06, vUv.y);
  float topMask = smoothstep(barH + 0.045, barH - 0.02, vUv.y);
  float barMask = bottomMask * topMask;

  // 极细白热核心 + 柔和音乐青蓝外晕
  float core = pow(max(0.0, 1.0 - across), 5.6) * edgeMask * barMask;
  float halo = exp(-across * 4.4) * 0.52 * edgeMask * barMask;

  // 音频柱顶端轻微浮动峰值微光点
  float peakY = min(0.97, barH + 0.055);
  float dPeak = length(vec2(across * 0.85, (vUv.y - peakY) * 8.0));
  float peakDot = exp(-dPeak * dPeak * 5.2) * edgeMask;

  float heightGrad = clamp(vUv.y / max(0.2, barH), 0.0, 1.0);
  vec3 barTint = mix(uHaloColor, uPeakColor, heightGrad * 0.55);
  vec3 col = mix(barTint, uCoreColor, clamp(core * 1.35 + peakDot * 0.9, 0.0, 1.0)) * uIntensity;
  float alpha = clamp((core * 1.05 + halo * 0.85 + peakDot * 0.88) * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createMusicEqBarsShaderMaterial(
  options: MusicEqBarsShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? OPTICAL_PALETTES.media.core) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? OPTICAL_PALETTES.cool.halo) },
      uPeakColor: { value: new THREE.Color(options.peakColor ?? 0x818cf8) },
      uOpacity: { value: options.opacity ?? 0.98 },
      uTempo: { value: options.tempo ?? 1.0 },
      uIntensity: { value: options.intensity ?? 1.66 },
    },
    vertexShader: MUSIC_EQ_BARS_VERT,
    fragmentShader: MUSIC_EQ_BARS_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'music_eq_bars' satisfies PoweredFxShaderKind;
  return mat;
}

// ============================================================================
// 12. Shader 11：地暖暖气升腾微丝（Rising Thermal Convection Wisps Geometry & Shader）
// ============================================================================

/**
 * 构建房间地暖盘管上方的多缕正交轻盈上升热浪微丝几何（高度严格控制在离地 0.05m–0.55m），
 * 单 Draw Call，随 GPU 顶点 Shader 柔缓热对流摇曳上升。
 */
export function buildRisingThermalWispsGeometry(
  anchors: Array<{ x: number; yBase: number; z: number; height: number; phase: number }>,
  wispWidth = 0.052,
  verticalSegs = 14
): THREE.BufferGeometry {
  const segs = Math.max(6, Math.floor(verticalSegs));
  const halfW = Math.max(0.012, wispWidth * 0.5);
  const vertsPerStrip = (segs + 1) * 2;
  const vertsPerWisp = vertsPerStrip * 2; // 正交十字两片
  const count = anchors.length;

  const positions = new Float32Array(count * vertsPerWisp * 3);
  const uvs = new Float32Array(count * vertsPerWisp * 2);
  const phases = new Float32Array(count * vertsPerWisp);
  const indices: number[] = [];

  for (let a = 0; a < count; a++) {
    const anc = anchors[a];
    const baseAngle = anc.phase * Math.PI * 2;
    const baseV = a * vertsPerWisp;

    for (let strip = 0; strip < 2; strip++) {
      const ang = baseAngle + strip * (Math.PI * 0.5);
      const sx = Math.cos(ang) * halfW;
      const sz = Math.sin(ang) * halfW;
      const sOff = baseV + strip * vertsPerStrip;

      for (let i = 0; i <= segs; i++) {
        const v = i / segs;
        const y = anc.yBase + v * anc.height;
        // 轻微自然 S 弯骨架
        const curveX = Math.sin(v * Math.PI * 1.8 + anc.phase * 6.283) * 0.022 * v;
        const curveZ = Math.cos(v * Math.PI * 1.6 + anc.phase * 4.5) * 0.022 * v;
        const idx0 = sOff + i * 2;
        const idx1 = idx0 + 1;

        positions[idx0 * 3] = anc.x + curveX - sx;
        positions[idx0 * 3 + 1] = y;
        positions[idx0 * 3 + 2] = anc.z + curveZ - sz;

        positions[idx1 * 3] = anc.x + curveX + sx;
        positions[idx1 * 3 + 1] = y;
        positions[idx1 * 3 + 2] = anc.z + curveZ + sz;

        uvs[idx0 * 2] = 0;
        uvs[idx0 * 2 + 1] = v;
        uvs[idx1 * 2] = 1;
        uvs[idx1 * 2 + 1] = v;

        phases[idx0] = anc.phase;
        phases[idx1] = anc.phase;

        if (i < segs) {
          indices.push(idx0, idx1, idx0 + 2, idx1, idx1 + 2, idx0 + 2);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export interface ThermalConvectionShaderOptions {
  coreColor?: number;
  haloColor?: number;
  opacity?: number;
  riseSpeed?: number;
  intensity?: number;
}

const THERMAL_CONVECTION_VERT = /* glsl */ `
attribute float aPhase;
uniform float uTime;
varying vec2 vUv;
varying float vPhase;

void main() {
  vUv = uv;
  vPhase = aPhase;
  vec3 pos = position;
  // 轻盈柔和的暖气流上升摇曳（贴地不动，随高度温和起伏）
  float hFactor = pow(vUv.y, 1.15);
  float sway = sin(uTime * 1.75 - vUv.y * 5.6 + aPhase * 6.2831853) * 0.024 * hFactor;
  float swayZ = cos(uTime * 1.42 - vUv.y * 4.8 + aPhase * 5.1) * 0.020 * hFactor;
  pos.x += sway;
  pos.z += swayZ;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const THERMAL_CONVECTION_FRAG = /* glsl */ `
varying vec2 vUv;
varying float vPhase;

uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uOpacity;
uniform float uRiseSpeed;
uniform float uIntensity;

void main() {
  // 随高度微妙摇曳的中心细丝路径
  float centerShift = 0.08 * sin(vUv.y * 6.8 - uTime * 2.1 + vPhase * 6.2831853);
  float across = abs((vUv.x - 0.5 - centerShift) * 2.0);
  float edgeZero = smoothstep(1.0, 0.65, abs(vUv.x * 2.0 - 1.0));

  // 极细暖热气流丝 + 柔和琥珀热晕
  float core = pow(max(0.0, 1.0 - across), 4.6) * edgeZero;
  float halo = exp(-across * 3.6) * 0.56 * edgeZero;

  // 离地柔和起势 -> 顶部 0.55m 前轻盈消散
  float heightEnv = smoothstep(0.0, 0.20, vUv.y) * smoothstep(1.0, 0.42, vUv.y);

  // 连续向上蒸腾的对流热波节拍
  float riseWave1 = fract(vUv.y * 1.35 - uTime * uRiseSpeed + vPhase);
  float packet1 = smoothstep(0.0, 0.22, riseWave1) * smoothstep(0.92, 0.24, riseWave1);
  float riseWave2 = fract(vUv.y * 2.1 - uTime * (uRiseSpeed * 1.28) + vPhase * 1.7 + 0.45);
  float packet2 = smoothstep(0.0, 0.24, riseWave2) * smoothstep(0.86, 0.26, riseWave2) * 0.55;

  float flow = 0.28 + 0.72 * packet1 + packet2;
  vec3 col = mix(uHaloColor, uCoreColor, clamp(core * 1.25, 0.0, 1.0)) * uIntensity;
  float alpha = clamp((core * 0.92 + halo * 0.78) * heightEnv * flow * uOpacity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createThermalConvectionShaderMaterial(
  options: ThermalConvectionShaderOptions = {}
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(options.coreColor ?? 0xffe6bd) },
      uHaloColor: { value: new THREE.Color(options.haloColor ?? 0xff8534) },
      uOpacity: { value: options.opacity ?? 0.78 },
      uRiseSpeed: { value: options.riseSpeed ?? 0.46 },
      uIntensity: { value: options.intensity ?? 1.48 },
    },
    vertexShader: THERMAL_CONVECTION_VERT,
    fragmentShader: THERMAL_CONVECTION_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  mat.userData.fxShaderKind = 'thermal_convection' satisfies PoweredFxShaderKind;
  return mat;
}

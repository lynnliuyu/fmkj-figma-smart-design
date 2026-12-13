import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import type { StudioTheme } from '../core/types';

export interface LaserScanlineState {
  visible: boolean;
  scanYM: number;
  intensity: number;
}

export interface LaserScanlineController {
  root: THREE.Group;
  /** 按连续进度 p (0..1) 与主题更新「建筑光学扫光面」（100% 建成后平滑消隐零残留） */
  update: (progress: number, theme: StudioTheme, elapsedSec?: number) => LaserScanlineState;
  hide: () => void;
  getState: () => LaserScanlineState;
  dispose: () => void;
}

/** 光学扫光一帧采样（纯函数，便于单测锁定节奏） */
export interface OpticalSweepSample {
  visible: boolean;
  scanYM: number;
  /** 0..1 主题增益前的包络 */
  envelope: number;
  /** 1 = 2D 图纸上的平面掠光；0 = 随墙体生长的立体光学扫光面 */
  floorSweep: number;
  /** 平面掠光前沿位置（对角线 0..1） */
  sweepPhase: number;
}

/** 2D 图纸平面掠光阶段（p ∈ (0.012, 0.165)） */
export const OPTICAL_FLOOR_SWEEP_START = 0.012;
export const OPTICAL_FLOOR_SWEEP_END = 0.165;
const FLOOR_SWEEP_Y_M = 0.045;

/**
 * 两色主题：暗夜暖香槟金（加色柔光）/ 日间冰丝白 + 香槟晕（常规混合，在明亮纸面上依然清透可见）。
 * 彻底淘汰旧荧光玉青 0x3be8c8 与硬边方框。
 */
export const OPTICAL_SWEEP_COLORS = {
  dark: { core: 0xfff0d2, glow: 0xd6b576 },
  light: { core: 0xf7fafd, glow: 0xc2a46a },
} as const;

const SWEEP_PLANE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const SWEEP_PLANE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform float uSweepPhase;
uniform float uFloorSweep;
uniform vec2 uAspect;
uniform vec3 uCoreColor;
uniform vec3 uGlowColor;

// 平滑圆角矩形内距（短边单位），用于羽化边缘：没有任何硬边外框
float softEdge( vec2 uv ) {
  vec2 d = min( uv, 1.0 - uv ) * uAspect;
  float k = 0.05;
  return -k * log( exp( -d.x / k ) + exp( -d.y / k ) );
}

void main() {
  float e = softEdge( vUv );
  float body = smoothstep( 0.0, 0.18, e );
  float halo = exp( -pow( ( e - 0.055 ) / 0.05, 2.0 ) ) * smoothstep( 0.0, 0.035, e );

  // 立体光学扫光面：极薄的暖光膜 + 缓慢游走的丝绸高光
  float sheenFront = dot( vUv, vec2( 0.62, 0.38 ) ) - ( fract( uTime * 0.07 ) * 1.8 - 0.4 );
  float sheen = exp( -pow( sheenFront / 0.16, 2.0 ) );
  float film = body * ( 0.07 + 0.1 * sheen ) + halo * 0.2;

  // 2D 图纸平面掠光：锐利光芯 + 柔和光晕 + 渐隐余辉
  float front = dot( vUv, vec2( 0.55, -0.45 ) ) + 0.45 - uSweepPhase;
  float core = exp( -pow( front / 0.0065, 2.0 ) );
  float glow = exp( -pow( front / 0.055, 2.0 ) );
  float wake = front < 0.0 ? exp( front * 8.0 ) : 0.0;
  float sweep = ( core * 0.95 + glow * 0.42 + wake * 0.14 ) * body;

  float a = mix( film, sweep, uFloorSweep );
  vec3 col = mix( uGlowColor, uCoreColor, clamp( core * uFloorSweep + halo * 0.35 + sheen * 0.22, 0.0, 1.0 ) );
  float alpha = clamp( a * uIntensity, 0.0, 0.85 );
  if ( alpha < 0.003 ) discard;
  gl_FragColor = vec4( col, alpha );
}
`;

const SWEEP_VEIL_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uCoreColor;
uniform vec3 uGlowColor;

void main() {
  // 外廓柔光纱：自扫光面向下 220mm 渐隐，无高亮硬边
  float veil = pow( clamp( vUv.y, 0.0, 1.0 ), 2.4 );
  float shimmer = 0.86 + 0.14 * sin( vUv.x * 18.85 - uTime * 0.9 );
  vec3 col = mix( uGlowColor, uCoreColor, veil * 0.6 );
  float alpha = clamp( veil * 0.4 * shimmer * uIntensity, 0.0, 0.5 );
  if ( alpha < 0.003 ) discard;
  gl_FragColor = vec4( col, alpha );
}
`;

export function wallRise(progress: number, exterior: boolean, wave: number) {
  const start = (exterior ? 0.17 : 0.225) + wave * 0.043;
  return smoothstep(start, start + 0.11, progress);
}

const easeInOutSine = (t: number) => (1 - Math.cos(Math.PI * clamp(t, 0, 1))) * 0.5;

/**
 * 光学扫光节奏（与 heroProgress 对齐）：
 * 1) 0.012–0.165：香槟光芯沿对角线掠过 2D 图纸（「光学扫光」高光时刻）；
 * 2) 0.16–0.38：光学扫光面随承重墙 / 隔墙错落拔起升至墙顶；
 * 3) 0.38–0.76：门窗与家具阶段在墙顶与家具基准面之间柔和呼吸；
 * 4) 0.76–0.89：升至檐口并平滑消隐，≥ 0.9 零残留。
 */
export function sampleOpticalSweep(rawProgress: number, maxHeightM: number): OpticalSweepSample {
  const p = clamp(rawProgress, 0, 1);
  const hidden: OpticalSweepSample = { visible: false, scanYM: 0, envelope: 0, floorSweep: 0, sweepPhase: 0 };
  if (p < OPTICAL_FLOOR_SWEEP_END) {
    if (p <= OPTICAL_FLOOR_SWEEP_START) return hidden;
    const envelope = smoothstep(OPTICAL_FLOOR_SWEEP_START, 0.045, p) * (1 - smoothstep(0.135, OPTICAL_FLOOR_SWEEP_END, p));
    if (envelope <= 0.005) return hidden;
    const u = (p - OPTICAL_FLOOR_SWEEP_START) / (OPTICAL_FLOOR_SWEEP_END - OPTICAL_FLOOR_SWEEP_START);
    return { visible: true, scanYM: FLOOR_SWEEP_Y_M, envelope, floorSweep: 1, sweepPhase: THREE.MathUtils.lerp(-0.08, 1.08, easeInOutSine(u)) };
  }

  const envelope = smoothstep(0.16, 0.22, p) * (1 - smoothstep(0.76, 0.89, p));
  if (envelope <= 0.005 || p >= 0.92) return hidden;

  let scanYM: number;
  if (p <= 0.38) {
    const u = clamp((p - 0.16) / 0.22, 0, 1);
    scanYM = THREE.MathUtils.lerp(0.04, maxHeightM, u * u * (3 - 2 * u));
  } else if (p <= 0.76) {
    const u = clamp((p - 0.38) / 0.38, 0, 1);
    // 先平滑回落扫过门窗/家具基准面，再随家具浮现稳步回升
    const wave = Math.sin(u * Math.PI) ** 2;
    scanYM = THREE.MathUtils.lerp(maxHeightM, 0.42, wave * 0.64);
  } else {
    const u = clamp((p - 0.76) / 0.13, 0, 1);
    scanYM = THREE.MathUtils.lerp(maxHeightM, maxHeightM + 0.28, smoothstep(0, 1, u));
  }
  return { visible: true, scanYM, envelope, floorSweep: 0, sweepPhase: 0 };
}

function buildPerimeterRibbonGeometry(widthM: number, depthM: number, bandHeightM: number): THREE.BufferGeometry {
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  // 4 面闭合外轮廓柔光纱（顶边在 y = 0，底边在 y = -bandHeightM）
  const corners: Array<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
    [-hw, -hd],
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const totalPerim = (widthM + depthM) * 2;
  let distAcc = 0;

  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i];
    const [x1, z1] = corners[i + 1];
    const segLen = Math.hypot(x1 - x0, z1 - z0);
    const u0 = distAcc / totalPerim;
    const u1 = (distAcc + segLen) / totalPerim;
    distAcc += segLen;

    const base = positions.length / 3;
    positions.push(
      x0, -bandHeightM, z0,
      x1, -bandHeightM, z1,
      x1, 0, z1,
      x0, 0, z0
    );
    uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 构建 2D→3D「建筑光学扫光（Optical Architectural Sweep）」组件（#553）：
 * - 先以香槟光芯掠过 2D 图纸，再化作羽化光学扫光面随墙体生长前沿升起；
 * - 暗夜暖香槟金（加色柔光）/ 日间冰丝白（常规混合），无硬边方框、无模数灰点；
 * - 100% 建成后平滑消隐零残留，完整 dispose()。
 */
export function createLaserScanlineController(
  boundsMm: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    depth: number;
    centerX: number;
    centerY: number;
  },
  maxWallHeightMm = 2720
): LaserScanlineController {
  const root = new THREE.Group();
  root.name = 'laser_scanline_root';
  root.visible = false;

  const padM = 0.34;
  const scanW = Math.max(2, mm(boundsMm.width) + padM * 2);
  const scanD = Math.max(2, mm(boundsMm.depth) + padM * 2);
  const cxM = mm(boundsMm.centerX);
  const czM = mm(boundsMm.centerY);
  const maxHeightM = Math.max(1.8, mm(maxWallHeightMm) + 0.08);
  const curtainHeightM = 0.22;
  const shortSide = Math.min(scanW, scanD);

  const planeGeo = new THREE.PlaneGeometry(scanW, scanD);
  planeGeo.rotateX(-Math.PI * 0.5);

  const planeMat = new THREE.ShaderMaterial({
    vertexShader: SWEEP_PLANE_VERT,
    fragmentShader: SWEEP_PLANE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uSweepPhase: { value: 0 },
      uFloorSweep: { value: 0 },
      uAspect: { value: new THREE.Vector2(scanW / shortSide, scanD / shortSide) },
      uCoreColor: { value: new THREE.Color(OPTICAL_SWEEP_COLORS.dark.core) },
      uGlowColor: { value: new THREE.Color(OPTICAL_SWEEP_COLORS.dark.glow) },
    },
  });

  const planeMesh = new THREE.Mesh(planeGeo, planeMat);
  planeMesh.name = 'laser_scan_plane';
  planeMesh.position.set(cxM, 0, czM);
  planeMesh.renderOrder = 11;
  root.add(planeMesh);

  const curtainGeo = buildPerimeterRibbonGeometry(scanW, scanD, curtainHeightM);
  const curtainMat = new THREE.ShaderMaterial({
    vertexShader: SWEEP_PLANE_VERT,
    fragmentShader: SWEEP_VEIL_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uCoreColor: { value: new THREE.Color(OPTICAL_SWEEP_COLORS.dark.core) },
      uGlowColor: { value: new THREE.Color(OPTICAL_SWEEP_COLORS.dark.glow) },
    },
  });

  const curtainMesh = new THREE.Mesh(curtainGeo, curtainMat);
  curtainMesh.name = 'laser_scan_curtain';
  curtainMesh.position.set(cxM, 0, czM);
  curtainMesh.renderOrder = 11;
  root.add(curtainMesh);

  let state: LaserScanlineState = {
    visible: false,
    scanYM: 0,
    intensity: 0,
  };
  let lastDark: boolean | null = null;

  const applyThemeLook = (isDark: boolean) => {
    if (lastDark === isDark) return;
    lastDark = isDark;
    const colors = isDark ? OPTICAL_SWEEP_COLORS.dark : OPTICAL_SWEEP_COLORS.light;
    const blending = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
    for (const mat of [planeMat, curtainMat]) {
      mat.uniforms.uCoreColor.value.setHex(colors.core);
      mat.uniforms.uGlowColor.value.setHex(colors.glow);
      mat.blending = blending;
    }
  };

  const applyVisibility = (visible: boolean, scanYM: number, intensity: number, floorSweep = 0) => {
    state = { visible, scanYM, intensity };
    root.visible = visible;
    planeMesh.position.y = scanYM;
    curtainMesh.position.y = scanYM;
    curtainMesh.visible = visible && floorSweep < 0.5;
    planeMat.uniforms.uIntensity.value = visible ? intensity : 0;
    curtainMat.uniforms.uIntensity.value = visible && floorSweep < 0.5 ? intensity * 0.6 : 0;
  };

  return {
    root,
    update(rawProgress: number, theme: StudioTheme, elapsedSec = 0): LaserScanlineState {
      const p = clamp(rawProgress, 0, 1);
      const sample = sampleOpticalSweep(p, maxHeightM);
      if (!sample.visible) {
        applyVisibility(false, 0, 0);
        return state;
      }

      const isDark = theme === 'night' || theme === 'sunset';
      applyThemeLook(isDark);
      const themeGain = isDark ? 0.82 : 0.64;
      const intensity = sample.envelope * themeGain;

      planeMat.uniforms.uTime.value = elapsedSec + p * 6.0;
      planeMat.uniforms.uSweepPhase.value = sample.sweepPhase;
      planeMat.uniforms.uFloorSweep.value = sample.floorSweep;
      curtainMat.uniforms.uTime.value = elapsedSec + p * 6.0;

      applyVisibility(true, sample.scanYM, intensity, sample.floorSweep);
      return state;
    },
    hide() {
      applyVisibility(false, 0, 0);
    },
    getState() {
      return state;
    },
    dispose() {
      planeGeo.dispose();
      planeMat.dispose();
      curtainGeo.dispose();
      curtainMat.dispose();
      root.clear();
    },
  };
}

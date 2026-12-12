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
  /** 按连续进度 p (0..1) 与主题更新暖香槟/玉青全息激光扫描前沿（100% 建成后平滑消隐零残留） */
  update: (progress: number, theme: StudioTheme, elapsedSec?: number) => LaserScanlineState;
  hide: () => void;
  getState: () => LaserScanlineState;
  dispose: () => void;
}

const LASER_PLANE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const LASER_PLANE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uChampagneColor;
uniform vec3 uJadeColor;
uniform float uSweepPhase;

void main() {
  // 建筑边界发丝级双色激光框（极细暖香槟主边 + 内侧玉青折射微晕）
  vec2 edgeDist = min( vUv, 1.0 - vUv );
  float minEdge = min( edgeDist.x, edgeDist.y );
  float perimeterCore = 1.0 - smoothstep(0.0004, max(0.002, fwidth(minEdge)), minEdge);
  float perimeterHalo = exp( -minEdge * 55.0 ) * 0.28;

  // 内部极克制建筑模数激光测绘格网与微扫描波前沿
  vec2 gridUv = fract( vUv * 12.0 );
  vec2 gridLine = min( gridUv, 1.0 - gridUv );
  float fineGrid = 1.0 - smoothstep(0.003, 0.022, min(gridLine.x, gridLine.y));
  float gridNodes = 1.0 - smoothstep(0.008, 0.055, length(gridLine));

  // 沿对角/纵轴缓缓游走的全息扫描激光前沿丝
  float wave = length((vUv - vec2(.42,.46)) * vec2(1.08,1.0)) - uSweepPhase;
  float sweepLine = exp(-abs(wave)*120.0) + 0.25*exp(-abs(wave+.045)*75.0);
  float softField = 0.04 + 0.38 * exp(-abs(wave)*14.0);

  vec3 edgeCol = mix( uChampagneColor, uJadeColor, 0.36 + 0.28 * sin( vUv.x * 6.2831 + uTime * 1.6 ) );
  vec3 gridCol = mix( uJadeColor, uChampagneColor, 0.45 );

  vec3 col = edgeCol * ( perimeterCore * 1.45 + perimeterHalo * 0.72 )
           + gridCol * ( fineGrid * 0.22 + gridNodes * 0.55 + sweepLine * 0.42 )
           + uJadeColor * softField * 0.32;

  float alpha = clamp(
    ( perimeterCore * 0.92 + perimeterHalo * 0.55 + fineGrid * 0.16 + gridNodes * 0.35 + sweepLine * 0.28 + softField * 0.18 ) * uIntensity,
    0.0,
    0.88
  );
  if ( alpha < 0.003 ) discard;
  gl_FragColor = vec4( col, alpha );
}
`;

const LASER_CURTAIN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const LASER_CURTAIN_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uIntensity;
uniform vec3 uChampagneColor;
uniform vec3 uJadeColor;

void main() {
  // vUv.y = 1.0 为激光扫描前沿顶边（锐利高亮），向下 220mm 柔和羽化消散
  float topEdge = pow( smoothstep( 0.78, 1.0, vUv.y ), 2.2 );
  float bodyTail = pow( clamp( vUv.y, 0.0, 1.0 ), 3.2 ) * 0.46;
  float shimmer = 0.72 + 0.12 * sin( vUv.x * 12.566 - uTime * 1.6 );

  vec3 col = mix( uJadeColor, uChampagneColor, smoothstep( 0.42, 0.98, vUv.y ) ) * shimmer;
  float alpha = clamp( ( topEdge * 0.95 + bodyTail ) * uIntensity, 0.0, 0.85 );
  if ( alpha < 0.003 ) discard;
  gl_FragColor = vec4( col, alpha );
}
`;

export function wallRise(progress: number, exterior: boolean, wave: number) {
  const start = (exterior ? 0.17 : 0.225) + wave * 0.043;
  return smoothstep(start, start + 0.11, progress);
}

function buildPerimeterRibbonGeometry(widthM: number, depthM: number, bandHeightM: number): THREE.BufferGeometry {
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;
  // 4 面闭合外轮廓激光带（顶边在 y = 0，底边在 y = -bandHeightM）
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
 * 构建 2D→3D「激光全息扫描升起（Laser Scanline Blueprint Morph）」组件：
 * - 随 heroProgress / enter3D 进度沿建筑生长前沿自下而上精准扫过；
 * - 极细暖香槟金 + 玉青双色激光扫描带与外廓垂幕，100% 建成后平滑消隐零残留，完整 dispose()。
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

  const planeGeo = new THREE.PlaneGeometry(scanW, scanD);
  planeGeo.rotateX(-Math.PI * 0.5);

  const planeMat = new THREE.ShaderMaterial({
    vertexShader: LASER_PLANE_VERT,
    fragmentShader: LASER_PLANE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uChampagneColor: { value: new THREE.Color(0xf6cf92) },
      uJadeColor: { value: new THREE.Color(0x3be8c8) },
      uSweepPhase: { value: 0 },
    },
  });

  const planeMesh = new THREE.Mesh(planeGeo, planeMat);
  planeMesh.name = 'laser_scan_plane';
  planeMesh.position.set(cxM, 0, czM);
  planeMesh.renderOrder = 9;
  root.add(planeMesh);

  const curtainGeo = buildPerimeterRibbonGeometry(scanW, scanD, curtainHeightM);
  const curtainMat = new THREE.ShaderMaterial({
    vertexShader: LASER_CURTAIN_VERT,
    fragmentShader: LASER_CURTAIN_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uChampagneColor: { value: new THREE.Color(0xf6cf92) },
      uJadeColor: { value: new THREE.Color(0x3be8c8) },
    },
  });

  const curtainMesh = new THREE.Mesh(curtainGeo, curtainMat);
  curtainMesh.name = 'laser_scan_curtain';
  curtainMesh.position.set(cxM, 0, czM);
  curtainMesh.renderOrder = 9;
  root.add(curtainMesh);

  let state: LaserScanlineState = {
    visible: false,
    scanYM: 0,
    intensity: 0,
  };

  const applyVisibility = (visible: boolean, scanYM: number, intensity: number) => {
    state = { visible, scanYM, intensity };
    root.visible = visible;
    planeMesh.position.y = scanYM;
    curtainMesh.position.y = scanYM;
    planeMat.uniforms.uIntensity.value = visible ? intensity : 0;
    curtainMat.uniforms.uIntensity.value = visible ? intensity * 0.92 : 0;
  };

  return {
    root,
    update(rawProgress: number, theme: StudioTheme, elapsedSec = 0): LaserScanlineState {
      const p = clamp(rawProgress, 0, 1);

      // 在 p <= 0.16（纯 2D 阶段）或 p >= 0.90（建成收尾后）严格消隐，零残留
      const fadeIn = smoothstep(0.16, 0.22, p);
      const fadeOut = 1 - smoothstep(0.76, 0.89, p);
      const rawEnv = fadeIn * fadeOut;

      if (rawEnv <= 0.005 || p >= 0.92 || p <= 0.15) {
        applyVisibility(false, 0, 0);
        return state;
      }

      let scanYM: number;
      if (p <= 0.38) {
        const u = clamp((p - 0.16) / 0.22, 0, 1);
        const eased = u * u * (3 - 2 * u);
        scanYM = THREE.MathUtils.lerp(0.04, maxHeightM, eased);
      } else if (p <= 0.76) {
        const u = clamp((p - 0.38) / 0.38, 0, 1);
        // 先平滑回落扫过门窗/家具基准面，再随家具弹跳定型稳步上升
        const wave = Math.sin(u * Math.PI) ** 2;
        scanYM = THREE.MathUtils.lerp(maxHeightM, 0.42, wave * 0.64);
      } else {
        const u = clamp((p - 0.76) / 0.13, 0, 1);
        scanYM = THREE.MathUtils.lerp(maxHeightM, maxHeightM + 0.28, smoothstep(0, 1, u));
      }

      const isDark = theme === 'night' || theme === 'sunset';
      const themeGain = isDark ? 0.82 : 0.64;
      const intensity = rawEnv * themeGain;

      planeMat.uniforms.uTime.value = elapsedSec + p * 6.0;
      planeMat.uniforms.uSweepPhase.value = (p - 0.16) * 1.32;
      curtainMat.uniforms.uTime.value = elapsedSec + p * 6.0;

      if (isDark) {
        planeMat.uniforms.uChampagneColor.value.setHex(0xf6cf92);
        planeMat.uniforms.uJadeColor.value.setHex(0x3be8c8);
        curtainMat.uniforms.uChampagneColor.value.setHex(0xf6cf92);
        curtainMat.uniforms.uJadeColor.value.setHex(0x3be8c8);
      } else {
        // 日间微调更克制凝练的暖金与玉青，在明亮暖石灰底子上依然清晰高级
        planeMat.uniforms.uChampagneColor.value.setHex(0xd49a47);
        planeMat.uniforms.uJadeColor.value.setHex(0x14b8a6);
        curtainMat.uniforms.uChampagneColor.value.setHex(0xd49a47);
        curtainMat.uniforms.uJadeColor.value.setHex(0x14b8a6);
      }

      applyVisibility(true, scanYM, intensity);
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

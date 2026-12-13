import * as THREE from 'three';

/**
 * #550 单体特写「建筑全息投影基座」：替代旧版实心深色圆柱台。
 * - 投影盘：一张平面 Shader 绘制径向透光底晕 + 极细同心刻度环 + 外圈刻度 + 缓慢扫掠；
 * - 光束：LatheGeometry 开口截锥，自下而上淡出的微光体积，边缘略亮；
 * - 扫描环：一圈细环周期性自底向上掠过设备并淡出；
 * - 接触影：ShadowMaterial 仅输出阴影 alpha，透明画布上依然落地。
 * 夜间使用冰青 + 香槟金；日间（sunny / mist）换暖铜金 + 石墨，保证浅色背景上刻度清晰。
 */

export type HoloPalette = 'night' | 'day';

interface PaletteSpec {
  primary: number;
  accent: number;
  discOpacity: number;
  beamOpacity: number;
  ringOpacity: number;
  shadowOpacity: number;
}

export const HOLO_PALETTES: Readonly<Record<HoloPalette, PaletteSpec>> = {
  night: { primary: 0x8ee6ff, accent: 0xf1d3a1, discOpacity: 1, beamOpacity: 0.2, ringOpacity: 0.62, shadowOpacity: 0.22 },
  day: { primary: 0x8a5a26, accent: 0x3a3f47, discOpacity: 1.1, beamOpacity: 0.1, ringOpacity: 0.5, shadowOpacity: 0.16 },
};

const DISC_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const DISC_FRAG = /* glsl */ `
uniform vec3 uPrimary;
uniform vec3 uAccent;
uniform vec3 uCore;
uniform float uTime;
uniform float uOpacity;
uniform float uEnergy;
varying vec2 vUv;
const float TAU = 6.28318530718;

float hairline(float r, float r0, float w) {
  float aa = fwidth(r) * 1.25;
  return 1.0 - smoothstep(w, w + aa, abs(r - r0));
}

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x) / TAU + 0.5;

  // 柔和径向透光投影底晕（设备脚下）
  float pool = exp(-r * r * 7.5) * 0.34 * uEnergy;

  // 极细同心刻度环
  float rings = hairline(r, 0.975, 0.0035) * 0.85
    + hairline(r, 0.9, 0.0025) * 0.55
    + hairline(r, 0.6, 0.002) * 0.4 * step(0.42, fract(a * 72.0 + uTime * 0.012))
    + hairline(r, 0.34, 0.0018) * 0.28;

  // 外圈精密刻度：120 等分短刻度，每 10 格一根长刻度
  float tickIdx = a * 120.0;
  float tickD = abs(fract(tickIdx + 0.5) - 0.5) / 120.0 * TAU * r;
  float isMajor = step(abs(fract(tickIdx / 10.0 + 0.05) - 0.05), 0.0501);
  float tickInner = mix(0.915, 0.9, isMajor);
  float tickOuter = mix(0.945, 0.962, isMajor);
  float tickBand = step(tickInner, r) * step(r, tickOuter);
  float aaT = fwidth(tickD) * 1.25;
  float ticks = tickBand * (1.0 - smoothstep(0.0022, 0.0022 + aaT, tickD)) * mix(0.42, 0.85, isMajor);

  // 缓慢扫掠（约 14s 一周），仅在刻度区间内极轻掠过
  float sweep = pow(fract(a - uTime / 14.0), 9.0) * smoothstep(0.32, 0.6, r) * smoothstep(1.0, 0.86, r) * 0.16;

  float edge = smoothstep(1.0, 0.965, r);
  vec3 col = uPrimary * (rings + ticks * (1.0 - isMajor) + sweep * 0.65) + uAccent * (ticks * isMajor + sweep * 0.35) + uCore * pool;
  float alpha = (rings + ticks + sweep + pool) * edge * uOpacity;
  gl_FragColor = vec4(col / max(rings + ticks + sweep + pool, 1e-3), clamp(alpha, 0.0, 1.0));
}
`;

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying float vFacing;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 n = normalize(normalMatrix * normal);
  vFacing = abs(dot(n, normalize(-mv.xyz)));
  gl_Position = projectionMatrix * mv;
}
`;

const BEAM_FRAG = /* glsl */ `
uniform vec3 uPrimary;
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;
varying float vFacing;
void main() {
  float rise = pow(1.0 - vUv.y, 2.4);
  float rim = pow(1.0 - vFacing, 1.6);
  float shimmer = 0.88 + 0.12 * sin(vUv.x * 6.28318 * 3.0 + uTime * 0.6);
  float alpha = rise * (0.25 + rim * 0.75) * shimmer * uOpacity;
  gl_FragColor = vec4(uPrimary, alpha);
}
`;

export interface ShowcaseHoloPedestal {
  root: THREE.Group;
  setPalette: (palette: HoloPalette) => void;
  setAccent: (hex: string) => void;
  setActive: (active: boolean) => void;
  /** 依据设备展示跨度调整基座直径（汽车等宽体） */
  setFootprint: (radius: number) => void;
  /** 触发一次自底向上的扫描微环 */
  scan: () => void;
  update: (dtSec: number, elapsedSec: number) => void;
  getPalette: () => HoloPalette;
  dispose: () => void;
}

const SCAN_DURATION_SEC = 2.4;
const SCAN_IDLE_SEC = 3.6;
/** 默认投影盘半径（舞台世界单位，设备归一化跨度约 0.92~1.12） */
export const HOLO_BASE_RADIUS = 0.94;

export function createShowcaseHoloPedestal(initialPalette: HoloPalette = 'night'): ShowcaseHoloPedestal {
  const root = new THREE.Group();
  root.name = 'showcase_holo_pedestal';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const discGeo = new THREE.PlaneGeometry(2, 2);
  discGeo.rotateX(-Math.PI * 0.5);
  const discMat = new THREE.ShaderMaterial({
    uniforms: {
      uPrimary: { value: new THREE.Color() },
      uAccent: { value: new THREE.Color() },
      uCore: { value: new THREE.Color() },
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uEnergy: { value: 1 },
    },
    vertexShader: DISC_VERT,
    fragmentShader: DISC_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.name = 'showcase_holo_disc';
  disc.position.y = 0.002;
  disc.renderOrder = 1;

  // 开口截锥光束：LatheGeometry 轮廓自底部 0.7R 收至顶部 0.62R
  const beamGeo = new THREE.LatheGeometry([new THREE.Vector2(0.7, 0), new THREE.Vector2(0.62, 1.25)], 72);
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uPrimary: { value: new THREE.Color() }, uTime: { value: 0 }, uOpacity: { value: 0.15 } },
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.name = 'showcase_holo_beam';
  beam.renderOrder = 3;

  const scanGeo = new THREE.RingGeometry(0.985, 1, 96);
  scanGeo.rotateX(-Math.PI * 0.5);
  const scanMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const scanRing = new THREE.Mesh(scanGeo, scanMat);
  scanRing.name = 'showcase_holo_scan_ring';
  scanRing.renderOrder = 4;

  const shadowGeo = new THREE.PlaneGeometry(2.4, 2.4);
  shadowGeo.rotateX(-Math.PI * 0.5);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.2, depthWrite: false });
  const shadowCatcher = new THREE.Mesh(shadowGeo, shadowMat);
  shadowCatcher.name = 'showcase_holo_contact_shadow';
  shadowCatcher.position.y = 0.001;
  shadowCatcher.receiveShadow = true;
  shadowCatcher.renderOrder = 0;

  geos.push(discGeo, beamGeo, scanGeo, shadowGeo);
  mats.push(discMat, beamMat, scanMat, shadowMat);
  root.add(shadowCatcher, disc, beam, scanRing);

  let palette: HoloPalette = initialPalette;
  let spec = HOLO_PALETTES[palette];
  const accentColor = new THREE.Color(0xf1d3a1);
  let active = true;
  let energy = 1;
  let scanT = 0;
  let idleT = 0;

  const applyPalette = () => {
    spec = HOLO_PALETTES[palette];
    discMat.uniforms.uPrimary.value.setHex(spec.primary);
    discMat.uniforms.uAccent.value.setHex(spec.accent);
    discMat.uniforms.uCore.value.setHex(spec.primary).lerp(accentColor, 0.35);
    discMat.uniforms.uOpacity.value = spec.discOpacity;
    beamMat.uniforms.uPrimary.value.setHex(spec.primary);
    scanMat.color.setHex(spec.primary);
    shadowMat.opacity = spec.shadowOpacity;
  };
  applyPalette();

  const setFootprint = (radius: number) => {
    const s = Math.max(0.6, radius);
    root.scale.set(s, 1, s);
  };
  setFootprint(HOLO_BASE_RADIUS);

  return {
    root,
    setPalette(next) {
      if (next === palette) return;
      palette = next;
      applyPalette();
    },
    setAccent(hex) {
      accentColor.set(hex);
      applyPalette();
    },
    setActive(next) {
      active = next;
    },
    setFootprint,
    scan() {
      scanT = SCAN_DURATION_SEC;
      idleT = 0;
    },
    update(dtSec, elapsedSec) {
      energy += ((active ? 1 : 0.62) - energy) * Math.min(1, dtSec * 4);
      discMat.uniforms.uTime.value = elapsedSec;
      discMat.uniforms.uEnergy.value = energy;
      beamMat.uniforms.uTime.value = elapsedSec;
      beamMat.uniforms.uOpacity.value = spec.beamOpacity * (0.55 + energy * 0.45);

      if (scanT <= 0) {
        idleT += dtSec;
        if (idleT >= SCAN_IDLE_SEC) {
          scanT = SCAN_DURATION_SEC;
          idleT = 0;
        }
      }
      if (scanT > 0) {
        scanT = Math.max(0, scanT - dtSec);
        const k = 1 - scanT / SCAN_DURATION_SEC;
        const ease = 1 - Math.pow(1 - k, 2);
        // 环沿光束轮廓上升：底部 0.7 → 顶部 0.62（相对 BASE 半径），高度 0 → 1.1
        const radius = 0.7 - 0.08 * (ease * 1.1) / 1.25;
        scanRing.position.y = ease * 1.1;
        scanRing.scale.set(radius, 1, radius);
        scanMat.opacity = spec.ringOpacity * Math.sin(Math.PI * k) * (0.6 + energy * 0.4);
      } else {
        scanMat.opacity = 0;
      }
    },
    getPalette: () => palette,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      root.clear();
    },
  };
}

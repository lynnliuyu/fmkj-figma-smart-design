import * as THREE from 'three';
import { clamp, smoothstep } from '../core/geometryUtils';
import type { StudioTheme, WeatherType } from '../core/types';

export interface PhysicalSolarLighting {
  sunDir: THREE.Vector3; elevationDeg: number; azimuthDeg: number; isNightLunar: boolean;
  keyColor: THREE.Color; keyIntensity: number;
  hemiSkyColor: THREE.Color; hemiGroundColor: THREE.Color; hemiIntensity: number;
  fillColor: THREE.Color; fillIntensity: number;
  rimColor: THREE.Color; rimIntensity: number;
  shadowOpacity: number; exposure: number; envIntensity: number;
  beamColorHex: number; beamIntensity: number; weatherFactor: number; indoorWarmBalance: number;
  backdropZenithColor: THREE.Color; backdropHorizonColor: THREE.Color;
  backdropFloorColor: THREE.Color; backdropHaloColor: THREE.Color;
  backdropHaloStrength: number; backdropVignetteStrength: number;
}

export function defaultSolarHourForTheme(theme: StudioTheme): number {
  return theme === 'mist' ? 7.5 : theme === 'sunny' ? 13.2 : theme === 'sunset' ? 17.75 : 22.0;
}

export function themeFromSolarHour(hour: number): StudioTheme {
  const h = ((hour % 24) + 24) % 24;
  return h >= 6.0 && h < 8.8 ? 'mist' : h >= 8.8 && h < 16.4 ? 'sunny' : h >= 16.4 && h < 19.3 ? 'sunset' : 'night';
}

export function formatSolarHour(hour: number): string {
  const w = ((hour % 24) + 24) % 24, hh = Math.floor(w), mm = Math.round((w - hh) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

type KfTuple = readonly [
  hour: number, keyHex: number, keyI: number, hemiSky: number, hemiGnd: number, hemiI: number,
  fillHex: number, fillI: number, rimHex: number, rimI: number, beamHex: number, beamI: number,
  shadowOp: number, exposure: number, envI: number, warmBal: number,
  bdZen: number, bdHor: number, bdFlr: number, bdHalo: number, bdHaloStr: number, bdVig: number,
];

const MOON_ROW: KfTuple = [
  0, 0x8eb4ea, 0.16, 0x7da4de, 0xffd1a3, 0.055, 0xffd5aa, 0.145, 0x8ab8ff, 0.60, 0x9ab8e4, 0.0,
  0.78, 1.01, 0.048, 1.0, 0x05070d, 0x131e32, 0x060910, 0x263b5c, 0.44, 0.34,
];

const KF_ROWS: readonly KfTuple[] = [
  MOON_ROW,
  [5.2, 0xb0c8e8, 0.2, 0x8faad2, 0xdfbaa0, 0.1, 0xebd0b8, 0.16, 0xbad0f0, 0.46, 0xc8d8ec, 0.1, 0.66, 0.96, 0.085, 0.88, 0x0d1526, 0x2a3b56, 0x101824, 0x5c7596, 0.4, 0.3],
  [6.4, 0xffd39e, 1.88, 0xb7d4f2, 0x7d6f64, 0.36, 0xc2d8ee, 0.19, 0xffe4c0, 0.36, 0xffd699, 0.92, 0.58, 0.98, 0.23, 0.5, 0x9cb9d6, 0xdfd3c4, 0xabb8c6, 0xffe2b8, 0.56, 0.14],
  [7.5, 0xffe3bd, 2.38, 0xc8ddf4, 0x6f6861, 0.44, 0xc2d6ee, 0.19, 0xfff0da, 0.3, 0xffe0ac, 0.88, 0.54, 0.98, 0.3, 0.32, 0xb2c9e0, 0xe6e0d6, 0xbcc5cf, 0xffead0, 0.48, 0.13],
  [9.8, 0xfff0d4, 3.04, 0xc2daf8, 0x726a62, 0.39, 0xc4d4e8, 0.13, 0xfff6e4, 0.28, 0xffdc8a, 1.08, 0.64, 0.94, 0.29, 0.15, 0xc4d7ec, 0xf1efe9, 0xd1cec7, 0xfff6e2, 0.42, 0.11],
  [13.0, 0xfff4e0, 3.12, 0xc6ddfa, 0x7d756b, 0.41, 0xcbd8e8, 0.12, 0xffffff, 0.25, 0xffe092, 1.02, 0.65, 0.95, 0.3, 0.13, 0xc8daf0, 0xf5f3ed, 0xd6d3cc, 0xfff8e8, 0.38, 0.1],
  [15.6, 0xffd9a0, 2.78, 0xbcd0ea, 0x7e6855, 0.44, 0xc0d2e8, 0.17, 0xffe2b4, 0.31, 0xffcd82, 0.92, 0.58, 0.98, 0.3, 0.28, 0x8fa3bd, 0xeadacc, 0xa49c94, 0xffdca8, 0.48, 0.14],
  [16.9, 0xffb866, 2.82, 0x8faed6, 0x7a563e, 0.4, 0x8caad4, 0.21, 0xffc176, 0.38, 0xffb357, 1.04, 0.62, 0.98, 0.24, 0.52, 0x26324c, 0xc47e57, 0x352a2e, 0xf8ad60, 0.68, 0.22],
  [17.75, 0xff943d, 2.98, 0x789bd0, 0x6b4733, 0.35, 0x7699ce, 0.22, 0xffab59, 0.42, 0xff9d3c, 1.15, 0.68, 1.0, 0.2, 0.74, 0x101526, 0xa85d42, 0x11101a, 0xf49848, 0.66, 0.28],
  [18.7, 0xd9845c, 0.88, 0x7892be, 0x94684e, 0.2, 0x9bb2d6, 0.19, 0xb29fc8, 0.4, 0xd8946c, 0.36, 0.7, 0.96, 0.12, 0.88, 0x0b101e, 0x46323e, 0x10101a, 0xa6644c, 0.48, 0.32],
  [19.6, 0x92add6, 0.22, 0x7c9ac8, 0xd4a984, 0.095, 0xf0c9a2, 0.16, 0x94b4e8, 0.5, 0xa6bcd8, 0.06, 0.74, 0.97, 0.07, 0.96, 0x070b15, 0x19253a, 0x080c15, 0x344a6c, 0.44, 0.34],
  [21.5, ...MOON_ROW.slice(1)] as unknown as KfTuple,
  [24, ...MOON_ROW.slice(1)] as unknown as KfTuple,
];

const _tmpColor = new THREE.Color(), _beamColor = new THREE.Color();
const lerpNum = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpHex = (dst: THREE.Color, a: number, b: number, t: number) => dst.setHex(a).lerp(_tmpColor.setHex(b), t);

export function createPhysicalSolarLightingScratch(): PhysicalSolarLighting {
  return {
    sunDir: new THREE.Vector3(0, 1, 0), elevationDeg: 0, azimuthDeg: 0, isNightLunar: false,
    keyColor: new THREE.Color(), keyIntensity: 0,
    hemiSkyColor: new THREE.Color(), hemiGroundColor: new THREE.Color(), hemiIntensity: 0,
    fillColor: new THREE.Color(), fillIntensity: 0, rimColor: new THREE.Color(), rimIntensity: 0,
    shadowOpacity: 0, exposure: 1, envIntensity: 0, beamColorHex: 0xffffff, beamIntensity: 0, weatherFactor: 1, indoorWarmBalance: 1,
    backdropZenithColor: new THREE.Color(0x05070d), backdropHorizonColor: new THREE.Color(0x131e32),
    backdropFloorColor: new THREE.Color(0x060910), backdropHaloColor: new THREE.Color(0x263b5c),
    backdropHaloStrength: 0.48, backdropVignetteStrength: 0.34,
  };
}

export function computePhysicalSolarLighting(solarHour: number, weather: WeatherType, out?: PhysicalSolarLighting): PhysicalSolarLighting {
  const res = out ?? createPhysicalSolarLightingScratch();
  const h = ((solarHour % 24) + 24) % 24;
  let a = KF_ROWS[0], b = KF_ROWS[KF_ROWS.length - 1];
  for (let i = 0; i < KF_ROWS.length - 1; i++) {
    if (h >= KF_ROWS[i][0] && h <= KF_ROWS[i + 1][0]) { a = KF_ROWS[i]; b = KF_ROWS[i + 1]; break; }
  }
  const t = smoothstep(0, 1, (h - a[0]) / Math.max(0.001, b[0] - a[0]));

  const isNightLunar = h < 5.8 || h >= 19.0;
  let azimuthDeg: number, elevationDeg: number;
  if (!isNightLunar) {
    const dp = clamp((h - 5.8) / 13.2, 0, 1);
    azimuthDeg = lerpNum(82, 274, clamp(dp - 0.13 * Math.sin(dp * Math.PI * 2), 0, 1));
    elevationDeg = 9.5 + Math.pow(Math.sin(dp * Math.PI), 1.22) * 51.5;
  } else {
    const np = clamp(h >= 19.0 ? (h - 19.0) / 10.8 : (h + 5.0) / 10.8, 0, 1);
    azimuthDeg = lerpNum(54, 126, np);
    elevationDeg = 32 + Math.sin(np * Math.PI) * 10;
  }

  const azRad = THREE.MathUtils.degToRad(azimuthDeg), elRad = THREE.MathUtils.degToRad(elevationDeg), cosEl = Math.cos(elRad);
  res.sunDir.set(Math.sin(azRad) * cosEl, Math.sin(elRad), -Math.cos(azRad) * cosEl).normalize();

  lerpHex(res.keyColor, a[1], b[1], t); lerpHex(res.hemiSkyColor, a[3], b[3], t);
  lerpHex(res.hemiGroundColor, a[4], b[4], t); lerpHex(res.fillColor, a[6], b[6], t);
  lerpHex(res.rimColor, a[8], b[8], t); lerpHex(_beamColor, a[10], b[10], t);
  lerpHex(res.backdropZenithColor, a[16], b[16], t); lerpHex(res.backdropHorizonColor, a[17], b[17], t);
  lerpHex(res.backdropFloorColor, a[18], b[18], t); lerpHex(res.backdropHaloColor, a[19], b[19], t);

  let keyI = lerpNum(a[2], b[2], t), hemiI = lerpNum(a[5], b[5], t), fillI = lerpNum(a[7], b[7], t);
  let shadowOp = lerpNum(a[12], b[12], t), exposure = lerpNum(a[13], b[13], t), envI = lerpNum(a[14], b[14], t);
  let haloStr = lerpNum(a[20], b[20], t), vigStr = lerpNum(a[21], b[21], t), weatherFactor = 1.0;

  if (weather === 'cloudy') {
    keyI *= 0.48; hemiI *= 1.15; fillI *= 1.1; shadowOp *= 0.58; weatherFactor = 0.26; haloStr *= 0.45;
    res.keyColor.lerp(_tmpColor.setHex(0xd6dae0), 0.36); res.hemiSkyColor.lerp(_tmpColor.setHex(0xa8b0ba), 0.32);
    res.backdropZenithColor.lerp(_tmpColor.setHex(0x6d7785), isNightLunar ? 0.14 : 0.34);
    res.backdropHorizonColor.lerp(_tmpColor.setHex(0xc4cbd3), isNightLunar ? 0.12 : 0.38);
    res.backdropFloorColor.lerp(_tmpColor.setHex(0x88919c), isNightLunar ? 0.12 : 0.34);
  } else if (weather === 'rain') {
    keyI *= 0.32; hemiI *= 0.92; fillI *= 0.95; shadowOp *= 0.44; exposure *= 0.95; envI *= 1.12; weatherFactor = 0.1; haloStr *= 0.34;
    vigStr = clamp(vigStr + 0.08, 0.1, 0.52);
    res.keyColor.lerp(_tmpColor.setHex(0x9aa4b2), 0.45); res.hemiSkyColor.lerp(_tmpColor.setHex(0x5f6b7d), 0.45);
    res.backdropZenithColor.lerp(_tmpColor.setHex(0x1e2a3b), isNightLunar ? 0.35 : 0.48);
    res.backdropHorizonColor.lerp(_tmpColor.setHex(0x526478), isNightLunar ? 0.22 : 0.46);
    res.backdropFloorColor.lerp(_tmpColor.setHex(0x283546), isNightLunar ? 0.3 : 0.44);
  } else if (weather === 'snow') {
    keyI *= 0.46; hemiI *= 1.22; fillI *= 1.18; shadowOp *= 0.52; weatherFactor = 0.18; haloStr *= 0.55;
    res.keyColor.lerp(_tmpColor.setHex(0xedf1f7), 0.42); res.hemiSkyColor.lerp(_tmpColor.setHex(0xd8e0ea), 0.35);
    res.hemiGroundColor.lerp(_tmpColor.setHex(0x90969e), 0.35);
    res.backdropZenithColor.lerp(_tmpColor.setHex(0x9fb0c4), isNightLunar ? 0.16 : 0.38);
    res.backdropHorizonColor.lerp(_tmpColor.setHex(0xe5ecf4), isNightLunar ? 0.12 : 0.46);
    res.backdropFloorColor.lerp(_tmpColor.setHex(0xbcc8d6), isNightLunar ? 0.12 : 0.42);
  }

  res.elevationDeg = elevationDeg; res.azimuthDeg = azimuthDeg; res.isNightLunar = isNightLunar;
  res.keyIntensity = keyI; res.hemiIntensity = hemiI; res.fillIntensity = fillI;
  res.rimIntensity = lerpNum(a[9], b[9], t); res.beamIntensity = lerpNum(a[11], b[11], t);
  res.shadowOpacity = shadowOp; res.exposure = exposure; res.envIntensity = envI;
  res.beamColorHex = _beamColor.getHex(); res.weatherFactor = weatherFactor;
  res.indoorWarmBalance = lerpNum(a[15], b[15], t); res.backdropHaloStrength = haloStr; res.backdropVignetteStrength = vigStr;
  return res;
}

const VOLUMETRIC_SHAFT_VERT = `attribute float aLayerWeight;
varying vec2 vUv; varying vec3 vViewNormal, vViewDir; varying float vLayerWeight;
void main() {
  vUv = uv; vLayerWeight = aLayerWeight;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal); vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}`;

const VOLUMETRIC_SHAFT_FRAG = `uniform vec3 uColor;
uniform float uOpacity, uPaneCount, uTime, uWarmShift;
varying vec2 vUv; varying vec3 vViewNormal, vViewDir; varying float vLayerWeight;
void main() {
  if (uOpacity <= 0.002) discard;
  float fresnelSoft = smoothstep(0.04, 0.46, abs(dot(normalize(vViewNormal), normalize(vViewDir))));
  float entrySoft = smoothstep(0.0, 0.075, vUv.y), tailFade = 1.0 - smoothstep(0.72, 1.0, vUv.y);
  float sideFeather = pow(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 1.18);
  float innerMask = smoothstep(0.06, 0.16, vUv.x) * smoothstep(0.06, 0.16, 1.0 - vUv.x);
  float pPhase = fract(vUv.x * max(1.0, uPaneCount));
  float mullionSoft = 1.0 - innerMask * (1.0 - smoothstep(0.015, 0.095, min(pPhase, 1.0 - pPhase))) * mix(0.54, 0.16, vUv.y);
  float airShimmer = 0.94 + 0.06 * sin(vUv.y * 8.5 - uTime * 0.42 + vUv.x * 5.2);
  float alpha = uOpacity * vLayerWeight * fresnelSoft * entrySoft * tailFade * exp(-vUv.y * 1.18) * sideFeather * mullionSoft * airShimmer;
  if (alpha <= 0.002) discard;
  vec3 coreTint = mix(uColor, vec3(1.0, 0.96, 0.84), 0.24 * (1.0 - vUv.y));
  vec3 warmTail = uColor * mix(vec3(1.02, 0.93, 0.74), vec3(1.08, 0.82, 0.56), uWarmShift);
  gl_FragColor = vec4(mix(coreTint, warmTail, smoothstep(0.12, 0.85, vUv.y)), alpha);
}`;

const SUNLIT_FLOOR_POOL_VERT = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const SUNLIT_FLOOR_POOL_FRAG = `uniform vec3 uColor;
uniform float uOpacity, uPaneCount, uHasTransom, uDayBoost;
varying vec2 vUv;
void main() {
  if (uOpacity <= 0.002) discard;
  float pX = mix(0.055, 0.14, vUv.y);
  float rectCore = smoothstep(0.0, pX, vUv.x) * smoothstep(0.0, pX, 1.0 - vUv.x) * smoothstep(0.0, 0.065, vUv.y) * (1.0 - smoothstep(0.76, 1.0, vUv.y));
  float innerMask = smoothstep(0.07, 0.15, vUv.x) * smoothstep(0.07, 0.15, 1.0 - vUv.x);
  float pPhase = fract(vUv.x * max(1.0, uPaneCount)), mW = mix(0.024, 0.058, vUv.y);
  float mullionMask = 1.0 - innerMask * (1.0 - smoothstep(mW * 0.4, mW * 1.85, min(pPhase, 1.0 - pPhase))) * mix(0.66, 0.28, vUv.y);
  float transomMask = uHasTransom > 0.5 ? 1.0 - (1.0 - smoothstep(0.014, 0.052, abs(vUv.y - 0.56))) * 0.42 : 1.0;
  float softHalo = smoothstep(0.0, 0.24, vUv.x) * smoothstep(0.0, 0.24, 1.0 - vUv.x) * smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.65, 1.0, vUv.y)) * 0.28;
  float alpha = clamp(uOpacity * (rectCore * mullionMask * transomMask * 0.92 + softHalo) * mix(1.0, 0.48, smoothstep(0.2, 0.96, vUv.y)), 0.0, 0.95);
  if (alpha <= 0.002) discard;
  vec3 hotCore = mix(uColor, mix(uColor, vec3(1.0, 0.91, 0.64), 0.34), uDayBoost);
  gl_FragColor = vec4(mix(uColor, hotCore, clamp(rectCore * (1.0 - vUv.y * 0.35), 0.0, 1.0)), alpha);
}`;

export function createVolumetricSunShaftGeometry(): THREE.BufferGeometry {
  const layerWeights = [0.64, 1.0, 0.78, 0.54], uvs = new Float32Array(32), weights = new Float32Array(16), indices: number[] = [];
  for (let q = 0; q < 4; q++) {
    const v = q * 4, u = v * 2;
    uvs.set([0, 0, 1, 0, 0, 1, 1, 1], u);
    weights.fill(layerWeights[q], v, v + 4);
    indices.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(48), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(48), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aLayerWeight', new THREE.BufferAttribute(weights, 1));
  geo.setIndex(indices);
  return geo;
}

const _shaftE1 = new THREE.Vector3(), _shaftE2 = new THREE.Vector3(), _shaftNorm = new THREE.Vector3();

function writeShaftQuad(
  pos: Float32Array, norm: Float32Array, qi: number,
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number, dx: number, dy: number, dz: number,
) {
  const b = qi * 12;
  pos[b] = ax; pos[b + 1] = ay; pos[b + 2] = az; pos[b + 3] = bx; pos[b + 4] = by; pos[b + 5] = bz;
  pos[b + 6] = cx; pos[b + 7] = cy; pos[b + 8] = cz; pos[b + 9] = dx; pos[b + 10] = dy; pos[b + 11] = dz;
  _shaftNorm.crossVectors(_shaftE1.set(bx - ax, by - ay, bz - az), _shaftE2.set(cx - ax, cy - ay, cz - az));
  if (_shaftNorm.lengthSq() < 1e-8) _shaftNorm.set(0, 1, 0); else _shaftNorm.normalize();
  for (let v = 0; v < 4; v++) { const ni = b + v * 3; norm[ni] = _shaftNorm.x; norm[ni + 1] = _shaftNorm.y; norm[ni + 2] = _shaftNorm.z; }
}

export interface VolumetricShaftLayout {
  halfOpenW: number; farHalfW: number; sillY: number; topY: number; floorY: number;
  wallInnerZ: number; nearZOffset: number; farZOffset: number; latSlope: number;
}

export function updateVolumetricSunShaftGeometry(geo: THREE.BufferGeometry, layout: VolumetricShaftLayout): void {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const posArr = posAttr.array as Float32Array, normArr = normAttr.array as Float32Array;
  const { halfOpenW, farHalfW, sillY, topY, floorY, wallInnerZ, nearZOffset, farZOffset, latSlope } = layout;
  const safeTopY = Math.max(sillY + 0.18, topY), spanH = safeTopY - sillY, z0 = wallInnerZ + 0.012, fY = floorY + 0.025;
  const layers: ReadonlyArray<[number, number, number, number]> = [
    [safeTopY, farZOffset, halfOpenW, farHalfW],
    [sillY + spanH * 0.66, nearZOffset + (farZOffset - nearZOffset) * 0.72, halfOpenW * 0.94, farHalfW * 0.95],
    [sillY + spanH * 0.34, nearZOffset + (farZOffset - nearZOffset) * 0.45, halfOpenW * 0.88, farHalfW * 0.9],
  ];
  layers.forEach(([y, zFar, w, fw], i) => {
    const xFar = zFar * latSlope;
    writeShaftQuad(posArr, normArr, i, -w, y, z0, w, y, z0, -fw + xFar, fY, wallInnerZ + zFar, fw + xFar, fY, wallInnerZ + zFar);
  });
  const zFar3 = farZOffset * 0.88, xFar3 = zFar3 * latSlope;
  writeShaftQuad(posArr, normArr, 3, 0, safeTopY, z0, 0, Math.max(fY + 0.06, sillY), z0, xFar3, fY + spanH * 0.26, wallInnerZ + zFar3, xFar3, fY, wallInnerZ + zFar3);
  posAttr.needsUpdate = true; normAttr.needsUpdate = true; geo.computeBoundingSphere();
}

export const createVolumetricSunShaftMaterial = (paneCount: number) =>
  new THREE.ShaderMaterial({
    vertexShader: VOLUMETRIC_SHAFT_VERT, fragmentShader: VOLUMETRIC_SHAFT_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uColor: { value: new THREE.Color(0xffcf88) }, uOpacity: { value: 0 }, uPaneCount: { value: paneCount }, uTime: { value: 0 }, uWarmShift: { value: 0 } },
  });

export const createSunlitFloorPoolMaterial = (paneCount: number, hasTransom: boolean) =>
  new THREE.ShaderMaterial({
    vertexShader: SUNLIT_FLOOR_POOL_VERT, fragmentShader: SUNLIT_FLOOR_POOL_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    uniforms: { uColor: { value: new THREE.Color(0xffcf88) }, uOpacity: { value: 0 }, uPaneCount: { value: paneCount }, uHasTransom: { value: hasTransom ? 1 : 0 }, uDayBoost: { value: 0.5 } },
  });

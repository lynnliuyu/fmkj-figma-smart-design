import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHoloHudRingShaderMaterial, OPTICAL_PALETTES } from '../assets/poweredFxShaders';

const STD_UV_VERT = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const NORMAL_FRESNEL_VERT = `varying vec2 vUv;
varying vec3 vNormalView, vViewDir;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}`;

function makeAdditiveShader(
  kind: string, vertexShader: string, fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>, opts?: { side?: THREE.Side; polygonOffsetFactor?: number },
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: opts?.side ?? THREE.DoubleSide, toneMapped: false,
    ...(opts?.polygonOffsetFactor !== undefined
      ? { polygonOffset: true, polygonOffsetFactor: opts.polygonOffsetFactor, polygonOffsetUnits: opts.polygonOffsetFactor }
      : {}),
  });
  mat.userData.vehicleShaderKind = kind;
  mat.userData.fxShaderKind = kind;
  return mat;
}

const HEADLAMP_GROUND_CARPET_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity; uniform vec3 uColor;
void main() {
  float fwd = clamp(vUv.y, 0.0, 1.0);
  float spread = mix(0.24, 0.92, pow(fwd, 0.72));
  float lat = abs(vUv.x * 2.0 - 1.0) / max(0.08, spread);
  float outerClip = smoothstep(1.0, 0.78, abs(vUv.x * 2.0 - 1.0));
  float latGauss = exp(-lat * lat * 2.65) * smoothstep(1.12, 0.25, lat);
  float nearPunch = exp(-fwd * 4.8) * exp(-lat * lat * 5.2) * 0.92;
  float midCarpet = smoothstep(0.0, 0.07, fwd) * pow(max(0.0, 1.0 - fwd), 1.85) * latGauss * 0.54;
  float farVeil = smoothstep(0.04, 0.22, fwd) * pow(max(0.0, 1.0 - fwd), 1.35) * exp(-lat * lat * 1.45) * 0.22;
  float energy = (nearPunch + midCarpet + farVeil) * outerClip * (0.96 + 0.04 * sin(uTime * 2.2 - fwd * 3.5));
  vec3 iceCore = mix(uColor, vec3(1.0), clamp(nearPunch * 0.85 + latGauss * (1.0 - fwd) * 0.35, 0.0, 1.0));
  float alpha = clamp(energy * uIntensity * 0.62, 0.0, 0.78);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(iceCore * (0.95 + nearPunch * 0.45), alpha);
}`;

const HEADLAMP_VOLUMETRIC_HAZE_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity; uniform vec3 uColor;
void main() {
  float fwd = clamp(vUv.y, 0.0, 1.0), lat = abs(vUv.x * 2.0 - 1.0);
  float edgeZero = smoothstep(1.0, 0.36, lat);
  float coreBeam = exp(-lat * lat * 5.6) * edgeZero, softVeil = exp(-lat * lat * 1.9) * edgeZero * 0.48;
  float axial = smoothstep(0.0, 0.06, fwd) * pow(max(0.0, 1.0 - fwd), 2.15);
  float energy = (coreBeam * 0.52 + softVeil * 0.34) * axial * (0.95 + 0.05 * sin(uTime * 2.6 - fwd * 4.2));
  vec3 col = mix(uColor, vec3(1.0), clamp(coreBeam * (1.0 - fwd * 0.65) * 0.72, 0.0, 1.0));
  float alpha = clamp(energy * uIntensity * 0.36, 0.0, 0.48);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const LAMP_APERTURE_BLOOM_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity; uniform vec3 uColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(vec2(p.x * 0.78, p.y * 1.15));
  if (r > 1.0) discard;
  float core = exp(-r * r * 11.5), halo = exp(-r * 3.4) * 0.46 * smoothstep(1.0, 0.62, r);
  float flare = exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 3.0) * 0.42 * smoothstep(1.0, 0.65, abs(p.x));
  vec3 col = mix(uColor, vec3(1.0), clamp(core * 1.15 + flare * 0.6, 0.0, 1.0));
  float alpha = clamp((core * 0.92 + halo + flare) * (0.94 + 0.06 * sin(uTime * 2.4)) * uIntensity * 0.68, 0.0, 0.92);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const TAILLIGHT_RUBY_SWEEP_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity; uniform vec3 uCoreColor, uRubyColor;
void main() {
  float distFromCenter = abs(vUv.x * 2.0 - 1.0), across = abs(vUv.y * 2.0 - 1.0);
  float endFade = smoothstep(1.0, 0.90, distFromCenter);
  float vertCore = exp(-across * across * 16.0), vertHalo = exp(-across * 4.6) * 0.55 * smoothstep(1.0, 0.55, across);
  float sweep1 = fract(distFromCenter * 0.95 - uTime * 0.68);
  float wave1 = smoothstep(0.0, 0.14, sweep1) * smoothstep(0.62, 0.16, sweep1);
  float crest1 = pow(max(0.0, 1.0 - abs(sweep1 - 0.16) * 7.5), 2.4);
  float energy = (0.48 + 0.58 * wave1 + 0.72 * crest1 + smoothstep(0.55, 0.92, distFromCenter) * 0.34) * endFade;
  vec3 col = mix(uRubyColor, uCoreColor, clamp(vertCore * (0.42 + 0.52 * crest1), 0.0, 1.0));
  float alpha = clamp((vertCore * 1.15 + vertHalo) * energy * uIntensity, 0.0, 0.96);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col * (1.05 + 0.35 * crest1), alpha);
}`;

const RUBY_FLOOR_WASH_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity; uniform vec3 uRubyColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(vec2(p.x * 0.85, p.y * 1.1));
  if (r > 1.0) discard;
  float pool = exp(-r * r * 3.8) * smoothstep(1.0, 0.35, r);
  float alpha = clamp(pool * (0.88 + 0.12 * sin(uTime * 1.8 - abs(p.x) * 2.6)) * uIntensity * 0.24, 0.0, 0.36);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uRubyColor, alpha);
}`;

const CABIN_INTERIOR_GLOW_FRAG = `varying vec2 vUv;
varying vec3 vNormalView, vViewDir;
uniform float uTime, uIntensity; uniform vec3 uCoreColor, uHaloColor;
void main() {
  float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
  float interiorBody = pow(clamp(ndv, 0.0, 1.0), 0.72), softRim = pow(1.0 - clamp(ndv, 0.0, 1.0), 1.8) * 0.36;
  float verticalGrad = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
  vec3 col = mix(uHaloColor, uCoreColor, clamp(interiorBody * 0.55 + (1.0 - vUv.y) * 0.25, 0.0, 1.0));
  float alpha = clamp((interiorBody * 0.44 + softRim) * verticalGrad * (0.88 + 0.12 * sin(uTime * 1.45 - vUv.y * 1.8)) * uIntensity * 0.58, 0.0, 0.62);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const WELCOME_PUDDLE_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity; uniform vec3 uCoreColor, uEdgeColor;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(vec2(p.x * 1.12, p.y * 0.92));
  if (r > 1.0) discard;
  float softCore = exp(-r * r * 4.2), softFalloff = exp(-r * r * 1.85) * smoothstep(1.0, 0.25, r);
  vec3 col = mix(uEdgeColor, uCoreColor, clamp(softCore * 0.85, 0.0, 1.0));
  float alpha = clamp((softCore * 0.42 + softFalloff * 0.34) * (0.94 + 0.06 * sin(uTime * 1.8)) * uIntensity * 0.42, 0.0, 0.48);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const EV_CABLE_PULSE_SHEATH_FRAG = `varying vec2 vUv;
varying vec3 vNormalView, vViewDir;
uniform float uTime, uIntensity, uSpeed, uPhase; uniform vec3 uCoreColor, uHaloColor;
void main() {
  float endFade = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
  float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
  float surfaceWrap = 0.58 + 0.42 * pow(1.0 - clamp(ndv, 0.0, 1.0), 1.45);
  float p1 = fract(vUv.x * 1.45 - uTime * uSpeed + uPhase);
  float tail1 = smoothstep(0.0, 0.06, p1) * smoothstep(0.46, 0.07, p1);
  float crest1 = pow(max(0.0, 1.0 - abs(p1 - 0.07) * 11.5), 2.8);
  float p2 = fract(vUv.x * 1.45 - uTime * uSpeed + uPhase + 0.52);
  float tail2 = smoothstep(0.0, 0.07, p2) * smoothstep(0.34, 0.08, p2) * 0.48;
  float crest2 = pow(max(0.0, 1.0 - abs(p2 - 0.08) * 13.0), 2.6) * 0.55;
  float wave = 0.06 + tail1 * 0.82 + crest1 * 1.38 + tail2 + crest2;
  float whiteMix = clamp(crest1 * 0.94 + crest2 * 0.72, 0.0, 1.0);
  vec3 col = mix(uHaloColor, uCoreColor, whiteMix) * (1.05 + 0.65 * whiteMix);
  float alpha = clamp(wave * surfaceWrap * endFade * uIntensity * 0.84, 0.0, 0.96);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export const createLuxuryHeadlampGroundShaderMaterial = (opts?: { color?: number; intensity?: number }) =>
  makeAdditiveShader('headlamp_cone', STD_UV_VERT, HEADLAMP_GROUND_CARPET_FRAG, {
    uTime: { value: 0 }, uColor: { value: new THREE.Color(opts?.color ?? 0xe8f6ff) }, uIntensity: { value: opts?.intensity ?? 0 },
  }, { polygonOffsetFactor: -3 });

export const createLuxuryHeadlampVolumetricShaderMaterial = (opts?: { color?: number; intensity?: number }) =>
  makeAdditiveShader('headlamp_cone', STD_UV_VERT, HEADLAMP_VOLUMETRIC_HAZE_FRAG, {
    uTime: { value: 0 }, uColor: { value: new THREE.Color(opts?.color ?? 0xe4f5ff) }, uIntensity: { value: opts?.intensity ?? 0 },
  });

export const createLampApertureBloomShaderMaterial = (opts?: { color?: number; intensity?: number }) =>
  makeAdditiveShader('headlamp_cone', STD_UV_VERT, LAMP_APERTURE_BLOOM_FRAG, {
    uTime: { value: 0 }, uColor: { value: new THREE.Color(opts?.color ?? 0xf0f9ff) }, uIntensity: { value: opts?.intensity ?? 0 },
  });

export const createRubyTaillightSweepShaderMaterial = (opts?: { coreColor?: number; rubyColor?: number; intensity?: number }) =>
  makeAdditiveShader('taillight_ruby_sweep', STD_UV_VERT, TAILLIGHT_RUBY_SWEEP_FRAG, {
    uTime: { value: 0 }, uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xffdde3) },
    uRubyColor: { value: new THREE.Color(opts?.rubyColor ?? 0xdc143c) }, uIntensity: { value: opts?.intensity ?? 0 },
  });

export const createRubyFloorWashShaderMaterial = (opts?: { rubyColor?: number; intensity?: number }) =>
  makeAdditiveShader('taillight_ruby_sweep', STD_UV_VERT, RUBY_FLOOR_WASH_FRAG, {
    uTime: { value: 0 }, uRubyColor: { value: new THREE.Color(opts?.rubyColor ?? 0xc81538) }, uIntensity: { value: opts?.intensity ?? 0 },
  }, { polygonOffsetFactor: -3 });

export const createCabinInteriorGlowShaderMaterial = (opts?: { coreColor?: number; haloColor?: number; intensity?: number }) =>
  makeAdditiveShader('cabin_interior_glow', NORMAL_FRESNEL_VERT, CABIN_INTERIOR_GLOW_FRAG, {
    uTime: { value: 0 }, uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xffe0ad) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0xd97d26) }, uIntensity: { value: opts?.intensity ?? 0 },
  }, { polygonOffsetFactor: -2 });

export const createWelcomePuddleShaderMaterial = (opts?: { coreColor?: number; edgeColor?: number; intensity?: number }) =>
  makeAdditiveShader('welcome_puddle', STD_UV_VERT, WELCOME_PUDDLE_FRAG, {
    uTime: { value: 0 }, uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xf3f7fb) },
    uEdgeColor: { value: new THREE.Color(opts?.edgeColor ?? 0xaec6dc) }, uIntensity: { value: opts?.intensity ?? 0 },
  }, { polygonOffsetFactor: -3 });

export const createEvCablePulseSheathShaderMaterial = (opts?: { coreColor?: number; haloColor?: number; speed?: number; phase?: number; intensity?: number }) =>
  makeAdditiveShader('ev_energy_flow', NORMAL_FRESNEL_VERT, EV_CABLE_PULSE_SHEATH_FRAG, {
    uTime: { value: 0 }, uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xf4fffc) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0x18d69c) },
    uIntensity: { value: opts?.intensity ?? 1.0 }, uSpeed: { value: opts?.speed ?? 0.58 }, uPhase: { value: opts?.phase ?? 0 },
  }, { side: THREE.FrontSide });

function makeGridGeo(rows: number, cols: number, fill: (r: number, c: number, vi: number, pos: Float32Array, uv: Float32Array) => void, withNormals = false) {
  const stride = cols + 1, positions = new Float32Array((rows + 1) * stride * 3), uvs = new Float32Array((rows + 1) * stride * 2), indices: number[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) fill(r, c, r * stride + c, positions, uvs);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const a = r * stride + c, d = (r + 1) * stride + c;
    indices.push(a, d, a + 1, a + 1, d, d + 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  if (withNormals) { geo.computeVertexNormals(); geo.computeBoundingBox(); }
  geo.computeBoundingSphere();
  return geo;
}

export function buildFeatheredBeamArchGeometry(lengthM: number, startW: number, endW: number, dropY: number, archRiseM = 0.09): THREE.BufferGeometry {
  return makeGridGeo(8, 12, (r, c, vi, pos, uv) => {
    const v = r / 8, u = c / 12, lat = u * 2 - 1;
    const w = startW + (endW - startW) * Math.pow(v, 0.85);
    pos[vi * 3] = lat * w * 0.5;
    pos[vi * 3 + 1] = -dropY * Math.pow(v, 0.92) + Math.cos(lat * Math.PI * 0.5) * archRiseM * (0.25 + 0.75 * v);
    pos[vi * 3 + 2] = v * lengthM;
    uv[vi * 2] = u; uv[vi * 2 + 1] = v;
  });
}

export function buildGroundLightCarpetGeometry(widthM: number, lengthM: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(widthM, lengthM, 1, 1).rotateX(-Math.PI * 0.5).translate(0, 0, lengthM * 0.5);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  uv.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

export function buildCurvedTaillightBarGeometry(spanW: number, heightM = 0.044, curveBackM = 0.055, segs = 28): THREE.BufferGeometry {
  const positions = new Float32Array((segs + 1) * 6), uvs = new Float32Array((segs + 1) * 4), indices: number[] = [];
  const halfH = heightM * 0.5;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs, t = u * 2 - 1, x = t * spanW * 0.5, z = t * t * curveBackM, vi = i * 2;
    positions.set([x, -halfH, z, x, halfH, z], vi * 3);
    uvs.set([u, 0, u, 1], vi * 2);
    if (i < segs) indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function buildCabinInnerShellGeometry(cabinW: number, cabinH: number, cabinD: number): THREE.BufferGeometry {
  const profiles: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 0.47, 0.49, 0.02], [0.28, 0.44, 0.46, 0.0], [0.62, 0.38, 0.40, -0.02],
    [0.88, 0.30, 0.30, -0.04], [0.97, 0.16, 0.18, -0.04], [1.0, 0.01, 0.02, -0.04],
  ];
  return makeGridGeo(5, 20, (r, c, vi, pos, uv) => {
    const [v, rxM, rzM, zB] = profiles[r], u = c / 20, ang = u * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    pos[vi * 3] = Math.sign(ca) * Math.pow(Math.abs(ca), 0.78) * cabinW * rxM;
    pos[vi * 3 + 1] = (v - 0.5) * cabinH;
    pos[vi * 3 + 2] = Math.sign(sa) * Math.pow(Math.abs(sa), 0.78) * cabinD * rzM + cabinD * zB;
    uv[vi * 2] = u; uv[vi * 2 + 1] = v;
  }, true);
}

export function applyCarCanopyPreconditionGlow(
  carModel: THREE.Object3D | undefined | null, mode: 'off' | 'heating' | 'cooling', strength: number, elapsedSec: number,
): void {
  const glassMat = carModel?.userData?.canopyGlassMaterial as THREE.MeshStandardMaterial | undefined;
  if (!glassMat) return;
  if (mode === 'off' || strength <= 0.004) { glassMat.emissive.setHex(0x000000); glassMat.emissiveIntensity = 0; return; }
  glassMat.emissive.setHex(mode === 'heating' ? 0xc96e20 : 0x2688d4);
  glassMat.emissiveIntensity = 0.36 * strength * (0.88 + 0.12 * Math.sin(elapsedSec * 1.65));
}

export function buildCatenaryCableCurve(
  startWorld: THREE.Vector3, endWorld: THREE.Vector3, opts?: { minFloorY?: number; sagFactor?: number; segments?: number },
): THREE.CatmullRomCurve3 {
  const minFloorY = opts?.minFloorY ?? 0.048;
  const sag = Math.max(0.24, Math.min(0.68, startWorld.distanceTo(endWorld) * (opts?.sagFactor ?? 0.34)));
  const count = opts?.segments ?? 10, cosh165 = Math.cosh(1.65), pts: THREE.Vector3[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count, p = startWorld.clone().lerp(endWorld, t);
    const catenaryDrop = (cosh165 - Math.cosh((t * 2 - 1) * 1.65)) / (cosh165 - 1);
    p.y = Math.max(minFloorY, p.y - sag * (0.72 * catenaryDrop + 0.28 * Math.sin(t * Math.PI)));
    pts.push(p);
  }
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
}

export function buildShowcaseHangingCableCurve(b: { w: number; h: number; d: number; minY: number; centerY: number; maxZ: number }) {
  const exitPos = new THREE.Vector3(0, b.minY + 0.015, b.maxZ * 0.56);
  const nozzlePos = new THREE.Vector3(b.w * 0.5 + 0.022, b.centerY - b.h * 0.14, b.maxZ * 0.68 + 0.018);
  const lowY = b.minY - Math.max(0.13, b.h * 0.32);
  const curve = new THREE.CatmullRomCurve3([
    exitPos.clone(), new THREE.Vector3(b.w * 0.08, b.minY - b.h * 0.18, b.maxZ * 0.72),
    new THREE.Vector3(b.w * 0.36, lowY, b.maxZ * 0.92), new THREE.Vector3(b.w * 0.64, lowY + 0.04, b.maxZ * 0.88),
    new THREE.Vector3(b.w * 0.6, b.centerY - b.h * 0.3, b.maxZ * 0.78), nozzlePos.clone(),
  ], false, 'centripetal', 0.5);
  return { curve, nozzlePos, exitPos };
}

export function buildChargingPlugGeometry(scale = 1): THREE.BufferGeometry {
  const s = Math.max(0.5, scale);
  const parts = ([
    [0.017, 0.019, 0.044, -0.022, 14], [0.023, 0.022, 0.014, -0.048, 14],
    [0.021, 0.018, 0.072, -0.09, 14], [0.0165, 0.0125, 0.042, -0.145, 12],
  ] as const).map(([rt, rb, h, y, seg]) => new THREE.CylinderGeometry(rt * s, rb * s, h * s, seg).translate(0, y * s, 0));
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) return new THREE.CylinderGeometry(0.018 * s, 0.014 * s, 0.14 * s, 12);
  merged.computeBoundingSphere();
  return merged;
}

export interface PhysicalEvCableAssembly {
  geos: THREE.BufferGeometry[]; mats: THREE.Material[]; shaderMats: THREE.ShaderMaterial[];
  pulseMat: THREE.ShaderMaterial; portRingMat: THREE.ShaderMaterial | null; wallRingMat: THREE.ShaderMaterial | null;
  cableMesh: THREE.Mesh; pulseMesh: THREE.Mesh; plugMesh: THREE.Mesh;
}

export function buildPhysicalEvCableAssembly(opts: {
  parent: THREE.Object3D; curve: THREE.CatmullRomCurve3;
  cableRadiusM?: number; tubularSegments?: number; pulseSpeed?: number; initialPulseIntensity?: number;
  plugScale?: number; includePortRing?: boolean; includeWallRing?: boolean; ringSizeM?: number;
  cableMeshName?: string; pulseMeshName?: string; plugMeshName?: string; portRingName?: string; wallRingName?: string;
  renderOrderBase?: number; disableRaycast?: boolean;
}): PhysicalEvCableAssembly {
  const {
    parent, curve, cableRadiusM = 0.0115, tubularSegments = 56, pulseSpeed = 0.56, initialPulseIntensity = 0,
    plugScale = 1, includePortRing = true, includeWallRing = false, ringSizeM = 0.15,
    cableMeshName = 'ev_solid_catenary_cable', pulseMeshName = 'ev_cable_pulse_sheath', plugMeshName = 'ev_charging_gun_plug',
    portRingName = 'ev_charge_port_micro_ring', wallRingName = 'ev_wallbox_gland_ring', renderOrderBase = 7, disableRaycast = false,
  } = opts;
  const geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [], shaderMats: THREE.ShaderMaterial[] = [];
  const noRaycast = () => {};
  const attach = (mesh: THREE.Mesh, ro: number, name: string) => {
    mesh.name = name; mesh.renderOrder = ro;
    if (disableRaycast) mesh.raycast = noRaycast;
    parent.add(mesh);
    return mesh;
  };

  const cableGeo = new THREE.TubeGeometry(curve, tubularSegments, cableRadiusM, 14, false);
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.74, metalness: 0.08 });
  geos.push(cableGeo); mats.push(cableMat);
  const cableMesh = attach(new THREE.Mesh(cableGeo, cableMat), renderOrderBase, cableMeshName);
  cableMesh.castShadow = false; cableMesh.receiveShadow = true;

  const pulseGeo = new THREE.TubeGeometry(curve, tubularSegments, cableRadiusM + 0.0022, 14, false);
  const pulseMat = createEvCablePulseSheathShaderMaterial({ coreColor: 0xf4fffc, haloColor: 0x18d69c, speed: pulseSpeed, intensity: initialPulseIntensity });
  geos.push(pulseGeo); mats.push(pulseMat); shaderMats.push(pulseMat);
  const pulseMesh = attach(new THREE.Mesh(pulseGeo, pulseMat), renderOrderBase + 1, pulseMeshName);

  const plugGeo = buildChargingPlugGeometry(plugScale);
  const plugMat = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.36, metalness: 0.42 });
  geos.push(plugGeo); mats.push(plugMat);
  const upVec = new THREE.Vector3(0, 1, 0), endPt = curve.getPoint(1), endTan = curve.getTangent(1).normalize();
  const plugMesh = attach(new THREE.Mesh(plugGeo, plugMat), renderOrderBase, plugMeshName);
  plugMesh.position.copy(endPt);
  if (endTan.lengthSq() > 1e-6) plugMesh.quaternion.setFromUnitVectors(upVec, endTan);

  const startPt = curve.getPoint(0), startTan = curve.getTangent(0).normalize();
  const glandGeo = new THREE.CylinderGeometry(cableRadiusM * 1.45, cableRadiusM * 1.18, 0.044 * plugScale, 12);
  geos.push(glandGeo);
  const glandMesh = attach(new THREE.Mesh(glandGeo, plugMat), renderOrderBase, 'ev_wallbox_strain_gland');
  glandMesh.position.copy(startPt);
  if (startTan.lengthSq() > 1e-6) glandMesh.quaternion.setFromUnitVectors(upVec, startTan);

  const makeMicroRing = (size: number, pos: THREE.Vector3, lookAtPt: THREE.Vector3, name: string) => {
    const g = new THREE.PlaneGeometry(size, size);
    const m = createHoloHudRingShaderMaterial({
      coreColor: OPTICAL_PALETTES.eco.core, haloColor: 0x18d69c, opacity: 0, radius1: 0.72, thickness1: 0.016,
      radius2: 0, tickCount: 0, sweepArc: 0, sweepFill: 0, expandMode: 0, intensity: 1.24,
    });
    geos.push(g); mats.push(m); shaderMats.push(m);
    const mesh = attach(new THREE.Mesh(g, m), renderOrderBase + 2, name);
    mesh.position.copy(pos); mesh.lookAt(lookAtPt.x, pos.y, lookAtPt.z);
    return m;
  };

  return {
    geos, mats, shaderMats, pulseMat, cableMesh, pulseMesh, plugMesh,
    portRingMat: includePortRing ? makeMicroRing(ringSizeM, endPt, startPt, portRingName) : null,
    wallRingMat: includeWallRing ? makeMicroRing(ringSizeM * 0.85, startPt, endPt, wallRingName) : null,
  };
}

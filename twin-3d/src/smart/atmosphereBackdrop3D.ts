import * as THREE from 'three';
import { clamp, smoothstep } from '../core/geometryUtils';
import type { PhysicalSolarLighting } from './solarLighting';

export interface StudioBackdropController {
  root: THREE.Mesh;
  update: (solar: PhysicalSolarLighting, centerX: number, centerZ: number, opacity: number, alpha: number, elapsedSec?: number) => void;
  dispose: () => void;
}

const ATMOSPHERE_BACKDROP_VERT = /* glsl */ `
varying vec3 vWorldDir;
varying vec2 vScreenNdc;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  vec4 clipPos = projectionMatrix * viewMatrix * wp;
  vScreenNdc = clipPos.xy / max(clipPos.w, 0.0001);
  gl_Position = clipPos;
}`;

const ATMOSPHERE_BACKDROP_FRAG = /* glsl */ `
uniform vec3 uZenithColor, uHorizonColor, uFloorColor, uHaloColor, uSunDir;
uniform float uHaloStrength, uVignetteStrength, uOpacity, uNightFactor, uStarStrength, uTime;
varying vec3 vWorldDir;
varying vec2 vScreenNdc;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
vec3 sampleStarLayer(vec2 sphUv, float scale, float threshold, float sizeScale, float brightness, float timeSec) {
  vec2 gv = sphUv * scale, id = floor(gv), f = fract(gv) - 0.5;
  float rnd = hash21(id);
  if (rnd < threshold) return vec3(0.0);
  float subA = hash21(id + vec2(17.3, 9.1)), subB = hash21(id + vec2(43.7, 29.4));
  float dist = length(f - (vec2(subA, subB) - 0.5) * 0.62);
  float radius = mix(0.018, 0.042, (rnd - threshold) / (1.0 - threshold)) * sizeScale;
  float core = smoothstep(radius, radius * 0.12, dist);
  float glow = exp(-dist / max(0.014, radius * 0.72)) * 0.09;
  float twinkle = 0.74 + 0.26 * sin(timeSec * (0.42 + subA * 0.8) + subB * 6.2831853);
  vec3 tint = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.94, 0.85), smoothstep(0.35, 0.85, subB));
  return tint * (core + glow) * twinkle * brightness;
}
void main() {
  if (uOpacity <= 0.004) discard;
  vec3 dir = normalize(vWorldDir);
  float elev = clamp(dir.y, -1.0, 1.0);
  float skyBand = mix(clamp(vScreenNdc.y * 0.5 + 0.5, 0.0, 1.0), clamp(elev * 0.82 + 0.46, 0.0, 1.0), smoothstep(-0.08, 0.36, elev));
  vec3 upperGrad = mix(uHorizonColor, uZenithColor, pow(smoothstep(0.52, 0.96, skyBand), 0.84));
  vec3 lowerGrad = mix(uHorizonColor, uFloorColor, pow(smoothstep(0.54, 0.16, skyBand), 0.76));
  vec3 col = mix(lowerGrad, upperGrad, smoothstep(0.44, 0.62, skyBand));

  float horizonRibbon = exp(-pow((skyBand - 0.56) * 5.2, 2.0));
  col = mix(col, uHorizonColor * mix(1.1, 1.05, uNightFactor), horizonRibbon * mix(0.28, 0.22, uNightFactor));

  vec3 sunDir = normalize(uSunDir);
  float sunAlign = max(0.0, dot(dir, sunDir));
  float sunAzAlign = max(0.0, dot(normalize(dir.xz + vec2(1e-5, 0.0)), normalize(sunDir.xz + vec2(1e-5, 0.0))));
  float dirHalo = pow(sunAlign, 4.0) * 0.4 + pow(sunAlign, 18.0) * 0.34;
  float azHalo = pow(sunAzAlign, 2.8) * horizonRibbon * 0.58;
  vec2 sp = vScreenNdc * vec2(0.85, 1.08);
  col += uHaloColor * (dirHalo * 0.34 + azHalo * 0.42 + exp(-dot(sp, sp) * 1.75) * 0.12) * uHaloStrength;

  if (uNightFactor > 0.01) {
    vec2 cp = (vScreenNdc - vec2(0.0, -0.06)) * vec2(0.92, 1.48);
    float cd2 = dot(cp, cp);
    col += (vec3(0.075, 0.12, 0.21) * exp(-cd2 * 2.1) * 0.16 + vec3(0.28, 0.19, 0.105) * exp(-cd2 * 5.8) * 0.14) * uNightFactor;
  }
  float starMask = uStarStrength * smoothstep(0.48, 0.88, skyBand);
  if (starMask > 0.005) {
    vec2 sphUv = vec2((atan(dir.z, dir.x) * 0.15915494 + 0.5) * 2.0, asin(elev) * 0.31830989 + 0.5);
    col += (sampleStarLayer(sphUv, 86.0, 0.968, 1.0, 0.32, uTime)
          + sampleStarLayer(sphUv + vec2(0.37, 0.19), 152.0, 0.976, 0.85, 0.2, uTime * 1.25)) * starMask;
  }
  vec2 vp = vScreenNdc * vec2(0.8, 0.9);
  col *= 1.0 - smoothstep(0.38, 1.62, dot(vp, vp)) * uVignetteStrength;
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, vec3(0.0)), clamp(uOpacity, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

export function createAtmosphereBackdrop(): StudioBackdropController {
  const geo = new THREE.SphereGeometry(78, 36, 22);
  const uniforms = {
    uZenithColor: { value: new THREE.Color(0x05070d) }, uHorizonColor: { value: new THREE.Color(0x131e32) },
    uFloorColor: { value: new THREE.Color(0x060910) }, uHaloColor: { value: new THREE.Color(0x263b5c) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.6).normalize() },
    uHaloStrength: { value: 0.48 }, uVignetteStrength: { value: 0.34 }, uOpacity: { value: 0 },
    uNightFactor: { value: 1 }, uStarStrength: { value: 1 }, uTime: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: ATMOSPHERE_BACKDROP_VERT, fragmentShader: ATMOSPHERE_BACKDROP_FRAG,
    side: THREE.BackSide, depthWrite: false, depthTest: true, transparent: true, toneMapped: false, uniforms,
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.name = 'studio_cyclorama_backdrop';
  dome.renderOrder = -100;
  dome.frustumCulled = false;
  dome.raycast = () => {};
  dome.visible = false;

  let initialized = false;
  let disposed = false;

  const update: StudioBackdropController['update'] = (solar, centerX, centerZ, opacity, alpha, elapsedSec = 0) => {
    const safeOp = clamp(opacity, 0, 1);
    dome.visible = safeOp > 0.005;
    dome.position.set(centerX, 0, centerZ);
    uniforms.uOpacity.value = safeOp;
    if (!dome.visible) return;
    const targetNight = solar.isNightLunar ? 1 : smoothstep(0.84, 0.98, solar.indoorWarmBalance);
    const targetStars = targetNight * smoothstep(0.16, 0.82, solar.weatherFactor);
    uniforms.uTime.value = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const a = !initialized || alpha >= 1 ? 1 : clamp(alpha, 0, 1);
    initialized = true;
    const blendCol = (dst: THREE.Color, src: THREE.Color) => (a >= 1 ? dst.copy(src) : dst.lerp(src, a));
    const blendNum = (u: { value: number }, tgt: number) => { u.value = a >= 1 ? tgt : u.value + (tgt - u.value) * a; };
    blendCol(uniforms.uZenithColor.value, solar.backdropZenithColor);
    blendCol(uniforms.uHorizonColor.value, solar.backdropHorizonColor);
    blendCol(uniforms.uFloorColor.value, solar.backdropFloorColor);
    blendCol(uniforms.uHaloColor.value, solar.backdropHaloColor);
    if (a >= 1) uniforms.uSunDir.value.copy(solar.sunDir);
    else uniforms.uSunDir.value.lerp(solar.sunDir, a).normalize();
    blendNum(uniforms.uHaloStrength, solar.backdropHaloStrength);
    blendNum(uniforms.uVignetteStrength, solar.backdropVignetteStrength);
    blendNum(uniforms.uNightFactor, targetNight);
    blendNum(uniforms.uStarStrength, targetStars);
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    geo.dispose();
    mat.dispose();
  };

  return { root: dome, update, dispose };
}

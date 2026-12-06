import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';

export interface WeatherSystemController {
  root: THREE.Group;
  update: (
    weather: WeatherType,
    theme: StudioTheme,
    dtSec: number,
    elapsedSec: number,
    scene?: THREE.Scene
  ) => { lightningFlash: number };
  dispose: () => void;
}

const STAR_COUNT = 240;
const CLOUD_COUNT = 12;
const RAIN_COUNT = 750;
const RIPPLE_COUNT = 14;
const SNOW_COUNT = 850;
const MIST_COUNT = 9;

const FOG_COLORS: Record<StudioTheme, number> = {
  night: 0x0a0b0f,
  mist: 0x7c818a,
  sunny: 0x7b96b2,
  sunset: 0x6c4f33,
};

const CLOUD_STYLES: Record<
  'cloudy' | 'rain' | 'snow',
  Record<StudioTheme, { color: number; opacity: number }>
> = {
  cloudy: {
    night: { color: 0x585a60, opacity: 0.16 },
    mist: { color: 0xdcdde0, opacity: 0.2 },
    sunny: { color: 0xefeff2, opacity: 0.22 },
    sunset: { color: 0xd9a88d, opacity: 0.22 },
  },
  rain: {
    night: { color: 0x32343a, opacity: 0.24 },
    mist: { color: 0x585b62, opacity: 0.25 },
    sunny: { color: 0x686b72, opacity: 0.26 },
    sunset: { color: 0x52424a, opacity: 0.24 },
  },
  snow: {
    night: { color: 0x74767c, opacity: 0.18 },
    mist: { color: 0xe4e5e8, opacity: 0.22 },
    sunny: { color: 0xf0f1f4, opacity: 0.22 },
    sunset: { color: 0xd8b4a0, opacity: 0.2 },
  },
};

const RAIN_STREAK_COLORS: Record<StudioTheme, { color: number; opacity: number }> = {
  night: { color: 0xd2d6dc, opacity: 0.38 },
  mist: { color: 0xe6e8ec, opacity: 0.42 },
  sunny: { color: 0xeeeff2, opacity: 0.44 },
  sunset: { color: 0xfde6c4, opacity: 0.38 },
};

const RIPPLE_COLORS: Record<StudioTheme, number> = {
  night: 0xcfd3da,
  mist: 0xe8eaee,
  sunny: 0xf4f5f7,
  sunset: 0xfde68a,
};

const SNOW_COLORS: Record<StudioTheme, number> = {
  night: 0xeeeef2,
  mist: 0xf8f9fb,
  sunny: 0xffffff,
  sunset: 0xfff1e6,
};

const MIST_COLORS: Record<StudioTheme, number> = {
  night: 0x72757c,
  mist: 0xe2e4e8,
  sunny: 0xedeef2,
  sunset: 0xd9b394,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrapCoord(value: number, min: number, span: number): number {
  const offset = value - min;
  const wrapped = ((offset % span) + span) % span;
  return min + wrapped;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSoftRadialTexture(
  size: number,
  stops: Array<[number, string]>
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCloudPuffTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const width = 256;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, width, height);
  const lobes: Array<[number, number, number, number]> = [
    [128, 66, 62, 0.9],
    [82, 74, 48, 0.72],
    [174, 74, 48, 0.72],
    [106, 52, 44, 0.65],
    [152, 54, 42, 0.62],
  ];
  for (const [lx, ly, r, alpha] of lobes) {
    const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    grad.addColorStop(0.5, `rgba(255, 255, 255, ${alpha * 0.42})`);
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lx, ly, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function computeLightningFlash(weather: WeatherType, elapsedSec: number): number {
  if (weather !== 'rain' || !Number.isFinite(elapsedSec) || elapsedSec < 0) return 0;
  const cycle = 13.6;
  const phase = elapsedSec % cycle;
  if (phase >= 8.2 && phase <= 8.36) {
    return Math.sin(((phase - 8.2) / 0.16) * Math.PI) * 0.95;
  }
  if (phase >= 8.44 && phase <= 8.62) {
    return Math.sin(((phase - 8.44) / 0.18) * Math.PI) * 0.62;
  }
  return 0;
}

function getTargetFogDensity(weather: WeatherType, theme: StudioTheme): number {
  switch (weather) {
    case 'fog':
      return 0.022;
    case 'rain':
    case 'snow':
      return 0.011;
    case 'cloudy':
      return 0.007;
    case 'clear':
      return theme === 'mist' ? 0.009 : 0.003;
  }
}

export function createWeatherSystem(compiled: CompiledFloorPlan): WeatherSystemController {
  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    trackedGeos.push(geo);
    return geo;
  };
  const trackMat = <T extends THREE.Material>(mat: T): T => {
    trackedMats.push(mat);
    return mat;
  };
  const trackTex = <T extends THREE.Texture | null>(tex: T): T => {
    if (tex) trackedTexs.push(tex);
    return tex;
  };

  const bounds = compiled.boundsMm;
  const cxM = mm(bounds.centerX);
  const czM = mm(bounds.centerY);
  const houseW = mm(bounds.width);
  const houseD = mm(bounds.depth);
  const houseHalfW = houseW / 2;
  const houseHalfD = houseD / 2;

  const span = Math.max(houseW, houseD, 6);
  const volSize = span + 8;
  const halfVol = volSize / 2;

  const rng = createRng(0x57454154);

  const root = new THREE.Group();
  root.name = 'weather_system_root';
  root.position.set(cxM, 0, czM);

  // Shared procedural soft sprites (null-safe when DOM is absent)
  const particleSoftTex = trackTex(
    createSoftRadialTexture(64, [
      [0.0, 'rgba(255, 255, 255, 1.0)'],
      [0.35, 'rgba(255, 255, 255, 0.72)'],
      [0.72, 'rgba(255, 255, 255, 0.18)'],
      [1.0, 'rgba(255, 255, 255, 0.0)'],
    ])
  );
  const cloudPuffTex = trackTex(createCloudPuffTexture());
  const mistSoftTex = trackTex(
    createSoftRadialTexture(256, [
      [0.0, 'rgba(255, 255, 255, 0.85)'],
      [0.35, 'rgba(255, 255, 255, 0.45)'],
      [0.7, 'rgba(255, 255, 255, 0.12)'],
      [1.0, 'rgba(255, 255, 255, 0.0)'],
    ])
  );

  // =========================================================================
  // 1. Night Starfield (clear + night)
  // =========================================================================
  const starPositions = new Float32Array(STAR_COUNT * 3);
  const starColors = new Float32Array(STAR_COUNT * 3);
  const starBaseRgb = new Float32Array(STAR_COUNT * 3);
  const starPhase = new Float32Array(STAR_COUNT);
  const starTwinkleSpeed = new Float32Array(STAR_COUNT);

  for (let i = 0; i < STAR_COUNT; i++) {
    const radius = 22 + rng() * 10;
    const theta = rng() * Math.PI * 2;
    const minSinPhi = 1.6 / radius;
    const sinPhi = minSinPhi + rng() * (0.98 - minSinPhi);
    const cosPhi = Math.sqrt(Math.max(0, 1 - sinPhi * sinPhi));

    const i3 = i * 3;
    starPositions[i3] = radius * cosPhi * Math.cos(theta);
    starPositions[i3 + 1] = radius * sinPhi;
    starPositions[i3 + 2] = radius * cosPhi * Math.sin(theta);

    const tint = rng();
    const r = tint < 0.25 ? 0.82 : tint > 0.82 ? 1.0 : 0.94;
    const g = tint < 0.25 ? 0.92 : tint > 0.82 ? 0.94 : 0.96;
    const b = tint < 0.25 ? 1.0 : tint > 0.82 ? 0.82 : 1.0;

    starBaseRgb[i3] = r;
    starBaseRgb[i3 + 1] = g;
    starBaseRgb[i3 + 2] = b;
    starColors[i3] = r;
    starColors[i3 + 1] = g;
    starColors[i3 + 2] = b;

    starPhase[i] = rng() * Math.PI * 2;
    starTwinkleSpeed[i] = 1.1 + rng() * 2.2;
  }

  const starGeo = trackGeo(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starColorAttr = new THREE.BufferAttribute(starColors, 3);
  starGeo.setAttribute('color', starColorAttr);

  const starMat = trackMat(
    new THREE.PointsMaterial({
      size: 0.24,
      map: particleSoftTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    })
  );
  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.name = 'star_field';
  starPoints.visible = false;
  root.add(starPoints);

  // =========================================================================
  // 2. Drifting Soft Clouds (cloudy / rain / snow)
  // =========================================================================
  const cloudGroup = new THREE.Group();
  cloudGroup.name = 'cloud_layer';
  cloudGroup.visible = false;

  interface CloudSlot {
    sprite: THREE.Sprite;
    mat: THREE.SpriteMaterial;
    x: number;
    yBase: number;
    z: number;
    vx: number;
    vz: number;
    phase: number;
    opacityJitter: number;
  }

  const clouds: CloudSlot[] = [];
  for (let i = 0; i < CLOUD_COUNT; i++) {
    const mat = trackMat(
      new THREE.SpriteMaterial({
        map: cloudPuffTex,
        color: 0xe8f1fb,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      })
    );
    const sprite = new THREE.Sprite(mat);
    const x = -halfVol + rng() * volSize;
    const yBase = 6.2 + rng() * 2.3;
    const z = -halfVol + rng() * volSize;
    const scaleX = 4.4 + rng() * 2.8;
    const scaleY = 1.7 + rng() * 0.9;
    sprite.position.set(x, yBase, z);
    sprite.scale.set(scaleX, scaleY, 1);
    cloudGroup.add(sprite);

    clouds.push({
      sprite,
      mat,
      x,
      yBase,
      z,
      vx: 0.22 + rng() * 0.2,
      vz: 0.04 + rng() * 0.05,
      phase: rng() * Math.PI * 2,
      opacityJitter: 0.86 + rng() * 0.24,
    });
  }
  root.add(cloudGroup);

  // =========================================================================
  // 3. 3D Rain Streaks + Wet Pedestal Ripples (rain)
  // =========================================================================
  const rainGroup = new THREE.Group();
  rainGroup.name = 'rain_layer';
  rainGroup.visible = false;

  const RAIN_TOP_Y = 8.5;
  const RAIN_BOTTOM_Y = -0.052;
  const RAIN_Y_SPAN = RAIN_TOP_Y - RAIN_BOTTOM_Y;
  const RAIN_WIND_X = 1.35;
  const RAIN_WIND_Z = 0.45;

  const rainPositions = new Float32Array(RAIN_COUNT * 6);
  const rainX = new Float32Array(RAIN_COUNT);
  const rainY = new Float32Array(RAIN_COUNT);
  const rainZ = new Float32Array(RAIN_COUNT);
  const rainSpeed = new Float32Array(RAIN_COUNT);
  const rainLen = new Float32Array(RAIN_COUNT);

  const syncRainSegment = (idx: number): void => {
    const i6 = idx * 6;
    const x = rainX[idx];
    const y = rainY[idx];
    const z = rainZ[idx];
    const len = rainLen[idx];
    const spd = rainSpeed[idx];
    const slantScale = len / spd;

    rainPositions[i6] = x;
    rainPositions[i6 + 1] = y;
    rainPositions[i6 + 2] = z;
    rainPositions[i6 + 3] = x - RAIN_WIND_X * slantScale;
    rainPositions[i6 + 4] = y + len;
    rainPositions[i6 + 5] = z - RAIN_WIND_Z * slantScale;
  };

  for (let i = 0; i < RAIN_COUNT; i++) {
    rainX[i] = -halfVol + rng() * volSize;
    rainY[i] = RAIN_BOTTOM_Y + rng() * RAIN_Y_SPAN;
    rainZ[i] = -halfVol + rng() * volSize;
    rainSpeed[i] = 11.5 + rng() * 4.2;
    rainLen[i] = 0.42 + rng() * 0.26;
    syncRainSegment(i);
  }

  const rainGeo = trackGeo(new THREE.BufferGeometry());
  const rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainGeo.setAttribute('position', rainPosAttr);
  const rainMat = trackMat(
    new THREE.LineBasicMaterial({
      color: RAIN_STREAK_COLORS.night.color,
      transparent: true,
      opacity: RAIN_STREAK_COLORS.night.opacity,
      depthWrite: false,
    })
  );
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.name = 'rain_streaks';
  rainGroup.add(rainLines);

  // 14 pooled expanding circular water ripple rings on the outer pedestal margin
  const ripplesGroup = new THREE.Group();
  ripplesGroup.name = 'rain_ripples';
  const rippleGeo = trackGeo(new THREE.RingGeometry(0.75, 1.0, 24));
  const RIPPLE_Y = -0.049;

  const pickPedestalMarginSpot = (): [number, number] => {
    const innerPad = 0.24;
    const outerPad = 0.64;
    const side = Math.floor(rng() * 4);
    let rx = 0;
    let rz = 0;
    if (side === 0) {
      // North margin
      rx = (rng() * 2 - 1) * (houseHalfW + outerPad - 0.16);
      rz = -(houseHalfD + innerPad + rng() * (outerPad - innerPad));
    } else if (side === 1) {
      // South margin
      rx = (rng() * 2 - 1) * (houseHalfW + outerPad - 0.16);
      rz = houseHalfD + innerPad + rng() * (outerPad - innerPad);
    } else if (side === 2) {
      // West margin
      rx = -(houseHalfW + innerPad + rng() * (outerPad - innerPad));
      rz = (rng() * 2 - 1) * (houseHalfD + innerPad);
    } else {
      // East margin
      rx = houseHalfW + innerPad + rng() * (outerPad - innerPad);
      rz = (rng() * 2 - 1) * (houseHalfD + innerPad);
    }
    return [rx, rz];
  };

  interface RippleSlot {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    duration: number;
  }

  const ripples: RippleSlot[] = [];
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        color: RIPPLE_COLORS.night,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    const [rx, rz] = pickPedestalMarginSpot();
    mesh.position.set(rx, RIPPLE_Y, rz);
    ripplesGroup.add(mesh);

    ripples.push({
      mesh,
      mat,
      age: i / RIPPLE_COUNT,
      duration: 0.9 + rng() * 0.45,
    });
  }
  rainGroup.add(ripplesGroup);
  root.add(rainGroup);

  // =========================================================================
  // 4. 3D Gentle Snowflakes (snow)
  // =========================================================================
  const SNOW_TOP_Y = 8.6;
  const SNOW_BOTTOM_Y = -0.14;
  const SNOW_Y_SPAN = SNOW_TOP_Y - SNOW_BOTTOM_Y;

  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  const snowBaseX = new Float32Array(SNOW_COUNT);
  const snowY = new Float32Array(SNOW_COUNT);
  const snowBaseZ = new Float32Array(SNOW_COUNT);
  const snowFallSpeed = new Float32Array(SNOW_COUNT);
  const snowSwayFreq = new Float32Array(SNOW_COUNT);
  const snowSwayAmp = new Float32Array(SNOW_COUNT);
  const snowPhase = new Float32Array(SNOW_COUNT);

  for (let i = 0; i < SNOW_COUNT; i++) {
    const bx = -halfVol + rng() * volSize;
    const y = SNOW_BOTTOM_Y + rng() * SNOW_Y_SPAN;
    const bz = -halfVol + rng() * volSize;

    snowBaseX[i] = bx;
    snowY[i] = y;
    snowBaseZ[i] = bz;
    snowFallSpeed[i] = 0.65 + rng() * 0.7;
    snowSwayFreq[i] = 0.7 + rng() * 1.1;
    snowSwayAmp[i] = 0.25 + rng() * 0.38;
    snowPhase[i] = rng() * Math.PI * 2;

    const i3 = i * 3;
    snowPositions[i3] = bx;
    snowPositions[i3 + 1] = y;
    snowPositions[i3 + 2] = bz;
  }

  const snowGeo = trackGeo(new THREE.BufferGeometry());
  const snowPosAttr = new THREE.BufferAttribute(snowPositions, 3);
  snowGeo.setAttribute('position', snowPosAttr);

  const snowMat = trackMat(
    new THREE.PointsMaterial({
      size: 0.13,
      map: particleSoftTex,
      color: SNOW_COLORS.night,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      sizeAttenuation: true,
    })
  );
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.name = 'snow_layer';
  snowPoints.visible = false;
  root.add(snowPoints);

  // =========================================================================
  // 5. Low-Lying Volumetric Mist (fog)
  // =========================================================================
  const mistGroup = new THREE.Group();
  mistGroup.name = 'mist_layer';
  mistGroup.visible = false;

  const mistGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  interface MistSlot {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    angle: number;
    radius: number;
    yBase: number;
    orbitSpeed: number;
    baseOpacity: number;
    phase: number;
  }

  const mistSlots: MistSlot[] = [];
  const mistRingBase = Math.max(houseHalfW, houseHalfD) + 1.45;
  for (let i = 0; i < MIST_COUNT; i++) {
    const baseOpacity = 0.14 + rng() * 0.07;
    const mat = trackMat(
      new THREE.MeshBasicMaterial({
        map: mistSoftTex,
        color: MIST_COLORS.night,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const mesh = new THREE.Mesh(mistGeo, mat);
    const angle = (i / MIST_COUNT) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const radius = mistRingBase + rng() * 2.1;
    const yBase = 0.28 + rng() * 2.05;
    const widthM = 4.6 + rng() * 2.8;
    const heightM = 1.6 + rng() * 0.9;

    mesh.scale.set(widthM, heightM, 1);
    mesh.position.set(Math.cos(angle) * radius, yBase, Math.sin(angle) * radius);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = -angle + Math.PI / 2;
    mesh.rotation.x = -0.78 - rng() * 0.36;
    mistGroup.add(mesh);

    mistSlots.push({
      mesh,
      mat,
      angle,
      radius,
      yBase,
      orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.035 + rng() * 0.03),
      baseOpacity,
      phase: rng() * Math.PI * 2,
    });
  }
  root.add(mistGroup);

  // =========================================================================
  // Fog & Color Scratch Objects (zero per-frame heap allocations)
  // =========================================================================
  let ownedFog: THREE.FogExp2 | null = null;
  let lastFogScene: THREE.Scene | null = null;

  const targetFogColor = new THREE.Color();
  const targetCloudColor = new THREE.Color();
  const lightningTint = new THREE.Color(0xdbeafe);

  const update = (
    weather: WeatherType,
    theme: StudioTheme,
    dtSec: number,
    elapsedSec: number,
    scene?: THREE.Scene
  ): { lightningFlash: number } => {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.25) : 0;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;

    const showStars = weather === 'clear' && theme === 'night';
    const showClouds = weather === 'cloudy' || weather === 'rain' || weather === 'snow';
    const showRain = weather === 'rain';
    const showSnow = weather === 'snow';
    const showMist = weather === 'fog';

    starPoints.visible = showStars;
    cloudGroup.visible = showClouds;
    rainGroup.visible = showRain;
    snowPoints.visible = showSnow;
    mistGroup.visible = showMist;

    const lightningFlash = computeLightningFlash(weather, safeElapsed);

    // 1. Update Stars
    if (showStars) {
      for (let i = 0; i < STAR_COUNT; i++) {
        const twinkle =
          0.62 + 0.38 * Math.sin(safeElapsed * starTwinkleSpeed[i] + starPhase[i]);
        const i3 = i * 3;
        starColors[i3] = starBaseRgb[i3] * twinkle;
        starColors[i3 + 1] = starBaseRgb[i3 + 1] * twinkle;
        starColors[i3 + 2] = starBaseRgb[i3 + 2] * twinkle;
      }
      starColorAttr.needsUpdate = true;
    }

    // 2. Update Clouds
    if (showClouds) {
      const cloudStyle =
        CLOUD_STYLES[weather === 'rain' || weather === 'snow' ? weather : 'cloudy'][theme];
      targetCloudColor.setHex(cloudStyle.color);
      if (lightningFlash > 0) {
        targetCloudColor.lerp(lightningTint, lightningFlash * 0.45);
      }
      for (let i = 0; i < clouds.length; i++) {
        const c = clouds[i];
        if (safeDt > 0) {
          c.x = wrapCoord(c.x + c.vx * safeDt, -halfVol, volSize);
          c.z = wrapCoord(c.z + c.vz * safeDt, -halfVol, volSize);
        }
        c.sprite.position.set(
          c.x,
          c.yBase + Math.sin(safeElapsed * 0.35 + c.phase) * 0.12,
          c.z
        );
        c.mat.color.copy(targetCloudColor);
        c.mat.opacity = clamp(
          cloudStyle.opacity * c.opacityJitter + lightningFlash * 0.08,
          0.14,
          0.28
        );
      }
    }

    // 3. Update Rain Streaks & Ripples
    if (showRain) {
      const rainStyle = RAIN_STREAK_COLORS[theme];
      rainMat.color.setHex(rainStyle.color);
      rainMat.opacity = clamp(rainStyle.opacity + lightningFlash * 0.15, 0.2, 0.75);

      if (safeDt > 0) {
        for (let i = 0; i < RAIN_COUNT; i++) {
          let x = rainX[i] + RAIN_WIND_X * safeDt;
          let y = rainY[i] - rainSpeed[i] * safeDt;
          let z = rainZ[i] + RAIN_WIND_Z * safeDt;

          if (y < RAIN_BOTTOM_Y) {
            y = wrapCoord(y, RAIN_BOTTOM_Y, RAIN_Y_SPAN);
          }
          x = wrapCoord(x, -halfVol, volSize);
          z = wrapCoord(z, -halfVol, volSize);

          rainX[i] = x;
          rainY[i] = y;
          rainZ[i] = z;
          syncRainSegment(i);
        }
        rainPosAttr.needsUpdate = true;
      }

      const rippleHex = RIPPLE_COLORS[theme];
      for (let i = 0; i < ripples.length; i++) {
        const r = ripples[i];
        r.age += safeDt / r.duration;
        if (r.age >= 1) {
          r.age = r.age % 1;
          const [rx, rz] = pickPedestalMarginSpot();
          r.mesh.position.set(rx, RIPPLE_Y, rz);
        }
        const t = r.age;
        const scale = 0.025 + t * 0.165;
        r.mesh.scale.setScalar(scale);
        const fade = t < 0.16 ? t / 0.16 : Math.pow(1 - (t - 0.16) / 0.84, 1.6);
        r.mat.color.setHex(rippleHex);
        r.mat.opacity = clamp(fade * 0.5, 0, 0.55);
      }
    }

    // 4. Update Snowflakes
    if (showSnow) {
      snowMat.color.setHex(SNOW_COLORS[theme]);
      for (let i = 0; i < SNOW_COUNT; i++) {
        if (safeDt > 0) {
          snowBaseX[i] = wrapCoord(snowBaseX[i] + 0.18 * safeDt, -halfVol, volSize);
          snowY[i] = wrapCoord(
            snowY[i] - snowFallSpeed[i] * safeDt,
            SNOW_BOTTOM_Y,
            SNOW_Y_SPAN
          );
        }
        const swayX =
          Math.sin(safeElapsed * snowSwayFreq[i] + snowPhase[i]) * snowSwayAmp[i];
        const swayZ =
          Math.cos(safeElapsed * snowSwayFreq[i] * 0.82 + snowPhase[i]) *
          snowSwayAmp[i] *
          0.8;

        const i3 = i * 3;
        snowPositions[i3] = snowBaseX[i] + swayX;
        snowPositions[i3 + 1] = snowY[i];
        snowPositions[i3 + 2] = snowBaseZ[i] + swayZ;
      }
      snowPosAttr.needsUpdate = true;
    }

    // 5. Update Volumetric Mist
    if (showMist) {
      const mistHex = MIST_COLORS[theme];
      for (let i = 0; i < mistSlots.length; i++) {
        const m = mistSlots[i];
        if (safeDt > 0) {
          m.angle += m.orbitSpeed * safeDt;
        }
        const bobY = Math.sin(safeElapsed * 0.42 + m.phase) * 0.16;
        m.mesh.position.set(
          Math.cos(m.angle) * m.radius,
          m.yBase + bobY,
          Math.sin(m.angle) * m.radius
        );
        m.mesh.rotation.y = -m.angle + Math.PI / 2;
        m.mat.color.setHex(mistHex);
        m.mat.opacity = clamp(
          m.baseOpacity + Math.sin(safeElapsed * 0.55 + m.phase) * 0.025,
          0.12,
          0.22
        );
      }
    }

    // 6. Maintain scene.fog smoothly when scene is supplied
    if (scene) {
      lastFogScene = scene;
      const targetDensity = getTargetFogDensity(weather, theme);
      targetFogColor.setHex(FOG_COLORS[theme]);

      if (!ownedFog) {
        ownedFog = new THREE.FogExp2(FOG_COLORS[theme], targetDensity);
      }

      if (scene.fog !== ownedFog) {
        ownedFog.color.copy(targetFogColor);
        ownedFog.density = targetDensity;
        scene.fog = ownedFog;
      } else {
        const fogDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 2.0) : 0;
        const alpha = fogDt === 0 || fogDt >= 0.45 ? 1 : 1 - Math.exp(-6 * fogDt);
        ownedFog.color.lerp(targetFogColor, alpha);
        ownedFog.density += (targetDensity - ownedFog.density) * alpha;
      }
    }

    return { lightningFlash };
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;

    if (lastFogScene && ownedFog && lastFogScene.fog === ownedFog) {
      lastFogScene.fog = null;
    }
    ownedFog = null;
    lastFogScene = null;

    for (const geo of trackedGeos) geo.dispose();
    for (const mat of trackedMats) mat.dispose();
    for (const tex of trackedTexs) tex.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
    trackedTexs.length = 0;
  };

  return {
    root,
    update,
    dispose,
  };
}

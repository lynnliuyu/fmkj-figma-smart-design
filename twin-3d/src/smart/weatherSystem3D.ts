import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';

export interface WeatherSystemController {
  root: THREE.Group;
  update: (weather: WeatherType, theme: StudioTheme, dtSec: number, elapsedSec: number, scene?: THREE.Scene) => { lightningFlash: number };
  dispose: () => void;
}

const STAR_COUNT = 240, CLOUD_COUNT = 12, RAIN_COUNT = 750, RIPPLE_COUNT = 14;
const RAIN_TOP_Y = 8.5, RAIN_BOTTOM_Y = -0.052, RAIN_Y_SPAN = RAIN_TOP_Y - RAIN_BOTTOM_Y, RAIN_WIND_X = 2.05, RAIN_WIND_Z = 0.68;
const SNOW_TOP_Y = 8.6, SNOW_BOTTOM_Y = -0.14, SNOW_Y_SPAN = SNOW_TOP_Y - SNOW_BOTTOM_Y, RIPPLE_Y = -0.049;

const CLOUD_STYLES: Record<'cloudy' | 'rain' | 'snow', Record<StudioTheme, { color: number; opacity: number }>> = {
  cloudy: { night: { color: 0x585a60, opacity: 0.16 }, mist: { color: 0xdcdde0, opacity: 0.2 }, sunny: { color: 0xefeff2, opacity: 0.22 }, sunset: { color: 0xd9a88d, opacity: 0.22 } },
  rain: { night: { color: 0x32343a, opacity: 0.24 }, mist: { color: 0x585b62, opacity: 0.25 }, sunny: { color: 0x686b72, opacity: 0.26 }, sunset: { color: 0x52424a, opacity: 0.24 } },
  snow: { night: { color: 0x74767c, opacity: 0.18 }, mist: { color: 0xe4e5e8, opacity: 0.22 }, sunny: { color: 0xf0f1f4, opacity: 0.22 }, sunset: { color: 0xd8b4a0, opacity: 0.2 } },
};
const RAIN_STREAK_COLORS: Record<StudioTheme, { color: number; opacity: number }> = {
  night: { color: 0xdbe4f0, opacity: 0.44 }, mist: { color: 0xe6e8ec, opacity: 0.46 }, sunny: { color: 0x6283a6, opacity: 0.54 }, sunset: { color: 0xfde2bc, opacity: 0.48 },
};
const RIPPLE_COLORS: Record<StudioTheme, number> = { night: 0xd6dce6, mist: 0xe8eaee, sunny: 0x5c82ab, sunset: 0xfde6a2 };
const SNOW_COLORS: Record<StudioTheme, number> = { night: 0xf4f7fc, mist: 0xf8f9fb, sunny: 0xffffff, sunset: 0xfff3e6 };

const wrapCoord = (v: number, min: number, span: number) => min + (((v - min) % span) + span) % span;

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSoftRadialTexture(size: number, stops: ReadonlyArray<[number, string]>): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d'); if (!ctx) return null;
  const half = size / 2, g = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}

function createCloudPuffTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const ctx = c.getContext('2d'); if (!ctx) return null;
  ctx.clearRect(0, 0, 256, 128);
  for (const [lx, ly, r, a] of [[128, 66, 62, 0.9], [82, 74, 48, 0.72], [174, 74, 48, 0.72], [106, 52, 44, 0.65], [152, 54, 42, 0.62]] as const) {
    const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.5, `rgba(255,255,255,${a * 0.42})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lx, ly, r, 0, Math.PI * 2); ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}

function computeLightningFlash(weather: WeatherType, elapsedSec: number): number {
  if (weather !== 'rain' || !Number.isFinite(elapsedSec) || elapsedSec < 0) return 0;
  const p = elapsedSec % 13.6;
  if (p >= 8.2 && p <= 8.36) return Math.sin(((p - 8.2) / 0.16) * Math.PI) * 0.95;
  if (p >= 8.44 && p <= 8.62) return Math.sin(((p - 8.44) / 0.18) * Math.PI) * 0.62;
  return 0;
}

export function createWeatherSystem(compiled: CompiledFloorPlan): WeatherSystemController {
  const trackedGeos: THREE.BufferGeometry[] = [], trackedMats: THREE.Material[] = [], trackedTexs: THREE.Texture[] = [];
  const tGeo = <T extends THREE.BufferGeometry>(g: T) => (trackedGeos.push(g), g);
  const tMat = <T extends THREE.Material>(m: T) => (trackedMats.push(m), m);
  const tTex = <T extends THREE.Texture | null>(t: T) => (t && trackedTexs.push(t), t);

  const b = compiled.boundsMm, houseW = mm(b.width), houseD = mm(b.depth);
  const houseHalfW = houseW / 2, houseHalfD = houseD / 2;
  const volSize = Math.max(houseW, houseD, 6) + 8, halfVol = volSize / 2;
  const rng = createRng(0x57454154);

  const root = new THREE.Group();
  root.name = 'weather_system_root';
  root.position.set(mm(b.centerX), 0, mm(b.centerY));

  const particleSoftTex = tTex(createSoftRadialTexture(64, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.72)'], [0.72, 'rgba(255,255,255,0.18)'], [1, 'rgba(255,255,255,0)']]));
  const cloudPuffTex = tTex(createCloudPuffTexture());
  const snowBokehDayTex = tTex(createSoftRadialTexture(96, [[0, 'rgba(255,255,255,1)'], [0.28, 'rgba(244,250,255,0.92)'], [0.54, 'rgba(154,188,224,0.56)'], [0.8, 'rgba(142,178,218,0.18)'], [1, 'rgba(136,174,216,0)']]));
  const snowBokehDarkTex = tTex(createSoftRadialTexture(96, [[0, 'rgba(255,255,255,0.98)'], [0.34, 'rgba(244,248,255,0.78)'], [0.68, 'rgba(220,234,252,0.24)'], [1, 'rgba(210,228,250,0)']]));

  // 1. Night Starfield
  const starPositions = new Float32Array(STAR_COUNT * 3), starColors = new Float32Array(STAR_COUNT * 3);
  const starBaseRgb = new Float32Array(STAR_COUNT * 3), starPhase = new Float32Array(STAR_COUNT), starTwinkleSpeed = new Float32Array(STAR_COUNT);
  for (let i = 0; i < STAR_COUNT; i++) {
    const r = 22 + rng() * 10, th = rng() * Math.PI * 2, minSp = 1.6 / r, sp = minSp + rng() * (0.98 - minSp), cp = Math.sqrt(Math.max(0, 1 - sp * sp)), i3 = i * 3;
    starPositions[i3] = r * cp * Math.cos(th); starPositions[i3 + 1] = r * sp; starPositions[i3 + 2] = r * cp * Math.sin(th);
    const tint = rng();
    const cr = tint < 0.25 ? 0.82 : tint > 0.82 ? 1.0 : 0.94, cg = tint < 0.25 ? 0.92 : tint > 0.82 ? 0.94 : 0.96, cb = tint < 0.25 ? 1.0 : tint > 0.82 ? 0.82 : 1.0;
    starBaseRgb[i3] = starColors[i3] = cr; starBaseRgb[i3 + 1] = starColors[i3 + 1] = cg; starBaseRgb[i3 + 2] = starColors[i3 + 2] = cb;
    starPhase[i] = rng() * Math.PI * 2; starTwinkleSpeed[i] = 1.1 + rng() * 2.2;
  }
  const starGeo = tGeo(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starColorAttr = new THREE.BufferAttribute(starColors, 3);
  starGeo.setAttribute('color', starColorAttr);
  const starPoints = new THREE.Points(starGeo, tMat(new THREE.PointsMaterial({
    size: 0.24, map: particleSoftTex, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  })));
  starPoints.name = 'star_field'; starPoints.visible = false; root.add(starPoints);

  // 2. Drifting Soft Clouds
  const cloudGroup = new THREE.Group(); cloudGroup.name = 'cloud_layer'; cloudGroup.visible = false;
  const clouds = Array.from({ length: CLOUD_COUNT }, () => {
    const mat = tMat(new THREE.SpriteMaterial({ map: cloudPuffTex, color: 0xe8f1fb, transparent: true, opacity: 0.2, depthWrite: false }));
    const sprite = new THREE.Sprite(mat);
    const x = -halfVol + rng() * volSize, yBase = 6.2 + rng() * 2.3, z = -halfVol + rng() * volSize;
    sprite.position.set(x, yBase, z); sprite.scale.set(4.4 + rng() * 2.8, 1.7 + rng() * 0.9, 1);
    cloudGroup.add(sprite);
    return { sprite, mat, x, yBase, z, vx: 0.22 + rng() * 0.2, vz: 0.04 + rng() * 0.05, phase: rng() * Math.PI * 2, opacityJitter: 0.86 + rng() * 0.24 };
  });
  root.add(cloudGroup);

  // 3. Rain Streaks + Wet Pedestal Ripples
  const rainGroup = new THREE.Group(); rainGroup.name = 'rain_layer'; rainGroup.visible = false;
  const rainPositions = new Float32Array(RAIN_COUNT * 6), rainColors = new Float32Array(RAIN_COUNT * 6);
  const rainX = new Float32Array(RAIN_COUNT), rainY = new Float32Array(RAIN_COUNT), rainZ = new Float32Array(RAIN_COUNT);
  const rainSpeed = new Float32Array(RAIN_COUNT), rainLen = new Float32Array(RAIN_COUNT);
  const syncRainSegment = (idx: number) => {
    const i6 = idx * 6, x = rainX[idx], y = rainY[idx], z = rainZ[idx], len = rainLen[idx], s = len / rainSpeed[idx];
    rainPositions[i6] = x; rainPositions[i6 + 1] = y; rainPositions[i6 + 2] = z;
    rainPositions[i6 + 3] = x - RAIN_WIND_X * s; rainPositions[i6 + 4] = y + len; rainPositions[i6 + 5] = z - RAIN_WIND_Z * s;
  };
  for (let i = 0; i < RAIN_COUNT; i++) {
    rainX[i] = -halfVol + rng() * volSize; rainY[i] = RAIN_BOTTOM_Y + rng() * RAIN_Y_SPAN; rainZ[i] = -halfVol + rng() * volSize;
    rainSpeed[i] = 11.8 + rng() * 4.2; rainLen[i] = 0.48 + rng() * 0.3;
    syncRainSegment(i);
    const i6 = i * 6, head = 0.85 + rng() * 0.15, tail = 0.2 + rng() * 0.08;
    rainColors[i6] = rainColors[i6 + 1] = rainColors[i6 + 2] = head;
    rainColors[i6 + 3] = rainColors[i6 + 4] = rainColors[i6 + 5] = tail;
  }
  const rainGeo = tGeo(new THREE.BufferGeometry());
  const rainPosAttr = new THREE.BufferAttribute(rainPositions, 3);
  rainGeo.setAttribute('position', rainPosAttr);
  rainGeo.setAttribute('color', new THREE.BufferAttribute(rainColors, 3));
  const rainMat = tMat(new THREE.LineBasicMaterial({ color: RAIN_STREAK_COLORS.night.color, vertexColors: true, transparent: true, opacity: RAIN_STREAK_COLORS.night.opacity, depthWrite: false }));
  const rainLines = new THREE.LineSegments(rainGeo, rainMat); rainLines.name = 'rain_streaks'; rainGroup.add(rainLines);

  const ripplesGroup = new THREE.Group(); ripplesGroup.name = 'rain_ripples';
  const rippleGeo = tGeo(new THREE.RingGeometry(0.86, 1.0, 32));
  const pickPedestalMarginSpot = (): [number, number] => {
    const inner = 0.08, outer = 0.36, side = Math.floor(rng() * 4);
    if (side < 2) return [(rng() * 2 - 1) * (houseHalfW + outer - 0.1), (side === 0 ? -1 : 1) * (houseHalfD + inner + rng() * (outer - inner))];
    return [(side === 2 ? -1 : 1) * (houseHalfW + inner + rng() * (outer - inner)), (rng() * 2 - 1) * (houseHalfD + inner)];
  };
  const ripples = Array.from({ length: RIPPLE_COUNT }, (_, i) => {
    const mat = tMat(new THREE.MeshBasicMaterial({
      color: RIPPLE_COLORS.night, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    const mesh = new THREE.Mesh(rippleGeo, mat); mesh.rotation.x = -Math.PI / 2;
    const [rx, rz] = pickPedestalMarginSpot(); mesh.position.set(rx, RIPPLE_Y, rz);
    ripplesGroup.add(mesh);
    return { mesh, mat, age: i / RIPPLE_COUNT, duration: 0.9 + rng() * 0.45 };
  });
  rainGroup.add(ripplesGroup); root.add(rainGroup);

  // 4. Multi-Depth Snowflakes
  const buildSnowTier = (name: string, count: number, sizeDay: number, sizeDark: number, opacityDay: number, opacityDark: number, speedMin: number, speedSpan: number, swayMin: number, swaySpan: number, driftX: number) => {
    const positions = new Float32Array(count * 3), baseX = new Float32Array(count), y = new Float32Array(count), baseZ = new Float32Array(count);
    const fallSpeed = new Float32Array(count), swayFreq = new Float32Array(count), swayAmp = new Float32Array(count), phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const bx = -halfVol + rng() * volSize, py = SNOW_BOTTOM_Y + rng() * SNOW_Y_SPAN, bz = -halfVol + rng() * volSize, i3 = i * 3;
      baseX[i] = positions[i3] = bx; y[i] = positions[i3 + 1] = py; baseZ[i] = positions[i3 + 2] = bz;
      fallSpeed[i] = speedMin + rng() * speedSpan; swayFreq[i] = 0.65 + rng() * 1.05; swayAmp[i] = swayMin + rng() * swaySpan; phase[i] = rng() * Math.PI * 2;
    }
    const geo = tGeo(new THREE.BufferGeometry()), posAttr = new THREE.BufferAttribute(positions, 3);
    geo.setAttribute('position', posAttr);
    const mat = tMat(new THREE.PointsMaterial({ size: sizeDark, map: snowBokehDarkTex ?? particleSoftTex, color: SNOW_COLORS.night, transparent: true, opacity: opacityDark, depthWrite: false, sizeAttenuation: true }));
    const points = new THREE.Points(geo, mat); points.name = name; points.visible = false; root.add(points);
    return { count, positions, baseX, y, baseZ, fallSpeed, swayFreq, swayAmp, phase, posAttr, mat, points, sizeDay, sizeDark, opacityDay, opacityDark, driftX };
  };
  const snowTiers = [
    buildSnowTier('snow_layer', 520, 0.18, 0.14, 0.94, 0.84, 0.6, 0.58, 0.24, 0.34, 0.18),
    buildSnowTier('snow_layer_fine', 260, 0.085, 0.075, 0.62, 0.58, 0.42, 0.38, 0.16, 0.24, 0.12),
    buildSnowTier('snow_layer_bokeh', 110, 0.28, 0.25, 0.52, 0.48, 0.78, 0.55, 0.32, 0.44, 0.24),
  ];

  const targetCloudColor = new THREE.Color(), lightningTint = new THREE.Color(0xdbeafe), updateResult = { lightningFlash: 0 };
  // Freeze static weather matrices (clouds/ripples manually updateMatrixWorld when active)
  root.updateMatrixWorld(true);
  root.traverse((o) => { o.matrixAutoUpdate = false; });

  const update: WeatherSystemController['update'] = (weather, theme, dtSec, elapsedSec, _scene) => {
    void _scene;
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.25) : 0;
    const safeT = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const showStars = weather === 'clear' && theme === 'night', showClouds = weather === 'cloudy' || weather === 'rain' || weather === 'snow';
    const showRain = weather === 'rain', showSnow = weather === 'snow';
    starPoints.visible = showStars; cloudGroup.visible = showClouds; rainGroup.visible = showRain;
    for (const tier of snowTiers) tier.points.visible = showSnow;

    const lightningFlash = computeLightningFlash(weather, safeT);
    if (showStars) {
      for (let i = 0; i < STAR_COUNT; i++) {
        const tw = 0.62 + 0.38 * Math.sin(safeT * starTwinkleSpeed[i] + starPhase[i]), i3 = i * 3;
        starColors[i3] = starBaseRgb[i3] * tw; starColors[i3 + 1] = starBaseRgb[i3 + 1] * tw; starColors[i3 + 2] = starBaseRgb[i3 + 2] * tw;
      }
      starColorAttr.needsUpdate = true;
    }
    if (showClouds) {
      const cs = CLOUD_STYLES[weather === 'rain' || weather === 'snow' ? weather : 'cloudy'][theme];
      targetCloudColor.setHex(cs.color);
      if (lightningFlash > 0) targetCloudColor.lerp(lightningTint, lightningFlash * 0.45);
      for (const c of clouds) {
        if (safeDt > 0) { c.x = wrapCoord(c.x + c.vx * safeDt, -halfVol, volSize); c.z = wrapCoord(c.z + c.vz * safeDt, -halfVol, volSize); }
        c.sprite.position.set(c.x, c.yBase + Math.sin(safeT * 0.35 + c.phase) * 0.12, c.z);
        c.sprite.updateMatrix(); c.sprite.updateMatrixWorld(true);
        c.mat.color.copy(targetCloudColor);
        c.mat.opacity = clamp(cs.opacity * c.opacityJitter + lightningFlash * 0.08, 0.14, 0.28);
      }
    }
    if (showRain) {
      const rs = RAIN_STREAK_COLORS[theme];
      rainMat.color.setHex(rs.color); rainMat.opacity = clamp(rs.opacity + lightningFlash * 0.15, 0.2, 0.75);
      if (safeDt > 0) {
        for (let i = 0; i < RAIN_COUNT; i++) {
          let y = rainY[i] - rainSpeed[i] * safeDt;
          if (y < RAIN_BOTTOM_Y) y = wrapCoord(y, RAIN_BOTTOM_Y, RAIN_Y_SPAN);
          rainX[i] = wrapCoord(rainX[i] + RAIN_WIND_X * safeDt, -halfVol, volSize);
          rainY[i] = y;
          rainZ[i] = wrapCoord(rainZ[i] + RAIN_WIND_Z * safeDt, -halfVol, volSize);
          syncRainSegment(i);
        }
        rainPosAttr.needsUpdate = true;
      }
      const rHex = RIPPLE_COLORS[theme], peakOp = theme === 'sunny' ? 0.58 : 0.48;
      for (const r of ripples) {
        r.age += safeDt / r.duration;
        if (r.age >= 1) { r.age %= 1; const [rx, rz] = pickPedestalMarginSpot(); r.mesh.position.set(rx, RIPPLE_Y, rz); }
        const t = r.age;
        r.mesh.scale.setScalar(0.025 + t * (theme === 'sunny' ? 0.165 : 0.145));
        r.mesh.updateMatrix(); r.mesh.updateMatrixWorld(true);
        const fade = t < 0.16 ? t / 0.16 : Math.pow(1 - (t - 0.16) / 0.84, 1.5);
        r.mat.color.setHex(rHex); r.mat.opacity = clamp(fade * peakOp, 0, peakOp);
      }
    }
    if (showSnow) {
      const isDay = theme === 'sunny' || theme === 'mist', tex = (isDay ? snowBokehDayTex : snowBokehDarkTex) ?? particleSoftTex, hex = SNOW_COLORS[theme];
      for (const tier of snowTiers) {
        if (tier.mat.map !== tex) { tier.mat.map = tex; tier.mat.needsUpdate = true; }
        tier.mat.color.setHex(hex); tier.mat.size = isDay ? tier.sizeDay : tier.sizeDark; tier.mat.opacity = isDay ? tier.opacityDay : tier.opacityDark;
        for (let i = 0; i < tier.count; i++) {
          if (safeDt > 0) {
            tier.baseX[i] = wrapCoord(tier.baseX[i] + tier.driftX * safeDt, -halfVol, volSize);
            tier.y[i] = wrapCoord(tier.y[i] - tier.fallSpeed[i] * safeDt, SNOW_BOTTOM_Y, SNOW_Y_SPAN);
          }
          const i3 = i * 3;
          tier.positions[i3] = tier.baseX[i] + Math.sin(safeT * tier.swayFreq[i] + tier.phase[i]) * tier.swayAmp[i];
          tier.positions[i3 + 1] = tier.y[i];
          tier.positions[i3 + 2] = tier.baseZ[i] + Math.cos(safeT * tier.swayFreq[i] * 0.82 + tier.phase[i]) * tier.swayAmp[i] * 0.8;
        }
        tier.posAttr.needsUpdate = true;
      }
    }
    updateResult.lightningFlash = lightningFlash;
    return updateResult;
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return; disposed = true;
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    for (const t of trackedTexs) t.dispose();
    trackedGeos.length = trackedMats.length = trackedTexs.length = 0;
    root.clear();
  };

  return { root, update, dispose };
}

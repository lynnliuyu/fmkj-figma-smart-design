import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';

export interface SandboxPedestalController {
  root: THREE.Group;
  pedestalTopY: number;
  pedestalBottomY: number;
  update: (theme: StudioTheme, weather: WeatherType, elapsedSec: number) => void;
  dispose: () => void;
}

// 严丝合缝托住 55mm 厚户型楼板（楼板底面在 -0.055m，底座顶面在 -0.052m，咬合 3mm 彻底消除悬空缝隙）
const PEDESTAL_TOP_Y = -0.052;
const PEDESTAL_BOTTOM_Y = -0.22;

const DECK_HEIGHT = 0.082;
const DECK_CENTER_Y = PEDESTAL_TOP_Y - DECK_HEIGHT / 2; // -0.093m, top at -0.052m, bottom at -0.134m
export const PEDESTAL_DECK_MARGIN_M = 0.9;
const DECK_CORNER_RADIUS = 0.085;

const LOWER_INSET = 0.14;
const LOWER_HEIGHT = 0.058;
const LOWER_CENTER_Y = PEDESTAL_BOTTOM_Y + LOWER_HEIGHT / 2; // -0.191m, bottom at -0.220m, top at -0.162m

const RIM_STRIP_Y = -0.147;
const SHADOW_COLLAR_Y = -0.148;
const TOP_MARKINGS_Y = -0.0505;

interface PedestalThemeStyle {
  deckColor: number;
  lowerColor: number;
  collarColor: number;
  rimColor: number;
  rimBaseOpacity: number;
  rimPulseAmp: number;
  lineColor: number;
  lineOpacity: number;
  compassColor: number;
  compassOpacity: number;
  plaqueTint: number;
}

// 纯净中性建筑石材沙盘配色（彻底去除蓝色霓虹感，夜幕下改用克制暖香槟微光腰线）
const PEDESTAL_THEME_STYLES: Record<StudioTheme, PedestalThemeStyle> = {
  night: {
    deckColor: 0x515863,
    lowerColor: 0x353b44,
    collarColor: 0x0e0e10,
    rimColor: 0xded2bd,
    rimBaseOpacity: 0.29,
    rimPulseAmp: 0.05,
    lineColor: 0xb4b6ba,
    lineOpacity: 0.26,
    compassColor: 0xe6e7ea,
    compassOpacity: 0.65,
    plaqueTint: 0xeeeff2,
  },
  mist: {
    deckColor: 0x6b6d70,
    lowerColor: 0x505256,
    collarColor: 0x35373a,
    rimColor: 0xe6e4df,
    rimBaseOpacity: 0.24,
    rimPulseAmp: 0.1,
    lineColor: 0xe4e3df,
    lineOpacity: 0.34,
    compassColor: 0xf7f6f2,
    compassOpacity: 0.66,
    plaqueTint: 0xf3f2ee,
  },
  sunny: {
    deckColor: 0xadaaa5,
    lowerColor: 0x736e67,
    collarColor: 0x3c3e41,
    rimColor: 0xf0eee9,
    rimBaseOpacity: 0.22,
    rimPulseAmp: 0.08,
    lineColor: 0xf2f1ed,
    lineOpacity: 0.36,
    compassColor: 0xffffff,
    compassOpacity: 0.72,
    plaqueTint: 0xffffff,
  },
  sunset: {
    deckColor: 0x3d3229,
    lowerColor: 0x282019,
    collarColor: 0x17120e,
    rimColor: 0xe8b572,
    rimBaseOpacity: 0.46,
    rimPulseAmp: 0.18,
    lineColor: 0xf0d5b0,
    lineOpacity: 0.32,
    compassColor: 0xf8e2be,
    compassOpacity: 0.7,
    plaqueTint: 0xfaf0dc,
  },
};

const FROST_TINT = new THREE.Color(0xeceef0);

export function createPedestalShadow() {
  const material = new THREE.ShadowMaterial({ opacity: 0.5, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDeck;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 extent = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
        vDeck = vec4(position.xy * extent, 0.5 * extent - 2.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDeck;')
      .replace('#include <tonemapping_fragment>', `
        float dist = length(max(abs(vDeck.xy) - vDeck.zw, vec2(0.0)));
        float ambient = 0.65 * exp(-dist * 6.0) + 0.32 * exp(-dist * dist * 1.55);
        gl_FragColor.a = opacity * ambient + gl_FragColor.a * 0.18 * exp(-dist * 2.6);
        #include <tonemapping_fragment>`);
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.visible = false;
  return ground;
}

export function fitPedestalShadow(ground: THREE.Mesh, compiled: CompiledFloorPlan) {
  const bounds = compiled.boundsMm;
  const margin = PEDESTAL_DECK_MARGIN_M + 4;
  ground.position.set(mm(bounds.centerX), PEDESTAL_BOTTOM_Y - 0.002, mm(bounds.centerY));
  ground.scale.set(mm(bounds.width) + margin, mm(bounds.depth) + margin, 1);
}

/**
 * Builds a RoundedBoxGeometry with a true XZ corner radius even when height < 2 * cornerRadius.
 * Scaling along Y preserves exact XZ corner curvature while Three.js updates vertex normals cleanly.
 */
function createBeveledDeckGeometry(
  width: number,
  height: number,
  depth: number,
  cornerRadius: number,
  segments = 4
): THREE.BufferGeometry {
  const safeRadius = Math.min(cornerRadius, width * 0.4, depth * 0.4);
  const refHeight = Math.max(height, safeRadius * 2);
  const geo = new RoundedBoxGeometry(width, refHeight, depth, segments, safeRadius);
  if (refHeight > height) {
    geo.scale(1, height / refHeight, 1);
  }
  return geo;
}

function createScaleMarkingsGeometry(
  houseHalfW: number,
  houseHalfD: number,
  frameHalfW: number,
  frameHalfD: number,
  y: number
): THREE.BufferGeometry {
  const verts: number[] = [];
  const pushSeg = (x1: number, z1: number, x2: number, z2: number) => {
    verts.push(x1, y, z1, x2, y, z2);
  };

  // Outer hairline framing rectangle
  pushSeg(-frameHalfW, -frameHalfD, frameHalfW, -frameHalfD);
  pushSeg(frameHalfW, -frameHalfD, frameHalfW, frameHalfD);
  pushSeg(frameHalfW, frameHalfD, -frameHalfW, frameHalfD);
  pushSeg(-frameHalfW, frameHalfD, -frameHalfW, -frameHalfD);

  // Subtle corner L-brackets framing the inner house footprint
  const bracketPad = 0.12;
  const bx = Math.min(houseHalfW + bracketPad, frameHalfW - 0.08);
  const bz = Math.min(houseHalfD + bracketPad, frameHalfD - 0.08);
  const arm = 0.18;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * bx;
      const cz = sz * bz;
      pushSeg(cx, cz, cx - sx * arm, cz);
      pushSeg(cx, cz, cx, cz - sz * arm);
    }
  }

  // 1m architectural scale tick notches along the outer rim
  const xTickCount = Math.floor(frameHalfW);
  for (let i = -xTickCount; i <= xTickCount; i++) {
    const tickLen = i === 0 ? 0.12 : 0.075;
    pushSeg(i, -frameHalfD, i, -frameHalfD + tickLen);
    pushSeg(i, frameHalfD, i, frameHalfD - tickLen);
  }
  const zTickCount = Math.floor(frameHalfD);
  for (let i = -zTickCount; i <= zTickCount; i++) {
    const tickLen = i === 0 ? 0.12 : 0.075;
    pushSeg(-frameHalfW, i, -frameHalfW + tickLen, i);
    pushSeg(frameHalfW, i, frameHalfW - tickLen, i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

function createNorthCompassGeometry(cx: number, y: number, cz: number): THREE.BufferGeometry {
  const verts: number[] = [];
  const pushSeg = (x1: number, z1: number, x2: number, z2: number) => {
    verts.push(cx + x1, y, cz + z1, cx + x2, y, cz + z2);
  };

  // Subtle octagonal compass ring
  const ringSegs = 12;
  const ringR = 0.086;
  for (let i = 0; i < ringSegs; i++) {
    const a0 = (i / ringSegs) * Math.PI * 2;
    const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
    pushSeg(Math.cos(a0) * ringR, Math.sin(a0) * ringR, Math.cos(a1) * ringR, Math.sin(a1) * ringR);
  }

  // Crisp North chevron pointing toward -Z
  pushSeg(0, -0.112, -0.048, 0.012);
  pushSeg(0, -0.112, 0.048, 0.012);
  pushSeg(-0.048, 0.012, 0, -0.02);
  pushSeg(0.048, 0.012, 0, -0.02);

  // Geometric 'N' glyph positioned just south of the chevron
  const nTop = 0.028;
  const nBot = 0.074;
  const nHalfW = 0.019;
  pushSeg(-nHalfW, nBot, -nHalfW, nTop);
  pushSeg(-nHalfW, nTop, nHalfW, nBot);
  pushSeg(nHalfW, nBot, nHalfW, nTop);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

function createNameplateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle architectural frame & hairline brackets
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.font = '600 32px "JetBrains Mono", "SF Mono", "Consolas", "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('EEVEE 3D TWIN \u00B7 1:50', canvas.width / 2, canvas.height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createSandboxPedestal(compiled: CompiledFloorPlan): SandboxPedestalController {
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

  const deckW = houseW + PEDESTAL_DECK_MARGIN_M;
  const deckD = houseD + PEDESTAL_DECK_MARGIN_M;

  const root = new THREE.Group();
  root.name = 'sandbox_pedestal_root';
  root.position.set(cxM, 0, czM);

  // 1. Upper Beveled Stage Deck (哑光建筑石材底座，稳稳承托整栋户型)
  const deckGeo = trackGeo(
    createBeveledDeckGeometry(deckW, DECK_HEIGHT, deckD, DECK_CORNER_RADIUS, 2)
  );
  const deckMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.deckColor,
      roughness: 0.78,
      metalness: 0.04,
    })
  );
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.name = 'pedestal_upper_deck';
  deckMesh.position.y = DECK_CENTER_Y;
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  root.add(deckMesh);

  // 2a. Recessed Shadow Collar
  const collarW = Math.max(0.5, deckW - 0.11);
  const collarD = Math.max(0.5, deckD - 0.11);
  const collarGeo = trackGeo(
    createBeveledDeckGeometry(collarW, 0.034, collarD, 0.05, 2)
  );
  const collarMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.collarColor,
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.name = 'pedestal_shadow_collar';
  collarMesh.position.y = SHADOW_COLLAR_Y;
  root.add(collarMesh);

  // 2b. Luminous Ambient Rim Strip
  const rimW = Math.max(0.5, deckW - 0.054);
  const rimD = Math.max(0.5, deckD - 0.054);
  const rimGeo = trackGeo(
    createBeveledDeckGeometry(rimW, 0.009, rimD, 0.045, 2)
  );
  const rimMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: PEDESTAL_THEME_STYLES.night.rimColor,
      transparent: true,
      opacity: PEDESTAL_THEME_STYLES.night.rimBaseOpacity,
      depthWrite: false,
    })
  );
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.name = 'pedestal_luminous_rim';
  rimMesh.position.y = RIM_STRIP_Y;
  root.add(rimMesh);

  // 2c. Inset Lower Tier
  const lowerW = Math.max(0.5, deckW - LOWER_INSET);
  const lowerD = Math.max(0.5, deckD - LOWER_INSET);
  const lowerGeo = trackGeo(
    createBeveledDeckGeometry(lowerW, LOWER_HEIGHT, lowerD, Math.max(0.08, DECK_CORNER_RADIUS - 0.03), 1)
  );
  const lowerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PEDESTAL_THEME_STYLES.night.lowerColor,
      roughness: 0.72,
      metalness: 0.06,
    })
  );
  const lowerMesh = new THREE.Mesh(lowerGeo, lowerMat);
  lowerMesh.name = 'pedestal_lower_tier';
  lowerMesh.position.y = LOWER_CENTER_Y;
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  root.add(lowerMesh);

  // 3a. Architectural Scale Ticks & Framing Lines (single LineSegments draw call)
  const frameHalfW = houseHalfW + 0.34;
  const frameHalfD = houseHalfD + 0.34;
  const markingsGeo = trackGeo(
    createScaleMarkingsGeometry(houseHalfW, houseHalfD, frameHalfW, frameHalfD, TOP_MARKINGS_Y)
  );
  const markingsMat = trackMat(
    new THREE.LineBasicMaterial({
      color: PEDESTAL_THEME_STYLES.night.lineColor,
      transparent: true,
      opacity: PEDESTAL_THEME_STYLES.night.lineOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const markingsLines = new THREE.LineSegments(markingsGeo, markingsMat);
  markingsLines.name = 'pedestal_scale_markings';
  markingsLines.renderOrder = 2;
  root.add(markingsLines);

  // 3b. North Compass Chevron at NW corner
  const compassGeo = trackGeo(
    createNorthCompassGeometry(-houseHalfW - 0.22, TOP_MARKINGS_Y, -houseHalfD - 0.22)
  );
  const compassMat = trackMat(
    new THREE.LineBasicMaterial({
      color: PEDESTAL_THEME_STYLES.night.compassColor,
      transparent: true,
      opacity: PEDESTAL_THEME_STYLES.night.compassOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
  );
  const compassLines = new THREE.LineSegments(compassGeo, compassMat);
  compassLines.name = 'pedestal_north_compass';
  compassLines.renderOrder = 2;
  root.add(compassLines);

  // 3c. Optional Architectural Nameplate on front-south bevel face (DOM-guarded)
  const nameplateTex = trackTex(createNameplateTexture());
  let nameplateMat: THREE.MeshBasicMaterial | null = null;
  let nameplateBezelMat: THREE.MeshStandardMaterial | null = null;
  if (nameplateTex) {
    const plaqueW = clamp(deckW * 0.24, 0.96, 1.56);
    const plaqueH = plaqueW * 0.085;
    const bezelD = 0.024;

    const bezelGeo = trackGeo(new THREE.BoxGeometry(plaqueW + 0.02, plaqueH + 0.012, bezelD));
    nameplateBezelMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x0f1218,
        roughness: 0.42,
        metalness: 0.35,
      })
    );
    const bezelMesh = new THREE.Mesh(bezelGeo, nameplateBezelMat);
    bezelMesh.name = 'pedestal_nameplate_bezel';
    const plaqueY = (PEDESTAL_TOP_Y + PEDESTAL_BOTTOM_Y) * 0.5;
    bezelMesh.position.set(0, plaqueY, deckD / 2 - bezelD * 0.25);
    root.add(bezelMesh);

    const plaqueGeo = trackGeo(new THREE.PlaneGeometry(plaqueW, plaqueH));
    nameplateMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: nameplateTex,
        color: PEDESTAL_THEME_STYLES.night.plaqueTint,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    const plaqueMesh = new THREE.Mesh(plaqueGeo, nameplateMat);
    plaqueMesh.name = 'pedestal_nameplate';
    plaqueMesh.position.set(0, plaqueY, deckD / 2 + bezelD * 0.25 + 0.001);
    plaqueMesh.renderOrder = 3;
    root.add(plaqueMesh);
  }

  // Pre-allocated scratch colors to prevent per-frame heap allocations
  const targetDeckColor = new THREE.Color();
  const targetLowerColor = new THREE.Color();
  const targetCollarColor = new THREE.Color();
  const targetRimColor = new THREE.Color();
  const targetLineColor = new THREE.Color();
  const targetCompassColor = new THREE.Color();

  let initialized = false;
  let prevElapsedSec = 0;

  const update = (theme: StudioTheme, weather: WeatherType, elapsedSec: number): void => {
    const style = PEDESTAL_THEME_STYLES[theme];

    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const rawDt = safeElapsed - prevElapsedSec;
    prevElapsedSec = safeElapsed;

    // Snap on first call, time resets, or large discrete jumps; smooth exponential lerp in animation loops
    const alpha =
      !initialized || rawDt < 0 || rawDt >= 0.4
        ? 1
        : 1 - Math.exp(-8 * rawDt);
    initialized = true;

    targetDeckColor.setHex(style.deckColor);
    targetLowerColor.setHex(style.lowerColor);
    targetCollarColor.setHex(style.collarColor);
    targetRimColor.setHex(style.rimColor);
    targetLineColor.setHex(style.lineColor);
    targetCompassColor.setHex(style.compassColor);

    let targetDeckRoughness = 0.78;
    let targetDeckMetalness = 0.04;
    let targetLowerRoughness = 0.84;
    let targetLowerMetalness = 0.03;

    if (weather === 'rain') {
      targetDeckRoughness = 0.24;
      targetDeckMetalness = 0.2;
      targetLowerRoughness = 0.28;
      targetLowerMetalness = 0.16;
      targetDeckColor.multiplyScalar(0.86);
      targetLowerColor.multiplyScalar(0.86);
    } else if (weather === 'snow') {
      targetDeckColor.lerp(FROST_TINT, 0.22);
      targetLowerColor.lerp(FROST_TINT, 0.16);
      targetDeckRoughness = 0.68;
      targetDeckMetalness = 0.06;
    }

    if (alpha >= 1) {
      deckMat.color.copy(targetDeckColor);
      lowerMat.color.copy(targetLowerColor);
      collarMat.color.copy(targetCollarColor);
      deckMat.roughness = targetDeckRoughness;
      deckMat.metalness = targetDeckMetalness;
      lowerMat.roughness = targetLowerRoughness;
      lowerMat.metalness = targetLowerMetalness;
    } else {
      deckMat.color.lerp(targetDeckColor, alpha);
      lowerMat.color.lerp(targetLowerColor, alpha);
      collarMat.color.lerp(targetCollarColor, alpha);
      deckMat.roughness += (targetDeckRoughness - deckMat.roughness) * alpha;
      deckMat.metalness += (targetDeckMetalness - deckMat.metalness) * alpha;
      lowerMat.roughness += (targetLowerRoughness - lowerMat.roughness) * alpha;
      lowerMat.metalness += (targetLowerMetalness - lowerMat.metalness) * alpha;
    }

    const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 1.45);
    const weatherGlowBoost = weather === 'rain' ? 0.08 : 0;
    rimMat.color.copy(targetRimColor);
    rimMat.opacity = clamp(
      style.rimBaseOpacity + style.rimPulseAmp * breathe + weatherGlowBoost,
      0.1,
      0.96
    );

    markingsMat.color.copy(targetLineColor);
    markingsMat.opacity = style.lineOpacity;
    compassMat.color.copy(targetCompassColor);
    compassMat.opacity = style.compassOpacity;

    if (nameplateMat) {
      nameplateMat.color.setHex(style.plaqueTint);
    }
    if (nameplateBezelMat) {
      nameplateBezelMat.color.copy(targetCollarColor);
    }
  };

  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const geo of trackedGeos) geo.dispose();
    for (const mat of trackedMats) mat.dispose();
    for (const tex of trackedTexs) tex.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
    trackedTexs.length = 0;
    root.clear();
  };

  return {
    root,
    pedestalTopY: PEDESTAL_TOP_Y,
    pedestalBottomY: PEDESTAL_BOTTOM_Y,
    update,
    dispose,
  };
}

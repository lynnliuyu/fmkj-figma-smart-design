import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mm } from '../core/geometryUtils';
import { facingToRotationY, getOpeningDimensions, type WallGeometryInfo } from '../core/placementSolver';
import type { CompiledFloorPlan, RoomSpec, StudioTheme, Vec2Mm, WallSpec } from '../core/types';
import {
  clearDynamicStaticBatch, collectMeshesFromRoots, createDynamicStaticBatch,
  freezeStaticSubtree, syncDynamicStaticBatch,
} from './smartFxShared';
import type { SmartHomeState } from './smartHomeTypes';

export const SERPENTINE_MAIN_HORIZONTAL_SEGMENTS = 56;
export const SERPENTINE_SHEER_HORIZONTAL_SEGMENTS = 48;
export const SERPENTINE_VERTICAL_SEGMENTS = 10;
export const CURTAIN_Z_GATHER_THICKEN_MAX = 0.82;

export interface SerpentineDrapeOptions {
  xStart: number; xEnd: number; heightM: number;
  horizontalSteps?: number; verticalSteps?: number; waveAmplitudeM?: number;
  wavePitchM?: number; phaseOffset?: number; headingHeightRatio?: number;
}

export function buildSerpentineDrapeGeometry(opts: SerpentineDrapeOptions): THREE.BufferGeometry {
  const hSteps = Math.max(44, Math.floor(opts.horizontalSteps ?? SERPENTINE_MAIN_HORIZONTAL_SEGMENTS));
  const vSteps = Math.max(4, Math.floor(opts.verticalSteps ?? SERPENTINE_VERTICAL_SEGMENTS));
  const h = Math.max(0.12, opts.heightM), span = Math.abs(opts.xEnd - opts.xStart), dir = opts.xEnd >= opts.xStart ? 1 : -1;
  const amp = opts.waveAmplitudeM ?? 0.042, pitch = Math.max(0.06, opts.wavePitchM ?? 0.145), phase = opts.phaseOffset ?? 0;
  const headingRatio = clamp(opts.headingHeightRatio ?? 0.085, 0.04, 0.18);
  const fullWaves = Math.max(4.5, Math.round(span / pitch) + 0.5), omega = fullWaves * Math.PI * 2;
  const cols = hSteps + 1, positions = new Float32Array(cols * (vSteps + 1) * 3), uvs = new Float32Array(cols * (vSteps + 1) * 2);
  const indices: number[] = [];

  for (let r = 0; r <= vSteps; r++) {
    const v = r / vSteps, y = v * h;
    const headingBlend = v > 1 - headingRatio ? (v - (1 - headingRatio)) / headingRatio : 0;
    const vFull = headingBlend > 0 ? 1 - headingBlend * 0.24 : 1 + (1 - v) * 0.12;
    const hemOrg = (1 - Math.min(1, v * 3)) * 0.0012;
    const headerTuck = headingBlend > 0 ? Math.sin(headingBlend * Math.PI) * -0.005 : 0;
    for (let c = 0; c <= hSteps; c++) {
      const u = c / hSteps, theta = u * omega + phase, vi = r * cols + c;
      const sWave = Math.sin(theta) - 0.11 * Math.sin(theta * 3);
      const xBunch = -dir * Math.sin(theta * 2) * amp * 0.16 * Math.sin(u * Math.PI) * (1 - headingBlend * 0.45);
      positions[vi * 3] = opts.xStart + (opts.xEnd - opts.xStart) * u + xBunch;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = sWave * amp * vFull + Math.sin(u * Math.PI * 3.1 + phase * 0.5) * hemOrg + headerTuck;
      uvs[vi * 2] = u * Math.max(1, fullWaves * 0.6); uvs[vi * 2 + 1] = v;
    }
  }
  for (let r = 0; r < vSteps; r++) for (let c = 0; c < hSteps; c++) {
    const a = r * cols + c, d = (r + 1) * cols + c;
    indices.push(a, a + 1, d, a + 1, d + 1, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices); geo.computeVertexNormals(); geo.computeBoundingBox(); geo.computeBoundingSphere();
  return geo;
}

export function buildDualCurtainTrackGeometry(trackWidthM: number, mainTrackZ: number, sheerTrackZ: number, wallFaceZ?: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], w = Math.max(0.4, trackWidthM), tH = 0.017, tD = 0.022;
  const pushBox = (bw: number, bh: number, bd: number, x: number, y: number, z: number) => parts.push(new THREE.BoxGeometry(bw, bh, bd).translate(x, y, z));
  pushBox(w, tH, tD, 0, 0, mainTrackZ);
  pushBox(w, tH, tD * 0.9, 0, 0, sheerTrackZ);
  const midZ = (mainTrackZ + sheerTrackZ) * 0.5, housingD = Math.abs(mainTrackZ - sheerTrackZ) + tD + 0.018;
  pushBox(w + 0.016, 0.012, housingD, 0, tH * 0.5 + 0.006, midZ);
  for (const sx of [-1, 1] as const) pushBox(0.01, tH + 0.012, housingD, sx * (w * 0.5 + 0.005), 0.004, midZ);
  if (typeof wallFaceZ === 'number') {
    const bridgeD = Math.min(mainTrackZ, sheerTrackZ) - tD * 0.5 - wallFaceZ;
    if (bridgeD > 0.004) {
      for (const cx of w > 2.2 ? [-w * 0.42, 0, w * 0.42] : [-w * 0.38, w * 0.38]) pushBox(0.016, 0.014, bridgeD + 0.01, cx, tH * 0.45, wallFaceZ + bridgeD * 0.5);
    }
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) return new THREE.BoxGeometry(w, tH, housingD);
  merged.computeBoundingBox(); merged.computeBoundingSphere();
  return merged;
}

export function buildCurtainMotorBoxGeometry(heightM = 0.21): THREE.BufferGeometry {
  const h = Math.max(0.14, heightM);
  const parts = [
    new THREE.BoxGeometry(0.044, 0.032, 0.046).translate(0, -0.014, 0),
    new THREE.CylinderGeometry(0.021, 0.021, h - 0.036, 16).translate(0, -0.03 - (h - 0.036) * 0.5, 0),
    new THREE.CylinderGeometry(0.019, 0.016, 0.014, 16).translate(0, -h + 0.002, 0),
  ];
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) return new THREE.BoxGeometry(0.042, h, 0.042);
  merged.computeBoundingBox(); merged.computeBoundingSphere();
  return merged;
}

let cachedCurtainWeaveTexture: THREE.CanvasTexture | null = null;
export function createCurtainWeaveTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedCurtainWeaveTexture) return cachedCurtainWeaveTexture;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const ctx = c.getContext('2d'); if (!ctx) return null;
  ctx.fillStyle = '#dcdad6'; ctx.fillRect(0, 0, 64, 64);
  for (let x = 0; x < 64; x += 2) {
    const s = 212 + Math.round(Math.sin(x * 0.9) * 10 + ((x * 7) % 9) - 4);
    ctx.fillStyle = `rgb(${s},${s - 1},${s - 3})`; ctx.fillRect(x, 0, 1, 64);
  }
  for (let y = 0; y < 64; y += 3) {
    ctx.fillStyle = `rgba(38, 34, 30, ${(0.05 + ((y * 13) % 7) * 0.008).toFixed(3)})`; ctx.fillRect(0, y, 64, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(8, 12); tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return (cachedCurtainWeaveTexture = tex);
}

export interface LuxuryCurtainPalette { mainColor: number; sheenColor: number; sheerColor: number; sheerOpacity: number; }
const CURTAIN_PALETTES = {
  master: {
    night: { mainColor: 0x8a8176, sheenColor: 0xc5bbb0, sheerColor: 0xe6ecf6, sheerOpacity: 0.42 },
    sunset: { mainColor: 0x877e73, sheenColor: 0xbaae9f, sheerColor: 0xf4ece0, sheerOpacity: 0.44 },
    day: { mainColor: 0xa39b90, sheenColor: 0xd0c8bc, sheerColor: 0xf5f2ec, sheerOpacity: 0.48 },
  },
  bed: {
    night: { mainColor: 0x6d6962, sheenColor: 0xa49e94, sheerColor: 0xdde5f0, sheerOpacity: 0.4 },
    sunset: { mainColor: 0x8e877e, sheenColor: 0xbfb8ae, sheerColor: 0xf0eae0, sheerOpacity: 0.42 },
    day: { mainColor: 0xb7b2aa, sheenColor: 0xd9d5ce, sheerColor: 0xf3f4f0, sheerOpacity: 0.46 },
  },
  pub: {
    night: { mainColor: 0x766c61, sheenColor: 0xae9f8f, sheerColor: 0xe2e8f2, sheerOpacity: 0.41 },
    sunset: { mainColor: 0xa59889, sheenColor: 0xd4c3ae, sheerColor: 0xf7ebd9, sheerOpacity: 0.44 },
    day: { mainColor: 0xd1c8bc, sheenColor: 0xebe4da, sheerColor: 0xf4f2ec, sheerOpacity: 0.48 },
  },
} as const;

export function resolveCurtainFabricPalette(roomType: string, theme: StudioTheme): LuxuryCurtainPalette {
  const bucket = roomType === 'master_bedroom' ? CURTAIN_PALETTES.master : roomType === 'bedroom' || roomType === 'study' ? CURTAIN_PALETTES.bed : CURTAIN_PALETTES.pub;
  return theme === 'night' ? bucket.night : theme === 'sunset' ? bucket.sunset : bucket.day;
}

export interface CurtainKinematicsResult {
  mainScaleX: number; mainScaleZ: number; mainZOffsetM: number;
  sheerScaleX: number; sheerScaleZ: number; sheerZOffsetM: number; swayRad: number;
}

export function computeSerpentineCurtainKinematics(
  openFracRaw: number, mainAmplitudeM: number, sheerAmplitudeM: number,
  elapsedSec = 0, motionVelocity = 0, out?: CurtainKinematicsResult,
): CurtainKinematicsResult {
  const openFrac = clamp(openFracRaw, 0, 1), mainOpen = clamp(openFrac * 1.04, 0, 1), sheerOpen = clamp((openFrac - 0.28) / 0.72, 0, 1);
  const mainScaleX = 1 - mainOpen * 0.8, mainScaleZ = 1 + Math.pow(mainOpen, 0.85) * CURTAIN_Z_GATHER_THICKEN_MAX;
  const mainZOffsetM = (mainScaleZ - 1) * mainAmplitudeM * 0.72;
  const sheerScaleX = 1 - sheerOpen * 0.72, sheerScaleZ = 1 + Math.pow(sheerOpen, 0.9) * 0.55;
  const sheerZOffsetM = (sheerScaleZ - 1) * sheerAmplitudeM * 0.65;
  const swayRad = Math.sin(elapsedSec * 1.65) * (0.0012 + clamp(Math.abs(motionVelocity), 0, 1) * 0.011);
  if (out) {
    out.mainScaleX = mainScaleX; out.mainScaleZ = mainScaleZ; out.mainZOffsetM = mainZOffsetM;
    out.sheerScaleX = sheerScaleX; out.sheerScaleZ = sheerScaleZ; out.sheerZOffsetM = sheerZOffsetM; out.swayRad = swayRad;
    return out;
  }
  return { mainScaleX, mainScaleZ, mainZOffsetM, sheerScaleX, sheerScaleZ, sheerZOffsetM, swayRad };
}

export interface CurtainScalarTrack { from: number; to: number; current: number; elapsed: number; duration: number; }
export interface ResidentialCurtainRig {
  openingId: string; wallId: string; roomType: string;
  rootGroup: THREE.Group; rodGroup: THREE.Group; wingsGroup: THREE.Group;
  leftPivot: THREE.Group; rightPivot: THREE.Group; sheerLeftPivot: THREE.Group; sheerRightPivot: THREE.Group;
  drapeMat: THREE.MeshPhysicalMaterial; sheerMat: THREE.MeshStandardMaterial;
  mainBaseZ: number; sheerBaseZ: number; mainAmplitudeM: number; sheerAmplitudeM: number;
  moonlightMesh: THREE.Mesh | null; moonlightMat: THREE.MeshBasicMaterial | null;
  bottomYmm: number; fullHeightMm: number; openTrack: CurtainScalarTrack; currentOpenPercent: number; currentMoonOpacity: number;
}
export interface ResidentialCurtainSubsystem {
  curtainsGroup: THREE.Group; curtainRigs: ResidentialCurtainRig[]; curtainRigByOpeningId: Map<string, ResidentialCurtainRig>;
  setFirstPersonMode: (active: boolean) => void; trackMat: THREE.MeshStandardMaterial; motorMat: THREE.MeshStandardMaterial;
  update: (params: {
    state: SmartHomeState; dtSec: number; elapsedSec: number; theme: StudioTheme; cutWallIds: Set<string>;
    cutHeightMm: number; lerpSmooth: number; isFirstFrame: boolean; hasActiveSolarBeam: boolean; curtainTransitionDurationSec: number;
    stepTrack: (track: CurtainScalarTrack, target: number, dtSec: number, durationSec: number, snap: boolean) => number;
  }) => void;
  dispose: () => void;
}
export interface CreateResidentialCurtainSubsystemOptions {
  compiled: CompiledFloorPlan; wallMap: ReadonlyMap<string, WallSpec>; wallGeoMap: ReadonlyMap<string, WallGeometryInfo>;
  boundsCenter: Vec2Mm; moonlightTex: THREE.Texture | null; curtainTransitionDurationSec: number;
  resolveWallInteriorSide: (wallGeo: WallGeometryInfo, wx: number, wy: number, rooms: RoomSpec[], boundsCenter: Vec2Mm) => { inwardNormal: Vec2Mm; interiorRoom: RoomSpec | undefined };
  getRoomCeilingHeightMm: (room: RoomSpec | undefined, compiled: CompiledFloorPlan) => number;
  makeSmartGroup: (name: string, kind: 'curtain', entityId: string, pos: [number, number, number], rotY: number, extraUserData?: Record<string, unknown>) => THREE.Group;
}

export function createResidentialCurtainSubsystem(opts: CreateResidentialCurtainSubsystemOptions): ResidentialCurtainSubsystem {
  const { compiled, wallMap, wallGeoMap, boundsCenter, moonlightTex, curtainTransitionDurationSec, resolveWallInteriorSide, getRoomCeilingHeightMm, makeSmartGroup } = opts;
  const ownedGeos: THREE.BufferGeometry[] = [], ownedMats: THREE.Material[] = [], ownedTexs: THREE.Texture[] = [];
  const tGeo = <T extends THREE.BufferGeometry>(g: T) => (ownedGeos.push(g), g);
  const tMat = <T extends THREE.Material>(m: T) => (ownedMats.push(m), m);

  const weaveTex = createCurtainWeaveTexture(), initPal = resolveCurtainFabricPalette('living', 'night');
  // Preserve MeshPhysicalMaterial with sheen > 0.3
  const sharedDrapeMat = tMat(new THREE.MeshPhysicalMaterial({
    color: initPal.mainColor, roughness: 0.92, metalness: 0, sheen: 0.48, sheenRoughness: 0.72,
    sheenColor: new THREE.Color(initPal.sheenColor), side: THREE.DoubleSide, ...(weaveTex ? { map: weaveTex } : {}),
  }));
  const sharedSheerMat = tMat(new THREE.MeshStandardMaterial({
    color: initPal.sheerColor, roughness: 0.88, metalness: 0, transparent: true, opacity: initPal.sheerOpacity, depthWrite: false, side: THREE.DoubleSide,
  }));
  const dualTrackMat = tMat(new THREE.MeshStandardMaterial({ color: 0x524d47, roughness: 0.36, metalness: 0.62 }));
  const motorMat = tMat(new THREE.MeshStandardMaterial({ color: 0x3a3734, roughness: 0.34, metalness: 0.68 }));
  const sharedMotorGeo = tGeo(buildCurtainMotorBoxGeometry(0.21));

  const curtainsGroup = new THREE.Group(); curtainsGroup.name = 'fx_curtains';
  const curtainRigs: ResidentialCurtainRig[] = [];
  const moonlightPlacements: Array<{ pos: [number, number, number]; rotY: number; widthM: number; depthM: number }> = [];

  for (const opening of compiled.spec.openings) {
    if (opening.type !== 'floor_window' && opening.type !== 'bay_window' && opening.type !== 'standard_window') continue;
    const dim = getOpeningDimensions(opening, compiled.standards);
    if (opening.type === 'standard_window' && dim.width < 1300) continue;
    const wall = wallMap.get(opening.wallId), wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) continue;

    const wx = wall.start[0] + wallGeo.tx * opening.offsetAlongWall, wy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(wallGeo, wx, wy, compiled.spec.rooms, boundsCenter);
    const floorElevMm = interiorRoom?.floorElevationMm ?? 0, ceilingMm = getRoomCeilingHeightMm(interiorRoom, compiled);
    const rodYmm = Math.min(2660, ceilingMm - 45, Math.max(dim.sillHeight + dim.height + 95, ceilingMm - 95));
    const isWet = interiorRoom?.type === 'kitchen' || interiorRoom?.type === 'bathroom';
    const bottomYmm = isWet && dim.sillHeight > 300 ? dim.sillHeight + 16 : floorElevMm + 6;
    const fullHeightMm = Math.max(240, rodYmm - bottomYmm), fullHeightM = mm(fullHeightMm);
    const rotY = facingToRotationY(inwardNormal[0], inwardNormal[1]);
    const rootGroup = makeSmartGroup(`fx_curtain_${opening.id}`, 'curtain', `curtain_${opening.id}`, [mm(wx), 0, mm(wy)], rotY, { openingId: opening.id });

    const wallFaceZm = mm(wallGeo.thickness / 2), bayClear = opening.type === 'bay_window' ? 0.258 : 0;
    const sheerTrackZm = wallFaceZm + bayClear + 0.036, mainTrackZm = wallFaceZm + bayClear + 0.098;
    const trackWidthM = mm(dim.width + 280), wingSpanM = trackWidthM * 0.5, mainAmp = 0.04, sheerAmp = 0.018;

    const rodGroup = new THREE.Group(); rodGroup.name = `curtain_dual_track_${opening.id}`; rodGroup.position.set(0, mm(rodYmm), 0);
    const trackMesh = new THREE.Mesh(tGeo(buildDualCurtainTrackGeometry(trackWidthM, mainTrackZm, sheerTrackZm, wallFaceZm)), dualTrackMat);
    trackMesh.name = `curtain_track_extrusion_${opening.id}`; trackMesh.castShadow = false; trackMesh.receiveShadow = true; rodGroup.add(trackMesh);
    const motorMesh = new THREE.Mesh(sharedMotorGeo, motorMat);
    motorMesh.name = `curtain_silent_motor_${opening.id}`; motorMesh.position.set(wingSpanM - 0.022, -0.008, mainTrackZm - 0.016); motorMesh.castShadow = false; motorMesh.receiveShadow = true;
    rodGroup.add(motorMesh); rootGroup.add(rodGroup);

    const wingsGroup = new THREE.Group(); wingsGroup.name = `curtain_wings_${opening.id}`; wingsGroup.position.set(0, mm(bottomYmm), 0);
    const makePivot = (name: string, px: number, z: number, x0: number, x1: number, mat: THREE.Material, geoOpts: Omit<SerpentineDrapeOptions, 'xStart' | 'xEnd' | 'heightM'>, ro: number) => {
      const p = new THREE.Group(); p.name = name; p.position.set(px, 0, z);
      const m = new THREE.Mesh(tGeo(buildSerpentineDrapeGeometry({ xStart: x0, xEnd: x1, heightM: fullHeightM, ...geoOpts })), mat);
      m.name = `${name}_mesh`; m.castShadow = false; m.receiveShadow = true; m.renderOrder = ro;
      p.add(m); wingsGroup.add(p); return p;
    };
    const mOpts = { horizontalSteps: SERPENTINE_MAIN_HORIZONTAL_SEGMENTS, verticalSteps: SERPENTINE_VERTICAL_SEGMENTS, waveAmplitudeM: mainAmp, wavePitchM: 0.145 };
    const sOpts = { horizontalSteps: SERPENTINE_SHEER_HORIZONTAL_SEGMENTS, verticalSteps: 6, waveAmplitudeM: sheerAmp, wavePitchM: 0.115 };
    const leftPivot = makePivot(`curtain_main_left_${opening.id}`, -wingSpanM, mainTrackZm, 0, wingSpanM + 0.012, sharedDrapeMat, { ...mOpts, phaseOffset: 0 }, 2);
    const rightPivot = makePivot(`curtain_main_right_${opening.id}`, wingSpanM, mainTrackZm, -wingSpanM - 0.012, 0, sharedDrapeMat, { ...mOpts, phaseOffset: Math.PI }, 2);
    const sheerLeftPivot = makePivot(`curtain_sheer_left_${opening.id}`, -wingSpanM, sheerTrackZm, 0, wingSpanM + 0.008, sharedSheerMat, { ...sOpts, phaseOffset: 0.5 }, 1);
    const sheerRightPivot = makePivot(`curtain_sheer_right_${opening.id}`, wingSpanM, sheerTrackZm, -wingSpanM - 0.008, 0, sharedSheerMat, { ...sOpts, phaseOffset: Math.PI + 0.5 }, 1);
    rootGroup.add(wingsGroup);

    if (moonlightTex) {
      const spillD = clamp(mm(dim.height) * 0.78, 1.05, 2.05), lz = wallFaceZm + spillD * 0.5 + 0.04;
      moonlightPlacements.push({ pos: [mm(wx) + Math.sin(rotY) * lz, mm(floorElevMm) + 0.022, mm(wy) + Math.cos(rotY) * lz], rotY, widthM: mm(dim.width) * 0.96, depthM: spillD });
    } else moonlightPlacements.push({ pos: [0, 0, 0], rotY: 0, widthM: 0, depthM: 0 });

    curtainsGroup.add(rootGroup);
    curtainRigs.push({
      openingId: opening.id, wallId: opening.wallId, roomType: interiorRoom?.type ?? 'living', rootGroup, rodGroup, wingsGroup,
      leftPivot, rightPivot, sheerLeftPivot, sheerRightPivot, drapeMat: sharedDrapeMat, sheerMat: sharedSheerMat,
      mainBaseZ: mainTrackZm, sheerBaseZ: sheerTrackZm, mainAmplitudeM: mainAmp, sheerAmplitudeM: sheerAmp,
      moonlightMesh: null, moonlightMat: null, bottomYmm, fullHeightMm,
      openTrack: { from: 35, to: 35, current: 35, elapsed: curtainTransitionDurationSec, duration: curtainTransitionDurationSec },
      currentOpenPercent: 35, currentMoonOpacity: 0,
    });
  }

  const curtainRigByOpeningId = new Map(curtainRigs.map((r) => [r.openingId, r]));
  let moonlightMesh: THREE.Mesh | null = null;
  let moonPosAttr: THREE.BufferAttribute | null = null, moonColAttr: THREE.BufferAttribute | null = null;
  const moonColorScratch = new THREE.Color();
  if (moonlightTex && curtainRigs.length > 0) {
    const n = curtainRigs.length;
    const pos = new Float32Array(n * 12), uvs = new Float32Array(n * 8), cols = new Float32Array(n * 12), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const b = i * 4;
      uvs.set([0, 1, 1, 1, 0, 0, 1, 0], i * 8);
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    const moonGeo = tGeo(new THREE.BufferGeometry());
    moonPosAttr = new THREE.BufferAttribute(pos, 3);
    moonColAttr = new THREE.BufferAttribute(cols, 3);
    moonGeo.setAttribute('position', moonPosAttr);
    moonGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    moonGeo.setAttribute('color', moonColAttr);
    moonGeo.setIndex(idx);
    const sharedMoonMat = tMat(new THREE.MeshBasicMaterial({
      map: moonlightTex, color: 0xffffff, vertexColors: true, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    moonlightMesh = new THREE.Mesh(moonGeo, sharedMoonMat);
    moonlightMesh.name = 'fx_curtain_floor_glows'; moonlightMesh.renderOrder = 6;
    moonlightMesh.frustumCulled = false; moonlightMesh.raycast = () => {}; moonlightMesh.visible = false;
    moonlightMesh.userData.dynamicTransform = true;
    curtainsGroup.add(moonlightMesh);
  }
  freezeStaticSubtree(curtainsGroup);

  const curtainWingsStaticBatch = createDynamicStaticBatch();
  const curtainWingMats = new Set<THREE.Material>([sharedDrapeMat, sharedSheerMat]);
  const curtainStateByOpeningId = new Map<string, SmartHomeState['curtains'][number]>();
  const kinScratch: CurtainKinematicsResult = { mainScaleX: 1, mainScaleZ: 1, mainZOffsetM: 0, sheerScaleX: 1, sheerScaleZ: 1, sheerZOffsetM: 0, swayRad: 0 };
  let lastAppliedTheme: StudioTheme | null = null, firstPersonMode = false;

  return {
    curtainsGroup, curtainRigs, curtainRigByOpeningId, setFirstPersonMode(active) { firstPersonMode = active; },
    trackMat: dualTrackMat, motorMat,
    update({ state, dtSec, elapsedSec, theme, cutWallIds, cutHeightMm, lerpSmooth, isFirstFrame, hasActiveSolarBeam, curtainTransitionDurationSec: transDur, stepTrack }) {
      const isNight = theme === 'night', isMist = theme === 'mist', isSunny = theme === 'sunny';
      if (theme !== lastAppliedTheme) {
        lastAppliedTheme = theme;
        dualTrackMat.color.setHex(isNight ? 0x4b4641 : isMist ? 0x7a756e : 0x6f685f);
        motorMat.color.setHex(isNight ? 0x363330 : 0x5c5751);
        const pal = resolveCurtainFabricPalette('living', theme);
        sharedDrapeMat.color.setHex(pal.mainColor); sharedDrapeMat.sheenColor.setHex(pal.sheenColor);
        sharedSheerMat.color.setHex(pal.sheerColor); sharedSheerMat.opacity = pal.sheerOpacity;
      }
      curtainStateByOpeningId.clear();
      for (const c of state.curtains) curtainStateByOpeningId.set(c.openingId, c);

      let anyCurtainMoving = false, wingBatchSig = firstPersonMode ? 1 : 0, anyMoonVisible = false;
      for (let i = 0; i < curtainRigs.length; i++) {
        const cur = curtainRigs[i], cState = curtainStateByOpeningId.get(cur.openingId);
        if (!cState) { cur.rootGroup.visible = false; continue; }
        cur.rootGroup.visible = true;

        const prevOpen = cur.currentOpenPercent, targetOpen = clamp(cState.openPercent, 0, 100);
        cur.currentOpenPercent = stepTrack(cur.openTrack, targetOpen, dtSec, firstPersonMode ? Math.min(transDur, 1.15) : transDur, isFirstFrame);
        const openFrac = cur.currentOpenPercent / 100;
        const isMoving = Math.abs(cur.currentOpenPercent - prevOpen) > 0.02 || Math.abs(cur.currentOpenPercent - targetOpen) > 0.05;
        if (isMoving) anyCurtainMoving = true;
        const kin = computeSerpentineCurtainKinematics(openFrac, cur.mainAmplitudeM, cur.sheerAmplitudeM, elapsedSec + i * 0.7, dtSec > 1e-4 ? (cur.currentOpenPercent - prevOpen) / (dtSec * 35) : 0, kinScratch);

        const mainScaleX = kin.mainScaleX + (firstPersonMode ? Math.max(0, 1 - openFrac * 22) * 0.055 : 0);
        const effSway = isMoving ? kin.swayRad : 0, mainZ = cur.mainBaseZ + kin.mainZOffsetM, sheerZ = cur.sheerBaseZ + kin.sheerZOffsetM;
        if (Math.abs(cur.leftPivot.scale.x - mainScaleX) > 1e-4 || Math.abs(cur.leftPivot.scale.z - kin.mainScaleZ) > 1e-4 || Math.abs(cur.leftPivot.position.z - mainZ) > 1e-4 || Math.abs(cur.leftPivot.rotation.z - effSway) > 1e-4) {
          cur.leftPivot.scale.set(mainScaleX, 1, kin.mainScaleZ); cur.rightPivot.scale.set(mainScaleX, 1, kin.mainScaleZ);
          cur.leftPivot.position.z = cur.rightPivot.position.z = mainZ;
          cur.leftPivot.rotation.z = effSway; cur.rightPivot.rotation.z = -effSway;
          cur.leftPivot.updateMatrix(); cur.rightPivot.updateMatrix();
        }
        if (Math.abs(cur.sheerLeftPivot.scale.x - kin.sheerScaleX) > 1e-4 || Math.abs(cur.sheerLeftPivot.scale.z - kin.sheerScaleZ) > 1e-4 || Math.abs(cur.sheerLeftPivot.position.z - sheerZ) > 1e-4) {
          cur.sheerLeftPivot.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ); cur.sheerRightPivot.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ);
          cur.sheerLeftPivot.position.z = cur.sheerRightPivot.position.z = sheerZ;
          cur.sheerLeftPivot.updateMatrix(); cur.sheerRightPivot.updateMatrix();
        }

        const isWallCut = cutWallIds.has(cur.wallId);
        if (isWallCut) {
          cur.rodGroup.visible = false;
          if (cur.bottomYmm >= cutHeightMm - 30) cur.wingsGroup.visible = false;
          else {
            cur.wingsGroup.visible = true;
            const nextSy = clamp(Math.max(40, cutHeightMm - cur.bottomYmm) / cur.fullHeightMm, 0.05, 1);
            if (Math.abs(cur.wingsGroup.scale.y - nextSy) > 1e-4) { cur.wingsGroup.scale.y = nextSy; cur.wingsGroup.updateMatrix(); }
          }
        } else {
          cur.rodGroup.visible = cur.wingsGroup.visible = true;
          if (Math.abs(cur.wingsGroup.scale.y - 1) > 1e-4) { cur.wingsGroup.scale.y = 1; cur.wingsGroup.updateMatrix(); }
        }
        wingBatchSig = Math.imul(wingBatchSig ^ (Math.round(cur.currentOpenPercent * 10) * 31 + (isWallCut ? 7 : 1) + (cur.wingsGroup.visible ? 3 : 0)), 16777619);

        if (moonlightMesh && moonPosAttr && moonColAttr) {
          const mp = moonlightPlacements[i];
          const beamHex = isNight ? 0xcbd9ee : isMist ? 0xeff2f6 : isSunny ? 0xfff8eb : 0xffcf88;
          const maxOp = isNight ? 0.34 : isMist ? 0.46 : isSunny ? 0.56 : 0.52;
          const strength = hasActiveSolarBeam || cur.currentOpenPercent <= 4 ? 0 : Math.pow((cur.currentOpenPercent - 4) / 96, 0.85) * maxOp;
          cur.currentMoonOpacity = THREE.MathUtils.lerp(cur.currentMoonOpacity, strength, lerpSmooth);
          const pArr = moonPosAttr.array as Float32Array, cArr = moonColAttr.array as Float32Array, off = i * 12;
          if (cur.currentMoonOpacity < 0.004 || mp.widthM <= 0) {
            pArr.fill(0, off, off + 12);
            cArr.fill(0, off, off + 12);
          } else {
            anyMoonVisible = true;
            const hw = mp.widthM * (0.38 + 0.62 * openFrac) * 0.5, hd = mp.depthM * 0.5;
            const cos = Math.cos(mp.rotY), sin = Math.sin(mp.rotY), cx = mp.pos[0], cy = mp.pos[1], cz = mp.pos[2];
            const wx = cos * hw, wz = -sin * hw, dx = sin * hd, dz = cos * hd;
            pArr[off] = cx - wx - dx; pArr[off + 1] = cy; pArr[off + 2] = cz - wz - dz;
            pArr[off + 3] = cx + wx - dx; pArr[off + 4] = cy; pArr[off + 5] = cz + wz - dz;
            pArr[off + 6] = cx - wx + dx; pArr[off + 7] = cy; pArr[off + 8] = cz - wz + dz;
            pArr[off + 9] = cx + wx + dx; pArr[off + 10] = cy; pArr[off + 11] = cz + wz + dz;
            moonColorScratch.setHex(beamHex).multiplyScalar(cur.currentMoonOpacity);
            for (let v = 0; v < 4; v++) { cArr[off + v * 3] = moonColorScratch.r; cArr[off + v * 3 + 1] = moonColorScratch.g; cArr[off + v * 3 + 2] = moonColorScratch.b; }
          }
        }
      }

      if (moonlightMesh && moonPosAttr && moonColAttr) {
        moonlightMesh.visible = anyMoonVisible;
        if (anyMoonVisible) { moonPosAttr.needsUpdate = true; moonColAttr.needsUpdate = true; }
      }
      syncDynamicStaticBatch(curtainWingsStaticBatch, curtainsGroup, !anyCurtainMoving && curtainRigs.length >= 2, wingBatchSig >>> 0, () => {
        curtainsGroup.updateMatrixWorld(true);
        return collectMeshesFromRoots(curtainRigs.filter((c) => c.rootGroup.visible && c.wingsGroup.visible).map((c) => c.wingsGroup), (m) => !Array.isArray(m.material) && curtainWingMats.has(m.material));
      });
    },
    dispose() {
      clearDynamicStaticBatch(curtainWingsStaticBatch, curtainsGroup);
      for (const g of ownedGeos) g.dispose(); for (const m of ownedMats) m.dispose(); for (const t of ownedTexs) t.dispose();
      curtainWingMats.clear(); ownedGeos.length = ownedMats.length = ownedTexs.length = 0;
      curtainRigByOpeningId.clear(); curtainRigs.length = 0; curtainsGroup.clear();
    },
  };
}

export interface ShowcaseSerpentineCurtainHandle { group: THREE.Group; update: (openFrac: number, elapsedSec: number) => void; }

export function buildShowcaseSerpentineCurtainRig(opts: {
  railWidthM: number; drapeHeightM: number; railTopY: number; baseZ: number;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  disableRaycast: <T extends THREE.Object3D>(o: T) => T;
}): ShowcaseSerpentineCurtainHandle {
  const { railWidthM, drapeHeightM, railTopY, baseZ, trackGeo, trackMat, disableRaycast } = opts;
  const wingSpanM = railWidthM * 0.5, mainTrackZ = baseZ + 0.048, sheerTrackZ = baseZ - 0.012, mainAmpM = 0.036, sheerAmpM = 0.016;
  const group = new THREE.Group(); group.name = 'fx_curtain_showcase_serpentine';

  const trackMesh = disableRaycast(new THREE.Mesh(trackGeo(buildDualCurtainTrackGeometry(railWidthM, mainTrackZ, sheerTrackZ)), trackMat(new THREE.MeshStandardMaterial({ color: 0x5c564f, roughness: 0.34, metalness: 0.68 }))));
  trackMesh.name = 'fx_curtain_showcase_dual_track'; trackMesh.position.set(0, railTopY, 0); group.add(trackMesh);
  const motorMesh = disableRaycast(new THREE.Mesh(trackGeo(buildCurtainMotorBoxGeometry(0.18)), trackMat(new THREE.MeshStandardMaterial({ color: 0x3b3835, roughness: 0.32, metalness: 0.72 }))));
  motorMesh.name = 'fx_curtain_showcase_motor'; motorMesh.position.set(wingSpanM - 0.018, railTopY - 0.008, mainTrackZ - 0.014); group.add(motorMesh);

  const mainMat = trackMat(new THREE.MeshPhysicalMaterial({ color: 0x8a8177, roughness: 0.9, metalness: 0, sheen: 0.52, sheenRoughness: 0.68, sheenColor: new THREE.Color(0xcbc1b5), side: THREE.DoubleSide }));
  const sheerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xedeae4, roughness: 0.88, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide }));
  const bottomY = railTopY - drapeHeightM;

  const makeWing = (name: string, px: number, z: number, x0: number, x1: number, mat: THREE.Material, isMain: boolean) => {
    const p = new THREE.Group(); p.name = name; p.position.set(px, bottomY, z);
    const m = disableRaycast(new THREE.Mesh(trackGeo(buildSerpentineDrapeGeometry({
      xStart: x0, xEnd: x1, heightM: drapeHeightM,
      horizontalSteps: isMain ? SERPENTINE_MAIN_HORIZONTAL_SEGMENTS : SERPENTINE_SHEER_HORIZONTAL_SEGMENTS,
      verticalSteps: isMain ? SERPENTINE_VERTICAL_SEGMENTS : 6,
      waveAmplitudeM: isMain ? mainAmpM : sheerAmpM, wavePitchM: isMain ? 0.135 : 0.105, phaseOffset: x0 < 0 ? Math.PI : 0,
    })), mat));
    m.renderOrder = isMain ? 16 : 15; p.add(m); group.add(p); return p;
  };
  const mainL = makeWing('fx_curtain_main_l', -wingSpanM, mainTrackZ, 0, wingSpanM + 0.008, mainMat, true);
  const mainR = makeWing('fx_curtain_main_r', wingSpanM, mainTrackZ, -wingSpanM - 0.008, 0, mainMat, true);
  const sheerL = makeWing('fx_curtain_sheer_l', -wingSpanM, sheerTrackZ, 0, wingSpanM + 0.006, sheerMat, false);
  const sheerR = makeWing('fx_curtain_sheer_r', wingSpanM, sheerTrackZ, -wingSpanM - 0.006, 0, sheerMat, false);

  let prevOpenFrac = 0.25;
  const kinScratch: CurtainKinematicsResult = { mainScaleX: 1, mainScaleZ: 1, mainZOffsetM: 0, sheerScaleX: 1, sheerScaleZ: 1, sheerZOffsetM: 0, swayRad: 0 };
  return {
    group,
    update(openFrac, elapsedSec) {
      const kin = computeSerpentineCurtainKinematics(openFrac, mainAmpM, sheerAmpM, elapsedSec, (openFrac - prevOpenFrac) * 8, kinScratch);
      prevOpenFrac = openFrac;
      mainL.scale.set(kin.mainScaleX, 1, kin.mainScaleZ); mainR.scale.set(kin.mainScaleX, 1, kin.mainScaleZ);
      mainL.position.z = mainR.position.z = mainTrackZ + kin.mainZOffsetM;
      mainL.rotation.z = kin.swayRad; mainR.rotation.z = -kin.swayRad;
      sheerL.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ); sheerR.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ);
      sheerL.position.z = sheerR.position.z = sheerTrackZ + kin.sheerZOffsetM;
    },
  };
}

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { CyclesLightmapUniforms } from '../core/cyclesLightmapSystem';
import { clamp, mm } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../core/types';
import { createAtmosphereBackdrop, type StudioBackdropController } from './atmosphereBackdrop3D';

export { createAtmosphereBackdrop as createStudioBackdrop, type StudioBackdropController };

export interface SandboxPedestalController {
  root: THREE.Group; pedestalTopY: number; pedestalBottomY: number;
  update: (theme: StudioTheme, weather: WeatherType, elapsedSec: number) => void;
  dispose: () => void;
}

const PEDESTAL_TOP_Y = -0.052;
export const PEDESTAL_BOTTOM_Y = -0.38;
export const PEDESTAL_DECK_MARGIN_M = 0.9;
const DECK_H = 0.124, DECK_Y = PEDESTAL_TOP_Y - DECK_H / 2, DECK_R = 0.078;
const COLLAR_H = 0.068, COLLAR_Y = PEDESTAL_TOP_Y - DECK_H - COLLAR_H / 2, COLLAR_INSET = 0.23;
const RIM_Y = PEDESTAL_TOP_Y - DECK_H - 0.018;
const LOWER_INSET = 0.15, LOWER_H = 0.136, LOWER_Y = PEDESTAL_BOTTOM_Y + LOWER_H / 2;
const TOP_MARKINGS_Y = -0.0505;

interface PedestalThemeStyle {
  deckColor: number; lowerColor: number; collarColor: number; rimColor: number;
  rimBaseOpacity: number; rimPulseAmp: number; lineColor: number; lineOpacity: number;
  compassColor: number; compassOpacity: number; plaqueTint: number; edgeVignetteStrength: number;
}

const PEDESTAL_THEME_STYLES: Record<StudioTheme, PedestalThemeStyle> = {
  night: { deckColor: 0x2d333e, lowerColor: 0x191d26, collarColor: 0x090b10, rimColor: 0xf6d89e, rimBaseOpacity: 0.64, rimPulseAmp: 0.08, lineColor: 0xb4bcc8, lineOpacity: 0.24, compassColor: 0xebe6dc, compassOpacity: 0.64, plaqueTint: 0xf2ece0, edgeVignetteStrength: 0.28 },
  mist: { deckColor: 0x8c929a, lowerColor: 0x646a73, collarColor: 0x2d323a, rimColor: 0xf4e8d6, rimBaseOpacity: 0.28, rimPulseAmp: 0.08, lineColor: 0xf0efeb, lineOpacity: 0.34, compassColor: 0xfaf9f5, compassOpacity: 0.68, plaqueTint: 0xf7f5f0, edgeVignetteStrength: 0.16 },
  sunny: { deckColor: 0xd9d4cb, lowerColor: 0x7b7770, collarColor: 0x2e2d2b, rimColor: 0xfaf5eb, rimBaseOpacity: 0.22, rimPulseAmp: 0.06, lineColor: 0xf7f5f0, lineOpacity: 0.38, compassColor: 0xffffff, compassOpacity: 0.72, plaqueTint: 0xffffff, edgeVignetteStrength: 0.18 },
  sunset: { deckColor: 0x6b5c50, lowerColor: 0x443931, collarColor: 0x1a1410, rimColor: 0xf6c37d, rimBaseOpacity: 0.62, rimPulseAmp: 0.14, lineColor: 0xf5dcba, lineOpacity: 0.32, compassColor: 0xfae7ca, compassOpacity: 0.72, plaqueTint: 0xfcf2e0, edgeVignetteStrength: 0.22 },
};

const FROST_TINT = new THREE.Color(0xeceff4);

function applySculptedStoneDeckShader(
  mat: THREE.MeshStandardMaterial,
  halfW: number,
  halfD: number,
  centerX: number,
  centerZ: number,
  lmUniforms?: CyclesLightmapUniforms
) {
  const uniforms = {
    uDeckHalfSize: { value: new THREE.Vector2(Math.max(1, halfW), Math.max(1, halfD)) },
    uEdgeVignette: { value: PEDESTAL_THEME_STYLES.night.edgeVignetteStrength },
    uPlinthWorldCenterXZ: { value: new THREE.Vector2(centerX, centerZ) },
  };
  if (lmUniforms) {
    mat.userData.cyclesPlinthLightmapBound = true;
    mat.userData.cyclesLightmapUniforms = lmUniforms;
  }
  mat.customProgramCacheKey = () => (lmUniforms ? 'eevee_sculpted_stone_plinth_v2_cycles_lm' : 'eevee_sculpted_stone_plinth_v1');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDeckHalfSize = uniforms.uDeckHalfSize;
    shader.uniforms.uEdgeVignette = uniforms.uEdgeVignette;
    shader.uniforms.uPlinthWorldCenterXZ = uniforms.uPlinthWorldCenterXZ;
    if (lmUniforms) {
      shader.uniforms.uLmFloorDay = lmUniforms.uLmFloorDay;
      shader.uniforms.uLmFloorNight = lmUniforms.uLmFloorNight;
      shader.uniforms.uLmFloorAo = lmUniforms.uLmFloorAo;
      shader.uniforms.uRoomLightMask = lmUniforms.uRoomLightMask;
      shader.uniforms.uFloorLmDomain = lmUniforms.uFloorLmDomain;
      shader.uniforms.uLmBlend = lmUniforms.uLmBlend;
      shader.uniforms.uLmNightMix = lmUniforms.uLmNightMix;
      shader.uniforms.uLmIrradianceScale = lmUniforms.uLmIrradianceScale;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlinthLocalPos;\nvarying vec3 vPlinthLocalNorm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlinthLocalPos = position;\nvPlinthLocalNorm = normal;');
    const fragCommon = lmUniforms
      ? `
#include <common>
varying vec3 vPlinthLocalPos;
varying vec3 vPlinthLocalNorm;
uniform vec2 uDeckHalfSize;
uniform float uEdgeVignette;
uniform vec2 uPlinthWorldCenterXZ;
uniform sampler2D uLmFloorDay;
uniform sampler2D uLmFloorNight;
uniform sampler2D uLmFloorAo;
uniform sampler2D uRoomLightMask;
uniform vec3 uFloorLmDomain;
uniform float uLmBlend;
uniform float uLmNightMix;
uniform float uLmIrradianceScale;`
      : `
#include <common>
varying vec3 vPlinthLocalPos;
varying vec3 vPlinthLocalNorm;
uniform vec2 uDeckHalfSize;
uniform float uEdgeVignette;`;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', fragCommon)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 plinthNormXZ = vPlinthLocalPos.xz / max(uDeckHalfSize, vec2(0.5));
        float edgeDist = length(max(abs(plinthNormXZ) - vec2(0.76), vec2(0.0))) / 0.34;
        float topMask = smoothstep(0.55, 0.92, vPlinthLocalNorm.y);
        vec2 gp = vPlinthLocalPos.xz * 7.5;
        float grain = fract(sin(dot(floor(gp * 6.0), vec2(127.1, 311.7))) * 43758.5453) * 0.5
                    + fract(sin(dot(floor(gp * 2.2), vec2(269.5, 183.3))) * 43758.5453) * 0.5;
        float topGrad = mix(1.03, 1.0 - uEdgeVignette, clamp(edgeDist * edgeDist, 0.0, 1.0));
        float sideGrad = mix(0.84, 1.04, clamp((vPlinthLocalPos.y + 0.07) / 0.14, 0.0, 1.0));
        diffuseColor.rgb *= (0.975 + grain * 0.048) * mix(sideGrad, topGrad, topMask) * (1.0 - 0.03 * (1.0 - topMask));`);
    if (lmUniforms) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
if ( uLmBlend > 0.001 ) {
  float plinthTopW = uLmBlend * smoothstep( 0.55, 0.92, vPlinthLocalNorm.y );
  if ( plinthTopW > 0.001 ) {
    vec2 pWorldXZ = uPlinthWorldCenterXZ + vPlinthLocalPos.xz;
    vec2 pUv = clamp( ( pWorldXZ - uFloorLmDomain.xy ) / max( 0.1, uFloorLmDomain.z ), vec2( 0.002 ), vec2( 0.998 ) );
    float pAo = texture2D( uLmFloorAo, pUv ).r;
    vec3 pDay = texture2D( uLmFloorDay, pUv ).rgb * uLmIrradianceScale;
    vec3 pNightRaw = texture2D( uLmFloorNight, pUv ).rgb * uLmIrradianceScale;
    float pSpill = texture2D( uRoomLightMask, pUv ).r;
    vec3 pLunar = vec3( 0.024, 0.035, 0.058 ) * mix( 0.42, 1.0, pAo );
    vec3 pNight = mix( pLunar, pNightRaw, pSpill );
    vec3 pIrr = mix( pDay, pNight, uLmNightMix );
    reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, diffuseColor.rgb * pIrr * 0.92, plinthTopW * 0.82 );
    reflectedLight.directDiffuse *= mix( 1.0, mix( 0.36, 0.88, pAo ), plinthTopW );
  }
}`
      );
    }
  };
  mat.needsUpdate = true;
  return uniforms;
}

export function createPedestalShadow() {
  const mat = new THREE.ShadowMaterial({ opacity: 0.56, depthWrite: false });
  mat.customProgramCacheKey = () => 'eevee_pedestal_contact_ao_v2';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDeck;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec2 extent = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));\nvDeck = vec4(position.xy * extent, 0.5 * extent - 2.65);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDeck;')
      .replace('#include <tonemapping_fragment>', `vec2 q = abs(vDeck.xy) - vDeck.zw;
        float dist = length(max(q, vec2(0.0)));
        float ambient = clamp(0.78 * exp(-dist * 8.2) + 0.42 * exp(-dist * dist * 1.25) + 0.20 * exp(-dist * dist * 0.28), 0.0, 0.98);
        gl_FragColor.a = clamp(opacity * ambient + gl_FragColor.a * 0.38 * exp(-dist * 1.15), 0.0, 0.94);
        #include <tonemapping_fragment>`);
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.visible = false;
  return ground;
}

export function fitPedestalShadow(ground: THREE.Mesh, compiled: CompiledFloorPlan) {
  const b = compiled.boundsMm, margin = PEDESTAL_DECK_MARGIN_M + 5.2;
  ground.position.set(mm(b.centerX), PEDESTAL_BOTTOM_Y - 0.003, mm(b.centerY));
  ground.scale.set(mm(b.width) + margin, mm(b.depth) + margin, 1);
}

function createBeveledDeckGeometry(w: number, h: number, d: number, r: number, segs = 4): THREE.BufferGeometry {
  const safeR = Math.min(r, w * 0.4, d * 0.4), refH = Math.max(h, safeR * 2);
  const geo = new RoundedBoxGeometry(w, refH, d, segs, safeR);
  if (refH > h) geo.scale(1, h / refH, 1);
  return geo;
}

function makeLinesGeo(verts: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return geo;
}

function createScaleMarkingsGeometry(hW: number, hD: number, fW: number, fD: number, y: number): THREE.BufferGeometry {
  const v: number[] = [];
  const seg = (x1: number, z1: number, x2: number, z2: number) => { v.push(x1, y, z1, x2, y, z2); };
  seg(-fW, -fD, fW, -fD); seg(fW, -fD, fW, fD); seg(fW, fD, -fW, fD); seg(-fW, fD, -fW, -fD);
  const bx = Math.min(hW + 0.12, fW - 0.08), bz = Math.min(hD + 0.12, fD - 0.08);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    seg(sx * bx, sz * bz, sx * bx - sx * 0.18, sz * bz);
    seg(sx * bx, sz * bz, sx * bx, sz * bz - sz * 0.18);
  }
  for (let i = -Math.floor(fW); i <= Math.floor(fW); i++) { const l = i === 0 ? 0.12 : 0.075; seg(i, -fD, i, -fD + l); seg(i, fD, i, fD - l); }
  for (let i = -Math.floor(fD); i <= Math.floor(fD); i++) { const l = i === 0 ? 0.12 : 0.075; seg(-fW, i, -fW + l, i); seg(fW, i, fW - l, i); }
  return makeLinesGeo(v);
}

function createNorthCompassGeometry(cx: number, y: number, cz: number): THREE.BufferGeometry {
  const v: number[] = [];
  const seg = (x1: number, z1: number, x2: number, z2: number) => { v.push(cx + x1, y, cz + z1, cx + x2, y, cz + z2); };
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
    seg(Math.cos(a0) * 0.086, Math.sin(a0) * 0.086, Math.cos(a1) * 0.086, Math.sin(a1) * 0.086);
  }
  seg(0, -0.112, -0.048, 0.012); seg(0, -0.112, 0.048, 0.012); seg(-0.048, 0.012, 0, -0.02); seg(0.048, 0.012, 0, -0.02);
  seg(-0.019, 0.074, -0.019, 0.028); seg(-0.019, 0.028, 0.019, 0.074); seg(0.019, 0.074, 0.019, 0.028);
  return makeLinesGeo(v);
}

function createNameplateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 768; c.height = 128;
  const ctx = c.getContext('2d'); if (!ctx) return null;
  ctx.clearRect(0, 0, 768, 128);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)'; ctx.lineWidth = 3; ctx.strokeRect(18, 18, 732, 92);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)'; ctx.font = '600 32px "JetBrains Mono", "SF Mono", "Consolas", "Inter", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('EEVEE 3D TWIN \u00B7 1:50', 384, 65);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
}

export function createSandboxPedestal(
  compiled: CompiledFloorPlan,
  lmUniforms?: CyclesLightmapUniforms
): SandboxPedestalController {
  const trackedGeos: THREE.BufferGeometry[] = [], trackedMats: THREE.Material[] = [], trackedTexs: THREE.Texture[] = [];
  const tGeo = <T extends THREE.BufferGeometry>(g: T) => { trackedGeos.push(g); return g; };
  const tMat = <T extends THREE.Material>(m: T) => { trackedMats.push(m); return m; };
  const tTex = <T extends THREE.Texture | null>(t: T) => { if (t) trackedTexs.push(t); return t; };

  const b = compiled.boundsMm, houseW = mm(b.width), houseD = mm(b.depth);
  const deckW = houseW + PEDESTAL_DECK_MARGIN_M, deckD = houseD + PEDESTAL_DECK_MARGIN_M;
  const root = new THREE.Group();
  root.name = 'sandbox_pedestal_root';
  root.position.set(mm(b.centerX), 0, mm(b.centerY));

  const addTier = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, y: number, shadow = false) => {
    const mesh = new THREE.Mesh(tGeo(geo), tMat(mat));
    mesh.name = name; mesh.position.y = y;
    if (shadow) { mesh.castShadow = true; mesh.receiveShadow = true; }
    root.add(mesh);
    return mesh;
  };

  const night = PEDESTAL_THEME_STYLES.night;
  const deckMat = new THREE.MeshStandardMaterial({ color: night.deckColor, roughness: 0.8, metalness: 0.04 });
  const deckShaderUniforms = applySculptedStoneDeckShader(
    deckMat,
    deckW * 0.5,
    deckD * 0.5,
    mm(b.centerX),
    mm(b.centerY),
    lmUniforms
  );
  addTier('pedestal_upper_deck', createBeveledDeckGeometry(deckW, DECK_H, deckD, DECK_R, 3), deckMat, DECK_Y, true);

  const collarMat = new THREE.MeshStandardMaterial({ color: night.collarColor, roughness: 0.9, metalness: 0.06 });
  const collarMesh = addTier('pedestal_shadow_collar', createBeveledDeckGeometry(Math.max(0.5, deckW - COLLAR_INSET), COLLAR_H, Math.max(0.5, deckD - COLLAR_INSET), 0.048, 2), collarMat, COLLAR_Y);

  const rimMat = new THREE.MeshBasicMaterial({ color: night.rimColor, transparent: true, opacity: night.rimBaseOpacity, depthWrite: false });
  addTier('pedestal_luminous_rim', createBeveledDeckGeometry(Math.max(0.5, deckW - 0.105), 0.015, Math.max(0.5, deckD - 0.105), 0.056, 2), rimMat, RIM_Y);

  const lowerMat = new THREE.MeshStandardMaterial({ color: night.lowerColor, roughness: 0.84, metalness: 0.05 });
  const lowerMesh = addTier('pedestal_lower_tier', createBeveledDeckGeometry(Math.max(0.5, deckW - LOWER_INSET), LOWER_H, Math.max(0.5, deckD - LOWER_INSET), Math.max(0.065, DECK_R - 0.015), 2), lowerMat, LOWER_Y, false);

  const mkLineMat = (color: number, opacity: number, po: number, vc = false) =>
    tMat(new THREE.LineBasicMaterial({ color, vertexColors: vc, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po }));

  const markingsGeo = tGeo(createScaleMarkingsGeometry(houseW / 2, houseD / 2, houseW / 2 + 0.34, houseD / 2 + 0.34, TOP_MARKINGS_Y));
  const markingsMat = mkLineMat(night.lineColor, night.lineOpacity, -2);
  const markingsLines = new THREE.LineSegments(markingsGeo, markingsMat);
  markingsLines.name = 'pedestal_scale_markings'; markingsLines.renderOrder = 2; root.add(markingsLines);

  const compassGeo = tGeo(createNorthCompassGeometry(-houseW / 2 - 0.22, TOP_MARKINGS_Y, -houseD / 2 - 0.22));
  const compassMat = mkLineMat(night.compassColor, night.compassOpacity, -3);
  const compassLines = new THREE.LineSegments(compassGeo, compassMat);
  compassLines.name = 'pedestal_north_compass'; compassLines.renderOrder = 2; root.add(compassLines);

  const nameplateTex = tTex(createNameplateTexture());
  let nameplateMat: THREE.MeshBasicMaterial | null = null;
  let nameplateBezelMat: THREE.MeshStandardMaterial | null = null;
  let bezelMeshRef: THREE.Mesh | null = null;
  if (nameplateTex) {
    const pW = clamp(deckW * 0.22, 0.96, 1.54), pH = Math.min(DECK_H * 0.62, pW * 0.088), bD = 0.02;
    nameplateBezelMat = tMat(new THREE.MeshStandardMaterial({ color: 0x0f1218, roughness: 0.42, metalness: 0.35 }));
    bezelMeshRef = new THREE.Mesh(tGeo(new THREE.BoxGeometry(pW + 0.024, pH + 0.014, bD)), nameplateBezelMat);
    bezelMeshRef.name = 'pedestal_nameplate_bezel'; bezelMeshRef.position.set(0, DECK_Y, deckD / 2 - bD * 0.2); root.add(bezelMeshRef);
    nameplateMat = tMat(new THREE.MeshBasicMaterial({ map: nameplateTex, color: night.plaqueTint, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    const plaque = new THREE.Mesh(tGeo(new THREE.PlaneGeometry(pW, pH)), nameplateMat);
    plaque.name = 'pedestal_nameplate'; plaque.position.set(0, DECK_Y, deckD / 2 + bD * 0.3 + 0.001); plaque.renderOrder = 3; root.add(plaque);
  }

  // 非破坏性展台合批（保留所有命名源网格于 Layer 2 兼容单测）
  const baseBatchSources: THREE.Mesh[] = bezelMeshRef ? [lowerMesh, collarMesh, bezelMeshRef] : [lowerMesh, collarMesh];
  let baseBatchGroup: THREE.Group | null = null, baseBatchGeos: THREE.BufferGeometry[] = [], lastBaseBatchSig = '';
  const syncPedestalBaseBatch = (sig: string) => {
    if (baseBatchSources.length < 2 || sig === lastBaseBatchSig) return;
    lastBaseBatchSig = sig;
    if (baseBatchGroup) { root.remove(baseBatchGroup); baseBatchGroup = null; }
    for (const g of baseBatchGeos) g.dispose();
    baseBatchGeos = [];
    for (const m of baseBatchSources) m.layers.set(0);
    const built = buildNonDestructiveMergedBatch(baseBatchSources, root, { enableOpaquePbrUberBatch: true, unifyOpaqueReceiveShadow: true });
    if (built.batchedSources.length >= 2) {
      baseBatchGroup = built.group; baseBatchGroup.name = 'pedestal_base_batch'; baseBatchGeos = built.createdGeometries;
      root.add(baseBatchGroup); baseBatchGroup.updateMatrixWorld(true);
      baseBatchGroup.traverse((o) => { o.matrixAutoUpdate = false; });
      for (const m of built.batchedSources) m.layers.set(2);
    } else {
      for (const g of built.createdGeometries) g.dispose();
    }
  };

  // 合批刻度线 + 指北针为单个顶点色 LineSegments
  const mPos = markingsGeo.getAttribute('position').array as Float32Array;
  const cPos = compassGeo.getAttribute('position').array as Float32Array;
  const mVerts = mPos.length / 3, cVerts = cPos.length / 3;
  const linesPos = new Float32Array(mPos.length + cPos.length);
  linesPos.set(mPos, 0); linesPos.set(cPos, mPos.length);
  const linesColors = new Float32Array((mVerts + cVerts) * 4);
  const linesBatchGeo = tGeo(new THREE.BufferGeometry());
  linesBatchGeo.setAttribute('position', new THREE.BufferAttribute(linesPos, 3));
  const linesColorAttr = new THREE.BufferAttribute(linesColors, 4);
  linesBatchGeo.setAttribute('color', linesColorAttr);
  const linesBatch = new THREE.LineSegments(linesBatchGeo, mkLineMat(0xffffff, 1, -3, true));
  linesBatch.name = 'pedestal_lines_batch'; linesBatch.renderOrder = 2; linesBatch.matrixAutoUpdate = false;
  root.add(linesBatch);
  markingsLines.layers.set(2); compassLines.layers.set(2);

  let lastLinesTheme: StudioTheme | null = null, initialized = false, prevElapsedSec = 0, disposed = false;
  const tDeck = new THREE.Color(), tLower = new THREE.Color(), tCollar = new THREE.Color(), tLine = new THREE.Color(), tComp = new THREE.Color();

  const update = (theme: StudioTheme, weather: WeatherType, elapsedSec: number): void => {
    const st = PEDESTAL_THEME_STYLES[theme];
    const safeT = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const rawDt = safeT - prevElapsedSec; prevElapsedSec = safeT;
    const alpha = !initialized || rawDt < 0 || rawDt >= 0.4 ? 1 : 1 - Math.exp(-8 * rawDt);
    initialized = true;

    tDeck.setHex(st.deckColor); tLower.setHex(st.lowerColor); tCollar.setHex(st.collarColor);
    tLine.setHex(st.lineColor); tComp.setHex(st.compassColor);
    let dR = 0.8, dM = 0.04, lR = 0.84, lM = 0.05;
    if (weather === 'rain') { dR = 0.24; dM = 0.2; lR = 0.28; lM = 0.16; tDeck.multiplyScalar(0.86); tLower.multiplyScalar(0.86); }
    else if (weather === 'snow') { tDeck.lerp(FROST_TINT, 0.22); tLower.lerp(FROST_TINT, 0.16); dR = 0.68; dM = 0.06; }

    const bCol = (dst: THREE.Color, src: THREE.Color) => (alpha >= 1 ? dst.copy(src) : dst.lerp(src, alpha));
    const bNum = (cur: number, tgt: number) => (alpha >= 1 ? tgt : cur + (tgt - cur) * alpha);
    bCol(deckMat.color, tDeck); bCol(lowerMat.color, tLower); bCol(collarMat.color, tCollar);
    deckMat.roughness = bNum(deckMat.roughness, dR); deckMat.metalness = bNum(deckMat.metalness, dM);
    lowerMat.roughness = bNum(lowerMat.roughness, lR); lowerMat.metalness = bNum(lowerMat.metalness, lM);
    deckShaderUniforms.uEdgeVignette.value = bNum(deckShaderUniforms.uEdgeVignette.value, st.edgeVignetteStrength);

    rimMat.color.setHex(st.rimColor);
    rimMat.opacity = clamp(st.rimBaseOpacity + st.rimPulseAmp * (0.5 + 0.5 * Math.sin(safeT * 1.45)) + (weather === 'rain' ? 0.08 : 0), 0.1, 0.96);
    markingsMat.color.copy(tLine); markingsMat.opacity = st.lineOpacity;
    compassMat.color.copy(tComp); compassMat.opacity = st.compassOpacity;
    if (nameplateMat) nameplateMat.color.setHex(st.plaqueTint);
    if (nameplateBezelMat) nameplateBezelMat.color.copy(tCollar);
    syncPedestalBaseBatch(`${theme}|${weather}|${collarMat.color.getHex()}|${lowerMat.color.getHex()}|${Math.round(lowerMat.roughness * 20)}`);

    if (lastLinesTheme !== theme) {
      lastLinesTheme = theme;
      const fillRgba = (start: number, count: number, c: THREE.Color, a: number) => {
        for (let i = 0; i < count; i++) { const o = (start + i) * 4; linesColors[o] = c.r; linesColors[o + 1] = c.g; linesColors[o + 2] = c.b; linesColors[o + 3] = a; }
      };
      fillRgba(0, mVerts, tLine, st.lineOpacity);
      fillRgba(mVerts, cVerts, tComp, st.compassOpacity);
      linesColorAttr.needsUpdate = true;
    }
  };

  const dispose = (): void => {
    if (disposed) return; disposed = true;
    for (const g of baseBatchGeos) g.dispose(); baseBatchGeos = [];
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    for (const t of trackedTexs) t.dispose();
    trackedGeos.length = trackedMats.length = trackedTexs.length = 0;
    root.clear();
  };

  return { root, pedestalTopY: PEDESTAL_TOP_Y, pedestalBottomY: PEDESTAL_BOTTOM_Y, update, dispose };
}

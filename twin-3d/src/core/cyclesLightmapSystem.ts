import * as THREE from 'three';
import {
  computeFloorLightmapDomain,
  getLightmapPackUrls,
  isCyclesLightmapPlan,
  LIGHTMAP_IRRADIANCE_SCALE,
  type FloorLightmapDomain,
} from './cyclesLightmapUv';
import { clamp, mm } from './geometryUtils';
import type { CompiledFloorPlan, StudioTheme } from './types';
import { isPointInPolygon2D } from '../smart/roomContourClamp';
import type { SmartHomeState } from '../smart/smartHomeTypes';

export interface CyclesLightmapUniforms {
  uLmFloorDay: { value: THREE.Texture };
  uLmFloorNight: { value: THREE.Texture };
  uLmFloorAo: { value: THREE.Texture };
  uLmWallsDay: { value: THREE.Texture };
  uLmWallsNight: { value: THREE.Texture };
  uLmWallsAo: { value: THREE.Texture };
  uRoomLightMask: { value: THREE.DataTexture };
  uFloorLmDomain: { value: THREE.Vector3 };
  uLmBlend: { value: number };
  uLmNightMix: { value: number };
  uLmIrradianceScale: { value: number };
  uLmFloorStrength: { value: number };
  uLmWallStrength: { value: number };
}

export interface CyclesLightmapStatus {
  planId: string;
  supported: boolean;
  loaded: boolean;
  failed: boolean;
  blend: number;
  nightMix: number;
  requestedUrls: string[];
}

export interface CyclesLightmapController {
  uniforms: CyclesLightmapUniforms;
  domain: FloorLightmapDomain | null;
  supported: boolean;
  isLoaded: () => boolean;
  getStatus: () => CyclesLightmapStatus;
  update: (params: {
    dtSec: number;
    indoorWarmBalance: number;
    theme: StudioTheme;
    smartState: SmartHomeState;
    isDayPreview?: boolean;
  }) => boolean;
  dispose: () => void;
}

const ROOM_MASK_RES = 128;

function createFallbackTexture(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface CyclesLightmapFallbackTextures {
  floorDay: THREE.Texture;
  floorNight: THREE.Texture;
  floorAo: THREE.Texture;
  wallsDay: THREE.Texture;
  wallsNight: THREE.Texture;
  wallsAo: THREE.Texture;
}

const sharedUniformFallbacks = new WeakMap<CyclesLightmapUniforms, CyclesLightmapFallbackTextures>();

function applyFallbackTextures(
  uniforms: CyclesLightmapUniforms,
  fallbacks: CyclesLightmapFallbackTextures
): void {
  uniforms.uLmFloorDay.value = fallbacks.floorDay;
  uniforms.uLmFloorNight.value = fallbacks.floorNight;
  uniforms.uLmFloorAo.value = fallbacks.floorAo;
  uniforms.uLmWallsDay.value = fallbacks.wallsDay;
  uniforms.uLmWallsNight.value = fallbacks.wallsNight;
  uniforms.uLmWallsAo.value = fallbacks.wallsAo;
  uniforms.uLmBlend.value = 0;
}

export function resetCyclesLightmapUniformsToFallback(uniforms: CyclesLightmapUniforms): void {
  const fallbacks = sharedUniformFallbacks.get(uniforms);
  if (fallbacks) {
    applyFallbackTextures(uniforms, fallbacks);
  } else {
    uniforms.uLmBlend.value = 0;
  }
}

export function createCyclesLightmapSharedUniforms(): {
  uniforms: CyclesLightmapUniforms;
  fallbacks: CyclesLightmapFallbackTextures;
  resetToFallbacks: () => void;
  disposeFallbacks: () => void;
} {
  const neutralWhite = createFallbackTexture(255, 255, 255, 255);
  const neutralMid = createFallbackTexture(128, 128, 128, 255);
  const fallbacks: CyclesLightmapFallbackTextures = {
    floorDay: neutralMid,
    floorNight: neutralMid,
    floorAo: neutralWhite,
    wallsDay: neutralMid,
    wallsNight: neutralMid,
    wallsAo: neutralWhite,
  };
  const roomMask = new THREE.DataTexture(
    new Uint8Array(ROOM_MASK_RES * ROOM_MASK_RES * 4),
    ROOM_MASK_RES,
    ROOM_MASK_RES,
    THREE.RGBAFormat
  );
  roomMask.flipY = false;
  roomMask.generateMipmaps = false;
  roomMask.minFilter = THREE.LinearFilter;
  roomMask.magFilter = THREE.LinearFilter;
  roomMask.colorSpace = THREE.NoColorSpace;
  roomMask.wrapS = THREE.ClampToEdgeWrapping;
  roomMask.wrapT = THREE.ClampToEdgeWrapping;
  // Default all pixels: full power (255), strip (255), exterior (0), alpha (255)
  const arr = roomMask.image.data as Uint8Array;
  for (let i = 0; i < ROOM_MASK_RES * ROOM_MASK_RES; i++) {
    arr[i * 4] = 255;
    arr[i * 4 + 1] = 255;
    arr[i * 4 + 2] = 0;
    arr[i * 4 + 3] = 255;
  }
  roomMask.needsUpdate = true;

  const uniforms: CyclesLightmapUniforms = {
    uLmFloorDay: { value: fallbacks.floorDay },
    uLmFloorNight: { value: fallbacks.floorNight },
    uLmFloorAo: { value: fallbacks.floorAo },
    uLmWallsDay: { value: fallbacks.wallsDay },
    uLmWallsNight: { value: fallbacks.wallsNight },
    uLmWallsAo: { value: fallbacks.wallsAo },
    uRoomLightMask: { value: roomMask },
    uFloorLmDomain: { value: new THREE.Vector3(-0.7, -0.7, 12.1) },
    uLmBlend: { value: 0 },
    uLmNightMix: { value: 1 },
    uLmIrradianceScale: { value: LIGHTMAP_IRRADIANCE_SCALE },
    uLmFloorStrength: { value: 1.18 },
    uLmWallStrength: { value: 1.12 },
  };
  sharedUniformFallbacks.set(uniforms, fallbacks);

  return {
    uniforms,
    fallbacks,
    resetToFallbacks() {
      applyFallbackTextures(uniforms, fallbacks);
    },
    disposeFallbacks() {
      applyFallbackTextures(uniforms, fallbacks);
      neutralWhite.dispose();
      neutralMid.dispose();
      roomMask.dispose();
    },
  };
}

/**
 * Attaches world-planar Cycles lightmap + per-room dynamic modulation shader chunk onto
 * a floor MeshStandardMaterial (floor / floorWood / floorWet). Zero effect when uLmBlend == 0.
 */
export function attachFloorCyclesLightmapShader(
  mat: THREE.MeshStandardMaterial,
  lmUniforms: CyclesLightmapUniforms
): void {
  if (mat.userData.cyclesFloorLightmapBound) return;
  mat.userData.cyclesFloorLightmapBound = true;
  mat.userData.cyclesLightmapUniforms = lmUniforms;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : 'std'}_cycles_floor_lm_v1`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLmFloorDay = lmUniforms.uLmFloorDay;
    shader.uniforms.uLmFloorNight = lmUniforms.uLmFloorNight;
    shader.uniforms.uLmFloorAo = lmUniforms.uLmFloorAo;
    shader.uniforms.uRoomLightMask = lmUniforms.uRoomLightMask;
    shader.uniforms.uFloorLmDomain = lmUniforms.uFloorLmDomain;
    shader.uniforms.uLmBlend = lmUniforms.uLmBlend;
    shader.uniforms.uLmNightMix = lmUniforms.uLmNightMix;
    shader.uniforms.uLmIrradianceScale = lmUniforms.uLmIrradianceScale;
    shader.uniforms.uLmFloorStrength = lmUniforms.uLmFloorStrength;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCycWorldPos;\nvarying vec3 vCycWorldNorm;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
{
  vec4 cycWp = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    cycWp = instanceMatrix * cycWp;
  #endif
  cycWp = modelMatrix * cycWp;
  vCycWorldPos = cycWp.xyz;
  vCycWorldNorm = normalize( mat3( modelMatrix ) * objectNormal );
}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCycWorldPos;
varying vec3 vCycWorldNorm;
uniform sampler2D uLmFloorDay;
uniform sampler2D uLmFloorNight;
uniform sampler2D uLmFloorAo;
uniform sampler2D uRoomLightMask;
uniform vec3 uFloorLmDomain;
uniform float uLmBlend;
uniform float uLmNightMix;
uniform float uLmIrradianceScale;
uniform float uLmFloorStrength;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
if ( uLmBlend > 0.001 ) {
  float cycTopMask = smoothstep( 0.45, 0.85, vCycWorldNorm.y );
  float cycW = uLmBlend * cycTopMask;
  if ( cycW > 0.001 ) {
    vec2 cycUv = clamp( ( vCycWorldPos.xz - uFloorLmDomain.xy ) / max( 0.1, uFloorLmDomain.z ), vec2( 0.002 ), vec2( 0.998 ) );
    float cycAo = texture2D( uLmFloorAo, cycUv ).r;
    float cycAoRich = pow( clamp( cycAo, 0.0, 1.0 ), 1.36 );
    vec3 cycDay = texture2D( uLmFloorDay, cycUv ).rgb * uLmIrradianceScale * 0.94;
    vec3 cycNightLin = texture2D( uLmFloorNight, cycUv ).rgb * uLmIrradianceScale * 1.82;
    vec3 cycNightRaw = cycNightLin / ( vec3( 1.0 ) + cycNightLin * 0.16 );
    vec4 cycRm = texture2D( uRoomLightMask, cycUv );
    vec3 cycLunar = vec3( 0.015, 0.023, 0.042 ) * mix( 0.34, 1.0, cycAoRich );
    float cycNightPow = cycRm.r;
    vec3 cycNight = mix( cycLunar, cycNightRaw, cycNightPow );
    vec3 cycIrr = mix( cycDay, cycNight, uLmNightMix );
    vec3 cycIndirect = diffuseColor.rgb * cycIrr * uLmFloorStrength;
    reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, cycIndirect, cycW );
    float cycDirectScale = mix( mix( 0.16, 0.54, cycAoRich ), mix( 0.04, 0.12, cycAoRich ), uLmNightMix );
    reflectedLight.directDiffuse *= mix( 1.0, cycDirectScale, cycW );
    reflectedLight.indirectSpecular *= mix( 1.0, mix( 0.28, 0.92, cycAoRich ), cycW );
  }
}`
      );
  };
  mat.needsUpdate = true;
}

interface RoomLightPowerScratch {
  targets: Float32Array;
  sumB: Float32Array;
  count: Int32Array;
  roomIdx: Map<string, number>;
}

/** Computes normalized [0..1] live artificial lighting power per room from SmartHomeState lights + strips. */
export function computeRoomLightPowerTargets(
  compiled: CompiledFloorPlan,
  smartState: SmartHomeState,
  scratch?: RoomLightPowerScratch
): Float32Array {
  const rooms = compiled.spec.rooms;
  const targets = scratch ? scratch.targets : new Float32Array(rooms.length);
  const sumB = scratch ? (scratch.sumB.fill(0), scratch.sumB) : new Float32Array(rooms.length);
  const count = scratch ? (scratch.count.fill(0), scratch.count) : new Int32Array(rooms.length);
  const roomIdx = scratch ? scratch.roomIdx : new Map<string, number>(rooms.map((r, i) => [r.id, i]));

  for (const light of smartState.lights) {
    const idx = roomIdx.get(light.roomId);
    if (idx === undefined) continue;
    count[idx] += 1;
    if (light.on) sumB[idx] += clamp(light.brightness / 100, 0, 1);
  }

  // Subtle architectural strip contribution (cove/headboard/TV/cabinet) when room main lights are dimmed (e.g., cinema)
  let coveStripPower = 0;
  let tvStripPower = 0;
  let bedStripPower = 0;
  let cabStripPower = 0;
  for (const strip of smartState.lightStrips ?? []) {
    if (!strip.on) continue;
    const lvl = clamp(strip.brightness / 100, 0, 1);
    if (strip.zone === 'ceiling_cove') coveStripPower = Math.max(coveStripPower, lvl);
    else if (strip.zone === 'tv_backdrop') tvStripPower = Math.max(tvStripPower, lvl);
    else if (strip.zone === 'bed_headboard') bedStripPower = Math.max(bedStripPower, lvl);
    else if (strip.zone === 'cabinet_under') cabStripPower = Math.max(cabStripPower, lvl);
  }

  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i];
    const mainAvg = count[i] > 0 ? sumB[i] / count[i] : 0;
    let stripBoost = 0;
    if (room.type === 'living' || room.type === 'living_dining') {
      stripBoost = Math.max(coveStripPower * 0.24, tvStripPower * 0.22);
    } else if (room.type === 'dining') {
      stripBoost = coveStripPower * 0.24;
    } else if (room.type === 'master_bedroom' || room.type === 'bedroom') {
      stripBoost = Math.max(bedStripPower * 0.24, cabStripPower * 0.16);
    } else if (room.type === 'kitchen' || room.type === 'study' || room.type === 'closet') {
      stripBoost = cabStripPower * 0.18;
    }
    // When main lights AND strips are OFF (e.g. 'away'), target is strictly 0.0 -> zero fake glowing floors/walls!
    targets[i] = clamp(Math.max(mainAvg, stripBoost), 0, 1);
  }

  return targets;
}

function buildRoomIndexGrid(compiled: CompiledFloorPlan, domain: FloorLightmapDomain): Int8Array {
  const grid = new Int8Array(ROOM_MASK_RES * ROOM_MASK_RES);
  grid.fill(-1);
  const rooms = compiled.spec.rooms;
  for (let py = 0; py < ROOM_MASK_RES; py++) {
    const wzMm = (domain.minZ + ((py + 0.5) / ROOM_MASK_RES) * domain.span) * 1000;
    for (let px = 0; px < ROOM_MASK_RES; px++) {
      const wxMm = (domain.minX + ((px + 0.5) / ROOM_MASK_RES) * domain.span) * 1000;
      for (let r = 0; r < rooms.length; r++) {
        if (isPointInPolygon2D(wxMm, wzMm, rooms[r].polygon)) {
          grid[py * ROOM_MASK_RES + px] = r;
          break;
        }
      }
    }
  }
  // Fill thin wall-interior border pixels (~1 texel) with nearest room so walls never sample exterior gap
  const copy = new Int8Array(grid);
  for (let py = 1; py < ROOM_MASK_RES - 1; py++) {
    for (let px = 1; px < ROOM_MASK_RES - 1; px++) {
      const idx = py * ROOM_MASK_RES + px;
      if (copy[idx] !== -1) continue;
      // Only fill if flanked on at least two opposite/orthogonal sides by indoor rooms (interior partition wall)
      const n = copy[(py - 1) * ROOM_MASK_RES + px];
      const s = copy[(py + 1) * ROOM_MASK_RES + px];
      const w = copy[py * ROOM_MASK_RES + (px - 1)];
      const e = copy[py * ROOM_MASK_RES + (px + 1)];
      if (n >= 0 && s >= 0) grid[idx] = n;
      else if (w >= 0 && e >= 0) grid[idx] = w;
    }
  }
  return grid;
}

function loadWebpTexture(url: string, colorSpace: THREE.ColorSpace): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.flipY = false;
        tex.colorSpace = colorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

export interface CreateCyclesLightmapControllerOptions {
  onLoaded?: () => void;
  textureLoader?: (url: string, colorSpace: THREE.ColorSpace) => Promise<THREE.Texture>;
}

/**
 * Manages asynchronous on-demand loading, day<->night interpolation, and per-room live light
 * modulation for pre-baked Cycles OptiX lightmaps. Non-baked plans make ZERO network requests.
 */
export function createCyclesLightmapController(
  compiled: CompiledFloorPlan,
  uniforms: CyclesLightmapUniforms,
  options?: CreateCyclesLightmapControllerOptions
): CyclesLightmapController {
  const planId = compiled.spec.meta.id;
  const supported = isCyclesLightmapPlan(planId);
  const domain = supported ? computeFloorLightmapDomain(compiled.boundsMm) : null;

  let loaded = false;
  let failed = false;
  let disposed = false;
  const requestedUrls: string[] = [];
  const ownedTextures: THREE.Texture[] = [];

  const roomCount = compiled.spec.rooms.length;
  const displayedPower = new Float32Array(roomCount);
  const powerScratch: RoomLightPowerScratch = {
    targets: new Float32Array(roomCount),
    sumB: new Float32Array(roomCount),
    count: new Int32Array(roomCount),
    roomIdx: new Map<string, number>(compiled.spec.rooms.map((r, i) => [r.id, i])),
  };
  let lastTargetsSmartState: SmartHomeState | null = null;
  let roomGrid: Int8Array | null = null;
  let initializedRoomMask = false;
  let lastMaskDirty = true;

  const fallbacks: CyclesLightmapFallbackTextures = sharedUniformFallbacks.get(uniforms) ?? {
    floorDay: uniforms.uLmFloorDay.value,
    floorNight: uniforms.uLmFloorNight.value,
    floorAo: uniforms.uLmFloorAo.value,
    wallsDay: uniforms.uLmWallsDay.value,
    wallsNight: uniforms.uLmWallsNight.value,
    wallsAo: uniforms.uLmWallsAo.value,
  };
  const restoreFallbackUniforms = () => {
    applyFallbackTextures(uniforms, fallbacks);
  };

  // Reset shared uniforms (including all 6 texture pointers) cleanly on every plan load
  restoreFallbackUniforms();
  if (domain) {
    uniforms.uFloorLmDomain.value.set(domain.minX, domain.minZ, domain.span);
    roomGrid = buildRoomIndexGrid(compiled, domain);
  }

  const writeRoomMaskTexture = (powers: Float32Array) => {
    if (!roomGrid) return;
    let powerSum = 0;
    for (let r = 0; r < powers.length; r++) powerSum += clamp(powers[r], 0, 1);
    const houseAvgByte = powers.length > 0 ? Math.round((powerSum / powers.length) * 255) : 0;
    const data = uniforms.uRoomLightMask.value.image.data as Uint8Array;
    for (let i = 0; i < ROOM_MASK_RES * ROOM_MASK_RES; i++) {
      const r = roomGrid[i];
      const o = i * 4;
      if (r >= 0) {
        const pByte = Math.round(clamp(powers[r], 0, 1) * 255);
        data[o] = pByte;
        data[o + 1] = pByte;
        data[o + 2] = 255; // indoor room
        data[o + 3] = 255;
      } else {
        data[o] = houseAvgByte;
        data[o + 1] = houseAvgByte;
        data[o + 2] = 0; // exterior / pedestal rim tracks aggregate interior spill
        data[o + 3] = 255;
      }
    }
    uniforms.uRoomLightMask.value.needsUpdate = true;
  };

  const loadFn = options?.textureLoader ?? (typeof Image !== 'undefined' ? loadWebpTexture : null);
  if (supported && loadFn) {
    const urls = getLightmapPackUrls(planId);
    requestedUrls.push(
      urls.floorDay, urls.floorNight, urls.floorAo,
      urls.wallsDay, urls.wallsNight, urls.wallsAo
    );
    Promise.allSettled([
      loadFn(urls.floorDay, THREE.SRGBColorSpace),
      loadFn(urls.floorNight, THREE.SRGBColorSpace),
      loadFn(urls.floorAo, THREE.NoColorSpace),
      loadFn(urls.wallsDay, THREE.SRGBColorSpace),
      loadFn(urls.wallsNight, THREE.SRGBColorSpace),
      loadFn(urls.wallsAo, THREE.NoColorSpace),
    ]).then((results) => {
      const fulfilled = results
        .filter((r): r is PromiseFulfilledResult<THREE.Texture> => r.status === 'fulfilled')
        .map((r) => r.value);
      if (disposed || fulfilled.length !== 6) {
        // Release any fulfilled textures immediately to avoid partial-failure or post-dispose VRAM leaks
        for (const t of fulfilled) t.dispose();
        if (!disposed) {
          failed = true;
          restoreFallbackUniforms();
        }
        return;
      }
      const [floorDay, floorNight, floorAo, wallsDay, wallsNight, wallsAo] = fulfilled;
      ownedTextures.push(floorDay, floorNight, floorAo, wallsDay, wallsNight, wallsAo);
      uniforms.uLmFloorDay.value = floorDay;
      uniforms.uLmFloorNight.value = floorNight;
      uniforms.uLmFloorAo.value = floorAo;
      uniforms.uLmWallsDay.value = wallsDay;
      uniforms.uLmWallsNight.value = wallsNight;
      uniforms.uLmWallsAo.value = wallsAo;
      loaded = true;
      options?.onLoaded?.();
    });
  }

  return {
    uniforms,
    domain,
    supported,
    isLoaded: () => loaded,
    getStatus: () => ({
      planId,
      supported,
      loaded,
      failed,
      blend: Number(uniforms.uLmBlend.value.toFixed(3)),
      nightMix: Number(uniforms.uLmNightMix.value.toFixed(3)),
      requestedUrls: [...requestedUrls],
    }),
    update({ dtSec, indoorWarmBalance, smartState }) {
      if (!supported) {
        uniforms.uLmBlend.value = 0;
        return false;
      }
      let animating = false;
      const safeDt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0.001, 0.12);
      const targetBlend = loaded ? 1 : 0;
      const curBlend = uniforms.uLmBlend.value;
      if (Math.abs(targetBlend - curBlend) > 0.003) {
        uniforms.uLmBlend.value = curBlend + (targetBlend - curBlend) * (1 - Math.exp(-9.5 * safeDt));
        animating = true;
      } else {
        uniforms.uLmBlend.value = targetBlend;
      }

      // Smooth day <-> night interpolation driven directly by physical solar indoorWarmBalance
      const targetNight = clamp(indoorWarmBalance, 0, 1);
      const curNight = uniforms.uLmNightMix.value;
      if (Math.abs(targetNight - curNight) > 0.002) {
        uniforms.uLmNightMix.value = curNight + (targetNight - curNight) * (1 - Math.exp(-7.5 * safeDt));
        animating = true;
      } else {
        uniforms.uLmNightMix.value = targetNight;
      }

      // Smooth per-room artificial light modulation (snaps on first frame, eases over ~0.35s on iPhone clicks)
      if (smartState !== lastTargetsSmartState) {
        lastTargetsSmartState = smartState;
        computeRoomLightPowerTargets(compiled, smartState, powerScratch);
      }
      const targets = powerScratch.targets;
      const alpha = !initializedRoomMask ? 1 : 1 - Math.exp(-8.5 * safeDt);
      initializedRoomMask = true;
      let powerChanged = lastMaskDirty;
      for (let i = 0; i < roomCount; i++) {
        const diff = targets[i] - displayedPower[i];
        if (Math.abs(diff) > 0.003) {
          displayedPower[i] += diff * alpha;
          powerChanged = true;
          if (alpha < 1) animating = true;
        } else if (displayedPower[i] !== targets[i]) {
          displayedPower[i] = targets[i];
          powerChanged = true;
        }
      }
      if (powerChanged) {
        writeRoomMaskTexture(displayedPower);
        lastMaskDirty = false;
      }
      return animating;
    },
    dispose() {
      disposed = true;
      // Restore all 6 shared uniform samplers to 1x1 fallback DataTextures BEFORE disposing loaded textures
      // so Three.js WebGLUniforms never re-uploads disposed textures on cross-plan switch (prevents ~96 MiB GPU leak).
      restoreFallbackUniforms();
      for (const tex of ownedTextures) tex.dispose();
      ownedTextures.length = 0;
    },
  };
}

export function getCompiledFloorCenterM(compiled: CompiledFloorPlan): [number, number] {
  return [mm(compiled.boundsMm.centerX), mm(compiled.boundsMm.centerY)];
}

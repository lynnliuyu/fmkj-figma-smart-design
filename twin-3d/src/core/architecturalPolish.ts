import * as THREE from 'three';
import type { CyclesLightmapUniforms } from './cyclesLightmapSystem';
import { clamp, mm } from './geometryUtils';
import { getOpeningDimensions, getWallGeometry } from './placementSolver';
import type { CompiledFloorPlan, OpeningSpec, StudioTheme, WallDisplayMode } from './types';
import { computeVisualProfile, type ArchitectureBuildResult } from './wallBuilder';

export interface WallFootAoUniforms {
  uWallFootAoHeight: { value: number };
  uWallFootAoStrength: { value: number };
}

export function applyWallFootMicroAoShader(
  wallMat: THREE.MeshPhysicalMaterial,
  lmUniforms?: CyclesLightmapUniforms
): WallFootAoUniforms {
  const uniforms: WallFootAoUniforms = {
    uWallFootAoHeight: { value: 0.22 },
    uWallFootAoStrength: { value: 0.34 },
  };
  wallMat.userData.wallFootAoUniforms = uniforms;
  if (lmUniforms) {
    wallMat.userData.cyclesWallLightmapBound = true;
    wallMat.userData.cyclesLightmapUniforms = lmUniforms;
  }
  wallMat.customProgramCacheKey = () => (lmUniforms ? 'architectural_wall_v3_cycles_lm' : 'architectural_wall_v2');
  wallMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallFootAoHeight = uniforms.uWallFootAoHeight;
    shader.uniforms.uWallFootAoStrength = uniforms.uWallFootAoStrength;
    if (lmUniforms) {
      shader.uniforms.uLmWallsDay = lmUniforms.uLmWallsDay;
      shader.uniforms.uLmWallsNight = lmUniforms.uLmWallsNight;
      shader.uniforms.uLmWallsAo = lmUniforms.uLmWallsAo;
      shader.uniforms.uRoomLightMask = lmUniforms.uRoomLightMask;
      shader.uniforms.uFloorLmDomain = lmUniforms.uFloorLmDomain;
      shader.uniforms.uLmBlend = lmUniforms.uLmBlend;
      shader.uniforms.uLmNightMix = lmUniforms.uLmNightMix;
      shader.uniforms.uLmIrradianceScale = lmUniforms.uLmIrradianceScale;
      shader.uniforms.uLmWallStrength = lmUniforms.uLmWallStrength;
    }
    const vertCommon = lmUniforms
      ? `
#include <common>
#ifndef USE_UV1
attribute vec2 uv1;
#endif
varying float vWallFootWorldY;
varying float vWallCrown;
varying vec3 vWallWorldPos;
varying vec3 vWallWorldNorm;
varying vec2 vWallLmUv;`
      : `
#include <common>
varying float vWallFootWorldY;
varying float vWallCrown;`;
    const vertWorldPos = lmUniforms
      ? `
#include <worldpos_vertex>
vec4 wallFootWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  wallFootWp = instanceMatrix * wallFootWp;
#endif
wallFootWp = modelMatrix * wallFootWp;
vWallFootWorldY = wallFootWp.y;
vWallCrown = max(0.0, normal.y);
vWallWorldPos = wallFootWp.xyz;
vWallWorldNorm = normalize( mat3( modelMatrix ) * objectNormal );
vWallLmUv = uv1;`
      : `
#include <worldpos_vertex>
vec4 wallFootWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  wallFootWp = instanceMatrix * wallFootWp;
#endif
wallFootWp = modelMatrix * wallFootWp;
vWallFootWorldY = wallFootWp.y;
vWallCrown = max(0.0, normal.y);`;

    const fragCommon = lmUniforms
      ? `
#include <common>
varying float vWallFootWorldY;
varying float vWallCrown;
varying vec3 vWallWorldPos;
varying vec3 vWallWorldNorm;
varying vec2 vWallLmUv;
uniform float uWallFootAoHeight;
uniform float uWallFootAoStrength;
uniform sampler2D uLmWallsDay;
uniform sampler2D uLmWallsNight;
uniform sampler2D uLmWallsAo;
uniform sampler2D uRoomLightMask;
uniform vec3 uFloorLmDomain;
uniform float uLmBlend;
uniform float uLmNightMix;
uniform float uLmIrradianceScale;
uniform float uLmWallStrength;`
      : `
#include <common>
varying float vWallFootWorldY;
varying float vWallCrown;
uniform float uWallFootAoHeight;
uniform float uWallFootAoStrength;`;

    const fragLightsEnd = lmUniforms
      ? `
#include <lights_fragment_end>
{
  float aoT = smoothstep( 0.0, max( 0.02, uWallFootAoHeight ), max( 0.0, vWallFootWorldY ) );
  float aoCurve = aoT * aoT * ( 3.0 - 2.0 * aoT );
  float wallFootAo = mix( 1.0 - clamp( uWallFootAoStrength, 0.0, 0.6 ), 1.0, aoCurve );
  if ( uLmBlend > 0.001 ) {
    float validWallUv = step( 0.002, vWallLmUv.x ) * step( 0.002, vWallLmUv.y ) * ( 1.0 - smoothstep( 0.50, 0.85, abs( vWallWorldNorm.y ) ) );
    float solidWallMask = smoothstep( 0.45, 0.95, opacity );
    float wallLmW = uLmBlend * validWallUv * solidWallMask;
    if ( wallLmW > 0.001 ) {
      vec2 wUv = clamp( vWallLmUv, vec2( 0.001 ), vec2( 0.999 ) );
      float wAo = texture2D( uLmWallsAo, wUv ).r;
      float wAoRich = pow( clamp( wAo, 0.0, 1.0 ), 1.26 );
      vec3 wDay = texture2D( uLmWallsDay, wUv ).rgb * uLmIrradianceScale * 0.92;
      vec3 wNightLin = texture2D( uLmWallsNight, wUv ).rgb * uLmIrradianceScale * 1.68;
      vec3 wNightRaw = wNightLin / ( vec3( 1.0 ) + wNightLin * 0.18 );
      vec2 probeXZ = vWallWorldPos.xz + vWallWorldNorm.xz * 0.16;
      vec2 probeUv = clamp( ( probeXZ - uFloorLmDomain.xy ) / max( 0.1, uFloorLmDomain.z ), vec2( 0.002 ), vec2( 0.998 ) );
      float roomPow = texture2D( uRoomLightMask, probeUv ).r;
      vec3 wLunar = vec3( 0.016, 0.024, 0.042 ) * mix( 0.34, 1.0, wAoRich );
      vec3 wNight = mix( wLunar, wNightRaw, roomPow );
      vec3 wIrr = mix( wDay, wNight, uLmNightMix );
      vec3 wIndirect = diffuseColor.rgb * wIrr * uLmWallStrength;
      reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, wIndirect, wallLmW );
      float wDirectScale = mix( mix( 0.20, 0.56, wAoRich ), mix( 0.05, 0.14, wAoRich ), uLmNightMix );
      reflectedLight.directDiffuse *= mix( 1.0, wDirectScale, wallLmW );
      reflectedLight.indirectSpecular *= mix( 1.0, mix( 0.32, 0.92, wAoRich ), wallLmW );
      wallFootAo = mix( wallFootAo, 1.0, wallLmW * 0.72 );
    }
  }
  reflectedLight.directDiffuse *= wallFootAo;
  reflectedLight.indirectDiffuse *= wallFootAo;
}`
      : `
#include <lights_fragment_end>
{
  float aoT = smoothstep( 0.0, max( 0.02, uWallFootAoHeight ), max( 0.0, vWallFootWorldY ) );
  float aoCurve = aoT * aoT * ( 3.0 - 2.0 * aoT );
  float wallFootAo = mix( 1.0 - clamp( uWallFootAoStrength, 0.0, 0.6 ), 1.0, aoCurve );
  reflectedLight.directDiffuse *= wallFootAo;
  reflectedLight.indirectDiffuse *= wallFootAo;
}`;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', vertCommon)
      .replace('#include <worldpos_vertex>', vertWorldPos);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', fragCommon)
      .replace('#include <lights_fragment_end>', fragLightsEnd)
      .replace(
        '#include <opaque_fragment>',
        `float glass = 1.0 - smoothstep(0.4, 1.0, opacity);
         float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
         float fresnel = grazing * grazing * grazing;
         float rim = 0.16 * fresnel + 0.22 * vWallCrown;
         outgoingLight += glass * vec3(0.68, 0.82, 1.0) * (0.012 + rim);
         diffuseColor.a *= mix(1.0, 0.68 + 0.36 * fresnel + 0.72 * vWallCrown, glass);
         #include <opaque_fragment>`
      );
  };
  wallMat.needsUpdate = true;
  return uniforms;
}

const CONTACT_SHADOW_VERT = /* glsl */ `
attribute vec4 aShadowParams;
varying vec2 vUv;
varying vec4 vShadowParams;
void main() {
  vUv = uv;
  vShadowParams = aShadowParams;
  vec4 mvPosition = vec4( position, 1.0 );
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  gl_Position = projectionMatrix * (modelViewMatrix * mvPosition);
}`;

const CONTACT_SHADOW_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vShadowParams;
uniform vec3 uShadowColor;
uniform float uGlobalOpacity;
void main() {
  float mode = vShadowParams.z;
  float weight = vShadowParams.y;
  float mask = 0.0;
  if ( mode > 0.5 ) {
    float edgeFade = smoothstep( 0.0, 0.055, min(vUv.x, 1.0 - vUv.x) );
    float distFade = pow( clamp( 1.0 - vUv.y, 0.0, 1.0 ), 2.25 );
    float tightCrease = exp( -vUv.y * 6.5 ) * 0.42;
    mask = ( distFade * 0.62 + tightCrease ) * edgeFade;
  } else {
    vec2 p = vUv * 2.0 - 1.0;
    float cornerR = clamp( vShadowParams.x, 0.14, 0.98 );
    vec2 q = abs( p ) - vec2( 1.0 - cornerR );
    float sdf = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - cornerR;
    float outerPenumbra = 1.0 - smoothstep( -0.34, 0.0, sdf );
    float innerUmbra = 1.0 - smoothstep( -0.57, -0.08, sdf );
    float softRadial = exp( -max( 0.0, sdf + 0.44 ) * 3.8 );
    mask = clamp( outerPenumbra * 0.52 + innerUmbra * 0.54, 0.0, 1.0 ) * ( 0.78 + 0.22 * softRadial );
  }
  float alpha = clamp( mask * weight * uGlobalOpacity, 0.0, 0.86 );
  if ( alpha < 0.004 ) discard;
  gl_FragColor = vec4( uShadowColor, alpha );
}`;

export function createArchitecturalContactShadowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CONTACT_SHADOW_VERT,
    fragmentShader: CONTACT_SHADOW_FRAG,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: { uShadowColor: { value: new THREE.Color(0x060709) }, uGlobalOpacity: { value: 0.56 } },
  });
}

interface ShadowQuadBuffer {
  positions: number[]; uvs: number[]; params: number[]; indices: number[];
}

function appendRotatedQuad(
  buf: ShadowQuadBuffer, cx: number, y: number, cz: number, width: number, depth: number,
  rotationY: number, cornerRadiusFrac: number, weight: number, mode: 0 | 1
): void {
  const hw = width * 0.5, hd = depth * 0.5, cosR = Math.cos(rotationY), sinR = Math.sin(rotationY);
  const baseIdx = buf.positions.length / 3;
  for (const [lx, lz, u, v] of [[-hw, -hd, 0, 0], [hw, -hd, 1, 0], [hw, hd, 1, 1], [-hw, hd, 0, 1]] as const) {
    buf.positions.push(cx + lx * cosR + lz * sinR, y, cz - lx * sinR + lz * cosR);
    buf.uvs.push(u, v);
    buf.params.push(cornerRadiusFrac, weight, mode, 0);
  }
  buf.indices.push(baseIdx, baseIdx + 2, baseIdx + 1, baseIdx, baseIdx + 3, baseIdx + 2);
}

function finalizeShadowQuadGeometry(buf: ShadowQuadBuffer): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geo.setAttribute('aShadowParams', new THREE.Float32BufferAttribute(buf.params, 4));
  geo.setIndex(buf.indices);
  geo.computeBoundingSphere();
  return geo;
}

const SKIP_CONTACT_SHADOW_ASSET_IDS = new Set([
  'rug_rect', 'rug_round', 'car_sedan', 'pergola_slatted', 'ceiling_light', 'pendant_light', 'wifi_ceiling_ap',
]);

const ROUND_CONTACT_SHADOW_ASSET_IDS = new Set([
  'coffee_table_round_set', 'side_table_round', 'dining_table_round', 'outdoor_table_round',
  'potted_plant', 'indoor_planter', 'courtyard_tree', 'floor_lamp', 'air_purifier',
  'toilet_standard', 'bar_stool', 'dining_chair', 'office_chair', 'armchair', 'outdoor_armchair',
]);

function isPointInsideRug(xMm: number, yMm: number, rugs: Array<{ xMm: number; yMm: number; hw: number; hd: number; cosR: number; sinR: number }>): boolean {
  for (const r of rugs) {
    const dx = xMm - r.xMm, dy = yMm - r.yMm;
    if (Math.abs(dx * r.cosR - dy * r.sinR) <= r.hw && Math.abs(dx * r.sinR + dy * r.cosR) <= r.hd) return true;
  }
  return false;
}

function buildStaticContactShadowGeometry(compiled: CompiledFloorPlan) {
  const buf: ShadowQuadBuffer = { positions: [], uvs: [], params: [], indices: [] };
  const openingsByWall = new Map<string, OpeningSpec[]>();
  for (const op of compiled.spec.openings) {
    if (op.type === 'standard_window' || op.type === 'bay_window') continue;
    const list = openingsByWall.get(op.wallId) ?? [];
    list.push(op);
    openingsByWall.set(op.wallId, list);
  }

  let wallStripCount = 0;
  const aoStripDepthM = 0.22, wallAoY = 0.0026;
  for (const wall of compiled.spec.walls) {
    const geo = getWallGeometry(wall, compiled.standards);
    const { visualThickMm, zCenterMm } = computeVisualProfile(geo);
    const cutters = (openingsByWall.get(wall.id) ?? [])
      .map((op) => {
        const d = getOpeningDimensions(op, compiled.standards);
        return d.sillHeight > 80 ? null : ([Math.max(0, op.offsetAlongWall - d.width * 0.5), Math.min(geo.length, op.offsetAlongWall + d.width * 0.5)] as [number, number]);
      })
      .filter((seg): seg is [number, number] => seg !== null && seg[1] > seg[0] + 20)
      .sort((a, b) => a[0] - b[0]);

    const intervals: Array<[number, number]> = [];
    let cursor = 0;
    for (const [c0, c1] of cutters) {
      if (c0 > cursor + 60) intervals.push([cursor, c0]);
      cursor = Math.max(cursor, c1);
    }
    if (geo.length > cursor + 60) intervals.push([cursor, geo.length]);

    const sideSigns: Array<-1 | 1> = wall.type === 'exterior' ? [1] : [-1, 1];
    const startX = mm(wall.start[0]), startZ = mm(wall.start[1]);
    for (const [s0, s1] of intervals) {
      const segLenM = mm(s1 - s0);
      if (segLenM < 0.08) continue;
      const midS = mm((s0 + s1) * 0.5), midX = startX + geo.tx * midS, midZ = startZ + geo.ty * midS;
      for (const side of sideSigns) {
        const offsetM = mm(zCenterMm + side * (visualThickMm * 0.5)) + side * (aoStripDepthM * 0.5);
        appendRotatedQuad(
          buf, midX + geo.normalRight[0] * offsetM, wallAoY, midZ + geo.normalRight[1] * offsetM,
          segLenM, aoStripDepthM, side === 1 ? geo.rotationY : geo.rotationY + Math.PI, 0, wall.type === 'half' ? 0.52 : 0.64, 1
        );
        wallStripCount += 1;
      }
    }
  }

  const rugs = compiled.resolvedItems
    .filter((it) => it.asset.id === 'rug_rect' || it.asset.id === 'rug_round')
    .map((it) => ({ xMm: it.xMm, yMm: it.yMm, hw: it.size.width * 0.52, hd: it.size.depth * 0.52, cosR: Math.cos(it.rotationRad), sinR: Math.sin(it.rotationRad) }));

  let furnitureShadowCount = 0;
  const floorHeights = new Map(compiled.spec.rooms.map((room) => [room.id, room.floorElevationMm ?? 0]));
  for (const item of compiled.resolvedItems) {
    if (SKIP_CONTACT_SHADOW_ASSET_IDS.has(item.asset.id) || item.asset.mountType === 'ceiling') continue;
    const floorMm = item.spec.roomId ? floorHeights.get(item.spec.roomId) ?? 0 : 0;
    const clearanceMm = item.elevationMm - floorMm;
    if ((item.asset.mountType === 'wall' && clearanceMm > 140) || clearanceMm > 260 || item.size.width < 120 || item.size.depth < 120) continue;

    const wM = mm(item.size.width), dM = mm(item.size.depth);
    const padX = clamp(wM * 0.17, 0.11, 0.32), padZ = clamp(dM * 0.17, 0.11, 0.32);
    const shadowY = mm(floorMm) + (isPointInsideRug(item.xMm, item.yMm, rugs) ? 0.0165 : 0.0038);
    const weight = clearanceMm > 80 ? 0.62 : item.asset.category === 'living' || item.asset.category === 'bedroom' ? 0.86 : 0.76;
    appendRotatedQuad(
      buf, mm(item.xMm), shadowY, mm(item.yMm), wM + padX * 2, dM + padZ * 2,
      item.rotationRad, ROUND_CONTACT_SHADOW_ASSET_IDS.has(item.asset.id) ? 0.92 : 0.36, weight, 0
    );
    furnitureShadowCount += 1;
  }

  return { geometry: finalizeShadowQuadGeometry(buf), wallStripCount, furnitureShadowCount };
}

export interface ArchitecturalPolishStats {
  staticContactMeshCount: number; wallFootAoStripCount: number; furnitureContactShadowCount: number;
  vehicleContactShadowCount: number; hairlineRimLineCount: number; hairlineRimSegmentCount: number;
}

export interface ArchitecturalPolishController {
  root: THREE.Group;
  contactShadowMesh: THREE.Mesh;
  hairlineRimLines: THREE.LineSegments;
  vehicleShadowMesh: THREE.InstancedMesh | null;
  updateTheme: (theme: StudioTheme) => void;
  setWallMode: (mode: WallDisplayMode) => void;
  setMorphState: (wallScaleY: number, contactOpacityFactor: number) => void;
  setCyclesLightmapBlend?: (blend: number) => void;
  syncVehicleShadow: (itemId: string, worldX: number, worldZ: number, rotationY: number, visible?: boolean) => void;
  getStats: () => ArchitecturalPolishStats;
  dispose: () => void;
}

const POLISH_THEME_STYLES: Record<StudioTheme, { shadowColor: number; shadowOpacity: number }> = {
  night: { shadowColor: 0x040508, shadowOpacity: 0.68 },
  mist: { shadowColor: 0x1c1b19, shadowOpacity: 0.46 },
  sunny: { shadowColor: 0x191816, shadowOpacity: 0.5 },
  sunset: { shadowColor: 0x140f0c, shadowOpacity: 0.56 },
};

export function createArchitecturalPolishController(
  compiled: CompiledFloorPlan,
  _architecture: ArchitectureBuildResult,
  initialTheme: StudioTheme = 'night'
): ArchitecturalPolishController {
  const root = new THREE.Group();
  root.name = 'architectural_polish_root';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  const contactMat = createArchitecturalContactShadowMaterial();
  ownedMats.push(contactMat);
  const staticBuilt = buildStaticContactShadowGeometry(compiled);
  ownedGeos.push(staticBuilt.geometry);

  const contactShadowMesh = new THREE.Mesh(staticBuilt.geometry, contactMat);
  contactShadowMesh.name = 'architectural_contact_shadows_batch';
  contactShadowMesh.castShadow = contactShadowMesh.receiveShadow = contactShadowMesh.frustumCulled = false;
  contactShadowMesh.renderOrder = 1;
  root.add(contactShadowMesh);

  const carItems = compiled.resolvedItems.filter((it) => it.asset.id === 'car_sedan');
  const vehicleIndexById = new Map<string, { idx: number; scaleX: number; scaleZ: number }>();
  let vehicleShadowMesh: THREE.InstancedMesh | null = null;
  const dummyObj = new THREE.Object3D();

  if (carItems.length > 0) {
    const unitBuf: ShadowQuadBuffer = { positions: [], uvs: [], params: [], indices: [] };
    appendRotatedQuad(unitBuf, 0, 0, 0, 1, 1, 0, 0.44, 0.94, 0);
    const unitCarShadowGeo = finalizeShadowQuadGeometry(unitBuf);
    ownedGeos.push(unitCarShadowGeo);

    vehicleShadowMesh = new THREE.InstancedMesh(unitCarShadowGeo, contactMat, carItems.length);
    vehicleShadowMesh.name = 'vehicle_contact_shadows_batch';
    vehicleShadowMesh.castShadow = vehicleShadowMesh.receiveShadow = vehicleShadowMesh.frustumCulled = false;
    vehicleShadowMesh.renderOrder = 1;

    carItems.forEach((car, idx) => {
      const scaleX = mm(car.size.width) + 0.46, scaleZ = mm(car.size.depth) + 0.56;
      vehicleIndexById.set(car.spec.id, { idx, scaleX, scaleZ });
      dummyObj.position.set(mm(car.xMm), 0.005, mm(car.yMm));
      dummyObj.rotation.set(0, car.rotationRad, 0);
      dummyObj.scale.set(scaleX, 1, scaleZ);
      dummyObj.updateMatrix();
      vehicleShadowMesh!.setMatrixAt(idx, dummyObj.matrix);
    });
    vehicleShadowMesh.instanceMatrix.needsUpdate = true;
    root.add(vehicleShadowMesh);
  }

  const emptyRimGeo = new THREE.BufferGeometry();
  emptyRimGeo.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  const rimMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false });
  ownedGeos.push(emptyRimGeo);
  ownedMats.push(rimMat);

  const hairlineRimLines = new THREE.LineSegments(emptyRimGeo, rimMat);
  hairlineRimLines.name = 'wall_section_hairline_rim';
  hairlineRimLines.visible = hairlineRimLines.frustumCulled = false;

  let currentTheme: StudioTheme = initialTheme;
  let currentContactOpacityFactor = 1;
  let currentLightmapBlend = 0;

  const applyThemeAndMorph = () => {
    const style = POLISH_THEME_STYLES[currentTheme];
    contactMat.uniforms.uShadowColor.value.setHex(style.shadowColor);
    const lmAtten = 1 - clamp(currentLightmapBlend, 0, 1) * 0.78;
    contactMat.uniforms.uGlobalOpacity.value = style.shadowOpacity * clamp(currentContactOpacityFactor, 0, 1) * lmAtten;
    const contactsVisible = currentContactOpacityFactor > 0.01;
    contactShadowMesh.visible = contactsVisible;
    if (vehicleShadowMesh) vehicleShadowMesh.visible = contactsVisible;
    hairlineRimLines.visible = false;
    rimMat.opacity = 0;
  };
  applyThemeAndMorph();

  return {
    root, contactShadowMesh, hairlineRimLines, vehicleShadowMesh,
    updateTheme(theme) { if (theme !== currentTheme) { currentTheme = theme; applyThemeAndMorph(); } },
    setWallMode() {},
    setMorphState(_wallScaleY, contactOpacityFactor) {
      const next = clamp(contactOpacityFactor, 0, 1);
      if (Math.abs(next - currentContactOpacityFactor) < 0.002) return;
      currentContactOpacityFactor = next;
      applyThemeAndMorph();
    },
    setCyclesLightmapBlend(blend) {
      const next = clamp(blend, 0, 1);
      if (Math.abs(next - currentLightmapBlend) < 0.003) return;
      currentLightmapBlend = next;
      applyThemeAndMorph();
    },
    syncVehicleShadow(itemId, worldX, worldZ, rotationY, visible = true) {
      const meta = vehicleShadowMesh ? vehicleIndexById.get(itemId) : undefined;
      if (!vehicleShadowMesh || !meta) return;
      dummyObj.position.set(worldX, 0.005, worldZ);
      dummyObj.rotation.set(0, rotationY, 0);
      dummyObj.scale.set(visible ? meta.scaleX : 0.0001, visible ? 1 : 0.0001, visible ? meta.scaleZ : 0.0001);
      dummyObj.updateMatrix();
      vehicleShadowMesh.setMatrixAt(meta.idx, dummyObj.matrix);
      vehicleShadowMesh.instanceMatrix.needsUpdate = true;
    },
    getStats: () => ({
      staticContactMeshCount: 1, wallFootAoStripCount: staticBuilt.wallStripCount,
      furnitureContactShadowCount: staticBuilt.furnitureShadowCount, vehicleContactShadowCount: carItems.length,
      hairlineRimLineCount: 0, hairlineRimSegmentCount: 0,
    }),
    dispose() {
      if (vehicleShadowMesh) {
        vehicleShadowMesh.dispose();
        vehicleShadowMesh = null;
      }
      vehicleIndexById.clear();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      ownedGeos.length = ownedMats.length = 0;
      root.clear();
    },
  };
}

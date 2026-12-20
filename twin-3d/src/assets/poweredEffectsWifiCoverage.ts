import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, RoomSpec, StudioTheme, Vec2Mm } from '../core/types';
import { freezeStaticSubtree } from '../smart/smartFxShared';
import type { SmartApplianceState } from '../smart/smartHomeTypes';
import { intersectRaySegment2D } from '../smart/visibilityGeometry';

const NO_RAYCAST = () => {};
interface ExteriorSeg2DMm { ax: number; ay: number; bx: number; by: number }
type WifiDeviceKind = 'wifi_ac_router' | 'wifi_ceiling_ap' | 'wifi_ap_panel';

interface WifiCoverageRig {
  itemId: string;
  group: THREE.Group;
  deviceKind: WifiDeviceKind;
  waveMat: THREE.ShaderMaterial | null;
  hardware: THREE.Group;
  halo: THREE.Group;
  batchVertStart: number;
  batchVertCount: number;
  lastBatchVis: number;
}

const signalRanges: Record<WifiDeviceKind, { min: number; max: number; fallback: number }> = {
  wifi_ceiling_ap: { min: 2.2, max: 8, fallback: 3.6 },
  wifi_ac_router: { min: 2.1, max: 8.2, fallback: 3.45 },
  wifi_ap_panel: { min: 1.8, max: 6.2, fallback: 2.85 },
};

export const WIFI_PANEL_HALF_ANGLE = THREE.MathUtils.degToRad(89);
export const WIFI_WAVE_EMIT_PERIOD_SEC = 4.0;
export const WIFI_WAVE_RING_COUNT = 3;
export const WIFI_WAVE_CYCLE_SEC = WIFI_WAVE_EMIT_PERIOD_SEC * WIFI_WAVE_RING_COUNT;
export const WIFI_LED_BREATH_PERIOD_SEC = 8.0;
export const WIFI_FIELD_BREATH_PERIOD_SEC = 12.0;

const WIFI_WAVE_CYCLE_HZ = 1 / WIFI_WAVE_CYCLE_SEC;
const WIFI_WAVE_EMIT_HZ = 1 / WIFI_WAVE_EMIT_PERIOD_SEC;
const WIFI_LED_BREATH_RAD_PER_SEC = (Math.PI * 2) / WIFI_LED_BREATH_PERIOD_SEC;
const WIFI_FIELD_BREATH_RAD_PER_SEC = (Math.PI * 2) / WIFI_FIELD_BREATH_PERIOD_SEC;
const fract = (v: number): number => v - Math.floor(v);

export function sampleWifiWaveCadence(elapsedSec: number, phase = 0) {
  const ringProgress = Array.from({ length: WIFI_WAVE_RING_COUNT }, (_, i) =>
    fract(elapsedSec * WIFI_WAVE_CYCLE_HZ + phase + i / WIFI_WAVE_RING_COUNT)
  );
  return {
    emitPeriodSec: WIFI_WAVE_EMIT_PERIOD_SEC,
    cycleSec: WIFI_WAVE_CYCLE_SEC,
    ringCount: WIFI_WAVE_RING_COUNT,
    ledBreathPeriodSec: WIFI_LED_BREATH_PERIOD_SEC,
    emitPhase: fract(elapsedSec * WIFI_WAVE_EMIT_HZ + phase * WIFI_WAVE_RING_COUNT),
    ringProgress,
  };
}

export function wifiRadiusM(item: CompiledFloorPlan['resolvedItems'][number]): number {
  const limits = signalRanges[item.asset.id as WifiDeviceKind] ?? signalRanges.wifi_ap_panel;
  const configured = item.spec.params?.eeveeCoverageRadiusMm;
  const range = typeof configured === 'number' && configured >= 800 ? mm(configured) : limits.fallback;
  return clamp(item.spec.params?.eeveePointId ? range : range * 1.3, limits.min, limits.max);
}

function computeExteriorRayLimitM(
  originMm: Vec2Mm, worldDirX: number, worldDirZ: number, maxRadiusM: number,
  segments: readonly ExteriorSeg2DMm[], insetMm = 95
): number {
  const len = Math.hypot(worldDirX, worldDirZ);
  if (len < 1e-6) return maxRadiusM;
  const dx = worldDirX / len, dy = worldDirZ / len;
  let minHit = Infinity;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const t = intersectRaySegment2D(originMm[0], originMm[1], dx, dy, s.ax, s.ay, s.bx, s.by, 1);
    if (t < minHit) minHit = t;
  }
  return Number.isFinite(minHit) ? Math.max(0.004, Math.min(maxRadiusM, (minHit - insetMm) / 1000)) : maxRadiusM;
}

function buildClippedWifiOriginDiscGeometry(
  originMm: Vec2Mm, emitterWorldYM: number, rotYRad: number, maxRadiusM: number,
  floorYM: number, ceilYM: number, segments: readonly ExteriorSeg2DMm[]
): THREE.BufferGeometry {
  const cosR = Math.cos(rotYRad), sinR = Math.sin(rotYRad);
  // Issue #778: 投影至贴地平面（floorYM ≈ 地面 +55mm），绝不在 2.6m 半空横穿多面室内墙遮挡建筑光影
  const localY = clamp(floorYM - emitterWorldYM, floorYM - emitterWorldYM, ceilYM - emitterWorldYM);
  const angularSteps = 64, radialRings = 4, ringCount = angularSteps + 1;
  const positions: number[] = [0, localY, 0], uvs: number[] = [0, 0.5], indices: number[] = [];
  for (let ri = 1; ri <= radialRings; ri++) {
    const radialFrac = ri / radialRings;
    for (let ai = 0; ai <= angularSteps; ai++) {
      const t = ai / angularSteps, a = t * Math.PI * 2, lx = Math.cos(a), lz = Math.sin(a);
      const rM = computeExteriorRayLimitM(originMm, lx * cosR + lz * sinR, -lx * sinR + lz * cosR, maxRadiusM, segments, 95) * radialFrac;
      positions.push(lx * rM, localY, lz * rM);
      uvs.push(radialFrac, t);
    }
  }
  for (let ai = 0; ai < angularSteps; ai++) indices.push(0, 1 + ai, 2 + ai);
  for (let ri = 1; ri < radialRings; ri++) {
    const baseA = 1 + (ri - 1) * ringCount, baseB = 1 + ri * ringCount;
    for (let ai = 0; ai < angularSteps; ai++) {
      const a0 = baseA + ai, b0 = baseB + ai;
      indices.push(a0, b0, b0 + 1, a0, b0 + 1, a0 + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

const makeWifiWaveVert = (batched: boolean) => batched
  ? `attribute vec2 aLocalXZ;attribute vec4 aNodeParams;varying vec2 vLocal;varying float vEdge;varying vec4 vNodeParams;void main(){vLocal=aLocalXZ;vEdge=uv.x;vNodeParams=aNodeParams;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`
  : `varying vec2 vLocal;varying float vEdge;void main(){vLocal=position.xz;vEdge=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

const makeWifiWaveFrag = (batched: boolean) => `
varying vec2 vLocal;varying float vEdge;${batched ? 'varying vec4 vNodeParams;' : ''}
uniform float uTime,uOpacity,uWaveOpacity,uFieldOpacity,uCoreOpacity,uPanelCos${batched ? '' : ',uPhase,uRadius,uPanel'};
uniform vec3 uColor,uFieldColor,uCoreColor;
float line(float d,float w){float aa=max(fwidth(d),.0001);return (1.-smoothstep(max(0.,w-aa*.5),w+aa*.7,abs(d)))*min(1.,w*2./aa);}
void main(){
${batched ? 'float nodeVis=vNodeParams.w;if(nodeVis<.01)discard;float uRadius=vNodeParams.x,uPhase=vNodeParams.y,uPanel=vNodeParams.z;' : ''}
float r=length(vLocal),n=r/uRadius,fwd=r>1e-4?vLocal.y/r:1.;
float lobe=mix(1.,mix(.4,1.,smoothstep(uPanelCos-.32,uPanelCos+.18,fwd)),uPanel),edge=1.-smoothstep(.8,1.,vEdge),waves=0.;
for(int i=0;i<${WIFI_WAVE_RING_COUNT};i++){
float c=fract(uTime*${WIFI_WAVE_CYCLE_HZ.toFixed(6)}+uPhase+float(i)/${WIFI_WAVE_RING_COUNT}.);
float d=r-mix(.06,uRadius,c),env=smoothstep(0.,.12,c)*(1.-smoothstep(.46,.88,c)),trail=d<0.?exp(d*5.5)*.05:0.;
waves+=(line(d,.0065)+.11*exp(-abs(d)*24.)+trail)*env;
}
float veil=.55*(1.-smoothstep(0.,1.,n))+.45*exp(-n*n*10.);
float emitBeat=fract(uTime*${WIFI_WAVE_EMIT_HZ.toFixed(6)}+uPhase*${WIFI_WAVE_RING_COUNT}.);
float core=exp(-r*r*240.)*(.88+.12*cos(emitBeat*6.283185))+.52*exp(-r*7.5)*(.86+.14*sin(uTime*${WIFI_LED_BREATH_RAD_PER_SEC.toFixed(6)}+uPhase*6.283185));
${batched ? `float fieldPulse=.9+.1*sin(uTime*${WIFI_FIELD_BREATH_RAD_PER_SEC.toFixed(6)}+uPhase*2.43);` : ''}
float waveA=waves*uWaveOpacity*lobe*edge,fieldA=veil*uFieldOpacity${batched ? '*fieldPulse' : ''}*lobe*edge,coreA=core*uCoreOpacity;
float total=waveA+fieldA+coreA,a=clamp(total*uOpacity${batched ? '*nodeVis' : ''},0.,1.);
if(a<.002)discard;
vec3 rgb=mix(mix(uFieldColor,uColor,clamp(waveA/max(total,1e-4)+.25,0.,1.)),uCoreColor,clamp(coreA/max(total,1e-4),0.,1.));
gl_FragColor=vec4(rgb,a);
#include <colorspace_fragment>
}`;

const WIFI_WAVE_VERT = makeWifiWaveVert(false);
const WIFI_WAVE_FRAG = makeWifiWaveFrag(false);
const WIFI_WAVE_BATCH_VERT = makeWifiWaveVert(true);
const WIFI_WAVE_BATCH_FRAG = makeWifiWaveFrag(true);

function createWifiWaveMaterial(batched: boolean, maxRadiusM = 1, phase = 0, isPanel = false): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 }, uOpacity: { value: 1 }, uWaveOpacity: { value: 0.5 }, uFieldOpacity: { value: 0.1 },
      uCoreOpacity: { value: 0.85 }, uPanelCos: { value: Math.cos(WIFI_PANEL_HALF_ANGLE) },
      uColor: { value: new THREE.Color(0xb7d8df) }, uFieldColor: { value: new THREE.Color(0xa8c6ce) }, uCoreColor: { value: new THREE.Color(0xeefbff) },
      ...(batched ? {} : { uPhase: { value: phase }, uRadius: { value: maxRadiusM }, uPanel: { value: isPanel ? 1 : 0 } }),
    },
    vertexShader: batched ? WIFI_WAVE_BATCH_VERT : WIFI_WAVE_VERT,
    fragmentShader: batched ? WIFI_WAVE_BATCH_FRAG : WIFI_WAVE_FRAG,
  });
  mat.userData.fxShaderKind = 'wifi_origin_wave';
  mat.forceSinglePass = true;
  return mat;
}

export interface WifiCoverageFxSubsystem {
  hardwareLedGroup: THREE.Group;
  hardwareHaloGroup: THREE.Group;
  coverageGroup: THREE.Group;
  batchedRenderGroup: THREE.Group;
  update: (elapsedSec: number, theme: StudioTheme, wifiCoverageVisible: boolean, appliances: readonly SmartApplianceState[]) => void;
  dispose: () => void;
}

export function createWifiCoverageFxSubsystem(opts: {
  compiled: CompiledFloorPlan;
  roomMap: ReadonlyMap<string, RoomSpec>;
  radialGlowTex: THREE.Texture | null;
}): WifiCoverageFxSubsystem {
  const { compiled, roomMap, radialGlowTex } = opts;

  const addMesh = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, renderOrder: number, pos?: [number, number, number]) => {
    const mesh = new THREE.Mesh(geo, mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.renderOrder = renderOrder;
    mesh.raycast = NO_RAYCAST;
    parent.add(mesh);
    return mesh;
  };
  const makeHiddenGroup = (name: string) => {
    const g = new THREE.Group();
    g.name = name;
    g.visible = false;
    return g;
  };

  const coverageGroup = makeHiddenGroup('fx_wifi_coverage');
  const hardwareLedGroup = makeHiddenGroup('fx_wifi_hardware_leds');
  const hardwareHaloGroup = makeHiddenGroup('fx_wifi_hardware_halos');
  const batchedRenderGroup = makeHiddenGroup('fx_wifi_batched_render');

  const wifiRigs: WifiCoverageRig[] = [];
  const wifiCoverageGeos: THREE.BufferGeometry[] = [];
  const wifiCoverageMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (wifiCoverageGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (wifiCoverageMats.push(m), m);
  const fxBasicMat = (color: number, opacity: number, map?: THREE.Texture | null, side?: THREE.Side, blending?: THREE.Blending) =>
    trackMat(new THREE.MeshBasicMaterial({
      ...(map ? { map } : {}), color, transparent: true, opacity, depthWrite: false,
      ...(side !== undefined ? { side } : {}), ...(blending !== undefined ? { blending } : {}),
    }));

  interface WifiNodeDesc {
    itemId: string; deviceKind: WifiDeviceKind; originMm: Vec2Mm; deviceWorldY: number; rotationRad: number;
    wM: number; dM: number; hM: number; nodeFloorYM: number; nodeCeilYM: number;
    wifiPhaseIdx: 0 | 1; maxRadiusM: number; phase: number;
    emitterPos: [number, number, number]; emitOriginMm: Vec2Mm; emitWorldYM: number;
  }

  const toSeg = (w: CompiledFloorPlan['spec']['walls'][number]): ExteriorSeg2DMm => ({ ax: w.start[0], ay: w.start[1], bx: w.end[0], by: w.end[1] });
  const extSegs = compiled.spec.walls.filter((w) => w.type === 'exterior').map(toSeg);
  const boundarySegs = extSegs.length > 0 ? extSegs : compiled.spec.walls.map(toSeg);
  const defaultCeilM = mm(compiled.standards.architecture.ceilingHeight);

  const wifiNodeDescs: WifiNodeDesc[] = [];
  for (const item of compiled.resolvedItems) {
    const id = item.asset.id;
    if (id !== 'wifi_ac_router' && id !== 'wifi_ceiling_ap' && id !== 'wifi_ap_panel' && !item.spec.params?.eeveeWifiSource) continue;
    const deviceKind: WifiDeviceKind = id === 'wifi_ac_router' ? 'wifi_ac_router' : id === 'wifi_ceiling_ap' ? 'wifi_ceiling_ap' : 'wifi_ap_panel';
    const originMm: Vec2Mm = [item.xMm, item.yMm], deviceWorldY = mm(item.elevationMm);
    const wM = mm(item.size.width), dM = mm(item.size.depth), hM = mm(item.size.height);
    const nodeFloorYM = mm((item.spec.roomId ? roomMap.get(item.spec.roomId)?.floorElevationMm : 0) ?? 0) + 0.055;
    const nodeCeilYM = Math.max(nodeFloorYM + 1.2, defaultCeilM - 0.06);
    const idx = wifiNodeDescs.length, sinR = Math.sin(item.rotationRad), cosR = Math.cos(item.rotationRad);
    let emitterPos: [number, number, number], emitOriginMm: Vec2Mm = originMm, emitWorldYM = deviceWorldY;
    if (deviceKind === 'wifi_ceiling_ap') {
      const emitY = -hM - 0.006;
      emitterPos = [0, emitY, 0]; emitWorldYM += emitY;
    } else if (deviceKind === 'wifi_ac_router') {
      const yOff = hM * 0.5 + 0.004, zOff = dM * 0.18;
      emitterPos = [0, yOff, zOff];
      emitOriginMm = [originMm[0] + sinR * zOff * 1000, originMm[1] + cosR * zOff * 1000];
      emitWorldYM += yOff;
    } else {
      const zOff = dM + 0.008;
      emitterPos = [0, 0, zOff];
      emitOriginMm = [originMm[0] + sinR * zOff * 1000, originMm[1] + cosR * zOff * 1000];
    }
    wifiNodeDescs.push({
      itemId: item.spec.id, deviceKind, originMm, deviceWorldY, rotationRad: item.rotationRad,
      wM, dM, hM, nodeFloorYM, nodeCeilYM, wifiPhaseIdx: (idx % 2) as 0 | 1,
      maxRadiusM: wifiRadiusM(item), phase: (idx * 0.37) % 1, emitterPos, emitOriginMm, emitWorldYM,
    });
  }

  let wifiCoverageBuilt = false;
  let sharedWifiLedMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] | null = null;
  let sharedWifiHaloMats: [THREE.MeshBasicMaterial | null, THREE.MeshBasicMaterial | null] | null = null;
  let batchedLedMat: THREE.MeshBasicMaterial | null = null;
  let batchedHaloMat: THREE.MeshBasicMaterial | null = null;
  let batchedWaveMat: THREE.ShaderMaterial | null = null;
  let batchedWaveNodeAttr: THREE.BufferAttribute | null = null;

  const mergeWorldMeshes = (meshes: THREE.Mesh[]): THREE.BufferGeometry | null => {
    if (meshes.length === 0) return null;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [], v = new THREE.Vector3();
    let cursor = 0;
    for (const mesh of meshes) {
      mesh.updateWorldMatrix(true, false);
      const pAttr = mesh.geometry.getAttribute('position'), uAttr = mesh.geometry.getAttribute('uv'), iAttr = mesh.geometry.getIndex();
      if (!pAttr) continue;
      for (let i = 0; i < pAttr.count; i++) {
        v.fromBufferAttribute(pAttr, i).applyMatrix4(mesh.matrixWorld);
        pos.push(v.x, v.y, v.z);
        uv.push(uAttr ? uAttr.getX(i) : 0, uAttr ? uAttr.getY(i) : 0);
      }
      if (iAttr) for (let i = 0; i < iAttr.count; i++) idx.push(cursor + iAttr.getX(i));
      else for (let i = 0; i < pAttr.count; i++) idx.push(cursor + i);
      cursor += pAttr.count;
    }
    if (cursor === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return geo;
  };

  const ensureWifiCoverageBuilt = () => {
    if (wifiCoverageBuilt || wifiNodeDescs.length === 0) return;
    wifiCoverageBuilt = true;

    sharedWifiLedMats = [fxBasicMat(0x38bdf8, 0.85), fxBasicMat(0x38bdf8, 0.85)];
    sharedWifiHaloMats = radialGlowTex
      ? [fxBasicMat(0x0ea5e9, 0, radialGlowTex, THREE.DoubleSide), fxBasicMat(0x0ea5e9, 0, radialGlowTex, THREE.DoubleSide)]
      : [null, null];
    batchedLedMat = fxBasicMat(0x38bdf8, 0.85);
    batchedHaloMat = radialGlowTex ? fxBasicMat(0x0ea5e9, 0, radialGlowTex, THREE.DoubleSide, THREE.AdditiveBlending) : null;

    const geoCache: Record<string, THREE.BufferGeometry> = {};
    const lazyGeo = (k: string, fn: () => THREE.BufferGeometry) => (geoCache[k] ??= trackGeo(fn()));
    const getCeilingRing = () => lazyGeo('cr', () => new THREE.RingGeometry(0.145, 0.155, 64).rotateX(Math.PI / 2));
    const getHwHalo = () => lazyGeo('hh', () => new THREE.PlaneGeometry(0.28, 0.28).rotateX(-Math.PI / 2));
    const getPanelHalo = () => lazyGeo('ph', () => new THREE.PlaneGeometry(0.22, 0.22));
    const getRouterBar = () => lazyGeo('rb', () => new THREE.BoxGeometry(0.24, 0.0014, 0.0006));
    const getPanelBar = () => lazyGeo('pb', () => new THREE.BoxGeometry(0.14, 0.0012, 0.0006));

    const batchPos: number[] = [], batchUv: number[] = [], batchLocalXZ: number[] = [], batchNodeParams: number[] = [], batchIdx: number[] = [];
    const ledMeshes: THREE.Mesh[] = [], haloMeshes: THREE.Mesh[] = [];
    let vertCursor = 0;
    const tmpV = new THREE.Vector3();

    const makePlacedGroup = (d: WifiNodeDesc) => {
      const g = new THREE.Group();
      g.position.set(mm(d.originMm[0]), d.deviceWorldY, mm(d.originMm[1]));
      g.rotation.y = d.rotationRad;
      return g;
    };

    for (const d of wifiNodeDescs) {
      const hwGroup = makePlacedGroup(d), hwHaloGroup = makePlacedGroup(d), wg = makePlacedGroup(d);
      const hardwareLedMat = sharedWifiLedMats[d.wifiPhaseIdx], hardwareHaloMat = sharedWifiHaloMats[d.wifiPhaseIdx];
      const waveMat = trackMat(createWifiWaveMaterial(false, d.maxRadiusM, d.phase, d.deviceKind === 'wifi_ap_panel'));

      coverageGroup.add(wg);
      const emitterRoot = new THREE.Group();
      emitterRoot.name = 'fx_wifi_emitter_origin';
      emitterRoot.position.set(...d.emitterPos);
      wg.add(emitterRoot);

      const discGeo = trackGeo(buildClippedWifiOriginDiscGeometry(
        d.emitOriginMm, d.emitWorldYM, d.rotationRad, d.maxRadiusM, d.nodeFloorYM, d.nodeCeilYM, boundarySegs
      ));
      const discMesh = addMesh(emitterRoot, discGeo, waveMat, 8);
      discMesh.name = 'fx_wifi_origin_waves';
      discMesh.layers.set(2);

      wg.updateMatrixWorld(true);
      const posAttr = discGeo.getAttribute('position'), uvAttr = discGeo.getAttribute('uv'), idxAttr = discGeo.getIndex();
      const batchVertStart = vertCursor, batchVertCount = posAttr.count, isPanelF = d.deviceKind === 'wifi_ap_panel' ? 1 : 0;
      for (let vi = 0; vi < batchVertCount; vi++) {
        const lx = posAttr.getX(vi), ly = posAttr.getY(vi), lz = posAttr.getZ(vi);
        tmpV.set(lx, ly, lz).applyMatrix4(emitterRoot.matrixWorld);
        batchPos.push(tmpV.x, tmpV.y, tmpV.z);
        batchUv.push(uvAttr ? uvAttr.getX(vi) : 0, uvAttr ? uvAttr.getY(vi) : 0);
        batchLocalXZ.push(lx, lz);
        batchNodeParams.push(d.maxRadiusM, d.phase, isPanelF, 1);
      }
      if (idxAttr) for (let ii = 0; ii < idxAttr.count; ii++) batchIdx.push(batchVertStart + idxAttr.getX(ii));
      else for (let ii = 0; ii < batchVertCount; ii++) batchIdx.push(batchVertStart + ii);
      vertCursor += batchVertCount;

      let ledMesh: THREE.Mesh, haloMesh: THREE.Mesh | null = null;
      if (d.deviceKind === 'wifi_ceiling_ap') {
        ledMesh = addMesh(hwGroup, getCeilingRing(), hardwareLedMat, 9, [0, -d.hM - 0.0006, 0]);
        ledMesh.scale.setScalar(Math.min(d.wM, d.dM));
        if (hardwareHaloMat) haloMesh = addMesh(hwHaloGroup, getHwHalo(), hardwareHaloMat, 8, [0, -d.hM - 0.008, 0]);
      } else if (d.deviceKind === 'wifi_ac_router') {
        ledMesh = addMesh(hwGroup, getRouterBar(), hardwareLedMat, 9, [0, -d.hM * 0.333, d.dM + 0.0006]);
        ledMesh.scale.x = d.wM;
        if (hardwareHaloMat) haloMesh = addMesh(hwHaloGroup, getHwHalo(), hardwareHaloMat, 8, [0, -d.hM * 0.5, d.dM * 0.5]);
      } else {
        ledMesh = addMesh(hwGroup, getPanelBar(), hardwareLedMat, 9, [0, d.hM * 0.28, d.dM * 0.99 + 0.0006]);
        ledMesh.scale.x = d.wM;
        if (hardwareHaloMat) haloMesh = addMesh(hwHaloGroup, getPanelHalo(), hardwareHaloMat, 8, [0, 0, d.dM + 0.005]);
      }
      ledMesh.layers.set(2);
      ledMeshes.push(ledMesh);
      if (haloMesh) { haloMesh.layers.set(2); haloMeshes.push(haloMesh); }

      hardwareLedGroup.add(hwGroup);
      if (hwHaloGroup.children.length > 0) hardwareHaloGroup.add(hwHaloGroup);
      wifiRigs.push({ itemId: d.itemId, group: wg, deviceKind: d.deviceKind, waveMat, hardware: hwGroup, halo: hwHaloGroup, batchVertStart, batchVertCount, lastBatchVis: 1 });
    }

    const mergedLedGeo = mergeWorldMeshes(ledMeshes);
    if (mergedLedGeo && batchedLedMat) addMesh(batchedRenderGroup, trackGeo(mergedLedGeo), batchedLedMat, 9).name = 'fx_wifi_hardware_leds_batched';
    const mergedHaloGeo = mergeWorldMeshes(haloMeshes);
    if (mergedHaloGeo && batchedHaloMat) addMesh(batchedRenderGroup, trackGeo(mergedHaloGeo), batchedHaloMat, 8).name = 'fx_wifi_hardware_halos_batched';
    if (vertCursor > 0) {
      const mergedWaveGeo = trackGeo(new THREE.BufferGeometry());
      mergedWaveGeo.setAttribute('position', new THREE.Float32BufferAttribute(batchPos, 3));
      mergedWaveGeo.setAttribute('uv', new THREE.Float32BufferAttribute(batchUv, 2));
      mergedWaveGeo.setAttribute('aLocalXZ', new THREE.Float32BufferAttribute(batchLocalXZ, 2));
      batchedWaveNodeAttr = new THREE.BufferAttribute(new Float32Array(batchNodeParams), 4);
      mergedWaveGeo.setAttribute('aNodeParams', batchedWaveNodeAttr);
      mergedWaveGeo.setIndex(batchIdx);
      batchedWaveMat = trackMat(createWifiWaveMaterial(true));
      const m = addMesh(batchedRenderGroup, mergedWaveGeo, batchedWaveMat, 8);
      m.name = 'fx_wifi_origin_waves_batched';
      m.frustumCulled = false;
    }

    for (const g of [coverageGroup, hardwareLedGroup, hardwareHaloGroup, batchedRenderGroup]) freezeStaticSubtree(g);
  };

  const disposeWifiCoverage = () => {
    if (!wifiCoverageBuilt) return;
    wifiCoverageBuilt = false;
    for (const wr of wifiRigs) { wr.group.clear(); wr.hardware.clear(); wr.halo.clear(); wr.waveMat = null; }
    wifiRigs.length = 0;
    for (const g of [coverageGroup, hardwareLedGroup, hardwareHaloGroup, batchedRenderGroup]) g.clear();
    for (const g of wifiCoverageGeos) g.dispose();
    wifiCoverageGeos.length = 0;
    for (const m of wifiCoverageMats) m.dispose();
    wifiCoverageMats.length = 0;
    sharedWifiLedMats = sharedWifiHaloMats = batchedLedMat = batchedHaloMat = batchedWaveMat = batchedWaveNodeAttr = null;
  };

  const offline = new Set<string>();
  const syncWaveUniforms = (u: Record<string, THREE.IUniform>, t: number, pHex: number, fHex: number, cHex: number, waveOp: number, fieldOp: number, coreOp: number) => {
    u.uTime.value = t;
    u.uColor.value.setHex(pHex); u.uFieldColor.value.setHex(fHex); u.uCoreColor.value.setHex(cHex);
    u.uWaveOpacity.value = waveOp; u.uFieldOpacity.value = fieldOp; u.uCoreOpacity.value = coreOp;
  };

  const update = (elapsedSec: number, theme: StudioTheme, wifiCoverageVisible: boolean, appliances: readonly SmartApplianceState[]) => {
    const isLightBg = theme === 'sunny' || theme === 'mist';
    const showWifiField = wifiCoverageVisible && wifiNodeDescs.length > 0;
    if (showWifiField && !wifiCoverageBuilt) ensureWifiCoverageBuilt();
    else if (!showWifiField && wifiCoverageBuilt) disposeWifiCoverage();

    coverageGroup.visible = wifiCoverageVisible;
    hardwareLedGroup.visible = hardwareHaloGroup.visible = batchedRenderGroup.visible = showWifiField;
    if (!showWifiField || !sharedWifiLedMats || !sharedWifiHaloMats || !batchedLedMat) return;

    offline.clear();
    for (const a of appliances) if (a.kind === 'network_node' && !a.on) offline.add(a.itemId);
    const primaryHex = isLightBg ? 0x4f7884 : 0x9fc9d4, fieldHex = isLightBg ? 0x85a7ad : 0x7ea6b2, coreHex = isLightBg ? 0x2f6573 : 0xdaf4fa;
    // Issue #778: 开启 Wi-Fi 覆盖时保持极克制的贴地低透明建筑光波，不抢夺室内灯光与墙体层次
    const peakWaveOp = isLightBg ? 0.3 : 0.34, baseFieldOp = isLightBg ? 0.038 : 0.044, coreOp = isLightBg ? 0.44 : 0.52;
    const haloBase = isLightBg ? 0.08 : 0.11;

    for (let pIdx = 0; pIdx < 2; pIdx++) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * WIFI_LED_BREATH_RAD_PER_SEC + pIdx * Math.PI);
      sharedWifiLedMats[pIdx].color.setHex(primaryHex);
      sharedWifiLedMats[pIdx].opacity = 0.84 + 0.08 * pulse;
      const hm = sharedWifiHaloMats[pIdx];
      if (hm) { hm.color.setHex(fieldHex); hm.opacity = haloBase + 0.04 * pulse; }
    }
    const pulse0 = 0.5 + 0.5 * Math.sin(elapsedSec * WIFI_LED_BREATH_RAD_PER_SEC);
    batchedLedMat.color.setHex(primaryHex); batchedLedMat.opacity = 0.84 + 0.08 * pulse0;
    if (batchedHaloMat) { batchedHaloMat.color.setHex(fieldHex); batchedHaloMat.opacity = haloBase + 0.04 * pulse0; }
    if (batchedWaveMat) syncWaveUniforms(batchedWaveMat.uniforms, elapsedSec, primaryHex, fieldHex, coreHex, peakWaveOp, baseFieldOp, coreOp);

    let nodeVisDirty = false;
    for (let wIdx = 0; wIdx < wifiRigs.length; wIdx++) {
      const wr = wifiRigs[wIdx], vis = !offline.has(wr.itemId), visNum = vis ? 1 : 0;
      wr.group.visible = wr.hardware.visible = wr.halo.visible = vis;
      if (batchedWaveNodeAttr && wr.lastBatchVis !== visNum) {
        wr.lastBatchVis = visNum;
        const arr = batchedWaveNodeAttr.array as Float32Array;
        const end = (wr.batchVertStart + wr.batchVertCount) * 4;
        for (let off = wr.batchVertStart * 4 + 3; off < end; off += 4) arr[off] = visNum;
        nodeVisDirty = true;
      }
      if (vis && wr.waveMat) {
        const fieldBreath = 0.9 + 0.1 * Math.sin(elapsedSec * WIFI_FIELD_BREATH_RAD_PER_SEC + wIdx * 0.9);
        syncWaveUniforms(wr.waveMat.uniforms, elapsedSec, primaryHex, fieldHex, coreHex, peakWaveOp, baseFieldOp * fieldBreath, coreOp);
      }
    }
    if (nodeVisDirty && batchedWaveNodeAttr) batchedWaveNodeAttr.needsUpdate = true;
  };

  const dispose = () => {
    disposeWifiCoverage();
    wifiNodeDescs.length = 0;
    for (const g of [hardwareLedGroup, hardwareHaloGroup, coverageGroup, batchedRenderGroup]) g.clear();
  };

  return { hardwareLedGroup, hardwareHaloGroup, coverageGroup, batchedRenderGroup, update, dispose };
}

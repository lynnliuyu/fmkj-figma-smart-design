import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import type { CompiledFloorPlan, RoomSpec, RoomType, StudioTheme, Vec2Mm } from '../core/types';
import { freezeStaticSubtree } from '../smart/smartFxShared';
import type { SmartHomeState } from '../smart/smartHomeTypes';

const NO_RAYCAST = () => {};
const isWallCutHidden = (wallId: string | undefined, bottomMm: number, cutWallIds: Set<string>, cutHeightMm: number) =>
  Boolean(wallId && cutWallIds.has(wallId)) && bottomMm >= cutHeightMm - 40;

function getPolygonBounds(polygon: readonly Vec2Mm[]) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [px, py] of polygon) {
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  return { minX, maxX, minY, maxY };
}

function makeRoomShape(polygon: readonly Vec2Mm[]): THREE.Shape {
  const shape = new THREE.Shape();
  polygon.forEach(([px, py], i) => (i === 0 ? shape.moveTo(mm(px), -mm(py)) : shape.lineTo(mm(px), -mm(py))));
  return shape.closePath();
}

function layoutCoil(polygon: Vec2Mm[]) {
  const { minX, maxX, minY, maxY } = getPolygonBounds(polygon);
  const swap = maxY - minY > (maxX - minX) * 1.12;
  const points: Vec2Mm[] = swap ? polygon.map(([x, y]) => [y, x]) : polygon;
  const inset = 270, pitch = 280, span = (swap ? maxX - minX : maxY - minY) - 2 * inset;
  const count = Math.floor(span / pitch) + 1;
  if (count < 2) return null;
  const first = (swap ? minX : minY) + inset + (span % pitch) / 2;
  const rows: Array<{ left: number; right: number; bends: number } | null> = [];
  for (let row = 0; row < count; row++) {
    const y = first + row * pitch, xs: number[] = [];
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i], [xj, yj] = points[j];
      if ((yi > y) !== (yj > y)) xs.push(xj + ((y - yj) * (xi - xj)) / (yi - yj));
    }
    xs.sort((a, b) => a - b);
    let best: { left: number; right: number; bends: number } | null = null;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const left = xs[i] + inset, right = xs[i + 1] - inset;
      if (right - left >= 380 && (!best || right - left > best.right - best.left)) best = { left, right, bends: 0 };
    }
    rows.push(best);
  }
  const radius = pitch / 2;
  for (let i = 1; i < count; i++) {
    const prev = rows[i - 1], row = rows[i];
    if (!prev || !row) continue;
    const left = Math.max(prev.left, row.left), right = Math.min(prev.right, row.right);
    if (right - left < radius) continue;
    if (i % 2) prev.right = row.right = right - radius;
    else prev.left = row.left = left + radius;
    prev.bends |= 2;
    row.bends |= 1;
  }
  const data = new Float32Array(count * 4);
  let length = 0;
  rows.forEach((row, i) => {
    if (!row) return;
    const start = mm(i % 2 ? row.right : row.left), end = mm(i % 2 ? row.left : row.right);
    data.set([start, end, length, row.bends], i * 4);
    length += Math.abs(end - start) + (row.bends & 2 ? Math.PI * mm(radius) : 0);
  });
  if (!length) return null;
  const runs = new THREE.DataTexture(data, count, 1, THREE.RGBAFormat, THREE.FloatType);
  runs.needsUpdate = true;
  return {
    runs, swap, length, first: mm(first), pitch: mm(pitch),
    bounds: new THREE.Vector4(mm(minX), mm(minY), mm(maxX - minX), mm(maxY - minY)),
  };
}

const THERMAL_VERT = `varying vec2 vFloor;void main(){vFloor=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;
const THERMAL_FRAG = `varying vec2 vFloor;
uniform highp sampler2D uRuns;uniform bool uSwap;uniform vec4 uBounds;uniform vec3 uSupply,uMiddle,uReturn;
uniform float uFirst,uPitch,uLength,uTime,uPhase,uHeat,uXray,uNight,uTemperature;
void main(){
vec2 p=uSwap?vFloor.yx:vFloor;
int i=clamp(int(floor((p.y-uFirst)/uPitch+0.5)),0,textureSize(uRuns,0).x-1);
vec4 row=texelFetch(uRuns,ivec2(i,0),0);
float len=abs(row.y-row.x),along=(p.x-row.x)*sign(row.y-row.x),dy=p.y-(uFirst+float(i)*uPitch);
float travel=row.z+clamp(along,0.0,len),d=length(vec2(along-clamp(along,0.0,len),dy));
bool entry=along<0.0&&mod(row.w,2.0)>0.5,exitBend=along>len&&row.w>=2.0;
if(entry||exitBend){float radius=0.5*uPitch;vec2 q=entry?vec2(-along,radius+dy):vec2(along-len,radius-dy);d=abs(length(q)-radius);travel+=(entry?-radius:radius)*atan(q.x,q.y);}
if(len==0.0)d=1.0;
float t=clamp(travel/uLength,0.0,1.0),pulse=pow(0.5+0.5*cos(uPhase+1.45*travel-1.12*uTime),7.0);
vec3 water=mix(mix(uSupply,uMiddle,min(t*2.0,1.0)),uReturn,max(t*2.0-1.0,0.0));
water.gb*=1.10-0.20*uTemperature;
float aa=clamp(0.58*fwidth(d),0.001,0.045),width=0.017+0.003*pulse;
float core=1.0-smoothstep(width-aa,width+aa,d),inner=exp(-9000.0*d*d),halo=exp(-475.0*d*d),flux=exp(-56.0*d*d);
float r=length((vFloor-uBounds.xy)/uBounds.zw-0.5),breath=1.0+0.035*sin(0.72*uTime+uPhase-5.0*r);
float field=(0.23+0.77*flux)*(1.0-smoothstep(0.36,0.70,d)),gain=uHeat*(0.76+0.24*uTemperature);
float wash=gain*(0.21+0.14*uNight)*field*breath,glow=gain*(0.40+0.13*uNight+0.16*pulse)*halo,pipe=uHeat*core*(0.83+0.16*pulse);
vec3 amber=mix(uSupply,water,0.42),hot=mix(water,vec3(1.0,0.86,0.48),inner*(0.14+0.55*pulse))*(0.80+0.20*uNight);
float under=wash*(1.0-glow)+glow,alpha=under*(1.0-pipe)+pipe;
vec3 light=(amber*wash*(1.0-glow)+water*glow)*(1.0-pipe)+hot*pipe;
float cold=uXray*(1.0-uHeat)*(1.0-smoothstep(0.014-aa,0.014+aa,d))*0.42;
light+=vec3(0.30,0.40,0.45)*cold*(1.0-alpha);alpha+=cold*(1.0-alpha);
gl_FragColor=vec4(light/max(alpha,0.00001),alpha);
#include <colorspace_fragment>
}`;

function makeThermalMaterial(coil: NonNullable<ReturnType<typeof layoutCoil>>, phase: number) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: {
      uRuns: { value: coil.runs }, uSwap: { value: coil.swap }, uFirst: { value: coil.first }, uPitch: { value: coil.pitch },
      uLength: { value: coil.length }, uBounds: { value: coil.bounds },
      uSupply: { value: new THREE.Color(0xff5c28) }, uMiddle: { value: new THREE.Color(0xff9d42) }, uReturn: { value: new THREE.Color(0xffe09a) },
      uTime: { value: 0 }, uPhase: { value: phase }, uHeat: { value: 0 }, uXray: { value: 0 }, uNight: { value: 0 }, uTemperature: { value: 0.5 },
    },
    vertexShader: THERMAL_VERT, fragmentShader: THERMAL_FRAG,
  });
  mat.userData.fxShaderKind = 'floor_heating';
  return mat;
}

interface Fade { from: number; to: number; start: number }
function fade(level: Fade, enabled: boolean, time: number) {
  const current = THREE.MathUtils.lerp(level.from, level.to, smoothstep(level.start, level.start + 0.45, time));
  if (level.to !== Number(enabled)) { level.from = current; level.to = Number(enabled); level.start = time; }
  return current;
}

interface FloorHeatingZoneRig {
  zoneId: string; roomId: string; group: THREE.Group; coilGroup: THREE.Group; coilHitMesh: THREE.Mesh;
  material: THREE.ShaderMaterial; heat: Fade; xray: Fade;
  thermostatGroup: THREE.Group | null; thermostatWallId?: string; thermostatElevMm: number; currentColor: THREE.Color;
}

export interface WallMountPlacement { wallId: string; xMm: number; yMm: number; rotationY: number }
export interface FloorHeatingFxSubsystem {
  root: THREE.Group;
  update: (state: SmartHomeState, elapsedSec: number, theme: StudioTheme, cutWallIds: Set<string>, cutHeightMm: number, lerpSmooth: number) => void;
  getInteractivePickables: () => THREE.Object3D[];
  getDeviceObject: (entityId: string) => THREE.Object3D | null;
  dispose: () => void;
}

export function createFloorHeatingFxSubsystem(opts: {
  compiled: CompiledFloorPlan;
  roomMap: ReadonlyMap<string, RoomSpec>;
  floorPipeCoreTex?: THREE.Texture | null;
  verticalWispTex?: THREE.Texture | null;
  invisibleHitMat: THREE.Material;
  manifoldBodyMat: THREE.Material;
  findBestWallMount: (roomId: string, centroidMm: Vec2Mm) => WallMountPlacement | null;
}): FloorHeatingFxSubsystem {
  const { compiled, roomMap, invisibleHitMat, manifoldBodyMat, findBestWallMount } = opts;
  const root = new THREE.Group();
  root.name = 'fx_floor_heating';

  const ownedGeos: THREE.BufferGeometry[] = [], ownedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (ownedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (ownedMats.push(m), m);
  const fxMesh = (
    parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, renderOrder: number,
    pos?: [number, number, number], cfg?: { untrackGeo?: boolean; visible?: boolean }
  ) => {
    const mesh = new THREE.Mesh(cfg?.untrackGeo ? geo : trackGeo(geo), mat);
    if (pos) mesh.position.set(...pos);
    if (cfg?.visible === false) mesh.visible = false;
    mesh.renderOrder = renderOrder;
    parent.add(mesh);
    return mesh;
  };

  const rigsByZoneId = new Map<string, FloorHeatingZoneRig>();
  const heatedRoomTypes = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom', 'bedroom', 'study']);
  const thermostatBodyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.18, metalness: 0.34 }));
  const thermostatFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc2b6a3, roughness: 0.34, metalness: 0.68 }));
  const thermostatStaticMats = new Set<THREE.Material>([thermostatFrameMat, thermostatBodyMat, manifoldBodyMat]);
  const thermostatFrameGeo = trackGeo(new THREE.BoxGeometry(0.094, 0.094, 0.011));
  const thermostatFaceGeo = trackGeo(new THREE.BoxGeometry(0.084, 0.084, 0.008));
  const thermostatRingGeo = trackGeo(new THREE.RingGeometry(0.019, 0.025, 16));
  const thermostatHitGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.14));
  const addWhiteMat = () => trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
  const thermostatRingInstMat = addWhiteMat();
  const ringPlacements: Array<{ zoneId: string; pos: [number, number, number]; rotY: number }> = [];

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    if (!roomSpec || !heatedRoomTypes.has(roomSpec.type)) continue;
    const zoneId = `fh_${rm.id}`, floorElevMm = roomSpec.floorElevationMm ?? 0, coil = layoutCoil(roomSpec.polygon);
    if (!coil) continue;

    const zoneGroup = new THREE.Group();
    zoneGroup.name = `fx_${zoneId}`;
    zoneGroup.userData = { selectableType: 'smart_device', deviceKind: 'floor_heating', entityId: zoneId };

    const coilGroup = new THREE.Group();
    coilGroup.name = `coil_${zoneId}`;
    coilGroup.visible = false;
    const floorBaseM = mm(floorElevMm);
    const material = trackMat(makeThermalMaterial(coil, rigsByZoneId.size * Math.PI * (3 - Math.sqrt(5))));
    const floor = trackGeo(new THREE.ShapeGeometry(makeRoomShape(roomSpec.polygon))).rotateX(-Math.PI / 2);
    const surface = fxMesh(coilGroup, floor, material, 1, [0, floorBaseM + 0.003, 0], { untrackGeo: true });
    surface.name = `thermal_floor_${zoneId}`;
    surface.raycast = NO_RAYCAST;
    const coilHitMesh = fxMesh(coilGroup, floor, invisibleHitMat, 0, [0, floorBaseM + 0.008, 0], { visible: false, untrackGeo: true });
    coilHitMesh.layers.set(2);
    coilHitMesh.raycast = function (raycaster, hits) { if (this.visible) THREE.Mesh.prototype.raycast.call(this, raycaster, hits); };
    zoneGroup.add(coilGroup);

    const wallMount = findBestWallMount(rm.id, rm.centroidMm);
    let thermostatGroup: THREE.Group | null = null;
    const thermostatElevMm = floorElevMm + 1380;
    if (wallMount) {
      const tg = new THREE.Group(), tx = mm(wallMount.xMm), ty = mm(thermostatElevMm), tz = mm(wallMount.yMm);
      tg.name = `thermostat_${zoneId}`;
      tg.position.set(tx, ty, tz);
      tg.rotation.y = wallMount.rotationY;
      fxMesh(tg, thermostatFrameGeo, thermostatFrameMat, 0, [0, 0, 0.006], { untrackGeo: true });
      fxMesh(tg, thermostatFaceGeo, thermostatBodyMat, 0, [0, 0, 0.011], { untrackGeo: true });
      fxMesh(tg, thermostatHitGeo, invisibleHitMat, 0, [0, 0, 0.03], { untrackGeo: true }).layers.set(2);
      zoneGroup.add(tg);
      thermostatGroup = tg;
      ringPlacements.push({
        zoneId, rotY: wallMount.rotationY,
        pos: [tx + Math.sin(wallMount.rotationY) * 0.0165, ty + 0.004, tz + Math.cos(wallMount.rotationY) * 0.0165],
      });
    }
    root.add(zoneGroup);
    rigsByZoneId.set(zoneId, {
      zoneId, roomId: rm.id, group: zoneGroup, coilGroup, coilHitMesh, material,
      heat: { from: 0, to: 0, start: 0 }, xray: { from: 0, to: 0, start: 0 },
      thermostatGroup, thermostatWallId: wallMount?.wallId, thermostatElevMm, currentColor: new THREE.Color(0xff7d38),
    });
  }

  let thermostatRingsInstanced: THREE.InstancedMesh | null = null;
  const ringInstMatrix = new THREE.Matrix4(), ringInstQuat = new THREE.Quaternion();
  const ringInstPos = new THREE.Vector3(), ringInstScale = new THREE.Vector3(1, 1, 1);
  const ringZeroMat = new THREE.Matrix4().makeScale(0, 0, 0), ringInstColor = new THREE.Color();
  if (ringPlacements.length > 0) {
    thermostatRingsInstanced = new THREE.InstancedMesh(thermostatRingGeo, thermostatRingInstMat, ringPlacements.length);
    thermostatRingsInstanced.name = 'fx_fh_thermostat_rings';
    thermostatRingsInstanced.renderOrder = 4;
    thermostatRingsInstanced.frustumCulled = false;
    thermostatRingsInstanced.raycast = NO_RAYCAST;
    root.add(thermostatRingsInstanced);
  }

  let manifoldGroup: THREE.Group | null = null, manifoldWallId: string | undefined;
  let manifoldBarsInstanced: THREE.InstancedMesh | null = null;
  const kitchenRoom = compiled.roomMetrics.find((r) => r.type === 'kitchen') ?? compiled.roomMetrics.find((r) => r.type === 'entry');
  const mMount = kitchenRoom ? findBestWallMount(kitchenRoom.id, kitchenRoom.centroidMm) : null;
  if (mMount) {
    const mg = new THREE.Group();
    mg.name = 'fx_floor_heating_manifold';
    mg.position.set(mm(mMount.xMm), 0.62, mm(mMount.yMm));
    mg.rotation.y = mMount.rotationY;
    fxMesh(mg, new THREE.BoxGeometry(0.36, 0.24, 0.036), manifoldBodyMat, 0, [0, 0, 0.018]);
    manifoldBarsInstanced = new THREE.InstancedMesh(trackGeo(new THREE.BoxGeometry(0.28, 0.012, 0.008)), addWhiteMat(), 2);
    manifoldBarsInstanced.raycast = NO_RAYCAST;
    ringInstQuat.identity();
    [0.042, -0.042].forEach((y, i) => {
      manifoldBarsInstanced!.setMatrixAt(i, ringInstMatrix.compose(ringInstPos.set(0, y, 0.038), ringInstQuat, ringInstScale));
    });
    manifoldBarsInstanced.instanceMatrix.needsUpdate = true;
    mg.add(manifoldBarsInstanced);
    root.add(mg);
    manifoldGroup = mg;
    manifoldWallId = mMount.wallId;
  }
  freezeStaticSubtree(root);

  let batchSig = -1, batchActive = false;
  let batchGroup: THREE.Group | null = null, batchSources: THREE.Mesh[] = [], batchGeos: THREE.BufferGeometry[] = [];
  const clearBatch = () => {
    if (batchActive) { for (const m of batchSources) m.layers.set(0); batchActive = false; }
    if (batchGroup) { root.remove(batchGroup); batchGroup = null; }
    for (const g of batchGeos) g.dispose();
    batchGeos = []; batchSources = []; batchSig = -1;
  };

  const fhStateById = new Map<string, SmartHomeState['floorHeating'][number]>();
  const tmpColorA = new THREE.Color(), tmpColorB = new THREE.Color();
  let lastRingVisMask = '';

  const update = (state: SmartHomeState, elapsedSec: number, theme: StudioTheme, cutWallIds: Set<string>, cutHeightMm: number, lerpSmooth: number) => {
    const isNight = theme === 'night';
    const night = isNight ? 1 : theme === 'sunset' ? 0.65 : theme === 'mist' ? 0.25 : 0;
    fhStateById.clear();
    let anyFloorHeatingOn = false;
    for (const fh of state.floorHeating) { fhStateById.set(fh.id, fh); if (fh.on) anyFloorHeatingOn = true; }
    const pipeXrayAll = Boolean(state.floorHeatingPipeVisible);

    for (const rig of rigsByZoneId.values()) {
      const zone = fhStateById.get(rig.zoneId);
      const heat = fade(rig.heat, Boolean(zone?.on), elapsedSec), xray = fade(rig.xray, pipeXrayAll, elapsedSec);
      rig.coilGroup.visible = rig.coilHitMesh.visible = heat > 0 || xray > 0;
      const u = rig.material.uniforms;
      u.uHeat.value = heat; u.uXray.value = xray; u.uNight.value = night; u.uTime.value = elapsedSec;
      if (zone?.on) {
        const target = 0.6 * clamp(((state.rooms[rig.roomId]?.tempC ?? zone.targetTemp) - 16) / 14, 0, 1) + 0.4 * clamp((zone.waterTempC - 34) / 14, 0, 1);
        u.uTemperature.value = THREE.MathUtils.lerp(u.uTemperature.value, target, lerpSmooth);
        rig.currentColor.lerp(tmpColorA.setHex(0xff9d42).lerp(tmpColorB.setHex(0xff5c28), target), lerpSmooth);
      }
      if (rig.thermostatGroup) rig.thermostatGroup.visible = !isWallCutHidden(rig.thermostatWallId, rig.thermostatElevMm - 50, cutWallIds, cutHeightMm);
    }

    if (thermostatRingsInstanced) {
      let anyRingVisible = false, visMask = '';
      for (let i = 0; i < ringPlacements.length; i++) {
        const rig = rigsByZoneId.get(ringPlacements[i].zoneId), visible = Boolean(rig?.thermostatGroup?.visible);
        visMask += visible ? '1' : '0';
        if (!visible || !rig) continue;
        anyRingVisible = true;
        const zone = fhStateById.get(rig.zoneId);
        thermostatRingsInstanced.setColorAt(i, zone?.on
          ? ringInstColor.copy(rig.currentColor).multiplyScalar(0.92 * (0.85 + 0.15 * Math.sin(elapsedSec * 3.0)))
          : ringInstColor.setHex(0x64748b).multiplyScalar(isNight ? 0.42 : 0.28));
      }
      if (visMask !== lastRingVisMask) {
        lastRingVisMask = visMask;
        for (let i = 0; i < ringPlacements.length; i++) {
          const rp = ringPlacements[i], rig = rigsByZoneId.get(rp.zoneId);
          thermostatRingsInstanced.setMatrixAt(i, !rig?.thermostatGroup?.visible ? ringZeroMat
            : ringInstMatrix.compose(ringInstPos.set(...rp.pos), ringInstQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rp.rotY), ringInstScale));
        }
        thermostatRingsInstanced.instanceMatrix.needsUpdate = true;
      }
      thermostatRingsInstanced.visible = anyRingVisible;
      if (anyRingVisible && thermostatRingsInstanced.instanceColor) thermostatRingsInstanced.instanceColor.needsUpdate = true;
    }

    const wantBatch = cutWallIds.size === 0 && rigsByZoneId.size >= 2, nextSig = rigsByZoneId.size;
    if (!wantBatch) {
      if (batchActive) { for (const m of batchSources) m.layers.set(0); if (batchGroup) batchGroup.visible = false; batchActive = false; }
    } else if (batchSig === nextSig) {
      if (batchGroup && !batchActive) { for (const m of batchSources) m.layers.set(2); batchGroup.visible = true; batchActive = true; }
    } else {
      clearBatch();
      batchSig = nextSig;
      const candidates: THREE.Mesh[] = [];
      const collect = (g: THREE.Object3D | null) => g?.visible && g.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.visible && !Array.isArray(o.material) && thermostatStaticMats.has(o.material)) candidates.push(o);
      });
      for (const r of rigsByZoneId.values()) collect(r.thermostatGroup);
      collect(manifoldGroup);
      if (candidates.length >= 2) {
        const built = buildNonDestructiveMergedBatch(candidates, root);
        if (built.batchedSources.length >= 2) {
          batchGroup = built.group; batchSources = built.batchedSources; batchGeos = built.createdGeometries;
          for (const m of batchSources) m.layers.set(2);
          root.add(batchGroup); freezeStaticSubtree(batchGroup); batchActive = true;
        } else {
          for (const g of built.createdGeometries) g.dispose();
        }
      }
    }

    if (manifoldGroup && manifoldBarsInstanced) {
      const hideManifold = Boolean(manifoldWallId && cutWallIds.has(manifoldWallId));
      manifoldGroup.visible = !hideManifold;
      if (!hideManifold) {
        const flowPulse = 0.84 + 0.16 * Math.sin(elapsedSec * 2.6);
        manifoldBarsInstanced.setColorAt(0, ringInstColor.setHex(0xff6b2b).multiplyScalar(anyFloorHeatingOn ? 0.9 * flowPulse : 0.18));
        manifoldBarsInstanced.setColorAt(1, ringInstColor.setHex(0xf59e0b).multiplyScalar(anyFloorHeatingOn ? 0.72 * flowPulse : 0.14));
        if (manifoldBarsInstanced.instanceColor) manifoldBarsInstanced.instanceColor.needsUpdate = true;
      }
    }
  };

  const getInteractivePickables = () => [...rigsByZoneId.values()].filter((r) => r.coilGroup.visible || r.thermostatGroup?.visible).map((r) => r.group);
  const getDeviceObject = (entityId: string) => {
    const rig = rigsByZoneId.get(entityId);
    return !rig ? null : rig.coilGroup.visible ? rig.coilGroup : rig.thermostatGroup ?? rig.group;
  };
  const dispose = () => {
    clearBatch();
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const rig of rigsByZoneId.values()) rig.material.uniforms.uRuns.value.dispose();
    fhStateById.clear(); ownedGeos.length = 0; ownedMats.length = 0; rigsByZoneId.clear(); root.clear();
  };

  return { root, update, getInteractivePickables, getDeviceObject, dispose };
}

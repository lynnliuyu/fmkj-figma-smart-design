import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import type { CompiledFloorPlan, RoomSpec, RoomType, StudioTheme, Vec2Mm } from '../core/types';
import type { SmartHomeState } from '../smart/smartHomeTypes';

const NO_RAYCAST = () => {};

const isWallCutHidden = (
  hostWallId: string | undefined,
  bottomMm: number,
  cutWallIds: Set<string>,
  cutHeightMm: number
): boolean => Boolean(hostWallId && cutWallIds.has(hostWallId)) && bottomMm >= cutHeightMm - 40;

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
  polygon.forEach(([px, py], i) => {
    const lx = mm(px);
    const ly = -mm(py);
    if (i === 0) shape.moveTo(lx, ly);
    else shape.lineTo(lx, ly);
  });
  shape.closePath();
  return shape;
}

/**
 * One texel per straight run: entry, exit, travelled metres at entry, bend flags.
 * Adjacent runs share a tangent on the narrower side of a step. The fragment
 * shader evaluates the two quarter turns analytically, including their length.
 */
function layoutCoil(polygon: Vec2Mm[]) {
  const { minX, maxX, minY, maxY } = getPolygonBounds(polygon);
  const swap = maxY - minY > (maxX - minX) * 1.12;
  const points: Vec2Mm[] = swap ? polygon.map(([x, y]) => [y, x]) : polygon;
  const inset = 270;
  const pitch = 280;
  const span = (swap ? maxX - minX : maxY - minY) - 2 * inset;
  const count = Math.floor(span / pitch) + 1;
  if (count < 2) return null;
  const first = (swap ? minX : minY) + inset + (span % pitch) / 2;
  const rows: Array<{ left: number; right: number; bends: number } | null> = [];
  for (let row = 0; row < count; row++) {
    const y = first + row * pitch;
    const xs: number[] = [];
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i], [xj, yj] = points[j];
      if ((yi > y) !== (yj > y)) xs.push(xj + ((y - yj) * (xi - xj)) / (yi - yj));
    }
    xs.sort((a, b) => a - b);
    let best = null;
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const left = xs[i] + inset, right = xs[i + 1] - inset;
      if (right - left >= 380 && (!best || right - left > best.right - best.left)) {
        best = { left, right, bends: 0 };
      }
    }
    rows.push(best);
  }

  const radius = pitch / 2;
  for (let i = 1; i < count; i++) {
    const prev = rows[i - 1], row = rows[i];
    if (!prev || !row) continue;
    const left = Math.max(prev.left, row.left), right = Math.min(prev.right, row.right);
    if (right - left < radius) continue; // disconnected spans end in round caps
    if (i % 2) prev.right = row.right = right - radius;
    else prev.left = row.left = left + radius;
    prev.bends |= 2;
    row.bends |= 1;
  }

  const data = new Float32Array(count * 4);
  let length = 0;
  rows.forEach((row, i) => {
    if (!row) return;
    const start = mm(i % 2 ? row.right : row.left);
    const end = mm(i % 2 ? row.left : row.right);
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

function makeThermalMaterial(coil: NonNullable<ReturnType<typeof layoutCoil>>, phase: number) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: {
      uRuns: { value: coil.runs }, uSwap: { value: coil.swap },
      uFirst: { value: coil.first }, uPitch: { value: coil.pitch },
      uLength: { value: coil.length }, uBounds: { value: coil.bounds },
      uSupply: { value: new THREE.Color(0xff5c28) },
      uMiddle: { value: new THREE.Color(0xff9d42) },
      uReturn: { value: new THREE.Color(0xffe09a) },
      uTime: { value: 0 }, uPhase: { value: phase },
      uHeat: { value: 0 }, uXray: { value: 0 },
      uNight: { value: 0 }, uTemperature: { value: 0.5 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vFloor;
      void main() {
        vFloor = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vFloor;
      uniform highp sampler2D uRuns;
      uniform bool uSwap;
      uniform vec4 uBounds;
      uniform vec3 uSupply, uMiddle, uReturn;
      uniform float uFirst, uPitch, uLength, uTime, uPhase;
      uniform float uHeat, uXray, uNight, uTemperature;

      void main() {
        vec2 p = uSwap ? vFloor.yx : vFloor;
        int last = textureSize(uRuns, 0).x - 1;
        int i = clamp(int(floor((p.y - uFirst) / uPitch + 0.5)), 0, last);
        vec4 row = texelFetch(uRuns, ivec2(i, 0), 0);
        float len = abs(row.y - row.x);
        float along = (p.x - row.x) * sign(row.y - row.x);
        float dy = p.y - (uFirst + float(i) * uPitch);
        float travel = row.z + clamp(along, 0.0, len);
        float d = length(vec2(along - clamp(along, 0.0, len), dy));
        bool entry = along < 0.0 && mod(row.w, 2.0) > 0.5;
        bool exitBend = along > len && row.w >= 2.0;
        if (entry || exitBend) {
          float radius = 0.5 * uPitch;
          vec2 q = entry ? vec2(-along, radius + dy) : vec2(along - len, radius - dy);
          d = abs(length(q) - radius);
          travel += (entry ? -radius : radius) * atan(q.x, q.y);
        }
        if (len == 0.0) d = 1.0;

        // Arc length drives both the water gradient and a constant-speed pulse.
        float t = clamp(travel / uLength, 0.0, 1.0);
        float phase = uPhase + 1.45 * travel - 1.12 * uTime;
        float pulse = pow(0.5 + 0.5 * cos(phase), 7.0);
        vec3 water = mix(uSupply, uMiddle, min(t * 2.0, 1.0));
        water = mix(water, uReturn, max(t * 2.0 - 1.0, 0.0));
        water.gb *= 1.10 - 0.20 * uTemperature;

        // Filter the sub-pixel filament at distant / grazing angles.
        float aa = clamp(0.58 * fwidth(d), 0.001, 0.045);
        float width = 0.017 + 0.003 * pulse;
        float core = 1.0 - smoothstep(width - aa, width + aa, d);
        float inner = exp(-9000.0 * d * d);
        float halo = exp(-475.0 * d * d);
        float flux = exp(-56.0 * d * d);

        // Only the triangulated floor receives light. A broad, breathing field
        // under the loop and a narrow copper penumbra keep the grain visible.
        vec2 uv = (vFloor - uBounds.xy) / uBounds.zw;
        float r = length(uv - 0.5);
        float breath = 1.0 + 0.035 * sin(0.72 * uTime + uPhase - 5.0 * r);
        float field = (0.23 + 0.77 * flux) * (1.0 - smoothstep(0.36, 0.70, d));
        float gain = uHeat * (0.76 + 0.24 * uTemperature);
        float wash = gain * (0.21 + 0.14 * uNight) * field * breath;
        float glow = gain * (0.40 + 0.13 * uNight + 0.16 * pulse) * halo;
        float pipe = uHeat * core * (0.83 + 0.16 * pulse);
        vec3 amber = mix(uSupply, water, 0.42);
        vec3 hot = mix(water, vec3(1.0, 0.86, 0.48), inner * (0.14 + 0.55 * pulse));
        hot *= 0.80 + 0.20 * uNight;
        float under = wash * (1.0 - glow) + glow;
        vec3 light = amber * wash * (1.0 - glow) + water * glow;
        light = light * (1.0 - pipe) + hot * pipe;
        float alpha = under * (1.0 - pipe) + pipe;

        // Inspection with the boiler off shows only a cool, static diagram.
        float cold = uXray * (1.0 - uHeat) * (1.0 - smoothstep(0.014 - aa, 0.014 + aa, d)) * 0.42;
        light += vec3(0.30, 0.40, 0.45) * cold * (1.0 - alpha);
        alpha += cold * (1.0 - alpha);
        gl_FragColor = vec4(light / max(alpha, 0.00001), alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  material.userData.fxShaderKind = 'floor_heating';
  return material;
}

interface Fade {
  from: number;
  to: number;
  start: number;
}

function fade(level: Fade, enabled: boolean, time: number) {
  const progress = smoothstep(level.start, level.start + 0.45, time);
  const current = THREE.MathUtils.lerp(level.from, level.to, progress);
  if (level.to !== Number(enabled)) {
    level.from = current;
    level.to = Number(enabled);
    level.start = time;
  }
  return current;
}

interface FloorHeatingZoneRig {
  zoneId: string;
  roomId: string;
  group: THREE.Group;
  coilGroup: THREE.Group;
  coilHitMesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  heat: Fade;
  xray: Fade;
  thermostatGroup: THREE.Group | null;
  thermostatWallId?: string;
  thermostatElevMm: number;
  thermostatRingMat: THREE.MeshBasicMaterial | null;
  currentColor: THREE.Color;
}

export interface WallMountPlacement {
  wallId: string;
  xMm: number;
  yMm: number;
  rotationY: number;
}

export interface FloorHeatingFxSubsystem {
  root: THREE.Group;
  update: (
    state: SmartHomeState,
    elapsedSec: number,
    theme: StudioTheme,
    cutWallIds: Set<string>,
    cutHeightMm: number,
    lerpSmooth: number
  ) => void;
  getInteractivePickables: () => THREE.Object3D[];
  getDeviceObject: (entityId: string) => THREE.Object3D | null;
  dispose: () => void;
}

/** 分区水地暖、墙面温控器与厨房分集水器。旧纹理由调用方持有。 */
export function createFloorHeatingFxSubsystem(opts: {
  compiled: CompiledFloorPlan;
  roomMap: ReadonlyMap<string, RoomSpec>;
  floorPipeCoreTex: THREE.Texture | null;
  verticalWispTex: THREE.Texture | null;
  invisibleHitMat: THREE.Material;
  manifoldBodyMat: THREE.Material;
  findBestWallMount: (roomId: string, centroidMm: Vec2Mm) => WallMountPlacement | null;
}): FloorHeatingFxSubsystem {
  const { compiled, roomMap, invisibleHitMat, manifoldBodyMat, findBestWallMount } = opts;

  const root = new THREE.Group();
  root.name = 'fx_floor_heating';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (ownedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (ownedMats.push(m), m);
  const fxBasicMat = (color: number, opacity: number) =>
    trackMat(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));

  const fxMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: [number, number, number],
    cfg?: { untrackGeo?: boolean; visible?: boolean }
  ) => {
    const mesh = new THREE.Mesh(cfg?.untrackGeo ? geo : trackGeo(geo), mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (cfg?.visible === false) mesh.visible = false;
    mesh.renderOrder = renderOrder;
    parent.add(mesh);
    return mesh;
  };

  const rigsByZoneId = new Map<string, FloorHeatingZoneRig>();
  const heatedRoomTypes = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom', 'bedroom', 'study']);

  const thermostatBodyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1a1d24, roughness: 0.18, metalness: 0.34 }));
  const thermostatFrameMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc2b6a3, roughness: 0.34, metalness: 0.68 }));
  const thermostatStaticMats = new Set<THREE.Material>([thermostatFrameMat, thermostatBodyMat]);
  const thermostatFrameGeo = trackGeo(new THREE.BoxGeometry(0.094, 0.094, 0.011));
  const thermostatFaceGeo = trackGeo(new THREE.BoxGeometry(0.084, 0.084, 0.008));
  const thermostatRingGeo = trackGeo(new THREE.RingGeometry(0.019, 0.025, 16));
  const thermostatHitGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.24, 0.14));

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    if (!roomSpec || !heatedRoomTypes.has(roomSpec.type)) continue;
    const zoneId = `fh_${rm.id}`;
    const floorElevMm = roomSpec.floorElevationMm ?? 0;
    const coil = layoutCoil(roomSpec.polygon);
    if (!coil) continue;

    const zoneGroup = new THREE.Group();
    zoneGroup.name = `fx_${zoneId}`;
    zoneGroup.userData = { selectableType: 'smart_device', deviceKind: 'floor_heating', entityId: zoneId };

    const coilGroup = new THREE.Group();
    coilGroup.name = `coil_${zoneId}`;
    const floorBaseM = mm(floorElevMm);

    // Golden angle keeps neighbouring rooms out of phase, even for equal-length IDs.
    const material = trackMat(makeThermalMaterial(coil, rigsByZoneId.size * Math.PI * (3 - Math.sqrt(5))));
    const floor = trackGeo(new THREE.ShapeGeometry(makeRoomShape(roomSpec.polygon)));
    floor.rotateX(-Math.PI / 2);
    const surface = fxMesh(coilGroup, floor, material, 1, [0, floorBaseM + 0.003, 0], { untrackGeo: true });
    surface.name = `thermal_floor_${zoneId}`;
    surface.raycast = NO_RAYCAST;
    const coilHitMesh = fxMesh(coilGroup, floor, invisibleHitMat, 0, [0, floorBaseM + 0.008, 0], { visible: false, untrackGeo: true });
    coilHitMesh.layers.set(2);
    // Raycaster traverses hidden children when the wall thermostat is still pickable.
    coilHitMesh.raycast = function (raycaster, hits) {
      if (this.visible) THREE.Mesh.prototype.raycast.call(this, raycaster, hits);
    };

    coilGroup.visible = false;
    zoneGroup.add(coilGroup);

    const wallMount = findBestWallMount(rm.id, rm.centroidMm);
    let thermostatGroup: THREE.Group | null = null, thermostatRingMat: THREE.MeshBasicMaterial | null = null;
    const thermostatElevMm = floorElevMm + 1380;
    if (wallMount) {
      const tg = new THREE.Group();
      tg.name = `thermostat_${zoneId}`;
      tg.position.set(mm(wallMount.xMm), mm(thermostatElevMm), mm(wallMount.yMm));
      tg.rotation.y = wallMount.rotationY;
      fxMesh(tg, thermostatFrameGeo, thermostatFrameMat, 0, [0, 0, 0.006], { untrackGeo: true });
      fxMesh(tg, thermostatFaceGeo, thermostatBodyMat, 0, [0, 0, 0.011], { untrackGeo: true });
      thermostatRingMat = fxBasicMat(0x6b7280, 0.45);
      fxMesh(tg, thermostatRingGeo, thermostatRingMat, 4, [0, 0.004, 0.0165], { untrackGeo: true });
      const tHit = fxMesh(tg, thermostatHitGeo, invisibleHitMat, 0, [0, 0, 0.03], { untrackGeo: true });
      tHit.layers.set(2);
      zoneGroup.add(tg);
      thermostatGroup = tg;
    }

    root.add(zoneGroup);
    rigsByZoneId.set(zoneId, {
      zoneId, roomId: rm.id, group: zoneGroup, coilGroup, coilHitMesh, material,
      heat: { from: 0, to: 0, start: 0 }, xray: { from: 0, to: 0, start: 0 },
      thermostatGroup, thermostatWallId: wallMount?.wallId, thermostatElevMm, thermostatRingMat,
      currentColor: new THREE.Color(0xff7d38),
    });
  }

  let manifoldGroup: THREE.Group | null = null, manifoldWallId: string | undefined;
  let manifoldSupplyMat: THREE.MeshBasicMaterial | null = null, manifoldReturnMat: THREE.MeshBasicMaterial | null = null;
  const kitchenRoomMetric = compiled.roomMetrics.find((r) => r.type === 'kitchen') ?? compiled.roomMetrics.find((r) => r.type === 'entry');
  const mMount = kitchenRoomMetric ? findBestWallMount(kitchenRoomMetric.id, kitchenRoomMetric.centroidMm) : null;
  if (mMount) {
    const mg = new THREE.Group();
    mg.name = 'fx_floor_heating_manifold';
    mg.position.set(mm(mMount.xMm), 0.62, mm(mMount.yMm));
    mg.rotation.y = mMount.rotationY;
    fxMesh(mg, new THREE.BoxGeometry(0.36, 0.24, 0.036), manifoldBodyMat, 0, [0, 0, 0.018]);
    const barGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.012, 0.008));
    manifoldSupplyMat = fxBasicMat(0xff6b2b, 0.22);
    manifoldReturnMat = fxBasicMat(0xf59e0b, 0.18);
    fxMesh(mg, barGeo, manifoldSupplyMat, 0, [0, 0.042, 0.038], { untrackGeo: true });
    fxMesh(mg, barGeo, manifoldReturnMat, 0, [0, -0.042, 0.038], { untrackGeo: true });
    root.add(mg);
    manifoldGroup = mg;
    manifoldWallId = mMount.wallId;
  }

  // 非破坏性动态温控器合批
  let batchSig = '';
  let batchActive = false;
  let batchGroup: THREE.Group | null = null;
  let batchSources: THREE.Mesh[] = [];
  let batchGeos: THREE.BufferGeometry[] = [];
  const clearBatch = () => {
    if (batchActive) {
      for (const m of batchSources) m.layers.set(0);
      batchActive = false;
    }
    if (batchGroup) {
      root.remove(batchGroup);
      batchGroup = null;
    }
    for (const g of batchGeos) g.dispose();
    batchGeos = [];
    batchSources = [];
    batchSig = '';
  };

  const fhStateById = new Map<string, SmartHomeState['floorHeating'][number]>();
  const tmpColorA = new THREE.Color();
  const tmpColorB = new THREE.Color();

  const update = (
    state: SmartHomeState,
    elapsedSec: number,
    theme: StudioTheme,
    cutWallIds: Set<string>,
    cutHeightMm: number,
    lerpSmooth: number
  ) => {
    const isNight = theme === 'night';
    const isSunset = theme === 'sunset';
    const isMist = theme === 'mist';
    fhStateById.clear();
    let anyFloorHeatingOn = false;
    for (const fh of state.floorHeating) {
      fhStateById.set(fh.id, fh);
      if (fh.on) anyFloorHeatingOn = true;
    }

    const pipeXrayAll = Boolean(state.floorHeatingPipeVisible);
    const night = isNight ? 1 : isSunset ? 0.65 : isMist ? 0.25 : 0;
    for (const rig of rigsByZoneId.values()) {
      const zone = fhStateById.get(rig.zoneId);
      const isOn = Boolean(zone?.on);
      const heat = fade(rig.heat, isOn, elapsedSec);
      const xray = fade(rig.xray, pipeXrayAll, elapsedSec);
      rig.coilGroup.visible = rig.coilHitMesh.visible = heat > 0 || xray > 0;

      const uniforms = rig.material.uniforms;
      uniforms.uHeat.value = heat;
      uniforms.uXray.value = xray;
      uniforms.uNight.value = night;
      uniforms.uTime.value = elapsedSec;
      if (zone?.on) {
        const temp = state.rooms[rig.roomId]?.tempC ?? zone.targetTemp;
        const temperature = clamp((temp - 16) / 14, 0, 1);
        const supply = clamp((zone.waterTempC - 34) / 14, 0, 1);
        const target = 0.6 * temperature + 0.4 * supply;
        uniforms.uTemperature.value = THREE.MathUtils.lerp(uniforms.uTemperature.value, target, lerpSmooth);
        tmpColorA.setHex(0xff9d42).lerp(tmpColorB.setHex(0xff5c28), target);
        rig.currentColor.lerp(tmpColorA, lerpSmooth);
      }

      if (rig.thermostatGroup && rig.thermostatRingMat) {
        const hideStat = isWallCutHidden(rig.thermostatWallId, rig.thermostatElevMm - 50, cutWallIds, cutHeightMm);
        rig.thermostatGroup.visible = !hideStat;
        if (!hideStat) {
          if (isOn) {
            const breathe = 0.85 + 0.15 * Math.sin(elapsedSec * 3.0);
            rig.thermostatRingMat.color.copy(rig.currentColor);
            rig.thermostatRingMat.opacity = 0.92 * breathe;
          } else {
            rig.thermostatRingMat.color.setHex(0x64748b);
            rig.thermostatRingMat.opacity = isNight ? 0.42 : 0.28;
          }
        }
      }
    }

    const wantBatch = cutWallIds.size === 0 && rigsByZoneId.size >= 2;
    const nextSig = `fh_stats:${rigsByZoneId.size}`;
    if (!wantBatch) {
      if (batchActive) {
        for (const m of batchSources) m.layers.set(0);
        if (batchGroup) batchGroup.visible = false;
        batchActive = false;
      }
    } else if (batchGroup && batchSig === nextSig) {
      if (!batchActive) {
        for (const m of batchSources) m.layers.set(2);
        batchGroup.visible = true;
        batchActive = true;
      }
    } else {
      clearBatch();
      const candidates: THREE.Mesh[] = [];
      for (const r of rigsByZoneId.values()) {
        if (!r.thermostatGroup || !r.thermostatGroup.visible) continue;
        r.thermostatGroup.traverse((o) => {
          if (o instanceof THREE.Mesh && o.visible && !Array.isArray(o.material) && thermostatStaticMats.has(o.material)) {
            candidates.push(o);
          }
        });
      }
      if (candidates.length >= 2) {
        const builtBatch = buildNonDestructiveMergedBatch(candidates, root);
        if (builtBatch.batchedSources.length >= 2) {
          batchGroup = builtBatch.group;
          batchSources = builtBatch.batchedSources;
          batchGeos = builtBatch.createdGeometries;
          batchSig = nextSig;
          for (const m of batchSources) m.layers.set(2);
          root.add(batchGroup);
          batchActive = true;
        } else {
          for (const g of builtBatch.createdGeometries) g.dispose();
        }
      }
    }

    if (manifoldGroup && manifoldSupplyMat && manifoldReturnMat) {
      const hideManifold = Boolean(manifoldWallId && cutWallIds.has(manifoldWallId));
      manifoldGroup.visible = !hideManifold;
      if (!hideManifold) {
        const flowPulse = 0.84 + 0.16 * Math.sin(elapsedSec * 2.6);
        manifoldSupplyMat.opacity = anyFloorHeatingOn ? 0.9 * flowPulse : 0.18;
        manifoldReturnMat.opacity = anyFloorHeatingOn ? 0.72 * flowPulse : 0.14;
      }
    }
  };

  const getInteractivePickables = (): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [];
    for (const rig of rigsByZoneId.values()) {
      if (rig.coilGroup.visible || rig.thermostatGroup?.visible) out.push(rig.group);
    }
    return out;
  };

  const getDeviceObject = (entityId: string): THREE.Object3D | null => {
    const rig = rigsByZoneId.get(entityId);
    if (!rig) return null;
    return rig.coilGroup.visible ? rig.coilGroup : rig.thermostatGroup ?? rig.group;
  };

  const dispose = () => {
    clearBatch();
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    for (const rig of rigsByZoneId.values()) rig.material.uniforms.uRuns.value.dispose();
    fhStateById.clear();
    ownedGeos.length = 0;
    ownedMats.length = 0;
    rigsByZoneId.clear();
    root.clear();
  };

  return { root, update, getInteractivePickables, getDeviceObject, dispose };
}

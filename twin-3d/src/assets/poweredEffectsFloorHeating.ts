import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import type { CompiledFloorPlan, RoomSpec, RoomType, StudioTheme, Vec2Mm } from '../core/types';
import { createSubFloorPipeTexture } from '../smart/fxTextures';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import {
  buildRisingThermalWispsGeometry,
  buildStardustPointsGeometry,
  createMicroStardustShaderMaterial,
  createThermalConvectionShaderMaterial,
} from './poweredFxShaders';

const NO_RAYCAST = () => {};

const isWallCutHidden = (
  hostWallId: string | undefined,
  bottomMm: number,
  cutWallIds: Set<string>,
  cutHeightMm: number
): boolean => Boolean(hostWallId && cutWallIds.has(hostWallId)) && bottomMm >= cutHeightMm - 40;

function isPointInPolygon(x: number, y: number, polygon: readonly Vec2Mm[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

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

/** 解析圆弧蛇形水地暖盘管中心线（2D mm 坐标，16 步半圆折弯 + L 型台阶圆角过渡） */
function buildFloorHeatingSerpentineArcs2D(polygon: Vec2Mm[], spacingMm = 280, insetMm = 270): Vec2Mm[] {
  if (polygon.length < 3) return [];
  const { minX, maxX, minY, maxY } = getPolygonBounds(polygon);
  const spanX = maxX - minX, spanY = maxY - minY;
  if (spanX < insetMm * 2 + 300 || spanY < insetMm * 2 + 300) return [];
  const swapAxes = spanY > spanX * 1.12;
  const polyWork: Vec2Mm[] = swapAxes ? polygon.map(([x, y]) => [y, x]) : polygon;
  const wMinY = swapAxes ? minX : minY, wMaxY = swapAxes ? maxX : maxY;
  const rows: Array<{ y: number; x0: number; x1: number }> = [];
  for (let y = wMinY + insetMm; y <= wMaxY - insetMm + 1; y += spacingMm) {
    const xs: number[] = [];
    for (let i = 0, j = polyWork.length - 1; i < polyWork.length; j = i++) {
      const [xi, yi] = polyWork[i], [xj, yj] = polyWork[j];
      if ((yi > y) !== (yj > y)) xs.push(xj + ((y - yj) * (xi - xj)) / (yi - yj));
    }
    xs.sort((a, b) => a - b);
    let bestSpan: [number, number] | null = null;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const s0 = xs[k] + insetMm, s1 = xs[k + 1] - insetMm;
      if (s1 - s0 >= 380 && (!bestSpan || s1 - s0 > bestSpan[1] - bestSpan[0])) bestSpan = [s0, s1];
    }
    if (bestSpan) rows.push({ y, x0: bestSpan[0], x1: bestSpan[1] });
  }
  if (rows.length < 2) return [];
  const pts2d: Vec2Mm[] = [];
  const pushWorkPt = (u: number, v: number) => {
    const wx = swapAxes ? v : u, wy = swapAxes ? u : v;
    const prev = pts2d[pts2d.length - 1];
    if (!prev || Math.hypot(prev[0] - wx, prev[1] - wy) >= 12) pts2d.push([wx, wy]);
  };
  const pushArc = (cx: number, cy: number, radius: number, aStart: number, aEnd: number, steps: number) => {
    for (let s = 0; s <= steps; s++) {
      const a = aStart + (aEnd - aStart) * (s / steps);
      pushWorkPt(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    }
  };
  const pushStraight = (u0: number, v0: number, u1: number, v1: number) => {
    const segs = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 260));
    for (let s = 0; s <= segs; s++) pushWorkPt(u0 + (u1 - u0) * (s / segs), v0 + (v1 - v0) * (s / segs));
  };
  let curStartX = rows[0].x0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], goingRight = i % 2 === 0, dir = goingRight ? 1 : -1;
    const rowEndX = goingRight ? row.x1 : row.x0;
    if (i + 1 >= rows.length) { pushStraight(curStartX, row.y, rowEndX, row.y); break; }
    const next = rows[i + 1], nextSideX = goingRight ? next.x1 : next.x0;
    const halfDy = (next.y - row.y) * 0.5, safeX = goingRight ? Math.min(rowEndX, nextSideX) : Math.max(rowEndX, nextSideX);
    if (Math.abs(rowEndX - nextSideX) <= 55) {
      const R = Math.min(halfDy, Math.abs(safeX - curStartX) * 0.42), arcCx = safeX - dir * R;
      pushStraight(curStartX, row.y, arcCx, row.y);
      pushArc(arcCx, (row.y + next.y) * 0.5, R, -Math.PI / 2, goingRight ? Math.PI / 2 : -Math.PI * 1.5, 16);
      curStartX = arcCx;
    } else {
      const r = Math.min(halfDy * 0.88, 110), cx1 = safeX - dir * r;
      pushStraight(curStartX, row.y, cx1, row.y);
      pushArc(cx1, row.y + r, r, -Math.PI / 2, goingRight ? 0 : -Math.PI, 8);
      const nextGoingDir = (goingRight ? next.x0 : next.x1) >= safeX ? 1 : -1;
      const cx2 = safeX + nextGoingDir * r;
      pushArc(cx2, next.y - r, r, nextGoingDir < 0 ? 0 : Math.PI, Math.PI / 2, 8);
      curStartX = cx2;
    }
  }
  return pts2d;
}

function buildSubFloorThermalRibbonGeometry(ptsMm: Vec2Mm[], widthM: number, yM: number): THREE.BufferGeometry {
  const n = ptsMm.length;
  const positions = new Float32Array(n * 6), uvs = new Float32Array(n * 4), colors = new Float32Array(n * 6);
  const indices: number[] = [], cumDist = new Float32Array(n);
  for (let i = 1; i < n; i++) cumDist[i] = cumDist[i - 1] + Math.hypot(ptsMm[i][0] - ptsMm[i - 1][0], ptsMm[i][1] - ptsMm[i - 1][1]);
  const totalDist = Math.max(1, cumDist[n - 1]), halfW = widthM * 0.5;
  const cSupply = new THREE.Color(0xff6b35), cMid = new THREE.Color(0xff9b48), cReturn = new THREE.Color(0xffcf75), cTmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const px = mm(ptsMm[i][0]), pz = mm(ptsMm[i][1]);
    let tx = 1, tz = 0;
    if (i === 0) { tx = ptsMm[1][0] - ptsMm[0][0]; tz = ptsMm[1][1] - ptsMm[0][1]; }
    else if (i === n - 1) { tx = ptsMm[n - 1][0] - ptsMm[n - 2][0]; tz = ptsMm[n - 1][1] - ptsMm[n - 2][1]; }
    else {
      const ax = ptsMm[i][0] - ptsMm[i - 1][0], az = ptsMm[i][1] - ptsMm[i - 1][1], al = Math.hypot(ax, az) || 1;
      const bx = ptsMm[i + 1][0] - ptsMm[i][0], bz = ptsMm[i + 1][1] - ptsMm[i][1], bl = Math.hypot(bx, bz) || 1;
      tx = ax / al + bx / bl; tz = az / al + bz / bl;
    }
    const tl = Math.hypot(tx, tz) || 1, nx = (-tz / tl) * halfW, nz = (tx / tl) * halfW;
    const u = cumDist[i] / totalDist;
    if (u <= 0.5) cTmp.copy(cSupply).lerp(cMid, u * 2);
    else cTmp.copy(cMid).lerp(cReturn, (u - 0.5) * 2);
    const v0 = i * 2;
    positions.set([px - nx, yM, pz - nz, px + nx, yM, pz + nz], v0 * 3);
    uvs.set([u, 0, u, 1], v0 * 2);
    colors.set([cTmp.r, cTmp.g, cTmp.b, cTmp.r, cTmp.g, cTmp.b], v0 * 3);
    if (i + 1 < n) indices.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

interface FloorHeatingWispSlot {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  phaseOffset: number;
}

interface FloorHeatingZoneRig {
  zoneId: string;
  roomId: string;
  group: THREE.Group;
  coilGroup: THREE.Group;
  coilHitMesh: THREE.Mesh;
  coreRibbonMat: THREE.MeshBasicMaterial;
  haloRibbonMat: THREE.MeshBasicMaterial;
  heatWashMesh: THREE.Mesh;
  heatWashMat: THREE.MeshBasicMaterial;
  wisps: FloorHeatingWispSlot[];
  thermalWispsMesh: THREE.Mesh | null;
  thermalWispsMat: THREE.ShaderMaterial | null;
  thermalDustPoints: THREE.Points | null;
  thermalDustMat: THREE.ShaderMaterial | null;
  thermostatGroup: THREE.Group | null;
  thermostatWallId?: string;
  thermostatElevMm: number;
  thermostatRingMat: THREE.MeshBasicMaterial | null;
  currentHeatLevel: number;
  currentXrayLevel: number;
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

/**
 * 全屋水地暖系统与 3D 盘管热力展示子系统（原 smartEffects3D.ts 第 14 节统一收敛至此）：
 * - 真实蛇形 PEX 盘管 + 地面柔暖辐射热场 + GLSL 对流热丝/星尘 + 墙面 86 型黑曜温控器 + 厨房分集水器
 */
export function createFloorHeatingFxSubsystem(opts: {
  compiled: CompiledFloorPlan;
  roomMap: ReadonlyMap<string, RoomSpec>;
  floorPipeCoreTex: THREE.Texture | null;
  verticalWispTex: THREE.Texture | null;
  invisibleHitMat: THREE.Material;
  manifoldBodyMat: THREE.Material;
  findBestWallMount: (roomId: string, centroidMm: Vec2Mm) => WallMountPlacement | null;
}): FloorHeatingFxSubsystem {
  const { compiled, roomMap, floorPipeCoreTex, verticalWispTex, invisibleHitMat, manifoldBodyMat, findBestWallMount } = opts;

  const root = new THREE.Group();
  root.name = 'fx_floor_heating';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (ownedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (ownedMats.push(m), m);
  const floorPipeHaloTex = createSubFloorPipeTexture(0.3);

  const fxBasicMat = (
    color: number,
    opacity: number,
    cfg?: { map?: THREE.Texture | null; blending?: THREE.Blending; side?: THREE.Side; poly?: number }
  ) =>
    trackMat(
      new THREE.MeshBasicMaterial({
        ...(cfg?.map ? { map: cfg.map } : {}),
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        ...(cfg?.blending !== undefined ? { blending: cfg.blending } : {}),
        ...(cfg?.side !== undefined ? { side: cfg.side } : {}),
        ...(cfg?.poly !== undefined
          ? { polygonOffset: true, polygonOffsetFactor: cfg.poly, polygonOffsetUnits: cfg.poly }
          : {}),
      })
    );

  const fxMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: [number, number, number],
    cfg?: { rotY?: number; name?: string; skipRaycast?: boolean; untrackGeo?: boolean; visible?: boolean }
  ) => {
    const mesh = new THREE.Mesh(cfg?.untrackGeo ? geo : trackGeo(geo), mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (cfg?.rotY) mesh.rotation.y = cfg.rotY;
    if (cfg?.name) mesh.name = cfg.name;
    if (cfg?.skipRaycast) mesh.raycast = NO_RAYCAST;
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
  const fhWispGeo = trackGeo(new THREE.PlaneGeometry(0.32, 0.36));

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    if (!roomSpec || !heatedRoomTypes.has(roomSpec.type)) continue;
    const zoneId = `fh_${rm.id}`;
    const floorElevMm = roomSpec.floorElevationMm ?? 0;
    const pts2d = buildFloorHeatingSerpentineArcs2D(roomSpec.polygon);
    if (pts2d.length < 6) continue;

    const zoneGroup = new THREE.Group();
    zoneGroup.name = `fx_${zoneId}`;
    zoneGroup.userData = { selectableType: 'smart_device', deviceKind: 'floor_heating', entityId: zoneId };

    const coilGroup = new THREE.Group();
    coilGroup.name = `coil_${zoneId}`;
    const floorBaseM = mm(floorElevMm);

    const haloRibbonMat = trackMat(
      new THREE.MeshBasicMaterial({
        ...(floorPipeHaloTex ? { map: floorPipeHaloTex } : {}),
        color: 0xffffff,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    fxMesh(coilGroup, buildSubFloorThermalRibbonGeometry(pts2d, 0.165, floorBaseM + 0.0022), haloRibbonMat, 1, undefined, { skipRaycast: true });
    const coreRibbonMat = fxBasicMat(0xffa058, 0, { map: floorPipeCoreTex, side: THREE.DoubleSide, poly: -2 });
    fxMesh(coilGroup, buildSubFloorThermalRibbonGeometry(pts2d, 0.058, floorBaseM + 0.003), coreRibbonMat, 1);

    const washGeo = trackGeo(new THREE.ShapeGeometry(makeRoomShape(roomSpec.polygon)));
    washGeo.rotateX(-Math.PI / 2);
    const heatWashMat = fxBasicMat(0xff7a33, 0, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -1 });
    const heatWashMesh = fxMesh(coilGroup, washGeo, heatWashMat, 1, [0, floorBaseM + 0.0015, 0], { skipRaycast: true, untrackGeo: true });
    const coilHitMesh = fxMesh(coilGroup, washGeo, invisibleHitMat, 0, [0, floorBaseM + 0.008, 0], { visible: false, untrackGeo: true });
    coilHitMesh.layers.set(2);

    const wisps: FloorHeatingWispSlot[] = [];
    if (verticalWispTex) {
      ([[-0.38, -0.22], [0.42, 0.18], [0, 0.34]] as Array<[number, number]>).forEach(([ox, oz], wIdx) => {
        const wxMm = rm.centroidMm[0] + ox * 1000, wyMm = rm.centroidMm[1] + oz * 1000;
        if (!isPointInPolygon(wxMm, wyMm, roomSpec.polygon)) return;
        const wMat = fxBasicMat(0xff9a52, 0, { map: verticalWispTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const wMesh = fxMesh(coilGroup, fhWispGeo, wMat, 4, [mm(wxMm), floorBaseM + 0.18, mm(wyMm)], { rotY: wIdx * 1.1, skipRaycast: true, visible: false, untrackGeo: true });
        wisps.push({ mesh: wMesh, material: wMat, baseX: mm(wxMm), baseY: floorBaseM + 0.14, baseZ: mm(wyMm), phaseOffset: wIdx * 0.33 });
      });
    }

    let thermalWispsMesh: THREE.Mesh | null = null, thermalWispsMat: THREE.ShaderMaterial | null = null;
    let thermalDustPoints: THREE.Points | null = null, thermalDustMat: THREE.ShaderMaterial | null = null;
    const wispCount = clamp(Math.floor(pts2d.length / 7), 8, 18);
    const thermalAnchors: Array<{ x: number; yBase: number; z: number; height: number; phase: number }> = [];
    const thermalDustParticles: Array<{ pos: [number, number, number]; phase: number; size: number; param: [number, number, number] }> = [];
    for (let wi = 0; wi < wispCount; wi++) {
      const [pxMm, pyMm] = pts2d[Math.min(pts2d.length - 1, Math.floor(((wi + 0.5) / wispCount) * pts2d.length))];
      if (!isPointInPolygon(pxMm, pyMm, roomSpec.polygon)) continue;
      const wx = mm(pxMm), wz = mm(pyMm), phase = ((wi * 0.6180339) % 1 + 1) % 1;
      thermalAnchors.push({ x: wx, yBase: floorBaseM + 0.05, z: wz, height: 0.38 + (wi % 4) * 0.032, phase });
      for (let dj = 0; dj < 2; dj++) {
        const ang = (wi * 2.39996 + dj * 3.14159) % (Math.PI * 2), rad = 0.05 + dj * 0.07;
        thermalDustParticles.push({
          pos: [wx + Math.cos(ang) * rad, floorBaseM + 0.05, wz + Math.sin(ang) * rad],
          phase: (phase + dj * 0.47) % 1,
          size: 7.5 + ((wi + dj) % 3) * 2.2,
          param: [0.028 + dj * 0.012, 0.36 + ((wi + dj) % 3) * 0.045, ang],
        });
      }
    }
    if (thermalAnchors.length > 0) {
      thermalWispsMat = trackMat(createThermalConvectionShaderMaterial({ coreColor: 0xffe8c2, haloColor: 0xff8534, opacity: 0, riseSpeed: 0.44, intensity: 1.56 }));
      thermalWispsMesh = fxMesh(coilGroup, buildRisingThermalWispsGeometry(thermalAnchors, 0.062, 14), thermalWispsMat, 5, undefined, { name: `thermal_wisps_${zoneId}`, skipRaycast: true, visible: false });
    }
    if (thermalDustParticles.length > 0) {
      const dustGeo = trackGeo(buildStardustPointsGeometry(thermalDustParticles));
      dustGeo.computeBoundingSphere();
      if (dustGeo.boundingSphere) dustGeo.boundingSphere.radius += 0.65;
      thermalDustMat = trackMat(createMicroStardustShaderMaterial({ coreColor: 0xfff0d4, haloColor: 0xff8c3a, opacity: 0, sizeScale: 16, speed: 0.26, flowMode: 6, intensity: 1.52 }));
      thermalDustPoints = new THREE.Points(dustGeo, thermalDustMat);
      thermalDustPoints.name = `thermal_dust_${zoneId}`;
      thermalDustPoints.renderOrder = 6;
      thermalDustPoints.raycast = NO_RAYCAST;
      thermalDustPoints.visible = false;
      coilGroup.add(thermalDustPoints);
    }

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
      zoneId, roomId: rm.id, group: zoneGroup, coilGroup, coilHitMesh, coreRibbonMat, haloRibbonMat,
      heatWashMesh, heatWashMat, wisps, thermalWispsMesh, thermalWispsMat, thermalDustPoints, thermalDustMat,
      thermostatGroup, thermostatWallId: wallMount?.wallId, thermostatElevMm, thermostatRingMat,
      currentHeatLevel: 0, currentXrayLevel: 0, currentColor: new THREE.Color(0xff7d38),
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
    const coreThemeGain = isNight ? 0.96 : isSunset ? 0.88 : isMist ? 0.78 : 0.76;
    const haloThemeGain = isNight ? 0.68 : isSunset ? 0.56 : isMist ? 0.44 : 0.42;
    const washThemeGain = isNight ? 0.3 : isSunset ? 0.24 : isMist ? 0.17 : 0.15;
    const wispThemeGain = isNight ? 0.28 : isSunset ? 0.2 : 0.14;
    const thermalConvectionGain = isNight ? 0.78 : isSunset ? 0.62 : isMist ? 0.46 : 0.42;
    const thermalDustGain = isNight ? 0.82 : isSunset ? 0.64 : isMist ? 0.48 : 0.44;

    if (floorPipeCoreTex && anyFloorHeatingOn) {
      floorPipeCoreTex.offset.x = -((elapsedSec * 0.22) % 1);
    }

    for (const rig of rigsByZoneId.values()) {
      const zoneState = fhStateById.get(rig.zoneId);
      const isOn = Boolean(zoneState?.on);
      const tempFactor = zoneState ? clamp((zoneState.targetTemp - 16) / 14, 0.25, 1) : 0.55;
      const targetHeat = isOn ? 0.58 + 0.42 * tempFactor : 0;
      const targetXray = isOn || pipeXrayAll ? 1 : 0;
      rig.currentHeatLevel = THREE.MathUtils.lerp(rig.currentHeatLevel, targetHeat, lerpSmooth);
      rig.currentXrayLevel = THREE.MathUtils.lerp(rig.currentXrayLevel, targetXray, lerpSmooth);

      tmpColorA.setHex(0xff9f45).lerp(tmpColorB.setHex(0xff4d1a), tempFactor);
      rig.currentColor.lerp(tmpColorA, lerpSmooth);

      const showCoils = rig.currentHeatLevel > 0.01 || rig.currentXrayLevel > 0.02;
      rig.coilGroup.visible = showCoils;
      rig.coilHitMesh.visible = showCoils;

      if (showCoils) {
        const pulse = 0.92 + 0.08 * Math.sin(elapsedSec * 2.1 + rig.roomId.length * 0.7);
        if (rig.currentHeatLevel > 0.02) {
          rig.coreRibbonMat.color.copy(rig.currentColor).lerp(tmpColorA.setHex(0xffd6a0), 0.22);
          rig.coreRibbonMat.opacity = clamp(rig.currentHeatLevel * coreThemeGain * pulse, 0, 0.94);
          rig.haloRibbonMat.color.copy(rig.currentColor).lerp(tmpColorA.setHex(0xffbe7a), 0.35);
          rig.haloRibbonMat.opacity = clamp(rig.currentHeatLevel * haloThemeGain * pulse, 0, 0.66);
        } else {
          rig.coreRibbonMat.color.setHex(isNight ? 0xe0824a : 0xc86432);
          rig.coreRibbonMat.opacity = rig.currentXrayLevel * (isNight ? 0.56 : 0.46);
          rig.haloRibbonMat.color.setHex(0xff9850);
          rig.haloRibbonMat.opacity = rig.currentXrayLevel * (isNight ? 0.22 : 0.16);
        }
        const washOp = rig.currentHeatLevel * washThemeGain * pulse;
        rig.heatWashMesh.visible = washOp > 0.004;
        rig.heatWashMat.color.copy(rig.currentColor);
        rig.heatWashMat.opacity = washOp;

        for (let i = 0; i < rig.wisps.length; i++) {
          const w = rig.wisps[i];
          if (rig.currentHeatLevel < 0.05) {
            w.mesh.visible = false;
            continue;
          }
          w.mesh.visible = true;
          const cycle = (elapsedSec * 0.34 + w.phaseOffset) % 1;
          const env = Math.sin(cycle * Math.PI);
          w.mesh.position.set(w.baseX + Math.sin(elapsedSec * 1.4 + i) * 0.035, w.baseY + cycle * 0.34, w.baseZ);
          w.material.color.copy(rig.currentColor);
          w.material.opacity = rig.currentHeatLevel * wispThemeGain * env;
        }

        const thermalLevel = Math.max(rig.currentHeatLevel, rig.currentXrayLevel * 0.9);
        const showThermal = thermalLevel > 0.03;
        const syncThermal = (obj: THREE.Object3D | null, mat: THREE.ShaderMaterial | null, gain: number, maxOp: number) => {
          if (!obj || !mat) return;
          obj.visible = showThermal;
          if (showThermal) {
            mat.uniforms.uTime.value = elapsedSec;
            mat.uniforms.uHaloColor.value.copy(rig.currentColor);
            mat.uniforms.uOpacity.value = clamp(thermalLevel * gain * pulse, 0, maxOp);
          }
        };
        syncThermal(rig.thermalWispsMesh, rig.thermalWispsMat, thermalConvectionGain, 0.84);
        syncThermal(rig.thermalDustPoints, rig.thermalDustMat, thermalDustGain, 0.86);
      } else {
        if (rig.thermalWispsMesh) rig.thermalWispsMesh.visible = false;
        if (rig.thermalDustPoints) rig.thermalDustPoints.visible = false;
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
    if (floorPipeHaloTex) floorPipeHaloTex.dispose();
    ownedGeos.length = 0;
    ownedMats.length = 0;
    rigsByZoneId.clear();
    root.clear();
  };

  return { root, update, getInteractivePickables, getDeviceObject, dispose };
}

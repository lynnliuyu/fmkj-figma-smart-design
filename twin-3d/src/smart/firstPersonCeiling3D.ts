import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mm } from '../core/geometryUtils';
import { getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, RoomSpec, RoomType, StudioTheme, Vec2Mm } from '../core/types';
import { getDownlightCupHaloTexture, getGypsumPlasterCeilingTexture, getRecessedCofferWashTexture } from './luxuryPbrMaterials';
import { computePolygonBounds2D, isPointInPolygon2D } from './roomContourClamp';
import type { SmartHomeState } from './smartHomeTypes';

const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);
const TRAY_CEILING_ROOM_TYPES = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom']);
const DOWNLIGHT_ROOM_TYPES = new Set<RoomType>(['entry', 'hallway', 'kitchen', 'living', 'living_dining', 'dining', 'master_bedroom', 'bedroom', 'study']);

export const FIRST_PERSON_CEILING_UNDERSIDE_MM = 2665;
export const FIRST_PERSON_CEILING_RECESS_TOP_MM = 2785;
export const FIRST_PERSON_CEILING_SLAB_THICKNESS_MM = 84;
export const FIRST_PERSON_TRAY_DROP_MM = FIRST_PERSON_CEILING_RECESS_TOP_MM - FIRST_PERSON_CEILING_UNDERSIDE_MM;
export const FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M = -0.115;

export type CeilingZoneGroup = 'public' | 'master';
export interface ArchitecturalTrayCoffer {
  zoneId: string; group: CeilingZoneGroup; cxMm: number; cyMm: number; wMm: number; hMm: number; radiusMm: number;
}
export interface FirstPersonCeilingController {
  root: THREE.Group; setActive: (active: boolean) => void;
  updateTheme: (theme: StudioTheme) => void; updateSmartState: (state: SmartHomeState) => void;
  isActive: () => boolean; dispose: () => void;
}
interface CeilingZone { id: string; type: RoomType; group: CeilingZoneGroup; polygon: Vec2Mm[]; coffer: ArchitecturalTrayCoffer | null; }

const isIndoorRoom = (r: RoomSpec) => !OUTDOOR_ROOM_TYPES.has(r.type) && r.polygon.length >= 3;

function signedArea2D(pts: ReadonlyArray<[number, number]>): number {
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  return area * 0.5;
}

function assignPlanarWorldUv(geo: THREE.BufferGeometry, scale = 0.28): void {
  const pos = geo.getAttribute('position'), uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) * scale; uv[i * 2 + 1] = pos.getZ(i) * scale; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function normalizeGeometryForMerge(raw: THREE.BufferGeometry, keepUv: boolean): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (keepUv && !g.getAttribute('uv')) assignPlanarWorldUv(g, 0.35);
  for (const attr of Object.keys(g.attributes)) if (attr !== 'position' && attr !== 'normal' && !(keepUv && attr === 'uv')) g.deleteAttribute(attr);
  return g;
}

function createRoundedRectShape(cx: number, cy: number, w: number, h: number, rRaw: number, cw: boolean): THREE.Shape {
  const hw = w * 0.5, hh = h * 0.5, r = Math.min(rRaw, hw * 0.42, hh * 0.42), s = new THREE.Shape();
  if (!cw) {
    s.moveTo(cx - hw + r, cy - hh); s.lineTo(cx + hw - r, cy - hh); s.quadraticCurveTo(cx + hw, cy - hh, cx + hw, cy - hh + r);
    s.lineTo(cx + hw, cy + hh - r); s.quadraticCurveTo(cx + hw, cy + hh, cx + hw - r, cy + hh);
    s.lineTo(cx - hw + r, cy + hh); s.quadraticCurveTo(cx - hw, cy + hh, cx - hw, cy + hh - r);
    s.lineTo(cx - hw, cy - hh + r); s.quadraticCurveTo(cx - hw, cy - hh, cx - hw + r, cy - hh);
  } else {
    s.moveTo(cx - hw + r, cy - hh); s.quadraticCurveTo(cx - hw, cy - hh, cx - hw, cy - hh + r);
    s.lineTo(cx - hw, cy + hh - r); s.quadraticCurveTo(cx - hw, cy + hh, cx - hw + r, cy + hh);
    s.lineTo(cx + hw - r, cy + hh); s.quadraticCurveTo(cx + hw, cy + hh, cx + hw, cy + hh - r);
    s.lineTo(cx + hw, cy - hh + r); s.quadraticCurveTo(cx + hw, cy - hh, cx + hw - r, cy - hh);
    s.lineTo(cx - hw + r, cy - hh);
  }
  return s;
}

function isRectStrictlyInsidePolygon(x0: number, y0: number, x1: number, y1: number, poly: ReadonlyArray<Vec2Mm>): boolean {
  if (x1 - x0 < 1200 || y1 - y0 < 1200) return false;
  for (let ix = 0; ix <= 4; ix++) for (let iy = 0; iy <= 4; iy++) {
    if (!isPointInPolygon2D(x0 + ((x1 - x0) * ix) / 4, y0 + ((y1 - y0) * iy) / 4, poly)) return false;
  }
  return true;
}

function computeOptimalInscribedCoffer(zoneId: string, group: CeilingZoneGroup, poly: ReadonlyArray<Vec2Mm>, marginMm: number): ArchitecturalTrayCoffer | null {
  const xs = Array.from(new Set(poly.map((p) => p[0]))).sort((a, b) => a - b);
  const ys = Array.from(new Set(poly.map((p) => p[1]))).sort((a, b) => a - b);
  let best: { x0: number; y0: number; x1: number; y1: number; area: number } | null = null;
  for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
    const x0 = xs[i] + marginMm, x1 = xs[j] - marginMm;
    if (x1 - x0 < 1500) continue;
    for (let k = 0; k < ys.length; k++) for (let m = k + 1; m < ys.length; m++) {
      const y0 = ys[k] + marginMm, y1 = ys[m] - marginMm;
      if (y1 - y0 < 1500) continue;
      const area = (x1 - x0) * (y1 - y0);
      if (best && area <= best.area) continue;
      if (isRectStrictlyInsidePolygon(x0, y0, x1, y1, poly)) best = { x0, y0, x1, y1, area };
    }
  }
  if (!best) return null;
  const wMm = best.x1 - best.x0, hMm = best.y1 - best.y0;
  return { zoneId, group, cxMm: (best.x0 + best.x1) * 0.5, cyMm: (best.y0 + best.y1) * 0.5, wMm, hMm, radiusMm: clamp(Math.min(wMm, hMm) * 0.11, 180, 300) };
}

function tryMergeOpenLivingDiningPolygon(dining: RoomSpec, living: RoomSpec, compiled: CompiledFloorPlan): Vec2Mm[] | null {
  const bD = computePolygonBounds2D(dining.polygon), bL = computePolygonBounds2D(living.polygon);
  if (Math.abs(bD.maxX - bL.minX) >= 30 && Math.abs(bL.maxX - bD.minX) >= 30) return null;
  const splitX = Math.abs(bD.maxX - bL.minX) < 30 ? bD.maxX : bL.maxX;
  const oY0 = Math.max(bD.minY, bL.minY), oY1 = Math.min(bD.maxY, bL.maxY);
  if (oY1 - oY0 < 1800) return null;
  const blocked = compiled.spec.walls.some((w) => {
    if (w.type === 'half' || (w.height !== undefined && w.height < 2200)) return false;
    if (Math.abs(w.start[0] - splitX) >= 120 || Math.abs(w.end[0] - splitX) >= 120) return false;
    return Math.min(Math.max(w.start[1], w.end[1]), oY1) - Math.max(Math.min(w.start[1], w.end[1]), oY0) > 1200;
  });
  if (blocked) return null;
  const left = bD.maxX <= bL.minX + 30 ? dining : living, right = left === dining ? living : dining;
  if (right.polygon.length !== 4) return null;
  const rB = computePolygonBounds2D(right.polygon), out: Vec2Mm[] = [];
  for (let i = 0; i < left.polygon.length; i++) {
    const a = left.polygon[i], b = left.polygon[(i + 1) % left.polygon.length];
    if (Math.abs(a[0] - splitX) < 30 && Math.abs(b[0] - splitX) < 30 && Math.abs(Math.min(a[1], b[1]) - rB.minY) < 40 && Math.abs(Math.max(a[1], b[1]) - rB.maxY) < 40) {
      const topFirst = a[1] < b[1];
      out.push([rB.maxX, topFirst ? rB.minY : rB.maxY], [rB.maxX, topFirst ? rB.maxY : rB.minY]);
    } else out.push(a);
  }
  return out.length >= 4 ? out : null;
}

function buildCeilingZones(compiled: CompiledFloorPlan): CeilingZone[] {
  const indoorRooms = compiled.spec.rooms.filter(isIndoorRoom), consumed = new Set<string>(), zones: CeilingZone[] = [];
  const living = indoorRooms.find((r) => r.type === 'living'), dining = indoorRooms.find((r) => r.type === 'dining');
  if (living && dining) {
    const mergedPoly = tryMergeOpenLivingDiningPolygon(dining, living, compiled);
    if (mergedPoly) {
      consumed.add(living.id); consumed.add(dining.id);
      zones.push({ id: 'unified_living_dining', type: 'living_dining', group: 'public', polygon: mergedPoly, coffer: computeOptimalInscribedCoffer('unified_living_dining', 'public', mergedPoly, 440) });
    }
  }
  for (const r of indoorRooms) {
    if (consumed.has(r.id)) continue;
    const group: CeilingZoneGroup = r.type === 'master_bedroom' ? 'master' : 'public';
    zones.push({
      id: r.id, type: r.type, group, polygon: r.polygon,
      coffer: TRAY_CEILING_ROOM_TYPES.has(r.type) ? computeOptimalInscribedCoffer(r.id, group, r.polygon, r.type === 'living_dining' ? 500 : 440) : null,
    });
  }
  return zones;
}

export function resolveArchitecturalTrayCoffers(compiled: CompiledFloorPlan): ArchitecturalTrayCoffer[] {
  return buildCeilingZones(compiled).map((z) => z.coffer).filter((c): c is ArchitecturalTrayCoffer => c !== null);
}

export function getFirstPersonCeilingHeightAtM(compiled: CompiledFloorPlan, xM: number, zM: number): number {
  const xMm = xM * 1000, yMm = zM * 1000;
  for (const c of resolveArchitecturalTrayCoffers(compiled)) {
    if (Math.abs(xMm - c.cxMm) <= c.wMm * 0.5 - 55 && Math.abs(yMm - c.cyMm) <= c.hMm * 0.5 - 55) {
      return mm(FIRST_PERSON_CEILING_RECESS_TOP_MM);
    }
  }
  return mm(FIRST_PERSON_CEILING_UNDERSIDE_MM);
}

const RECESSED_CUTOUT_ASSET_IDS = new Set(['downlight_fixture', 'spotlight_fixture']);
const RECESSED_CUTOUT_RADIUS_M = 0.035;

function distPointToSeg2D(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax, vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

function minDistToPolygonEdgesMm(px: number, py: number, poly: ReadonlyArray<Vec2Mm>): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const d = distPointToSeg2D(px, py, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function pushCircularCutoutHole(shape: THREE.Shape, cx: number, cy: number, radiusM: number): void {
  const hole = new THREE.Path();
  hole.absarc(cx, cy, radiusM, 0, Math.PI * 2, true);
  shape.holes.push(hole);
}

function pushDeepBaffleDownlight(
  blackTrimParts: THREE.BufferGeometry[],
  lensParts: THREE.BufferGeometry[],
  haloParts: THREE.BufferGeometry[],
  xM: number,
  zM: number,
  soffitY: number
) {
  const pushCyl = (dst: THREE.BufferGeometry[], rt: number, rb: number, h: number, seg: number, dy: number) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg).translate(xM, soffitY + dy, zM);
    dst.push(normalizeGeometryForMerge(g, false)); g.dispose();
  };
  // Slim matte-obsidian recessed architectural trim ring + deep anti-glare inner baffle
  pushCyl(blackTrimParts, 0.044, 0.046, 0.0032, 20, -0.0016);
  pushCyl(blackTrimParts, 0.021, 0.035, 0.0045, 20, -0.0028);
  // Recessed warm COB core tucked cleanly inside the anti-glare cup
  pushCyl(lensParts, 0.017, 0.019, 0.0024, 16, -0.0044);
  // Restrained feathered warm optical soffit halo ring (faces downward, zero light leak in away mode)
  const halo = new THREE.PlaneGeometry(0.42, 0.42);
  halo.rotateX(Math.PI / 2);
  halo.translate(xM, soffitY - 0.0056, zM);
  haloParts.push(normalizeGeometryForMerge(halo, true));
  halo.dispose();
}

function traceClosedExteriorRoofPolygon(compiled: CompiledFloorPlan): Array<[number, number]> | null {
  const extWalls = compiled.spec.walls.filter((w) => w.type === 'exterior');
  if (extWalls.length < 3) return null;
  const samePt = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 25;
  const unused = extWalls.map((w) => ({ s: [w.start[0], w.start[1]] as [number, number], e: [w.end[0], w.end[1]] as [number, number] }));
  const first = unused.shift()!, ring: Array<[number, number]> = [first.s, first.e];
  let guard = 0;
  while (unused.length > 0 && guard++ < 64) {
    const tail = ring[ring.length - 1];
    const idx = unused.findIndex((u) => samePt(tail, u.s) || samePt(tail, u.e));
    if (idx < 0) break;
    const seg = unused.splice(idx, 1)[0];
    ring.push(samePt(tail, seg.s) ? seg.e : seg.s);
  }
  if (ring.length < 4 || !samePt(ring[0], ring[ring.length - 1])) return null;
  ring.pop();
  return ring;
}

function polyToShape(poly: ReadonlyArray<[number, number]>): THREE.Shape {
  const pts: Array<[number, number]> = poly.map(([x, y]) => [mm(x), -mm(y)]);
  if (signedArea2D(pts) < 0) pts.reverse();
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return s;
}

function pushExtruded(target: THREE.BufferGeometry[], shape: THREE.Shape, depth: number, curveSegments: number, yBottom: number, planarUv: boolean) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments }).rotateX(-Math.PI / 2).translate(0, yBottom, 0);
  if (planarUv) assignPlanarWorldUv(g);
  target.push(normalizeGeometryForMerge(g, planarUv));
  g.dispose();
}

export function createFirstPersonCeilingController(compiled: CompiledFloorPlan): FirstPersonCeilingController {
  const root = new THREE.Group();
  root.name = 'first_person_ceiling_root';
  root.visible = false;

  const zones = buildCeilingZones(compiled), indoorRooms = compiled.spec.rooms.filter(isIndoorRoom);
  const soffitBottomYM = mm(FIRST_PERSON_CEILING_UNDERSIDE_MM), recessTopYM = mm(FIRST_PERSON_CEILING_RECESS_TOP_MM);
  const recessDepthM = recessTopYM - soffitBottomYM;
  const interiorSlabDepthM = recessDepthM + Math.min(0.014, mm(FIRST_PERSON_CEILING_SLAB_THICKNESS_MM));
  // 留足 68mm 顶板空腔，确保内凹 2785mm 处嵌入式深杯筒射灯的 62mm 散热铝杯完全隐藏于顶板内部不穿顶
  const roofDeckBottomYM = Math.max(soffitBottomYM + interiorSlabDepthM + 0.001, recessTopYM + 0.068), roofDeckThickM = 0.024;

  const soffitParts: THREE.BufferGeometry[] = [], publicCofferParts: THREE.BufferGeometry[] = [], masterCofferParts: THREE.BufferGeometry[] = [];
  const blackTrimParts: THREE.BufferGeometry[] = [], publicGlowParts: THREE.BufferGeometry[] = [], masterGlowParts: THREE.BufferGeometry[] = [];
  const publicHaloParts: THREE.BufferGeometry[] = [], masterHaloParts: THREE.BufferGeometry[] = [];

  const pushRealLightHalo = (dst: THREE.BufferGeometry[], xM: number, zM: number, yM: number) => {
    const halo = new THREE.PlaneGeometry(0.44, 0.44);
    halo.rotateX(Math.PI / 2);
    halo.translate(xM, yM - 0.0045, zM);
    dst.push(normalizeGeometryForMerge(halo, true));
    halo.dispose();
  };

  const ceilingApPoints = compiled.resolvedItems.filter((it) => it.asset.id === 'wifi_ceiling_ap').map((it) => [it.xMm, it.yMm] as const);
  const realRecessedLightPoints = compiled.resolvedItems
    .filter((it) => RECESSED_CUTOUT_ASSET_IDS.has(it.asset.id) && it.spec.placement.mode !== 'wall_attach')
    .map((it) => [it.xMm, it.yMm] as const);
  const isClearOfAps = (xMm: number, yMm: number) =>
    ceilingApPoints.every(([ax, ay]) => Math.hypot(xMm - ax, yMm - ay) >= 340) &&
    realRecessedLightPoints.every(([lx, ly]) => Math.hypot(xMm - lx, yMm - ly) >= 340);

  const closedRoofPoly = traceClosedExteriorRoofPolygon(compiled);
  if (closedRoofPoly) pushExtruded(blackTrimParts, polyToShape(closedRoofPoly), roofDeckThickM + 0.008, 1, roofDeckBottomYM, false);

  for (const zone of zones) {
    const outerShape = polyToShape(zone.polygon);
    if (!closedRoofPoly) pushExtruded(blackTrimParts, outerShape, roofDeckThickM, 1, roofDeckBottomYM, false);

    if (zone.coffer) {
      const c = zone.coffer, cx = mm(c.cxMm), cy = -mm(c.cyMm), w = mm(c.wMm), h = mm(c.hMm), r = mm(c.radiusMm);
      outerShape.holes.push(createRoundedRectShape(cx, cy, w, h, r, true));
      // 为外圈平顶上的真实嵌入式筒/射灯开 70mm 圆形真实孔洞（完全藏于 95mm 白色装饰面环以内）
      const outerHoles: Array<[number, number]> = [];
      for (const [lxMm, lyMm] of realRecessedLightPoints) {
        if (!isPointInPolygon2D(lxMm, lyMm, zone.polygon)) continue;
        const inCofferBox = Math.abs(lxMm - c.cxMm) <= c.wMm * 0.5 + 48 && Math.abs(lyMm - c.cyMm) <= c.hMm * 0.5 + 48;
        if (inCofferBox) continue;
        if (minDistToPolygonEdgesMm(lxMm, lyMm, zone.polygon) < 48) continue;
        if (outerHoles.some(([hx, hy]) => Math.hypot(lxMm - hx, lyMm - hy) < 84)) continue;
        outerHoles.push([lxMm, lyMm]);
        pushCircularCutoutHole(outerShape, mm(lxMm), -mm(lyMm), RECESSED_CUTOUT_RADIUS_M);
        pushRealLightHalo(zone.group === 'master' ? masterHaloParts : publicHaloParts, mm(lxMm), mm(lyMm), soffitBottomYM);
      }
      pushExtruded(soffitParts, outerShape, interiorSlabDepthM, 12, soffitBottomYM, true);

      const lipOuter = createRoundedRectShape(cx, cy, w + 0.024, h + 0.024, r + 0.012, false);
      lipOuter.holes.push(createRoundedRectShape(cx, cy, Math.max(0.5, w - 0.104), Math.max(0.5, h - 0.104), Math.max(0.1, r - 0.052), true));
      pushExtruded(soffitParts, lipOuter, 0.02, 12, soffitBottomYM, true);

      const cofferBackShape = createRoundedRectShape(cx, cy, w + 0.08, h + 0.08, r + 0.03, false);
      const cofferCapShape = createRoundedRectShape(cx, mm(c.cyMm), w + 0.03, h + 0.03, r + 0.012, false);
      // 为内凹灯槽顶面上的真实嵌入式筒/射灯同步开孔，确保仰视时可见深黑防眩内杯与暖白 COB
      const cofferHoles: Array<[number, number]> = [];
      for (const [lxMm, lyMm] of realRecessedLightPoints) {
        if (Math.abs(lxMm - c.cxMm) > c.wMm * 0.5 - 65 || Math.abs(lyMm - c.cyMm) > c.hMm * 0.5 - 65) continue;
        if (cofferHoles.some(([hx, hy]) => Math.hypot(lxMm - hx, lyMm - hy) < 84)) continue;
        cofferHoles.push([lxMm, lyMm]);
        pushCircularCutoutHole(cofferBackShape, mm(lxMm), -mm(lyMm), RECESSED_CUTOUT_RADIUS_M);
        pushCircularCutoutHole(cofferCapShape, mm(lxMm), mm(lyMm), RECESSED_CUTOUT_RADIUS_M);
        pushRealLightHalo(zone.group === 'master' ? masterHaloParts : publicHaloParts, mm(lxMm), mm(lyMm), recessTopYM - 0.001);
      }
      pushExtruded(soffitParts, cofferBackShape, Math.max(0.012, interiorSlabDepthM - recessDepthM), 10, recessTopYM + 0.001, true);

      const capGeo = new THREE.ShapeGeometry(cofferCapShape, 12)
        .rotateX(Math.PI / 2).translate(0, recessTopYM - 0.001, 0);
      const capPos = capGeo.getAttribute('position'), capUv = new Float32Array(capPos.count * 2);
      const minX = cx - (w + 0.03) * 0.5, minZ = mm(c.cyMm) - (h + 0.03) * 0.5, spanX = w + 0.03, spanZ = h + 0.03;
      for (let i = 0; i < capPos.count; i++) { capUv[i * 2] = clamp((capPos.getX(i) - minX) / spanX, 0, 1); capUv[i * 2 + 1] = clamp((capPos.getZ(i) - minZ) / spanZ, 0, 1); }
      capGeo.setAttribute('uv', new THREE.BufferAttribute(capUv, 2));
      (zone.group === 'master' ? masterCofferParts : publicCofferParts).push(normalizeGeometryForMerge(capGeo, true));
      capGeo.dispose();

      const ledOuter = createRoundedRectShape(cx, cy, w - 0.008, h - 0.008, Math.max(0.08, r - 0.004), false);
      ledOuter.holes.push(createRoundedRectShape(cx, cy, Math.max(0.45, w - 0.068), Math.max(0.45, h - 0.068), Math.max(0.06, r - 0.034), true));
      const targetGlowParts = zone.group === 'master' ? masterGlowParts : publicGlowParts;
      pushExtruded(targetGlowParts, ledOuter, 0.016, 12, soffitBottomYM + 0.022, false);

      const hw = c.wMm * 0.5 + 180, hh = c.hMm * 0.5 + 180, cands: Array<[number, number]> = [];
      for (const f of c.wMm >= 5200 ? [-0.36, -0.12, 0.12, 0.36] : c.wMm >= 2600 ? [-0.28, 0.28] : [0]) {
        cands.push([c.cxMm + c.wMm * f, c.cyMm - hh], [c.cxMm + c.wMm * f, c.cyMm + hh]);
      }
      for (const f of c.hMm >= 5200 ? [-0.34, 0, 0.34] : c.hMm >= 2400 ? [-0.24, 0.24] : [0]) {
        cands.push([c.cxMm - hw, c.cyMm + c.hMm * f], [c.cxMm + hw, c.cyMm + c.hMm * f]);
      }
      const targetHaloParts = zone.group === 'master' ? masterHaloParts : publicHaloParts;
      for (const [dxMm, dyMm] of cands) {
        if (isPointInPolygon2D(dxMm, dyMm, zone.polygon) && isClearOfAps(dxMm, dyMm)) pushDeepBaffleDownlight(blackTrimParts, targetGlowParts, targetHaloParts, mm(dxMm), mm(dyMm), soffitBottomYM);
      }
    } else {
      const flatHoles: Array<[number, number]> = [];
      for (const [lxMm, lyMm] of realRecessedLightPoints) {
        if (!isPointInPolygon2D(lxMm, lyMm, zone.polygon)) continue;
        if (minDistToPolygonEdgesMm(lxMm, lyMm, zone.polygon) < 48) continue;
        if (flatHoles.some(([hx, hy]) => Math.hypot(lxMm - hx, lyMm - hy) < 84)) continue;
        flatHoles.push([lxMm, lyMm]);
        pushCircularCutoutHole(outerShape, mm(lxMm), -mm(lyMm), RECESSED_CUTOUT_RADIUS_M);
        pushRealLightHalo(zone.group === 'master' ? masterHaloParts : publicHaloParts, mm(lxMm), mm(lyMm), soffitBottomYM);
      }
      pushExtruded(soffitParts, outerShape, interiorSlabDepthM, flatHoles.length > 0 ? 12 : 1, soffitBottomYM, true);
      if (DOWNLIGHT_ROOM_TYPES.has(zone.type)) {
        const b = computePolygonBounds2D(zone.polygon), cxMm = (b.minX + b.maxX) * 0.5, cyMm = (b.minY + b.maxY) * 0.5;
        const spanX = b.maxX - b.minX, spanY = b.maxY - b.minY, spread = clamp(Math.max(spanX, spanY) * 0.24, 380, 1250);
        const pts: Array<[number, number]> = Math.max(spanX, spanY) >= 1800
          ? (spanX >= spanY ? [[cxMm - spread, cyMm], [cxMm + spread, cyMm]] : [[cxMm, cyMm - spread], [cxMm, cyMm + spread]]) : [[cxMm, cyMm]];
        for (const [dxMm, dyMm] of pts) if (isPointInPolygon2D(dxMm, dyMm, zone.polygon) && isClearOfAps(dxMm, dyMm)) pushDeepBaffleDownlight(blackTrimParts, publicGlowParts, publicHaloParts, mm(dxMm), mm(dyMm), soffitBottomYM);
      }
    }
  }

  // Wall top seals + exterior anodized aluminum parapet coping
  const isIndoor = (xMm: number, yMm: number) => indoorRooms.some((r) => isPointInPolygon2D(xMm, yMm, r.polygon));
  const pushWallBox = (dst: THREE.BufferGeometry[], sx: number, sy: number, sz: number, tx: number, ty: number, tz: number, rotY: THREE.Matrix4, uv: boolean) => {
    const b = new THREE.BoxGeometry(sx, sy, sz);
    b.applyMatrix4(new THREE.Matrix4().multiplyMatrices(new THREE.Matrix4().makeTranslation(tx, ty, tz), rotY));
    if (uv) assignPlanarWorldUv(b);
    dst.push(normalizeGeometryForMerge(b, uv));
    b.dispose();
  };

  for (const wall of compiled.spec.walls) {
    if (wall.type === 'half' || (wall.height !== undefined && wall.height < 2400)) continue;
    const geo = getWallGeometry(wall, compiled.standards);
    if (geo.length < 60) continue;
    const [midX, midY] = geo.mid, probe = Math.max(180, geo.thickness * 0.75 + 100);
    const rIn = isIndoor(midX + geo.normalRight[0] * probe, midY + geo.normalRight[1] * probe);
    const lIn = isIndoor(midX + geo.normalLeft[0] * probe, midY + geo.normalLeft[1] * probe);
    if (!rIn && !lIn) continue;
    const isExt = wall.type === 'exterior', sealD = interiorSlabDepthM + 0.003, rotY = new THREE.Matrix4().makeRotationY(geo.rotationY);
    if (isExt) {
      const inN = rIn ? geo.normalRight : geo.normalLeft;
      pushWallBox(soffitParts, mm(geo.length + 40), sealD, mm(geo.thickness * 0.5 + 80), mm(midX + inN[0] * 40), soffitBottomYM - 0.003 + sealD * 0.5, mm(midY + inN[1] * 40), rotY, true);
    } else {
      pushWallBox(soffitParts, mm(geo.length + 104), sealD, mm(geo.thickness + 104), mm(midX), soffitBottomYM - 0.003 + sealD * 0.5, mm(midY), rotY, true);
    }
    if (!closedRoofPoly) pushWallBox(blackTrimParts, mm(geo.length + 104), roofDeckThickM, mm(geo.thickness + 104), mm(midX), roofDeckBottomYM + roofDeckThickM * 0.5, mm(midY), rotY, false);
    if (isExt) {
      const copingBottomYM = soffitBottomYM + interiorSlabDepthM - 0.034;
      const copingTopYM = roofDeckBottomYM + roofDeckThickM + 0.022;
      const copingH = copingTopYM - copingBottomYM;
      pushWallBox(blackTrimParts, mm(geo.length + 136), copingH, mm(geo.thickness + 128), mm(midX), copingBottomYM + copingH * 0.5, mm(midY), rotY, false);
    }
  }

  const gypsumTex = getGypsumPlasterCeilingTexture(), cofferWashTex = getRecessedCofferWashTexture(), cupHaloTex = getDownlightCupHaloTexture();
  const soffitMat = new THREE.MeshStandardMaterial({ color: 0xebe6df, ...(gypsumTex ? { map: gypsumTex } : {}), emissive: new THREE.Color(0xffe9cd), emissiveIntensity: 0.16, roughness: 0.92, metalness: 0.01, envMapIntensity: 0.3 });
  const makeCofferMat = () => new THREE.MeshStandardMaterial({ color: 0xf9f3e8, ...(cofferWashTex ? { map: cofferWashTex, emissiveMap: cofferWashTex } : {}), emissive: new THREE.Color(0xffd8a2), emissiveIntensity: 0.62, roughness: 0.88, metalness: 0.01, envMapIntensity: 0.34 });
  const publicCofferMat = makeCofferMat(), masterCofferMat = makeCofferMat();
  const blackTrimMat = new THREE.MeshStandardMaterial({ color: 0x202227, roughness: 0.56, metalness: 0.34, envMapIntensity: 0.42 });
  const makeGlowMat = () => new THREE.MeshStandardMaterial({ color: 0xfff3dc, emissive: new THREE.Color(0xffce82), emissiveIntensity: 1.85, roughness: 0.24, metalness: 0, toneMapped: false });
  const publicGlowMat = makeGlowMat(), masterGlowMat = makeGlowMat();
  const makeHaloMat = () => new THREE.MeshBasicMaterial({
    color: 0xffd596, ...(cupHaloTex ? { map: cupHaloTex } : {}), transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const publicHaloMat = makeHaloMat(), masterHaloMat = makeHaloMat();

  const ownedGeos: THREE.BufferGeometry[] = [];
  const addMergedMesh = (parts: THREE.BufferGeometry[], mat: THREE.Material, name: string, receiveShadow = true, renderOrder = 2, parent: THREE.Object3D = root) => {
    if (parts.length === 0) return null;
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return null;
    ownedGeos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name; mesh.castShadow = false; mesh.receiveShadow = receiveShadow; mesh.renderOrder = renderOrder; mesh.raycast = () => {};
    parent.add(mesh);
    return mesh;
  };

  addMergedMesh(soffitParts, soffitMat, 'first_person_indoor_ceiling');
  addMergedMesh(publicCofferParts, publicCofferMat, 'first_person_coffer_public');
  addMergedMesh(masterCofferParts, masterCofferMat, 'first_person_coffer_master');
  addMergedMesh(blackTrimParts, blackTrimMat, 'first_person_ceiling_black_trim', false, 3);
  const publicGlowMesh = addMergedMesh(publicGlowParts, publicGlowMat, 'first_person_tray_cove_glow', false, 3);
  const masterGlowMesh = addMergedMesh(masterGlowParts, masterGlowMat, 'first_person_master_cove_glow', false, 3);
  // Attach merged soffit cup halos under their respective glow meshes so ceiling.root stays <= 6 children & inherits away-mode visibility automatically
  const publicHaloMesh = publicGlowMesh ? addMergedMesh(publicHaloParts, publicHaloMat, 'first_person_public_cup_halos', false, 4, publicGlowMesh) : (publicHaloParts.forEach((p) => p.dispose()), null);
  const masterHaloMesh = masterGlowMesh ? addMergedMesh(masterHaloParts, masterHaloMat, 'first_person_master_cup_halos', false, 4, masterGlowMesh) : (masterHaloParts.forEach((p) => p.dispose()), null);

  root.updateMatrixWorld(true);
  root.traverse((o) => { o.matrixAutoUpdate = false; });

  let active = false, currentTheme: StudioTheme | null = null, lastSmartRef: SmartHomeState | null = null, lastSmartTheme: StudioTheme | null = null;
  const updateTheme = (theme: StudioTheme) => {
    if (theme === currentTheme) return;
    currentTheme = theme;
    soffitMat.color.setHex(theme === 'night' ? 0xe4dfd7 : theme === 'sunset' ? 0xf0e9df : 0xf7f4ef);
    soffitMat.envMapIntensity = theme === 'night' ? 0.28 : theme === 'sunset' ? 0.38 : 0.5;
  };
  const applyZoneLighting = (
    cofferMat: THREE.MeshStandardMaterial,
    glowMesh: THREE.Mesh | null,
    glowMat: THREE.MeshStandardMaterial,
    haloMesh: THREE.Mesh | null,
    haloMat: THREE.MeshBasicMaterial,
    mainFrac: number,
    coveFrac: number
  ) => {
    const combined = clamp(Math.max(mainFrac * 0.92, coveFrac * 0.85), 0, 1), isDay = currentTheme !== 'night';
    if (combined > 0.04) {
      const dim = mainFrac < 0.12 && coveFrac > 0.04;
      cofferMat.color.setHex(dim ? 0xcac6bf : 0xf4eee4);
      cofferMat.emissive.setHex(dim ? 0xeecda0 : 0xffd9a4);
      // Issue #781: Rich multi-tier warm cove wash contrast (luminous perimeter lip -> softly shaded mineral coffer center)
      cofferMat.emissiveIntensity = isDay ? 0.4 + combined * 0.24 : dim ? 0.2 + coveFrac * 0.24 : 0.26 + combined * 0.48;
      if (glowMesh) { glowMesh.visible = true; glowMat.emissiveIntensity = dim ? 0.52 + coveFrac * 0.78 : 0.95 + combined * 1.45; glowMat.color.setHex(dim ? 0xffd79e : 0xfff5e0); }
      if (haloMesh) {
        const haloLevel = clamp(mainFrac, 0, 1);
        haloMesh.visible = haloLevel > 0.06;
        haloMat.opacity = haloLevel > 0.06 ? clamp((isDay ? 0.12 : 0.22) + haloLevel * (isDay ? 0.2 : 0.42), 0, 0.64) : 0;
        haloMat.color.setHex(dim ? 0xffc982 : 0xffd79a);
      }
    } else {
      cofferMat.color.setHex(isDay ? 0xe5e0d8 : 0x908e8a); cofferMat.emissive.setHex(0xd8d1c7); cofferMat.emissiveIntensity = isDay ? 0.28 : 0.012;
      if (glowMesh) glowMesh.visible = false;
      if (haloMesh) { haloMesh.visible = false; haloMat.opacity = 0; }
    }
  };
  const updateSmartState = (state: SmartHomeState) => {
    if (state === lastSmartRef && currentTheme === lastSmartTheme) return;
    lastSmartRef = state; lastSmartTheme = currentTheme;
    const cove = state.lightStrips.find((s) => s.zone === 'ceiling_cove');
    const coveFrac = cove?.on ? clamp(cove.brightness / 100, 0, 1) : 0;
    let publicMax = 0, masterMax = 0;
    for (const l of state.lights) {
      if (!l.on || l.brightness <= 8) continue;
      const lvl = clamp(l.brightness / 100, 0, 1);
      if (l.roomId.includes('master')) masterMax = Math.max(masterMax, lvl);
      else publicMax = Math.max(publicMax, lvl);
    }
    applyZoneLighting(publicCofferMat, publicGlowMesh, publicGlowMat, publicHaloMesh, publicHaloMat, publicMax, coveFrac);
    applyZoneLighting(masterCofferMat, masterGlowMesh, masterGlowMat, masterHaloMesh, masterHaloMat, masterMax, coveFrac);
    const overallLit = Math.max(publicMax, masterMax), isDay = currentTheme !== 'night';
    if (overallLit > 0.08) { soffitMat.emissive.setHex(0xffe8cb); soffitMat.emissiveIntensity = isDay ? 0.28 : 0.08 + overallLit * 0.12; }
    else if (coveFrac > 0.06) { soffitMat.emissive.setHex(0xe8dfd3); soffitMat.emissiveIntensity = isDay ? 0.24 : 0.04 + coveFrac * 0.06; }
    else { soffitMat.emissive.setHex(0xc8c4be); soffitMat.emissiveIntensity = isDay ? 0.2 : 0.01; }
  };

  return {
    root, setActive(next) { active = next; root.visible = next; }, updateTheme, updateSmartState, isActive: () => active,
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of [soffitMat, publicCofferMat, masterCofferMat, blackTrimMat, publicGlowMat, masterGlowMat, publicHaloMat, masterHaloMat]) m.dispose();
      root.clear();
    },
  };
}

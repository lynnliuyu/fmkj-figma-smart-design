import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mm } from '../core/geometryUtils';
import { getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, RoomSpec, RoomType, StudioTheme, Vec2Mm } from '../core/types';
import { getGypsumPlasterCeilingTexture, getRecessedCofferWashTexture } from './luxuryPbrMaterials';
import type { SmartHomeState } from './smartHomeTypes';

/** 室外露天空间绝不加吊顶，保留自然星空与天光 */
const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);
/** 添加五星酒店贴墙一体化边吊 + 内凹圆角回字形灯槽的核心居室类型 */
const TRAY_CEILING_ROOM_TYPES = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom']);
/** 在平顶/边吊区域布置精致深杯防眩黑框筒灯的空间类型 */
const DOWNLIGHT_ROOM_TYPES = new Set<RoomType>([
  'entry',
  'hallway',
  'kitchen',
  'living',
  'living_dining',
  'dining',
  'master_bedroom',
  'bedroom',
  'study',
]);

/** 贴墙一体化边吊及平顶底面高度（2665mm，让 2680mm 全高墙体稳稳嵌入 15mm，零缝隙穿帮） */
export const FIRST_PERSON_CEILING_UNDERSIDE_MM = 2665;
/** 向上内凹圆角回字形灯槽主顶面高度（2785mm，形成真实 120mm 建筑级内凹跌级层次） */
export const FIRST_PERSON_CEILING_RECESS_TOP_MM = 2785;
/** 上方结构封顶板厚（84mm），确保顶部完全密闭不漏天光 */
export const FIRST_PERSON_CEILING_SLAB_THICKNESS_MM = 84;
/** 边吊与内凹主顶之间的跌级高差（120mm） */
export const FIRST_PERSON_TRAY_DROP_MM =
  FIRST_PERSON_CEILING_RECESS_TOP_MM - FIRST_PERSON_CEILING_UNDERSIDE_MM;
/** 第一人称模式下将俯视无主灯组对齐至 2665mm 贴墙边吊平面（同时在第一人称下隐藏半透 CAD 轨道，改由建筑深杯防眩筒灯接管） */
export const FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M = -0.115;

export type CeilingZoneGroup = 'public' | 'master';

export interface ArchitecturalTrayCoffer {
  zoneId: string;
  group: CeilingZoneGroup;
  cxMm: number;
  cyMm: number;
  wMm: number;
  hMm: number;
  radiusMm: number;
}

export interface FirstPersonCeilingController {
  root: THREE.Group;
  setActive: (active: boolean) => void;
  updateTheme: (theme: StudioTheme) => void;
  updateSmartState: (state: SmartHomeState) => void;
  isActive: () => boolean;
  dispose: () => void;
}

interface CeilingZone {
  id: string;
  type: RoomType;
  group: CeilingZoneGroup;
  polygon: Vec2Mm[];
  coffer: ArchitecturalTrayCoffer | null;
}

function isIndoorRoom(room: RoomSpec): boolean {
  return !OUTDOOR_ROOM_TYPES.has(room.type) && room.polygon.length >= 3;
}

function pointInPolygon2D(x: number, y: number, poly: ReadonlyArray<Vec2Mm>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersects = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function signedArea2D(pts: ReadonlyArray<[number, number]>): number {
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
  }
  return area * 0.5;
}

function normalizeGeometryForMerge(
  raw: THREE.BufferGeometry,
  keepUv: boolean,
): THREE.BufferGeometry {
  const nonIndexed = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  if (keepUv && !nonIndexed.getAttribute('uv')) {
    const pos = nonIndexed.getAttribute('position');
    const uvArr = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvArr[i * 2] = pos.getX(i) * 0.35;
      uvArr[i * 2 + 1] = pos.getZ(i) * 0.35;
    }
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  }
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && !(keepUv && attrName === 'uv')) {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  return nonIndexed;
}

function assignPlanarWorldUv(geo: THREE.BufferGeometry, scale = 0.28): void {
  const pos = geo.getAttribute('position');
  const uvArr = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvArr[i * 2] = pos.getX(i) * scale;
    uvArr[i * 2 + 1] = pos.getZ(i) * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
}

function createRoundedRectShape(
  cx: number,
  cy: number,
  w: number,
  h: number,
  rRaw: number,
  clockwise: boolean,
): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = Math.min(rRaw, hw * 0.42, hh * 0.42);
  const shape = new THREE.Shape();
  if (!clockwise) {
    // 逆时针（CCW）：用于外轮廓
    shape.moveTo(cx - hw + r, cy - hh);
    shape.lineTo(cx + hw - r, cy - hh);
    shape.quadraticCurveTo(cx + hw, cy - hh, cx + hw, cy - hh + r);
    shape.lineTo(cx + hw, cy + hh - r);
    shape.quadraticCurveTo(cx + hw, cy + hh, cx + hw - r, cy + hh);
    shape.lineTo(cx - hw + r, cy + hh);
    shape.quadraticCurveTo(cx - hw, cy + hh, cx - hw, cy + hh - r);
    shape.lineTo(cx - hw, cy - hh + r);
    shape.quadraticCurveTo(cx - hw, cy - hh, cx - hw + r, cy - hh);
  } else {
    // 顺时针（CW）：用于外轮廓内挖洞
    shape.moveTo(cx - hw + r, cy - hh);
    shape.quadraticCurveTo(cx - hw, cy - hh, cx - hw, cy - hh + r);
    shape.lineTo(cx - hw, cy + hh - r);
    shape.quadraticCurveTo(cx - hw, cy + hh, cx - hw + r, cy + hh);
    shape.lineTo(cx + hw - r, cy + hh);
    shape.quadraticCurveTo(cx + hw, cy + hh, cx + hw, cy + hh - r);
    shape.lineTo(cx + hw, cy - hh + r);
    shape.quadraticCurveTo(cx + hw, cy - hh, cx + hw - r, cy - hh);
    shape.lineTo(cx - hw + r, cy - hh);
  }
  return shape;
}

function isRectStrictlyInsidePolygon(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  poly: ReadonlyArray<Vec2Mm>,
): boolean {
  if (x1 - x0 < 1200 || y1 - y0 < 1200) return false;
  // 5×5 网格采样验证矩形完全落于房间多边形内部（可靠避开 L 形缺口）
  for (let ix = 0; ix <= 4; ix++) {
    const px = x0 + ((x1 - x0) * ix) / 4;
    for (let iy = 0; iy <= 4; iy++) {
      const py = y0 + ((y1 - y0) * iy) / 4;
      if (!pointInPolygon2D(px, py, poly)) return false;
    }
  }
  return true;
}

/**
 * 在可能为 L 形的房间多边形内求解最大安全对齐内凹矩形框，确保四周留出 440–520mm 贴墙一体化边吊。
 */
function computeOptimalInscribedCoffer(
  zoneId: string,
  group: CeilingZoneGroup,
  poly: ReadonlyArray<Vec2Mm>,
  marginMm: number,
): ArchitecturalTrayCoffer | null {
  const xs = Array.from(new Set(poly.map((p) => p[0]))).sort((a, b) => a - b);
  const ys = Array.from(new Set(poly.map((p) => p[1]))).sort((a, b) => a - b);
  let best: { x0: number; y0: number; x1: number; y1: number; area: number } | null = null;

  for (let i = 0; i < xs.length; i++) {
    for (let j = i + 1; j < xs.length; j++) {
      const x0 = xs[i] + marginMm;
      const x1 = xs[j] - marginMm;
      if (x1 - x0 < 1500) continue;
      for (let k = 0; k < ys.length; k++) {
        for (let m = k + 1; m < ys.length; m++) {
          const y0 = ys[k] + marginMm;
          const y1 = ys[m] - marginMm;
          if (y1 - y0 < 1500) continue;
          const area = (x1 - x0) * (y1 - y0);
          if (best && area <= best.area) continue;
          if (isRectStrictlyInsidePolygon(x0, y0, x1, y1, poly)) {
            best = { x0, y0, x1, y1, area };
          }
        }
      }
    }
  }

  if (!best) return null;
  const wMm = best.x1 - best.x0;
  const hMm = best.y1 - best.y0;
  const radiusMm = clamp(Math.min(wMm, hMm) * 0.11, 180, 300);
  return {
    zoneId,
    group,
    cxMm: (best.x0 + best.x1) * 0.5,
    cyMm: (best.y0 + best.y1) * 0.5,
    wMm,
    hMm,
    radiusMm,
  };
}

/**
 * 若餐厅与客厅沿公共无墙边界敞开相连（如 110㎡ 客餐一体），合并为同一建筑吊顶分区，
 * 彻底杜绝两个孤立吊顶之间出现断层暗缝。
 */
function tryMergeOpenLivingDiningPolygon(
  dining: RoomSpec,
  living: RoomSpec,
  compiled: CompiledFloorPlan,
): Vec2Mm[] | null {
  const getBounds = (poly: ReadonlyArray<Vec2Mm>) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return { minX, maxX, minY, maxY };
  };

  const bD = getBounds(dining.polygon);
  const bL = getBounds(living.polygon);

  // 检查是否存在竖向公共边（如 110㎡ dining maxX === living minX === 6700）
  const sharedVertical = Math.abs(bD.maxX - bL.minX) < 30 || Math.abs(bL.maxX - bD.minX) < 30;
  if (!sharedVertical) return null;
  const splitX = Math.abs(bD.maxX - bL.minX) < 30 ? bD.maxX : bL.maxX;
  const overlapY0 = Math.max(bD.minY, bL.minY);
  const overlapY1 = Math.min(bD.maxY, bL.maxY);
  if (overlapY1 - overlapY0 < 1800) return null;

  // 若公共边上有全高墙完全隔断，则不合并
  const blockedByFullWall = compiled.spec.walls.some((w) => {
    if (w.type === 'half' || (w.height !== undefined && w.height < 2200)) return false;
    const isVert = Math.abs(w.start[0] - splitX) < 120 && Math.abs(w.end[0] - splitX) < 120;
    if (!isVert) return false;
    const wy0 = Math.min(w.start[1], w.end[1]);
    const wy1 = Math.max(w.start[1], w.end[1]);
    return Math.min(wy1, overlapY1) - Math.max(wy0, overlapY0) > 1200;
  });
  if (blockedByFullWall) return null;

  // 找到左侧与右侧房间并沿共享边无缝拼接外框（保持正交多边形无自交）
  const left = bD.maxX <= bL.minX + 30 ? dining : living;
  const right = left === dining ? living : dining;
  const leftPoly = left.polygon;
  const rightPoly = right.polygon;

  // 确认 rightPoly 是以 splitX 为左边界的简洁矩形
  const rBounds = getBounds(rightPoly);
  const rightIsRect = rightPoly.length === 4;
  if (!rightIsRect) return null;

  const out: Vec2Mm[] = [];
  for (let i = 0; i < leftPoly.length; i++) {
    const a = leftPoly[i];
    const b = leftPoly[(i + 1) % leftPoly.length];
    const onSharedEdge =
      Math.abs(a[0] - splitX) < 30 &&
      Math.abs(b[0] - splitX) < 30 &&
      Math.abs(Math.min(a[1], b[1]) - rBounds.minY) < 40 &&
      Math.abs(Math.max(a[1], b[1]) - rBounds.maxY) < 40;
    if (onSharedEdge) {
      // 用右侧房间的三边替换原共享竖边
      const topFirst = a[1] < b[1];
      out.push(
        [rBounds.maxX, topFirst ? rBounds.minY : rBounds.maxY],
        [rBounds.maxX, topFirst ? rBounds.maxY : rBounds.minY],
      );
    } else {
      out.push(a);
    }
  }
  return out.length >= 4 ? out : null;
}

function buildCeilingZones(compiled: CompiledFloorPlan): CeilingZone[] {
  const indoorRooms = compiled.spec.rooms.filter(isIndoorRoom);
  const consumed = new Set<string>();
  const zones: CeilingZone[] = [];

  const living = indoorRooms.find((r) => r.type === 'living');
  const dining = indoorRooms.find((r) => r.type === 'dining');
  if (living && dining) {
    const mergedPoly = tryMergeOpenLivingDiningPolygon(dining, living, compiled);
    if (mergedPoly) {
      consumed.add(living.id);
      consumed.add(dining.id);
      const coffer = computeOptimalInscribedCoffer('unified_living_dining', 'public', mergedPoly, 440);
      zones.push({
        id: 'unified_living_dining',
        type: 'living_dining',
        group: 'public',
        polygon: mergedPoly,
        coffer,
      });
    }
  }

  for (const room of indoorRooms) {
    if (consumed.has(room.id)) continue;
    const group: CeilingZoneGroup = room.type === 'master_bedroom' ? 'master' : 'public';
    const marginMm = room.type === 'living_dining' ? 500 : 440;
    const coffer = TRAY_CEILING_ROOM_TYPES.has(room.type)
      ? computeOptimalInscribedCoffer(room.id, group, room.polygon, marginMm)
      : null;
    zones.push({
      id: room.id,
      type: room.type,
      group,
      polygon: room.polygon,
      coffer,
    });
  }

  return zones;
}

/** 导出给灯具锚定与自动化单测使用的全部内凹跌级灯槽规格 */
export function resolveArchitecturalTrayCoffers(
  compiled: CompiledFloorPlan,
): ArchitecturalTrayCoffer[] {
  return buildCeilingZones(compiled)
    .map((z) => z.coffer)
    .filter((c): c is ArchitecturalTrayCoffer => c !== null);
}

/**
 * 返回第一人称模式下任意世界坐标 (xM, zM) 上方真实吊顶底面高度（米）：
 * - 位于内凹圆角灯槽内部时返回 2.785m（内凹主顶面）；
 * - 位于贴墙边吊或平顶区域时返回 2.665m（边吊底面）；
 * 供主卧吊灯与餐厅飞碟吊灯精准垂直穿入顶面零悬浮。
 */
export function getFirstPersonCeilingHeightAtM(
  compiled: CompiledFloorPlan,
  xM: number,
  zM: number,
): number {
  const xMm = xM * 1000;
  const yMm = zM * 1000;
  for (const c of resolveArchitecturalTrayCoffers(compiled)) {
    const hw = c.wMm * 0.5 - 55;
    const hh = c.hMm * 0.5 - 55;
    if (Math.abs(xMm - c.cxMm) <= hw && Math.abs(yMm - c.cyMm) <= hh) {
      return mm(FIRST_PERSON_CEILING_RECESS_TOP_MM);
    }
  }
  return mm(FIRST_PERSON_CEILING_UNDERSIDE_MM);
}

/** 推入单颗精致深杯防眩黑框筒灯（紧贴 2665mm 边吊/平顶底面，0 悬浮） */
function pushDeepBaffleDownlight(
  blackTrimParts: THREE.BufferGeometry[],
  lensParts: THREE.BufferGeometry[],
  xM: number,
  zM: number,
  soffitBottomYM: number,
): void {
  // 极窄哑黑外框收口环（紧贴石膏顶面，微下凸 5mm 形成精致建筑阴影阶）
  const bezel = new THREE.CylinderGeometry(0.043, 0.045, 0.005, 16);
  bezel.translate(xM, soffitBottomYM - 0.0025, zM);
  blackTrimParts.push(normalizeGeometryForMerge(bezel, false));
  bezel.dispose();

  // 深杯防眩哑黑内杯收口（锥形深口视觉）
  const baffleRing = new THREE.CylinderGeometry(0.023, 0.036, 0.008, 16);
  baffleRing.translate(xM, soffitBottomYM - 0.0055, zM);
  blackTrimParts.push(normalizeGeometryForMerge(baffleRing, false));
  baffleRing.dispose();

  // 深嵌防眩暖白 2700K 光学微镜（位于黑杯正中，温柔点亮不刺眼）
  const lens = new THREE.CylinderGeometry(0.018, 0.018, 0.003, 14);
  lens.translate(xM, soffitBottomYM - 0.009, zM);
  lensParts.push(normalizeGeometryForMerge(lens, false));
  lens.dispose();
}

function traceClosedExteriorRoofPolygon(
  compiled: CompiledFloorPlan,
): Array<[number, number]> | null {
  const extWalls = compiled.spec.walls.filter((w) => w.type === 'exterior');
  if (extWalls.length < 3) return null;
  const eps = 25;
  const samePt = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= eps;

  const unused = extWalls.map((w) => ({
    s: [w.start[0], w.start[1]] as [number, number],
    e: [w.end[0], w.end[1]] as [number, number],
  }));
  const first = unused.shift()!;
  const ring: Array<[number, number]> = [first.s, first.e];
  let guard = 0;
  while (unused.length > 0 && guard++ < 64) {
    const tail = ring[ring.length - 1];
    let matched = -1;
    let flip = false;
    for (let i = 0; i < unused.length; i++) {
      if (samePt(tail, unused[i].s)) {
        matched = i;
        flip = false;
        break;
      }
      if (samePt(tail, unused[i].e)) {
        matched = i;
        flip = true;
        break;
      }
    }
    if (matched < 0) break;
    const seg = unused.splice(matched, 1)[0];
    ring.push(flip ? seg.s : seg.e);
  }
  if (ring.length < 4 || !samePt(ring[0], ring[ring.length - 1])) return null;
  ring.pop();
  return ring;
}

/**
 * 第一人称建筑级「贴墙一体化边吊 + 内凹圆角回字形反光灯槽 + 深杯防眩黑框筒灯」控制器（Issue #677）：
 * - 俯视/轴测模式下 `root.visible = false`（Draw Call 净增 0）；
 * - 摒弃浮空外凸煎饼块：所有边吊无缝贴合 2680mm 全高墙顶并配 8mm 墙顶悬浮阴影缝，
 *   核心居室（客餐一体、主卧）向上内凹 120mm 形成纯净圆角回字形暗藏 2700K 洗顶灯槽；
 * - 全部几何按材质静态合批（仅 6 Draw Calls），零重型后处理，稳守 60.0 fps。
 */
export function createFirstPersonCeilingController(
  compiled: CompiledFloorPlan,
): FirstPersonCeilingController {
  const root = new THREE.Group();
  root.name = 'first_person_ceiling_root';
  root.visible = false;

  const zones = buildCeilingZones(compiled);
  const indoorRooms = compiled.spec.rooms.filter(isIndoorRoom);
  const soffitBottomYM = mm(FIRST_PERSON_CEILING_UNDERSIDE_MM);
  const recessTopYM = mm(FIRST_PERSON_CEILING_RECESS_TOP_MM);
  const recessDepthM = recessTopYM - soffitBottomYM;
  // 石膏吊顶实体厚度收束在 2.800m 建筑檐口线内，屋顶外侧由深色建筑铝板压顶与暗灰平屋面盖板整体包覆（消除 Act1 外墙顶裸白板）
  const interiorSlabDepthM = recessDepthM + Math.min(0.014, mm(FIRST_PERSON_CEILING_SLAB_THICKNESS_MM));
  const roofDeckBottomYM = soffitBottomYM + interiorSlabDepthM + 0.001;
  const roofDeckThickM = 0.024;

  const soffitParts: THREE.BufferGeometry[] = [];
  const publicCofferParts: THREE.BufferGeometry[] = [];
  const masterCofferParts: THREE.BufferGeometry[] = [];
  const blackTrimParts: THREE.BufferGeometry[] = [];
  const publicGlowParts: THREE.BufferGeometry[] = [];
  const masterGlowParts: THREE.BufferGeometry[] = [];

  // 收集所有吸顶 Wi-Fi AP 坐标，确保筒灯主动避让不碰撞
  const ceilingApPoints = compiled.resolvedItems
    .filter((it) => it.asset.id === 'wifi_ceiling_ap')
    .map((it) => [it.xMm, it.yMm] as const);

  const isClearOfCeilingAps = (xMm: number, yMm: number): boolean =>
    ceilingApPoints.every(([ax, ay]) => Math.hypot(xMm - ax, yMm - ay) >= 340);

  // 若外墙形成完整闭合轮廓，生成整块 100% 严密深灰平屋面盖板（杜绝房间缝隙在 Act1 俯冲屋顶漏光/漏缝）
  const closedRoofPoly = traceClosedExteriorRoofPolygon(compiled);
  if (closedRoofPoly) {
    const roofPts2d: Array<[number, number]> = closedRoofPoly.map(([x, y]) => [mm(x), -mm(y)]);
    if (signedArea2D(roofPts2d) < 0) roofPts2d.reverse();
    const roofShape = new THREE.Shape();
    roofPts2d.forEach(([x, y], idx) => {
      if (idx === 0) roofShape.moveTo(x, y);
      else roofShape.lineTo(x, y);
    });
    roofShape.closePath();
    const unifiedRoofGeo = new THREE.ExtrudeGeometry(roofShape, {
      depth: roofDeckThickM + 0.008,
      bevelEnabled: false,
      curveSegments: 1,
    });
    unifiedRoofGeo.rotateX(-Math.PI / 2);
    unifiedRoofGeo.translate(0, roofDeckBottomYM, 0);
    blackTrimParts.push(normalizeGeometryForMerge(unifiedRoofGeo, false));
    unifiedRoofGeo.dispose();
  }

  // =========================================================================
  // 1. 贴墙一体化边吊（含内凹圆角挖空与藏光反光托檐）+ 内凹主顶板 + 2700K 隐形灯槽
  // =========================================================================
  for (const zone of zones) {
    const pts2d: Array<[number, number]> = zone.polygon.map(([x, y]) => [mm(x), -mm(y)]);
    if (signedArea2D(pts2d) < 0) pts2d.reverse();

    const outerShape = new THREE.Shape();
    pts2d.forEach(([x, y], idx) => {
      if (idx === 0) outerShape.moveTo(x, y);
      else outerShape.lineTo(x, y);
    });
    outerShape.closePath();

    // 若未能提取闭合外墙环，回退按房间分片补齐屋面盖板
    if (!closedRoofPoly) {
      const roofCapGeo = new THREE.ExtrudeGeometry(outerShape, {
        depth: roofDeckThickM,
        bevelEnabled: false,
        curveSegments: 1,
      });
      roofCapGeo.rotateX(-Math.PI / 2);
      roofCapGeo.translate(0, roofDeckBottomYM, 0);
      blackTrimParts.push(normalizeGeometryForMerge(roofCapGeo, false));
      roofCapGeo.dispose();
    }

    if (zone.coffer) {
      const c = zone.coffer;
      const cx = mm(c.cxMm);
      const cy = -mm(c.cyMm);
      const w = mm(c.wMm);
      const h = mm(c.hMm);
      const r = mm(c.radiusMm);

      // 1a. 在边吊外轮廓内精准挖出顺时针（CW）圆角洞口，形成 100% 贴墙无缝一体化边吊
      outerShape.holes.push(createRoundedRectShape(cx, cy, w, h, r, true));
      const soffitGeo = new THREE.ExtrudeGeometry(outerShape, {
        depth: interiorSlabDepthM,
        bevelEnabled: false,
        curveSegments: 12,
      });
      soffitGeo.rotateX(-Math.PI / 2);
      soffitGeo.translate(0, soffitBottomYM, 0);
      assignPlanarWorldUv(soffitGeo);
      soffitParts.push(normalizeGeometryForMerge(soffitGeo, true));
      soffitGeo.dispose();

      // 1b. 内凹藏光反光托檐（从 2665mm 边吊底口向内延伸 52mm、厚 20mm，彻底隐藏灯带只见柔和洗顶光）
      const lipOuter = createRoundedRectShape(cx, cy, w + 0.024, h + 0.024, r + 0.012, false);
      const lipInner = createRoundedRectShape(
        cx,
        cy,
        Math.max(0.5, w - 0.104),
        Math.max(0.5, h - 0.104),
        Math.max(0.1, r - 0.052),
        true,
      );
      lipOuter.holes.push(lipInner);
      const lipGeo = new THREE.ExtrudeGeometry(lipOuter, {
        depth: 0.02,
        bevelEnabled: false,
        curveSegments: 12,
      });
      lipGeo.rotateX(-Math.PI / 2);
      lipGeo.translate(0, soffitBottomYM, 0);
      assignPlanarWorldUv(lipGeo);
      soffitParts.push(normalizeGeometryForMerge(lipGeo, true));
      lipGeo.dispose();

      // 1c. 上方实体封盖板（收束在 2.800m 内，彻底封闭防止天空穿帮且绝不外露白边）
      const backingShape = createRoundedRectShape(cx, cy, w + 0.08, h + 0.08, r + 0.03, false);
      const backingGeo = new THREE.ExtrudeGeometry(backingShape, {
        depth: Math.max(0.012, interiorSlabDepthM - recessDepthM),
        bevelEnabled: false,
        curveSegments: 10,
      });
      backingGeo.rotateX(-Math.PI / 2);
      backingGeo.translate(0, recessTopYM + 0.001, 0);
      assignPlanarWorldUv(backingGeo);
      soffitParts.push(normalizeGeometryForMerge(backingGeo, true));
      backingGeo.dispose();

      // 1d. 面向室内的内凹圆角主顶面（精确 [0..1]×[0..1] UV 映射 2700K 渐变洗顶石膏贴图）
      const capShape = createRoundedRectShape(cx, mm(c.cyMm), w + 0.03, h + 0.03, r + 0.012, false);
      const capGeo = new THREE.ShapeGeometry(capShape, 12);
      capGeo.rotateX(Math.PI / 2); // 法线垂直向下 (0, -1, 0)
      capGeo.translate(0, recessTopYM - 0.001, 0);
      const capPos = capGeo.getAttribute('position');
      const capUv = new Float32Array(capPos.count * 2);
      const minX = cx - (w + 0.03) * 0.5;
      const minZ = mm(c.cyMm) - (h + 0.03) * 0.5;
      const spanX = w + 0.03;
      const spanZ = h + 0.03;
      for (let i = 0; i < capPos.count; i++) {
        capUv[i * 2] = clamp((capPos.getX(i) - minX) / spanX, 0, 1);
        capUv[i * 2 + 1] = clamp((capPos.getZ(i) - minZ) / spanZ, 0, 1);
      }
      capGeo.setAttribute('uv', new THREE.BufferAttribute(capUv, 2));
      const targetCofferParts = zone.group === 'master' ? masterCofferParts : publicCofferParts;
      targetCofferParts.push(normalizeGeometryForMerge(capGeo, true));
      capGeo.dispose();

      // 1e. 隐形 2700K 连续反光灯带（严密藏于反光托檐内侧槽底 y=2687mm，绝不外露生硬灯条）
      const ledOuter = createRoundedRectShape(cx, cy, w - 0.008, h - 0.008, Math.max(0.08, r - 0.004), false);
      const ledInner = createRoundedRectShape(
        cx,
        cy,
        Math.max(0.45, w - 0.068),
        Math.max(0.45, h - 0.068),
        Math.max(0.06, r - 0.034),
        true,
      );
      ledOuter.holes.push(ledInner);
      const ledGeo = new THREE.ExtrudeGeometry(ledOuter, {
        depth: 0.016,
        bevelEnabled: false,
        curveSegments: 12,
      });
      ledGeo.rotateX(-Math.PI / 2);
      ledGeo.translate(0, soffitBottomYM + 0.022, 0);
      const targetGlowParts = zone.group === 'master' ? masterGlowParts : publicGlowParts;
      targetGlowParts.push(normalizeGeometryForMerge(ledGeo, false));
      ledGeo.dispose();

      // 1f. 沿贴墙边吊靠近内凹灯槽一侧布置对称深杯防眩黑框筒灯（紧贴 2665mm 边吊底面，避开窗帘与 AP）
      const soffitBandCenterOffset = 180;
      const halfW = c.wMm * 0.5;
      const halfH = c.hMm * 0.5;
      const candidates: Array<[number, number]> = [];
      const xSteps = c.wMm >= 5200 ? [-0.36, -0.12, 0.12, 0.36] : c.wMm >= 2600 ? [-0.28, 0.28] : [0];
      for (const frac of xSteps) {
        candidates.push([c.cxMm + c.wMm * frac, c.cyMm - halfH - soffitBandCenterOffset]);
        candidates.push([c.cxMm + c.wMm * frac, c.cyMm + halfH + soffitBandCenterOffset]);
      }
      const ySteps = c.hMm >= 5200 ? [-0.34, 0, 0.34] : c.hMm >= 2400 ? [-0.24, 0.24] : [0];
      for (const frac of ySteps) {
        candidates.push([c.cxMm - halfW - soffitBandCenterOffset, c.cyMm + c.hMm * frac]);
        candidates.push([c.cxMm + halfW + soffitBandCenterOffset, c.cyMm + c.hMm * frac]);
      }
      for (const [dxMm, dyMm] of candidates) {
        if (
          pointInPolygon2D(dxMm, dyMm, zone.polygon) &&
          isClearOfCeilingAps(dxMm, dyMm)
        ) {
          pushDeepBaffleDownlight(blackTrimParts, targetGlowParts, mm(dxMm), mm(dyMm), soffitBottomYM);
        }
      }
    } else {
      // 普通功能区平顶（玄关、过道、厨房、次卧、卫浴、书房）：与边吊保持同一 2665mm 无缝齐平底面
      const flatGeo = new THREE.ExtrudeGeometry(outerShape, {
        depth: interiorSlabDepthM,
        bevelEnabled: false,
        curveSegments: 1,
      });
      flatGeo.rotateX(-Math.PI / 2);
      flatGeo.translate(0, soffitBottomYM, 0);
      assignPlanarWorldUv(flatGeo);
      soffitParts.push(normalizeGeometryForMerge(flatGeo, true));
      flatGeo.dispose();

      // 玄关 / 过道 / 厨房 / 书房 / 次卧布置 2 颗极简深杯防眩黑框筒灯
      if (DOWNLIGHT_ROOM_TYPES.has(zone.type)) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const [x, y] of zone.polygon) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        const cxMm = (minX + maxX) * 0.5;
        const cyMm = (minY + maxY) * 0.5;
        const spanX = maxX - minX;
        const spanY = maxY - minY;
        const alongX = spanX >= spanY;
        const spread = clamp(Math.max(spanX, spanY) * 0.24, 380, 1250);
        const pts: Array<[number, number]> =
          Math.max(spanX, spanY) >= 1800
            ? alongX
              ? [
                  [cxMm - spread, cyMm],
                  [cxMm + spread, cyMm],
                ]
              : [
                  [cxMm, cyMm - spread],
                  [cxMm, cyMm + spread],
                ]
            : [[cxMm, cyMm]];
        for (const [dxMm, dyMm] of pts) {
          if (pointInPolygon2D(dxMm, dyMm, zone.polygon) && isClearOfCeilingAps(dxMm, dyMm)) {
            pushDeepBaffleDownlight(blackTrimParts, publicGlowParts, mm(dxMm), mm(dyMm), soffitBottomYM);
          }
        }
      }
    }
  }

  // =========================================================================
  // 2. 全高墙顶密封条 + 8mm 极简悬浮阴影缝（绝不触碰半高电视隔墙）
  // =========================================================================
  const isPointInsideIndoor = (xMm: number, yMm: number): boolean =>
    indoorRooms.some((r) => pointInPolygon2D(xMm, yMm, r.polygon));

  for (const wall of compiled.spec.walls) {
    // 严格排除半高墙（如电视景墙），杜绝顶面乱切
    if (wall.type === 'half' || (wall.height !== undefined && wall.height < 2400)) continue;
    const geo = getWallGeometry(wall, compiled.standards);
    if (geo.length < 60) continue;

    const midX = geo.mid[0];
    const midY = geo.mid[1];
    const probeDist = Math.max(180, geo.thickness * 0.75 + 100);
    const rightIndoor = isPointInsideIndoor(
      midX + geo.normalRight[0] * probeDist,
      midY + geo.normalRight[1] * probeDist,
    );
    const leftIndoor = isPointInsideIndoor(
      midX + geo.normalLeft[0] * probeDist,
      midY + geo.normalLeft[1] * probeDist,
    );
    if (!rightIndoor && !leftIndoor) continue;

    // 墙厚正上方密封石膏带：外墙侧严禁突出墙外露白边，仅向室内方向延伸收严接缝
    const isExtWall = wall.type === 'exterior';
    const sealDepthM = interiorSlabDepthM + 0.003;
    const mat4 = new THREE.Matrix4();
    const rotY = new THREE.Matrix4().makeRotationY(geo.rotationY);
    if (isExtWall) {
      const inNormal = rightIndoor ? geo.normalRight : geo.normalLeft;
      const extSealW = geo.thickness * 0.5 + 80;
      const extOffset = 40;
      const sealBox = new THREE.BoxGeometry(mm(geo.length + 40), sealDepthM, mm(extSealW));
      const trans = new THREE.Matrix4().makeTranslation(
        mm(midX + inNormal[0] * extOffset),
        soffitBottomYM - 0.003 + sealDepthM * 0.5,
        mm(midY + inNormal[1] * extOffset),
      );
      mat4.multiplyMatrices(trans, rotY);
      sealBox.applyMatrix4(mat4);
      assignPlanarWorldUv(sealBox);
      soffitParts.push(normalizeGeometryForMerge(sealBox, true));
      sealBox.dispose();
    } else {
      const stripWidthMm = geo.thickness + 104;
      const stripLenMm = geo.length + 104;
      const sealBox = new THREE.BoxGeometry(mm(stripLenMm), sealDepthM, mm(stripWidthMm));
      const trans = new THREE.Matrix4().makeTranslation(
        mm(midX),
        soffitBottomYM - 0.003 + sealDepthM * 0.5,
        mm(midY),
      );
      mat4.multiplyMatrices(trans, rotY);
      sealBox.applyMatrix4(mat4);
      assignPlanarWorldUv(sealBox);
      soffitParts.push(normalizeGeometryForMerge(sealBox, true));
      sealBox.dispose();
    }

    if (!closedRoofPoly) {
      const stripWidthMm = geo.thickness + 104;
      const stripLenMm = geo.length + 104;
      const roofSealBox = new THREE.BoxGeometry(mm(stripLenMm), roofDeckThickM, mm(stripWidthMm));
      const roofSealTrans = new THREE.Matrix4().makeTranslation(
        mm(midX),
        roofDeckBottomYM + roofDeckThickM * 0.5,
        mm(midY),
      );
      const roofSealMat4 = new THREE.Matrix4().multiplyMatrices(roofSealTrans, rotY);
      roofSealBox.applyMatrix4(roofSealMat4);
      blackTrimParts.push(normalizeGeometryForMerge(roofSealBox, false));
      roofSealBox.dispose();
    }

    if (isExtWall) {
      // 深色建筑阳极氧化铝板女儿墙屋檐压顶（向下包覆 35mm 形成利落滴水挑檐，彻底杜绝外墙顶白边）
      const copingH = 0.115;
      const copingW = mm(geo.thickness + 128);
      const copingLen = mm(geo.length + 136);
      const copingBox = new THREE.BoxGeometry(copingLen, copingH, copingW);
      const copingTrans = new THREE.Matrix4().makeTranslation(
        mm(midX),
        roofDeckBottomYM - 0.035 + copingH * 0.5,
        mm(midY),
      );
      const copingMat4 = new THREE.Matrix4().multiplyMatrices(copingTrans, rotY);
      copingBox.applyMatrix4(copingMat4);
      blackTrimParts.push(normalizeGeometryForMerge(copingBox, false));
      copingBox.dispose();
    }
  }

  // =========================================================================
  // 3. 净润哑光暖白石膏材质体系（彻底告别发棕发泥）
  // =========================================================================
  const gypsumTex = getGypsumPlasterCeilingTexture();
  const cofferWashTex = getRecessedCofferWashTexture();

  const soffitMat = new THREE.MeshStandardMaterial({
    color: 0xf4f0ea,
    ...(gypsumTex ? { map: gypsumTex } : {}),
    emissive: new THREE.Color(0xffe9cd),
    emissiveIntensity: 0.24,
    roughness: 0.9,
    metalness: 0.01,
    envMapIntensity: 0.36,
  });

  const makeCofferMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0xf9f5ee,
      ...(cofferWashTex ? { map: cofferWashTex, emissiveMap: cofferWashTex } : {}),
      emissive: new THREE.Color(0xffe9c8),
      emissiveIntensity: 0.62,
      roughness: 0.88,
      metalness: 0.01,
      envMapIntensity: 0.38,
    });

  const publicCofferMat = makeCofferMat();
  const masterCofferMat = makeCofferMat();

  const blackTrimMat = new THREE.MeshStandardMaterial({
    color: 0x24262b,
    roughness: 0.58,
    metalness: 0.32,
    envMapIntensity: 0.45,
  });

  const makeGlowMat = () =>
    new THREE.MeshStandardMaterial({
      color: 0xfff3dc,
      emissive: new THREE.Color(0xffca7a),
      emissiveIntensity: 1.5,
      roughness: 0.28,
      metalness: 0,
      toneMapped: false,
    });

  const publicGlowMat = makeGlowMat();
  const masterGlowMat = makeGlowMat();

  const ownedGeos: THREE.BufferGeometry[] = [];
  const addMergedMesh = (
    parts: THREE.BufferGeometry[],
    mat: THREE.Material,
    name: string,
    opts?: { receiveShadow?: boolean; renderOrder?: number },
  ): THREE.Mesh | null => {
    if (parts.length === 0) return null;
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return null;
    ownedGeos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = opts?.receiveShadow ?? true;
    mesh.renderOrder = opts?.renderOrder ?? 2;
    mesh.raycast = () => {};
    root.add(mesh);
    return mesh;
  };

  addMergedMesh(soffitParts, soffitMat, 'first_person_indoor_ceiling');
  addMergedMesh(publicCofferParts, publicCofferMat, 'first_person_coffer_public');
  addMergedMesh(masterCofferParts, masterCofferMat, 'first_person_coffer_master');
  addMergedMesh(blackTrimParts, blackTrimMat, 'first_person_ceiling_black_trim', { receiveShadow: false, renderOrder: 3 });
  const publicGlowMesh = addMergedMesh(publicGlowParts, publicGlowMat, 'first_person_tray_cove_glow', {
    receiveShadow: false,
    renderOrder: 3,
  });
  const masterGlowMesh = addMergedMesh(masterGlowParts, masterGlowMat, 'first_person_master_cove_glow', {
    receiveShadow: false,
    renderOrder: 3,
  });

  let active = false;
  let currentTheme: StudioTheme = 'night';

  const updateTheme = (theme: StudioTheme) => {
    currentTheme = theme;
    if (theme === 'night') {
      soffitMat.color.setHex(0xf2ede6);
      soffitMat.envMapIntensity = 0.34;
    } else if (theme === 'sunset') {
      soffitMat.color.setHex(0xf6f0e8);
      soffitMat.envMapIntensity = 0.42;
    } else {
      soffitMat.color.setHex(0xfaf8f5);
      soffitMat.envMapIntensity = 0.54;
    }
  };

  const applyZoneLighting = (
    cofferMat: THREE.MeshStandardMaterial,
    glowMesh: THREE.Mesh | null,
    glowMat: THREE.MeshStandardMaterial,
    mainFrac: number,
    coveFrac: number,
  ) => {
    const combined = clamp(Math.max(mainFrac * 0.92, coveFrac * 0.85), 0, 1);
    const isDay = currentTheme !== 'night';
    if (combined > 0.04) {
      // 净润暖白石膏洗顶：主灯亮时通透明净，影院弱光时清雅收束不发棕
      const isCinemaDim = mainFrac < 0.12 && coveFrac > 0.04;
      cofferMat.color.setHex(isCinemaDim ? 0xd8d5d0 : 0xf9f5ee);
      cofferMat.emissive.setHex(isCinemaDim ? 0xf2dfc8 : 0xffebd0);
      cofferMat.emissiveIntensity = isDay
        ? 0.46 + combined * 0.22
        : isCinemaDim
          ? 0.14 + coveFrac * 0.18
          : 0.24 + combined * 0.44;
      if (glowMesh) {
        glowMesh.visible = true;
        glowMat.emissiveIntensity = isCinemaDim ? 0.35 + coveFrac * 0.55 : 0.62 + combined * 1.05;
        glowMat.color.setHex(isCinemaDim ? 0xffd79e : 0xfff4de);
      }
    } else {
      // 睡眠/离家暗态：平滑收束至宁静深暗，绝不抢戏
      cofferMat.color.setHex(isDay ? 0xebe7e0 : 0xbcbab6);
      cofferMat.emissive.setHex(0xdfd8cf);
      cofferMat.emissiveIntensity = isDay ? 0.34 : 0.025;
      if (glowMesh) glowMesh.visible = false;
    }
  };

  const updateSmartState = (state: SmartHomeState) => {
    const coveStrip = state.lightStrips.find((s) => s.zone === 'ceiling_cove');
    const coveFrac = coveStrip && coveStrip.on ? clamp(coveStrip.brightness / 100, 0, 1) : 0;

    let publicMax = 0;
    let masterMax = 0;
    for (const l of state.lights) {
      if (!l.on || l.brightness <= 8) continue;
      const lvl = clamp(l.brightness / 100, 0, 1);
      if (l.roomId.includes('master')) {
        if (lvl > masterMax) masterMax = lvl;
      } else if (lvl > publicMax) {
        publicMax = lvl;
      }
    }

    applyZoneLighting(publicCofferMat, publicGlowMesh, publicGlowMat, publicMax, coveFrac);
    applyZoneLighting(masterCofferMat, masterGlowMesh, masterGlowMat, masterMax, coveFrac);

    // 贴墙一体化边吊与平顶随全屋亮灯保持净润通透（比内凹主顶柔低 ~1.5 档以拉开跌级空间层次）
    const overallLit = Math.max(publicMax, masterMax);
    const isDay = currentTheme !== 'night';
    if (overallLit > 0.08) {
      soffitMat.emissive.setHex(0xfff0dc);
      soffitMat.emissiveIntensity = isDay ? 0.34 : 0.14 + overallLit * 0.18;
    } else if (coveFrac > 0.06) {
      soffitMat.emissive.setHex(0xebe5dc);
      soffitMat.emissiveIntensity = isDay ? 0.28 : 0.06 + coveFrac * 0.08;
    } else {
      soffitMat.emissive.setHex(0xd4d0ca);
      soffitMat.emissiveIntensity = isDay ? 0.24 : 0.018;
    }
  };

  return {
    root,
    setActive(next) {
      active = next;
      root.visible = next;
    },
    updateTheme,
    updateSmartState,
    isActive: () => active,
    dispose() {
      for (const g of ownedGeos) g.dispose();
      soffitMat.dispose();
      publicCofferMat.dispose();
      masterCofferMat.dispose();
      blackTrimMat.dispose();
      publicGlowMat.dispose();
      masterGlowMat.dispose();
      root.clear();
    },
  };
}

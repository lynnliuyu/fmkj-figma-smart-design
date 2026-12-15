import { getPolygonCentroid } from '../core/placementSolver';
import type { ItemSpec, ResolvedItem, Vec2Mm } from '../core/types';
import { clampLinearFixtureToRoomContour, isPointInPolygon2D } from '../smart/roomContourClamp';
import type { SmartLightStripState } from '../smart/smartHomeTypes';

export const POLYLINE_STRIP_MIN_SEG_MM = 120;
export const POLYLINE_STRIP_END_CLEARANCE_MM = 55;
const POLYLINE_STRIP_LATERAL_PAD_MM = 16;
const WALL_CENTERLINE_NUDGE_STEPS_MM = [35, 75, 120, 170, 230, 300] as const;

export interface CompiledPolylineStripSegment {
  cxMm: number; cyMm: number; lengthMm: number; rotationDeg: number; rotationRad: number; wasClamped: boolean;
}
export interface CompiledPolylineStripResult {
  segments: CompiledPolylineStripSegment[]; totalLengthMm: number; boundsCenterMm: Vec2Mm;
}
export interface ResolvedLightStripGroup {
  stripId: string; eeveePointId?: string; primaryItem: ResolvedItem; items: ResolvedItem[];
  totalLengthMm: number; boundsCenterMm: { x: number; y: number; z: number }; spanMm: number;
}

function isSegmentSamplesInsidePolygon(cxMm: number, cyMm: number, lengthMm: number, ux: number, uy: number, polygon: readonly Vec2Mm[]): boolean {
  const half = lengthMm * 0.5;
  return [-half, 0, half].every((s) => isPointInPolygon2D(cxMm + ux * s, cyMm + uy * s, polygon));
}

function hasBothLateralSidesInside(cxMm: number, cyMm: number, lengthMm: number, ux: number, uy: number, polygon: readonly Vec2Mm[]) {
  const half = lengthMm * 0.5, nx = -uy * POLYLINE_STRIP_LATERAL_PAD_MM, ny = ux * POLYLINE_STRIP_LATERAL_PAD_MM;
  let rightOk = true, leftOk = true;
  for (const s of [-half, 0, half]) {
    const px = cxMm + ux * s, py = cyMm + uy * s;
    if (!isPointInPolygon2D(px + nx, py + ny, polygon)) rightOk = false;
    if (!isPointInPolygon2D(px - nx, py - ny, polygon)) leftOk = false;
  }
  return { leftOk, rightOk };
}

function clampSinglePolylineSegmentToRoom(
  midX: number, midY: number, rawLenMm: number, ux: number, uy: number, rotRad: number,
  roomPolygon: readonly Vec2Mm[] | undefined, roomCentroid: Vec2Mm | undefined
): { cxMm: number; cyMm: number; lengthMm: number; wasClamped: boolean } | null {
  if (!roomPolygon || roomPolygon.length < 3) return { cxMm: midX, cyMm: midY, lengthMm: rawLenMm, wasClamped: false };
  const clampOpts = { endClearanceMm: POLYLINE_STRIP_END_CLEARANCE_MM, minLengthMm: POLYLINE_STRIP_MIN_SEG_MM };
  const isOk = (c: { inside: boolean; cxMm: number; cyMm: number; lengthMm: number }) =>
    c.inside && c.lengthMm >= POLYLINE_STRIP_MIN_SEG_MM && isSegmentSamplesInsidePolygon(c.cxMm, c.cyMm, c.lengthMm, ux, uy, roomPolygon);

  let clamped = clampLinearFixtureToRoomContour(midX, midY, rawLenMm, rotRad, roomPolygon, clampOpts);
  if (!clamped.inside) {
    const nxRight = -uy, nyRight = ux;
    const dotCenter = roomCentroid ? (roomCentroid[0] - midX) * nxRight + (roomCentroid[1] - midY) * nyRight : 1;
    outer: for (const sign of (dotCenter >= 0 ? [1, -1] : [-1, 1]) as ReadonlyArray<1 | -1>) {
      for (const offsetMm of WALL_CENTERLINE_NUDGE_STEPS_MM) {
        const attempt = clampLinearFixtureToRoomContour(midX + nxRight * sign * offsetMm, midY + nyRight * sign * offsetMm, rawLenMm, rotRad, roomPolygon, clampOpts);
        if (isOk(attempt)) { clamped = { ...attempt, wasClamped: true }; break outer; }
      }
    }
  }
  if (!isOk(clamped)) return null;

  const lateral = hasBothLateralSidesInside(clamped.cxMm, clamped.cyMm, clamped.lengthMm, ux, uy, roomPolygon);
  if (lateral.leftOk !== lateral.rightOk) {
    const nudgeSign = lateral.rightOk ? 1 : -1;
    const nudged = clampLinearFixtureToRoomContour(clamped.cxMm - uy * nudgeSign * 24, clamped.cyMm + ux * nudgeSign * 24, clamped.lengthMm, rotRad, roomPolygon, clampOpts);
    if (isOk(nudged)) clamped = { ...nudged, wasClamped: true };
  }
  return { cxMm: Math.round(clamped.cxMm), cyMm: Math.round(clamped.cyMm), lengthMm: Math.round(clamped.lengthMm), wasClamped: clamped.wasClamped };
}

export function compilePolylineLightStripSegments(params: {
  stripPath: ReadonlyArray<[number, number]>;
  projectRelativeXY: (rx: number, ry: number) => Vec2Mm;
  roomPolygon?: readonly Vec2Mm[];
}): CompiledPolylineStripResult | null {
  const worldPts: Vec2Mm[] = [];
  for (const pt of params.stripPath) {
    if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
      worldPts.push(params.projectRelativeXY(pt[0], pt[1]));
    }
  }
  if (worldPts.length < 2) return null;

  const cleanedPts: Vec2Mm[] = [worldPts[0]];
  for (let i = 1; i < worldPts.length; i++) {
    const prev = cleanedPts[cleanedPts.length - 1], cur = worldPts[i];
    if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= POLYLINE_STRIP_MIN_SEG_MM) cleanedPts.push(cur);
  }
  if (cleanedPts.length < 2) return null;

  const roomCentroid = params.roomPolygon && params.roomPolygon.length >= 3 ? getPolygonCentroid([...params.roomPolygon]) : undefined;
  const segments: CompiledPolylineStripSegment[] = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, totalLengthMm = 0;

  for (let i = 0; i < cleanedPts.length - 1; i++) {
    const [ax, ay] = cleanedPts[i], [bx, by] = cleanedPts[i + 1];
    const dx = bx - ax, dy = by - ay, rawLenMm = Math.hypot(dx, dy);
    if (rawLenMm < POLYLINE_STRIP_MIN_SEG_MM) continue;
    const ux = dx / rawLenMm, uy = dy / rawLenMm, rotRad = Math.atan2(-uy, ux);
    const rawDeg = Number(((rotRad * 180) / Math.PI).toFixed(2));
    const rotationDeg = Math.abs(rawDeg) < 0.005 ? 0 : rawDeg === -180 ? 180 : rawDeg;
    const clamped = clampSinglePolylineSegmentToRoom((ax + bx) * 0.5, (ay + by) * 0.5, rawLenMm, ux, uy, rotRad, params.roomPolygon, roomCentroid);
    if (!clamped) continue;

    segments.push({ ...clamped, rotationDeg, rotationRad: rotRad });
    totalLengthMm += clamped.lengthMm;
    const half = clamped.lengthMm * 0.5;
    for (const s of [-half, half]) {
      const ex = clamped.cxMm + ux * s, ey = clamped.cyMm + uy * s;
      if (ex < minX) minX = ex; if (ex > maxX) maxX = ex;
      if (ey < minY) minY = ey; if (ey > maxY) maxY = ey;
    }
  }
  if (segments.length === 0) return null;
  return { segments, totalLengthMm: Math.round(totalLengthMm), boundsCenterMm: [Math.round((minX + maxX) * 0.5), Math.round((minY + maxY) * 0.5)] };
}

export function getLightStripEntityIdForSpec(spec: Pick<ItemSpec, 'id' | 'params'>): string {
  const ptId = spec.params?.eeveePointId;
  return `strip_point_${typeof ptId === 'string' && ptId.length > 0 ? ptId : spec.id}`;
}

export function getCanonicalLightStripItemId(spec: Pick<ItemSpec, 'id' | 'params'>): string {
  const primary = spec.params?.eeveeStripPrimaryItemId;
  return typeof primary === 'string' && primary.length > 0 ? primary : spec.id;
}

export function groupLightStripItems(resolvedItems: readonly ResolvedItem[]): ResolvedLightStripGroup[] {
  const grouped = new Map<string, ResolvedItem[]>();
  for (const item of resolvedItems) {
    if (item.asset.id !== 'light_strip_bar') continue;
    const stripId = getLightStripEntityIdForSpec(item.spec);
    const bucket = grouped.get(stripId);
    if (bucket) bucket.push(item); else grouped.set(stripId, [item]);
  }
  const out: ResolvedLightStripGroup[] = [];
  for (const [stripId, items] of grouped.entries()) {
    const primaryItem = items.find((it) => it.spec.params?.eeveeStripSegmentIndex === 0)
      ?? items.find((it) => it.spec.id === getCanonicalLightStripItemId(it.spec)) ?? items[0];
    const rawPtId = primaryItem.spec.params?.eeveePointId;
    const eeveePointId = typeof rawPtId === 'string' && rawPtId.length > 0 ? rawPtId : undefined;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, sumY = 0, totalLengthMm = 0;
    for (const it of items) {
      totalLengthMm += it.size.width; sumY += it.worldCenterMm.y;
      for (const [cx, cy] of it.footprintCornersMm) {
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minZ) minZ = cy; if (cy > maxZ) maxZ = cy;
      }
    }
    const valid = Number.isFinite(minX) && Number.isFinite(minZ);
    out.push({
      stripId, eeveePointId, primaryItem, items, totalLengthMm: Math.round(totalLengthMm),
      boundsCenterMm: valid ? { x: (minX + maxX) * 0.5, y: sumY / items.length, z: (minZ + maxZ) * 0.5 } : { ...primaryItem.worldCenterMm },
      spanMm: valid ? Math.round(Math.max(maxX - minX, maxZ - minZ)) : primaryItem.size.width,
    });
  }
  return out;
}

export function findLightStripStateForItem(item: ResolvedItem, lightStrips: readonly SmartLightStripState[]): SmartLightStripState | undefined {
  const stripId = getLightStripEntityIdForSpec(item.spec);
  const ptId = typeof item.spec.params?.eeveePointId === 'string' ? item.spec.params.eeveePointId : undefined;
  return (
    lightStrips.find((s) => s.id === stripId) ??
    (ptId ? lightStrips.find((s) => s.eeveePointId === ptId) : undefined) ??
    lightStrips.find((s) => s.itemId === item.spec.id || s.itemIds?.includes(item.spec.id)) ??
    lightStrips.find((s) => s.zone === 'ceiling_cove' && s.roomId === item.spec.roomId) ??
    lightStrips.find((s) => s.zone === 'ceiling_cove') ??
    lightStrips[0]
  );
}

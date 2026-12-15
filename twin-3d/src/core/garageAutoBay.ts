import { clamp } from './geometryUtils';
import { getWallGeometry } from './placementSolver';
import { isGarageRoom } from './poolWaterBuilder';
import { resolveGarageDoorOrientation } from './wallBuilder';
import type { FloorPlanSpec, ItemSpec, ResidentialStandards, RoomSpec, Vec2Mm } from './types';

export const GARAGE_PAINT_STARLIGHT_GRAY = '#6a7280';
export const GARAGE_PAINT_PEARL_WHITE = '#e8e4dc';

const DEFAULT_CAR_W_MM = 1880;
const DEFAULT_CAR_D_MM = 4640;
const DEFAULT_CAR_H_MM = 1440;
const MIN_CAR_GAP_MM = 520;
const WALL_CLEARANCE_MM = 120;
const POLY_EDGE_PAD_MM = 110;

interface CarRect {
  cx: number; cy: number; width: number; depth: number; rotRad: number;
}

function pointInPoly(x: number, y: number, poly: readonly Vec2Mm[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) inside = !inside;
  }
  return inside;
}

function segmentsIntersect(a: Vec2Mm, b: Vec2Mm, c: Vec2Mm, d: Vec2Mm): boolean {
  const cross = (p: Vec2Mm, q: Vec2Mm, r: Vec2Mm) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function rectCorners(r: CarRect, pad = 0): Vec2Mm[] {
  const hw = r.width * 0.5 + pad, hd = r.depth * 0.5 + pad, c = Math.cos(r.rotRad), s = Math.sin(r.rotRad);
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as Vec2Mm[]).map(([lx, lz]) => [r.cx + lx * c + lz * s, r.cy - lx * s + lz * c]);
}

function rectIntersectsSegment(r: CarRect, pad: number, segA: Vec2Mm, segB: Vec2Mm): boolean {
  const corners = rectCorners(r, pad);
  if (pointInPoly(segA[0], segA[1], corners) || pointInPoly(segB[0], segB[1], corners)) return true;
  for (let i = 0; i < 4; i++) if (segmentsIntersect(corners[i], corners[(i + 1) % 4], segA, segB)) return true;
  return false;
}

function projRange(poly: readonly Vec2Mm[], ax: number, ay: number): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const p of poly) {
    const v = p[0] * ax + p[1] * ay;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return [min, max];
}

function rectsOverlap(a: CarRect, b: CarRect, gapMm: number): boolean {
  const ca = rectCorners(a, gapMm * 0.5), cb = rectCorners(b, gapMm * 0.5);
  for (const poly of [ca, cb]) {
    for (let i = 0; i < 4; i++) {
      const p1 = poly[i], p2 = poly[(i + 1) % 4];
      const ax = -(p2[1] - p1[1]), ay = p2[0] - p1[0];
      const [minA, maxA] = projRange(ca, ax, ay), [minB, maxB] = projRange(cb, ax, ay);
      if (maxA <= minB || maxB <= minA) return false;
    }
  }
  return true;
}

function pickContrastingPaint(primaryHex?: string): string {
  const m = primaryHex ? /^#?([0-9a-f]{6})$/i.exec(primaryHex) : null;
  if (!m) return GARAGE_PAINT_PEARL_WHITE;
  const n = parseInt(m[1], 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.52 ? GARAGE_PAINT_STARLIGHT_GRAY : GARAGE_PAINT_PEARL_WHITE;
}

const carBasis = (rotDeg: number) => {
  const rotRad = (rotDeg * Math.PI) / 180;
  return { rotRad, fwd: [Math.sin(rotRad), Math.cos(rotRad)] as Vec2Mm, lat: [Math.cos(rotRad), -Math.sin(rotRad)] as Vec2Mm };
};

function getRoomAxisSpans(poly: readonly Vec2Mm[], fwd: Vec2Mm, lat: Vec2Mm) {
  const [latMin, latMax] = projRange(poly, lat[0], lat[1]);
  const [fwdMin, fwdMax] = projRange(poly, fwd[0], fwd[1]);
  return { latMin, latMax, fwdMin, fwdMax };
}

export function enhanceGarageDoubleBayItems(
  spec: FloorPlanSpec,
  items: readonly ItemSpec[],
  standards: ResidentialStandards
): ItemSpec[] {
  const garageRooms = spec.rooms.filter((r) => isGarageRoom(r) && r.polygon.length >= 3);
  if (garageRooms.length === 0) return [...items];

  const wallInfos = spec.walls.map((w) => ({ start: w.start, end: w.end, halfThick: getWallGeometry(w, standards).thickness * 0.5 }));
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const w of spec.walls) {
    minX = Math.min(minX, w.start[0], w.end[0]); maxX = Math.max(maxX, w.start[0], w.end[0]);
    minY = Math.min(minY, w.start[1], w.end[1]); maxY = Math.max(maxY, w.start[1], w.end[1]);
  }
  const boundsCenter = { centerX: Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0, centerY: Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0 };

  const result: ItemSpec[] = items.map((it) => ({ ...it }));
  const usedIds = new Set(result.map((it) => it.id));
  const uniqueId = (base: string): string => {
    let id = base, k = 2;
    while (usedIds.has(id)) id = `${base}_${k++}`;
    usedIds.add(id);
    return id;
  };

  const makeCarSpec = (
    idBase: string, label: string, roomId: string, rect: CarRect, rotDeg: number,
    carH: number, bodyColor: string, chargePortSide: string, elevation?: number
  ): ItemSpec => ({
    id: uniqueId(idBase), assetId: 'car_sedan', label, roomId,
    size: { width: rect.width, depth: rect.depth, height: carH },
    params: { bodyColor, chargePortSide },
    placement: { mode: 'world', position: [rect.cx, rect.cy], rotationDeg: rotDeg, ...(elevation !== undefined ? { elevation } : {}) },
  });

  const fitsInGarage = (room: RoomSpec, rect: CarRect, otherCars: readonly CarRect[]): boolean => {
    const poly = room.polygon, padded = rectCorners(rect, POLY_EDGE_PAD_MM);
    for (let i = 0; i < 4; i++) {
      const a = padded[i], b = padded[(i + 1) % 4];
      if (!pointInPoly(a[0], a[1], poly) || !pointInPoly((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, poly)) return false;
      for (let e = 0; e < poly.length; e++) if (segmentsIntersect(a, b, poly[e], poly[(e + 1) % poly.length])) return false;
    }
    for (const w of wallInfos) if (rectIntersectsSegment(rect, w.halfThick + WALL_CLEARANCE_MM, w.start, w.end)) return false;
    for (const other of otherCars) if (rectsOverlap(rect, other, MIN_CAR_GAP_MM)) return false;
    return true;
  };

  const findRoomGarageDoorNormal = (room: RoomSpec): Vec2Mm | null => {
    const xs = room.polygon.map((p) => p[0]), ys = room.polygon.map((p) => p[1]);
    const rcx = (Math.min(...xs) + Math.max(...xs)) * 0.5, rcy = (Math.min(...ys) + Math.max(...ys)) * 0.5;
    let bestNormal: Vec2Mm | null = null;
    let bestDist = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.8 + 800;
    for (const op of spec.openings) {
      if (op.type !== 'garage_door') continue;
      const hostWall = spec.walls.find((w) => w.id === op.wallId);
      if (!hostWall) continue;
      const orient = resolveGarageDoorOrientation(op, getWallGeometry(hostWall, standards), spec.rooms, boundsCenter);
      const d = Math.hypot(orient.openingCenterMm[0] - rcx, orient.openingCenterMm[1] - rcy);
      if (d < bestDist) { bestDist = d; bestNormal = orient.inwardNormal2D; }
    }
    return bestNormal;
  };

  const makeRect = (lat: Vec2Mm, fwd: Vec2Mm, l: number, f: number, width: number, depth: number, rotRad: number): CarRect => ({
    cx: Math.round(lat[0] * l + fwd[0] * f), cy: Math.round(lat[1] * l + fwd[1] * f), width, depth, rotRad,
  });

  const computeSymmetricTwoBays = (room: RoomSpec, rotDeg: number, carW: number, carD: number) => {
    const { rotRad, fwd, lat } = carBasis(rotDeg);
    const spans = getRoomAxisSpans(room.polygon, fwd, lat);
    const latSpan = spans.latMax - spans.latMin, fwdSpan = spans.fwdMax - spans.fwdMin;
    if (latSpan < carW * 2 + MIN_CAR_GAP_MM + 320 || fwdSpan < carD + 320) return null;
    const latMid = (spans.latMin + spans.latMax) * 0.5, fwdMid = (spans.fwdMin + spans.fwdMax) * 0.5;
    const maxSafeHalfPitch = (latSpan - carW - 440) * 0.5, minHalfPitch = (carW + MIN_CAR_GAP_MM + 20) * 0.5;
    if (maxSafeHalfPitch < minHalfPitch) return null;
    const ideal = clamp((latSpan - carW) * 0.27, minHalfPitch, Math.min(maxSafeHalfPitch, (carW + 1100) * 0.5));
    for (const fPos of [fwdMid, fwdMid + 180, fwdMid - 180, fwdMid + 360, fwdMid - 360]) {
      for (const hp of [ideal, (ideal + minHalfPitch) * 0.5, minHalfPitch, maxSafeHalfPitch]) {
        const r1 = makeRect(lat, fwd, latMid - hp, fPos, carW, carD, rotRad);
        const r2 = makeRect(lat, fwd, latMid + hp, fPos, carW, carD, rotRad);
        if (fitsInGarage(room, r1, []) && fitsInGarage(room, r2, [r1])) return { bay1: r1, bay2: r2, gap: hp * 2 - carW };
      }
    }
    return null;
  };

  const computeSingleBay = (room: RoomSpec, rotDeg: number, carW: number, carD: number): CarRect | null => {
    const { rotRad, fwd, lat } = carBasis(rotDeg);
    const spans = getRoomAxisSpans(room.polygon, fwd, lat);
    const latMid = (spans.latMin + spans.latMax) * 0.5, fwdMid = (spans.fwdMin + spans.fwdMax) * 0.5;
    for (const df of [0, 180, -180, 360, -360]) {
      for (const dl of [0, 180, -180]) {
        const r = makeRect(lat, fwd, latMid + dl, fwdMid + df, carW, carD, rotRad);
        if (fitsInGarage(room, r, [])) return r;
      }
    }
    return null;
  };

  for (const room of garageRooms) {
    const existingCarIndices: number[] = [];
    for (let i = 0; i < result.length; i++) {
      const it = result[i];
      if (it.assetId !== 'car_sedan') continue;
      if (it.roomId === room.id || (it.placement.mode === 'world' && pointInPoly(it.placement.position[0], it.placement.position[1], room.polygon))) {
        existingCarIndices.push(i);
      }
    }
    if (existingCarIndices.length >= 2) continue;

    if (existingCarIndices.length === 1) {
      const car1Idx = existingCarIndices[0], car1 = result[car1Idx];
      if (car1.placement.mode !== 'world') continue;
      const carW = car1.size?.width ?? DEFAULT_CAR_W_MM, carD = car1.size?.depth ?? DEFAULT_CAR_D_MM, carH = car1.size?.height ?? DEFAULT_CAR_H_MM;
      const rotDeg = car1.placement.rotationDeg ?? 0;
      const { rotRad, fwd, lat } = carBasis(rotDeg);
      const existingRect: CarRect = { cx: car1.placement.position[0], cy: car1.placement.position[1], width: carW, depth: carD, rotRad };
      const existingBodyColor = typeof car1.params?.bodyColor === 'string' ? car1.params.bodyColor : undefined;
      const primaryColor = existingBodyColor ?? GARAGE_PAINT_STARLIGHT_GRAY;
      const secondaryColor = pickContrastingPaint(primaryColor);
      const secondPort = car1.params?.chargePortSide === 'right' ? 'left' : 'right';

      let bay2: CarRect | null = null;
      const spans = getRoomAxisSpans(room.polygon, fwd, lat);
      const car1Lat = existingRect.cx * lat[0] + existingRect.cy * lat[1];
      const car1Fwd = existingRect.cx * fwd[0] + existingRect.cy * fwd[1];
      const preferredSign = car1Lat <= (spans.latMin + spans.latMax) * 0.5 ? 1 : -1;
      outer: for (const side of [preferredSign, -preferredSign]) {
        for (const gap of [920, 780, 660, 560, MIN_CAR_GAP_MM]) {
          const candidate = makeRect(lat, fwd, car1Lat + side * (carW + gap), car1Fwd, carW, carD, rotRad);
          if (fitsInGarage(room, candidate, [existingRect])) { bay2 = candidate; break outer; }
        }
      }

      if (bay2) {
        if (!existingBodyColor) {
          result[car1Idx] = { ...car1, params: { ...(car1.params ?? {}), bodyColor: primaryColor, chargePortSide: car1.params?.chargePortSide ?? 'left' } };
        }
        result.push(makeCarSpec(`car_bay2_${room.id}`, `${room.name} 2号位新能源轿跑`, room.id, bay2, rotDeg, carH, secondaryColor, secondPort, car1.placement.elevation));
        continue;
      }

      const sym = computeSymmetricTwoBays(room, rotDeg, carW, carD);
      if (sym) {
        result[car1Idx] = {
          ...car1,
          params: { ...(car1.params ?? {}), bodyColor: primaryColor, chargePortSide: car1.params?.chargePortSide ?? 'left' },
          placement: { ...car1.placement, position: [sym.bay1.cx, sym.bay1.cy] },
        };
        result.push(makeCarSpec(`car_bay2_${room.id}`, `${room.name} 2号位新能源轿跑`, room.id, sym.bay2, rotDeg, carH, secondaryColor, secondPort, car1.placement.elevation));
      }
      continue;
    }

    const doorNormal = findRoomGarageDoorNormal(room);
    const candidateRots = doorNormal ? [Math.round((Math.atan2(doorNormal[0], doorNormal[1]) * 180) / Math.PI)] : [0, 90];
    let bestTwo: { rotDeg: number; bay1: CarRect; bay2: CarRect; gap: number } | null = null;
    for (const rotDeg of candidateRots) {
      const pair = computeSymmetricTwoBays(room, rotDeg, DEFAULT_CAR_W_MM, DEFAULT_CAR_D_MM);
      if (pair && (!bestTwo || pair.gap > bestTwo.gap)) bestTwo = { rotDeg, ...pair };
    }
    if (bestTwo) {
      result.push(
        makeCarSpec(`car_bay1_${room.id}`, `${room.name} 1号位新能源轿跑`, room.id, bestTwo.bay1, bestTwo.rotDeg, DEFAULT_CAR_H_MM, GARAGE_PAINT_STARLIGHT_GRAY, 'left'),
        makeCarSpec(`car_bay2_${room.id}`, `${room.name} 2号位新能源轿跑`, room.id, bestTwo.bay2, bestTwo.rotDeg, DEFAULT_CAR_H_MM, GARAGE_PAINT_PEARL_WHITE, 'right')
      );
      continue;
    }
    for (const rotDeg of candidateRots) {
      const one = computeSingleBay(room, rotDeg, DEFAULT_CAR_W_MM, DEFAULT_CAR_D_MM);
      if (one) {
        result.push(makeCarSpec(`car_bay1_${room.id}`, `${room.name} 新能源轿跑`, room.id, one, rotDeg, DEFAULT_CAR_H_MM, GARAGE_PAINT_STARLIGHT_GRAY, 'left'));
        break;
      }
    }
  }
  return result;
}

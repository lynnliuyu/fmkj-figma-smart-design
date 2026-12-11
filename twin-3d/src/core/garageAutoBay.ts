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
  cx: number;
  cy: number;
  width: number;
  depth: number;
  rotRad: number;
}

function pointInPoly(x: number, y: number, poly: readonly Vec2Mm[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function segmentsIntersect(a: Vec2Mm, b: Vec2Mm, c: Vec2Mm, d: Vec2Mm): boolean {
  const cross = (p: Vec2Mm, q: Vec2Mm, r: Vec2Mm) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function rectCorners(r: CarRect, pad = 0): Vec2Mm[] {
  const hw = r.width * 0.5 + pad;
  const hd = r.depth * 0.5 + pad;
  const c = Math.cos(r.rotRad);
  const s = Math.sin(r.rotRad);
  const local: Vec2Mm[] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, lz]) => [r.cx + lx * c + lz * s, r.cy - lx * s + lz * c]);
}

function rectIntersectsSegment(r: CarRect, pad: number, segA: Vec2Mm, segB: Vec2Mm): boolean {
  const corners = rectCorners(r, pad);
  if (pointInPoly(segA[0], segA[1], corners) || pointInPoly(segB[0], segB[1], corners)) return true;
  for (let i = 0; i < 4; i++) {
    if (segmentsIntersect(corners[i], corners[(i + 1) % 4], segA, segB)) return true;
  }
  return false;
}

function rectsOverlap(a: CarRect, b: CarRect, gapMm: number): boolean {
  const halfGap = gapMm * 0.5;
  const ca = rectCorners(a, halfGap);
  const cb = rectCorners(b, halfGap);
  const polys = [ca, cb];
  for (const poly of polys) {
    for (let i = 0; i < 4; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % 4];
      const ax = -(p2[1] - p1[1]);
      const ay = p2[0] - p1[0];
      let minA = Infinity;
      let maxA = -Infinity;
      for (const p of ca) {
        const proj = p[0] * ax + p[1] * ay;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }
      let minB = Infinity;
      let maxB = -Infinity;
      for (const p of cb) {
        const proj = p[0] * ax + p[1] * ay;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }
      if (maxA <= minB || maxB <= minA) return false;
    }
  }
  return true;
}

function hexLuminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0.3;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function pickContrastingPaint(primaryHex?: string): string {
  if (!primaryHex) return GARAGE_PAINT_PEARL_WHITE;
  return hexLuminance(primaryHex) > 0.52 ? GARAGE_PAINT_STARLIGHT_GRAY : GARAGE_PAINT_PEARL_WHITE;
}

function getRoomAxisSpans(
  poly: readonly Vec2Mm[],
  fwd: Vec2Mm,
  lat: Vec2Mm
): { latMin: number; latMax: number; fwdMin: number; fwdMax: number } {
  let latMin = Infinity;
  let latMax = -Infinity;
  let fwdMin = Infinity;
  let fwdMax = -Infinity;
  for (const [x, y] of poly) {
    const l = x * lat[0] + y * lat[1];
    const f = x * fwd[0] + y * fwd[1];
    if (l < latMin) latMin = l;
    if (l > latMax) latMax = l;
    if (f < fwdMin) fwdMin = f;
    if (f > fwdMax) fwdMax = f;
  }
  return { latMin, latMax, fwdMin, fwdMax };
}

/**
 * 真实项目自定义户型双车位大车库自动补齐两辆 `car_sedan`：
 * - 识别车库（type==='garage' 或房名命中 garage / 车库 / parqueo / garaje）；
 * - 已有 >= 2 辆车时原样保留（零影响 180㎡ 官网双车库样板）；
 * - 车库净尺寸满足双车并排安全间距（不穿墙、不越界、两车净距 >= 520mm）时，自动并排摆放 2 辆车（双色车漆：星空灰 + 珠光白）；
 * - 单车位小车库保持 1 辆，严禁硬塞穿模。
 */
export function enhanceGarageDoubleBayItems(
  spec: FloorPlanSpec,
  items: readonly ItemSpec[],
  standards: ResidentialStandards
): ItemSpec[] {
  const garageRooms = spec.rooms.filter((r) => isGarageRoom(r) && r.polygon.length >= 3);
  if (garageRooms.length === 0) return [...items];

  const wallInfos = spec.walls.map((w) => {
    const geo = getWallGeometry(w, standards);
    return { start: w.start, end: w.end, halfThick: geo.thickness * 0.5 };
  });

  // 预计算总体包围盒中心用于车库门室内法向推导
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of spec.walls) {
    minX = Math.min(minX, w.start[0], w.end[0]);
    maxX = Math.max(maxX, w.start[0], w.end[0]);
    minY = Math.min(minY, w.start[1], w.end[1]);
    maxY = Math.max(maxY, w.start[1], w.end[1]);
  }
  const boundsCenter = {
    centerX: Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0,
    centerY: Number.isFinite(minY) ? (minY + maxY) * 0.5 : 0,
  };

  const result: ItemSpec[] = items.map((it) => ({ ...it }));
  const usedIds = new Set(result.map((it) => it.id));
  const uniqueId = (base: string): string => {
    let id = base;
    let k = 2;
    while (usedIds.has(id)) {
      id = `${base}_${k++}`;
    }
    usedIds.add(id);
    return id;
  };

  const fitsInGarage = (
    room: RoomSpec,
    rect: CarRect,
    otherCars: readonly CarRect[]
  ): boolean => {
    const poly = room.polygon;
    const padded = rectCorners(rect, POLY_EDGE_PAD_MM);
    for (let i = 0; i < 4; i++) {
      const a = padded[i];
      const b = padded[(i + 1) % 4];
      if (!pointInPoly(a[0], a[1], poly)) return false;
      if (!pointInPoly((a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, poly)) return false;
      for (let e = 0; e < poly.length; e++) {
        if (segmentsIntersect(a, b, poly[e], poly[(e + 1) % poly.length])) return false;
      }
    }
    for (const w of wallInfos) {
      if (rectIntersectsSegment(rect, w.halfThick + WALL_CLEARANCE_MM, w.start, w.end)) {
        return false;
      }
    }
    for (const other of otherCars) {
      if (rectsOverlap(rect, other, MIN_CAR_GAP_MM)) return false;
    }
    return true;
  };

  const findRoomGarageDoorNormal = (room: RoomSpec): Vec2Mm | null => {
    const xs = room.polygon.map((p) => p[0]);
    const ys = room.polygon.map((p) => p[1]);
    const rcx = (Math.min(...xs) + Math.max(...xs)) * 0.5;
    const rcy = (Math.min(...ys) + Math.max(...ys)) * 0.5;
    const maxReach = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 0.8 + 800;

    let bestNormal: Vec2Mm | null = null;
    let bestDist = maxReach;
    for (const op of spec.openings) {
      if (op.type !== 'garage_door') continue;
      const hostWall = spec.walls.find((w) => w.id === op.wallId);
      if (!hostWall) continue;
      const wg = getWallGeometry(hostWall, standards);
      const orient = resolveGarageDoorOrientation(op, wg, spec.rooms, boundsCenter);
      const d = Math.hypot(orient.openingCenterMm[0] - rcx, orient.openingCenterMm[1] - rcy);
      if (d < bestDist) {
        bestDist = d;
        bestNormal = orient.inwardNormal2D;
      }
    }
    return bestNormal;
  };

  const computeSymmetricTwoBays = (
    room: RoomSpec,
    rotDeg: number,
    carW: number,
    carD: number
  ): { bay1: CarRect; bay2: CarRect; gap: number } | null => {
    const rotRad = (rotDeg * Math.PI) / 180;
    const fwd: Vec2Mm = [Math.sin(rotRad), Math.cos(rotRad)];
    const lat: Vec2Mm = [Math.cos(rotRad), -Math.sin(rotRad)];
    const spans = getRoomAxisSpans(room.polygon, fwd, lat);
    const latSpan = spans.latMax - spans.latMin;
    const fwdSpan = spans.fwdMax - spans.fwdMin;
    if (latSpan < carW * 2 + MIN_CAR_GAP_MM + 320 || fwdSpan < carD + 320) return null;

    const latMid = (spans.latMin + spans.latMax) * 0.5;
    const fwdMid = (spans.fwdMin + spans.fwdMax) * 0.5;
    const fwdCandidates = [fwdMid, fwdMid + 180, fwdMid - 180, fwdMid + 360, fwdMid - 360];
    const maxSafeHalfPitch = (latSpan - carW - 440) * 0.5;
    const minHalfPitch = (carW + MIN_CAR_GAP_MM + 20) * 0.5;
    if (maxSafeHalfPitch < minHalfPitch) return null;

    const idealHalfPitch = clamp((latSpan - carW) * 0.27, minHalfPitch, Math.min(maxSafeHalfPitch, (carW + 1100) * 0.5));
    const pitchCandidates = [
      idealHalfPitch,
      (idealHalfPitch + minHalfPitch) * 0.5,
      minHalfPitch,
      maxSafeHalfPitch,
    ];

    for (const fPos of fwdCandidates) {
      for (const halfPitch of pitchCandidates) {
        const l1 = latMid - halfPitch;
        const l2 = latMid + halfPitch;
        const r1: CarRect = {
          cx: Math.round(lat[0] * l1 + fwd[0] * fPos),
          cy: Math.round(lat[1] * l1 + fwd[1] * fPos),
          width: carW,
          depth: carD,
          rotRad,
        };
        const r2: CarRect = {
          cx: Math.round(lat[0] * l2 + fwd[0] * fPos),
          cy: Math.round(lat[1] * l2 + fwd[1] * fPos),
          width: carW,
          depth: carD,
          rotRad,
        };
        if (fitsInGarage(room, r1, []) && fitsInGarage(room, r2, [r1])) {
          return { bay1: r1, bay2: r2, gap: halfPitch * 2 - carW };
        }
      }
    }
    return null;
  };

  const computeSingleBay = (
    room: RoomSpec,
    rotDeg: number,
    carW: number,
    carD: number
  ): CarRect | null => {
    const rotRad = (rotDeg * Math.PI) / 180;
    const fwd: Vec2Mm = [Math.sin(rotRad), Math.cos(rotRad)];
    const lat: Vec2Mm = [Math.cos(rotRad), -Math.sin(rotRad)];
    const spans = getRoomAxisSpans(room.polygon, fwd, lat);
    const latMid = (spans.latMin + spans.latMax) * 0.5;
    const fwdMid = (spans.fwdMin + spans.fwdMax) * 0.5;
    for (const df of [0, 180, -180, 360, -360]) {
      for (const dl of [0, 180, -180]) {
        const r: CarRect = {
          cx: Math.round(lat[0] * (latMid + dl) + fwd[0] * (fwdMid + df)),
          cy: Math.round(lat[1] * (latMid + dl) + fwd[1] * (fwdMid + df)),
          width: carW,
          depth: carD,
          rotRad,
        };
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
      if (
        it.roomId === room.id ||
        (it.placement.mode === 'world' &&
          pointInPoly(it.placement.position[0], it.placement.position[1], room.polygon))
      ) {
        existingCarIndices.push(i);
      }
    }

    // 已有 2 辆及以上车辆时原样保留
    if (existingCarIndices.length >= 2) continue;

    if (existingCarIndices.length === 1) {
      const car1Idx = existingCarIndices[0];
      const car1 = result[car1Idx];
      if (car1.placement.mode !== 'world') continue;

      const carW = car1.size?.width ?? DEFAULT_CAR_W_MM;
      const carD = car1.size?.depth ?? DEFAULT_CAR_D_MM;
      const carH = car1.size?.height ?? DEFAULT_CAR_H_MM;
      const rotDeg = car1.placement.rotationDeg ?? 0;
      const rotRad = (rotDeg * Math.PI) / 180;
      const fwd: Vec2Mm = [Math.sin(rotRad), Math.cos(rotRad)];
      const lat: Vec2Mm = [Math.cos(rotRad), -Math.sin(rotRad)];
      const existingRect: CarRect = {
        cx: car1.placement.position[0],
        cy: car1.placement.position[1],
        width: carW,
        depth: carD,
        rotRad,
      };

      const existingBodyColor =
        typeof car1.params?.bodyColor === 'string' ? car1.params.bodyColor : undefined;
      const primaryColor = existingBodyColor ?? GARAGE_PAINT_STARLIGHT_GRAY;
      const secondaryColor = pickContrastingPaint(primaryColor);

      // 优先尝试在不挪动原车的前提下，在其左/右安全间距处并排摆入第 2 辆车
      let bay2: CarRect | null = null;
      const spans = getRoomAxisSpans(room.polygon, fwd, lat);
      const car1Lat = existingRect.cx * lat[0] + existingRect.cy * lat[1];
      const car1Fwd = existingRect.cx * fwd[0] + existingRect.cy * fwd[1];
      const latMid = (spans.latMin + spans.latMax) * 0.5;
      const preferredSign = car1Lat <= latMid ? 1 : -1;

      outer: for (const side of [preferredSign, -preferredSign]) {
        for (const gap of [920, 780, 660, 560, MIN_CAR_GAP_MM]) {
          const pitch = carW + gap;
          const candidate: CarRect = {
            cx: Math.round(lat[0] * (car1Lat + side * pitch) + fwd[0] * car1Fwd),
            cy: Math.round(lat[1] * (car1Lat + side * pitch) + fwd[1] * car1Fwd),
            width: carW,
            depth: carD,
            rotRad,
          };
          if (fitsInGarage(room, candidate, [existingRect])) {
            bay2 = candidate;
            break outer;
          }
        }
      }

      if (bay2) {
        if (!existingBodyColor) {
          result[car1Idx] = {
            ...car1,
            params: { ...(car1.params ?? {}), bodyColor: primaryColor, chargePortSide: car1.params?.chargePortSide ?? 'left' },
          };
        }
        result.push({
          id: uniqueId(`car_bay2_${room.id}`),
          assetId: 'car_sedan',
          label: `${room.name} 2号位新能源轿跑`,
          roomId: room.id,
          size: { width: carW, depth: carD, height: carH },
          params: {
            bodyColor: secondaryColor,
            chargePortSide: car1.params?.chargePortSide === 'right' ? 'left' : 'right',
          },
          placement: {
            mode: 'world',
            position: [bay2.cx, bay2.cy],
            rotationDeg: rotDeg,
            ...(car1.placement.elevation !== undefined ? { elevation: car1.placement.elevation } : {}),
          },
        });
        continue;
      }

      // 若原车停在双车库正中央挡住旁侧，检查对称双车位是否完全适配（不穿墙不重叠）
      const sym = computeSymmetricTwoBays(room, rotDeg, carW, carD);
      if (sym) {
        result[car1Idx] = {
          ...car1,
          params: { ...(car1.params ?? {}), bodyColor: primaryColor, chargePortSide: car1.params?.chargePortSide ?? 'left' },
          placement: {
            ...car1.placement,
            position: [sym.bay1.cx, sym.bay1.cy],
          },
        };
        result.push({
          id: uniqueId(`car_bay2_${room.id}`),
          assetId: 'car_sedan',
          label: `${room.name} 2号位新能源轿跑`,
          roomId: room.id,
          size: { width: carW, depth: carD, height: carH },
          params: {
            bodyColor: secondaryColor,
            chargePortSide: car1.params?.chargePortSide === 'right' ? 'left' : 'right',
          },
          placement: {
            mode: 'world',
            position: [sym.bay2.cx, sym.bay2.cy],
            rotationDeg: rotDeg,
            ...(car1.placement.elevation !== undefined ? { elevation: car1.placement.elevation } : {}),
          },
        });
      }
      continue;
    }

    // existingCarIndices.length === 0：无预设车辆时，大车库自动摆双车，小车库自动摆单车
    const doorNormal = findRoomGarageDoorNormal(room);
    const candidateRots = doorNormal
      ? [Math.round((Math.atan2(doorNormal[0], doorNormal[1]) * 180) / Math.PI)]
      : [0, 90];

    let bestTwo: { rotDeg: number; bay1: CarRect; bay2: CarRect; gap: number } | null = null;
    for (const rotDeg of candidateRots) {
      const pair = computeSymmetricTwoBays(room, rotDeg, DEFAULT_CAR_W_MM, DEFAULT_CAR_D_MM);
      if (pair && (!bestTwo || pair.gap > bestTwo.gap)) {
        bestTwo = { rotDeg, ...pair };
      }
    }

    if (bestTwo) {
      result.push(
        {
          id: uniqueId(`car_bay1_${room.id}`),
          assetId: 'car_sedan',
          label: `${room.name} 1号位新能源轿跑`,
          roomId: room.id,
          size: { width: DEFAULT_CAR_W_MM, depth: DEFAULT_CAR_D_MM, height: DEFAULT_CAR_H_MM },
          params: { bodyColor: GARAGE_PAINT_STARLIGHT_GRAY, chargePortSide: 'left' },
          placement: { mode: 'world', position: [bestTwo.bay1.cx, bestTwo.bay1.cy], rotationDeg: bestTwo.rotDeg },
        },
        {
          id: uniqueId(`car_bay2_${room.id}`),
          assetId: 'car_sedan',
          label: `${room.name} 2号位新能源轿跑`,
          roomId: room.id,
          size: { width: DEFAULT_CAR_W_MM, depth: DEFAULT_CAR_D_MM, height: DEFAULT_CAR_H_MM },
          params: { bodyColor: GARAGE_PAINT_PEARL_WHITE, chargePortSide: 'right' },
          placement: { mode: 'world', position: [bestTwo.bay2.cx, bestTwo.bay2.cy], rotationDeg: bestTwo.rotDeg },
        }
      );
      continue;
    }

    // 单车位小车库：最多放置 1 辆车（确保不穿墙）
    for (const rotDeg of candidateRots) {
      const one = computeSingleBay(room, rotDeg, DEFAULT_CAR_W_MM, DEFAULT_CAR_D_MM);
      if (one) {
        result.push({
          id: uniqueId(`car_bay1_${room.id}`),
          assetId: 'car_sedan',
          label: `${room.name} 新能源轿跑`,
          roomId: room.id,
          size: { width: DEFAULT_CAR_W_MM, depth: DEFAULT_CAR_D_MM, height: DEFAULT_CAR_H_MM },
          params: { bodyColor: GARAGE_PAINT_STARLIGHT_GRAY, chargePortSide: 'left' },
          placement: { mode: 'world', position: [one.cx, one.cy], rotationDeg: rotDeg },
        });
        break;
      }
    }
  }

  return result;
}

import { getPolygonCentroid } from '../core/placementSolver';
import type { ItemSpec, ResolvedItem, Vec2Mm } from '../core/types';
import {
  clampLinearFixtureToRoomContour,
  isPointInPolygon2D,
} from '../smart/roomContourClamp';
import type { SmartLightStripState } from '../smart/smartHomeTypes';

/** 多段折线灯带允许保留的最短单段长度（mm），过滤双击抖动/重合折点产生的退化极短段 */
export const POLYLINE_STRIP_MIN_SEG_MM = 120;

/** 多段折线灯带在房间轮廓裁切时距外墙/房间边界的端头安全回缩余量（mm），延续 #493 防外墙白条 */
export const POLYLINE_STRIP_END_CLEARANCE_MM = 55;

/** 实体灯槽宽度的一半 + 光学余量（mm），用于检验贴墙折线灯带侧边不探出房间边界 */
const POLYLINE_STRIP_LATERAL_PAD_MM = 16;

/** 若 2D 折线直接沿墙体中心线绘制，沿垂直室内法线最大允许内推探测距离（mm） */
const WALL_CENTERLINE_NUDGE_STEPS_MM = [35, 75, 120, 170, 230, 300] as const;

export interface CompiledPolylineStripSegment {
  cxMm: number;
  cyMm: number;
  lengthMm: number;
  rotationDeg: number;
  rotationRad: number;
  wasClamped: boolean;
}

export interface CompiledPolylineStripResult {
  segments: CompiledPolylineStripSegment[];
  totalLengthMm: number;
  /** 全部有效段的整体包围中心（mm），用于点位元数据定位与相机聚焦 */
  boundsCenterMm: Vec2Mm;
}

export interface ResolvedLightStripGroup {
  /** 稳定 SmartHomeState.lightStrips 实体 ID（同一 eeveePointId 合并为唯一 1 条） */
  stripId: string;
  /** 对应的 Eevee 点位 ID（非 Eevee 项目 standalone 灯带时为 undefined） */
  eeveePointId?: string;
  /** 主段 ResolvedItem（通常是 `eevee_pt_${pt.id}`） */
  primaryItem: ResolvedItem;
  /** 该折线灯带全部段（含主段与所有 `__seg${k}` 拐段） */
  items: ResolvedItem[];
  /** 编译后全部段实际总长度（mm） */
  totalLengthMm: number;
  /** 全部段 3D 包围中心（mm） */
  boundsCenterMm: { x: number; y: number; z: number };
  /** 全部段水平最大跨度（mm），供聚焦镜头自适应拉远以完整容纳整条折线灯带 */
  spanMm: number;
}

function isSegmentSamplesInsidePolygon(
  cxMm: number,
  cyMm: number,
  lengthMm: number,
  ux: number,
  uy: number,
  polygon: readonly Vec2Mm[]
): boolean {
  const half = lengthMm * 0.5;
  for (const s of [-half, 0, half]) {
    if (!isPointInPolygon2D(cxMm + ux * s, cyMm + uy * s, polygon)) {
      return false;
    }
  }
  return true;
}

function hasBothLateralSidesInside(
  cxMm: number,
  cyMm: number,
  lengthMm: number,
  ux: number,
  uy: number,
  polygon: readonly Vec2Mm[]
): { leftOk: boolean; rightOk: boolean } {
  const half = lengthMm * 0.5;
  const nx = -uy;
  const ny = ux;
  let rightOk = true;
  let leftOk = true;
  for (const s of [-half, 0, half]) {
    const px = cxMm + ux * s;
    const py = cyMm + uy * s;
    if (!isPointInPolygon2D(px + nx * POLYLINE_STRIP_LATERAL_PAD_MM, py + ny * POLYLINE_STRIP_LATERAL_PAD_MM, polygon)) {
      rightOk = false;
    }
    if (!isPointInPolygon2D(px - nx * POLYLINE_STRIP_LATERAL_PAD_MM, py - ny * POLYLINE_STRIP_LATERAL_PAD_MM, polygon)) {
      leftOk = false;
    }
  }
  return { leftOk, rightOk };
}

function clampSinglePolylineSegmentToRoom(
  midX: number,
  midY: number,
  rawLenMm: number,
  ux: number,
  uy: number,
  rotRad: number,
  roomPolygon: readonly Vec2Mm[] | undefined,
  roomCentroid: Vec2Mm | undefined
): { cxMm: number; cyMm: number; lengthMm: number; wasClamped: boolean } | null {
  if (!roomPolygon || roomPolygon.length < 3) {
    return { cxMm: midX, cyMm: midY, lengthMm: rawLenMm, wasClamped: false };
  }

  const clampOpts = {
    endClearanceMm: POLYLINE_STRIP_END_CLEARANCE_MM,
    minLengthMm: POLYLINE_STRIP_MIN_SEG_MM,
  };

  let clamped = clampLinearFixtureToRoomContour(
    midX,
    midY,
    rawLenMm,
    rotRad,
    roomPolygon,
    clampOpts
  );

  // 若整段画在 2D 墙体中轴线/外沿（刚好贴在房间多边形外侧 35~300mm），沿垂直向室内方向微推使其贴合内墙面
  if (!clamped.inside) {
    const nxRight = -uy;
    const nyRight = ux;
    const dotCenter = roomCentroid
      ? (roomCentroid[0] - midX) * nxRight + (roomCentroid[1] - midY) * nyRight
      : 1;
    const dirOrder: ReadonlyArray<1 | -1> = dotCenter >= 0 ? [1, -1] : [-1, 1];

    outer: for (const sign of dirOrder) {
      for (const offsetMm of WALL_CENTERLINE_NUDGE_STEPS_MM) {
        const tryX = midX + nxRight * sign * offsetMm;
        const tryY = midY + nyRight * sign * offsetMm;
        const attempt = clampLinearFixtureToRoomContour(
          tryX,
          tryY,
          rawLenMm,
          rotRad,
          roomPolygon,
          clampOpts
        );
        if (
          attempt.inside &&
          attempt.lengthMm >= POLYLINE_STRIP_MIN_SEG_MM &&
          isSegmentSamplesInsidePolygon(attempt.cxMm, attempt.cyMm, attempt.lengthMm, ux, uy, roomPolygon)
        ) {
          clamped = { ...attempt, wasClamped: true };
          break outer;
        }
      }
    }
  }

  if (
    !clamped.inside ||
    clamped.lengthMm < POLYLINE_STRIP_MIN_SEG_MM ||
    !isSegmentSamplesInsidePolygon(clamped.cxMm, clamped.cyMm, clamped.lengthMm, ux, uy, roomPolygon)
  ) {
    return null;
  }

  // 若灯槽中心线虽在多边形内但距边界 < 16mm（仅单侧铝槽探出墙边），向室内侧微推 24mm 确保整条铝槽完全居内
  const lateral = hasBothLateralSidesInside(
    clamped.cxMm,
    clamped.cyMm,
    clamped.lengthMm,
    ux,
    uy,
    roomPolygon
  );
  if (lateral.leftOk !== lateral.rightOk) {
    const nudgeSign = lateral.rightOk ? 1 : -1;
    const nx = -uy * nudgeSign;
    const ny = ux * nudgeSign;
    const nudged = clampLinearFixtureToRoomContour(
      clamped.cxMm + nx * 24,
      clamped.cyMm + ny * 24,
      clamped.lengthMm,
      rotRad,
      roomPolygon,
      clampOpts
    );
    if (
      nudged.inside &&
      nudged.lengthMm >= POLYLINE_STRIP_MIN_SEG_MM &&
      isSegmentSamplesInsidePolygon(nudged.cxMm, nudged.cyMm, nudged.lengthMm, ux, uy, roomPolygon)
    ) {
      clamped = { ...nudged, wasClamped: true };
    }
  }

  return {
    cxMm: Math.round(clamped.cxMm),
    cyMm: Math.round(clamped.cyMm),
    lengthMm: Math.round(clamped.lengthMm),
    wasClamped: clamped.wasClamped,
  };
}

/**
 * 将 2D 归一化折线灯带路径（>=2 折点）编译为连续的 3D `light_strip_bar` 直线 / L 型 / U 型暗藏灯槽段：
 * 1. 复用底图 `(rx, ry) -> world mm` 投影器逐折点转换；
 * 2. 自动过滤长度 < 120mm 的退化极短段；
 * 3. 每段均经 `clampLinearFixtureToRoomContour` 严格裁切在所属房间多边形内，杜绝外墙白条伪影。
 */
export function compilePolylineLightStripSegments(params: {
  stripPath: ReadonlyArray<[number, number]>;
  projectRelativeXY: (rx: number, ry: number) => Vec2Mm;
  roomPolygon?: readonly Vec2Mm[];
}): CompiledPolylineStripResult | null {
  const worldPts: Vec2Mm[] = [];
  for (const pt of params.stripPath) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const rx = pt[0];
    const ry = pt[1];
    if (!Number.isFinite(rx) || !Number.isFinite(ry)) continue;
    worldPts.push(params.projectRelativeXY(rx, ry));
  }
  if (worldPts.length < 2) return null;

  // 合并相邻过近（< POLYLINE_STRIP_MIN_SEG_MM）的抖动/重合折点，确保拐角连续无缝、不偏斜
  const cleanedPts: Vec2Mm[] = [worldPts[0]];
  for (let i = 1; i < worldPts.length; i++) {
    const prev = cleanedPts[cleanedPts.length - 1];
    const cur = worldPts[i];
    if (Math.hypot(cur[0] - prev[0], cur[1] - prev[1]) >= POLYLINE_STRIP_MIN_SEG_MM) {
      cleanedPts.push(cur);
    }
  }
  if (cleanedPts.length < 2) return null;

  const roomCentroid =
    params.roomPolygon && params.roomPolygon.length >= 3
      ? getPolygonCentroid([...params.roomPolygon])
      : undefined;

  const segments: CompiledPolylineStripSegment[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let totalLengthMm = 0;

  for (let i = 0; i < cleanedPts.length - 1; i++) {
    const [ax, ay] = cleanedPts[i];
    const [bx, by] = cleanedPts[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const rawLenMm = Math.hypot(dx, dy);
    if (rawLenMm < POLYLINE_STRIP_MIN_SEG_MM) continue;

    const ux = dx / rawLenMm;
    const uy = dy / rawLenMm;
    const rotRad = Math.atan2(-uy, ux);
    const rawDeg = Number(((rotRad * 180) / Math.PI).toFixed(2));
    const rotationDeg = Math.abs(rawDeg) < 0.005 ? 0 : rawDeg === -180 ? 180 : rawDeg;
    const midX = (ax + bx) * 0.5;
    const midY = (ay + by) * 0.5;

    const clamped = clampSinglePolylineSegmentToRoom(
      midX,
      midY,
      rawLenMm,
      ux,
      uy,
      rotRad,
      params.roomPolygon,
      roomCentroid
    );
    if (!clamped) continue;

    segments.push({
      cxMm: clamped.cxMm,
      cyMm: clamped.cyMm,
      lengthMm: clamped.lengthMm,
      rotationDeg,
      rotationRad: rotRad,
      wasClamped: clamped.wasClamped,
    });
    totalLengthMm += clamped.lengthMm;

    const half = clamped.lengthMm * 0.5;
    for (const s of [-half, half]) {
      const ex = clamped.cxMm + ux * s;
      const ey = clamped.cyMm + uy * s;
      if (ex < minX) minX = ex;
      if (ex > maxX) maxX = ex;
      if (ey < minY) minY = ey;
      if (ey > maxY) maxY = ey;
    }
  }

  if (segments.length === 0) return null;

  return {
    segments,
    totalLengthMm: Math.round(totalLengthMm),
    boundsCenterMm: [Math.round((minX + maxX) * 0.5), Math.round((minY + maxY) * 0.5)],
  };
}

/** 根据 ItemSpec 推导该 `light_strip_bar` 所属的逻辑灯带实体 ID（同折线各段共享唯一 ID） */
export function getLightStripEntityIdForSpec(spec: Pick<ItemSpec, 'id' | 'params'>): string {
  const ptId = spec.params?.eeveePointId;
  const key = typeof ptId === 'string' && ptId.length > 0 ? ptId : spec.id;
  return `strip_point_${key}`;
}

/** 若为折线灯带拐段（`__seg1` 等），返回其主段 Item ID；否则返回自身 ID */
export function getCanonicalLightStripItemId(spec: Pick<ItemSpec, 'id' | 'params'>): string {
  const primary = spec.params?.eeveeStripPrimaryItemId;
  return typeof primary === 'string' && primary.length > 0 ? primary : spec.id;
}

/**
 * 将场景中全部 `light_strip_bar` 3D 段按逻辑点位（`eeveePointId` 或独立 `item.id`）归并：
 * 保证 1 条多段折线灯带只对应 1 个逻辑灯带状态与 1 套同步光效，绝不虚增点位数。
 */
export function groupLightStripItems(
  resolvedItems: readonly ResolvedItem[]
): ResolvedLightStripGroup[] {
  const grouped = new Map<string, ResolvedItem[]>();
  const order: string[] = [];

  for (const item of resolvedItems) {
    if (item.asset.id !== 'light_strip_bar') continue;
    const stripId = getLightStripEntityIdForSpec(item.spec);
    let bucket = grouped.get(stripId);
    if (!bucket) {
      bucket = [];
      grouped.set(stripId, bucket);
      order.push(stripId);
    }
    bucket.push(item);
  }

  const out: ResolvedLightStripGroup[] = [];
  for (const stripId of order) {
    const items = grouped.get(stripId)!;
    const primaryItem =
      items.find((it) => it.spec.params?.eeveeStripSegmentIndex === 0) ??
      items.find((it) => it.spec.id === getCanonicalLightStripItemId(it.spec)) ??
      items[0];
    const rawPtId = primaryItem.spec.params?.eeveePointId;
    const eeveePointId = typeof rawPtId === 'string' && rawPtId.length > 0 ? rawPtId : undefined;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let sumY = 0;
    let totalLengthMm = 0;

    for (const it of items) {
      totalLengthMm += it.size.width;
      sumY += it.worldCenterMm.y;
      for (const [cx, cy] of it.footprintCornersMm) {
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minZ) minZ = cy;
        if (cy > maxZ) maxZ = cy;
      }
    }

    const boundsCenterMm =
      Number.isFinite(minX) && Number.isFinite(minZ)
        ? {
            x: (minX + maxX) * 0.5,
            y: sumY / items.length,
            z: (minZ + maxZ) * 0.5,
          }
        : { ...primaryItem.worldCenterMm };

    const spanMm =
      Number.isFinite(minX) && Number.isFinite(minZ)
        ? Math.round(Math.max(maxX - minX, maxZ - minZ))
        : primaryItem.size.width;

    out.push({
      stripId,
      eeveePointId,
      primaryItem,
      items,
      totalLengthMm: Math.round(totalLengthMm),
      boundsCenterMm,
      spanMm,
    });
  }

  return out;
}

/** 为任意 `light_strip_bar` 段查找其绑定的唯一 `SmartLightStripState` */
export function findLightStripStateForItem(
  item: ResolvedItem,
  lightStrips: readonly SmartLightStripState[]
): SmartLightStripState | undefined {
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

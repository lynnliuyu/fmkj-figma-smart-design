import * as THREE from 'three';
import { enforceIndoorFurnitureSafetyNet } from './furniturePlacementGuard';
import { lookupStandardValue } from './standards';
import type {
  AssetDefinition,
  DimensionsMm,
  FloorPlanSpec,
  ItemSpec,
  OpeningSpec,
  ResidentialStandards,
  ResolvedItem,
  RoomSpec,
  Vec2Mm,
  WallSpec,
} from './types';

export interface WallGeometryInfo {
  wall: WallSpec;
  length: number;
  tx: number;
  ty: number;
  /** 2D 平面（x向东, y向南）下，沿 start->end 行进时的右侧法线（顺时针外墙时恒指室内） */
  normalRight: Vec2Mm;
  normalLeft: Vec2Mm;
  thickness: number;
  height: number;
  /** Three.js Y 轴旋转角，使局部 +X 沿 start->end，局部 +Z 沿 normalRight */
  rotationY: number;
  mid: Vec2Mm;
}

export function getWallGeometry(
  wall: WallSpec,
  standards: ResidentialStandards
): WallGeometryInfo {
  const dx = wall.end[0] - wall.start[0];
  const dy = wall.end[1] - wall.start[1];
  const length = Math.hypot(dx, dy) || 1;
  const tx = dx / length;
  const ty = dy / length;
  const normalRight: Vec2Mm = [-ty, tx];
  const normalLeft: Vec2Mm = [ty, -tx];

  const defaultThick =
    wall.type === 'exterior'
      ? standards.architecture.exteriorWallThickness
      : wall.type === 'partition'
        ? standards.architecture.lightPartitionThickness
        : standards.architecture.interiorWallThickness;

  const defaultHeight =
    wall.type === 'half'
      ? standards.architecture.halfWallHeight
      : standards.architecture.ceilingHeight;

  return {
    wall,
    length,
    tx,
    ty,
    normalRight,
    normalLeft,
    thickness: wall.thickness ?? defaultThick,
    height: wall.height ?? defaultHeight,
    rotationY: Math.atan2(-ty, tx),
    mid: [(wall.start[0] + wall.end[0]) / 2, (wall.start[1] + wall.end[1]) / 2],
  };
}

export function getOpeningDimensions(
  opening: OpeningSpec,
  standards: ResidentialStandards
): { width: number; height: number; sillHeight: number } {
  const a = standards.architecture;
  switch (opening.type) {
    case 'entry_door':
      return {
        width: opening.width ?? a.entryDoorWidth,
        height: opening.height ?? a.entryDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'interior_door':
      return {
        width: opening.width ?? a.bedroomDoorWidth,
        height: opening.height ?? a.bedroomDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'sliding_door':
      return {
        width: opening.width ?? 1600,
        height: opening.height ?? a.bedroomDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'garage_door':
      return {
        width: opening.width ?? a.garageDoorWidth,
        height: opening.height ?? a.garageDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'archway':
      return {
        width: opening.width ?? 1200,
        height: opening.height ?? 2200,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'bay_window':
      return {
        width: opening.width ?? 1800,
        height: opening.height ?? a.bayWindowHeight,
        sillHeight: opening.sillHeight ?? a.bayWindowSill,
      };
    case 'floor_window':
      return {
        width: opening.width ?? 2200,
        height: opening.height ?? a.floorWindowHeight,
        sillHeight: opening.sillHeight ?? a.floorWindowSill,
      };
    case 'standard_window':
    default:
      return {
        width: opening.width ?? 1500,
        height: opening.height ?? a.standardWindowHeight,
        sillHeight: opening.sillHeight ?? a.standardWindowSill,
      };
  }
}

export function getPolygonAreaSqm(polygon: Vec2Mm[]): number {
  if (polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5 / 1_000_000;
}

export function getPolygonCentroid(polygon: Vec2Mm[]): Vec2Mm {
  if (polygon.length === 0) return [0, 0];
  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x0, y0] = polygon[i];
    const [x1, y1] = polygon[(i + 1) % polygon.length];
    const cross = x0 * y1 - x1 * y0;
    signedArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(signedArea) < 1e-3) {
    const sx = polygon.reduce((acc, p) => acc + p[0], 0) / polygon.length;
    const sy = polygon.reduce((acc, p) => acc + p[1], 0) / polygon.length;
    return [sx, sy];
  }
  const factor = 1 / (3 * signedArea);
  return [cx * factor, cy * factor];
}

export function resolveWallSide(
  wallGeo: WallGeometryInfo,
  side: 'left' | 'right' | undefined,
  roomId: string | undefined,
  roomCentroids: Map<string, Vec2Mm>
): 'left' | 'right' {
  if (side) return side;
  if (roomId) {
    const c = roomCentroids.get(roomId);
    if (c) {
      const vx = c[0] - wallGeo.mid[0];
      const vy = c[1] - wallGeo.mid[1];
      const dot = vx * wallGeo.normalRight[0] + vy * wallGeo.normalRight[1];
      return dot >= 0 ? 'right' : 'left';
    }
  }
  return 'right';
}

/** 根据模型本地局部朝向（+Z 朝向 (dx, dy)）计算 Three.js rotation.y */
export function facingToRotationY(dx: number, dy: number): number {
  return Math.atan2(dx, dy);
}

/** 将模型局部 2D 坐标 (lx, lz) 变换到世界 2D 平面坐标 (wx, wy) */
export function localToWorld2D(
  originX: number,
  originY: number,
  rotationRad: number,
  lx: number,
  lz: number
): Vec2Mm {
  const c = Math.cos(rotationRad);
  const s = Math.sin(rotationRad);
  return [originX + lx * c + lz * s, originY - lx * s + lz * c];
}

export function computeFootprintCorners(
  xMm: number,
  yMm: number,
  size: DimensionsMm,
  pivotZ: 'back' | 'center',
  rotationRad: number
): Vec2Mm[] {
  const hw = size.width / 2;
  const zMin = pivotZ === 'back' ? 0 : -size.depth / 2;
  const zMax = pivotZ === 'back' ? size.depth : size.depth / 2;
  return [
    localToWorld2D(xMm, yMm, rotationRad, -hw, zMin),
    localToWorld2D(xMm, yMm, rotationRad, hw, zMin),
    localToWorld2D(xMm, yMm, rotationRad, hw, zMax),
    localToWorld2D(xMm, yMm, rotationRad, -hw, zMax),
  ];
}

function intersectLines2D(
  p1: Vec2Mm,
  d1: Vec2Mm,
  p2: Vec2Mm,
  d2: Vec2Mm
): Vec2Mm | null {
  const det = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(det) < 1e-6) return null;
  const rx = p2[0] - p1[0];
  const ry = p2[1] - p1[1];
  const t = (rx * d2[1] - ry * d2[0]) / det;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

function getRoomCeilingHeight(
  room: RoomSpec | undefined,
  standards: ResidentialStandards
): number {
  if (!room) return standards.architecture.ceilingHeight;
  if (room.ceilingHeight !== undefined) return room.ceilingHeight;
  if (room.type === 'garage') return standards.architecture.garageCeilingHeight;
  if (room.type === 'terrace' || room.type === 'porch') {
    return standards.architecture.ceilingHeight;
  }
  if (
    room.isWetArea ||
    room.type === 'kitchen' ||
    room.type === 'bathroom' ||
    room.type === 'laundry' ||
    room.type === 'utility'
  ) {
    return standards.architecture.wetAreaCeilingHeight;
  }
  return standards.architecture.ceilingHeight;
}

function resolveItemElevation(
  asset: AssetDefinition,
  room: RoomSpec | undefined,
  standards: ResidentialStandards,
  explicitElevation?: number
): { elevationMm: number; source: string } {
  const floorBase = room?.floorElevationMm ?? 0;

  if (explicitElevation !== undefined) {
    return {
      elevationMm: explicitElevation,
      source: `显式覆写 (${explicitElevation} mm)`,
    };
  }

  if (asset.mountType === 'ceiling') {
    const ceil = getRoomCeilingHeight(room, standards);
    return {
      elevationMm: ceil,
      source: room?.isWetArea || room?.type === 'kitchen' || room?.type === 'bathroom'
        ? `厨卫吊顶标高 (${ceil} mm)`
        : `标准层高顶面 (${ceil} mm)`,
    };
  }

  const looked = lookupStandardValue(standards, asset.defaultElevationKey);
  if (looked) {
    return {
      elevationMm: floorBase + looked.value,
      source: `${looked.label} (${asset.defaultElevationKey} = ${looked.value} mm)${floorBase > 0 ? ` + 地台 ${floorBase} mm` : ''}`,
    };
  }

  if (asset.defaultElevationMm !== undefined) {
    return {
      elevationMm: floorBase + asset.defaultElevationMm,
      source: `资产默认标高 (${asset.defaultElevationMm} mm)${floorBase > 0 ? ` + 地台 ${floorBase} mm` : ''}`,
    };
  }

  return {
    elevationMm: floorBase,
    source: floorBase > 0 ? `抬高地台地面 (${floorBase} mm)` : '室内完成地面 (0 mm)',
  };
}

/**
 * 空间锚点求解器：
 * 将声明式的 wall_attach / corner_attach / relative_to / world 物品批量解析为精确毫米级 3D 位姿。
 */
export function solvePlacements(
  plan: FloorPlanSpec,
  items: ItemSpec[],
  standards: ResidentialStandards,
  getAsset: (assetId: string) => AssetDefinition | undefined
): { resolved: ResolvedItem[]; missingAssetItems: ItemSpec[] } {
  const wallMap = new Map<string, WallGeometryInfo>();
  for (const w of plan.walls) {
    wallMap.set(w.id, getWallGeometry(w, standards));
  }

  const openingMap = new Map<string, OpeningSpec>();
  for (const o of plan.openings) {
    openingMap.set(o.id, o);
  }

  const roomMap = new Map<string, RoomSpec>();
  const roomCentroids = new Map<string, Vec2Mm>();
  for (const r of plan.rooms) {
    roomMap.set(r.id, r);
    roomCentroids.set(r.id, getPolygonCentroid(r.polygon));
  }

  const resolvedMap = new Map<string, ResolvedItem>();
  const missingAssetItems: ItemSpec[] = [];

  // 多轮拓扑解析，确保 relative_to 链条按依赖顺序完成
  let pending = [...items];
  const maxPasses = Math.max(4, items.length + 1);

  for (let pass = 0; pass < maxPasses && pending.length > 0; pass++) {
    const nextPending: ItemSpec[] = [];
    let progress = false;

    for (const spec of pending) {
      const asset = getAsset(spec.assetId);
      if (!asset) {
        missingAssetItems.push(spec);
        progress = true;
        continue;
      }

      if (spec.placement.mode === 'relative_to' && !resolvedMap.has(spec.placement.targetItemId)) {
        if (pass < maxPasses - 1) {
          nextPending.push(spec);
          continue;
        }
      }

      const size: DimensionsMm = {
        width: spec.size?.width ?? asset.defaultSize.width,
        depth: spec.size?.depth ?? asset.defaultSize.depth,
        height: spec.size?.height ?? asset.defaultSize.height,
      };
      const room = spec.roomId ? roomMap.get(spec.roomId) : undefined;

      const solved = solveSingleItem(
        spec,
        asset,
        size,
        room,
        wallMap,
        openingMap,
        roomCentroids,
        resolvedMap,
        standards
      );
      resolvedMap.set(spec.id, solved);
      progress = true;
    }

    pending = nextPending;
    if (!progress) break;
  }

  // 保持原始顺序输出，并对非手工样板的室内自由家具施加最终防穿墙安全网（含历史存量项目 JSON）
  const rawResolved: ResolvedItem[] = [];
  for (const spec of items) {
    const r = resolvedMap.get(spec.id);
    if (r) rawResolved.push(r);
  }
  const resolved = enforceIndoorFurnitureSafetyNet(plan, rawResolved, standards);
  return { resolved, missingAssetItems };
}

function solveSingleItem(
  spec: ItemSpec,
  asset: AssetDefinition,
  size: DimensionsMm,
  room: RoomSpec | undefined,
  wallMap: Map<string, WallGeometryInfo>,
  openingMap: Map<string, OpeningSpec>,
  roomCentroids: Map<string, Vec2Mm>,
  resolvedMap: Map<string, ResolvedItem>,
  standards: ResidentialStandards
): ResolvedItem {
  const p = spec.placement;
  let xMm = 0;
  let yMm = 0;
  let rotationRad = 0;
  let placementSummary = '';
  let warning: string | undefined;
  let explicitElevation: number | undefined = p.elevation;

  if (p.mode === 'world') {
    xMm = p.position[0];
    yMm = p.position[1];
    rotationRad = THREE.MathUtils.degToRad(p.rotationDeg ?? 0);
    placementSummary = `平面自由定位 (${Math.round(xMm)}, ${Math.round(yMm)}) mm · 朝向 ${p.rotationDeg ?? 0}°`;
  } else if (p.mode === 'wall_attach') {
    const wallGeo = wallMap.get(p.wallId);
    if (!wallGeo) {
      warning = `未找到目标墙体 ${p.wallId}，已降级到原点`;
      placementSummary = `贴墙定位失败 (${p.wallId} 不存在)`;
    } else {
      const targetRoomId = p.roomId ?? spec.roomId;
      const side = resolveWallSide(wallGeo, p.side, targetRoomId, roomCentroids);
      const normal = side === 'right' ? wallGeo.normalRight : wallGeo.normalLeft;
      const anchor = p.anchor ?? 'start';
      let sAlong = wallGeo.length / 2;

      if (anchor === 'start') {
        sAlong = p.offsetAlongWall ?? size.width / 2;
      } else if (anchor === 'end') {
        sAlong = wallGeo.length - (p.offsetAlongWall ?? size.width / 2);
      } else if (anchor === 'center') {
        sAlong = wallGeo.length / 2 + (p.offsetAlongWall ?? 0);
      } else if (
        anchor === 'opening_latch' ||
        anchor === 'opening_hinge' ||
        anchor === 'opening_center'
      ) {
        const opening = p.openingId ? openingMap.get(p.openingId) : undefined;
        if (!opening) {
          warning = `未找到参考门窗洞口 ${p.openingId ?? '(未指定)'}`;
          sAlong = p.offsetAlongWall ?? wallGeo.length / 2;
        } else {
          const oDim = getOpeningDimensions(opening, standards);
          const hingeAt = opening.hingeAt ?? 'start';
          const defaultClear =
            asset.category === 'mep' ? standards.mep.switchDoorOffset : 150;
          const clearGap = p.offsetAlongWall ?? defaultClear;

          if (anchor === 'opening_center') {
            sAlong = opening.offsetAlongWall + (p.offsetAlongWall ?? 0);
          } else {
            const isStartSide =
              (anchor === 'opening_hinge' && hingeAt === 'start') ||
              (anchor === 'opening_latch' && hingeAt === 'end');
            if (isStartSide) {
              sAlong = opening.offsetAlongWall - oDim.width / 2 - clearGap - size.width / 2;
            } else {
              sAlong = opening.offsetAlongWall + oDim.width / 2 + clearGap + size.width / 2;
            }
          }
        }
      }

      const depthOffset = asset.pivotZ === 'center' ? size.depth / 2 : 0;
      const distFromCenterline = wallGeo.thickness / 2 + (p.wallGap ?? 0) + depthOffset;
      xMm = wallGeo.wall.start[0] + wallGeo.tx * sAlong + normal[0] * distFromCenterline;
      yMm = wallGeo.wall.start[1] + wallGeo.ty * sAlong + normal[1] * distFromCenterline;
      rotationRad =
        facingToRotationY(normal[0], normal[1]) +
        THREE.MathUtils.degToRad(p.extraRotationDeg ?? 0);

      const anchorText: Record<string, string> = {
        start: '墙起点偏移',
        end: '墙终点偏移',
        center: '墙中点偏移',
        opening_latch: `门洞 ${p.openingId ?? ''} 锁侧`,
        opening_hinge: `门洞 ${p.openingId ?? ''} 合页侧`,
        opening_center: `门窗 ${p.openingId ?? ''} 居中`,
      };
      placementSummary = `贴墙 ${p.wallId} (${side === 'right' ? '右侧/室内' : '左侧'}) · ${anchorText[anchor]} ${Math.round(p.offsetAlongWall ?? 0)} mm`;
    }
  } else if (p.mode === 'corner_attach') {
    const wallA = wallMap.get(p.wallAId);
    const wallB = wallMap.get(p.wallBId);
    if (!wallA || !wallB) {
      warning = `墙角定位失败：缺少墙体 ${p.wallAId} 或 ${p.wallBId}`;
      placementSummary = warning;
    } else {
      const targetRoomId = p.roomId ?? spec.roomId;
      const primary = p.primaryWall === 'B' ? wallB : wallA;
      const secondary = p.primaryWall === 'B' ? wallA : wallB;

      const sideP = resolveWallSide(primary, undefined, targetRoomId, roomCentroids);
      const sideS = resolveWallSide(secondary, undefined, targetRoomId, roomCentroids);
      const nP = sideP === 'right' ? primary.normalRight : primary.normalLeft;
      const nS = sideS === 'right' ? secondary.normalRight : secondary.normalLeft;

      // 两墙内表面直线求交点
      const pFacePoint: Vec2Mm = [
        primary.wall.start[0] + nP[0] * (primary.thickness / 2),
        primary.wall.start[1] + nP[1] * (primary.thickness / 2),
      ];
      const sFacePoint: Vec2Mm = [
        secondary.wall.start[0] + nS[0] * (secondary.thickness / 2),
        secondary.wall.start[1] + nS[1] * (secondary.thickness / 2),
      ];
      const innerCorner = intersectLines2D(
        pFacePoint,
        [primary.tx, primary.ty],
        sFacePoint,
        [secondary.tx, secondary.ty]
      );

      if (!innerCorner) {
        warning = `墙体 ${p.wallAId} 与 ${p.wallBId} 平行，无法形成墙角`;
        placementSummary = warning;
      } else {
        // 沿主墙离开次墙进入室内的方向
        const dotDir = primary.tx * nS[0] + primary.ty * nS[1];
        const dirSign = dotDir >= 0 ? 1 : -1;
        const alongShift = size.width / 2 + (p.offsetAlongPrimary ?? 0) + (p.offsetFromSecondary ?? 0);
        const outShift = asset.pivotZ === 'center' ? size.depth / 2 : 0;

        xMm = innerCorner[0] + primary.tx * dirSign * alongShift + nP[0] * outShift;
        yMm = innerCorner[1] + primary.ty * dirSign * alongShift + nP[1] * outShift;
        rotationRad = facingToRotationY(nP[0], nP[1]);
        placementSummary = `墙角对齐 (${primary.wall.id} × ${secondary.wall.id})`;
      }
    }
  } else if (p.mode === 'relative_to') {
    const target = resolvedMap.get(p.targetItemId);
    if (!target) {
      warning = `未找到相对参考物体 ${p.targetItemId}`;
      placementSummary = warning;
    } else {
      const tRot = target.rotationRad;
      const fwdX = Math.sin(tRot);
      const fwdY = Math.cos(tRot);
      const rightX = Math.cos(tRot);
      const rightY = -Math.sin(tRot);

      const tZMin = target.asset.pivotZ === 'back' ? 0 : -target.size.depth / 2;
      const tZMax = target.asset.pivotZ === 'back' ? target.size.depth : target.size.depth / 2;
      const tZMid = (tZMin + tZMax) / 2;
      const tCenterX = target.xMm + fwdX * tZMid;
      const tCenterY = target.yMm + fwdY * tZMid;

      const gap = p.gap ?? 0;
      const lat = p.lateralOffset ?? 0;
      rotationRad = tRot + THREE.MathUtils.degToRad(p.rotationOffsetDeg ?? 0);

      const itemFwdX = Math.sin(rotationRad);
      const itemFwdY = Math.cos(rotationRad);
      // 物品旋转后在目标前向/右向上的投影半尺寸
      const relAngle = THREE.MathUtils.degToRad(p.rotationOffsetDeg ?? 0);
      const halfAlongFwd =
        (Math.abs(Math.cos(relAngle)) * size.depth + Math.abs(Math.sin(relAngle)) * size.width) / 2;
      const halfAlongRight =
        (Math.abs(Math.cos(relAngle)) * size.width + Math.abs(Math.sin(relAngle)) * size.depth) / 2;

      let itemCenterX = tCenterX;
      let itemCenterY = tCenterY;

      if (p.relation === 'front') {
        const dist = target.size.depth / 2 + gap + halfAlongFwd;
        itemCenterX = tCenterX + fwdX * dist + rightX * lat;
        itemCenterY = tCenterY + fwdY * dist + rightY * lat;
      } else if (p.relation === 'back') {
        const dist = target.size.depth / 2 + gap + halfAlongFwd;
        itemCenterX = tCenterX - fwdX * dist + rightX * lat;
        itemCenterY = tCenterY - fwdY * dist + rightY * lat;
      } else if (p.relation === 'left' || p.relation === 'right') {
        const sign = p.relation === 'right' ? 1 : -1;
        const dist = target.size.width / 2 + gap + halfAlongRight;
        if (target.asset.pivotZ === 'back' && asset.pivotZ === 'back' && Math.abs(relAngle) < 0.01) {
          // 贴墙家具并排（如床头柜紧邻大床）：默认后背齐平，更符合室内设计习惯
          itemCenterX = target.xMm + rightX * sign * dist + fwdX * (size.depth / 2 + lat);
          itemCenterY = target.yMm + rightY * sign * dist + fwdY * (size.depth / 2 + lat);
        } else {
          itemCenterX = tCenterX + rightX * sign * dist + fwdX * lat;
          itemCenterY = tCenterY + rightY * sign * dist + fwdY * lat;
        }
      } else if (p.relation === 'on_top') {
        itemCenterX = tCenterX + rightX * lat;
        itemCenterY = tCenterY + rightY * lat;
        if (explicitElevation === undefined) {
          const targetTop =
            target.asset.pivotY === 'bottom'
              ? target.elevationMm + target.size.height
              : target.asset.pivotY === 'center'
                ? target.elevationMm + target.size.height / 2
                : target.elevationMm;
          explicitElevation = targetTop + gap;
        }
      } else if (p.relation === 'above' || p.relation === 'center_above') {
        itemCenterX = tCenterX + rightX * lat;
        itemCenterY = tCenterY + rightY * lat;
      }

      // 将视觉中心还原为物品自身 pivotZ 原点
      if (asset.pivotZ === 'back') {
        xMm = itemCenterX - itemFwdX * (size.depth / 2);
        yMm = itemCenterY - itemFwdY * (size.depth / 2);
      } else {
        xMm = itemCenterX;
        yMm = itemCenterY;
      }

      const relName: Record<string, string> = {
        front: '正前方',
        back: '正后方',
        left: '左侧',
        right: '右侧',
        on_top: '台面之上',
        above: '正上方',
        center_above: '居中正上方',
      };
      placementSummary = `相对 ${target.spec.label ?? target.asset.nameZh} (${relName[p.relation]} ${gap} mm)`;
    }
  }

  const elev = resolveItemElevation(asset, room, standards, explicitElevation);
  const footprintCornersMm = computeFootprintCorners(xMm, yMm, size, asset.pivotZ, rotationRad);

  const zMidOffset = asset.pivotZ === 'back' ? size.depth / 2 : 0;
  const worldCenterX = xMm + Math.sin(rotationRad) * zMidOffset;
  const worldCenterZ = yMm + Math.cos(rotationRad) * zMidOffset;
  let worldCenterY = elev.elevationMm + size.height / 2;
  if (asset.pivotY === 'center') worldCenterY = elev.elevationMm;
  if (asset.pivotY === 'top') worldCenterY = elev.elevationMm - size.height / 2;

  return {
    spec,
    asset,
    xMm,
    yMm,
    elevationMm: elev.elevationMm,
    rotationRad,
    size,
    footprintCornersMm,
    worldCenterMm: { x: worldCenterX, y: worldCenterY, z: worldCenterZ },
    placementSummary,
    elevationSource: elev.source,
    warning,
  };
}

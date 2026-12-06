import { getOpeningDimensions, getWallGeometry } from './placementSolver';
import type {
  FloorPlanSpec,
  ItemSpec,
  ResidentialStandards,
  ResolvedItem,
  ValidationIssue,
  Vec2Mm,
} from './types';

/** 2D 凸四边形 SAT 分离轴相交测试（允许 toleranceMm 毫米内边缘紧贴不算穿模） */
function obbOverlap2D(a: Vec2Mm[], b: Vec2Mm[], toleranceMm = 28): boolean {
  const polys = [a, b];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const ex = p2[0] - p1[0];
      const ey = p2[1] - p1[1];
      const len = Math.hypot(ex, ey);
      if (len < 1e-6) continue;
      const nx = -ey / len;
      const ny = ex / len;

      let minA = Infinity;
      let maxA = -Infinity;
      for (const p of a) {
        const proj = p[0] * nx + p[1] * ny;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }

      let minB = Infinity;
      let maxB = -Infinity;
      for (const p of b) {
        const proj = p[0] * nx + p[1] * ny;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }

      if (maxA - toleranceMm <= minB || maxB - toleranceMm <= minA) {
        return false;
      }
    }
  }
  return true;
}

function getVerticalRangeMm(item: ResolvedItem): [number, number] {
  if (item.asset.pivotY === 'bottom') {
    return [item.elevationMm, item.elevationMm + item.size.height];
  }
  if (item.asset.pivotY === 'center') {
    return [item.elevationMm - item.size.height / 2, item.elevationMm + item.size.height / 2];
  }
  return [item.elevationMm - item.size.height, item.elevationMm];
}

function shouldCheckCollision(item: ResolvedItem): boolean {
  if (item.asset.ignoreFloorCollision) return false;
  if (item.asset.mountType === 'ceiling') return false;
  if (item.asset.category === 'mep') return false;
  return true;
}

/**
 * 自动化住宅室内规范校验器：
 * 1. 未知资产/锚点解析降级提示；
 * 2. 实体家具三维穿模检测（水平 OBB + 垂直高度段重叠）；
 * 3. 门扇开启扇区干涉检测；
 * 4. 照明开关是否误置于门合页侧检测；
 * 5. 贴墙物体是否超出墙段边界检测。
 */
export function validateFloorPlan(
  plan: FloorPlanSpec,
  resolvedItems: ResolvedItem[],
  missingAssetItems: ItemSpec[],
  standards: ResidentialStandards
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  let seq = 1;

  // 1. 缺失资产
  for (const item of missingAssetItems) {
    issues.push({
      id: `issue_${seq++}`,
      severity: 'error',
      code: 'UNKNOWN_ASSET',
      message: `未找到标准资产 "${item.assetId}"（物体 ID: ${item.id}）`,
      itemIds: [item.id],
    });
  }

  // 2. 定位解析告警
  for (const r of resolvedItems) {
    if (r.warning) {
      issues.push({
        id: `issue_${seq++}`,
        severity: 'warning',
        code: 'PLACEMENT_FALLBACK',
        message: `${r.spec.label ?? r.asset.nameZh}：${r.warning}`,
        itemIds: [r.spec.id],
        positionMm: r.worldCenterMm,
      });
    }
  }

  // 3. 家具穿模检测（仅对同层空间实体家具检测）
  const collidable = resolvedItems.filter(shouldCheckCollision);
  for (let i = 0; i < collidable.length; i++) {
    const a = collidable[i];
    const [aY0, aY1] = getVerticalRangeMm(a);

    for (let j = i + 1; j < collidable.length; j++) {
      const b = collidable[j];
      // 允许餐椅合理推进餐桌/书桌下方（座高 < 桌面高且有明确相对关系或一方为椅子、一方为桌子）
      const isChairUnderTable =
        (a.asset.tags.includes('椅子') && (b.asset.tags.includes('桌子') || b.asset.tags.includes('餐桌') || b.asset.tags.includes('书桌'))) ||
        (b.asset.tags.includes('椅子') && (a.asset.tags.includes('桌子') || a.asset.tags.includes('餐桌') || a.asset.tags.includes('书桌')));
      if (isChairUnderTable) continue;

      // 允许淋浴花洒安装于玻璃淋浴房内部
      const isShowerInsideEnclosure =
        (a.asset.id === 'shower_enclosure' && b.asset.id === 'shower_set') ||
        (b.asset.id === 'shower_enclosure' && a.asset.id === 'shower_set');
      if (isShowerInsideEnclosure) continue;

      // 放置于另一件家具上的摆件不报穿模
      if (
        (a.spec.placement.mode === 'relative_to' &&
          a.spec.placement.targetItemId === b.spec.id &&
          a.spec.placement.relation === 'on_top') ||
        (b.spec.placement.mode === 'relative_to' &&
          b.spec.placement.targetItemId === a.spec.id &&
          b.spec.placement.relation === 'on_top')
      ) {
        continue;
      }

      const [bY0, bY1] = getVerticalRangeMm(b);
      const yOverlap = Math.min(aY1, bY1) - Math.max(aY0, bY0);
      if (yOverlap <= 40) continue;

      if (obbOverlap2D(a.footprintCornersMm, b.footprintCornersMm, 35)) {
        issues.push({
          id: `issue_${seq++}`,
          severity: 'warning',
          code: 'ITEM_COLLISION',
          message: `空间干涉：${a.spec.label ?? a.asset.nameZh} 与 ${b.spec.label ?? b.asset.nameZh} 存在重叠`,
          itemIds: [a.spec.id, b.spec.id],
          positionMm: {
            x: (a.worldCenterMm.x + b.worldCenterMm.x) / 2,
            y: Math.max(a.worldCenterMm.y, b.worldCenterMm.y),
            z: (a.worldCenterMm.z + b.worldCenterMm.z) / 2,
          },
        });
      }
    }
  }

  // 4. 开关误放门合页侧 & 贴墙越界检查
  const wallGeoMap = new Map(plan.walls.map((w) => [w.id, getWallGeometry(w, standards)]));
  for (const r of resolvedItems) {
    const p = r.spec.placement;
    if (p.mode === 'wall_attach') {
      if (
        r.asset.id.startsWith('switch_') &&
        p.anchor === 'opening_hinge'
      ) {
        issues.push({
          id: `issue_${seq++}`,
          severity: 'warning',
          code: 'SWITCH_ON_HINGE_SIDE',
          message: `规范提示：${r.spec.label ?? r.asset.nameZh} 放在了门合页侧，建议改用 anchor: "opening_latch"（门锁侧）`,
          itemIds: [r.spec.id],
          positionMm: r.worldCenterMm,
        });
      }

      const wg = wallGeoMap.get(p.wallId);
      if (wg) {
        const vx = r.worldCenterMm.x - wg.wall.start[0];
        const vy = r.worldCenterMm.z - wg.wall.start[1];
        const proj = vx * wg.tx + vy * wg.ty;
        if (proj < -120 || proj > wg.length + 120) {
          issues.push({
            id: `issue_${seq++}`,
            severity: 'warning',
            code: 'OUT_OF_WALL_BOUNDS',
            message: `${r.spec.label ?? r.asset.nameZh} 超出依附墙体 ${p.wallId} 长度范围`,
            itemIds: [r.spec.id],
            positionMm: r.worldCenterMm,
          });
        }
      }
    }
  }

  // 5. 平开门开启区干涉粗检（仅对落地大件家具检测）
  for (const opening of plan.openings) {
    if (opening.type !== 'entry_door' && opening.type !== 'interior_door') continue;
    const wg = wallGeoMap.get(opening.wallId);
    if (!wg) continue;
    const dim = getOpeningDimensions(opening, standards);
    const swingSide = opening.swingSide ?? 'right';
    const normal = swingSide === 'right' ? wg.normalRight : wg.normalLeft;
    const radius = Math.max(400, dim.width - 140);
    const cx =
      wg.wall.start[0] +
      wg.tx * opening.offsetAlongWall +
      normal[0] * (wg.thickness / 2 + radius * 0.48);
    const cy =
      wg.wall.start[1] +
      wg.ty * opening.offsetAlongWall +
      normal[1] * (wg.thickness / 2 + radius * 0.48);

    for (const item of collidable) {
      if (item.asset.mountType !== 'floor') continue;
      if (item.size.height < 120) continue; // 地毯等薄件不挡门
      const dx = item.worldCenterMm.x - cx;
      const dy = item.worldCenterMm.z - cy;
      const approxHalf = Math.min(item.size.width, item.size.depth) * 0.42;
      if (Math.hypot(dx, dy) < radius * 0.48 + approxHalf - 80) {
        issues.push({
          id: `issue_${seq++}`,
          severity: 'warning',
          code: 'DOOR_SWING_BLOCKED',
          message: `开门动线提示：${item.spec.label ?? item.asset.nameZh} 可能靠近门洞 ${opening.id} 开启扇区`,
          itemIds: [item.spec.id],
          positionMm: item.worldCenterMm,
        });
      }
    }
  }

  return issues;
}

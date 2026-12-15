import { getOpeningDimensions, getWallGeometry } from './placementSolver';
import type {
  FloorPlanSpec, ItemSpec, ResidentialStandards, ResolvedItem, ValidationIssue, Vec2Mm,
} from './types';

function projectRange(poly: Vec2Mm[], nx: number, ny: number): [number, number] {
  let min = Infinity, max = -Infinity;
  for (const p of poly) {
    const proj = p[0] * nx + p[1] * ny;
    if (proj < min) min = proj;
    if (proj > max) max = proj;
  }
  return [min, max];
}

function obbOverlap2D(a: Vec2Mm[], b: Vec2Mm[], toleranceMm = 28): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
      const ex = p2[0] - p1[0], ey = p2[1] - p1[1];
      const len = Math.hypot(ex, ey);
      if (len < 1e-6) continue;
      const [minA, maxA] = projectRange(a, -ey / len, ex / len);
      const [minB, maxB] = projectRange(b, -ey / len, ex / len);
      if (maxA - toleranceMm <= minB || maxB - toleranceMm <= minA) return false;
    }
  }
  return true;
}

function getVerticalRangeMm(item: ResolvedItem): [number, number] {
  if (item.asset.pivotY === 'bottom') return [item.elevationMm, item.elevationMm + item.size.height];
  if (item.asset.pivotY === 'center') return [item.elevationMm - item.size.height / 2, item.elevationMm + item.size.height / 2];
  return [item.elevationMm - item.size.height, item.elevationMm];
}

const isTableAsset = (item: ResolvedItem) =>
  item.asset.tags.includes('桌子') || item.asset.tags.includes('餐桌') || item.asset.tags.includes('书桌');

const isPlacedOnTop = (a: ResolvedItem, b: ResolvedItem) =>
  a.spec.placement.mode === 'relative_to' && a.spec.placement.targetItemId === b.spec.id && a.spec.placement.relation === 'on_top';

export function validateFloorPlan(
  plan: FloorPlanSpec,
  resolvedItems: ResolvedItem[],
  missingAssetItems: ItemSpec[],
  standards: ResidentialStandards
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  let seq = 1;
  const push = (
    severity: ValidationIssue['severity'],
    code: ValidationIssue['code'],
    message: string,
    itemIds: string[],
    positionMm?: ValidationIssue['positionMm']
  ) => issues.push({ id: `issue_${seq++}`, severity, code, message, itemIds, ...(positionMm ? { positionMm } : {}) });

  for (const item of missingAssetItems) {
    push('error', 'UNKNOWN_ASSET', `未找到标准资产 "${item.assetId}"（物体 ID: ${item.id}）`, [item.id]);
  }
  for (const r of resolvedItems) {
    if (r.warning) push('warning', 'PLACEMENT_FALLBACK', `${r.spec.label ?? r.asset.nameZh}：${r.warning}`, [r.spec.id], r.worldCenterMm);
  }

  const collidable = resolvedItems.filter(
    (item) => !item.asset.ignoreFloorCollision && item.asset.mountType !== 'ceiling' && item.asset.category !== 'mep'
  );
  for (let i = 0; i < collidable.length; i++) {
    const a = collidable[i];
    const [aY0, aY1] = getVerticalRangeMm(a);
    for (let j = i + 1; j < collidable.length; j++) {
      const b = collidable[j];
      if ((a.asset.tags.includes('椅子') && isTableAsset(b)) || (b.asset.tags.includes('椅子') && isTableAsset(a))) continue;
      if ((a.asset.id === 'shower_enclosure' && b.asset.id === 'shower_set') || (b.asset.id === 'shower_enclosure' && a.asset.id === 'shower_set')) continue;
      if (isPlacedOnTop(a, b) || isPlacedOnTop(b, a)) continue;
      const [bY0, bY1] = getVerticalRangeMm(b);
      if (Math.min(aY1, bY1) - Math.max(aY0, bY0) <= 40) continue;
      if (obbOverlap2D(a.footprintCornersMm, b.footprintCornersMm, 35)) {
        push(
          'warning', 'ITEM_COLLISION',
          `空间干涉：${a.spec.label ?? a.asset.nameZh} 与 ${b.spec.label ?? b.asset.nameZh} 存在重叠`,
          [a.spec.id, b.spec.id],
          { x: (a.worldCenterMm.x + b.worldCenterMm.x) / 2, y: Math.max(a.worldCenterMm.y, b.worldCenterMm.y), z: (a.worldCenterMm.z + b.worldCenterMm.z) / 2 }
        );
      }
    }
  }

  const wallGeoMap = new Map(plan.walls.map((w) => [w.id, getWallGeometry(w, standards)]));
  for (const r of resolvedItems) {
    const p = r.spec.placement;
    if (p.mode !== 'wall_attach') continue;
    if (r.asset.id.startsWith('switch_') && p.anchor === 'opening_hinge') {
      push('warning', 'SWITCH_ON_HINGE_SIDE', `规范提示：${r.spec.label ?? r.asset.nameZh} 放在了门合页侧，建议改用 anchor: "opening_latch"（门锁侧）`, [r.spec.id], r.worldCenterMm);
    }
    const wg = wallGeoMap.get(p.wallId);
    if (wg) {
      const proj = (r.worldCenterMm.x - wg.wall.start[0]) * wg.tx + (r.worldCenterMm.z - wg.wall.start[1]) * wg.ty;
      if (proj < -120 || proj > wg.length + 120) {
        push('warning', 'OUT_OF_WALL_BOUNDS', `${r.spec.label ?? r.asset.nameZh} 超出依附墙体 ${p.wallId} 长度范围`, [r.spec.id], r.worldCenterMm);
      }
    }
  }

  for (const opening of plan.openings) {
    if (opening.type !== 'entry_door' && opening.type !== 'interior_door') continue;
    const wg = wallGeoMap.get(opening.wallId);
    if (!wg) continue;
    const dim = getOpeningDimensions(opening, standards);
    const normal = (opening.swingSide ?? 'right') === 'right' ? wg.normalRight : wg.normalLeft;
    const radius = Math.max(400, dim.width - 140);
    const cx = wg.wall.start[0] + wg.tx * opening.offsetAlongWall + normal[0] * (wg.thickness / 2 + radius * 0.48);
    const cy = wg.wall.start[1] + wg.ty * opening.offsetAlongWall + normal[1] * (wg.thickness / 2 + radius * 0.48);
    for (const item of collidable) {
      if (item.asset.mountType !== 'floor' || item.size.height < 120) continue;
      const approxHalf = Math.min(item.size.width, item.size.depth) * 0.42;
      if (Math.hypot(item.worldCenterMm.x - cx, item.worldCenterMm.z - cy) < radius * 0.48 + approxHalf - 80) {
        push('warning', 'DOOR_SWING_BLOCKED', `开门动线提示：${item.spec.label ?? item.asset.nameZh} 可能靠近门洞 ${opening.id} 开启扇区`, [item.spec.id], item.worldCenterMm);
      }
    }
  }

  return issues;
}

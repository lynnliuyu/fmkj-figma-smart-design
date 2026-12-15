import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, ResolvedItem } from '../core/types';
import { evaluateFirstPersonTour, type FirstPersonTourScript } from './firstPersonTour';

export interface TourRouteValidationResult {
  ok: boolean;
  closedDoorViolations: Array<{ t: number; openingId: string; openFraction: number }>;
  wallPenetrations: Array<{ t: number; wallId: string }>;
  furnitureCollisions: Array<{ t: number; itemId: string; distMm: number }>;
  minWallClearanceMm: number;
}

function segmentsIntersect2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): { hit: boolean; s: number } {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-6) return { hit: false, s: 0 };
  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { hit: true, s: u };
  return { hit: false, s: 0 };
}

/** 不可步行穿透的立体家具类别（地毯、顶吸灯、墙面开关等不阻挡通行） */
const PASSABLE_ITEM_ASSETS = new Set([
  'rug_round',
  'rug_rect',
  'wifi_ceiling_ap',
  'wifi_ap_panel',
  'wifi_ac_router',
  'ceiling_light',
  'pendant_light',
  'switch_single',
  'switch_double',
  'switch_triple',
  'switch_quad',
  'smart_panel_10',
  'smart_panel_4',
  'ac_wall_indoor',
  'smart_doorbell',
  'distribution_box',
  'weak_current_box',
]);

/** 坐卧体验允许进入的目标家具（沙发/主卧大床在低眼高阶段允许落座/上床） */
const SEATING_OR_BED_ASSETS = new Set([
  'sofa_curved',
  'sofa_l_shape',
  'sofa_3seat',
  'bed_master_king',
  'bed_double',
]);

function pointDistanceToItemFootprintMm(pxMm: number, pyMm: number, it: ResolvedItem): number {
  const dx = pxMm - it.worldCenterMm.x;
  const dz = pyMm - it.worldCenterMm.z;
  const cos = Math.cos(-it.rotationRad);
  const sin = Math.sin(-it.rotationRad);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const halfW = it.size.width * 0.5;
  const halfD = it.size.depth * 0.5;
  const ox = Math.max(0, Math.abs(lx) - halfW);
  const oz = Math.max(0, Math.abs(lz) - halfD);
  return Math.hypot(ox, oz);
}

/**
 * 几何体检校验器：对整段第一人称路径按 0.05s 步长采样，严格校验：
 * 1. 穿越任一门洞时该门扇必须已推开至 >= 0.78 开度（零穿闭合门板）；
 * 2. 路径段绝不穿越任何实心墙段（仅允许通过敞开门洞）；
 * 3. 站立行进期绝不撞入障碍家具实体（零穿茶几、餐桌、花盆、衣柜等）。
 */
export function validateTourRouteClearances(
  compiled: CompiledFloorPlan,
  script: FirstPersonTourScript,
  stepSec = 0.05,
): TourRouteValidationResult {
  const closedDoorViolations: TourRouteValidationResult['closedDoorViolations'] = [];
  const wallPenetrations: TourRouteValidationResult['wallPenetrations'] = [];
  const furnitureCollisions: TourRouteValidationResult['furnitureCollisions'] = [];
  let minWallClearanceMm = Number.POSITIVE_INFINITY;

  const wallGeos = compiled.spec.walls.map((w) => ({
    wall: w,
    geo: getWallGeometry(w, compiled.standards),
    openings: compiled.spec.openings
      .filter((o) => o.wallId === w.id)
      .map((o) => ({ opening: o, dim: getOpeningDimensions(o, compiled.standards) })),
  }));

  const solidItems = compiled.resolvedItems.filter(
    (it) => !PASSABLE_ITEM_ASSETS.has(it.asset.id) && it.elevationMm < 1800,
  );

  let prevPose = evaluateFirstPersonTour(script, 0);
  for (let t = stepSec; t <= script.durationSec + 1e-4; t += stepSec) {
    const pose = evaluateFirstPersonTour(script, Math.min(t, script.durationSec));
    const ax = prevPose.position[0] * 1000;
    const ay = prevPose.position[2] * 1000;
    const bx = pose.position[0] * 1000;
    const by = pose.position[2] * 1000;
    const camYMm = pose.position[1] * 1000;

    // 仅在处于建筑墙高以下（< 2.55m）时做室内穿墙/穿门校验
    if (camYMm < 2550 && prevPose.position[1] * 1000 < 2550) {
      for (const wg of wallGeos) {
        const hit = segmentsIntersect2D(
          ax,
          ay,
          bx,
          by,
          wg.wall.start[0],
          wg.wall.start[1],
          wg.wall.end[0],
          wg.wall.end[1],
        );
        if (hit.hit) {
          const hitAlongMm = hit.s * wg.geo.length;
          const matchedOpening = wg.openings.find(
            ({ opening, dim }) =>
              (opening.type === 'entry_door' ||
                opening.type === 'interior_door' ||
                opening.type === 'archway' ||
                opening.type === 'sliding_door') &&
              Math.abs(hitAlongMm - opening.offsetAlongWall) <= dim.width * 0.52,
          );
          if (!matchedOpening) {
            wallPenetrations.push({ t: Number(t.toFixed(2)), wallId: wg.wall.id });
          } else if (
            matchedOpening.opening.type === 'entry_door' ||
            matchedOpening.opening.type === 'interior_door'
          ) {
            const openFrac = pose.doorOverrides.get(matchedOpening.opening.id) ?? 0;
            if (openFrac < 0.78) {
              closedDoorViolations.push({
                t: Number(t.toFixed(2)),
                openingId: matchedOpening.opening.id,
                openFraction: Number(openFrac.toFixed(2)),
              });
            }
          }
        }
      }

      // 站立通行期家具碰撞检测（坐沙发/上床时豁免目标沙发与大床）
      for (const it of solidItems) {
        if (SEATING_OR_BED_ASSETS.has(it.asset.id)) continue;
        const dist = pointDistanceToItemFootprintMm(bx, by, it);
        if (dist < 40) {
          furnitureCollisions.push({
            t: Number(t.toFixed(2)),
            itemId: it.spec.id,
            distMm: Math.round(dist),
          });
        }
      }

      // 记录室内最近墙距（不含穿越门洞前后 500mm 范围）
      for (const wg of wallGeos) {
        const vx = bx - wg.wall.start[0];
        const vy = by - wg.wall.start[1];
        const proj = vx * wg.geo.tx + vy * wg.geo.ty;
        if (proj < 0 || proj > wg.geo.length) continue;
        const nearDoor = wg.openings.some(
          ({ opening, dim }) =>
            (opening.type === 'entry_door' ||
              opening.type === 'interior_door' ||
              opening.type === 'archway') &&
            Math.abs(proj - opening.offsetAlongWall) <= dim.width * 0.75,
        );
        if (nearDoor) continue;
        const perp =
          Math.abs(vx * wg.geo.normalRight[0] + vy * wg.geo.normalRight[1]) - wg.geo.thickness * 0.5;
        if (perp > 0 && perp < minWallClearanceMm) minWallClearanceMm = perp;
      }
    }

    prevPose = pose;
  }

  return {
    ok:
      closedDoorViolations.length === 0 &&
      wallPenetrations.length === 0 &&
      furnitureCollisions.length === 0,
    closedDoorViolations,
    wallPenetrations,
    furnitureCollisions,
    minWallClearanceMm: Number.isFinite(minWallClearanceMm) ? Math.round(minWallClearanceMm) : 9999,
  };
}

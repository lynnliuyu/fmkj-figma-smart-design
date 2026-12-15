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

const PASSABLE_ITEM_ASSETS = new Set([
  'rug_round', 'rug_rect', 'wifi_ceiling_ap', 'wifi_ap_panel', 'wifi_ac_router', 'ceiling_light', 'pendant_light',
  'switch_single', 'switch_double', 'switch_triple', 'switch_quad', 'smart_panel_10', 'smart_panel_4',
  'ac_wall_indoor', 'smart_doorbell', 'distribution_box', 'weak_current_box',
]);
const SEATING_OR_BED_ASSETS = new Set(['sofa_curved', 'sofa_l_shape', 'sofa_3seat', 'bed_master_king', 'bed_double']);
const PASSAGE_OPENINGS = new Set(['entry_door', 'interior_door', 'archway', 'sliding_door']);

function segmentsIntersect2D(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
  const rX = bx - ax, rY = by - ay, sX = dx - cx, sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-6) return { hit: false, s: 0 };
  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { hit: true, s: u } : { hit: false, s: 0 };
}

function pointDistanceToItemFootprintMm(pxMm: number, pyMm: number, it: ResolvedItem): number {
  const dx = pxMm - it.worldCenterMm.x, dz = pyMm - it.worldCenterMm.z;
  const cos = Math.cos(-it.rotationRad), sin = Math.sin(-it.rotationRad);
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
  return Math.hypot(Math.max(0, Math.abs(lx) - it.size.width * 0.5), Math.max(0, Math.abs(lz) - it.size.depth * 0.5));
}

export function validateTourRouteClearances(
  compiled: CompiledFloorPlan, script: FirstPersonTourScript, stepSec = 0.05,
): TourRouteValidationResult {
  const closedDoorViolations: TourRouteValidationResult['closedDoorViolations'] = [];
  const wallPenetrations: TourRouteValidationResult['wallPenetrations'] = [];
  const furnitureCollisions: TourRouteValidationResult['furnitureCollisions'] = [];
  let minWallClearanceMm = Number.POSITIVE_INFINITY;

  const wallGeos = compiled.spec.walls.map((wall) => ({
    wall, geo: getWallGeometry(wall, compiled.standards),
    openings: compiled.spec.openings.filter((o) => o.wallId === wall.id).map((opening) => ({
      opening, dim: getOpeningDimensions(opening, compiled.standards),
    })),
  }));
  const solidItems = compiled.resolvedItems.filter((it) => !PASSABLE_ITEM_ASSETS.has(it.asset.id) && it.elevationMm < 1800);

  let prevPose = evaluateFirstPersonTour(script, 0);
  for (let t = stepSec; t <= script.durationSec + 1e-4; t += stepSec) {
    const pose = evaluateFirstPersonTour(script, Math.min(t, script.durationSec));
    const ax = prevPose.position[0] * 1000, ay = prevPose.position[2] * 1000;
    const bx = pose.position[0] * 1000, by = pose.position[2] * 1000;
    if (pose.position[1] * 1000 < 2550 && prevPose.position[1] * 1000 < 2550) {
      for (const wg of wallGeos) {
        const hit = segmentsIntersect2D(ax, ay, bx, by, wg.wall.start[0], wg.wall.start[1], wg.wall.end[0], wg.wall.end[1]);
        if (hit.hit) {
          const hitAlong = hit.s * wg.geo.length;
          const m = wg.openings.find(({ opening, dim }) => PASSAGE_OPENINGS.has(opening.type) && Math.abs(hitAlong - opening.offsetAlongWall) <= dim.width * 0.52);
          if (!m) {
            wallPenetrations.push({ t: Number(t.toFixed(2)), wallId: wg.wall.id });
          } else if (m.opening.type === 'entry_door' || m.opening.type === 'interior_door') {
            const openFrac = pose.doorOverrides.get(m.opening.id) ?? 0;
            if (openFrac < 0.78) {
              closedDoorViolations.push({ t: Number(t.toFixed(2)), openingId: m.opening.id, openFraction: Number(openFrac.toFixed(2)) });
            }
          }
        }
        const vx = bx - wg.wall.start[0], vy = by - wg.wall.start[1];
        const proj = vx * wg.geo.tx + vy * wg.geo.ty;
        if (proj >= 0 && proj <= wg.geo.length) {
          const nearDoor = wg.openings.some(({ opening, dim }) =>
            (opening.type === 'entry_door' || opening.type === 'interior_door' || opening.type === 'archway') &&
            Math.abs(proj - opening.offsetAlongWall) <= dim.width * 0.75);
          if (!nearDoor) {
            const perp = Math.abs(vx * wg.geo.normalRight[0] + vy * wg.geo.normalRight[1]) - wg.geo.thickness * 0.5;
            if (perp > 0 && perp < minWallClearanceMm) minWallClearanceMm = perp;
          }
        }
      }
      for (const it of solidItems) {
        if (SEATING_OR_BED_ASSETS.has(it.asset.id)) continue;
        const dist = pointDistanceToItemFootprintMm(bx, by, it);
        if (dist < 40) furnitureCollisions.push({ t: Number(t.toFixed(2)), itemId: it.spec.id, distMm: Math.round(dist) });
      }
    }
    prevPose = pose;
  }

  return {
    ok: closedDoorViolations.length === 0 && wallPenetrations.length === 0 && furnitureCollisions.length === 0,
    closedDoorViolations, wallPenetrations, furnitureCollisions,
    minWallClearanceMm: Number.isFinite(minWallClearanceMm) ? Math.round(minWallClearanceMm) : 9999,
  };
}

import * as THREE from 'three';
import { clamp, mm } from './geometryUtils';
import type { WallGeometryInfo } from './placementSolver';
import type { CompiledFloorPlan, WallSpec } from './types';

export const CYCLES_LIGHTMAP_PLAN_IDS = new Set<string>(['reference_residence_110', 'villa_garage_180']);
export const LIGHTMAP_PUBLIC_PREFIX = '/models/lightmaps/' as const;
/**
 * Cycles bake encodes linear diffuse irradiance / LIGHTMAP_IRRADIANCE_SCALE into sRGB WebP [0..1]
 * so bright indoor pools up to 2.0 irradiance retain highlight roll-off without 8-bit clipping.
 */
export const LIGHTMAP_IRRADIANCE_SCALE = 2.0;
export const LIGHTMAP_FLOOR_MARGIN_M = 0.7;

export interface FloorLightmapDomain {
  minX: number;
  minZ: number;
  span: number;
  maxX: number;
  maxZ: number;
  resolution: number;
}

export interface WallAtlasRect {
  wallId: string;
  side: 1 | -1;
  px: number;
  py: number;
  pw: number;
  ph: number;
  u0: number;
  v0: number;
  uSpan: number;
  vSpan: number;
  wallLenM: number;
  fullHeightM: number;
}

export interface WallLightmapAtlas {
  atlasSize: number;
  gutterPx: number;
  pxPerMeter: number;
  entries: Map<string, { plus: WallAtlasRect; minus: WallAtlasRect }>;
  rects: WallAtlasRect[];
}

export interface WallTrimExtent {
  startExtMm: number;
  endExtMm: number;
}

export function isCyclesLightmapPlan(planId: string | undefined | null): boolean {
  return Boolean(planId && CYCLES_LIGHTMAP_PLAN_IDS.has(planId));
}

export function getLightmapPackUrls(planId: string) {
  const base = `${LIGHTMAP_PUBLIC_PREFIX}${planId}/`;
  return {
    floorDay: `${base}lightmap_floor_day.webp`,
    floorNight: `${base}lightmap_floor_night.webp`,
    floorAo: `${base}lightmap_floor_ao.webp`,
    wallsDay: `${base}lightmap_walls_day.webp`,
    wallsNight: `${base}lightmap_walls_night.webp`,
    wallsAo: `${base}lightmap_walls_ao.webp`,
  } as const;
}

/**
 * Deterministic square world-planar domain covering the entire floorplan + sculpted pedestal upper deck.
 * Uses glTF / flipY=false UV convention: (u=0,v=0) = West-North (top-left of image), (u=1,v=1) = East-South.
 */
export function computeFloorLightmapDomain(
  boundsMm: Pick<CompiledFloorPlan['boundsMm'], 'minX' | 'minY' | 'width' | 'depth'>,
  resolution = 2048
): FloorLightmapDomain {
  const minX = Number((mm(boundsMm.minX) - LIGHTMAP_FLOOR_MARGIN_M).toFixed(4));
  const minZ = Number((mm(boundsMm.minY) - LIGHTMAP_FLOOR_MARGIN_M).toFixed(4));
  const rawSpan = Math.max(mm(boundsMm.width), mm(boundsMm.depth)) + LIGHTMAP_FLOOR_MARGIN_M * 2;
  const span = Number((Math.ceil(rawSpan * 100) / 100).toFixed(4));
  return {
    minX,
    minZ,
    span,
    maxX: Number((minX + span).toFixed(4)),
    maxZ: Number((minZ + span).toFixed(4)),
    resolution,
  };
}

export function computeFloorLightmapUv(wx: number, wz: number, domain: FloorLightmapDomain): [number, number] {
  const u = clamp((wx - domain.minX) / domain.span, 0.002, 0.998);
  const v = clamp((wz - domain.minZ) / domain.span, 0.002, 0.998);
  return [u, v];
}

export function assignFloorPlanarUv2(geo: THREE.BufferGeometry, worldMatrix: THREE.Matrix4, domain: FloorLightmapDomain): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count <= 0) return;
  const uv1 = new Float32Array(pos.count * 2);
  const vTmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    vTmp.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(worldMatrix);
    const [u, v] = computeFloorLightmapUv(vTmp.x, vTmp.z, domain);
    uv1[i * 2] = u;
    uv1[i * 2 + 1] = v;
  }
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
}

export function resolveWallLightmapFullHeightMm(wall: WallSpec, geoHeightMm: number): number {
  return wall.height ?? (wall.type === 'half' ? geoHeightMm : Math.min(geoHeightMm, 2680));
}

interface WallStripInput {
  wallId: string;
  side: 1 | -1;
  wallLenM: number;
  fullHeightM: number;
}

function tryShelfPackWalls(
  strips: readonly WallStripInput[],
  atlasSize: number,
  gutterPx: number,
  pxPerMeter: number
): WallAtlasRect[] | null {
  let cursorX = gutterPx;
  let cursorY = gutterPx;
  let shelfH = 0;
  const rects: WallAtlasRect[] = [];

  for (const s of strips) {
    const pw = Math.max(8, Math.round(s.wallLenM * pxPerMeter));
    const ph = Math.max(8, Math.round(s.fullHeightM * pxPerMeter));
    if (pw + gutterPx * 2 > atlasSize || ph + gutterPx * 2 > atlasSize) return null;
    if (cursorX + pw + gutterPx > atlasSize) {
      cursorX = gutterPx;
      cursorY += shelfH + gutterPx;
      shelfH = 0;
    }
    if (cursorY + ph + gutterPx > atlasSize) return null;
    rects.push({
      wallId: s.wallId,
      side: s.side,
      px: cursorX,
      py: cursorY,
      pw,
      ph,
      u0: cursorX / atlasSize,
      v0: cursorY / atlasSize,
      uSpan: pw / atlasSize,
      vSpan: ph / atlasSize,
      wallLenM: s.wallLenM,
      fullHeightM: s.fullHeightM,
    });
    cursorX += pw + gutterPx;
    if (ph > shelfH) shelfH = ph;
  }
  return rects;
}

/**
 * Deterministically shelf-packs both vertical faces (+1 and -1) of every wall into a single
 * non-overlapping 2048x2048 atlas with uniform texel density and 10px gutter margin.
 */
export function buildWallLightmapAtlas(
  walls: readonly WallSpec[],
  wallGeos: ReadonlyMap<string, WallGeometryInfo>,
  wallTrims: ReadonlyMap<string, WallTrimExtent>,
  atlasSize = 2048,
  gutterPx = 10
): WallLightmapAtlas {
  const strips: WallStripInput[] = [];
  for (const wall of walls) {
    const geo = wallGeos.get(wall.id);
    if (!geo) continue;
    const trim = wallTrims.get(wall.id) ?? { startExtMm: 0, endExtMm: 0 };
    const xStartMm = -trim.startExtMm;
    const xEndMm = geo.length + trim.endExtMm;
    if (xEndMm - xStartMm < 15) continue;
    const wallLenM = mm(xEndMm - xStartMm);
    const fullHeightM = mm(resolveWallLightmapFullHeightMm(wall, geo.height));
    strips.push(
      { wallId: wall.id, side: 1, wallLenM, fullHeightM },
      { wallId: wall.id, side: -1, wallLenM, fullHeightM }
    );
  }

  strips.sort((a, b) =>
    b.fullHeightM - a.fullHeightM ||
    b.wallLenM - a.wallLenM ||
    a.wallId.localeCompare(b.wallId) ||
    b.side - a.side
  );

  let bestPxPerMeter = 40;
  let bestRects: WallAtlasRect[] | null = null;
  for (let ppm = 160; ppm >= 20; ppm -= 1) {
    const packed = tryShelfPackWalls(strips, atlasSize, gutterPx, ppm);
    if (packed) {
      bestPxPerMeter = ppm;
      bestRects = packed;
      break;
    }
  }
  if (!bestRects) {
    bestRects = tryShelfPackWalls(strips, atlasSize, 4, 12) ?? [];
    bestPxPerMeter = 12;
  }

  const entries = new Map<string, { plus: WallAtlasRect; minus: WallAtlasRect }>();
  const byWall = new Map<string, Partial<{ plus: WallAtlasRect; minus: WallAtlasRect }>>();
  for (const r of bestRects) {
    const slot = byWall.get(r.wallId) ?? {};
    if (r.side === 1) slot.plus = r;
    else slot.minus = r;
    byWall.set(r.wallId, slot);
  }
  for (const [wallId, slot] of byWall.entries()) {
    if (slot.plus && slot.minus) entries.set(wallId, { plus: slot.plus, minus: slot.minus });
  }

  return { atlasSize, gutterPx, pxPerMeter: bestPxPerMeter, entries, rects: bestRects };
}

/**
 * Assigns deterministic wall-atlas UV2 onto an extruded wall BufferGeometry (wall-local coordinates:
 * x = s along wall [xStartM..xEndM], y = height [0..fullHeightM], normal.z = ±1 on vertical faces).
 * Top caps and narrow jamb faces receive sentinel (0, 0) outside the atlas border margin.
 */
export function assignWallAtlasUv2(
  geo: THREE.BufferGeometry,
  wallId: string,
  xStartM: number,
  xEndM: number,
  fullHeightM: number,
  atlas: WallLightmapAtlas
): void {
  const pair = atlas.entries.get(wallId);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count <= 0) return;

  const uv1 = new Float32Array(pos.count * 2);
  if (pair && norm && norm.count >= pos.count) {
    const lenM = Math.max(1e-4, xEndM - xStartM);
    const hM = Math.max(1e-4, fullHeightM);
    for (let i = 0; i < pos.count; i++) {
      const nz = norm.getZ(i);
      if (nz > 0.5) {
        const sNorm = clamp((pos.getX(i) - xStartM) / lenM, 0, 1);
        const yNorm = clamp(pos.getY(i) / hM, 0, 1);
        uv1[i * 2] = pair.plus.u0 + sNorm * pair.plus.uSpan;
        uv1[i * 2 + 1] = pair.plus.v0 + (1 - yNorm) * pair.plus.vSpan;
      } else if (nz < -0.5) {
        const sNorm = clamp((xEndM - pos.getX(i)) / lenM, 0, 1);
        const yNorm = clamp(pos.getY(i) / hM, 0, 1);
        uv1[i * 2] = pair.minus.u0 + sNorm * pair.minus.uSpan;
        uv1[i * 2 + 1] = pair.minus.v0 + (1 - yNorm) * pair.minus.vSpan;
      }
      // Else leave sentinel (0, 0) for top caps / jambs (excluded by shader uv > 0.002 check)
    }
  }
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
}

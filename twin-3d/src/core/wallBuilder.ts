import * as THREE from 'three';
import {
  assignFloorPlanarUv2,
  assignWallAtlasUv2,
  buildWallLightmapAtlas,
  computeFloorLightmapDomain,
  isCyclesLightmapPlan,
  type FloorLightmapDomain,
  type WallLightmapAtlas,
} from './cyclesLightmapUv';
import { makeBoxPart, makeCylinderPart, mm, RENDERED_FULL_WALL_MAX_HEIGHT_MM } from './geometryUtils';
import { getDoorFinishes } from './materials';
import { mergeGroupMeshesByMaterial } from './meshMerge';
import { scheduleOpeningGlbUpgrade } from './openingGlbAssembler';
import { sanitizeClippedWallOpenings, type ClippedWallOpening } from './openingSanitizer';
import { buildSwimmingPoolAssembly, isGarageRoom, isSwimmingPoolRoom, type PoolWaterRig } from './poolWaterBuilder';
import { getOpeningDimensions, getPolygonCentroid, getWallGeometry, type WallGeometryInfo } from './placementSolver';
import type { FloorPlanSpec, OpeningSpec, ResidentialStandards, RoomSpec, WallDisplayMode, WallSpec, WhiteModelMaterials } from './types';

type MaterialRole = Parameters<WhiteModelMaterials['get']>[0];
export type FloorMaterialRole = 'floor' | 'floorWood' | 'floorWet' | 'floorGarage' | 'floorDeck' | 'floorPorch';

export interface WallRuntimeHandle {
  wallId: string;
  wall: WallSpec;
  fullGroup: THREE.Group;
  cutGroup: THREE.Group;
  ensureCutGroup?: () => void;
  outwardNormal2D: [number, number] | null;
  midpointWorldM: THREE.Vector3;
  fullHeightMm: number;
  cutHeightMm: number;
  isCut: boolean;
}

export interface ArchitectureBuildResult {
  group: THREE.Group;
  wallHandles: WallRuntimeHandle[];
  poolWaterRigs: PoolWaterRig[];
  floorLightmapDomain: FloorLightmapDomain | null;
  wallLightmapAtlas: WallLightmapAtlas | null;
  setWallDisplayMode: (mode: WallDisplayMode, cameraPosition?: THREE.Vector3) => Set<string>;
}

export interface BuildArchitectureOptions {
  skipCutGroup?: boolean;
  skipOpeningGlbs?: boolean;
}

const SLAB_THICKNESS_MM = 55;
const _clearanceCorner = new THREE.Vector3();

interface PartOpts {
  edges?: boolean; subtleEdges?: boolean; castShadow?: boolean; receiveShadow?: boolean;
  radiusMm?: number; renderOrder?: number; name?: string; userData?: Record<string, unknown>;
}

function addBox(
  parent: THREE.Object3D, materials: WhiteModelMaterials,
  w: number, h: number, d: number, x: number, y: number, z: number, role: MaterialRole, opts?: PartOpts
): THREE.Mesh {
  const m = makeBoxPart({
    w, h, d, x, y, z, role, materials,
    edges: opts?.edges ?? false, subtleEdges: opts?.subtleEdges,
    castShadow: opts?.castShadow ?? false, receiveShadow: opts?.receiveShadow ?? true, radiusMm: opts?.radiusMm ?? 0,
  });
  if (opts?.renderOrder !== undefined) m.renderOrder = opts.renderOrder;
  if (opts?.name) m.name = opts.name;
  if (opts?.userData) m.userData = opts.userData;
  parent.add(m);
  return m;
}

function addCyl(
  parent: THREE.Object3D, materials: WhiteModelMaterials,
  radiusTop: number, radiusBottom: number, height: number, x: number, y: number, z: number,
  role: MaterialRole, radialSegments = 8, renderOrder?: number
): THREE.Mesh {
  const m = makeCylinderPart({
    radiusTop, radiusBottom, height, radialSegments, rotX: Math.PI / 2,
    x, y, z, role, materials, edges: false, castShadow: false,
  });
  if (renderOrder !== undefined) m.renderOrder = renderOrder;
  parent.add(m);
  return m;
}

interface WallVisualProfile {
  visualThickMm: number; zCenterMm: number; outerInsetMm: number; origHalfMm: number;
}
interface WallTrimInfo {
  startExtMm: number; endExtMm: number;
}

export function computeVisualProfile(geo: WallGeometryInfo): WallVisualProfile {
  const origHalfMm = geo.thickness / 2;
  if (geo.wall.type === 'exterior') {
    // Issue #781: Architectural solid exterior profile (118mm, inner face locked to origHalfMm so zero furniture/devices shift)
    const visualThickMm = Math.min(geo.thickness, 118);
    return { visualThickMm, zCenterMm: origHalfMm - visualThickMm / 2, outerInsetMm: origHalfMm - visualThickMm, origHalfMm };
  }
  // Issue #781: Thicken paper-thin interior partitions (60 -> 96mm, half 88 -> 108mm) while staying strictly <= structural thickness
  const visualThickMm = Math.min(geo.thickness, geo.wall.type === 'half' ? 108 : 96);
  return { visualThickMm, zCenterMm: 0, outerInsetMm: -visualThickMm / 2, origHalfMm };
}

/** Canonical wall profile used when the static Cycles WebP lightmaps were baked (bit-exact UV2 atlas alignment). */
function computeCyclesCanonicalProfile(geo: WallGeometryInfo): WallVisualProfile {
  const origHalfMm = geo.thickness / 2;
  if (geo.wall.type === 'exterior') {
    const visualThickMm = Math.min(geo.thickness, 92);
    return { visualThickMm, zCenterMm: origHalfMm - visualThickMm / 2, outerInsetMm: origHalfMm - visualThickMm, origHalfMm };
  }
  const visualThickMm = Math.min(geo.thickness, geo.wall.type === 'half' ? 88 : 60);
  return { visualThickMm, zCenterMm: 0, outerInsetMm: -visualThickMm / 2, origHalfMm };
}

function computeWallTrims(
  walls: WallSpec[],
  wallGeos: Map<string, WallGeometryInfo>,
  profiles: Map<string, WallVisualProfile>
): Map<string, WallTrimInfo> {
  const trims = new Map<string, WallTrimInfo>(walls.map((w) => [w.id, { startExtMm: 0, endExtMm: 0 }]));
  const ptNear = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= 35;
  const ptOnSegment = (pt: [number, number], seg: WallGeometryInfo): boolean => {
    const vx = pt[0] - seg.wall.start[0], vy = pt[1] - seg.wall.start[1];
    const proj = vx * seg.tx + vy * seg.ty;
    return proj >= -25 && proj <= seg.length + 25 && Math.abs(vx * seg.normalRight[0] + vy * seg.normalRight[1]) <= seg.thickness * 0.65 + 20;
  };

  const extWalls = walls.filter((w) => w.type === 'exterior');
  for (const w1 of extWalls) {
    const g1 = wallGeos.get(w1.id)!, p1 = profiles.get(w1.id)!;
    for (const w2 of extWalls) {
      if (w1.id === w2.id || !ptNear(w1.end, w2.start)) continue;
      const g2 = wallGeos.get(w2.id)!, p2 = profiles.get(w2.id)!;
      const cross = g1.tx * g2.ty - g1.ty * g2.tx;
      const origHalf = Math.max(p1.origHalfMm, p2.origHalfMm);
      const outerInset = Math.max(p1.outerInsetMm, p2.outerInsetMm);
      if (cross > 0.2) { trims.get(w1.id)!.endExtMm = -outerInset; trims.get(w2.id)!.startExtMm = -origHalf; }
      else if (cross < -0.2) { trims.get(w1.id)!.endExtMm = outerInset; trims.get(w2.id)!.startExtMm = origHalf; }
    }
  }

  const wallIndex = new Map<string, number>(walls.map((w, idx) => [w.id, idx]));
  const hasCollinearContinuation = (w: WallSpec, pt: [number, number]): boolean => {
    const g = wallGeos.get(w.id)!;
    return walls.some((mate) => {
      if (mate.id === w.id) return false;
      const mg = wallGeos.get(mate.id)!;
      return Math.abs(g.tx * mg.tx + g.ty * mg.ty) >= 0.92 && (ptNear(pt, mate.start) || ptNear(pt, mate.end));
    });
  };

  for (const w of walls) {
    if (w.type === 'exterior') continue;
    const g = wallGeos.get(w.id)!, t = trims.get(w.id)!, wIdx = wallIndex.get(w.id)!;
    const handleEnd = (pt: [number, number], isStart: boolean) => {
      if (hasCollinearContinuation(w, pt)) return;
      for (const other of walls) {
        if (other.id === w.id) continue;
        const og = wallGeos.get(other.id)!;
        if (Math.abs(g.tx * og.tx + g.ty * og.ty) > 0.35 || !ptOnSegment(pt, og)) continue;
        const op = profiles.get(other.id)!;
        const retreat = other.type === 'exterior' ? op.origHalfMm : op.visualThickMm / 2;
        const otherIsCornerEnd = other.type !== 'exterior' && (ptNear(pt, other.start) || ptNear(pt, other.end)) && !hasCollinearContinuation(other, pt);
        if (otherIsCornerEnd && wIdx < wallIndex.get(other.id)!) {
          const ext = op.visualThickMm / 2;
          if (isStart) t.startExtMm = Math.max(t.startExtMm, ext); else t.endExtMm = Math.max(t.endExtMm, ext);
        } else {
          if (isStart) t.startExtMm = Math.min(t.startExtMm, -retreat); else t.endExtMm = Math.min(t.endExtMm, -retreat);
        }
      }
    };
    handleEnd(w.start, true);
    handleEnd(w.end, false);
  }
  return trims;
}

export function buildArchitecture(
  plan: FloorPlanSpec,
  standards: ResidentialStandards,
  boundsMm: { minX: number; maxX: number; minY: number; maxY: number; width: number; depth: number; centerX: number; centerY: number },
  materials: WhiteModelMaterials,
  options?: BuildArchitectureOptions
): ArchitectureBuildResult {
  const skipCutGroup = Boolean(options?.skipCutGroup);
  const skipOpeningGlbs = Boolean(options?.skipOpeningGlbs);
  const root = new THREE.Group();
  root.name = 'architecture_root';

  const wallGeos = new Map<string, WallGeometryInfo>();
  const profiles = new Map<string, WallVisualProfile>();
  const canonicalProfiles = new Map<string, WallVisualProfile>();
  for (const w of plan.walls) {
    const geo = getWallGeometry(w, standards);
    wallGeos.set(w.id, geo);
    profiles.set(w.id, computeVisualProfile(geo));
    canonicalProfiles.set(w.id, computeCyclesCanonicalProfile(geo));
  }
  const wallTrims = computeWallTrims(plan.walls, wallGeos, profiles);
  const useCyclesLightmap = isCyclesLightmapPlan(plan.meta.id);
  const cyclesAtlasTrims = useCyclesLightmap ? computeWallTrims(plan.walls, wallGeos, canonicalProfiles) : null;
  const floorLightmapDomain = useCyclesLightmap ? computeFloorLightmapDomain(boundsMm) : null;
  const wallLightmapAtlas = useCyclesLightmap ? buildWallLightmapAtlas(plan.walls, wallGeos, cyclesAtlasTrims!) : null;
  for (const role of ['floor', 'floorWood', 'floorWet', 'floorGarage', 'floorDeck', 'floorPorch', 'wall'] as const) {
    materials.get(role).userData.requiresUv1 = useCyclesLightmap;
  }

  const floorGroup = new THREE.Group();
  floorGroup.name = 'room_floors';
  const roomFloorRoles: Record<string, FloorMaterialRole> = {};
  const poolWaterRigs: PoolWaterRig[] = [];
  for (const room of plan.rooms) {
    if (isSwimmingPoolRoom(room)) {
      roomFloorRoles[room.id] = 'floorWet';
      const poolRig = buildSwimmingPoolAssembly(room);
      if (poolRig) { floorGroup.add(poolRig.group); poolWaterRigs.push(poolRig); continue; }
    }
    const floorRole = resolveRoomFloorRole(room);
    roomFloorRoles[room.id] = floorRole;
    const mesh = buildRoomFloorSlab(room, materials, floorRole);
    if (mesh) floorGroup.add(mesh);
  }
  floorGroup.userData = { roomFloorRoles };

  for (const wall of plan.walls) {
    const geo = wallGeos.get(wall.id)!, profile = profiles.get(wall.id)!, trim = wallTrims.get(wall.id)!;
    const xStart = -trim.startExtMm, xEnd = geo.length + trim.endExtMm;
    if (xEnd - xStart < 10) continue;
    const sillBase = new THREE.Group();
    sillBase.position.set(mm(wall.start[0]), 0, mm(wall.start[1]));
    sillBase.rotation.y = geo.rotationY;
    const isExt = wall.type === 'exterior';
    addBox(
      sillBase, materials, xEnd - xStart, SLAB_THICKNESS_MM - (isExt ? 2 : 1),
      isExt ? profile.visualThickMm : geo.thickness, (xStart + xEnd) / 2, -(SLAB_THICKNESS_MM / 2) - (isExt ? 1 : 0.5),
      isExt ? profile.zCenterMm : 0, isExt ? 'baseboard' : 'floor', { castShadow: isExt, receiveShadow: true }
    );
    floorGroup.add(sillBase);
  }
  if (floorLightmapDomain) {
    floorGroup.updateMatrixWorld(true);
    floorGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        assignFloorPlanarUv2(obj.geometry, obj.matrixWorld, floorLightmapDomain);
      }
    });
  }
  mergeGroupMeshesByMaterial(floorGroup, { keepPredicate: (m) => m.userData?.keepUnmerged === true });
  root.add(floorGroup);

  const openingsByWall = new Map<string, OpeningSpec[]>();
  for (const opening of plan.openings) {
    const list = openingsByWall.get(opening.wallId) ?? [];
    list.push(opening);
    openingsByWall.set(opening.wallId, list);
  }

  const wallsGroup = new THREE.Group();
  wallsGroup.name = 'walls_group';
  const wallHandles: WallRuntimeHandle[] = [];
  for (const wall of plan.walls) {
    const wallOpenings = (openingsByWall.get(wall.id) ?? []).sort((a, b) => a.offsetAlongWall - b.offsetAlongWall);
    const handle = buildSingleSeamlessWall(
      wall, wallGeos.get(wall.id)!, profiles.get(wall.id)!, wallTrims.get(wall.id)!,
      wallOpenings, standards, boundsMm, plan.rooms, materials, skipCutGroup, wallLightmapAtlas,
      cyclesAtlasTrims?.get(wall.id), skipOpeningGlbs
    );
    wallsGroup.add(handle.fullGroup, handle.cutGroup);
    wallHandles.push(handle);
  }
  root.add(wallsGroup);

  const sceneCenterX = mm(boundsMm.centerX), sceneCenterZ = mm(boundsMm.centerY);
  const setWallDisplayMode = (mode: WallDisplayMode, cameraPosition?: THREE.Vector3): Set<string> => {
    const cutWallIds = new Set<string>();
    for (const h of wallHandles) {
      let shouldCut = false;
      if (mode === 'low') shouldCut = true;
      else if (mode !== 'full') {
        if (h.wall.cutawayPriority === 'always_cut') shouldCut = true;
        else if (h.wall.cutawayPriority === 'never_cut') shouldCut = false;
        else if (h.wall.type === 'exterior' && h.outwardNormal2D) {
          if (cameraPosition) {
            const dx = cameraPosition.x - sceneCenterX, dz = cameraPosition.z - sceneCenterZ, len = Math.hypot(dx, dz) || 1;
            shouldCut = (dx / len) * h.outwardNormal2D[0] + (dz / len) * h.outwardNormal2D[1] > 0.18;
          } else {
            shouldCut = 0.65 * h.outwardNormal2D[0] + 0.76 * h.outwardNormal2D[1] > 0.18;
          }
        }
      }
      h.isCut = shouldCut;
      if (shouldCut && h.ensureCutGroup) h.ensureCutGroup();
      h.fullGroup.visible = !shouldCut;
      h.cutGroup.visible = shouldCut;
      if (shouldCut) cutWallIds.add(h.wallId);
    }
    return cutWallIds;
  };

  setWallDisplayMode('full');
  return { group: root, wallHandles, poolWaterRigs, floorLightmapDomain, wallLightmapAtlas, setWallDisplayMode };
}

const WOOD_ROOM_ID_RE = /bedroom|study|multifunction|cloak/i;
const WET_ROOM_TYPES = new Set(['bathroom', 'kitchen', 'balcony', 'laundry', 'utility']);
const WOOD_ROOM_TYPES = new Set(['master_bedroom', 'bedroom', 'study', 'closet']);

export function resolveRoomFloorRole(room: RoomSpec): FloorMaterialRole {
  if (isGarageRoom(room)) return 'floorGarage';
  if (room.type === 'terrace') return 'floorDeck';
  if (room.type === 'porch') return 'floorPorch';
  if (room.isWetArea || WET_ROOM_TYPES.has(room.type)) return 'floorWet';
  if (WOOD_ROOM_TYPES.has(room.type) || WOOD_ROOM_ID_RE.test(room.id)) return 'floorWood';
  return 'floor';
}

function buildRoomFloorSlab(room: RoomSpec, materials: WhiteModelMaterials, floorRole = resolveRoomFloorRole(room)): THREE.Object3D | null {
  if (room.polygon.length < 3) return null;
  const shape = new THREE.Shape();
  room.polygon.forEach(([x, y], idx) => (idx === 0 ? shape.moveTo(mm(x), -mm(y)) : shape.lineTo(mm(x), -mm(y))));
  shape.closePath();
  const mesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: mm(SLAB_THICKNESS_MM + (room.floorElevationMm ?? 0)), bevelEnabled: false }),
    materials.get(floorRole)
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -mm(SLAB_THICKNESS_MM);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = `floor_${room.id}`;
  mesh.userData = { roomId: room.id, floorRole };
  return mesh;
}

function buildSeamlessExtrudedWallMeshes(
  xStart: number, xEnd: number, targetHeight: number, thick: number, zCenterMm: number,
  openings: ClippedWallOpening[], materials: WhiteModelMaterials
): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  if (xEnd - xStart < 15 || targetHeight < 15) return meshes;

  const fullCutters = openings
    .filter((o) => o.y0 <= 8 && o.y1 >= targetHeight - 8)
    .sort((a, b) => a.s0 - b.s0);
  const islands: Array<[number, number]> = [];
  let cursor = xStart;
  for (const cut of fullCutters) {
    if (cut.s0 > cursor + 12) islands.push([cursor, cut.s0]);
    cursor = Math.max(cursor, cut.s1);
  }
  if (xEnd > cursor + 12) islands.push([cursor, xEnd]);

  for (const [islStart, islEnd] of islands) {
    const inner = openings.filter((o) => o.s0 >= islStart + 10 && o.s1 <= islEnd - 10 && !(o.y0 <= 8 && o.y1 >= targetHeight - 8));
    const bottomNotches = inner.filter((o) => o.y0 <= 8 && o.y1 < targetHeight - 8).sort((a, b) => a.s0 - b.s0);
    const topNotches = inner.filter((o) => o.y0 > 8 && o.y1 >= targetHeight - 8).sort((a, b) => b.s0 - a.s0);
    const enclosedHoles = inner.filter((o) => o.y0 > 8 && o.y1 < targetHeight - 8);

    const shape = new THREE.Shape();
    shape.moveTo(mm(islStart), 0);
    for (const n of bottomNotches) {
      shape.lineTo(mm(n.s0), 0); shape.lineTo(mm(n.s0), mm(n.y1)); shape.lineTo(mm(n.s1), mm(n.y1)); shape.lineTo(mm(n.s1), 0);
    }
    shape.lineTo(mm(islEnd), 0); shape.lineTo(mm(islEnd), mm(targetHeight));
    for (const n of topNotches) {
      shape.lineTo(mm(n.s1), mm(targetHeight)); shape.lineTo(mm(n.s1), mm(n.y0)); shape.lineTo(mm(n.s0), mm(n.y0)); shape.lineTo(mm(n.s0), mm(targetHeight));
    }
    shape.lineTo(mm(islStart), mm(targetHeight));
    shape.closePath();

    for (const h of enclosedHoles) {
      const hole = new THREE.Path();
      hole.moveTo(mm(h.s0), mm(h.y0)); hole.lineTo(mm(h.s0), mm(h.y1));
      hole.lineTo(mm(h.s1), mm(h.y1)); hole.lineTo(mm(h.s1), mm(h.y0));
      hole.closePath();
      shape.holes.push(hole);
    }

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, { depth: mm(thick), bevelEnabled: false, curveSegments: 1 });
    extrudeGeo.translate(0, 0, mm(zCenterMm - thick / 2));
    const mesh = new THREE.Mesh(extrudeGeo, materials.get('wall'));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.renderOrder = 3;
    meshes.push(mesh);
  }
  return meshes;
}

function buildSingleSeamlessWall(
  wall: WallSpec, geo: WallGeometryInfo, profile: WallVisualProfile, trim: WallTrimInfo,
  openings: OpeningSpec[], standards: ResidentialStandards, boundsMm: { centerX: number; centerY: number },
  rooms: RoomSpec[], materials: WhiteModelMaterials, skipCutGroup = false,
  wallLightmapAtlas: WallLightmapAtlas | null = null,
  atlasTrim?: WallTrimInfo,
  skipOpeningGlbs = false
): WallRuntimeHandle {
  const fullHeight = wall.height ?? (wall.type === 'half' ? geo.height : Math.min(geo.height, RENDERED_FULL_WALL_MAX_HEIGHT_MM));
  const cutHeight = Math.min(fullHeight, standards.architecture.cutawayWallHeight);
  const xStart = -trim.startExtMm, xEnd = geo.length + trim.endExtMm;
  const uvXStart = -(atlasTrim ?? trim).startExtMm, uvXEnd = geo.length + (atlasTrim ?? trim).endExtMm;

  const populateShell = (g: THREE.Group, targetHeight: number, isCutMode: boolean): THREE.Group => {
    g.name = `wall_${wall.id}_${isCutMode ? 'cut' : 'full'}`;
    g.position.set(mm(wall.start[0]), 0, mm(wall.start[1]));
    g.rotation.y = geo.rotationY;
    g.userData = { selectableType: 'wall', wallId: wall.id };

    const rawClipped: ClippedWallOpening[] = openings
      .map((o) => {
        const d = getOpeningDimensions(o, standards);
        return {
          opening: o, dim: d,
          s0: Math.max(xStart + 18, o.offsetAlongWall - d.width / 2),
          s1: Math.min(xEnd - 18, o.offsetAlongWall + d.width / 2),
          y0: d.sillHeight, y1: d.sillHeight + d.height,
        };
      })
      .filter((x) => x.s1 > x.s0 + 30 && x.y0 < targetHeight - 10);
    const clipped = sanitizeClippedWallOpenings(rawClipped, fullHeight);

    for (const m of buildSeamlessExtrudedWallMeshes(xStart, xEnd, targetHeight, profile.visualThickMm, profile.zCenterMm, clipped, materials)) {
      if (wallLightmapAtlas) {
        assignWallAtlasUv2(m.geometry, wall.id, mm(uvXStart), mm(uvXEnd), mm(fullHeight), wallLightmapAtlas);
      }
      g.add(m);
    }

    const openingsGroup = new THREE.Group();
    openingsGroup.name = `openings_${wall.id}`;
    openingsGroup.userData = { openingsGroup: true, wallId: wall.id };
    const builtFixtures: Array<{ item: ClippedWallOpening; fixture: THREE.Group }> = [];
    for (const item of clipped) {
      const fixture = buildOpeningFixture(item.opening, item.dim, profile.visualThickMm, profile.zCenterMm, targetHeight, isCutMode, materials, geo, rooms, boundsMm);
      fixture.position.x = mm((item.s0 + item.s1) / 2);
      openingsGroup.add(fixture);
      builtFixtures.push({ item, fixture });
    }
    if (openingsGroup.children.length > 0) g.add(openingsGroup);

    const hasFlag = (mesh: THREE.Object3D, stop: THREE.Object3D, key: 'openingsGroup' | 'openingPivot'): boolean => {
      if (key === 'openingPivot' && mesh.userData?.keepUnmerged === true) return true;
      for (let p = mesh.parent; p && p !== stop; p = p.parent) if (p.userData?.[key] === true) return true;
      return false;
    };
    mergeGroupMeshesByMaterial(g, { keepPredicate: (m) => hasFlag(m, g, 'openingsGroup') });
    for (const fixture of openingsGroup.children) mergeGroupMeshesByMaterial(fixture, { keepPredicate: (m) => hasFlag(m, openingsGroup, 'openingPivot') });

    if (!isCutMode && !skipOpeningGlbs) {
      for (const { item, fixture } of builtFixtures) {
        const op = item.opening;
        if (op.type !== 'entry_door' && op.type !== 'interior_door' && op.type !== 'sliding_door') continue;
        const pivot = (fixture.getObjectByName(`opening_pivot_${op.id}`) as THREE.Group | undefined) ?? null;
        const assembly = op.type === 'entry_door'
          ? (fixture.getObjectByName('entry_door_smart_lock_assembly') as THREE.Group | undefined) ?? fixture
          : fixture;
        const smartLockBody = op.type === 'entry_door' && pivot
          ? (pivot.getObjectByName('smart_lock_body') as THREE.Group | undefined) ?? null
          : null;
        const fallbackFrameNodes: THREE.Object3D[] = [];
        for (const child of fixture.children) {
          if (child === pivot || child === assembly) continue;
          fallbackFrameNodes.push(child);
        }
        if (assembly !== fixture) {
          for (const child of assembly.children) {
            if (child === pivot) continue;
            fallbackFrameNodes.push(child);
          }
        }
        const fallbackLeafNodes = pivot ? pivot.children.filter((c) => c !== smartLockBody) : [];
        const dirFromHinge: 1 | -1 = (op.hingeAt ?? 'start') === 'start' ? 1 : -1;
        const swingSign: 1 | -1 = (op.swingSide ?? 'right') === 'right' ? 1 : -1;
        const isEntry = op.type === 'entry_door';
        const selectMeta = op.type === 'sliding_door'
          ? undefined
          : { selectableType: 'smart_device', deviceKind: isEntry ? 'lock' : 'contact', entityId: isEntry ? `lock_${op.id}` : `contact_${op.id}` };
        scheduleOpeningGlbUpgrade({
          kind: op.type,
          openingId: op.id,
          fixture,
          frameContainer: assembly,
          pivot,
          smartLockBody,
          fallbackFrameNodes,
          fallbackLeafNodes,
          widthMm: item.dim.width,
          heightMm: item.dim.height,
          wallThicknessMm: profile.visualThickMm,
          casingDepthMm: isEntry ? profile.visualThickMm + 12 : profile.visualThickMm + 14,
          zCenterMm: profile.zCenterMm,
          dirFromHinge,
          swingSign,
          selectMeta,
        });
      }
    }
    return g;
  };

  let outwardNormal2D: [number, number] | null = null;
  if (wall.type === 'exterior') {
    const dotR = (geo.mid[0] - boundsMm.centerX) * geo.normalRight[0] + (geo.mid[1] - boundsMm.centerY) * geo.normalRight[1];
    outwardNormal2D = dotR >= 0 ? geo.normalRight : geo.normalLeft;
  }

  const fullGroup = populateShell(new THREE.Group(), fullHeight, false);
  const cutGroup = skipCutGroup ? new THREE.Group() : populateShell(new THREE.Group(), cutHeight, true);
  let cutBuilt = !skipCutGroup;
  if (skipCutGroup) {
    cutGroup.name = `wall_${wall.id}_cut`;
    cutGroup.position.set(mm(wall.start[0]), 0, mm(wall.start[1]));
    cutGroup.rotation.y = geo.rotationY;
    cutGroup.userData = { selectableType: 'wall', wallId: wall.id };
  }
  cutGroup.visible = false;
  const ensureCutGroup = skipCutGroup ? () => { if (cutBuilt) return; cutBuilt = true; populateShell(cutGroup, cutHeight, true); } : undefined;

  return {
    wallId: wall.id, wall, fullGroup, cutGroup, ensureCutGroup, outwardNormal2D,
    midpointWorldM: new THREE.Vector3(mm(geo.mid[0]), mm(fullHeight / 2), mm(geo.mid[1])),
    fullHeightMm: fullHeight, cutHeightMm: cutHeight, isCut: false,
  };
}

function windowOutwardSign(opening: OpeningSpec, geo: WallGeometryInfo, rooms: RoomSpec[], bounds: { centerX: number; centerY: number }): number {
  const centerX = geo.wall.start[0] + geo.tx * opening.offsetAlongWall;
  const centerY = geo.wall.start[1] + geo.ty * opening.offsetAlongWall;
  const [normalX, normalY] = geo.normalRight;
  const insideRoom = (side: number) => {
    const distance = side * (geo.thickness / 2 + 60);
    const probeX = centerX + distance * normalX, probeY = centerY + distance * normalY;
    return rooms.some(({ type, polygon }) => {
      if (type === 'terrace' || type === 'porch' || type === 'balcony' || type === 'pool') return false;
      let inside = false;
      for (const [index, [sx, sy]] of polygon.entries()) {
        const [ex, ey] = polygon[(index + 1) % polygon.length];
        if ((sy > probeY) !== (ey > probeY) && probeX < sx + ((probeY - sy) * (ex - sx)) / (ey - sy)) inside = !inside;
      }
      return inside;
    });
  };
  const right = insideRoom(1);
  if (right !== insideRoom(-1)) return right ? -1 : 1;
  return (centerX - bounds.centerX) * normalX + (centerY - bounds.centerY) * normalY > 0 ? 1 : -1;
}

function addWindowSash(
  group: THREE.Group, materials: WhiteModelMaterials, opening: OpeningSpec, role: MaterialRole,
  widthMm: number, frameWidth: number, clearHeight: number, centerY: number, centerZ: number, frameDepth: number, outward: number
) {
  const contact = { selectableType: 'smart_device', deviceKind: 'contact', entityId: `contact_${opening.id}` };
  const clearWidth = widthMm - 2 * frameWidth;
  const panes = widthMm >= 2200 ? 3 : widthMm >= 1200 ? 2 : 1;
  const mullion = 16, netWidth = clearWidth - (panes - 1) * mullion;
  const sideWidth = panes === 1 ? netWidth : Math.min(820, netWidth / panes);
  const left = -clearWidth / 2;

  const pivot = new THREE.Group();
  pivot.name = `opening_pivot_${opening.id}`;
  pivot.position.set(mm(left + 3), mm(centerY), mm(centerZ + (outward * frameDepth) / 2));
  pivot.userData = {
    openingPivot: true, openingId: opening.id, openingKind: 'window', closedRad: 0,
    openRad: -outward * THREE.MathUtils.degToRad(40), ...contact,
  };
  const width = sideWidth - 6, height = clearHeight - 6;
  const stile = Math.min(22, width / 4, height / 4), depth = Math.min(28, frameDepth), sashZ = (-outward * depth) / 2;
  for (const side of [-1, 1]) {
    addBox(pivot, materials, stile, height, depth, width / 2 + (side * (width - stile)) / 2, 0, sashZ, role);
    addBox(pivot, materials, width - 2 * stile, stile, depth, width / 2, (side * (height - stile)) / 2, sashZ, role);
  }
  addBox(pivot, materials, width - 2 * stile, height - 2 * stile, 8, width / 2, 0, sashZ, 'glass', { receiveShadow: false });
  if (height > 170) {
    const latchX = width - stile / 2;
    addBox(pivot, materials, 14, 36, 18, latchX, 35, -outward * (depth + 9), role);
    addBox(pivot, materials, 12, 110, 12, latchX, 0, -outward * (depth + 24), role, { radiusMm: 3 });
  }
  mergeGroupMeshesByMaterial(pivot);
  for (const part of pivot.children) part.userData = { ...contact };
  group.add(pivot);

  if (panes === 1) return;
  const fixed = new THREE.Group();
  fixed.name = `fixed_glazing_${opening.id}`;
  const fixedWidth = (netWidth - sideWidth) / (panes - 1);
  for (let pane = 0; pane < panes - 1; pane++) {
    const start = left + sideWidth + pane * (fixedWidth + mullion);
    addBox(group, materials, mullion, clearHeight, frameDepth, start + mullion / 2, centerY, centerZ, role);
    addBox(fixed, materials, fixedWidth, clearHeight, 10, start + mullion + fixedWidth / 2, centerY, centerZ, 'glass', { receiveShadow: false });
  }
  mergeGroupMeshesByMaterial(fixed);
  const glazing = fixed.children[0];
  glazing.userData = { ...contact };
  group.add(fixed);
  pivot.raycast = (raycaster, hits) => glazing.raycast(raycaster, hits);
}

function buildOpeningFixture(
  opening: OpeningSpec, dim: { width: number; height: number; sillHeight: number },
  wallThickness: number, zCenterMm: number, wallVisibleHeight: number, isCutMode: boolean,
  materials: WhiteModelMaterials, wallGeo: WallGeometryInfo, rooms: RoomSpec[], boundsMm: { centerX: number; centerY: number }
): THREE.Group {
  const g = new THREE.Group();
  g.name = `opening_${opening.id}`;
  g.userData = { selectableType: 'opening', openingId: opening.id };

  const { width: w, height: h, sillHeight: sill } = dim;
  const frameW = 16, frameD = Math.min(wallThickness * 0.56, 40);

  if (opening.type === 'standard_window' || opening.type === 'bay_window' || opening.type === 'floor_window') {
    if (isCutMode && sill >= wallVisibleHeight - 20) return g;
    const visH = isCutMode ? Math.max(0, Math.min(h, wallVisibleHeight - sill)) : h;
    const clearHeight = visH - 18 - frameW;
    if (clearHeight < 20 || w < 2 * frameW + 20) return g;
    const winRole: MaterialRole = opening.type === 'standard_window' ? 'windowFrameUtility' : 'windowFrame';
    const isBay = opening.type === 'bay_window';
    addBox(g, materials, w + 8, 18, isBay ? wallThickness + 260 : wallThickness + 10, 0, sill + 9, isBay ? zCenterMm + 120 : zCenterMm, winRole);
    for (const sx of [-w / 2 + frameW / 2, w / 2 - frameW / 2]) addBox(g, materials, frameW, visH, frameD, sx, sill + visH / 2, zCenterMm, winRole);
    if (!isCutMode || sill + h <= wallVisibleHeight) addBox(g, materials, w, frameW, frameD, 0, sill + visH - frameW / 2, zCenterMm, winRole);
    addWindowSash(g, materials, opening, winRole, w, frameW, clearHeight, sill + 18 + clearHeight / 2, zCenterMm, frameD, windowOutwardSign(opening, wallGeo, rooms, boundsMm));
    return g;
  }

  if (opening.type === 'archway') return g;
  if (opening.type === 'garage_door') {
    return buildGarageDoorFixture({
      opening, dim, wallThickness, structuralWallThickness: wallGeo.thickness, zCenterMm, wallVisibleHeight, isCutMode, materials,
      orientation: resolveGarageDoorOrientation(opening, wallGeo, rooms, boundsMm),
    });
  }

  if (opening.type === 'sliding_door') {
    const visH = isCutMode ? Math.min(h, wallVisibleHeight) : h;
    if (visH < 20) return g;
    const casingW = 14, casingD = wallThickness + 8, clearW = Math.max(400, w - casingW * 2);
    for (const sx of [-w / 2 + casingW / 2, w / 2 - casingW / 2]) addBox(g, materials, casingW, visH, casingD, sx, visH / 2, zCenterMm, 'windowFrame', { castShadow: true });
    if (!isCutMode || h <= wallVisibleHeight) {
      addBox(g, materials, clearW, 12, casingD, 0, visH - 6, zCenterMm, 'windowFrame', { castShadow: true });
      for (const side of [-1, 1]) addBox(g, materials, clearW, 22, 5, 0, visH - 23, zCenterMm + (side * (casingD - 5)) / 2, 'windowFrame', { castShadow: true });
    }
    if (!isCutMode) {
      const maxOuterX = clearW / 2 - 3, leafW = clearW / 2 + 7, leafH = Math.max(400, visH - 36), leafY = 6 + leafH / 2;
      const { bronze, smokedGlass, champagne } = getDoorFinishes(materials);
      for (const side of [-1, 1]) {
        const outer = side * maxOuterX, trackZ = zCenterMm + side * 16, centerX = outer - side * (leafW / 2 + 4), glassW = leafW - 28;
        addBox(g, materials, glassW, leafH - 28, 8, centerX, leafY, trackZ, 'glass', { receiveShadow: false }).material = smokedGlass;
        addBox(g, materials, 18, leafH, 22, outer - side * 9, leafY, trackZ, 'windowFrame').material = bronze;
        addBox(g, materials, 10, leafH, 22, outer - side * (leafW - 5), leafY, trackZ, 'windowFrame').material = bronze;
        for (const face of [-1, 1]) {
          addBox(g, materials, glassW, 14, 22, centerX, leafY + face * (leafH / 2 - 7), trackZ, 'windowFrame').material = bronze;
          addBox(g, materials, 10, 310, 3, outer - side * 9, 1030, trackZ + face * 12.5, 'lightingMetal').material = champagne;
          addBox(g, materials, 5, 294, 1, outer - side * 9, 1030, trackZ + face * 14.5, 'windowFrame').material = bronze;
        }
      }
    }
    return g;
  }

  const isEntry = opening.type === 'entry_door';
  const selectMeta = { selectableType: 'smart_device', deviceKind: isEntry ? 'lock' : 'contact', entityId: isEntry ? `lock_${opening.id}` : `contact_${opening.id}` };

  if (isEntry) {
    g.add(buildEntryDoorWithSmartLockAssembly({
      widthMm: w, heightMm: h, frameDepthMm: wallThickness, zCenterMm,
      hingeAt: opening.hingeAt ?? 'start', swingSide: opening.swingSide ?? 'right',
      openAngleDeg: opening.openAngleDeg ?? 35, targetOpenAngleDeg: 72,
      pivotName: `opening_pivot_${opening.id}`, selectMeta,
      pivotUserData: {
        openingPivot: true, openingId: opening.id, openingKind: 'door', closedRad: 0,
        openRad: -(opening.hingeAt === 'end' ? -1 : 1) * ((opening.swingSide ?? 'right') === 'right' ? 1 : -1) * THREE.MathUtils.degToRad(72),
        ...selectMeta,
      },
      showEdges: false, isCutMode, wallVisibleHeightMm: wallVisibleHeight, materials,
    }));
    return g;
  }

  const visH = isCutMode ? Math.min(h, wallVisibleHeight) : h;
  if (visH < 20) return g;
  const jambW = 35, headerH = 32, revealW = 3, casingD = wallThickness + 14;
  const leafWidth = Math.max(120, w - (jambW + revealW) * 2), liner = jambW - 10.5;
  for (const side of [-1, 1] as const) {
    addBox(g, materials, liner, visH, wallThickness, (side * (w - liner)) / 2, visH / 2, zCenterMm, 'doorInterior', { castShadow: true });
    addBox(g, materials, 10, visH, casingD, side * (w / 2 - jambW + 5), visH / 2, zCenterMm, 'doorInterior', { castShadow: true });
    addBox(g, materials, 1.5, visH, casingD - 12, side * (w / 2 - jambW - 0.75), visH / 2, zCenterMm, 'windowFrame');
  }
  if (!isCutMode || h <= wallVisibleHeight) {
    addBox(g, materials, w - jambW * 2, headerH - 10.5, wallThickness, 0, visH - (headerH - 10.5) / 2, zCenterMm, 'doorInterior', { castShadow: true });
    addBox(g, materials, w - jambW * 2, 10, casingD, 0, visH - headerH + 5, zCenterMm, 'doorInterior', { castShadow: true });
    addBox(g, materials, leafWidth, revealW, casingD - 12, 0, visH - headerH - revealW / 2, zCenterMm, 'windowFrame');
  }

  if (!isCutMode) {
    const dirFromHinge = (opening.hingeAt ?? 'start') === 'start' ? 1 : -1;
    const swingSign = (opening.swingSide ?? 'right') === 'right' ? 1 : -1;
    const hingeX = dirFromHinge > 0 ? -leafWidth / 2 : leafWidth / 2;
    const hingeZ = zCenterMm + swingSign * (casingD / 2 - 2);
    const pivot = new THREE.Group();
    pivot.name = `opening_pivot_${opening.id}`;
    pivot.position.set(mm(hingeX), 0, mm(hingeZ));
    pivot.rotation.y = -dirFromHinge * swingSign * THREE.MathUtils.degToRad(opening.openAngleDeg ?? 35);
    pivot.userData = {
      openingPivot: true, openingId: opening.id, openingKind: 'door', closedRad: 0,
      openRad: -dirFromHinge * swingSign * THREE.MathUtils.degToRad(62), ...selectMeta,
    };

    const leafHeight = Math.max(400, h - headerH - revealW - 6), leafDepth = 36, leafCenterZ = -swingSign * (leafDepth / 2);
    const joint = Math.max(60, leafWidth - 144), leafY = 6 + leafHeight / 2;
    for (const [start, end] of [[0, joint - 1.5], [joint + 1.5, leafWidth]]) {
      addBox(pivot, materials, end - start, leafHeight, leafDepth, (dirFromHinge * (start + end)) / 2, leafY, leafCenterZ, 'doorInterior', {
        castShadow: true, radiusMm: 3, renderOrder: 3,
      });
    }
    mergeGroupMeshesByMaterial(pivot);
    for (const part of pivot.children) part.userData = { ...selectMeta };

    const handleGroup = new THREE.Group();
    handleGroup.name = 'interior_lever_handle';
    addBox(handleGroup, materials, 3, leafHeight, leafDepth - 5, dirFromHinge * joint, leafY, leafCenterZ, 'lightingMetal');
    const latchX = dirFromHinge * (leafWidth - 72);
    for (const side of [-1, 1]) {
      const faceZ = leafCenterZ + (side * leafDepth) / 2;
      addCyl(handleGroup, materials, 17, 17, 4, latchX, 1020, faceZ + side * 2, 'lightingMetal', 14);
      addCyl(handleGroup, materials, 9, 9, 32, latchX, 1020, faceZ + side * 20, 'lightingMetal', 12);
      addBox(handleGroup, materials, 138, 16, 16, latchX - dirFromHinge * 55, 1020, faceZ + side * 44, 'lightingMetal', { radiusMm: 4 });
      addCyl(handleGroup, materials, 14, 14, 4, latchX, 953, faceZ + side * 2, 'lightingMetal', 14);
      addBox(handleGroup, materials, 15, 3, 2, latchX, 953, faceZ + side * 5, 'lightingMetal');
      addBox(handleGroup, materials, 1, 84, 16, -dirFromHinge * 0.5, leafY + side * (leafHeight / 2 - 230), leafCenterZ, 'lightingMetal');
    }
    addBox(handleGroup, materials, 1, 128, 18, dirFromHinge * (leafWidth + 0.5), 1015, leafCenterZ, 'lightingMetal');
    mergeGroupMeshesByMaterial(handleGroup);
    for (const child of handleGroup.children) {
      if (child instanceof THREE.Mesh) child.material = getDoorFinishes(materials).champagne;
      child.renderOrder = 4;
      child.userData = { ...selectMeta };
    }
    pivot.add(handleGroup);
    g.add(pivot);
  }
  return g;
}

export interface EntryDoorLockAssemblyOptions {
  widthMm: number; heightMm: number; frameDepthMm: number; casingDepthMm?: number;
  centerClosedLeafOnZ?: boolean; zCenterMm?: number; hingeAt?: 'start' | 'end'; swingSide?: 'left' | 'right';
  openAngleDeg?: number; targetOpenAngleDeg?: number; pivotName?: string;
  selectMeta?: Record<string, unknown>; pivotUserData?: Record<string, unknown>;
  showEdges?: boolean; isCutMode?: boolean; wallVisibleHeightMm?: number; materials: WhiteModelMaterials;
}

function addArmoredLeaf(
  pivot: THREE.Group, materials: WhiteModelMaterials, width: number, height: number, depth: number,
  direction: number, centerY: number, centerZ: number, showEdges: boolean, selectMeta: Record<string, unknown>
) {
  const { champagne } = getDoorFinishes(materials);
  const panelEnd = width - 202;
  const trim = new THREE.Group();
  trim.name = 'entry_leaf_trim';
  for (const [start, end] of [[0, panelEnd], [width - 157, width]]) {
    addBox(pivot, materials, end - start, height, depth, (direction * (start + end)) / 2, centerY, centerZ, 'doorEntry', {
      edges: showEdges, subtleEdges: true, castShadow: true, radiusMm: 5, renderOrder: 3,
    });
  }
  const field = { castShadow: true, renderOrder: 3 };
  addBox(pivot, materials, 45, height, depth - 8, direction * (panelEnd + 22.5), centerY, centerZ, 'doorEntry', field);
  for (let rib = 0; rib < 5; rib++) addBox(pivot, materials, 4, height, depth - 2, direction * (panelEnd + 10 + rib * 7), centerY, centerZ, 'doorEntry', field);
  for (const offset of [panelEnd + 3, width - 160]) addBox(trim, materials, 5, height, depth - 1, direction * offset, centerY, centerZ, 'lightingMetal').material = champagne;
  addBox(trim, materials, 4, height - 100, depth + 1, direction * 54, centerY, centerZ, 'lightingMetal').material = champagne;
  if (!showEdges) mergeGroupMeshesByMaterial(pivot);
  mergeGroupMeshesByMaterial(trim);
  for (const part of [...pivot.children, ...trim.children]) { part.renderOrder = 3; part.userData = { ...selectMeta }; }
  pivot.add(trim);
}

function addLockHardware(
  lock: THREE.Group, materials: WhiteModelMaterials, leafCenterZ: number, leafDepth: number, showEdges: boolean, selectMeta: Record<string, unknown>
) {
  const { champagne, biometric } = getDoorFinishes(materials);
  for (const side of [-1, 1]) {
    const at = (offset: number) => leafCenterZ + side * (leafDepth / 2 + offset);
    addBox(lock, materials, 68, 352, 8, 0, 0, at(4), 'lightingMetal', { radiusMm: 4 }).material = champagne;
    addBox(lock, materials, 62, 346, 8, 0, 0, at(9), 'applianceGunmetal', { radiusMm: 4, edges: showEdges, subtleEdges: true });
    addCyl(lock, materials, 18, 18, 2, 0, 122, at(14), 'sanitaryMetal', 14);
    addCyl(lock, materials, 15, 15, 1, 0, 122, at(15.5), 'device', 14).material = biometric;
    addCyl(lock, materials, 12, 12, 1, 0, 122, at(16.5), 'applianceGunmetal', 14);
    for (const bridgeY of [41, -109]) addBox(lock, materials, 22, 14, 4, 0, bridgeY, at(15), 'sanitaryMetal');
    addBox(lock, materials, 26, 174, 8, 0, -34, at(21), 'lightingMetal', { radiusMm: 4 }).material = champagne;
    addBox(lock, materials, 14, 2, 1, 0, -146, at(13.5), 'sanitaryMetal');
  }
  if (!showEdges) mergeGroupMeshesByMaterial(lock);
  for (const part of lock.children) { part.renderOrder = 4; part.userData = { ...selectMeta }; }
}

export function buildEntryDoorWithSmartLockAssembly(opts: EntryDoorLockAssemblyOptions): THREE.Group {
  const {
    widthMm: w, heightMm: h, frameDepthMm, casingDepthMm, centerClosedLeafOnZ = false, zCenterMm = 0,
    hingeAt = 'start', swingSide = 'right', openAngleDeg = 0, targetOpenAngleDeg = 72, pivotName,
    selectMeta = {}, pivotUserData = {}, showEdges = false, isCutMode = false, wallVisibleHeightMm = h, materials,
  } = opts;

  const group = new THREE.Group();
  group.name = 'entry_door_smart_lock_assembly';
  const visH = isCutMode ? Math.min(h, wallVisibleHeightMm) : h;
  if (visH < 20) return group;

  const jambW = 34, headerH = 34, revealW = 6, revealH = 5, thresholdH = 10;
  const casingD = casingDepthMm ?? frameDepthMm + 12;
  const innerClearW = Math.max(420, w - (jambW + revealW) * 2);

  for (const side of [-1, 1] as const) {
    addBox(group, materials, jambW - 9, visH, casingD, side * (w / 2 - (jambW - 9) / 2), visH / 2, zCenterMm, 'windowFrame', { radiusMm: 3, edges: showEdges, subtleEdges: true, castShadow: true });
    addBox(group, materials, 9, visH, casingD - 6, side * (w / 2 - jambW + 4.5), visH / 2, zCenterMm, 'windowFrame');
    const revH = Math.max(20, visH - headerH);
    addBox(group, materials, revealW - 0.5, revH, casingD - 10, side * (w / 2 - jambW - revealW / 2 - 0.25), revH / 2, zCenterMm, 'windowFrame');
  }
  if (!isCutMode || h <= wallVisibleHeightMm) {
    addBox(group, materials, w - jambW * 2, headerH - 9, casingD, 0, visH - (headerH - 9) / 2, zCenterMm, 'windowFrame', { radiusMm: 3, edges: showEdges, subtleEdges: true, castShadow: true });
    addBox(group, materials, w - jambW * 2, 9, casingD - 6, 0, visH - headerH + 4.5, zCenterMm, 'windowFrame');
    addBox(group, materials, innerClearW, revealH, casingD - 10, 0, visH - headerH - revealH / 2, zCenterMm, 'windowFrame');
  }

  if (!isCutMode) {
    addBox(group, materials, innerClearW, thresholdH, casingD - 6, 0, thresholdH / 2, zCenterMm, 'windowFrame');
    const leafWidth = Math.max(400, innerClearW - 10), leafBottomY = thresholdH + 5;
    const leafHeight = Math.max(400, h - headerH - revealH - leafBottomY - 5);
    const leafDepth = centerClosedLeafOnZ ? 40 : 44, leafCenterY = leafBottomY + leafHeight / 2;
    const dirFromHinge = hingeAt === 'start' ? 1 : -1, swingSign = swingSide === 'right' ? 1 : -1;
    const hingeX = dirFromHinge > 0 ? -leafWidth / 2 : leafWidth / 2;
    const hingeZ = centerClosedLeafOnZ ? zCenterMm + swingSign * (leafDepth / 2) : zCenterMm + swingSign * (casingD / 2 - 4);
    const leafCenterZ = -swingSign * (leafDepth / 2);

    const pivot = new THREE.Group();
    if (pivotName) pivot.name = pivotName;
    pivot.position.set(mm(hingeX), 0, mm(hingeZ));
    pivot.rotation.y = -dirFromHinge * swingSign * THREE.MathUtils.degToRad(openAngleDeg);
    pivot.userData = { closedRad: 0, openRad: -dirFromHinge * swingSign * THREE.MathUtils.degToRad(targetOpenAngleDeg), ...pivotUserData };

    addArmoredLeaf(pivot, materials, leafWidth, leafHeight, leafDepth, dirFromHinge, leafCenterY, leafCenterZ, showEdges, selectMeta);
    const latchX = dirFromHinge * (leafWidth - 78);
    const handleY = Math.min(1040, Math.max(420, leafHeight * 0.52));
    const anchorOffsetLocalZ = leafCenterZ + swingSign * (leafDepth / 2 + 25);

    const smartLockGroup = new THREE.Group();
    smartLockGroup.name = 'smart_lock_body';
    smartLockGroup.position.set(mm(latchX), mm(handleY), 0);
    smartLockGroup.userData = { ...selectMeta, smartLockNode: true, lockAnchorLocal: new THREE.Vector3(0, 0, mm(anchorOffsetLocalZ)) };
    addLockHardware(smartLockGroup, materials, leafCenterZ, leafDepth, showEdges, selectMeta);

    pivot.add(smartLockGroup);
    group.add(pivot);
    group.userData.lockAnchorLocal = new THREE.Vector3(mm(hingeX + latchX), mm(handleY), mm(hingeZ + anchorOffsetLocalZ));
  }
  return group;
}

export interface GarageDoorOrientation {
  inwardSign: 1 | -1; inwardNormal2D: [number, number]; openingCenterMm: [number, number];
}

export function resolveGarageDoorOrientation(
  opening: OpeningSpec, wallGeo: WallGeometryInfo, rooms: RoomSpec[], boundsMm: { centerX: number; centerY: number }
): GarageDoorOrientation {
  const openingCenterMm: [number, number] = [
    wallGeo.wall.start[0] + wallGeo.tx * opening.offsetAlongWall,
    wallGeo.wall.start[1] + wallGeo.ty * opening.offsetAlongWall,
  ];
  const garageRooms = rooms.filter((r) => isGarageRoom(r) && r.polygon.length >= 3);
  const candidates = garageRooms.length > 0 ? garageRooms : rooms.filter((r) => r.polygon.length >= 3);

  let refPoint: [number, number] = [boundsMm.centerX, boundsMm.centerY];
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const room of candidates) {
    const c = getPolygonCentroid(room.polygon);
    const dSq = (c[0] - openingCenterMm[0]) ** 2 + (c[1] - openingCenterMm[1]) ** 2;
    if (dSq < bestDistSq) { bestDistSq = dSq; refPoint = c; }
  }
  const dotRight = (refPoint[0] - openingCenterMm[0]) * wallGeo.normalRight[0] + (refPoint[1] - openingCenterMm[1]) * wallGeo.normalRight[1];
  const inwardSign: 1 | -1 = Math.abs(dotRight) > 1e-4 ? (dotRight >= 0 ? 1 : -1) : opening.swingSide === 'left' ? -1 : 1;
  const n = inwardSign === 1 ? wallGeo.normalRight : wallGeo.normalLeft;
  return { inwardSign, inwardNormal2D: [n[0], n[1]], openingCenterMm };
}

export interface GarageDoorKinematics {
  inwardSign: 1 | -1; inwardNormal2D: [number, number]; openingCenterMm: [number, number];
  trackBaseZM: number; doorClearHeightM: number; sectionHeightM: number; panelVisualHeightM: number;
  doorwayClearWidthM: number; doorwayClearHeightM: number; doorwayVolumeInwardM: number; doorwayVolumeOutwardM: number;
  sectionCount: number; travelM: number;
}

export function computeGarageDoorClearanceVolumeBox3(pivot: THREE.Object3D, marginM = 0.02, out?: THREE.Box3): THREE.Box3 {
  pivot.updateMatrixWorld(true);
  const kin = pivot.userData.garageKinematics as GarageDoorKinematics | undefined;
  const box = out ? out.makeEmpty() : new THREE.Box3();
  if (!kin) return box;
  const halfW = kin.doorwayClearWidthM * 0.5 + marginM;
  const zA = kin.inwardSign * kin.doorwayVolumeInwardM, zB = -kin.inwardSign * kin.doorwayVolumeOutwardM;
  const zMin = Math.min(zA, zB) - marginM, zMax = Math.max(zA, zB) + marginM;
  for (const x of [-halfW, halfW]) {
    for (const y of [0, kin.doorwayClearHeightM]) {
      for (const z of [zMin, zMax]) box.expandByPoint(_clearanceCorner.set(x, y, z).applyMatrix4(pivot.matrixWorld));
    }
  }
  return box;
}

export function computeGarageDoorBottomEdgeYM(kin: GarageDoorKinematics, rawFraction: number): number {
  const f = Math.max(0, Math.min(1, Number.isFinite(rawFraction) ? rawFraction : 0));
  return Math.min(kin.doorClearHeightM, 0.014 + 0.5 * kin.sectionHeightM + f * kin.travelM - kin.panelVisualHeightM * 0.5);
}

export function computeGarageDoorClearanceFraction(kin: GarageDoorKinematics, vehicleTopYM: number, safetyMarginM = 0.08): number {
  const reqY = vehicleTopYM + Math.max(0.01, safetyMarginM);
  const bottom0 = computeGarageDoorBottomEdgeYM(kin, 0);
  if (bottom0 >= reqY) return 0;
  if (computeGarageDoorBottomEdgeYM(kin, 1) <= reqY) return 1;
  return kin.travelM > 1e-6 ? Math.max(0, Math.min(1, (reqY - bottom0) / kin.travelM)) : 1;
}

export function applyGarageDoorOpenFraction(pivot: THREE.Object3D, rawFraction: number): void {
  const f = Math.max(0, Math.min(1, Number.isFinite(rawFraction) ? rawFraction : 0));
  const kin = pivot.userData.garageKinematics as GarageDoorKinematics | undefined;
  const sections = pivot.userData.garageSections as THREE.Group[] | undefined;
  pivot.rotation.y = 0;
  pivot.userData.openFraction = f;
  if (!kin || !sections?.length) return;

  const { trackBaseZM, doorClearHeightM, sectionHeightM, panelVisualHeightM, travelM } = kin;
  const halfH = panelVisualHeightM * 0.5, clipYM = doorClearHeightM - 0.004;
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const u = 0.014 + (i + 0.5) * sectionHeightM + f * travelM;
    const secBottom = u - halfH;
    sec.rotation.set(0, 0, 0);
    if (secBottom >= clipYM - 0.002) {
      sec.visible = false; sec.scale.set(1, 0.0001, 1); sec.position.set(0, clipYM - 0.012, trackBaseZM);
    } else if (u + halfH > clipYM) {
      const visibleH = Math.max(0.004, clipYM - secBottom);
      sec.visible = true; sec.scale.set(1, Math.max(0.001, Math.min(1, visibleH / panelVisualHeightM)), 1);
      sec.position.set(0, secBottom + visibleH * 0.5, trackBaseZM);
    } else {
      sec.visible = true; sec.scale.set(1, 1, 1); sec.position.set(0, u, trackBaseZM);
    }
  }
}

function buildGarageDoorFixture(opts: {
  opening: OpeningSpec; dim: { width: number; height: number; sillHeight: number };
  wallThickness: number; structuralWallThickness: number; zCenterMm: number; wallVisibleHeight: number;
  isCutMode: boolean; materials: WhiteModelMaterials; orientation: GarageDoorOrientation;
}): THREE.Group {
  const { opening, dim, wallThickness, structuralWallThickness, zCenterMm, wallVisibleHeight, isCutMode, materials, orientation } = opts;
  const g = new THREE.Group();
  g.name = `opening_${opening.id}`;
  g.userData = { selectableType: 'opening', openingId: opening.id, inwardNormal2D: orientation.inwardNormal2D };

  const { width: w, height: h } = dim;
  const visH = isCutMode ? Math.min(h, wallVisibleHeight) : h;
  if (visH < 20) return g;

  const jambW = 46, headerH = 52, casingD = wallThickness + 16, inwardSign = orientation.inwardSign;
  const selectMeta = { selectableType: 'smart_device', deviceKind: 'garage_door', entityId: `garage_door_${opening.id}` };

  for (const side of [-1, 1] as const) {
    addBox(g, materials, jambW, visH, casingD, side * (w / 2 - jambW / 2), visH / 2, zCenterMm, 'windowFrame', {
      castShadow: true, name: `garage_jamb_${opening.id}_${side > 0 ? 'r' : 'l'}`, userData: { ...selectMeta, keepUnmerged: true, allowSettledBatch: true },
    });
  }
  if (!isCutMode || h <= wallVisibleHeight) {
    addBox(g, materials, Math.max(400, w - jambW * 2), headerH, casingD, 0, visH - headerH / 2, zCenterMm, 'windowFrame', {
      castShadow: true, name: `garage_header_${opening.id}`, userData: { ...selectMeta, keepUnmerged: true, allowSettledBatch: true },
    });
  }

  const panelD = 26, panelMaxHalfDMm = (panelD + 4) / 2, railX = Math.max(200, w / 2 - jambW - 14);
  const doorClearHMm = Math.max(1200, h - headerH - 22), sectionCount = 6;
  const sectionPitchMm = (doorClearHMm - 14) / sectionCount, panelVisualH = Math.max(120, sectionPitchMm - 4);
  const travelMm = doorClearHMm + 180, trackBaseZMm = zCenterMm + inwardSign * (casingD / 2 + panelMaxHalfDMm + 14);

  if (!isCutMode) {
    for (const side of [-1, 1] as const) {
      addBox(g, materials, 20, doorClearHMm, 32, side * railX, doorClearHMm / 2, trackBaseZMm, 'windowFrame', {
        name: `garage_side_rail_${opening.id}_${side > 0 ? 'r' : 'l'}`, userData: { keepUnmerged: true, allowSettledBatch: true },
      });
    }
    const rollerBoxH = 200, rollerBoxD = 180;
    addBox(g, materials, Math.max(400, w - jambW * 2), rollerBoxH, rollerBoxD, 0, doorClearHMm + 14 + rollerBoxH / 2, zCenterMm + inwardSign * (casingD / 2 + rollerBoxD / 2 + 2), 'applianceGunmetal', {
      castShadow: true, radiusMm: 6, name: `garage_roller_box_${opening.id}`, userData: { ...selectMeta, keepUnmerged: true, allowSettledBatch: true },
    });

    const panelW = Math.max(800, w - jambW * 2 - 96);
    const pivot = new THREE.Group();
    pivot.name = `opening_pivot_${opening.id}`;
    const sections: THREE.Group[] = [];
    for (let i = 0; i < sectionCount; i++) {
      const sec = new THREE.Group();
      sec.name = `garage_section_${opening.id}_${i}`;
      addBox(sec, materials, panelW, panelVisualH, panelD, 0, 0, 0, 'doorEntry', { castShadow: true, radiusMm: 1, renderOrder: 3, userData: { ...selectMeta } });
      for (const ribRatio of [-0.46, 0.02]) addBox(sec, materials, panelW - 12, 6, panelD + 3, 0, panelVisualH * ribRatio, 0, 'windowFrame', { renderOrder: 3, userData: { ...selectMeta } });
      if (i === sectionCount - 1) {
        const winCount = w >= 4200 ? 4 : 2, winW = Math.min(800, (panelW - 420) / winCount - 80), winH = Math.min(110, panelVisualH * 0.36), pitch = (panelW - 320) / winCount;
        for (let k = 0; k < winCount; k++) {
          addBox(sec, materials, winW, winH, panelD + 4, -(panelW - 320) / 2 + (k + 0.5) * pitch, 12, 0, 'glass', { receiveShadow: false, radiusMm: 2, userData: { ...selectMeta } });
        }
      }
      mergeGroupMeshesByMaterial(sec);
      for (const part of sec.children) part.userData = { ...selectMeta };
      sections.push(sec);
      pivot.add(sec);
    }

    const structuralHalfMm = Math.max(wallThickness, structuralWallThickness) * 0.5;
    const kinematics: GarageDoorKinematics = {
      inwardSign, inwardNormal2D: orientation.inwardNormal2D, openingCenterMm: orientation.openingCenterMm,
      trackBaseZM: mm(trackBaseZMm), doorClearHeightM: mm(doorClearHMm), sectionHeightM: mm(sectionPitchMm), panelVisualHeightM: mm(panelVisualH),
      doorwayClearWidthM: mm(w), doorwayClearHeightM: mm(h),
      doorwayVolumeInwardM: mm(Math.max(structuralHalfMm, zCenterMm * inwardSign + casingD / 2, trackBaseZMm * inwardSign + panelMaxHalfDMm)),
      doorwayVolumeOutwardM: mm(Math.max(structuralHalfMm, -zCenterMm * inwardSign + casingD / 2, -trackBaseZMm * inwardSign + panelMaxHalfDMm)),
      sectionCount, travelM: mm(travelMm),
    };
    pivot.userData = {
      openingPivot: true, openingId: opening.id, openingKind: 'garage_door',
      inwardNormal2D: orientation.inwardNormal2D, closedRad: 0, openRad: 0, openFraction: 0,
      garageKinematics: kinematics, garageSections: sections, ...selectMeta,
    };
    applyGarageDoorOpenFraction(pivot, typeof opening.openAngleDeg === 'number' && opening.openAngleDeg > 0 ? Math.min(1, opening.openAngleDeg / 100) : 0);
    g.add(pivot);
  }
  return g;
}

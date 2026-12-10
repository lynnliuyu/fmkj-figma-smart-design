import * as THREE from 'three';
import { makeBoxPart, mm } from './geometryUtils';
import { mergeGroupMeshesByMaterial } from './meshMerge';
import { getOpeningDimensions, getWallGeometry, type WallGeometryInfo } from './placementSolver';
import type {
  FloorPlanSpec,
  OpeningSpec,
  ResidentialStandards,
  RoomSpec,
  WallDisplayMode,
  WallSpec,
  WhiteModelMaterials,
} from './types';

export interface WallRuntimeHandle {
  wallId: string;
  wall: WallSpec;
  fullGroup: THREE.Group;
  cutGroup: THREE.Group;
  outwardNormal2D: [number, number] | null;
  midpointWorldM: THREE.Vector3;
  fullHeightMm: number;
  cutHeightMm: number;
  isCut: boolean;
}

export interface ArchitectureBuildResult {
  group: THREE.Group;
  wallHandles: WallRuntimeHandle[];
  setWallDisplayMode: (mode: WallDisplayMode, cameraPosition?: THREE.Vector3) => Set<string>;
}

const SLAB_THICKNESS_MM = 55;

interface WallVisualProfile {
  /** 视觉渲染墙厚（比国标结构墙更纤薄轻盈，对标小米 Home 3D 精致玻璃感） */
  visualThickMm: number;
  /** 局部 Z 轴中心偏移：外墙紧贴室内面(+origHalf)零错位，室内隔墙居中 */
  zCenterMm: number;
  /** 外墙外表面相对原中心线的内收量 (origHalf - visualThick) */
  outerInsetMm: number;
  origHalfMm: number;
}

interface WallTrimInfo {
  /** 起点沿墙外延（正值向外延长，负值向内缩进，消除拐角与 T 型节点透明重叠） */
  startExtMm: number;
  /** 终点沿墙外延 */
  endExtMm: number;
}

/**
 * 计算纤薄视觉墙体参数：
 * - 外墙：240mm 结构厚 -> 92mm 纤薄水晶玻璃墙，且紧贴室内内壁 (+120mm)，
 *   保证所有贴墙家具、开关插座、窗帘与地板保持 0.0mm 精准贴合，绝不悬空；
 * - 内墙/轻隔断：120/100mm -> 60mm 轻盈薄隔墙；
 * - 半高电视隔断墙：180mm -> 88mm 纤薄隔断。
 */
function computeVisualProfile(geo: WallGeometryInfo): WallVisualProfile {
  const origHalfMm = geo.thickness / 2;
  if (geo.wall.type === 'exterior') {
    const visualThickMm = Math.min(geo.thickness, 92);
    const zCenterMm = origHalfMm - visualThickMm / 2;
    const outerInsetMm = origHalfMm - visualThickMm;
    return { visualThickMm, zCenterMm, outerInsetMm, origHalfMm };
  }
  const maxInterior = geo.wall.type === 'half' ? 88 : 60;
  const visualThickMm = Math.min(geo.thickness, maxInterior);
  return {
    visualThickMm,
    zCenterMm: 0,
    outerInsetMm: -visualThickMm / 2,
    origHalfMm,
  };
}

/**
 * 精确计算每段纤薄墙的起止端修剪量：
 * - 外墙 L 型凸/凹转角：严格按视觉厚度与内壁基准精确对缝，0.0mm 重叠与 0.0mm 缺口；
 * - 室内墙 T 型相交：遇外墙紧贴外墙内壁 (-origHalf)，遇其他内墙紧贴对方纤薄侧面 (-visualThick/2)。
 */
function computeWallTrims(
  walls: WallSpec[],
  wallGeos: Map<string, WallGeometryInfo>,
  profiles: Map<string, WallVisualProfile>
): Map<string, WallTrimInfo> {
  const trims = new Map<string, WallTrimInfo>();
  for (const w of walls) {
    trims.set(w.id, { startExtMm: 0, endExtMm: 0 });
  }

  const ptNear = (a: [number, number], b: [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= 35;

  const ptOnSegment = (pt: [number, number], seg: WallGeometryInfo): boolean => {
    const vx = pt[0] - seg.wall.start[0];
    const vy = pt[1] - seg.wall.start[1];
    const proj = vx * seg.tx + vy * seg.ty;
    if (proj < -25 || proj > seg.length + 25) return false;
    const perp = Math.abs(vx * seg.normalRight[0] + vy * seg.normalRight[1]);
    return perp <= seg.thickness * 0.65 + 20;
  };

  // 1. 外墙闭环拐角：统一公式兼容任意纤薄厚度，凸凹角零重叠
  const extWalls = walls.filter((w) => w.type === 'exterior');
  for (const w1 of extWalls) {
    const g1 = wallGeos.get(w1.id)!;
    const p1 = profiles.get(w1.id)!;
    for (const w2 of extWalls) {
      if (w1.id === w2.id) continue;
      if (!ptNear(w1.end, w2.start)) continue;
      const g2 = wallGeos.get(w2.id)!;
      const p2 = profiles.get(w2.id)!;
      const cross = g1.tx * g2.ty - g1.ty * g2.tx;
      const origHalf = Math.max(p1.origHalfMm, p2.origHalfMm);
      const outerInset = Math.max(p1.outerInsetMm, p2.outerInsetMm);

      if (cross > 0.2) {
        // 凸转角：w1 延伸覆盖至 w2 外侧面，w2 从 w1 内壁起算
        trims.get(w1.id)!.endExtMm = -outerInset;
        trims.get(w2.id)!.startExtMm = -origHalf;
      } else if (cross < -0.2) {
        // 凹转角：w1 停在 w2 外侧面，w2 延伸贴合 w1 内壁
        trims.get(w1.id)!.endExtMm = outerInset;
        trims.get(w2.id)!.startExtMm = origHalf;
      }
    }
  }

  // 2. 室内墙端点遇垂直接触墙时，按目标墙的真实视觉表面精准内缩
  for (const w of walls) {
    if (w.type === 'exterior') continue;
    const g = wallGeos.get(w.id)!;
    const t = trims.get(w.id)!;

    for (const other of walls) {
      if (other.id === w.id) continue;
      const og = wallGeos.get(other.id)!;
      const op = profiles.get(other.id)!;
      const dot = Math.abs(g.tx * og.tx + g.ty * og.ty);
      if (dot > 0.35) continue;

      // 遇外墙时外墙内壁仍在 +origHalf；遇内墙时对方表面在 ±visualThick/2
      const retreat = other.type === 'exterior' ? op.origHalfMm : op.visualThickMm / 2;

      if (ptOnSegment(w.start, og)) {
        t.startExtMm = Math.min(t.startExtMm, -retreat);
      }
      if (ptOnSegment(w.end, og)) {
        t.endExtMm = Math.min(t.endExtMm, -retreat);
      }
    }
  }

  return trims;
}

export interface BuildArchitectureOptions {
  /** 跳过构建剖切低墙壳（官网展厅仅展示完整墙体，可省 50% 墙体构建耗时与几何体内存） */
  skipCutGroup?: boolean;
}

/**
 * 仿米家 3D 纤薄一体化烟熏水晶墙体构建器：
 * - 单一连续 ExtrudeGeometry + 真实 Shape.holes 开窗开洞（无拼接块、无重影、无顶面白帽）
 * - 外墙 92mm / 内墙 60mm 纤薄比例，优雅轻盈且贴墙家具 0mm 精准贴合
 */
export function buildArchitecture(
  plan: FloorPlanSpec,
  standards: ResidentialStandards,
  boundsMm: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    depth: number;
    centerX: number;
    centerY: number;
  },
  materials: WhiteModelMaterials,
  options?: BuildArchitectureOptions
): ArchitectureBuildResult {
  const skipCutGroup = Boolean(options?.skipCutGroup);
  const root = new THREE.Group();
  root.name = 'architecture_root';

  const wallGeos = new Map<string, WallGeometryInfo>();
  const profiles = new Map<string, WallVisualProfile>();
  for (const w of plan.walls) {
    const geo = getWallGeometry(w, standards);
    wallGeos.set(w.id, geo);
    profiles.set(w.id, computeVisualProfile(geo));
  }
  const wallTrims = computeWallTrims(plan.walls, wallGeos, profiles);

  // 1. 贴合户型真实轮廓的 100% 实心三区精装楼板（公区暖灰大板岩板 / 卧室原木鱼骨拼 / 厨卫哑光灰石砖）
  const floorGroup = new THREE.Group();
  floorGroup.name = 'room_floors';
  const roomFloorRoles: Record<string, FloorMaterialRole> = {};
  for (const room of plan.rooms) {
    const floorRole = resolveRoomFloorRole(room);
    roomFloorRoles[room.id] = floorRole;
    const mesh = buildRoomFloorSlab(room, materials, floorRole);
    if (mesh) floorGroup.add(mesh);
  }
  floorGroup.userData = { roomFloorRoles };

  // 墙底托板：外墙与纤薄玻璃墙外沿齐平；内墙顶面铺同色地板，完美衔接房间缝隙
  for (const wall of plan.walls) {
    const geo = wallGeos.get(wall.id)!;
    const profile = profiles.get(wall.id)!;
    const trim = wallTrims.get(wall.id)!;
    const xStart = -trim.startExtMm;
    const xEnd = geo.length + trim.endExtMm;
    const segLen = xEnd - xStart;
    if (segLen < 10) continue;

    const sillBase = new THREE.Group();
    sillBase.position.set(mm(wall.start[0]), 0, mm(wall.start[1]));
    sillBase.rotation.y = geo.rotationY;

    const isExterior = wall.type === 'exterior';
    const baseDepth = isExterior ? profile.visualThickMm : geo.thickness;
    const baseZ = isExterior ? profile.zCenterMm : 0;

    if (isExterior) {
      const baseBlock = makeBoxPart({
        w: segLen,
        h: SLAB_THICKNESS_MM - 2,
        d: baseDepth,
        x: (xStart + xEnd) / 2,
        y: -(SLAB_THICKNESS_MM / 2) - 1,
        z: baseZ,
        role: 'baseboard',
        materials,
        edges: false,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 0,
      });
      sillBase.add(baseBlock);
    } else {
      // 室内隔墙下方：使用单一地板材质填充底缝，支持与所有房间地面合批为 1 次 Draw Call
      const baseBlock = makeBoxPart({
        w: segLen,
        h: SLAB_THICKNESS_MM - 1,
        d: baseDepth,
        x: (xStart + xEnd) / 2,
        y: -(SLAB_THICKNESS_MM / 2) - 0.5,
        z: baseZ,
        role: 'floor',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      });
      sillBase.add(baseBlock);
    }
    floorGroup.add(sillBase);
  }
  mergeGroupMeshesByMaterial(floorGroup);
  root.add(floorGroup);

  // 2. 按墙 ID 归组门窗洞口
  const openingsByWall = new Map<string, OpeningSpec[]>();
  for (const opening of plan.openings) {
    const list = openingsByWall.get(opening.wallId) ?? [];
    list.push(opening);
    openingsByWall.set(opening.wallId, list);
  }

  // 3. 构建每段无缝一体化纤薄挤出墙体
  const wallsGroup = new THREE.Group();
  wallsGroup.name = 'walls_group';
  const wallHandles: WallRuntimeHandle[] = [];

  for (const wall of plan.walls) {
    const wallOpenings = (openingsByWall.get(wall.id) ?? []).sort(
      (a, b) => a.offsetAlongWall - b.offsetAlongWall
    );
    const handle = buildSingleSeamlessWall(
      wall,
      wallGeos.get(wall.id)!,
      profiles.get(wall.id)!,
      wallTrims.get(wall.id)!,
      wallOpenings,
      standards,
      boundsMm,
      materials,
      skipCutGroup
    );
    wallsGroup.add(handle.fullGroup);
    wallsGroup.add(handle.cutGroup);
    wallHandles.push(handle);
  }

  root.add(wallsGroup);

  const setWallDisplayMode = (
    mode: WallDisplayMode,
    cameraPosition?: THREE.Vector3
  ): Set<string> => {
    const cutWallIds = new Set<string>();
    const sceneCenter = new THREE.Vector3(mm(boundsMm.centerX), 0, mm(boundsMm.centerY));

    for (const h of wallHandles) {
      let shouldCut = false;
      if (mode === 'low') {
        shouldCut = true;
      } else if (mode === 'full') {
        shouldCut = false;
      } else {
        if (h.wall.cutawayPriority === 'always_cut') {
          shouldCut = true;
        } else if (h.wall.cutawayPriority === 'never_cut') {
          shouldCut = false;
        } else if (h.wall.type === 'exterior' && h.outwardNormal2D && cameraPosition) {
          const camDirX = cameraPosition.x - sceneCenter.x;
          const camDirZ = cameraPosition.z - sceneCenter.z;
          const camLen = Math.hypot(camDirX, camDirZ) || 1;
          const dot =
            (camDirX / camLen) * h.outwardNormal2D[0] +
            (camDirZ / camLen) * h.outwardNormal2D[1];
          shouldCut = dot > 0.18;
        } else if (h.wall.type === 'exterior' && h.outwardNormal2D && !cameraPosition) {
          const dot = 0.65 * h.outwardNormal2D[0] + 0.76 * h.outwardNormal2D[1];
          shouldCut = dot > 0.18;
        }
      }

      h.isCut = shouldCut;
      h.fullGroup.visible = !shouldCut;
      h.cutGroup.visible = shouldCut;
      if (shouldCut) cutWallIds.add(h.wallId);
    }
    return cutWallIds;
  };

  setWallDisplayMode('full');

  return {
    group: root,
    wallHandles,
    setWallDisplayMode,
  };
}

export type FloorMaterialRole = 'floor' | 'floorWood' | 'floorWet';

const WOOD_ROOM_ID_RE = /bedroom|study|multifunction|cloak/i;

/**
 * 按房间真实功能区精确分派三区精装实心楼板材质：
 * - 湿区（isWetArea 或 bathroom / kitchen / balcony）→ floorWet（400×400mm 深雾灰哑光石砖）
 * - 卧室与书房/多功能房（master_bedroom / bedroom / study，或非湿区匹配 bedroom|study|multifunction|cloak）→ floorWood（原木鱼骨拼地板）
 * - 公区（living / dining / entry / hallway / 其余干区）→ floor（900×1800mm 暖灰大板柔光岩板）
 */
export function resolveRoomFloorRole(room: RoomSpec): FloorMaterialRole {
  const isWet =
    Boolean(room.isWetArea) ||
    room.type === 'bathroom' ||
    room.type === 'kitchen' ||
    room.type === 'balcony';
  if (isWet) return 'floorWet';

  const isWoodZone =
    room.type === 'master_bedroom' ||
    room.type === 'bedroom' ||
    room.type === 'study' ||
    WOOD_ROOM_ID_RE.test(room.id);
  if (isWoodZone) return 'floorWood';

  return 'floor';
}

function buildRoomFloorSlab(
  room: RoomSpec,
  materials: WhiteModelMaterials,
  floorRole: FloorMaterialRole = resolveRoomFloorRole(room)
): THREE.Object3D | null {
  if (room.polygon.length < 3) return null;
  const shape = new THREE.Shape();
  room.polygon.forEach(([x, y], idx) => {
    if (idx === 0) shape.moveTo(mm(x), -mm(y));
    else shape.lineTo(mm(x), -mm(y));
  });
  shape.closePath();

  const topMat = materials.get(floorRole);
  const elevMm = room.floorElevationMm ?? 0;
  const totalDepthMm = SLAB_THICKNESS_MM + elevMm;

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: mm(totalDepthMm),
    bevelEnabled: false,
  });
  const mesh = new THREE.Mesh(geo, topMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -mm(SLAB_THICKNESS_MM);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = `floor_${room.id}`;
  mesh.userData = { roomId: room.id, floorRole };
  return mesh;
}

interface ClippedOpening {
  opening: OpeningSpec;
  dim: { width: number; height: number; sillHeight: number };
  s0: number;
  s1: number;
  y0: number;
  y1: number;
}

/**
 * 将一段纤薄墙体及全部门窗洞口生成为**单一无缝 ExtrudeGeometry**（真正洞口挖空，无内部拼接面！）
 */
function buildSeamlessExtrudedWallMeshes(
  xStart: number,
  xEnd: number,
  targetHeight: number,
  thick: number,
  zCenterMm: number,
  openings: ClippedOpening[],
  materials: WhiteModelMaterials
): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  if (xEnd - xStart < 15 || targetHeight < 15) return meshes;

  const fullCutters = openings.filter((o) => o.y0 <= 8 && o.y1 >= targetHeight - 8);
  const islands: Array<[number, number]> = [];
  let cursor = xStart;
  for (const cut of fullCutters) {
    if (cut.s0 > cursor + 12) islands.push([cursor, cut.s0]);
    cursor = Math.max(cursor, cut.s1);
  }
  if (xEnd > cursor + 12) islands.push([cursor, xEnd]);

  for (const [islStart, islEnd] of islands) {
    const innerOpenings = openings.filter(
      (o) =>
        o.s0 >= islStart + 10 &&
        o.s1 <= islEnd - 10 &&
        !(o.y0 <= 8 && o.y1 >= targetHeight - 8)
    );

    const bottomNotches = innerOpenings
      .filter((o) => o.y0 <= 8 && o.y1 < targetHeight - 8)
      .sort((a, b) => a.s0 - b.s0);

    const topNotches = innerOpenings
      .filter((o) => o.y0 > 8 && o.y1 >= targetHeight - 8)
      .sort((a, b) => b.s0 - a.s0);

    const enclosedHoles = innerOpenings.filter(
      (o) => o.y0 > 8 && o.y1 < targetHeight - 8
    );

    const shape = new THREE.Shape();
    shape.moveTo(mm(islStart), 0);

    for (const notch of bottomNotches) {
      shape.lineTo(mm(notch.s0), 0);
      shape.lineTo(mm(notch.s0), mm(notch.y1));
      shape.lineTo(mm(notch.s1), mm(notch.y1));
      shape.lineTo(mm(notch.s1), 0);
    }

    shape.lineTo(mm(islEnd), 0);
    shape.lineTo(mm(islEnd), mm(targetHeight));

    for (const notch of topNotches) {
      shape.lineTo(mm(notch.s1), mm(targetHeight));
      shape.lineTo(mm(notch.s1), mm(notch.y0));
      shape.lineTo(mm(notch.s0), mm(notch.y0));
      shape.lineTo(mm(notch.s0), mm(targetHeight));
    }

    shape.lineTo(mm(islStart), mm(targetHeight));
    shape.closePath();

    for (const h of enclosedHoles) {
      const hole = new THREE.Path();
      hole.moveTo(mm(h.s0), mm(h.y0));
      hole.lineTo(mm(h.s0), mm(h.y1));
      hole.lineTo(mm(h.s1), mm(h.y1));
      hole.lineTo(mm(h.s1), mm(h.y0));
      hole.closePath();
      shape.holes.push(hole);
    }

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: mm(thick),
      bevelEnabled: false,
      curveSegments: 1,
    });
    // 按视觉中心对齐到 [zCenter - thick/2, zCenter + thick/2]
    extrudeGeo.translate(0, 0, mm(zCenterMm - thick / 2));

    const mesh = new THREE.Mesh(extrudeGeo, materials.get('wall'));
    // 开启墙体真实阴影投射：日间与黄昏阳光仅穿过真实窗洞挖孔，在室内地面与沙盘底座投出建筑级光影！
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.renderOrder = 3;
    meshes.push(mesh);
  }

  return meshes;
}

function buildSingleSeamlessWall(
  wall: WallSpec,
  geo: WallGeometryInfo,
  profile: WallVisualProfile,
  trim: WallTrimInfo,
  openings: OpeningSpec[],
  standards: ResidentialStandards,
  boundsMm: { centerX: number; centerY: number },
  materials: WhiteModelMaterials,
  skipCutGroup = false
): WallRuntimeHandle {
  const fullHeight =
    wall.height ?? (wall.type === 'half' ? geo.height : Math.min(geo.height, 2680));
  const cutHeight = Math.min(fullHeight, standards.architecture.cutawayWallHeight);

  const xStart = -trim.startExtMm;
  const xEnd = geo.length + trim.endExtMm;

  const createShell = (targetHeight: number, isCutMode: boolean): THREE.Group => {
    const g = new THREE.Group();
    g.name = `wall_${wall.id}_${isCutMode ? 'cut' : 'full'}`;
    g.position.set(mm(wall.start[0]), 0, mm(wall.start[1]));
    g.rotation.y = geo.rotationY;
    g.userData = {
      selectableType: 'wall',
      wallId: wall.id,
    };

    const clipped: ClippedOpening[] = openings
      .map((o) => {
        const d = getOpeningDimensions(o, standards);
        const s0 = Math.max(xStart + 18, o.offsetAlongWall - d.width / 2);
        const s1 = Math.min(xEnd - 18, o.offsetAlongWall + d.width / 2);
        const y0 = d.sillHeight;
        const y1 = d.sillHeight + d.height;
        return { opening: o, dim: d, s0, s1, y0, y1 };
      })
      .filter((x) => x.s1 > x.s0 + 30 && x.y0 < targetHeight - 10);

    const wallMeshes = buildSeamlessExtrudedWallMeshes(
      xStart,
      xEnd,
      targetHeight,
      profile.visualThickMm,
      profile.zCenterMm,
      clipped,
      materials
    );
    for (const m of wallMeshes) {
      g.add(m);
    }

    // 门窗洞口框扇/玻璃/门扇归入独立 openings_group（用于官网首页 2D→3D「墙体 → 门窗洞口」分层错峰浮现）
    const openingsGroup = new THREE.Group();
    openingsGroup.name = `openings_${wall.id}`;
    openingsGroup.userData = { openingsGroup: true, wallId: wall.id };
    for (const item of clipped) {
      const fixture = buildOpeningFixture(
        item.opening,
        item.dim,
        profile.visualThickMm,
        profile.zCenterMm,
        targetHeight,
        isCutMode,
        materials
      );
      fixture.position.x = mm((item.s0 + item.s1) / 2);
      openingsGroup.add(fixture);
    }
    if (openingsGroup.children.length > 0) {
      g.add(openingsGroup);
    }

    // 分别合并同段墙体与全部同材质窗框/门扇网格（Draw Calls 不变），并保留 openings_group 可独立分层显隐
    const isInOpeningsGroup = (mesh: THREE.Object3D): boolean => {
      let p: THREE.Object3D | null = mesh.parent;
      while (p && p !== g) {
        if (p.userData?.openingsGroup === true) return true;
        p = p.parent;
      }
      return false;
    };
    mergeGroupMeshesByMaterial(g, { keepPredicate: isInOpeningsGroup });
    if (openingsGroup.children.length > 0) {
      mergeGroupMeshesByMaterial(openingsGroup);
    }
    return g;
  };

  let outwardNormal2D: [number, number] | null = null;
  if (wall.type === 'exterior') {
    const vx = geo.mid[0] - boundsMm.centerX;
    const vy = geo.mid[1] - boundsMm.centerY;
    const dotR = vx * geo.normalRight[0] + vy * geo.normalRight[1];
    outwardNormal2D = dotR >= 0 ? geo.normalRight : geo.normalLeft;
  }

  const fullGroup = createShell(fullHeight, false);
  const cutGroup = skipCutGroup ? new THREE.Group() : createShell(cutHeight, true);
  if (skipCutGroup) {
    cutGroup.name = `wall_${wall.id}_cut`;
  }
  cutGroup.visible = false;

  return {
    wallId: wall.id,
    wall,
    fullGroup,
    cutGroup,
    outwardNormal2D,
    midpointWorldM: new THREE.Vector3(mm(geo.mid[0]), mm(fullHeight / 2), mm(geo.mid[1])),
    fullHeightMm: fullHeight,
    cutHeightMm: cutHeight,
    isCut: false,
  };
}

function buildOpeningFixture(
  opening: OpeningSpec,
  dim: { width: number; height: number; sillHeight: number },
  wallThickness: number,
  zCenterMm: number,
  wallVisibleHeight: number,
  isCutMode: boolean,
  materials: WhiteModelMaterials
): THREE.Group {
  const g = new THREE.Group();
  g.name = `opening_${opening.id}`;
  g.userData = {
    selectableType: 'opening',
    openingId: opening.id,
  };

  const w = dim.width;
  const h = dim.height;
  const sill = dim.sillHeight;
  // 极窄深钛铝窗框（对标高级建筑沙盘，告别粗白窗框遮挡客厅视野）
  const frameW = 16;
  const frameD = Math.min(wallThickness * 0.56, 40);

  if (
    opening.type === 'standard_window' ||
    opening.type === 'bay_window' ||
    opening.type === 'floor_window'
  ) {
    if (isCutMode && sill >= wallVisibleHeight - 20) return g;
    const visH = isCutMode ? Math.max(0, Math.min(h, wallVisibleHeight - sill)) : h;
    if (visH < 20) return g;

    // 主景观落地窗/飘窗使用香槟古铜铝框；厨卫/北向标准功能小窗使用哑光枪灰铝框，自然区分立面质感
    const winFrameRole = opening.type === 'standard_window' ? 'windowFrameUtility' : 'windowFrame';

    const sillDepth = opening.type === 'bay_window' ? wallThickness + 260 : wallThickness + 10;
    const sillZ = opening.type === 'bay_window' ? zCenterMm + 120 : zCenterMm;
    g.add(
      makeBoxPart({
        w: w + 8,
        h: 18,
        d: sillDepth,
        x: 0,
        y: sill + 9,
        z: sillZ,
        role: winFrameRole,
        materials,
        edges: false,
        castShadow: false,
        radiusMm: 0,
      })
    );

    for (const sx of [-w / 2 + frameW / 2, w / 2 - frameW / 2]) {
      g.add(
        makeBoxPart({
          w: frameW,
          h: visH,
          d: frameD,
          x: sx,
          y: sill + visH / 2,
          z: zCenterMm,
          role: winFrameRole,
          materials,
          edges: false,
          castShadow: false,
          radiusMm: 0,
        })
      );
    }

    if (!isCutMode || sill + h <= wallVisibleHeight) {
      g.add(
        makeBoxPart({
          w,
          h: frameW,
          d: frameD,
          x: 0,
          y: sill + visH - frameW / 2,
          z: zCenterMm,
          role: winFrameRole,
          materials,
          edges: false,
          castShadow: false,
          radiusMm: 0,
        })
      );
    }

    const panes = w >= 2200 ? 3 : w >= 1200 ? 2 : 1;
    for (let i = 1; i < panes; i++) {
      const mx = -w / 2 + (w * i) / panes;
      g.add(
        makeBoxPart({
          w: 11,
          h: visH - frameW,
          d: 20,
          x: mx,
          y: sill + visH / 2,
          z: zCenterMm,
          role: winFrameRole,
          materials,
          edges: false,
          castShadow: false,
          radiusMm: 0,
        })
      );
    }

    // 可开启窗扇（支持点击或智能指令平滑斜开 26° 通风）
    const sashW = Math.max(200, w - frameW * 2);
    const sashH = Math.max(20, visH - frameW);
    const sashPivot = new THREE.Group();
    sashPivot.name = `opening_pivot_${opening.id}`;
    sashPivot.position.set(mm(-sashW / 2), mm(sill + visH / 2), mm(zCenterMm));
    sashPivot.userData = {
      openingPivot: true,
      openingId: opening.id,
      openingKind: 'window',
      closedRad: 0,
      openRad: THREE.MathUtils.degToRad(26),
      selectableType: 'smart_device',
      deviceKind: 'contact',
      entityId: `contact_${opening.id}`,
    };

    const sashGlass = makeBoxPart({
      w: sashW,
      h: sashH,
      d: 10,
      x: sashW / 2,
      y: 0,
      z: 0,
      role: 'glass',
      materials,
      edges: false,
      castShadow: false,
      receiveShadow: false,
    });
    sashGlass.userData = {
      selectableType: 'smart_device',
      deviceKind: 'contact',
      entityId: `contact_${opening.id}`,
    };
    sashPivot.add(sashGlass);

    // 窗扇内框纤细金属把手提示（斜开时极具立体感）
    const sashHandle = makeBoxPart({
      w: 16,
      h: Math.min(110, sashH * 0.2),
      d: 26,
      x: sashW - 26,
      y: 0,
      z: 14,
      role: 'metal',
      materials,
      edges: false,
      castShadow: false,
      radiusMm: 3,
    });
    sashHandle.userData = {
      selectableType: 'smart_device',
      deviceKind: 'contact',
      entityId: `contact_${opening.id}`,
    };
    sashPivot.add(sashHandle);

    g.add(sashPivot);
    return g;
  }

  if (opening.type === 'archway') return g;

  if (opening.type === 'sliding_door') {
    const visH = isCutMode ? Math.min(h, wallVisibleHeight) : h;
    if (!isCutMode) {
      const leafW = (w - 60) / 2 + 16;
      const leftLeaf = makeBoxPart({
        w: leafW,
        h: visH - 30,
        d: 20,
        x: -w / 4 + 12,
        y: visH / 2,
        z: zCenterMm - 11,
        role: 'wall',
        materials,
        edges: false,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 0,
      });
      leftLeaf.renderOrder = 3;
      g.add(leftLeaf);

      const rightLeaf = makeBoxPart({
        w: leafW,
        h: visH - 30,
        d: 20,
        x: w / 4 - 12,
        y: visH / 2,
        z: zCenterMm + 11,
        role: 'wall',
        materials,
        edges: false,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 0,
      });
      rightLeaf.renderOrder = 3;
      g.add(rightLeaf);
    }
    return g;
  }

  // 平开门（与墙体保持完全一致的纤薄磨砂材质与光影语义）
  const leafWidth = Math.max(400, w - 60);
  const hingeAt = opening.hingeAt ?? 'start';
  const swingSide = opening.swingSide ?? 'right';
  const openDeg = opening.openAngleDeg ?? 35;
  const openRad = THREE.MathUtils.degToRad(openDeg);

  const hingeX = hingeAt === 'start' ? -leafWidth / 2 : leafWidth / 2;
  const dirFromHinge = hingeAt === 'start' ? 1 : -1;
  const swingSign = swingSide === 'right' ? 1 : -1;
  const hingeZ = zCenterMm + swingSign * Math.max(12, wallThickness / 2 - 14);

  if (!isCutMode) {
    const pivot = new THREE.Group();
    pivot.name = `opening_pivot_${opening.id}`;
    const closedRad = 0;
    const targetOpenRad = -dirFromHinge * swingSign * THREE.MathUtils.degToRad(opening.type === 'entry_door' ? 72 : 62);
    const initialRad = -dirFromHinge * swingSign * openRad;
    pivot.position.set(mm(hingeX), 0, mm(hingeZ));
    pivot.rotation.y = initialRad;
    const isEntry = opening.type === 'entry_door';
    const selectMeta = {
      selectableType: 'smart_device',
      deviceKind: isEntry ? 'lock' : 'contact',
      entityId: isEntry ? `lock_${opening.id}` : `contact_${opening.id}`,
    };
    pivot.userData = {
      openingPivot: true,
      openingId: opening.id,
      openingKind: 'door',
      closedRad,
      openRad: targetOpenRad,
      ...selectMeta,
    };
    const doorLeaf = makeBoxPart({
      w: leafWidth,
      h: h - 30,
      d: isEntry ? 44 : 32,
      x: (dirFromHinge * leafWidth) / 2,
      y: (h - 30) / 2 + 6,
      z: 0,
      role: 'wall',
      materials,
      edges: false,
      castShadow: true,
      receiveShadow: true,
      radiusMm: 0,
    });
    doorLeaf.renderOrder = 3;
    doorLeaf.userData = { ...selectMeta };
    pivot.add(doorLeaf);

    // 门锁把手 / 入户旗舰 3D 人脸智能门锁面板（显著突显设备并方便直接点击开关门锁）
    const latchX = dirFromHinge * (leafWidth - 78);
    const handleY = 1040;
    const lockBodyW = isEntry ? 72 : 42;
    const lockBodyH = isEntry ? 340 : 148;
    const lockBodyD = isEntry ? 66 : 52;
    const lockBody = makeBoxPart({
      w: lockBodyW,
      h: lockBodyH,
      d: lockBodyD,
      x: latchX,
      y: handleY,
      z: 0,
      role: isEntry ? 'deviceAccent' : 'metal',
      materials,
      edges: false,
      castShadow: false,
      radiusMm: 6,
    });
    lockBody.renderOrder = 4;
    lockBody.userData = { ...selectMeta };
    pivot.add(lockBody);

    g.add(pivot);
  }

  return g;
}

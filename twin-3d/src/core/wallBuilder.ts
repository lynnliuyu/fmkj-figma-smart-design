import * as THREE from 'three';
import { makeBoxPart, makeCylinderPart, mm } from './geometryUtils';
import { mergeGroupMeshesByMaterial } from './meshMerge';
import {
  getOpeningDimensions,
  getPolygonCentroid,
  getWallGeometry,
  type WallGeometryInfo,
} from './placementSolver';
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

  // 2. 室内墙端点遇垂直接触墙时，精确处理 T 型交接、共线拼接与 L 型转角，确保 0mm 重叠且 0mm 缺口
  const wallIndex = new Map<string, number>(walls.map((w, idx) => [w.id, idx]));
  const hasCollinearContinuation = (w: WallSpec, pt: [number, number]): boolean => {
    const g = wallGeos.get(w.id)!;
    for (const mate of walls) {
      if (mate.id === w.id) continue;
      const mg = wallGeos.get(mate.id)!;
      const dot = Math.abs(g.tx * mg.tx + g.ty * mg.ty);
      if (dot < 0.92) continue;
      if (ptNear(pt, mate.start) || ptNear(pt, mate.end)) return true;
    }
    return false;
  };

  for (const w of walls) {
    if (w.type === 'exterior') continue;
    const g = wallGeos.get(w.id)!;
    const t = trims.get(w.id)!;
    const wIdx = wallIndex.get(w.id)!;

    const handleEnd = (pt: [number, number], isStart: boolean) => {
      // 若本端点与另一共线墙段首尾无缝相接（形成连续墙体），则保持 0 修剪与共线墙段无缝对缝
      if (hasCollinearContinuation(w, pt)) return;

      for (const other of walls) {
        if (other.id === w.id) continue;
        const og = wallGeos.get(other.id)!;
        const op = profiles.get(other.id)!;
        const dot = Math.abs(g.tx * og.tx + g.ty * og.ty);
        if (dot > 0.35) continue;
        if (!ptOnSegment(pt, og)) continue;

        // 遇外墙时外墙内壁仍在 +origHalf；遇内墙时对方表面在 ±visualThick/2
        const retreat = other.type === 'exterior' ? op.origHalfMm : op.visualThickMm / 2;

        // 若对方也是室内墙、在此处恰为端点对端点 L 型转角且对方无共线延续：
        // 序号靠前者延伸 +visualThick/2 补满转角，序号靠后者内缩 -retreat，彻底消除 60mm 转角缺口
        const otherIsCornerEnd =
          other.type !== 'exterior' &&
          (ptNear(pt, other.start) || ptNear(pt, other.end)) &&
          !hasCollinearContinuation(other, pt);

        if (otherIsCornerEnd && wIdx < wallIndex.get(other.id)!) {
          const ext = op.visualThickMm / 2;
          if (isStart) t.startExtMm = Math.max(t.startExtMm, ext);
          else t.endExtMm = Math.max(t.endExtMm, ext);
        } else {
          if (isStart) t.startExtMm = Math.min(t.startExtMm, -retreat);
          else t.endExtMm = Math.min(t.endExtMm, -retreat);
        }
      }
    };

    handleEnd(w.start, true);
    handleEnd(w.end, false);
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
      plan.rooms,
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

export type FloorMaterialRole =
  | 'floor'
  | 'floorWood'
  | 'floorWet'
  | 'floorGarage'
  | 'floorDeck'
  | 'floorPorch';

const WOOD_ROOM_ID_RE = /bedroom|study|multifunction|cloak/i;

/**
 * 按房间真实功能区精确分派六区精装实心楼板材质：
 * - 车库（garage）→ floorGarage（深暖灰防滑密封环氧/微水泥地坪）
 * - 户外露台（terrace）→ floorDeck（户外防腐柚木通长甲板）
 * - 入户门廊（porch）→ floorPorch（室外毛面深石材铺装）
 * - 湿区（isWetArea 或 bathroom / kitchen / balcony / laundry / utility）→ floorWet（400×400mm 深雾灰哑光石砖）
 * - 卧室、书房与衣帽间（master_bedroom / bedroom / study / closet，或非湿区匹配 bedroom|study|multifunction|cloak）→ floorWood（原木鱼骨拼地板）
 * - 公区（living / dining / entry / hallway / 其余干区）→ floor（900×1800mm 暖灰大板柔光岩板）
 */
export function resolveRoomFloorRole(room: RoomSpec): FloorMaterialRole {
  if (room.type === 'garage') return 'floorGarage';
  if (room.type === 'terrace') return 'floorDeck';
  if (room.type === 'porch') return 'floorPorch';

  const isWet =
    Boolean(room.isWetArea) ||
    room.type === 'bathroom' ||
    room.type === 'kitchen' ||
    room.type === 'balcony' ||
    room.type === 'laundry' ||
    room.type === 'utility';
  if (isWet) return 'floorWet';

  const isWoodZone =
    room.type === 'master_bedroom' ||
    room.type === 'bedroom' ||
    room.type === 'study' ||
    room.type === 'closet' ||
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
  rooms: RoomSpec[],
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
        materials,
        geo,
        rooms,
        boundsMm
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
    const isInOpeningPivot = (mesh: THREE.Object3D): boolean => {
      if (mesh.userData?.keepUnmerged === true) return true;
      let p: THREE.Object3D | null = mesh.parent;
      while (p && p !== openingsGroup) {
        if (p.userData?.openingPivot === true) return true;
        p = p.parent;
      }
      return false;
    };
    mergeGroupMeshesByMaterial(g, { keepPredicate: isInOpeningsGroup });
    for (const fixture of openingsGroup.children) {
      mergeGroupMeshesByMaterial(fixture, { keepPredicate: isInOpeningPivot });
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
  materials: WhiteModelMaterials,
  wallGeo: WallGeometryInfo,
  rooms: RoomSpec[],
  boundsMm: { centerX: number; centerY: number }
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

  if (opening.type === 'garage_door') {
    const orientation = resolveGarageDoorOrientation(opening, wallGeo, rooms, boundsMm);
    return buildGarageDoorFixture({
      opening,
      dim,
      wallThickness,
      structuralWallThickness: wallGeo.thickness,
      zCenterMm,
      wallVisibleHeight,
      isCutMode,
      materials,
      orientation,
    });
  }

  if (opening.type === 'sliding_door') {
    const visH = isCutMode ? Math.min(h, wallVisibleHeight) : h;
    if (visH < 20) return g;
    const casingW = 26;
    const casingD = wallThickness + 12;

    // 极窄深钛铝门套与上吊轨（与墙体及门扇均留足净空，零包围盒重叠）
    for (const sx of [-w / 2 + casingW / 2, w / 2 - casingW / 2]) {
      g.add(
        makeBoxPart({
          w: casingW,
          h: visH,
          d: casingD,
          x: sx,
          y: visH / 2,
          z: zCenterMm,
          role: 'windowFrame',
          materials,
          edges: false,
          castShadow: true,
          receiveShadow: true,
          radiusMm: 0,
        })
      );
    }
    const clearW = Math.max(400, w - casingW * 2);
    if (!isCutMode || h <= wallVisibleHeight) {
      g.add(
        makeBoxPart({
          w: clearW,
          h: 34,
          d: casingD + 2,
          x: 0,
          y: visH - 17,
          z: zCenterMm,
          role: 'windowFrame',
          materials,
          edges: false,
          castShadow: true,
          receiveShadow: true,
          radiusMm: 0,
        })
      );
    }

    if (!isCutMode) {
      // 双扇各自退让侧门套 3mm（总清晰净距 clearW - 6mm），双扇前后 Z 向间距 10mm 错位搭接，互不干涉
      const sideGap = 3;
      const maxOuterX = clearW / 2 - sideGap;
      const leafW = Math.max(260, clearW / 2 + 14);
      const stileW = 14;
      const coreW = Math.max(120, leafW - stileW * 2);
      const leafH = Math.max(400, visH - 42);
      const leafY = 6 + leafH / 2;
      const leafD = 22;
      const leaves: Array<{ x: number; z: number; handleDir: -1 | 1 }> = [
        { x: -maxOuterX + leafW / 2, z: zCenterMm - 16, handleDir: -1 },
        { x: maxOuterX - leafW / 2, z: zCenterMm + 16, handleDir: 1 },
      ];
      for (const spec of leaves) {
        const leaf = makeBoxPart({
          w: coreW,
          h: leafH,
          d: leafD,
          x: spec.x,
          y: leafY,
          z: spec.z,
          role: 'doorInterior',
          materials,
          edges: false,
          castShadow: true,
          receiveShadow: true,
          radiusMm: 1,
        });
        leaf.renderOrder = 3;
        g.add(leaf);

        // 推拉门极窄边框竖挺与纤细竖向拉手（与核心板分列左右不交叉，不配智能门锁）
        for (const edgeOffset of [-leafW / 2 + stileW / 2, leafW / 2 - stileW / 2]) {
          g.add(
            makeBoxPart({
              w: stileW,
              h: leafH,
              d: leafD + 2,
              x: spec.x + edgeOffset,
              y: leafY,
              z: spec.z,
              role: 'windowFrame',
              materials,
              edges: false,
              castShadow: false,
              receiveShadow: true,
              radiusMm: 0,
            })
          );
        }
        const pullX = spec.x + spec.handleDir * (leafW / 2 - 42);
        for (const sideSign of [-1, 1] as const) {
          g.add(
            makeBoxPart({
              w: 8,
              h: 160,
              d: 6,
              x: pullX,
              y: 1030,
              z: spec.z + sideSign * (leafD / 2 + 3),
              role: 'sanitaryMetal',
              materials,
              edges: false,
              castShadow: false,
              radiusMm: 2,
            })
          );
        }
      }
    }
    return g;
  }

  const isEntry = opening.type === 'entry_door';
  const selectMeta = {
    selectableType: 'smart_device',
    deviceKind: isEntry ? 'lock' : 'contact',
    entityId: isEntry ? `lock_${opening.id}` : `contact_${opening.id}`,
  };

  if (isEntry) {
    const entryGroup = buildEntryDoorWithSmartLockAssembly({
      widthMm: w,
      heightMm: h,
      frameDepthMm: wallThickness,
      zCenterMm,
      hingeAt: opening.hingeAt ?? 'start',
      swingSide: opening.swingSide ?? 'right',
      openAngleDeg: opening.openAngleDeg ?? 35,
      targetOpenAngleDeg: 72,
      pivotName: `opening_pivot_${opening.id}`,
      selectMeta,
      pivotUserData: {
        openingPivot: true,
        openingId: opening.id,
        openingKind: 'door',
        closedRad: 0,
        openRad:
          -(opening.hingeAt === 'end' ? -1 : 1) *
          ((opening.swingSide ?? 'right') === 'right' ? 1 : -1) *
          THREE.MathUtils.degToRad(72),
        ...selectMeta,
      },
      showEdges: false,
      isCutMode,
      wallVisibleHeightMm: wallVisibleHeight,
      materials,
    });
    g.add(entryGroup);
    return g;
  }

  // 室内平开门：实心哑光木饰面门扇 + 清晰门套 + 极简横执手（彻底不带智能锁，全开度扫掠体积与门套/影缝零相交）
  const visH = isCutMode ? Math.min(h, wallVisibleHeight) : h;
  if (visH < 20) return g;
  const jambW = 28;
  const headerH = 28;
  const revealW = 5;
  const revealH = 4;
  const casingD = wallThickness + 14;
  const innerClearW = Math.max(420, w - (jambW + revealW) * 2);

  for (const side of [-1, 1] as const) {
    g.add(
      makeBoxPart({
        w: jambW,
        h: visH,
        d: casingD,
        x: side * (w / 2 - jambW / 2),
        y: visH / 2,
        z: zCenterMm,
        role: 'doorInterior',
        materials,
        edges: false,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
    // 门套内侧 5mm 深色建筑影缝，置于门扇外缘 5mm 之外，永不与门板旋转扫掠体相交
    g.add(
      makeBoxPart({
        w: revealW,
        h: Math.max(20, visH - headerH),
        d: casingD - 8,
        x: side * (w / 2 - jambW - revealW / 2),
        y: Math.max(20, visH - headerH) / 2,
        z: zCenterMm,
        role: 'windowFrame',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
  }
  if (!isCutMode || h <= wallVisibleHeight) {
    g.add(
      makeBoxPart({
        w: Math.max(200, w - jambW * 2),
        h: headerH,
        d: casingD,
        x: 0,
        y: visH - headerH / 2,
        z: zCenterMm,
        role: 'doorInterior',
        materials,
        edges: false,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
    // 门头影缝条下沿为 visH - 32，门扇顶缘为其下 6mm（visH - 38），杜绝垂直重叠
    g.add(
      makeBoxPart({
        w: innerClearW,
        h: revealH,
        d: casingD - 8,
        x: 0,
        y: visH - headerH - revealH / 2,
        z: zCenterMm,
        role: 'windowFrame',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
  }

  // 四周预留 5~6mm 门缝净空；枢轴设于门扇开启面外角 (hingeX, hingeZ)，令 u·cosθ+v·sinθ 恒在洞口净空内
  const sideClearance = 5;
  const leafWidth = Math.max(400, innerClearW - sideClearance * 2);
  const hingeAt = opening.hingeAt ?? 'start';
  const swingSide = opening.swingSide ?? 'right';
  const openDeg = opening.openAngleDeg ?? 35;
  const openRad = THREE.MathUtils.degToRad(openDeg);

  const hingeX = hingeAt === 'start' ? -leafWidth / 2 : leafWidth / 2;
  const dirFromHinge = hingeAt === 'start' ? 1 : -1;
  const swingSign = swingSide === 'right' ? 1 : -1;
  const hingeZ = zCenterMm + swingSign * (casingD / 2 - 2);

  if (!isCutMode) {
    const pivot = new THREE.Group();
    pivot.name = `opening_pivot_${opening.id}`;
    const closedRad = 0;
    const targetOpenRad = -dirFromHinge * swingSign * THREE.MathUtils.degToRad(62);
    const initialRad = -dirFromHinge * swingSign * openRad;
    pivot.position.set(mm(hingeX), 0, mm(hingeZ));
    pivot.rotation.y = initialRad;
    pivot.userData = {
      openingPivot: true,
      openingId: opening.id,
      openingKind: 'door',
      closedRad,
      openRad: targetOpenRad,
      ...selectMeta,
    };

    const leafBottomY = 6;
    const leafHeight = Math.max(400, h - headerH - revealH - leafBottomY - 6);
    const leafDepth = 36;
    const leafCenterZ = -swingSign * (leafDepth / 2);
    const doorLeaf = makeBoxPart({
      w: leafWidth,
      h: leafHeight,
      d: leafDepth,
      x: (dirFromHinge * leafWidth) / 2,
      y: leafBottomY + leafHeight / 2,
      z: leafCenterZ,
      role: 'doorInterior',
      materials,
      edges: false,
      castShadow: true,
      receiveShadow: true,
      radiusMm: 1,
    });
    doorLeaf.renderOrder = 3;
    doorLeaf.userData = { ...selectMeta };
    pivot.add(doorLeaf);

    // 极简普通室内门拉丝香槟金属横执手（围绕门扇实心体中心 leafCenterZ 对称安装，无智能锁块）
    const handleGroup = new THREE.Group();
    handleGroup.name = 'interior_lever_handle';
    const latchX = dirFromHinge * (leafWidth - 72);
    const handleY = 1020;
    for (const sideSign of [-1, 1] as const) {
      handleGroup.add(
        makeCylinderPart({
          radiusTop: 20,
          radiusBottom: 20,
          height: 7,
          radialSegments: 8,
          rotX: Math.PI / 2,
          x: latchX,
          y: handleY,
          z: leafCenterZ + sideSign * (leafDepth / 2 + 3.5),
          role: 'lightingMetal',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      handleGroup.add(
        makeCylinderPart({
          radiusTop: 6.5,
          radiusBottom: 6.5,
          height: 16,
          radialSegments: 6,
          rotX: Math.PI / 2,
          x: latchX,
          y: handleY,
          z: leafCenterZ + sideSign * (leafDepth / 2 + 12),
          role: 'lightingMetal',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      handleGroup.add(
        makeBoxPart({
          w: 112,
          h: 11,
          d: 10,
          x: latchX - dirFromHinge * 42,
          y: handleY,
          z: leafCenterZ + sideSign * (leafDepth / 2 + 23),
          role: 'lightingMetal',
          materials,
          edges: false,
          castShadow: false,
          radiusMm: 0,
        })
      );
    }
    mergeGroupMeshesByMaterial(handleGroup);
    for (const child of handleGroup.children) {
      child.renderOrder = 4;
      child.userData = { ...selectMeta };
    }
    pivot.add(handleGroup);

    g.add(pivot);
  }

  return g;
}

export interface EntryDoorLockAssemblyOptions {
  /** 门洞总宽 (mm) */
  widthMm: number;
  /** 门洞总高 (mm) */
  heightMm: number;
  /** 门套/墙体视觉厚度 (mm) */
  frameDepthMm: number;
  /** 显式覆盖门套总厚度 (mm)；未传时取 frameDepthMm + 12 贴合建筑墙体 */
  casingDepthMm?: number;
  /** 独立资产关闭态是否以 Z=0 居中对齐门扇中心 */
  centerClosedLeafOnZ?: boolean;
  /** Z 轴中心偏移 (mm)，建筑内传入 profile.zCenterMm，独立资产传入 0 */
  zCenterMm?: number;
  /** 铰链侧，默认 'start' */
  hingeAt?: 'start' | 'end';
  /** 开门朝向，默认 'right' */
  swingSide?: 'left' | 'right';
  /** 初始开启角度 (deg)，默认 0 */
  openAngleDeg?: number;
  /** 目标开锁摆开角度 (deg)，默认 72 */
  targetOpenAngleDeg?: number;
  /** 枢轴节点名称（如 opening_pivot_D_ENTRY） */
  pivotName?: string;
  /** 交互选区元信息 */
  selectMeta?: Record<string, unknown>;
  /** 附加在 pivot.userData 的状态字段 */
  pivotUserData?: Record<string, unknown>;
  /** 是否开启边缘描边 */
  showEdges?: boolean;
  /** 是否处于剖切降墙模式 */
  isCutMode?: boolean;
  /** 剖切可视高度 (mm) */
  wallVisibleHeightMm?: number;
  materials: WhiteModelMaterials;
}

/**
 * 构建「装甲入户门 + 极窄建筑门套 + 旗舰智能门锁」一体化 3D 组合体。
 * 供 architectural `entry_door` 与资产库 `smart_lock_hardware` 共用，保证造型同源、全开度扫掠零干涉、门锁节点挂有 `userData.lockAnchorLocal`。
 */
export function buildEntryDoorWithSmartLockAssembly(
  opts: EntryDoorLockAssemblyOptions
): THREE.Group {
  const {
    widthMm: w,
    heightMm: h,
    frameDepthMm,
    casingDepthMm,
    centerClosedLeafOnZ = false,
    zCenterMm = 0,
    hingeAt = 'start',
    swingSide = 'right',
    openAngleDeg = 0,
    targetOpenAngleDeg = 72,
    pivotName,
    selectMeta = {},
    pivotUserData = {},
    showEdges = false,
    isCutMode = false,
    wallVisibleHeightMm = h,
    materials,
  } = opts;

  const group = new THREE.Group();
  group.name = 'entry_door_smart_lock_assembly';

  const visH = isCutMode ? Math.min(h, wallVisibleHeightMm) : h;
  if (visH < 20) return group;

  const jambW = 34;
  const headerH = 34;
  const revealW = 6;
  const revealH = 5;
  const thresholdH = 10;
  const casingD = casingDepthMm ?? frameDepthMm + 12;
  const innerClearW = Math.max(420, w - (jambW + revealW) * 2);

  // 1. 深钛装甲建筑门套（立框 + 内收影缝压条 + 门头横框 + 门槛压条，分段清晰互不重叠）
  for (const side of [-1, 1] as const) {
    group.add(
      makeBoxPart({
        w: jambW,
        h: visH,
        d: casingD,
        x: side * (w / 2 - jambW / 2),
        y: visH / 2,
        z: zCenterMm,
        role: 'windowFrame',
        materials,
        edges: showEdges,
        subtleEdges: true,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
    group.add(
      makeBoxPart({
        w: revealW,
        h: Math.max(20, visH - headerH),
        d: casingD - 10,
        x: side * (w / 2 - jambW - revealW / 2),
        y: Math.max(20, visH - headerH) / 2,
        z: zCenterMm,
        role: 'applianceGunmetal',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
  }

  if (!isCutMode || h <= wallVisibleHeightMm) {
    group.add(
      makeBoxPart({
        w: Math.max(200, w - jambW * 2),
        h: headerH,
        d: casingD,
        x: 0,
        y: visH - headerH / 2,
        z: zCenterMm,
        role: 'windowFrame',
        materials,
        edges: showEdges,
        subtleEdges: true,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
    group.add(
      makeBoxPart({
        w: innerClearW,
        h: revealH,
        d: casingD - 10,
        x: 0,
        y: visH - headerH - revealH / 2,
        z: zCenterMm,
        role: 'applianceGunmetal',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
  }

  if (!isCutMode) {
    group.add(
      makeBoxPart({
        w: innerClearW,
        h: thresholdH,
        d: casingD - 6,
        x: 0,
        y: thresholdH / 2,
        z: zCenterMm,
        role: 'windowFrame',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      })
    );

    // 2. 实心装甲入户门扇（doorEntry 深胡桃/曜石材质，四周 5mm 门缝净空，铰链置于外角零扫掠撞击）
    const leafWidth = Math.max(400, innerClearW - 10);
    const leafBottomY = thresholdH + 5;
    const leafHeight = Math.max(400, h - headerH - revealH - leafBottomY - 5);
    const leafDepth = centerClosedLeafOnZ ? 40 : 44;
    const leafCenterY = leafBottomY + leafHeight / 2;

    const hingeX = hingeAt === 'start' ? -leafWidth / 2 : leafWidth / 2;
    const dirFromHinge = hingeAt === 'start' ? 1 : -1;
    const swingSign = swingSide === 'right' ? 1 : -1;
    const hingeZ = centerClosedLeafOnZ
      ? zCenterMm + swingSign * (leafDepth / 2)
      : zCenterMm + swingSign * (casingD / 2 - 4);
    const leafCenterZ = -swingSign * (leafDepth / 2);

    const pivot = new THREE.Group();
    if (pivotName) pivot.name = pivotName;
    pivot.position.set(mm(hingeX), 0, mm(hingeZ));
    pivot.rotation.y = -dirFromHinge * swingSign * THREE.MathUtils.degToRad(openAngleDeg);
    pivot.userData = {
      closedRad: 0,
      openRad: -dirFromHinge * swingSign * THREE.MathUtils.degToRad(targetOpenAngleDeg),
      ...pivotUserData,
    };

    const doorLeaf = makeBoxPart({
      w: leafWidth,
      h: leafHeight,
      d: leafDepth,
      x: (dirFromHinge * leafWidth) / 2,
      y: leafCenterY,
      z: leafCenterZ,
      role: 'doorEntry',
      materials,
      edges: showEdges,
      subtleEdges: true,
      castShadow: true,
      receiveShadow: true,
      radiusMm: 2,
    });
    doorLeaf.renderOrder = 3;
    doorLeaf.userData = { ...selectMeta };
    pivot.add(doorLeaf);

    // 装甲门双侧竖向极细拉丝香槟金嵌线与防撬锁边压条（围绕 leafCenterZ 对称并合批）
    const trimGroup = new THREE.Group();
    trimGroup.name = 'entry_leaf_trim';
    for (const offset of [leafWidth - 132, 84]) {
      trimGroup.add(
        makeBoxPart({
          w: 4,
          h: leafHeight - 140,
          d: leafDepth + 3,
          x: dirFromHinge * offset,
          y: leafCenterY,
          z: leafCenterZ,
          role: 'lightingMetal',
          materials,
          edges: false,
          castShadow: false,
          receiveShadow: true,
          radiusMm: 0,
        })
      );
    }
    trimGroup.add(
      makeBoxPart({
        w: 6,
        h: leafHeight,
        d: leafDepth + 2,
        x: dirFromHinge * (leafWidth - 3),
        y: leafCenterY,
        z: leafCenterZ,
        role: 'lightingMetal',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      })
    );
    mergeGroupMeshesByMaterial(trimGroup);
    for (const child of trimGroup.children) {
      child.renderOrder = 3;
      child.userData = { ...selectMeta };
    }
    pivot.add(trimGroup);

    // 3. 旗舰 3D 智能生物识别门锁（收窄纤薄双面执手总探出各 25mm：40mm 门扇 + 50mm = 严丝合缝 90mm）
    const latchX = dirFromHinge * (leafWidth - 78);
    const handleY = Math.min(1040, Math.max(420, leafHeight * 0.52));
    const hardwareOutMm = 25;
    const anchorOffsetLocalZ = leafCenterZ + swingSign * (leafDepth / 2 + hardwareOutMm);

    const smartLockGroup = new THREE.Group();
    smartLockGroup.name = 'smart_lock_body';
    smartLockGroup.position.set(mm(latchX), mm(handleY), 0);
    smartLockGroup.userData = {
      ...selectMeta,
      smartLockNode: true,
      lockAnchorLocal: new THREE.Vector3(0, 0, mm(anchorOffsetLocalZ)),
    };

    for (const sideSign of [-1, 1] as const) {
      const panel = makeBoxPart({
        w: 62,
        h: 336,
        d: 11,
        x: 0,
        y: 0,
        z: leafCenterZ + sideSign * (leafDepth / 2 + 5.5),
        role: 'applianceGunmetal',
        materials,
        edges: showEdges,
        subtleEdges: true,
        castShadow: false,
        radiusMm: 0,
      });
      panel.renderOrder = 4;
      smartLockGroup.add(panel);

      // 猫眼上窗与 3D 结构光镜组
      const peepholeBezel = makeCylinderPart({
        radiusTop: 11,
        radiusBottom: 12,
        height: 4,
        radialSegments: 8,
        rotX: Math.PI / 2,
        x: 0,
        y: 122,
        z: leafCenterZ + sideSign * (leafDepth / 2 + 12),
        role: 'applianceGunmetal',
        materials,
        edges: false,
        castShadow: false,
      });
      peepholeBezel.renderOrder = 4;
      smartLockGroup.add(peepholeBezel);

      const peepholeLens = makeCylinderPart({
        radiusTop: 6,
        radiusBottom: 6,
        height: 2,
        radialSegments: 8,
        rotX: Math.PI / 2,
        x: 0,
        y: 122,
        z: leafCenterZ + sideSign * (leafDepth / 2 + 14.5),
        role: 'sanitaryMetal',
        materials,
        edges: false,
        castShadow: false,
      });
      peepholeLens.renderOrder = 4;
      smartLockGroup.add(peepholeLens);

      // 微细身份识别指示条
      const statusBar = makeBoxPart({
        w: 26,
        h: 4,
        d: 2,
        x: 0,
        y: 84,
        z: leafCenterZ + sideSign * (leafDepth / 2 + 12),
        role: 'sanitaryMetal',
        materials,
        edges: false,
        castShadow: false,
        radiusMm: 0,
      });
      statusBar.renderOrder = 4;
      smartLockGroup.add(statusBar);

      // 纤薄全自动推拉把手与上下支撑桥（外表面距门扇恰好 25mm）
      const pullBar = makeBoxPart({
        w: 22,
        h: 174,
        d: 10,
        x: 0,
        y: -34,
        z: leafCenterZ + sideSign * (leafDepth / 2 + 20),
        role: 'sanitaryMetal',
        materials,
        edges: false,
        castShadow: false,
        radiusMm: 0,
      });
      pullBar.renderOrder = 4;
      smartLockGroup.add(pullBar);

      for (const bridgeY of [40, -108]) {
        const bridge = makeBoxPart({
          w: 18,
          h: 12,
          d: 5,
          x: 0,
          y: bridgeY,
          z: leafCenterZ + sideSign * (leafDepth / 2 + 13.5),
          role: 'applianceGunmetal',
          materials,
          edges: false,
          castShadow: false,
          radiusMm: 2,
        });
        bridge.renderOrder = 4;
        smartLockGroup.add(bridge);
      }
    }

    if (!showEdges) {
      mergeGroupMeshesByMaterial(smartLockGroup);
    }
    smartLockGroup.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.userData = { ...selectMeta };
      }
    });

    pivot.add(smartLockGroup);
    group.add(pivot);

    // 同步在组合体根节点保存关闭态锚点（root.localToWorld 与 smartLockGroup.localToWorld 一致）
    group.userData.lockAnchorLocal = new THREE.Vector3(
      mm(hingeX + latchX),
      mm(handleY),
      mm(hingeZ + anchorOffsetLocalZ)
    );
  }

  return group;
}

export interface GarageDoorOrientation {
  /** 墙体局部 Z 轴符号（+1 = normalRight，-1 = normalLeft），恒指向车库室内侧 */
  inwardSign: 1 | -1;
  /** 世界 2D 单位法向 [nx, nz]，恒由车库门洞指向车库室内（门板收折方向 & 车辆入库方向基准） */
  inwardNormal2D: [number, number];
  /** 门洞中心世界 2D 坐标（mm） */
  openingCenterMm: [number, number];
}

/**
 * 严格按门洞宿主墙体法向与车库室内质心推导车库门室内收折方向（零硬编码符号）。
 * 无论外墙绕向顺/逆时针或 opening.swingSide 是否缺省，均保证门板向车库室内吊顶收折、绝不向室外翻转。
 */
export function resolveGarageDoorOrientation(
  opening: OpeningSpec,
  wallGeo: WallGeometryInfo,
  rooms: RoomSpec[],
  boundsMm: { centerX: number; centerY: number }
): GarageDoorOrientation {
  const openingCenterMm: [number, number] = [
    wallGeo.wall.start[0] + wallGeo.tx * opening.offsetAlongWall,
    wallGeo.wall.start[1] + wallGeo.ty * opening.offsetAlongWall,
  ];

  const garageRooms = rooms.filter((r) => r.type === 'garage' && r.polygon.length >= 3);
  const candidateRooms =
    garageRooms.length > 0 ? garageRooms : rooms.filter((r) => r.polygon.length >= 3);

  let refPoint: [number, number] = [boundsMm.centerX, boundsMm.centerY];
  if (candidateRooms.length > 0) {
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (const room of candidateRooms) {
      const c = getPolygonCentroid(room.polygon);
      const dx = c[0] - openingCenterMm[0];
      const dy = c[1] - openingCenterMm[1];
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        refPoint = c;
      }
    }
  }

  const vx = refPoint[0] - openingCenterMm[0];
  const vy = refPoint[1] - openingCenterMm[1];
  const dotRight = vx * wallGeo.normalRight[0] + vy * wallGeo.normalRight[1];
  const inwardSign: 1 | -1 =
    Math.abs(dotRight) > 1e-4
      ? dotRight >= 0
        ? 1
        : -1
      : opening.swingSide === 'left'
        ? -1
        : 1;

  const inwardNormal2D: [number, number] =
    inwardSign === 1
      ? [wallGeo.normalRight[0], wallGeo.normalRight[1]]
      : [wallGeo.normalLeft[0], wallGeo.normalLeft[1]];

  return {
    inwardSign,
    inwardNormal2D,
    openingCenterMm,
  };
}

export interface GarageDoorKinematics {
  inwardSign: 1 | -1;
  inwardNormal2D: [number, number];
  openingCenterMm: [number, number];
  trackBaseZM: number;
  doorClearHeightM: number;
  curveRadiusM: number;
  sectionHeightM: number;
  panelVisualHeightM: number;
  panelHalfDepthM: number;
  inwardPanelPlaneOffsetM: number;
  outwardWallFaceOffsetM: number;
  /** 门洞净空体积宽度（米，含门洞净宽） */
  doorwayClearWidthM: number;
  /** 门洞净空体积高度（米，含门洞净高） */
  doorwayClearHeightM: number;
  /** 门洞净空体积沿室内法向最大包络（米，覆盖结构墙半厚 ∪ 视觉门框 ∪ 门板平面） */
  doorwayVolumeInwardM: number;
  /** 门洞净空体积沿室外法向最大包络（米，覆盖完整 560mm/240mm 结构墙半厚 ∪ 视觉门框） */
  doorwayVolumeOutwardM: number;
  sectionCount: number;
  travelM: number;
}

/**
 * 计算车库门洞完整 3D 净空占用体积（世界坐标系 Box3）：
 * 严格覆盖「完整结构墙厚（如 560mm/240mm）∪ 门框 ∪ 门板平面 × 门洞净宽 × 门洞净高」，
 * 供车身 3D 包围盒做严格体积相交占用判定（零中线单平面漏洞）。
 */
export function computeGarageDoorClearanceVolumeBox3(
  pivot: THREE.Object3D,
  marginM = 0.02
): THREE.Box3 {
  pivot.updateMatrixWorld(true);
  const kin = pivot.userData.garageKinematics as GarageDoorKinematics | undefined;
  const box = new THREE.Box3();
  if (!kin) return box;

  const halfW = kin.doorwayClearWidthM * 0.5 + marginM;
  const h = kin.doorwayClearHeightM;
  const zA = kin.inwardSign * kin.doorwayVolumeInwardM;
  const zB = -kin.inwardSign * kin.doorwayVolumeOutwardM;
  const zMin = Math.min(zA, zB) - marginM;
  const zMax = Math.max(zA, zB) + marginM;

  const corner = new THREE.Vector3();
  for (const x of [-halfW, halfW]) {
    for (const y of [0, h]) {
      for (const z of [zMin, zMax]) {
        corner.set(x, y, z).applyMatrix4(pivot.matrixWorld);
        box.expandByPoint(corner);
      }
    }
  }
  return box;
}

/** 计算分段式车库门在开度 f (0..1) 时最底段门板下缘的最低物理高度（米） */
export function computeGarageDoorBottomEdgeYM(
  kin: GarageDoorKinematics,
  rawFraction: number
): number {
  const f = Math.max(0, Math.min(1, Number.isFinite(rawFraction) ? rawFraction : 0));
  const vEnd = Math.max(0.2, kin.doorClearHeightM - kin.curveRadiusM);
  const arcLen = (Math.PI * 0.5) * kin.curveRadiusM;
  const bottomPadM = 0.014;
  const halfH = kin.panelVisualHeightM * 0.5;
  const halfD = kin.panelHalfDepthM;
  const u = bottomPadM + 0.5 * kin.sectionHeightM + f * kin.travelM;

  if (u <= vEnd) {
    return u - halfH;
  }
  if (u <= vEnd + arcLen) {
    const alpha = (u - vEnd) / kin.curveRadiusM;
    const yCenter = vEnd + Math.sin(alpha) * kin.curveRadiusM;
    return yCenter - halfH * Math.cos(alpha) - halfD * Math.sin(alpha);
  }
  return vEnd + kin.curveRadiusM - halfD;
}

/**
 * 按车库门真实运动学几何反解车辆安全通过所需的最小门开度阈值（0..1）。
 * 保证门板最底缘高度 >= vehicleTopYM + safetyMarginM（默认 80mm 余量），绝不拍脑袋硬编码阈值。
 */
export function computeGarageDoorClearanceFraction(
  kin: GarageDoorKinematics,
  vehicleTopYM: number,
  safetyMarginM = 0.08
): number {
  const requiredBottomY = vehicleTopYM + Math.max(0.01, safetyMarginM);
  if (computeGarageDoorBottomEdgeYM(kin, 0) >= requiredBottomY) return 0;
  if (computeGarageDoorBottomEdgeYM(kin, 1) <= requiredBottomY) return 1;

  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 24; iter++) {
    const mid = (lo + hi) * 0.5;
    if (computeGarageDoorBottomEdgeYM(kin, mid) >= requiredBottomY) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return hi;
}

/**
 * 分段式电动卷帘车库门真实顶轨运动学（严格垂直抬升 + 顶弯 90° 过渡 + 吊顶水平后滑收折，绝不绕 Y 轴平开）。
 */
export function applyGarageDoorOpenFraction(
  pivot: THREE.Object3D,
  rawFraction: number
): void {
  const f = Math.max(0, Math.min(1, Number.isFinite(rawFraction) ? rawFraction : 0));
  const kin = pivot.userData.garageKinematics as GarageDoorKinematics | undefined;
  const sections = pivot.userData.garageSections as THREE.Group[] | undefined;
  pivot.rotation.y = 0;
  pivot.userData.openFraction = f;
  if (!kin || !sections || sections.length === 0) return;

  const { inwardSign, trackBaseZM, doorClearHeightM, curveRadiusM, sectionHeightM, travelM } = kin;
  const vEnd = Math.max(0.2, doorClearHeightM - curveRadiusM);
  const arcLen = (Math.PI * 0.5) * curveRadiusM;
  const bottomPadM = 0.014;

  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const u0 = bottomPadM + (i + 0.5) * sectionHeightM;
    const u = u0 + f * travelM;

    if (u <= vEnd) {
      sec.position.set(0, u, trackBaseZM);
      sec.rotation.set(0, 0, 0);
    } else if (u <= vEnd + arcLen) {
      const alpha = (u - vEnd) / curveRadiusM;
      const y = vEnd + Math.sin(alpha) * curveRadiusM;
      const z = trackBaseZM + inwardSign * (1 - Math.cos(alpha)) * curveRadiusM;
      sec.position.set(0, y, z);
      sec.rotation.set(inwardSign * alpha, 0, 0);
    } else {
      const horiz = u - (vEnd + arcLen);
      const y = vEnd + curveRadiusM;
      const z = trackBaseZM + inwardSign * (curveRadiusM + horiz);
      sec.position.set(0, y, z);
      sec.rotation.set(inwardSign * (Math.PI * 0.5), 0, 0);
    }
  }
}

/**
 * 构建 5400–5890mm 双车位电动分段式卷帘车库门（门框 + 双侧导轨 + 顶置驱动电机 + 5 段实心门板）。
 * 100% 不透明实心门板（doorEntry），与建筑墙体完全分离且全行程零穿模。
 */
function buildGarageDoorFixture(opts: {
  opening: OpeningSpec;
  dim: { width: number; height: number; sillHeight: number };
  wallThickness: number;
  structuralWallThickness: number;
  zCenterMm: number;
  wallVisibleHeight: number;
  isCutMode: boolean;
  materials: WhiteModelMaterials;
  orientation: GarageDoorOrientation;
}): THREE.Group {
  const {
    opening,
    dim,
    wallThickness,
    structuralWallThickness,
    zCenterMm,
    wallVisibleHeight,
    isCutMode,
    materials,
    orientation,
  } = opts;
  const g = new THREE.Group();
  g.name = `opening_${opening.id}`;
  g.userData = {
    selectableType: 'opening',
    openingId: opening.id,
    inwardNormal2D: orientation.inwardNormal2D,
  };

  const w = dim.width;
  const h = dim.height;
  const visH = isCutMode ? Math.min(h, wallVisibleHeight) : h;
  if (visH < 20) return g;

  const jambW = 46;
  const headerH = 52;
  const casingD = wallThickness + 16;
  const inwardSign: 1 | -1 = orientation.inwardSign;
  const selectMeta = {
    selectableType: 'smart_device',
    deviceKind: 'garage_door',
    entityId: `garage_door_${opening.id}`,
  };

  // 1. 重型深钛铝门框（左右立柱 + 门头横梁）
  for (const side of [-1, 1] as const) {
    const jamb = makeBoxPart({
      w: jambW,
      h: visH,
      d: casingD,
      x: side * (w / 2 - jambW / 2),
      y: visH / 2,
      z: zCenterMm,
      role: 'windowFrame',
      materials,
      edges: false,
      castShadow: true,
      receiveShadow: true,
      radiusMm: 0,
    });
    jamb.name = `garage_jamb_${opening.id}_${side > 0 ? 'r' : 'l'}`;
    jamb.userData = { ...selectMeta, keepUnmerged: true };
    g.add(jamb);
  }
  if (!isCutMode || h <= wallVisibleHeight) {
    const header = makeBoxPart({
      w: Math.max(400, w - jambW * 2),
      h: headerH,
      d: casingD,
      x: 0,
      y: visH - headerH / 2,
      z: zCenterMm,
      role: 'windowFrame',
      materials,
      edges: false,
      castShadow: true,
      receiveShadow: true,
      radiusMm: 0,
    });
    header.name = `garage_header_${opening.id}`;
    header.userData = { ...selectMeta, keepUnmerged: true };
    g.add(header);
  }

  // 2. 室内侧双竖导轨 + 顶棚水平滑轨 + 顶置静音电机驱动箱（严格保证 0–100% 全行程零穿模，最小净空 ≥ 15 mm）
  const panelD = 38;
  const panelMaxHalfDMm = (panelD + 5) / 2; // 含顶段磨砂视窗外凸半厚 21.5 mm
  const railX = Math.max(200, w / 2 - jambW - 14);
  const doorClearHMm = Math.max(1200, h - headerH - 22);
  const curveRadiusMm = 320;
  const sectionCount = 6;
  const sectionGapMm = 6;
  const sectionPitchMm = (doorClearHMm - 14) / sectionCount;
  const panelVisualH = Math.max(120, sectionPitchMm - sectionGapMm);
  const travelMm = doorClearHMm + 180; // 保留 100% 完整开门行程不缩水
  // 门板经过 90° 顶弯时的刚体旋转扫掠解析包络（同时约束门头外摆净空与顶部驱动轨竖向净空）
  const sweptHypotMm = Math.hypot(curveRadiusMm + panelMaxHalfDMm, panelVisualH / 2);
  const outwardSwingMm = Math.max(panelMaxHalfDMm, sweptHypotMm - curveRadiusMm);
  const trackBaseZMm = zCenterMm + inwardSign * (casingD / 2 + Math.ceil(outwardSwingMm) + 18); // 门头/门框净空 ≥ 18 mm
  const sweptPeakYMm = doorClearHMm - curveRadiusMm + sweptHypotMm;
  // 100% 全开时顶段门板末端沿室内 Z 向最远包络
  const arcLenMm = (Math.PI * 0.5) * curveRadiusMm;
  const maxUAtFullOpenMm = 14 + (sectionCount - 0.5) * sectionPitchMm + travelMm;
  const maxStowedEndZOffsetMm =
    curveRadiusMm +
    Math.max(0, maxUAtFullOpenMm - (doorClearHMm - curveRadiusMm + arcLenMm)) +
    panelVisualH / 2;

  const overheadTrackYMm = doorClearHMm + 42;
  const overheadTrackLenMm = Math.max(2000, Math.ceil(maxStowedEndZOffsetMm - curveRadiusMm + 160));
  const driveRailH = 22;
  const driveRailCenterYMm = sweptPeakYMm + 38 + driveRailH / 2; // 距门板扫掠上确界竖向净空恒为 38 mm
  const motorH = 112;
  const motorD = 340;
  const motorCenterYMm = sweptPeakYMm + 32 + motorH / 2; // 距门板扫掠上确界竖向净空 ≥ 32 mm
  const motorCenterZOffsetMm = maxStowedEndZOffsetMm + motorD / 2 + 80; // Z 向越过 100% 顶段门板 ≥ 80 mm
  const driveRailLenMm = Math.max(overheadTrackLenMm + 160, motorCenterZOffsetMm);

  if (!isCutMode) {
    for (const side of [-1, 1] as const) {
      // 垂直侧导轨（X 向距门板外缘净空 22 mm）
      const sideRail = makeBoxPart({
        w: 24,
        h: doorClearHMm - curveRadiusMm * 0.4,
        d: 26,
        x: side * railX,
        y: (doorClearHMm - curveRadiusMm * 0.4) / 2 + 12,
        z: trackBaseZMm + inwardSign * 26,
        role: 'sanitaryMetal',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      });
      sideRail.name = `garage_side_rail_${opening.id}_${side > 0 ? 'r' : 'l'}`;
      sideRail.userData = { keepUnmerged: true };
      g.add(sideRail);

      // 顶棚水平收折轨道（X 向距门板外缘净空 22 mm）
      const overheadTrack = makeBoxPart({
        w: 24,
        h: 26,
        d: overheadTrackLenMm,
        x: side * railX,
        y: overheadTrackYMm,
        z: trackBaseZMm + inwardSign * (curveRadiusMm + overheadTrackLenMm / 2),
        role: 'sanitaryMetal',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      });
      overheadTrack.name = `garage_overhead_track_${opening.id}_${side > 0 ? 'r' : 'l'}`;
      overheadTrack.userData = { keepUnmerged: true };
      g.add(overheadTrack);
    }

    // 中央顶置皮带导轨 + 静音伺服驱动主机（全行程与门板扫掠体净空 ≥ 36–48 mm）
    const driveRail = makeBoxPart({
      w: 44,
      h: driveRailH,
      d: driveRailLenMm,
      x: 0,
      y: driveRailCenterYMm,
      z: trackBaseZMm + inwardSign * (driveRailLenMm / 2),
      role: 'windowFrame',
      materials,
      edges: false,
      castShadow: false,
      radiusMm: 0,
    });
    driveRail.name = `garage_drive_rail_${opening.id}`;
    driveRail.userData = { keepUnmerged: true };
    g.add(driveRail);

    const motorHousing = makeBoxPart({
      w: 240,
      h: motorH,
      d: motorD,
      x: 0,
      y: motorCenterYMm,
      z: trackBaseZMm + inwardSign * motorCenterZOffsetMm,
      role: 'applianceGunmetal',
      materials,
      edges: false,
      castShadow: true,
      receiveShadow: true,
      radiusMm: 14,
    });
    motorHousing.name = `garage_drive_motor_${opening.id}`;
    motorHousing.userData = { ...selectMeta, keepUnmerged: true };
    g.add(motorHousing);

    // 3. 5 段式实心分段门板组（openingKind: 'garage_door'，两侧距侧导轨净空 22 mm）
    const panelW = Math.max(800, w - jambW * 2 - 96);

    const pivot = new THREE.Group();
    pivot.name = `opening_pivot_${opening.id}`;
    const sections: THREE.Group[] = [];

    for (let i = 0; i < sectionCount; i++) {
      const sec = new THREE.Group();
      sec.name = `garage_section_${opening.id}_${i}`;
      const isTopSection = i === sectionCount - 1;

      const body = makeBoxPart({
        w: panelW,
        h: panelVisualH,
        d: panelD,
        x: 0,
        y: 0,
        z: 0,
        role: 'doorEntry',
        materials,
        edges: false,
        castShadow: true,
        receiveShadow: true,
        radiusMm: 2,
      });
      body.renderOrder = 3;
      body.userData = { ...selectMeta };
      sec.add(body);

      // 横向建筑质感极细凹槽饰条（上下缘）
      const trim = makeBoxPart({
        w: panelW - 16,
        h: 10,
        d: panelD + 4,
        x: 0,
        y: -panelVisualH / 2 + 6,
        z: 0,
        role: 'windowFrame',
        materials,
        edges: false,
        castShadow: false,
        receiveShadow: true,
        radiusMm: 0,
      });
      trim.renderOrder = 3;
      trim.userData = { ...selectMeta };
      sec.add(trim);

      // 顶段配备 4 扇横向极简磨砂透光视窗条（高级别墅车库门标志细节）
      if (isTopSection) {
        const winCount = w >= 4200 ? 4 : 2;
        const winW = Math.min(820, (panelW - 420) / winCount - 80);
        const winH = Math.min(130, panelVisualH * 0.42);
        const pitch = (panelW - 320) / winCount;
        for (let k = 0; k < winCount; k++) {
          const wx = -(panelW - 320) / 2 + (k + 0.5) * pitch;
          const pane = makeBoxPart({
            w: winW,
            h: winH,
            d: panelD + 5,
            x: wx,
            y: 4,
            z: 0,
            role: 'glass',
            materials,
            edges: false,
            castShadow: false,
            receiveShadow: false,
            radiusMm: 2,
          });
          pane.userData = { ...selectMeta };
          sec.add(pane);
        }
      }

      sections.push(sec);
      pivot.add(sec);
    }

    const structuralHalfMm = Math.max(wallThickness, structuralWallThickness) * 0.5;
    const doorwayVolumeInwardMm = Math.max(
      structuralHalfMm,
      zCenterMm * inwardSign + casingD / 2,
      trackBaseZMm * inwardSign + panelMaxHalfDMm
    );
    const doorwayVolumeOutwardMm = Math.max(
      structuralHalfMm,
      -zCenterMm * inwardSign + casingD / 2,
      -trackBaseZMm * inwardSign + panelMaxHalfDMm
    );

    const kinematics: GarageDoorKinematics = {
      inwardSign,
      inwardNormal2D: orientation.inwardNormal2D,
      openingCenterMm: orientation.openingCenterMm,
      trackBaseZM: mm(trackBaseZMm),
      doorClearHeightM: mm(doorClearHMm),
      curveRadiusM: mm(curveRadiusMm),
      sectionHeightM: mm(sectionPitchMm),
      panelVisualHeightM: mm(panelVisualH),
      panelHalfDepthM: mm(panelMaxHalfDMm),
      inwardPanelPlaneOffsetM: mm(trackBaseZMm * inwardSign + panelMaxHalfDMm),
      outwardWallFaceOffsetM: mm(-zCenterMm * inwardSign + casingD / 2),
      doorwayClearWidthM: mm(w),
      doorwayClearHeightM: mm(h),
      doorwayVolumeInwardM: mm(doorwayVolumeInwardMm),
      doorwayVolumeOutwardM: mm(doorwayVolumeOutwardMm),
      sectionCount,
      travelM: mm(travelMm),
    };

    pivot.userData = {
      openingPivot: true,
      openingId: opening.id,
      openingKind: 'garage_door',
      inwardNormal2D: orientation.inwardNormal2D,
      closedRad: 0,
      openRad: 0,
      openFraction: 0,
      garageKinematics: kinematics,
      garageSections: sections,
      ...selectMeta,
    };

    const initFraction =
      typeof opening.openAngleDeg === 'number' && opening.openAngleDeg > 0
        ? Math.min(1, opening.openAngleDeg / 100)
        : 0;
    applyGarageDoorOpenFraction(pivot, initFraction);
    g.add(pivot);
  }

  return g;
}

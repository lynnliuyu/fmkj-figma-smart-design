import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mm } from '../core/geometryUtils';
import { getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, RoomSpec, RoomType, StudioTheme } from '../core/types';

/** 室外露天空间绝不加吊顶，保留自然星空与天光 */
const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);

/** 与 wallBuilder.ts 中全高墙顶 2680mm 严格严丝合缝，零缝隙露黑、零穿窗帘导轨 */
export const FIRST_PERSON_CEILING_UNDERSIDE_MM = 2678;
export const FIRST_PERSON_CEILING_SLAB_THICKNESS_MM = 84;
/** 第一人称模式下将 2784mm 处无主灯磁吸轨道/筒灯下沉至紧贴 2678mm 吊顶底面（严丝合缝无浮空） */
export const FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M = -0.102;

export interface FirstPersonCeilingController {
  root: THREE.Group;
  setActive: (active: boolean) => void;
  updateTheme: (theme: StudioTheme) => void;
  isActive: () => boolean;
  dispose: () => void;
}

function isIndoorRoom(room: RoomSpec): boolean {
  return !OUTDOOR_ROOM_TYPES.has(room.type) && room.polygon.length >= 3;
}

function pointInPolygon2D(x: number, y: number, poly: ReadonlyArray<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersects = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function normalizeGeometryForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  // Ensure consistent attributes (position + normal only) so mergeGeometries never rejects mixed UV sets.
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  return nonIndexed;
}

/**
 * 第一人称专属动态极简建筑吊顶控制器（Issue #667）：
 * - 常规俯视/轴测/剖切模式下 `root.visible = false`（Draw Call 净增 0）；
 * - 进入第一人称漫游时动态显示洁净哑光石膏板吊顶（合并为单次 1 Draw Call），
 *   严丝合缝密封所有 2680mm 墙顶与半高电视墙上方区域，坐沙发与躺床仰望绝不露黑天；
 * - 室外露台/入户门廊/泳池不封顶，保持真实室外空间感。
 */
export function createFirstPersonCeilingController(
  compiled: CompiledFloorPlan,
): FirstPersonCeilingController {
  const root = new THREE.Group();
  root.name = 'first_person_ceiling_root';
  root.visible = false;

  const indoorRooms = compiled.spec.rooms.filter(isIndoorRoom);
  const bottomYM = mm(FIRST_PERSON_CEILING_UNDERSIDE_MM);
  const slabThicknessM = mm(FIRST_PERSON_CEILING_SLAB_THICKNESS_MM);
  const parts: THREE.BufferGeometry[] = [];

  // 1. 每个室内房间多边形对应一块严密哑光吊顶板
  for (const room of indoorRooms) {
    const shape = new THREE.Shape();
    room.polygon.forEach(([x, y], idx) => {
      if (idx === 0) shape.moveTo(mm(x), -mm(y));
      else shape.lineTo(mm(x), -mm(y));
    });
    shape.closePath();

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: slabThicknessM,
      bevelEnabled: false,
      curveSegments: 1,
    });
    extrude.rotateX(-Math.PI / 2);
    extrude.translate(0, bottomYM, 0);
    parts.push(normalizeGeometryForMerge(extrude));
    extrude.dispose();
  }

  // 2. 补齐室内墙体/半墙与外墙内侧顶缝（消除房间多边形与墙厚之间的 60–180mm 细缝）
  const isPointNearIndoorRoom = (xMm: number, yMm: number): boolean =>
    indoorRooms.some((r) => pointInPolygon2D(xMm, yMm, r.polygon));

  for (const wall of compiled.spec.walls) {
    const geo = getWallGeometry(wall, compiled.standards);
    if (geo.length < 30) continue;

    // 仅对至少一侧毗邻室内空间的墙段补齐顶板，避免给纯室外露台/门廊围墙加顶
    const midX = geo.mid[0];
    const midY = geo.mid[1];
    const probeDist = Math.max(180, geo.thickness * 0.75 + 100);
    const rightIndoor = isPointNearIndoorRoom(
      midX + geo.normalRight[0] * probeDist,
      midY + geo.normalRight[1] * probeDist,
    );
    const leftIndoor = isPointNearIndoorRoom(
      midX + geo.normalLeft[0] * probeDist,
      midY + geo.normalLeft[1] * probeDist,
    );
    if (!rightIndoor && !leftIndoor) continue;

    const stripWidthMm = geo.thickness + 140;
    const stripLenMm = geo.length + 140;
    const box = new THREE.BoxGeometry(mm(stripLenMm), slabThicknessM, mm(stripWidthMm));
    const mat4 = new THREE.Matrix4();
    const rotY = new THREE.Matrix4().makeRotationY(geo.rotationY);
    const trans = new THREE.Matrix4().makeTranslation(
      mm(midX),
      bottomYM + slabThicknessM * 0.5,
      mm(midY),
    );
    mat4.multiplyMatrices(trans, rotY);
    box.applyMatrix4(mat4);
    parts.push(normalizeGeometryForMerge(box));
    box.dispose();
  }

  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0xe9e4dc,
    roughness: 0.92,
    metalness: 0.02,
    envMapIntensity: 0.45,
  });

  let mergedGeo: THREE.BufferGeometry | null = null;
  if (parts.length > 0) {
    mergedGeo = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (mergedGeo) {
      const ceilingMesh = new THREE.Mesh(mergedGeo, ceilingMat);
      ceilingMesh.name = 'first_person_indoor_ceiling';
      ceilingMesh.castShadow = false;
      ceilingMesh.receiveShadow = true;
      ceilingMesh.renderOrder = 2;
      // 严禁遮挡鼠标拾取射线
      ceilingMesh.raycast = () => {};
      root.add(ceilingMesh);
    }
  }

  let active = false;

  const updateTheme = (theme: StudioTheme) => {
    // 夜间与日落压低反照率，使暖光灯带/筒灯打在吊顶上的柔和漫反射更自然高级
    if (theme === 'night') {
      ceilingMat.color.setHex(0xd6d1c8);
      ceilingMat.envMapIntensity = 0.28;
    } else if (theme === 'sunset') {
      ceilingMat.color.setHex(0xe5ddd2);
      ceilingMat.envMapIntensity = 0.36;
    } else {
      ceilingMat.color.setHex(0xf1ede6);
      ceilingMat.envMapIntensity = 0.48;
    }
  };

  return {
    root,
    setActive(next: boolean) {
      active = Boolean(next);
      root.visible = active;
    },
    updateTheme,
    isActive: () => active,
    dispose() {
      root.clear();
      mergedGeo?.dispose();
      mergedGeo = null;
      ceilingMat.dispose();
    },
  };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mm } from '../core/geometryUtils';
import { getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, RoomSpec, RoomType, StudioTheme } from '../core/types';
import { getWarmMicroCementWallTextures } from './luxuryPbrMaterials';
import type { SmartHomeState } from './smartHomeTypes';

/** 室外露天空间绝不加吊顶，保留自然星空与天光 */
const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);
/** 添加五星酒店圆角回字形悬浮跌级灯槽吊顶的核心居室类型 */
const TRAY_CEILING_ROOM_TYPES = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom']);

/** 与 wallBuilder.ts 中全高墙顶 2680mm 严格严丝合缝，零缝隙露黑、零穿窗帘导轨 */
export const FIRST_PERSON_CEILING_UNDERSIDE_MM = 2678;
export const FIRST_PERSON_CEILING_SLAB_THICKNESS_MM = 84;
/** 圆角回字形悬浮跌级吊顶下挂厚度（92mm） */
export const FIRST_PERSON_TRAY_DROP_MM = 92;
/** 第一人称模式下将 2784mm 处无主灯磁吸轨道/筒灯下沉至紧贴 2678mm 吊顶底面（严丝合缝无浮空） */
export const FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M = -0.102;

export interface FirstPersonCeilingController {
  root: THREE.Group;
  setActive: (active: boolean) => void;
  updateTheme: (theme: StudioTheme) => void;
  updateSmartState: (state: SmartHomeState) => void;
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
  for (const attrName of Object.keys(nonIndexed.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal') {
      nonIndexed.deleteAttribute(attrName);
    }
  }
  return nonIndexed;
}

function createRoundedRectPath(
  cx: number,
  cy: number,
  w: number,
  h: number,
  rRaw: number,
): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = Math.min(rRaw, hw * 0.42, hh * 0.42);
  const shape = new THREE.Shape();
  shape.moveTo(cx - hw + r, cy - hh);
  shape.lineTo(cx + hw - r, cy - hh);
  shape.quadraticCurveTo(cx + hw, cy - hh, cx + hw, cy - hh + r);
  shape.lineTo(cx + hw, cy + hh - r);
  shape.quadraticCurveTo(cx + hw, cy + hh, cx + hw - r, cy + hh);
  shape.lineTo(cx - hw + r, cy + hh);
  shape.quadraticCurveTo(cx - hw, cy + hh, cx - hw, cy + hh - r);
  shape.lineTo(cx - hw, cy - hh + r);
  shape.quadraticCurveTo(cx - hw, cy - hh, cx - hw + r, cy - hh);
  return shape;
}

function computeRoomInscribedBox(room: RoomSpec): {
  cxMm: number;
  cyMm: number;
  wMm: number;
  hMm: number;
} | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of room.polygon) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const margin = 440;
  const wMm = maxX - minX - margin * 2;
  const hMm = maxY - minY - margin * 2;
  if (wMm < 1500 || hMm < 1500) return null;

  // 若房间是 L 形多边形，按 5×5 采样收缩至房间内部最大的安全中心框，避免穿出外墙
  let x0 = minX + margin;
  let x1 = maxX - margin;
  let y0 = minY + margin;
  let y1 = maxY - margin;
  for (let iter = 0; iter < 5; iter++) {
    const corners: Array<[number, number]> = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [(x0 + x1) * 0.5, (y0 + y1) * 0.5],
    ];
    if (corners.every(([px, py]) => pointInPolygon2D(px, py, room.polygon))) {
      return { cxMm: (x0 + x1) * 0.5, cyMm: (y0 + y1) * 0.5, wMm: x1 - x0, hMm: y1 - y0 };
    }
    const shrinkX = (x1 - x0) * 0.1;
    const shrinkY = (y1 - y0) * 0.1;
    if (!pointInPolygon2D(x0, y0, room.polygon) || !pointInPolygon2D(x0, y1, room.polygon)) x0 += shrinkX;
    if (!pointInPolygon2D(x1, y0, room.polygon) || !pointInPolygon2D(x1, y1, room.polygon)) x1 -= shrinkX;
    if (!pointInPolygon2D(x0, y0, room.polygon) || !pointInPolygon2D(x1, y0, room.polygon)) y0 += shrinkY;
    if (!pointInPolygon2D(x0, y1, room.polygon) || !pointInPolygon2D(x1, y1, room.polygon)) y1 -= shrinkY;
    if (x1 - x0 < 1400 || y1 - y0 < 1400) return null;
  }
  return null;
}

/**
 * 第一人称专属五星酒店圆角悬浮跌级吊顶控制器（Issue #667 + #671）：
 * - 常规俯视/轴测/剖切模式下 `root.visible = false`（Draw Call 净增 0）；
 * - 进入第一人称漫游时动态显示洁净哑光微水泥吊顶 + 核心居室圆角回字形悬浮跌级灯槽 +
 *   2700K 柔和连续暗藏洗顶暖光带 + 嵌入式精致筒灯微光点（共合批仅 2 Draw Calls！），
 *   严丝合缝密封所有 2680mm 墙顶并排除室外 `terrace`/`porch`/`pool`。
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
  const trayDropM = mm(FIRST_PERSON_TRAY_DROP_MM);

  const plasterParts: THREE.BufferGeometry[] = [];
  const coveGlowParts: THREE.BufferGeometry[] = [];

  // 1. 每个室内房间多边形对应一块严密哑光微水泥吊顶板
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
    plasterParts.push(normalizeGeometryForMerge(extrude));
    extrude.dispose();

    // 1b. 核心居室增加五星酒店圆角回字形悬浮跌级吊顶 + 暗藏 2700K 连续灯槽（对标参考 1 frame-03/04/05/07）
    if (TRAY_CEILING_ROOM_TYPES.has(room.type)) {
      const box = computeRoomInscribedBox(room);
      if (box) {
        const cx = mm(box.cxMm);
        const cy = -mm(box.cyMm);
        const w = mm(box.wMm);
        const h = mm(box.hMm);
        const radius = clamp(Math.min(w, h) * 0.14, 0.18, 0.34);

        // 下挂跌级岛板（微退离上层顶板 24mm 形成悬浮灯槽阴影缝）
        const islandShape = createRoundedRectPath(cx, cy, w, h, radius);
        const islandGeo = new THREE.ExtrudeGeometry(islandShape, {
          depth: trayDropM - 0.024,
          bevelEnabled: false,
          curveSegments: 8,
        });
        islandGeo.rotateX(-Math.PI / 2);
        islandGeo.translate(0, bottomYM - trayDropM, 0);
        plasterParts.push(normalizeGeometryForMerge(islandGeo));
        islandGeo.dispose();

        // 连续 2700K 暗藏洗顶暖光槽环（环绕圆角跌级外沿 22mm 高度，柔和照亮上顶面）
        const outerRim = createRoundedRectPath(cx, cy, w + 0.036, h + 0.036, radius + 0.018);
        const innerHole = createRoundedRectPath(cx, cy, Math.max(0.4, w - 0.05), Math.max(0.4, h - 0.05), Math.max(0.08, radius - 0.025));
        outerRim.holes.push(innerHole);
        const coveGeo = new THREE.ExtrudeGeometry(outerRim, {
          depth: 0.018,
          bevelEnabled: false,
          curveSegments: 8,
        });
        coveGeo.rotateX(-Math.PI / 2);
        coveGeo.translate(0, bottomYM - 0.026, 0);
        coveGlowParts.push(normalizeGeometryForMerge(coveGeo));
        coveGeo.dispose();

        // 精致嵌入式顶面微筒灯发光点（4 颗柔和圆点，取代刺眼锥形硬光柱）
        const dotOffsets: Array<[number, number]> = [
          [-w * 0.32, -h * 0.3],
          [w * 0.32, -h * 0.3],
          [-w * 0.32, h * 0.3],
          [w * 0.32, h * 0.3],
        ];
        for (const [dx, dz] of dotOffsets) {
          const pin = new THREE.CylinderGeometry(0.024, 0.024, 0.008, 12);
          pin.translate(cx + dx, bottomYM - trayDropM - 0.002, mm(box.cyMm) + dz);
          coveGlowParts.push(normalizeGeometryForMerge(pin));
          pin.dispose();
        }
      }
    }
  }

  // 2. 补齐室内墙体/半墙与外墙内侧顶缝（消除房间多边形与墙厚之间的 60–180mm 细缝）
  const isPointNearIndoorRoom = (xMm: number, yMm: number): boolean =>
    indoorRooms.some((r) => pointInPolygon2D(xMm, yMm, r.polygon));

  for (const wall of compiled.spec.walls) {
    const geo = getWallGeometry(wall, compiled.standards);
    if (geo.length < 30) continue;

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
    plasterParts.push(normalizeGeometryForMerge(box));
    box.dispose();
  }

  const microTex = getWarmMicroCementWallTextures();
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0xe8dfd2,
    roughness: 0.9,
    metalness: 0.01,
    envMapIntensity: 0.34,
    ...(microTex ? { bumpMap: microTex.bumpMap, bumpScale: 0.004 } : {}),
  });

  const coveGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0d4,
    emissive: new THREE.Color(0xffc97a),
    emissiveIntensity: 1.45,
    roughness: 0.35,
    metalness: 0,
    toneMapped: false,
  });

  let mergedPlasterGeo: THREE.BufferGeometry | null = null;
  let mergedCoveGeo: THREE.BufferGeometry | null = null;
  let coveMesh: THREE.Mesh | null = null;

  if (plasterParts.length > 0) {
    mergedPlasterGeo = mergeGeometries(plasterParts, false);
    for (const p of plasterParts) p.dispose();
    if (mergedPlasterGeo) {
      const ceilingMesh = new THREE.Mesh(mergedPlasterGeo, ceilingMat);
      ceilingMesh.name = 'first_person_indoor_ceiling';
      ceilingMesh.castShadow = false;
      ceilingMesh.receiveShadow = true;
      ceilingMesh.renderOrder = 2;
      ceilingMesh.raycast = () => {};
      root.add(ceilingMesh);
    }
  }

  if (coveGlowParts.length > 0) {
    mergedCoveGeo = mergeGeometries(coveGlowParts, false);
    for (const p of coveGlowParts) p.dispose();
    if (mergedCoveGeo) {
      coveMesh = new THREE.Mesh(mergedCoveGeo, coveGlowMat);
      coveMesh.name = 'first_person_tray_cove_glow';
      coveMesh.castShadow = false;
      coveMesh.receiveShadow = false;
      coveMesh.renderOrder = 3;
      coveMesh.raycast = () => {};
      root.add(coveMesh);
    }
  }

  let active = false;

  const updateTheme = (theme: StudioTheme) => {
    if (theme === 'night') {
      ceilingMat.color.setHex(0xdcd3c6);
      ceilingMat.envMapIntensity = 0.28;
    } else if (theme === 'sunset') {
      ceilingMat.color.setHex(0xe8dfd2);
      ceilingMat.envMapIntensity = 0.36;
    } else {
      ceilingMat.color.setHex(0xf3eee6);
      ceilingMat.envMapIntensity = 0.46;
    }
  };

  const updateSmartState = (state: SmartHomeState) => {
    if (!coveMesh) return;
    const anyLit = state.lights.some((l) => l.on && l.brightness > 15);
    const coveStrip = state.lightStrips.find((s) => s.zone === 'ceiling_cove');
    const stripFrac = coveStrip && coveStrip.on ? clamp(coveStrip.brightness / 100, 0, 1) : 0;
    const targetGlow = Math.max(anyLit ? 0.82 : 0, stripFrac * 1.15);
    coveMesh.visible = targetGlow > 0.04;
    if (coveMesh.visible) {
      coveGlowMat.emissiveIntensity = 0.35 + targetGlow * 1.25;
      coveGlowMat.color.setHex(targetGlow < 0.4 ? 0xffd292 : 0xfff0d4);
    }
  };

  return {
    root,
    setActive(next) {
      active = next;
      root.visible = next;
    },
    updateTheme,
    updateSmartState,
    isActive: () => active,
    dispose() {
      mergedPlasterGeo?.dispose();
      mergedCoveGeo?.dispose();
      ceilingMat.dispose();
      coveGlowMat.dispose();
      root.clear();
    },
  };
}

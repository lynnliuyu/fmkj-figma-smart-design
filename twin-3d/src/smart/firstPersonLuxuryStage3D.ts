import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mm } from '../core/geometryUtils';
import { facingToRotationY, getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import type { CompiledFloorPlan, ResolvedItem, RoomSpec, RoomType, StudioTheme } from '../core/types';
import { getFirstPersonCeilingHeightAtM } from './firstPersonCeiling3D';
import {
  getBlueHourTwilightTexture,
  getContactShadowTexture,
  getMorandiArtworkTexture,
  getWalnutFlutedPanelTextures,
} from './luxuryPbrMaterials';
import type { SmartHomeState } from './smartHomeTypes';

const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);

const CONTACT_AO_ASSET_IDS = new Set([
  'sofa_curved',
  'sofa_l_shape',
  'sofa_3seat',
  'bed_master_king',
  'bed_double',
  'island_dining_combo',
  'dining_table',
  'coffee_table_round_set',
  'coffee_table',
  'tv_console',
  'wardrobe',
  'wardrobe_l_corner',
  'armchair',
  'nightstand',
  'entry_cabinet',
  'sideboard',
  'art_pedestal',
  'desk_study',
  'fridge_double',
]);

export interface FirstPersonLuxuryStageController {
  root: THREE.Group;
  alwaysGroup: THREE.Group;
  firstPersonOnlyGroup: THREE.Group;
  setFirstPersonActive: (active: boolean) => void;
  updateTheme: (theme: StudioTheme) => void;
  updateSmartState: (state: SmartHomeState) => void;
  dispose: () => void;
}

function normalizeGeo(raw: THREE.BufferGeometry, keepUv: boolean): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (keepUv && !g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const attr of Object.keys(g.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && !(keepUv && attr === 'uv')) {
      g.deleteAttribute(attr);
    }
  }
  return g;
}

function pushTransformed(
  target: THREE.BufferGeometry[],
  raw: THREE.BufferGeometry,
  pos: [number, number, number],
  rotY = 0,
  keepUv = false,
  rotX = 0,
): void {
  const m = new THREE.Matrix4();
  const t = new THREE.Matrix4().makeTranslation(pos[0], pos[1], pos[2]);
  const ry = new THREE.Matrix4().makeRotationY(rotY);
  const rx = new THREE.Matrix4().makeRotationX(rotX);
  m.multiplyMatrices(t, ry).multiply(rx);
  raw.applyMatrix4(m);
  target.push(normalizeGeo(raw, keepUv));
  raw.dispose();
}

function pointInPoly2D(x: number, y: number, poly: ReadonlyArray<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const hit = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function buildTailoredSquareCushionGeometry(
  widthM: number,
  heightM: number,
  depthM: number,
): THREE.BufferGeometry {
  // 高定蓬松圆角方形抱枕：基于圆角矩形倒角挤出 + 中心自然枕芯鼓包，
  // 清晰呈现四角圆润的挺括方枕轮廓，既非绿土豆球体，亦非生硬纸板直角
  const bevel = Math.min(0.036, widthM * 0.09, heightM * 0.09, depthM * 0.3);
  const innerW = Math.max(0.08, widthM - bevel * 2);
  const innerH = Math.max(0.08, heightM - bevel * 2);
  const coreDepth = Math.max(0.018, depthM - bevel * 2);
  const r = Math.min(0.042, innerW * 0.22, innerH * 0.22);
  const hw = innerW * 0.5;
  const hh = innerH * 0.5;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreDepth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
    curveSegments: 8,
  });
  geo.center();

  const pos = geo.getAttribute('position');
  const fullHw = widthM * 0.5;
  const fullHh = heightM * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = clamp(x / fullHw, -1, 1);
    const ny = clamp(y / fullHh, -1, 1);
    const puff = 1 + 0.34 * Math.cos(nx * Math.PI * 0.5) * Math.cos(ny * Math.PI * 0.5);
    pos.setXYZ(i, x, y, z * puff);
  }
  geo.computeVertexNormals();
  return geo;
}

function localToWorldXZ(
  item: ResolvedItem,
  localRightM: number,
  localForwardM: number,
): [number, number] {
  const cos = Math.cos(item.rotationRad);
  const sin = Math.sin(item.rotationRad);
  const cx = mm(item.worldCenterMm.x);
  const cz = mm(item.worldCenterMm.z);
  // Three.js rotation.y: local +X -> (cos, -sin), local +Z -> (sin, cos)
  return [cx + localRightM * cos + localForwardM * sin, cz - localRightM * sin + localForwardM * cos];
}

function createCombinedArtAtlas(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const a0 = getMorandiArtworkTexture(0);
  const a1 = getMorandiArtworkTexture(1);
  if (!a0 || !a1) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(a0.image as HTMLCanvasElement, 0, 0, 384, 512);
  ctx.drawImage(a1.image as HTMLCanvasElement, 384, 0, 384, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

interface ArtPlacement {
  pos: [number, number, number];
  rotY: number;
  widthM: number;
  heightM: number;
  atlasSlot: 0 | 1;
}

function resolveCuratedArtPlacements(compiled: CompiledFloorPlan): ArtPlacement[] {
  const planId = compiled.spec.meta.id;
  if (planId === 'reference_residence_110') {
    return [
      // 客厅弧形沙发北侧实墙 W_MASTER_S（面朝南面向客餐厅，完全贴墙零悬空、第 2 幕开门一眼可见）
      { pos: [8.22, 1.56, 3.69], rotY: 0, widthM: 0.96, heightM: 1.24, atlasSlot: 0 },
      // 玄关东侧实墙 W_MULTI_W（朝西面向玄关端景，入户后斜望清晰可见）
      { pos: [6.86, 1.54, 8.22], rotY: -Math.PI / 2, widthM: 0.78, heightM: 1.04, atlasSlot: 1 },
    ];
  }
  if (planId === 'villa_garage_180') {
    return [
      // 180㎡ 独栋餐厅东墙中段（面向餐桌与客厅，朝西）
      { pos: [14.94, 1.56, 12.6], rotY: -Math.PI / 2, widthM: 1.12, heightM: 1.44, atlasSlot: 0 },
      // 180㎡ 独栋门厅西墙 W_HALL_W_MID 实墙中段（z=9.25 距 D_GBATH 1.27m，完全无遮挡）
      { pos: [7.31, 1.54, 9.25], rotY: Math.PI / 2, widthM: 0.92, heightM: 1.18, atlasSlot: 1 },
    ];
  }
  return [];
}

/**
 * 五星酒店高定精装质感层（Issue #671）：
 * - alwaysGroup（<= 6 Draw Calls，俯视与第一人称共享）：
 *   1. 全屋落地接触阴影（Contact AO）合批贴花；
 *   2. 室内实木/哑黑细踢脚线合批；
 *   3. 主卧床头深胡桃木竖向格栅护墙板（walnut fluted paneling）；
 *   4. 莫兰迪高定抽象艺术挂画（双画单图集合批）；
 *   5. 细框画框 + 茶几/餐桌陶艺花瓶与精装艺术画册；
 *   6. 主卧大床墨绿绒面搭毯与撞色抱枕。
 * - firstPersonOnlyGroup（俯视隐藏 = 0 俯视 Draw Call；第一人称合批 3 Draw Calls）：
 *   1. 高定香槟金灯具主体（主卧双球玻璃吊灯、电视两侧壁灯、餐桌飞碟吊灯、画灯）；
 *   2. 高定奶白柔光灯罩（随场景与房间灯实时联动开关/明暗）；
 *   3. 窗外蓝调暮色渐变天际景深幕布（冷蓝外景 × 2700K 暖金室内对比）。
 */
export function createFirstPersonLuxuryStageController(
  compiled: CompiledFloorPlan,
): FirstPersonLuxuryStageController {
  const root = new THREE.Group();
  root.name = 'luxury_hotel_stage_root';

  const alwaysGroup = new THREE.Group();
  alwaysGroup.name = 'luxury_stage_always';
  const firstPersonOnlyGroup = new THREE.Group();
  firstPersonOnlyGroup.name = 'luxury_stage_first_person';
  firstPersonOnlyGroup.visible = false;
  root.add(alwaysGroup, firstPersonOnlyGroup);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];

  const indoorRooms: RoomSpec[] = compiled.spec.rooms.filter(
    (r) => !OUTDOOR_ROOM_TYPES.has(r.type) && r.polygon.length >= 3,
  );
  const isIndoorPt = (xMm: number, yMm: number) =>
    indoorRooms.some((r) => pointInPoly2D(xMm, yMm, r.polygon));

  const addMerged = (
    parent: THREE.Group,
    parts: THREE.BufferGeometry[],
    mat: THREE.Material,
    name: string,
    opts?: { renderOrder?: number; receiveShadow?: boolean },
  ): THREE.Mesh | null => {
    if (parts.length === 0) return null;
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return null;
    ownedGeos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = opts?.receiveShadow ?? true;
    if (opts?.renderOrder !== undefined) mesh.renderOrder = opts.renderOrder;
    mesh.raycast = () => {};
    parent.add(mesh);
    return mesh;
  };

  // =========================================================================
  // 1. 全屋落地接触阴影（Contact AO，1 Draw Call）
  // =========================================================================
  const contactParts: THREE.BufferGeometry[] = [];
  for (const it of compiled.resolvedItems) {
    if (!CONTACT_AO_ASSET_IDS.has(it.asset.id) || it.elevationMm > 200) continue;
    const pad = it.asset.id.startsWith('sofa') || it.asset.id.startsWith('bed') ? 1.18 : 1.15;
    const w = Math.max(0.32, mm(it.size.width) * pad);
    const d = Math.max(0.32, mm(it.size.depth) * pad);
    const plane = new THREE.PlaneGeometry(w, d);
    pushTransformed(
      contactParts,
      plane,
      [mm(it.worldCenterMm.x), mm(it.elevationMm) + 0.004, mm(it.worldCenterMm.z)],
      it.rotationRad,
      true,
      -Math.PI / 2,
    );
  }
  const contactTex = getContactShadowTexture();
  const contactMat = new THREE.MeshBasicMaterial({
    color: 0x0c0907,
    ...(contactTex ? { map: contactTex } : {}),
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  ownedMats.push(contactMat);
  addMerged(alwaysGroup, contactParts, contactMat, 'luxury_contact_ao_shadows', {
    renderOrder: 1,
    receiveShadow: false,
  });

  // =========================================================================
  // 2. 室内细踢脚线收口（1 Draw Call，严避门洞）
  // =========================================================================
  const baseboardParts: THREE.BufferGeometry[] = [];
  const openingsByWall = new Map<string, typeof compiled.spec.openings>();
  for (const o of compiled.spec.openings) {
    const arr = openingsByWall.get(o.wallId) ?? [];
    arr.push(o);
    openingsByWall.set(o.wallId, arr);
  }

  for (const wall of compiled.spec.walls) {
    if (wall.type === 'half') continue;
    const geo = getWallGeometry(wall, compiled.standards);
    if (geo.length < 320) continue;

    // 计算无落地门洞的自由墙段
    const cuts = (openingsByWall.get(wall.id) ?? [])
      .map((o) => {
        const dim = getOpeningDimensions(o, compiled.standards);
        if (dim.sillHeight > 80) return null;
        return [o.offsetAlongWall - dim.width * 0.5 - 35, o.offsetAlongWall + dim.width * 0.5 + 35] as [
          number,
          number,
        ];
      })
      .filter((c): c is [number, number] => c !== null)
      .sort((a, b) => a[0] - b[0]);

    const spans: Array<[number, number]> = [];
    let cur = 25;
    for (const [s0, s1] of cuts) {
      if (s0 > cur + 140) spans.push([cur, Math.min(geo.length - 25, s0)]);
      cur = Math.max(cur, s1);
    }
    if (geo.length - 25 > cur + 140) spans.push([cur, geo.length - 25]);

    const outOffsetMm = geo.thickness * 0.5 + 7;
    const probeMm = geo.thickness * 0.5 + 190;
    for (const [s0, s1] of spans) {
      const segLen = s1 - s0;
      const midS = (s0 + s1) * 0.5;
      const baseX = wall.start[0] + geo.tx * midS;
      const baseY = wall.start[1] + geo.ty * midS;
      for (const n of [geo.normalRight, geo.normalLeft]) {
        if (!isIndoorPt(baseX + n[0] * probeMm, baseY + n[1] * probeMm)) continue;
        const box = new THREE.BoxGeometry(mm(segLen), 0.074, 0.014);
        pushTransformed(
          baseboardParts,
          box,
          [mm(baseX + n[0] * outOffsetMm), 0.037, mm(baseY + n[1] * outOffsetMm)],
          geo.rotationY,
          false,
        );
      }
    }
  }
  const baseboardMat = new THREE.MeshStandardMaterial({
    color: 0x352b24,
    roughness: 0.62,
    metalness: 0.06,
  });
  ownedMats.push(baseboardMat);
  addMerged(alwaysGroup, baseboardParts, baseboardMat, 'luxury_baseboard_trim');

  // =========================================================================
  // 3. 深胡桃木竖向格栅护墙板（1 Draw Call：主卧床头背景墙 + 客餐厅重点装饰面）
  // =========================================================================
  const flutedParts: THREE.BufferGeometry[] = [];
  const brassFixtureParts: THREE.BufferGeometry[] = [];
  const globeFixtureParts: THREE.BufferGeometry[] = [];
  const propsDarkParts: THREE.BufferGeometry[] = [];
  const bedStyleParts: THREE.BufferGeometry[] = [];
  const artCanvasParts: THREE.BufferGeometry[] = [];

  const masterBed = compiled.resolvedItems.find((it) => it.asset.id === 'bed_master_king');
  if (masterBed) {
    const bedW = mm(masterBed.size.width);
    const bedD = mm(masterBed.size.depth);
    // 床头背景胡桃木竖向格栅（严丝合缝贴床头背后墙面，宽约 3.35m × 高 2.66m，对标参考 1 frame-05）
    const panelW = clamp(bedW + 1.4, 2.8, 3.6);
    const panelH = 2.66;
    const [fx, fz] = localToWorldXZ(masterBed, 0, -bedD * 0.5 + 0.012);
    const flutedBox = new THREE.BoxGeometry(panelW, panelH, 0.022);
    // 调整 UV 让每米约 18 根精细胡桃木竖条
    const uvAttr = flutedBox.getAttribute('uv');
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * (panelW * 1.15), uvAttr.getY(i) * 1.0);
    }
    pushTransformed(flutedParts, flutedBox, [fx, panelH * 0.5, fz], masterBed.rotationRad, true);

    // 主卧大床暖焦糖亚麻床尾搭毯（严丝合缝贴合真实 GLB 床垫顶面，去除穿出床侧栏板的刚性垂板）
    const throwW = Math.max(1.2, bedW - 0.16);
    const throwD = bedD * 0.24;
    const [tx, tz] = localToWorldXZ(masterBed, 0, bedD * 0.24);
    const throwTop = new THREE.BoxGeometry(throwW, 0.016, throwD);
    pushTransformed(bedStyleParts, throwTop, [tx, 0.625, tz], masterBed.rotationRad, false);
    for (const edgeZ of [-throwD * 0.5, throwD * 0.5]) {
      const [rx, rz] = localToWorldXZ(masterBed, 0, bedD * 0.24 + edgeZ);
      const roll = new THREE.CylinderGeometry(0.011, 0.011, throwW, 10);
      roll.rotateZ(Math.PI / 2);
      pushTransformed(bedStyleParts, roll, [rx, 0.623, rz], masterBed.rotationRad, false);
    }
    // 2 只高定蓬松圆角方形亚麻装饰抱枕（完整露出四角圆润方枕造型，轻靠于床头主枕前）
    for (const px of [-0.36, 0.36]) {
      const [cx, cz] = localToWorldXZ(masterBed, px, -bedD * 0.23);
      const pillow = buildTailoredSquareCushionGeometry(0.43, 0.38, 0.13);
      pushTransformed(
        bedStyleParts,
        pillow,
        [cx, 0.76, cz],
        masterBed.rotationRad + (px < 0 ? 0.14 : -0.14),
        false,
        -0.25,
      );
    }

    // 主卧床头左右双球玻璃吊灯（FP 专属，对标参考 1 frame-05 双球吊灯！吊杆垂直精准穿入真实吊顶零悬浮）
    const pendantOffsetX = bedW * 0.5 + 0.31;
    const pendantForwardZ = -bedD * 0.5 + 0.34;
    for (const side of [-1, 1] as const) {
      const [px, pz] = localToWorldXZ(masterBed, side * pendantOffsetX, pendantForwardZ);
      const ceilY = getFirstPersonCeilingHeightAtM(compiled, px, pz);
      // 紧贴吊顶底面的香槟金吸顶灯盘 + 垂直精准穿顶极细吊杆
      const canopy = new THREE.CylinderGeometry(0.048, 0.048, 0.018, 14);
      pushTransformed(brassFixtureParts, canopy, [px, ceilY - 0.008, pz], 0, false);
      const ringCenterY = 1.48;
      const rodBottomY = ringCenterY + 0.112;
      const rodTopY = ceilY + 0.004;
      const rodLen = Math.max(0.2, rodTopY - rodBottomY);
      const rod = new THREE.CylinderGeometry(0.0045, 0.0045, rodLen, 8);
      pushTransformed(brassFixtureParts, rod, [px, rodBottomY + rodLen * 0.5, pz], 0, false);
      // 精致椭圆金属灯环
      const ring = new THREE.TorusGeometry(0.115, 0.0055, 8, 22);
      pushTransformed(brassFixtureParts, ring, [px, ringCenterY, pz], masterBed.rotationRad, false);
      // 双颗发光奶白磨砂玻璃圆球（上下叠放）
      const gTop = new THREE.SphereGeometry(0.068, 14, 12);
      pushTransformed(globeFixtureParts, gTop, [px, 1.545, pz], 0, false);
      const gBot = new THREE.SphereGeometry(0.064, 14, 12);
      pushTransformed(globeFixtureParts, gBot, [px, 1.415, pz], 0, false);
    }
  }

  // 客厅/餐厅胡桃木竖向格栅侧翼饰面（微退 14mm 贴实墙，避免与墙面开关冲突）
  if (compiled.spec.meta.id === 'reference_residence_110') {
    const flank = new THREE.BoxGeometry(0.88, 2.64, 0.016);
    const uv = flank.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.1, uv.getY(i));
    pushTransformed(flutedParts, flank, [3.26, 1.32, 3.92], Math.PI / 2, true);
  } else if (compiled.spec.meta.id === 'villa_garage_180') {
    const flank = new THREE.BoxGeometry(1.15, 2.64, 0.016);
    const uv = flank.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.35, uv.getY(i));
    pushTransformed(flutedParts, flank, [14.95, 1.32, 11.15], -Math.PI / 2, true);
  }

  // 客厅主沙发配对高定方形亚麻抱枕（与主卧软装呼应、合并进 bedStyleParts 零额外 Draw Call）
  const livingSofa = compiled.resolvedItems.find(
    (it) => it.asset.id === 'sofa_curved' || it.asset.id === 'sofa_3seat' || it.asset.id === 'sofa_l_shape',
  );
  if (livingSofa) {
    const sofaW = mm(livingSofa.size.width);
    const sofaD = mm(livingSofa.size.depth);
    const seatY = mm(livingSofa.elevationMm) + 0.54;
    const backOffsetZ = -sofaD * 0.22;
    for (const side of [-1, 1] as const) {
      const [sx, sz] = localToWorldXZ(livingSofa, side * Math.min(0.72, sofaW * 0.28), backOffsetZ);
      const cushion = buildTailoredSquareCushionGeometry(0.42, 0.40, 0.13);
      pushTransformed(
        bedStyleParts,
        cushion,
        [sx, seatY, sz],
        livingSofa.rotationRad + side * -0.22,
        false,
        -0.18,
      );
    }
  }

  const flutedTex = getWalnutFlutedPanelTextures();
  const flutedMat = new THREE.MeshStandardMaterial({
    color: flutedTex ? 0xffffff : 0x6b4b34,
    ...(flutedTex
      ? {
          map: flutedTex.map,
          roughnessMap: flutedTex.roughnessMap,
          bumpMap: flutedTex.bumpMap,
          bumpScale: 0.011,
        }
      : {}),
    // 哑光木蜡油胡桃木质感，防止床头暖光/壁灯近距直照产生刺眼高光过曝
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.22,
  });
  ownedMats.push(flutedMat);
  addMerged(alwaysGroup, flutedParts, flutedMat, 'luxury_walnut_fluted_panels');

  // =========================================================================
  // 4. 莫兰迪高定抽象艺术挂画 + 极细暗木框 + 顶部暖金画灯
  // =========================================================================
  const artPlacements = resolveCuratedArtPlacements(compiled);
  for (const art of artPlacements) {
    // 画布面（映射到双画单图集的左半或右半，合批仅 1 Draw Call）
    const plane = new THREE.PlaneGeometry(art.widthM - 0.04, art.heightM - 0.04);
    const uv = plane.getAttribute('uv');
    const u0 = art.atlasSlot === 0 ? 0.0 : 0.5;
    const u1 = art.atlasSlot === 0 ? 0.5 : 1.0;
    for (let i = 0; i < uv.count; i++) {
      uv.setX(i, uv.getX(i) < 0.5 ? u0 : u1);
    }
    const cos = Math.cos(art.rotY);
    const sin = Math.sin(art.rotY);
    pushTransformed(
      artCanvasParts,
      plane,
      [art.pos[0] + sin * 0.022, art.pos[1], art.pos[2] + cos * 0.022],
      art.rotY,
      true,
    );

    // 极细哑黑胡桃外画框背板
    const frame = new THREE.BoxGeometry(art.widthM, art.heightM, 0.024);
    pushTransformed(propsDarkParts, frame, [art.pos[0] + sin * 0.008, art.pos[1], art.pos[2] + cos * 0.008], art.rotY, false);

    // 顶部极简香槟金画灯（FP 专属）
    const lampW = Math.min(0.42, art.widthM * 0.48);
    const lampBar = new THREE.CylinderGeometry(0.009, 0.009, lampW, 8);
    lampBar.rotateZ(Math.PI / 2);
    pushTransformed(
      brassFixtureParts,
      lampBar,
      [art.pos[0] + sin * 0.11, art.pos[1] + art.heightM * 0.5 + 0.08, art.pos[2] + cos * 0.11],
      art.rotY,
      false,
    );
    const lampGlow = new THREE.BoxGeometry(lampW * 0.9, 0.006, 0.012);
    pushTransformed(
      globeFixtureParts,
      lampGlow,
      [art.pos[0] + sin * 0.11, art.pos[1] + art.heightM * 0.5 + 0.072, art.pos[2] + cos * 0.11],
      art.rotY,
      false,
    );
  }

  const artAtlas = createCombinedArtAtlas();
  if (artAtlas) ownedTexs.push(artAtlas);
  const artMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    ...(artAtlas ? { map: artAtlas } : {}),
    roughness: 0.72,
    metalness: 0.02,
  });
  ownedMats.push(artMat);
  addMerged(alwaysGroup, artCanvasParts, artMat, 'luxury_morandi_artworks');

  // =========================================================================
  // 5. 茶几高定艺术画册 + 电视双侧暖金壁灯 + 餐桌飞碟吊灯（去除突兀重黑碗/笨重深色瓶）
  // =========================================================================
  const coffeeTable = compiled.resolvedItems.find((it) => it.asset.id.startsWith('coffee_table'));
  if (coffeeTable) {
    const topY = mm(coffeeTable.elevationMm + coffeeTable.size.height);
    const [bx, bz] = localToWorldXZ(coffeeTable, -0.14, 0.04);
    // 叠放极简精装艺术画册
    const book1 = new THREE.BoxGeometry(0.26, 0.024, 0.19);
    pushTransformed(propsDarkParts, book1, [bx, topY + 0.012, bz], coffeeTable.rotationRad + 0.14, false);
    const book2 = new THREE.BoxGeometry(0.22, 0.018, 0.16);
    pushTransformed(propsDarkParts, book2, [bx + 0.01, topY + 0.033, bz - 0.01], coffeeTable.rotationRad - 0.09, false);
  }

  const diningAnchor = compiled.resolvedItems.find(
    (it) => it.asset.id === 'island_dining_combo' || it.asset.id === 'dining_table',
  );
  if (diningAnchor) {
    const isIslandCombo = diningAnchor.asset.id === 'island_dining_combo';
    const tableLocalX = isIslandCombo ? 0.52 : 0;
    const [dx, dz] = localToWorldXZ(diningAnchor, tableLocalX, 0);

    // 餐桌上方高定香槟金飞碟暖光吊灯（FP 专属，吊杆垂直精准穿入内凹主顶并带香槟金吸顶灯盘）
    const pendantY = 2.1;
    const diningCeilY = getFirstPersonCeilingHeightAtM(compiled, dx, dz);
    const diningCanopy = new THREE.CylinderGeometry(0.052, 0.052, 0.018, 14);
    pushTransformed(brassFixtureParts, diningCanopy, [dx, diningCeilY - 0.008, dz], 0, false);
    const rodH = Math.max(0.24, diningCeilY + 0.004 - (pendantY + 0.072));
    const rod = new THREE.CylinderGeometry(0.0045, 0.0045, rodH, 8);
    pushTransformed(brassFixtureParts, rod, [dx, pendantY + 0.072 + rodH * 0.5, dz], 0, false);
    const saucer = new THREE.ConeGeometry(0.24, 0.058, 24, 1, true);
    pushTransformed(brassFixtureParts, saucer, [dx, pendantY + 0.042, dz], 0, false);
    const saucerCap = new THREE.CylinderGeometry(0.032, 0.044, 0.024, 14);
    pushTransformed(brassFixtureParts, saucerCap, [dx, pendantY + 0.072, dz], 0, false);
    const diffuser = new THREE.SphereGeometry(0.074, 14, 12);
    pushTransformed(globeFixtureParts, diffuser, [dx, pendantY - 0.004, dz], 0, false);
  }

  // 电视墙双侧高定暖金竖向壁灯（FP 专属，严格居中于电视两侧、低于半墙顶与灯带槽）
  const tvItem = compiled.resolvedItems.find((it) => it.asset.id === 'tv_wall');
  if (tvItem) {
    const tvW = mm(tvItem.size.width);
    const sconceOffsetX = tvW * 0.5 + 0.34;
    const sconceY = Math.min(1.24, mm(tvItem.elevationMm + tvItem.size.height * 0.48));
    for (const side of [-1, 1] as const) {
      const [sx, sz] = localToWorldXZ(tvItem, side * sconceOffsetX, 0.035);
      // 竖向拉丝香槟金纤细灯柱（高 0.30m）+ 圆形装饰底盘
      const stem = new THREE.CylinderGeometry(0.0055, 0.0055, 0.3, 8);
      pushTransformed(brassFixtureParts, stem, [sx, sconceY, sz], 0, false);
      const disc = new THREE.CylinderGeometry(0.034, 0.034, 0.012, 14);
      pushTransformed(brassFixtureParts, disc, [sx, sconceY, sz], tvItem.rotationRad, false, Math.PI / 2);
      // 上下双发光奶白光珠
      const topOrb = new THREE.SphereGeometry(0.031, 12, 10);
      pushTransformed(globeFixtureParts, topOrb, [sx, sconceY + 0.082, sz], 0, false);
      const botOrb = new THREE.SphereGeometry(0.031, 12, 10);
      pushTransformed(globeFixtureParts, botOrb, [sx, sconceY - 0.082, sz], 0, false);
    }
  }

  const propsDarkMat = new THREE.MeshStandardMaterial({
    color: 0x665e56,
    roughness: 0.78,
    metalness: 0.04,
  });
  const bedStyleMat = new THREE.MeshStandardMaterial({
    // 温润焦糖棕亚麻织物（替代旧暗绿塑料感，与胡桃木/暖灰沙发和谐呼应）
    color: 0x9e7556,
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.32,
  });
  ownedMats.push(propsDarkMat, bedStyleMat);
  addMerged(alwaysGroup, propsDarkParts, propsDarkMat, 'luxury_editorial_props');
  addMerged(alwaysGroup, bedStyleParts, bedStyleMat, 'luxury_bed_styling');

  // =========================================================================
  // 6. FP 专属高定灯具金属与柔光灯罩（2 Draw Calls，俯视隐藏 = 0 增耗）
  // =========================================================================
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd8bd8d,
    emissive: new THREE.Color(0x6e4f24),
    emissiveIntensity: 0.32,
    roughness: 0.28,
    metalness: 0.82,
    envMapIntensity: 0.95,
    side: THREE.DoubleSide,
  });
  const globeMat = new THREE.MeshStandardMaterial({
    color: 0xfff3dc,
    emissive: new THREE.Color(0xffca7a),
    emissiveIntensity: 1.65,
    roughness: 0.26,
    metalness: 0,
    toneMapped: false,
  });
  ownedMats.push(brassMat, globeMat);
  addMerged(firstPersonOnlyGroup, brassFixtureParts, brassMat, 'fp_luxury_brass_fixtures');
  const globesMesh = addMerged(firstPersonOnlyGroup, globeFixtureParts, globeMat, 'fp_luxury_fixture_globes', {
    receiveShadow: false,
  });

  // =========================================================================
  // 7. 窗外蓝调暮色渐变幕布（1 Draw Call，FP 夜间/日落显示，对标参考 2 蓝调冷外景）
  // =========================================================================
  const skyParts: THREE.BufferGeometry[] = [];
  const wallMap = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  const boundsCenter = [compiled.boundsMm.centerX, compiled.boundsMm.centerY] as const;

  for (const op of compiled.spec.openings) {
    if (op.type !== 'standard_window' && op.type !== 'bay_window' && op.type !== 'floor_window') continue;
    const wall = wallMap.get(op.wallId);
    if (!wall || wall.type !== 'exterior') continue;
    const wg = getWallGeometry(wall, compiled.standards);
    const dim = getOpeningDimensions(op, compiled.standards);
    const cxMm = wall.start[0] + wg.tx * op.offsetAlongWall;
    const cyMm = wall.start[1] + wg.ty * op.offsetAlongWall;

    // 选择指向室外的法向（背离户型包围盒中心）
    const toCenterX = boundsCenter[0] - cxMm;
    const toCenterY = boundsCenter[1] - cyMm;
    const dotR = toCenterX * wg.normalRight[0] + toCenterY * wg.normalRight[1];
    const outNormal = dotR >= 0 ? wg.normalLeft : wg.normalRight;
    const inNormal = dotR >= 0 ? wg.normalRight : wg.normalLeft;

    // 紧贴外窗玻璃外侧 28mm 置入蓝调暮色天际景深幕布：室内透过窗框完整呈现蓝调城市夜景，
    // 室外 Act1 俯冲视角完全收隐于窗洞轮廓内，杜绝庭院悬浮蓝色广告牌穿帮
    const planeW = mm(dim.width) + 0.06;
    const planeH = mm(dim.height) + 0.06;
    const centerY = mm(dim.sillHeight + dim.height * 0.5);
    const distOutMm = wg.thickness * 0.5 + 28;

    const skyPlane = new THREE.PlaneGeometry(planeW, planeH);
    pushTransformed(
      skyParts,
      skyPlane,
      [mm(cxMm + outNormal[0] * distOutMm), centerY, mm(cyMm + outNormal[1] * distOutMm)],
      facingToRotationY(inNormal[0], inNormal[1]),
      true,
    );
  }

  const skyTex = getBlueHourTwilightTexture();
  const twilightMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    ...(skyTex ? { map: skyTex } : { color: 0x26446e }),
    side: THREE.FrontSide,
    depthWrite: true,
    fog: false,
  });
  ownedMats.push(twilightMat);
  const twilightMesh = addMerged(firstPersonOnlyGroup, skyParts, twilightMat, 'fp_twilight_window_sky', {
    receiveShadow: false,
  });

  let currentTheme: StudioTheme = 'night';
  let fpActive = false;

  const syncSkyVisibility = () => {
    if (!twilightMesh) return;
    twilightMesh.visible = fpActive && (currentTheme === 'night' || currentTheme === 'sunset');
    if (twilightMesh.visible) {
      twilightMat.color.setHex(currentTheme === 'sunset' ? 0xd9c2b8 : 0xffffff);
    }
  };

  return {
    root,
    alwaysGroup,
    firstPersonOnlyGroup,
    setFirstPersonActive(active) {
      fpActive = active;
      firstPersonOnlyGroup.visible = active;
      syncSkyVisibility();
    },
    updateTheme(theme) {
      currentTheme = theme;
      contactMat.opacity = theme === 'night' ? 0.64 : theme === 'sunset' ? 0.54 : 0.44;
      syncSkyVisibility();
    },
    updateSmartState(state) {
      if (!globesMesh) return;
      const anyMainLit = state.lights.some((l) => l.on && l.brightness > 15);
      const anyStripLit = state.lightStrips.some((s) => s.on && s.brightness > 20);
      const maxBright = state.lights.reduce((acc, l) => (l.on ? Math.max(acc, l.brightness) : acc), 0);
      if (anyMainLit) {
        const lvl = clamp(maxBright / 100, 0.25, 1);
        globeMat.emissive.setHex(0xffc978);
        globeMat.emissiveIntensity = 0.75 + lvl * 1.15;
        globeMat.color.setHex(0xfff4de);
      } else if (anyStripLit) {
        // 影院/睡眠氛围态：灯具柔和微亮 2700K 琥珀余光
        globeMat.emissive.setHex(0xf4a850);
        globeMat.emissiveIntensity = 0.32;
        globeMat.color.setHex(0xe8d4b8);
      } else {
        // 离家暗态：熄灭呈哑白磨砂玻璃质感
        globeMat.emissive.setHex(0x000000);
        globeMat.emissiveIntensity = 0;
        globeMat.color.setHex(0x8a8780);
      }
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTexs) t.dispose();
      root.clear();
    },
  };
}

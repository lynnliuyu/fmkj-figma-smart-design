import * as THREE from 'three';
import { addEmbeddedLedChannel, clamp, mm } from '../core/geometryUtils';
import type { AssetDefinition, WhiteMaterialRole, WhiteModelMaterials } from '../core/types';
import {
  buildApplianceFallback,
  buildCabinetFallback,
  buildChairFallback,
  buildPantryShelving,
  buildTableFallback,
  createFallbackHelpers,
  defineAsset,
} from './parametricPlaceholder';

interface KitchenBaseShellOpts {
  w: number; d: number; h: number; materials: WhiteModelMaterials; edges: boolean;
  backsplash?: boolean;
  counterCutout?: { cutW: number; cutD: number; centerZ: number };
}

function makeBathMirrorMat(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    name: 'Bath_MirrorGlass',
    color: 0xd8e2ec,
    metalness: 0.92,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
}

function makeShowerGlassMat(): THREE.MeshPhysicalMaterial {
  // Issue #781: High-clarity architectural low-iron tempered shower glass with crisp warm indoor reflections
  return new THREE.MeshPhysicalMaterial({
    name: 'Bath_ShowerTemperedGlass',
    color: 0xdbe8ec,
    metalness: 0.06,
    roughness: 0.045,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 0.95,
    envMapIntensity: 1.75,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
}

function buildKitchenBaseShell(group: THREE.Group, opts: KitchenBaseShellOpts): void {
  const { w, d, h, materials, edges } = opts;
  const hlp = createFallbackHelpers(group, materials, edges);
  const toeH = Math.min(95, h * 0.12), counterT = 34, doorT = 18;
  const carcassD = Math.max(200, d - doorT - 6), bodyH = Math.max(200, h - toeH - counterT), shadowGrooveH = 26;
  const toeD = Math.max(120, d - 62);
  const overhangMm = 12;

  // Grounded deep anodized toe-kick plinth + undercut shadow line
  hlp.box(w - 2, toeH, toeD, 0, toeH / 2, toeD / 2, 'windowFrame', { edges: false, exact: true });
  const recess = opts.counterCutout ? 166 : 0;
  hlp.box(w, bodyH - recess, carcassD, 0, toeH + (bodyH - recess) / 2, carcassD / 2, 'cabinetKitchen', { edges: false, exact: true });
  if (recess) {
    for (const side of [-1, 1]) hlp.box(18, recess, carcassD, side * (w / 2 - 9), h - counterT - recess / 2, carcassD / 2, 'cabinetKitchen', { edges: false });
    hlp.box(w - 36, recess, 16, 0, h - counterT - recess / 2, 8, 'cabinetKitchen', { edges: false });
  }
  // Recessed dark reveal backing behind vertical door seams so every gap reads crisp & dimensional
  hlp.box(w - 6, bodyH - shadowGrooveH - 4, 6, 0, toeH + (bodyH - shadowGrooveH) / 2, carcassD + 2, 'windowFrame', { edges: false, exact: true });
  // Continuous anodized aluminum J-channel finger-pull groove + brushed upper grip lip
  hlp.box(w - 1, shadowGrooveH, 16, 0, toeH + bodyH - shadowGrooveH / 2, carcassD + 4, 'windowFrame', { edges: false, exact: true });
  hlp.box(w - 4, 3, 12, 0, toeH + bodyH - shadowGrooveH + 2, carcassD + 11, 'sanitaryMetal', { edges: false, exact: true });

  const doorCount = w <= 560 ? 1 : Math.max(2, Math.round(w / 450));
  const gap = 4, doorW = (w - gap * (doorCount - 1) - 4) / doorCount, doorH = Math.max(120, bodyH - shadowGrooveH - 4);
  for (let i = 0; i < doorCount; i++) {
    const cx = -(w - 4) / 2 + doorW / 2 + i * (doorW + gap);
    hlp.box(doorW, doorH, doorT, cx, toeH + 2 + doorH / 2, carcassD + 4 + doorT / 2, 'cabinetKitchen', { radiusMm: 3, subtleEdges: true, exact: true });
    // Subtle dark bevel trim at top edge of each door facing the J-channel groove
    hlp.box(doorW - 2, 2.5, 4, cx, toeH + 2 + doorH - 1.2, carcassD + 4 + doorT - 1.5, 'windowFrame', { edges: false, exact: true });
  }

  // Seamless sintered Calacatta stone countertop with 12mm architectural front overhang
  const counterD = d + overhangMm;
  const counterY = h - counterT / 2;
  if (!opts.counterCutout) {
    hlp.box(w + 2, counterT, counterD, 0, counterY, counterD / 2, 'stoneCounter', { radiusMm: 2, edges: false, exact: true });
  } else {
    const { cutW, cutD, centerZ } = opts.counterCutout;
    const zBackEnd = Math.max(24, centerZ - cutD / 2), zFrontStart = Math.min(counterD - 24, centerZ + cutD / 2);
    const sideW = Math.max(30, (w - cutW) / 2), frontBridgeD = Math.max(24, counterD - zFrontStart);
    for (const s of [-1, 1]) hlp.box(sideW, counterT, counterD, s * (w / 2 - sideW / 2), counterY, counterD / 2, 'stoneCounter', { edges: false, exact: true });
    hlp.box(cutW, counterT, zBackEnd, 0, counterY, zBackEnd / 2, 'stoneCounter', { edges: false, exact: true });
    hlp.box(cutW, counterT, frontBridgeD, 0, counterY, counterD - frontBridgeD / 2, 'stoneCounter', { edges: false, exact: true });
  }
  // Underside drip shadow line + honed backsplash with brushed metal top cap
  hlp.box(w - 2, 3.5, 10, 0, h - counterT - 1.75, counterD - 6, 'windowFrame', { edges: false, exact: true });
  if (opts.backsplash !== false) {
    hlp.box(w + 2, 56, 15, 0, h + 28, 7.5, 'stoneCounter', { edges: false, exact: true });
    hlp.box(w + 2, 2.5, 16, 0, h + 57.2, 8, 'sanitaryMetal', { edges: false, exact: true });
  }
}

function addRecessedBasin(
  group: THREE.Group,
  opts: { basinW: number; basinD: number; basinDepth: number; counterTopY: number; centerZ: number; wallRole: WhiteMaterialRole; materials: WhiteModelMaterials; edges: boolean }
): void {
  const { basinW, basinD, basinDepth, counterTopY, centerZ, wallRole, materials, edges } = opts;
  const hlp = createFallbackHelpers(group, materials, edges);
  const wallT = 10, rimH = 4, wy = counterTopY - basinDepth / 2 + rimH / 2;
  for (const s of [-1, 1]) {
    hlp.box(wallT, basinDepth + rimH, basinD, s * (basinW / 2 - wallT / 2), wy, centerZ, wallRole, { subtleEdges: true, exact: true });
    hlp.box(basinW - wallT * 2, basinDepth + rimH, wallT, 0, wy, centerZ + s * (basinD / 2 - wallT / 2), wallRole, { subtleEdges: true, exact: true });
  }
  hlp.box(basinW - wallT * 2, 12, basinD - wallT * 2, 0, counterTopY - basinDepth + 6, centerZ, wallRole, { subtleEdges: true, exact: true });
  hlp.cyl(26, 26, 4, 0, counterTopY - basinDepth + 14, centerZ - basinD * 0.14, 'metal', { segs: 12, subtleEdges: true, exact: true });
}

function addMinimalistFaucet(
  group: THREE.Group,
  opts: { baseY: number; baseZ: number; heightMm: number; reachMm: number; materials: WhiteModelMaterials; edges: boolean }
): void {
  const { baseY, baseZ, heightMm, reachMm, materials, edges } = opts;
  const hlp = createFallbackHelpers(group, materials, edges);
  const stemH = Math.max(90, heightMm - 42), archR = Math.max(36, reachMm * 0.46);
  const archCenterY = baseY + stemH, archCenterZ = baseZ + archR;
  hlp.cyl(15, 18, 12, 0, baseY + 6, baseZ, 'sanitaryMetal', { segs: 14, edges: false, exact: true });
  hlp.cyl(8, 8.5, stemH, 0, baseY + stemH / 2 + 4, baseZ, 'sanitaryMetal', { segs: 12, edges: false, exact: true });
  const spout = new THREE.Mesh(new THREE.TorusGeometry(mm(archR), mm(7.8), 10, 24, Math.PI), materials.get('sanitaryMetal'));
  spout.position.set(0, mm(archCenterY), mm(archCenterZ));
  spout.rotation.y = Math.PI / 2;
  spout.castShadow = spout.receiveShadow = true;
  group.add(spout);
  hlp.cyl(7.5, 9, 28, 0, archCenterY - 12, archCenterZ + archR, 'sanitaryMetal', { segs: 12, edges: false, exact: true });
  hlp.cyl(12, 12, 18, 10, baseY + 34, baseZ, 'sanitaryMetal', { rotZ: Math.PI / 2, edges: false });
  hlp.box(7, 7, 42, 15, baseY + 34, baseZ + 10, 'sanitaryMetal', { radiusMm: 3, exact: true });
}

export const KITCHEN_BATH_ASSETS: AssetDefinition[] = [
  defineAsset('kitchen_base_cabinet', '厨房地柜+台面', 'Kitchen Base Cabinet', 'kitchen',
    [[1200, 600, 860], [400, 480, 750], [3600, 800, 950]],
    ['地柜', '橱柜', '厨房台面', '操作台', 'kitchen cabinet', 'base cabinet', 'countertop'],
    '现代整体厨房地柜，含 95mm 内缩深钛灰踢脚线、无拉手隐形扣槽平板门板与无缝浅石灰岩一体台面',
    ({ size, materials, showEdges }) => {
      const group = new THREE.Group();
      buildKitchenBaseShell(group, { w: size.width, d: size.depth, h: size.height, materials, edges: showEdges !== false, backsplash: true });
      return group;
    }, { clearance: { front: 900 } }),

  defineAsset('kitchen_sink_cabinet', '厨房水槽柜', 'Kitchen Sink Cabinet', 'kitchen',
    [[900, 600, 860], [600, 500, 750], [1800, 750, 950]],
    ['水槽柜', '洗菜盆', '厨房水槽', '橱柜', 'sink cabinet', 'kitchen sink'],
    '厨房下沉台下盆水槽地柜，含拉丝钛灰台下盆与极简细拉丝鹅颈水龙头',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const edges = showEdges !== false, group = new THREE.Group();
      const basinW = Math.min(w - 160, 720), basinD = Math.min(d - 180, 410);
      const basinZ = Math.min(d - 55 - basinD / 2, Math.max(125 + basinD / 2, d * 0.56));
      buildKitchenBaseShell(group, { w, d, h, materials, edges, backsplash: true, counterCutout: { cutW: basinW, cutD: basinD, centerZ: basinZ } });
      addRecessedBasin(group, { basinW, basinD, basinDepth: 175, counterTopY: h - 3, centerZ: basinZ, wallRole: 'sanitaryMetal', materials, edges });
      const faucetZ = Math.max(58, basinZ - basinD / 2 - 42);
      addMinimalistFaucet(group, { baseY: h, baseZ: faucetZ, heightMm: 245, reachMm: Math.min(180, basinZ - faucetZ + 18), materials, edges });
      return group;
    }, { clearance: { front: 900 } }),

  defineAsset('kitchen_stove_cabinet', '厨房灶具柜', 'Kitchen Stove Cabinet', 'kitchen',
    [[900, 600, 860], [600, 500, 750], [1400, 750, 950]],
    ['灶台柜', '燃气灶', '灶具柜', '厨房灶台', 'stove cabinet', 'cooktop', 'hob'],
    '现代嵌入式纯平黑色微晶电磁炉地柜，含无缝浅石灰岩一体台面与隐形触控灶面',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const group = new THREE.Group();
      buildKitchenBaseShell(group, { w, d, h, materials, edges: showEdges !== false, backsplash: true });
      const hlp = createFallbackHelpers(group, materials, showEdges);
      const hobW = Math.min(w - 140, 760), hobD = Math.min(d - 160, 440);
      const hobZ = Math.min(d - 52 - hobD / 2, Math.max(70 + hobD / 2, d * 0.54));
      hlp.box(hobW + 8, 3, hobD + 8, 0, h + 1.5, hobZ, 'sanitaryMetal', { edges: false, exact: true });
      hlp.box(hobW, 5, hobD, 0, h + 2.5, hobZ, 'applianceGunmetal', { edges: false, exact: true });
      hlp.box(hobW - 6, 1.5, hobD - 6, 0, h + 5.6, hobZ, 'glass', { edges: false, exact: true });
      const zoneOffsetX = hobW * 0.24, zoneR = Math.min(98, hobW * 0.16, hobD * 0.27);
      for (const s of [-1, 1]) {
        const zone = new THREE.Mesh(new THREE.RingGeometry(mm(zoneR - 2), mm(zoneR), 64), materials.get('sanitaryMetal'));
        zone.rotation.x = -Math.PI / 2;
        zone.position.set(mm(s * zoneOffsetX), mm(h + 6.7), mm(hobZ - 10));
        group.add(zone);
      }
      for (let i = -4; i <= 4; i++) hlp.box(hobW * 0.021, 0.5, 2, i * hobW * 0.034, h + 6.6, hobZ + hobD * 0.37, 'sanitaryMetal', { edges: false, exact: true });
      return group;
    }, { clearance: { front: 900 } }),

  defineAsset('kitchen_wall_cabinet', '厨房吊柜', 'Kitchen Wall Cabinet', 'kitchen',
    [[1200, 350, 740], [400, 280, 450], [3200, 450, 1100]],
    ['吊柜', '厨房吊柜', '壁柜', '上柜', 'wall cabinet', 'upper cabinet'],
    '现代极简无拉手厨房吊柜，按宽度模数细分为平板门板，底部原位内嵌洗台灯槽',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const group = new THREE.Group(), hlp = createFallbackHelpers(group, materials, showEdges);
      const doorT = 18, carcassD = Math.max(120, d - doorT - 4), underPullDrop = 16;
      hlp.box(w, h - underPullDrop, carcassD, 0, underPullDrop + (h - underPullDrop) / 2, carcassD / 2, 'cabinetKitchen', { edges: false, exact: true });
      // Dark architectural reveal backing behind upper door seams & recessed bottom finger-pull shadow lip
      hlp.box(w - 6, h - 6, 5, 0, h / 2, carcassD + 1.5, 'windowFrame', { edges: false, exact: true });
      hlp.box(w - 4, 4, 14, 0, underPullDrop - 2, d - doorT - 4, 'windowFrame', { edges: false, exact: true });
      addEmbeddedLedChannel(group, {
        length: Math.max(160, w - 28), x: 0, y: underPullDrop - 2,
        z: Math.min(carcassD - 28, Math.max(46, carcassD * 0.36)),
        facing: 'down', channelWidthMm: 16, channelDepthMm: 9, zone: 'cabinet_under', materials,
      });
      const doorCount = w <= 560 ? 1 : Math.max(2, Math.round(w / 450));
      const gap = 4, doorW = (w - gap * (doorCount - 1) - 4) / doorCount;
      for (let i = 0; i < doorCount; i++) {
        const cx = -(w - 4) / 2 + doorW / 2 + i * (doorW + gap);
        hlp.box(doorW, h, doorT, cx, h / 2, d - doorT / 2, 'cabinetKitchen', { radiusMm: 3, subtleEdges: true, exact: true });
      }
      return group;
    }, { mountType: 'wall', pivotY: 'bottom', defaultElevationKey: 'ergonomics.kitchenWallCabinetBottom', defaultElevationMm: 1500 }),

  defineAsset('kitchen_tall_cabinet', '厨房高柜/电器柜', 'Kitchen Tall Appliance Cabinet', 'kitchen',
    [[600, 600, 2200], [500, 500, 1800], [1200, 750, 2800]],
    ['高柜', '电器柜', '蒸烤箱柜', '高立柜', 'tall cabinet', 'oven tower', 'pantry'],
    '通顶现代整体厨房高柜与中段深曜石嵌入式蒸烤一体机电器塔',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const group = new THREE.Group(), hlp = createFallbackHelpers(group, materials, showEdges);
      const toeH = Math.min(95, h * 0.048), sideT = 18, innerW = w - sideT * 2, carcassD = Math.max(200, d - 24), toeD = Math.max(120, d - 58);
      hlp.box(w - 2, toeH, toeD, 0, toeH / 2, toeD / 2, 'windowFrame', { edges: false, exact: true });
      for (const s of [-1, 1]) hlp.box(sideT, h - toeH, d, s * (w / 2 - sideT / 2), toeH + (h - toeH) / 2, d / 2, 'cabinetKitchen', { edges: false, exact: true });
      hlp.box(innerW, h - toeH, carcassD, 0, toeH + (h - toeH) / 2, carcassD / 2, 'windowFrame', { edges: false, exact: true });

      const nicheBottom = Math.min(860, h * 0.39), nicheTop = Math.min(h - 360, h * 0.74);
      const lowerH = Math.max(200, nicheBottom - toeH - 18), drawerGap = 4, drawerH = (lowerH - drawerGap) / 2;
      for (let i = 0; i < 2; i++) hlp.box(innerW - 3, drawerH, 18, 0, toeH + 2 + drawerH / 2 + i * (drawerH + drawerGap), d - 9, 'cabinetKitchen', { radiusMm: 3, subtleEdges: true, exact: true });
      const addBuiltinApp = (cy: number, ch: number, winInset: number, winScale: number, winOff: number, handleH: number, handleD: number) => {
        const appFrontZ = d - 20;
        hlp.box(innerW - 4, ch, 22, 0, cy, appFrontZ, 'applianceGunmetal', { edges: false, exact: true });
        hlp.box(innerW - winInset, ch * winScale, 4, 0, cy - ch * winOff, appFrontZ + 12, 'glass', { edges: false, exact: true });
        hlp.box(innerW - 60, handleH, handleD, 0, cy + ch * 0.28, appFrontZ + 14, 'sanitaryMetal', { radiusMm: 3, edges: false, exact: true });
        for (const side of [-1, 1]) hlp.cyl(13, 13, 7, side * innerW * 0.35, cy + ch * 0.4, appFrontZ + 14, 'sanitaryMetal', { rotX: Math.PI / 2, edges: false });
      };
      const nicheH = Math.max(360, nicheTop - nicheBottom), ovenH = Math.min(460, nicheH * 0.56);
      addBuiltinApp(nicheBottom + 8 + ovenH / 2, ovenH, 44, 0.54, 0.08, 9, 12);
      const microH = nicheH - ovenH - 28;
      if (microH >= 180) addBuiltinApp(nicheBottom + 18 + ovenH + microH / 2, microH, 48, 0.56, 0.06, 8, 10);

      for (const shelfY of [nicheBottom + 3, nicheTop - 3]) hlp.box(innerW, 6, d - 4, 0, shelfY, (d - 4) / 2, 'cabinetKitchen', { edges: false, exact: true });
      addEmbeddedLedChannel(group, {
        length: Math.max(160, innerW - 24), x: 0, y: nicheTop - 10, z: d - 22,
        facing: 'down', channelWidthMm: 14, channelDepthMm: 8, zone: 'cabinet_under', materials,
      });
      const upperH = Math.max(120, h - nicheTop - 4), upperDoors = w >= 760 ? Math.max(2, Math.round(w / 440)) : 1;
      const uGap = 3, uDoorW = (innerW - 3 - uGap * (upperDoors - 1)) / upperDoors;
      for (let i = 0; i < upperDoors; i++) hlp.box(uDoorW, upperH, 18, -(innerW - 3) / 2 + uDoorW / 2 + i * (uDoorW + uGap), nicheTop + 4 + upperH / 2, d - 9, 'cabinetKitchen', { radiusMm: 3, subtleEdges: true, exact: true });
      return group;
    }, { clearance: { front: 900 } }),

  defineAsset('pantry_shelving', '储藏间置物架/家政高柜', 'Pantry Shelving & Utility Cabinet', 'kitchen',
    [[1200, 420, 2150], [550, 280, 1400], [2600, 650, 2700]],
    ['储藏间', '家政间', '洗衣房', '置物架', '家政高柜', '储物架', '货架', 'Despensa', 'Lavadero', 'pantry', 'pantry shelving', 'utility', 'utility cabinet', 'shelving'],
    '现代工业/极简原木储藏间置物架与家政高柜，含纤细哑光炭黑金属立柱、暖木纹多层搁板、顶部/底部羊绒灰封闭家政柜门、暗藏洗架灯槽及克制收纳盒/瓶罐轮廓细节，支持自适应贴墙零穿模缩放。',
    buildPantryShelving, { clearance: { front: 700 } }),

  defineAsset('range_hood', '抽油烟机', 'Range Hood', 'kitchen',
    [[900, 480, 650], [600, 380, 450], [1200, 600, 1000]],
    ['油烟机', '抽油烟机', '烟机', '吸油烟机', 'T型烟机', 'range hood', 'extractor hood'],
    '欧式/T 型顶吸抽油烟机白模，含宽幅集烟罩、前部触控饰条、底部滤网及双段伸缩烟道',
    (ctx) => buildApplianceFallback(ctx, 'range_hood'),
    { mountType: 'wall', pivotY: 'bottom', defaultElevationKey: 'mep.rangeHoodBottomHeight', defaultElevationMm: 1550 }),

  defineAsset('fridge_double', '双开门冰箱', 'Double-Door Refrigerator', 'kitchen',
    [[900, 680, 1850], [650, 580, 1600], [1150, 850, 2150]],
    ['冰箱', '双开门冰箱', '对开门冰箱', '十字门冰箱', 'fridge', 'refrigerator', 'double door fridge'],
    '现代嵌入式双开门冰箱白模，含竖向对开门缝、内凹扣手槽及上下分层显影缝',
    (ctx) => buildApplianceFallback(ctx, 'fridge_double'), { clearance: { front: 850 } }),

  defineAsset('bathroom_vanity', '浴室洗手台柜', 'Bathroom Vanity', 'bathroom',
    [[900, 500, 830], [550, 400, 740], [1800, 600, 900]],
    ['浴室柜', '洗手台', '洗脸盆', '台盆柜', 'vanity', 'bathroom vanity', 'washbasin', 'lavabo'],
    '极简悬浮烟熏橡木浴室洗手台柜，含暗青铜细腿、浅暖岩板台面、下沉白瓷台盆与拉丝金属水龙头',
    (ctx) => buildCabinetFallback(ctx, { bodyRole: 'cabinet', topRole: 'stoneCounter', kickH: 220 }), { clearance: { front: 750 } }),

  defineAsset('mirror_cabinet', '浴室镜柜', 'Bathroom Mirror Cabinet', 'bathroom',
    [[900, 160, 750], [500, 120, 550], [1800, 220, 1000]],
    ['镜柜', '浴室镜', '化妆镜柜', 'mirror cabinet', 'medicine cabinet', 'espejo bano'],
    '轻薄高反光浴室收纳镜柜，含微退暗木柜箱、极细暗青铜金属框、高反光物理银镜双门及上下柔和背光灯带',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const g = new THREE.Group(), hlp = createFallbackHelpers(g, materials, showEdges);
      const carcassD = Math.max(40, d * 0.74);
      hlp.box(w - 16, h - 18, carcassD, 0, h * 0.5, carcassD * 0.5, 'woodWalnut', { edges: false, exact: true });
      hlp.box(w, h, Math.max(10, d * 0.18), 0, h * 0.5, carcassD + Math.max(5, d * 0.09), 'windowFrame', { edges: false, exact: true });
      const mirrorMat = makeBathMirrorMat();
      const mirrorMesh = new THREE.Mesh(new THREE.BoxGeometry(mm(Math.max(80, w - 20)), mm(Math.max(80, h - 20)), mm(8)), mirrorMat);
      mirrorMesh.position.set(0, mm(h * 0.5), mm(d - 4));
      g.add(mirrorMesh);
      g.userData.ownedMaterials = [mirrorMat];
      hlp.led(Math.max(120, w - 70), 0, 12, d * 0.34, 'down', 'cabinet_under');
      hlp.led(Math.max(120, w - 70), 0, h - 12, d * 0.25, 'up', 'cabinet_under');
      return g;
    }, { mountType: 'wall', pivotY: 'bottom', defaultElevationKey: 'ergonomics.mirrorCabinetBottom', defaultElevationMm: 1320 }),

  defineAsset('toilet_standard', '坐便器/智能马桶', 'Standard / Smart Toilet', 'bathroom',
    [[400, 680, 740], [340, 560, 420], [480, 780, 850]],
    ['马桶', '坐便器', '智能马桶', '卫浴', 'toilet', 'wc', 'smart toilet'],
    '建筑化雕塑感坐便器白模，含后置水箱/主机、曲面底座、低多边形椭圆形陶瓷缸体及盖板',
    (ctx) => buildApplianceFallback(ctx, 'toilet_standard'), { clearance: { front: 600, left: 200, right: 200 } }),

  defineAsset('shower_enclosure', '玻璃淋浴房', 'Glass Shower Enclosure', 'bathroom',
    [[950, 950, 2100], [800, 800, 1900], [1600, 1400, 2400]],
    ['淋浴房', '玻璃隔断', '淋浴间', '干湿分离', 'shower enclosure', 'shower cabin', 'glass shower'],
    '建筑级哑黑阳极铝极窄框玻璃淋浴房，含无缝石材挡水基座、拉丝枪灰线性地漏、高透反射钢化玻璃与极简长拉手',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const group = new THREE.Group(), hlp = createFallbackHelpers(group, materials, showEdges);
      const curbH = 54, curbW = 54, frameT = 32, headerH = 36;
      const glassH = Math.max(400, h - curbH - headerH - 18), glassY = curbH + 18 + glassH / 2;
      const cornerX = w / 2 - curbW / 2, frontZ = d - curbW / 2;

      // Honed stone wet-zone tray + recessed brushed gunmetal linear trench drain
      hlp.box(w - 10, 22, d - 10, 0, 11, d / 2, 'stoneCounter', { subtleEdges: true, exact: true });
      hlp.box(w * 0.64, 4, 48, 0, 23.5, d * 0.16, 'windowFrame', { edges: false, exact: true });
      hlp.box(w * 0.61, 4.5, 34, 0, 24, d * 0.16, 'sanitaryMetal', { edges: false, exact: true });

      // Honed sintered stone curb (matches luxury bath finishes instead of raw gray block)
      hlp.box(w, curbH, curbW, 0, curbH / 2, d - curbW / 2, 'stoneCounter', { radiusMm: 3, exact: true });
      hlp.box(curbW, curbH, d - curbW, w / 2 - curbW / 2, curbH / 2, (d - curbW) / 2, 'stoneCounter', { radiusMm: 3, exact: true });

      // Bold matte-obsidian anodized aluminum vertical stiles + wall jambs
      for (const [px, pz] of [[-w / 2 + frameT / 2, frontZ], [cornerX, frontZ], [cornerX, frameT / 2]] as Array<[number, number]>) {
        hlp.box(frameT, h - curbH, frameT, px, curbH + (h - curbH) / 2, pz, 'windowFrame', { exact: true });
      }
      const frontSpan = cornerX + w / 2 - frameT / 2, frontMidX = (-w / 2 + frameT + cornerX - frameT / 2) / 2;
      // Bottom threshold rail + architectural top header bar
      hlp.box(frontSpan, 20, frameT, frontMidX, curbH + 10, frontZ, 'windowFrame', { exact: true });
      hlp.box(frameT, 20, frontZ - frameT / 2, cornerX, curbH + 10, (frontZ + frameT / 2) / 2, 'windowFrame', { exact: true });
      hlp.box(frontSpan, headerH, frameT, frontMidX, h - headerH / 2, frontZ, 'windowFrame', { exact: true });
      hlp.box(frameT, headerH, frontZ - frameT / 2, cornerX, h - headerH / 2, (frontZ + frameT / 2) / 2, 'windowFrame', { exact: true });

      // Dedicated high-clarity reflective physical tempered glass panels
      const clearFrontW = Math.max(200, frontSpan - frameT), fixedW = clearFrontW * 0.38, doorW = clearFrontW - fixedW - 10;
      const frontStart = -w / 2 + frameT, sideGlassD = Math.max(200, frontZ - frameT);
      const showerGlassMat = makeShowerGlassMat();
      const addTemperedPane = (pw: number, ph: number, pd: number, px: number, py: number, pz: number) => {
        const pane = new THREE.Mesh(new THREE.BoxGeometry(mm(pw), mm(ph), mm(pd)), showerGlassMat);
        pane.position.set(mm(px), mm(py), mm(pz));
        pane.castShadow = false;
        pane.receiveShadow = false;
        pane.renderOrder = 4;
        group.add(pane);
      };
      addTemperedPane(fixedW, glassH, 10, frontStart + fixedW / 2, glassY, frontZ);
      addTemperedPane(doorW, glassH, 10, frontStart + fixedW + 10 + doorW / 2, glassY, frontZ);
      addTemperedPane(10, glassH, sideGlassD, cornerX, glassY, frameT + sideGlassD / 2);
      group.userData.ownedMaterials = [showerGlassMat];

      // Subtle vertical seal mullion between fixed glass and hinged door
      hlp.box(8, glassH, 14, frontStart + fixedW + 5, glassY, frontZ, 'windowFrame', { edges: false, exact: true });

      // Minimalist tall brushed-metal tubular door pull + precision pivot hinges
      const handleY = Math.min(h - 260, 1080), handleX = frontStart + fixedW + 54;
      hlp.cyl(9, 9, 380, handleX, handleY, frontZ + 18, 'sanitaryMetal', { segs: 12, edges: false, exact: true });
      hlp.cyl(9, 9, 380, handleX, handleY, frontZ - 18, 'sanitaryMetal', { segs: 12, edges: false, exact: true });
      for (const offset of [-155, 155]) {
        hlp.cyl(6.5, 6.5, 36, handleX, handleY + offset, frontZ, 'sanitaryMetal', { rotX: Math.PI / 2, segs: 10, edges: false, exact: true });
        hlp.box(46, 68, 16, cornerX - 28, glassY + Math.sign(offset) * glassH * 0.36, frontZ, 'windowFrame', { radiusMm: 3, edges: false, exact: true });
      }
      return group;
    }, { clearance: { front: 650 } }),

  defineAsset('shower_set', '淋浴花洒套装', 'Rain Shower Set', 'bathroom',
    [[280, 360, 1150], [200, 280, 900], [400, 500, 1400]],
    ['花洒', '淋浴花洒', '雨淋花洒', '混水阀', 'shower', 'shower set', 'rain shower'],
    '壁挂恒温淋浴花洒套装，含底部恒温混水阀杠（Y=0）、立管、手持花洒及顶部大顶喷圆盘（Y≈1100）',
    (ctx) => buildApplianceFallback(ctx, 'shower_set'),
    { mountType: 'wall', pivotY: 'bottom', defaultElevationKey: 'ergonomics.showerValveHeight', defaultElevationMm: 1050 }),

  defineAsset('kitchen_island', '独立厨房中岛', 'Kitchen Island', 'kitchen',
    [[2200, 950, 900], [1200, 650, 800], [3800, 1400, 1050]],
    ['中岛', '中岛台', '厨房中岛', '岛台', '吧台', 'kitchen island', 'bar counter', 'breakfast bar'],
    '现代极简瀑布式岩板中岛吧台，含内退踢脚底座、双面收纳柜体、前缘吧椅悬挑膝部空间与嵌入式备菜槽',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'island' }),
    { pivotZ: 'center', clearance: { front: 900, back: 900, left: 800, right: 800 } }),

  defineAsset('bar_stool', '高脚吧台椅', 'Counter Bar Stool', 'dining',
    [[420, 440, 760], [340, 360, 620], [560, 560, 920]],
    ['吧台椅', '高脚凳', '吧凳', 'bar stool', 'high stool', 'counter stool'],
    '细钢架高脚吧台椅，含哑光金属外倾细腿与四向踩脚横档、微弧实木托座、厚软座垫及低矮包裹腰靠',
    (ctx) => buildChairFallback(ctx, { style: 'stool', pivotZ: 'center', seatRole: 'sofaFabric', legRole: 'metal' }),
    { pivotZ: 'center', clearance: { back: 500 } }),

  defineAsset('bathtub', '独立式蛋形浴缸', 'Freestanding Soaking Bathtub', 'bathroom',
    [[1650, 780, 580], [1200, 680, 480], [2000, 980, 700]],
    ['浴缸', '独立浴缸', '泡澡缸', '蛋形浴缸', 'bathtub', 'tub', 'soaking tub', 'banera'],
    '建筑级水平独立式现代椭圆雕塑浴缸，含光滑厚壁陶瓷弧形缸体、真实内凹缸盆、镀铬下水口、清透微光水面及缸沿拉丝金属瀑布龙头',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const group = new THREE.Group(), hlp = createFallbackHelpers(group, materials, showEdges);
      const tubH = Math.max(360, h - 52), wallT = clamp(Math.min(w, d) * 0.085, 56, 82), floorT = 92;
      const innerW = Math.max(400, w - wallT * 2), innerD = Math.max(300, d - wallT * 2), sideH = tubH - floorT;
      hlp.box(w * 0.94, floorT, d * 0.94, 0, floorT * 0.5, 0, 'sanitaryCeramic', { radiusMm: 14, subtleEdges: true });
      for (const s of [-1, 1]) {
        hlp.box(w, sideH, wallT, 0, floorT + sideH * 0.5, s * (d * 0.5 - wallT * 0.5), 'sanitaryCeramic', { radiusMm: 14, subtleEdges: true });
        hlp.box(wallT, sideH, innerD, s * (w * 0.5 - wallT * 0.5), floorT + sideH * 0.5, 0, 'sanitaryCeramic', { radiusMm: 14, subtleEdges: true });
      }
      const waterMat = new THREE.MeshPhysicalMaterial({
        name: 'Bath_Water', color: 0x7ad0df, roughness: 0.08, metalness: 0.04, clearcoat: 0.95, transparent: true, opacity: 0.42, depthWrite: false,
      });
      const waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(mm(innerW - 14), mm(innerD - 14)), waterMat);
      waterMesh.name = 'bathWaterSurface';
      waterMesh.rotation.x = -Math.PI * 0.5;
      waterMesh.position.set(0, mm(tubH - 85), 0);
      waterMesh.userData.isDynamicPart = true;
      group.add(waterMesh);
      group.userData.ownedMaterials = [waterMat];
      hlp.box(125, 18, 52, w * 0.5 - wallT * 0.5 - 32, h - 14, 0, 'sanitaryMetal', { edges: false, radiusMm: 4 });
      return group;
    }, { pivotZ: 'center', clearance: { front: 650, left: 200, right: 200 } }),

  defineAsset('double_vanity', '双盆浴室洗手台与镜面', 'Double Bathroom Vanity & Mirror', 'bathroom',
    [[1500, 560, 1850], [1150, 440, 1400], [2400, 650, 2150]],
    ['双盆浴室柜', '双台盆', '双人洗手台', '主卫洗手台', '浴室镜', 'double vanity', 'double sink', 'lavabo doble'],
    '宽幅双人主卫悬浮实木岩板洗手台与极薄背光银镜一体套组，含双下沉陶瓷洗脸盆、双拉丝金属龙头及高反光微边框双联浴室镜',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const g = new THREE.Group(), hlp = createFallbackHelpers(g, materials, showEdges);
      const counterY = Math.min(840, h * 0.46), cabBot = Math.min(260, counterY * 0.32), cabH = Math.max(240, counterY - 36 - cabBot);
      hlp.box(w - 8, cabH, d - 20, 0, cabBot + cabH * 0.5, (d - 20) * 0.5, 'woodWalnut', { edges: false, exact: true });
      hlp.box(w, 36, d, 0, counterY - 18, d * 0.5, 'stoneCounter', { edges: false, exact: true });
      const mirrorBot = Math.min(h - 320, counterY + 290), mirrorH = Math.max(260, h - mirrorBot), mirrorW = w - 60;
      hlp.box(mirrorW, mirrorH, 16, 0, mirrorBot + mirrorH * 0.5, 16, 'windowFrame', { edges: false, exact: true });
      const mirrorMat = makeBathMirrorMat();
      const pane = new THREE.Mesh(new THREE.BoxGeometry(mm(mirrorW - 24), mm(mirrorH - 24), mm(6)), mirrorMat);
      pane.position.set(0, mm(mirrorBot + mirrorH * 0.5), mm(25));
      g.add(pane);
      g.userData.ownedMaterials = [mirrorMat];
      return g;
    }, { clearance: { front: 750 } }),
];

import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import {
  buildApplianceFallback,
  buildCabinetFallback,
  buildChairFallback,
  buildPlantFallback,
  buildSofaFallback,
  buildTableFallback,
  createFallbackHelpers,
  defineAsset,
} from './parametricPlaceholder';

function buildIslandDiningCombo(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const g = new THREE.Group();
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const islandW = clamp(w * (1000 / 2800), 480, w * 0.48), diningW = w - islandW;
  const islandCenterX = -w * 0.5 + islandW * 0.5, diningCenterX = -w * 0.5 + islandW + diningW * 0.5;
  const kickH = clamp(h * 0.095, 55, 85), counterT = clamp(h * 0.048, 28, 42);
  const sinkW = clamp(islandW * 0.44, 220, 440), sinkD = clamp(d * 0.42, 200, 380), sinkH = clamp(h * 0.19, 120, 175);
  const cabH = Math.max(120, h - kickH - counterT);

  hlp.box(Math.max(120, islandW - 55), kickH, Math.max(120, d - 70), islandCenterX + 10, kickH * 0.5, 0, 'furnitureAccent', { subtleEdges: true, exact: true });
  hlp.box(islandW, cabH - sinkH, d - 16, islandCenterX, kickH + (cabH - sinkH) * 0.5, 0, 'cabinetKitchen', { exact: true });
  for (const sx of [-1, 1]) {
    hlp.box(18, sinkH, d - 16, islandCenterX + sx * (islandW * 0.5 - 9), h - counterT - sinkH * 0.5, 0, 'cabinetKitchen', { exact: true });
  }
  const doorW = (islandW - 14) * 0.5;
  for (const sz of [-1, 1] as const) {
    for (const sx of [-1, 1] as const) {
      hlp.box(doorW, Math.max(60, cabH - 12), 8, islandCenterX + sx * (doorW * 0.5 + 2), kickH + cabH * 0.5, sz * (d * 0.5 - 4), 'cabinetKitchen', { radiusMm: 3, subtleEdges: true, exact: true });
    }
  }
  const sideStripW = (islandW - sinkW) * 0.5, frontStripD = (d - sinkD) * 0.5, counterY = h - counterT * 0.5;
  for (const sx of [-1, 1] as const) hlp.box(sideStripW, counterT, d, islandCenterX + sx * (sinkW * 0.5 + sideStripW * 0.5), counterY, 0, 'stoneCounter', { exact: true });
  for (const sz of [-1, 1] as const) hlp.box(sinkW, counterT, frontStripD, islandCenterX, counterY, sz * (sinkD * 0.5 + frontStripD * 0.5), 'stoneCounter', { exact: true });

  const sinkWall = 8, basinBottomY = h - sinkH;
  hlp.box(sinkW, sinkWall, sinkD, islandCenterX, basinBottomY + sinkWall * 0.5, 0, 'metal', { subtleEdges: true, exact: true });
  for (const sx of [-1, 1] as const) hlp.box(sinkWall, sinkH - 4, sinkD, islandCenterX + sx * (sinkW * 0.5 - sinkWall * 0.5), h - (sinkH + 4) * 0.5, 0, 'metal', { subtleEdges: true, exact: true });
  for (const sz of [-1, 1] as const) hlp.box(sinkW - 2 * sinkWall, sinkH - 4, sinkWall, islandCenterX, h - (sinkH + 4) * 0.5, sz * (sinkD * 0.5 - sinkWall * 0.5), 'metal', { subtleEdges: true, exact: true });

  hlp.cyl(27, 27, 4, islandCenterX, basinBottomY + sinkWall + 2, sinkD * 0.16, 'applianceGunmetal', { edges: false });
  const tapDeckH = clamp(sinkH * 0.25, 24, 38), tapDeckY = basinBottomY + sinkWall + tapDeckH, tapZ = -sinkD * 0.5 + 34;
  hlp.box(clamp(sinkW * 0.4, 80, 140), tapDeckH, 48, islandCenterX, basinBottomY + sinkWall + tapDeckH * 0.5, tapZ, 'furnitureAccent', { subtleEdges: true, exact: true });
  const tapTopY = h - 2, stemH = Math.max(40, tapTopY - tapDeckY - 12), spoutReach = clamp(sinkD * 0.34, 65, 115);
  hlp.cyl(8, 11, stemH, islandCenterX, tapDeckY + stemH * 0.5, tapZ, 'metal', { segs: 10, subtleEdges: true, exact: true });
  hlp.cyl(7, 7, spoutReach, islandCenterX, tapTopY - 7, tapZ + spoutReach * 0.5, 'metal', { segs: 8, rotX: Math.PI / 2, subtleEdges: true, exact: true });
  hlp.cyl(6, 6, 22, islandCenterX, tapTopY - 18, tapZ + spoutReach - 6, 'metal', { segs: 8, subtleEdges: true, exact: true });

  const tableH = clamp(h * (750 / 850), 620, h - 50), slabT = clamp(h * 0.056, 32, 48);
  const legSlabW = clamp(diningW * 0.05, 50, 90), legSlabD = Math.max(120, d * 0.78);
  const legX = w * 0.5 - clamp(diningW * 0.09, 90, 180), beamSpan = Math.max(80, legX - (-w * 0.5 + islandW));
  const glideH = 12, legPanelH = Math.max(100, tableH - slabT - glideH);
  hlp.box(diningW + 4, slabT, d - 40, diningCenterX - 2, tableH - slabT * 0.5, 0, 'woodLight', { radiusMm: 7, exact: true });
  hlp.box(beamSpan, 28, Math.max(80, legSlabD * 0.5), -w * 0.5 + islandW + beamSpan * 0.5, tableH - slabT - 14, 0, 'metal', { subtleEdges: true, exact: true });
  hlp.box(legSlabW - 12, glideH, legSlabD - 24, legX, glideH * 0.5, 0, 'metal', { subtleEdges: true, exact: true });
  hlp.box(legSlabW, legPanelH, legSlabD, legX, glideH + legPanelH * 0.5, 0, 'furnitureAccent', { exact: true });
  return g;
}

function buildArtworkFrame(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const frameW = clamp(Math.min(w, h) * 0.032, 16, 32), matW = clamp(Math.min(w, h) * 0.085, 36, 90);
  const backD = clamp(d * 0.28, 6, 12), matD = clamp(d * 0.24, 5, 10), innerH = Math.max(40, h - 2 * frameW);
  hlp.box(Math.max(40, w - 6), Math.max(40, h - 6), backD, 0, 0, backD * 0.5, 'furnitureAccent', { subtleEdges: true, exact: true });
  for (const sy of [-1, 1] as const) hlp.box(w, frameW, d, 0, sy * (h * 0.5 - frameW * 0.5), d * 0.5, 'woodLight', { exact: true });
  for (const sx of [-1, 1] as const) hlp.box(frameW, innerH, d, sx * (w * 0.5 - frameW * 0.5), 0, d * 0.5, 'woodLight', { exact: true });
  const matOuterW = Math.max(30, w - 2 * frameW), matZ = backD + matD * 0.5;
  if (matOuterW > matW * 2.4 && innerH > matW * 2.4) {
    const artW = matOuterW - 2 * matW, artH = innerH - 2 * matW, canvasD = Math.max(2, matD * 0.4), reliefD = Math.max(2, matD * 0.35);
    for (const sy of [-1, 1] as const) hlp.box(matOuterW, matW, matD, 0, sy * (innerH * 0.5 - matW * 0.5), matZ, 'furniture', { subtleEdges: true, exact: true });
    for (const sx of [-1, 1] as const) hlp.box(matW, artH, matD, sx * (matOuterW * 0.5 - matW * 0.5), 0, matZ, 'furniture', { subtleEdges: true, exact: true });
    hlp.box(artW, artH, canvasD, 0, 0, backD + canvasD * 0.5, 'furnitureSoft', { subtleEdges: true, exact: true });
    hlp.box(artW * 0.42, artH * 0.54, reliefD, -artW * 0.14, artH * 0.06, backD + canvasD + reliefD * 0.5, 'furnitureAccent', { subtleEdges: true, exact: true });
    const r = Math.min(artW, artH) * 0.18;
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(mm(r), mm(r), mm(reliefD), 56), ctx.materials.get('lightingMetal'));
    disc.rotation.x = Math.PI / 2;
    disc.position.set(mm(artW * 0.16), mm(-artH * 0.14), mm(backD + canvasD + reliefD * 1.5));
    g.add(disc);
    for (let i = 0; i < 5; i++) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(mm(r * (1.2 + i * 0.16)), mm(r * 0.015), 4, 28, Math.PI), ctx.materials.get('woodWalnut'));
      arc.position.set(mm(artW * 0.07), mm(artH * 0.06), disc.position.z + mm(reliefD));
      g.add(arc);
    }
  } else {
    hlp.box(matOuterW, innerH, matD, 0, 0, matZ, 'furnitureSoft', { subtleEdges: true, exact: true });
  }
  return g;
}

export const LIVING_DINING_ASSETS: AssetDefinition[] = [
  defineAsset('sofa_3seat', '三人直排沙发', 'Three-Seat Sofa', 'living',
    [[2200, 900, 780], [1600, 750, 680], [3200, 1150, 950]],
    ['沙发', '三人沙发', '直排沙发', '客厅', 'sofa'],
    'Q版云朵羊羔绒三人直排沙发，配圆润包子木脚、厚软弧边底座、三团蓬松坐靠包及圆滚滚抱枕。',
    (ctx) => buildSofaFallback(ctx, { pivotZ: 'back', style: 'linear' }), { clearance: { front: 600, left: 100, right: 100 } }),
  defineAsset('sofa_curved', '弧形模块化沙发', 'Curved Modular Sofa', 'living',
    [[3000, 1350, 760], [2200, 1000, 680], [4200, 1800, 920]],
    ['弧形沙发', '模块沙发', '休闲沙发', '客厅', 'curved sofa'],
    'Q版云朵弧形模块化沙发（Camaleonda 风格），含矮胖包子木脚、大倒角弧形蓬松坐垫、多瓣云朵靠背及软萌抱枕。',
    (ctx) => buildSofaFallback(ctx, { pivotZ: 'back', style: 'linear' }), { clearance: { front: 650, left: 150, right: 150 } }),
  defineAsset('sofa_l_shape', 'L型转角沙发', 'L-Shaped Sectional Sofa', 'living',
    [[2800, 1650, 780], [2200, 1350, 680], [3800, 2200, 920]],
    ['L型沙发', '转角沙发', '贵妃位沙发', '客厅', 'sectional sofa'],
    '现代 L 型转角贵妃位沙发，支持 params.chaiseSide ("left" | "right"，默认 "right") 切换贵妃榻方向。',
    (ctx) => buildSofaFallback(ctx, { pivotZ: 'back', style: 'l_shape' }), { clearance: { front: 600, left: 100, right: 100 } }),
  defineAsset('armchair', '单人休闲椅', 'Lounge Armchair', 'living',
    [[820, 820, 760], [650, 680, 650], [1050, 1050, 950]],
    ['椅子', '单人休闲椅', '单人沙发', '客厅', 'armchair'],
    'Q版南瓜云朵单人休闲沙发，配矮胖微倾实木锥腿、蓬松圆饼坐垫与环抱花瓣式云朵扶手靠背。',
    (ctx) => buildSofaFallback(ctx, { pivotZ: 'center', style: 'armchair' }), { pivotZ: 'center', clearance: { front: 500, left: 100, right: 100 } }),
  defineAsset('coffee_table_rect', '长方形茶几', 'Rectangular Coffee Table', 'living',
    [[1200, 650, 400], [800, 450, 300], [1800, 1000, 550]],
    ['桌子', '茶几', '长方形茶几', '客厅', 'coffee table'],
    '极简长方形双层茶几，含纤薄桌面、下层置物板与 4 条细腿。',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'stoneCounter' }), { pivotZ: 'center', clearance: { front: 420, back: 420, left: 300, right: 300 } }),
  defineAsset('coffee_table_round_set', '组合圆形子母茶几', 'Nesting Round Coffee Table Set', 'living',
    [[1100, 900, 380], [750, 650, 300], [1600, 1400, 520]],
    ['桌子', '子母茶几', '圆形茶几', '组合茶几', 'nesting coffee table'],
    'Q版奶油风子母圆茶几三件套，采用厚润卵石圆边桌面与矮胖蘑菇圆柱底座（380mm / 320mm / 270mm）。',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round_set', topRole: 'woodLight' }), { pivotZ: 'center', clearance: { front: 420, back: 420, left: 300, right: 300 } }),
  defineAsset('side_table_round', '圆形小边几', 'Round Side Table', 'living',
    [[450, 450, 520], [320, 320, 380], [700, 700, 680]],
    ['边几', '圆形边几', '小圆桌', '客厅', 'side table'],
    'Q版奶油风蘑菇圆边几，配厚润卵石圆边桌面与雕塑感矮胖沙漏形墩柱底座。',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round', topRole: 'woodLight' }), { pivotZ: 'center', clearance: { front: 300 } }),
  defineAsset('tv_console', '电视柜', 'TV Media Console', 'living',
    [[2200, 420, 440], [1200, 320, 320], [3200, 550, 650]],
    ['电视柜', '矮柜', '媒体柜', '客厅', 'tv console'],
    '低脚悬浮感极简电视柜，带细密抽屉分缝凹槽及居中内凹开放式设备格口。',
    (ctx) => buildCabinetFallback(ctx, {
      bodyRole: 'cabinetWood', topRole: 'stoneCounter', kickH: 85,
      leds: [{ zone: 'tv_backdrop', facing: 'down', yFrac: 0.9, zFrac: 0.5 }, { zone: 'tv_backdrop', facing: 'down', yFrac: 0.16, zFrac: 0.85 }],
    }), { clearance: { front: 600 } }),
  defineAsset('tv_wall', '壁挂平板电视', 'Wall-Mounted Flat TV', 'living',
    [[1450, 65, 840], [950, 45, 560], [2200, 120, 1300]],
    ['壁挂电视', '平板电视', '电视', '客厅', 'wall tv'],
    '超窄边框壁挂平板电视，含背部 VESA 金属壁挂支架与超薄屏幕本体。',
    (ctx) => buildApplianceFallback(ctx, 'tv_wall'),
    { mountType: 'wall', defaultElevationKey: 'ergonomics.tvCenterHeight', defaultElevationMm: 1050, clearance: { front: 1200 } }),
  defineAsset('dining_table', '标准餐桌', 'Dining Table', 'dining',
    [[1600, 850, 750], [1100, 700, 680], [2600, 1200, 820]],
    ['桌子', '餐桌', '标准餐桌', '餐厅', 'dining table'],
    '现代极简实木白模餐桌，含干净倒角层桌面、内退围裙板及 4 条锥形桌腿。',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'woodLight' }), { pivotZ: 'center', clearance: { front: 750, back: 750, left: 600, right: 600 } }),
  defineAsset('island_dining_combo', '岛台餐桌一体化', 'Island & Dining Table Combo', 'dining',
    [[2800, 900, 850], [2000, 750, 780], [4200, 1250, 950]],
    ['桌子', '餐桌', '岛台餐桌', '中岛台', 'island dining'],
    '左侧全高石材岛台（含内嵌备菜盆与细鹅颈龙头），右侧无缝衔接餐桌板与建筑感片状桌腿。',
    buildIslandDiningCombo, { pivotZ: 'center', clearance: { front: 850, back: 850, left: 900, right: 750 } }),
  defineAsset('dining_chair', '极简餐椅', 'Minimalist Dining Chair', 'dining',
    [[460, 500, 800], [380, 420, 700], [600, 620, 950]],
    ['椅子', '餐椅', '极简餐椅', '餐厅', 'dining chair'],
    'Q版咖啡馆羊羔绒月牙餐椅，配微外撇圆润实木腿、厚软饼形座垫与半环抱月牙软包靠背。',
    (ctx) => buildChairFallback(ctx, { style: 'dining', pivotZ: 'center', seatRole: 'sofaFabric', legRole: 'woodLight' }), { pivotZ: 'center', clearance: { back: 500 } }),
  defineAsset('sideboard', '餐边柜', 'Sideboard Cabinet', 'dining',
    [[1400, 400, 850], [900, 320, 700], [2400, 550, 1100]],
    ['餐边柜', '储物矮柜', '储物柜', '餐厅', 'sideboard'],
    '现代餐边储物柜，含内退踢脚线底座与均分抽屉/掩门立面分缝。',
    (ctx) => buildCabinetFallback(ctx, {
      bodyRole: 'cabinetWood', topRole: 'stoneCounter', kickH: 90,
      leds: [{ zone: 'cabinet_under', facing: 'down', yFrac: 0.94, zFrac: 0.92 }, { zone: 'cabinet_under', facing: 'down', yFrac: 0.1, zFrac: 0.88 }],
    }), { clearance: { front: 650 } }),
  defineAsset('entry_cabinet', '顶天立地玄关柜', 'Full-Height Entryway Cabinet', 'entry',
    [[1400, 380, 2400], [800, 300, 2000], [2600, 550, 2800]],
    ['玄关柜', '鞋柜', '顶天立地柜', '入户', 'entry cabinet'],
    '顶天立地全高玄关收纳柜，含底部悬空换鞋踢脚、下部鞋柜门、中部内凹钥匙包格及上部高门。',
    (ctx) => buildCabinetFallback(ctx, {
      bodyRole: 'cabinet', kickH: 150,
      leds: [{ zone: 'cabinet_under', facing: 'down', yFrac: 0.48, zFrac: 0.72 }, { zone: 'cabinet_under', facing: 'down', yFrac: 0.06, zFrac: 0.85 }],
    }), { clearance: { front: 800 } }),
  defineAsset('rug_rect', '矩形地毯', 'Rectangular Area Rug', 'living',
    [[2400, 1600, 14], [1000, 800, 6], [4500, 3500, 30]],
    ['地毯', '矩形地毯', '软装', '客厅', 'area rug'],
    '超薄阶梯倒边织物矩形地毯，免地面碰撞校验，用于客厅茶几区与餐厅边界限定。',
    (ctx) => {
      const { width: w, depth: d, height: h } = ctx.size, g = new THREE.Group();
      const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
      const baseH = h * 0.42, topH = h - baseH, inset = clamp(Math.min(w, d) * 0.012, 10, 24);
      hlp.box(w, baseH, d, 0, baseH * 0.5, 0, 'sofaPillow', { radiusMm: 4, subtleEdges: true, exact: true });
      hlp.box(w - inset, topH, d - inset, 0, baseH + topH * 0.5, 0, 'rugFabric', { radiusMm: 4, subtleEdges: true, exact: true });
      for (const side of [-1, 1]) {
        for (const distance of [2.2, 3.1]) {
          hlp.box(inset * 0.34, 0.4, d - inset * 4, side * (w / 2 - distance * inset), h, 0, 'sofaPillow', { exact: true, edges: false });
          hlp.box(w - inset * 4, 0.4, inset * 0.34, 0, h + 0.1, side * (d / 2 - distance * inset), 'sofaPillow', { exact: true, edges: false });
        }
      }
      return g;
    }, { pivotZ: 'center', ignoreFloorCollision: true }),
  defineAsset('rug_round', '圆形地毯', 'Round Area Rug', 'living',
    [[2000, 2000, 14], [900, 900, 6], [3800, 3800, 30]],
    ['圆形地毯', '地毯', '软装', '客厅', 'round rug'],
    '圆形编织地毯，含双圈嵌线与微台阶织边。',
    (ctx) => {
      const { width: w, depth: d, height: h } = ctx.size, g = new THREE.Group();
      const r = Math.min(w, d) * 0.5;
      for (const [radius, y, thickness, role] of [
        [r, h * 0.25, h * 0.5, 'sofaPillow'],
        [r * 0.987, h * 0.75, h * 0.5, 'rugFabric'],
      ] as const) {
        const layer = new THREE.Mesh(new THREE.CylinderGeometry(mm(radius - 2), mm(radius), mm(thickness), 72), ctx.materials.get(role));
        layer.position.y = mm(y);
        layer.receiveShadow = true;
        g.add(layer);
      }
      for (const ratio of [0.91, 0.93]) {
        const piping = new THREE.Mesh(new THREE.RingGeometry(mm(r * ratio - 5), mm(r * ratio), 72), ctx.materials.get('sofaPillow'));
        piping.rotation.x = -Math.PI / 2;
        piping.position.y = mm(h + 0.25);
        g.add(piping);
      }
      g.scale.set(w / (2 * r), 1, d / (2 * r));
      return g;
    }, { pivotZ: 'center', ignoreFloorCollision: true }),
  defineAsset('indoor_planter', '室内景观绿植槽', 'Architectural Indoor Planter', 'decor',
    [[900, 900, 1800], [550, 550, 1100], [1600, 1600, 2600]],
    ['景观绿植槽', '室内绿植', '植物', '装饰', 'indoor planter'],
    'Q版圆润弧角花池槽配鹅卵石覆层、柔和弯曲渐变树干与棉花糖云朵树冠。',
    (ctx) => buildPlantFallback(ctx, 'stoneCounter'), { pivotZ: 'center', clearance: { front: 250, back: 250, left: 250, right: 250 } }),
  defineAsset('potted_plant', '落地盆栽', 'Floor Potted Plant', 'decor',
    [[420, 420, 1250], [260, 260, 700], [750, 750, 2000]],
    ['盆栽', '落地绿植', '植物', '装饰', 'potted plant'],
    'Q版胖肚陶瓷落地盆栽，配圆润托盘花盆、柔和弯曲枝干与 3 团蓬松棉花糖云朵树冠。',
    (ctx) => buildPlantFallback(ctx, 'sanitaryCeramic'), { pivotZ: 'center', clearance: { front: 150, back: 150, left: 150, right: 150 } }),
  defineAsset('art_pedestal', '玄关端景艺术台', 'Entry Art Pedestal', 'entry',
    [[550, 450, 920], [360, 320, 700], [1000, 700, 1200]],
    ['端景台', '玄关台', '艺术品底座', '玄关', 'art pedestal'],
    '雕塑感玄关端景底座台柱，顶面陈列抽象低多边形白模花瓶与几何雕塑摆件。',
    (ctx) => buildCabinetFallback(ctx, {
      pivotZ: 'center', bodyRole: 'stoneCounter', kickH: 50,
      leds: [
        { zone: 'cabinet_under', facing: 'down', yFrac: 0.96, zFrac: 0.5 },
        { zone: 'cabinet_under', facing: 'down', yFrac: 0.05, zFrac: 0.5 },
        { zone: 'cabinet_under', facing: 'front', yFrac: 0.52, zFrac: 0.85, xFrac: -0.4, vertical: true },
        { zone: 'cabinet_under', facing: 'front', yFrac: 0.52, zFrac: 0.85, xFrac: 0.4, vertical: true },
      ],
    }), { pivotZ: 'center', clearance: { front: 450 } }),
  defineAsset('artwork_frame', '墙面装饰画框', 'Wall Artwork Frame', 'decor',
    [[800, 35, 1000], [350, 20, 400], [1800, 80, 1800]],
    ['装饰画', '墙面画框', '挂画', '装饰', 'artwork frame'],
    '画廊级内凹外框装饰画，含立面边框、内嵌卡纸留白框与建筑浮雕画芯。',
    buildArtworkFrame, { mountType: 'wall', defaultElevationKey: 'ergonomics.artworkCenterHeight', defaultElevationMm: 1500 }),
  defineAsset('dining_table_round', '圆形餐桌', 'Round Dining Table', 'dining',
    [[1350, 1350, 750], [900, 900, 680], [2000, 2000, 820]],
    ['圆餐桌', '圆形餐桌', '大圆桌', '转盘餐桌', 'round dining table', 'dining table round'],
    '现代岩板雕塑底座圆餐桌，配斜边微倒角圆形石材桌面、中心微凸转盘及罗马柱比例实木/石材收腰墩柱底座。',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round', topRole: 'stoneCounter' }), { pivotZ: 'center', clearance: { front: 750, back: 750, left: 750, right: 750 } }),
  defineAsset('floor_lamp', '极简落地灯', 'Minimalist Floor Lamp', 'living',
    [[380, 380, 1620], [260, 260, 1200], [650, 650, 2100]],
    ['落地灯', '客厅落地灯', '角几灯', '立式灯', '阅读灯', 'floor lamp', 'standing lamp'],
    '设计师级哑光落地灯白模，含厚重洞石圆柱底座、纤细香槟金属立杆、微前探悬臂及暖柔布艺锥形灯罩',
    (ctx) => buildApplianceFallback(ctx, 'floor_lamp'), { pivotZ: 'center' }),
  defineAsset('tea_table', '禅意功夫茶台', 'Zen Tea Table', 'living',
    [[1800, 850, 720], [1200, 650, 420], [2800, 1200, 780]],
    ['茶台', '茶桌', '功夫茶桌', '泡茶桌', '禅意茶桌', 'tea table', 'gongfu tea table'],
    '新中式实木大板禅意功夫茶台，含厚实整木桌面、块面墩柱式桌腿与横拉枨、下沉乌金石茶盘位与茶壶茶杯白模点缀',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'woodWalnut', legRole: 'woodWalnut' }),
    { pivotZ: 'center', clearance: { front: 650, back: 650, left: 500, right: 500 } }),
  defineAsset('shoe_bench', '入户换鞋凳', 'Entryway Shoe Bench', 'entry',
    [[950, 400, 450], [600, 320, 380], [1600, 500, 540]],
    ['换鞋凳', '穿鞋凳', '玄关凳', '玄关长凳', 'shoe bench', 'entry bench', 'entryway bench'],
    '玄关贴墙原木软包换鞋凳，含四条实木支撑腿、底部镂空放鞋格栅层板与微倒角软包坐垫',
    (ctx) => buildChairFallback(ctx, { style: 'bench', pivotZ: 'back', seatRole: 'sofaFabric', legRole: 'woodLight' }), { clearance: { front: 500 } }),
];

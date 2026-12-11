import * as THREE from 'three';
import { clamp, makeBoxPart, makeCylinderPart } from '../core/geometryUtils';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import {
  buildApplianceFallback,
  buildCabinetFallback,
  buildChairFallback,
  buildPlantFallback,
  buildSofaFallback,
  buildTableFallback,
} from './parametricPlaceholder';

export const LIVING_DINING_ASSETS: AssetDefinition[] = [
  // 1. 三人直排沙发
  {
    id: 'sofa_3seat',
    nameZh: '三人直排沙发',
    nameEn: 'Three-Seat Sofa',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 2200, depth: 900, height: 780 },
    minSize: { width: 1600, depth: 750, height: 680 },
    maxSize: { width: 3200, depth: 1150, height: 950 },
    clearance: { front: 600, left: 100, right: 100 },
    tags: ['沙发', '三人沙发', '直排沙发', '客厅', 'sofa'],
    description: 'Q版云朵羊羔绒三人直排沙发，配圆润包子木脚、厚软弧边底座、三团蓬松坐靠包及圆滚滚抱枕。',
    build: (ctx) => buildSofaFallback(ctx, { pivotZ: 'back', style: 'linear' }),
  },

  // 2. 弧形模块化云朵沙发
  {
    id: 'sofa_curved',
    nameZh: '弧形模块化沙发',
    nameEn: 'Curved Modular Sofa',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 3000, depth: 1350, height: 760 },
    minSize: { width: 2200, depth: 1000, height: 680 },
    maxSize: { width: 4200, depth: 1800, height: 920 },
    clearance: { front: 650, left: 150, right: 150 },
    tags: ['弧形沙发', '模块沙发', '休闲沙发', '客厅', 'curved sofa'],
    description: 'Q版云朵弧形模块化沙发（Camaleonda 风格），含矮胖包子木脚、大倒角弧形蓬松坐垫、多瓣云朵靠背及软萌抱枕。',
    build: (ctx) => buildSofaFallback(ctx, { pivotZ: 'back', style: 'linear' }),
  },

  // 3. L型转角沙发
  {
    id: 'sofa_l_shape',
    nameZh: 'L型转角沙发',
    nameEn: 'L-Shaped Sectional Sofa',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 2800, depth: 1650, height: 780 },
    minSize: { width: 2200, depth: 1350, height: 680 },
    maxSize: { width: 3800, depth: 2200, height: 920 },
    clearance: { front: 600, left: 100, right: 100 },
    tags: ['L型沙发', '转角沙发', '贵妃位沙发', '客厅', 'sectional sofa'],
    description: '现代 L 型转角贵妃位沙发，支持 params.chaiseSide ("left" | "right"，默认 "right") 切换贵妃榻方向。',
    build: (ctx) => buildSofaFallback(ctx, { pivotZ: 'back', style: 'l_shape' }),
  },

  // 4. Q版南瓜云朵单人休闲椅
  {
    id: 'armchair',
    nameZh: '单人休闲椅',
    nameEn: 'Lounge Armchair',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 820, depth: 820, height: 760 },
    minSize: { width: 650, depth: 680, height: 650 },
    maxSize: { width: 1050, depth: 1050, height: 950 },
    clearance: { front: 500, left: 100, right: 100 },
    tags: ['椅子', '单人休闲椅', '单人沙发', '客厅', 'armchair'],
    description: 'Q版南瓜云朵单人休闲沙发，配矮胖微倾实木锥腿、蓬松圆饼坐垫与环抱花瓣式云朵扶手靠背。',
    build: (ctx) => buildSofaFallback(ctx, { pivotZ: 'center', style: 'armchair' }),
  },

  // 5. 长方形茶几
  {
    id: 'coffee_table_rect',
    nameZh: '长方形茶几',
    nameEn: 'Rectangular Coffee Table',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1200, depth: 650, height: 400 },
    minSize: { width: 800, depth: 450, height: 300 },
    maxSize: { width: 1800, depth: 1000, height: 550 },
    clearance: { front: 420, back: 420, left: 300, right: 300 },
    tags: ['桌子', '茶几', '长方形茶几', '客厅', 'coffee table'],
    description: '极简长方形双层茶几，含纤薄桌面、下层置物板与 4 条细腿。',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'stoneCounter' }),
  },

  // 6. 组合圆形子母蘑菇茶几
  {
    id: 'coffee_table_round_set',
    nameZh: '组合圆形子母茶几',
    nameEn: 'Nesting Round Coffee Table Set',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1100, depth: 900, height: 380 },
    minSize: { width: 750, depth: 650, height: 300 },
    maxSize: { width: 1600, depth: 1400, height: 520 },
    clearance: { front: 420, back: 420, left: 300, right: 300 },
    tags: ['桌子', '子母茶几', '圆形茶几', '组合茶几', 'nesting coffee table'],
    description: 'Q版奶油风子母圆茶几三件套，采用厚润卵石圆边桌面与矮胖蘑菇圆柱底座（380mm / 320mm / 270mm）。',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round_set', topRole: 'woodLight' }),
  },

  // 7. 圆形蘑菇小边几
  {
    id: 'side_table_round',
    nameZh: '圆形小边几',
    nameEn: 'Round Side Table',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 450, depth: 450, height: 520 },
    minSize: { width: 320, depth: 320, height: 380 },
    maxSize: { width: 700, depth: 700, height: 680 },
    clearance: { front: 300 },
    tags: ['边几', '圆形边几', '小圆桌', '客厅', 'side table'],
    description: 'Q版奶油风蘑菇圆边几，配厚润卵石圆边桌面与雕塑感矮胖沙漏形墩柱底座。',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round', topRole: 'woodLight' }),
  },

  // 8. 电视柜
  {
    id: 'tv_console',
    nameZh: '电视柜',
    nameEn: 'TV Media Console',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 2200, depth: 420, height: 440 },
    minSize: { width: 1200, depth: 320, height: 320 },
    maxSize: { width: 3200, depth: 550, height: 650 },
    clearance: { front: 600 },
    tags: ['电视柜', '矮柜', '媒体柜', '客厅', 'tv console'],
    description: '低脚悬浮感极简电视柜，带细密抽屉分缝凹槽及居中内凹开放式设备格口。',
    build: (ctx) =>
      buildCabinetFallback(ctx, {
        bodyRole: 'cabinetWood',
        topRole: 'stoneCounter',
        kickH: 85,
        leds: [
          { zone: 'tv_backdrop', facing: 'down', yFrac: 0.9, zFrac: 0.5 },
          { zone: 'tv_backdrop', facing: 'down', yFrac: 0.16, zFrac: 0.85 },
        ],
      }),
  },

  // 9. 壁挂平板电视
  {
    id: 'tv_wall',
    nameZh: '壁挂平板电视',
    nameEn: 'Wall-Mounted Flat TV',
    category: 'living',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 1450, depth: 65, height: 840 },
    minSize: { width: 950, depth: 45, height: 560 },
    maxSize: { width: 2200, depth: 120, height: 1300 },
    defaultElevationKey: 'ergonomics.tvCenterHeight',
    defaultElevationMm: 1050,
    clearance: { front: 1200 },
    tags: ['壁挂电视', '平板电视', '电视', '客厅', 'wall tv'],
    description: '超窄边框壁挂平板电视，含背部 VESA 金属壁挂支架与超薄屏幕本体。',
    build: (ctx) => buildApplianceFallback(ctx, 'tv_wall'),
  },

  // 10. 标准餐桌
  {
    id: 'dining_table',
    nameZh: '标准餐桌',
    nameEn: 'Dining Table',
    category: 'dining',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1600, depth: 850, height: 750 },
    minSize: { width: 1100, depth: 700, height: 680 },
    maxSize: { width: 2600, depth: 1200, height: 820 },
    clearance: { front: 750, back: 750, left: 600, right: 600 },
    tags: ['桌子', '餐桌', '标准餐桌', '餐厅', 'dining table'],
    description: '现代极简实木白模餐桌，含干净倒角层桌面、内退围裙板及 4 条锥形桌腿。',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'woodLight' }),
  },

  // 11. 岛台餐桌一体化
  {
    id: 'island_dining_combo',
    nameZh: '岛台餐桌一体化',
    nameEn: 'Island & Dining Table Combo',
    category: 'dining',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 2800, depth: 900, height: 850 },
    minSize: { width: 2000, depth: 750, height: 780 },
    maxSize: { width: 4200, depth: 1250, height: 950 },
    clearance: { front: 850, back: 850, left: 900, right: 750 },
    tags: ['桌子', '餐桌', '岛台餐桌', '中岛台', 'island dining'],
    description: '左侧全高石材岛台（含内嵌备菜盆与细鹅颈龙头），右侧无缝衔接餐桌板与建筑感片状桌腿。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const islandW = clamp(w * (1000 / 2800), 480, w * 0.48);
      const diningW = w - islandW;
      const islandCenterX = -w * 0.5 + islandW * 0.5;
      const diningCenterX = -w * 0.5 + islandW + diningW * 0.5;

      const kickH = clamp(h * 0.095, 55, 85);
      const counterT = clamp(h * 0.048, 28, 42);
      const sinkW = clamp(islandW * 0.44, 220, 440);
      const sinkD = clamp(d * 0.42, 200, 380);
      const sinkH = clamp(h * 0.19, 120, 175);

      // 左侧岛台踢脚底座与主箱体
      g.add(
        makeBoxPart({
          w: Math.max(120, islandW - 55),
          h: kickH,
          d: Math.max(120, d - 70),
          x: islandCenterX + 10,
          y: kickH * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const cabH = Math.max(120, h - kickH - counterT);
      g.add(
        makeBoxPart({
          w: islandW,
          h: cabH,
          d: d - 16,
          x: islandCenterX,
          y: kickH + cabH * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 前后双门分缝面板
      const doorW = (islandW - 14) * 0.5;
      for (const sz of [-1, 1] as const) {
        for (const sx of [-1, 1] as const) {
          g.add(
            makeBoxPart({
              w: doorW,
              h: Math.max(60, cabH - 12),
              d: 8,
              x: islandCenterX + sx * (doorW * 0.5 + 2),
              y: kickH + cabH * 0.5,
              z: sz * (d * 0.5 - 4),
              role: 'furniture',
              materials,
              edges,
              subtleEdges: true,
            })
          );
        }
      }

      // 石材台面四边包框（留出内嵌水盆开口）
      const sideStripW = (islandW - sinkW) * 0.5;
      const frontStripD = (d - sinkD) * 0.5;
      const counterY = h - counterT * 0.5;

      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: sideStripW,
            h: counterT,
            d,
            x: islandCenterX + sx * (sinkW * 0.5 + sideStripW * 0.5),
            y: counterY,
            role: 'furnitureAccent',
            materials,
            edges,
          })
        );
      }
      for (const sz of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: sinkW,
            h: counterT,
            d: frontStripD,
            x: islandCenterX,
            y: counterY,
            z: sz * (sinkD * 0.5 + frontStripD * 0.5),
            role: 'furnitureAccent',
            materials,
            edges,
          })
        );
      }

      // 内嵌金属备菜盆（底板 + 四周侧壁）
      const sinkWall = 8;
      const basinBottomY = h - sinkH;
      g.add(
        makeBoxPart({
          w: sinkW,
          h: sinkWall,
          d: sinkD,
          x: islandCenterX,
          y: basinBottomY + sinkWall * 0.5,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: sinkWall,
            h: sinkH - 4,
            d: sinkD,
            x: islandCenterX + sx * (sinkW * 0.5 - sinkWall * 0.5),
            y: h - (sinkH + 4) * 0.5,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }
      for (const sz of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: sinkW - 2 * sinkWall,
            h: sinkH - 4,
            d: sinkWall,
            x: islandCenterX,
            y: h - (sinkH + 4) * 0.5,
            z: sz * (sinkD * 0.5 - sinkWall * 0.5),
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 下沉水台边缘及细长鹅颈龙头（严格贴合在 [0, h] 包络内）
      const tapDeckH = clamp(sinkH * 0.25, 24, 38);
      const tapDeckY = basinBottomY + sinkWall + tapDeckH;
      const tapZ = -sinkD * 0.5 + 34;
      g.add(
        makeBoxPart({
          w: clamp(sinkW * 0.4, 80, 140),
          h: tapDeckH,
          d: 48,
          x: islandCenterX,
          y: basinBottomY + sinkWall + tapDeckH * 0.5,
          z: tapZ,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const tapTopY = h - 2;
      const stemH = Math.max(40, tapTopY - tapDeckY - 12);
      const spoutReach = clamp(sinkD * 0.34, 65, 115);
      g.add(
        makeCylinderPart({
          radiusTop: 8,
          radiusBottom: 11,
          height: stemH,
          radialSegments: 10,
          x: islandCenterX,
          y: tapDeckY + stemH * 0.5,
          z: tapZ,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeCylinderPart({
          radiusTop: 7,
          radiusBottom: 7,
          height: spoutReach,
          radialSegments: 8,
          x: islandCenterX,
          y: tapTopY - 7,
          z: tapZ + spoutReach * 0.5,
          rotX: Math.PI / 2,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeCylinderPart({
          radiusTop: 6,
          radiusBottom: 6,
          height: 22,
          radialSegments: 8,
          x: islandCenterX,
          y: tapTopY - 18,
          z: tapZ + spoutReach - 6,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 右侧无缝衔接餐桌板（750mm 等比例标高）+ 建筑感片状桌腿
      const tableH = clamp(h * (750 / 850), 620, h - 50);
      const slabT = clamp(h * 0.056, 32, 48);
      const legSlabW = clamp(diningW * 0.05, 50, 90);
      const legSlabD = Math.max(120, d * 0.78);
      const legOffsetFromEdge = clamp(diningW * 0.09, 90, 180);
      const legX = w * 0.5 - legOffsetFromEdge;

      // 桌板（左端咬合岛台侧壁内侧 4mm，确保无缝衔接）
      g.add(
        makeBoxPart({
          w: diningW + 4,
          h: slabT,
          d: d - 40,
          x: diningCenterX - 2,
          y: tableH - slabT * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 桌下隐藏钢架纵梁（连接岛台与片腿）
      const beamSpan = Math.max(80, legX - (-w * 0.5 + islandW));
      g.add(
        makeBoxPart({
          w: beamSpan,
          h: 28,
          d: Math.max(80, legSlabD * 0.5),
          x: -w * 0.5 + islandW + beamSpan * 0.5,
          y: tableH - slabT - 14,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 右端建筑片状落地桌腿 + 金属防潮脚垫
      const glideH = 12;
      g.add(
        makeBoxPart({
          w: legSlabW - 12,
          h: glideH,
          d: legSlabD - 24,
          x: legX,
          y: glideH * 0.5,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      const legPanelH = Math.max(100, tableH - slabT - glideH);
      g.add(
        makeBoxPart({
          w: legSlabW,
          h: legPanelH,
          d: legSlabD,
          x: legX,
          y: glideH + legPanelH * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
        })
      );

      return g;
    },
  },

  // 12. Q版羊羔绒月牙餐椅
  {
    id: 'dining_chair',
    nameZh: '极简餐椅',
    nameEn: 'Minimalist Dining Chair',
    category: 'dining',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 460, depth: 500, height: 800 },
    minSize: { width: 380, depth: 420, height: 700 },
    maxSize: { width: 600, depth: 620, height: 950 },
    clearance: { back: 500 },
    tags: ['椅子', '餐椅', '极简餐椅', '餐厅', 'dining chair'],
    description: 'Q版咖啡馆羊羔绒月牙餐椅，配微外撇圆润实木腿、厚软饼形座垫与半环抱月牙软包靠背。',
    build: (ctx) => buildChairFallback(ctx, { style: 'dining', pivotZ: 'center', seatRole: 'sofaFabric', legRole: 'woodLight' }),
  },

  // 13. 餐边柜/储物矮柜
  {
    id: 'sideboard',
    nameZh: '餐边柜',
    nameEn: 'Sideboard Cabinet',
    category: 'dining',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1400, depth: 400, height: 850 },
    minSize: { width: 900, depth: 320, height: 700 },
    maxSize: { width: 2400, depth: 550, height: 1100 },
    clearance: { front: 650 },
    tags: ['餐边柜', '储物矮柜', '储物柜', '餐厅', 'sideboard'],
    description: '现代餐边储物柜，含内退踢脚线底座与均分抽屉/掩门立面分缝。',
    build: (ctx) =>
      buildCabinetFallback(ctx, {
        bodyRole: 'cabinetWood',
        topRole: 'stoneCounter',
        kickH: 90,
        leds: [
          { zone: 'cabinet_under', facing: 'down', yFrac: 0.94, zFrac: 0.92 },
          { zone: 'cabinet_under', facing: 'down', yFrac: 0.1, zFrac: 0.88 },
        ],
      }),
  },

  // 14. 顶天立地玄关柜
  {
    id: 'entry_cabinet',
    nameZh: '顶天立地玄关柜',
    nameEn: 'Full-Height Entryway Cabinet',
    category: 'entry',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1400, depth: 380, height: 2400 },
    minSize: { width: 800, depth: 300, height: 2000 },
    maxSize: { width: 2600, depth: 550, height: 2800 },
    clearance: { front: 800 },
    tags: ['玄关柜', '鞋柜', '顶天立地柜', '入户', 'entry cabinet'],
    description: '顶天立地全高玄关收纳柜，含底部悬空换鞋踢脚、下部鞋柜门、中部内凹钥匙包格及上部高门。',
    build: (ctx) =>
      buildCabinetFallback(ctx, {
        bodyRole: 'cabinet',
        kickH: 150,
        leds: [
          { zone: 'cabinet_under', facing: 'down', yFrac: 0.48, zFrac: 0.72 },
          { zone: 'cabinet_under', facing: 'down', yFrac: 0.06, zFrac: 0.85 },
        ],
      }),
  },

  // 15. 矩形地毯
  {
    id: 'rug_rect',
    nameZh: '矩形地毯',
    nameEn: 'Rectangular Area Rug',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 2400, depth: 1600, height: 14 },
    minSize: { width: 1000, depth: 800, height: 6 },
    maxSize: { width: 4500, depth: 3500, height: 30 },
    ignoreFloorCollision: true,
    tags: ['地毯', '矩形地毯', '软装', '客厅', 'area rug'],
    description: '超薄阶梯倒边织物矩形地毯，免地面碰撞校验，用于客厅茶几区与餐厅边界限定。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const baseH = h * 0.42;
      const topH = h - baseH;
      const inset = clamp(Math.min(w, d) * 0.012, 10, 24);

      g.add(
        makeBoxPart({
          w,
          h: baseH,
          d,
          y: baseH * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeBoxPart({
          w: Math.max(80, w - inset),
          h: topH,
          d: Math.max(80, d - inset),
          y: baseH + topH * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return g;
    },
  },

  // 16. 圆形/有机地毯
  {
    id: 'rug_round',
    nameZh: '圆形地毯',
    nameEn: 'Round Area Rug',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 2000, depth: 2000, height: 14 },
    minSize: { width: 900, depth: 900, height: 6 },
    maxSize: { width: 3800, depth: 3800, height: 30 },
    ignoreFloorCollision: true,
    tags: ['圆形地毯', '地毯', '软装', '客厅', 'round rug'],
    description: '24 分段低多边形超薄圆形软装地毯，含微台阶织边层次。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const rx = w * 0.5;
      const rz = d * 0.5;
      const rBase = Math.min(rx, rz);
      const scaleX = rx / rBase;
      const scaleZ = rz / rBase;
      const baseH = h * 0.42;
      const topH = h - baseH;

      const baseMesh = makeCylinderPart({
        radiusTop: rBase,
        radiusBottom: rBase,
        height: baseH,
        radialSegments: 24,
        y: baseH * 0.5,
        role: 'furnitureAccent',
        materials,
        edges,
        subtleEdges: true,
      });
      baseMesh.scale.set(scaleX, 1, scaleZ);
      g.add(baseMesh);

      const topMesh = makeCylinderPart({
        radiusTop: Math.max(40, rBase - 10),
        radiusBottom: Math.max(40, rBase - 6),
        height: topH,
        radialSegments: 24,
        y: baseH + topH * 0.5,
        role: 'furnitureAccent',
        materials,
        edges,
        subtleEdges: true,
      });
      topMesh.scale.set(scaleX, 1, scaleZ);
      g.add(topMesh);

      return g;
    },
  },

  // 17. Q版室内景观云朵绿植槽
  {
    id: 'indoor_planter',
    nameZh: '室内景观绿植槽',
    nameEn: 'Architectural Indoor Planter',
    category: 'decor',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 900, depth: 900, height: 1800 },
    minSize: { width: 550, depth: 550, height: 1100 },
    maxSize: { width: 1600, depth: 1600, height: 2600 },
    clearance: { front: 250, back: 250, left: 250, right: 250 },
    tags: ['景观绿植槽', '室内绿植', '植物', '装饰', 'indoor planter'],
    description: 'Q版圆润弧角花池槽配鹅卵石覆层、柔和弯曲渐变树干与棉花糖云朵树冠。',
    build: (ctx) => buildPlantFallback(ctx, 'stoneCounter'),
  },

  // 18. Q版云朵落地盆栽
  {
    id: 'potted_plant',
    nameZh: '落地盆栽',
    nameEn: 'Floor Potted Plant',
    category: 'decor',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 420, depth: 420, height: 1250 },
    minSize: { width: 260, depth: 260, height: 700 },
    maxSize: { width: 750, depth: 750, height: 2000 },
    clearance: { front: 150, back: 150, left: 150, right: 150 },
    tags: ['盆栽', '落地绿植', '植物', '装饰', 'potted plant'],
    description: 'Q版胖肚陶瓷落地盆栽，配圆润托盘花盆、柔和弯曲枝干与 3 团蓬松棉花糖云朵树冠。',
    build: (ctx) => buildPlantFallback(ctx, 'sanitaryCeramic'),
  },

  // 19. 玄关端景艺术台
  {
    id: 'art_pedestal',
    nameZh: '玄关端景艺术台',
    nameEn: 'Entry Art Pedestal',
    category: 'entry',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 550, depth: 450, height: 920 },
    minSize: { width: 360, depth: 320, height: 700 },
    maxSize: { width: 1000, depth: 700, height: 1200 },
    clearance: { front: 450 },
    tags: ['端景台', '玄关台', '艺术品底座', '玄关', 'art pedestal'],
    description: '雕塑感玄关端景底座台柱，顶面陈列抽象低多边形白模花瓶与几何雕塑摆件。',
    build: (ctx) =>
      buildCabinetFallback(ctx, {
        pivotZ: 'center',
        bodyRole: 'stoneCounter',
        kickH: 50,
        leds: [
          { zone: 'cabinet_under', facing: 'down', yFrac: 0.96, zFrac: 0.5 },
          { zone: 'cabinet_under', facing: 'down', yFrac: 0.05, zFrac: 0.5 },
          { zone: 'cabinet_under', facing: 'front', yFrac: 0.52, zFrac: 0.85, xFrac: -0.4, vertical: true },
          { zone: 'cabinet_under', facing: 'front', yFrac: 0.52, zFrac: 0.85, xFrac: 0.4, vertical: true },
        ],
      }),
  },

  // 20. 墙面装饰画框
  {
    id: 'artwork_frame',
    nameZh: '墙面装饰画框',
    nameEn: 'Wall Artwork Frame',
    category: 'decor',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 800, depth: 35, height: 1000 },
    minSize: { width: 350, depth: 20, height: 400 },
    maxSize: { width: 1800, depth: 80, height: 1800 },
    defaultElevationKey: 'ergonomics.artworkCenterHeight',
    defaultElevationMm: 1500,
    tags: ['装饰画', '墙面画框', '挂画', '装饰', 'artwork frame'],
    description: '画廊级内凹外框装饰画，含立面边框、内嵌卡纸留白框与建筑浮雕画芯。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const frameW = clamp(Math.min(w, h) * 0.032, 16, 32);
      const matW = clamp(Math.min(w, h) * 0.085, 36, 90);
      const backD = clamp(d * 0.28, 6, 12);
      const matD = clamp(d * 0.24, 5, 10);

      // 背面安装背板
      g.add(
        makeBoxPart({
          w: Math.max(40, w - 6),
          h: Math.max(40, h - 6),
          d: backD,
          z: backD * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 四周边框条（完整厚度 d，形成真实内凹画廊框）
      const innerH = Math.max(40, h - 2 * frameW);
      for (const sy of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w,
            h: frameW,
            d,
            y: sy * (h * 0.5 - frameW * 0.5),
            z: d * 0.5,
            role: 'woodLight',
            materials,
            edges,
          })
        );
      }
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: frameW,
            h: innerH,
            d,
            x: sx * (w * 0.5 - frameW * 0.5),
            z: d * 0.5,
            role: 'woodLight',
            materials,
            edges,
          })
        );
      }

      // 内嵌哑光卡纸框与微沉画芯
      const matOuterW = Math.max(30, w - 2 * frameW);
      const matOuterH = innerH;
      const matZ = backD + matD * 0.5;
      if (matOuterW > matW * 2.4 && matOuterH > matW * 2.4) {
        const artW = matOuterW - 2 * matW;
        const artH = matOuterH - 2 * matW;
        for (const sy of [-1, 1] as const) {
          g.add(
            makeBoxPart({
              w: matOuterW,
              h: matW,
              d: matD,
              y: sy * (matOuterH * 0.5 - matW * 0.5),
              z: matZ,
              role: 'furniture',
              materials,
              edges,
              subtleEdges: true,
            })
          );
        }
        for (const sx of [-1, 1] as const) {
          g.add(
            makeBoxPart({
              w: matW,
              h: artH,
              d: matD,
              x: sx * (matOuterW * 0.5 - matW * 0.5),
              z: matZ,
              role: 'furniture',
              materials,
              edges,
              subtleEdges: true,
            })
          );
        }

        // 画芯底面与极简建筑浮雕几何纹样
        const canvasD = Math.max(2, matD * 0.4);
        const canvasZ = backD + canvasD * 0.5;
        g.add(
          makeBoxPart({
            w: artW,
            h: artH,
            d: canvasD,
            z: canvasZ,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
          })
        );

        const reliefD = Math.max(2, matD * 0.35);
        g.add(
          makeBoxPart({
            w: artW * 0.42,
            h: artH * 0.54,
            d: reliefD,
            x: -artW * 0.14,
            y: artH * 0.06,
            z: backD + canvasD + reliefD * 0.5,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        g.add(
          makeCylinderPart({
            radiusTop: Math.min(artW, artH) * 0.18,
            radiusBottom: Math.min(artW, artH) * 0.18,
            height: reliefD,
            radialSegments: 16,
            x: artW * 0.16,
            y: -artH * 0.14,
            z: backD + canvasD + reliefD * 0.5,
            rotX: Math.PI / 2,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      } else {
        g.add(
          makeBoxPart({
            w: matOuterW,
            h: matOuterH,
            d: matD,
            z: matZ,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      return g;
    },
  },

  {
    id: 'dining_table_round',
    nameZh: '圆形餐桌',
    nameEn: 'Round Dining Table',
    category: 'dining',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1350, depth: 1350, height: 750 },
    minSize: { width: 900, depth: 900, height: 680 },
    maxSize: { width: 2000, depth: 2000, height: 820 },
    clearance: { front: 750, back: 750, left: 750, right: 750 },
    tags: ['圆餐桌', '圆形餐桌', '大圆桌', '转盘餐桌', 'round dining table', 'dining table round'],
    description: '现代岩板雕塑底座圆餐桌，配斜边微倒角圆形石材桌面、中心微凸转盘及罗马柱比例实木/石材收腰墩柱底座。',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round', topRole: 'stoneCounter' }),
  },

  {
    id: 'floor_lamp',
    nameZh: '极简落地灯',
    nameEn: 'Minimalist Floor Lamp',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 380, depth: 380, height: 1620 },
    minSize: { width: 260, depth: 260, height: 1200 },
    maxSize: { width: 650, depth: 650, height: 2100 },
    tags: ['落地灯', '客厅落地灯', '角几灯', '立式灯', '阅读灯', 'floor lamp', 'standing lamp'],
    description: '设计师级哑光落地灯白模，含厚重洞石圆柱底座、纤细香槟金属立杆、微前探悬臂及暖柔布艺锥形灯罩',
    build: (ctx) => buildApplianceFallback(ctx, 'floor_lamp'),
  },

  {
    id: 'tea_table',
    nameZh: '禅意功夫茶台',
    nameEn: 'Zen Tea Table',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1800, depth: 850, height: 720 },
    minSize: { width: 1200, depth: 650, height: 420 },
    maxSize: { width: 2800, depth: 1200, height: 780 },
    clearance: { front: 650, back: 650, left: 500, right: 500 },
    tags: ['茶台', '茶桌', '功夫茶桌', '泡茶桌', '禅意茶桌', 'tea table', 'gongfu tea table'],
    description: '新中式实木大板禅意功夫茶台，含厚实整木桌面、块面墩柱式桌腿与横拉枨、下沉乌金石茶盘位与茶壶茶杯白模点缀',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'woodWalnut', legRole: 'woodWalnut' }),
  },

  {
    id: 'shoe_bench',
    nameZh: '入户换鞋凳',
    nameEn: 'Entryway Shoe Bench',
    category: 'entry',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 950, depth: 400, height: 450 },
    minSize: { width: 600, depth: 320, height: 380 },
    maxSize: { width: 1600, depth: 500, height: 540 },
    clearance: { front: 500 },
    tags: ['换鞋凳', '穿鞋凳', '玄关凳', '玄关长凳', 'shoe bench', 'entry bench', 'entryway bench'],
    description: '玄关贴墙原木软包换鞋凳，含四条实木支撑腿、底部镂空放鞋格栅层板与微倒角软包坐垫',
    build: (ctx) => buildChairFallback(ctx, { style: 'bench', pivotZ: 'back', seatRole: 'sofaFabric', legRole: 'woodLight' }),
  },
];

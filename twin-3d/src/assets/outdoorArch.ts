import * as THREE from 'three';
import { clamp, makeBoxPart, makeCylinderPart, mm } from '../core/geometryUtils';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import {
  buildPlantFallback,
  buildSofaFallback,
  buildTableFallback,
} from './parametricPlaceholder';

/** 沿两点在 XZ 平面与 Y 轴上构建一段倾斜栏杆或斜梁 */
function makeSlopedBeamPart(opts: {
  start: [number, number, number];
  end: [number, number, number];
  w: number;
  h: number;
  role: 'furniture' | 'furnitureAccent' | 'woodLight' | 'metal';
  materials: AssetBuildContext['materials'];
  edges: boolean;
  subtleEdges?: boolean;
  radiusMm?: number;
}): THREE.Mesh {
  const dx = opts.end[0] - opts.start[0];
  const dy = opts.end[1] - opts.start[1];
  const dz = opts.end[2] - opts.start[2];
  const len = Math.max(20, Math.hypot(dx, dy, dz));
  const horiz = Math.max(1e-3, Math.hypot(dx, dz));
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(dy, horiz);

  const holder = makeBoxPart({
    w: opts.w,
    h: opts.h,
    d: len,
    x: (opts.start[0] + opts.end[0]) * 0.5,
    y: (opts.start[1] + opts.end[1]) * 0.5,
    z: (opts.start[2] + opts.end[2]) * 0.5,
    role: opts.role,
    materials: opts.materials,
    edges: opts.edges,
    subtleEdges: opts.subtleEdges,
    radiusMm: opts.radiusMm,
  });
  holder.rotation.order = 'YXZ';
  holder.rotation.y = yaw;
  holder.rotation.x = -pitch;
  return holder;
}

/** 构造单段直跑楼梯踏步与两侧斜梁/栏杆（底部落在 y=minY，从 zStart 升向 zEnd） */
function addStairFlight(
  group: THREE.Group,
  opts: {
    widthMm: number;
    xCenter: number;
    zStart: number;
    zEnd: number;
    yStart: number;
    yEnd: number;
    stepCount: number;
    materials: AssetBuildContext['materials'];
    edges: boolean;
    addLeftRail?: boolean;
    addRightRail?: boolean;
    railHeightMm?: number;
    maxTopYMm?: number;
  }
): void {
  const { widthMm, xCenter, zStart, zEnd, yStart, yEnd, stepCount, materials, edges } = opts;
  const totalRise = yEnd - yStart;
  const totalRun = zEnd - zStart;
  const dirZ = totalRun >= 0 ? 1 : -1;
  const absRun = Math.abs(totalRun);
  const stepH = totalRise / stepCount;
  const stepD = absRun / stepCount;
  const treadT = clamp(stepH * 0.22, 24, 42);
  const nosing = clamp(stepD * 0.08, 12, 22);
  const bodyW = Math.max(180, widthMm - 44);

  for (let i = 0; i < stepCount; i++) {
    const riserBottom = yStart + i * stepH;
    const riserTop = yStart + (i + 1) * stepH;
    const zCenter = zStart + dirZ * (i + 0.5) * stepD;
    // 实心白模阶梯斜板底厚（从下层斜底面到踏面下方），视觉干净且保证最底层直接落至 yStart
    const supportBottom = i === 0 ? yStart : Math.max(yStart, riserBottom - stepH * 0.55);
    const bodyTop = riserTop - treadT;
    const bodyH = Math.max(18, bodyTop - supportBottom);

    group.add(
      makeBoxPart({
        w: bodyW,
        h: bodyH,
        d: stepD,
        x: xCenter,
        y: supportBottom + bodyH * 0.5,
        z: zCenter,
        role: 'furniture',
        materials,
        edges,
        subtleEdges: true,
      })
    );

    // 温润原木出挑踏面板
    group.add(
      makeBoxPart({
        w: widthMm - 16,
        h: treadT,
        d: stepD + nosing,
        x: xCenter,
        y: riserTop - treadT * 0.5,
        z: zCenter - dirZ * (nosing * 0.35),
        role: 'woodLight',
        materials,
        edges,
        radiusMm: 6,
      })
    );
  }

  // 两侧极简金属立柱 + 倾斜连续扶手（扶手收尾与顶柱严格收束在 maxTopYMm 层高上限内）
  const railBeamH = 28;
  const railH = opts.railHeightMm ?? clamp(totalRise * 0.29, 560, 720);
  const railCapY =
    opts.maxTopYMm !== undefined ? opts.maxTopYMm - railBeamH * 0.6 : Number.POSITIVE_INFINITY;
  const sides: number[] = [];
  if (opts.addLeftRail !== false) sides.push(-1);
  if (opts.addRightRail !== false) sides.push(1);

  for (const sx of sides) {
    const rx = xCenter + sx * (widthMm * 0.5 - 24);
    const postPositions = [0, Math.floor(stepCount * 0.5), stepCount - 1];
    for (const idx of postPositions) {
      const pyBottom = yStart + (idx + 0.85) * stepH;
      const postTopY = Math.min(pyBottom + railH, railCapY);
      const postH = Math.max(80, postTopY - pyBottom);
      const pz = zStart + dirZ * (idx + 0.5) * stepD;
      group.add(
        makeCylinderPart({
          radiusTop: 12,
          radiusBottom: 12,
          height: postH,
          radialSegments: 10,
          x: rx,
          y: pyBottom + postH * 0.5,
          z: pz,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
    }

    const railStartY = Math.min(yStart + stepH * 0.85 + railH, railCapY);
    const railEndY = Math.min(yEnd - stepH * 0.15 + railH, railCapY);
    group.add(
      makeSlopedBeamPart({
        start: [rx, railStartY, zStart + dirZ * stepD * 0.5],
        end: [rx, railEndY, zEnd - dirZ * stepD * 0.5],
        w: 34,
        h: railBeamH,
        role: 'metal',
        materials,
        edges,
        subtleEdges: true,
        radiusMm: 8,
      })
    );
  }
}

export const OUTDOOR_ARCH_ASSETS: AssetDefinition[] = [
  // 1. 直跑楼梯
  {
    id: 'staircase_straight',
    nameZh: '直跑楼梯',
    nameEn: 'Straight Staircase',
    category: 'architectural',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1050, depth: 3200, height: 2800 },
    minSize: { width: 750, depth: 1800, height: 1400 },
    maxSize: { width: 1800, depth: 5500, height: 4200 },
    tags: ['楼梯', '直跑楼梯', '单跑楼梯', '楼梯间', 'staircase', 'stairs', 'straight stairs'],
    description: '建筑展览级直跑白模楼梯，含斜承托阶梯结构、原木微挑踏步板及双侧极简金属栏杆扶手。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      // 单层白模将扶手收尾一并计入层高 h（2800mm 下踏步至 2100mm + 672mm 扶手，总包围盒严格 <= 2.80m 不穿顶）
      const railH = clamp(h * 0.24, 480, 680);
      const stairTopY = Math.max(h * 0.62, h - railH - 28);
      const stepCount = clamp(Math.round(stairTopY / 175), 8, 18);
      addStairFlight(g, {
        widthMm: w,
        xCenter: 0,
        zStart: -d * 0.5,
        zEnd: d * 0.5,
        yStart: 0,
        yEnd: stairTopY,
        stepCount,
        materials,
        edges,
        railHeightMm: railH,
        maxTopYMm: h,
      });
      return g;
    },
  },

  // 2. U型双跑楼梯
  {
    id: 'staircase_u_shape',
    nameZh: 'U型双跑楼梯',
    nameEn: 'U-Shaped Staircase',
    category: 'architectural',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 2200, depth: 3000, height: 2800 },
    minSize: { width: 1600, depth: 2000, height: 1600 },
    maxSize: { width: 3600, depth: 4800, height: 4200 },
    tags: ['U型楼梯', '双跑楼梯', '折返楼梯', '楼梯间', 'u-shaped stairs', 'staircase'],
    description: '标准双跑折返白模楼梯，含上下两跑对称原木踏步、半层转折休息平台、中分楼梯井隔墙与极简扶手。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const railH = clamp(h * 0.24, 480, 680);
      const stairTopY = Math.max(h * 0.62, h - railH - 28);
      const wellGap = clamp(w * 0.08, 90, 220);
      const flightW = Math.max(420, (w - wellGap) * 0.5);
      const landingD = clamp(d * 0.34, 720, 1200);
      const landingY = stairTopY * 0.5;
      const landingSlabH = clamp(stairTopY * 0.065, 100, 150);
      const flightZEnd = d * 0.5 - landingD;
      const flightZStart = -d * 0.5;
      const flightX = wellGap * 0.5 + flightW * 0.5;
      const perFlightSteps = clamp(Math.round(landingY / 175), 5, 11);

      // 休息平台板及下方建筑立柱支墩（确保最小包围盒接地）
      g.add(
        makeBoxPart({
          w,
          h: landingSlabH,
          d: landingD,
          x: 0,
          y: landingY - landingSlabH * 0.5,
          z: d * 0.5 - landingD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w: w * 0.88,
          h: 16,
          d: landingD - 24,
          x: 0,
          y: landingY + 8,
          z: d * 0.5 - landingD * 0.5,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: 110,
            h: Math.max(100, landingY - landingSlabH),
            d: 110,
            x: sx * (w * 0.5 - 65),
            y: (landingY - landingSlabH) * 0.5,
            z: d * 0.5 - 65,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 下跑：左侧从 -d/2 升向休息平台
      addStairFlight(g, {
        widthMm: flightW,
        xCenter: -flightX,
        zStart: flightZStart,
        zEnd: flightZEnd,
        yStart: 0,
        yEnd: landingY,
        stepCount: perFlightSteps,
        materials,
        edges,
        railHeightMm: railH,
        maxTopYMm: h,
      });

      // 上跑：右侧从休息平台折返升向 -d/2（顶部扶手收尾严格不超 h）
      addStairFlight(g, {
        widthMm: flightW,
        xCenter: flightX,
        zStart: flightZEnd,
        zEnd: flightZStart,
        yStart: landingY,
        yEnd: stairTopY,
        stepCount: perFlightSteps,
        materials,
        edges,
        railHeightMm: railH,
        maxTopYMm: h,
      });

      // 中央楼梯井矮隔墙
      const wellWallH = Math.min(h - 40, landingY + railH);
      g.add(
        makeBoxPart({
          w: Math.max(40, wellGap - 24),
          h: wellWallH,
          d: Math.max(200, flightZEnd - flightZStart - 80),
          x: 0,
          y: wellWallH * 0.5,
          z: (flightZStart + flightZEnd) * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 休息平台后缘防护栏杆
      const backRailTop = Math.min(landingY + railH, h - 20);
      const backRailH = Math.max(120, backRailTop - landingY);
      const backZ = d * 0.5 - 24;
      for (const px of [-w * 0.45, 0, w * 0.45]) {
        g.add(
          makeCylinderPart({
            radiusTop: 12,
            radiusBottom: 12,
            height: backRailH,
            radialSegments: 10,
            x: px,
            y: landingY + backRailH * 0.5,
            z: backZ,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }
      g.add(
        makeBoxPart({
          w: w - 40,
          h: 28,
          d: 34,
          x: 0,
          y: backRailTop,
          z: backZ,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
          radiusMm: 8,
        })
      );

      return g;
    },
  },

  // 3. 庭院格栅廊架（跳过地面碰撞，便于廊架下方自由摆放大桌椅）
  {
    id: 'pergola_slatted',
    nameZh: '庭院格栅廊架',
    nameEn: 'Slatted Courtyard Pergola',
    category: 'balcony',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 3400, depth: 2800, height: 2550 },
    minSize: { width: 1800, depth: 1600, height: 2100 },
    maxSize: { width: 6500, depth: 5500, height: 3400 },
    ignoreFloorCollision: true,
    tags: ['廊架', '凉亭', '花架', '葡萄架', '庭院棚架', '户外遮阳', 'pergola', 'gazebo', 'trellis'],
    description: '现代极简庭院格栅凉亭廊架，四根哑光金属立柱配外框大梁与顶部木质格栅遮阳椽条（不阻碍下方摆放户外桌椅）。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const colSize = clamp(Math.min(w, d) * 0.036, 80, 120);
      const beamH = clamp(h * 0.06, 120, 165);
      const colH = Math.max(1200, h - beamH);
      const insetX = colSize * 0.5 + 16;
      const insetZ = colSize * 0.5 + 16;

      // 四角落地金属立柱 + 柱脚法兰板
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const cx = sx * (w * 0.5 - insetX);
          const cz = sz * (d * 0.5 - insetZ);
          g.add(
            makeBoxPart({
              w: colSize + 44,
              h: 18,
              d: colSize + 44,
              x: cx,
              y: 9,
              z: cz,
              role: 'furnitureAccent',
              materials,
              edges,
              subtleEdges: true,
            })
          );
          g.add(
            makeBoxPart({
              w: colSize,
              h: colH,
              d: colSize,
              x: cx,
              y: colH * 0.5,
              z: cz,
              role: 'metal',
              materials,
              edges,
            })
          );
        }
      }

      // 顶部四周环形圈梁
      const beamY = h - beamH * 0.5;
      for (const sz of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w,
            h: beamH,
            d: colSize * 0.9,
            x: 0,
            y: beamY,
            z: sz * (d * 0.5 - insetZ),
            role: 'furnitureAccent',
            materials,
            edges,
          })
        );
      }
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: colSize * 0.9,
            h: beamH,
            d: Math.max(100, d - insetZ * 2),
            x: sx * (w * 0.5 - insetX),
            y: beamY,
            z: 0,
            role: 'furnitureAccent',
            materials,
            edges,
          })
        );
      }

      // 顶部通风木格栅条
      const innerW = Math.max(200, w - insetX * 2 - colSize * 0.5);
      const innerD = Math.max(200, d - insetZ * 2 - colSize);
      const slatCount = clamp(Math.floor(innerD / 240), 5, 22);
      const stepZ = innerD / (slatCount + 1);
      for (let i = 1; i <= slatCount; i++) {
        g.add(
          makeBoxPart({
            w: innerW,
            h: clamp(beamH * 0.62, 56, 95),
            d: 36,
            x: 0,
            y: beamY + 12,
            z: -innerD * 0.5 + i * stepZ,
            role: 'woodLight',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      return g;
    },
  },

  // 4. 庭院景观树
  {
    id: 'courtyard_tree',
    nameZh: '庭院景观树',
    nameEn: 'Courtyard Landscape Tree',
    category: 'balcony',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1800, depth: 1800, height: 2600 },
    minSize: { width: 900, depth: 900, height: 1400 },
    maxSize: { width: 4000, depth: 4000, height: 4800 },
    tags: ['庭院树', '景观树', '乔木', '大树', '庭院绿植', 'garden tree', 'courtyard tree', 'tree'],
    description: '雕塑感庭院白模乔木，含石材树池边框、多分支自然弯曲主干与舒展云团式鼠尾草绿叶冠。',
    build: (ctx) => buildPlantFallback(ctx, 'stoneCounter'),
  },

  // 5. 庭院户外圆桌
  {
    id: 'outdoor_table_round',
    nameZh: '庭院休闲圆桌',
    nameEn: 'Outdoor Round Patio Table',
    category: 'balcony',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1100, depth: 1100, height: 730 },
    minSize: { width: 700, depth: 700, height: 550 },
    maxSize: { width: 1600, depth: 1600, height: 820 },
    clearance: { front: 600, back: 600, left: 600, right: 600 },
    tags: ['户外圆桌', '庭院圆桌', '户外餐桌', '休闲圆桌', '阳台桌', 'outdoor table', 'patio table'],
    description: '极简户外庭院石材与柚木拼配休闲圆桌，含微斜边圆形桌面、4 条外倾实木桌腿与金属底部拉结圈。',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round', topRole: 'stoneCounter', legRole: 'woodWalnut' }),
  },

  // 6. 户外休闲躺椅
  {
    id: 'patio_lounge_chair',
    nameZh: '户外休闲躺椅',
    nameEn: 'Patio Lounge Chair',
    category: 'balcony',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 760, depth: 1650, height: 780 },
    minSize: { width: 620, depth: 1100, height: 650 },
    maxSize: { width: 1000, depth: 2100, height: 950 },
    clearance: { front: 500, left: 400, right: 400 },
    tags: ['户外躺椅', '休闲躺椅', '庭院椅', '沙滩椅', '晒太阳椅', 'lounge chair', 'patio chair', 'sun lounger'],
    description: '庭院度假感户外柚木休闲躺椅，含落地支脚框、厚软防水布艺坐垫、斜靠椅背垫及头枕靠包。',
    build: (ctx) => buildSofaFallback(ctx, { pivotZ: 'center', style: 'lounge', fabricRole: 'sofaFabric', legRole: 'woodWalnut' }),
  },

  // 7. 户外 6 人防腐木长餐桌（露台 / 庭院）
  {
    id: 'outdoor_dining_table',
    nameZh: '户外防腐木餐桌',
    nameEn: 'Outdoor Teak Dining Table',
    category: 'balcony',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 2000, depth: 960, height: 750 },
    minSize: { width: 1400, depth: 800, height: 700 },
    maxSize: { width: 2800, depth: 1200, height: 800 },
    clearance: { front: 750, back: 750, left: 650, right: 650 },
    tags: ['户外餐桌', '露台餐桌', '庭院餐桌', '防腐木餐桌', '餐桌', '桌子', 'outdoor dining table'],
    description: '户外 6 人防腐柚木条纹桌面与哑光深炭铝脚长餐桌，自带排水拼缝与纤薄围裙骨架。',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'woodWalnut', legRole: 'metal' }),
  },

  // 8. 户外圆弧休闲扶手椅（露台咖啡区）
  {
    id: 'outdoor_armchair',
    nameZh: '户外休闲扶手椅',
    nameEn: 'Outdoor Lounge Armchair',
    category: 'balcony',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 760, depth: 760, height: 760 },
    minSize: { width: 620, depth: 620, height: 660 },
    maxSize: { width: 960, depth: 960, height: 880 },
    clearance: { front: 500 },
    tags: ['户外椅', '户外扶手椅', '露台休闲椅', '椅子', 'outdoor armchair', 'patio chair'],
    description: '现代别墅露台编藤弧背休闲扶手椅，含实木高脚框架、半包格栅弧背与饱满防水软垫。',
    build: (ctx) => buildSofaFallback(ctx, { pivotZ: 'center', style: 'armchair', fabricRole: 'sofaFabric', legRole: 'woodWalnut' }),
  },

  // 9. 现代新能源流线轿跑（升级流线曲面车身 + 全景黑化天幕 + 前后贯穿 LED 灯组 + 四独立旋转轮组 + 充电口锚点）
  {
    id: 'car_sedan',
    nameZh: '新能源智能轿跑',
    nameEn: 'Smart Electric Fastback Coupe',
    category: 'architectural',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1920, depth: 4860, height: 1440 },
    minSize: { width: 1650, depth: 3800, height: 1280 },
    maxSize: { width: 2200, depth: 5400, height: 1850 },
    tags: [
      '汽车',
      '轿车',
      '电车',
      '新能源车',
      '轿跑',
      '小汽车',
      '车辆',
      '家用车',
      '车库汽车',
      'car',
      'sedan',
      'ev',
      'suv',
      'vehicle',
      'automobile',
    ],
    description:
      '现代新能源流线轿跑，含低趴俯冲流线曲面车身、倾斜前风挡与全景黑化天幕、前后贯穿式 LED 发光灯组、四独立轮拱可旋转轮毂与侧翼子板充电口锚点。',
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials, params } = ctx;
      const g = new THREE.Group();
      g.name = 'car_sedan_root';
      const wM = mm(w);
      const dM = mm(d);
      const hM = mm(h);
      const bodyHex =
        typeof params?.bodyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(params.bodyColor)
          ? Number.parseInt(params.bodyColor.slice(1), 16)
          : 0xe3dfd6;

      const bodyPaintMat = new THREE.MeshPhysicalMaterial({
        color: bodyHex,
        roughness: 0.24,
        metalness: 0.38,
        clearcoat: 0.9,
        clearcoatRoughness: 0.1,
        envMapIntensity: 1.32,
      });
      const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x1a1c21, roughness: 0.42, metalness: 0.26 });
      const canopyGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0x0e1117,
        roughness: 0.06,
        metalness: 0.2,
        clearcoat: 0.96,
        clearcoatRoughness: 0.05,
      });
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x18191d, roughness: 0.78, metalness: 0.06 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8c5be, roughness: 0.2, metalness: 0.88 });
      const headlightMaterial = new THREE.MeshStandardMaterial({
        color: 0xeaf6ff,
        emissive: 0xdff6ff,
        emissiveIntensity: 0.25,
        roughness: 0.12,
        metalness: 0.1,
      });
      const taillightMaterial = new THREE.MeshStandardMaterial({
        color: 0x991b1b,
        emissive: 0xf43f5e,
        emissiveIntensity: 0.22,
        roughness: 0.16,
        metalness: 0.12,
      });

      const wheelR = mm(clamp(h * 0.235, 290, 365));
      const tireW = mm(clamp(w * 0.128, 215, 265));
      const axleZ = dM * 0.302;
      const wheelX = wM * 0.5 - tireW * 0.5 - 0.018;
      const groundClear = Math.max(0.125, wheelR * 0.42);
      const beltY = hM * 0.58;
      const halfL = dM * 0.5;
      const bodyHalfW = wM * 0.465;
      const cabinBaseY = beltY * 0.92;
      const cabinWidth = wM * 0.76;

      const addDyn = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, name?: string) => {
        const m = new THREE.Mesh(geo, mat);
        if (name) m.name = name;
        m.position.set(x, y, z);
        m.castShadow = true;
        m.receiveShadow = true;
        m.userData.isDynamicPart = true;
        g.add(m);
        return m;
      };

      addDyn(new THREE.BoxGeometry(bodyHalfW * 2, beltY - groundClear, dM - 0.06), bodyPaintMat, 0, groundClear + (beltY - groundClear) * 0.5, 0, 'car_body_shell');
      addDyn(new THREE.BoxGeometry(cabinWidth, hM - cabinBaseY, dM * 0.52), canopyGlassMat, 0, cabinBaseY + (hM - cabinBaseY) * 0.5, -dM * 0.06, 'car_canopy_glass');
      const headlightMesh = addDyn(new THREE.BoxGeometry(wM * 0.8, 0.042, 0.036), headlightMaterial, 0, hM * 0.44, halfL - 0.015, 'car_headlight_bar');
      const taillightMesh = addDyn(new THREE.BoxGeometry(wM * 0.82, 0.038, 0.034), taillightMaterial, 0, hM * 0.52, -halfL + 0.012, 'car_taillight_bar');

      const wheelMeshes: THREE.Group[] = [];
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const wp = new THREE.Group();
          wp.name = `car_wheel_${sx > 0 ? 'L' : 'R'}_${sz > 0 ? 'F' : 'R'}`;
          wp.position.set(sx * wheelX, wheelR, sz * axleZ);
          const tire = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, tireW, 14), tireMat);
          tire.rotation.z = Math.PI * 0.5;
          tire.castShadow = true;
          tire.userData.isDynamicPart = true;
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.64, wheelR * 0.64, tireW + 0.014, 12), rimMat);
          rim.rotation.z = Math.PI * 0.5;
          rim.userData.isDynamicPart = true;
          wp.add(tire, rim);
          g.add(wp);
          wheelMeshes.push(wp);
        }
      }

      const portSideSign = params?.chargePortSide === 'right' ? -1 : 1;
      const chargePortLocal = new THREE.Vector3(portSideSign * (bodyHalfW + 0.012), beltY * 0.86, -dM * 0.27);
      addDyn(new THREE.BoxGeometry(0.014, 0.12, 0.14), darkTrimMat, chargePortLocal.x, chargePortLocal.y, chargePortLocal.z, 'car_charge_port_flap');

      g.userData.wheelMeshes = wheelMeshes;
      g.userData.wheelRadiusM = wheelR;
      g.userData.headlightMesh = headlightMesh;
      g.userData.taillightMesh = taillightMesh;
      g.userData.headlightMaterial = headlightMaterial;
      g.userData.taillightMaterial = taillightMaterial;
      g.userData.chargePortLocal = chargePortLocal;
      g.userData.cabinCenterLocal = new THREE.Vector3(0, (cabinBaseY + hM) * 0.5, -dM * 0.08);
      g.userData.cabinSizeM = { w: cabinWidth, h: hM - cabinBaseY, d: dM * 0.52 };
      g.userData.ownedMaterials = [bodyPaintMat, darkTrimMat, canopyGlassMat, tireMat, rimMat, headlightMaterial, taillightMaterial];
      void materials;
      return g;
    },
  },
];

import * as THREE from 'three';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import {
  clamp,
  makeBoxPart,
  makeCylinderPart,
  mm,
} from '../core/geometryUtils';
import {
  addBoundedCloudCluster,
  addOrganicCurvedTrunk,
  addSplayedLeg,
} from './livingDining';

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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const minR = Math.min(w, d);
      const pitR = clamp(minR * 0.25, 240, 440);
      const pitH = clamp(h * 0.045, 70, 120);

      // 圆形树池石材护边 + 植土丘
      g.add(
        makeCylinderPart({
          radiusTop: pitR,
          radiusBottom: pitR * 1.06,
          height: pitH,
          radialSegments: 24,
          y: pitH * 0.5,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeCylinderPart({
          radiusTop: pitR * 0.84,
          radiusBottom: pitR * 0.84,
          height: pitH + 14,
          radialSegments: 20,
          y: (pitH + 14) * 0.5,
          role: 'furnitureAccent',
          materials,
          edges: false,
        })
      );

      // 主干与三条自然分叉枝干
      const rTrunk = clamp(minR * 0.036, 26, 65);
      const trunkStartY = Math.max(0, pitH * 0.7);
      addOrganicCurvedTrunk(g, {
        p0: [0, trunkStartY, 0],
        p1: [-w * 0.04, h * 0.34, d * 0.03],
        p2: [w * 0.02, h * 0.68, -d * 0.02],
        rBot: rTrunk,
        rTop: rTrunk * 0.42,
        materials,
        edges,
      });
      addOrganicCurvedTrunk(g, {
        p0: [-w * 0.015, h * 0.36, d * 0.01],
        p1: [-w * 0.14, h * 0.5, d * 0.1],
        p2: [-w * 0.22, h * 0.62, d * 0.14],
        rBot: rTrunk * 0.62,
        rTop: rTrunk * 0.3,
        materials,
        edges,
      });
      addOrganicCurvedTrunk(g, {
        p0: [w * 0.01, h * 0.42, -d * 0.01],
        p1: [w * 0.15, h * 0.54, -d * 0.08],
        p2: [w * 0.22, h * 0.66, -d * 0.14],
        rBot: rTrunk * 0.58,
        rTop: rTrunk * 0.28,
        materials,
        edges,
      });
      addOrganicCurvedTrunk(g, {
        p0: [0, h * 0.44, d * 0.02],
        p1: [w * 0.04, h * 0.56, -d * 0.16],
        p2: [w * 0.06, h * 0.68, -d * 0.22],
        rBot: rTrunk * 0.52,
        rTop: rTrunk * 0.26,
        materials,
        edges,
      });

      // 多层次蓬松云朵叶冠（限位在包围盒内）
      const canopyMinY = h * 0.42;
      const crowns: Array<{ cx: number; cy: number; cz: number; rx: number; ry: number; rz: number }> = [
        { cx: 0, cy: h * 0.8, cz: 0, rx: w * 0.3, ry: h * 0.18, rz: d * 0.3 },
        { cx: -w * 0.2, cy: h * 0.66, cz: d * 0.14, rx: w * 0.24, ry: h * 0.16, rz: d * 0.24 },
        { cx: w * 0.2, cy: h * 0.7, cz: -d * 0.14, rx: w * 0.24, ry: h * 0.16, rz: d * 0.24 },
        { cx: w * 0.06, cy: h * 0.72, cz: d * 0.18, rx: w * 0.21, ry: h * 0.15, rz: d * 0.21 },
      ];
      for (const c of crowns) {
        addBoundedCloudCluster(g, {
          cx: c.cx,
          cy: c.cy,
          cz: c.cz,
          rx: c.rx,
          ry: c.ry,
          rz: c.rz,
          minX: -w * 0.49,
          maxX: w * 0.49,
          minY: canopyMinY,
          maxY: h,
          minZ: -d * 0.49,
          maxZ: d * 0.49,
          materials,
          edges,
        });
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const radius = Math.min(w, d) * 0.5;
      const sx = w / (radius * 2);
      const sz = d / (radius * 2);
      const topT = clamp(h * 0.048, 24, 38);
      const apronH = clamp(h * 0.055, 28, 44);
      const legTopY = Math.max(120, h - topT - apronH * 0.4);

      // 主桌面 + 底部内收围圈
      const topMesh = makeCylinderPart({
        radiusTop: radius,
        radiusBottom: radius * 0.98,
        height: topT,
        radialSegments: 28,
        y: h - topT * 0.5,
        role: 'furniture',
        materials,
        edges,
        subtleEdges: true,
      });
      topMesh.scale.set(sx, 1, sz);
      g.add(topMesh);

      const apronMesh = makeCylinderPart({
        radiusTop: radius * 0.82,
        radiusBottom: radius * 0.78,
        height: apronH,
        radialSegments: 24,
        y: h - topT - apronH * 0.5,
        role: 'woodLight',
        materials,
        edges,
        subtleEdges: true,
      });
      apronMesh.scale.set(sx, 1, sz);
      g.add(apronMesh);

      // 4 条斜向柚木支腿 + 中下金属稳定圈
      const legOffset = radius * 0.54;
      for (const lxSign of [-1, 1] as const) {
        for (const lzSign of [-1, 1] as const) {
          addSplayedLeg(g, {
            x: lxSign * legOffset * sx * 0.707,
            z: lzSign * legOffset * sz * 0.707,
            topY: legTopY,
            radiusTop: clamp(radius * 0.048, 18, 26),
            radiusBottom: clamp(radius * 0.034, 13, 19),
            tiltRad: 0.095,
            role: 'woodLight',
            materials,
            edges,
          });
        }
      }

      const braceRing = makeCylinderPart({
        radiusTop: radius * 0.36,
        radiusBottom: radius * 0.36,
        height: 16,
        radialSegments: 20,
        y: clamp(h * 0.3, 160, 240),
        role: 'metal',
        materials,
        edges,
        subtleEdges: true,
      });
      braceRing.scale.set(sx, 1, sz);
      g.add(braceRing);

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const deckY = clamp(h * 0.33, 220, 300);
      const deckT = 36;
      const legH = deckY - deckT;
      const frameX = w * 0.5 - 46;
      const legZFront = d * 0.5 - 140;
      const legZBack = -d * 0.5 + 140;

      // 4 条实木户外框腿与两侧承托纵梁
      for (const sx of [-1, 1] as const) {
        for (const lz of [legZBack, legZFront]) {
          g.add(
            makeBoxPart({
              w: 44,
              h: legH,
              d: 44,
              x: sx * frameX,
              y: legH * 0.5,
              z: lz,
              role: 'woodLight',
              materials,
              edges,
            })
          );
        }
        g.add(
          makeBoxPart({
            w: 44,
            h: deckT,
            d: d - 40,
            x: sx * frameX,
            y: deckY - deckT * 0.5,
            z: 0,
            role: 'woodLight',
            materials,
            edges,
          })
        );
      }

      // 坐面横肋板框架 + 扶手
      g.add(
        makeBoxPart({
          w: w - 88,
          h: 22,
          d: d - 70,
          x: 0,
          y: deckY - 14,
          z: 0,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      const armH = clamp(h * 0.24, 150, 210);
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: 48,
            h: 28,
            d: d * 0.42,
            x: sx * frameX,
            y: deckY + armH,
            z: -d * 0.04,
            role: 'woodLight',
            materials,
            edges,
            radiusMm: 10,
          })
        );
        g.add(
          makeBoxPart({
            w: 36,
            h: armH,
            d: 36,
            x: sx * frameX,
            y: deckY + armH * 0.5,
            z: d * 0.14,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 主水平软包腿/臀垫（z 靠前段）
      const seatLen = d * 0.64;
      const cushionH = clamp(h * 0.13, 82, 115);
      const cushionW = w - 104;
      g.add(
        makeBoxPart({
          w: cushionW,
          h: cushionH,
          d: seatLen,
          x: 0,
          y: deckY + cushionH * 0.5,
          z: d * 0.5 - seatLen * 0.5 - 16,
          role: 'furnitureSoft',
          materials,
          edges,
          radiusMm: 28,
        })
      );

      // 倾斜软包靠背（从坐垫后缘翘起至 h）
      const backHingeZ = d * 0.5 - seatLen - 10;
      const backLen = Math.max(400, h - deckY + 120);
      const tiltRad = 0.52;
      const backPivotY = deckY + cushionH * 0.4;
      const backMesh = makeBoxPart({
        w: cushionW,
        h: backLen,
        d: cushionH,
        x: 0,
        y: backPivotY + Math.cos(tiltRad) * (backLen * 0.5) - 10,
        z: backHingeZ - Math.sin(tiltRad) * (backLen * 0.5),
        role: 'furnitureSoft',
        materials,
        edges,
        radiusMm: 28,
      });
      backMesh.rotation.x = -tiltRad;
      g.add(backMesh);

      // 靠背木背板支撑
      const supportMesh = makeBoxPart({
        w: w * 0.72,
        h: backLen * 0.72,
        d: 26,
        x: 0,
        y: deckY + Math.cos(tiltRad) * (backLen * 0.36),
        z: backHingeZ - Math.sin(tiltRad) * (backLen * 0.36) - cushionH * 0.45,
        role: 'woodLight',
        materials,
        edges,
        subtleEdges: true,
      });
      supportMesh.rotation.x = -tiltRad;
      g.add(supportMesh);

      // 圆柱形滚枕抱枕
      g.add(
        makeCylinderPart({
          radiusTop: 62,
          radiusBottom: 62,
          height: cushionW * 0.72,
          radialSegments: 14,
          x: 0,
          y: Math.min(h - 70, backPivotY + Math.cos(tiltRad) * (backLen * 0.82)),
          z: backHingeZ - Math.sin(tiltRad) * (backLen * 0.74),
          rotZ: Math.PI * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const topT = 36;
      const apronH = 44;
      const legH = h - topT;
      const slatCount = 7;
      const gap = 10;
      const slatD = (d - gap * (slatCount - 1)) / slatCount;

      // 7 条通长防腐柚木桌面木条（带精致排水缝）
      for (let i = 0; i < slatCount; i++) {
        const sz = -d * 0.5 + slatD * 0.5 + i * (slatD + gap);
        g.add(
          makeBoxPart({
            w,
            h: topT,
            d: slatD,
            x: 0,
            y: h - topT * 0.5,
            z: sz,
            role: 'woodWalnut',
            materials,
            edges,
            subtleEdges: true,
            radiusMm: 4,
          })
        );
      }

      // 哑光深炭铝框围裙
      const insetX = 95;
      const insetZ = 75;
      for (const sz of [-(d * 0.5 - insetZ), d * 0.5 - insetZ]) {
        g.add(
          makeBoxPart({
            w: w - insetX * 2,
            h: apronH,
            d: 34,
            x: 0,
            y: h - topT - apronH * 0.5,
            z: sz,
            role: 'windowFrame',
            materials,
            edges: false,
            radiusMm: 0,
          })
        );
      }
      for (const sx of [-(w * 0.5 - insetX), w * 0.5 - insetX]) {
        g.add(
          makeBoxPart({
            w: 34,
            h: apronH,
            d: d - insetZ * 2,
            x: sx,
            y: h - topT - apronH * 0.5,
            z: 0,
            role: 'windowFrame',
            materials,
            edges: false,
            radiusMm: 0,
          })
        );
      }

      // 四根微外八铝型材桌脚 + 橡胶脚垫
      const legX = w * 0.5 - insetX;
      const legZ = d * 0.5 - insetZ;
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          g.add(
            makeBoxPart({
              w: 46,
              h: legH,
              d: 46,
              x: sx * legX,
              y: legH * 0.5,
              z: sz * legZ,
              role: 'windowFrame',
              materials,
              edges,
              subtleEdges: true,
              radiusMm: 4,
            })
          );
        }
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const legH = clamp(h * 0.36, 240, 310);
      const seatFrameH = 38;
      const seatY = legH + seatFrameH;
      const legR = Math.min(w, d) * 0.37;

      // 四根实木圆柱斜腿 + 底部圆形座框
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          g.add(
            makeCylinderPart({
              radiusTop: 18,
              radiusBottom: 14,
              height: legH,
              radialSegments: 10,
              x: sx * legR * 0.82,
              y: legH * 0.5,
              z: sz * legR * 0.82,
              role: 'woodWalnut',
              materials,
              edges: false,
            })
          );
        }
      }
      g.add(
        makeCylinderPart({
          radiusTop: w * 0.44,
          radiusBottom: w * 0.43,
          height: seatFrameH,
          radialSegments: 20,
          x: 0,
          y: legH + seatFrameH * 0.5,
          z: 0,
          role: 'woodWalnut',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 饱满圆形防水坐垫 + 靠背软包抱枕
      const cushionH = 108;
      g.add(
        makeCylinderPart({
          radiusTop: w * 0.4,
          radiusBottom: w * 0.41,
          height: cushionH,
          radialSegments: 20,
          x: 0,
          y: seatY + cushionH * 0.5,
          z: 18,
          role: 'sofaFabric',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeBoxPart({
          w: w * 0.58,
          h: h - seatY - cushionH * 0.7,
          d: 120,
          x: 0,
          y: seatY + cushionH * 0.65 + (h - seatY - cushionH * 0.7) * 0.5,
          z: -d * 0.24,
          role: 'sofaFabric',
          materials,
          edges,
          subtleEdges: true,
          radiusMm: 38,
        })
      );

      // 半包式圆弧扶手与竖向编织格栅背壳（9 根均匀弧列立柱 + 顶圆弧扶手梁）
      const railH = h - seatY - 12;
      const arcR = w * 0.44;
      const ribCount = 9;
      for (let i = 0; i < ribCount; i++) {
        const t = i / (ribCount - 1);
        const ang = THREE.MathUtils.lerp(-Math.PI * 0.62, Math.PI * 0.62, t);
        const rx = Math.sin(ang) * arcR;
        const rz = -Math.cos(ang) * arcR;
        g.add(
          makeCylinderPart({
            radiusTop: 12,
            radiusBottom: 12,
            height: railH,
            radialSegments: 8,
            x: rx,
            y: seatY + railH * 0.5,
            z: rz,
            role: 'windowFrame',
            materials,
            edges: false,
          })
        );
      }
      // 弧顶扶手圈段
      for (let i = 0; i < ribCount - 1; i++) {
        const a0 = THREE.MathUtils.lerp(-Math.PI * 0.62, Math.PI * 0.62, i / (ribCount - 1));
        const a1 = THREE.MathUtils.lerp(-Math.PI * 0.62, Math.PI * 0.62, (i + 1) / (ribCount - 1));
        const am = (a0 + a1) * 0.5;
        const segLen = Math.hypot(
          Math.sin(a1) * arcR - Math.sin(a0) * arcR,
          Math.cos(a1) * arcR - Math.cos(a0) * arcR
        );
        const seg = makeBoxPart({
          w: segLen + 14,
          h: 32,
          d: 34,
          x: Math.sin(am) * arcR,
          y: h - 18,
          z: -Math.cos(am) * arcR,
          role: 'woodWalnut',
          materials,
          edges: false,
          radiusMm: 8,
        });
        seg.rotation.y = -am;
        g.add(seg);
      }

      return g;
    },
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

      // 暗夜展厅双色雕塑车漆（珍珠哑白 / 深钛灰）：校准棚拍柔光箱丝绸腰线高光
      const bodyPaintMat = new THREE.MeshPhysicalMaterial({
        color: bodyHex,
        roughness: 0.29,
        metalness: 0.34,
        clearcoat: 0.78,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.32,
      });

      const darkTrimMat = new THREE.MeshStandardMaterial({
        color: 0x1a1c21,
        roughness: 0.4,
        metalness: 0.28,
        envMapIntensity: 0.85,
      });

      const canopyGlassMat = new THREE.MeshPhysicalMaterial({
        color: 0x0e1117,
        roughness: 0.08,
        metalness: 0.24,
        clearcoat: 0.96,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.38,
      });

      const tireMat = new THREE.MeshStandardMaterial({
        color: 0x18191d,
        roughness: 0.78,
        metalness: 0.06,
      });

      const rimMat = new THREE.MeshStandardMaterial({
        color: 0xc8c5be,
        roughness: 0.2,
        metalness: 0.88,
        envMapIntensity: 1.25,
      });

      const caliperMat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        roughness: 0.32,
        metalness: 0.4,
      });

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
      const noseY = hM * 0.41;
      const tailY = hM * 0.61;
      const halfL = dM * 0.5;
      const bodyHalfW = wM * 0.465;

      // 1. 流线型主车身侧面轮廓（沿局部 Z 纵轴：+Z 为低趴车头，-Z 为上翘溜背车尾）
      const bodyProfile = new THREE.Shape();
      bodyProfile.moveTo(-halfL + 0.08, groundClear + 0.04);
      bodyProfile.lineTo(halfL - 0.12, groundClear);
      bodyProfile.quadraticCurveTo(halfL + 0.02, groundClear + 0.06, halfL, noseY * 0.72);
      bodyProfile.quadraticCurveTo(halfL - 0.04, noseY + 0.06, halfL * 0.62, beltY * 0.88);
      bodyProfile.quadraticCurveTo(halfL * 0.26, beltY * 1.03, -halfL * 0.18, beltY * 1.04);
      bodyProfile.quadraticCurveTo(-halfL * 0.78, tailY * 1.02, -halfL + 0.02, tailY * 0.94);
      bodyProfile.quadraticCurveTo(-halfL - 0.02, tailY * 0.65, -halfL + 0.08, groundClear + 0.04);

      const lowerExtrude = new THREE.ExtrudeGeometry(bodyProfile, {
        depth: bodyHalfW * 2 - 0.1,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.045,
        bevelSegments: 4,
        curveSegments: 16,
      });
      lowerExtrude.center();
      // Shape(x=Z, y=Y) 绕 Y 旋转 -90° 映射为 (+Z 车头, +Y 向上, ±X 车宽)
      lowerExtrude.rotateY(-Math.PI * 0.5);
      lowerExtrude.computeBoundingBox();
      if (lowerExtrude.boundingBox) {
        lowerExtrude.translate(0, groundClear - lowerExtrude.boundingBox.min.y, 0);
      }
      const lowerBodyMesh = new THREE.Mesh(lowerExtrude, bodyPaintMat);
      lowerBodyMesh.name = 'car_body_shell';
      lowerBodyMesh.castShadow = true;
      lowerBodyMesh.receiveShadow = true;
      lowerBodyMesh.userData.isDynamicPart = true;
      g.add(lowerBodyMesh);

      // 2. 低风阻溜背全景黑化座舱天幕（大倾角前风挡 + Fastback 后窗）
      const cabinProfile = new THREE.Shape();
      const cabinBaseY = beltY * 0.92;
      cabinProfile.moveTo(-halfL * 0.68, cabinBaseY);
      cabinProfile.lineTo(halfL * 0.34, cabinBaseY * 0.95);
      // 倾斜前风挡 A 柱
      cabinProfile.quadraticCurveTo(halfL * 0.12, hM * 0.94, -halfL * 0.06, hM);
      // 溜背车顶弧线至后鸭尾
      cabinProfile.quadraticCurveTo(-halfL * 0.38, hM * 0.98, -halfL * 0.68, cabinBaseY);

      const cabinWidth = wM * 0.74;
      const cabinExtrude = new THREE.ExtrudeGeometry(cabinProfile, {
        depth: cabinWidth - 0.08,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.036,
        bevelSegments: 3,
        curveSegments: 16,
      });
      cabinExtrude.center();
      cabinExtrude.rotateY(-Math.PI * 0.5);
      cabinExtrude.computeBoundingBox();
      if (cabinExtrude.boundingBox) {
        cabinExtrude.translate(0, cabinBaseY - cabinExtrude.boundingBox.min.y - 0.02, 0);
      }
      const cabinGlassMesh = new THREE.Mesh(cabinExtrude, canopyGlassMat);
      cabinGlassMesh.name = 'car_canopy_glass';
      cabinGlassMesh.castShadow = true;
      cabinGlassMesh.receiveShadow = true;
      cabinGlassMesh.userData.isDynamicPart = true;
      g.add(cabinGlassMesh);

      // 车身两侧运动侧裙、空气动力学后视镜与隐藏式门把手（取消漂浮车顶直条，保持纯粹流线天幕曲面）
      for (const sx of [-1, 1] as const) {
        // 运动化侧裙
        const skirtGeo = new THREE.BoxGeometry(0.036, 0.062, dM * 0.44);
        const skirt = new THREE.Mesh(skirtGeo, darkTrimMat);
        skirt.position.set(sx * (bodyHalfW - 0.008), groundClear + 0.024, 0);
        skirt.userData.isDynamicPart = true;
        g.add(skirt);

        // 流线空气动力学外后视镜
        const mirrorArm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.026, 0.045), darkTrimMat);
        mirrorArm.position.set(sx * (bodyHalfW + 0.02), beltY + 0.04, dM * 0.13);
        mirrorArm.userData.isDynamicPart = true;
        g.add(mirrorArm);

        const mirrorCap = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.058, 0.086), bodyPaintMat);
        mirrorCap.position.set(sx * (bodyHalfW + 0.075), beltY + 0.058, dM * 0.125);
        mirrorCap.castShadow = true;
        mirrorCap.userData.isDynamicPart = true;
        g.add(mirrorCap);

        // 隐藏式门把手细节条
        for (const hz of [dM * 0.05, -dM * 0.15]) {
          const handle = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.02, 0.13), darkTrimMat);
          handle.position.set(sx * (bodyHalfW + 0.004), beltY - 0.07, hz);
          handle.userData.isDynamicPart = true;
          g.add(handle);
        }
      }

      // 前铲下唇 + 后运动扩散器
      const frontLip = new THREE.Mesh(new THREE.BoxGeometry(wM * 0.84, 0.055, 0.12), darkTrimMat);
      frontLip.position.set(0, groundClear + 0.01, halfL - 0.05);
      frontLip.userData.isDynamicPart = true;
      g.add(frontLip);

      const rearDiffuser = new THREE.Mesh(
        new THREE.BoxGeometry(wM * 0.82, 0.12, 0.14),
        darkTrimMat
      );
      rearDiffuser.position.set(0, groundClear + 0.05, -halfL + 0.05);
      rearDiffuser.userData.isDynamicPart = true;
      g.add(rearDiffuser);

      // 3. 前后贯穿式 LED 日行灯/大灯组（headlightMesh）与贯穿式红宝石尾灯组（taillightMesh）
      const headlightMesh = new THREE.Mesh(
        new THREE.BoxGeometry(wM * 0.8, 0.042, 0.036),
        headlightMaterial
      );
      headlightMesh.name = 'car_headlight_bar';
      headlightMesh.position.set(0, noseY + 0.03, halfL - 0.015);
      headlightMesh.userData.isDynamicPart = true;
      g.add(headlightMesh);

      const taillightMesh = new THREE.Mesh(
        new THREE.BoxGeometry(wM * 0.82, 0.038, 0.034),
        taillightMaterial
      );
      taillightMesh.name = 'car_taillight_bar';
      taillightMesh.position.set(0, tailY * 0.84, -halfL + 0.012);
      taillightMesh.userData.isDynamicPart = true;
      g.add(taillightMesh);

      // 4. 4 个独立可旋转星芒轮组（wheelMeshes，绕局部 X 轴同步滚动，完整露出星芒轮毂与翡翠卡钳）
      const wheelMeshes: THREE.Group[] = [];
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const wheelPivot = new THREE.Group();
          wheelPivot.name = `car_wheel_${sx > 0 ? 'L' : 'R'}_${sz > 0 ? 'F' : 'R'}`;
          wheelPivot.position.set(sx * wheelX, wheelR, sz * axleZ);

          // 橡胶轮胎
          const tire = new THREE.Mesh(
            new THREE.CylinderGeometry(wheelR, wheelR, tireW, 24),
            tireMat
          );
          tire.rotation.z = Math.PI * 0.5;
          tire.castShadow = true;
          tire.receiveShadow = true;
          tire.userData.isDynamicPart = true;
          wheelPivot.add(tire);

          // 双色金属轮毂盘
          const rimOuter = new THREE.Mesh(
            new THREE.CylinderGeometry(wheelR * 0.68, wheelR * 0.68, tireW + 0.012, 20),
            rimMat
          );
          rimOuter.rotation.z = Math.PI * 0.5;
          rimOuter.userData.isDynamicPart = true;
          wheelPivot.add(rimOuter);

          const rimInner = new THREE.Mesh(
            new THREE.CylinderGeometry(wheelR * 0.56, wheelR * 0.56, tireW + 0.016, 16),
            darkTrimMat
          );
          rimInner.rotation.z = Math.PI * 0.5;
          rimInner.userData.isDynamicPart = true;
          wheelPivot.add(rimInner);

          // 5 辐星芒辐条（车轮转动时视觉清晰可见！）
          for (let sp = 0; sp < 5; sp++) {
            const ang = (sp / 5) * Math.PI * 2;
            const spoke = new THREE.Mesh(
              new THREE.BoxGeometry(tireW + 0.022, wheelR * 0.64, 0.028),
              rimMat
            );
            spoke.rotation.x = ang;
            spoke.position.set(0, Math.cos(ang) * wheelR * 0.28, Math.sin(ang) * wheelR * 0.28);
            spoke.userData.isDynamicPart = true;
            wheelPivot.add(spoke);
          }

          // 翡翠绿新能源运动卡钳
          const caliper = new THREE.Mesh(
            new THREE.BoxGeometry(tireW * 0.5, 0.11, 0.065),
            caliperMat
          );
          caliper.position.set(sx * (tireW * 0.18), 0.04, -sz * wheelR * 0.36);
          caliper.userData.isDynamicPart = true;
          wheelPivot.add(caliper);

          g.add(wheelPivot);
          wheelMeshes.push(wheelPivot);
        }
      }

      // 5. 侧翼子板充电口盖板与锚点（支持 params.chargePortSide = 'left' | 'right'，默认 'left' = +X）
      const portSideSign = params?.chargePortSide === 'right' ? -1 : 1;
      const chargePortLocal = new THREE.Vector3(
        portSideSign * (bodyHalfW + 0.012),
        beltY * 0.86,
        -dM * 0.27
      );
      const portFlap = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.12, 0.14),
        darkTrimMat
      );
      portFlap.name = 'car_charge_port_flap';
      portFlap.position.copy(chargePortLocal);
      portFlap.userData.isDynamicPart = true;
      g.add(portFlap);

      // 供智能引擎与 GLSL 特效系统读取的精确结构锚点
      g.userData.wheelMeshes = wheelMeshes;
      g.userData.wheelRadiusM = wheelR;
      g.userData.headlightMesh = headlightMesh;
      g.userData.taillightMesh = taillightMesh;
      g.userData.headlightMaterial = headlightMaterial;
      g.userData.taillightMaterial = taillightMaterial;
      g.userData.chargePortLocal = chargePortLocal;
      g.userData.cabinCenterLocal = new THREE.Vector3(0, (cabinBaseY + hM) * 0.5, -dM * 0.08);
      g.userData.cabinSizeM = { w: cabinWidth, h: hM - cabinBaseY, d: dM * 0.52 };
      g.userData.ownedMaterials = [
        bodyPaintMat,
        darkTrimMat,
        canopyGlassMat,
        tireMat,
        rimMat,
        caliperMat,
        headlightMaterial,
        taillightMaterial,
      ];

      // 保证 materials 参数被引用（供主题/规范兼容）
      void materials;

      return g;
    },
  },
];

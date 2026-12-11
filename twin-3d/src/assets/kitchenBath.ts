import * as THREE from 'three';
import {
  addEmbeddedLedChannel,
  clamp,
  makeBoxPart,
  makeCylinderPart,
  mm,
} from '../core/geometryUtils';
import type {
  AssetDefinition,
  WhiteMaterialRole,
  WhiteModelMaterials,
} from '../core/types';
import {
  buildApplianceFallback,
  buildCabinetFallback,
  buildChairFallback,
  buildTableFallback,
  createFallbackHelpers,
} from './parametricPlaceholder';

interface KitchenBaseShellOpts {
  w: number;
  d: number;
  h: number;
  materials: WhiteModelMaterials;
  edges: boolean;
  backsplash?: boolean;
  counterCutout?: {
    cutW: number;
    cutD: number;
    centerZ: number;
  };
}

/** 构造厨房地柜公共骨架（95mm 内退深钛灰踢脚线、无拉手隐形扣槽平板门板、无缝浅石灰岩一体台面与后挡水条） */
function buildKitchenBaseShell(group: THREE.Group, opts: KitchenBaseShellOpts): {
  counterT: number;
  carcassD: number;
} {
  const { w, d, h, materials, edges } = opts;
  const toeH = Math.min(95, h * 0.12);
  const counterT = 32;
  const doorT = 18;
  const carcassD = Math.max(200, d - doorT - 4);
  const bodyH = Math.max(200, h - toeH - counterT);
  const shadowGrooveH = 22;

  // 1. 底部 95mm 内退深钛灰踢脚线（统一连续暗影底座）
  const toeD = Math.max(120, d - 58);
  group.add(
    makeBoxPart({
      w: w - 2,
      h: toeH,
      d: toeD,
      x: 0,
      y: toeH / 2,
      z: toeD / 2,
      role: 'windowFrame',
      materials,
      edges: false,
    })
  );

  // 2. 主柜体箱体（与门板同色系，相邻模块紧密贴合无割裂黑缝）
  group.add(
    makeBoxPart({
      w,
      h: bodyH,
      d: carcassD,
      x: 0,
      y: toeH + bodyH / 2,
      z: carcassD / 2,
      role: 'cabinetKitchen',
      materials,
      edges: false,
    })
  );

  // 3. 顶部通长深钛灰隐形免拉手凹槽（G 型铝槽阴影线，横贯整排地柜）
  group.add(
    makeBoxPart({
      w: w - 1,
      h: shadowGrooveH,
      d: 14,
      x: 0,
      y: toeH + bodyH - shadowGrooveH / 2,
      z: carcassD + 3,
      role: 'windowFrame',
      materials,
      edges: false,
    })
  );

  // 4. 极简无拉手平板门板 + 发丝级竖向分缝
  const doorCount = w <= 560 ? 1 : Math.max(2, Math.round(w / 460));
  const gap = 3;
  const doorW = (w - gap * (doorCount - 1) - 2) / doorCount;
  const doorH = Math.max(120, bodyH - shadowGrooveH - 4);
  const doorY = toeH + 2 + doorH / 2;

  for (let i = 0; i < doorCount; i++) {
    const dx = -(w - 2) / 2 + doorW / 2 + i * (doorW + gap);
    group.add(
      makeBoxPart({
        w: doorW,
        h: doorH,
        d: doorT,
        x: dx,
        y: doorY,
        z: carcassD + doorT / 2,
        role: 'cabinetKitchen',
        materials,
        edges,
        subtleEdges: true,
      })
    );
  }

  // 5. 无缝浅石灰岩一体台面（取消模块两侧粗黑边，相邻地柜自然融为整块石材台面）
  const counterY = h - counterT / 2;
  if (!opts.counterCutout) {
    group.add(
      makeBoxPart({
        w,
        h: counterT,
        d,
        x: 0,
        y: counterY,
        z: d / 2,
        role: 'stoneCounter',
        materials,
        edges: false,
      })
    );
  } else {
    const { cutW, cutD, centerZ } = opts.counterCutout;
    const zBackEnd = Math.max(24, centerZ - cutD / 2);
    const zFrontStart = Math.min(d - 24, centerZ + cutD / 2);
    const sideW = Math.max(30, (w - cutW) / 2);

    // 左/右台面翼
    for (const sign of [-1, 1]) {
      group.add(
        makeBoxPart({
          w: sideW,
          h: counterT,
          d,
          x: sign * (w / 2 - sideW / 2),
          y: counterY,
          z: d / 2,
          role: 'stoneCounter',
          materials,
          edges: false,
        })
      );
    }
    // 水槽后侧台面桥
    group.add(
      makeBoxPart({
        w: cutW,
        h: counterT,
        d: zBackEnd,
        x: 0,
        y: counterY,
        z: zBackEnd / 2,
        role: 'stoneCounter',
        materials,
        edges: false,
      })
    );
    // 水槽前侧台面桥
    const frontBridgeD = Math.max(24, d - zFrontStart);
    group.add(
      makeBoxPart({
        w: cutW,
        h: counterT,
        d: frontBridgeD,
        x: 0,
        y: counterY,
        z: d - frontBridgeD / 2,
        role: 'stoneCounter',
        materials,
        edges: false,
      })
    );
  }

  // 6. 极细前缘倒角收边与 44mm 同石材后挡水条
  group.add(
    makeBoxPart({
      w,
      h: 4,
      d: 4,
      x: 0,
      y: h - 2,
      z: d - 1,
      role: 'stoneCounter',
      materials,
      edges: false,
    })
  );
  if (opts.backsplash !== false) {
    group.add(
      makeBoxPart({
        w,
        h: 44,
        d: 14,
        x: 0,
        y: h + 22,
        z: 7,
        role: 'stoneCounter',
        materials,
        edges: false,
      })
    );
  }

  return { counterT, carcassD };
}

/** 创建带凹槽下沉盆体的台面内胆（供厨房水槽柜和浴室洗手台柜复用） */
function addRecessedBasin(
  group: THREE.Group,
  opts: {
    basinW: number;
    basinD: number;
    basinDepth: number;
    counterTopY: number;
    centerZ: number;
    wallRole: WhiteMaterialRole;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const { basinW, basinD, basinDepth, counterTopY, centerZ, wallRole, materials, edges } = opts;
  const wallT = 10;
  const rimH = 4;

  // 盆口微凸压边
  for (const sign of [-1, 1]) {
    group.add(
      makeBoxPart({
        w: wallT,
        h: basinDepth + rimH,
        d: basinD,
        x: sign * (basinW / 2 - wallT / 2),
        y: counterTopY - basinDepth / 2 + rimH / 2,
        z: centerZ,
        role: wallRole,
        materials,
        edges,
        subtleEdges: true,
      })
    );
    group.add(
      makeBoxPart({
        w: basinW - wallT * 2,
        h: basinDepth + rimH,
        d: wallT,
        x: 0,
        y: counterTopY - basinDepth / 2 + rimH / 2,
        z: centerZ + sign * (basinD / 2 - wallT / 2),
        role: wallRole,
        materials,
        edges,
        subtleEdges: true,
      })
    );
  }

  // 盆底与下水滤网盖
  group.add(
    makeBoxPart({
      w: basinW - wallT * 2,
      h: 12,
      d: basinD - wallT * 2,
      x: 0,
      y: counterTopY - basinDepth + 6,
      z: centerZ,
      role: wallRole,
      materials,
      edges,
      subtleEdges: true,
    })
  );
  group.add(
    makeCylinderPart({
      radiusTop: 26,
      radiusBottom: 26,
      height: 4,
      radialSegments: 12,
      x: 0,
      y: counterTopY - basinDepth + 14,
      z: centerZ - basinD * 0.14,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
    })
  );
}

/** 创建极简细拉丝鹅颈水龙头 */
function addMinimalistFaucet(
  group: THREE.Group,
  opts: {
    baseY: number;
    baseZ: number;
    heightMm: number;
    reachMm: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const { baseY, baseZ, heightMm, reachMm, materials, edges } = opts;
  const stemH = Math.max(90, heightMm - 42);
  const archR = Math.max(36, reachMm * 0.46);
  const archCenterY = baseY + stemH;
  const archCenterZ = baseZ + archR;

  // 精致底座法兰
  group.add(
    makeCylinderPart({
      radiusTop: 15,
      radiusBottom: 18,
      height: 12,
      radialSegments: 14,
      x: 0,
      y: baseY + 6,
      z: baseZ,
      role: 'sanitaryMetal',
      materials,
      edges: false,
    })
  );
  // 细拉丝竖直立管
  group.add(
    makeCylinderPart({
      radiusTop: 8,
      radiusBottom: 8.5,
      height: stemH,
      radialSegments: 12,
      x: 0,
      y: baseY + stemH / 2 + 4,
      z: baseZ,
      role: 'sanitaryMetal',
      materials,
      edges: false,
    })
  );
  // 弧形鹅颈弯管（4 段顺滑圆弧拟合）
  const segs = 4;
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - (i / segs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
    const midA = (a0 + a1) * 0.5;
    const segLen = Math.hypot(
      (Math.cos(a1) - Math.cos(a0)) * archR,
      (Math.sin(a1) - Math.sin(a0)) * archR
    );
    const cz = archCenterZ + Math.cos(midA) * archR;
    const cy = archCenterY + Math.sin(midA) * archR;
    const tangentRotX = Math.PI / 2 - midA;
    group.add(
      makeCylinderPart({
        radiusTop: 7.5,
        radiusBottom: 7.5,
        height: segLen + 4,
        radialSegments: 10,
        x: 0,
        y: cy,
        z: cz,
        rotX: tangentRotX,
        role: 'sanitaryMetal',
        materials,
        edges: false,
      })
    );
  }
  // 下垂起泡出水嘴
  group.add(
    makeCylinderPart({
      radiusTop: 7.5,
      radiusBottom: 9,
      height: 28,
      radialSegments: 12,
      x: 0,
      y: archCenterY - 12,
      z: archCenterZ + archR,
      role: 'sanitaryMetal',
      materials,
      edges: false,
    })
  );
  // 细侧边启闭拨杆
  group.add(
    makeBoxPart({
      w: 7,
      h: 7,
      d: 42,
      x: 15,
      y: baseY + 34,
      z: baseZ + 10,
      role: 'sanitaryMetal',
      materials,
      edges,
      subtleEdges: true,
    })
  );
}

export const KITCHEN_BATH_ASSETS: AssetDefinition[] = [
  {
    id: 'kitchen_base_cabinet',
    nameZh: '厨房地柜+台面',
    nameEn: 'Kitchen Base Cabinet',
    category: 'kitchen',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1200, depth: 600, height: 860 },
    minSize: { width: 400, depth: 480, height: 750 },
    maxSize: { width: 3600, depth: 800, height: 950 },
    clearance: { front: 900 },
    tags: ['地柜', '橱柜', '厨房台面', '操作台', 'kitchen cabinet', 'base cabinet', 'countertop'],
    description: '现代整体厨房地柜，含 95mm 内缩深钛灰踢脚线、无拉手隐形扣槽平板门板与无缝浅石灰岩一体台面',
    build: ({ size, materials, showEdges }) => {
      const group = new THREE.Group();
      buildKitchenBaseShell(group, {
        w: size.width,
        d: size.depth,
        h: size.height,
        materials,
        edges: showEdges !== false,
        backsplash: true,
      });
      return group;
    },
  },

  {
    id: 'kitchen_sink_cabinet',
    nameZh: '厨房水槽柜',
    nameEn: 'Kitchen Sink Cabinet',
    category: 'kitchen',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 600, height: 860 },
    minSize: { width: 600, depth: 500, height: 750 },
    maxSize: { width: 1800, depth: 750, height: 950 },
    clearance: { front: 900 },
    tags: ['水槽柜', '洗菜盆', '厨房水槽', '橱柜', 'sink cabinet', 'kitchen sink'],
    description: '厨房下沉台下盆水槽地柜，含拉丝钛灰台下盆与极简细拉丝鹅颈水龙头',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const basinW = Math.min(w - 160, 720);
      const basinD = Math.min(d - 180, 410);
      const basinZ = Math.min(d - 55 - basinD / 2, Math.max(125 + basinD / 2, d * 0.56));

      buildKitchenBaseShell(group, {
        w,
        d,
        h,
        materials,
        edges,
        backsplash: true,
        counterCutout: {
          cutW: basinW,
          cutD: basinD,
          centerZ: basinZ,
        },
      });

      addRecessedBasin(group, {
        basinW,
        basinD,
        basinDepth: 175,
        counterTopY: h - 3,
        centerZ: basinZ,
        wallRole: 'sanitaryMetal',
        materials,
        edges,
      });

      const faucetZ = Math.max(58, basinZ - basinD / 2 - 42);
      addMinimalistFaucet(group, {
        baseY: h,
        baseZ: faucetZ,
        heightMm: 245,
        reachMm: Math.min(180, basinZ - faucetZ + 18),
        materials,
        edges,
      });

      return group;
    },
  },

  {
    id: 'kitchen_stove_cabinet',
    nameZh: '厨房灶具柜',
    nameEn: 'Kitchen Stove Cabinet',
    category: 'kitchen',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 600, height: 860 },
    minSize: { width: 600, depth: 500, height: 750 },
    maxSize: { width: 1400, depth: 750, height: 950 },
    clearance: { front: 900 },
    tags: ['灶台柜', '燃气灶', '灶具柜', '厨房灶台', 'stove cabinet', 'cooktop', 'hob'],
    description: '现代嵌入式纯平黑色微晶电磁炉地柜，含无缝浅石灰岩一体台面与隐形触控灶面',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      buildKitchenBaseShell(group, {
        w,
        d,
        h,
        materials,
        edges,
        backsplash: true,
      });

      const hobW = Math.min(w - 140, 760);
      const hobD = Math.min(d - 160, 440);
      const hobZ = Math.min(d - 52 - hobD / 2, Math.max(70 + hobD / 2, d * 0.54));

      // 极薄拉丝金属嵌边 + 纯平曜石黑微晶电磁炉面板
      group.add(
        makeBoxPart({
          w: hobW + 8,
          h: 3,
          d: hobD + 8,
          x: 0,
          y: h + 1.5,
          z: hobZ,
          role: 'sanitaryMetal',
          materials,
          edges: false,
        })
      );
      group.add(
        makeBoxPart({
          w: hobW,
          h: 5,
          d: hobD,
          x: 0,
          y: h + 2.5,
          z: hobZ,
          role: 'applianceGunmetal',
          materials,
          edges: false,
        })
      );
      group.add(
        makeBoxPart({
          w: hobW - 6,
          h: 1.5,
          d: hobD - 6,
          x: 0,
          y: h + 5.6,
          z: hobZ,
          role: 'glass',
          materials,
          edges: false,
        })
      );

      // 左右双温区极简丝印感应圈（纯平微浮，无笨重凸起锅架）
      const zoneOffsetX = hobW * 0.24;
      const zoneR = Math.min(98, hobW * 0.16, hobD * 0.27);
      for (const sign of [-1, 1]) {
        const bx = sign * zoneOffsetX;
        group.add(
          makeCylinderPart({
            radiusTop: zoneR,
            radiusBottom: zoneR,
            height: 1.5,
            radialSegments: 24,
            x: bx,
            y: h + 6.8,
            z: hobZ - 10,
            role: 'sanitaryMetal',
            materials,
            edges: false,
          })
        );
        group.add(
          makeCylinderPart({
            radiusTop: zoneR - 6,
            radiusBottom: zoneR - 6,
            height: 1.8,
            radialSegments: 24,
            x: bx,
            y: h + 7,
            z: hobZ - 10,
            role: 'applianceGunmetal',
            materials,
            edges: false,
          })
        );
      }

      // 前沿极细滑控触控条
      group.add(
        makeBoxPart({
          w: hobW * 0.34,
          h: 1.6,
          d: 14,
          x: 0,
          y: h + 6.8,
          z: hobZ + hobD * 0.37,
          role: 'sanitaryMetal',
          materials,
          edges: false,
        })
      );

      return group;
    },
  },

  {
    id: 'kitchen_wall_cabinet',
    nameZh: '厨房吊柜',
    nameEn: 'Kitchen Wall Cabinet',
    category: 'kitchen',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1200, depth: 350, height: 740 },
    minSize: { width: 400, depth: 280, height: 450 },
    maxSize: { width: 3200, depth: 450, height: 1100 },
    defaultElevationKey: 'ergonomics.kitchenWallCabinetBottom',
    defaultElevationMm: 1500,
    tags: ['吊柜', '厨房吊柜', '壁柜', '上柜', 'wall cabinet', 'upper cabinet'],
    description: '现代极简无拉手厨房吊柜，按宽度模数细分为平板门板，底部原位内嵌洗台灯槽',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const doorT = 18;
      const carcassD = Math.max(120, d - doorT - 2);
      const underPullDrop = 14;

      // 吊柜箱体（底面留出 14mm 门板下延隐形拉手空间）
      group.add(
        makeBoxPart({
          w,
          h: h - underPullDrop,
          d: carcassD,
          x: 0,
          y: underPullDrop + (h - underPullDrop) / 2,
          z: carcassD / 2,
          role: 'cabinetKitchen',
          materials,
          edges: false,
        })
      );

      // 吊柜底部原位内嵌铝槽灯带（贴合下延免拉手扣槽，直接照明下方操作台面）
      addEmbeddedLedChannel(group, {
        length: Math.max(160, w - 28),
        x: 0,
        y: underPullDrop - 2,
        z: Math.min(carcassD - 28, Math.max(46, carcassD * 0.36)),
        facing: 'down',
        channelWidthMm: 16,
        channelDepthMm: 9,
        zone: 'cabinet_under',
        materials,
      });

      // 极简无拉手细分上柜门板
      const doorCount = w <= 560 ? 1 : Math.max(2, Math.round(w / 460));
      const gap = 3;
      const doorW = (w - gap * (doorCount - 1) - 2) / doorCount;
      for (let i = 0; i < doorCount; i++) {
        const dx = -(w - 2) / 2 + doorW / 2 + i * (doorW + gap);
        group.add(
          makeBoxPart({
            w: doorW,
            h,
            d: doorT,
            x: dx,
            y: h / 2,
            z: d - doorT / 2,
            role: 'cabinetKitchen',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      return group;
    },
  },

  {
    id: 'kitchen_tall_cabinet',
    nameZh: '厨房高柜/电器柜',
    nameEn: 'Kitchen Tall Appliance Cabinet',
    category: 'kitchen',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 600, depth: 600, height: 2200 },
    minSize: { width: 500, depth: 500, height: 1800 },
    maxSize: { width: 1200, depth: 750, height: 2800 },
    clearance: { front: 900 },
    tags: ['高柜', '电器柜', '蒸烤箱柜', '高立柜', 'tall cabinet', 'oven tower', 'pantry'],
    description: '通顶现代整体厨房高柜与中段深曜石嵌入式蒸烤一体机电器塔',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const toeH = Math.min(95, h * 0.048);
      const sideT = 18;
      const innerW = w - sideT * 2;
      const carcassD = Math.max(200, d - 24);

      // 95mm 统一深钛灰内退踢脚线 + 左右侧板 + 后背主箱体
      group.add(
        makeBoxPart({
          w: w - 2,
          h: toeH,
          d: Math.max(120, d - 58),
          x: 0,
          y: toeH / 2,
          z: Math.max(120, d - 58) / 2,
          role: 'windowFrame',
          materials,
          edges: false,
        })
      );
      for (const sign of [-1, 1]) {
        group.add(
          makeBoxPart({
            w: sideT,
            h: h - toeH,
            d,
            x: sign * (w / 2 - sideT / 2),
            y: toeH + (h - toeH) / 2,
            z: d / 2,
            role: 'cabinetKitchen',
            materials,
            edges: false,
          })
        );
      }
      group.add(
        makeBoxPart({
          w: innerW,
          h: h - toeH,
          d: carcassD,
          x: 0,
          y: toeH + (h - toeH) / 2,
          z: carcassD / 2,
          role: 'windowFrame',
          materials,
          edges: false,
        })
      );

      // 下段双抽屉存储区（860mm 标高对齐地柜台面）
      const nicheBottom = Math.min(860, h * 0.39);
      const nicheTop = Math.min(h - 360, h * 0.74);
      const lowerH = Math.max(200, nicheBottom - toeH - 18);
      const drawerGap = 4;
      const drawerH = (lowerH - drawerGap) / 2;
      for (let i = 0; i < 2; i++) {
        const dy = toeH + 2 + drawerH / 2 + i * (drawerH + drawerGap);
        group.add(
          makeBoxPart({
            w: innerW - 3,
            h: drawerH,
            d: 18,
            x: 0,
            y: dy,
            z: d - 9,
            role: 'cabinetKitchen',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 中段嵌入式深曜石电器龛位（下置大烤箱 + 上置微蒸烤）
      const nicheH = Math.max(360, nicheTop - nicheBottom);
      const ovenH = Math.min(460, nicheH * 0.56);
      const ovenY = nicheBottom + 8 + ovenH / 2;
      const appFrontZ = d - 20;

      group.add(
        makeBoxPart({
          w: innerW - 4,
          h: ovenH,
          d: 22,
          x: 0,
          y: ovenY,
          z: appFrontZ,
          role: 'applianceGunmetal',
          materials,
          edges: false,
        })
      );
      // 烤箱视窗与极细拉丝金属门把手
      group.add(
        makeBoxPart({
          w: innerW - 44,
          h: ovenH * 0.54,
          d: 4,
          x: 0,
          y: ovenY - ovenH * 0.08,
          z: appFrontZ + 12,
          role: 'glass',
          materials,
          edges: false,
        })
      );
      group.add(
        makeBoxPart({
          w: innerW - 60,
          h: 9,
          d: 12,
          x: 0,
          y: ovenY + ovenH * 0.28,
          z: appFrontZ + 14,
          role: 'sanitaryMetal',
          materials,
          edges: false,
        })
      );

      // 上层嵌入式微蒸烤一体机
      const microH = nicheH - ovenH - 28;
      if (microH >= 180) {
        const microY = nicheBottom + 18 + ovenH + microH / 2;
        group.add(
          makeBoxPart({
            w: innerW - 4,
            h: microH,
            d: 22,
            x: 0,
            y: microY,
            z: appFrontZ,
            role: 'applianceGunmetal',
            materials,
            edges: false,
          })
        );
        group.add(
          makeBoxPart({
            w: innerW - 48,
            h: microH * 0.56,
            d: 4,
            x: 0,
            y: microY - microH * 0.06,
            z: appFrontZ + 12,
            role: 'glass',
            materials,
            edges: false,
          })
        );
        group.add(
          makeBoxPart({
            w: innerW - 60,
            h: 8,
            d: 10,
            x: 0,
            y: microY + microH * 0.28,
            z: appFrontZ + 14,
            role: 'sanitaryMetal',
            materials,
            edges: false,
          })
        );
      }

      // 龛位上下层板收口 + 顶部嵌入式补光灯槽
      for (const shelfY of [nicheBottom + 3, nicheTop - 3]) {
        group.add(
          makeBoxPart({
            w: innerW,
            h: 6,
            d: d - 4,
            x: 0,
            y: shelfY,
            z: (d - 4) / 2,
            role: 'cabinetKitchen',
            materials,
            edges: false,
          })
        );
      }
      addEmbeddedLedChannel(group, {
        length: Math.max(160, innerW - 24),
        x: 0,
        y: nicheTop - 10,
        z: d - 22,
        facing: 'down',
        channelWidthMm: 14,
        channelDepthMm: 8,
        zone: 'cabinet_under',
        materials,
      });

      // 上段通顶极简储物柜门
      const upperH = Math.max(120, h - nicheTop - 4);
      const upperDoors = w >= 760 ? Math.max(2, Math.round(w / 440)) : 1;
      const uGap = 3;
      const uDoorW = (innerW - 3 - uGap * (upperDoors - 1)) / upperDoors;
      for (let i = 0; i < upperDoors; i++) {
        const ux = -(innerW - 3) / 2 + uDoorW / 2 + i * (uDoorW + uGap);
        group.add(
          makeBoxPart({
            w: uDoorW,
            h: upperH,
            d: 18,
            x: ux,
            y: nicheTop + 4 + upperH / 2,
            z: d - 9,
            role: 'cabinetKitchen',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      return group;
    },
  },

  {
    id: 'range_hood',
    nameZh: '抽油烟机',
    nameEn: 'Range Hood',
    category: 'kitchen',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 480, height: 650 },
    minSize: { width: 600, depth: 380, height: 450 },
    maxSize: { width: 1200, depth: 600, height: 1000 },
    defaultElevationKey: 'mep.rangeHoodBottomHeight',
    defaultElevationMm: 1550,
    tags: ['油烟机', '抽油烟机', '烟机', '吸油烟机', 'T型烟机', 'range hood', 'extractor hood'],
    description: '欧式/T 型顶吸抽油烟机白模，含宽幅集烟罩、前部触控饰条、底部滤网及双段伸缩烟道',
    build: (ctx) => buildApplianceFallback(ctx, 'range_hood'),
  },

  {
    id: 'fridge_double',
    nameZh: '双开门冰箱',
    nameEn: 'Double-Door Refrigerator',
    category: 'kitchen',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 680, height: 1850 },
    minSize: { width: 650, depth: 580, height: 1600 },
    maxSize: { width: 1150, depth: 850, height: 2150 },
    clearance: { front: 850 },
    tags: ['冰箱', '双开门冰箱', '对开门冰箱', '十字门冰箱', 'fridge', 'refrigerator', 'double door fridge'],
    description: '现代嵌入式双开门冰箱白模，含竖向对开门缝、内凹扣手槽及上下分层显影缝',
    build: (ctx) => buildApplianceFallback(ctx, 'fridge_double'),
  },

  {
    id: 'bathroom_vanity',
    nameZh: '浴室洗手台柜',
    nameEn: 'Bathroom Vanity',
    category: 'bathroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 500, height: 830 },
    minSize: { width: 550, depth: 400, height: 740 },
    maxSize: { width: 1800, depth: 600, height: 900 },
    clearance: { front: 750 },
    tags: ['浴室柜', '洗手台', '洗脸盆', '台盆柜', 'vanity', 'bathroom vanity', 'washbasin'],
    description: '极简浴室洗手台柜，含金属高脚/悬浮柜体、一体下沉台盆与极简柱状水龙头',
    build: (ctx) => buildCabinetFallback(ctx, { bodyRole: 'cabinet', topRole: 'stoneCounter', kickH: 180 }),
  },

  {
    id: 'mirror_cabinet',
    nameZh: '浴室镜柜',
    nameEn: 'Bathroom Mirror Cabinet',
    category: 'bathroom',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 160, height: 750 },
    minSize: { width: 500, depth: 120, height: 550 },
    maxSize: { width: 1800, depth: 220, height: 1000 },
    defaultElevationKey: 'ergonomics.mirrorCabinetBottom',
    defaultElevationMm: 1320,
    tags: ['镜柜', '浴室镜', '化妆镜柜', 'mirror cabinet', 'medicine cabinet'],
    description: '浴室收纳镜柜，含主体柜箱、金属质感镜面底层与玻璃前镜面分缝门板',
    build: (ctx) =>
      buildCabinetFallback(ctx, {
        bodyRole: 'glass',
        kickH: 0,
        leds: [
          { zone: 'cabinet_under', facing: 'down', yFrac: 0.02, zFrac: 0.45 },
          { zone: 'cabinet_under', facing: 'up', yFrac: 0.98, zFrac: 0.15 },
        ],
      }),
  },

  {
    id: 'toilet_standard',
    nameZh: '坐便器/智能马桶',
    nameEn: 'Standard / Smart Toilet',
    category: 'bathroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 400, depth: 680, height: 740 },
    minSize: { width: 340, depth: 560, height: 420 },
    maxSize: { width: 480, depth: 780, height: 850 },
    clearance: { front: 600, left: 200, right: 200 },
    tags: ['马桶', '坐便器', '智能马桶', '卫浴', 'toilet', 'wc', 'smart toilet'],
    description: '建筑化雕塑感坐便器白模，含后置水箱/主机、曲面底座、低多边形椭圆形陶瓷缸体及盖板',
    build: (ctx) => buildApplianceFallback(ctx, 'toilet_standard'),
  },

  {
    id: 'shower_enclosure',
    nameZh: '玻璃淋浴房',
    nameEn: 'Glass Shower Enclosure',
    category: 'bathroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 950, depth: 950, height: 2100 },
    minSize: { width: 800, depth: 800, height: 1900 },
    maxSize: { width: 1600, depth: 1400, height: 2400 },
    clearance: { front: 650 },
    tags: ['淋浴房', '玻璃隔断', '淋浴间', '干湿分离', 'shower enclosure', 'shower cabin', 'glass shower'],
    description: '直角转角玻璃淋浴房，含低矮石材挡水基座、纤细金属框、半透明玻璃门及长条拉手',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const curbH = 52;
      const curbW = 48;
      const frameT = 24;
      const glassH = Math.max(400, h - curbH - 46);
      const glassY = curbH + 20 + glassH / 2;

      // 1. 底部淋浴盘与地漏 + 四周石材挡水条
      group.add(
        makeBoxPart({
          w: w - 8,
          h: 22,
          d: d - 8,
          x: 0,
          y: 11,
          z: d / 2,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: 90,
          h: 3,
          d: 90,
          x: 0,
          y: 23.5,
          z: d / 2,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 前沿、右侧及靠墙微挡水基座
      group.add(
        makeBoxPart({
          w,
          h: curbH,
          d: curbW,
          x: 0,
          y: curbH / 2,
          z: d - curbW / 2,
          role: 'furnitureAccent',
          materials,
          edges,
        })
      );
      group.add(
        makeBoxPart({
          w: curbW,
          h: curbH,
          d: d - curbW,
          x: w / 2 - curbW / 2,
          y: curbH / 2,
          z: (d - curbW) / 2,
          role: 'furnitureAccent',
          materials,
          edges,
        })
      );

      // 2. 纤细金属框架（底槽、顶框及四角竖挺）
      const cornerX = w / 2 - curbW / 2;
      const frontZ = d - curbW / 2;
      const framePosts: Array<[number, number]> = [
        [-w / 2 + frameT / 2, frontZ],
        [cornerX, frontZ],
        [cornerX, frameT / 2],
      ];
      for (const [px, pz] of framePosts) {
        group.add(
          makeBoxPart({
            w: frameT,
            h: h - curbH,
            d: frameT,
            x: px,
            y: curbH + (h - curbH) / 2,
            z: pz,
            role: 'metal',
            materials,
            edges,
          })
        );
      }

      // 前侧与右侧底/顶水平型材
      const frontSpan = cornerX + w / 2 - frameT / 2;
      const frontMidX = (-w / 2 + frameT + cornerX - frameT / 2) / 2;
      for (const barY of [curbH + 10, h - 13]) {
        const barH = barY < h / 2 ? 20 : 26;
        group.add(
          makeBoxPart({
            w: frontSpan,
            h: barH,
            d: frameT,
            x: frontMidX,
            y: barY,
            z: frontZ,
            role: 'metal',
            materials,
            edges,
          })
        );
        group.add(
          makeBoxPart({
            w: frameT,
            h: barH,
            d: frontZ - frameT / 2,
            x: cornerX,
            y: barY,
            z: (frontZ + frameT / 2) / 2,
            role: 'metal',
            materials,
            edges,
          })
        );
      }

      // 3. 前侧固定玻璃 + 玻璃移门/平开门 + 长拉手
      const clearFrontW = Math.max(200, frontSpan - frameT);
      const fixedW = clearFrontW * 0.38;
      const doorW = clearFrontW - fixedW - 8;
      const frontStart = -w / 2 + frameT;

      group.add(
        makeBoxPart({
          w: fixedW,
          h: glassH,
          d: 10,
          x: frontStart + fixedW / 2,
          y: glassY,
          z: frontZ,
          role: 'glass',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: doorW,
          h: glassH,
          d: 10,
          x: frontStart + fixedW + 8 + doorW / 2,
          y: glassY,
          z: frontZ,
          role: 'glass',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 玻璃门竖向金属条形拉手
      const handleX = frontStart + fixedW + 46;
      const handleY = Math.min(h - 240, 1100);
      group.add(
        makeCylinderPart({
          radiusTop: 10,
          radiusBottom: 10,
          height: 320,
          radialSegments: 10,
          x: handleX,
          y: handleY,
          z: frontZ + 14,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 4. 右侧整面透明玻璃隔断
      const sideGlassD = Math.max(200, frontZ - frameT);
      group.add(
        makeBoxPart({
          w: 10,
          h: glassH,
          d: sideGlassD,
          x: cornerX,
          y: glassY,
          z: frameT + sideGlassD / 2,
          role: 'glass',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
  },

  {
    id: 'shower_set',
    nameZh: '淋浴花洒套装',
    nameEn: 'Rain Shower Set',
    category: 'bathroom',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 280, depth: 360, height: 1150 },
    minSize: { width: 200, depth: 280, height: 900 },
    maxSize: { width: 400, depth: 500, height: 1400 },
    defaultElevationKey: 'ergonomics.showerValveHeight',
    defaultElevationMm: 1050,
    tags: ['花洒', '淋浴花洒', '雨淋花洒', '混水阀', 'shower', 'shower set', 'rain shower'],
    description: '壁挂恒温淋浴花洒套装，含底部恒温混水阀杠（Y=0）、立管、手持花洒及顶部大顶喷圆盘（Y≈1100）',
    build: (ctx) => buildApplianceFallback(ctx, 'shower_set'),
  },

  {
    id: 'kitchen_island',
    nameZh: '独立厨房中岛',
    nameEn: 'Kitchen Island',
    category: 'kitchen',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 2200, depth: 950, height: 900 },
    minSize: { width: 1200, depth: 650, height: 800 },
    maxSize: { width: 3800, depth: 1400, height: 1050 },
    clearance: { front: 900, back: 900, left: 800, right: 800 },
    tags: ['中岛', '中岛台', '厨房中岛', '岛台', '吧台', 'kitchen island', 'bar counter', 'breakfast bar'],
    description: '现代极简瀑布式岩板中岛吧台，含内退踢脚底座、双面收纳柜体、前缘吧椅悬挑膝部空间与嵌入式备菜槽',
    build: (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'island' }),
  },

  {
    id: 'bar_stool',
    nameZh: '高脚吧台椅',
    nameEn: 'Counter Bar Stool',
    category: 'dining',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 420, depth: 440, height: 760 },
    minSize: { width: 340, depth: 360, height: 620 },
    maxSize: { width: 560, depth: 560, height: 920 },
    clearance: { back: 500 },
    tags: ['吧台椅', '高脚凳', '吧凳', 'bar stool', 'high stool', 'counter stool'],
    description: '细钢架高脚吧台椅，含哑光金属外倾细腿与四向踩脚横档、微弧实木托座、厚软座垫及低矮包裹腰靠',
    build: (ctx) => buildChairFallback(ctx, { style: 'stool', pivotZ: 'center', seatRole: 'sofaFabric', legRole: 'metal' }),
  },

  {
    id: 'bathtub',
    nameZh: '独立式蛋形浴缸',
    nameEn: 'Freestanding Soaking Bathtub',
    category: 'bathroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1650, depth: 780, height: 580 },
    minSize: { width: 1200, depth: 680, height: 480 },
    maxSize: { width: 2000, depth: 980, height: 700 },
    clearance: { front: 650, left: 200, right: 200 },
    tags: ['浴缸', '独立浴缸', '泡澡缸', '蛋形浴缸', 'bathtub', 'tub', 'soaking tub'],
    description: '建筑白模极简蛋形独立式浴缸，含流畅椭圆陶瓷外裙缸体、微收口光滑边缘、内凹缸盆与落地柱式出水龙头',
    build: ({ size, materials, showEdges }) => {
      const group = new THREE.Group();
      const { width: w, depth: d, height: h } = size;
      const hlp = createFallbackHelpers(group, materials, showEdges);
      const wallT = clamp(Math.min(w, d) * 0.085, 58, 86);
      const floorT = 92;
      const innerW = Math.max(400, w - wallT * 2);
      const innerD = Math.max(300, d - wallT * 2);
      const sideH = h - floorT;

      hlp.box(w, floorT, d, 0, floorT * 0.5, 0, 'sanitaryCeramic', { radiusMm: 8, subtleEdges: true });
      for (const sz of [-(d * 0.5 - wallT * 0.5), d * 0.5 - wallT * 0.5]) {
        hlp.box(w, sideH, wallT, 0, floorT + sideH * 0.5, sz, 'sanitaryCeramic', { radiusMm: 10, subtleEdges: true });
      }
      for (const sx of [-(w * 0.5 - wallT * 0.5), w * 0.5 - wallT * 0.5]) {
        hlp.box(wallT, sideH, innerD, sx, floorT + sideH * 0.5, 0, 'sanitaryCeramic', { radiusMm: 10, subtleEdges: true });
      }

      const waterMat = new THREE.MeshPhysicalMaterial({
        color: 0x7dd3fc,
        roughness: 0.08,
        metalness: 0.04,
        clearcoat: 0.95,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const waterMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(mm(innerW - 12), mm(innerD - 12)),
        waterMat
      );
      waterMesh.name = 'bathWaterSurface';
      waterMesh.rotation.x = -Math.PI * 0.5;
      waterMesh.position.set(0, mm(h - 95), 0);
      waterMesh.userData.isDynamicPart = true;
      group.add(waterMesh);
      group.userData.ownedMaterials = [waterMat];

      hlp.box(110, 22, 58, w * 0.5 - wallT * 0.5 - 38, h + 18, 0, 'sanitaryMetal', { edges: false, radiusMm: 4 });
      return group;
    },
  },

  {
    id: 'double_vanity',
    nameZh: '双盆浴室洗手台',
    nameEn: 'Double Bathroom Vanity',
    category: 'bathroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1500, depth: 520, height: 830 },
    minSize: { width: 1150, depth: 440, height: 740 },
    maxSize: { width: 2400, depth: 620, height: 900 },
    clearance: { front: 750 },
    tags: ['双盆浴室柜', '双台盆', '双人洗手台', '主卫洗手台', 'double vanity', 'double sink'],
    description: '宽幅双人主卫浴室洗手台柜，含双联金属高脚实木吊柜体、一体双下沉陶瓷台盆及双极简龙头',
    build: (ctx) => buildCabinetFallback(ctx, { bodyRole: 'cabinet', topRole: 'stoneCounter', kickH: 180 }),
  },
];

import * as THREE from 'three';
import {
  addEdgeLines,
  addEmbeddedLedChannel,
  addFourLegs,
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

/** 创建低多边形椭圆锥台 Mesh（供坐便器底座与陶瓷缸体使用） */
function makeEllipticalCylinderPart(opts: {
  radiusTop: number;
  radiusBottom: number;
  height: number;
  widthTop: number;
  depthTop: number;
  radialSegments?: number;
  x?: number;
  y: number;
  z: number;
  role: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges: boolean;
  subtleEdges?: boolean;
}): THREE.Mesh {
  const rTop = opts.radiusTop;
  const geo = new THREE.CylinderGeometry(
    mm(rTop),
    mm(opts.radiusBottom),
    mm(opts.height),
    opts.radialSegments ?? 16
  );
  const mesh = new THREE.Mesh(geo, opts.materials.get(opts.role));
  mesh.scale.set(opts.widthTop / (rTop * 2), 1, opts.depthTop / (rTop * 2));
  mesh.position.set(mm(opts.x ?? 0), mm(opts.y), mm(opts.z));
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  if (opts.edges) {
    addEdgeLines(
      mesh,
      opts.subtleEdges ? opts.materials.edgeLineSubtle : opts.materials.edgeLine,
      32
    );
  }
  return mesh;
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
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const canopyH = Math.min(74, h * 0.14);
      const collarH = Math.min(34, h * 0.08);
      const chimneyH = Math.max(120, h - canopyH - collarH);
      const chimneyW = Math.min(w * 0.36, 310);
      const chimneyD = Math.min(d * 0.56, 260);

      // 1. 集烟罩水平主体
      group.add(
        makeBoxPart({
          w,
          h: canopyH,
          d,
          x: 0,
          y: canopyH / 2,
          z: d / 2,
          role: 'furniture',
          materials,
          edges,
        })
      );
      // 底部内凹油网面板
      group.add(
        makeBoxPart({
          w: w * 0.78,
          h: 8,
          d: d * 0.72,
          x: 0,
          y: 4,
          z: d * 0.48,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 前沿触控条
      group.add(
        makeBoxPart({
          w: Math.min(360, w * 0.48),
          h: Math.min(26, canopyH * 0.45),
          d: 6,
          x: 0,
          y: canopyH * 0.5,
          z: d - 3,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 2. 过渡底座与双节T型垂直烟道
      group.add(
        makeBoxPart({
          w: chimneyW + 64,
          h: collarH,
          d: chimneyD + 44,
          x: 0,
          y: canopyH + collarH / 2,
          z: (chimneyD + 44) / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const lowerChimneyH = chimneyH * 0.55;
      const upperChimneyH = chimneyH - lowerChimneyH;
      group.add(
        makeBoxPart({
          w: chimneyW,
          h: lowerChimneyH,
          d: chimneyD,
          x: 0,
          y: canopyH + collarH + lowerChimneyH / 2,
          z: chimneyD / 2,
          role: 'furniture',
          materials,
          edges,
        })
      );
      group.add(
        makeBoxPart({
          w: chimneyW - 12,
          h: upperChimneyH,
          d: chimneyD - 8,
          x: 0,
          y: h - upperChimneyH / 2,
          z: (chimneyD - 8) / 2,
          role: 'furnitureSoft',
          materials,
          edges,
        })
      );

      return group;
    },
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
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const toeH = 38;
      const topCapH = 26;
      const doorT = 54;
      const bodyD = Math.max(200, d - doorT - 6);
      const bodyH = h - toeH;

      // 底部散热踢脚与主箱体
      group.add(
        makeBoxPart({
          w: w - 12,
          h: toeH,
          d: bodyD - 20,
          x: 0,
          y: toeH / 2,
          z: (bodyD - 20) / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w,
          h: bodyH,
          d: bodyD,
          x: 0,
          y: toeH + bodyH / 2,
          z: bodyD / 2,
          role: 'furnitureAccent',
          materials,
          edges,
        })
      );
      group.add(
        makeBoxPart({
          w,
          h: topCapH,
          d: doorT,
          x: 0,
          y: h - topCapH / 2,
          z: bodyD + doorT / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 中央竖向扣手暗槽衬底 + 上下分缝（十字对开暗线层次）
      const doorAreaBottom = toeH + 4;
      const doorAreaTop = h - topCapH - 4;
      const doorAreaH = doorAreaTop - doorAreaBottom;
      const hSplitY = doorAreaBottom + doorAreaH * 0.36;
      const hGap = 10;
      const vGap = 14;
      const leafW = (w - vGap) / 2;

      // 中央内凹金属扣手阴影背衬
      group.add(
        makeBoxPart({
          w: 28,
          h: doorAreaH,
          d: 14,
          x: 0,
          y: doorAreaBottom + doorAreaH / 2,
          z: d - doorT + 8,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const lowerH = hSplitY - doorAreaBottom - hGap / 2;
      const upperH = doorAreaTop - hSplitY - hGap / 2;
      const lowerY = doorAreaBottom + lowerH / 2;
      const upperY = hSplitY + hGap / 2 + upperH / 2;

      for (const sign of [-1, 1]) {
        const lx = sign * (leafW / 2 + vGap / 2);
        // 上下门扇面板
        for (const [cy, ch] of [
          [lowerY, lowerH],
          [upperY, upperH],
        ]) {
          group.add(
            makeBoxPart({
              w: leafW,
              h: ch,
              d: doorT,
              x: lx,
              y: cy,
              z: d - doorT / 2,
              role: 'furniture',
              materials,
              edges,
            })
          );
        }
        // 内侧隐形垂直拉手金属槽条
        group.add(
          makeBoxPart({
            w: 8,
            h: doorAreaH * 0.72,
            d: 10,
            x: sign * (vGap / 2 + 2),
            y: doorAreaBottom + doorAreaH * 0.5,
            z: d - 12,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 左侧门极简数显控制区
      group.add(
        makeBoxPart({
          w: 68,
          h: 22,
          d: 4,
          x: -(leafW / 2 + vGap / 2),
          y: upperY + upperH * 0.14,
          z: d - 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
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
    build: ({ size, materials, params, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const legH = Math.min(250, h * 0.31);
      const counterT = 40;
      const bodyH = Math.max(220, h - legH - counterT);
      const bodyD = d - 18;

      if (params?.floating !== true) {
        addFourLegs(group, w, d - 10, legH, 22, 42, materials, {
          zOrigin: 'back',
          role: 'metal',
          round: true,
        });
      }

      // 柜体主箱 + 双层抽屉面板
      group.add(
        makeBoxPart({
          w,
          h: bodyH,
          d: bodyD - 16,
          x: 0,
          y: legH + bodyH / 2,
          z: (bodyD - 16) / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );
      const drawerGap = 10;
      const drawerH = (bodyH - drawerGap - 8) / 2;
      for (let i = 0; i < 2; i++) {
        const dy = legH + 4 + drawerH / 2 + i * (drawerH + drawerGap);
        group.add(
          makeBoxPart({
            w: w - 8,
            h: drawerH,
            d: 14,
            x: 0,
            y: dy,
            z: bodyD - 7,
            role: 'furniture',
            materials,
            edges,
          })
        );
        group.add(
          makeBoxPart({
            w: Math.min(180, w * 0.25),
            h: 8,
            d: 8,
            x: 0,
            y: dy + drawerH * 0.28,
            z: bodyD + 1,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 一体陶瓷台面围绕下沉盆开孔
      const basinW = Math.min(w * 0.58, 520);
      const basinD = Math.min(d - 140, 310);
      const basinZ = Math.min(d - 42 - basinD / 2, Math.max(96 + basinD / 2, d * 0.57));
      const sideW = Math.max(24, (w - basinW) / 2);
      const counterY = h - counterT / 2;

      for (const sign of [-1, 1]) {
        group.add(
          makeBoxPart({
            w: sideW,
            h: counterT,
            d,
            x: sign * (w / 2 - sideW / 2),
            y: counterY,
            z: d / 2,
            role: 'furniture',
            materials,
            edges,
          })
        );
      }
      const backBridgeD = Math.max(20, basinZ - basinD / 2);
      const frontBridgeD = Math.max(20, d - (basinZ + basinD / 2));
      group.add(
        makeBoxPart({
          w: basinW,
          h: counterT,
          d: backBridgeD,
          x: 0,
          y: counterY,
          z: backBridgeD / 2,
          role: 'furniture',
          materials,
          edges,
        })
      );
      group.add(
        makeBoxPart({
          w: basinW,
          h: counterT,
          d: frontBridgeD,
          x: 0,
          y: counterY,
          z: d - frontBridgeD / 2,
          role: 'furniture',
          materials,
          edges,
        })
      );
      // 20mm 微档水背条
      group.add(
        makeBoxPart({
          w,
          h: 20,
          d: 14,
          x: 0,
          y: h + 10,
          z: 7,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      addRecessedBasin(group, {
        basinW,
        basinD,
        basinDepth: 112,
        counterTopY: h,
        centerZ: basinZ,
        wallRole: 'furnitureSoft',
        materials,
        edges,
      });

      const faucetZ = Math.max(46, basinZ - basinD / 2 - 32);
      addMinimalistFaucet(group, {
        baseY: h,
        baseZ: faucetZ,
        heightMm: 145,
        reachMm: Math.min(125, basinZ - faucetZ + 18),
        materials,
        edges,
      });

      return group;
    },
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
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const doorT = 20;
      const boxD = Math.max(60, d - doorT);

      // 主体收纳柜箱 + 底部/顶部内嵌补光灯槽（模型本体原生发光）
      group.add(
        makeBoxPart({
          w,
          h: h - 16,
          d: boxD,
          x: 0,
          y: 16 + (h - 16) / 2,
          z: boxD / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );
      addEmbeddedLedChannel(group, {
        length: Math.max(180, w - 28),
        x: 0,
        y: 12,
        z: Math.min(44, boxD * 0.42),
        facing: 'down',
        channelWidthMm: 15,
        channelDepthMm: 9,
        zone: 'cabinet_under',
        materials,
      });
      addEmbeddedLedChannel(group, {
        length: Math.max(180, w - 28),
        x: 0,
        y: h - 5,
        z: 16,
        facing: 'up',
        channelWidthMm: 15,
        channelDepthMm: 9,
        zone: 'cabinet_under',
        materials,
      });

      // 细分镜面柜门（金属反光基底 + 玻璃镀层）
      const doorCount = w <= 560 ? 1 : Math.max(2, Math.round(w / 440));
      const gap = 4;
      const doorW = (w - gap * (doorCount - 1)) / doorCount;
      for (let i = 0; i < doorCount; i++) {
        const dx = -w / 2 + doorW / 2 + i * (doorW + gap);
        group.add(
          makeBoxPart({
            w: doorW,
            h,
            d: 10,
            x: dx,
            y: h / 2,
            z: boxD + 5,
            role: 'furnitureAccent',
            materials,
            edges,
          })
        );
        group.add(
          makeBoxPart({
            w: doorW - 6,
            h: h - 6,
            d: 6,
            x: dx,
            y: h / 2,
            z: d - 7,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeBoxPart({
            w: doorW - 6,
            h: h - 6,
            d: 4,
            x: dx,
            y: h / 2,
            z: d - 2,
            role: 'glass',
            materials,
            edges: false,
          })
        );
      }

      return group;
    },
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
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const tankD = Math.min(180, d * 0.27);
      const seatH = Math.min(410, h * 0.56);
      const hasTallTank = h > seatH + 90;

      // 1. 后置水箱（高度降为 <=500mm 时自适应为无水箱智能一体机样式）
      if (hasTallTank) {
        const lidH = 18;
        group.add(
          makeBoxPart({
            w: w * 0.92,
            h: h - lidH,
            d: tankD,
            x: 0,
            y: (h - lidH) / 2,
            z: tankD / 2,
            role: 'furniture',
            materials,
            edges,
          })
        );
        group.add(
          makeBoxPart({
            w: w * 0.96,
            h: lidH,
            d: tankD + 8,
            x: 0,
            y: h - lidH / 2,
            z: (tankD + 8) / 2,
            role: 'furnitureSoft',
            materials,
            edges,
          })
        );
        group.add(
          makeCylinderPart({
            radiusTop: 22,
            radiusBottom: 22,
            height: 4,
            radialSegments: 12,
            x: 0,
            y: h - 2,
            z: tankD / 2,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      } else {
        group.add(
          makeBoxPart({
            w: w * 0.88,
            h: seatH - 12,
            d: tankD,
            x: 0,
            y: (seatH - 12) / 2,
            z: tankD / 2,
            role: 'furniture',
            materials,
            edges,
          })
        );
      }

      // 2. 雕塑感底座与后裙边
      const pedH = Math.max(120, seatH - 140);
      group.add(
        makeBoxPart({
          w: w * 0.66,
          h: pedH,
          d: d * 0.34,
          x: 0,
          y: pedH / 2,
          z: tankD * 0.48 + d * 0.17,
          role: 'furniture',
          materials,
          edges,
        })
      );

      const bowlD = d - tankD + 16;
      const bowlZ = (tankD + d - 16) / 2;
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: 112,
          radiusBottom: 88,
          height: pedH,
          widthTop: w * 0.72,
          depthTop: bowlD * 0.74,
          radialSegments: 14,
          y: pedH / 2,
          z: bowlZ - 14,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 3. 椭圆低多边形陶瓷缸体 + 内凹沿口
      const bowlH = Math.max(100, seatH - pedH - 22);
      const bowlY = pedH + bowlH / 2;
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: 100,
          radiusBottom: 78,
          height: bowlH,
          widthTop: w * 0.92,
          depthTop: bowlD,
          radialSegments: 16,
          y: bowlY,
          z: bowlZ,
          role: 'furniture',
          materials,
          edges,
        })
      );
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: 100,
          radiusBottom: 98,
          height: 6,
          widthTop: w * 0.72,
          depthTop: bowlD * 0.78,
          radialSegments: 16,
          y: seatH - 23,
          z: bowlZ + 4,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 4. 坐圈与闭合盖板 + 右侧智能旋钮
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: 100,
          radiusBottom: 100,
          height: 12,
          widthTop: w * 0.88,
          depthTop: bowlD - 10,
          radialSegments: 16,
          y: seatH - 16,
          z: bowlZ - 2,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: 100,
          radiusBottom: 100,
          height: 10,
          widthTop: w * 0.85,
          depthTop: bowlD - 16,
          radialSegments: 16,
          y: seatH - 5,
          z: bowlZ - 4,
          role: 'furniture',
          materials,
          edges,
        })
      );
      group.add(
        makeBoxPart({
          w: 14,
          h: 16,
          d: 36,
          x: w * 0.44,
          y: seatH - 20,
          z: tankD + 55,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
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
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const valveY = 25;
      const valveZ = 54;
      const valveSpan = Math.min(w, 250);
      const escX = Math.min(75, valveSpan * 0.34);

      // 1. 底部贴墙装饰盖与恒温混水阀横杠（最低沿严格对齐 Y=0）
      for (const sign of [-1, 1]) {
        group.add(
          makeCylinderPart({
            radiusTop: 25,
            radiusBottom: 25,
            height: 28,
            radialSegments: 12,
            x: sign * escX,
            y: valveY,
            z: 14,
            rotX: Math.PI / 2,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeCylinderPart({
            radiusTop: 12,
            radiusBottom: 12,
            height: 30,
            radialSegments: 10,
            x: sign * escX,
            y: valveY,
            z: 36,
            rotX: Math.PI / 2,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }
      group.add(
        makeCylinderPart({
          radiusTop: 18,
          radiusBottom: 18,
          height: valveSpan,
          radialSegments: 12,
          x: 0,
          y: valveY,
          z: valveZ,
          rotZ: Math.PI / 2,
          role: 'metal',
          materials,
          edges,
        })
      );
      // 阀体下出水嘴
      group.add(
        makeBoxPart({
          w: 22,
          h: 22,
          d: 32,
          x: 0,
          y: 12,
          z: valveZ + 18,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 2. 垂直淋浴立管与墙面固定支架
      const topArmY = h - 22;
      const riserH = Math.max(400, topArmY - valveY);
      group.add(
        makeCylinderPart({
          radiusTop: 10,
          radiusBottom: 10,
          height: riserH,
          radialSegments: 10,
          x: 0,
          y: valveY + riserH / 2,
          z: valveZ,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: 22,
          h: 22,
          d: valveZ,
          x: 0,
          y: h * 0.72,
          z: valveZ / 2,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 手持花洒滑座与花洒头
      const handY = h * 0.38;
      group.add(
        makeBoxPart({
          w: 58,
          h: 26,
          d: 26,
          x: -24,
          y: handY,
          z: valveZ,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: 9,
          radiusBottom: 7,
          height: 150,
          radialSegments: 8,
          x: -48,
          y: handY - 25,
          z: valveZ + 14,
          rotX: 0.2,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: 28,
          radiusBottom: 16,
          height: 18,
          radialSegments: 12,
          x: -48,
          y: handY + 52,
          z: valveZ + 28,
          rotX: Math.PI * 0.38,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 3. 顶部水平伸出臂与雨淋大顶喷圆盘（Y ≈ 1100mm）
      const showerR = Math.min(w * 0.4, d * 0.31, 108);
      const showerZ = Math.min(d - showerR, Math.max(valveZ + showerR + 30, 240));
      const armLen = Math.max(80, showerZ - valveZ);

      group.add(
        makeCylinderPart({
          radiusTop: 10,
          radiusBottom: 10,
          height: armLen,
          radialSegments: 10,
          x: 0,
          y: topArmY,
          z: valveZ + armLen / 2,
          rotX: Math.PI / 2,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: 9,
          radiusBottom: 9,
          height: 36,
          radialSegments: 10,
          x: 0,
          y: topArmY - 18,
          z: showerZ,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const discY = topArmY - 40;
      group.add(
        makeCylinderPart({
          radiusTop: showerR,
          radiusBottom: showerR,
          height: 14,
          radialSegments: 18,
          x: 0,
          y: discY,
          z: showerZ,
          role: 'metal',
          materials,
          edges,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: showerR * 0.88,
          radiusBottom: showerR * 0.88,
          height: 4,
          radialSegments: 18,
          x: 0,
          y: discY - 8,
          z: showerZ,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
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
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const kickH = clamp(h * 0.09, 60, 90);
      const topT = clamp(h * 0.05, 34, 48);
      const sideSlabT = clamp(w * 0.022, 34, 48);
      const overhang = clamp(d * 0.24, 180, 270);
      const cabD = Math.max(360, d - overhang);
      const cabH = Math.max(260, h - kickH - topT);
      const cabZ = -overhang * 0.42;

      // 内退踢脚底台（严格落在 y = 0）
      group.add(
        makeBoxPart({
          w: Math.max(200, w - sideSlabT * 2 - 40),
          h: kickH,
          d: Math.max(200, cabD - 64),
          x: 0,
          y: kickH * 0.5,
          z: cabZ + 12,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 主体岛台柜箱
      const innerCabW = Math.max(240, w - sideSlabT * 2);
      group.add(
        makeBoxPart({
          w: innerCabW,
          h: cabH,
          d: cabD,
          x: 0,
          y: kickH + cabH * 0.5,
          z: cabZ,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 操作侧抽屉/门板分隔缝 + 吧台侧垂直木饰面格栅
      const bayCount = Math.max(2, Math.min(4, Math.round(innerCabW / 620)));
      const bayW = (innerCabW - (bayCount - 1) * 10 - 16) / bayCount;
      for (let i = 0; i < bayCount; i++) {
        const bx = -innerCabW * 0.5 + 8 + bayW * 0.5 + i * (bayW + 10);
        group.add(
          makeBoxPart({
            w: bayW,
            h: cabH - 18,
            d: 14,
            x: bx,
            y: kickH + cabH * 0.5,
            z: cabZ - cabD * 0.5 - 7,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeBoxPart({
            w: Math.min(180, bayW * 0.36),
            h: 8,
            d: 8,
            x: bx,
            y: kickH + cabH - 44,
            z: cabZ - cabD * 0.5 - 15,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }
      group.add(
        makeBoxPart({
          w: innerCabW - 12,
          h: cabH - 12,
          d: 16,
          x: 0,
          y: kickH + cabH * 0.5,
          z: cabZ + cabD * 0.5 + 8,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 两侧岩板瀑布落地侧护板
      for (const sx of [-1, 1] as const) {
        group.add(
          makeBoxPart({
            w: sideSlabT,
            h: h - topT,
            d,
            x: sx * (w * 0.5 - sideSlabT * 0.5),
            y: (h - topT) * 0.5,
            z: 0,
            role: 'furnitureAccent',
            materials,
            edges,
          })
        );
      }

      // 整块厚岩板台面 + 微内凹备菜区
      group.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          x: 0,
          y: h - topT * 0.5,
          z: 0,
          role: 'furnitureAccent',
          materials,
          edges,
        })
      );

      const prepGroup = new THREE.Group();
      prepGroup.position.x = mm(Math.min(w * 0.24, 420));
      addRecessedBasin(prepGroup, {
        basinW: clamp(w * 0.2, 340, 460),
        basinD: clamp(d * 0.38, 280, 360),
        basinDepth: 90,
        counterTopY: h,
        centerZ: cabZ,
        wallRole: 'metal',
        materials,
        edges,
      });
      addMinimalistFaucet(prepGroup, {
        baseY: h,
        baseZ: cabZ - clamp(d * 0.19, 140, 180) - 34,
        heightMm: 185,
        reachMm: 135,
        materials,
        edges,
      });
      group.add(prepGroup);

      return group;
    },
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
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const seatY = clamp(h * 0.855, 560, h - 75);
      const padH = clamp(h * 0.082, 48, 68);
      const legH = Math.max(280, seatY - padH + 6);
      const legR = clamp(Math.min(w, d) * 0.032, 11, 15);
      const xHalf = w * 0.5 - 48;
      const zHalf = d * 0.5 - 48;

      // 四根落地细金属圆腿
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          group.add(
            makeCylinderPart({
              radiusTop: legR * 1.12,
              radiusBottom: legR * 0.86,
              height: legH,
              radialSegments: 12,
              x: sx * xHalf,
              y: legH * 0.5,
              z: sz * zHalf,
              role: 'metal',
              materials,
              edges,
              subtleEdges: true,
            })
          );
        }
      }

      // 四向踩脚横撑圈
      const footY = clamp(legH * 0.36, 180, 265);
      for (const sz of [-1, 1] as const) {
        group.add(
          makeBoxPart({
            w: xHalf * 2,
            h: 16,
            d: 16,
            x: 0,
            y: footY,
            z: sz * zHalf,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }
      for (const sx of [-1, 1] as const) {
        group.add(
          makeBoxPart({
            w: 16,
            h: 16,
            d: zHalf * 2,
            x: sx * xHalf,
            y: footY,
            z: 0,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 实木座托与羊羔绒软坐垫
      group.add(
        makeBoxPart({
          w: w - 42,
          h: 22,
          d: d - 42,
          x: 0,
          y: seatY - padH - 8,
          z: 0,
          role: 'furnitureAccent',
          materials,
          edges,
          radiusMm: 16,
        })
      );
      group.add(
        makeBoxPart({
          w: w - 16,
          h: padH,
          d: d - 18,
          x: 0,
          y: seatY - padH * 0.5,
          z: 8,
          role: 'furnitureSoft',
          materials,
          edges,
          radiusMm: 28,
        })
      );

      // 低矮弧形腰靠背
      const backH = Math.max(70, h - seatY + 24);
      group.add(
        makeBoxPart({
          w: w - 24,
          h: backH,
          d: 62,
          x: 0,
          y: h - backH * 0.5,
          z: -d * 0.5 + 42,
          role: 'furnitureSoft',
          materials,
          edges,
          radiusMm: 26,
        })
      );

      return group;
    },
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
    build: ({ size, materials, params, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();
      const isAlcove = params?.style === 'alcove';

      if (isAlcove) {
        // 嵌入式豪华主卫长浴缸：真实下沉凹槽四壁 + 柔和微光水面 + 极简恒温瀑布龙头 + 泡澡颈枕
        const wallT = clamp(Math.min(w, d) * 0.085, 58, 86);
        const floorT = 92;
        const innerW = Math.max(400, w - wallT * 2);
        const innerD = Math.max(300, d - wallT * 2);
        const sideH = h - floorT;

        // 缸底实心基座
        group.add(
          makeBoxPart({
            w,
            h: floorT,
            d,
            x: 0,
            y: floorT * 0.5,
            z: 0,
            role: 'sanitaryCeramic',
            materials,
            edges,
            subtleEdges: true,
            radiusMm: 8,
          })
        );
        // 前后左右四面真实立壁（围出真正下沉的泡澡内腔）
        for (const sz of [-(d * 0.5 - wallT * 0.5), d * 0.5 - wallT * 0.5]) {
          group.add(
            makeBoxPart({
              w,
              h: sideH,
              d: wallT,
              x: 0,
              y: floorT + sideH * 0.5,
              z: sz,
              role: 'sanitaryCeramic',
              materials,
              edges,
              subtleEdges: true,
              radiusMm: 10,
            })
          );
        }
        for (const sx of [-(w * 0.5 - wallT * 0.5), w * 0.5 - wallT * 0.5]) {
          group.add(
            makeBoxPart({
              w: wallT,
              h: sideH,
              d: innerD,
              x: sx,
              y: floorT + sideH * 0.5,
              z: 0,
              role: 'sanitaryCeramic',
              materials,
              edges,
              subtleEdges: true,
              radiusMm: 10,
            })
          );
        }

        // 清澈微蓝水面层（bathWaterSurface 锚点）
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

        // 缸端极简镀铬瀑布出水口 + 调温旋钮 + 柔软靠枕
        const tapEndX = w * 0.5 - wallT * 0.5;
        group.add(
          makeBoxPart({
            w: 110,
            h: 22,
            d: 58,
            x: tapEndX - 38,
            y: h + 18,
            z: 0,
            role: 'sanitaryMetal',
            materials,
            edges: false,
            radiusMm: 4,
          })
        );
        for (const kz of [-95, 95]) {
          group.add(
            makeCylinderPart({
              radiusTop: 22,
              radiusBottom: 24,
              height: 46,
              radialSegments: 12,
              x: tapEndX,
              y: h + 23,
              z: kz,
              role: 'sanitaryMetal',
              materials,
              edges: false,
            })
          );
        }
        group.add(
          makeBoxPart({
            w: 115,
            h: 64,
            d: Math.min(340, innerD * 0.52),
            x: -(w * 0.5 - wallT - 55),
            y: h - 36,
            z: 0,
            role: 'furnitureSoft',
            materials,
            edges: false,
            radiusMm: 22,
          })
        );
        // 缸底排水金属地漏
        group.add(
          makeCylinderPart({
            radiusTop: 30,
            radiusBottom: 30,
            height: 8,
            radialSegments: 14,
            x: w * 0.22,
            y: floorT + 4,
            z: 0,
            role: 'sanitaryMetal',
            materials,
            edges: false,
          })
        );

        return group;
      }

      const rimH = 44;
      const shellH = h - rimH;

      // 椭圆微外张陶瓷缸体外裙（底部落在 y = 0）
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: w * 0.5,
          radiusBottom: w * 0.43,
          height: shellH,
          widthTop: w,
          depthTop: d,
          radialSegments: 32,
          x: 0,
          y: shellH * 0.5,
          z: 0,
          role: 'sanitaryCeramic',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 缸口圆润收边台唇（用外围加厚圈+真实下沉内腔呈现浴缸立体空间感）
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: w * 0.5,
          radiusBottom: w * 0.5,
          height: rimH,
          widthTop: w,
          depthTop: d,
          radialSegments: 32,
          x: 0,
          y: h - rimH * 0.5,
          z: 0,
          role: 'sanitaryCeramic',
          materials,
          edges,
        })
      );
      group.add(
        makeEllipticalCylinderPart({
          radiusTop: w * 0.42,
          radiusBottom: w * 0.36,
          height: 36,
          widthTop: w * 0.84,
          depthTop: d * 0.78,
          radialSegments: 28,
          x: 0,
          y: h - 18,
          z: 0,
          role: 'furnitureSoft',
          materials,
          edges: false,
        })
      );

      // 中央金属地漏盖与溢水口片
      group.add(
        makeCylinderPart({
          radiusTop: 32,
          radiusBottom: 32,
          height: 6,
          radialSegments: 14,
          x: 0,
          y: h - 3,
          z: 0,
          role: 'sanitaryMetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 侧面落地立式浴缸龙头柱
      const fillerH = h + 210;
      const fillerX = w * 0.5 - 110;
      const fillerZ = -d * 0.5 + 32;
      group.add(
        makeCylinderPart({
          radiusTop: 16,
          radiusBottom: 22,
          height: fillerH,
          radialSegments: 12,
          x: fillerX,
          y: fillerH * 0.5,
          z: fillerZ,
          role: 'sanitaryMetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: 11,
          radiusBottom: 11,
          height: 155,
          radialSegments: 10,
          x: fillerX,
          y: fillerH - 12,
          z: fillerZ + 68,
          rotX: Math.PI * 0.5,
          role: 'sanitaryMetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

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
    build: ({ size, materials, params, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const legH = Math.min(250, h * 0.31);
      const counterT = 40;
      const bodyH = Math.max(220, h - legH - counterT);
      const bodyD = d - 18;

      if (params?.floating !== true) {
        addFourLegs(group, w, d - 10, legH, 22, 42, materials, {
          zOrigin: 'back',
          role: 'metal',
          round: true,
        });
      }

      // 主体双门抽屉木质柜箱
      group.add(
        makeBoxPart({
          w,
          h: bodyH,
          d: bodyD - 16,
          x: 0,
          y: legH + bodyH * 0.5,
          z: (bodyD - 16) * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      const drawerW = (w - 20) * 0.5;
      const drawerH = (bodyH - 18) * 0.5;
      for (const sx of [-1, 1] as const) {
        const dx = sx * (drawerW * 0.5 + 4);
        for (let row = 0; row < 2; row++) {
          const dy = legH + 4 + drawerH * 0.5 + row * (drawerH + 10);
          group.add(
            makeBoxPart({
              w: drawerW,
              h: drawerH,
              d: 14,
              x: dx,
              y: dy,
              z: bodyD - 7,
              role: 'furniture',
              materials,
              edges,
            })
          );
          group.add(
            makeBoxPart({
              w: Math.min(180, drawerW * 0.3),
              h: 8,
              d: 8,
              x: dx,
              y: dy + drawerH * 0.28,
              z: bodyD + 1,
              role: 'metal',
              materials,
              edges,
              subtleEdges: true,
            })
          );
        }
      }

      // 一体陶瓷大台面与双内凹台盆 + 双极简水龙头
      const basinW = clamp(w * 0.3, 360, 500);
      const basinD = clamp(d - 145, 220, 310);
      const basinZ = Math.min(d - 42 - basinD * 0.5, Math.max(96 + basinD * 0.5, d * 0.57));
      const basinOffsetX = w * 0.245;
      const counterY = h - counterT * 0.5;

      // 左右外沿 + 中央桥板 + 前后沿桥板完整包裹双盆开孔
      const outerStripW = Math.max(24, w * 0.5 - basinOffsetX - basinW * 0.5);
      const centerBridgeW = Math.max(30, basinOffsetX * 2 - basinW);
      for (const sx of [-1, 1] as const) {
        group.add(
          makeBoxPart({
            w: outerStripW,
            h: counterT,
            d,
            x: sx * (w * 0.5 - outerStripW * 0.5),
            y: counterY,
            z: d * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
      }
      group.add(
        makeBoxPart({
          w: centerBridgeW,
          h: counterT,
          d,
          x: 0,
          y: counterY,
          z: d * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      const backBridgeD = Math.max(20, basinZ - basinD * 0.5);
      const frontBridgeD = Math.max(20, d - (basinZ + basinD * 0.5));
      for (const sx of [-1, 1] as const) {
        group.add(
          makeBoxPart({
            w: basinW,
            h: counterT,
            d: backBridgeD,
            x: sx * basinOffsetX,
            y: counterY,
            z: backBridgeD * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
        group.add(
          makeBoxPart({
            w: basinW,
            h: counterT,
            d: frontBridgeD,
            x: sx * basinOffsetX,
            y: counterY,
            z: d - frontBridgeD * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );

        const subBasin = new THREE.Group();
        subBasin.position.x = mm(sx * basinOffsetX);
        addRecessedBasin(subBasin, {
          basinW,
          basinD,
          basinDepth: 112,
          counterTopY: h,
          centerZ: basinZ,
          wallRole: 'furnitureSoft',
          materials,
          edges,
        });
        const faucetZ = Math.max(46, basinZ - basinD * 0.5 - 32);
        addMinimalistFaucet(subBasin, {
          baseY: h,
          baseZ: faucetZ,
          heightMm: 145,
          reachMm: Math.min(125, basinZ - faucetZ + 18),
          materials,
          edges,
        });
        group.add(subBasin);
      }

      // 20mm 微档水背条
      group.add(
        makeBoxPart({
          w,
          h: 20,
          d: 14,
          x: 0,
          y: h + 10,
          z: 7,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
  },
];

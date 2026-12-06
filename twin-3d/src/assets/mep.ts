import * as THREE from 'three';
import { addEdgeLines, makeBoxPart, makeCylinderPart, mm } from '../core/geometryUtils';
import type { AssetDefinition, WhiteModelMaterials } from '../core/types';

/**
 * 在局部坐标前方添加 86 面板跷板按键（朝 +Z 略微倾斜，Z 范围严格落在 [zBase, zBase + depth] 内）
 */
function addRockerButton(
  group: THREE.Group,
  opts: {
    w: number;
    h: number;
    x: number;
    y: number;
    zBase: number;
    depth: number;
    materials: WhiteModelMaterials;
    edges: boolean;
    withIndicator?: boolean;
  }
): void {
  const paddleThickness = Math.max(2.5, opts.depth * 0.58);
  const tiltRad = -0.05;
  const maxTiltProtrude = (opts.h / 2) * Math.abs(Math.sin(tiltRad));
  const safeZ = opts.zBase + Math.max(paddleThickness / 2, opts.depth - paddleThickness / 2 - maxTiltProtrude);

  const rocker = makeBoxPart({
    w: opts.w,
    h: opts.h,
    d: paddleThickness,
    x: opts.x,
    y: opts.y,
    z: safeZ,
    role: 'mep',
    materials: opts.materials,
    edges: opts.edges,
    subtleEdges: true,
  });
  rocker.rotation.x = tiltRad;
  group.add(rocker);

  if (opts.withIndicator) {
    const indW = Math.min(opts.w * 0.32, 18);
    const indZ = Math.min(opts.zBase + opts.depth - 0.8, safeZ + paddleThickness / 2 + 0.6);
    group.add(
      makeBoxPart({
        w: indW,
        h: 2.2,
        d: 1.2,
        x: opts.x,
        y: opts.y - opts.h * 0.28,
        z: indZ,
        role: 'metal',
        materials: opts.materials,
        edges: opts.edges,
        subtleEdges: true,
        castShadow: false,
      })
    );
  }
}

/**
 * 在面板前部构建内凹五孔插座细节（四边凸框 + 内凹底板 + 2孔/3孔金属插槽）
 */
function addFivePinSocketDetail(
  group: THREE.Group,
  opts: {
    cx: number;
    cy: number;
    moduleW: number;
    moduleH: number;
    zFront: number;
    recessDepth: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const { cx, cy, moduleW, moduleH, zFront, recessDepth, materials, edges } = opts;
  const rimThickness = Math.max(4, Math.min(moduleW, moduleH) * 0.11);
  const wellBackZ = zFront - recessDepth;

  // 内凹底板
  group.add(
    makeBoxPart({
      w: moduleW - rimThickness * 2,
      h: moduleH - rimThickness * 2,
      d: 1.8,
      x: cx,
      y: cy,
      z: wellBackZ + 0.9,
      role: 'mep',
      materials,
      edges,
      subtleEdges: true,
      castShadow: false,
    })
  );

  // 四周边框凸起形成真实凹槽
  const horizRim = { h: rimThickness, d: recessDepth };
  group.add(
    makeBoxPart({
      w: moduleW,
      ...horizRim,
      x: cx,
      y: cy + moduleH / 2 - rimThickness / 2,
      z: zFront - recessDepth / 2,
      role: 'mep',
      materials,
      edges,
      subtleEdges: true,
    })
  );
  group.add(
    makeBoxPart({
      w: moduleW,
      ...horizRim,
      x: cx,
      y: cy - moduleH / 2 + rimThickness / 2,
      z: zFront - recessDepth / 2,
      role: 'mep',
      materials,
      edges,
      subtleEdges: true,
    })
  );
  const sideRimH = moduleH - rimThickness * 2;
  group.add(
    makeBoxPart({
      w: rimThickness,
      h: sideRimH,
      d: recessDepth,
      x: cx - moduleW / 2 + rimThickness / 2,
      y: cy,
      z: zFront - recessDepth / 2,
      role: 'mep',
      materials,
      edges,
      subtleEdges: true,
    })
  );
  group.add(
    makeBoxPart({
      w: rimThickness,
      h: sideRimH,
      d: recessDepth,
      x: cx + moduleW / 2 - rimThickness / 2,
      y: cy,
      z: zFront - recessDepth / 2,
      role: 'mep',
      materials,
      edges,
      subtleEdges: true,
    })
  );

  // 五孔金属插槽细节（上二孔 + 下三孔）
  const slotZ = wellBackZ + 2.3;
  const twoPinY = cy + moduleH * 0.16;
  const twoPinDx = moduleW * 0.12;
  for (const sx of [cx - twoPinDx, cx + twoPinDx]) {
    group.add(
      makeBoxPart({
        w: 3,
        h: 7.5,
        d: 1.2,
        x: sx,
        y: twoPinY,
        z: slotZ,
        role: 'metal',
        materials,
        edges,
        subtleEdges: true,
        castShadow: false,
      })
    );
  }

  // 三孔接地极（中上）+ 左右斜极
  group.add(
    makeBoxPart({
      w: 3,
      h: 7,
      d: 1.2,
      x: cx,
      y: cy - moduleH * 0.05,
      z: slotZ,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
      castShadow: false,
    })
  );
  for (const sign of [-1, 1] as const) {
    const slot = makeBoxPart({
      w: 3,
      h: 7,
      d: 1.2,
      x: cx + sign * moduleW * 0.14,
      y: cy - moduleH * 0.21,
      z: slotZ,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
      castShadow: false,
    });
    slot.rotation.z = sign * 0.52;
    group.add(slot);
  }
}

/**
 * 构建 16A 大三孔空调插座细节
 */
function addThreePinAcDetail(
  group: THREE.Group,
  opts: {
    cx: number;
    cy: number;
    moduleW: number;
    moduleH: number;
    zFront: number;
    recessDepth: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const { cx, cy, moduleW, moduleH, zFront, recessDepth, materials, edges } = opts;
  const rimThickness = Math.max(4.5, Math.min(moduleW, moduleH) * 0.12);
  const wellBackZ = zFront - recessDepth;

  group.add(
    makeBoxPart({
      w: moduleW - rimThickness * 2,
      h: moduleH - rimThickness * 2,
      d: 1.8,
      x: cx,
      y: cy,
      z: wellBackZ + 0.9,
      role: 'mep',
      materials,
      edges,
      subtleEdges: true,
      castShadow: false,
    })
  );

  for (const sy of [-1, 1] as const) {
    group.add(
      makeBoxPart({
        w: moduleW,
        h: rimThickness,
        d: recessDepth,
        x: cx,
        y: cy + sy * (moduleH / 2 - rimThickness / 2),
        z: zFront - recessDepth / 2,
        role: 'mep',
        materials,
        edges,
        subtleEdges: true,
      })
    );
  }
  for (const sx of [-1, 1] as const) {
    group.add(
      makeBoxPart({
        w: rimThickness,
        h: moduleH - rimThickness * 2,
        d: recessDepth,
        x: cx + sx * (moduleW / 2 - rimThickness / 2),
        y: cy,
        z: zFront - recessDepth / 2,
        role: 'mep',
        materials,
        edges,
        subtleEdges: true,
      })
    );
  }

  const slotZ = wellBackZ + 2.3;
  group.add(
    makeBoxPart({
      w: 3.8,
      h: 9,
      d: 1.2,
      x: cx,
      y: cy + moduleH * 0.16,
      z: slotZ,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
      castShadow: false,
    })
  );
  for (const sign of [-1, 1] as const) {
    const slot = makeBoxPart({
      w: 3.8,
      h: 9,
      d: 1.2,
      x: cx + sign * moduleW * 0.17,
      y: cy - moduleH * 0.14,
      z: slotZ,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
      castShadow: false,
    });
    slot.rotation.z = sign * 0.56;
    group.add(slot);
  }
}

/**
 * 构建嵌入式强/弱电箱通用结构（pivotY: 'bottom', pivotZ: 'back'）
 */
function buildElectricalEnclosure(opts: {
  w: number;
  h: number;
  d: number;
  materials: WhiteModelMaterials;
  edges: boolean;
  vented: boolean;
}): THREE.Group {
  const { w, h, d, materials, edges, vented } = opts;
  const group = new THREE.Group();

  const frameD = d * 0.54;
  const doorD = d * 0.34;
  const bevelD = Math.max(2.5, d * 0.08);
  const latchD = Math.max(3, d - frameD - doorD);

  // 嵌入式外框法兰
  group.add(
    makeBoxPart({
      w,
      h,
      d: frameD,
      x: 0,
      y: h / 2,
      z: frameD / 2,
      role: 'mep',
      materials,
      edges,
      subtleEdges: false,
    })
  );

  // 箱门主体
  group.add(
    makeBoxPart({
      w: w * 0.88,
      h: h * 0.86,
      d: doorD,
      x: 0,
      y: h / 2,
      z: frameD + doorD / 2,
      role: 'mep',
      materials,
      edges,
      subtleEdges: false,
    })
  );

  // 箱门前倒角饰面层
  group.add(
    makeBoxPart({
      w: w * 0.78,
      h: h * 0.74,
      d: bevelD,
      x: 0,
      y: h / 2,
      z: frameD + doorD + bevelD / 2,
      role: 'mep',
      materials,
      edges,
      subtleEdges: true,
    })
  );

  // 右侧小门锁按扣
  group.add(
    makeBoxPart({
      w: Math.max(14, w * 0.045),
      h: Math.max(30, h * 0.13),
      d: latchD,
      x: w * 0.34,
      y: h * 0.5,
      z: frameD + doorD + latchD / 2,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
    })
  );

  const frontTrimZ = frameD + doorD + bevelD + 0.8;
  if (vented) {
    // 弱电信息箱门板散热百叶细条
    for (let i = 0; i < 4; i++) {
      group.add(
        makeBoxPart({
          w: w * 0.48,
          h: 5,
          d: 1.6,
          x: -w * 0.04,
          y: h * (0.3 + i * 0.08),
          z: frontTrimZ,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
          castShadow: false,
        })
      );
    }
  } else {
    // 强电箱上部标识铭牌凹线
    group.add(
      makeBoxPart({
        w: w * 0.26,
        h: 12,
        d: 1.6,
        x: 0,
        y: h * 0.74,
        z: frontTrimZ,
        role: 'furnitureAccent',
        materials,
        edges,
        subtleEdges: true,
        castShadow: false,
      })
    );
  }

  return group;
}

export const MEP_ASSETS: AssetDefinition[] = [
  {
    id: 'switch_single',
    nameZh: '86型单联开关',
    nameEn: 'Single-Gang Wall Switch',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.switchHeight',
    defaultElevationMm: 1300,
    ignoreFloorCollision: true,
    tags: ['开关', '单联开关', '照明开关', '86开关', 'switch'],
    description: '标准86型单联照明开关面板，含微翘大跷板按键。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const baseD = d * 0.56;

      group.add(
        makeBoxPart({
          w,
          h,
          d: baseD,
          x: 0,
          y: 0,
          z: baseD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      addRockerButton(group, {
        w: w * 0.74,
        h: h * 0.74,
        x: 0,
        y: 0,
        zBase: baseD,
        depth: d - baseD,
        materials,
        edges,
        withIndicator: true,
      });

      return group;
    },
  },
  {
    id: 'switch_double',
    nameZh: '86型双联开关',
    nameEn: 'Double-Gang Wall Switch',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.switchHeight',
    defaultElevationMm: 1300,
    ignoreFloorCollision: true,
    tags: ['双联开关', '双控开关', '照明开关', 'switch'],
    description: '标准86型双联照明开关面板，含左右并排双跷板按键。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const baseD = d * 0.56;

      group.add(
        makeBoxPart({
          w,
          h,
          d: baseD,
          x: 0,
          y: 0,
          z: baseD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const rockerW = w * 0.34;
      const offsetX = w * 0.195;
      for (const sx of [-offsetX, offsetX]) {
        addRockerButton(group, {
          w: rockerW,
          h: h * 0.74,
          x: sx,
          y: 0,
          zBase: baseD,
          depth: d - baseD,
          materials,
          edges,
          withIndicator: true,
        });
      }

      return group;
    },
  },
  {
    id: 'socket_general',
    nameZh: '86型普通五孔插座',
    nameEn: '5-Pin Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.generalSocketHeight',
    defaultElevationMm: 300,
    ignoreFloorCollision: true,
    tags: ['插座', '五孔插座', '普通插座', '电源插座', 'socket'],
    description: '标准86型五孔墙面插座，含内凹面板与二三插孔结构。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const baseD = d * 0.72;

      group.add(
        makeBoxPart({
          w,
          h,
          d: baseD,
          x: 0,
          y: 0,
          z: baseD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      addFivePinSocketDetail(group, {
        cx: 0,
        cy: 0,
        moduleW: w * 0.76,
        moduleH: h * 0.76,
        zFront: d,
        recessDepth: d - baseD,
        materials,
        edges,
      });

      return group;
    },
  },
  {
    id: 'socket_bedside',
    nameZh: '床头开关+五孔双联面板',
    nameEn: 'Bedside Switch & Socket Combo',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 172, depth: 24, height: 86 },
    minSize: { width: 140, depth: 16, height: 70 },
    maxSize: { width: 200, depth: 36, height: 110 },
    defaultElevationKey: 'mep.bedsideSocketHeight',
    defaultElevationMm: 680,
    ignoreFloorCollision: true,
    tags: ['床头插座', '床头开关', '双联面板', 'bedside socket'],
    description: '172mm横向双联床头面板，左侧照明开关+右侧五孔插座。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const baseD = d * 0.62;

      group.add(
        makeBoxPart({
          w,
          h,
          d: baseD,
          x: 0,
          y: 0,
          z: baseD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 中央竖向分联微缝条
      group.add(
        makeBoxPart({
          w: 2.5,
          h: h * 0.84,
          d: 2,
          x: 0,
          y: 0,
          z: baseD + 1,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
          castShadow: false,
        })
      );

      // 左侧开关位
      addRockerButton(group, {
        w: w * 0.36,
        h: h * 0.74,
        x: -w * 0.25,
        y: 0,
        zBase: baseD,
        depth: d - baseD,
        materials,
        edges,
        withIndicator: true,
      });

      // 右侧五孔插座位
      addFivePinSocketDetail(group, {
        cx: w * 0.25,
        cy: 0,
        moduleW: w * 0.38,
        moduleH: h * 0.76,
        zFront: d,
        recessDepth: d - baseD,
        materials,
        edges,
      });

      return group;
    },
  },
  {
    id: 'socket_counter',
    nameZh: '台面带开关插座',
    nameEn: 'Countertop Switched Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.deskCounterSocketHeight',
    defaultElevationMm: 1150,
    ignoreFloorCollision: true,
    tags: ['台面插座', '带开关插座', '厨房插座', '书桌插座', 'counter socket'],
    description: '86型台面带独立开关五孔插座，适用于厨房备餐台与书桌上方。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const baseD = d * 0.68;

      group.add(
        makeBoxPart({
          w,
          h,
          d: baseD,
          x: 0,
          y: 0,
          z: baseD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 左侧紧凑小翘板开关
      addRockerButton(group, {
        w: w * 0.18,
        h: h * 0.44,
        x: -w * 0.26,
        y: 0,
        zBase: baseD,
        depth: d - baseD,
        materials,
        edges,
        withIndicator: true,
      });

      // 右侧五孔插座
      addFivePinSocketDetail(group, {
        cx: w * 0.14,
        cy: 0,
        moduleW: w * 0.54,
        moduleH: h * 0.74,
        zFront: d,
        recessDepth: d - baseD,
        materials,
        edges,
      });

      return group;
    },
  },
  {
    id: 'socket_splash',
    nameZh: '厨卫防溅盒插座',
    nameEn: 'Splashproof Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 106, depth: 48, height: 110 },
    minSize: { width: 90, depth: 36, height: 94 },
    maxSize: { width: 130, depth: 64, height: 136 },
    defaultElevationKey: 'mep.vanitySocketHeight',
    defaultElevationMm: 1150,
    ignoreFloorCollision: true,
    tags: ['防溅盒', '防水插座', '厨卫插座', '浴室插座', 'splash socket'],
    description: '加厚上翻式防溅盒保护罩插座，专用于卫生间与厨房湿区。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();

      const flangeD = d * 0.22;
      const innerSocketFrontZ = d * 0.56;
      const hoodOuterD = d - flangeD;

      // 墙面防水背框垫片
      group.add(
        makeBoxPart({
          w,
          h,
          d: flangeD,
          x: 0,
          y: 0,
          z: flangeD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 内部86五孔插座核心
      group.add(
        makeBoxPart({
          w: w * 0.76,
          h: h * 0.72,
          d: innerSocketFrontZ - flangeD - 4,
          x: 0,
          y: -h * 0.03,
          z: flangeD + (innerSocketFrontZ - flangeD - 4) / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      addFivePinSocketDetail(group, {
        cx: 0,
        cy: -h * 0.03,
        moduleW: w * 0.62,
        moduleH: h * 0.58,
        zFront: innerSocketFrontZ,
        recessDepth: 4,
        materials,
        edges,
      });

      // 上翻防溅罩外壳围边（左右顶三面密封罩壁）
      const wallThick = 6;
      const hoodW = w * 0.92;
      const hoodH = h * 0.88;
      const hoodZ = flangeD + hoodOuterD / 2;

      group.add(
        makeBoxPart({
          w: hoodW,
          h: wallThick + 4,
          d: hoodOuterD,
          x: 0,
          y: hoodH / 2 - (wallThick + 4) / 2,
          z: hoodZ,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      for (const sx of [-1, 1] as const) {
        group.add(
          makeBoxPart({
            w: wallThick,
            h: hoodH - wallThick - 4,
            d: hoodOuterD,
            x: sx * (hoodW / 2 - wallThick / 2),
            y: -(wallThick + 4) / 2,
            z: hoodZ,
            role: 'mep',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 顶部铰链转轴圆管
      group.add(
        makeCylinderPart({
          radiusTop: 4.5,
          radiusBottom: 4.5,
          height: hoodW * 0.68,
          radialSegments: 10,
          x: 0,
          y: hoodH / 2 - 4,
          z: d - 6,
          rotZ: Math.PI / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 半透防溅前翻盖罩门 + 底部按扣
      group.add(
        makeBoxPart({
          w: hoodW - wallThick * 2,
          h: hoodH * 0.82,
          d: 4,
          x: 0,
          y: -h * 0.04,
          z: d - 2,
          role: 'glass',
          materials,
          edges,
          subtleEdges: true,
          castShadow: false,
        })
      );
      group.add(
        makeBoxPart({
          w: hoodW * 0.34,
          h: 8,
          d: 6,
          x: 0,
          y: -hoodH / 2 + 4,
          z: d - 3,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
  },
  {
    id: 'socket_ac',
    nameZh: '16A空调专用插座',
    nameEn: '16A AC Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 28, height: 86 },
    minSize: { width: 70, depth: 18, height: 70 },
    maxSize: { width: 110, depth: 40, height: 110 },
    defaultElevationKey: 'mep.acWallSocketHeight',
    defaultElevationMm: 2100,
    ignoreFloorCollision: true,
    tags: ['空调插座', '16A插座', '大三孔插座', 'ac socket'],
    description: '16A 大电流三孔空调专用高位插座面板。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const baseD = d * 0.72;

      group.add(
        makeBoxPart({
          w,
          h,
          d: baseD,
          x: 0,
          y: 0,
          z: baseD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      addThreePinAcDetail(group, {
        cx: 0,
        cy: -h * 0.04,
        moduleW: w * 0.76,
        moduleH: h * 0.68,
        zFront: d,
        recessDepth: d - baseD,
        materials,
        edges,
      });

      // 右上角空调电源指示铭牌条
      group.add(
        makeBoxPart({
          w: w * 0.24,
          h: 6,
          d: 2,
          x: w * 0.24,
          y: h * 0.34,
          z: baseD + 1,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
          castShadow: false,
        })
      );

      return group;
    },
  },
  {
    id: 'ac_wall_indoor',
    nameZh: '壁挂式空调室内机',
    nameEn: 'Wall-Mounted AC Indoor Unit',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 220, height: 300 },
    minSize: { width: 740, depth: 180, height: 250 },
    maxSize: { width: 1200, depth: 280, height: 360 },
    defaultElevationKey: 'mep.acIndoorBottomHeight',
    defaultElevationMm: 2150,
    ignoreFloorCollision: true,
    tags: ['壁挂空调', '空调内机', '挂机空调', 'air conditioner', 'ac'],
    description: '极简流线斜面壁挂式空调室内机，含底部出风导风槽与机电饰条。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();

      // 侧面轮廓（Shape.x -> +Z, Shape.y -> +Y），保留底部前侧导风出风槽
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(0, mm(h));
      shape.lineTo(mm(d * 0.8), mm(h));
      shape.lineTo(mm(d * 0.945), mm(h * 0.76));
      shape.lineTo(mm(d * 0.985), mm(h * 0.24));
      shape.lineTo(mm(d * 0.89), mm(h * 0.13));
      shape.lineTo(mm(d * 0.72), mm(h * 0.13));
      shape.lineTo(mm(d * 0.72), 0);
      shape.closePath();

      const bodyGeo = new THREE.ExtrudeGeometry(shape, {
        depth: mm(w),
        bevelEnabled: false,
      });
      bodyGeo.translate(0, 0, -mm(w / 2));
      bodyGeo.rotateY(-Math.PI / 2);

      const bodyMesh = new THREE.Mesh(bodyGeo, materials.get('furniture'));
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      if (edges) {
        addEdgeLines(bodyMesh, materials.edgeLine, 22);
      }
      group.add(bodyMesh);

      // 底部出风口导风叶片（位于内凹出风槽内）
      const louver = makeBoxPart({
        w: w * 0.86,
        h: Math.max(5, h * 0.03),
        d: d * 0.16,
        x: 0,
        y: h * 0.06,
        z: d * 0.81,
        role: 'metal',
        materials,
        edges,
        subtleEdges: true,
      });
      louver.rotation.x = 0.22;
      group.add(louver);

      // 前面板机电识别饰条（白模模式下呈极浅冷灰，高亮模式下整体亮起）
      const stripD = Math.max(3, d * 0.025);
      group.add(
        makeBoxPart({
          w: w * 0.94,
          h: Math.max(14, h * 0.065),
          d: stripD,
          x: 0,
          y: h * 0.26,
          z: d - stripD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 右侧数显状态指示窗（MEP高亮槽位）
      group.add(
        makeBoxPart({
          w: Math.max(56, w * 0.09),
          h: Math.max(18, h * 0.08),
          d: stripD,
          x: w * 0.34,
          y: h * 0.45,
          z: d * 0.962 + stripD / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
  },
  {
    id: 'distribution_box',
    nameZh: '强电配电箱',
    nameEn: 'Main Distribution Box',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 400, depth: 45, height: 300 },
    minSize: { width: 300, depth: 30, height: 220 },
    maxSize: { width: 560, depth: 70, height: 420 },
    defaultElevationKey: 'mep.distributionBoxBottomHeight',
    defaultElevationMm: 1600,
    ignoreFloorCollision: true,
    tags: ['强电箱', '配电箱', '电表箱', '断路器箱', 'distribution box'],
    description: '嵌入式强电配电箱面板，含外框法兰、倒角箱门与右侧锁扣。',
    build: ({ size, materials, showEdges }) =>
      buildElectricalEnclosure({
        w: size.width,
        h: size.height,
        d: size.depth,
        materials,
        edges: showEdges !== false,
        vented: false,
      }),
  },
  {
    id: 'weak_current_box',
    nameZh: '弱电多媒体信息箱',
    nameEn: 'Weak Current / Network Box',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 360, depth: 40, height: 260 },
    minSize: { width: 280, depth: 28, height: 200 },
    maxSize: { width: 480, depth: 65, height: 360 },
    defaultElevationKey: 'mep.weakCurrentBoxBottomHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['弱电箱', '信息箱', '光纤箱', '多媒体箱', 'weak current box'],
    description: '嵌入式弱电多媒体信息箱，含散热百叶门板与按扣锁。',
    build: ({ size, materials, showEdges }) =>
      buildElectricalEnclosure({
        w: size.width,
        h: size.height,
        d: size.depth,
        materials,
        edges: showEdges !== false,
        vented: true,
      }),
  },
  {
    id: 'ceiling_light',
    nameZh: '极简吸顶灯',
    nameEn: 'Minimalist Ceiling Light',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 420, depth: 420, height: 70 },
    minSize: { width: 240, depth: 240, height: 40 },
    maxSize: { width: 900, depth: 900, height: 140 },
    ignoreFloorCollision: true,
    tags: ['吸顶灯', '主灯', '顶灯', '照明灯具', 'ceiling light'],
    description: '极简薄型圆形吸顶灯，紧贴吊顶顶面并向下垂落。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const radius = (w / 2) * 0.78;
      const thinH = Math.min(h * 0.56, 36);
      const collarH = Math.max(6, thinH * 0.26);
      const discH = thinH - collarH;
      const zScale = w > 1 ? d / w : 1;

      const collar = makeCylinderPart({
        radiusTop: radius * 0.84,
        radiusBottom: radius * 0.9,
        height: collarH,
        radialSegments: 28,
        x: 0,
        y: -collarH / 2,
        z: 0,
        role: 'metal',
        materials,
        edges,
        subtleEdges: true,
      });
      collar.scale.z = zScale;
      group.add(collar);

      const disc = makeCylinderPart({
        radiusTop: radius,
        radiusBottom: radius * 0.96,
        height: discH,
        radialSegments: 28,
        x: 0,
        y: -collarH - discH / 2,
        z: 0,
        role: 'mep',
        materials,
        edges,
        subtleEdges: true,
      });
      disc.scale.z = zScale;
      group.add(disc);

      return group;
    },
  },
  {
    id: 'pendant_light',
    nameZh: '餐厅吊灯',
    nameEn: 'Linear Dining Pendant Light',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 1100, depth: 120, height: 780 },
    minSize: { width: 600, depth: 80, height: 400 },
    maxSize: { width: 1800, depth: 240, height: 1200 },
    ignoreFloorCollision: true,
    tags: ['吊灯', '餐厅吊灯', '一字吊灯', '餐吊灯', 'pendant light'],
    description: '一字型极简餐厅吊灯，含吸顶底座、双细吊杆与下垂线性灯体。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();

      const canopyH = Math.min(26, h * 0.08);
      const canopyW = Math.min(w * 0.46, 520);
      const canopyD = d;
      const barH = Math.min(60, h * 0.24);
      const barCenterY = -h + barH / 2;
      const barTopY = barCenterY + barH / 2;

      // 顶部吸顶底盒（Y=0 贴顶）
      group.add(
        makeBoxPart({
          w: canopyW,
          h: canopyH,
          d: canopyD,
          x: 0,
          y: -canopyH / 2,
          z: 0,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 双细吊杆
      const rodTopY = -canopyH;
      const rodLen = Math.max(20, rodTopY - barTopY);
      const rodCenterY = (rodTopY + barTopY) / 2;
      const rodOffset = Math.min(w * 0.18, canopyW * 0.38);

      for (const sx of [-rodOffset, rodOffset]) {
        group.add(
          makeCylinderPart({
            radiusTop: 4.5,
            radiusBottom: 4.5,
            height: rodLen,
            radialSegments: 8,
            x: sx,
            y: rodCenterY,
            z: 0,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 下端线性灯体（金属上脊 + 机电高亮下发光灯条，中心位于 Y = -height + 30）
      const spineH = barH * 0.48;
      const diffuserH = barH - spineH;

      group.add(
        makeBoxPart({
          w,
          h: spineH,
          d: d * 0.64,
          x: 0,
          y: barTopY - spineH / 2,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      group.add(
        makeBoxPart({
          w: w * 0.98,
          h: diffuserH,
          d: d * 0.56,
          x: 0,
          y: barCenterY - barH / 2 + diffuserH / 2,
          z: 0,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return group;
    },
  },
];

import * as THREE from 'three';
import { addEdgeLines, makeBoxPart, makeCylinderPart, mm } from '../core/geometryUtils';
import { buildEntryDoorWithSmartLockAssembly } from '../core/wallBuilder';
import type { AssetDefinition, WhiteModelMaterials } from '../core/types';

/**
 * 统一构造壁挂式智能中控屏 / 智慧屏三维实体（4寸 86盒 / 标准中控 / 10寸横屏旗舰共用）
 */
function buildSmartScreenGroup(opts: {
  size: { width: number; depth: number; height: number };
  materials: WhiteModelMaterials;
  showEdges?: boolean;
  variant: 'standard' | 'four_inch' | 'ten_inch';
}): THREE.Group {
  const { size, materials, showEdges, variant } = opts;
  const { width: w, depth: d, height: h } = size;
  const edges = showEdges !== false;
  const group = new THREE.Group();
  const baseD = d * 0.5;

  // 1. 贴墙暗色阳极底壳
  group.add(
    makeBoxPart({
      w: w * 0.92,
      h: h * 0.9,
      d: baseD,
      x: 0,
      y: 0,
      z: baseD / 2,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
    })
  );

  // 2. CNC 倒角金属外框
  group.add(
    makeBoxPart({
      w,
      h,
      d: d - baseD,
      x: 0,
      y: 0,
      z: baseD + (d - baseD) / 2,
      role: 'metal',
      materials,
      edges,
      subtleEdges: true,
    })
  );

  // 3. 黑色全面屏玻璃面板衬底
  group.add(
    makeBoxPart({
      w: w * 0.92,
      h: h * 0.9,
      d: 2.5,
      x: 0,
      y: 0,
      z: d + 0.6,
      role: 'applianceGunmetal',
      materials,
      edges,
      subtleEdges: true,
    })
  );

  // 4. 点亮屏幕视窗面
  const screenW = variant === 'ten_inch' ? w * 0.86 : w * 0.8;
  const screenH = variant === 'ten_inch' ? h * 0.82 : h * 0.78;
  const screenY = variant === 'ten_inch' ? h * 0.015 : h * 0.02;
  group.add(
    makeBoxPart({
      w: screenW,
      h: screenH,
      d: 1.4,
      x: 0,
      y: screenY,
      z: d + 1.8,
      role: 'mep',
      materials,
      edges: false,
      castShadow: false,
    })
  );

  if (variant === 'ten_inch') {
    // 10 寸旗舰横屏 UI：顶部时间状态条 + 左 2×2 情景卡片 + 右温湿度主控卡片 + 底部麦克风微孔阵列
    group.add(
      makeBoxPart({
        w: screenW * 0.36,
        h: 5,
        d: 1,
        x: -screenW * 0.26,
        y: screenY + screenH * 0.36,
        z: d + 2.4,
        role: 'metal',
        materials,
        edges: false,
        castShadow: false,
      })
    );
    for (const cx of [-screenW * 0.24, -screenW * 0.04]) {
      for (const cy of [screenY + screenH * 0.08, screenY - screenH * 0.14]) {
        group.add(
          makeBoxPart({
            w: screenW * 0.16,
            h: screenH * 0.17,
            d: 1,
            x: cx,
            y: cy,
            z: d + 2.4,
            role: 'glass',
            materials,
            edges: false,
            castShadow: false,
          })
        );
      }
    }
    group.add(
      makeBoxPart({
        w: screenW * 0.32,
        h: screenH * 0.4,
        d: 1,
        x: screenW * 0.25,
        y: screenY - screenH * 0.03,
        z: d + 2.4,
        role: 'glass',
        materials,
        edges: false,
        castShadow: false,
      })
    );
    group.add(
      makeBoxPart({
        w: screenW * 0.48,
        h: 3.2,
        d: 1,
        x: 0,
        y: -h * 0.43,
        z: d + 2.2,
        role: 'metal',
        materials,
        edges: false,
        castShadow: false,
      })
    );
  } else if (variant === 'four_inch') {
    // 4 寸 86 智慧屏 UI：顶部状态栏 + 双卡片快捷情景 + 底部触控指示条
    group.add(
      makeBoxPart({
        w: screenW * 0.48,
        h: 3.6,
        d: 1,
        x: -screenW * 0.12,
        y: screenY + screenH * 0.3,
        z: d + 2.4,
        role: 'metal',
        materials,
        edges: false,
        castShadow: false,
      })
    );
    for (const cx of [-screenW * 0.2, screenW * 0.2]) {
      group.add(
        makeBoxPart({
          w: screenW * 0.34,
          h: screenH * 0.26,
          d: 1,
          x: cx,
          y: screenY - screenH * 0.04,
          z: d + 2.4,
          role: 'glass',
          materials,
          edges: false,
          castShadow: false,
        })
      );
    }
    group.add(
      makeBoxPart({
        w: screenW * 0.56,
        h: 2.8,
        d: 1,
        x: 0,
        y: screenY - screenH * 0.3,
        z: d + 2.4,
        role: 'metal',
        materials,
        edges: false,
        castShadow: false,
      })
    );
  } else {
    // 标准智能中控屏 UI 条
    group.add(
      makeBoxPart({
        w: w * 0.42,
        h: 4.5,
        d: 1,
        x: -w * 0.14,
        y: h * 0.24,
        z: d + 2.4,
        role: 'metal',
        materials,
        edges: false,
        castShadow: false,
      })
    );
    group.add(
      makeBoxPart({
        w: w * 0.64,
        h: h * 0.18,
        d: 1,
        x: 0,
        y: -h * 0.14,
        z: d + 2.4,
        role: 'glass',
        materials,
        edges: false,
        castShadow: false,
      })
    );
  }

  return group;
}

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
    nameZh: '智能单开开关',
    nameEn: '1-Gang Smart Switch',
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
    tags: ['智能开关', '智能单开', '单开', '86型单联开关', '开关', 'switch'],
    description: '标准86型单开智能开关面板，配微翘大跷板按键、柔光状态指示灯条与远程语音联动控制。',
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
    nameZh: '智能双开开关',
    nameEn: '2-Gang Smart Switch',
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
    tags: ['智能开关', '智能双开', '双开', '86型双联开关', '双联开关', 'switch'],
    description: '标准86型双开智能开关面板，配左右并排双跷板按键与独立状态指示灯条。',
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
  {
    id: 'switch_triple',
    nameZh: '智能三开开关',
    nameEn: '3-Gang Smart Switch',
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
    tags: ['智能开关', '智能三开', '三开', '86型三联开关', 'switch'],
    description: '标准86型三开智能开关面板，含三枚独立纤薄按键与三路智能状态指示灯条。',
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
      const count = 3;
      const rockerW = w * 0.22;
      const pitch = w * 0.27;
      for (let i = 0; i < count; i++) {
        addRockerButton(group, {
          w: rockerW,
          h: h * 0.74,
          x: (i - (count - 1) / 2) * pitch,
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
    id: 'switch_quad',
    nameZh: '智能四开开关',
    nameEn: '4-Gang Smart Switch',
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
    tags: ['智能开关', '智能四开', '四开', '86型四联开关', '场景开关', 'switch'],
    description: '标准86型四开智能情景开关面板，含 2×2 四键矩阵与四路智能背光指示。',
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
      for (const sx of [-w * 0.2, w * 0.2]) {
        for (const sy of [h * 0.2, -h * 0.2]) {
          addRockerButton(group, {
            w: w * 0.34,
            h: h * 0.34,
            x: sx,
            y: sy,
            zBase: baseD,
            depth: d - baseD,
            materials,
            edges,
            withIndicator: true,
          });
        }
      }
      return group;
    },
  },
  {
    id: 'socket_usb',
    nameZh: 'USB 智能插座面板',
    nameEn: 'USB Smart Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 22, height: 86 },
    minSize: { width: 70, depth: 14, height: 70 },
    maxSize: { width: 110, depth: 34, height: 110 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['USB插座', '快充插座', 'Type-C'],
    description: '86型五孔+双USB快充墙面插座。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h,
          d,
          x: 0,
          y: 0,
          z: d / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      addFivePinSocketDetail(group, {
        cx: -w * 0.12,
        cy: 0,
        moduleW: w * 0.56,
        moduleH: h * 0.72,
        zFront: d,
        recessDepth: Math.min(6, d * 0.32),
        materials,
        edges,
      });
      for (const py of [h * 0.16, -h * 0.14]) {
        group.add(
          makeBoxPart({
            w: 11,
            h: 5.5,
            d: 2,
            x: w * 0.29,
            y: py,
            z: d - 0.5,
            role: 'metal',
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
    id: 'socket_double_panel',
    nameZh: '146型双联插座',
    nameEn: 'Dual-Gang Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 146, depth: 22, height: 86 },
    minSize: { width: 120, depth: 14, height: 70 },
    maxSize: { width: 180, depth: 34, height: 110 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['双插', '双联插座', '146面板'],
    description: '146型双联五孔墙面电源插座。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h,
          d,
          x: 0,
          y: 0,
          z: d / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      for (const sx of [-w * 0.24, w * 0.24]) {
        addFivePinSocketDetail(group, {
          cx: sx,
          cy: 0,
          moduleW: w * 0.36,
          moduleH: h * 0.72,
          zFront: d,
          recessDepth: Math.min(6, d * 0.32),
          materials,
          edges,
        });
      }
      return group;
    },
  },
  {
    id: 'smart_control_panel',
    nameZh: '智能中控屏',
    nameEn: 'Smart Wall Control Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 118, depth: 22, height: 118 },
    minSize: { width: 86, depth: 14, height: 86 },
    maxSize: { width: 280, depth: 36, height: 210 },
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['中控屏', '超级面板', '智能触控屏', 'touch-panel'],
    description: '金属倒角边框全面屏壁挂智能中控面板，内置微光UI视窗与语音麦克风开孔。',
    build: ({ size, materials, showEdges }) =>
      buildSmartScreenGroup({ size, materials, showEdges, variant: 'standard' }),
  },
  {
    id: 'smart_panel_10',
    nameZh: '10寸智能中控屏',
    nameEn: '10-Inch Smart Central Control Screen',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 256, depth: 22, height: 172 },
    minSize: { width: 210, depth: 16, height: 140 },
    maxSize: { width: 320, depth: 36, height: 220 },
    defaultElevationMm: 1400,
    ignoreFloorCollision: true,
    tags: ['10寸中控屏', '智能中控屏', '全屋中控', '超级面板', 'touch-panel'],
    description: '10 寸横屏全屋智能中控终端，配 CNC 阳极金属窄边框、多卡片情景 UI 屏显与全向远场阵列麦克风。',
    build: ({ size, materials, showEdges }) =>
      buildSmartScreenGroup({ size, materials, showEdges, variant: 'ten_inch' }),
  },
  {
    id: 'smart_panel_4',
    nameZh: '4寸智能智慧屏',
    nameEn: '4-Inch Smart Touch Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 20, height: 86 },
    minSize: { width: 76, depth: 14, height: 76 },
    maxSize: { width: 116, depth: 32, height: 116 },
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['4寸智慧屏', '智能智慧屏', '86中控屏', '触控屏', 'touch-panel'],
    description: '86 型 4 寸全贴合高清智慧屏，配倒角金属中框、快捷情景滑块与语音本地中枢交互。',
    build: ({ size, materials, showEdges }) =>
      buildSmartScreenGroup({ size, materials, showEdges, variant: 'four_inch' }),
  },
  {
    id: 'smart_gateway',
    nameZh: '智能主机网关',
    nameEn: 'Smart Home Zigbee/Matter Hub',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 120, depth: 32, height: 120 },
    minSize: { width: 86, depth: 20, height: 86 },
    maxSize: { width: 180, depth: 50, height: 180 },
    defaultElevationMm: 1250,
    ignoreFloorCollision: true,
    tags: ['网关', '智能网关', '中枢', 'Matter', 'gateway'],
    description: '极简圆角方形多模智能网关主机，配阳极中框与柔和运行指示灯带。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w: w * 0.94,
          h: h * 0.94,
          d: d * 0.6,
          x: 0,
          y: 0,
          z: d * 0.3,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w,
          h,
          d: d * 0.4,
          x: 0,
          y: 0,
          z: d * 0.8,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.34,
          h: 3.5,
          d: 2,
          x: 0,
          y: -h * 0.28,
          z: d + 0.8,
          role: 'mep',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      return group;
    },
  },
  {
    id: 'smart_speaker',
    nameZh: '智能音箱',
    nameEn: 'Smart Voice Speaker',
    category: 'mep',
    mountType: 'surface',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 112, depth: 112, height: 168 },
    minSize: { width: 80, depth: 80, height: 90 },
    maxSize: { width: 180, depth: 180, height: 280 },
    defaultElevationMm: 820,
    ignoreFloorCollision: true,
    tags: ['智能音箱', '语音音箱', 'speaker'],
    description: '柱状声学织物网智能语音音箱，带顶部环形交互光圈。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const radius = w * 0.46;
      group.add(
        makeCylinderPart({
          radiusTop: radius * 0.92,
          radiusBottom: radius,
          height: h * 0.92,
          radialSegments: 24,
          x: 0,
          y: h * 0.46,
          z: 0,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: radius * 0.88,
          radiusBottom: radius * 0.9,
          height: h * 0.08,
          radialSegments: 24,
          x: 0,
          y: h * 0.96,
          z: 0,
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
    id: 'wifi_ac_router',
    nameZh: 'AC 主路由',
    nameEn: 'AC Core Router',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 280, depth: 96, height: 196 },
    minSize: { width: 160, depth: 48, height: 100 },
    maxSize: { width: 340, depth: 180, height: 240 },
    defaultElevationMm: 500,
    ignoreFloorCollision: true,
    tags: ['AC路由', '主路由器', 'Wi-Fi', 'ac-router'],
    description: '旗舰立式多天线全屋主路由主机，带深灰阳极底座、正面状态灯槽与四根高增益立式天线。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const bodyH = h * 0.44;
      const baseH = h * 0.1;
      const bodyCenterY = -h * 0.22;

      // 底部深灰阳极铝合金底座
      group.add(
        makeBoxPart({
          w: w * 0.94,
          h: baseH,
          d: d * 0.92,
          x: 0,
          y: bodyCenterY - bodyH * 0.5 - baseH * 0.5,
          z: d * 0.5,
          role: 'applianceGunmetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 哑光陶瓷白流线主路由机身
      group.add(
        makeBoxPart({
          w,
          h: bodyH,
          d,
          x: 0,
          y: bodyCenterY,
          z: d * 0.5,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 正面极简散热/指示灯金属槽
      group.add(
        makeBoxPart({
          w: w * 0.78,
          h: 6,
          d: 3,
          x: 0,
          y: bodyCenterY + bodyH * 0.14,
          z: d + 1,
          role: 'applianceGunmetal',
          materials,
          edges: false,
        })
      );
      // 4 根精致立式高增益天线（外高内略低，3/4 视角一眼识别真实路由器）
      const antSpecs: Array<{ x: number; hFactor: number; zFactor: number }> = [
        { x: -w * 0.39, hFactor: 0.62, zFactor: 0.24 },
        { x: -w * 0.15, hFactor: 0.54, zFactor: 0.2 },
        { x: w * 0.15, hFactor: 0.54, zFactor: 0.2 },
        { x: w * 0.39, hFactor: 0.62, zFactor: 0.24 },
      ];
      for (const ant of antSpecs) {
        const antH = h * ant.hFactor;
        group.add(
          makeCylinderPart({
            radiusTop: 3.5,
            radiusBottom: 5.5,
            height: antH,
            radialSegments: 10,
            x: ant.x,
            y: bodyCenterY + bodyH * 0.5 + antH * 0.5,
            z: d * ant.zFactor,
            role: 'applianceGunmetal',
            materials,
            edges: false,
          })
        );
      }
      return group;
    },
  },
  {
    id: 'wifi_ceiling_ap',
    nameZh: '吸顶 Wi-Fi AP',
    nameEn: 'Ceiling Wi-Fi Access Point',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 256, depth: 256, height: 44 },
    minSize: { width: 160, depth: 160, height: 24 },
    maxSize: { width: 320, depth: 320, height: 64 },
    ignoreFloorCollision: true,
    tags: ['吸顶AP', 'Wi-Fi', '无线覆盖', 'ceiling-ap'],
    description: 'UniFi 极简流线飞碟吸顶 Wi-Fi AP，带钛灰安装背环、双层弧面机身与底部光学呼吸灯环。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      const radius = w * 0.5;
      // 顶部内收安装背座
      group.add(
        makeCylinderPart({
          radiusTop: radius * 0.72,
          radiusBottom: radius * 0.78,
          height: h * 0.28,
          radialSegments: 28,
          x: 0,
          y: -h * 0.14,
          z: 0,
          role: 'applianceGunmetal',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      // 中段主飞碟陶瓷白弧盘
      group.add(
        makeCylinderPart({
          radiusTop: radius,
          radiusBottom: radius * 0.86,
          height: h * 0.44,
          radialSegments: 32,
          x: 0,
          y: -h * 0.5,
          z: 0,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
          castShadow: false,
        })
      );
      // 底部流线收口穹盖
      group.add(
        makeCylinderPart({
          radiusTop: radius * 0.86,
          radiusBottom: radius * 0.44,
          height: h * 0.28,
          radialSegments: 28,
          x: 0,
          y: -h * 0.86,
          z: 0,
          role: 'mep',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      // 底部中心金属光学标环
      group.add(
        makeCylinderPart({
          radiusTop: radius * 0.34,
          radiusBottom: radius * 0.32,
          height: 4,
          radialSegments: 24,
          x: 0,
          y: -h - 1.5,
          z: 0,
          role: 'applianceGunmetal',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      return group;
    },
  },
  {
    id: 'wifi_ap_panel',
    nameZh: '86 面板 AP',
    nameEn: 'In-Wall Wi-Fi AP Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 108, depth: 30, height: 108 },
    minSize: { width: 76, depth: 18, height: 76 },
    maxSize: { width: 132, depth: 44, height: 132 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 1120,
    ignoreFloorCollision: true,
    tags: ['AP节点', '面板AP', '无线AP', 'ap-node'],
    description: '86型嵌入式墙面千兆面板 AP，含倒角外框、底部千兆网口槽与顶部光学状态灯条。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      // 暗色贴墙底框，强化立体悬浮感
      group.add(
        makeBoxPart({
          w: w * 0.94,
          h: h * 0.94,
          d: d * 0.34,
          x: 0,
          y: 0,
          z: d * 0.17,
          role: 'applianceGunmetal',
          materials,
          edges: false,
        })
      );
      // 哑光陶瓷白倒角前面板
      group.add(
        makeBoxPart({
          w,
          h,
          d: d * 0.62,
          x: 0,
          y: 0,
          z: d * 0.64,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 顶部状态灯槽底座
      group.add(
        makeBoxPart({
          w: w * 0.66,
          h: 6,
          d: 3,
          x: 0,
          y: h * 0.32,
          z: d * 0.96,
          role: 'applianceGunmetal',
          materials,
          edges: false,
        })
      );
      // 底部千兆 RJ45 网口凹槽
      group.add(
        makeBoxPart({
          w: 22,
          h: 18,
          d: 4,
          x: 0,
          y: -h * 0.24,
          z: d * 0.96,
          role: 'applianceGunmetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      return group;
    },
  },
  {
    id: 'network_panel',
    nameZh: '千兆信息面板',
    nameEn: 'Gigabit RJ45 Network Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 20, height: 86 },
    minSize: { width: 70, depth: 14, height: 70 },
    maxSize: { width: 110, depth: 32, height: 110 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['网络面板', 'RJ45', '网口', 'network-panel'],
    description: '86型双口超六类屏蔽网线信息插座面板。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h,
          d,
          x: 0,
          y: 0,
          z: d / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      for (const px of [-w * 0.16, w * 0.16]) {
        group.add(
          makeBoxPart({
            w: 15,
            h: 18,
            d: 2,
            x: px,
            y: 0,
            z: d + 0.3,
            role: 'applianceGunmetal',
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
    id: 'vrf_thermostat',
    nameZh: '中央空调温控器',
    nameEn: 'VRF Smart Thermostat',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 18, height: 86 },
    minSize: { width: 70, depth: 14, height: 70 },
    maxSize: { width: 110, depth: 30, height: 110 },
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['VRF', '温控器', '中央空调面板', 'vrf-controller'],
    description: '黑曜玻璃镜面中央空调 VRF 温控面板。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h,
          d: d * 0.72,
          x: 0,
          y: 0,
          z: d * 0.36,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.84,
          h: h * 0.84,
          d: 3,
          x: 0,
          y: 0,
          z: d * 0.86,
          role: 'applianceGunmetal',
          materials,
          edges: false,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.42,
          h: 4,
          d: 1,
          x: 0,
          y: 0,
          z: d + 0.6,
          role: 'mep',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      return group;
    },
  },
  {
    id: 'panel_light_fixture',
    nameZh: '嵌入式平板灯',
    nameEn: 'Recessed LED Panel Light',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 600, depth: 300, height: 28 },
    minSize: { width: 300, depth: 300, height: 18 },
    maxSize: { width: 1200, depth: 600, height: 60 },
    ignoreFloorCollision: true,
    tags: ['面板灯', '平板灯', '铝扣板灯'],
    description: '超薄铝框厨卫集成吊顶平板照明灯。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h: h * 0.65,
          d,
          x: 0,
          y: -h * 0.325,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.9,
          h: h * 0.35,
          d: d * 0.9,
          x: 0,
          y: -h * 0.82,
          z: 0,
          role: 'mep',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      return group;
    },
  },
  {
    id: 'downlight_fixture',
    nameZh: '防眩深杯筒灯',
    nameEn: 'Anti-Glare Recessed Downlight',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 96, depth: 96, height: 55 },
    minSize: { width: 65, depth: 65, height: 30 },
    maxSize: { width: 160, depth: 160, height: 90 },
    ignoreFloorCollision: true,
    tags: ['筒灯', '防眩筒灯', '无主灯', 'downlight'],
    description: '无主灯嵌入式防眩光深杯筒灯，含铝合金面环与内杯光芯。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.48,
          radiusBottom: w * 0.45,
          height: h * 0.25,
          radialSegments: 20,
          x: 0,
          y: -h * 0.125,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.34,
          radiusBottom: w * 0.26,
          height: h * 0.65,
          radialSegments: 20,
          x: 0,
          y: -h * 0.55,
          z: 0,
          role: 'mep',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      return group;
    },
  },
  {
    id: 'spotlight_fixture',
    nameZh: '明装防眩射灯',
    nameEn: 'Architectural Spotlight',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 96, depth: 96, height: 92 },
    minSize: { width: 65, depth: 65, height: 55 },
    maxSize: { width: 150, depth: 150, height: 150 },
    ignoreFloorCollision: true,
    tags: ['射灯', '重点照明', 'spotlight'],
    description: '建筑明装铝合金可调角筒射灯灯头。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.46,
          radiusBottom: w * 0.46,
          height: h * 0.18,
          radialSegments: 20,
          x: 0,
          y: -h * 0.09,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.36,
          radiusBottom: w * 0.32,
          height: h * 0.78,
          radialSegments: 20,
          x: 0,
          y: -h * 0.58,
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
  {
    id: 'track_light_bar',
    nameZh: '嵌入式磁吸轨道灯',
    nameEn: 'Magnetic Track Light System',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 900, depth: 56, height: 78 },
    minSize: { width: 400, depth: 36, height: 48 },
    maxSize: { width: 2000, depth: 90, height: 120 },
    ignoreFloorCollision: true,
    tags: ['轨道灯', '磁吸轨道', '无主灯', 'track-light'],
    description: '超薄铝合金磁吸导轨配双可调聚光射灯模组。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h: h * 0.35,
          d,
          x: 0,
          y: -h * 0.175,
          z: 0,
          role: 'applianceGunmetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      for (const sx of [-w * 0.24, w * 0.24]) {
        group.add(
          makeCylinderPart({
            radiusTop: d * 0.42,
            radiusBottom: d * 0.38,
            height: h * 0.6,
            radialSegments: 16,
            x: sx,
            y: -h * 0.65,
            z: 0,
            role: 'mep',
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
    id: 'wall_light_fixture',
    nameZh: '建筑氛围壁灯',
    nameEn: 'Architectural Wall Sconce',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 180, depth: 75, height: 68 },
    minSize: { width: 90, depth: 45, height: 45 },
    maxSize: { width: 320, depth: 140, height: 180 },
    defaultElevationMm: 1850,
    ignoreFloorCollision: true,
    tags: ['壁灯', '床头壁灯', '走廊灯', 'wall-light'],
    description: '上下洗墙式极简金属壁灯。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w: w * 0.45,
          h: h * 0.72,
          d: d * 0.28,
          x: 0,
          y: 0,
          z: d * 0.14,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w,
          h,
          d: d * 0.68,
          x: 0,
          y: 0,
          z: d * 0.62,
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
    id: 'light_strip_bar',
    nameZh: '线性暗藏灯带',
    nameEn: 'Linear LED Strip Channel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'center',
    defaultSize: { width: 760, depth: 24, height: 18 },
    minSize: { width: 240, depth: 14, height: 12 },
    maxSize: { width: 2000, depth: 50, height: 40 },
    defaultElevationMm: 2520,
    ignoreFloorCollision: true,
    tags: ['灯带', '线性灯', '灯槽', 'light-strip'],
    description: '嵌入式铝合金线型灯槽与均光 PC 灯罩。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h: h * 0.52,
          d,
          x: 0,
          y: h * 0.24,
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
          h: h * 0.48,
          d: d * 0.78,
          x: 0,
          y: -h * 0.24,
          z: 0,
          role: 'mep',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      return group;
    },
  },
  {
    id: 'curtain_motor',
    nameZh: '电动窗帘轨电机',
    nameEn: 'Smart Curtain Track Motor',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 220, depth: 64, height: 240 },
    minSize: { width: 120, depth: 42, height: 160 },
    maxSize: { width: 500, depth: 110, height: 360 },
    defaultElevationMm: 2520,
    ignoreFloorCollision: true,
    tags: ['窗帘电轨', '智能窗帘电机', 'curtain-track'],
    description: '静音智能窗帘顶轨短段与立式电驱马达机身。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h: 28,
          d: d * 0.72,
          x: 0,
          y: -14,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: d * 0.42,
          radiusBottom: d * 0.4,
          height: h * 0.82,
          radialSegments: 18,
          x: -w * 0.34,
          y: -h * 0.5,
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
  {
    id: 'smart_camera',
    nameZh: '智能监控摄像头',
    nameEn: 'Smart Security PTZ Camera',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'center',
    defaultSize: { width: 92, depth: 108, height: 118 },
    minSize: { width: 64, depth: 72, height: 80 },
    maxSize: { width: 160, depth: 180, height: 200 },
    defaultElevationMm: 2250,
    ignoreFloorCollision: true,
    tags: ['摄像头', '安防监控', '云台摄像机', 'camera'],
    description: '旗舰双轴云台监控摄像机，含底座云环与黑曜广角镜头模组。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.38,
          radiusBottom: w * 0.44,
          height: h * 0.24,
          radialSegments: 20,
          x: 0,
          y: h * 0.34,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.34,
          radiusBottom: w * 0.34,
          height: d * 0.65,
          radialSegments: 20,
          x: 0,
          y: 0,
          z: d * 0.08,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.46,
          h: h * 0.32,
          d: 16,
          x: 0,
          y: -h * 0.04,
          z: d * 0.38,
          role: 'applianceGunmetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      return group;
    },
  },
  {
    id: 'smart_doorbell',
    nameZh: '可视智能门铃',
    nameEn: 'Smart Video Doorbell',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 48, depth: 24, height: 132 },
    minSize: { width: 36, depth: 16, height: 90 },
    maxSize: { width: 80, depth: 40, height: 180 },
    defaultElevationMm: 1450,
    ignoreFloorCollision: true,
    tags: ['门铃', '可视猫眼', 'doorbell'],
    description: '超广角高清可视门铃面板，上嵌广角镜头、下置门铃背光圆键。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h,
          d,
          x: 0,
          y: 0,
          z: d / 2,
          role: 'applianceGunmetal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.64,
          h: h * 0.24,
          d: 3,
          x: 0,
          y: h * 0.24,
          z: d + 1,
          role: 'metal',
          materials,
          edges: false,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.52,
          h: w * 0.52,
          d: 2.5,
          x: 0,
          y: -h * 0.26,
          z: d + 1,
          role: 'mep',
          materials,
          edges: false,
        })
      );
      return group;
    },
  },
  {
    id: 'smart_lock_hardware',
    nameZh: '智能门锁入户门',
    nameEn: 'Smart Entry Door & Biometric Lock',
    category: 'mep',
    mountType: 'opening',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 980, depth: 90, height: 2150 },
    minSize: { width: 780, depth: 60, height: 1950 },
    maxSize: { width: 1200, depth: 180, height: 2450 },
    defaultElevationMm: 0,
    ignoreFloorCollision: true,
    tags: ['智能门锁', '智能门锁入户门', '入户门', '指纹锁', '人脸识别锁', 'smart-lock'],
    description: '全自动推拉式旗舰智能门锁与深胡桃/曜石装甲入户门、极窄建筑门套一体化落地组合资产。',
    build: ({ size, materials, showEdges }) => {
      return buildEntryDoorWithSmartLockAssembly({
        widthMm: size.width,
        heightMm: size.height,
        frameDepthMm: size.depth,
        casingDepthMm: Math.min(68, Math.max(46, size.depth - 22)),
        centerClosedLeafOnZ: true,
        zCenterMm: 0,
        hingeAt: 'start',
        swingSide: 'right',
        openAngleDeg: 0,
        targetOpenAngleDeg: 72,
        showEdges: showEdges !== false,
        materials,
      });
    },
  },
  {
    id: 'sensor_motion',
    nameZh: '人体存在传感器',
    nameEn: 'mmWave Presence Sensor',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 58, depth: 58, height: 28 },
    minSize: { width: 38, depth: 38, height: 18 },
    maxSize: { width: 100, depth: 100, height: 60 },
    defaultElevationMm: 2480,
    ignoreFloorCollision: true,
    tags: ['人体传感器', '存在传感器', '毫米波', 'motion-sensor'],
    description: '顶装毫米波人体存在感应器模组。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.48,
          radiusBottom: w * 0.36,
          height: h,
          radialSegments: 18,
          x: 0,
          y: -h / 2,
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
  {
    id: 'sensor_smoke',
    nameZh: '烟雾报警传感器',
    nameEn: 'Optical Smoke Sensor',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 105, depth: 105, height: 34 },
    minSize: { width: 70, depth: 70, height: 22 },
    maxSize: { width: 150, depth: 150, height: 60 },
    ignoreFloorCollision: true,
    tags: ['烟感', '烟雾传感器', '消防', 'smoke-sensor'],
    description: '吸顶式光电火灾烟雾报警传感器圆盘。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.48,
          radiusBottom: w * 0.4,
          height: h,
          radialSegments: 20,
          x: 0,
          y: -h / 2,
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
  {
    id: 'sensor_water',
    nameZh: '水浸漏水传感器',
    nameEn: 'Water Leak Sensor',
    category: 'mep',
    mountType: 'surface',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 55, depth: 55, height: 18 },
    minSize: { width: 36, depth: 36, height: 12 },
    maxSize: { width: 90, depth: 90, height: 36 },
    defaultElevationMm: 15,
    ignoreFloorCollision: true,
    tags: ['水浸传感器', '漏水报警', 'water-sensor'],
    description: '贴地防水圆饼水浸漏水探测器，带双镀金探针边环。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeCylinderPart({
          radiusTop: w * 0.45,
          radiusBottom: w * 0.48,
          height: h,
          radialSegments: 20,
          x: 0,
          y: h / 2,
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
  {
    id: 'sensor_climate',
    nameZh: '温湿度传感器',
    nameEn: 'Temperature & Humidity Sensor',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 56, depth: 16, height: 56 },
    minSize: { width: 40, depth: 10, height: 40 },
    maxSize: { width: 90, depth: 28, height: 90 },
    defaultElevationMm: 1450,
    ignoreFloorCollision: true,
    tags: ['温湿度', '空气传感器', 'temp-sensor'],
    description: '极简墨水屏壁挂温湿度监测小方块。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h,
          d,
          x: 0,
          y: 0,
          z: d / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.68,
          h: h * 0.56,
          d: 1.5,
          x: 0,
          y: 0,
          z: d + 0.5,
          role: 'glass',
          materials,
          edges: false,
          castShadow: false,
        })
      );
      return group;
    },
  },
  {
    id: 'sensor_contact',
    nameZh: '门窗磁传感器',
    nameEn: 'Door/Window Contact Sensor',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 62, depth: 14, height: 22 },
    minSize: { width: 40, depth: 10, height: 14 },
    maxSize: { width: 96, depth: 24, height: 38 },
    defaultElevationMm: 2020,
    ignoreFloorCollision: true,
    tags: ['门磁', '窗磁', '开合传感器', 'contact-sensor'],
    description: '分体式超薄门窗开关状态磁力传感器。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w: w * 0.56,
          h,
          d,
          x: -w * 0.2,
          y: 0,
          z: d / 2,
          role: 'mep',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.28,
          h: h * 0.8,
          d: d * 0.85,
          x: w * 0.3,
          y: 0,
          z: d * 0.425,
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
    id: 'smart_generic_node',
    nameZh: '智能通用设备节点',
    nameEn: 'Generic Smart Device Node',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 76, depth: 22, height: 76 },
    minSize: { width: 50, depth: 14, height: 50 },
    maxSize: { width: 120, depth: 40, height: 120 },
    defaultElevationMm: 1200,
    ignoreFloorCollision: true,
    tags: ['其他设备', '智能设备', 'other'],
    description: '通用标准化智能控制终端节点模型。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.add(
        makeBoxPart({
          w,
          h,
          d,
          x: 0,
          y: 0,
          z: d / 2,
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
    id: 'ev_charger_wallbox',
    nameZh: '壁挂式 EV 智能充电桩',
    nameEn: 'Smart EV Wallbox Charger',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 260, depth: 120, height: 380 },
    minSize: { width: 200, depth: 90, height: 300 },
    maxSize: { width: 380, depth: 180, height: 520 },
    defaultElevationKey: 'mep.evChargerElevation',
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['充电桩', '家充', 'EV充电桩', '新能源汽车充电桩', 'wallbox', 'ev-charger', 'evse'],
    description:
      '纤薄壁挂式 7kW/11kW 交流智能充电桩，含曜石白/深灰磨砂主机、侧挂枪座、呼吸状态细光环与精确充电枪口锚点。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();
      group.name = 'ev_charger_wallbox_root';

      // 壁挂背板
      group.add(
        makeBoxPart({
          w: w * 0.88,
          h: h * 0.92,
          d: 18,
          x: 0,
          y: 0,
          z: 9,
          role: 'windowFrame',
          materials,
          edges: false,
          radiusMm: 6,
        })
      );

      // 主体纤薄流线机壳
      group.add(
        makeBoxPart({
          w,
          h,
          d: d - 24,
          x: 0,
          y: 0,
          z: 18 + (d - 24) * 0.5,
          role: 'applianceMist',
          materials,
          edges,
          subtleEdges: true,
          radiusMm: 18,
        })
      );

      // 前置曜石玻璃面板
      group.add(
        makeBoxPart({
          w: w * 0.82,
          h: h * 0.84,
          d: 12,
          x: 0,
          y: 0,
          z: d - 4,
          role: 'applianceGunmetal',
          materials,
          edges: false,
          radiusMm: 12,
        })
      );

      // 状态呼吸细光环条（默认未充电完全熄灭，充电时由 sceneCompiler 驱动翡翠脉冲发光）
      const statusRingMaterial = new THREE.MeshStandardMaterial({
        color: 0x1e2430,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.36,
        metalness: 0.18,
      });
      const statusRingMesh = new THREE.Mesh(
        new THREE.BoxGeometry(mm(16), mm(h * 0.46), mm(6)),
        statusRingMaterial
      );
      statusRingMesh.name = 'ev_charger_status_ring';
      statusRingMesh.position.set(0, mm(h * 0.06), mm(d + 3));
      statusRingMesh.userData.isDynamicPart = true;
      group.add(statusRingMesh);

      // 侧边挂枪座与充电枪柄
      group.add(
        makeBoxPart({
          w: 44,
          h: 92,
          d: 56,
          x: w * 0.5 + 18,
          y: -h * 0.14,
          z: d * 0.55,
          role: 'windowFrame',
          materials,
          edges: false,
          radiusMm: 8,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: 18,
          radiusBottom: 15,
          height: 98,
          radialSegments: 12,
          x: w * 0.5 + 22,
          y: -h * 0.18,
          z: d * 0.65,
          rotX: 0.35,
          role: 'sanitaryMetal',
          materials,
          edges: false,
        })
      );

      // 挂枪能量流出锚点（世界变换后用于 GLSL 悬链能量流起点）
      group.userData.cableAnchorLocal = new THREE.Vector3(
        mm(w * 0.5 + 22),
        mm(-h * 0.28),
        mm(d * 0.72)
      );
      group.userData.statusRingMesh = statusRingMesh;
      group.userData.statusRingMaterial = statusRingMaterial;
      group.userData.ownedMaterials = [statusRingMaterial];

      return group;
    },
  },
  {
    id: 'wall_boiler',
    nameZh: '壁挂采暖锅炉机组',
    nameEn: 'Wall-Mounted Condensing Boiler',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 440, depth: 320, height: 740 },
    minSize: { width: 340, depth: 240, height: 580 },
    maxSize: { width: 600, depth: 420, height: 920 },
    defaultElevationMm: 1550,
    ignoreFloorCollision: true,
    tags: ['壁挂锅炉', '壁挂炉', '锅炉', '设备间', '采暖炉', 'wall boiler', 'boiler'],
    description: '独立设备间/锅炉间壁挂式冷凝采暖热水炉，含烤漆箱体、液晶控温窗、顶部同轴烟管与底部采暖分水铜管组。',
    build: ({ size, materials, showEdges }) => {
      const { width: w, depth: d, height: h } = size;
      const edges = showEdges !== false;
      const group = new THREE.Group();

      // 主箱体
      group.add(
        makeBoxPart({
          w,
          h,
          d,
          x: 0,
          y: 0,
          z: d * 0.5,
          role: 'sanitaryCeramic',
          materials,
          edges,
          subtleEdges: true,
          radiusMm: 12,
        })
      );

      // 底部深灰数显温控条
      group.add(
        makeBoxPart({
          w: w * 0.72,
          h: 64,
          d: 10,
          x: 0,
          y: -h * 0.34,
          z: d + 2,
          role: 'applianceGunmetal',
          materials,
          edges: false,
          radiusMm: 6,
        })
      );

      // 顶部同轴排烟管
      group.add(
        makeCylinderPart({
          radiusTop: 48,
          radiusBottom: 48,
          height: 220,
          radialSegments: 14,
          x: 0,
          y: h * 0.5 + 110,
          z: d * 0.45,
          role: 'sanitaryMetal',
          materials,
          edges: false,
        })
      );

      // 底部 4 路采暖/生活热水分水铜管
      for (const px of [-w * 0.3, -w * 0.1, w * 0.1, w * 0.3]) {
        group.add(
          makeCylinderPart({
            radiusTop: 14,
            radiusBottom: 14,
            height: 260,
            radialSegments: 10,
            x: px,
            y: -h * 0.5 - 130,
            z: d * 0.36,
            role: 'sanitaryMetal',
            materials,
            edges: false,
          })
        );
      }

      return group;
    },
  },
];

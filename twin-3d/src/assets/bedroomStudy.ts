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
  AssetBuildContext,
  AssetDefinition,
  WhiteMaterialRole,
  WhiteModelMaterials,
} from '../core/types';

function buildGeometryMesh(
  geo: THREE.BufferGeometry,
  role: WhiteMaterialRole,
  materials: WhiteModelMaterials,
  opts?: {
    x?: number;
    y?: number;
    z?: number;
    rotX?: number;
    rotY?: number;
    rotZ?: number;
    edges?: boolean;
    subtleEdges?: boolean;
    thresholdDeg?: number;
  }
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, materials.get(role));
  mesh.position.set(mm(opts?.x ?? 0), mm(opts?.y ?? 0), mm(opts?.z ?? 0));
  if (opts?.rotX) mesh.rotation.x = opts.rotX;
  if (opts?.rotY) mesh.rotation.y = opts.rotY;
  if (opts?.rotZ) mesh.rotation.z = opts.rotZ;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  if (opts?.edges !== false) {
    addEdgeLines(
      mesh,
      opts?.subtleEdges ? materials.edgeLineSubtle : materials.edgeLine,
      opts?.thresholdDeg ?? 42
    );
  }
  return mesh;
}

/** 创建 Q 版柔润扁球/抱枕构件（先缩放几何体再计算法线与折边） */
function makeSquashedSpherePart(opts: {
  rx: number;
  ry: number;
  rz: number;
  widthSegments?: number;
  heightSegments?: number;
  x?: number;
  y?: number;
  z?: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  role: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges?: boolean;
  subtleEdges?: boolean;
  thresholdDeg?: number;
}): THREE.Mesh {
  const geo = new THREE.SphereGeometry(
    1,
    Math.min(12, opts.widthSegments ?? 10),
    Math.min(8, opts.heightSegments ?? 7)
  );
  geo.scale(mm(opts.rx), mm(opts.ry), mm(opts.rz));
  geo.computeVertexNormals();
  return buildGeometryMesh(geo, opts.role, opts.materials, {
    x: opts.x,
    y: opts.y,
    z: opts.z,
    rotX: opts.rotX,
    rotY: opts.rotY,
    rotZ: opts.rotZ,
    edges: opts.edges,
    subtleEdges: opts.subtleEdges ?? true,
    thresholdDeg: opts.thresholdDeg ?? 44,
  });
}

/** 创建 Q 版矮胖包子实木脚（底部精确落在 Y = 0，高度严格为 height） */
function makeBunFootPart(opts: {
  height: number;
  radiusTop: number;
  radiusMax: number;
  radiusBottom: number;
  x?: number;
  z?: number;
  role?: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges: boolean;
}): THREE.Mesh {
  const h = opts.height;
  const pts = [
    [0, 0],
    [opts.radiusBottom, h * 0.06],
    [opts.radiusMax, h * 0.52],
    [opts.radiusTop, h],
    [0, h],
  ].map(([r, y]) => new THREE.Vector2(mm(r), mm(y)));

  const geo = new THREE.LatheGeometry(pts, 8);
  return buildGeometryMesh(geo, opts.role ?? 'woodLight', opts.materials, {
    x: opts.x,
    y: 0,
    z: opts.z,
    edges: opts.edges,
    subtleEdges: true,
    thresholdDeg: 42,
  });
}

interface RoundedBoxOpts {
  w: number;
  h: number;
  d: number;
  x?: number;
  y?: number;
  z?: number;
  radius?: number;
  bevel?: number;
  rotX?: number;
  role?: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges: boolean;
  subtleEdges?: boolean;
}

/** 创建带圆角倒角的低多边形柔和几何体（适合床垫、抱枕、软包坐垫） */
function makeBeveledBoxPart(opts: RoundedBoxOpts): THREE.Mesh {
  const b = Math.min(opts.bevel ?? 14, opts.w * 0.18, opts.h * 0.25, opts.d * 0.18);
  const r = Math.min(opts.radius ?? 36, Math.max(2, opts.w / 2 - b - 1), Math.max(2, opts.d / 2 - b - 1));
  const iw = Math.max(4, opts.w - b * 2);
  const id = Math.max(4, opts.d - b * 2);
  const ih = Math.max(2, opts.h - b * 2);

  const hw = iw / 2;
  const hd = id / 2;
  const shapeM = new THREE.Shape();
  const hwm = mm(hw);
  const hdm = mm(hd);
  const rm = mm(r);
  shapeM.moveTo(-hwm + rm, -hdm);
  shapeM.lineTo(hwm - rm, -hdm);
  shapeM.quadraticCurveTo(hwm, -hdm, hwm, -hdm + rm);
  shapeM.lineTo(hwm, hdm - rm);
  shapeM.quadraticCurveTo(hwm, hdm, hwm - rm, hdm);
  shapeM.lineTo(-hwm + rm, hdm);
  shapeM.quadraticCurveTo(-hwm, hdm, -hwm, hdm - rm);
  shapeM.lineTo(-hwm, -hdm + rm);
  shapeM.quadraticCurveTo(-hwm, -hdm, -hwm + rm, -hdm);

  const cleanGeo = new THREE.ExtrudeGeometry(shapeM, {
    depth: mm(ih),
    bevelEnabled: b > 0.5,
    bevelThickness: mm(b),
    bevelSize: mm(b),
    bevelSegments: 1,
    curveSegments: 3,
  });
  cleanGeo.center();
  cleanGeo.rotateX(-Math.PI / 2);

  if (opts.rotX) cleanGeo.rotateX(opts.rotX);

  const mesh = new THREE.Mesh(cleanGeo, opts.materials.get(opts.role ?? 'furnitureSoft'));
  mesh.position.set(mm(opts.x ?? 0), mm(opts.y ?? 0), mm(opts.z ?? 0));
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  if (opts.edges) {
    addEdgeLines(
      mesh,
      opts.subtleEdges ? opts.materials.edgeLineSubtle : opts.materials.edgeLine,
      36
    );
  }
  return mesh;
}

function buildBedModel(ctx: AssetBuildContext, variant: 'double' | 'single'): THREE.Group {
  const { size, materials, showEdges } = ctx;
  const edges = showEdges !== false;
  const w = size.width;
  const d = size.depth;
  const h = size.height;

  const group = new THREE.Group();
  const headboardD = clamp(d * 0.082, 125, 175);
  const headboardBaseD = Math.round(headboardD * 0.56);
  const legH =
    variant === 'double' ? clamp(h * 0.058, 48, 66) : clamp(h * 0.078, 62, 85);
  const frameH = clamp(h * 0.19, 155, 215);
  const frameTopY = legH + frameH;
  const mattressH = clamp(h * 0.22, 185, 245);
  const frameRole: WhiteMaterialRole = variant === 'double' ? 'furniture' : 'woodLight';

  // 1. 4 只矮胖圆润实木包子脚（严格从 Y = 0 起算）
  const footRMax = variant === 'double' ? clamp(w * 0.024, 34, 46) : clamp(w * 0.028, 28, 38);
  const footInsetX = clamp(w * 0.065, 85, 130);
  const footInsetFront = clamp(d * 0.055, 85, 125);
  const footBackZ = headboardD + 75;
  const footFrontZ = d - footInsetFront;
  const footX = Math.max(60, w / 2 - footInsetX);

  for (const [fx, fz] of [
    [-footX, footBackZ],
    [footX, footBackZ],
    [-footX, footFrontZ],
    [footX, footFrontZ],
  ] as Array<[number, number]>) {
    group.add(
      makeBunFootPart({
        height: legH,
        radiusTop: footRMax * 0.85,
        radiusMax: footRMax,
        radiusBottom: footRMax * 0.72,
        x: fx,
        z: fz,
        role: 'woodLight',
        materials,
        edges,
      })
    );
  }

  // 2. 云朵软包大圆角床头靠背 + 竖向棉花糖条纹靠枕块
  const hbBottomY = legH * 0.35;
  const hbTotalH = Math.max(220, h - hbBottomY);
  group.add(
    makeBoxPart({
      w,
      h: hbTotalH,
      d: headboardBaseD,
      x: 0,
      y: hbBottomY + hbTotalH / 2,
      z: headboardBaseD / 2,
      radiusMm: 72,
      role: frameRole,
      materials,
      edges,
      subtleEdges: true,
      edgeThresholdDeg: 42,
    })
  );

  const ribCount = variant === 'double' ? 4 : w >= 1300 ? 3 : 2;
  const ribGap = 6;
  const ribD = headboardD - headboardBaseD + 16;
  const ribW = (w - 42 - ribGap * (ribCount - 1)) / ribCount;
  const ribBottom = Math.max(legH + 24, frameTopY - 36);
  const ribH = Math.max(140, h - ribBottom - 10);
  const ribY = ribBottom + ribH / 2;
  const ribZ = headboardBaseD - 16 + ribD / 2;
  const ribStartX = -((ribCount - 1) * (ribW + ribGap)) / 2;

  for (let i = 0; i < ribCount; i++) {
    group.add(
      makeBoxPart({
        w: ribW,
        h: ribH,
        d: ribD,
        x: ribStartX + i * (ribW + ribGap),
        y: ribY,
        z: ribZ,
        radiusMm: Math.min(72, ribW * 0.38),
        role: 'furnitureSoft',
        materials,
        edges,
        subtleEdges: true,
        edgeThresholdDeg: 42,
      })
    );
  }

  // 3. 厚实软包圆角床架底座（大圆弧边框温和托起床垫）
  const frameD = d - headboardD + 16;
  group.add(
    makeBoxPart({
      w,
      h: frameH,
      d: frameD,
      x: 0,
      y: legH - 6 + frameH / 2,
      z: headboardD - 16 + frameD / 2,
      radiusMm: 66,
      role: frameRole,
      materials,
      edges,
      subtleEdges: true,
      edgeThresholdDeg: 42,
    })
  );

  // 4. 超厚棉花糖蓬松大床垫（大圆角弧边，轻柔微嵌底座）
  const sideMargin = clamp(w * 0.036, 46, 68);
  const mattressW = Math.max(300, w - sideMargin);
  const mattressD = Math.max(400, d - headboardD - 42);
  const mattressBaseY = frameTopY - 24;
  const mattressTopY = mattressBaseY + mattressH;
  const mattressZ = headboardD + 4 + mattressD / 2;

  group.add(
    makeBoxPart({
      w: mattressW,
      h: mattressH,
      d: mattressD,
      x: 0,
      y: mattressBaseY + mattressH / 2,
      z: mattressZ,
      radiusMm: 64,
      role: 'furnitureSoft',
      materials,
      edges,
      subtleEdges: true,
      edgeThresholdDeg: 42,
    })
  );

  // 5. 软绵绵大枕头（双人床 2 只 / 单人床 1 只宽大云朵枕，斜靠在棉花糖床头）
  const pillowD = clamp(mattressD * 0.21, 260, 375);
  const pillowH = clamp(h * 0.115, 92, 130);
  const pillowTilt = 0.24;
  const ry = pillowH / 2;
  const rz = pillowD / 2;
  const yExt = Math.hypot(ry * Math.cos(pillowTilt), rz * Math.sin(pillowTilt));
  const zExt = Math.hypot(ry * Math.sin(pillowTilt), rz * Math.cos(pillowTilt));
  const pillowY = mattressTopY + yExt - 18;
  const pillowZ = headboardD + zExt + 14;

  if (variant === 'double') {
    const pillowGap = Math.min(48, mattressW * 0.036);
    const pillowW = Math.min(580, (mattressW - pillowGap * 3) / 2);
    for (const sign of [-1, 1] as const) {
      group.add(
        makeSquashedSpherePart({
          rx: pillowW / 2,
          ry,
          rz,
          widthSegments: 12,
          heightSegments: 8,
          x: sign * (pillowW / 2 + pillowGap * 0.52),
          y: pillowY,
          z: pillowZ,
          rotX: pillowTilt,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
          thresholdDeg: 44,
        })
      );
    }
  } else {
    const pillowW = Math.min(640, mattressW * 0.62);
    group.add(
      makeSquashedSpherePart({
        rx: pillowW / 2,
        ry,
        rz,
        widthSegments: 12,
        heightSegments: 8,
        x: 0,
        y: pillowY,
        z: pillowZ,
        rotX: pillowTilt,
        role: 'furnitureSoft',
        materials,
        edges,
        subtleEdges: true,
        thresholdDeg: 44,
      })
    );
  }

  // 6. 蓬松云朵厚被子（覆盖下段约 60% 床面，配圆润垂坠两侧与枕卷翻折上沿）
  const duvetStartZ = headboardD + mattressD * 0.38;
  const duvetEndZ = Math.min(d - 12, headboardD + mattressD + 16);
  const duvetD = Math.max(240, duvetEndZ - duvetStartZ);
  const duvetCenterZ = (duvetStartZ + duvetEndZ) / 2;
  const duvetW = Math.min(w - 16, mattressW + 56);
  const duvetTopT = 68;

  group.add(
    makeBoxPart({
      w: duvetW,
      h: duvetTopT,
      d: duvetD,
      x: 0,
      y: mattressTopY + duvetTopT / 2 - 14,
      z: duvetCenterZ,
      radiusMm: 34,
      role: 'furnitureSoft',
      materials,
      edges,
      subtleEdges: true,
      edgeThresholdDeg: 42,
    })
  );

  // 软润厚实盖被两侧与床尾圆角垂边
  const sideT = 46;
  const drapeH = clamp(mattressH * 0.68, 108, 152);
  const drapeY = mattressTopY + duvetTopT * 0.25 - drapeH / 2;
  for (const sign of [-1, 1] as const) {
    group.add(
      makeBoxPart({
        w: sideT,
        h: drapeH,
        d: Math.max(120, duvetD - 18),
        x: sign * (duvetW / 2 - sideT / 2),
        y: drapeY,
        z: duvetCenterZ,
        radiusMm: 22,
        role: 'furnitureSoft',
        materials,
        edges,
        subtleEdges: true,
        edgeThresholdDeg: 42,
      })
    );
  }
  group.add(
    makeBoxPart({
      w: Math.max(160, duvetW - 14),
      h: drapeH,
      d: sideT,
      x: 0,
      y: drapeY,
      z: duvetEndZ - sideT / 2,
      radiusMm: 22,
      role: 'furnitureSoft',
      materials,
      edges,
      subtleEdges: true,
      edgeThresholdDeg: 42,
    })
  );

  // 盖被上沿胖嘟嘟圆滚翻折卷边
  const foldD = clamp(duvetD * 0.14, 115, 160);
  const foldH = 56;
  group.add(
    makeBoxPart({
      w: duvetW - 6,
      h: foldH,
      d: foldD,
      x: 0,
      y: mattressTopY + duvetTopT - 12,
      z: duvetStartZ + foldD / 2 - 8,
      radiusMm: 28,
      role: 'furnitureAccent',
      materials,
      edges,
      subtleEdges: true,
      edgeThresholdDeg: 42,
    })
  );

  // 6. 床体自带嵌入式灯带槽：床头靠背背部隐形洗墙光槽 + 悬浮床架底三边起夜感应灯槽
  const hbLedW = Math.max(360, w - 160);
  addEmbeddedLedChannel(group, {
    length: hbLedW,
    x: 0,
    y: h - 18,
    z: 10,
    facing: 'up',
    channelWidthMm: 16,
    channelDepthMm: 10,
    zone: 'bed_headboard',
    materials,
  });
  const hbSideLedH = Math.max(220, hbTotalH - 180);
  for (const sign of [-1, 1] as const) {
    addEmbeddedLedChannel(group, {
      length: hbSideLedH,
      x: sign * (w / 2 - 22),
      y: hbBottomY + hbTotalH / 2,
      z: 10,
      vertical: true,
      facing: 'back',
      channelWidthMm: 14,
      channelDepthMm: 10,
      zone: 'bed_headboard',
      materials,
    });
  }

  const underLedY = Math.max(22, legH - 10);
  const frameCenterZ = headboardD - 16 + frameD / 2;
  addEmbeddedLedChannel(group, {
    length: Math.max(320, w - 160),
    x: 0,
    y: underLedY,
    z: d - 58,
    facing: 'down',
    channelWidthMm: 15,
    channelDepthMm: 9,
    zone: 'bed_headboard',
    materials,
  });
  const sideRailLen = Math.max(420, frameD - 180);
  for (const sign of [-1, 1] as const) {
    addEmbeddedLedChannel(group, {
      length: sideRailLen,
      x: sign * (w / 2 - 58),
      y: underLedY,
      z: frameCenterZ,
      rotY: sign * (Math.PI / 2),
      facing: 'down',
      channelWidthMm: 15,
      channelDepthMm: 9,
      zone: 'bed_headboard',
      materials,
    });
  }

  return group;
}

/** 建筑化竖向门板阵列（用于衣柜与转角衣柜） */
function addCabinetDoorsAlongX(
  group: THREE.Group,
  opts: {
    startX: number;
    endX: number;
    bottomY: number;
    topY: number;
    frontZ: number;
    doorCount: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const span = opts.endX - opts.startX;
  if (span <= 40) return;
  const gap = 4;
  const count = Math.max(1, opts.doorCount);
  const doorW = (span - gap * (count - 1)) / count;
  const doorH = Math.max(80, opts.topY - opts.bottomY);
  const doorY = opts.bottomY + doorH / 2;
  const grooveH = Math.min(780, doorH * 0.42);
  const handleY = Math.min(opts.topY - grooveH / 2 - 80, Math.max(opts.bottomY + grooveH / 2 + 80, 1220));

  for (let i = 0; i < count; i++) {
    const cx = opts.startX + doorW / 2 + i * (doorW + gap);
    group.add(
      makeBoxPart({
        w: doorW,
        h: doorH,
        d: 18,
        x: cx,
        y: doorY,
        z: opts.frontZ - 11,
        role: 'furniture',
        materials: opts.materials,
        edges: opts.edges,
      })
    );

    const pullOnRight = i % 2 === 0;
    const inset = Math.min(26, doorW * 0.14);
    const hx = cx + (pullOnRight ? doorW / 2 - inset : -doorW / 2 + inset);

    group.add(
      makeBoxPart({
        w: 8,
        h: grooveH,
        d: 4,
        x: hx,
        y: handleY,
        z: opts.frontZ - 2,
        role: 'furnitureAccent',
        materials: opts.materials,
        edges: opts.edges,
        subtleEdges: true,
      })
    );
    group.add(
      makeBoxPart({
        w: 10,
        h: grooveH * 0.9,
        d: 8,
        x: hx,
        y: handleY,
        z: opts.frontZ - 4,
        role: 'metal',
        materials: opts.materials,
        edges: opts.edges,
        subtleEdges: true,
      })
    );
  }
}

/** 创建极窄铝框烟熏玻璃展柜门扇与内置层板/嵌入式灯槽（沿 X 方向展开） */
function addShowcaseBayAlongX(
  group: THREE.Group,
  opts: {
    startX: number;
    endX: number;
    bottomY: number;
    topY: number;
    backZ: number;
    frontZ: number;
    doorCount: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const span = opts.endX - opts.startX;
  const spanH = opts.topY - opts.bottomY;
  if (span <= 140 || spanH <= 400) return;

  const centerX = (opts.startX + opts.endX) / 2;
  const innerD = Math.max(120, opts.frontZ - opts.backZ - 24);
  const shelfT = 18;
  const shelfZ = opts.backZ + innerD / 2;
  const ledZ = opts.backZ + Math.min(innerD - 36, Math.max(44, innerD * 0.34));
  const shelfFracs = [0.28, 0.54, 0.78];

  // 展柜底台板 + 3 层内置展示层板 + 每层板底内嵌铝槽灯带 + 顶板底内嵌灯带
  group.add(
    makeBoxPart({
      w: span,
      h: shelfT,
      d: innerD,
      x: centerX,
      y: opts.bottomY + shelfT / 2,
      z: shelfZ,
      role: 'woodLight',
      materials: opts.materials,
      edges: opts.edges,
      subtleEdges: true,
    })
  );

  // 展柜顶板下槽灯带
  addEmbeddedLedChannel(group, {
    length: Math.max(120, span - 28),
    x: centerX,
    y: opts.topY - 5,
    z: ledZ,
    facing: 'down',
    channelWidthMm: 14,
    channelDepthMm: 9,
    zone: 'cabinet_under',
    materials: opts.materials,
  });

  // 展柜左右侧壁全高竖向内嵌灯槽
  const vertLen = Math.max(240, spanH - 48);
  for (const vx of [opts.startX + 10, opts.endX - 10]) {
    addEmbeddedLedChannel(group, {
      length: vertLen,
      x: vx,
      y: opts.bottomY + spanH / 2,
      z: opts.backZ + 26,
      vertical: true,
      facing: 'front',
      channelWidthMm: 12,
      channelDepthMm: 8,
      zone: 'cabinet_under',
      materials: opts.materials,
    });
  }

  for (let sIdx = 0; sIdx < shelfFracs.length; sIdx++) {
    const sy = opts.bottomY + spanH * shelfFracs[sIdx];
    group.add(
      makeBoxPart({
        w: span,
        h: shelfT,
        d: innerD,
        x: centerX,
        y: sy,
        z: shelfZ,
        role: 'woodLight',
        materials: opts.materials,
        edges: opts.edges,
        subtleEdges: true,
      })
    );
    addEmbeddedLedChannel(group, {
      length: Math.max(120, span - 28),
      x: centerX,
      y: sy - shelfT / 2 - 4,
      z: ledZ,
      facing: 'down',
      channelWidthMm: 14,
      channelDepthMm: 9,
      zone: 'cabinet_under',
      materials: opts.materials,
    });

    // 极简陈列摆件体块（叠放收纳盒/展陈雕塑，使展柜内置暖光有清晰层次）
    const decorY = sy + shelfT / 2;
    const decorW = Math.min(220, Math.max(90, span * 0.22));
    const decorH = Math.min(130, spanH * 0.085);
    const decorD = Math.min(180, innerD * 0.56);
    const sideShift = (sIdx % 2 === 0 ? -1 : 1) * Math.min(span * 0.24, 240);
    group.add(
      makeBoxPart({
        w: decorW,
        h: decorH,
        d: decorD,
        x: centerX + sideShift,
        y: decorY + decorH / 2,
        z: shelfZ + 12,
        role: sIdx % 2 === 0 ? 'furnitureSoft' : 'furniture',
        materials: opts.materials,
        edges: opts.edges,
        subtleEdges: true,
      })
    );
    if (span >= 720) {
      group.add(
        makeCylinderPart({
          radiusTop: 34,
          radiusBottom: 40,
          height: decorH * 1.15,
          radialSegments: 14,
          x: centerX - sideShift * 0.78,
          y: decorY + (decorH * 1.15) / 2,
          z: shelfZ + 16,
          role: 'furnitureSoft',
          materials: opts.materials,
          edges: opts.edges,
          subtleEdges: true,
        })
      );
    }
  }

  // 极窄铝框烟熏玻璃展柜门扇
  const gap = 4;
  const count = Math.max(1, opts.doorCount);
  const doorW = (span - gap * (count - 1)) / count;
  const doorH = Math.max(80, spanH - 4);
  const doorY = opts.bottomY + 2 + doorH / 2;
  const doorZ = opts.frontZ - 10;
  const stileW = 16;

  const markShowcaseFrame = (mesh: THREE.Mesh) => {
    mesh.userData.isShowcaseFrame = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  };

  for (let i = 0; i < count; i++) {
    const cx = opts.startX + doorW / 2 + i * (doorW + gap);
    // 左右竖框
    for (const side of [-1, 1] as const) {
      group.add(
        markShowcaseFrame(
          makeBoxPart({
            w: stileW,
            h: doorH,
            d: 18,
            x: cx + side * (doorW / 2 - stileW / 2),
            y: doorY,
            z: doorZ,
            role: 'metal',
            materials: opts.materials,
            edges: false,
            radiusMm: 2,
          })
        )
      );
    }
    // 上下横框
    for (const vSign of [-1, 1] as const) {
      group.add(
        markShowcaseFrame(
          makeBoxPart({
            w: Math.max(20, doorW - stileW * 2),
            h: stileW,
            d: 18,
            x: cx,
            y: doorY + vSign * (doorH / 2 - stileW / 2),
            z: doorZ,
            role: 'metal',
            materials: opts.materials,
            edges: false,
            radiusMm: 2,
          })
        )
      );
    }
    // 烟熏透明玻璃面板
    const glassMesh = makeBoxPart({
      w: Math.max(20, doorW - stileW * 2 + 2),
      h: Math.max(40, doorH - stileW * 2 + 2),
      d: 4,
      x: cx,
      y: doorY,
      z: doorZ,
      role: 'glass',
      materials: opts.materials,
      edges: false,
      castShadow: false,
      receiveShadow: false,
    });
    group.add(glassMesh);
  }
}

/** 创建极窄铝框烟熏玻璃展柜侧翼（沿 Z 方向展开，朝向 innerDir = ±1） */
function addShowcaseBayAlongZ(
  group: THREE.Group,
  opts: {
    startZ: number;
    endZ: number;
    bottomY: number;
    topY: number;
    backX: number;
    frontX: number;
    innerDir: number;
    doorCount: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const span = opts.endZ - opts.startZ;
  const spanH = opts.topY - opts.bottomY;
  if (span <= 140 || spanH <= 400) return;

  const centerZ = (opts.startZ + opts.endZ) / 2;
  const innerW = Math.max(120, Math.abs(opts.frontX - opts.backX) - 24);
  const shelfT = 18;
  const shelfX = opts.backX + opts.innerDir * (innerW / 2);
  const ledX = opts.backX + opts.innerDir * Math.min(innerW - 36, Math.max(44, innerW * 0.34));
  const rotY = opts.innerDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  const shelfFracs = [0.28, 0.54, 0.78];

  group.add(
    makeBoxPart({
      w: innerW,
      h: shelfT,
      d: span,
      x: shelfX,
      y: opts.bottomY + shelfT / 2,
      z: centerZ,
      role: 'woodLight',
      materials: opts.materials,
      edges: opts.edges,
      subtleEdges: true,
    })
  );

  addEmbeddedLedChannel(group, {
    length: Math.max(120, span - 28),
    x: ledX,
    y: opts.topY - 5,
    z: centerZ,
    rotY,
    facing: 'down',
    channelWidthMm: 14,
    channelDepthMm: 9,
    zone: 'cabinet_under',
    materials: opts.materials,
  });

  for (const frac of shelfFracs) {
    const sy = opts.bottomY + spanH * frac;
    group.add(
      makeBoxPart({
        w: innerW,
        h: shelfT,
        d: span,
        x: shelfX,
        y: sy,
        z: centerZ,
        role: 'woodLight',
        materials: opts.materials,
        edges: opts.edges,
        subtleEdges: true,
      })
    );
    addEmbeddedLedChannel(group, {
      length: Math.max(120, span - 28),
      x: ledX,
      y: sy - shelfT / 2 - 4,
      z: centerZ,
      rotY,
      facing: 'down',
      channelWidthMm: 14,
      channelDepthMm: 9,
      zone: 'cabinet_under',
      materials: opts.materials,
    });
  }

  const gap = 4;
  const count = Math.max(1, opts.doorCount);
  const doorLen = (span - gap * (count - 1)) / count;
  const doorH = Math.max(80, spanH - 4);
  const doorY = opts.bottomY + 2 + doorH / 2;
  const doorX = opts.frontX - opts.innerDir * 10;
  const stileW = 16;

  const markShowcaseFrame = (mesh: THREE.Mesh) => {
    mesh.userData.isShowcaseFrame = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  };

  for (let i = 0; i < count; i++) {
    const cz = opts.startZ + doorLen / 2 + i * (doorLen + gap);
    for (const side of [-1, 1] as const) {
      group.add(
        markShowcaseFrame(
          makeBoxPart({
            w: 18,
            h: doorH,
            d: stileW,
            x: doorX,
            y: doorY,
            z: cz + side * (doorLen / 2 - stileW / 2),
            role: 'metal',
            materials: opts.materials,
            edges: false,
            radiusMm: 2,
          })
        )
      );
    }
    for (const vSign of [-1, 1] as const) {
      group.add(
        markShowcaseFrame(
          makeBoxPart({
            w: 18,
            h: stileW,
            d: Math.max(20, doorLen - stileW * 2),
            x: doorX,
            y: doorY + vSign * (doorH / 2 - stileW / 2),
            z: cz,
            role: 'metal',
            materials: opts.materials,
            edges: false,
            radiusMm: 2,
          })
        )
      );
    }
    group.add(
      makeBoxPart({
        w: 4,
        h: Math.max(40, doorH - stileW * 2 + 2),
        d: Math.max(20, doorLen - stileW * 2 + 2),
        x: doorX,
        y: doorY,
        z: cz,
        role: 'glass',
        materials: opts.materials,
        edges: false,
        castShadow: false,
        receiveShadow: false,
      })
    );
  }
}

export const BEDROOM_STUDY_ASSETS: AssetDefinition[] = [
  {
    id: 'bed_master_king',
    nameZh: '豪华拉扣主卧大床',
    nameEn: 'Master King Tufted Bed',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 2000, depth: 2200, height: 1350 },
    minSize: { width: 1700, depth: 2000, height: 1000 },
    maxSize: { width: 2400, depth: 2500, height: 1550 },
    clearance: { front: 750, left: 600, right: 600 },
    tags: ['主卧床', '拉扣大床', '豪华双人床', 'king bed', 'master bed', 'tufted bed'],
    description: '高背拉扣主卧 King 大床（接入外部精模，含程序化软包大床兜底）',
    build: (ctx) => buildBedModel(ctx, 'double'),
  },

  {
    id: 'bed_guest_minimal',
    nameZh: '极简低台次卧床',
    nameEn: 'Minimal Low Platform Guest Bed',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1850, depth: 2150, height: 800 },
    minSize: { width: 1450, depth: 1950, height: 650 },
    maxSize: { width: 2200, depth: 2400, height: 1050 },
    clearance: { front: 650, left: 500, right: 500 },
    tags: ['极简床', '低台床', '次卧床', '客房床', 'minimal bed', 'platform bed', 'guest bed'],
    description: '极简低台次卧/客房双人床（接入外部精模，含程序化双人床兜底）',
    build: (ctx) => buildBedModel(ctx, 'double'),
  },

  {
    id: 'bed_double',
    nameZh: '双人床',
    nameEn: 'Double Bed',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1900, depth: 2150, height: 1050 },
    minSize: { width: 1500, depth: 1950, height: 850 },
    maxSize: { width: 2400, depth: 2400, height: 1400 },
    clearance: { front: 700, left: 550, right: 550 },
    tags: ['床', '双人床', '大床', '主卧床', 'bed', 'double bed', 'queen bed', 'king bed'],
    description: 'Q版云朵奶油双人床，含棉花糖条纹蓬松床头、胖圆角软包床架、矮胖木脚、厚床垫、双圆枕及卷边云朵盖被',
    build: (ctx) => buildBedModel(ctx, 'double'),
  },

  {
    id: 'bed_single',
    nameZh: '次卧/单人床',
    nameEn: 'Single Bed',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1500, depth: 2050, height: 1000 },
    minSize: { width: 900, depth: 1850, height: 800 },
    maxSize: { width: 1800, depth: 2300, height: 1300 },
    clearance: { front: 650, left: 500, right: 500 },
    tags: ['床', '单人床', '次卧床', '儿童床', 'bed', 'single bed', 'twin bed'],
    description: 'Q版奶油单人床白模，含软包云朵床头、圆润实木矮胖脚、厚软床垫、超大棉花糖枕及卷边云朵被',
    build: (ctx) => buildBedModel(ctx, 'single'),
  },

  {
    id: 'nightstand',
    nameZh: '床头柜',
    nameEn: 'Nightstand',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 500, depth: 420, height: 500 },
    minSize: { width: 350, depth: 320, height: 380 },
    maxSize: { width: 800, depth: 550, height: 700 },
    clearance: { front: 450 },
    tags: ['床头柜', '边柜', '储物柜', 'nightstand', 'bedside table'],
    description: 'Q版圆润面包感床头柜，配矮胖实木锥脚、大圆角柜身、微内凹双抽面板及可爱木质椭圆拉钮',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const legH = clamp(h * 0.21, 78, 110);
      const bodyH = h - legH + 6;
      const bodyD = d - 16;

      // 4 只矮胖实木面包锥脚
      const footRTop = clamp(Math.min(w, d) * 0.056, 20, 28);
      const footInsetX = clamp(w * 0.11, 38, 62);
      const footInsetZ = clamp(d * 0.11, 36, 56);
      const fxOff = Math.max(30, w / 2 - footInsetX);
      const fzBack = footInsetZ;
      const fzFront = bodyD - footInsetZ;
      for (const [fx, fz] of [
        [-fxOff, fzBack],
        [fxOff, fzBack],
        [-fxOff, fzFront],
        [fxOff, fzFront],
      ] as Array<[number, number]>) {
        group.add(
          makeBunFootPart({
            height: legH,
            radiusTop: footRTop,
            radiusMax: footRTop * 1.12,
            radiusBottom: footRTop * 0.72,
            x: fx,
            z: fz,
            role: 'woodLight',
            materials,
            edges,
          })
        );
      }

      // 胖嘟嘟大圆角柜体外壳
      const bodyRadius = clamp(Math.min(w, bodyH, bodyD) * 0.18, 28, 38);
      group.add(
        makeBoxPart({
          w,
          h: bodyH,
          d: bodyD,
          x: 0,
          y: legH - 6 + bodyH / 2,
          z: bodyD / 2,
          radiusMm: bodyRadius,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 微内凹抽屉阴影背框（避让大圆角边缘）
      const bezelInset = Math.max(22, bodyRadius * 0.74);
      const innerW = Math.max(110, w - bezelInset * 2);
      const innerH = Math.max(100, bodyH - bezelInset * 2);
      const bodyCenterY = legH - 6 + bodyH / 2;

      group.add(
        makeBoxPart({
          w: innerW,
          h: innerH,
          d: 6,
          x: 0,
          y: bodyCenterY,
          z: bodyD + 2,
          radiusMm: 10,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 双圆润抽屉面板 + 可爱实木药丸拉钮
      const reveal = 10;
      const drawerW = Math.max(96, innerW - 8);
      const drawerH = Math.max(44, (innerH - 8 - reveal) / 2);
      const knobW = clamp(drawerW * 0.145, 34, 52);
      const knobH = clamp(drawerH * 0.19, 15, 22);
      const knobD = 14;

      for (let i = 0; i < 2; i++) {
        const dy = bodyCenterY - innerH / 2 + 4 + drawerH / 2 + i * (drawerH + reveal);
        group.add(
          makeBoxPart({
            w: drawerW,
            h: drawerH,
            d: 14,
            x: 0,
            y: dy,
            z: d - 13,
            radiusMm: Math.min(14, drawerH * 0.24),
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
            edgeThresholdDeg: 42,
          })
        );
        group.add(
          makeSquashedSpherePart({
            rx: knobW / 2,
            ry: knobH / 2,
            rz: knobD / 2,
            widthSegments: 10,
            heightSegments: 6,
            x: 0,
            y: dy,
            z: d - knobD / 2,
            role: 'woodLight',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 44,
          })
        );
      }

      return group;
    },
  },

  {
    id: 'wardrobe',
    nameZh: '参数化通顶衣柜',
    nameEn: 'Parametric Wardrobe',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 2000, depth: 600, height: 2400 },
    minSize: { width: 800, depth: 450, height: 1800 },
    maxSize: { width: 4500, depth: 800, height: 3000 },
    clearance: { front: 750 },
    tags: ['衣柜', '通顶衣柜', '定制衣柜', '衣橱', 'wardrobe', 'closet', 'cabinet'],
    description: '建筑化通顶定制衣柜，门板数量随宽度按 500mm 模数自动细分，含内退踢脚线与竖向隐形拉手',
    build: ({ size, materials, params, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const isShowcase = params?.showcase === true;
      const group = new THREE.Group();

      const toeH = Math.min(80, h * 0.045);
      const sideT = 18;
      const topT = 18;
      const doorCount = Math.max(2, Math.round(w / 500));

      // 底部内退踢脚线
      group.add(
        makeBoxPart({
          w: w - 8,
          h: toeH,
          d: Math.max(100, d - 36),
          x: 0,
          y: toeH / 2,
          z: Math.max(100, d - 36) / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 左右见光侧板
      for (const sign of [-1, 1]) {
        group.add(
          makeBoxPart({
            w: sideT,
            h: h - toeH,
            d,
            x: sign * (w / 2 - sideT / 2),
            y: toeH + (h - toeH) / 2,
            z: d / 2,
            role: 'woodLight',
            materials,
            edges,
          })
        );
      }

      // 顶封板
      group.add(
        makeBoxPart({
          w: w - sideT * 2,
          h: topT,
          d,
          x: 0,
          y: h - topT / 2,
          z: d / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      if (!isShowcase) {
        // 标准封闭式通顶衣柜
        group.add(
          makeBoxPart({
            w: w - sideT * 2,
            h: h - toeH - topT,
            d: Math.max(80, d - 22),
            x: 0,
            y: toeH + (h - toeH - topT) / 2,
            z: Math.max(80, d - 22) / 2,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        addCabinetDoorsAlongX(group, {
          startX: -w / 2 + sideT + 2,
          endX: w / 2 - sideT - 2,
          bottomY: toeH + 2,
          topY: h - topT - 4,
          frontZ: d,
          doorCount,
          materials,
          edges,
        });
        return group;
      }

      // 定制玻璃展柜组合：居中内置烟熏玻璃陈列舱 + 自带层板/侧壁嵌入式铝槽灯带，两侧保持封闭收纳门
      const innerSpan = w - sideT * 2;
      const innerStartX = -w / 2 + sideT;
      const innerEndX = w / 2 - sideT;
      const bodyH = h - toeH - topT;
      const bodyY = toeH + bodyH / 2;
      const backT = 20;

      // 整幅背板
      group.add(
        makeBoxPart({
          w: innerSpan,
          h: bodyH,
          d: backT,
          x: 0,
          y: bodyY,
          z: backT / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const scCount = doorCount >= 6 ? 3 : doorCount >= 4 ? 2 : 1;
      const scStartIdx = Math.floor((doorCount - scCount) / 2);
      const scEndIdx = scStartIdx + scCount;
      const bayUnit = innerSpan / doorCount;
      const scStartX = innerStartX + scStartIdx * bayUnit;
      const scEndX = innerStartX + scEndIdx * bayUnit;
      const closedD = Math.max(80, d - 22);

      // 左侧封闭柜箱与门扇
      if (scStartIdx > 0) {
        const leftW = scStartX - innerStartX;
        group.add(
          makeBoxPart({
            w: leftW,
            h: bodyH,
            d: closedD,
            x: innerStartX + leftW / 2,
            y: bodyY,
            z: closedD / 2,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        addCabinetDoorsAlongX(group, {
          startX: innerStartX + 2,
          endX: scStartX - 2,
          bottomY: toeH + 2,
          topY: h - topT - 4,
          frontZ: d,
          doorCount: scStartIdx,
          materials,
          edges,
        });
        group.add(
          makeBoxPart({
            w: sideT,
            h: bodyH,
            d: d - 4,
            x: scStartX + sideT / 2,
            y: bodyY,
            z: (d - 4) / 2,
            role: 'woodLight',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 右侧封闭柜箱与门扇
      if (scEndIdx < doorCount) {
        const rightW = innerEndX - scEndX;
        group.add(
          makeBoxPart({
            w: rightW,
            h: bodyH,
            d: closedD,
            x: scEndX + rightW / 2,
            y: bodyY,
            z: closedD / 2,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        addCabinetDoorsAlongX(group, {
          startX: scEndX + 2,
          endX: innerEndX - 2,
          bottomY: toeH + 2,
          topY: h - topT - 4,
          frontZ: d,
          doorCount: doorCount - scEndIdx,
          materials,
          edges,
        });
        group.add(
          makeBoxPart({
            w: sideT,
            h: bodyH,
            d: d - 4,
            x: scEndX - sideT / 2,
            y: bodyY,
            z: (d - 4) / 2,
            role: 'woodLight',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 居中通透烟熏玻璃展柜舱（自带内置层板 + 下出光/竖向嵌入式灯槽）
      const bayPadL = scStartIdx > 0 ? sideT : 0;
      const bayPadR = scEndIdx < doorCount ? sideT : 0;
      addShowcaseBayAlongX(group, {
        startX: scStartX + bayPadL,
        endX: scEndX - bayPadR,
        bottomY: toeH,
        topY: h - topT,
        backZ: backT,
        frontZ: d,
        doorCount: scCount,
        materials,
        edges,
      });

      return group;
    },
  },

  {
    id: 'wardrobe_l_corner',
    nameZh: 'L型转角衣柜',
    nameEn: 'L-Corner Wardrobe',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1400, depth: 1400, height: 2400 },
    minSize: { width: 1000, depth: 1000, height: 1800 },
    maxSize: { width: 2800, depth: 2800, height: 3000 },
    clearance: { front: 700 },
    tags: ['转角衣柜', 'L型衣柜', '衣帽间', 'corner wardrobe', 'l-shape closet'],
    description: 'L型转角嵌入式衣柜，支持通过 params.wingSide 指定左侧或右侧延伸翼',
    build: ({ size, materials, params, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const wingSide = params?.wingSide === 'right' ? 'right' : 'left';
      const isShowcase = params?.showcase === true;
      const sideSign = wingSide === 'left' ? -1 : 1;
      const innerDir = -sideSign;

      const group = new THREE.Group();
      const armD = Math.min(600, w * 0.55, d * 0.55);
      const toeH = Math.min(80, h * 0.045);
      const topT = 18;
      const endT = 18;

      // 1. 后翼（沿 Z in [0, armD] 横贯 [-w/2, w/2]）
      group.add(
        makeBoxPart({
          w: w - 8,
          h: toeH,
          d: Math.max(100, armD - 36),
          x: 0,
          y: toeH / 2,
          z: Math.max(100, armD - 36) / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w,
          h: topT,
          d: armD,
          x: 0,
          y: h - topT / 2,
          z: armD / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      const backDoorStart = wingSide === 'left' ? -w / 2 + armD + 24 : -w / 2 + endT + 2;
      const backDoorEnd = wingSide === 'left' ? w / 2 - endT - 2 : w / 2 - armD - 24;
      const backSpan = backDoorEnd - backDoorStart;

      if (isShowcase && backSpan > 220) {
        // 仅转角重叠区做实心箱体，后翼外露区做真实中空玻璃陈列舱
        group.add(
          makeBoxPart({
            w: armD,
            h: h - toeH - topT,
            d: Math.max(80, armD - 22),
            x: sideSign * (w / 2 - armD / 2),
            y: toeH + (h - toeH - topT) / 2,
            z: Math.max(80, armD - 22) / 2,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeBoxPart({
            w: backSpan + 24,
            h: h - toeH - topT,
            d: 20,
            x: (backDoorStart + backDoorEnd) / 2,
            y: toeH + (h - toeH - topT) / 2,
            z: 10,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        addShowcaseBayAlongX(group, {
          startX: backDoorStart,
          endX: backDoorEnd,
          bottomY: toeH,
          topY: h - topT,
          backZ: 20,
          frontZ: armD,
          doorCount: Math.max(1, Math.round(backSpan / 480)),
          materials,
          edges,
        });
      } else {
        group.add(
          makeBoxPart({
            w,
            h: h - toeH - topT,
            d: Math.max(80, armD - 22),
            x: 0,
            y: toeH + (h - toeH - topT) / 2,
            z: Math.max(80, armD - 22) / 2,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        if (backSpan > 80) {
          addCabinetDoorsAlongX(group, {
            startX: backDoorStart,
            endX: backDoorEnd,
            bottomY: toeH + 2,
            topY: h - topT - 4,
            frontZ: armD,
            doorCount: Math.max(1, Math.round(backSpan / 460)),
            materials,
            edges,
          });
        }
      }

      // 后翼外侧见光板
      group.add(
        makeBoxPart({
          w: endT,
          h: h - toeH,
          d: armD,
          x: -sideSign * (w / 2 - endT / 2),
          y: toeH + (h - toeH) / 2,
          z: armD / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 2. 侧翼（沿 Z in [armD, d]，位于左或右端）
      const sideLen = Math.max(80, d - armD);
      const sideCenterZ = armD + sideLen / 2;
      const outerX = sideSign * (w / 2);
      const innerX = sideSign * (w / 2 - armD);
      const sideCenterX = (outerX + innerX) / 2;

      // 侧翼踢脚线（朝室内侧内退 36mm）
      const sideToeW = Math.max(100, armD - 36);
      group.add(
        makeBoxPart({
          w: sideToeW,
          h: toeH,
          d: sideLen - 4,
          x: outerX - sideSign * (sideToeW / 2),
          y: toeH / 2,
          z: sideCenterZ,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 侧翼顶板
      group.add(
        makeBoxPart({
          w: armD,
          h: topT,
          d: sideLen,
          x: sideCenterX,
          y: h - topT / 2,
          z: sideCenterZ,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 侧翼前端见光收口板
      group.add(
        makeBoxPart({
          w: armD,
          h: h - toeH,
          d: endT,
          x: sideCenterX,
          y: toeH + (h - toeH) / 2,
          z: d - endT / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 内转角防碰撞 L 型立柱封条
      group.add(
        makeBoxPart({
          w: 22,
          h: h - toeH - topT,
          d: 44,
          x: innerX + innerDir * 11,
          y: toeH + (h - toeH - topT) / 2,
          z: armD,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 侧翼门板或玻璃展示翼（沿 Z 方向细分，朝向 innerDir）
      const sDoorStartZ = armD + 26;
      const sDoorEndZ = d - endT - 2;
      const sSpan = sDoorEndZ - sDoorStartZ;
      if (isShowcase && sSpan > 220) {
        // 侧翼薄背板 + 真实玻璃陈列层板与内置嵌入式灯带
        group.add(
          makeBoxPart({
            w: 20,
            h: h - toeH - topT,
            d: sideLen,
            x: outerX - sideSign * 10,
            y: toeH + (h - toeH - topT) / 2,
            z: sideCenterZ,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        addShowcaseBayAlongZ(group, {
          startZ: sDoorStartZ,
          endZ: sDoorEndZ,
          bottomY: toeH,
          topY: h - topT,
          backX: outerX - sideSign * 20,
          frontX: innerX,
          innerDir,
          doorCount: Math.max(1, Math.round(sSpan / 480)),
          materials,
          edges,
        });
      } else {
        const sideBodyW = Math.max(80, armD - 22);
        group.add(
          makeBoxPart({
            w: sideBodyW,
            h: h - toeH - topT,
            d: sideLen,
            x: outerX - sideSign * (sideBodyW / 2),
            y: toeH + (h - toeH - topT) / 2,
            z: sideCenterZ,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        if (sSpan > 80) {
          const count = Math.max(1, Math.round(sSpan / 460));
          const gap = 4;
          const doorZLen = (sSpan - gap * (count - 1)) / count;
          const doorH = h - toeH - topT - 6;
          const doorY = toeH + 2 + doorH / 2;
          const grooveH = Math.min(780, doorH * 0.42);
          const handleY = Math.min(h - topT - grooveH / 2 - 80, Math.max(toeH + grooveH / 2 + 80, 1220));

          for (let i = 0; i < count; i++) {
            const cz = sDoorStartZ + doorZLen / 2 + i * (doorZLen + gap);
            group.add(
              makeBoxPart({
                w: 18,
                h: doorH,
                d: doorZLen,
                x: innerX + innerDir * 11,
                y: doorY,
                z: cz,
                role: 'furniture',
                materials,
                edges,
              })
            );

            const pullNearEnd = i % 2 === 0;
            const hz = cz + (pullNearEnd ? doorZLen / 2 - Math.min(26, doorZLen * 0.14) : -doorZLen / 2 + Math.min(26, doorZLen * 0.14));
            group.add(
              makeBoxPart({
                w: 8,
                h: grooveH * 0.9,
                d: 10,
                x: innerX + innerDir * 4,
                y: handleY,
                z: hz,
                role: 'metal',
                materials,
                edges,
                subtleEdges: true,
              })
            );
          }
        }
      }

      return group;
    },
  },

  {
    id: 'bed_bench',
    nameZh: '床尾凳',
    nameEn: 'Bed Bench',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 1300, depth: 420, height: 440 },
    minSize: { width: 800, depth: 340, height: 360 },
    maxSize: { width: 1800, depth: 550, height: 520 },
    clearance: { front: 450, back: 300 },
    tags: ['床尾凳', '长凳', '换鞋凳', '凳子', 'bench', 'bed bench', 'ottoman'],
    description: '细腿框架软包床尾凳，含金属支脚框架、承托横梁与微倒角软包坐垫',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const cushionH = Math.min(115, h * 0.28);
      const railH = 26;
      const legH = Math.max(120, h - cushionH - railH);
      const inset = 42;

      addFourLegs(group, w, d, legH, 26, inset, materials, {
        zOrigin: 'center',
        role: 'metal',
        round: true,
      });

      // 承托框架横梁
      group.add(
        makeBoxPart({
          w: w - inset * 2,
          h: railH,
          d: d - inset * 2,
          x: 0,
          y: legH + railH / 2,
          z: 0,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 软包坐垫 + 纵向下凹分割饰线
      group.add(
        makeBeveledBoxPart({
          w,
          h: cushionH,
          d,
          x: 0,
          y: legH + railH + cushionH / 2,
          z: 0,
          radius: 30,
          bevel: 14,
          role: 'furnitureSoft',
          materials,
          edges,
        })
      );

      const seamCount = Math.max(1, Math.round(w / 450) - 1);
      for (let i = 1; i <= seamCount; i++) {
        const sx = -w / 2 + (w / (seamCount + 1)) * i;
        group.add(
          makeBoxPart({
            w: 6,
            h: 4,
            d: d - 44,
            x: sx,
            y: h - 2,
            z: 0,
            role: 'furnitureAccent',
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
    id: 'desk_study',
    nameZh: '书桌/双人工作台',
    nameEn: 'Study Desk',
    category: 'study',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1400, depth: 650, height: 750 },
    minSize: { width: 900, depth: 500, height: 680 },
    maxSize: { width: 3200, depth: 900, height: 820 },
    clearance: { front: 800 },
    tags: ['桌子', '书桌', '办公桌', '工作台', '双人书桌', 'desk', 'study desk', 'workstation'],
    description: '建筑感厚台面书桌，支持单人至 2800mm 双人工作台无极缩放，含片状桌腿、走线抽屉挡板与可选闭合笔记本剪影',
    build: ({ size, materials, params, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const topT = Math.min(38, h * 0.06);
      const legT = 36;
      const legInsetX = 36;
      const legD = Math.max(200, d - 44);
      const legH = h - topT;
      const apronH = Math.min(84, legH * 0.13);

      // 1. 厚实桌面
      group.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          x: 0,
          y: h - topT / 2,
          z: d / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 桌面后部走线盒盖板（平齐台面）
      const cableW = Math.min(340, w * 0.3);
      group.add(
        makeBoxPart({
          w: cableW,
          h: 3,
          d: 64,
          x: 0,
          y: h - 1.5,
          z: 52,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 2. 建筑感左右片腿 + 双人超宽台面中间内退支撑腿
      const legPositionsX = w >= 2100 ? [-(w / 2 - legInsetX), 0, w / 2 - legInsetX] : [-(w / 2 - legInsetX), w / 2 - legInsetX];
      for (const lx of legPositionsX) {
        const isCenter = lx === 0;
        const currD = isCenter ? legD * 0.72 : legD;
        const currZ = isCenter ? d * 0.45 : d / 2;
        group.add(
          makeBoxPart({
            w: isCenter ? 28 : legT,
            h: legH,
            d: currD,
            x: lx,
            y: legH / 2,
            z: currZ,
            role: 'furniture',
            materials,
            edges,
          })
        );
      }

      // 3. 桌下隐藏式走线挡板与薄抽屉檐板
      const innerSpan = w - legInsetX * 2 - legT;
      group.add(
        makeBoxPart({
          w: innerSpan,
          h: apronH + 35,
          d: 18,
          x: 0,
          y: legH - (apronH + 35) / 2,
          z: 92,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const drawerCount = w >= 2100 ? 4 : w >= 1300 ? 2 : 1;
      const gap = 8;
      const fasciaSpan = innerSpan - 24;
      const drawerW = (fasciaSpan - gap * (drawerCount - 1)) / drawerCount;
      const fasciaD = Math.min(360, d * 0.55);

      for (let i = 0; i < drawerCount; i++) {
        const dx = -fasciaSpan / 2 + drawerW / 2 + i * (drawerW + gap);
        group.add(
          makeBoxPart({
            w: drawerW,
            h: apronH,
            d: fasciaD,
            x: dx,
            y: legH - apronH / 2,
            z: d - 42 - fasciaD / 2,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 4. 可选闭合笔记本电脑白模剪影（需显式开启或 params.laptop === true）
      if (params?.laptop === true || params?.withLaptop === true || params?.showLaptop === true) {
        const lapW = Math.min(330, w * 0.25);
        const lapD = Math.min(225, d * 0.38);
        const lapX = w >= 2100 ? -w * 0.24 : 0;
        group.add(
          makeBeveledBoxPart({
            w: lapW,
            h: 12,
            d: lapD,
            x: lapX,
            y: h + 6,
            z: d * 0.58,
            radius: 10,
            bevel: 2,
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
    id: 'office_chair',
    nameZh: '极简办公椅',
    nameEn: 'Office Chair',
    category: 'study',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 580, depth: 580, height: 860 },
    minSize: { width: 480, depth: 480, height: 760 },
    maxSize: { width: 720, depth: 720, height: 1150 },
    clearance: { front: 500, back: 450 },
    tags: ['椅子', '办公椅', '电脑椅', '转椅', 'chair', 'office chair', 'task chair'],
    description: '极简五星脚转椅，含五爪滑轮底座、气压杆、软包座垫、环抱折面靠背及纤细扶手',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const starR = Math.min(w, d) * 0.44;
      const wheelR = 22;
      const seatTopY = Math.min(455, h * 0.53);
      const seatT = 54;
      const seatBottomY = seatTopY - seatT;

      // 1. 5 爪底座 + 万向轮
      group.add(
        makeCylinderPart({
          radiusTop: 34,
          radiusBottom: 38,
          height: 52,
          radialSegments: 10,
          x: 0,
          y: 68,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      for (let i = 0; i < 5; i++) {
        const angle = (i * Math.PI * 2) / 5 - Math.PI / 2;
        const spokeLen = starR - 22;
        const cx = Math.sin(angle) * (spokeLen / 2 + 12);
        const cz = Math.cos(angle) * (spokeLen / 2 + 12);

        const spoke = makeBoxPart({
          w: 24,
          h: 20,
          d: spokeLen,
          x: cx,
          y: 56,
          z: cz,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        });
        spoke.rotation.y = angle;
        spoke.rotation.x = 0.08;
        group.add(spoke);

        const wx = Math.sin(angle) * (starR - wheelR);
        const wz = Math.cos(angle) * (starR - wheelR);
        group.add(
          makeCylinderPart({
            radiusTop: wheelR,
            radiusBottom: wheelR,
            height: 24,
            radialSegments: 10,
            x: wx,
            y: wheelR,
            z: wz,
            rotZ: Math.PI / 2,
            rotY: angle,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 2. 气压升降柱与座下底盘
      const stemH = Math.max(120, seatBottomY - 82);
      group.add(
        makeCylinderPart({
          radiusTop: 22,
          radiusBottom: 24,
          height: stemH,
          radialSegments: 10,
          x: 0,
          y: 82 + stemH / 2,
          z: 0,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: 160,
          h: 30,
          d: 180,
          x: 0,
          y: seatBottomY - 15,
          z: 0,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 3. 坐垫
      const seatW = w * 0.78;
      const seatD = d * 0.74;
      const seatZ = 18;
      group.add(
        makeBeveledBoxPart({
          w: seatW,
          h: seatT,
          d: seatD,
          x: 0,
          y: seatBottomY + seatT / 2,
          z: seatZ,
          radius: 46,
          bevel: 12,
          role: 'furnitureSoft',
          materials,
          edges,
        })
      );

      // 4. 靠背背骨支架 + 三段折面环抱靠背
      const backZ = Math.max(-d / 2 + 48, seatZ - seatD / 2 - 22);
      const backH = Math.max(240, h - seatTopY - 40);
      const backY = h - backH / 2;

      group.add(
        makeBoxPart({
          w: 44,
          h: 36,
          d: Math.abs(backZ - seatZ) + 40,
          x: 0,
          y: seatBottomY - 10,
          z: (backZ + seatZ) / 2 - 12,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: 42,
          h: h - seatBottomY - 90,
          d: 26,
          x: 0,
          y: seatBottomY + (h - seatBottomY - 90) / 2,
          z: backZ - 14,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      const centerBackW = seatW * 0.56;
      const wingBackW = seatW * 0.24;
      group.add(
        makeBeveledBoxPart({
          w: centerBackW,
          h: 36,
          d: backH,
          x: 0,
          y: backY,
          z: backZ + 12,
          radius: 26,
          bevel: 10,
          rotX: Math.PI / 2,
          role: 'furnitureSoft',
          materials,
          edges,
        })
      );
      for (const sign of [-1, 1]) {
        const wing = makeBeveledBoxPart({
          w: wingBackW,
          h: 32,
          d: backH - 18,
          x: sign * (centerBackW / 2 + wingBackW * 0.44),
          y: backY - 4,
          z: backZ + 26,
          radius: 20,
          bevel: 8,
          rotX: Math.PI / 2,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
        });
        wing.rotation.y = -sign * 0.28;
        group.add(wing);
      }

      // 5. 纤细 L 型扶手
      const armX = Math.min(w / 2 - 20, seatW / 2 + 26);
      const armTopY = Math.min(h - 140, seatTopY + 185);
      const armPostH = armTopY - seatBottomY;
      for (const sign of [-1, 1]) {
        group.add(
          makeBoxPart({
            w: 18,
            h: armPostH,
            d: 24,
            x: sign * armX,
            y: seatBottomY + armPostH / 2,
            z: seatZ - 12,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeBoxPart({
            w: 44,
            h: 18,
            d: 24,
            x: sign * (armX - 24),
            y: seatBottomY + 8,
            z: seatZ - 12,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeBeveledBoxPart({
            w: 36,
            h: 22,
            d: Math.min(260, seatD * 0.6),
            x: sign * armX,
            y: armTopY,
            z: seatZ + 12,
            radius: 10,
            bevel: 5,
            role: 'furnitureAccent',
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
    id: 'bookshelf',
    nameZh: '开放式书柜',
    nameEn: 'Open Bookshelf',
    category: 'study',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1200, depth: 350, height: 2000 },
    minSize: { width: 600, depth: 260, height: 1000 },
    maxSize: { width: 2400, depth: 500, height: 2800 },
    clearance: { front: 650 },
    tags: ['书柜', '书架', '置物架', '展示柜', 'bookshelf', 'bookcase', 'shelving'],
    description: '开放式建筑感书柜，含外框、5层水平搁板及错落白模书籍摆件体块',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const frameT = 24;
      const toeH = Math.min(60, h * 0.04);
      const backT = 12;
      const innerW = w - frameT * 2;
      const shelfD = d - backT;

      // 踢脚线 + 背板 + 外框架
      group.add(
        makeBoxPart({
          w: w - 8,
          h: toeH,
          d: Math.max(80, d - 20),
          x: 0,
          y: toeH / 2,
          z: Math.max(80, d - 20) / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: innerW,
          h: h - toeH - frameT,
          d: backT,
          x: 0,
          y: toeH + (h - toeH - frameT) / 2,
          z: backT / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      for (const sign of [-1, 1]) {
        group.add(
          makeBoxPart({
            w: frameT,
            h: h - toeH,
            d,
            x: sign * (w / 2 - frameT / 2),
            y: toeH + (h - toeH) / 2,
            z: d / 2,
            role: 'woodLight',
            materials,
            edges,
          })
        );
      }
      group.add(
        makeBoxPart({
          w: innerW,
          h: frameT,
          d,
          x: 0,
          y: h - frameT / 2,
          z: d / 2,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 5 块水平搁板（含底板与 4 层中间搁板，共 5 个开放展示层）
      const shelfCount = 5;
      const shelfT = 20;
      const usableH = h - toeH - frameT;
      const bayH = usableH / shelfCount;
      const shelfYs: number[] = [];

      for (let i = 0; i < shelfCount; i++) {
        const sy = toeH + shelfT / 2 + i * bayH;
        shelfYs.push(sy + shelfT / 2);
        group.add(
          makeBoxPart({
            w: innerW,
            h: shelfT,
            d: shelfD,
            x: 0,
            y: sy,
            z: backT + shelfD / 2,
            role: 'woodLight',
            materials,
            edges,
          })
        );
        // 开放展架各层板底部内嵌超薄铝槽灯带（贴合层板前中段，向下柔和打亮书本摆件）
        if (i >= 1) {
          addEmbeddedLedChannel(group, {
            length: Math.max(120, innerW - 28),
            x: 0,
            y: sy - shelfT / 2 - 4,
            z: backT + shelfD * 0.34,
            facing: 'down',
            channelWidthMm: 14,
            channelDepthMm: 8,
            zone: 'cabinet_under',
            materials,
          });
        }
      }
      // 开放书柜顶板底内嵌灯带
      addEmbeddedLedChannel(group, {
        length: Math.max(120, innerW - 28),
        x: 0,
        y: h - frameT - 4,
        z: backT + shelfD * 0.34,
        facing: 'down',
        channelWidthMm: 14,
        channelDepthMm: 8,
        zone: 'cabinet_under',
        materials,
      });

      // 交错建筑感竖向隔断（宽度 >= 900mm 时）
      if (w >= 900) {
        for (const bayIdx of [1, 3]) {
          const divX = bayIdx === 1 ? -innerW * 0.16 : innerW * 0.18;
          const divH = Math.max(80, bayH - shelfT);
          group.add(
            makeBoxPart({
              w: 18,
              h: divH,
              d: shelfD - 6,
              x: divX,
              y: shelfYs[bayIdx] + divH / 2,
              z: backT + (shelfD - 6) / 2,
              role: 'woodLight',
              materials,
              edges,
            })
          );
        }
      }

      // 极简白模书堆与几何摆件簇
      const bookSpecs: Array<{
        bay: number;
        xFrac: number;
        widths: number[];
        heights: number[];
        roleCycle: WhiteMaterialRole[];
      }> = [
        {
          bay: 0,
          xFrac: -0.32,
          widths: [26, 30, 22, 28, 24],
          heights: [245, 260, 225, 250, 215],
          roleCycle: ['furniture', 'furnitureSoft', 'furnitureAccent'],
        },
        {
          bay: 1,
          xFrac: 0.12,
          widths: [28, 24, 32, 22],
          heights: [255, 235, 265, 220],
          roleCycle: ['furnitureSoft', 'furniture', 'furnitureAccent'],
        },
        {
          bay: 2,
          xFrac: -0.26,
          widths: [24, 28, 26, 30, 20, 26],
          heights: [230, 255, 240, 260, 210, 235],
          roleCycle: ['furniture', 'furnitureAccent', 'furnitureSoft'],
        },
        {
          bay: 3,
          xFrac: -0.36,
          widths: [28, 24, 26],
          heights: [240, 220, 250],
          roleCycle: ['furnitureSoft', 'furniture', 'furnitureAccent'],
        },
        {
          bay: 4,
          xFrac: 0.16,
          widths: [26, 30, 22, 26],
          heights: [235, 255, 225, 245],
          roleCycle: ['furniture', 'furnitureSoft', 'furnitureAccent'],
        },
      ];

      const maxBookH = Math.max(100, bayH - shelfT - 28);
      const bookD = Math.min(200, Math.max(100, shelfD - 48));

      for (const cluster of bookSpecs) {
        const baseY = shelfYs[cluster.bay];
        let cursorX = Math.max(-innerW / 2 + 24, Math.min(innerW / 2 - 180, innerW * cluster.xFrac));
        for (let i = 0; i < cluster.widths.length; i++) {
          const bw = cluster.widths[i];
          if (cursorX + bw > innerW / 2 - 20) break;
          const bh = Math.min(maxBookH, cluster.heights[i]);
          const bd = bookD - (i % 2) * 18;
          group.add(
            makeBoxPart({
              w: bw,
              h: bh,
              d: bd,
              x: cursorX + bw / 2,
              y: baseY + bh / 2,
              z: backT + bd / 2 + 20,
              role: cluster.roleCycle[i % cluster.roleCycle.length],
              materials,
              edges,
              subtleEdges: true,
            })
          );
          cursorX += bw + 3;
        }
      }

      // 横放书叠 + 建筑圆柱摆件点缀
      if (innerW > 500) {
        const stackY = shelfYs[2];
        group.add(
          makeBoxPart({
            w: 170,
            h: 24,
            d: Math.min(180, shelfD - 45),
            x: innerW * 0.25,
            y: stackY + 12,
            z: d - Math.min(180, shelfD - 45) / 2 - 24,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeBoxPart({
            w: 150,
            h: 22,
            d: Math.min(165, shelfD - 55),
            x: innerW * 0.25 - 6,
            y: stackY + 35,
            z: d - Math.min(165, shelfD - 55) / 2 - 26,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeCylinderPart({
            radiusTop: 34,
            radiusBottom: 38,
            height: Math.min(150, maxBookH * 0.65),
            radialSegments: 12,
            x: -innerW * 0.28,
            y: shelfYs[1] + Math.min(150, maxBookH * 0.65) / 2,
            z: d / 2 + 20,
            role: 'furnitureSoft',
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
    id: 'washer_dryer',
    nameZh: '滚筒洗衣机/洗烘机',
    nameEn: 'Front-Load Washer / Dryer',
    category: 'balcony',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 600, depth: 600, height: 850 },
    minSize: { width: 520, depth: 480, height: 780 },
    maxSize: { width: 750, depth: 750, height: 1850 },
    clearance: { front: 700 },
    tags: ['洗衣机', '干衣机', '洗烘一体机', '阳台家电', 'washer', 'dryer', 'laundry'],
    description: '现代滚筒洗衣/洗烘机白模，含微脚垫方正机身、前凹圆形玻璃视窗、顶部洗涤剂抽屉与旋钮操控区',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const footH = 14;
      const bodyD = d - 16;
      const topCapH = 22;
      const bodyH = h - footH - topCapH;

      addFourLegs(group, w, bodyD, footH, 32, 34, materials, {
        zOrigin: 'back',
        role: 'furnitureAccent',
        round: true,
      });

      // 主箱体与顶盖板
      group.add(
        makeBoxPart({
          w,
          h: bodyH,
          d: bodyD,
          x: 0,
          y: footH + bodyH / 2,
          z: bodyD / 2,
          role: 'furniture',
          materials,
          edges,
        })
      );
      group.add(
        makeBoxPart({
          w,
          h: topCapH,
          d: bodyD + 4,
          x: 0,
          y: h - topCapH / 2,
          z: (bodyD + 4) / 2,
          role: 'furnitureSoft',
          materials,
          edges,
        })
      );

      // 顶部洗涤剂抽屉与控制条区
      const ctrlH = Math.min(115, h * 0.14);
      const ctrlY = h - topCapH - ctrlH / 2 - 4;
      group.add(
        makeBoxPart({
          w: w * 0.3,
          h: ctrlH - 16,
          d: 10,
          x: -w * 0.31,
          y: ctrlY,
          z: bodyD + 4,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: 24,
          radiusBottom: 26,
          height: 14,
          radialSegments: 14,
          x: 0,
          y: ctrlY,
          z: bodyD + 6,
          rotX: Math.PI / 2,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeBoxPart({
          w: w * 0.28,
          h: 36,
          d: 8,
          x: w * 0.29,
          y: ctrlY,
          z: bodyD + 3,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 前置内凹滚筒门框 + 玻璃环视窗
      const lowerAreaH = h - footH - topCapH - ctrlH;
      const drumY = footH + lowerAreaH * 0.5;
      const drumR = Math.min(w * 0.37, lowerAreaH * 0.41);

      group.add(
        makeCylinderPart({
          radiusTop: drumR,
          radiusBottom: drumR,
          height: 14,
          radialSegments: 20,
          x: 0,
          y: drumY,
          z: bodyD + 7,
          rotX: Math.PI / 2,
          role: 'metal',
          materials,
          edges,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: drumR * 0.78,
          radiusBottom: drumR * 0.78,
          height: 6,
          radialSegments: 18,
          x: 0,
          y: drumY,
          z: bodyD + 4,
          rotX: Math.PI / 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: drumR * 0.76,
          radiusBottom: drumR * 0.76,
          height: 8,
          radialSegments: 18,
          x: 0,
          y: drumY,
          z: bodyD + 11,
          rotX: Math.PI / 2,
          role: 'glass',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 滚筒门右侧扣手
      group.add(
        makeBoxPart({
          w: 18,
          h: 64,
          d: 10,
          x: drumR * 0.88,
          y: drumY,
          z: bodyD + 11,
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
    id: 'dressing_table',
    nameZh: '卧室梳妆台',
    nameEn: 'Dressing Vanity Table',
    category: 'bedroom',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 1050, depth: 450, height: 1260 },
    minSize: { width: 700, depth: 380, height: 1020 },
    maxSize: { width: 1600, depth: 600, height: 1550 },
    clearance: { front: 650 },
    tags: ['梳妆台', '化妆台', '化妆桌', '妆台', 'dressing table', 'vanity table', 'makeup desk'],
    description: '极简轻法式卧室梳妆台，含四条金属高脚细腿、双联收纳薄抽屉、温润桌面及背立式圆形金属框妆镜',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const w = size.width;
      const d = size.depth;
      const h = size.height;
      const group = new THREE.Group();

      const tableH = clamp(h * 0.6, 680, 770);
      const topT = 26;
      const drawerH = clamp(tableH * 0.175, 110, 145);
      const legH = Math.max(300, tableH - topT - drawerH);

      addFourLegs(group, w - 36, d - 28, legH, 22, 34, materials, {
        zOrigin: 'back',
        role: 'metal',
        round: true,
      });

      // 双格抽屉盒箱 + 双抽屉门板与拉手
      const boxD = d - 20;
      group.add(
        makeBoxPart({
          w: w - 16,
          h: drawerH,
          d: boxD,
          x: 0,
          y: legH + drawerH * 0.5,
          z: boxD * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      const drwW = (w - 30) * 0.5;
      for (const sx of [-1, 1] as const) {
        const dx = sx * (drwW * 0.5 + 4);
        group.add(
          makeBoxPart({
            w: drwW,
            h: drawerH - 12,
            d: 14,
            x: dx,
            y: legH + drawerH * 0.5,
            z: boxD + 6,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        group.add(
          makeBoxPart({
            w: clamp(drwW * 0.24, 52, 96),
            h: 8,
            d: 8,
            x: dx,
            y: legH + drawerH * 0.5,
            z: boxD + 16,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 微倒角梳妆桌面
      group.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          x: 0,
          y: tableH - topT * 0.5,
          z: d * 0.5,
          role: 'woodLight',
          materials,
          edges,
          radiusMm: 10,
        })
      );

      // 背立式圆镜金属底座支杆 + 圆形金属外框镜面
      const mirrorMaxSpace = Math.max(240, h - tableH);
      const mirrorR = clamp(Math.min(w * 0.26, mirrorMaxSpace * 0.44), 115, 250);
      const mirrorCenterY = Math.min(h - mirrorR - 12, tableH + mirrorMaxSpace * 0.52);
      const mirrorZ = 44;

      for (const sx of [-1, 1] as const) {
        const stemH = Math.max(40, mirrorCenterY - tableH);
        group.add(
          makeCylinderPart({
            radiusTop: 8,
            radiusBottom: 9,
            height: stemH,
            radialSegments: 10,
            x: sx * (mirrorR * 0.56),
            y: tableH + stemH * 0.5,
            z: mirrorZ - 8,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      group.add(
        makeCylinderPart({
          radiusTop: mirrorR,
          radiusBottom: mirrorR,
          height: 22,
          radialSegments: 28,
          x: 0,
          y: mirrorCenterY,
          z: mirrorZ,
          rotX: Math.PI * 0.5,
          role: 'metal',
          materials,
          edges,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: Math.max(60, mirrorR - 14),
          radiusBottom: Math.max(60, mirrorR - 14),
          height: 24,
          radialSegments: 28,
          x: 0,
          y: mirrorCenterY,
          z: mirrorZ + 2,
          rotX: Math.PI * 0.5,
          role: 'glass',
          materials,
          edges: false,
        })
      );

      return group;
    },
  },

  {
    id: 'air_purifier',
    nameZh: '智能空气净化器',
    nameEn: 'Smart Air Purifier',
    category: 'living',
    mountType: 'floor',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 290, depth: 290, height: 640 },
    minSize: { width: 220, depth: 220, height: 480 },
    maxSize: { width: 380, depth: 380, height: 820 },
    clearance: { front: 320 },
    tags: ['空气净化器', '净化器', '空净', '新风净化', 'air_purifier', 'purifier', 'hepa'],
    description:
      '极简圆柱塔式智能空气净化器（阳极深灰底座、360° 环形格栅进风、拉丝金属顶环、AQL 状态光环与圆形 OLED 屏）',
    build: ({ size, materials, showEdges }) => {
      const edges = showEdges !== false;
      const r = Math.min(size.width, size.depth) / 2;
      const h = size.height;
      const group = new THREE.Group();

      // 沉稳暗钛底座环
      const baseH = 26;
      const baseMesh = makeCylinderPart({
        radiusTop: r * 0.92,
        radiusBottom: r * 0.96,
        height: baseH,
        y: baseH / 2,
        role: 'deviceAccent',
        materials,
        edges,
        radialSegments: 28,
      });
      group.add(baseMesh);

      // 下半部 360° 穿孔进风筒身（深空灰对比质感，夜景醒目）
      const intakeH = h * 0.44;
      const intakeMesh = makeCylinderPart({
        radiusTop: r * 0.97,
        radiusBottom: r * 0.95,
        height: intakeH,
        y: baseH + intakeH / 2,
        role: 'applianceGunmetal',
        materials,
        edges,
        radialSegments: 32,
      });
      group.add(intakeMesh);

      // 中段极简腰线饰环
      const bandH = 14;
      const bandY = baseH + intakeH + bandH / 2;
      group.add(
        makeCylinderPart({
          radiusTop: r * 0.99,
          radiusBottom: r * 0.99,
          height: bandH,
          y: bandY,
          role: 'metal',
          materials,
          edges: false,
          radialSegments: 32,
        })
      );

      // 上半部洁净阳极银主机机身
      const upperH = h - baseH - intakeH - bandH - 22;
      const upperY = baseH + intakeH + bandH + upperH / 2;
      group.add(
        makeCylinderPart({
          radiusTop: r * 0.94,
          radiusBottom: r * 0.98,
          height: upperH,
          y: upperY,
          role: 'applianceMist',
          materials,
          edges,
          radialSegments: 32,
        })
      );

      // 顶部倒角出风口暗色格栅与外圈金属饰环
      const topY = h - 12;
      group.add(
        makeCylinderPart({
          radiusTop: r * 0.86,
          radiusBottom: r * 0.94,
          height: 22,
          y: topY,
          role: 'deviceAccent',
          materials,
          edges: false,
          radialSegments: 32,
        })
      );
      group.add(
        makeCylinderPart({
          radiusTop: r * 0.72,
          radiusBottom: r * 0.72,
          height: 6,
          y: h - 2,
          role: 'applianceGunmetal',
          materials,
          edges: false,
          radialSegments: 24,
        })
      );

      // 前置圆形 OLED PM2.5 显示屏（面向 +Z）
      group.add(
        makeBoxPart({
          w: r * 0.64,
          h: r * 0.64,
          d: 10,
          x: 0,
          y: upperY + upperH * 0.14,
          z: r * 0.94,
          role: 'deviceAccent',
          materials,
          edges: false,
          radiusMm: 16,
        })
      );

      return group;
    },
  },
];

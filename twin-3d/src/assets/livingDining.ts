import * as THREE from 'three';
import {
  addEdgeLines,
  addEmbeddedLedChannel,
  addFourLegs,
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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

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
      opts?.thresholdDeg ?? 24
    );
  }
  return mesh;
}

/** 构建平滑旋转成形（Lathe）Q 版柔润部件（轮廓点单位为 mm，从底部到顶部升序） */
function makeLathePart(opts: {
  pointsMm: Array<[number, number]>;
  radialSegments?: number;
  scaleX?: number;
  scaleZ?: number;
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
  const vec2Points = opts.pointsMm.map(([r, y]) => new THREE.Vector2(mm(r), mm(y)));
  const geo = new THREE.LatheGeometry(
    vec2Points,
    Math.max(10, Math.min(16, opts.radialSegments ?? 14))
  );
  const sx = opts.scaleX ?? 1;
  const sz = opts.scaleZ ?? 1;
  if (sx !== 1 || sz !== 1) {
    geo.scale(sx, 1, sz);
    geo.computeVertexNormals();
  }
  return buildGeometryMesh(geo, opts.role, opts.materials, {
    x: opts.x,
    y: opts.y,
    z: opts.z,
    rotX: opts.rotX,
    rotY: opts.rotY,
    rotZ: opts.rotZ,
    edges: opts.edges,
    subtleEdges: opts.subtleEdges ?? true,
    thresholdDeg: opts.thresholdDeg ?? 42,
  });
}

/** 创建扁圆/云朵球体构件（先缩放几何体再计算法线与折边，保证轮廓顺滑干净） */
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
    thresholdDeg: opts.thresholdDeg ?? 42,
  });
}

/** 创建 Q 版矮胖包子木脚（底部精确落在 Y = 0，高度严格为 height） */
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
  return makeLathePart({
    pointsMm: [
      [0, 0],
      [opts.radiusBottom * 0.86, 0],
      [opts.radiusBottom, h * 0.08],
      [opts.radiusMax * 0.96, h * 0.28],
      [opts.radiusMax, h * 0.52],
      [opts.radiusMax * 0.92, h * 0.78],
      [opts.radiusTop, h],
      [0, h],
    ],
    radialSegments: 12,
    x: opts.x,
    y: 0,
    z: opts.z,
    role: opts.role ?? 'woodLight',
    materials: opts.materials,
    edges: opts.edges,
    subtleEdges: true,
    thresholdDeg: 42,
  });
}

/** 创建 Q 版奶油蘑菇圆茶几/边几（厚润卵石圆桌面 + 胖墩墩花瓶/鼓形底座） */
function addMushroomTableParts(
  group: THREE.Group,
  opts: {
    radius: number;
    height: number;
    x?: number;
    z?: number;
    scaleX?: number;
    scaleZ?: number;
    style: 'drum' | 'hourglass';
    topRole: WhiteMaterialRole;
    baseRole: WhiteMaterialRole;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const r = opts.radius;
  const totalH = opts.height;
  const topT = clamp(totalH * 0.145, 28, 52);
  const colTopY = Math.max(40, totalH - topT + 6);
  const sx = opts.scaleX ?? 1;
  const sz = opts.scaleZ ?? 1;

  const basePoints: Array<[number, number]> =
    opts.style === 'drum'
      ? [
          [0, 0],
          [r * 0.44, 0],
          [r * 0.49, colTopY * 0.12],
          [r * 0.46, colTopY * 0.28],
          [r * 0.35, colTopY * 0.55],
          [r * 0.38, colTopY * 0.78],
          [r * 0.48, colTopY],
          [0, colTopY],
        ]
      : [
          [0, 0],
          [r * 0.50, 0],
          [r * 0.56, colTopY * 0.08],
          [r * 0.52, colTopY * 0.18],
          [r * 0.31, colTopY * 0.38],
          [r * 0.28, colTopY * 0.52],
          [r * 0.37, colTopY * 0.66],
          [r * 0.31, colTopY * 0.78],
          [r * 0.54, colTopY],
          [0, colTopY],
        ];

  group.add(
    makeLathePart({
      pointsMm: basePoints,
      radialSegments: 24,
      scaleX: sx,
      scaleZ: sz,
      x: opts.x,
      y: 0,
      z: opts.z,
      role: opts.baseRole,
      materials: opts.materials,
      edges: opts.edges,
      subtleEdges: true,
      thresholdDeg: 42,
    })
  );

  // 厚润卵石圆桌面（大圆角光滑边沿，28 段旋转成形）
  group.add(
    makeLathePart({
      pointsMm: [
        [0, 0],
        [r * 0.84, 0],
        [r * 0.935, topT * 0.14],
        [r * 0.988, topT * 0.34],
        [r, topT * 0.52],
        [r * 0.986, topT * 0.72],
        [r * 0.93, topT * 0.89],
        [r * 0.83, topT],
        [0, topT],
      ],
      radialSegments: 28,
      scaleX: sx,
      scaleZ: sz,
      x: opts.x,
      y: totalH - topT,
      z: opts.z,
      role: opts.topRole,
      materials: opts.materials,
      edges: opts.edges,
      subtleEdges: true,
      thresholdDeg: 42,
    })
  );
}

/**
 * 构建圆润倒角弧形软包模块（极坐标四角圆角化 + 3D 倒角 ExtrudeGeometry），
 * 曲率中心位于 (0, centerZMm)，所有顶点严格限位在 [rInner, rOuter] × [angleStart, angleEnd] × [yBottom, yBottom + height]。
 */
function makeBeveledArcSegmentMesh(opts: {
  rInner: number;
  rOuter: number;
  angleStart: number;
  angleEnd: number;
  centerZ: number;
  yBottom: number;
  height: number;
  bevelSize?: number;
  bevelThickness?: number;
  cornerR?: number;
  subSteps?: number;
  role: WhiteMaterialRole;
  materials: WhiteModelMaterials;
  edges: boolean;
  subtleEdges?: boolean;
  thresholdDeg?: number;
}): THREE.Mesh {
  const aMin = Math.min(opts.angleStart, opts.angleEnd);
  const aMax = Math.max(opts.angleStart, opts.angleEnd);
  const radSpan = Math.max(10, opts.rOuter - opts.rInner);
  const arcSpanInner = Math.max(10, (aMax - aMin) * opts.rInner);

  const bSize = Math.min(opts.bevelSize ?? 28, radSpan * 0.34, arcSpanInner * 0.32);
  const bThick = Math.min(opts.bevelThickness ?? 28, opts.height * 0.4);
  const fillet = Math.min(
    opts.cornerR ?? 30,
    Math.max(0, (radSpan - 2 * bSize) * 0.4),
    Math.max(0, (arcSpanInner - 2 * bSize) * 0.4)
  );

  const useBevel =
    bSize >= 2 &&
    bThick >= 2 &&
    fillet >= 2 &&
    radSpan - 2 * bSize > 8 &&
    arcSpanInner - 2 * bSize > 8;

  const effBevelSize = useBevel ? bSize : 0;
  const effBevelThick = useBevel ? bThick : 0;
  const effFillet = useBevel ? fillet : 0;

  const rIn = opts.rInner + effBevelSize;
  const rOut = opts.rOuter - effBevelSize;
  const arcSteps = Math.max(5, opts.subSteps ?? 7);
  const cornerSteps = useBevel ? 4 : 0;

  const shape = new THREE.Shape();
  let started = false;
  const pushPolar = (r: number, a: number) => {
    const x = mm(r * Math.sin(a));
    const yShape = mm(r * Math.cos(a) - opts.centerZ);
    if (!started) {
      shape.moveTo(x, yShape);
      started = true;
    } else {
      shape.lineTo(x, yShape);
    }
  };
  const safeAsin = (num: number, den: number) => Math.asin(clamp(num / Math.max(1, den), 0, 0.45));

  if (useBevel) {
    // 1. 左下圆角（从左直边到内弧）
    for (let i = 0; i <= cornerSteps; i++) {
      const u = (Math.PI * 0.5 * i) / cornerSteps;
      const r = rIn + effFillet * (1 - Math.sin(u));
      const a = aMin + safeAsin(effBevelSize + effFillet * (1 - Math.cos(u)), r);
      pushPolar(r, a);
    }
    // 2. 内弧中段
    const aInStart = aMin + safeAsin(effBevelSize + effFillet, rIn);
    const aInEnd = aMax - safeAsin(effBevelSize + effFillet, rIn);
    for (let i = 1; i < arcSteps; i++) {
      pushPolar(rIn, aInStart + ((aInEnd - aInStart) * i) / arcSteps);
    }
    // 3. 右下圆角（从内弧到右直边）
    for (let i = 0; i <= cornerSteps; i++) {
      const u = (Math.PI * 0.5 * i) / cornerSteps;
      const r = rIn + effFillet * (1 - Math.cos(u));
      const a = aMax - safeAsin(effBevelSize + effFillet * (1 - Math.sin(u)), r);
      pushPolar(r, a);
    }
    // 4. 右侧辐射直边
    for (let i = 1; i <= 2; i++) {
      const r = rIn + effFillet + ((rOut - rIn - 2 * effFillet) * i) / 3;
      pushPolar(r, aMax - safeAsin(effBevelSize, r));
    }
    // 5. 右上圆角（从右直边到外弧）
    for (let i = 0; i <= cornerSteps; i++) {
      const u = (Math.PI * 0.5 * i) / cornerSteps;
      const r = rOut - effFillet * (1 - Math.sin(u));
      const a = aMax - safeAsin(effBevelSize + effFillet * (1 - Math.cos(u)), r);
      pushPolar(r, a);
    }
    // 6. 外弧中段
    const aOutEnd = aMax - safeAsin(effBevelSize + effFillet, rOut);
    const aOutStart = aMin + safeAsin(effBevelSize + effFillet, rOut);
    for (let i = 1; i < arcSteps; i++) {
      pushPolar(rOut, aOutEnd - ((aOutEnd - aOutStart) * i) / arcSteps);
    }
    // 7. 左上圆角（从外弧到左直边）
    for (let i = 0; i <= cornerSteps; i++) {
      const u = (Math.PI * 0.5 * i) / cornerSteps;
      const r = rOut - effFillet * (1 - Math.cos(u));
      const a = aMin + safeAsin(effBevelSize + effFillet * (1 - Math.sin(u)), r);
      pushPolar(r, a);
    }
    // 8. 左侧辐射直边
    for (let i = 1; i <= 2; i++) {
      const r = rOut - effFillet - ((rOut - rIn - 2 * effFillet) * i) / 3;
      pushPolar(r, aMin + safeAsin(effBevelSize, r));
    }
  } else {
    for (let i = 0; i <= arcSteps; i++) {
      pushPolar(rIn, aMin + ((aMax - aMin) * i) / arcSteps);
    }
    for (let i = arcSteps; i >= 0; i--) {
      pushPolar(rOut, aMin + ((aMax - aMin) * i) / arcSteps);
    }
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: mm(Math.max(4, opts.height - 2 * effBevelThick)),
    bevelEnabled: useBevel,
    bevelThickness: mm(effBevelThick),
    bevelSize: mm(effBevelSize),
    bevelSegments: 1,
    curveSegments: 2,
    steps: 1,
  });
  geo.rotateX(-Math.PI / 2);

  return buildGeometryMesh(geo, opts.role, opts.materials, {
    y: opts.yBottom + effBevelThick,
    edges: opts.edges,
    subtleEdges: opts.subtleEdges ?? true,
    thresholdDeg: opts.thresholdDeg ?? 42,
  });
}

/** 创建带精确贴地与外倾几何约束的 Q 版圆润实木锥腿（底部精确落在 Y = 0） */
export function addSplayedLeg(
  group: THREE.Group,
  opts: {
    x: number;
    z: number;
    topY: number;
    radiusTop: number;
    radiusBottom: number;
    tiltRad: number;
    role: WhiteMaterialRole;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const cosA = Math.cos(opts.tiltRad);
  const sinA = Math.sin(opts.tiltRad);
  const rAvg = (opts.radiusTop + opts.radiusBottom) * 0.5;
  const legLen = Math.max(20, (opts.topY - 2 * rAvg * sinA) / cosA);
  const centerY = (legLen * 0.5) * cosA + opts.radiusBottom * sinA;

  const holder = new THREE.Group();
  holder.position.set(mm(opts.x), 0, mm(opts.z));
  holder.rotation.y = Math.atan2(opts.x, opts.z);

  const leg = makeLathePart({
    pointsMm: [
      [0, -legLen * 0.5],
      [opts.radiusBottom * 0.72, -legLen * 0.5],
      [opts.radiusBottom, -legLen * 0.5 + opts.radiusBottom * 0.35],
      [opts.radiusTop, legLen * 0.5],
      [0, legLen * 0.5],
    ],
    radialSegments: 16,
    y: centerY,
    rotX: -opts.tiltRad,
    role: opts.role,
    materials: opts.materials,
    edges: opts.edges,
    subtleEdges: true,
    thresholdDeg: 42,
  });
  holder.add(leg);
  group.add(holder);
}

/** 沿二次贝塞尔曲线构建自然渐变弧形枝干（低面数平滑收尖） */
export function addOrganicCurvedTrunk(
  group: THREE.Group,
  opts: {
    p0: [number, number, number];
    p1: [number, number, number];
    p2: [number, number, number];
    rBot: number;
    rTop: number;
    steps?: number;
    radialSegs?: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(mm(opts.p0[0]), mm(opts.p0[1]), mm(opts.p0[2])),
    new THREE.Vector3(mm(opts.p1[0]), mm(opts.p1[1]), mm(opts.p1[2])),
    new THREE.Vector3(mm(opts.p2[0]), mm(opts.p2[1]), mm(opts.p2[2]))
  );
  const steps = opts.steps ?? 7;
  const radialSegs = opts.radialSegs ?? 10;
  const positions: number[] = [];
  const indices: number[] = [];

  const prevTangent = curve.getTangent(0).normalize();
  const refUp = Math.abs(prevTangent.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  let normal = new THREE.Vector3().crossVectors(prevTangent, refUp).normalize();
  let binormal = new THREE.Vector3().crossVectors(prevTangent, normal).normalize();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    if (i > 0) {
      const rot = new THREE.Quaternion().setFromUnitVectors(prevTangent, tangent);
      normal = normal.clone().applyQuaternion(rot).normalize();
      binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();
      prevTangent.copy(tangent);
    }
    const r = mm(opts.rBot + (opts.rTop - opts.rBot) * t);
    for (let j = 0; j < radialSegs; j++) {
      const phi = (j / radialSegs) * Math.PI * 2;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);
      positions.push(
        pt.x + r * (cosP * normal.x + sinP * binormal.x),
        pt.y + r * (cosP * normal.y + sinP * binormal.y),
        pt.z + r * (cosP * normal.z + sinP * binormal.z)
      );
    }
  }

  for (let i = 0; i < steps; i++) {
    const rowA = i * radialSegs;
    const rowB = (i + 1) * radialSegs;
    for (let j = 0; j < radialSegs; j++) {
      const jNext = (j + 1) % radialSegs;
      const a = rowA + j;
      const b = rowA + jNext;
      const c = rowB + j;
      const d = rowB + jNext;
      indices.push(a, b, d, a, d, c);
    }
  }

  // 底/顶封盖中心点
  const botIdx = (steps + 1) * radialSegs;
  const pStart = curve.getPoint(0);
  positions.push(pStart.x, pStart.y, pStart.z);
  const topIdx = botIdx + 1;
  const pEnd = curve.getPoint(1);
  positions.push(pEnd.x, pEnd.y, pEnd.z);
  const topRow = steps * radialSegs;
  for (let j = 0; j < radialSegs; j++) {
    const jNext = (j + 1) % radialSegs;
    indices.push(botIdx, jNext, j);
    indices.push(topIdx, topRow + j, topRow + jNext);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  group.add(
    buildGeometryMesh(geo, 'woodLight', opts.materials, {
      edges: opts.edges,
      subtleEdges: true,
      thresholdDeg: 42,
    })
  );
}

/** 创建限定在三维包围盒内的 Q 版云朵/棉花糖蓬松叶冠团，确保任何顶点都不越界 */
export function addBoundedCloudCluster(
  group: THREE.Group,
  opts: {
    cx: number;
    cy: number;
    cz: number;
    rx: number;
    ry: number;
    rz: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  const halfSpanX = (opts.maxX - opts.minX) * 0.5;
  const halfSpanY = (opts.maxY - opts.minY) * 0.5;
  const halfSpanZ = (opts.maxZ - opts.minZ) * 0.5;

  const placePuff = (dx: number, dy: number, dz: number, sx: number, sy: number, sz: number) => {
    const rx = clamp(opts.rx * sx, 12, halfSpanX);
    const ry = clamp(opts.ry * sy, 12, halfSpanY);
    const rz = clamp(opts.rz * sz, 12, halfSpanZ);
    const x = clamp(opts.cx + opts.rx * dx, opts.minX + rx, opts.maxX - rx);
    const y = clamp(opts.cy + opts.ry * dy, opts.minY + ry, opts.maxY - ry);
    const z = clamp(opts.cz + opts.rz * dz, opts.minZ + rz, opts.maxZ - rz);
    group.add(
      makeSquashedSpherePart({
        rx,
        ry,
        rz,
        widthSegments: 14,
        heightSegments: 10,
        x,
        y,
        z,
        role: 'plant',
        materials: opts.materials,
        edges: opts.edges,
        subtleEdges: true,
        thresholdDeg: 45,
      })
    );
  };

  // 主云朵中心 + 三颗环绕蓬松棉花糖小云团
  placePuff(0, 0, 0, 1.0, 0.86, 1.0);
  placePuff(-0.42, -0.1, 0.24, 0.72, 0.68, 0.72);
  placePuff(0.44, -0.08, -0.18, 0.70, 0.66, 0.70);
  placePuff(0.06, 0.34, 0.1, 0.68, 0.64, 0.68);
}

/** 在指定位置绘制一对细长建筑柜门把手 */
function addSlimPull(
  group: THREE.Group,
  opts: {
    x: number;
    y: number;
    zFront: number;
    w: number;
    h: number;
    d: number;
    materials: WhiteModelMaterials;
    edges: boolean;
  }
): void {
  group.add(
    makeBoxPart({
      w: opts.w,
      h: opts.h,
      d: opts.d,
      x: opts.x,
      y: opts.y,
      z: opts.zFront - opts.d * 0.5,
      role: 'metal',
      materials: opts.materials,
      edges: opts.edges,
      subtleEdges: true,
    })
  );
}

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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const legH = clamp(h * 0.085, 52, 74);
      const baseH = clamp(h * 0.20, 120, 165);
      const seatH = clamp(h * 0.225, 135, 185);
      const armW = clamp(w * 0.082, 115, 185);
      const backThick = clamp(d * 0.21, 130, 195);
      const backH = Math.max(150, h - legH - baseH + 14);
      const armH = clamp(backH * 0.66, 175, Math.max(175, backH - 45));

      // 4 只可爱矮胖实木包子脚
      const footRMax = clamp(Math.min(w, d) * 0.044, 28, 42);
      const footInsetX = clamp(w * 0.06, 75, 135);
      const footInsetZ = clamp(d * 0.09, 65, 105);
      const footX = Math.max(40, w * 0.5 - footInsetX);
      const footCoords: Array<[number, number]> = [
        [-footX, footInsetZ],
        [footX, footInsetZ],
        [-footX, d - footInsetZ],
        [footX, d - footInsetZ],
      ];
      for (const [fx, fz] of footCoords) {
        g.add(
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

      // 胖嘟嘟大圆角软包底座
      const baseY = legH - 6 + baseH * 0.5;
      const baseD = Math.max(160, d - 14);
      g.add(
        makeBoxPart({
          w,
          h: baseH,
          d: baseD,
          y: baseY,
          z: baseD * 0.5,
          radiusMm: 52,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 厚实云朵靠背主框
      const backY = legH + baseH - 14 + backH * 0.5;
      g.add(
        makeBoxPart({
          w,
          h: backH,
          d: backThick,
          y: backY,
          z: backThick * 0.5,
          radiusMm: 60,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 左右粗胖面包卷扶手
      const armDepth = Math.max(120, d - backThick * 0.45 - 8);
      const armZ = backThick * 0.45 + armDepth * 0.5;
      for (const side of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: armW,
            h: armH,
            d: armDepth,
            x: side * (w * 0.5 - armW * 0.5),
            y: legH + baseH - 18 + armH * 0.5,
            z: armZ,
            radiusMm: 68,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
            edgeThresholdDeg: 42,
          })
        );
      }

      // 三团饱满蓬松大云朵坐垫（略微前探形成柔软悬挑）
      const innerW = Math.max(160, w - 2 * armW - 12);
      const cGap = clamp(innerW * 0.005, 5, 10);
      const cushionW = (innerW - 2 * cGap) / 3;
      const cushionD = Math.max(120, d - backThick + 12);
      const cushionZ = d - cushionD * 0.5;
      const seatY = legH + baseH - 12 + seatH * 0.5;
      const seatTop = legH + baseH - 12 + seatH;

      // 三团软萌微仰蓬松靠包
      const backCushD = clamp(d * 0.19, 105, 165);
      const backCushH = Math.max(120, h - seatTop - 10);
      const backCushZ = backThick - 14 + backCushD * 0.5;
      const backCushY = seatTop - 12 + backCushH * 0.5;

      for (let i = -1; i <= 1; i++) {
        const cx = i * (cushionW + cGap);
        g.add(
          makeBoxPart({
            w: cushionW,
            h: seatH,
            d: cushionD,
            x: cx,
            y: seatY,
            z: cushionZ,
            radiusMm: 74,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
            edgeThresholdDeg: 42,
          })
        );
        const backCush = makeBoxPart({
          w: cushionW,
          h: backCushH,
          d: backCushD,
          x: cx,
          y: backCushY,
          z: backCushZ,
          radiusMm: 68,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        });
        backCush.rotation.x = -0.07;
        g.add(backCush);
      }

      // 左右角位软萌圆润抱枕
      const pillowW = clamp(cushionW * 0.56, 175, 310);
      const pillowH = clamp(backCushH * 0.68, 155, 250);
      const pillowD = clamp(d * 0.125, 78, 118);
      if (innerW > pillowW * 2.2 && seatTop + pillowH < h) {
        const pillowX = innerW * 0.5 - pillowW * 0.52;
        const pillowY = seatTop + pillowH * 0.42;
        const pillowZ = backThick + backCushD * 0.72 + pillowD * 0.45;
        for (const side of [-1, 1] as const) {
          const pillow = makeSquashedSpherePart({
            rx: pillowW * 0.5,
            ry: pillowH * 0.5,
            rz: pillowD * 0.5,
            widthSegments: 16,
            heightSegments: 12,
            x: side * pillowX,
            y: pillowY,
            z: pillowZ,
            rotX: -0.18,
            rotY: -side * 0.34,
            rotZ: side * 0.08,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 44,
          });
          g.add(pillow);
        }
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const segD = clamp(d * 0.68, Math.min(d * 0.85, 360), Math.min(d * 0.85, 930));

      // 求解满足 x ∈ [-w/2, w/2] 且 z ∈ [0, d] 的最大优雅包角
      let lo = 0.04;
      let hi = 0.84;
      for (let iter = 0; iter < 24; iter++) {
        const mid = (lo + hi) * 0.5;
        const rOut = (w * 0.5) / Math.sin(mid);
        const zMax = rOut * (1 - Math.cos(mid)) + segD * Math.cos(mid);
        if (zMax <= d - 2 && rOut - segD >= 220) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const halfSweep = lo;
      const rOuter = (w * 0.5) / Math.sin(halfSweep);
      const rInner = rOuter - segD;
      const centerZ = rOuter;

      const footH = clamp(h * 0.068, 42, 56);
      const baseH = clamp(h * 0.21, 115, 165);
      const seatH = clamp(h * 0.24, 130, 185);
      const seatTop = footH + baseH + seatH - 16;
      const backThick = clamp(segD * 0.23, 130, 210);
      const backCushD = clamp(segD * 0.145, 85, 135);

      const segments = 4;
      const segAngle = (halfSweep * 2) / segments;
      const rMid = (rInner + rOuter) * 0.5;
      const gapAngle = clamp(8 / rMid, 0.002, segAngle * 0.07);
      const footRMax = clamp(segD * 0.048, 28, 42);

      for (let i = 0; i < segments; i++) {
        const a0 = -halfSweep + i * segAngle + (i === 0 ? 0 : gapAngle);
        const a1 = -halfSweep + (i + 1) * segAngle - (i === segments - 1 ? 0 : gapAngle);
        const aMid = (a0 + a1) * 0.5;

        // 每个模块下方配置前后矮胖包子木脚
        for (const rFoot of [rInner + 95, rOuter - 95]) {
          g.add(
            makeBunFootPart({
              height: footH,
              radiusTop: footRMax * 0.85,
              radiusMax: footRMax,
              radiusBottom: footRMax * 0.72,
              x: rFoot * Math.sin(aMid),
              z: centerZ - rFoot * Math.cos(aMid),
              role: 'woodLight',
              materials,
              edges,
            })
          );
        }

        // 胖乎乎大圆角弧形模块底座
        g.add(
          makeBeveledArcSegmentMesh({
            rInner: rInner + 14,
            rOuter,
            angleStart: a0,
            angleEnd: a1,
            centerZ,
            yBottom: footH - 4,
            height: baseH,
            bevelSize: 28,
            bevelThickness: 28,
            cornerR: 36,
            subSteps: 6,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 42,
          })
        );

        // 厚实蓬松云朵弧形座垫（微前探形成棉花糖悬挑感）
        g.add(
          makeBeveledArcSegmentMesh({
            rInner,
            rOuter: rOuter - backThick + 12,
            angleStart: a0 + gapAngle * 0.25,
            angleEnd: a1 - gapAngle * 0.25,
            centerZ,
            yBottom: footH + baseH - 14,
            height: seatH,
            bevelSize: 38,
            bevelThickness: 38,
            cornerR: 44,
            subSteps: 6,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 42,
          })
        );

        // 每段模块搭配两瓣饱满云朵靠背枕瓣（共 8 瓣弧形气泡靠背）
        const lobeMid = (a0 + a1) * 0.5;
        const lobePairs: Array<[number, number]> = [
          [a0, lobeMid - gapAngle * 0.35],
          [lobeMid + gapAngle * 0.35, a1],
        ];
        const backTotalH = Math.max(150, h - (footH + baseH - 14));
        for (const [la0, la1] of lobePairs) {
          g.add(
            makeBeveledArcSegmentMesh({
              rInner: rOuter - backThick,
              rOuter,
              angleStart: la0,
              angleEnd: la1,
              centerZ,
              yBottom: footH + baseH - 14,
              height: backTotalH,
              bevelSize: 36,
              bevelThickness: 38,
              cornerR: 38,
              subSteps: 5,
              role: 'furniture',
              materials,
              edges,
              subtleEdges: true,
              thresholdDeg: 42,
            })
          );
        }

        // 前侧蓬松弧形靠包
        const cushH = Math.max(100, h - seatTop - 10);
        g.add(
          makeBeveledArcSegmentMesh({
            rInner: rOuter - backThick - backCushD,
            rOuter: rOuter - backThick + 8,
            angleStart: a0 + gapAngle * 0.35,
            angleEnd: a1 - gapAngle * 0.35,
            centerZ,
            yBottom: seatTop - 10,
            height: cushH,
            bevelSize: 34,
            bevelThickness: 36,
            cornerR: 40,
            subSteps: 6,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 42,
          })
        );
      }

      // 两侧端头圆润面包卷矮扶手
      const endArmSpan = clamp(segAngle * 0.38, 0.06, 0.16);
      const endArmH = clamp((h - footH - baseH) * 0.56, 145, 225);
      for (const side of [-1, 1] as const) {
        const startA = side === -1 ? -halfSweep : halfSweep - endArmSpan;
        const endA = side === -1 ? -halfSweep + endArmSpan : halfSweep;
        g.add(
          makeBeveledArcSegmentMesh({
            rInner: rInner + 20,
            rOuter: rOuter - backThick * 0.55,
            angleStart: startA,
            angleEnd: endA,
            centerZ,
            yBottom: footH + baseH - 14,
            height: endArmH,
            bevelSize: 34,
            bevelThickness: 38,
            cornerR: 42,
            subSteps: 4,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 42,
          })
        );
      }

      // 弧内 3 颗圆鼓鼓软萌抱枕（左、偏中、右错落摆放）
      const pillowW = clamp(segD * 0.30, 170, 275);
      const pillowH = clamp((h - seatTop) * 0.68, 145, 235);
      const pillowD = clamp(segD * 0.115, 72, 110);
      if (seatTop + pillowH + 10 <= h) {
        const rPillow = rOuter - backThick - backCushD - pillowD * 0.55;
        const pillowAngles = [
          -halfSweep + segAngle * 0.56,
          segAngle * 0.36,
          halfSweep - segAngle * 0.56,
        ];
        for (let idx = 0; idx < pillowAngles.length; idx++) {
          const theta = pillowAngles[idx];
          const px = rPillow * Math.sin(theta);
          const pz = centerZ - rPillow * Math.cos(theta);
          const scale = idx === 1 ? 0.92 : 1.0;
          const pillow = makeSquashedSpherePart({
            rx: pillowW * 0.5 * scale,
            ry: pillowH * 0.5 * scale,
            rz: pillowD * 0.5 * scale,
            widthSegments: 16,
            heightSegments: 12,
            x: px,
            y: seatTop + pillowH * 0.42 * scale,
            z: pz,
            rotX: -0.2,
            rotY: -theta,
            rotZ: idx === 0 ? -0.07 : idx === 2 ? 0.07 : 0.04,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 44,
          });
          g.add(pillow);
        }
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const chaiseSide = ctx.params?.chaiseSide === 'left' ? 'left' : 'right';
      const sign = chaiseSide === 'right' ? 1 : -1;
      const g = new THREE.Group();

      const legH = clamp(h * 0.155, 65, 130);
      const baseH = clamp(h * 0.18, 85, 150);
      const seatH = clamp(h * 0.205, 95, 165);
      const mainD = clamp(d * 0.56, 680, Math.min(d * 0.72, 950));
      const chaiseW = clamp(w * 0.35, 720, Math.min(w * 0.45, 1020));
      const mainW = w - chaiseW;
      const armW = clamp(w * 0.048, 70, 130);
      const backThick = clamp(mainD * 0.18, 95, 165);
      const backH = Math.max(120, h - legH - baseH);
      const armH = clamp(backH * 0.64, 150, Math.max(150, backH - 40));

      const mainCenterX = -sign * (chaiseW * 0.5);
      const chaiseCenterX = sign * (mainW * 0.5);

      // 金属脚支撑点（覆盖主位及贵妃榻前端）
      const legR = clamp(Math.min(w, d) * 0.015, 12, 18);
      const legInset = 58;
      const legCoords: Array<[number, number]> = [
        [-w * 0.5 + legInset, legInset],
        [w * 0.5 - legInset, legInset],
        [0, legInset],
        [mainCenterX - sign * (mainW * 0.5 - legInset), mainD - legInset],
        [mainCenterX + sign * (mainW * 0.5 - legInset), mainD - legInset],
        [chaiseCenterX - chaiseW * 0.5 + legInset, d - legInset],
        [chaiseCenterX + chaiseW * 0.5 - legInset, d - legInset],
      ];
      for (const [lx, lz] of legCoords) {
        g.add(
          makeCylinderPart({
            radiusTop: legR,
            radiusBottom: legR * 0.78,
            height: legH,
            radialSegments: 8,
            x: lx,
            y: legH * 0.5,
            z: lz,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 主座框体与贵妃榻框体
      g.add(
        makeBoxPart({
          w: mainW - 2,
          h: baseH,
          d: mainD,
          x: mainCenterX,
          y: legH + baseH * 0.5,
          z: mainD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w: chaiseW,
          h: baseH,
          d,
          x: chaiseCenterX,
          y: legH + baseH * 0.5,
          z: d * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 整排靠背框体
      g.add(
        makeBoxPart({
          w,
          h: backH,
          d: backThick,
          y: legH + baseH + backH * 0.5,
          z: backThick * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 外侧双扶手（主位外侧 + 贵妃侧外沿）
      const mainArmD = Math.max(60, mainD - backThick - 2);
      const chaiseArmD = clamp(d * 0.62, mainArmD, Math.max(mainArmD, d - backThick - 120));
      g.add(
        makeBoxPart({
          w: armW,
          h: armH,
          d: mainArmD,
          x: -sign * (w * 0.5 - armW * 0.5),
          y: legH + baseH + armH * 0.5,
          z: backThick + 2 + mainArmD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w: armW,
          h: armH,
          d: chaiseArmD,
          x: sign * (w * 0.5 - armW * 0.5),
          y: legH + baseH + armH * 0.5,
          z: backThick + 2 + chaiseArmD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 软包座垫：主位 2 块 + 贵妃位 1 块超长坐垫
      const seatY = legH + baseH + 3 + seatH * 0.5;
      const seatTop = legH + baseH + 3 + seatH;
      const cGap = 8;
      const mainInnerW = Math.max(120, mainW - armW - 10);
      const mainCushW = (mainInnerW - cGap) * 0.5;
      const mainCushD = Math.max(80, mainD - backThick - 10);
      const mainInnerStart =
        chaiseSide === 'right' ? -w * 0.5 + armW + 6 : -w * 0.5 + chaiseW + 4;

      const backCushD = clamp(mainD * 0.13, 65, 120);
      const backCushH = Math.max(90, h - seatTop - 18);
      const backCushY = seatTop + 3 + backCushH * 0.5;
      const backCushZ = backThick + 4 + backCushD * 0.5;

      for (let i = 0; i < 2; i++) {
        const cx = mainInnerStart + mainCushW * 0.5 + i * (mainCushW + cGap);
        g.add(
          makeBoxPart({
            w: mainCushW,
            h: seatH,
            d: mainCushD,
            x: cx,
            y: seatY,
            z: backThick + 4 + mainCushD * 0.5,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
          })
        );
        g.add(
          makeBoxPart({
            w: mainCushW,
            h: backCushH,
            d: backCushD,
            x: cx,
            y: backCushY,
            z: backCushZ,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      const chaiseInnerW = Math.max(120, chaiseW - armW - 12);
      const chaiseInnerX =
        chaiseSide === 'right'
          ? w * 0.5 - armW - 6 - chaiseInnerW * 0.5
          : -w * 0.5 + armW + 6 + chaiseInnerW * 0.5;
      const chaiseCushD = Math.max(120, d - backThick - 10);

      g.add(
        makeBoxPart({
          w: chaiseInnerW,
          h: seatH,
          d: chaiseCushD,
          x: chaiseInnerX,
          y: seatY,
          z: backThick + 4 + chaiseCushD * 0.5,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeBoxPart({
          w: chaiseInnerW,
          h: backCushH,
          d: backCushD,
          x: chaiseInnerX,
          y: backCushY,
          z: backCushZ,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 角落与贵妃位点缀抱枕
      const pillowW = clamp(mainCushW * 0.48, 150, 300);
      const pillowH = clamp(backCushH * 0.72, 140, 260);
      const pillowD = clamp(mainD * 0.09, 55, 85);
      if (seatTop + pillowH + 8 <= h) {
        const pillowY = seatTop + pillowH * 0.48 + 4;
        const pillowZ = backThick + backCushD + pillowD * 0.65;
        const pPositions = [
          -sign * (w * 0.5 - armW - pillowW * 0.55 - 10),
          chaiseInnerX + sign * (chaiseInnerW * 0.22),
        ];
        for (let idx = 0; idx < pPositions.length; idx++) {
          const pDir = idx === 0 ? -sign : sign;
          const pillow = makeBoxPart({
            w: pillowW,
            h: pillowH,
            d: pillowD,
            x: pPositions[idx],
            y: pillowY,
            z: pillowZ,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          });
          pillow.rotation.set(-0.18, -pDir * 0.3, pDir * 0.06);
          g.add(pillow);
        }
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      // 4 条矮胖外倾实木锥腿
      const legTopY = clamp(h * 0.17, 105, 145);
      const legTilt = 0.08;
      const legRTop = clamp(Math.min(w, d) * 0.038, 22, 32);
      const legRBot = legRTop * 0.72;
      const legInsetX = clamp(w * 0.16, 95, 145);
      const legInsetZ = clamp(d * 0.16, 95, 145);
      const legOffX = Math.max(40, w * 0.5 - legInsetX);
      const legOffZ = Math.max(40, d * 0.5 - legInsetZ);

      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          addSplayedLeg(g, {
            x: sx * legOffX,
            z: sz * legOffZ,
            topY: legTopY,
            radiusTop: legRTop,
            radiusBottom: legRBot,
            tiltRad: legTilt,
            role: 'woodLight',
            materials,
            edges,
          });
        }
      }

      // 环抱式 7 瓣南瓜/云朵靠背与扶手圆筒瓣
      const lobeR = clamp(Math.min(w, d) * 0.138, 82, 132);
      const orbitRx = Math.max(80, w * 0.5 - lobeR - 6);
      const orbitRz = Math.max(80, d * 0.5 - lobeR - 6);
      const baseH = clamp(h * 0.15, 92, 128);
      const seatH = clamp(h * 0.195, 120, 155);
      const lobeBaseY = legTopY + 12;

      // 胖乎乎圆形底托与厚实云朵坐垫（贴合半包环抱）
      const baseRx = Math.max(80, orbitRx + lobeR * 0.35);
      const baseRz = Math.max(80, orbitRz + lobeR * 0.18);
      g.add(
        makeLathePart({
          pointsMm: [
            [0, 0],
            [0.86, 0],
            [0.97, baseH * 0.25],
            [1.0, baseH * 0.55],
            [0.95, baseH * 0.85],
            [0.84, baseH],
            [0, baseH],
          ],
          radialSegments: 24,
          scaleX: baseRx,
          scaleZ: baseRz,
          y: legTopY - 4,
          z: 18,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
          thresholdDeg: 42,
        })
      );

      const seatRx = Math.max(80, orbitRx - lobeR * 0.14);
      const seatRz = Math.max(80, d * 0.5 - 24 - lobeR * 0.22);
      const seatBaseY = legTopY + baseH - 18;
      const seatTopY = seatBaseY + seatH;
      g.add(
        makeLathePart({
          pointsMm: [
            [0, 0],
            [0.80, 0],
            [0.95, seatH * 0.22],
            [1.0, seatH * 0.52],
            [0.96, seatH * 0.80],
            [0.82, seatH],
            [0, seatH],
          ],
          radialSegments: 24,
          scaleX: seatRx,
          scaleZ: seatRz,
          y: seatBaseY,
          z: 36,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
          thresholdDeg: 42,
        })
      );

      // 7 瓣南瓜云朵靠背环（中间最高、向两侧扶手平滑收矮）
      const lobeCount = 7;
      const sweepRad = 1.88;
      const maxBackH = h - lobeBaseY - 2;
      for (let i = 0; i < lobeCount; i++) {
        const u = (i / (lobeCount - 1)) * 2 - 1; // -1 .. +1
        const angle = u * sweepRad;
        const t2 = u * u;
        const lobeH = clamp(maxBackH * (1 - 0.36 * t2), 180, maxBackH);
        const cx = orbitRx * Math.sin(angle);
        const cz = -orbitRz * Math.cos(angle);
        g.add(
          makeSquashedSpherePart({
            rx: lobeR,
            ry: lobeH * 0.5,
            rz: lobeR,
            widthSegments: 14,
            heightSegments: 10,
            x: cx,
            y: lobeBaseY + lobeH * 0.5,
            z: cz,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 44,
          })
        );
      }

      // 软萌腰靠小圆枕
      const lumbarW = clamp(seatRx * 1.15, 190, 340);
      const lumbarH = clamp((h - seatTopY) * 0.58, 130, 210);
      const lumbarD = clamp(d * 0.14, 72, 115);
      if (seatTopY + lumbarH + 10 < h) {
        g.add(
          makeSquashedSpherePart({
            rx: lumbarW * 0.5,
            ry: lumbarH * 0.5,
            rz: lumbarD * 0.5,
            widthSegments: 16,
            heightSegments: 12,
            y: seatTopY + lumbarH * 0.4,
            z: -orbitRz + lobeR * 0.88 + lumbarD * 0.42,
            rotX: -0.22,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 44,
          })
        );
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const topT = clamp(h * 0.065, 18, 28);
      const apronH = clamp(h * 0.06, 16, 26);
      const shelfT = clamp(h * 0.045, 14, 20);
      const legSize = clamp(Math.min(w, d) * 0.04, 20, 30);
      const legInset = clamp(Math.min(w, d) * 0.06, 28, 45);
      const legH = Math.max(80, h - topT);

      addFourLegs(g, w, d, legH, legSize, legInset, materials, {
        zOrigin: 'center',
        role: 'metal',
        round: true,
      });

      // 主桌面
      g.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          y: h - topT * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 桌面底部内收围框
      g.add(
        makeBoxPart({
          w: Math.max(80, w - legInset * 2),
          h: apronH,
          d: Math.max(80, d - legInset * 2),
          y: h - topT - apronH * 0.5,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 下层置物层板
      const shelfY = clamp(h * 0.3, 75, h - topT - apronH - 50);
      g.add(
        makeBoxPart({
          w: Math.max(80, w - legInset * 2 - legSize * 0.4),
          h: shelfT,
          d: Math.max(80, d - legInset * 2 - legSize * 0.4),
          y: shelfY,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const scaleH = h / 380;
      const r1 = clamp(Math.min(w * 0.31, d * 0.38), 150, 340);
      const r2 = clamp(Math.min(w * 0.245, d * 0.3), 120, 270);
      const r3 = clamp(Math.min(w * 0.178, d * 0.22), 95, 195);

      const tables: Array<{
        r: number;
        height: number;
        x: number;
        z: number;
        topRole: WhiteMaterialRole;
        baseRole: WhiteMaterialRole;
      }> = [
        {
          r: r1,
          height: h,
          x: clamp(-w * 0.5 + r1 + 10, -w * 0.5 + r1, w * 0.5 - r1),
          z: clamp(-d * 0.5 + r1 + 10, -d * 0.5 + r1, d * 0.5 - r1),
          topRole: 'furniture',
          baseRole: 'furnitureAccent',
        },
        {
          r: r2,
          height: clamp(320 * scaleH, 120, h - 25),
          x: clamp(w * 0.5 - r2 - 10, -w * 0.5 + r2, w * 0.5 - r2),
          z: clamp(d * 0.5 - r2 - 20, -d * 0.5 + r2, d * 0.5 - r2),
          topRole: 'woodLight',
          baseRole: 'furniture',
        },
        {
          r: r3,
          height: clamp(270 * scaleH, 90, h - 55),
          x: clamp(-w * 0.16, -w * 0.5 + r3, w * 0.5 - r3),
          z: clamp(d * 0.5 - r3 - 12, -d * 0.5 + r3, d * 0.5 - r3),
          topRole: 'furnitureAccent',
          baseRole: 'woodLight',
        },
      ];

      for (const t of tables) {
        addMushroomTableParts(g, {
          radius: t.r,
          height: t.height,
          x: t.x,
          z: t.z,
          style: 'drum',
          topRole: t.topRole,
          baseRole: t.baseRole,
          materials,
          edges,
        });
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const rx = w * 0.5;
      const rz = d * 0.5;
      const rBase = Math.min(rx, rz);

      addMushroomTableParts(g, {
        radius: rBase,
        height: h,
        scaleX: rx / rBase,
        scaleZ: rz / rBase,
        style: 'hourglass',
        topRole: 'furniture',
        baseRole: 'woodLight',
        materials,
        edges,
      });

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const legH = clamp(h * 0.27, 60, 130);
      const bodyH = Math.max(140, h - legH);
      const topT = clamp(bodyH * 0.075, 16, 24);
      const sideT = clamp(w * 0.015, 16, 24);
      const frontT = clamp(d * 0.048, 16, 22);
      const legSize = clamp(Math.min(w, d) * 0.055, 18, 28);
      const legInset = clamp(Math.min(w, d) * 0.08, 28, 45);

      addFourLegs(g, w, d, legH, legSize, legInset, materials, {
        zOrigin: 'back',
        role: 'metal',
        round: true,
      });
      if (w >= 1600) {
        g.add(
          makeCylinderPart({
            radiusTop: legSize * 0.5,
            radiusBottom: legSize * 0.42,
            height: legH,
            radialSegments: 8,
            x: 0,
            y: legH * 0.5,
            z: d * 0.5,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 顶部面板
      g.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          y: h - topT * 0.5,
          z: d * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 柜体主背板与左右侧板（前方内收 frontT 以便前门板与内凹格口错落）
      const carcassH = bodyH - topT;
      const carcassD = Math.max(100, d - frontT);
      const carcassY = legH + carcassH * 0.5;

      // 两侧端板与底板
      for (const side of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: sideT,
            h: carcassH,
            d,
            x: side * (w * 0.5 - sideT * 0.5),
            y: carcassY,
            z: d * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
      }
      g.add(
        makeBoxPart({
          w: w - 2 * sideT,
          h: topT,
          d: carcassD,
          y: legH + topT * 0.5,
          z: carcassD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w: w - 2 * sideT,
          h: carcassH - topT,
          d: 18,
          y: legH + topT + (carcassH - topT) * 0.5,
          z: 9,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 三段布局：左抽屉组 + 中部内凹开放格 + 右抽屉组
      const innerW = Math.max(200, w - 2 * sideT);
      const seam = 4;
      const centerW = clamp(innerW * 0.34, 240, 760);
      const sideBayW = (innerW - centerW - seam * 2) * 0.5;
      const innerH = Math.max(80, carcassH - topT);

      // 左右两侧抽屉柜箱与分缝面板
      for (const side of [-1, 1] as const) {
        const bayX = side * (centerW * 0.5 + seam + sideBayW * 0.5);
        g.add(
          makeBoxPart({
            w: sideBayW,
            h: innerH,
            d: Math.max(60, carcassD - 18),
            x: bayX,
            y: legH + topT + innerH * 0.5,
            z: 18 + Math.max(60, carcassD - 18) * 0.5,
            role: 'furnitureAccent',
            materials,
            edges,
            subtleEdges: true,
          })
        );

        const drawerH = (innerH - seam * 2) * 0.5;
        for (const row of [0, 1] as const) {
          g.add(
            makeBoxPart({
              w: Math.max(40, sideBayW - 4),
              h: drawerH,
              d: frontT - 2,
              x: bayX,
              y: legH + topT + seam * 0.5 + drawerH * 0.5 + row * (drawerH + seam),
              z: carcassD + (frontT - 2) * 0.5,
              role: 'furniture',
              materials,
              edges,
            })
          );
        }
      }

      // 中部：下方抽屉 + 上方内凹开放设备格口
      const lowerCenterH = Math.max(50, innerH * 0.45);
      const shelfBoardT = 16;
      const nicheH = Math.max(40, innerH - lowerCenterH - shelfBoardT);

      g.add(
        makeBoxPart({
          w: centerW,
          h: lowerCenterH,
          d: carcassD - 18,
          x: 0,
          y: legH + topT + lowerCenterH * 0.5,
          z: 18 + (carcassD - 18) * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeBoxPart({
          w: Math.max(40, centerW - 4),
          h: Math.max(30, lowerCenterH - seam),
          d: frontT - 2,
          x: 0,
          y: legH + topT + lowerCenterH * 0.5,
          z: carcassD + (frontT - 2) * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 开放格隔板（比门板内凹 24mm 呈现立体空腔）
      const nicheD = Math.max(60, d - 24);
      g.add(
        makeBoxPart({
          w: centerW,
          h: shelfBoardT,
          d: nicheD,
          x: 0,
          y: legH + topT + lowerCenterH + shelfBoardT * 0.5,
          z: nicheD * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );
      // 开放格左右小隔板立柱
      for (const side of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: 14,
            h: nicheH,
            d: nicheD,
            x: side * (centerW * 0.5 - 7),
            y: legH + topT + lowerCenterH + shelfBoardT + nicheH * 0.5,
            z: nicheD * 0.5,
            role: 'furniture',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 电视柜自带嵌入式灯槽：居中开放设备格顶槽 + 柜体底部悬浮洗地灯槽
      addEmbeddedLedChannel(g, {
        length: Math.max(160, centerW - 44),
        x: 0,
        y: h - topT - 5,
        z: nicheD * 0.46,
        facing: 'down',
        channelWidthMm: 14,
        channelDepthMm: 8,
        zone: 'tv_backdrop',
        materials,
      });
      addEmbeddedLedChannel(g, {
        length: Math.max(240, w - sideT * 2 - 60),
        x: 0,
        y: legH - 4,
        z: Math.max(40, carcassD - 28),
        facing: 'down',
        channelWidthMm: 16,
        channelDepthMm: 9,
        zone: 'tv_backdrop',
        materials,
      });

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const plateD = clamp(d * 0.16, 6, 12);
      const armD = clamp(d * 0.36, 12, 26);
      const rearBoxD = clamp(d * 0.22, 10, 16);
      const screenD = Math.max(10, d - plateD - armD);

      // 墙面 VESA 安装底板（Z=0 贴墙）
      g.add(
        makeBoxPart({
          w: clamp(w * 0.32, 220, 480),
          h: clamp(h * 0.32, 160, 320),
          d: plateD,
          z: plateD * 0.5,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 双侧 VESA 挂臂纵梁
      for (const side of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: 22,
            h: clamp(h * 0.42, 200, 400),
            d: armD,
            x: side * clamp(w * 0.11, 80, 180),
            z: plateD + armD * 0.5,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 屏幕背部主机凸起背壳
      const screenZStart = plateD + armD;
      g.add(
        makeBoxPart({
          w: Math.max(120, w * 0.72),
          h: Math.max(100, h * 0.68),
          d: rearBoxD,
          z: screenZStart + rearBoxD * 0.5 - 2,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 超薄金属外框与内嵌微沉屏面（避免共面）
      const bezel = clamp(Math.min(w, h) * 0.015, 8, 16);
      const panelBackD = Math.max(6, screenD - 4);
      g.add(
        makeBoxPart({
          w,
          h,
          d: panelBackD,
          z: screenZStart + panelBackD * 0.5,
          role: 'metal',
          materials,
          edges,
        })
      );

      // 4 条极窄凸起前边框（形成真实边框凹陷层次）
      const bezelZ = screenZStart + panelBackD + 2;
      const bezelD = Math.max(2, d - (screenZStart + panelBackD));
      const innerW = Math.max(40, w - 2 * bezel);
      const innerH = Math.max(40, h - 2 * bezel);

      for (const sy of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w,
            h: bezel,
            d: bezelD,
            y: sy * (h * 0.5 - bezel * 0.5),
            z: bezelZ - (4 - bezelD) * 0.5,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: bezel,
            h: innerH,
            d: bezelD,
            x: sx * (w * 0.5 - bezel * 0.5),
            z: bezelZ - (4 - bezelD) * 0.5,
            role: 'metal',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 微内凹显示面板
      g.add(
        makeBoxPart({
          w: innerW - 2,
          h: innerH - 2,
          d: 2,
          z: screenZStart + panelBackD + 1,
          role: 'furnitureAccent',
          materials,
          edges: false,
        })
      );

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const topT = clamp(h * 0.044, 24, 36);
      const bevelT = clamp(h * 0.016, 10, 14);
      const apronH = clamp(h * 0.072, 42, 62);
      const inset = clamp(Math.min(w, d) * 0.075, 45, 78);

      // 桌面与底缘倒角斜层
      g.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          y: h - topT * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w: Math.max(100, w - 26),
          h: bevelT,
          d: Math.max(100, d - 26),
          y: h - topT - bevelT * 0.5,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 内退围裙框
      const apronW = Math.max(100, w - 2 * inset);
      const apronD = Math.max(100, d - 2 * inset);
      const apronY = h - topT - bevelT - apronH * 0.5;
      const railT = 22;

      for (const sz of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: apronW,
            h: apronH,
            d: railT,
            y: apronY,
            z: sz * (apronD * 0.5 - railT * 0.5),
            role: 'woodLight',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: railT,
            h: apronH,
            d: Math.max(40, apronD - 2 * railT),
            x: sx * (apronW * 0.5 - railT * 0.5),
            y: apronY,
            role: 'woodLight',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 4 条方锥形建筑感桌腿
      const legH = Math.max(120, h - topT - bevelT);
      const rTop = clamp(Math.min(w, d) * 0.036, 22, 34);
      const rBot = rTop * 0.58;
      const legX = Math.max(40, apronW * 0.5 - rTop * 0.72);
      const legZ = Math.max(40, apronD * 0.5 - rTop * 0.72);

      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          g.add(
            makeCylinderPart({
              radiusTop: rTop,
              radiusBottom: rBot,
              height: legH,
              radialSegments: 4,
              rotY: Math.PI / 4,
              x: sx * legX,
              y: legH * 0.5,
              z: sz * legZ,
              role: 'woodLight',
              materials,
              edges,
            })
          );
        }
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const seatY = clamp(h * (458 / 800), 360, h * 0.65);
      const padH = clamp(h * 0.092, 58, 82);
      const apronH = clamp(h * 0.042, 26, 36);
      const legTopY = Math.max(120, seatY - padH * 0.72);
      const legTilt = 0.072;
      const legRTop = clamp(Math.min(w, d) * 0.042, 16, 22);
      const legRBot = legRTop * 0.72;

      const legX = Math.max(45, w * 0.5 - clamp(w * 0.125, 52, 72));
      const frontZ = d * 0.5 - clamp(d * 0.125, 54, 74);
      const rearZ = -d * 0.5 + clamp(d * 0.155, 68, 92);

      // 4 条微外倾圆润实木锥腿
      const legCoords: Array<[number, number]> = [
        [-legX, frontZ],
        [legX, frontZ],
        [-legX, rearZ],
        [legX, rearZ],
      ];
      for (const [lx, lz] of legCoords) {
        addSplayedLeg(g, {
          x: lx,
          z: lz,
          topY: legTopY,
          radiusTop: legRTop,
          radiusBottom: legRBot,
          tiltRad: legTilt,
          role: 'woodLight',
          materials,
          edges,
        });
      }

      // 圆润实木座底托框
      const seatD = Math.max(140, d - 48);
      const seatCenterZ = 14;
      g.add(
        makeBoxPart({
          w: Math.max(120, w - 46),
          h: apronH,
          d: Math.max(120, seatD - 28),
          y: legTopY - apronH * 0.18,
          z: seatCenterZ,
          radiusMm: 20,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 厚润圆角羊羔绒坐垫
      g.add(
        makeBoxPart({
          w: Math.max(130, w - 16),
          h: padH,
          d: seatD,
          y: seatY - padH * 0.5,
          z: seatCenterZ,
          radiusMm: 36,
          role: 'furnitureSoft',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 圆润月牙环抱靠背粗滚筒
      const rTube = clamp(Math.min(w, d) * 0.105, 38, 56);
      const arcSweep = Math.PI * 0.92;
      const arcRx = Math.max(60, w * 0.5 - rTube - 8);
      const arcCenterZ = Math.min(d * 0.5 - rTube - 8, seatCenterZ + 18);
      const arcRz = Math.max(60, arcCenterZ - (-d * 0.5 + rTube + 8));
      const yRear = Math.min(h - rTube - 6, seatY + clamp(h * 0.34, 210, 290));
      const yTip = Math.min(yRear - 10, seatY + rTube + clamp(h * 0.11, 70, 108));

      class CrescentBackCurve extends THREE.Curve<THREE.Vector3> {
        constructor() {
          super();
        }
        getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
          const a = (t - 0.5) * arcSweep;
          const x = arcRx * Math.sin(a);
          const z = arcCenterZ - arcRz * Math.cos(a);
          const y = yTip + (yRear - yTip) * Math.pow(Math.max(0, Math.cos(a * 0.94)), 0.72);
          return target.set(mm(x), mm(y), mm(z));
        }
      }

      const crescentCurve = new CrescentBackCurve();
      const tubeGeo = new THREE.TubeGeometry(crescentCurve, 14, mm(rTube), 8, false);
      g.add(
        buildGeometryMesh(tubeGeo, 'furnitureSoft', materials, {
          edges,
          subtleEdges: true,
          thresholdDeg: 42,
        })
      );

      // 靠背左右两端圆润半球封头
      for (const endT of [0, 1]) {
        const endPt = crescentCurve.getPoint(endT);
        g.add(
          makeSquashedSpherePart({
            rx: rTube,
            ry: rTube,
            rz: rTube,
            widthSegments: 14,
            heightSegments: 10,
            x: endPt.x * 1000,
            y: endPt.y * 1000,
            z: endPt.z * 1000,
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 44,
          })
        );
      }

      // 两根支撑月牙靠背的柔润木立柱
      for (const side of [-1, 1] as const) {
        const sampleT = side === -1 ? 0.34 : 0.66;
        const topPt = crescentCurve.getPoint(sampleT);
        const topX = topPt.x * 1000;
        const topY = topPt.y * 1000;
        const topZ = topPt.z * 1000;
        const botX = side * Math.min(legX * 0.85, Math.abs(topX));
        const botY = seatY - padH * 0.55;
        const botZ = Math.max(-d * 0.5 + 32, topZ + 18);
        const dx = topX - botX;
        const dy = topY - botY;
        const dz = topZ - botZ;
        const len = Math.hypot(dx, dy, dz);
        const post = makeCylinderPart({
          radiusTop: legRTop * 0.76,
          radiusBottom: legRTop * 0.92,
          height: len,
          radialSegments: 14,
          x: (botX + topX) * 0.5,
          y: (botY + topY) * 0.5,
          z: (botZ + topZ) * 0.5,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        });
        post.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(dx, dy, dz).normalize()
        );
        g.add(post);
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const kickH = clamp(h * 0.095, 50, 85);
      const topT = clamp(h * 0.03, 18, 26);
      const frontT = clamp(d * 0.05, 16, 22);
      const bodyH = Math.max(200, h - kickH - topT);
      const carcassD = Math.max(120, d - frontT);

      // 内退踢脚底座
      g.add(
        makeBoxPart({
          w: Math.max(100, w - 24),
          h: kickH,
          d: Math.max(80, d - 36),
          y: kickH * 0.5,
          z: (d - 36) * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 主柜体箱壳
      g.add(
        makeBoxPart({
          w,
          h: bodyH,
          d: carcassD,
          y: kickH + bodyH * 0.5,
          z: carcassD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 顶部石/木台面
      g.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          y: h - topT * 0.5,
          z: d * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 均分门板与上排抽屉立面
      const cols = w >= 1150 ? 3 : 2;
      const seam = 4;
      const colW = (w - seam * (cols + 1)) / cols;
      const drawerH = clamp(bodyH * 0.22, 110, 165);
      const doorH = Math.max(120, bodyH - drawerH - seam * 3);

      for (let i = 0; i < cols; i++) {
        const cx = -w * 0.5 + seam + colW * 0.5 + i * (colW + seam);
        // 上方抽屉面板
        g.add(
          makeBoxPart({
            w: colW,
            h: drawerH,
            d: frontT - 2,
            x: cx,
            y: h - topT - seam - drawerH * 0.5,
            z: carcassD + (frontT - 2) * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
        addSlimPull(g, {
          x: cx,
          y: h - topT - seam - drawerH * 0.5,
          zFront: d,
          w: clamp(colW * 0.22, 48, 90),
          h: 6,
          d: 4,
          materials,
          edges,
        });

        // 下方柜门面板
        g.add(
          makeBoxPart({
            w: colW,
            h: doorH,
            d: frontT - 2,
            x: cx,
            y: kickH + seam + doorH * 0.5,
            z: carcassD + (frontT - 2) * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
        addSlimPull(g, {
          x: cx + (i === cols - 1 ? -colW * 0.36 : colW * 0.36),
          y: kickH + seam + doorH - clamp(doorH * 0.14, 45, 75),
          zFront: d,
          w: 6,
          h: clamp(doorH * 0.16, 48, 85),
          d: 4,
          materials,
          edges,
        });
      }

      // 餐边柜自带嵌入式灯槽：台面悬挑暗槽 + 底部内退踢脚洗地槽
      addEmbeddedLedChannel(g, {
        length: Math.max(240, w - 36),
        x: 0,
        y: h - topT - 3,
        z: d - 12,
        facing: 'down',
        channelWidthMm: 14,
        channelDepthMm: 8,
        zone: 'cabinet_under',
        materials,
      });
      addEmbeddedLedChannel(g, {
        length: Math.max(240, w - 48),
        x: 0,
        y: kickH - 4,
        z: d - 20,
        facing: 'down',
        channelWidthMm: 15,
        channelDepthMm: 9,
        zone: 'cabinet_under',
        materials,
      });

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const kickH = clamp(h * 0.055, 95, 145);
      const nicheBottom = clamp(h * (950 / 2400), kickH + 350, h * 0.48);
      const nicheTop = clamp(h * (1350 / 2400), nicheBottom + 240, h - 380);
      const frontT = clamp(d * 0.052, 16, 22);
      const carcassD = Math.max(120, d - frontT);
      const sideT = 20;

      // 底部悬空常鞋位（深退踢脚支座）
      const kickD = Math.max(80, d * 0.62);
      g.add(
        makeBoxPart({
          w: Math.max(100, w - 36),
          h: kickH,
          d: kickD,
          y: kickH * 0.5,
          z: kickD * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 下部鞋柜箱体
      const lowerH = nicheBottom - kickH;
      g.add(
        makeBoxPart({
          w,
          h: lowerH,
          d: carcassD,
          y: kickH + lowerH * 0.5,
          z: carcassD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 中部内凹展示置物格（台面、顶板、左右侧框、背板）
      const nicheH = nicheTop - nicheBottom;
      const shelfT = 22;
      const nicheD = Math.max(120, d - 16);
      g.add(
        makeBoxPart({
          w,
          h: shelfT,
          d: d,
          y: nicheBottom + shelfT * 0.5,
          z: d * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w,
          h: shelfT,
          d: d,
          y: nicheTop - shelfT * 0.5,
          z: d * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: sideT,
            h: nicheH - 2 * shelfT,
            d,
            x: sx * (w * 0.5 - sideT * 0.5),
            y: nicheBottom + nicheH * 0.5,
            z: d * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
      }
      g.add(
        makeBoxPart({
          w: Math.max(100, w - 2 * sideT),
          h: nicheH - 2 * shelfT,
          d: 20,
          y: nicheBottom + nicheH * 0.5,
          z: 10,
          role: 'woodLight',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      // 格内隐形微沉托盘点缀
      g.add(
        makeBoxPart({
          w: clamp(w * 0.16, 120, 220),
          h: 12,
          d: clamp(nicheD * 0.42, 80, 150),
          x: -w * 0.18,
          y: nicheBottom + shelfT + 6,
          z: nicheD * 0.52,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 上部高门柜体
      const upperH = h - nicheTop;
      g.add(
        makeBoxPart({
          w,
          h: upperH,
          d: carcassD,
          y: nicheTop + upperH * 0.5,
          z: carcassD * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 上下区均分对开柜门
      const cols = w >= 1200 ? 3 : 2;
      const seam = 4;
      const doorW = (w - seam * (cols + 1)) / cols;
      for (let i = 0; i < cols; i++) {
        const cx = -w * 0.5 + seam + doorW * 0.5 + i * (doorW + seam);
        const pullX = cx + (i % 2 === 0 ? doorW * 0.36 : -doorW * 0.36);

        // 下柜门
        g.add(
          makeBoxPart({
            w: doorW,
            h: Math.max(120, lowerH - seam * 2),
            d: frontT - 2,
            x: cx,
            y: kickH + lowerH * 0.5,
            z: carcassD + (frontT - 2) * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
        addSlimPull(g, {
          x: pullX,
          y: nicheBottom - clamp(lowerH * 0.18, 70, 120),
          zFront: d,
          w: 6,
          h: 85,
          d: 4,
          materials,
          edges,
        });

        // 上柜门
        g.add(
          makeBoxPart({
            w: doorW,
            h: Math.max(120, upperH - seam * 2),
            d: frontT - 2,
            x: cx,
            y: nicheTop + upperH * 0.5,
            z: carcassD + (frontT - 2) * 0.5,
            role: 'furniture',
            materials,
            edges,
          })
        );
        addSlimPull(g, {
          x: pullX,
          y: nicheTop + clamp(upperH * 0.14, 70, 130),
          zFront: d,
          w: 6,
          h: 95,
          d: 4,
          materials,
          edges,
        });
      }

      // 玄关柜自带嵌入式灯槽：中部开放展示格顶板暗槽 + 底部悬空常鞋位洗地灯槽
      addEmbeddedLedChannel(g, {
        length: Math.max(200, w - sideT * 2 - 32),
        x: 0,
        y: nicheTop - shelfT - 4,
        z: 20 + (d - 20) * 0.38,
        facing: 'down',
        channelWidthMm: 15,
        channelDepthMm: 9,
        zone: 'cabinet_under',
        materials,
      });
      addEmbeddedLedChannel(g, {
        length: Math.max(200, w - 64),
        x: 0,
        y: kickH - 4,
        z: kickD + (d - kickD) * 0.48,
        facing: 'down',
        channelWidthMm: 15,
        channelDepthMm: 9,
        zone: 'cabinet_under',
        materials,
      });

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const boxH = clamp(h * (450 / 1800), 220, h * 0.45);
      const kickH = clamp(boxH * 0.09, 24, 38);
      const rimThick = clamp(Math.min(w, d) * 0.08, 40, 72);
      const potR = Math.min(w, d) * 0.14;

      // 底部圆润内收垫脚
      g.add(
        makeBoxPart({
          w: Math.max(120, w - 90),
          h: kickH,
          d: Math.max(120, d - 90),
          y: kickH * 0.5,
          radiusMm: 22,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 胖墩墩大圆角盆体外壳
      const tubH = boxH - kickH - 12;
      g.add(
        makeBoxPart({
          w,
          h: tubH,
          d,
          y: kickH - 4 + tubH * 0.5,
          radiusMm: clamp(potR, 56, 120),
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 顶部圆润收口翻边与微隆鹅卵石铺面
      const innerW = Math.max(100, w - 2 * rimThick);
      const innerD = Math.max(100, d - 2 * rimThick);
      const gravelTop = boxH - 10;
      g.add(
        makeBoxPart({
          w: innerW,
          h: 36,
          d: innerD,
          y: gravelTop - 16,
          radiusMm: 18,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
          edgeThresholdDeg: 42,
        })
      );

      // 4 颗圆鼓鼓光滑鹅卵石（替换棱角多面体）
      const pebbleBaseR = clamp(Math.min(innerW, innerD) * 0.085, 22, 48);
      const stoneOffsets: Array<[number, number, number]> = [
        [-innerW * 0.25, -innerD * 0.22, 1.0],
        [innerW * 0.26, innerD * 0.2, 0.88],
        [-innerW * 0.16, innerD * 0.26, 0.75],
        [innerW * 0.22, -innerD * 0.24, 0.68],
      ];
      for (const [sx, sz, scale] of stoneOffsets) {
        const pr = pebbleBaseR * scale;
        g.add(
          makeSquashedSpherePart({
            rx: pr * 1.15,
            ry: pr * 0.62,
            rz: pr * 0.95,
            widthSegments: 12,
            heightSegments: 8,
            x: clamp(sx, -innerW * 0.42, innerW * 0.42),
            y: gravelTop + pr * 0.36,
            z: clamp(sz, -innerD * 0.42, innerD * 0.42),
            role: 'furnitureSoft',
            materials,
            edges,
            subtleEdges: true,
            thresholdDeg: 44,
          })
        );
      }

      // 3 支柔和弯曲渐细自然树干
      const canopySpan = Math.max(200, h - boxH);
      const rMainBot = clamp(Math.min(w, d) * 0.032, 18, 28);
      const stemSpecs: Array<{
        p0: [number, number, number];
        p1: [number, number, number];
        p2: [number, number, number];
        rBot: number;
        rTop: number;
      }> = [
        {
          p0: [-innerW * 0.04, gravelTop - 10, 0],
          p1: [-innerW * 0.02, boxH + canopySpan * 0.34, -innerD * 0.06],
          p2: [-innerW * 0.14, boxH + canopySpan * 0.64, -innerD * 0.04],
          rBot: rMainBot,
          rTop: rMainBot * 0.56,
        },
        {
          p0: [innerW * 0.05, gravelTop - 10, innerD * 0.04],
          p1: [innerW * 0.16, boxH + canopySpan * 0.26, innerD * 0.06],
          p2: [innerW * 0.22, boxH + canopySpan * 0.5, innerD * 0.12],
          rBot: rMainBot * 0.82,
          rTop: rMainBot * 0.46,
        },
        {
          p0: [0, gravelTop - 10, -innerD * 0.04],
          p1: [innerW * 0.05, boxH + canopySpan * 0.22, -innerD * 0.14],
          p2: [innerW * 0.08, boxH + canopySpan * 0.4, -innerD * 0.18],
          rBot: rMainBot * 0.72,
          rTop: rMainBot * 0.42,
        },
      ];
      for (const s of stemSpecs) {
        addOrganicCurvedTrunk(g, { ...s, materials, edges });
      }

      // 蓬松 Q 版云朵/棉花糖分层树冠（严格约束在包围盒内）
      const minR = Math.min(w, d);
      const crownDefs: Array<{
        cx: number;
        cy: number;
        cz: number;
        rx: number;
        ry: number;
        rz: number;
      }> = [
        {
          cx: -w * 0.12,
          cy: boxH + canopySpan * 0.72,
          cz: -d * 0.04,
          rx: Math.min(minR * 0.28, canopySpan * 0.24),
          ry: Math.min(minR * 0.22, canopySpan * 0.20),
          rz: Math.min(minR * 0.27, canopySpan * 0.24),
        },
        {
          cx: w * 0.04,
          cy: h - Math.min(minR * 0.2, canopySpan * 0.18),
          cz: d * 0.03,
          rx: Math.min(minR * 0.24, canopySpan * 0.20),
          ry: Math.min(minR * 0.19, canopySpan * 0.16),
          rz: Math.min(minR * 0.23, canopySpan * 0.20),
        },
        {
          cx: w * 0.2,
          cy: boxH + canopySpan * 0.54,
          cz: d * 0.11,
          rx: Math.min(minR * 0.22, canopySpan * 0.18),
          ry: Math.min(minR * 0.18, canopySpan * 0.16),
          rz: Math.min(minR * 0.22, canopySpan * 0.18),
        },
        {
          cx: -w * 0.21,
          cy: boxH + canopySpan * 0.5,
          cz: d * 0.1,
          rx: Math.min(minR * 0.18, canopySpan * 0.16),
          ry: Math.min(minR * 0.15, canopySpan * 0.14),
          rz: Math.min(minR * 0.18, canopySpan * 0.16),
        },
        {
          cx: w * 0.07,
          cy: boxH + canopySpan * 0.43,
          cz: -d * 0.17,
          rx: Math.min(minR * 0.19, canopySpan * 0.16),
          ry: Math.min(minR * 0.16, canopySpan * 0.14),
          rz: Math.min(minR * 0.19, canopySpan * 0.16),
        },
      ];

      for (const c of crownDefs) {
        addBoundedCloudCluster(g, {
          cx: c.cx,
          cy: c.cy,
          cz: c.cz,
          rx: c.rx,
          ry: c.ry,
          rz: c.rz,
          minX: -w * 0.5,
          maxX: w * 0.5,
          minY: boxH,
          maxY: h,
          minZ: -d * 0.5,
          maxZ: d * 0.5,
          materials,
          edges,
        });
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const minR = Math.min(w, d);
      const potH = clamp(h * 0.3, 180, 360);
      const saucerH = clamp(potH * 0.08, 16, 26);
      const potMaxR = clamp(minR * 0.38, 70, 185);
      const potBotR = potMaxR * 0.72;
      const potTopR = potMaxR * 0.88;

      // 圆润托盘
      g.add(
        makeLathePart({
          pointsMm: [
            [0, 0],
            [potBotR * 1.0, 0],
            [potBotR * 1.14, saucerH * 0.45],
            [potBotR * 1.12, saucerH],
            [potBotR * 0.96, saucerH],
            [0, saucerH * 0.7],
          ],
          radialSegments: 22,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
          thresholdDeg: 42,
        })
      );

      // 胖肚弧边陶瓷花盆
      const potStart = saucerH * 0.75;
      const potSpan = potH - potStart;
      g.add(
        makeLathePart({
          pointsMm: [
            [0, 0],
            [potBotR * 0.92, 0],
            [potMaxR * 0.96, potSpan * 0.32],
            [potMaxR, potSpan * 0.56],
            [potMaxR * 0.95, potSpan * 0.78],
            [potTopR * 1.02, potSpan * 0.93],
            [potTopR * 0.96, potSpan],
            [potTopR * 0.84, potSpan],
            [0, potSpan * 0.88],
          ],
          radialSegments: 24,
          y: potStart,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
          thresholdDeg: 42,
        })
      );

      // 圆润小土丘
      const soilY = potH - 18;
      g.add(
        makeSquashedSpherePart({
          rx: potTopR * 0.84,
          ry: 16,
          rz: potTopR * 0.84,
          widthSegments: 14,
          heightSegments: 8,
          y: soilY,
          role: 'furnitureAccent',
          materials,
          edges: false,
        })
      );

      // 主干与两条柔和弧形侧枝
      const foliageSpan = Math.max(180, h - potH);
      const rTrunk = clamp(potTopR * 0.11, 10, 18);
      addOrganicCurvedTrunk(g, {
        p0: [0, soilY, 0],
        p1: [-minR * 0.04, potH + foliageSpan * 0.38, minR * 0.03],
        p2: [0, potH + foliageSpan * 0.74, 0],
        rBot: rTrunk,
        rTop: rTrunk * 0.55,
        materials,
        edges,
      });

      addOrganicCurvedTrunk(g, {
        p0: [-minR * 0.02, potH + foliageSpan * 0.25, minR * 0.02],
        p1: [-w * 0.1, potH + foliageSpan * 0.38, d * 0.06],
        p2: [-w * 0.15, potH + foliageSpan * 0.50, d * 0.08],
        rBot: rTrunk * 0.7,
        rTop: rTrunk * 0.42,
        materials,
        edges,
      });

      addOrganicCurvedTrunk(g, {
        p0: [minR * 0.01, potH + foliageSpan * 0.32, -minR * 0.01],
        p1: [w * 0.11, potH + foliageSpan * 0.46, -d * 0.06],
        p2: [w * 0.16, potH + foliageSpan * 0.58, -d * 0.09],
        rBot: rTrunk * 0.68,
        rTop: rTrunk * 0.4,
        materials,
        edges,
      });

      // 3 团棉花糖蓬松云朵叶冠（严格限位在包围盒内）
      const topR = Math.min(minR * 0.34, foliageSpan * 0.26);
      const crowns: Array<{ cx: number; cy: number; cz: number; rx: number; ry: number; rz: number }> = [
        {
          cx: 0,
          cy: h - topR * 0.9,
          cz: 0,
          rx: topR,
          ry: topR * 0.84,
          rz: topR,
        },
        {
          cx: -w * 0.16,
          cy: potH + foliageSpan * 0.52,
          cz: d * 0.08,
          rx: Math.min(minR * 0.26, foliageSpan * 0.21),
          ry: Math.min(minR * 0.22, foliageSpan * 0.18),
          rz: Math.min(minR * 0.26, foliageSpan * 0.21),
        },
        {
          cx: w * 0.16,
          cy: potH + foliageSpan * 0.6,
          cz: -d * 0.09,
          rx: Math.min(minR * 0.24, foliageSpan * 0.20),
          ry: Math.min(minR * 0.20, foliageSpan * 0.17),
          rz: Math.min(minR * 0.24, foliageSpan * 0.20),
        },
      ];
      for (const c of crowns) {
        addBoundedCloudCluster(g, {
          cx: c.cx,
          cy: c.cy,
          cz: c.cz,
          rx: c.rx,
          ry: c.ry,
          rz: c.rz,
          minX: -w * 0.5,
          maxX: w * 0.5,
          minY: potH * 0.9,
          maxY: h,
          minZ: -d * 0.5,
          maxZ: d * 0.5,
          materials,
          edges,
        });
      }

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const pedH = clamp(h * 0.72, 460, h - 120);
      const baseH = clamp(pedH * 0.075, 28, 52);
      const capH = clamp(pedH * 0.04, 18, 30);
      const colH = Math.max(120, pedH - baseH - capH);

      // 基座与立柱体
      g.add(
        makeBoxPart({
          w,
          h: baseH,
          d,
          y: baseH * 0.5,
          role: 'furnitureAccent',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w: Math.max(80, w * 0.84),
          h: colH,
          d: Math.max(80, d * 0.84),
          y: baseH + colH * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w: Math.max(90, w * 0.94),
          h: capH,
          d: Math.max(90, d * 0.94),
          y: pedH - capH * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );

      // 端景展示台自带四边台面下悬挑环形嵌入式灯槽（紧贴台帽下方阴影缝）
      const ringY = pedH - capH - 4;
      const ringW = Math.max(120, w * 0.86);
      const ringD = Math.max(120, d * 0.84);
      for (const s of [-1, 1] as const) {
        addEmbeddedLedChannel(g, {
          length: ringW,
          x: 0,
          y: ringY,
          z: s * (d * 0.44),
          facing: 'down',
          channelWidthMm: 14,
          channelDepthMm: 8,
          zone: 'cabinet_under',
          materials,
        });
        addEmbeddedLedChannel(g, {
          length: ringD,
          x: s * (w * 0.44),
          y: ringY,
          z: 0,
          rotY: s * (Math.PI / 2),
          facing: 'down',
          channelWidthMm: 14,
          channelDepthMm: 8,
          zone: 'cabinet_under',
          materials,
        });
      }

      // 顶部抽象白模花瓶雕塑组
      const artH = h - pedH;
      const maxArtR = Math.min(w, d) * 0.24;
      const vaseX = -w * 0.08;
      const footH = artH * 0.14;
      const bellyH = artH * 0.42;
      const neckH = artH * 0.32;
      const lipH = artH * 0.12;

      const rFoot = clamp(maxArtR * 0.55, 22, 52);
      const rBelly = clamp(maxArtR * 0.92, 36, 86);
      const rNeck = clamp(maxArtR * 0.38, 16, 36);
      const rLip = clamp(maxArtR * 0.48, 20, 46);

      g.add(
        makeCylinderPart({
          radiusTop: rBelly * 0.68,
          radiusBottom: rFoot,
          height: footH,
          radialSegments: 10,
          x: vaseX,
          y: pedH + footH * 0.5,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      g.add(
        makeCylinderPart({
          radiusTop: rBelly,
          radiusBottom: rBelly * 0.68,
          height: bellyH,
          radialSegments: 10,
          x: vaseX,
          y: pedH + footH + bellyH * 0.5,
          role: 'furnitureSoft',
          materials,
          edges,
        })
      );
      g.add(
        makeCylinderPart({
          radiusTop: rNeck,
          radiusBottom: rBelly,
          height: neckH,
          radialSegments: 10,
          x: vaseX,
          y: pedH + footH + bellyH + neckH * 0.5,
          role: 'furnitureSoft',
          materials,
          edges,
        })
      );
      g.add(
        makeCylinderPart({
          radiusTop: rLip,
          radiusBottom: rNeck,
          height: lipH,
          radialSegments: 10,
          x: vaseX,
          y: h - lipH * 0.5,
          role: 'furniture',
          materials,
          edges,
        })
      );

      // 伴生抽象几何雕塑球石
      const orbR = clamp(Math.min(maxArtR * 0.52, artH * 0.24), 18, 48);
      g.add(
        buildGeometryMesh(
          new THREE.DodecahedronGeometry(mm(orbR), 0),
          'furnitureAccent',
          materials,
          {
            x: clamp(w * 0.18, vaseX + rBelly + orbR * 0.7, w * 0.42 - orbR),
            y: pedH + orbR * 0.9,
            z: clamp(d * 0.1, -d * 0.4 + orbR, d * 0.4 - orbR),
            rotY: 0.6,
            edges,
            subtleEdges: true,
            thresholdDeg: 20,
          }
        )
      );

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const rx = w * 0.5;
      const rz = d * 0.5;
      const rBase = Math.min(rx, rz);
      const sx = rx / rBase;
      const sz = rz / rBase;
      const topT = clamp(h * 0.048, 28, 38);
      const bevelT = clamp(h * 0.022, 12, 18);
      const colTopY = h - topT - bevelT + 6;
      const baseFootR = clamp(rBase * 0.44, 180, 340);
      const waistR = clamp(rBase * 0.165, 76, 130);
      const neckR = clamp(rBase * 0.25, 115, 195);

      // 中心罗马柱收腰柱脚（严格落于 y = 0）
      const col = makeLathePart({
        pointsMm: [
          [0, 0],
          [baseFootR, 0],
          [baseFootR * 0.98, 28],
          [baseFootR * 0.72, 68],
          [waistR * 1.05, colTopY * 0.28],
          [waistR, colTopY * 0.54],
          [waistR * 1.15, colTopY * 0.78],
          [neckR, colTopY],
          [0, colTopY],
        ],
        radialSegments: 28,
        role: 'woodLight',
        materials,
        edges,
        subtleEdges: true,
        thresholdDeg: 40,
      });
      col.scale.set(sx, 1, sz);
      g.add(col);

      // 桌面倒角底托 + 圆形厚岩板桌面
      const top = makeLathePart({
        pointsMm: [
          [0, h - topT - bevelT],
          [rBase * 0.91, h - topT - bevelT],
          [rBase * 0.99, h - topT],
          [rBase, h - topT * 0.35],
          [rBase * 0.985, h],
          [0, h],
        ],
        radialSegments: 32,
        role: 'furniture',
        materials,
        edges,
        subtleEdges: true,
        thresholdDeg: 40,
      });
      top.scale.set(sx, 1, sz);
      g.add(top);

      // 中央实木底座 + 石材托盘转盘（实体白模叠层，避免半透产生镂空错觉）
      const lazyR = clamp(rBase * 0.42, 220, 420);
      const lazyRim = makeCylinderPart({
        radiusTop: lazyR * 0.62,
        radiusBottom: lazyR * 0.68,
        height: 10,
        radialSegments: 24,
        y: h + 5,
        role: 'furnitureAccent',
        materials,
        edges,
        subtleEdges: true,
      });
      lazyRim.scale.set(sx, 1, sz);
      g.add(lazyRim);

      const lazyTop = makeCylinderPart({
        radiusTop: lazyR,
        radiusBottom: lazyR * 0.96,
        height: 16,
        radialSegments: 28,
        y: h + 18,
        role: 'furniture',
        materials,
        edges,
        subtleEdges: true,
      });
      lazyTop.scale.set(sx, 1, sz);
      g.add(lazyTop);

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const minR = Math.min(w, d) * 0.5;
      const baseR = clamp(minR * 0.86, 105, 195);
      const baseH = clamp(h * 0.025, 28, 44);
      const shadeH = clamp(h * 0.19, 210, 320);
      const shadeBotR = clamp(minR * 0.94, 120, 210);
      const shadeTopR = shadeBotR * 0.72;
      const stemX = -minR * 0.12;
      const shadeZ = minR * 0.12;
      const stemTopY = h - shadeH * 0.55;

      // 厚实圆洞石配重底座（严格接地 y = 0）
      g.add(
        makeCylinderPart({
          radiusTop: baseR * 0.96,
          radiusBottom: baseR,
          height: baseH,
          radialSegments: 24,
          y: baseH * 0.5,
          role: 'furniture',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 纤细立杆 + 顶部小悬挑支臂
      const stemH = Math.max(400, stemTopY - baseH);
      g.add(
        makeCylinderPart({
          radiusTop: 10,
          radiusBottom: 11,
          height: stemH,
          radialSegments: 12,
          x: stemX,
          y: baseH + stemH * 0.5,
          z: -shadeZ * 0.4,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );
      const armSpan = Math.max(40, Math.hypot(-stemX, shadeZ * 1.4));
      const armBar = makeBoxPart({
        w: 18,
        h: 18,
        d: armSpan,
        x: stemX * 0.5,
        y: stemTopY,
        z: shadeZ * 0.3,
        role: 'metal',
        materials,
        edges,
        subtleEdges: true,
        radiusMm: 6,
      });
      armBar.rotation.y = Math.atan2(-stemX, shadeZ * 1.4);
      g.add(armBar);

      // 柔光布艺锥筒灯罩 + 顶部金属收口顶帽
      const shadeBotY = Math.max(baseH + 200, h - shadeH - 16);
      g.add(
        makeLathePart({
          pointsMm: [
            [shadeBotR * 0.88, 0],
            [shadeBotR, 14],
            [shadeTopR, shadeH],
            [shadeTopR * 0.86, shadeH],
            [shadeBotR * 0.88, 0],
          ],
          radialSegments: 26,
          x: 0,
          y: shadeBotY,
          z: shadeZ,
          role: 'lightingDiffuser',
          materials,
          edges,
          subtleEdges: true,
          thresholdDeg: 42,
        })
      );
      g.add(
        makeCylinderPart({
          radiusTop: 18,
          radiusBottom: 22,
          height: 18,
          radialSegments: 14,
          x: 0,
          y: h - 9,
          z: shadeZ,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const topT = clamp(h * 0.08, 38, 62);
      const legH = Math.max(180, h - topT);
      const legW = clamp(w * 0.052, 65, 110);
      const legD = clamp(d * 0.7, 360, 640);
      const legX = w * 0.5 - clamp(w * 0.125, 160, 260);

      // 左右厚块面实木桌腿 + 下部实木穿带拉枨（底部严格在 y = 0）
      for (const sx of [-1, 1] as const) {
        g.add(
          makeBoxPart({
            w: legW,
            h: legH,
            d: legD,
            x: sx * legX,
            y: legH * 0.5,
            z: 0,
            role: 'furniture',
            materials,
            edges,
            radiusMm: 10,
          })
        );
      }
      g.add(
        makeBoxPart({
          w: Math.max(200, legX * 2 - legW),
          h: 48,
          d: 68,
          x: 0,
          y: clamp(legH * 0.28, 90, 190),
          z: 0,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      // 厚实整板茶桌面
      g.add(
        makeBoxPart({
          w,
          h: topT,
          d,
          x: 0,
          y: h - topT * 0.5,
          z: 0,
          role: 'woodLight',
          materials,
          edges,
          radiusMm: 14,
        })
      );

      // 嵌入式乌金石功夫茶盘槽板 + 茶壶白模点缀
      const trayW = clamp(w * 0.36, 420, 760);
      const trayD = clamp(d * 0.54, 300, 460);
      g.add(
        makeBoxPart({
          w: trayW,
          h: 10,
          d: trayD,
          x: -w * 0.08,
          y: h + 5,
          z: 0,
          role: 'furnitureAccent',
          materials,
          edges,
          subtleEdges: true,
          radiusMm: 8,
        })
      );
      g.add(
        makeLathePart({
          pointsMm: [
            [0, 0],
            [42, 0],
            [58, 38],
            [52, 74],
            [30, 88],
            [36, 102],
            [0, 106],
          ],
          radialSegments: 16,
          x: -w * 0.08 - trayW * 0.2,
          y: h + 10,
          z: -trayD * 0.14,
          role: 'metal',
          materials,
          edges,
          subtleEdges: true,
        })
      );

      return g;
    },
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
    build(ctx: AssetBuildContext): THREE.Group {
      const { width: w, depth: d, height: h } = ctx.size;
      const { materials } = ctx;
      const edges = ctx.showEdges !== false;
      const g = new THREE.Group();

      const cushionH = clamp(h * 0.22, 68, 96);
      const frameH = 34;
      const legH = Math.max(160, h - cushionH - frameH);
      const inset = 36;

      addFourLegs(g, w, d, legH, 32, inset, materials, {
        zOrigin: 'back',
        role: 'woodLight',
        round: true,
      });

      // 下层镂空换鞋格栅条（共 4 根）
      const rackY = clamp(legH * 0.42, 95, 145);
      const rackW = Math.max(200, w - inset * 2 - 20);
      const slatCount = 4;
      const rackSpan = Math.max(120, d - inset * 2 - 36);
      for (let i = 0; i < slatCount; i++) {
        const sz = inset + 18 + (rackSpan / (slatCount - 1)) * i;
        g.add(
          makeBoxPart({
            w: rackW,
            h: 16,
            d: 32,
            x: 0,
            y: rackY,
            z: sz,
            role: 'woodLight',
            materials,
            edges,
            subtleEdges: true,
          })
        );
      }

      // 坐垫下实木承托框 + 软包长坐垫
      g.add(
        makeBoxPart({
          w: w - inset * 1.4,
          h: frameH,
          d: d - inset * 1.2,
          x: 0,
          y: legH + frameH * 0.5,
          z: d * 0.5,
          role: 'woodLight',
          materials,
          edges,
        })
      );
      g.add(
        makeBoxPart({
          w,
          h: cushionH,
          d,
          x: 0,
          y: legH + frameH + cushionH * 0.5,
          z: d * 0.5,
          role: 'furnitureSoft',
          materials,
          edges,
          radiusMm: 24,
        })
      );

      return g;
    },
  },
];

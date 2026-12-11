import * as THREE from 'three';
import { clamp, mm } from './geometryUtils';
import { getOpeningDimensions, getWallGeometry } from './placementSolver';
import type {
  CompiledFloorPlan,
  OpeningSpec,
  StudioTheme,
  WallDisplayMode,
} from './types';
import type { ArchitectureBuildResult } from './wallBuilder';

export interface WallFootAoUniforms {
  uWallFootAoHeight: { value: number };
  uWallFootAoStrength: { value: number };
}

/**
 * 为墙体主材质注入「墙脚 0–220mm 垂直微 AO 压暗」（零额外 Draw Call、零几何开销）：
 * - 在世界 Y = 0..0.22m 高度区间平滑压暗墙脚漫反射与环境漫反射，无缝贴地消除积木漂浮感；
 * - 兼容透明玻璃墙与实墙模式，通过 `uWallFootAoStrength` 动态衰减，完整保留原有 clearcoat/sheen/双面阴影。
 */
export function applyWallFootMicroAoShader(
  wallMat: THREE.MeshPhysicalMaterial
): WallFootAoUniforms {
  const uniforms: WallFootAoUniforms = {
    uWallFootAoHeight: { value: 0.22 },
    uWallFootAoStrength: { value: 0.34 },
  };
  wallMat.userData.wallFootAoUniforms = uniforms;
  wallMat.customProgramCacheKey = () => 'wall_foot_micro_ao_v1';
  wallMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWallFootAoHeight = uniforms.uWallFootAoHeight;
    shader.uniforms.uWallFootAoStrength = uniforms.uWallFootAoStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vWallFootWorldY;`
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vec4 wallFootWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  wallFootWp = instanceMatrix * wallFootWp;
#endif
wallFootWp = modelMatrix * wallFootWp;
vWallFootWorldY = wallFootWp.y;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vWallFootWorldY;
uniform float uWallFootAoHeight;
uniform float uWallFootAoStrength;`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  float aoT = smoothstep( 0.0, max( 0.02, uWallFootAoHeight ), max( 0.0, vWallFootWorldY ) );
  float aoCurve = aoT * aoT * ( 3.0 - 2.0 * aoT );
  float wallFootAo = mix( 1.0 - clamp( uWallFootAoStrength, 0.0, 0.6 ), 1.0, aoCurve );
  reflectedLight.directDiffuse *= wallFootAo;
  reflectedLight.indirectDiffuse *= wallFootAo;
}`
      );
  };
  wallMat.needsUpdate = true;
  return uniforms;
}

// ============================================================================
// 合批接触阴影 & 墙脚地面微 AO 着色器（全屋仅 1 Draw Call！）
// ============================================================================

const CONTACT_SHADOW_VERT = /* glsl */ `
attribute vec4 aShadowParams;
varying vec2 vUv;
varying vec4 vShadowParams;

void main() {
  vUv = uv;
  vShadowParams = aShadowParams;
  vec4 mvPosition = vec4( position, 1.0 );
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const CONTACT_SHADOW_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vShadowParams;
uniform vec3 uShadowColor;
uniform float uGlobalOpacity;

void main() {
  float mode = vShadowParams.z;
  float weight = vShadowParams.y;
  float mask = 0.0;

  if ( mode > 0.5 ) {
    // mode = 1.0: 墙脚地面单侧渐变微 AO 条带（vUv.y = 0 紧贴墙根最暗 -> vUv.y = 1 外扩 220mm 平滑归零）
    float edgeFade = smoothstep( 0.0, 0.08, vUv.x ) * smoothstep( 1.0, 0.92, vUv.x );
    float distFade = pow( clamp( 1.0 - vUv.y, 0.0, 1.0 ), 2.25 );
    float tightCrease = exp( -vUv.y * 6.5 ) * 0.42;
    mask = ( distFade * 0.62 + tightCrease ) * edgeFade;
  } else {
    // mode = 0.0: 落地家具 / 车辆柔和圆角矩形 / 椭圆径向渐变接触阴影（紧致核心暗影 + 柔顺外羽化）
    vec2 p = vUv * 2.0 - 1.0;
    float cornerR = clamp( vShadowParams.x, 0.14, 0.98 );
    vec2 halfCore = vec2( 1.0 - cornerR );
    vec2 q = abs( p ) - halfCore;
    float sdf = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - cornerR;
    // sdf < 0 在阴影椭圆/圆角框内部；中心紧致咬合暗区 + 边界丝滑高斯羽化
    float outerPenumbra = smoothstep( 0.0, -0.46, sdf );
    float innerUmbra = smoothstep( -0.06, -0.64, sdf );
    float softRadial = exp( -max( 0.0, sdf + 0.44 ) * 3.8 );
    mask = clamp( outerPenumbra * 0.52 + innerUmbra * 0.54, 0.0, 1.0 ) * ( 0.78 + 0.22 * softRadial );
  }

  float alpha = clamp( mask * weight * uGlobalOpacity, 0.0, 0.86 );
  if ( alpha < 0.004 ) discard;
  gl_FragColor = vec4( uShadowColor, alpha );
}
`;

export function createArchitecturalContactShadowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CONTACT_SHADOW_VERT,
    fragmentShader: CONTACT_SHADOW_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    uniforms: {
      uShadowColor: { value: new THREE.Color(0x060709) },
      uGlobalOpacity: { value: 0.56 },
    },
  });
}

interface ShadowQuadBuffer {
  positions: number[];
  uvs: number[];
  params: number[];
  indices: number[];
}

function appendRotatedQuad(
  buf: ShadowQuadBuffer,
  cx: number,
  y: number,
  cz: number,
  width: number,
  depth: number,
  rotationY: number,
  cornerRadiusFrac: number,
  weight: number,
  mode: 0 | 1
): void {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const cosR = Math.cos(rotationY);
  const sinR = Math.sin(rotationY);

  const baseIdx = buf.positions.length / 3;
  // 本地四角: (-hw, -hd), (+hw, -hd), (+hw, +hd), (-hw, +hd)
  // Three.js rotation.y 映射: x' = x*cos + z*sin, z' = -x*sin + z*cos
  const corners: Array<[number, number, number, number]> = [
    [-hw, -hd, 0, 0],
    [hw, -hd, 1, 0],
    [hw, hd, 1, 1],
    [-hw, hd, 0, 1],
  ];

  for (const [lx, lz, u, v] of corners) {
    const wx = cx + lx * cosR + lz * sinR;
    const wz = cz - lx * sinR + lz * cosR;
    buf.positions.push(wx, y, wz);
    buf.uvs.push(u, v);
    buf.params.push(cornerRadiusFrac, weight, mode, 0);
  }
  buf.indices.push(baseIdx, baseIdx + 2, baseIdx + 1, baseIdx, baseIdx + 3, baseIdx + 2);
}

function finalizeShadowQuadGeometry(buf: ShadowQuadBuffer): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geo.setAttribute('aShadowParams', new THREE.Float32BufferAttribute(buf.params, 4));
  geo.setIndex(buf.indices);
  geo.computeBoundingSphere();
  return geo;
}

const SKIP_CONTACT_SHADOW_ASSET_IDS = new Set([
  'rug_rect',
  'rug_round',
  'car_sedan',
  'pergola_slatted',
  'ceiling_light',
  'pendant_light',
  'wifi_ceiling_ap',
]);

const ROUND_CONTACT_SHADOW_ASSET_IDS = new Set([
  'coffee_table_round_set',
  'side_table_round',
  'dining_table_round',
  'outdoor_table_round',
  'potted_plant',
  'indoor_planter',
  'courtyard_tree',
  'floor_lamp',
  'air_purifier',
  'toilet_standard',
  'bar_stool',
  'dining_chair',
  'office_chair',
  'armchair',
  'outdoor_armchair',
]);

function isPointInsideRug(
  xMm: number,
  yMm: number,
  rugs: Array<{ xMm: number; yMm: number; hw: number; hd: number; cosR: number; sinR: number }>
): boolean {
  for (const r of rugs) {
    const dx = xMm - r.xMm;
    const dy = yMm - r.yMm;
    const lx = dx * r.cosR - dy * r.sinR;
    const ly = dx * r.sinR + dy * r.cosR;
    if (Math.abs(lx) <= r.hw && Math.abs(ly) <= r.hd) return true;
  }
  return false;
}

/**
 * 构建全屋合批静态接触阴影几何体（墙脚 0–220mm 地面微 AO 条带 + 全屋落地家具柔和接触阴影 -> 合并为 1 个 Mesh / +1 Draw Call）
 */
function buildStaticContactShadowGeometry(compiled: CompiledFloorPlan): {
  geometry: THREE.BufferGeometry;
  wallStripCount: number;
  furnitureShadowCount: number;
} {
  const buf: ShadowQuadBuffer = {
    positions: [],
    uvs: [],
    params: [],
    indices: [],
  };

  const openingsByWall = new Map<string, OpeningSpec[]>();
  for (const op of compiled.spec.openings) {
    if (op.type === 'standard_window' || op.type === 'bay_window') continue;
    const list = openingsByWall.get(op.wallId) ?? [];
    list.push(op);
    openingsByWall.set(op.wallId, list);
  }

  let wallStripCount = 0;
  const aoStripDepthM = 0.22; // 严格对标 220mm 建筑墙脚微 AO 过渡带
  const wallAoY = 0.0026;

  // 1. 墙脚地面微 AO 条带（自动避让落地门洞与车库门，内墙双侧 + 外墙室内侧）
  for (const wall of compiled.spec.walls) {
    const geo = getWallGeometry(wall, compiled.standards);
    const visualThickMm =
      wall.type === 'exterior'
        ? Math.min(geo.thickness, 92)
        : Math.min(geo.thickness, wall.type === 'half' ? 88 : 60);
    const origHalfMm = geo.thickness * 0.5;
    const zCenterMm = wall.type === 'exterior' ? origHalfMm - visualThickMm * 0.5 : 0;

    // 计算当前墙段扣除落地门洞后的实墙子区间
    const cutters = (openingsByWall.get(wall.id) ?? [])
      .map((op) => {
        const d = getOpeningDimensions(op, compiled.standards);
        if (d.sillHeight > 80) return null;
        return [
          Math.max(0, op.offsetAlongWall - d.width * 0.5),
          Math.min(geo.length, op.offsetAlongWall + d.width * 0.5),
        ] as [number, number];
      })
      .filter((seg): seg is [number, number] => seg !== null && seg[1] > seg[0] + 20)
      .sort((a, b) => a[0] - b[0]);

    const intervals: Array<[number, number]> = [];
    let cursor = 0;
    for (const [c0, c1] of cutters) {
      if (c0 > cursor + 60) intervals.push([cursor, c0]);
      cursor = Math.max(cursor, c1);
    }
    if (geo.length > cursor + 60) intervals.push([cursor, geo.length]);

    // 外墙仅向室内侧 (+normalRight) 投影；内墙向两侧投影
    const sideSigns: Array<-1 | 1> = wall.type === 'exterior' ? [1] : [-1, 1];
    const startX = mm(wall.start[0]);
    const startZ = mm(wall.start[1]);

    for (const [s0, s1] of intervals) {
      const segLenM = mm(s1 - s0);
      if (segLenM < 0.08) continue;
      const midS = mm((s0 + s1) * 0.5);
      const midX = startX + geo.tx * midS;
      const midZ = startZ + geo.ty * midS;

      for (const side of sideSigns) {
        const faceOffsetM = mm(zCenterMm + side * (visualThickMm * 0.5));
        const stripCenterOffsetM = faceOffsetM + side * (aoStripDepthM * 0.5);
        const cx = midX + geo.normalRight[0] * stripCenterOffsetM;
        const cz = midZ + geo.normalRight[1] * stripCenterOffsetM;
        // vUv.y = 0 在 -hd 端（紧贴墙面），vUv.y = 1 在 +hd 端（向房间外扩 220mm）
        // 当 side === 1 时局部 +Z 即 normalRight，所以 -hd 紧贴墙面；side === -1 时旋转 180° 令局部 +Z 指向 -normalRight
        const rotY = side === 1 ? geo.rotationY : geo.rotationY + Math.PI;
        appendRotatedQuad(
          buf,
          cx,
          wallAoY,
          cz,
          segLenM,
          aoStripDepthM,
          rotY,
          0,
          wall.type === 'half' ? 0.52 : 0.64,
          1
        );
        wallStripCount += 1;
      }
    }
  }

  // 2. 收集地毯范围，使沙发/茶几等地毯上家具的接触阴影优雅落在毯面上（不埋在地毯下！）
  const rugs = compiled.resolvedItems
    .filter((it) => it.asset.id === 'rug_rect' || it.asset.id === 'rug_round')
    .map((it) => ({
      xMm: it.xMm,
      yMm: it.yMm,
      hw: it.size.width * 0.52,
      hd: it.size.depth * 0.52,
      cosR: Math.cos(it.rotationRad),
      sinR: Math.sin(it.rotationRad),
    }));

  // 3. 全屋落地家具 / 柜体 / 卫浴 / 家电柔和接触阴影
  let furnitureShadowCount = 0;
  for (const item of compiled.resolvedItems) {
    if (SKIP_CONTACT_SHADOW_ASSET_IDS.has(item.asset.id)) continue;
    if (item.asset.mountType === 'ceiling') continue;
    if (item.asset.mountType === 'wall' && item.elevationMm > 140) continue;
    if (item.elevationMm > 260) continue;
    if (item.size.width < 120 || item.size.depth < 120) continue;

    const wM = mm(item.size.width);
    const dM = mm(item.size.depth);
    const isRound = ROUND_CONTACT_SHADOW_ASSET_IDS.has(item.asset.id);
    const padX = clamp(wM * 0.14, 0.11, 0.26);
    const padZ = clamp(dM * 0.14, 0.11, 0.26);
    const onRug = isPointInsideRug(item.xMm, item.yMm, rugs);
    const shadowY = onRug ? 0.0165 : 0.0038;

    // 悬空电视柜/落地大沙发/床体分层阴影权重
    const weight =
      item.elevationMm > 80
        ? 0.62
        : item.asset.category === 'living' || item.asset.category === 'bedroom'
          ? 0.86
          : 0.76;

    appendRotatedQuad(
      buf,
      mm(item.xMm),
      shadowY,
      mm(item.yMm),
      wM + padX * 2,
      dM + padZ * 2,
      item.rotationRad,
      isRound ? 0.92 : 0.36,
      weight,
      0
    );
    furnitureShadowCount += 1;
  }

  return {
    geometry: finalizeShadowQuadGeometry(buf),
    wallStripCount,
    furnitureShadowCount,
  };
}

/**
 * 构建全屋合批「墙体剖切顶面极细建筑轮廓线」（Hairline Architectural Section Rim）：
 * - 遍历每面墙的 fullGroup 实体几何体，用 EdgesGeometry(geo, 35) 精准提取位于墙顶剖切面（y ≈ fullHeight）的水平外廓线；
 * - 全部合并为 1 个 `LineSegments`（仅增 +1 Draw Call！），无内部斜线杂乱，日夜主题自动切换发丝高光/细墨线。
 */
function buildWallSectionHairlineRimGeometry(
  architecture: ArchitectureBuildResult
): {
  geometry: THREE.BufferGeometry;
  segmentCount: number;
} {
  architecture.group.updateMatrixWorld(true);
  const positions: number[] = [];
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const yLift = 0.0028;

  for (const wh of architecture.wallHandles) {
    const topYM = mm(wh.fullHeightMm);
    const tol = 0.012;
    wh.fullGroup.updateMatrixWorld(true);

    wh.fullGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      // 跳过门窗洞口框扇，仅描建筑结构墙体顶面剖切边缘
      let p: THREE.Object3D | null = obj.parent;
      while (p && p !== wh.fullGroup) {
        if (p.userData?.openingsGroup === true) return;
        p = p.parent;
      }

      const edgesGeo = new THREE.EdgesGeometry(obj.geometry, 35);
      const posAttr = edgesGeo.getAttribute('position');
      if (posAttr) {
        for (let i = 0; i + 1 < posAttr.count; i += 2) {
          vA.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld);
          vB.fromBufferAttribute(posAttr, i + 1).applyMatrix4(obj.matrixWorld);
          if (Math.abs(vA.y - topYM) <= tol && Math.abs(vB.y - topYM) <= tol) {
            positions.push(vA.x, vA.y + yLift, vA.z, vB.x, vB.y + yLift, vB.z);
          }
        }
      }
      edgesGeo.dispose();
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeBoundingSphere();
  return {
    geometry: geo,
    segmentCount: positions.length / 6,
  };
}

export interface ArchitecturalPolishStats {
  staticContactMeshCount: number;
  wallFootAoStripCount: number;
  furnitureContactShadowCount: number;
  vehicleContactShadowCount: number;
  hairlineRimLineCount: number;
  hairlineRimSegmentCount: number;
}

export interface ArchitecturalPolishController {
  root: THREE.Group;
  contactShadowMesh: THREE.Mesh;
  hairlineRimLines: THREE.LineSegments;
  vehicleShadowMesh: THREE.InstancedMesh | null;
  updateTheme: (theme: StudioTheme) => void;
  setWallMode: (mode: WallDisplayMode) => void;
  setMorphState: (wallScaleY: number, contactOpacityFactor: number) => void;
  syncVehicleShadow: (
    itemId: string,
    worldX: number,
    worldZ: number,
    rotationY: number,
    visible?: boolean
  ) => void;
  getStats: () => ArchitecturalPolishStats;
  dispose: () => void;
}

interface PolishThemeStyle {
  shadowColor: number;
  shadowOpacity: number;
  rimColor: number;
  rimOpacity: number;
}

const POLISH_THEME_STYLES: Record<StudioTheme, PolishThemeStyle> = {
  night: {
    shadowColor: 0x040508,
    shadowOpacity: 0.68,
    rimColor: 0xe3d4be, // 暗夜淡香槟银灰发丝切边高光
    rimOpacity: 0.6,
  },
  mist: {
    shadowColor: 0x1c1b19,
    shadowOpacity: 0.46,
    rimColor: 0x5c5852, // 晨曦深暖灰细墨线
    rimOpacity: 0.46,
  },
  sunny: {
    shadowColor: 0x191816,
    shadowOpacity: 0.5,
    rimColor: 0x4b4741, // 日间建筑精工细墨线
    rimOpacity: 0.52,
  },
  sunset: {
    shadowColor: 0x140f0c,
    shadowOpacity: 0.56,
    rimColor: 0xf4d8b0, // 黄昏暖香槟金轮廓高光
    rimOpacity: 0.6,
  },
};

export function createArchitecturalPolishController(
  compiled: CompiledFloorPlan,
  architecture: ArchitectureBuildResult,
  initialTheme: StudioTheme = 'night'
): ArchitecturalPolishController {
  const root = new THREE.Group();
  root.name = 'architectural_polish_root';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];

  // 1. 全屋合批接触阴影与墙脚微 AO（1 Draw Call）
  const contactMat = createArchitecturalContactShadowMaterial();
  ownedMats.push(contactMat);
  const staticBuilt = buildStaticContactShadowGeometry(compiled);
  ownedGeos.push(staticBuilt.geometry);

  const contactShadowMesh = new THREE.Mesh(staticBuilt.geometry, contactMat);
  contactShadowMesh.name = 'architectural_contact_shadows_batch';
  contactShadowMesh.castShadow = false;
  contactShadowMesh.receiveShadow = false;
  contactShadowMesh.renderOrder = 1;
  contactShadowMesh.frustumCulled = false;
  root.add(contactShadowMesh);

  // 2. 动态车辆合批接触阴影（有车时仅 1 个 InstancedMesh / +1 Draw Call，随 syncVehicleStates 实时同步）
  const carItems = compiled.resolvedItems.filter((it) => it.asset.id === 'car_sedan');
  const vehicleIndexById = new Map<string, { idx: number; scaleX: number; scaleZ: number }>();
  let vehicleShadowMesh: THREE.InstancedMesh | null = null;
  const dummyObj = new THREE.Object3D();

  if (carItems.length > 0) {
    const unitBuf: ShadowQuadBuffer = { positions: [], uvs: [], params: [], indices: [] };
    appendRotatedQuad(unitBuf, 0, 0, 0, 1, 1, 0, 0.44, 0.94, 0);
    const unitCarShadowGeo = finalizeShadowQuadGeometry(unitBuf);
    ownedGeos.push(unitCarShadowGeo);

    vehicleShadowMesh = new THREE.InstancedMesh(unitCarShadowGeo, contactMat, carItems.length);
    vehicleShadowMesh.name = 'vehicle_contact_shadows_batch';
    vehicleShadowMesh.castShadow = false;
    vehicleShadowMesh.receiveShadow = false;
    vehicleShadowMesh.renderOrder = 1;
    vehicleShadowMesh.frustumCulled = false;

    carItems.forEach((car, idx) => {
      const scaleX = mm(car.size.width) + 0.46;
      const scaleZ = mm(car.size.depth) + 0.56;
      vehicleIndexById.set(car.spec.id, { idx, scaleX, scaleZ });
      dummyObj.position.set(mm(car.xMm), 0.005, mm(car.yMm));
      dummyObj.rotation.set(0, car.rotationRad, 0);
      dummyObj.scale.set(scaleX, 1, scaleZ);
      dummyObj.updateMatrix();
      vehicleShadowMesh!.setMatrixAt(idx, dummyObj.matrix);
    });
    vehicleShadowMesh.instanceMatrix.needsUpdate = true;
    root.add(vehicleShadowMesh);
  }

  // 3. 墙体剖切顶面极细建筑轮廓线（1 LineSegments / +1 Draw Call）
  const rimBuilt = buildWallSectionHairlineRimGeometry(architecture);
  ownedGeos.push(rimBuilt.geometry);
  const rimMat = new THREE.LineBasicMaterial({
    color: POLISH_THEME_STYLES[initialTheme].rimColor,
    transparent: true,
    opacity: POLISH_THEME_STYLES[initialTheme].rimOpacity,
    depthWrite: false,
  });
  ownedMats.push(rimMat);

  const hairlineRimLines = new THREE.LineSegments(rimBuilt.geometry, rimMat);
  hairlineRimLines.name = 'wall_section_hairline_rim';
  hairlineRimLines.renderOrder = 4;
  hairlineRimLines.frustumCulled = false;
  root.add(hairlineRimLines);

  let currentTheme: StudioTheme = initialTheme;
  let currentWallMode: WallDisplayMode = 'full';
  let currentContactOpacityFactor = 1;
  let currentWallScaleY = 1;

  const applyThemeAndMorph = () => {
    const style = POLISH_THEME_STYLES[currentTheme];
    contactMat.uniforms.uShadowColor.value.setHex(style.shadowColor);
    contactMat.uniforms.uGlobalOpacity.value =
      style.shadowOpacity * clamp(currentContactOpacityFactor, 0, 1);

    const contactsVisible = currentContactOpacityFactor > 0.01;
    contactShadowMesh.visible = contactsVisible;
    if (vehicleShadowMesh) {
      vehicleShadowMesh.visible = contactsVisible;
    }

    rimMat.color.setHex(style.rimColor);
    const rimVisible = currentWallMode === 'full' && currentWallScaleY > 0.06;
    hairlineRimLines.visible = rimVisible;
    hairlineRimLines.scale.set(1, Math.max(0.001, currentWallScaleY), 1);
    rimMat.opacity = style.rimOpacity * clamp((currentWallScaleY - 0.06) / 0.35, 0, 1);
  };

  applyThemeAndMorph();

  return {
    root,
    contactShadowMesh,
    hairlineRimLines,
    vehicleShadowMesh,
    updateTheme(theme: StudioTheme) {
      if (theme === currentTheme) return;
      currentTheme = theme;
      applyThemeAndMorph();
    },
    setWallMode(mode: WallDisplayMode) {
      if (mode === currentWallMode) return;
      currentWallMode = mode;
      applyThemeAndMorph();
    },
    setMorphState(wallScaleY: number, contactOpacityFactor: number) {
      const nextWallY = clamp(wallScaleY, 0, 1);
      const nextContactOp = clamp(contactOpacityFactor, 0, 1);
      if (
        Math.abs(nextWallY - currentWallScaleY) < 0.002 &&
        Math.abs(nextContactOp - currentContactOpacityFactor) < 0.002
      ) {
        return;
      }
      currentWallScaleY = nextWallY;
      currentContactOpacityFactor = nextContactOp;
      applyThemeAndMorph();
    },
    syncVehicleShadow(itemId, worldX, worldZ, rotationY, visible = true) {
      if (!vehicleShadowMesh) return;
      const meta = vehicleIndexById.get(itemId);
      if (!meta) return;
      dummyObj.position.set(worldX, 0.005, worldZ);
      dummyObj.rotation.set(0, rotationY, 0);
      if (visible) {
        dummyObj.scale.set(meta.scaleX, 1, meta.scaleZ);
      } else {
        dummyObj.scale.set(0.0001, 0.0001, 0.0001);
      }
      dummyObj.updateMatrix();
      vehicleShadowMesh.setMatrixAt(meta.idx, dummyObj.matrix);
      vehicleShadowMesh.instanceMatrix.needsUpdate = true;
    },
    getStats(): ArchitecturalPolishStats {
      return {
        staticContactMeshCount: 1,
        wallFootAoStripCount: staticBuilt.wallStripCount,
        furnitureContactShadowCount: staticBuilt.furnitureShadowCount,
        vehicleContactShadowCount: carItems.length,
        hairlineRimLineCount: 1,
        hairlineRimSegmentCount: rimBuilt.segmentCount,
      };
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      ownedGeos.length = 0;
      ownedMats.length = 0;
      root.clear();
    },
  };
}

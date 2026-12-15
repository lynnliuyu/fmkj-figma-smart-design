import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mm } from '../core/geometryUtils';
import {
  facingToRotationY,
  getOpeningDimensions,
  type WallGeometryInfo,
} from '../core/placementSolver';
import type { CompiledFloorPlan, RoomSpec, StudioTheme, Vec2Mm, WallSpec } from '../core/types';
import type { SmartHomeState } from './smartHomeTypes';

/** 室内侧高定主布帘最小水平分段数（满足 >= 44 段平滑 S 形蛇形垂坠几何） */
export const SERPENTINE_MAIN_HORIZONTAL_SEGMENTS = 56;
/** 靠窗侧柔光白纱帘水平分段数（>= 44 段轻盈半透竖褶） */
export const SERPENTINE_SHEER_HORIZONTAL_SEGMENTS = 48;
/** 蛇形垂坠垂直细分段数（顶部定型褶头 + 中段饱满垂感 + 底部自然微摆） */
export const SERPENTINE_VERTICAL_SEGMENTS = 10;
/** 主布帘拉开堆叠时 Z 轴最大增厚倍率（1.0 -> 1.82，模拟真实织物收拢堆叠厚度） */
export const CURTAIN_Z_GATHER_THICKEN_MAX = 0.82;

export interface SerpentineDrapeOptions {
  xStart: number;
  xEnd: number;
  heightM: number;
  horizontalSteps?: number;
  verticalSteps?: number;
  waveAmplitudeM?: number;
  wavePitchM?: number;
  phaseOffset?: number;
  headingHeightRatio?: number;
}

/**
 * 构建高密度平滑 S 形蛇形垂坠窗帘几何：
 * - 水平分段 >= 44，带二次谐波圆润弧度与轻微 X 向波谷收束，形成真实圆润圆柱状蛇形褶；
 * - 垂直 10 段划分顶部定型褶头（90%–100% 紧致贴轨）、中段饱满垂坠（8%–90%）与底部微重垂摆；
 * - 全光滑索引法线（`computeVertexNormals()`），在暗夜低光下柔和受光、零锯齿纸片感。
 */
export function buildSerpentineDrapeGeometry(opts: SerpentineDrapeOptions): THREE.BufferGeometry {
  const hSteps = Math.max(44, Math.floor(opts.horizontalSteps ?? SERPENTINE_MAIN_HORIZONTAL_SEGMENTS));
  const vSteps = Math.max(4, Math.floor(opts.verticalSteps ?? SERPENTINE_VERTICAL_SEGMENTS));
  const h = Math.max(0.12, opts.heightM);
  const span = Math.abs(opts.xEnd - opts.xStart);
  const dir = opts.xEnd >= opts.xStart ? 1 : -1;
  const amp = opts.waveAmplitudeM ?? 0.042;
  const pitch = Math.max(0.06, opts.wavePitchM ?? 0.145);
  const phase = opts.phaseOffset ?? 0;
  const headingRatio = clamp(opts.headingHeightRatio ?? 0.085, 0.04, 0.18);

  // 确保整幅帘体拥有自然均衡的完整 S 波数量，收边整齐贴墙/中缝
  const fullWaves = Math.max(4.5, Math.round(span / pitch) + 0.5);
  const omega = fullWaves * Math.PI * 2;

  const cols = hSteps + 1;
  const rows = vSteps + 1;
  const vertCount = cols * rows;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let r = 0; r <= vSteps; r++) {
    const v = r / vSteps; // 0 = 底部下摆, 1 = 顶部挂轨定型褶头
    const y = v * h;

    // 顶部定型褶头收紧贴合滑车，中段至下摆逐渐释放饱满垂坠弧度
    const headingBlend = v > 1 - headingRatio ? (v - (1 - headingRatio)) / headingRatio : 0;
    const verticalFullness =
      headingBlend > 0
        ? 1.0 - headingBlend * 0.24
        : 1.0 + (1.0 - v) * 0.12;
    // 下摆保持利落平齐垂坠，仅保留极细微柔和波幅（杜绝锯齿与参差悬空感）
    const hemOrganic = (1.0 - Math.min(1, v * 3.0)) * 0.0012;

    for (let c = 0; c <= hSteps; c++) {
      const u = c / hSteps;
      const theta = u * omega + phase;
      const baseX = opts.xStart + (opts.xEnd - opts.xStart) * u;

      // 柔圆 S 形波（基础正弦 + 轻微三阶圆化谐波，彻底消除折线锯齿感）
      const sWave = Math.sin(theta) - 0.11 * Math.sin(theta * 3);
      // 真实织物沿波谷轻微 X 向回缩形成圆润筒形褶皱，两端归零保持边界齐整
      const edgeTaper = Math.sin(u * Math.PI);
      const xBunch = -dir * Math.sin(theta * 2) * amp * 0.16 * edgeTaper * (1 - headingBlend * 0.45);
      // 顶部定型褶头处极轻微回凹折痕强化精装工艺细节
      const headerTuck = headingBlend > 0 ? Math.sin(headingBlend * Math.PI) * -0.005 : 0;

      const x = baseX + xBunch;
      const z =
        sWave * amp * verticalFullness +
        Math.sin(u * Math.PI * 3.1 + phase * 0.5) * hemOrganic +
        headerTuck;

      const vi = r * cols + c;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;
      uvs[vi * 2] = u * Math.max(1, fullWaves * 0.6);
      uvs[vi * 2 + 1] = v;
    }
  }

  for (let r = 0; r < vSteps; r++) {
    for (let c = 0; c < hSteps; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 构建现代精装顶装嵌入式极简双轨几何（合并为单一 BufferGeometry，零额外 Draw Call）：
 * - 室内侧主布帘暗轨（frontTrackZ）+ 靠窗侧白纱暗轨（sheerTrackZ）；
 * - 顶部极简嵌入式铝合金收口盒面板与隐藏安装托片（彻底告别老式细圆管罗马杆 + 圆球头）。
 */
export function buildDualCurtainTrackGeometry(
  trackWidthM: number,
  mainTrackZ: number,
  sheerTrackZ: number,
  wallFaceZ?: number
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const w = Math.max(0.4, trackWidthM);
  const trackH = 0.017;
  const trackD = 0.022;

  const pushBox = (bw: number, bh: number, bd: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(bw, bh, bd);
    g.translate(x, y, z);
    parts.push(g);
  };

  // 1. 室内侧主帘静音方轨 + 靠窗侧纱帘静音方轨
  pushBox(w, trackH, trackD, 0, 0, mainTrackZ);
  pushBox(w, trackH, trackD * 0.9, 0, 0, sheerTrackZ);

  // 2. 顶部极简嵌入式双轨收口顶板（将双轨整合为现代精装盒式结构）
  const midZ = (mainTrackZ + sheerTrackZ) * 0.5;
  const housingD = Math.abs(mainTrackZ - sheerTrackZ) + trackD + 0.018;
  pushBox(w + 0.016, 0.012, housingD, 0, trackH * 0.5 + 0.006, midZ);

  // 3. 左右极简方正铝合金封口端盖
  for (const sx of [-1, 1] as const) {
    pushBox(0.01, trackH + 0.012, housingD, sx * (w * 0.5 + 0.005), 0.004, midZ);
  }

  // 4. 若给定墙面位置，补齐极简隐形安装码（避免悬空，同时绝无突兀大支架）
  if (typeof wallFaceZ === 'number') {
    const rearEdgeZ = Math.min(mainTrackZ, sheerTrackZ) - trackD * 0.5;
    const bridgeD = rearEdgeZ - wallFaceZ;
    if (bridgeD > 0.004) {
      const clipPositions = w > 2.2 ? [-w * 0.42, 0, w * 0.42] : [-w * 0.38, w * 0.38];
      for (const cx of clipPositions) {
        pushBox(0.016, 0.014, bridgeD + 0.01, cx, trackH * 0.45, wallFaceZ + bridgeD * 0.5);
      }
    }
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    return new THREE.BoxGeometry(w, trackH, housingD);
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 构建侧置极简静音窗帘电机盒几何（哑光深灰/香槟金属立式机身 + 顶部驱动传动颈，单 Mesh 零膨胀）
 */
export function buildCurtainMotorBoxGeometry(heightM = 0.21): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const h = Math.max(0.14, heightM);

  // 顶部与轨道啮合的传动头座
  const neck = new THREE.BoxGeometry(0.044, 0.032, 0.046);
  neck.translate(0, -0.014, 0);
  parts.push(neck);

  // 极简立式静音圆角金属机身（八角细倒角圆柱体模拟精致哑光铝壳）
  const body = new THREE.CylinderGeometry(0.021, 0.021, h - 0.036, 16);
  body.translate(0, -0.03 - (h - 0.036) * 0.5, 0);
  parts.push(body);

  // 底部收口电源尾帽
  const cap = new THREE.CylinderGeometry(0.019, 0.016, 0.014, 16);
  cap.translate(0, -h + 0.002, 0);
  parts.push(cap);

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    return new THREE.BoxGeometry(0.042, h, 0.042);
  }
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * 创建细腻织物垂纹程序化凹凸/粗糙度贴图（仅在浏览器端生成，Node/Vitest 下安全返回 null）
 */
export function createCurtainWeaveTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#dcdad6';
  ctx.fillRect(0, 0, 64, 64);

  // 细腻经纬亚麻微绒竖纹
  for (let x = 0; x < 64; x += 2) {
    const shade = 212 + Math.round(Math.sin(x * 0.9) * 10 + ((x * 7) % 9) - 4);
    ctx.fillStyle = `rgb(${shade},${shade - 1},${shade - 3})`;
    ctx.fillRect(x, 0, 1, 64);
  }
  for (let y = 0; y < 64; y += 3) {
    const alpha = 0.05 + ((y * 13) % 7) * 0.008;
    ctx.fillStyle = `rgba(38, 34, 30, ${alpha.toFixed(3)})`;
    ctx.fillRect(0, y, 64, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface LuxuryCurtainPalette {
  mainColor: number;
  sheenColor: number;
  sheerColor: number;
  sheerOpacity: number;
}

// 调柔暗夜窗帘明度：采用温润浅驼暖灰亚麻，闭合影院/睡眠模式下依然展现柔软垂褶，不变成死黑幕墙
const CURTAIN_PAL_MASTER_NIGHT: LuxuryCurtainPalette = { mainColor: 0x8a8176, sheenColor: 0xc5bbb0, sheerColor: 0xe6ecf6, sheerOpacity: 0.42 };
const CURTAIN_PAL_MASTER_SUNSET: LuxuryCurtainPalette = { mainColor: 0x877e73, sheenColor: 0xbaaE9f, sheerColor: 0xf4ece0, sheerOpacity: 0.44 };
const CURTAIN_PAL_MASTER_DAY: LuxuryCurtainPalette = { mainColor: 0xa39b90, sheenColor: 0xd0c8bc, sheerColor: 0xf5f2ec, sheerOpacity: 0.48 };
const CURTAIN_PAL_BED_NIGHT: LuxuryCurtainPalette = { mainColor: 0x6d6962, sheenColor: 0xa49e94, sheerColor: 0xdde5f0, sheerOpacity: 0.4 };
const CURTAIN_PAL_BED_SUNSET: LuxuryCurtainPalette = { mainColor: 0x8e877e, sheenColor: 0xbfb8ae, sheerColor: 0xf0eae0, sheerOpacity: 0.42 };
const CURTAIN_PAL_BED_DAY: LuxuryCurtainPalette = { mainColor: 0xb7b2aa, sheenColor: 0xd9d5ce, sheerColor: 0xf3f4f0, sheerOpacity: 0.46 };
const CURTAIN_PAL_PUB_NIGHT: LuxuryCurtainPalette = { mainColor: 0x766c61, sheenColor: 0xae9f8f, sheerColor: 0xe2e8f2, sheerOpacity: 0.41 };
const CURTAIN_PAL_PUB_SUNSET: LuxuryCurtainPalette = { mainColor: 0xa59889, sheenColor: 0xd4c3ae, sheerColor: 0xf7ebd9, sheerOpacity: 0.44 };
const CURTAIN_PAL_PUB_DAY: LuxuryCurtainPalette = { mainColor: 0xd1c8bc, sheenColor: 0xebe4da, sheerColor: 0xf4f2ec, sheerOpacity: 0.48 };

/**
 * 高定低饱和暖灰/燕麦织物色阶（彻底告别惨白塑料感 0xeae7e1，暗夜下温润克制受光）
 */
export function resolveCurtainFabricPalette(roomType: string, theme: StudioTheme): LuxuryCurtainPalette {
  const isNight = theme === 'night';
  const isSunset = theme === 'sunset';
  if (roomType === 'master_bedroom') {
    return isNight ? CURTAIN_PAL_MASTER_NIGHT : isSunset ? CURTAIN_PAL_MASTER_SUNSET : CURTAIN_PAL_MASTER_DAY;
  }
  if (roomType === 'bedroom' || roomType === 'study') {
    return isNight ? CURTAIN_PAL_BED_NIGHT : isSunset ? CURTAIN_PAL_BED_SUNSET : CURTAIN_PAL_BED_DAY;
  }
  return isNight ? CURTAIN_PAL_PUB_NIGHT : isSunset ? CURTAIN_PAL_PUB_SUNSET : CURTAIN_PAL_PUB_DAY;
}

export interface CurtainKinematicsResult {
  mainScaleX: number;
  mainScaleZ: number;
  mainZOffsetM: number;
  sheerScaleX: number;
  sheerScaleZ: number;
  sheerZOffsetM: number;
  swayRad: number;
}

/**
 * 计算高定双层蛇形窗帘自然物理收拢开合运动学参数：
 * - 拉开时主布帘水平收拢至两侧自然帘堆（1.0 -> 0.20），同步沿 Z 轴柔和增厚至 1.82x 模拟真实织物堆叠；
 * - 靠窗侧白纱帘错峰轻盈收拢（30% 后开始柔和向两侧收起，保留层次感与朦胧采光）；
 * - Z 向中心向室内微移，保证增厚堆叠永不穿入后侧白纱或窗框。
 */
export function computeSerpentineCurtainKinematics(
  openFracRaw: number,
  mainAmplitudeM: number,
  sheerAmplitudeM: number,
  elapsedSec = 0,
  motionVelocity = 0,
  out?: CurtainKinematicsResult
): CurtainKinematicsResult {
  const openFrac = clamp(openFracRaw, 0, 1);
  // 室内侧主帘先拉开
  const mainOpen = clamp(openFrac * 1.04, 0, 1);
  const mainScaleX = 1.0 - mainOpen * 0.8; // 1.0 -> 0.20（饱满自然帘堆，不压扁成纸条）
  const mainScaleZ = 1.0 + Math.pow(mainOpen, 0.85) * CURTAIN_Z_GATHER_THICKEN_MAX; // 1.0 -> 1.82
  const mainZOffsetM = (mainScaleZ - 1.0) * mainAmplitudeM * 0.72;

  // 靠窗侧柔光白纱错峰拉开（0..0.30 保持完整纱幕滤光，0.30..1.00 轻柔向两侧收拢至 0.28）
  const sheerOpen = clamp((openFrac - 0.28) / 0.72, 0, 1);
  const sheerScaleX = 1.0 - sheerOpen * 0.72;
  const sheerScaleZ = 1.0 + Math.pow(sheerOpen, 0.9) * 0.55;
  const sheerZOffsetM = (sheerScaleZ - 1.0) * sheerAmplitudeM * 0.65;

  // 开合过程中的自然垂感轻摆（静止时回归近乎零振幅，极微弱呼吸感）
  const activeVel = clamp(Math.abs(motionVelocity), 0, 1);
  const swayAmp = 0.0012 + activeVel * 0.011;
  const swayRad = Math.sin(elapsedSec * 1.65) * swayAmp;

  if (out) {
    out.mainScaleX = mainScaleX;
    out.mainScaleZ = mainScaleZ;
    out.mainZOffsetM = mainZOffsetM;
    out.sheerScaleX = sheerScaleX;
    out.sheerScaleZ = sheerScaleZ;
    out.sheerZOffsetM = sheerZOffsetM;
    out.swayRad = swayRad;
    return out;
  }
  return { mainScaleX, mainScaleZ, mainZOffsetM, sheerScaleX, sheerScaleZ, sheerZOffsetM, swayRad };
}

// ============================================================================
// 住宅空间高定双层蛇形窗帘子系统（从 smartEffects3D.ts 抽离以减负主控制器）
// ============================================================================

export interface CurtainScalarTrack {
  from: number;
  to: number;
  current: number;
  elapsed: number;
  duration: number;
}

export interface ResidentialCurtainRig {
  openingId: string;
  wallId: string;
  roomType: string;
  rootGroup: THREE.Group;
  rodGroup: THREE.Group;
  wingsGroup: THREE.Group;
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
  sheerLeftPivot: THREE.Group;
  sheerRightPivot: THREE.Group;
  drapeMat: THREE.MeshPhysicalMaterial;
  sheerMat: THREE.MeshStandardMaterial;
  mainBaseZ: number;
  sheerBaseZ: number;
  mainAmplitudeM: number;
  sheerAmplitudeM: number;
  moonlightMesh: THREE.Mesh | null;
  moonlightMat: THREE.MeshBasicMaterial | null;
  bottomYmm: number;
  fullHeightMm: number;
  openTrack: CurtainScalarTrack;
  currentOpenPercent: number;
  currentMoonOpacity: number;
}

export interface ResidentialCurtainSubsystem {
  curtainsGroup: THREE.Group;
  curtainRigs: ResidentialCurtainRig[];
  curtainRigByOpeningId: Map<string, ResidentialCurtainRig>;
  setFirstPersonMode: (active: boolean) => void;
  trackMat: THREE.MeshStandardMaterial;
  motorMat: THREE.MeshStandardMaterial;
  update: (params: {
    state: SmartHomeState;
    dtSec: number;
    elapsedSec: number;
    theme: StudioTheme;
    cutWallIds: Set<string>;
    cutHeightMm: number;
    lerpSmooth: number;
    isFirstFrame: boolean;
    hasActiveSolarBeam: boolean;
    curtainTransitionDurationSec: number;
    stepTrack: (
      track: CurtainScalarTrack,
      target: number,
      dtSec: number,
      durationSec: number,
      snap: boolean
    ) => number;
  }) => void;
  dispose: () => void;
}

export interface CreateResidentialCurtainSubsystemOptions {
  compiled: CompiledFloorPlan;
  wallMap: ReadonlyMap<string, WallSpec>;
  wallGeoMap: ReadonlyMap<string, WallGeometryInfo>;
  boundsCenter: Vec2Mm;
  moonlightTex: THREE.Texture | null;
  curtainTransitionDurationSec: number;
  resolveWallInteriorSide: (
    wallGeo: WallGeometryInfo,
    wx: number,
    wy: number,
    rooms: RoomSpec[],
    boundsCenter: Vec2Mm
  ) => { inwardNormal: Vec2Mm; interiorRoom: RoomSpec | undefined };
  getRoomCeilingHeightMm: (room: RoomSpec | undefined, compiled: CompiledFloorPlan) => number;
  makeSmartGroup: (
    name: string,
    kind: 'curtain',
    entityId: string,
    pos: [number, number, number],
    rotY: number,
    extraUserData?: Record<string, unknown>
  ) => THREE.Group;
}

export function createResidentialCurtainSubsystem(
  opts: CreateResidentialCurtainSubsystemOptions
): ResidentialCurtainSubsystem {
  const {
    compiled,
    wallMap,
    wallGeoMap,
    boundsCenter,
    moonlightTex,
    curtainTransitionDurationSec,
    resolveWallInteriorSide,
    getRoomCeilingHeightMm,
    makeSmartGroup,
  } = opts;
  const standards = compiled.standards;

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (ownedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (ownedMats.push(m), m);

  const weaveTex = createCurtainWeaveTexture();
  if (weaveTex) ownedTexs.push(weaveTex);

  // 现代精装嵌入式哑光深灰/香槟金属双轨材质与静音电机盒材质
  const dualTrackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x524d47,
      roughness: 0.36,
      metalness: 0.62,
    })
  );
  const motorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3a3734,
      roughness: 0.34,
      metalness: 0.68,
    })
  );
  const sharedMotorGeo = trackGeo(buildCurtainMotorBoxGeometry(0.21));

  const curtainsGroup = new THREE.Group();
  curtainsGroup.name = 'fx_curtains';
  const curtainRigs: ResidentialCurtainRig[] = [];

  for (const opening of compiled.spec.openings) {
    if (
      opening.type !== 'floor_window' &&
      opening.type !== 'bay_window' &&
      opening.type !== 'standard_window'
    ) {
      continue;
    }
    const dim = getOpeningDimensions(opening, standards);
    if (opening.type === 'standard_window' && dim.width < 1300) continue;

    const wall = wallMap.get(opening.wallId);
    const wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) continue;

    const wx = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const wy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(
      wallGeo,
      wx,
      wy,
      compiled.spec.rooms,
      boundsCenter
    );

    const floorElevMm = interiorRoom?.floorElevationMm ?? 0;
    const ceilingMm = getRoomCeilingHeightMm(interiorRoom, compiled);
    // 现代精装顶装双轨紧贴 2665mm 贴墙边吊窗帘盒底面（绝不穿出吊顶）
    const rodYmm = Math.min(2660, ceilingMm - 45, Math.max(dim.sillHeight + dim.height + 95, ceilingMm - 95));
    // 客餐厅/主卧/次卧/书房落地窗与飘窗均采用及地垂帘（距地 6mm 零半截悬空）；仅厨卫台面窗止于窗台
    const isWetCounterRoom = interiorRoom?.type === 'kitchen' || interiorRoom?.type === 'bathroom';
    const bottomYmm = isWetCounterRoom && dim.sillHeight > 300 ? dim.sillHeight + 16 : floorElevMm + 6;
    const fullHeightMm = Math.max(240, rodYmm - bottomYmm);

    const rootGroup = makeSmartGroup(
      `fx_curtain_${opening.id}`,
      'curtain',
      `curtain_${opening.id}`,
      [mm(wx), 0, mm(wy)],
      facingToRotationY(inwardNormal[0], inwardNormal[1]),
      { openingId: opening.id }
    );

    const wallFaceZm = mm(wallGeo.thickness / 2);
    // 飘窗窗台向室内突出约 250mm，窗帘双轨前置越过窗台前沿，使及地蛇形垂帘流畅落地零窗台穿透锯齿
    const baySillClearanceM = opening.type === 'bay_window' ? 0.258 : 0;
    const sheerTrackZm = wallFaceZm + baySillClearanceM + 0.036; // 靠窗侧柔光白纱轨
    const mainTrackZm = wallFaceZm + baySillClearanceM + 0.098;  // 室内侧主布帘轨（双轨净距 62mm，留足 S 形垂坠空间）
    const trackWidthM = mm(dim.width + 280);
    const wingSpanM = trackWidthM * 0.5;
    const fullHeightM = mm(fullHeightMm);
    const mainAmplitudeM = 0.04;
    const sheerAmplitudeM = 0.018;

    // 1. 顶装极简嵌入式双轨 + 侧置静音电机盒
    const rodGroup = new THREE.Group();
    rodGroup.name = `curtain_dual_track_${opening.id}`;
    rodGroup.position.set(0, mm(rodYmm), 0);

    const trackMesh = new THREE.Mesh(
      trackGeo(buildDualCurtainTrackGeometry(trackWidthM, mainTrackZm, sheerTrackZm, wallFaceZm)),
      dualTrackMat
    );
    trackMesh.name = `curtain_track_extrusion_${opening.id}`;
    trackMesh.castShadow = false;
    trackMesh.receiveShadow = true;
    rodGroup.add(trackMesh);

    const motorMesh = new THREE.Mesh(sharedMotorGeo, motorMat);
    motorMesh.name = `curtain_silent_motor_${opening.id}`;
    motorMesh.position.set(wingSpanM - 0.022, -0.008, mainTrackZm - 0.016);
    motorMesh.castShadow = false;
    motorMesh.receiveShadow = true;
    rodGroup.add(motorMesh);
    rootGroup.add(rodGroup);

    // 2. 高定双层蛇形帘（室内侧主布帘 + 靠窗侧半透白纱帘）
    const wingsGroup = new THREE.Group();
    wingsGroup.name = `curtain_wings_${opening.id}`;
    wingsGroup.position.set(0, mm(bottomYmm), 0);

    const initPal = resolveCurtainFabricPalette(interiorRoom?.type ?? 'living', 'night');
    const drapeMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: initPal.mainColor,
        roughness: 0.92,
        metalness: 0.0,
        sheen: 0.48,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color(initPal.sheenColor),
        side: THREE.DoubleSide,
        ...(weaveTex ? { map: weaveTex } : {}),
      })
    );

    const sheerMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: initPal.sheerColor,
        roughness: 0.88,
        metalness: 0.0,
        transparent: true,
        opacity: initPal.sheerOpacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );

    const makeDrapePivot = (
      name: string,
      pivotX: number,
      zPos: number,
      x0: number,
      x1: number,
      mat: THREE.Material,
      geoOpts: Omit<SerpentineDrapeOptions, 'xStart' | 'xEnd' | 'heightM'>,
      renderOrder: number
    ) => {
      const pivot = new THREE.Group();
      pivot.name = name;
      pivot.position.set(pivotX, 0, zPos);
      const geo = trackGeo(
        buildSerpentineDrapeGeometry({
          xStart: x0,
          xEnd: x1,
          heightM: fullHeightM,
          ...geoOpts,
        })
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `${name}_mesh`;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = renderOrder;
      pivot.add(mesh);
      wingsGroup.add(pivot);
      return pivot;
    };

    // 室内侧主布帘（56 段平滑蛇形垂坠） + 靠窗侧柔光白纱帘（48 段半透轻盈竖褶）
    const mainOpts = { horizontalSteps: SERPENTINE_MAIN_HORIZONTAL_SEGMENTS, verticalSteps: SERPENTINE_VERTICAL_SEGMENTS, waveAmplitudeM: mainAmplitudeM, wavePitchM: 0.145 };
    const sheerOpts = { horizontalSteps: SERPENTINE_SHEER_HORIZONTAL_SEGMENTS, verticalSteps: 6, waveAmplitudeM: sheerAmplitudeM, wavePitchM: 0.115 };
    const leftPivot = makeDrapePivot(`curtain_main_left_${opening.id}`, -wingSpanM, mainTrackZm, 0, wingSpanM + 0.012, drapeMat, { ...mainOpts, phaseOffset: 0 }, 2);
    const rightPivot = makeDrapePivot(`curtain_main_right_${opening.id}`, wingSpanM, mainTrackZm, -wingSpanM - 0.012, 0, drapeMat, { ...mainOpts, phaseOffset: Math.PI }, 2);
    const sheerLeftPivot = makeDrapePivot(`curtain_sheer_left_${opening.id}`, -wingSpanM, sheerTrackZm, 0, wingSpanM + 0.008, sheerMat, { ...sheerOpts, phaseOffset: 0.5 }, 1);
    const sheerRightPivot = makeDrapePivot(`curtain_sheer_right_${opening.id}`, wingSpanM, sheerTrackZm, -wingSpanM - 0.008, 0, sheerMat, { ...sheerOpts, phaseOffset: Math.PI + 0.5 }, 1);
    rootGroup.add(wingsGroup);

    // 3. 窗边地面柔光溢散贴花（随开合实时渐变）
    let moonlightMesh: THREE.Mesh | null = null;
    let moonlightMat: THREE.MeshBasicMaterial | null = null;
    if (moonlightTex) {
      const spillDepthM = clamp(mm(dim.height) * 0.78, 1.05, 2.05);
      moonlightMat = trackMat(
        new THREE.MeshBasicMaterial({
          map: moonlightTex,
          color: 0xd8e2f0,
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        })
      );
      const spillGeo = trackGeo(new THREE.PlaneGeometry(mm(dim.width) * 0.96, spillDepthM));
      moonlightMesh = new THREE.Mesh(spillGeo, moonlightMat);
      moonlightMesh.name = `curtain_floor_glow_${opening.id}`;
      moonlightMesh.rotation.x = -Math.PI / 2;
      moonlightMesh.position.set(0, mm(floorElevMm) + 0.022, wallFaceZm + spillDepthM * 0.5 + 0.04);
      moonlightMesh.renderOrder = 6;
      moonlightMesh.visible = false;
      moonlightMesh.raycast = () => {};
      rootGroup.add(moonlightMesh);
    }

    curtainsGroup.add(rootGroup);
    curtainRigs.push({
      openingId: opening.id,
      wallId: opening.wallId,
      roomType: interiorRoom?.type ?? 'living',
      rootGroup,
      rodGroup,
      wingsGroup,
      leftPivot,
      rightPivot,
      sheerLeftPivot,
      sheerRightPivot,
      drapeMat,
      sheerMat,
      mainBaseZ: mainTrackZm,
      sheerBaseZ: sheerTrackZm,
      mainAmplitudeM,
      sheerAmplitudeM,
      moonlightMesh,
      moonlightMat,
      bottomYmm,
      fullHeightMm,
      openTrack: {
        from: 35,
        to: 35,
        current: 35,
        elapsed: curtainTransitionDurationSec,
        duration: curtainTransitionDurationSec,
      },
      currentOpenPercent: 35,
      currentMoonOpacity: 0,
    });
  }

  const curtainRigByOpeningId = new Map<string, ResidentialCurtainRig>();
  for (const cRig of curtainRigs) {
    curtainRigByOpeningId.set(cRig.openingId, cRig);
  }
  const curtainStateByOpeningId = new Map<string, SmartHomeState['curtains'][number]>();
  const kinScratch: CurtainKinematicsResult = {
    mainScaleX: 1, mainScaleZ: 1, mainZOffsetM: 0,
    sheerScaleX: 1, sheerScaleZ: 1, sheerZOffsetM: 0, swayRad: 0,
  };
  let lastAppliedTheme: StudioTheme | null = null;
  let firstPersonMode = false;

  return {
    curtainsGroup,
    curtainRigs,
    curtainRigByOpeningId,
    setFirstPersonMode(active: boolean) {
      firstPersonMode = active;
    },
    trackMat: dualTrackMat,
    motorMat,
    update({
      state,
      dtSec,
      elapsedSec,
      theme,
      cutWallIds,
      cutHeightMm,
      lerpSmooth,
      isFirstFrame,
      hasActiveSolarBeam,
      curtainTransitionDurationSec: transDur,
      stepTrack,
    }) {
      const isNight = theme === 'night';
      const isMist = theme === 'mist';
      const isSunny = theme === 'sunny';
      const themeChanged = theme !== lastAppliedTheme;

      if (themeChanged) {
        lastAppliedTheme = theme;
        dualTrackMat.color.setHex(isNight ? 0x4b4641 : isMist ? 0x7a756e : 0x6f685f);
        motorMat.color.setHex(isNight ? 0x363330 : 0x5c5751);
      }

      curtainStateByOpeningId.clear();
      for (const c of state.curtains) {
        curtainStateByOpeningId.set(c.openingId, c);
      }

      for (let i = 0; i < curtainRigs.length; i++) {
        const curtain = curtainRigs[i];
        const cState = curtainStateByOpeningId.get(curtain.openingId);
        if (!cState) {
          curtain.rootGroup.visible = false;
          continue;
        }
        curtain.rootGroup.visible = true;

        const prevOpen = curtain.currentOpenPercent;
        const targetOpen = clamp(cState.openPercent, 0, 100);
        const effTransDur = firstPersonMode ? Math.min(transDur, 1.15) : transDur;
        curtain.currentOpenPercent = stepTrack(
          curtain.openTrack,
          targetOpen,
          dtSec,
          effTransDur,
          isFirstFrame
        );
        const openFrac = curtain.currentOpenPercent / 100;
        const vel = dtSec > 1e-4 ? (curtain.currentOpenPercent - prevOpen) / (dtSec * 35) : 0;

        // 1. 高定双层蛇形帘物理收拢运动学（第一人称全闭 0% 时略微重叠 1.055x 实现 0 透光缝）
        const kin = computeSerpentineCurtainKinematics(
          openFrac,
          curtain.mainAmplitudeM,
          curtain.sheerAmplitudeM,
          elapsedSec + i * 0.7,
          vel,
          kinScratch
        );
        const fpCloseSeal = firstPersonMode ? Math.max(0, 1 - openFrac * 22) * 0.055 : 0;
        const mainScaleX = kin.mainScaleX + fpCloseSeal;
        curtain.leftPivot.scale.set(mainScaleX, 1, kin.mainScaleZ);
        curtain.rightPivot.scale.set(mainScaleX, 1, kin.mainScaleZ);
        curtain.leftPivot.position.z = curtain.mainBaseZ + kin.mainZOffsetM;
        curtain.rightPivot.position.z = curtain.mainBaseZ + kin.mainZOffsetM;
        curtain.leftPivot.rotation.z = kin.swayRad;
        curtain.rightPivot.rotation.z = -kin.swayRad;

        curtain.sheerLeftPivot.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ);
        curtain.sheerRightPivot.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ);
        curtain.sheerLeftPivot.position.z = curtain.sheerBaseZ + kin.sheerZOffsetM;
        curtain.sheerRightPivot.position.z = curtain.sheerBaseZ + kin.sheerZOffsetM;

        // 2. 分房间与昼夜微绒织物色温同步（仅主题切换时更新）
        if (themeChanged) {
          const pal = resolveCurtainFabricPalette(curtain.roomType, theme);
          curtain.drapeMat.color.setHex(pal.mainColor);
          curtain.drapeMat.sheenColor.setHex(pal.sheenColor);
          curtain.sheerMat.color.setHex(pal.sheerColor);
          curtain.sheerMat.opacity = pal.sheerOpacity;
        }

        // 3. 剖切墙体防悬空处理
        const isWallCut = cutWallIds.has(curtain.wallId);
        if (isWallCut) {
          curtain.rodGroup.visible = false;
          if (curtain.bottomYmm >= cutHeightMm - 30) {
            curtain.wingsGroup.visible = false;
          } else {
            curtain.wingsGroup.visible = true;
            const clampedHeightMm = Math.max(40, cutHeightMm - curtain.bottomYmm);
            curtain.wingsGroup.scale.y = clamp(clampedHeightMm / curtain.fullHeightMm, 0.05, 1);
          }
        } else {
          curtain.rodGroup.visible = true;
          curtain.wingsGroup.visible = true;
          curtain.wingsGroup.scale.y = 1;
        }

        // 4. 窗边地面柔光随双层窗帘开合实时渐变（日间有太阳光束时避免重影；暗夜银蓝月光柔晕自然渗透）
        if (curtain.moonlightMesh && curtain.moonlightMat) {
          const beamHex = isNight
            ? 0xcbd9ee
            : isMist
              ? 0xeff2f6
              : isSunny
                ? 0xfff8eb
                : 0xffcf88;
          const maxBeamOp = isNight ? 0.34 : isMist ? 0.46 : isSunny ? 0.56 : 0.52;
          // 即使在半开白纱滤光段（10%–45%）也有克制的柔光透出，全开时达到饱满渐变
          const rawBeamStrength =
            curtain.currentOpenPercent > 4
              ? Math.pow((curtain.currentOpenPercent - 4) / 96, 0.85) * maxBeamOp
              : 0;
          const beamStrength = hasActiveSolarBeam ? 0 : rawBeamStrength;
          curtain.currentMoonOpacity = THREE.MathUtils.lerp(
            curtain.currentMoonOpacity,
            beamStrength,
            lerpSmooth
          );
          if (curtain.currentMoonOpacity < 0.004) {
            curtain.moonlightMesh.visible = false;
          } else {
            curtain.moonlightMesh.visible = true;
            curtain.moonlightMat.color.setHex(beamHex);
            curtain.moonlightMat.opacity = curtain.currentMoonOpacity;
            curtain.moonlightMesh.scale.x = 0.38 + 0.62 * openFrac;
          }
        }
      }
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTexs) t.dispose();
      ownedGeos.length = 0;
      ownedMats.length = 0;
      ownedTexs.length = 0;
      curtainRigByOpeningId.clear();
      curtainRigs.length = 0;
      curtainsGroup.clear();
    },
  };
}

// ============================================================================
// `/asset-lab` 展台模式：高定双层蛇形窗帘 + 顶装双轨 + 侧置静音电机演示组件
// ============================================================================

export interface ShowcaseSerpentineCurtainHandle {
  group: THREE.Group;
  update: (openFrac: number, elapsedSec: number) => void;
}

export function buildShowcaseSerpentineCurtainRig(opts: {
  railWidthM: number;
  drapeHeightM: number;
  railTopY: number;
  baseZ: number;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  disableRaycast: <T extends THREE.Object3D>(o: T) => T;
}): ShowcaseSerpentineCurtainHandle {
  const { railWidthM, drapeHeightM, railTopY, baseZ, trackGeo, trackMat, disableRaycast } = opts;
  const wingSpanM = railWidthM * 0.5;
  const mainTrackZ = baseZ + 0.048;
  const sheerTrackZ = baseZ - 0.012;
  const mainAmpM = 0.036;
  const sheerAmpM = 0.016;

  const group = new THREE.Group();
  group.name = 'fx_curtain_showcase_serpentine';

  // 顶装极简双轨
  const dualTrackMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c564f,
      roughness: 0.34,
      metalness: 0.68,
    })
  );
  const trackMesh = disableRaycast(
    new THREE.Mesh(trackGeo(buildDualCurtainTrackGeometry(railWidthM, mainTrackZ, sheerTrackZ)), dualTrackMat)
  );
  trackMesh.name = 'fx_curtain_showcase_dual_track';
  trackMesh.position.set(0, railTopY, 0);
  group.add(trackMesh);

  // 侧置极简静音电机盒
  const motorMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b3835,
      roughness: 0.32,
      metalness: 0.72,
    })
  );
  const motorMesh = disableRaycast(new THREE.Mesh(trackGeo(buildCurtainMotorBoxGeometry(0.18)), motorMat));
  motorMesh.name = 'fx_curtain_showcase_motor';
  motorMesh.position.set(wingSpanM - 0.018, railTopY - 0.008, mainTrackZ - 0.014);
  group.add(motorMesh);

  // 高定暖灰燕麦微绒主布帘 + 柔光半透白纱帘
  const mainMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x8a8177,
      roughness: 0.9,
      metalness: 0.0,
      sheen: 0.52,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(0xcbc1b5),
      side: THREE.DoubleSide,
    })
  );
  const sheerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xedeae4,
      roughness: 0.88,
      metalness: 0.0,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const bottomY = railTopY - drapeHeightM;

  const makeWing = (
    name: string,
    pivotX: number,
    zPos: number,
    x0: number,
    x1: number,
    mat: THREE.Material,
    isMain: boolean
  ) => {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(pivotX, bottomY, zPos);
    const geo = trackGeo(
      buildSerpentineDrapeGeometry({
        xStart: x0,
        xEnd: x1,
        heightM: drapeHeightM,
        horizontalSteps: isMain ? SERPENTINE_MAIN_HORIZONTAL_SEGMENTS : SERPENTINE_SHEER_HORIZONTAL_SEGMENTS,
        verticalSteps: isMain ? SERPENTINE_VERTICAL_SEGMENTS : 6,
        waveAmplitudeM: isMain ? mainAmpM : sheerAmpM,
        wavePitchM: isMain ? 0.135 : 0.105,
        phaseOffset: x0 < 0 ? Math.PI : 0,
      })
    );
    const mesh = disableRaycast(new THREE.Mesh(geo, mat));
    mesh.renderOrder = isMain ? 16 : 15;
    pivot.add(mesh);
    group.add(pivot);
    return pivot;
  };

  const mainL = makeWing('fx_curtain_main_l', -wingSpanM, mainTrackZ, 0, wingSpanM + 0.008, mainMat, true);
  const mainR = makeWing('fx_curtain_main_r', wingSpanM, mainTrackZ, -wingSpanM - 0.008, 0, mainMat, true);
  const sheerL = makeWing('fx_curtain_sheer_l', -wingSpanM, sheerTrackZ, 0, wingSpanM + 0.006, sheerMat, false);
  const sheerR = makeWing('fx_curtain_sheer_r', wingSpanM, sheerTrackZ, -wingSpanM - 0.006, 0, sheerMat, false);

  let prevOpenFrac = 0.25;
  const showcaseKinScratch: CurtainKinematicsResult = {
    mainScaleX: 1, mainScaleZ: 1, mainZOffsetM: 0,
    sheerScaleX: 1, sheerScaleZ: 1, sheerZOffsetM: 0, swayRad: 0,
  };

  return {
    group,
    update(openFrac, elapsedSec) {
      const vel = (openFrac - prevOpenFrac) * 8;
      prevOpenFrac = openFrac;
      const kin = computeSerpentineCurtainKinematics(openFrac, mainAmpM, sheerAmpM, elapsedSec, vel, showcaseKinScratch);

      mainL.scale.set(kin.mainScaleX, 1, kin.mainScaleZ);
      mainR.scale.set(kin.mainScaleX, 1, kin.mainScaleZ);
      mainL.position.z = mainTrackZ + kin.mainZOffsetM;
      mainR.position.z = mainTrackZ + kin.mainZOffsetM;
      mainL.rotation.z = kin.swayRad;
      mainR.rotation.z = -kin.swayRad;

      sheerL.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ);
      sheerR.scale.set(kin.sheerScaleX, 1, kin.sheerScaleZ);
      sheerL.position.z = sheerTrackZ + kin.sheerZOffsetM;
      sheerR.position.z = sheerTrackZ + kin.sheerZOffsetM;
    },
  };
}

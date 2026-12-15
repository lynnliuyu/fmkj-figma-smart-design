import * as THREE from 'three';
import { clamp } from '../core/geometryUtils';
import type { PhysicalSolarLighting } from './solarLighting';

export interface CityDioramaBoundsInput {
  centerX: number;
  centerZ: number;
  pedestalHalfW: number;
  pedestalHalfD: number;
  pedestalSpanM: number;
  courtyardWidthM: number;
  scaleRadiusM: number;
  groundY: number;
}

export interface CityTowerFootprint {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  topY: number;
}

export interface CityVolumesUpdateParams {
  solar: PhysicalSolarLighting;
  dayWeight: number;
  sunsetWeight: number;
  nightWeight: number;
  nightFactor: number;
  reveal: number;
  weatherDim: number;
  elapsedSec: number;
  centerX: number;
  centerZ: number;
  visible: boolean;
}

export interface CityDioramaVolumesController {
  root: THREE.Group;
  towerCount: number;
  lampCount: number;
  towerFootprintsM: ReadonlyArray<CityTowerFootprint>;
  update: (params: CityVolumesUpdateParams) => void;
  dispose: () => void;
}

interface TowerPlacement {
  localX: number;
  localZ: number;
  width: number;
  depth: number;
  height: number;
  toneSeed: number;
  glowSeed: number;
  rNorm: number;
}

interface LampPlacement {
  localX: number;
  localZ: number;
  rNorm: number;
  seed: number;
}

function hash2(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * 与地面正交建筑街区网格 100% 同源的自适应参数：
 * 保证每栋 3D 半透明磨砂白模建筑稳坐于各自街区人行道框内，绝不跨路、绝不侵入中央广场与底座。
 */
export function computeCityGridMetrics(bounds: CityDioramaBoundsInput): {
  plazaHalfW: number;
  plazaHalfD: number;
  streetPeriod: number;
  roadW: number;
  subRoadHalf: number;
} {
  const plazaHalfW = bounds.pedestalHalfW + bounds.courtyardWidthM;
  const plazaHalfD = bounds.pedestalHalfD + bounds.courtyardWidthM;
  const streetPeriod = clamp(Math.floor(bounds.pedestalSpanM * 0.84 + 0.5), 11, 16);
  const roadW = clamp(bounds.pedestalSpanM * 0.17, 2.2, 3.0);
  const subRoadHalf = 0.82;
  return { plazaHalfW, plazaHalfD, streetPeriod, roadW, subRoadHalf };
}

/**
 * 生成 36–64 栋全项目自适应 3D 磨砂亚克力/石膏白模建筑体块与 3000K 街道微光路灯坐标：
 * - 主屋安全留白区（中央石材广场 + 环绕主大道）100% 净空；
 * - 镜头前向东南象限（+X, +Z）严格保持超低矮通透，绝不遮挡门窗、入户与车库；
 * - 背景北/西/东北象限高度由内圈（1.5m–2.6m）向外圈（2.8m–5.8m）优雅递增，形成高级售楼处天际层次。
 */
export function generateCityDioramaLayout(bounds: CityDioramaBoundsInput): {
  towers: TowerPlacement[];
  lamps: LampPlacement[];
} {
  const { plazaHalfW, plazaHalfD, streetPeriod, roadW, subRoadHalf } = computeCityGridMetrics(bounds);
  const blockSpan = streetPeriod - roadW;
  const maxReach = bounds.scaleRadiusM * 0.96;

  interface BlockSlot {
    cx: number;
    cz: number;
    halfW: number;
    halfD: number;
    ix: number;
    iz: number;
    dist: number;
  }

  // 构造沿 X / Z 轴对齐地面街区的规整矩形地块槽位（涵盖内圈 + 中外圈）
  const buildAxisSlots = (plazaHalf: number): Array<{ c: number; half: number; idx: number }> => {
    const slots: Array<{ c: number; half: number; idx: number }> = [];
    const innerW = Math.max(plazaHalf - subRoadHalf, 2.2);
    const innerHalf = innerW * 0.5;
    const innerCenter = subRoadHalf + innerHalf;
    slots.push({ c: -innerCenter, half: innerHalf, idx: -1 });
    slots.push({ c: innerCenter, half: innerHalf, idx: 1 });

    for (let ring = 0; ring < 3; ring++) {
      const start = plazaHalf + ring * streetPeriod + roadW;
      const center = start + blockSpan * 0.5;
      if (center - blockSpan * 0.5 > maxReach) break;
      slots.push({ c: -center, half: blockSpan * 0.5, idx: -(ring + 2) });
      slots.push({ c: center, half: blockSpan * 0.5, idx: ring + 2 });
    }
    return slots;
  };

  const xSlots = buildAxisSlots(plazaHalfW);
  const zSlots = buildAxisSlots(plazaHalfD);
  const blocks: BlockSlot[] = [];

  for (const xs of xSlots) {
    for (const zs of zSlots) {
      if (Math.abs(xs.idx) === 1 && Math.abs(zs.idx) === 1) continue;
      const dist = Math.hypot(xs.c, zs.c);
      if (dist > maxReach) continue;
      blocks.push({
        cx: xs.c,
        cz: zs.c,
        halfW: xs.half,
        halfD: zs.half,
        ix: xs.idx,
        iz: zs.idx,
        dist,
      });
    }
  }
  // 优先填满靠近主屋周边视野最核心的街区，确保 36–64 栋体量全部落在高视觉价值区域
  blocks.sort((a, b) => a.dist - b.dist);

  const towers: TowerPlacement[] = [];
  const MAX_TOWERS = 62;

  for (const blk of blocks) {
    if (towers.length >= MAX_TOWERS) break;
    const h1 = hash2(blk.ix * 3.7 + 1.1, blk.iz * 5.3 + 2.7);
    const h2 = hash2(blk.ix * 7.9 + 4.3, blk.iz * 2.9 + 8.1);
    const h3 = hash2(blk.ix * 11.3 + 6.7, blk.iz * 9.7 + 1.9);

    const outerRing = Math.abs(blk.ix) >= 3 || Math.abs(blk.iz) >= 3;
    const inFrontCameraSector = blk.cx > -plazaHalfW * 0.25 && blk.cz > plazaHalfD * 0.5;
    const inFrontCorner = blk.cx > plazaHalfW * 0.5 && blk.cz > plazaHalfD * 0.5;
    const inRightFrontFlank = blk.cx > plazaHalfW * 0.65 && blk.cz > -plazaHalfD * 0.15;

    if (inFrontCorner && !outerRing) continue;

    const rNorm = clamp(blk.dist / Math.max(bounds.scaleRadiusM, 14), 0, 1);

    let mainH: number;
    if (inFrontCameraSector || inRightFrontFlank) {
      mainH = outerRing ? 1.45 + h1 * 1.15 : 1.05 + h1 * 0.65;
    } else if (outerRing) {
      mainH = 3.0 + h1 * 2.8;
    } else {
      mainH = 1.6 + h1 * 1.15;
    }

    const usableW = Math.max(blk.halfW * 2 - 1.15, 1.8);
    const usableD = Math.max(blk.halfD * 2 - 1.15, 1.8);
    const mainW = clamp(usableW * (0.44 + h2 * 0.24), 1.6, 5.6);
    const mainD = clamp(usableD * (0.42 + h3 * 0.24), 1.6, 5.4);

    const maxOffX = Math.max(0, (usableW - mainW) * 0.42);
    const maxOffZ = Math.max(0, (usableD - mainD) * 0.42);
    const offX = (h2 - 0.5) * 2 * maxOffX;
    const offZ = (h3 - 0.5) * 2 * maxOffZ;

    const tx = blk.cx + offX;
    const tz = blk.cz + offZ;

    towers.push({
      localX: tx,
      localZ: tz,
      width: mainW,
      depth: mainD,
      height: mainH,
      toneSeed: h1,
      glowSeed: h2,
      rNorm,
    });

    // 为街区叠加错落低矮副楼/裙房体块，打破单一火柴盒节奏，塑造真实售楼处规划模型天际线
    if (towers.length < MAX_TOWERS && !inFrontCorner && usableW > 2.8 && usableD > 2.8 && h3 > 0.18) {
      const subW = clamp(mainW * (0.56 + h1 * 0.24), 1.25, 3.8);
      const subD = clamp(mainD * (0.52 + h2 * 0.24), 1.25, 3.6);
      const sideX = offX >= 0 ? -1 : 1;
      const sideZ = offZ >= 0 ? -1 : 1;
      const sx = clamp(
        blk.cx + sideX * Math.max(mainW * 0.36, usableW * 0.22),
        blk.cx - blk.halfW + subW * 0.5 + 0.45,
        blk.cx + blk.halfW - subW * 0.5 - 0.45
      );
      const sz = clamp(
        blk.cz + sideZ * Math.max(mainD * 0.34, usableD * 0.2),
        blk.cz - blk.halfD + subD * 0.5 + 0.45,
        blk.cz + blk.halfD - subD * 0.5 - 0.45
      );
      const subH = clamp(mainH * (0.54 + h3 * 0.26), 1.0, outerRing ? 3.8 : 2.15);
      towers.push({
        localX: sx,
        localZ: sz,
        width: subW,
        depth: subD,
        height: subH,
        toneSeed: h3,
        glowSeed: clamp(1 - h1 * 0.7, 0, 1),
        rNorm: clamp(Math.hypot(sx, sz) / Math.max(bounds.scaleRadiusM, 14), 0, 1),
      });
    }
  }

  // 沿环绕主屋的四条正交规划大道人行道外侧，规整布置 20–24 盏 3000K 微型建筑路灯
  const lamps: LampPlacement[] = [];
  const lampMargin = 0.34;
  const xEdge = plazaHalfW + lampMargin;
  const zEdge = plazaHalfD + lampMargin;
  const xCount = clamp(Math.round(plazaHalfW / 3.4), 3, 5);
  const zCount = clamp(Math.round(plazaHalfD / 3.4), 3, 5);

  const pushLamp = (lx: number, lz: number, idx: number) => {
    lamps.push({
      localX: lx,
      localZ: lz,
      rNorm: clamp(Math.hypot(lx, lz) / Math.max(bounds.scaleRadiusM, 14), 0, 1),
      seed: hash2(idx * 2.3, lx + lz),
    });
  };

  let lampIdx = 0;
  for (let i = 0; i < xCount; i++) {
    const t = xCount === 1 ? 0 : (i / (xCount - 1)) * 2 - 1;
    const lx = t * (plazaHalfW - 0.9);
    pushLamp(lx, -zEdge, lampIdx++);
    pushLamp(lx, zEdge, lampIdx++);
  }
  for (let i = 1; i < zCount - 1; i++) {
    const t = (i / (zCount - 1)) * 2 - 1;
    const lz = t * (plazaHalfD - 0.9);
    pushLamp(-xEdge, lz, lampIdx++);
    pushLamp(xEdge, lz, lampIdx++);
  }
  // 十字街口外角 + 四向正交主大道外侧微光路灯点缀（增强纵深街景仪式感，确保全尺寸 >= 16 盏）
  const cornerX = plazaHalfW + roadW + 0.45;
  const cornerZ = plazaHalfD + roadW + 0.45;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pushLamp(sx * cornerX, sz * cornerZ, lampIdx++);
    }
  }
  pushLamp(0, -cornerZ, lampIdx++);
  pushLamp(0, cornerZ, lampIdx++);
  pushLamp(-cornerX, 0, lampIdx++);
  pushLamp(cornerX, 0, lampIdx++);

  return { towers, lamps };
}

/**
 * 构建带微收口屋顶女儿墙层次的单位建筑几何体（1×1×1，底面严格在 y=0，顶面在 y=1）：
 * 用极低三角面（仅 2 层叠箱 + 屋顶内凹感）呈现高端建筑白模的精致屋顶边缘受光。
 */
function createArchitecturalMassGeometry(): THREE.BufferGeometry {
  // 主体 0..0.94 + 顶部微退台屋面层 0.94..1.00，强化俯视与低角斜光的雕塑感
  const body = new THREE.BoxGeometry(1, 0.94, 1);
  body.translate(0, 0.47, 0);
  const crown = new THREE.BoxGeometry(0.92, 0.06, 0.92);
  crown.translate(0, 0.97, 0);

  const bPos = body.getAttribute('position') as THREE.BufferAttribute;
  const bNorm = body.getAttribute('normal') as THREE.BufferAttribute;
  const cPos = crown.getAttribute('position') as THREE.BufferAttribute;
  const cNorm = crown.getAttribute('normal') as THREE.BufferAttribute;

  const bIdx = body.getIndex()!;
  const cIdx = crown.getIndex()!;

  const totalVerts = bPos.count + cPos.count;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);

  positions.set(bPos.array as Float32Array, 0);
  positions.set(cPos.array as Float32Array, bPos.count * 3);
  normals.set(bNorm.array as Float32Array, 0);
  normals.set(cNorm.array as Float32Array, bNorm.count * 3);

  const indices = new Uint16Array(bIdx.count + cIdx.count);
  indices.set(bIdx.array as Uint16Array, 0);
  for (let i = 0; i < cIdx.count; i++) {
    indices[bIdx.count + i] = cIdx.getX(i) + bPos.count;
  }

  body.dispose();
  crown.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

/** 构建纤细建筑柱状路灯几何体（底面 y=0，总高 0.92m，顶部 0.74..0.92 为 3000K 微光灯头） */
function createStreetLampGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.042, 0.056, 0.92, 8, 2);
  geo.translate(0, 0.46, 0);
  return geo;
}

const CITY_TOWER_VERT = /* glsl */ `
attribute vec4 aTowerData;

varying vec3 vNormalW;
varying vec3 vLocalPos;
varying vec4 vTowerData;

void main() {
  vLocalPos = position;
  vTowerData = aTowerData;
  vec4 instPos = instanceMatrix * vec4(position, 1.0);
  vec4 worldPos = modelMatrix * instPos;
  vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const CITY_TOWER_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uDayWeight;
uniform float uSunsetWeight;
uniform float uNightWeight;
uniform float uReveal;
uniform float uWeatherDim;

varying vec3 vNormalW;
varying vec3 vLocalPos;
varying vec4 vTowerData;

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  float heightM = vTowerData.x;
  float toneSeed = vTowerData.y;
  float glowSeed = vTowerData.z;
  float rNorm = vTowerData.w;

  // 随径向距离优雅溶入无影棚大气雾（零硬切边界）
  float distAlpha = 1.0 - smoothstep(0.68, 0.98, rNorm);
  float alpha = clamp(uReveal * distAlpha * mix(0.95, 0.88, uNightWeight), 0.0, 1.0);
  if (alpha <= 0.008) discard;

  vec3 n = normalize(vNormalW);
  vec3 sunDir = normalize(uSunDir);
  float ndl = clamp(dot(n, sunDir), 0.0, 1.0);
  float roofMask = smoothstep(0.65, 0.95, n.y);
  float sideMask = 1.0 - roofMask;
  float yNorm = clamp(vLocalPos.y, 0.0, 1.0);
  float worldH = yNorm * heightM;

  // 1. 高定售楼处半透明磨砂亚克力 / 温润石膏白模昼/黄昏/夜三套色板（彻底告别发灰发闷）
  vec3 dayLit = srgbToLin(vec3(0.965, 0.952, 0.928));
  vec3 dayShade = srgbToLin(vec3(0.790, 0.828, 0.880));
  vec3 dayRoof = srgbToLin(vec3(0.988, 0.982, 0.968));

  vec3 sunsetLit = srgbToLin(vec3(0.945, 0.725, 0.530));
  vec3 sunsetShade = srgbToLin(vec3(0.248, 0.295, 0.405));
  vec3 sunsetRoof = srgbToLin(vec3(0.840, 0.650, 0.510));

  vec3 nightLit = srgbToLin(vec3(0.165, 0.215, 0.300));
  vec3 nightShade = srgbToLin(vec3(0.088, 0.118, 0.175));
  vec3 nightRoof = srgbToLin(vec3(0.215, 0.275, 0.375));

  vec3 litCol = dayLit * uDayWeight + sunsetLit * uSunsetWeight + nightLit * uNightWeight;
  vec3 shadeCol = dayShade * uDayWeight + sunsetShade * uSunsetWeight + nightShade * uNightWeight;
  vec3 roofCol = dayRoof * uDayWeight + sunsetRoof * uSunsetWeight + nightRoof * uNightWeight;

  // 细腻单体明暗微差（避免千篇一律）
  float tintMod = 0.94 + toneSeed * 0.12;
  vec3 sideCol = mix(shadeCol, litCol, smoothstep(0.0, 0.85, ndl)) * tintMod;
  vec3 col = mix(sideCol, roofCol * tintMod, roofMask);

  // 2. 底座紧致接触阴影 AO + 顶部磨砂亚克力受光渐变（立体通透雕塑感）
  float baseAo = mix(0.68, 1.0, smoothstep(0.0, 0.24, yNorm));
  float verticalFrostGrad = mix(0.90, 1.08, yNorm);
  col *= baseAo * verticalFrostGrad;

  // 3. 精致亚克力建筑楼层微蚀刻线（每 0.78m 细微建筑层间分隔，尽显沙盘手作工艺）
  float floorBand = abs(fract(worldH / 0.78) - 0.5);
  float floorEtch = (1.0 - smoothstep(0.0, 0.055, floorBand)) * sideMask * smoothstep(0.14, 0.30, worldH);
  col *= 1.0 - floorEtch * mix(0.07, 0.13, uDayWeight);

  // 底部建筑底座收口深线 + 屋顶边缘纤细磨砂高光棱线
  float plinthLip = (1.0 - smoothstep(0.0, 0.055, yNorm)) * sideMask;
  col *= 1.0 - plinthLip * 0.22;
  float crownRim = smoothstep(0.92, 0.965, yNorm) * sideMask;
  col += roofCol * crownRim * mix(0.14, 0.26, uNightWeight);

  // 4. 夜景 / 黄昏标志性「高端售楼处磨砂亚克力沙盘内透微光」：
  //    底部透入磨砂体块的 3000K 柔和暖金底光 + 极纤细不连续水平窗缝光丝（告别宽斑马条纹）
  float duskOrNight = clamp(uNightWeight + uSunsetWeight * 0.48, 0.0, 1.0);
  if (duskOrNight > 0.01) {
    vec3 acrylicWarm = srgbToLin(vec3(1.0, 0.82, 0.54));
    vec3 acrylicAmber = srgbToLin(vec3(1.0, 0.76, 0.44));
    // 底部柔和漫射暖金上打光（模拟发光展桌透入半透明磨砂亚克力底座）
    float baseUplight = exp(-yNorm * 2.8) * sideMask * (0.48 + 0.52 * glowSeed);
    col += acrylicWarm * baseUplight * 0.22 * duskOrNight;

    // 极纤细建筑幕墙窗缝微光（每层仅占极窄 8% 高度，且按楼层/立面错落明暗，高级克制）
    float litBuilding = smoothstep(0.24, 0.68, glowSeed);
    float floorIdx = floor(worldH / 0.78);
    float floorLit = step(0.32, fract(sin(floorIdx * 19.3 + glowSeed * 71.7 + toneSeed * 37.1) * 43758.5453));
    float slit = smoothstep(0.085, 0.018, abs(fract(worldH / 0.78 + 0.35) - 0.5)) * sideMask;
    float edgeMargin = smoothstep(0.49, 0.36, max(abs(vLocalPos.x), abs(vLocalPos.z)));
    float winFade = smoothstep(0.12, 0.28, yNorm) * (1.0 - smoothstep(0.80, 0.95, yNorm));
    col += acrylicAmber * slit * edgeMargin * winFade * floorLit * litBuilding * 0.28 * uNightWeight;
  }

  col *= uWeatherDim;

  // 5. 平滑大气雾融色（与无影棚天幕地平线完美衔接）
  float fogAmt = smoothstep(0.36, 0.94, rNorm) * 0.76;
  col = mix(col, uFogColor, fogAmt);

  gl_FragColor = vec4(max(col, vec3(0.0)), alpha);
  #include <colorspace_fragment>
}
`;

const CITY_LAMP_VERT = /* glsl */ `
attribute vec2 aLampData;

varying float vLocalY;
varying vec2 vLampData;

void main() {
  vLocalY = position.y / 0.92;
  vLampData = aLampData;
  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const CITY_LAMP_FRAG = /* glsl */ `
uniform float uDuskOrNight;
uniform float uReveal;

varying float vLocalY;
varying vec2 vLampData;

vec3 srgbToLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  float rNorm = vLampData.x;
  float alpha = clamp(uReveal * (1.0 - smoothstep(0.65, 0.95, rNorm)), 0.0, 1.0);
  if (alpha <= 0.01) discard;

  float headMask = smoothstep(0.70, 0.82, vLocalY);
  vec3 poleCol = srgbToLin(mix(vec3(0.28, 0.26, 0.24), vec3(0.10, 0.11, 0.14), uDuskOrNight));
  vec3 headDay = srgbToLin(vec3(0.86, 0.82, 0.74));
  vec3 headLit = srgbToLin(vec3(1.0, 0.86, 0.58)) * 1.45;
  vec3 col = mix(poleCol, mix(headDay, headLit, uDuskOrNight), headMask);

  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`;

const LAMP_HALO_VERT = /* glsl */ `
attribute vec2 aLampData;
varying vec2 vUv;
varying vec2 vLampData;

void main() {
  vUv = uv;
  vLampData = aLampData;
  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const LAMP_HALO_FRAG = /* glsl */ `
uniform float uGlowStrength;
uniform float uReveal;
uniform vec3 uGlowColor;

varying vec2 vUv;
varying vec2 vLampData;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float d2 = dot(p, p);
  if (d2 >= 1.0) discard;
  float falloff = exp(-d2 * 4.2) * (1.0 - smoothstep(0.55, 1.0, d2));
  float distFade = 1.0 - smoothstep(0.62, 0.94, vLampData.x);
  float alpha = clamp(falloff * uGlowStrength * uReveal * distFade, 0.0, 0.85);
  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(uGlowColor, alpha);
  #include <colorspace_fragment>
}
`;

/**
 * 创建城市沙盘真 3D 半透明磨砂白模建筑群（1 DC）+ 3000K 微型街灯（1 DC）+ 夜/暮地面光晕（1 DC）。
 */
export function createCityDioramaVolumes(bounds: CityDioramaBoundsInput): CityDioramaVolumesController {
  const { towers, lamps } = generateCityDioramaLayout(bounds);

  const root = new THREE.Group();
  root.name = 'diorama_city_volumes';
  root.position.set(bounds.centerX, bounds.groundY, bounds.centerZ);
  root.visible = false;

  // 1. 3D Frosted Acrylic / Matte Gypsum Architectural Massing (1 InstancedMesh = 1 DC)
  const towerGeo = createArchitecturalMassGeometry();
  const towerDataArr = new Float32Array(Math.max(towers.length, 1) * 4);
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    towerDataArr[i * 4] = t.height;
    towerDataArr[i * 4 + 1] = t.toneSeed;
    towerDataArr[i * 4 + 2] = t.glowSeed;
    towerDataArr[i * 4 + 3] = t.rNorm;
  }
  towerGeo.setAttribute('aTowerData', new THREE.InstancedBufferAttribute(towerDataArr, 4));

  const towerMat = new THREE.ShaderMaterial({
    vertexShader: CITY_TOWER_VERT,
    fragmentShader: CITY_TOWER_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.5).normalize() },
      uFogColor: { value: new THREE.Color(0x0c1320) },
      uDayWeight: { value: 0 },
      uSunsetWeight: { value: 0 },
      uNightWeight: { value: 1 },
      uReveal: { value: 0 },
      uWeatherDim: { value: 1 },
    },
  });

  const towerMesh = new THREE.InstancedMesh(towerGeo, towerMat, Math.max(towers.length, 1));
  towerMesh.name = 'diorama_city_towers_3d';
  towerMesh.count = towers.length;
  towerMesh.frustumCulled = false;
  towerMesh.raycast = () => {};

  const dummy = new THREE.Object3D();
  const footprints: CityTowerFootprint[] = [];
  for (let i = 0; i < towers.length; i++) {
    const t = towers[i];
    dummy.position.set(t.localX, 0, t.localZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(t.width, t.height, t.depth);
    dummy.updateMatrix();
    towerMesh.setMatrixAt(i, dummy.matrix);
    footprints.push({
      x: bounds.centerX + t.localX,
      z: bounds.centerZ + t.localZ,
      halfW: t.width * 0.5,
      halfD: t.depth * 0.5,
      topY: bounds.groundY + t.height,
    });
  }
  towerMesh.instanceMatrix.needsUpdate = true;
  root.add(towerMesh);

  // 2. 3000K Micro Streetlight Posts (1 InstancedMesh = 1 DC)
  const lampGeo = createStreetLampGeometry();
  const lampDataArr = new Float32Array(Math.max(lamps.length, 1) * 2);
  for (let i = 0; i < lamps.length; i++) {
    lampDataArr[i * 2] = lamps[i].rNorm;
    lampDataArr[i * 2 + 1] = lamps[i].seed;
  }
  lampGeo.setAttribute('aLampData', new THREE.InstancedBufferAttribute(lampDataArr, 2));

  const lampMat = new THREE.ShaderMaterial({
    vertexShader: CITY_LAMP_VERT,
    fragmentShader: CITY_LAMP_FRAG,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    uniforms: {
      uDuskOrNight: { value: 1 },
      uReveal: { value: 0 },
    },
  });

  const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, Math.max(lamps.length, 1));
  lampMesh.name = 'diorama_city_streetlamps';
  lampMesh.count = lamps.length;
  lampMesh.frustumCulled = false;
  lampMesh.raycast = () => {};

  // 3. Soft 3000K Streetlamp Ground Glow Pools (1 InstancedMesh = 1 DC in dusk/night, 0 DC in day)
  const haloGeo = new THREE.PlaneGeometry(2.15, 2.15);
  haloGeo.rotateX(-Math.PI / 2);
  haloGeo.setAttribute('aLampData', new THREE.InstancedBufferAttribute(new Float32Array(lampDataArr), 2));

  const haloMat = new THREE.ShaderMaterial({
    vertexShader: LAMP_HALO_VERT,
    fragmentShader: LAMP_HALO_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uGlowStrength: { value: 0.26 },
      uReveal: { value: 0 },
      uGlowColor: { value: new THREE.Color(0xffcc7e) },
    },
  });

  const haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, Math.max(lamps.length, 1));
  haloMesh.name = 'diorama_city_lamp_halos';
  haloMesh.count = lamps.length;
  haloMesh.frustumCulled = false;
  haloMesh.raycast = () => {};
  haloMesh.renderOrder = -10;

  for (let i = 0; i < lamps.length; i++) {
    const l = lamps[i];
    dummy.position.set(l.localX, 0, l.localZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampMesh.setMatrixAt(i, dummy.matrix);

    dummy.position.set(l.localX, 0.016, l.localZ);
    dummy.updateMatrix();
    haloMesh.setMatrixAt(i, dummy.matrix);
  }
  lampMesh.instanceMatrix.needsUpdate = true;
  haloMesh.instanceMatrix.needsUpdate = true;
  root.add(lampMesh, haloMesh);

  const scratchFog = new THREE.Color();
  let disposed = false;

  const update: CityDioramaVolumesController['update'] = (params) => {
    if (disposed) return;
    const active = params.visible && params.reveal > 0.01;
    root.visible = active;
    if (!active) return;

    root.position.set(params.centerX, bounds.groundY, params.centerZ);

    // 2D->3D 入场平滑拔地升起
    const lift = 0.08 + 0.92 * params.reveal;
    towerMesh.scale.set(1, lift, 1);
    lampMesh.scale.set(1, lift, 1);

    scratchFog.copy(params.solar.backdropFloorColor).lerp(params.solar.backdropHorizonColor, 0.38);
    towerMat.uniforms.uSunDir.value.copy(params.solar.sunDir);
    towerMat.uniforms.uFogColor.value.copy(scratchFog);
    towerMat.uniforms.uDayWeight.value = params.dayWeight;
    towerMat.uniforms.uSunsetWeight.value = params.sunsetWeight;
    towerMat.uniforms.uNightWeight.value = params.nightWeight;
    towerMat.uniforms.uReveal.value = params.reveal;
    towerMat.uniforms.uWeatherDim.value = params.weatherDim;

    const duskOrNight = clamp(params.nightWeight + params.sunsetWeight * 0.65, 0, 1);
    lampMat.uniforms.uDuskOrNight.value = duskOrNight;
    lampMat.uniforms.uReveal.value = params.reveal;

    const showHalos = duskOrNight > 0.08;
    haloMesh.visible = showHalos;
    if (showHalos) {
      const breathe = 0.95 + 0.05 * Math.sin(params.elapsedSec * 1.1);
      haloMat.uniforms.uGlowStrength.value = 0.26 * duskOrNight * breathe;
      haloMat.uniforms.uReveal.value = params.reveal;
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    towerGeo.dispose();
    towerMat.dispose();
    lampGeo.dispose();
    lampMat.dispose();
    haloGeo.dispose();
    haloMat.dispose();
    root.clear();
  };

  return {
    root,
    towerCount: towers.length,
    lampCount: lamps.length,
    towerFootprintsM: footprints,
    update,
    dispose,
  };
}

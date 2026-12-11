import * as THREE from 'three';
import {
  buildCrossedRibbonGeometry,
  createHoloHudRingShaderMaterial,
  createMicroStardustShaderMaterial,
  OPTICAL_PALETTES,
} from '../assets/poweredFxShaders';
import { mm } from '../core/geometryUtils';
import {
  resolveVehicleInwardNormal2D,
  type BuiltThreeFloorPlan,
} from '../core/sceneCompiler';
import type { CompiledFloorPlan } from '../core/types';
import type { SmartHomeState } from './smartHomeTypes';

export type VehicleFxShaderKind =
  | 'ev_energy_flow'
  | 'headlamp_cone'
  | 'laser_guide_line'
  | 'cabin_thermal_filament';

// ============================================================================
// 1. Shader 1：EV 悬链激光能量流丝（GLSL Bezier Laser Energy Flow）
// ============================================================================

const EV_ENERGY_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const EV_ENERGY_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uIntensity;
uniform float uSpeed;
uniform float uPhase;

void main() {
  float across = abs(vUv.y * 2.0 - 1.0);
  float edgeMask = smoothstep(1.0, 0.64, across);
  // 极细手术刀级玉白核芯 + 物理高斯羽化翡翠/玉青光晕（绝无硬边发糊）
  float core = pow(max(0.0, 1.0 - across), 6.0) * edgeMask;
  float halo = exp(-across * across * 9.2) * 0.56 * edgeMask;

  // 两端柔顺羽化（贴合枪口与充电口）
  float endFade = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);

  // 高速定向脉冲能量簇（从充电桩流向车身充电口）
  float p1 = fract(vUv.x * 2.4 - uTime * uSpeed + uPhase);
  float comet1 = smoothstep(0.0, 0.08, p1) * smoothstep(0.62, 0.1, p1);
  float spear1 = pow(max(0.0, 1.0 - abs(p1 - 0.1) * 9.5), 3.0);

  float p2 = fract(vUv.x * 4.8 - uTime * (uSpeed * 1.35) + uPhase * 1.7 + 0.45);
  float microPulse = pow(max(0.0, 1.0 - abs(p2 - 0.15) * 11.0), 2.6) * 0.55;

  float pulse = 0.28 + 0.78 * comet1 + 0.85 * spear1 + microPulse;

  vec3 col = uHaloColor * halo * (0.98 + 0.72 * comet1) + uCoreColor * core * (1.08 + 1.25 * spear1 + 0.55 * microPulse);
  float alpha = clamp((core * 1.12 + halo * 0.76) * pulse * endFade * uIntensity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createEvEnergyFlowShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  speed?: number;
  phase?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: EV_ENERGY_VERT,
    fragmentShader: EV_ENERGY_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.eco.core) },
      uHaloColor: { value: new THREE.Color(opts?.haloColor ?? OPTICAL_PALETTES.eco.halo) },
      uIntensity: { value: opts?.intensity ?? 1.0 },
      uSpeed: { value: opts?.speed ?? 1.4 },
      uPhase: { value: opts?.phase ?? 0 },
    },
  });
  mat.userData.vehicleShaderKind = 'ev_energy_flow' satisfies VehicleFxShaderKind;
  return mat;
}

// ============================================================================
// 2. Shader 2：迎宾前照激光光锥（Soft Volumetric Headlamp Cone）
// ============================================================================

const HEADLAMP_CONE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const HEADLAMP_CONE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uColor;
uniform float uIntensity;

void main() {
  // vUv.y: 0 = 灯口起点，1 = 远端投影消散
  float axial = smoothstep(0.0, 0.08, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.65);
  float lateral = abs(vUv.x * 2.0 - 1.0);
  float edge = pow(max(0.0, 1.0 - lateral), 2.3) * smoothstep(1.0, 0.72, lateral);
  float centerBeam = exp(-lateral * 4.5) * 0.45;
  float shimmer = 0.94 + 0.06 * sin(uTime * 3.0 + vUv.y * 6.0);
  float alpha = clamp((edge * 0.48 + centerBeam * 0.34) * axial * shimmer * uIntensity, 0.0, 0.75);
  if (alpha < 0.003) discard;
  vec3 col = mix(uColor, vec3(1.0), centerBeam * 0.55);
  gl_FragColor = vec4(col, alpha);
}
`;

export function createHeadlampConeShaderMaterial(opts?: {
  color?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: HEADLAMP_CONE_VERT,
    fragmentShader: HEADLAMP_CONE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(opts?.color ?? 0xdff5ff) },
      uIntensity: { value: opts?.intensity ?? 0 },
    },
  });
  mat.userData.vehicleShaderKind = 'headlamp_cone' satisfies VehicleFxShaderKind;
  return mat;
}

// ============================================================================
// 3. Shader 3：车库地坪极细激光泊车导引线（Laser Parking Guide Strip）
// ============================================================================

const LASER_GUIDE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LASER_GUIDE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uIntensity;
uniform float uDirection;

void main() {
  float across = abs(vUv.y * 2.0 - 1.0);
  float edgeMask = smoothstep(1.0, 0.7, across);
  float core = pow(max(0.0, 1.0 - across), 5.4) * edgeMask;
  float halo = exp(-across * 4.0) * 0.45 * edgeMask;

  float endFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);

  // 沿泊车方向的精密激光标尺脉冲（极细、锐利、科技感）
  float flow = fract(vUv.x * 6.0 - uTime * 1.15 * uDirection);
  float chevron = smoothstep(0.0, 0.14, flow) * smoothstep(0.56, 0.16, flow);
  float tick = pow(max(0.0, 1.0 - abs(flow - 0.16) * 8.5), 2.5);

  float pulse = 0.34 + 0.62 * chevron + 0.65 * tick;
  vec3 col = uHaloColor * halo + uCoreColor * core * (0.85 + 0.65 * tick);
  float alpha = clamp((core * 0.9 + halo * 0.56) * pulse * endFade * uIntensity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createLaserGuideLineShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  direction?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: LASER_GUIDE_VERT,
    fragmentShader: LASER_GUIDE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.eco.core) },
      uHaloColor: { value: new THREE.Color(opts?.haloColor ?? OPTICAL_PALETTES.eco.halo) },
      uIntensity: { value: opts?.intensity ?? 0 },
      uDirection: { value: opts?.direction ?? 1.0 },
    },
  });
  mat.userData.vehicleShaderKind = 'laser_guide_line' satisfies VehicleFxShaderKind;
  return mat;
}

// ============================================================================
// 4. Shader 4：远程备车座舱热能微流丝（Cabin Thermal Micro-Filaments）
// ============================================================================

const CABIN_THERMAL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CABIN_THERMAL_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform vec3 uCoreColor;
uniform vec3 uHaloColor;
uniform float uIntensity;
uniform float uDirection;
uniform float uPhase;

void main() {
  float across = abs(vUv.y * 2.0 - 1.0);
  float edgeMask = smoothstep(1.0, 0.72, across);
  float core = pow(max(0.0, 1.0 - across), 4.8) * edgeMask;
  float halo = exp(-across * 4.2) * 0.5 * edgeMask;

  float alongFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);

  // 柔和上升热浪 / 下沉冰青微流光
  float wave = fract(vUv.x * 1.8 - uTime * 0.72 * uDirection + uPhase);
  float wisp = smoothstep(0.0, 0.16, wave) * smoothstep(0.82, 0.18, wave);
  float glint = pow(max(0.0, 1.0 - abs(wave - 0.18) * 7.2), 2.4);

  float energy = 0.42 + 0.85 * wisp + 0.85 * glint;
  vec3 col = uHaloColor * halo * (1.05 + 0.62 * wisp) + uCoreColor * core * (1.1 + 0.95 * glint);
  float alpha = clamp((core * 1.05 + halo * 0.72) * energy * alongFade * uIntensity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createCabinThermalFilamentShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  direction?: number;
  phase?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: CABIN_THERMAL_VERT,
    fragmentShader: CABIN_THERMAL_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.warm.core) },
      uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0xf59e0b) },
      uIntensity: { value: opts?.intensity ?? 0 },
      uDirection: { value: opts?.direction ?? 1.0 },
      uPhase: { value: opts?.phase ?? 0 },
    },
  });
  mat.userData.vehicleShaderKind = 'cabin_thermal_filament' satisfies VehicleFxShaderKind;
  return mat;
}

// ============================================================================
// 5. 「人 · 车 · 家」全生态 3D 特效控制器（零泄漏 + 实时联动）
// ============================================================================

export interface CarHomeFxController {
  root: THREE.Group;
  update: (state: SmartHomeState, dtSec: number, elapsedSec: number) => void;
  getShaderMaterials: () => THREE.ShaderMaterial[];
  /** 返回当前驻留显存的活跃几何体与着色器材质数量（供停充即时释放与零泄漏核验） */
  getActiveGpuResourceCounts: () => { geometries: number; materials: number };
  dispose: () => void;
}

interface ActiveRoofChargeBundle {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  mat: THREE.ShaderMaterial;
}

interface VehicleFxRig {
  vehicleItemId: string;
  bayIndex: 1 | 2;
  roomId: string;
  carHolder: THREE.Group;
  /** 车身前向 (+Z) 与车库门洞室内法向的对齐符号（+1 = 车头朝内，-1 = 车头朝门） */
  inwardDotForwardSign: 1 | -1;
  roofChargeY: number;
  roofChargeZ: number;
  headlightConesGroup: THREE.Group;
  headlightConeMat: THREE.ShaderMaterial;
  thermalGroup: THREE.Group;
  thermalMats: THREE.ShaderMaterial[];
  thermalDustMat: THREE.ShaderMaterial;
  bayGuideGroup: THREE.Group;
  bayGuideMats: THREE.ShaderMaterial[];
  /** 车顶极简充电进度条（按需挂载、停充当帧立即 remove + dispose，零显存常驻） */
  activeRoofCharge: ActiveRoofChargeBundle | null;
}

interface ActiveChargerFxBundle {
  geos: THREE.BufferGeometry[];
  mats: THREE.ShaderMaterial[];
  flowMats: THREE.ShaderMaterial[];
  dustMat: THREE.ShaderMaterial;
  portRingMat: THREE.ShaderMaterial;
  wallRingMat: THREE.ShaderMaterial;
}

interface ChargerFxRig {
  chargerItemId: string;
  bayIndex: 1 | 2;
  roomId: string;
  group: THREE.Group;
  startWorld: THREE.Vector3;
  endWorld: THREE.Vector3;
  activeBundle: ActiveChargerFxBundle | null;
}

function buildHeadlampConeGeometry(lengthM: number, startWidthM: number, endWidthM: number): THREE.BufferGeometry {
  // 水平扁平梯形光扇，贴地微倾，从车头向外平滑展开
  const pos = new Float32Array([
    -startWidthM * 0.5, 0, 0,
    startWidthM * 0.5, 0, 0,
    -endWidthM * 0.5, -0.36, lengthM,
    endWidthM * 0.5, -0.36, lengthM,
  ]);
  const uvs = new Float32Array([
    0, 0,
    1, 0,
    0, 1,
    1, 1,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  geo.computeBoundingSphere();
  return geo;
}

function buildFlatStripGeometry(lengthM: number, widthM: number): THREE.BufferGeometry {
  // 水平贴地超细激光条：u 沿 lengthM (+Z)，v 跨 widthM (±X)
  const hw = widthM * 0.5;
  const hl = lengthM * 0.5;
  const pos = new Float32Array([
    -hw, 0, -hl,
    hw, 0, -hl,
    -hw, 0, hl,
    hw, 0, hl,
  ]);
  const uvs = new Float32Array([
    0, 0,
    0, 1,
    1, 0,
    1, 1,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  geo.computeBoundingSphere();
  return geo;
}

export function createCarHomeFxController(
  compiled: CompiledFloorPlan,
  built: BuiltThreeFloorPlan
): CarHomeFxController {
  const root = new THREE.Group();
  root.name = 'car_home_fx_root';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.ShaderMaterial[] = [];
  const vehicleRigs: VehicleFxRig[] = [];
  const chargerRigs: ChargerFxRig[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.ShaderMaterial>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  // 先确保世界矩阵就绪，便于读取充电桩挂枪口与车体充电口精准世界坐标
  built.root.updateMatrixWorld(true);

  const carItems = compiled.resolvedItems.filter((it) => it.asset.id === 'car_sedan');
  const chargerItems = compiled.resolvedItems.filter((it) => it.asset.id === 'ev_charger_wallbox');

  // 1. 为每台新能源车构建：迎宾前照光锥 + 车位极细激光导引线 + 座舱预温热能微流丝 + 车顶极简充电光条
  carItems.forEach((carResolved, idx) => {
    const entry = built.itemGroups.get(carResolved.spec.id);
    if (!entry) return;
    const carHolder = entry.group;
    const carModel = carHolder.children[0];
    const bayIndex: 1 | 2 = idx === 0 ? 1 : 2;
    const wM = mm(carResolved.size.width);
    const dM = mm(carResolved.size.depth);
    const hM = mm(carResolved.size.height);

    // A) 迎宾前照激光光锥（跟随车体移动）
    const headlightConesGroup = new THREE.Group();
    headlightConesGroup.name = `car_headlight_cones_${carResolved.spec.id}`;
    const headlightConeMat = trackMat(
      createHeadlampConeShaderMaterial({ color: 0xe6f6ff, intensity: 0 })
    );
    const coneGeo = trackGeo(buildHeadlampConeGeometry(3.35, 0.34, 1.56));
    for (const sx of [-1, 1] as const) {
      const cone = new THREE.Mesh(coneGeo, headlightConeMat);
      cone.position.set(sx * (wM * 0.3), hM * 0.44, dM * 0.49);
      cone.renderOrder = 6;
      headlightConesGroup.add(cone);
    }
    headlightConesGroup.visible = false;
    carHolder.add(headlightConesGroup);

    // B) 车位地坪极细激光泊车导引线（固定在车位地面 y = 0.009m）
    const bayGuideGroup = new THREE.Group();
    bayGuideGroup.name = `car_bay_guide_${carResolved.spec.id}`;
    bayGuideGroup.position.set(mm(carResolved.xMm), 0.009, mm(carResolved.yMm));
    bayGuideGroup.rotation.y = carResolved.rotationRad;
    const bayGuideMats: THREE.ShaderMaterial[] = [];

    const sideStripGeo = trackGeo(buildFlatStripGeometry(dM + 0.96, 0.052));
    const sideMat = trackMat(
      createLaserGuideLineShaderMaterial({
        coreColor: OPTICAL_PALETTES.eco.core,
        haloColor: OPTICAL_PALETTES.eco.halo,
        direction: 1.0,
        intensity: 0,
      })
    );
    bayGuideMats.push(sideMat);
    for (const sx of [-1, 1] as const) {
      const strip = new THREE.Mesh(sideStripGeo, sideMat);
      strip.position.set(sx * (wM * 0.5 + 0.18), 0, -0.15);
      strip.renderOrder = 5;
      bayGuideGroup.add(strip);
    }
    // 车头止轮激光横线
    const stopStripGeo = trackGeo(buildFlatStripGeometry(wM + 0.44, 0.056));
    const stopMat = trackMat(
      createLaserGuideLineShaderMaterial({
        coreColor: OPTICAL_PALETTES.cool.core,
        haloColor: OPTICAL_PALETTES.cool.halo,
        direction: 1.0,
        intensity: 0,
      })
    );
    bayGuideMats.push(stopMat);
    const stopBar = new THREE.Mesh(stopStripGeo, stopMat);
    stopBar.rotation.y = Math.PI * 0.5;
    stopBar.position.set(0, 0, dM * 0.5 + 0.16);
    stopBar.renderOrder = 5;
    bayGuideGroup.add(stopBar);

    bayGuideGroup.visible = false;
    root.add(bayGuideGroup);

    // C) 远程备车座舱热能微流丝（12 条极细流光曲线环绕全景天幕与风挡 + 上升星尘）
    const thermalGroup = new THREE.Group();
    thermalGroup.name = `car_cabin_thermal_${carResolved.spec.id}`;
    const cabinCenter =
      (carModel?.userData?.cabinCenterLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0, hM * 0.76, -dM * 0.06);
    const cabinSize = (carModel?.userData?.cabinSizeM as
      | { w: number; h: number; d: number }
      | undefined) ?? { w: wM * 0.74, h: hM * 0.44, d: dM * 0.5 };
    const thermalMats: THREE.ShaderMaterial[] = [];

    const filamentCount = 14;
    for (let i = 0; i < filamentCount; i++) {
      const ang = (i / filamentCount) * Math.PI * 2;
      const rx = cabinSize.w * 0.62;
      const rz = cabinSize.d * 0.6;
      const x0 = Math.cos(ang) * rx;
      const z0 = cabinCenter.z + Math.sin(ang) * rz;
      const y0 = cabinCenter.y - cabinSize.h * 0.14;
      const y1 = cabinCenter.y + cabinSize.h * 0.58 + 0.56;
      const swirl = (i % 2 === 0 ? 1 : -1) * 0.32;

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x0, y0, z0),
        new THREE.Vector3(
          Math.cos(ang + swirl * 0.4) * rx * 0.96,
          y0 + (y1 - y0) * 0.36,
          cabinCenter.z + Math.sin(ang + swirl * 0.4) * rz * 0.96
        ),
        new THREE.Vector3(
          Math.cos(ang + swirl * 0.85) * rx * 0.82,
          y0 + (y1 - y0) * 0.72,
          cabinCenter.z + Math.sin(ang + swirl * 0.85) * rz * 0.84
        ),
        new THREE.Vector3(
          Math.cos(ang + swirl * 1.2) * rx * 0.56,
          y1,
          cabinCenter.z + Math.sin(ang + swirl * 1.2) * rz * 0.58
        ),
      ]);
      const ribGeo = trackGeo(buildCrossedRibbonGeometry(curve, 0.034, 30));
      const ribMat = trackMat(
        createCabinThermalFilamentShaderMaterial({
          phase: i * 0.21,
          intensity: 0,
        })
      );
      thermalMats.push(ribMat);
      const ribMesh = new THREE.Mesh(ribGeo, ribMat);
      ribMesh.renderOrder = 7;
      thermalGroup.add(ribMesh);
    }

    // 座舱热能星尘微粒
    const dustCount = 42;
    const dustPos = new Float32Array(dustCount * 3);
    const dustSeed = new Float32Array(dustCount);
    const dustSize = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const rFactor = 0.55 + (i % 5) * 0.11;
      dustPos[i * 3] = Math.cos(a) * cabinSize.w * 0.54 * rFactor;
      dustPos[i * 3 + 1] = cabinCenter.y - cabinSize.h * 0.2 + ((i * 0.17) % 1) * 0.72;
      dustPos[i * 3 + 2] = cabinCenter.z + Math.sin(a) * cabinSize.d * 0.5 * rFactor;
      dustSeed[i] = (i * 0.31) % 1;
      dustSize[i] = 0.8 + (i % 3) * 0.35;
    }
    const dustGeo = trackGeo(new THREE.BufferGeometry());
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeed, 1));
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSize, 1));
    const thermalDustMat = trackMat(
      createMicroStardustShaderMaterial({
        coreColor: OPTICAL_PALETTES.warm.core,
        haloColor: 0xf59e0b,
        opacity: 0,
        sizeScale: 1.48,
        speed: 1.15,
      })
    );
    const thermalDust = new THREE.Points(dustGeo, thermalDustMat);
    thermalDust.renderOrder = 7;
    thermalGroup.add(thermalDust);

    thermalGroup.visible = false;
    carHolder.add(thermalGroup);

    // D) 车顶极简电池充电微光进度条：按需挂载，停充当帧立即 remove + dispose() 释放几何与着色程序
    const [inwardX, inwardZ] = resolveVehicleInwardNormal2D(
      compiled,
      carResolved.xMm,
      carResolved.yMm,
      carResolved.rotationRad
    );
    const fwdX = Math.sin(carResolved.rotationRad);
    const fwdZ = Math.cos(carResolved.rotationRad);
    const inwardDotForwardSign: 1 | -1 = inwardX * fwdX + inwardZ * fwdZ >= 0 ? 1 : -1;

    vehicleRigs.push({
      vehicleItemId: carResolved.spec.id,
      bayIndex,
      roomId: carResolved.spec.roomId ?? 'garage',
      carHolder,
      inwardDotForwardSign,
      roofChargeY: hM + 0.055,
      roofChargeZ: -dM * 0.06,
      headlightConesGroup,
      headlightConeMat,
      thermalGroup,
      thermalMats,
      thermalDustMat,
      bayGuideGroup,
      bayGuideMats,
      activeRoofCharge: null,
    });
  });

  const mountRoofCharge = (rig: VehicleFxRig): ActiveRoofChargeBundle => {
    if (rig.activeRoofCharge) return rig.activeRoofCharge;
    const mat = createEvEnergyFlowShaderMaterial({
      coreColor: OPTICAL_PALETTES.eco.core,
      haloColor: OPTICAL_PALETTES.eco.halo,
      speed: 0.9,
      intensity: 0,
    });
    const geo = buildFlatStripGeometry(0.96, 0.038);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `car_roof_charge_bar_${rig.vehicleItemId}`;
    mesh.position.set(0, rig.roofChargeY, rig.roofChargeZ);
    mesh.renderOrder = 7;
    rig.carHolder.add(mesh);
    const bundle: ActiveRoofChargeBundle = { mesh, geo, mat };
    rig.activeRoofCharge = bundle;
    return bundle;
  };

  const releaseRoofCharge = (rig: VehicleFxRig): void => {
    const bundle = rig.activeRoofCharge;
    if (!bundle) return;
    rig.carHolder.remove(bundle.mesh);
    bundle.geo.dispose();
    bundle.mat.dispose();
    rig.activeRoofCharge = null;
  };

  // 2. 为每台壁挂 EV 充电桩登记锚点（按需挂载、停充即时 dispose() 释放 GPU 几何体与着色器材质，零显存驻留）
  const mountChargerBundle = (chRig: ChargerFxRig): ActiveChargerFxBundle => {
    if (chRig.activeBundle) return chRig.activeBundle;
    const { startWorld, endWorld, group: fxGroup } = chRig;
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.ShaderMaterial[] = [];
    const flowMats: THREE.ShaderMaterial[] = [];

    const mid1 = startWorld.clone().lerp(endWorld, 0.34);
    mid1.y = startWorld.y * 0.62 + endWorld.y * 0.38 - 0.02;
    const mid2 = startWorld.clone().lerp(endWorld, 0.68);
    mid2.y = startWorld.y * 0.35 + endWorld.y * 0.65 - 0.03;

    const mainCurve = new THREE.CatmullRomCurve3([startWorld, mid1, mid2, endWorld]);

    // 主极细激光能量流丝（52mm 十字光学窄带，白热核芯锋利极细且远近均明显）
    const mainRibGeo = buildCrossedRibbonGeometry(mainCurve, 0.052, 48);
    geos.push(mainRibGeo);
    const mainFlowMat = createEvEnergyFlowShaderMaterial({
      coreColor: OPTICAL_PALETTES.eco.core,
      haloColor: OPTICAL_PALETTES.eco.halo,
      speed: 1.45,
      phase: 0,
      intensity: 0,
    });
    mats.push(mainFlowMat);
    flowMats.push(mainFlowMat);
    const mainRibMesh = new THREE.Mesh(mainRibGeo, mainFlowMat);
    mainRibMesh.renderOrder = 8;
    fxGroup.add(mainRibMesh);

    // 双螺旋伴随微流丝
    for (let strand = 0; strand < 2; strand++) {
      const strandPts: THREE.Vector3[] = [];
      const steps = 20;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const base = mainCurve.getPoint(t);
        const env = Math.sin(t * Math.PI);
        const phaseAngle = t * Math.PI * 5 + strand * Math.PI;
        const rad = 0.028 * env;
        strandPts.push(
          new THREE.Vector3(
            base.x + Math.cos(phaseAngle) * rad,
            base.y + Math.sin(phaseAngle) * rad,
            base.z + Math.cos(phaseAngle + 0.8) * rad * 0.6
          )
        );
      }
      const strandCurve = new THREE.CatmullRomCurve3(strandPts);
      const strandGeo = buildCrossedRibbonGeometry(strandCurve, 0.028, 36);
      geos.push(strandGeo);
      const strandMat = createEvEnergyFlowShaderMaterial({
        coreColor: 0xe8fbff,
        haloColor: 0x38d9ff,
        speed: 1.85,
        phase: strand * 0.5 + 0.2,
        intensity: 0,
      });
      mats.push(strandMat);
      flowMats.push(strandMat);
      const strandMesh = new THREE.Mesh(strandGeo, strandMat);
      strandMesh.renderOrder = 8;
      fxGroup.add(strandMesh);
    }

    // 沿弧线漂移的能量星尘微粒
    const sparkCount = 34;
    const sparkPos = new Float32Array(sparkCount * 3);
    const sparkSeed = new Float32Array(sparkCount);
    const sparkSize = new Float32Array(sparkCount);
    for (let i = 0; i < sparkCount; i++) {
      const t = (i + 0.5) / sparkCount;
      const pt = mainCurve.getPoint(t);
      const jitter = 0.025;
      sparkPos[i * 3] = pt.x + Math.sin(i * 1.9) * jitter;
      sparkPos[i * 3 + 1] = pt.y + Math.cos(i * 2.3) * jitter;
      sparkPos[i * 3 + 2] = pt.z + Math.sin(i * 2.7) * jitter;
      sparkSeed[i] = t;
      sparkSize[i] = 0.75 + (i % 3) * 0.35;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(sparkSeed, 1));
    sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(sparkSize, 1));
    geos.push(sparkGeo);
    const dustMat = createMicroStardustShaderMaterial({
      coreColor: OPTICAL_PALETTES.eco.core,
      haloColor: OPTICAL_PALETTES.eco.halo,
      opacity: 0,
      sizeScale: 0.95,
      speed: 1.4,
    });
    mats.push(dustMat);
    const sparkPts = new THREE.Points(sparkGeo, dustMat);
    sparkPts.renderOrder = 8;
    fxGroup.add(sparkPts);

    // 充电口极细光学微环
    const portRingGeo = new THREE.PlaneGeometry(0.3, 0.3);
    geos.push(portRingGeo);
    const portRingMat = createHoloHudRingShaderMaterial({
      coreColor: OPTICAL_PALETTES.eco.core,
      haloColor: OPTICAL_PALETTES.eco.halo,
      opacity: 0,
      radius1: 0.68,
      thickness1: 0.018,
    });
    mats.push(portRingMat);
    const portRing = new THREE.Mesh(portRingGeo, portRingMat);
    portRing.position.copy(endWorld);
    portRing.lookAt(startWorld.x, endWorld.y, startWorld.z);
    portRing.renderOrder = 8;
    fxGroup.add(portRing);

    // 充电桩枪口细环绿光
    const wallRingGeo = new THREE.PlaneGeometry(0.24, 0.24);
    geos.push(wallRingGeo);
    const wallRingMat = createHoloHudRingShaderMaterial({
      coreColor: OPTICAL_PALETTES.eco.core,
      haloColor: OPTICAL_PALETTES.eco.halo,
      opacity: 0,
      radius1: 0.72,
      thickness1: 0.018,
    });
    mats.push(wallRingMat);
    const wallRing = new THREE.Mesh(wallRingGeo, wallRingMat);
    wallRing.position.copy(startWorld);
    wallRing.lookAt(endWorld.x, startWorld.y, endWorld.z);
    wallRing.renderOrder = 8;
    fxGroup.add(wallRing);

    const bundle: ActiveChargerFxBundle = {
      geos,
      mats,
      flowMats,
      dustMat,
      portRingMat,
      wallRingMat,
    };
    chRig.activeBundle = bundle;
    return bundle;
  };

  const releaseChargerBundle = (chRig: ChargerFxRig): void => {
    const bundle = chRig.activeBundle;
    if (!bundle) return;
    chRig.group.clear();
    for (const g of bundle.geos) g.dispose();
    for (const m of bundle.mats) m.dispose();
    chRig.activeBundle = null;
  };

  chargerItems.forEach((chargerResolved, idx) => {
    const chEntry = built.itemGroups.get(chargerResolved.spec.id);
    if (!chEntry) return;
    const bayIndex: 1 | 2 = idx === 0 ? 1 : 2;
    const targetCarRig =
      vehicleRigs.find((v) => v.bayIndex === bayIndex) ?? vehicleRigs[0];
    if (!targetCarRig) return;

    const chModel = chEntry.group.children[0];
    const carModel = targetCarRig.carHolder.children[0];

    const startLocal =
      (chModel?.userData?.cableAnchorLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0.15, -0.1, 0.09);
    const endLocal =
      (carModel?.userData?.chargePortLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0.92, 0.72, -1.25);

    const startWorld = chEntry.group.localToWorld(startLocal.clone());
    const endWorld = targetCarRig.carHolder.localToWorld(endLocal.clone());

    const fxGroup = new THREE.Group();
    fxGroup.name = `ev_charging_fx_${chargerResolved.spec.id}`;
    fxGroup.visible = false;
    root.add(fxGroup);

    chargerRigs.push({
      chargerItemId: chargerResolved.spec.id,
      bayIndex,
      roomId: chargerResolved.spec.roomId ?? 'garage',
      group: fxGroup,
      startWorld,
      endWorld,
      activeBundle: null,
    });
  });

  const warmCore = new THREE.Color(OPTICAL_PALETTES.warm.core);
  const warmHalo = new THREE.Color(0xf59e0b);
  const coolCore = new THREE.Color(OPTICAL_PALETTES.cool.core);
  const coolHalo = new THREE.Color(OPTICAL_PALETTES.cool.halo);

  return {
    root,
    update(state, _dtSec, elapsedSec) {
      const anyGarageDoorOpen = state.garageDoors.some((gd) => gd.openPercent > 5);

      // 1. 驱动车辆特效（迎宾大灯光锥 / 地坪激光导引 / 座舱预温热能微流丝 / 车顶充电呼吸条）
      for (const rig of vehicleRigs) {
        const vState = state.vehicles.find((v) => v.itemId === rig.vehicleItemId);
        if (!vState) continue;

        const holder = built.itemGroups.get(rig.vehicleItemId)?.group;
        const vehicleOpacity =
          typeof holder?.userData?.vehicleOpacity === 'number'
            ? (holder.userData.vehicleOpacity as number)
            : 1;
        const vehicleVisible = holder ? holder.visible && vehicleOpacity > 0.02 : true;

        const showHeadlamp =
          vehicleVisible &&
          (vState.headlightsOn || vState.presence === 'arriving') &&
          vState.presence !== 'away';
        rig.headlightConesGroup.visible = showHeadlamp;
        rig.headlightConeMat.uniforms.uTime.value = elapsedSec;
        rig.headlightConeMat.uniforms.uIntensity.value = showHeadlamp
          ? (vState.presence === 'arriving' ? 1.18 : 0.72) * vehicleOpacity
          : 0;

        const showGuide =
          anyGarageDoorOpen || vState.presence === 'arriving' || vState.presence === 'departing';
        rig.bayGuideGroup.visible = showGuide;
        const motionDir =
          (vState.presence === 'departing' ? -1.0 : 1.0) * rig.inwardDotForwardSign;
        for (const gm of rig.bayGuideMats) {
          gm.uniforms.uTime.value = elapsedSec;
          gm.uniforms.uDirection.value = motionDir;
          gm.uniforms.uIntensity.value = showGuide ? 1.25 : 0;
        }

        // 着色器侧二次安全门禁：逻辑与 3D 物理门板均必须完全闭合（<= 0.5%）才允许呈现座舱预温热流丝
        const roomDoors = state.garageDoors.filter((gd) => gd.roomId === rig.roomId);
        const doorsToCheck = roomDoors.length > 0 ? roomDoors : state.garageDoors;
        const allDoorsClosed = doorsToCheck.every(
          (gd) =>
            gd.openPercent <= 0.05 && built.getGarageDoorActualOpenFraction(gd.openingId) <= 0.005
        );
        const preMode = vState.cabinPrecondition;
        const showThermal = preMode !== 'off' && vState.presence !== 'away' && allDoorsClosed;
        rig.thermalGroup.visible = showThermal;
        if (showThermal) {
          const isHeat = preMode === 'heating';
          const cCore = isHeat ? warmCore : coolCore;
          const cHalo = isHeat ? warmHalo : coolHalo;
          const dir = isHeat ? 1.0 : -1.0;
          for (const tm of rig.thermalMats) {
            tm.uniforms.uTime.value = elapsedSec;
            tm.uniforms.uCoreColor.value.copy(cCore);
            tm.uniforms.uHaloColor.value.copy(cHalo);
            tm.uniforms.uDirection.value = dir;
            tm.uniforms.uIntensity.value = 1.38;
          }
          rig.thermalDustMat.uniforms.uTime.value = elapsedSec;
          rig.thermalDustMat.uniforms.uCoreColor.value.copy(cCore);
          rig.thermalDustMat.uniforms.uHaloColor.value.copy(cHalo);
          rig.thermalDustMat.uniforms.uOpacity.value = 0.96;
        } else {
          for (const tm of rig.thermalMats) tm.uniforms.uIntensity.value = 0;
          rig.thermalDustMat.uniforms.uOpacity.value = 0;
        }

        // 检查该车位充电桩是否正在充电 → 按需挂载车顶充电呼吸条，停充当帧立即 dispose() 释放几何与着色程序
        const bayCharger = state.evChargers.find(
          (ch) => ch.bayIndex === rig.bayIndex && ch.charging && ch.powerKw > 0
        );
        const isCharging = Boolean(bayCharger && vState.presence === 'parked_home');
        if (isCharging) {
          const roof = mountRoofCharge(rig);
          roof.mat.uniforms.uTime.value = elapsedSec;
          roof.mat.uniforms.uIntensity.value = 1.18;
        } else {
          releaseRoofCharge(rig);
        }
      }

      // 2. 驱动 EV 充电悬链激光能量流丝（按需挂载，停充立即熄灭并 dispose() 释放 GPU 几何体与着色器）
      for (const chRig of chargerRigs) {
        const chState = state.evChargers.find((c) => c.itemId === chRig.chargerItemId);
        const bayVehicle = state.vehicles.find((v) => v.bayIndex === chRig.bayIndex);
        const active = Boolean(
          chState &&
            chState.charging &&
            chState.powerKw > 0 &&
            (!bayVehicle || bayVehicle.presence === 'parked_home')
        );
        chRig.group.visible = active;
        if (active && chState) {
          const bundle = mountChargerBundle(chRig);
          const speedScale = Math.max(0.75, Math.min(2.0, chState.powerKw / 7.5));
          for (let i = 0; i < bundle.flowMats.length; i++) {
            const fm = bundle.flowMats[i];
            fm.uniforms.uTime.value = elapsedSec;
            fm.uniforms.uSpeed.value = (i === 0 ? 1.3 : 1.7) * speedScale;
            fm.uniforms.uIntensity.value = i === 0 ? 1.32 : 0.98;
          }
          bundle.dustMat.uniforms.uTime.value = elapsedSec;
          bundle.dustMat.uniforms.uOpacity.value = 0.98;
          bundle.portRingMat.uniforms.uTime.value = elapsedSec;
          bundle.portRingMat.uniforms.uOpacity.value = 1.0;
          bundle.wallRingMat.uniforms.uTime.value = elapsedSec;
          bundle.wallRingMat.uniforms.uOpacity.value = 0.95;
        } else {
          releaseChargerBundle(chRig);
        }
      }
    },
    getShaderMaterials() {
      const live: THREE.ShaderMaterial[] = [...ownedMats];
      for (const rig of vehicleRigs) {
        if (rig.activeRoofCharge) {
          live.push(rig.activeRoofCharge.mat);
        }
      }
      for (const chRig of chargerRigs) {
        if (chRig.activeBundle) {
          live.push(...chRig.activeBundle.mats);
        }
      }
      return live;
    },
    getActiveGpuResourceCounts() {
      let geometries = ownedGeos.length;
      let materials = ownedMats.length;
      for (const rig of vehicleRigs) {
        if (rig.activeRoofCharge) {
          geometries += 1;
          materials += 1;
        }
      }
      for (const chRig of chargerRigs) {
        if (chRig.activeBundle) {
          geometries += chRig.activeBundle.geos.length;
          materials += chRig.activeBundle.mats.length;
        }
      }
      return { geometries, materials };
    },
    dispose() {
      for (const chRig of chargerRigs) {
        releaseChargerBundle(chRig);
      }
      for (const rig of vehicleRigs) {
        releaseRoofCharge(rig);
        rig.carHolder.remove(rig.headlightConesGroup);
        rig.carHolder.remove(rig.thermalGroup);
      }
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      ownedGeos.length = 0;
      ownedMats.length = 0;
      root.clear();
    },
  };
}

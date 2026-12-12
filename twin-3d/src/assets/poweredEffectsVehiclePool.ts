import * as THREE from 'three';
import type { PoolWaterRig } from '../core/poolWaterBuilder';
import { applyGarageDoorOpenFraction } from '../core/wallBuilder';
import {
  createCabinThermalFilamentShaderMaterial,
  createEvEnergyFlowShaderMaterial,
  createHeadlampConeShaderMaterial,
  createLaserGuideLineShaderMaterial,
} from '../smart/vehicleFxShaders';
import type { ModelLocalBounds } from './poweredEffectsLifecycle';
import {
  buildCrossedRibbonGeometry,
  createHoloHudRingShaderMaterial,
  createLaserStreamShaderMaterial,
  createMicroStardustShaderMaterial,
  createPoolCausticsShaderMaterial,
  createSoftVolumetricConeShaderMaterial,
  OPTICAL_PALETTES,
} from './poweredFxShaders';

type Vec3Tuple = [number, number, number];
type StardustDef = { pos: Vec3Tuple; phase: number; size: number; param: Vec3Tuple };

export interface VehiclePoolFxBuildHelpers {
  activeGroup: THREE.Group;
  b: ModelLocalBounds;
  bounceTarget?: THREE.Object3D;
  showcaseContext?: boolean;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T;
  trackMat: <T extends THREE.Material>(m: T) => T;
  addMesh: (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: Vec3Tuple,
    name?: string
  ) => THREE.Mesh;
  addPlane: (
    parent: THREE.Object3D,
    w: number,
    h: number,
    mat: THREE.Material,
    renderOrder: number,
    pos: Vec3Tuple,
    opts?: { flat?: boolean; name?: string }
  ) => THREE.Mesh;
  addRibbon: (
    parent: THREE.Object3D,
    pts: THREE.Vector3[],
    width: number,
    segs: number,
    matOpts: Parameters<typeof createLaserStreamShaderMaterial>[0],
    renderOrder: number
  ) => THREE.ShaderMaterial;
  addStardust: (
    parent: THREE.Object3D,
    pts: StardustDef[],
    matOpts: Parameters<typeof createMicroStardustShaderMaterial>[0],
    renderOrder: number
  ) => THREE.ShaderMaterial;
}

export interface VehiclePoolSlotAnimator {
  update: (
    elapsedSec: number,
    active: boolean,
    mode: string,
    dtSec: number,
    powerLevel: number,
    clickResponse: number
  ) => boolean | void;
  onActiveChange?: (nextActive: boolean, wasActive: boolean) => void;
  onTriggerClick?: () => void;
  /** 始终每帧刷新（即使待机态，也保持泳池水面微涟漪清漆质感或门叶平滑归位） */
  alwaysTick?: boolean;
}

function resolveCarModelNode(bounceTarget?: THREE.Object3D): THREE.Object3D | null {
  if (!bounceTarget) return null;
  if (bounceTarget.userData?.headlightMaterial || bounceTarget.userData?.wheelMeshes) {
    return bounceTarget;
  }
  return bounceTarget.children[0] ?? null;
}

function buildHeadlampBeamQuad(lengthM: number, startW: number, endW: number): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        -startW * 0.5, 0, 0,
        startW * 0.5, 0, 0,
        -endW * 0.5, -0.26, lengthM,
        endW * 0.5, -0.26, lengthM,
      ]),
      3
    )
  );
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  geo.computeBoundingSphere();
  return geo;
}

function buildFlatStripGeo(lengthM: number, widthM: number): THREE.BufferGeometry {
  const hw = widthM * 0.5;
  const hl = lengthM * 0.5;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([-hw, 0, -hl, hw, 0, -hl, -hw, 0, hl, hw, 0, hl]),
      3
    )
  );
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 0, 1, 1]), 2));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  geo.computeBoundingSphere();
  return geo;
}

/**
 * 13. 特斯拉 Model 3 (`car_sedan`)：
 * - 点击触发迎宾大灯 + 尾灯渐亮扫描与座舱微暖预温光
 * - 运行态呼吸车灯、座舱微暖预温流丝与充电能量弧联动
 */
export function buildEvVehicleActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, addMesh, addPlane, addRibbon, addStardust } = h;
  const { eco, warm, cool } = OPTICAL_PALETTES;

  // 1) 双侧迎宾前照激光光束（+Z 车头方向）
  const beamLen = Math.max(1.45, b.d * 0.44);
  const headlampMat = createHeadlampConeShaderMaterial({ color: 0xe6f7ff, intensity: 0 });
  for (const sx of [-1, 1] as const) {
    addMesh(
      activeGroup,
      buildHeadlampBeamQuad(beamLen, b.w * 0.16, b.w * 0.62),
      headlampMat,
      19,
      [sx * b.w * 0.31, b.minY + b.h * 0.42, b.maxZ - 0.04],
      sx < 0 ? 'fx_tesla_headlamp_l' : 'fx_tesla_headlamp_r'
    );
  }

  // 2) 贯穿尾灯渐亮扫描激光条 + 后方绯红尾灯柔光晕（-Z 车尾方向）
  const tailScanMat = addRibbon(
    activeGroup,
    [
      new THREE.Vector3(-b.w * 0.4, b.minY + b.h * 0.52, b.minZ - 0.015),
      new THREE.Vector3(0, b.minY + b.h * 0.52, b.minZ - 0.025),
      new THREE.Vector3(b.w * 0.4, b.minY + b.h * 0.52, b.minZ - 0.015),
    ],
    0.036,
    28,
    {
      coreColor: 0xffe4e6,
      haloColor: 0xf43f5e,
      opacity: 0,
      speed: 1.35,
      pulseFreq: 1.8,
      corePower: 6.2,
      haloFalloff: 4.2,
      baseVisibility: 0.56,
      intensity: 1.78,
    },
    21
  );
  const tailGlowMat = createSoftVolumetricConeShaderMaterial({
    colorA: 0xf43f5e,
    colorB: 0xffe4e6,
    opacity: 0,
    shapeMode: 2,
    falloff: 2.6,
    intensity: 1.45,
  });
  addPlane(activeGroup, b.w * 1.12, b.w * 0.72, tailGlowMat, 17, [0, b.minY + 0.024, b.minZ - 0.24], {
    flat: true,
    name: 'fx_tesla_tail_glow',
  });

  // 3) 座舱微暖预温光幕 + 上升暖流微丝
  const cabinGlowMat = createSoftVolumetricConeShaderMaterial({
    colorA: 0xf59e0b,
    colorB: 0xfff3d4,
    opacity: 0,
    shapeMode: 2,
    falloff: 2.2,
    intensity: 1.35,
  });
  addPlane(
    activeGroup,
    b.w * 0.78,
    b.d * 0.46,
    cabinGlowMat,
    18,
    [0, b.minY + b.h * 0.76, b.centerZ - b.d * 0.06],
    { flat: true, name: 'fx_tesla_cabin_warmth' }
  );

  const thermalMats: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < 6; i++) {
    const u = (i / 5) * 2 - 1;
    const xOff = u * b.w * 0.28;
    const zOff = b.centerZ + (i % 2 === 0 ? -0.14 : 0.08) * b.d;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(xOff, b.minY + b.h * 0.64, zOff),
      new THREE.Vector3(xOff + 0.05 * Math.sign(u || 1), b.maxY + 0.14, zOff),
      new THREE.Vector3(xOff - 0.03 * Math.sign(u || 1), b.maxY + 0.42, zOff),
    ]);
    const tm = createCabinThermalFilamentShaderMaterial({
      coreColor: warm.core,
      haloColor: 0xf59e0b,
      phase: i * 0.18,
      intensity: 0,
    });
    thermalMats.push(tm);
    addMesh(activeGroup, buildCrossedRibbonGeometry(curve, 0.026, 22), tm, 20, undefined, `fx_tesla_thermal_${i}`);
  }

  // 4) 充电能量联动：车侧充电口翡翠能量流丝 + 车顶呼吸充能进度条 + 星尘
  const chargeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(b.w * 0.5 + 0.65, b.minY + 0.28, -b.d * 0.24),
    new THREE.Vector3(b.w * 0.5 + 0.3, b.minY + b.h * 0.72, -b.d * 0.26),
    new THREE.Vector3(b.w * 0.48, b.minY + b.h * 0.52, -b.d * 0.27),
  ]);
  const chargeFlowMat = createEvEnergyFlowShaderMaterial({
    coreColor: eco.core,
    haloColor: eco.halo,
    speed: 1.55,
    intensity: 0,
  });
  addMesh(
    activeGroup,
    buildCrossedRibbonGeometry(chargeCurve, 0.038, 36),
    chargeFlowMat,
    21,
    undefined,
    'fx_tesla_charge_arc'
  );

  const roofChargeMat = createEvEnergyFlowShaderMaterial({
    coreColor: eco.core,
    haloColor: eco.halo,
    speed: 0.95,
    intensity: 0,
  });
  addMesh(
    activeGroup,
    buildFlatStripGeo(b.d * 0.24, 0.042),
    roofChargeMat,
    21,
    [0, b.maxY + 0.06, -b.d * 0.05],
    'fx_tesla_roof_charge_bar'
  );

  const sparkMat = addStardust(
    activeGroup,
    Array.from({ length: 16 }, (_, idx) => {
      const pt = chargeCurve.getPoint(idx / 15);
      return {
        pos: [pt.x, pt.y, pt.z] as Vec3Tuple,
        phase: idx / 16,
        size: 10 + (idx % 3) * 3,
        param: [0.06, 0.22, idx * 0.5] as Vec3Tuple,
      };
    }),
    { coreColor: eco.core, haloColor: eco.halo, opacity: 0, sizeScale: 18, speed: 0.9, flowMode: 1, intensity: 1.48 },
    22
  );

  let welcomeSweepAge = -1;
  const WELCOME_SWEEP_SEC = 1.15;

  return {
    alwaysTick: true,
    onTriggerClick() {
      welcomeSweepAge = 0;
    },
    onActiveChange(next) {
      if (next) welcomeSweepAge = 0;
    },
    update(elapsed, _active, mode, dtSec, powerLevel, clickResponse) {
      let sweepBoost = 0;
      if (welcomeSweepAge >= 0) {
        welcomeSweepAge += dtSec;
        if (welcomeSweepAge >= WELCOME_SWEEP_SEC) {
          welcomeSweepAge = -1;
        } else {
          const u = welcomeSweepAge / WELCOME_SWEEP_SEC;
          sweepBoost = Math.sin(u * Math.PI) * (1 - u * 0.25);
        }
      }

      const env = Math.max(powerLevel, sweepBoost * 0.92, clickResponse * 0.85);
      const breath = 0.84 + 0.16 * Math.sin(elapsed * 2.4);
      const isCool = mode === 'cool';

      headlampMat.uniforms.uTime.value = elapsed;
      headlampMat.uniforms.uIntensity.value = env * (0.82 * breath + sweepBoost * 0.55);

      tailScanMat.uniforms.uTime.value = elapsed * (1 + sweepBoost * 0.9);
      tailScanMat.uniforms.uOpacity.value = Math.min(1, env * (0.86 + sweepBoost * 0.24));
      tailGlowMat.uniforms.uTime.value = elapsed;
      tailGlowMat.uniforms.uOpacity.value = env * (0.44 * breath + sweepBoost * 0.28);

      cabinGlowMat.uniforms.uTime.value = elapsed;
      cabinGlowMat.uniforms.uColorA.value.setHex(isCool ? cool.halo : 0xf59e0b);
      cabinGlowMat.uniforms.uColorB.value.setHex(isCool ? cool.core : 0xfff3d4);
      cabinGlowMat.uniforms.uOpacity.value = env * (0.42 * breath + sweepBoost * 0.25);

      for (const tm of thermalMats) {
        tm.uniforms.uTime.value = elapsed;
        tm.uniforms.uDirection.value = isCool ? -1.0 : 1.0;
        tm.uniforms.uCoreColor.value.setHex(isCool ? cool.core : warm.core);
        tm.uniforms.uHaloColor.value.setHex(isCool ? cool.halo : 0xf59e0b);
        tm.uniforms.uIntensity.value = env * (0.76 + sweepBoost * 0.35);
      }

      const chargeEnv = powerLevel * (mode === 'boost' ? 1.25 : 1.0);
      chargeFlowMat.uniforms.uTime.value = elapsed;
      chargeFlowMat.uniforms.uIntensity.value = chargeEnv * 1.18;
      roofChargeMat.uniforms.uTime.value = elapsed;
      roofChargeMat.uniforms.uIntensity.value = chargeEnv * (0.95 * breath);
      sparkMat.uniforms.uTime.value = elapsed;
      sparkMat.uniforms.uOpacity.value = chargeEnv * 0.92;

      // 同步真实特斯拉 Model 3 GLB / 程序化模型前后大灯自发光与轻盈轮胎响应
      const carModel = resolveCarModelNode(bounceTarget);
      if (carModel) {
        const hlMat = carModel.userData?.headlightMaterial as THREE.MeshStandardMaterial | undefined;
        const tlMat = carModel.userData?.taillightMaterial as THREE.MeshStandardMaterial | undefined;
        if (hlMat) hlMat.emissiveIntensity = 0.24 + env * (2.15 * breath + sweepBoost * 1.1);
        if (tlMat) tlMat.emissiveIntensity = 0.2 + env * (1.75 * breath + sweepBoost * 0.95);
        const wheels = carModel.userData?.wheelMeshes as THREE.Object3D[] | undefined;
        if (wheels && sweepBoost > 0.05) {
          for (const w of wheels) w.rotation.x += dtSec * 1.6 * sweepBoost;
        }
      }

      return env > 0.004 || welcomeSweepAge >= 0;
    },
  };
}

/**
 * 14. 智能车库卷帘门 (`garage_door`)：
 * - 选停底光 + 点击/启动触发 6 段卷帘门平顺垂直升降 + 顶部导轨安全激光束 + 地坪泊车双导引线
 */
export function buildGarageDoorActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, addMesh, addRibbon, addStardust } = h;
  const { eco, cool, warm } = OPTICAL_PALETTES;

  // 1) 顶部导轨红外安全光束（沿门头横梁下沿）
  const beamY = b.maxY - 0.12;
  const topSafetyMat = addRibbon(
    activeGroup,
    [
      new THREE.Vector3(-b.w * 0.46, beamY, b.maxZ * 0.35),
      new THREE.Vector3(0, beamY, b.maxZ * 0.42),
      new THREE.Vector3(b.w * 0.46, beamY, b.maxZ * 0.35),
    ],
    0.032,
    30,
    {
      coreColor: eco.core,
      haloColor: eco.halo,
      opacity: 0,
      speed: 1.25,
      pulseFreq: 2.0,
      corePower: 6.4,
      haloFalloff: 4.4,
      baseVisibility: 0.56,
      intensity: 1.72,
    },
    22
  );

  // 2) 底部光电防夹安全光幕（跨门洞下沿 0.16m 高）
  const lowSafetyMat = addRibbon(
    activeGroup,
    [
      new THREE.Vector3(-b.w * 0.45, b.minY + 0.16, 0.02),
      new THREE.Vector3(0, b.minY + 0.16, 0.04),
      new THREE.Vector3(b.w * 0.45, b.minY + 0.16, 0.02),
    ],
    0.018,
    24,
    {
      coreColor: warm.core,
      haloColor: warm.halo,
      opacity: 0,
      speed: 0.9,
      pulseFreq: 1.5,
      corePower: 7.0,
      haloFalloff: 5.0,
      baseVisibility: 0.45,
      intensity: 1.5,
    },
    21
  );

  // 3) 地坪激光泊车导引双线（引导车辆安全进出）
  const guideMat = createLaserGuideLineShaderMaterial({
    coreColor: eco.core,
    haloColor: eco.halo,
    direction: 1.0,
    intensity: 0,
  });
  for (const sx of [-1, 1] as const) {
    addMesh(
      activeGroup,
      buildFlatStripGeo(1.75, 0.068),
      guideMat,
      19,
      [sx * b.w * 0.34, b.minY + 0.02, 0.62],
      sx < 0 ? 'fx_garage_guide_l' : 'fx_garage_guide_r'
    );
  }

  // 4) 门头左右导轨光电传感器微光点
  const sensorDotMat = addStardust(
    activeGroup,
    [
      { pos: [-b.w * 0.45, beamY, 0.04], phase: 0, size: 15, param: [0, 0, 0] },
      { pos: [b.w * 0.45, beamY, 0.04], phase: 0.5, size: 15, param: [0, 0, 0] },
    ],
    { coreColor: cool.core, haloColor: cool.halo, opacity: 0, sizeScale: 24, speed: 1.1, flowMode: 0, intensity: 1.58 },
    23
  );

  let currentOpenFrac = 0;
  let clickMotionPulse = 0;

  return {
    alwaysTick: true,
    onTriggerClick() {
      clickMotionPulse = 1.0;
    },
    update(elapsed, active, _mode, dtSec, powerLevel, clickResponse) {
      if (clickMotionPulse > 0) {
        clickMotionPulse = Math.max(0, clickMotionPulse - dtSec * 1.15);
      }
      // 运行态将 6 段卷帘门平顺升至 82% 露顶采光（既展露净空又清晰可见卷帘结构），待机顺滑闭合归零
      const targetOpen = active
        ? 0.82 * powerLevel
        : Math.max(0, 0.24 * Math.sin(clickMotionPulse * Math.PI));
      const stepAlpha = Math.min(1, dtSec * 6.5);
      currentOpenFrac += (targetOpen - currentOpenFrac) * stepAlpha;
      if (Math.abs(targetOpen - currentOpenFrac) < 0.002) {
        currentOpenFrac = targetOpen;
      }

      const modelRoot = bounceTarget?.children[0] ?? bounceTarget;
      const garagePivot =
        (modelRoot?.userData?.garagePivot as THREE.Object3D | undefined) ??
        modelRoot?.getObjectByName('garage_door_asset_pivot');
      if (garagePivot) {
        applyGarageDoorOpenFraction(garagePivot, currentOpenFrac);
      }

      const env = Math.max(powerLevel, clickResponse * 0.85, clickMotionPulse * 0.7);
      const isMoving = Math.abs(targetOpen - currentOpenFrac) > 0.015;
      topSafetyMat.uniforms.uTime.value = elapsed * (isMoving ? 1.6 : 1.0);
      topSafetyMat.uniforms.uOpacity.value = Math.min(1, env * (0.88 + clickResponse * 0.22));
      lowSafetyMat.uniforms.uTime.value = elapsed;
      lowSafetyMat.uniforms.uOpacity.value = Math.min(1, env * (isMoving ? 0.92 : 0.56));
      guideMat.uniforms.uTime.value = elapsed;
      guideMat.uniforms.uIntensity.value = env * (1.1 + clickResponse * 0.45);
      sensorDotMat.uniforms.uTime.value = elapsed;
      sensorDotMat.uniforms.uOpacity.value = env * 0.95;

      return env > 0.004 || isMoving;
    },
  };
}

/**
 * 15. 11kW 直流/交流智能充电桩 (`ev_charger_wallbox`)：
 * - 枪头与指示环呼吸光 + 点击/启动 0.4s 平滑拉起 11kW 流动能量光束 + 双螺旋青蓝光丝 + 星尘
 */
export function buildEvChargerActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, addMesh, addPlane, addStardust } = h;
  const { eco, cool } = OPTICAL_PALETTES;

  // 1) 正面状态 HUD 呼吸光环
  const ringSize = Math.max(0.24, b.w * 1.18);
  const statusHudMat = createHoloHudRingShaderMaterial({
    coreColor: eco.core,
    haloColor: eco.halo,
    opacity: 0,
    radius1: 0.78,
    thickness1: 0.014,
    radius2: 0.54,
    thickness2: 0.009,
    tickCount: 0,
    rotSpeed2: 1.9,
    sweepArc: 1.85,
    sweepFill: 0.08,
    expandMode: 0,
    intensity: 1.56,
  });
  addPlane(activeGroup, ringSize, ringSize, statusHudMat, 21, [0, b.centerY + b.h * 0.06, b.maxZ + 0.018], {
    name: 'fx_ev_charger_status_hud',
  });

  // 2) 枪头呼吸定位光圈（右侧挂枪位）
  const nozzlePos: Vec3Tuple = [b.w * 0.5 + 0.025, b.centerY - b.h * 0.16, b.maxZ * 0.65 + 0.02];
  const nozzleHudMat = createHoloHudRingShaderMaterial({
    coreColor: cool.core,
    haloColor: eco.halo,
    opacity: 0,
    radius1: 0.72,
    thickness1: 0.018,
    expandMode: 1,
    expandSpeed: 0.62,
    intensity: 1.52,
  });
  addPlane(activeGroup, 0.19, 0.19, nozzleHudMat, 22, nozzlePos, { name: 'fx_ev_charger_nozzle_ring' });

  // 3) 11kW 主能量激光流束 + 2 股螺旋伴随青蓝光丝
  const beamCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(nozzlePos[0], nozzlePos[1] - 0.04, nozzlePos[2]),
    new THREE.Vector3(nozzlePos[0] + 0.18, b.centerY - b.h * 0.36, b.maxZ + 0.24),
    new THREE.Vector3(nozzlePos[0] + 0.34, b.minY - 0.12, b.maxZ + 0.52),
  ]);
  const mainFlowMat = createEvEnergyFlowShaderMaterial({
    coreColor: eco.core,
    haloColor: eco.halo,
    speed: 1.65,
    phase: 0,
    intensity: 0,
  });
  addMesh(
    activeGroup,
    buildCrossedRibbonGeometry(beamCurve, 0.032, 38),
    mainFlowMat,
    22,
    undefined,
    'fx_ev_charger_11kw_beam'
  );

  const strandMats: THREE.ShaderMaterial[] = [];
  for (let s = 0; s < 2; s++) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const base = beamCurve.getPoint(t);
      const ang = t * Math.PI * 5 + s * Math.PI;
      const rad = 0.024 * Math.sin(t * Math.PI);
      pts.push(new THREE.Vector3(base.x + Math.cos(ang) * rad, base.y + Math.sin(ang) * rad, base.z + Math.cos(ang + 0.7) * rad * 0.5));
    }
    const sm = createEvEnergyFlowShaderMaterial({
      coreColor: cool.core,
      haloColor: cool.halo,
      speed: 2.05,
      phase: s * 0.5 + 0.2,
      intensity: 0,
    });
    strandMats.push(sm);
    addMesh(activeGroup, buildCrossedRibbonGeometry(new THREE.CatmullRomCurve3(pts), 0.017, 28), sm, 21);
  }

  // 4) 沿 11kW 光束奔涌的能量星尘
  const sparkMat = addStardust(
    activeGroup,
    Array.from({ length: 18 }, (_, idx) => {
      const pt = beamCurve.getPoint(idx / 17);
      return {
        pos: [pt.x, pt.y, pt.z] as Vec3Tuple,
        phase: idx / 18,
        size: 10 + (idx % 3) * 3,
        param: [0.04, 0.14, idx * 0.45] as Vec3Tuple,
      };
    }),
    { coreColor: eco.core, haloColor: eco.halo, opacity: 0, sizeScale: 19, speed: 1.25, flowMode: 1, intensity: 1.52 },
    23
  );

  return {
    alwaysTick: true,
    update(elapsed, _active, mode, _dtSec, powerLevel, clickResponse) {
      const env = Math.max(powerLevel, clickResponse * 0.85);
      const isBoost = mode === 'boost';
      const speedMult = (isBoost ? 1.38 : 1.0) + clickResponse * 0.45;
      const breath = 0.84 + 0.16 * Math.sin(elapsed * 2.8);

      statusHudMat.uniforms.uTime.value = elapsed * speedMult;
      statusHudMat.uniforms.uOpacity.value = Math.min(1, env * (0.92 * breath + clickResponse * 0.2));
      nozzleHudMat.uniforms.uTime.value = elapsed * speedMult;
      nozzleHudMat.uniforms.uOpacity.value = Math.min(1, env * (0.86 + clickResponse * 0.25));

      mainFlowMat.uniforms.uTime.value = elapsed * speedMult;
      mainFlowMat.uniforms.uIntensity.value = env * (1.28 + clickResponse * 0.55);
      for (const sm of strandMats) {
        sm.uniforms.uTime.value = elapsed * speedMult;
        sm.uniforms.uIntensity.value = env * (0.96 + clickResponse * 0.4);
      }
      sparkMat.uniforms.uTime.value = elapsed * speedMult;
      sparkMat.uniforms.uOpacity.value = env * 0.94;

      // 同步真实充电桩 GLB / 程序化模型面板呼吸灯条
      const chModel = bounceTarget?.children[0] ?? bounceTarget;
      const ringMat = chModel?.userData?.statusRingMaterial as THREE.MeshStandardMaterial | undefined;
      if (ringMat) {
        if (env > 0.01) {
          ringMat.emissive.setHex(0x22e5a8);
          ringMat.emissiveIntensity = env * (1.15 * breath + clickResponse * 0.7);
        } else {
          ringMat.emissive.setHex(0x000000);
          ringMat.emissiveIntensity = 0;
        }
      }

      return env > 0.004;
    },
  };
}

/**
 * 16. 泳池水体与池底灯 (`swimming_pool`)：
 * - 水面微涟漪清漆质感持续灵动
 * - 点击/启动 0.4s 渐亮水下蔚蓝池底光、动态焦散波纹光网与微光水珠星尘
 */
export function buildSwimmingPoolActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, addPlane, addRibbon, addStardust } = h;
  const { cool } = OPTICAL_PALETTES;

  const innerW = Math.max(0.4, b.w * 0.84);
  const innerD = Math.max(0.4, b.d * 0.82);
  const waterSurfaceY = b.minY + 0.088;

  // 1) GLSL 水下蔚蓝池底焦散光网 + 点击扩散水波纹
  const causticMat = createPoolCausticsShaderMaterial({
    coreColor: 0xe0faff,
    haloColor: 0x16b8f3,
    opacity: 0,
    intensity: 1.52,
    speed: 0.92,
  });
  addPlane(activeGroup, innerW, innerD, causticMat, 19, [0, waterSurfaceY, b.centerZ], {
    flat: true,
    name: 'fx_pool_underwater_caustics',
  });

  // 2) 四周水下暗藏池底灯微光线条（双侧长边柔和蔚蓝水下灯带）
  const edgeMats: THREE.ShaderMaterial[] = [];
  for (const sz of [-1, 1] as const) {
    const zPos = b.centerZ + sz * (innerD * 0.46);
    edgeMats.push(
      addRibbon(
        activeGroup,
        [
          new THREE.Vector3(-innerW * 0.46, waterSurfaceY - 0.004, zPos),
          new THREE.Vector3(0, waterSurfaceY - 0.004, zPos),
          new THREE.Vector3(innerW * 0.46, waterSurfaceY - 0.004, zPos),
        ],
        0.042,
        28,
        {
          coreColor: 0xd8f8ff,
          haloColor: 0x18b4ee,
          opacity: 0,
          speed: 0.45,
          pulseFreq: 1.4,
          phase: sz > 0 ? 0.5 : 0,
          corePower: 5.5,
          haloFalloff: 3.8,
          baseVisibility: 0.65,
          intensity: 1.56,
        },
        20
      )
    );
  }

  // 3) 水面上升微光水珠/蔚蓝光斑星尘
  const glintMat = addStardust(
    activeGroup,
    Array.from({ length: 22 }, (_, idx) => {
      const fx = (((idx * 0.6180339) % 1) - 0.5) * innerW * 0.85;
      const fz = ((((idx * 0.381966) + 0.21) % 1) - 0.5) * innerD * 0.85;
      return {
        pos: [fx, waterSurfaceY + 0.015, b.centerZ + fz] as Vec3Tuple,
        phase: idx / 22,
        size: 9 + (idx % 4) * 2.5,
        param: [0.05, 0.24, idx * 0.7] as Vec3Tuple,
      };
    }),
    { coreColor: cool.core, haloColor: 0x22d3ee, opacity: 0, sizeScale: 16, speed: 0.55, flowMode: 1, intensity: 1.46 },
    21
  );

  let ripplePulseAge = -1;
  const RIPPLE_PULSE_SEC = 0.95;

  return {
    alwaysTick: true,
    onTriggerClick() {
      ripplePulseAge = 0;
    },
    onActiveChange(next) {
      if (next) ripplePulseAge = 0;
    },
    update(elapsed, _active, mode, dtSec, powerLevel, clickResponse) {
      let pulseProg = 1;
      let pulseStr = 0;
      if (ripplePulseAge >= 0) {
        ripplePulseAge += dtSec;
        if (ripplePulseAge >= RIPPLE_PULSE_SEC) {
          ripplePulseAge = -1;
        } else {
          pulseProg = ripplePulseAge / RIPPLE_PULSE_SEC;
          pulseStr = 1.0;
        }
      }

      const env = Math.max(powerLevel, clickResponse * 0.65, pulseStr * 0.55);
      const speedMult = mode === 'boost' ? 1.42 : 1.0;
      const shimmer = 0.05 * Math.sin(elapsed * 1.8);

      causticMat.uniforms.uTime.value = elapsed * speedMult;
      causticMat.uniforms.uOpacity.value = Math.min(1, env * (0.86 + shimmer));
      causticMat.uniforms.uPulseProgress.value = pulseProg;
      causticMat.uniforms.uPulseStrength.value = pulseStr;

      for (const em of edgeMats) {
        em.uniforms.uTime.value = elapsed * speedMult;
        em.uniforms.uOpacity.value = Math.min(1, powerLevel * 0.88 + clickResponse * 0.35);
      }
      glintMat.uniforms.uTime.value = elapsed * speedMult;
      glintMat.uniforms.uOpacity.value = powerLevel * 0.78;

      // 同步真实 3D 泳池模型水面清漆波纹贴图与水下蓝光自发光强度
      const modelRoot = bounceTarget?.children[0] ?? bounceTarget;
      const poolRig = modelRoot?.userData?.poolWaterRig as PoolWaterRig | undefined;
      if (poolRig) {
        if (poolRig.rippleTex) {
          poolRig.rippleTex.offset.set((elapsed * 0.028 * speedMult) % 1, (elapsed * 0.019 * speedMult) % 1);
        }
        if (poolRig.causticTex) {
          poolRig.causticTex.offset.set((-elapsed * 0.016 * speedMult) % 1, (elapsed * 0.013 * speedMult) % 1);
        }
        const lightBoost = 0.16 + powerLevel * 0.88 + clickResponse * 0.35;
        poolRig.waterMat.emissiveIntensity = 0.14 + lightBoost * 0.34 + shimmer;
        poolRig.basinFloorMat.emissiveIntensity = 0.24 + lightBoost * 0.74 + shimmer;
        poolRig.basinWallMat.emissiveIntensity = 0.18 + lightBoost * 0.52;
        poolRig.stepMat.emissiveIntensity = 0.08 + lightBoost * 0.22;
      }

      return env > 0.004 || ripplePulseAge >= 0;
    },
  };
}

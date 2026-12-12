import * as THREE from 'three';
import type { PoolWaterRig } from '../core/poolWaterBuilder';
import { applyGarageDoorOpenFraction } from '../core/wallBuilder';
import {
  applyCarCanopyPreconditionGlow,
  buildCabinInnerShellGeometry,
  buildCatenaryCableCurve,
  buildCurvedTaillightBarGeometry,
  buildFeatheredBeamArchGeometry,
  buildGroundLightCarpetGeometry,
  buildPhysicalEvCableAssembly,
  buildShowcaseHangingCableCurve,
  createCabinInteriorGlowShaderMaterial,
  createLampApertureBloomShaderMaterial,
  createLuxuryHeadlampGroundShaderMaterial,
  createLuxuryHeadlampVolumetricShaderMaterial,
  createRubyFloorWashShaderMaterial,
  createRubyTaillightSweepShaderMaterial,
  createWelcomePuddleShaderMaterial,
} from '../smart/evCableBuilder3D';
import { createLaserGuideLineShaderMaterial } from '../smart/vehicleFxShaders';
import type { ModelLocalBounds } from './poweredEffectsLifecycle';
import {
  createLaserStreamShaderMaterial,
  createMicroStardustShaderMaterial,
  createPoolCausticsShaderMaterial,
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
 * 13. 特斯拉 Model 3 (`car_sedan`) — Issue #501 高定视觉重做：
 * - 多层柔羽化地面迎宾前照投射光束（无硬边梯形板）+ 贯穿式宝石红尾灯由中向两侧流畅扫光；
 * - 座舱预热/预冷改为全景玻璃天幕与车窗内部暖琥珀/冰湛蓝漫反射柔光（零车顶外部悬浮水草丝线）；
 * - 车门两侧极克制贴地迎宾柔光光池 + 车尾实感哑光黑柔性充电缆与沿缆脉冲光波（零散乱火星点点）。
 */
export function buildEvVehicleActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, trackGeo, trackMat, addMesh, addPlane } = h;

  // 1) 多层柔羽化迎宾前照灯（贴地柔光毯 + 弧形空气微光束 + 灯口冰白光晕）
  const beamLen = Math.max(1.85, b.d * 0.52);
  const headlampGroundMat = createLuxuryHeadlampGroundShaderMaterial({ color: 0xe8f6ff, intensity: 0 });
  const headlampHazeMat = createLuxuryHeadlampVolumetricShaderMaterial({ color: 0xe2f3ff, intensity: 0 });
  const headlampApertureMat = createLampApertureBloomShaderMaterial({ color: 0xf4fbff, intensity: 0 });
  for (const sx of [-1, 1] as const) {
    addMesh(
      activeGroup,
      buildGroundLightCarpetGeometry(b.w * 0.78, beamLen),
      headlampGroundMat,
      18,
      [sx * b.w * 0.27, b.minY + 0.015, b.maxZ - 0.08],
      sx < 0 ? 'fx_tesla_headlamp_l' : 'fx_tesla_headlamp_r'
    );
    addMesh(
      activeGroup,
      buildFeatheredBeamArchGeometry(beamLen * 0.88, b.w * 0.14, b.w * 0.62, b.h * 0.34, 0.06),
      headlampHazeMat,
      19,
      [sx * b.w * 0.3, b.minY + b.h * 0.42, b.maxZ - 0.04],
      sx < 0 ? 'fx_tesla_headlamp_haze_l' : 'fx_tesla_headlamp_haze_r'
    );
    addPlane(
      activeGroup,
      b.w * 0.22,
      b.h * 0.14,
      headlampApertureMat,
      20,
      [sx * b.w * 0.31, b.minY + b.h * 0.43, b.maxZ + 0.008],
      { name: sx < 0 ? 'fx_tesla_aperture_l' : 'fx_tesla_aperture_r' }
    );
  }

  // 2) 贯穿式宝石红尾灯由中向两侧流畅扫光 + 尾后地面极柔绯红倒影
  const tailSweepMat = createRubyTaillightSweepShaderMaterial({
    coreColor: 0xffdfe5,
    rubyColor: 0xdc143c,
    intensity: 0,
  });
  addMesh(
    activeGroup,
    buildCurvedTaillightBarGeometry(b.w * 0.84, 0.044, 0.052, 28),
    tailSweepMat,
    21,
    [0, b.minY + b.h * 0.51, b.minZ - 0.016],
    'fx_tesla_tail_sweep'
  );
  const tailFloorMat = createRubyFloorWashShaderMaterial({ rubyColor: 0xc81538, intensity: 0 });
  addPlane(
    activeGroup,
    b.w * 1.16,
    b.w * 0.56,
    tailFloorMat,
    17,
    [0, b.minY + 0.014, b.minZ - 0.28],
    { flat: true, name: 'fx_tesla_tail_glow' }
  );

  // 3) 座舱预热/预冷：全景玻璃天幕与车窗内部漫反射柔光内壳（严格收于车顶内侧，零车顶悬浮丝线）
  const cabinW = b.w * 0.72;
  const cabinH = b.h * 0.36;
  const cabinD = b.d * 0.48;
  const cabinCenterY = Math.min(b.minY + b.h * 0.72, b.maxY - cabinH * 0.52);
  const cabinCenterZ = b.centerZ - b.d * 0.05;
  const cabinGlowMat = createCabinInteriorGlowShaderMaterial({
    coreColor: 0xffe2b0,
    haloColor: 0xd97d26,
    intensity: 0,
  });
  addMesh(
    activeGroup,
    buildCabinInnerShellGeometry(cabinW, cabinH, cabinD),
    cabinGlowMat,
    19,
    [0, cabinCenterY, cabinCenterZ],
    'fx_tesla_cabin_warmth'
  );

  // 4) 车门两侧极克制贴地迎宾柔光光池（无刺眼荧光绿大方框）
  const puddleMat = createWelcomePuddleShaderMaterial({
    coreColor: 0xf4f8fc,
    edgeColor: 0xb0c8de,
    intensity: 0,
  });
  for (const sx of [-1, 1] as const) {
    addPlane(
      activeGroup,
      b.w * 0.44,
      b.d * 0.38,
      puddleMat,
      17,
      [sx * (b.w * 0.5 + b.w * 0.14), b.minY + 0.013, b.centerZ - b.d * 0.04],
      { flat: true, name: sx < 0 ? 'fx_tesla_puddle_l' : 'fx_tesla_puddle_r' }
    );
  }

  // 5) 车尾实感哑光黑悬链充电短缆 + 精致插头 + 沿缆翡翠青→纯白能量脉冲（零火星点点、零悬浮车顶绿条）
  const chargeStart = new THREE.Vector3(b.w * 0.5 + 0.54, b.minY + 0.08, -b.d * 0.23);
  const chargeEnd = new THREE.Vector3(b.w * 0.45, b.minY + b.h * 0.54, -b.d * 0.26);
  const chargeCurve = buildCatenaryCableCurve(chargeStart, chargeEnd, {
    minFloorY: b.minY + 0.045,
    sagFactor: 0.24,
    segments: 10,
  });
  const cableAssembly = buildPhysicalEvCableAssembly({
    parent: activeGroup,
    curve: chargeCurve,
    cableRadiusM: 0.012,
    tubularSegments: 44,
    pulseSpeed: 0.58,
    initialPulseIntensity: 0,
    plugScale: 0.95,
    includePortRing: true,
    includeWallRing: false,
    ringSizeM: 0.16,
    cableMeshName: 'fx_tesla_charge_cable_solid',
    pulseMeshName: 'fx_tesla_charge_arc',
    plugMeshName: 'fx_tesla_charge_plug',
    portRingName: 'fx_tesla_charge_port_ring',
    renderOrderBase: 20,
    disableRaycast: true,
  });
  for (const g of cableAssembly.geos) trackGeo(g);
  for (const m of cableAssembly.mats) trackMat(m);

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
      const breath = 0.86 + 0.14 * Math.sin(elapsed * 2.2);
      const isCool = mode === 'cool';

      const hlStrength = env * (0.94 * breath + sweepBoost * 0.38);
      headlampGroundMat.uniforms.uTime.value = elapsed;
      headlampGroundMat.uniforms.uIntensity.value = hlStrength;
      headlampHazeMat.uniforms.uTime.value = elapsed;
      headlampHazeMat.uniforms.uIntensity.value = hlStrength;
      headlampApertureMat.uniforms.uTime.value = elapsed;
      headlampApertureMat.uniforms.uIntensity.value = hlStrength;

      tailSweepMat.uniforms.uTime.value = elapsed * (1 + sweepBoost * 0.65);
      tailSweepMat.uniforms.uIntensity.value = env * (0.96 + sweepBoost * 0.26);
      tailFloorMat.uniforms.uTime.value = elapsed;
      tailFloorMat.uniforms.uIntensity.value = env * (0.85 * breath + sweepBoost * 0.25);

      cabinGlowMat.uniforms.uTime.value = elapsed;
      cabinGlowMat.uniforms.uCoreColor.value.setHex(isCool ? 0xdcf3ff : 0xffe2b0);
      cabinGlowMat.uniforms.uHaloColor.value.setHex(isCool ? 0x2d9be2 : 0xd97d26);
      cabinGlowMat.uniforms.uIntensity.value = env * (0.92 * breath + sweepBoost * 0.2);

      puddleMat.uniforms.uTime.value = elapsed;
      puddleMat.uniforms.uIntensity.value = env * (0.86 * breath + sweepBoost * 0.18);

      const chargeEnv = powerLevel * (mode === 'boost' ? 1.2 : 1.0);
      cableAssembly.pulseMat.uniforms.uTime.value = elapsed;
      cableAssembly.pulseMat.uniforms.uIntensity.value = chargeEnv * 1.08;
      if (cableAssembly.portRingMat) {
        cableAssembly.portRingMat.uniforms.uTime.value = elapsed;
        cableAssembly.portRingMat.uniforms.uOpacity.value = chargeEnv * 0.78 * breath;
      }

      // 同步真实特斯拉 Model 3 GLB / 程序化模型前后大灯自发光、全景天幕内部柔光与轻盈轮胎响应
      const carModel = resolveCarModelNode(bounceTarget);
      if (carModel) {
        const hlMat = carModel.userData?.headlightMaterial as THREE.MeshStandardMaterial | undefined;
        const tlMat = carModel.userData?.taillightMaterial as THREE.MeshStandardMaterial | undefined;
        if (hlMat) hlMat.emissiveIntensity = 0.24 + env * (2.15 * breath + sweepBoost * 1.1);
        if (tlMat) tlMat.emissiveIntensity = 0.2 + env * (1.75 * breath + sweepBoost * 0.95);
        applyCarCanopyPreconditionGlow(
          carModel,
          env > 0.01 ? (isCool ? 'cooling' : 'heating') : 'off',
          env,
          elapsed
        );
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
 * 15. 11kW 直流/交流智能充电桩 (`ev_charger_wallbox`) — Issue #501 实体悬垂枪线与脉冲呼吸重做：
 * - 壁挂桩正面极简竖向 LED 状态呼吸灯条 + 悬垂哑光黑实体柔性充电缆与精致枪头；
 * - 沿实体缆身流淌克制丝滑的翡翠青→纯白脉冲光波 + 枪口微光环温柔呼应（彻底移除乱飞火星点点）。
 */
export function buildEvChargerActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, trackGeo, trackMat, addRibbon } = h;
  const { eco } = OPTICAL_PALETTES;

  // 1) 正面极简竖向 LED 状态呼吸灯条（保留 fx_ev_charger_status_hud 语义命名）
  const ledHalfH = Math.max(0.06, b.h * 0.23);
  const statusHudMat = addRibbon(
    activeGroup,
    [
      new THREE.Vector3(0, b.centerY + b.h * 0.06 + ledHalfH, b.maxZ + 0.014),
      new THREE.Vector3(0, b.centerY + b.h * 0.06, b.maxZ + 0.016),
      new THREE.Vector3(0, b.centerY + b.h * 0.06 - ledHalfH, b.maxZ + 0.014),
    ],
    0.012,
    20,
    {
      coreColor: 0xf4fffc,
      haloColor: 0x18d69c,
      opacity: 0,
      speed: 0.48,
      pulseFreq: 1.2,
      corePower: 7.4,
      haloFalloff: 5.6,
      baseVisibility: 0.62,
      intensity: 1.48,
    },
    22
  );
  const lastAddedLed = activeGroup.children[activeGroup.children.length - 1];
  if (lastAddedLed) lastAddedLed.name = 'fx_ev_charger_status_hud';

  // 2) 展台单独陈列时的精致悬垂哑光黑实体枪线 + 精致枪头 + 沿缆翡翠青→纯白脉冲光波 + 枪口微光环
  const { curve: hangingCurve } = buildShowcaseHangingCableCurve(b);
  const cableAssembly = buildPhysicalEvCableAssembly({
    parent: activeGroup,
    curve: hangingCurve,
    cableRadiusM: 0.0085,
    tubularSegments: 48,
    pulseSpeed: 0.62,
    initialPulseIntensity: 0,
    plugScale: 0.72,
    includePortRing: true,
    includeWallRing: false,
    ringSizeM: 0.13,
    cableMeshName: 'fx_ev_charger_solid_cable',
    pulseMeshName: 'fx_ev_charger_11kw_beam',
    plugMeshName: 'fx_ev_charger_gun_plug',
    portRingName: 'fx_ev_charger_nozzle_ring',
    renderOrderBase: 20,
    disableRaycast: true,
  });
  for (const g of cableAssembly.geos) trackGeo(g);
  for (const m of cableAssembly.mats) trackMat(m);

  // 补充极轻柔枪口微光环材质引用（保留 eco 翡翠白呼吸感）
  const nozzleRingMat = cableAssembly.portRingMat;
  if (nozzleRingMat) {
    nozzleRingMat.uniforms.uCoreColor.value.setHex(eco.core);
    nozzleRingMat.uniforms.uHaloColor.value.setHex(0x18d69c);
  }

  return {
    alwaysTick: true,
    update(elapsed, _active, mode, _dtSec, powerLevel, clickResponse) {
      const env = Math.max(powerLevel, clickResponse * 0.85);
      const isBoost = mode === 'boost';
      const speedMult = (isBoost ? 1.32 : 1.0) + clickResponse * 0.35;
      const breath = 0.82 + 0.18 * Math.sin(elapsed * 2.6);

      statusHudMat.uniforms.uTime.value = elapsed * speedMult;
      statusHudMat.uniforms.uOpacity.value = Math.min(1, env * (0.88 * breath + clickResponse * 0.2));

      cableAssembly.pulseMat.uniforms.uTime.value = elapsed * speedMult;
      cableAssembly.pulseMat.uniforms.uIntensity.value = env * (1.12 + clickResponse * 0.35);

      if (nozzleRingMat) {
        nozzleRingMat.uniforms.uTime.value = elapsed * speedMult;
        nozzleRingMat.uniforms.uOpacity.value = Math.min(1, env * (0.78 * breath + clickResponse * 0.2));
      }

      // 同步真实充电桩 GLB / 程序化模型正面竖向 LED 呼吸灯条
      const chModel = bounceTarget?.children[0] ?? bounceTarget;
      const ringMat = chModel?.userData?.statusRingMaterial as THREE.MeshStandardMaterial | undefined;
      if (ringMat) {
        if (env > 0.01) {
          ringMat.emissive.setHex(0x18d69c);
          ringMat.emissiveIntensity = env * (1.18 * breath + clickResponse * 0.6);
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

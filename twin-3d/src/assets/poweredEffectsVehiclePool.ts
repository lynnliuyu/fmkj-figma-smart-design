import * as THREE from 'three';
import type { PoolWaterRig } from '../core/poolWaterBuilder';
import { applyGarageDoorOpenFraction } from '../core/wallBuilder';
import {
  applyCarCanopyPreconditionGlow, buildCabinInnerShellGeometry, buildCatenaryCableCurve,
  buildCurvedTaillightBarGeometry, buildFeatheredBeamArchGeometry, buildGroundLightCarpetGeometry,
  buildPhysicalEvCableAssembly, buildShowcaseHangingCableCurve, createCabinInteriorGlowShaderMaterial,
  createLampApertureBloomShaderMaterial, createLuxuryHeadlampGroundShaderMaterial,
  createLuxuryHeadlampVolumetricShaderMaterial, createRubyFloorWashShaderMaterial,
  createRubyTaillightSweepShaderMaterial, createWelcomePuddleShaderMaterial,
} from '../smart/evCableBuilder3D';
import type { ModelLocalBounds } from './poweredEffectsLifecycle';
import { makeOpticalMaterial } from './poweredEffectsOptics';
import { createLaserStreamShaderMaterial, createPoolCausticsShaderMaterial, OPTICAL_PALETTES } from './poweredFxShaders';

type Vec3Tuple = [number, number, number];
export interface VehiclePoolFxBuildHelpers {
  activeGroup: THREE.Group; b: ModelLocalBounds; bounceTarget?: THREE.Object3D;
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T; trackMat: <T extends THREE.Material>(m: T) => T;
  addMesh: (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, renderOrder: number, pos?: Vec3Tuple, name?: string) => THREE.Mesh;
  addPlane: (parent: THREE.Object3D, w: number, h: number, mat: THREE.Material, renderOrder: number, pos: Vec3Tuple, opts?: { flat?: boolean; name?: string }) => THREE.Mesh;
  addRibbon: (parent: THREE.Object3D, pts: THREE.Vector3[], width: number, segs: number, matOpts: Parameters<typeof createLaserStreamShaderMaterial>[0], renderOrder: number, name?: string) => THREE.ShaderMaterial;
}

export interface VehiclePoolSlotAnimator {
  update: (elapsedSec: number, active: boolean, mode: string, dtSec: number, powerLevel: number, clickResponse: number) => boolean | void;
  onActiveChange?: (nextActive: boolean, wasActive: boolean) => void;
  onTriggerClick?: () => void;
  alwaysTick?: boolean;
}

const resolveCarModelNode = (target?: THREE.Object3D): THREE.Object3D | null =>
  !target ? null : target.userData?.headlightMaterial || target.userData?.wheelMeshes ? target : target.children[0] ?? null;

export function buildEvVehicleActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, trackGeo, trackMat, addMesh, addPlane } = h;
  const beamLen = Math.max(1.85, b.d * 0.52);
  const hlGround = createLuxuryHeadlampGroundShaderMaterial({ color: 0xe8f6ff, intensity: 0 });
  const hlHaze = createLuxuryHeadlampVolumetricShaderMaterial({ color: 0xe2f3ff, intensity: 0 });
  const hlAperture = createLampApertureBloomShaderMaterial({ color: 0xf4fbff, intensity: 0 });
  for (const sx of [-1, 1] as const) {
    const side = sx < 0 ? 'l' : 'r';
    addMesh(activeGroup, buildGroundLightCarpetGeometry(b.w * 0.78, beamLen), hlGround, 18, [sx * b.w * 0.27, b.minY + 0.015, b.maxZ - 0.08], `fx_tesla_headlamp_${side}`);
    addMesh(activeGroup, buildFeatheredBeamArchGeometry(beamLen * 0.88, b.w * 0.14, b.w * 0.62, b.h * 0.34, 0.06), hlHaze, 19, [sx * b.w * 0.3, b.minY + b.h * 0.42, b.maxZ - 0.04], `fx_tesla_headlamp_haze_${side}`);
    addPlane(activeGroup, b.w * 0.22, b.h * 0.14, hlAperture, 20, [sx * b.w * 0.31, b.minY + b.h * 0.43, b.maxZ + 0.008], { name: `fx_tesla_aperture_${side}` });
  }
  const tailSweep = createRubyTaillightSweepShaderMaterial({ coreColor: 0xffdfe5, rubyColor: 0xdc143c, intensity: 0 });
  addMesh(activeGroup, buildCurvedTaillightBarGeometry(b.w * 0.84, 0.044, 0.052, 28), tailSweep, 21, [0, b.minY + b.h * 0.51, b.minZ - 0.016], 'fx_tesla_tail_sweep');
  const tailFloor = createRubyFloorWashShaderMaterial({ rubyColor: 0xc81538, intensity: 0 });
  addPlane(activeGroup, b.w * 1.16, b.w * 0.56, tailFloor, 17, [0, b.minY + 0.014, b.minZ - 0.28], { flat: true, name: 'fx_tesla_tail_glow' });
  const cabinH = b.h * 0.36, cabinGlow = createCabinInteriorGlowShaderMaterial({ coreColor: 0xffe2b0, haloColor: 0xd97d26, intensity: 0 });
  addMesh(activeGroup, buildCabinInnerShellGeometry(b.w * 0.72, cabinH, b.d * 0.48), cabinGlow, 19, [0, Math.min(b.minY + b.h * 0.72, b.maxY - cabinH * 0.52), b.centerZ - b.d * 0.05], 'fx_tesla_cabin_warmth');
  const puddle = createWelcomePuddleShaderMaterial({ coreColor: 0xf4f8fc, edgeColor: 0xb0c8de, intensity: 0 });
  for (const sx of [-1, 1] as const) {
    addPlane(activeGroup, b.w * 0.44, b.d * 0.38, puddle, 17, [sx * b.w * 0.64, b.minY + 0.013, b.centerZ - b.d * 0.04], { flat: true, name: sx < 0 ? 'fx_tesla_puddle_l' : 'fx_tesla_puddle_r' });
  }
  const chargeCurve = buildCatenaryCableCurve(
    new THREE.Vector3(b.w * 0.5 + 0.54, b.minY + 0.08, -b.d * 0.23),
    new THREE.Vector3(b.w * 0.45, b.minY + b.h * 0.54, -b.d * 0.26),
    { minFloorY: b.minY + 0.045, sagFactor: 0.24, segments: 10 }
  );
  const cable = buildPhysicalEvCableAssembly({
    parent: activeGroup, curve: chargeCurve, cableRadiusM: 0.012, tubularSegments: 44, pulseSpeed: 0.58, initialPulseIntensity: 0,
    plugScale: 0.95, includePortRing: true, includeWallRing: false, ringSizeM: 0.16, cableMeshName: 'fx_tesla_charge_cable_solid',
    pulseMeshName: 'fx_tesla_charge_arc', plugMeshName: 'fx_tesla_charge_plug', portRingName: 'fx_tesla_charge_port_ring', renderOrderBase: 20, disableRaycast: true,
  });
  for (const g of cable.geos) trackGeo(g);
  for (const m of cable.mats) trackMat(m);

  let sweepAge = -1;
  return {
    alwaysTick: true,
    onTriggerClick() { sweepAge = 0; },
    onActiveChange(next) { sweepAge = next ? 0 : -1; },
    update(elapsed, _active, mode, dtSec, powerLevel, clickResponse) {
      let sweepBoost = 0;
      if (sweepAge >= 0) {
        sweepAge += dtSec;
        if (sweepAge >= 1.15) sweepAge = -1;
        else { const u = sweepAge / 1.15; sweepBoost = Math.sin(u * Math.PI) * (1 - u * 0.25); }
      }
      const env = Math.max(powerLevel, sweepBoost * 0.92, clickResponse * 0.85), breath = 0.86 + 0.14 * Math.sin(elapsed * 2.2), isCool = mode === 'cool';
      const hlStrength = env * (0.94 * breath + sweepBoost * 0.38);
      for (const m of [hlGround, hlHaze, hlAperture]) { m.uniforms.uTime.value = elapsed; m.uniforms.uIntensity.value = hlStrength; }
      tailSweep.uniforms.uTime.value = elapsed * (1 + sweepBoost * 0.65); tailSweep.uniforms.uIntensity.value = env * (0.96 + sweepBoost * 0.26);
      tailFloor.uniforms.uTime.value = elapsed; tailFloor.uniforms.uIntensity.value = env * (0.85 * breath + sweepBoost * 0.25);
      cabinGlow.uniforms.uTime.value = elapsed;
      cabinGlow.uniforms.uCoreColor.value.setHex(isCool ? 0xdcf3ff : 0xffe2b0);
      cabinGlow.uniforms.uHaloColor.value.setHex(isCool ? 0x2d9be2 : 0xd97d26);
      cabinGlow.uniforms.uIntensity.value = env * (0.92 * breath + sweepBoost * 0.2);
      puddle.uniforms.uTime.value = elapsed; puddle.uniforms.uIntensity.value = env * (0.86 * breath + sweepBoost * 0.18);
      const chargeEnv = powerLevel * (mode === 'boost' ? 1.2 : 1.0);
      cable.pulseMat.uniforms.uTime.value = elapsed; cable.pulseMat.uniforms.uIntensity.value = chargeEnv * 1.08;
      if (cable.portRingMat) { cable.portRingMat.uniforms.uTime.value = elapsed; cable.portRingMat.uniforms.uOpacity.value = chargeEnv * 0.78 * breath; }
      const carModel = resolveCarModelNode(bounceTarget);
      if (carModel) {
        const hlMat = carModel.userData?.headlightMaterial as THREE.MeshStandardMaterial | undefined;
        const tlMat = carModel.userData?.taillightMaterial as THREE.MeshStandardMaterial | undefined;
        if (hlMat) hlMat.emissiveIntensity = 0.24 + env * (2.15 * breath + sweepBoost * 1.1);
        if (tlMat) tlMat.emissiveIntensity = 0.2 + env * (1.75 * breath + sweepBoost * 0.95);
        applyCarCanopyPreconditionGlow(carModel, env > 0.01 ? (isCool ? 'cooling' : 'heating') : 'off', env, elapsed);
        const wheels = carModel.userData?.wheelMeshes as THREE.Object3D[] | undefined;
        if (wheels && sweepBoost > 0.05) for (const w of wheels) w.rotation.x += dtSec * 1.6 * sweepBoost;
      }
      return env > 0.004 || sweepAge >= 0;
    },
  };
}

export function buildGarageDoorActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, addPlane } = h;
  const beam = makeOpticalMaterial('infrared_barrier', `float lens=exp(-abs(p.y)*5.-(1.-abs(p.x))*96.),thread=line(p.y,.037)*.42+.13*exp(-abs(p.y)*7.);emit(vec3(1.,.52,.34),thread*(.9+.1*sin(uTime*1.6))+lens);`);
  const guide = makeOpticalMaterial('garage_wash', `float pool=exp(-5.*p.x*p.x)*(1.-smoothstep(.18,1.,abs(p.y)));emit(vec3(.97,.81,.63),pool*(.25+.04*sin(3.*p.y-uTime)));`);
  for (const top of [true, false]) {
    addPlane(activeGroup, b.w * 0.944, 0.061, beam, 21, [0, top ? b.maxY - 0.135 : b.minY + 0.155, b.maxZ + 0.002], { name: top ? 'fx_garage_header' : 'fx_garage_sill' });
    addPlane(activeGroup, 0.42, 1.6, guide, 19, [(top ? -1 : 1) * b.w * 0.38, b.minY + 0.007, 0.37], { flat: true, name: top ? 'fx_garage_guide_l' : 'fx_garage_guide_r' });
  }
  const model = bounceTarget?.children[0] ?? bounceTarget;
  const pivot = (model?.userData.garagePivot as THREE.Object3D | undefined) ?? model?.getObjectByName('garage_door_asset_pivot');
  return {
    alwaysTick: true,
    update(elapsed, _active, _mode, _dtSec, power, click) {
      const value = Math.max(power, 0.28 * click);
      if (pivot) applyGarageDoorOpenFraction(pivot, 0.82 * value);
      beam.uniforms.uTime.value = guide.uniforms.uTime.value = elapsed;
      beam.uniforms.uOpacity.value = guide.uniforms.uOpacity.value = value;
      return value > 0;
    },
  };
}

export function buildEvChargerActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, trackGeo, trackMat, addRibbon } = h;
  const ledHalfH = Math.max(0.06, b.h * 0.21), ledY = b.centerY + b.h * 0.06, ledZ = b.maxZ - b.d * 0.145;
  const statusHudMat = addRibbon(activeGroup,
    [new THREE.Vector3(0, ledY + ledHalfH, ledZ), new THREE.Vector3(0, ledY, ledZ + 0.0012), new THREE.Vector3(0, ledY - ledHalfH, ledZ)],
    0.012, 20, { coreColor: 0xf4fffc, haloColor: 0x18d69c, opacity: 0, speed: 0.48, pulseFreq: 1.2, corePower: 7.4, haloFalloff: 5.6, baseVisibility: 0.62, intensity: 1.48 }, 22, 'fx_ev_charger_status_hud');
  const cable = buildPhysicalEvCableAssembly({
    parent: activeGroup, curve: buildShowcaseHangingCableCurve(b).curve, cableRadiusM: 0.0085, tubularSegments: 48, pulseSpeed: 0.62, initialPulseIntensity: 0,
    plugScale: 0.72, includePortRing: true, includeWallRing: false, ringSizeM: 0.13, cableMeshName: 'fx_ev_charger_solid_cable',
    pulseMeshName: 'fx_ev_charger_11kw_beam', plugMeshName: 'fx_ev_charger_gun_plug', portRingName: 'fx_ev_charger_nozzle_ring', renderOrderBase: 20, disableRaycast: true,
  });
  for (const g of cable.geos) trackGeo(g);
  for (const m of cable.mats) trackMat(m);
  const nozzleRingMat = cable.portRingMat;
  if (nozzleRingMat) { nozzleRingMat.uniforms.uCoreColor.value.setHex(OPTICAL_PALETTES.eco.core); nozzleRingMat.uniforms.uHaloColor.value.setHex(0x18d69c); }

  return {
    alwaysTick: true,
    update(elapsed, _active, mode, _dtSec, powerLevel, clickResponse) {
      const env = Math.max(powerLevel, clickResponse * 0.85), speedMult = (mode === 'boost' ? 1.32 : 1.0) + clickResponse * 0.35;
      const breath = 0.82 + 0.18 * Math.sin(elapsed * 2.6), t = elapsed * speedMult;
      statusHudMat.uniforms.uTime.value = t; statusHudMat.uniforms.uOpacity.value = Math.min(1, env * (0.88 * breath + clickResponse * 0.2));
      cable.pulseMat.uniforms.uTime.value = t; cable.pulseMat.uniforms.uIntensity.value = env * (1.12 + clickResponse * 0.35);
      if (nozzleRingMat) { nozzleRingMat.uniforms.uTime.value = t; nozzleRingMat.uniforms.uOpacity.value = Math.min(1, env * (0.78 * breath + clickResponse * 0.2)); }
      const ringMat = (bounceTarget?.children[0] ?? bounceTarget)?.userData?.statusRingMaterial as THREE.MeshStandardMaterial | undefined;
      if (ringMat) {
        ringMat.emissive.setHex(env > 0.01 ? 0x18d69c : 0x000000);
        ringMat.emissiveIntensity = env > 0.01 ? env * (1.18 * breath + clickResponse * 0.6) : 0;
      }
      return env > 0.004;
    },
  };
}

export function buildSwimmingPoolActiveFx(h: VehiclePoolFxBuildHelpers): VehiclePoolSlotAnimator {
  const { activeGroup, b, bounceTarget, addPlane } = h;
  const poolRig = (bounceTarget?.children[0] ?? bounceTarget)?.userData.poolWaterRig as PoolWaterRig | undefined;
  const water = poolRig?.waterMesh;
  water?.geometry.computeBoundingBox();
  const size = water?.geometry.boundingBox?.getSize(new THREE.Vector3());
  const w = size?.x ?? b.w - 0.48, d = size?.y ?? b.d - 0.48, surface = (water?.position.y ?? 0.077) + (poolRig?.group.position.y ?? 0.055);
  const causticMat = createPoolCausticsShaderMaterial({ coreColor: 0xd6f1e7, haloColor: 0x64babd, opacity: 0, intensity: 1.06, speed: 0.58 });
  causticMat.uniforms.uAspect.value = w / d;
  addPlane(activeGroup, w, d, causticMat, 19, [0, surface - 0.047, b.centerZ], { flat: true, name: 'fx_pool_underwater_caustics' });
  const specular = makeOpticalMaterial('pool_reflection', `vec2 q=p*vec2(uAspect,1.);float ridge=sin(q.y*34.+uTime+2.*sin(q.x*12.+uTime*.42)),swell=cos(q.x*18.-q.y*37.+.8*sin(q.y*11.+uTime))+.54*sin(q.y*21.-uTime),sun=pow(max(0.,.5+.2*(ridge+swell)),16.),edge=1.-smoothstep(.88,1.,max(abs(p.x),abs(p.y)));emit(vec3(.86,.97,1.),edge*(sun*(.42+.58*fresnel)+.085*fresnel));`, 'uniform float uAspect;');
  specular.uniforms.uAspect = { value: w / d };
  addPlane(activeGroup, w, d, specular, 20, [0, surface + 0.001, b.centerZ], { flat: true, name: 'fx_pool_swell' });

  let ripplePulseAge = -1;
  return {
    alwaysTick: true,
    onTriggerClick() { ripplePulseAge = 0; },
    onActiveChange(next) { ripplePulseAge = next ? 0 : -1; },
    update(elapsed, _active, mode, dtSec, powerLevel, clickResponse) {
      let pulseProg = 1, pulseStr = 0;
      if (ripplePulseAge >= 0) {
        ripplePulseAge += dtSec;
        if (ripplePulseAge >= 0.95) ripplePulseAge = -1;
        else { pulseProg = ripplePulseAge / 0.95; pulseStr = 1.0; }
      }
      const env = Math.max(powerLevel, clickResponse * 0.65, pulseStr * 0.55), speedMult = mode === 'boost' ? 1.42 : 1.0, shimmer = 0.05 * Math.sin(elapsed * 1.8);
      causticMat.uniforms.uTime.value = specular.uniforms.uTime.value = elapsed * speedMult;
      causticMat.uniforms.uOpacity.value = Math.min(1, env * (0.86 + shimmer));
      causticMat.uniforms.uPulseProgress.value = pulseProg; causticMat.uniforms.uPulseStrength.value = pulseStr;
      specular.uniforms.uOpacity.value = env;
      if (poolRig) {
        poolRig.rippleTex?.offset.set((elapsed * 0.028 * speedMult) % 1, (elapsed * 0.019 * speedMult) % 1);
        poolRig.causticTex?.offset.set((-elapsed * 0.016 * speedMult) % 1, (elapsed * 0.013 * speedMult) % 1);
        const boost = 0.16 + powerLevel * 0.88 + clickResponse * 0.35;
        poolRig.waterMat.emissiveIntensity = 0.14 + boost * 0.34 + shimmer;
        poolRig.basinFloorMat.emissiveIntensity = 0.24 + boost * 0.74 + shimmer;
        poolRig.basinWallMat.emissiveIntensity = 0.18 + boost * 0.52;
        poolRig.stepMat.emissiveIntensity = 0.08 + boost * 0.22;
      }
      return env > 0.004 || ripplePulseAge >= 0;
    },
  };
}

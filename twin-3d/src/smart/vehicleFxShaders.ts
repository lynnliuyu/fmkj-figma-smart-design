import * as THREE from 'three';
import { OPTICAL_PALETTES } from '../assets/poweredFxShaders';
import { mm } from '../core/geometryUtils';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan } from '../core/types';
import {
  applyCarCanopyPreconditionGlow, buildCabinInnerShellGeometry, buildCatenaryCableCurve,
  buildCurvedTaillightBarGeometry, buildFeatheredBeamArchGeometry, buildGroundLightCarpetGeometry,
  buildPhysicalEvCableAssembly, createCabinInteriorGlowShaderMaterial, createEvCablePulseSheathShaderMaterial,
  createLampApertureBloomShaderMaterial, createLuxuryHeadlampGroundShaderMaterial,
  createLuxuryHeadlampVolumetricShaderMaterial, createRubyFloorWashShaderMaterial,
  createRubyTaillightSweepShaderMaterial, createWelcomePuddleShaderMaterial, type PhysicalEvCableAssembly,
} from './evCableBuilder3D';
import type { SmartHomeState } from './smartHomeTypes';

export type VehicleFxShaderKind =
  | 'ev_energy_flow' | 'headlamp_cone' | 'laser_guide_line' | 'cabin_thermal_filament'
  | 'taillight_ruby_sweep' | 'cabin_interior_glow' | 'welcome_puddle';

const STD_UV_VERT = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

function makeVehicleShaderMat(kind: VehicleFxShaderKind, fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: STD_UV_VERT, fragmentShader, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms,
  });
  mat.userData.vehicleShaderKind = kind;
  return mat;
}

const EV_ENERGY_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity, uSpeed, uPhase;
uniform vec3 uCoreColor, uHaloColor;
void main() {
  float across = abs(vUv.y * 2.0 - 1.0), edgeMask = smoothstep(1.0, 0.64, across);
  float core = pow(max(0.0, 1.0 - across), 6.0) * edgeMask, halo = exp(-across * across * 9.2) * 0.48 * edgeMask;
  float endFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
  float p1 = fract(vUv.x * 1.6 - uTime * uSpeed + uPhase);
  float comet1 = smoothstep(0.0, 0.08, p1) * smoothstep(0.52, 0.1, p1);
  float spear1 = pow(max(0.0, 1.0 - abs(p1 - 0.1) * 10.5), 3.0);
  float pulse = 0.22 + 0.72 * comet1 + 0.9 * spear1;
  vec3 col = uHaloColor * halo * (0.9 + 0.65 * comet1) + uCoreColor * core * (1.02 + 1.2 * spear1);
  float alpha = clamp((core * 1.05 + halo * 0.68) * pulse * endFade * uIntensity, 0.0, 0.95);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const LASER_GUIDE_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity, uDirection;
uniform vec3 uCoreColor, uHaloColor;
void main() {
  float across = abs(vUv.y * 2.0 - 1.0), edgeMask = smoothstep(1.0, 0.7, across);
  float core = pow(max(0.0, 1.0 - across), 5.4) * edgeMask, halo = exp(-across * 4.0) * 0.45 * edgeMask;
  float endFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
  float flow = fract(vUv.x * 6.0 - uTime * 1.15 * uDirection);
  float chevron = smoothstep(0.0, 0.14, flow) * smoothstep(0.56, 0.16, flow);
  float tick = pow(max(0.0, 1.0 - abs(flow - 0.16) * 8.5), 2.5);
  float pulse = 0.34 + 0.62 * chevron + 0.65 * tick;
  vec3 col = uHaloColor * halo + uCoreColor * core * (0.85 + 0.65 * tick);
  float alpha = clamp((core * 0.9 + halo * 0.56) * pulse * endFade * uIntensity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

const CABIN_THERMAL_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity, uDirection, uPhase;
uniform vec3 uCoreColor, uHaloColor;
void main() {
  float across = abs(vUv.y * 2.0 - 1.0), edgeMask = smoothstep(1.0, 0.72, across);
  float core = pow(max(0.0, 1.0 - across), 4.8) * edgeMask, halo = exp(-across * 4.2) * 0.5 * edgeMask;
  float alongFade = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
  float wave = fract(vUv.x * 1.8 - uTime * 0.72 * uDirection + uPhase);
  float wisp = smoothstep(0.0, 0.16, wave) * smoothstep(0.82, 0.18, wave);
  float glint = pow(max(0.0, 1.0 - abs(wave - 0.18) * 7.2), 2.4);
  float energy = 0.42 + 0.85 * wisp + 0.85 * glint;
  vec3 col = uHaloColor * halo * (1.05 + 0.62 * wisp) + uCoreColor * core * (1.1 + 0.95 * glint);
  float alpha = clamp((core * 1.05 + halo * 0.72) * energy * alongFade * uIntensity, 0.0, 1.0);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export const createEvEnergyFlowShaderMaterial = (opts?: { coreColor?: number; haloColor?: number; speed?: number; phase?: number; intensity?: number }) =>
  makeVehicleShaderMat('ev_energy_flow', EV_ENERGY_FRAG, {
    uTime: { value: 0 }, uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xf4fffc) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0x18d69c) },
    uIntensity: { value: opts?.intensity ?? 1.0 }, uSpeed: { value: opts?.speed ?? 0.9 }, uPhase: { value: opts?.phase ?? 0 },
  });

export const createHeadlampConeShaderMaterial = (opts?: { color?: number; intensity?: number }) =>
  createLuxuryHeadlampVolumetricShaderMaterial({ color: opts?.color ?? 0xe4f5ff, intensity: opts?.intensity ?? 0 });

export const createLaserGuideLineShaderMaterial = (opts?: { coreColor?: number; haloColor?: number; direction?: number; intensity?: number }) =>
  makeVehicleShaderMat('laser_guide_line', LASER_GUIDE_FRAG, {
    uTime: { value: 0 }, uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.eco.core) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? OPTICAL_PALETTES.eco.halo) },
    uIntensity: { value: opts?.intensity ?? 0 }, uDirection: { value: opts?.direction ?? 1.0 },
  });

export const createCabinThermalFilamentShaderMaterial = (opts?: { coreColor?: number; haloColor?: number; direction?: number; phase?: number; intensity?: number }) =>
  makeVehicleShaderMat('cabin_thermal_filament', CABIN_THERMAL_FRAG, {
    uTime: { value: 0 }, uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.warm.core) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0xf59e0b) },
    uIntensity: { value: opts?.intensity ?? 0 }, uDirection: { value: opts?.direction ?? 1.0 }, uPhase: { value: opts?.phase ?? 0 },
  });

export { createEvCablePulseSheathShaderMaterial };

export interface CarHomeFxController {
  root: THREE.Group;
  update: (state: SmartHomeState, dtSec: number, elapsedSec: number) => void;
  getShaderMaterials: () => THREE.ShaderMaterial[];
  getActiveGpuResourceCounts: () => { geometries: number; materials: number };
  dispose: () => void;
}

interface ActivePortStatusBundle { mesh: THREE.Mesh; geo: THREE.BufferGeometry; mat: THREE.ShaderMaterial; }
interface VehicleFxRig {
  vehicleItemId: string; bayIndex: 1 | 2; roomId: string; carHolder: THREE.Group; chargePortStatusLocal: THREE.Vector3;
  headlightConesGroup: THREE.Group; headlightMats: [THREE.ShaderMaterial, THREE.ShaderMaterial, THREE.ShaderMaterial];
  taillightGroup: THREE.Group; taillightMats: [THREE.ShaderMaterial, THREE.ShaderMaterial];
  thermalGroup: THREE.Group; cabinInteriorMats: THREE.ShaderMaterial[];
  bayGuideGroup: THREE.Group; welcomePuddleMat: THREE.ShaderMaterial;
  activeRoofCharge: ActivePortStatusBundle | null;
}
interface ActiveChargerFxBundle { assembly: PhysicalEvCableAssembly; boundChargerModel?: THREE.Object3D; boundCarModel?: THREE.Object3D; }
interface ChargerFxRig {
  chargerItemId: string; bayIndex: 1 | 2; roomId: string;
  chargerHolder: THREE.Group; carHolder: THREE.Group; group: THREE.Group; activeBundle: ActiveChargerFxBundle | null;
}

function buildFlatStripGeometry(lengthM: number, widthM: number): THREE.BufferGeometry {
  const hw = widthM * 0.5, hl = lengthM * 0.5, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-hw, 0, -hl, hw, 0, -hl, -hw, 0, hl, hw, 0, hl]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 0, 1, 1]), 2));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  geo.computeBoundingSphere();
  return geo;
}

export function createCarHomeFxController(compiled: CompiledFloorPlan, built: BuiltThreeFloorPlan): CarHomeFxController {
  const root = new THREE.Group();
  root.name = 'car_home_fx_root';
  const ownedGeos: THREE.BufferGeometry[] = [], ownedMats: THREE.ShaderMaterial[] = [];
  const vehicleRigs: VehicleFxRig[] = [], chargerRigs: ChargerFxRig[] = [];
  const tGeo = <T extends THREE.BufferGeometry>(g: T): T => (ownedGeos.push(g), g);
  const tMat = <T extends THREE.ShaderMaterial>(m: T): T => (ownedMats.push(m), m);
  const addFxMesh = (parent: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, name: string, ro: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name; m.position.set(x, y, z); m.renderOrder = ro; parent.add(m);
    return m;
  };
  const mkHiddenGroup = (parent: THREE.Group, name: string) => {
    const g = new THREE.Group(); g.name = name; g.visible = false; parent.add(g); return g;
  };

  built.root.updateMatrixWorld(true);
  const carItems = compiled.resolvedItems.filter((it) => it.asset.id === 'car_sedan');
  const chargerItems = compiled.resolvedItems.filter((it) => it.asset.id === 'ev_charger_wallbox');

  carItems.forEach((carResolved, idx) => {
    const entry = built.itemGroups.get(carResolved.spec.id);
    if (!entry) return;
    const carHolder = entry.group, carModel = carHolder.children[0], bayIndex: 1 | 2 = idx === 0 ? 1 : 2;
    const wM = mm(carResolved.size.width), dM = mm(carResolved.size.depth), hM = mm(carResolved.size.height);

    const headlightConesGroup = mkHiddenGroup(carHolder, `car_headlight_cones_${carResolved.spec.id}`);
    const hlGround = tMat(createLuxuryHeadlampGroundShaderMaterial({ color: 0xe6f5ff, intensity: 0 }));
    const hlHaze = tMat(createLuxuryHeadlampVolumetricShaderMaterial({ color: 0xe2f3ff, intensity: 0 }));
    const hlAperture = tMat(createLampApertureBloomShaderMaterial({ color: 0xf4fbff, intensity: 0 }));
    const carpetGeo = tGeo(buildGroundLightCarpetGeometry(1.92, 3.65));
    const archGeo = tGeo(buildFeatheredBeamArchGeometry(3.25, 0.28, 1.54, hM * 0.36, 0.085));
    const apertureGeo = tGeo(new THREE.PlaneGeometry(0.42, 0.22));
    for (const sx of [-1, 1] as const) {
      const sfx = sx < 0 ? 'l' : 'r';
      addFxMesh(headlightConesGroup, carpetGeo, hlGround, `car_headlight_carpet_${sfx}`, 5, sx * (wM * 0.26), 0.015, dM * 0.44);
      addFxMesh(headlightConesGroup, archGeo, hlHaze, `car_headlight_arch_${sfx}`, 6, sx * (wM * 0.3), hM * 0.42, dM * 0.48);
      addFxMesh(headlightConesGroup, apertureGeo, hlAperture, `car_headlight_aperture_${sfx}`, 7, sx * (wM * 0.31), hM * 0.43, dM * 0.504);
    }

    const taillightGroup = mkHiddenGroup(carHolder, `car_taillight_sweep_${carResolved.spec.id}`);
    const tlSweep = tMat(createRubyTaillightSweepShaderMaterial({ coreColor: 0xffdfe5, rubyColor: 0xdc143c, intensity: 0 }));
    addFxMesh(taillightGroup, tGeo(buildCurvedTaillightBarGeometry(wM * 0.84, 0.044, 0.056, 28)), tlSweep, `car_taillight_ruby_bar_${carResolved.spec.id}`, 7, 0, hM * 0.51, -dM * 0.498);
    const tlFloor = tMat(createRubyFloorWashShaderMaterial({ rubyColor: 0xc81538, intensity: 0 }));
    const tailFloorGeo = tGeo(new THREE.PlaneGeometry(wM * 1.24, 0.88).rotateX(-Math.PI * 0.5));
    addFxMesh(taillightGroup, tailFloorGeo, tlFloor, `car_taillight_floor_wash_${carResolved.spec.id}`, 5, 0, 0.013, -dM * 0.5 - 0.34);

    const bayGuideGroup = mkHiddenGroup(carHolder, `car_bay_guide_${carResolved.spec.id}`);
    const welcomePuddleMat = tMat(createWelcomePuddleShaderMaterial({ coreColor: 0xf4f8fc, edgeColor: 0xb0c8de, intensity: 0 }));
    const puddleGeo = tGeo(new THREE.PlaneGeometry(0.96, 1.88).rotateX(-Math.PI * 0.5));
    for (const sx of [-1, 1] as const) {
      addFxMesh(bayGuideGroup, puddleGeo, welcomePuddleMat, sx < 0 ? 'car_welcome_puddle_l' : 'car_welcome_puddle_r', 5, sx * (wM * 0.5 + 0.24), 0.013, -dM * 0.04);
    }

    const thermalGroup = mkHiddenGroup(carHolder, `car_cabin_thermal_${carResolved.spec.id}`);
    const cabinCenter = (carModel?.userData?.cabinCenterLocal as THREE.Vector3 | undefined)?.clone() ?? new THREE.Vector3(0, hM * 0.72, -dM * 0.06);
    const cabinSize = (carModel?.userData?.cabinSizeM as { w: number; h: number; d: number } | undefined) ?? { w: wM * 0.72, h: hM * 0.4, d: dM * 0.5 };
    const safeShellH = Math.min(cabinSize.h * 0.88, Math.max(0.24, (hM * 0.96 - cabinCenter.y) * 2));
    const shellMat = tMat(createCabinInteriorGlowShaderMaterial({ coreColor: 0xffe2b0, haloColor: 0xd97d26, intensity: 0 }));
    addFxMesh(thermalGroup, tGeo(buildCabinInnerShellGeometry(cabinSize.w * 0.92, safeShellH, cabinSize.d * 0.92)), shellMat, `car_cabin_inner_shell_${carResolved.spec.id}`, 6, 0, Math.min(cabinCenter.y, hM * 0.95 - safeShellH * 0.5), cabinCenter.z);
    const dashMat = tMat(createCabinInteriorGlowShaderMaterial({ coreColor: 0xffe6bd, haloColor: 0xd97d26, intensity: 0 }));
    addFxMesh(thermalGroup, tGeo(new THREE.PlaneGeometry(cabinSize.w * 0.68, cabinSize.d * 0.56).rotateX(-Math.PI * 0.5)), dashMat, `car_cabin_interior_bounce_${carResolved.spec.id}`, 6, 0, cabinCenter.y - safeShellH * 0.24, cabinCenter.z);

    const portSign = carResolved.spec.params?.chargePortSide === 'right' ? -1 : 1;
    vehicleRigs.push({
      vehicleItemId: carResolved.spec.id, bayIndex, roomId: carResolved.spec.roomId ?? 'garage', carHolder,
      chargePortStatusLocal: new THREE.Vector3(portSign * (wM * 0.44), hM * 0.56, -dM * 0.27),
      headlightConesGroup, headlightMats: [hlGround, hlHaze, hlAperture],
      taillightGroup, taillightMats: [tlSweep, tlFloor],
      thermalGroup, cabinInteriorMats: [shellMat, dashMat],
      bayGuideGroup, welcomePuddleMat, activeRoofCharge: null,
    });
  });

  const mountPortChargeStatus = (rig: VehicleFxRig): ActivePortStatusBundle => {
    if (rig.activeRoofCharge) return rig.activeRoofCharge;
    const mat = createEvEnergyFlowShaderMaterial({ coreColor: 0xf2fffb, haloColor: 0x18d69c, speed: 0.72, intensity: 0 });
    const geo = buildFlatStripGeometry(0.16, 0.012);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `car_roof_charge_bar_${rig.vehicleItemId}`;
    const livePort = rig.carHolder.children[0]?.userData?.chargePortLocal as THREE.Vector3 | undefined;
    if (livePort) mesh.position.set(livePort.x, livePort.y + 0.065, livePort.z);
    else mesh.position.copy(rig.chargePortStatusLocal);
    mesh.rotation.z = Math.PI * 0.5; mesh.renderOrder = 8;
    rig.carHolder.add(mesh);
    return (rig.activeRoofCharge = { mesh, geo, mat });
  };
  const releasePortChargeStatus = (rig: VehicleFxRig) => {
    if (!rig.activeRoofCharge) return;
    rig.carHolder.remove(rig.activeRoofCharge.mesh);
    rig.activeRoofCharge.geo.dispose(); rig.activeRoofCharge.mat.dispose();
    rig.activeRoofCharge = null;
  };
  const releaseChargerBundle = (chRig: ChargerFxRig) => {
    if (!chRig.activeBundle) return;
    chRig.group.clear();
    for (const g of chRig.activeBundle.assembly.geos) g.dispose();
    for (const m of chRig.activeBundle.assembly.mats) m.dispose();
    chRig.activeBundle = null;
  };
  const mountChargerBundle = (chRig: ChargerFxRig): ActiveChargerFxBundle => {
    const liveChModel = chRig.chargerHolder.children[0], liveCarModel = chRig.carHolder.children[0];
    if (chRig.activeBundle?.boundChargerModel === liveChModel && chRig.activeBundle?.boundCarModel === liveCarModel) return chRig.activeBundle;
    if (chRig.activeBundle) releaseChargerBundle(chRig);
    chRig.chargerHolder.updateMatrixWorld(true); chRig.carHolder.updateMatrixWorld(true);
    const startLocal = (liveChModel?.userData?.cableAnchorLocal as THREE.Vector3 | undefined)?.clone() ?? new THREE.Vector3(0, -0.14, 0.09);
    const endLocal = (liveCarModel?.userData?.chargePortLocal as THREE.Vector3 | undefined)?.clone() ?? new THREE.Vector3(0.92, 0.72, -1.25);
    const curve = buildCatenaryCableCurve(chRig.chargerHolder.localToWorld(startLocal), chRig.carHolder.localToWorld(endLocal), { minFloorY: 0.048, sagFactor: 0.34, segments: 12 });
    const assembly = buildPhysicalEvCableAssembly({
      parent: chRig.group, curve, cableRadiusM: 0.012, tubularSegments: 56, pulseSpeed: 0.56, initialPulseIntensity: 0,
      plugScale: 1, includePortRing: true, includeWallRing: true, ringSizeM: 0.16, renderOrderBase: 7,
      cableMeshName: `ev_catenary_cable_${chRig.chargerItemId}`, pulseMeshName: `ev_cable_pulse_${chRig.chargerItemId}`,
      plugMeshName: `ev_charging_plug_${chRig.chargerItemId}`, portRingName: `ev_port_ring_${chRig.chargerItemId}`, wallRingName: `ev_wall_ring_${chRig.chargerItemId}`,
    });
    return (chRig.activeBundle = { assembly, boundChargerModel: liveChModel, boundCarModel: liveCarModel });
  };

  chargerItems.forEach((cr, idx) => {
    const chEntry = built.itemGroups.get(cr.spec.id);
    if (!chEntry) return;
    const bayIndex: 1 | 2 = idx === 0 ? 1 : 2;
    const targetCarRig = vehicleRigs.find((v) => v.bayIndex === bayIndex) ?? vehicleRigs[0];
    if (!targetCarRig) return;
    chargerRigs.push({
      chargerItemId: cr.spec.id, bayIndex, roomId: cr.spec.roomId ?? 'garage',
      chargerHolder: chEntry.group, carHolder: targetCarRig.carHolder,
      group: mkHiddenGroup(root, `ev_charging_fx_${cr.spec.id}`), activeBundle: null,
    });
  });

  const warmCore = new THREE.Color(0xffe2b0), warmHalo = new THREE.Color(0xd97d26);
  const coolCore = new THREE.Color(0xdcf3ff), coolHalo = new THREE.Color(0x2d9be2);
  const setTimeIntensity = (mats: readonly THREE.ShaderMaterial[], t: number, intensity: number) => {
    for (const m of mats) { m.uniforms.uTime.value = t; m.uniforms.uIntensity.value = intensity; }
  };

  return {
    root,
    update(state, _dtSec, elapsedSec) {
      const anyGarageDoorOpen = state.garageDoors.some((gd) => gd.openPercent > 5);
      for (const rig of vehicleRigs) {
        const vState = state.vehicles.find((v) => v.itemId === rig.vehicleItemId);
        if (!vState) continue;
        const holder = built.itemGroups.get(rig.vehicleItemId)?.group;
        const liveCarModel = holder?.children[0];
        const vOp = typeof holder?.userData?.vehicleOpacity === 'number' ? (holder.userData.vehicleOpacity as number) : 1;
        const visible = holder ? holder.visible && vOp > 0.02 : true;
        const isChargingAtBay = Boolean(state.evChargers.find((ch) => ch.bayIndex === rig.bayIndex && ch.charging && ch.powerKw > 0) && vState.presence === 'parked_home');
        const notAway = visible && vState.presence !== 'away';

        const showHl = notAway && (vState.headlightsOn || vState.presence === 'arriving' || isChargingAtBay);
        rig.headlightConesGroup.visible = showHl;
        setTimeIntensity(rig.headlightMats, elapsedSec, showHl ? (vState.presence === 'arriving' ? 1.15 : vState.headlightsOn ? 0.95 : 0.78) * vOp : 0);

        const showTl = notAway && (vState.headlightsOn || isChargingAtBay || vState.presence === 'arriving' || vState.presence === 'departing' || vState.cabinPrecondition !== 'off');
        rig.taillightGroup.visible = showTl;
        setTimeIntensity(rig.taillightMats, elapsedSec, showTl ? (vState.presence === 'departing' ? 1.18 : 0.96) * vOp : 0);

        const showPuddle = notAway && (anyGarageDoorOpen || vState.headlightsOn || isChargingAtBay || vState.presence === 'arriving' || vState.presence === 'departing');
        rig.bayGuideGroup.visible = showPuddle;
        rig.welcomePuddleMat.uniforms.uTime.value = elapsedSec;
        rig.welcomePuddleMat.uniforms.uIntensity.value = showPuddle ? 0.92 * vOp : 0;

        let hasRoomDoor = false, allDoorsClosed = true;
        for (const gd of state.garageDoors) {
          if (gd.roomId === rig.roomId) {
            hasRoomDoor = true;
            if (gd.openPercent > 0.05 || built.getGarageDoorActualOpenFraction(gd.openingId) > 0.005) allDoorsClosed = false;
          }
        }
        if (!hasRoomDoor) {
          for (const gd of state.garageDoors) {
            if (gd.openPercent > 0.05 || built.getGarageDoorActualOpenFraction(gd.openingId) > 0.005) { allDoorsClosed = false; break; }
          }
        }

        const preMode = vState.cabinPrecondition;
        const showThermal = preMode !== 'off' && vState.presence !== 'away' && allDoorsClosed;
        rig.thermalGroup.visible = showThermal;
        if (showThermal) {
          const isHeat = preMode === 'heating';
          for (const cm of rig.cabinInteriorMats) {
            cm.uniforms.uTime.value = elapsedSec;
            cm.uniforms.uCoreColor.value.copy(isHeat ? warmCore : coolCore);
            cm.uniforms.uHaloColor.value.copy(isHeat ? warmHalo : coolHalo);
            cm.uniforms.uIntensity.value = 0.92 * vOp;
          }
          applyCarCanopyPreconditionGlow(liveCarModel, preMode, vOp, elapsedSec);
        } else {
          for (const cm of rig.cabinInteriorMats) cm.uniforms.uIntensity.value = 0;
          applyCarCanopyPreconditionGlow(liveCarModel, 'off', 0, elapsedSec);
        }

        if (isChargingAtBay) {
          const portBar = mountPortChargeStatus(rig);
          portBar.mat.uniforms.uTime.value = elapsedSec;
          portBar.mat.uniforms.uIntensity.value = 0.85;
        } else releasePortChargeStatus(rig);
      }

      for (const chRig of chargerRigs) {
        const chState = state.evChargers.find((c) => c.itemId === chRig.chargerItemId);
        const bayVehicle = state.vehicles.find((v) => v.bayIndex === chRig.bayIndex);
        const active = Boolean(chState && chState.charging && chState.powerKw > 0 && (!bayVehicle || bayVehicle.presence === 'parked_home'));
        chRig.group.visible = active;
        if (active && chState) {
          const { assembly } = mountChargerBundle(chRig);
          const speedScale = Math.max(0.75, Math.min(1.65, chState.powerKw / 9.5));
          const breath = 0.78 + 0.22 * Math.sin(elapsedSec * 3.0);
          assembly.pulseMat.uniforms.uTime.value = elapsedSec;
          assembly.pulseMat.uniforms.uSpeed.value = 0.56 * speedScale;
          assembly.pulseMat.uniforms.uIntensity.value = 1.05;
          if (assembly.portRingMat) { assembly.portRingMat.uniforms.uTime.value = elapsedSec; assembly.portRingMat.uniforms.uOpacity.value = 0.78 * breath; }
          if (assembly.wallRingMat) { assembly.wallRingMat.uniforms.uTime.value = elapsedSec; assembly.wallRingMat.uniforms.uOpacity.value = 0.56 * breath; }
        } else releaseChargerBundle(chRig);
      }
    },
    getShaderMaterials() {
      const live: THREE.ShaderMaterial[] = [...ownedMats];
      for (const rig of vehicleRigs) if (rig.activeRoofCharge) live.push(rig.activeRoofCharge.mat);
      for (const chRig of chargerRigs) if (chRig.activeBundle) live.push(...chRig.activeBundle.assembly.shaderMats);
      return live;
    },
    getActiveGpuResourceCounts() {
      let geometries = ownedGeos.length, materials = ownedMats.length;
      for (const rig of vehicleRigs) if (rig.activeRoofCharge) { geometries += 1; materials += 1; }
      for (const chRig of chargerRigs) if (chRig.activeBundle) { geometries += chRig.activeBundle.assembly.geos.length; materials += chRig.activeBundle.assembly.mats.length; }
      return { geometries, materials };
    },
    dispose() {
      for (const chRig of chargerRigs) releaseChargerBundle(chRig);
      for (const rig of vehicleRigs) {
        applyCarCanopyPreconditionGlow(rig.carHolder.children[0], 'off', 0, 0);
        releasePortChargeStatus(rig);
        rig.carHolder.remove(rig.headlightConesGroup, rig.taillightGroup, rig.thermalGroup, rig.bayGuideGroup);
      }
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      ownedGeos.length = ownedMats.length = 0;
      root.clear();
    },
  };
}

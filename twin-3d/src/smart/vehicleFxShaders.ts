import * as THREE from 'three';
import { OPTICAL_PALETTES } from '../assets/poweredFxShaders';
import { mm } from '../core/geometryUtils';
import { resolveVehicleInwardNormal2D, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan } from '../core/types';
import {
  applyCarCanopyPreconditionGlow,
  buildCabinInnerShellGeometry,
  buildCatenaryCableCurve,
  buildCurvedTaillightBarGeometry,
  buildFeatheredBeamArchGeometry,
  buildGroundLightCarpetGeometry,
  buildPhysicalEvCableAssembly,
  createCabinInteriorGlowShaderMaterial,
  createEvCablePulseSheathShaderMaterial,
  createLampApertureBloomShaderMaterial,
  createLuxuryHeadlampGroundShaderMaterial,
  createLuxuryHeadlampVolumetricShaderMaterial,
  createRubyFloorWashShaderMaterial,
  createRubyTaillightSweepShaderMaterial,
  createWelcomePuddleShaderMaterial,
  type PhysicalEvCableAssembly,
} from './evCableBuilder3D';
import type { SmartHomeState } from './smartHomeTypes';

export type VehicleFxShaderKind =
  | 'ev_energy_flow'
  | 'headlamp_cone'
  | 'laser_guide_line'
  | 'cabin_thermal_filament'
  | 'taillight_ruby_sweep'
  | 'cabin_interior_glow'
  | 'welcome_puddle';

const STD_UV_VERT = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

function makeVehicleShaderMat(
  kind: VehicleFxShaderKind,
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    vertexShader: STD_UV_VERT,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms,
  });
  mat.userData.vehicleShaderKind = kind;
  return mat;
}

const EV_ENERGY_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity, uSpeed, uPhase;
uniform vec3 uCoreColor, uHaloColor;
void main() {
  float across = abs(vUv.y * 2.0 - 1.0);
  float edgeMask = smoothstep(1.0, 0.64, across);
  float core = pow(max(0.0, 1.0 - across), 6.0) * edgeMask;
  float halo = exp(-across * across * 9.2) * 0.48 * edgeMask;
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
  float across = abs(vUv.y * 2.0 - 1.0);
  float edgeMask = smoothstep(1.0, 0.7, across);
  float core = pow(max(0.0, 1.0 - across), 5.4) * edgeMask;
  float halo = exp(-across * 4.0) * 0.45 * edgeMask;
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
  float across = abs(vUv.y * 2.0 - 1.0);
  float edgeMask = smoothstep(1.0, 0.72, across);
  float core = pow(max(0.0, 1.0 - across), 4.8) * edgeMask;
  float halo = exp(-across * 4.2) * 0.5 * edgeMask;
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

export function createEvEnergyFlowShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  speed?: number;
  phase?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeVehicleShaderMat('ev_energy_flow', EV_ENERGY_FRAG, {
    uTime: { value: 0 },
    uCoreColor: { value: new THREE.Color(opts?.coreColor ?? 0xf4fffc) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0x18d69c) },
    uIntensity: { value: opts?.intensity ?? 1.0 },
    uSpeed: { value: opts?.speed ?? 0.9 },
    uPhase: { value: opts?.phase ?? 0 },
  });
}

export function createHeadlampConeShaderMaterial(opts?: {
  color?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return createLuxuryHeadlampVolumetricShaderMaterial({
    color: opts?.color ?? 0xe4f5ff,
    intensity: opts?.intensity ?? 0,
  });
}

export function createLaserGuideLineShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  direction?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeVehicleShaderMat('laser_guide_line', LASER_GUIDE_FRAG, {
    uTime: { value: 0 },
    uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.eco.core) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? OPTICAL_PALETTES.eco.halo) },
    uIntensity: { value: opts?.intensity ?? 0 },
    uDirection: { value: opts?.direction ?? 1.0 },
  });
}

export function createCabinThermalFilamentShaderMaterial(opts?: {
  coreColor?: number;
  haloColor?: number;
  direction?: number;
  phase?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeVehicleShaderMat('cabin_thermal_filament', CABIN_THERMAL_FRAG, {
    uTime: { value: 0 },
    uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.warm.core) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? 0xf59e0b) },
    uIntensity: { value: opts?.intensity ?? 0 },
    uDirection: { value: opts?.direction ?? 1.0 },
    uPhase: { value: opts?.phase ?? 0 },
  });
}

export { createEvCablePulseSheathShaderMaterial };

export interface CarHomeFxController {
  root: THREE.Group;
  update: (state: SmartHomeState, dtSec: number, elapsedSec: number) => void;
  getShaderMaterials: () => THREE.ShaderMaterial[];
  getActiveGpuResourceCounts: () => { geometries: number; materials: number };
  dispose: () => void;
}

interface ActivePortStatusBundle {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  mat: THREE.ShaderMaterial;
}

interface VehicleFxRig {
  vehicleItemId: string;
  bayIndex: 1 | 2;
  roomId: string;
  carHolder: THREE.Group;
  inwardDotForwardSign: 1 | -1;
  chargePortStatusLocal: THREE.Vector3;
  headlightConesGroup: THREE.Group;
  headlightGroundMat: THREE.ShaderMaterial;
  headlightHazeMat: THREE.ShaderMaterial;
  headlightApertureMat: THREE.ShaderMaterial;
  taillightGroup: THREE.Group;
  taillightSweepMat: THREE.ShaderMaterial;
  taillightFloorMat: THREE.ShaderMaterial;
  thermalGroup: THREE.Group;
  cabinInteriorMats: THREE.ShaderMaterial[];
  bayGuideGroup: THREE.Group;
  welcomePuddleMat: THREE.ShaderMaterial;
  activeRoofCharge: ActivePortStatusBundle | null;
}

interface ActiveChargerFxBundle {
  assembly: PhysicalEvCableAssembly;
  boundChargerModel: THREE.Object3D | undefined;
  boundCarModel: THREE.Object3D | undefined;
}

interface ChargerFxRig {
  chargerItemId: string;
  bayIndex: 1 | 2;
  roomId: string;
  chargerHolder: THREE.Group;
  carHolder: THREE.Group;
  group: THREE.Group;
  activeBundle: ActiveChargerFxBundle | null;
}

function buildFlatStripGeometry(lengthM: number, widthM: number): THREE.BufferGeometry {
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
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (ownedGeos.push(g), g);
  const trackMat = <T extends THREE.ShaderMaterial>(m: T): T => (ownedMats.push(m), m);

  built.root.updateMatrixWorld(true);

  const carItems = compiled.resolvedItems.filter((it) => it.asset.id === 'car_sedan');
  const chargerItems = compiled.resolvedItems.filter((it) => it.asset.id === 'ev_charger_wallbox');

  carItems.forEach((carResolved, idx) => {
    const entry = built.itemGroups.get(carResolved.spec.id);
    if (!entry) return;
    const carHolder = entry.group;
    const carModel = carHolder.children[0];
    const bayIndex: 1 | 2 = idx === 0 ? 1 : 2;
    const wM = mm(carResolved.size.width);
    const dM = mm(carResolved.size.depth);
    const hM = mm(carResolved.size.height);

    // A) 迎宾前照灯：三层柔羽化体积感地面投射光束（贴地柔光毯 + 弧形空气微光束 + 灯口冰白星晕，无硬边梯形板）
    const headlightConesGroup = new THREE.Group();
    headlightConesGroup.name = `car_headlight_cones_${carResolved.spec.id}`;
    const headlightGroundMat = trackMat(
      createLuxuryHeadlampGroundShaderMaterial({ color: 0xe6f5ff, intensity: 0 })
    );
    const headlightHazeMat = trackMat(
      createLuxuryHeadlampVolumetricShaderMaterial({ color: 0xe2f3ff, intensity: 0 })
    );
    const headlightApertureMat = trackMat(
      createLampApertureBloomShaderMaterial({ color: 0xf4fbff, intensity: 0 })
    );

    const carpetGeo = trackGeo(buildGroundLightCarpetGeometry(1.92, 3.65));
    const archGeo = trackGeo(buildFeatheredBeamArchGeometry(3.25, 0.28, 1.54, hM * 0.36, 0.085));
    const apertureGeo = trackGeo(new THREE.PlaneGeometry(0.42, 0.22));

    for (const sx of [-1, 1] as const) {
      const carpet = new THREE.Mesh(carpetGeo, headlightGroundMat);
      carpet.name = sx < 0 ? 'car_headlight_carpet_l' : 'car_headlight_carpet_r';
      carpet.position.set(sx * (wM * 0.26), 0.015, dM * 0.44);
      carpet.renderOrder = 5;
      headlightConesGroup.add(carpet);

      const arch = new THREE.Mesh(archGeo, headlightHazeMat);
      arch.name = sx < 0 ? 'car_headlight_arch_l' : 'car_headlight_arch_r';
      arch.position.set(sx * (wM * 0.3), hM * 0.42, dM * 0.48);
      arch.renderOrder = 6;
      headlightConesGroup.add(arch);

      const aperture = new THREE.Mesh(apertureGeo, headlightApertureMat);
      aperture.name = sx < 0 ? 'car_headlight_aperture_l' : 'car_headlight_aperture_r';
      aperture.position.set(sx * (wM * 0.31), hM * 0.43, dM * 0.504);
      aperture.renderOrder = 7;
      headlightConesGroup.add(aperture);
    }
    headlightConesGroup.visible = false;
    carHolder.add(headlightConesGroup);

    // A2) 贯穿式宝石红尾灯由中向两侧流畅扫光 + 尾后地面极柔绯红倒影
    const taillightGroup = new THREE.Group();
    taillightGroup.name = `car_taillight_sweep_${carResolved.spec.id}`;
    const taillightSweepMat = trackMat(
      createRubyTaillightSweepShaderMaterial({
        coreColor: 0xffdfe5,
        rubyColor: 0xdc143c,
        intensity: 0,
      })
    );
    const tailBarMesh = new THREE.Mesh(
      trackGeo(buildCurvedTaillightBarGeometry(wM * 0.84, 0.044, 0.056, 28)),
      taillightSweepMat
    );
    tailBarMesh.name = `car_taillight_ruby_bar_${carResolved.spec.id}`;
    tailBarMesh.position.set(0, hM * 0.51, -dM * 0.498);
    tailBarMesh.renderOrder = 7;
    taillightGroup.add(tailBarMesh);

    const taillightFloorMat = trackMat(
      createRubyFloorWashShaderMaterial({ rubyColor: 0xc81538, intensity: 0 })
    );
    const tailFloorGeo = trackGeo(new THREE.PlaneGeometry(wM * 1.24, 0.88));
    tailFloorGeo.rotateX(-Math.PI * 0.5);
    const tailFloorMesh = new THREE.Mesh(tailFloorGeo, taillightFloorMat);
    tailFloorMesh.name = `car_taillight_floor_wash_${carResolved.spec.id}`;
    tailFloorMesh.position.set(0, 0.013, -dM * 0.5 - 0.34);
    tailFloorMesh.renderOrder = 5;
    taillightGroup.add(tailFloorMesh);
    taillightGroup.visible = false;
    carHolder.add(taillightGroup);

    // B) 极克制车门两侧贴地迎宾柔光光池（彻底告别刺眼荧光绿青方框）
    const bayGuideGroup = new THREE.Group();
    bayGuideGroup.name = `car_bay_guide_${carResolved.spec.id}`;
    const welcomePuddleMat = trackMat(
      createWelcomePuddleShaderMaterial({
        coreColor: 0xf4f8fc,
        edgeColor: 0xb0c8de,
        intensity: 0,
      })
    );
    const puddleGeo = trackGeo(new THREE.PlaneGeometry(0.96, 1.88));
    puddleGeo.rotateX(-Math.PI * 0.5);
    for (const sx of [-1, 1] as const) {
      const puddle = new THREE.Mesh(puddleGeo, welcomePuddleMat);
      puddle.name = sx < 0 ? 'car_welcome_puddle_l' : 'car_welcome_puddle_r';
      puddle.position.set(sx * (wM * 0.5 + 0.24), 0.013, -dM * 0.04);
      puddle.renderOrder = 5;
      bayGuideGroup.add(puddle);
    }
    bayGuideGroup.visible = false;
    carHolder.add(bayGuideGroup);

    // C) 座舱预热/预冷：全景玻璃天幕与车窗内部克制柔和氛围漫反射（零车顶外部悬浮水草丝线、零散点）
    const thermalGroup = new THREE.Group();
    thermalGroup.name = `car_cabin_thermal_${carResolved.spec.id}`;
    const cabinCenter =
      (carModel?.userData?.cabinCenterLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0, hM * 0.72, -dM * 0.06);
    const cabinSize = (carModel?.userData?.cabinSizeM as
      | { w: number; h: number; d: number }
      | undefined) ?? { w: wM * 0.72, h: hM * 0.4, d: dM * 0.5 };
    // 严格确保内壳顶高不超过车顶玻璃轮廓（<= hM * 0.96），绝不伸出车顶
    const safeShellH = Math.min(cabinSize.h * 0.88, Math.max(0.24, (hM * 0.96 - cabinCenter.y) * 2));
    const shellMat = trackMat(
      createCabinInteriorGlowShaderMaterial({
        coreColor: 0xffe2b0,
        haloColor: 0xd97d26,
        intensity: 0,
      })
    );
    const innerShellMesh = new THREE.Mesh(
      trackGeo(buildCabinInnerShellGeometry(cabinSize.w * 0.92, safeShellH, cabinSize.d * 0.92)),
      shellMat
    );
    innerShellMesh.name = `car_cabin_inner_shell_${carResolved.spec.id}`;
    innerShellMesh.position.set(0, Math.min(cabinCenter.y, hM * 0.95 - safeShellH * 0.5), cabinCenter.z);
    innerShellMesh.renderOrder = 6;
    thermalGroup.add(innerShellMesh);

    const dashGlowMat = trackMat(
      createCabinInteriorGlowShaderMaterial({
        coreColor: 0xffe6bd,
        haloColor: 0xd97d26,
        intensity: 0,
      })
    );
    const dashGeo = trackGeo(new THREE.PlaneGeometry(cabinSize.w * 0.68, cabinSize.d * 0.56));
    dashGeo.rotateX(-Math.PI * 0.5);
    const dashMesh = new THREE.Mesh(dashGeo, dashGlowMat);
    dashMesh.name = `car_cabin_interior_bounce_${carResolved.spec.id}`;
    dashMesh.position.set(0, cabinCenter.y - safeShellH * 0.24, cabinCenter.z);
    dashMesh.renderOrder = 6;
    thermalGroup.add(dashMesh);
    thermalGroup.visible = false;
    carHolder.add(thermalGroup);

    const [inwardX, inwardZ] = resolveVehicleInwardNormal2D(
      compiled,
      carResolved.xMm,
      carResolved.yMm,
      carResolved.rotationRad
    );
    const inwardDotForwardSign: 1 | -1 =
      inwardX * Math.sin(carResolved.rotationRad) + inwardZ * Math.cos(carResolved.rotationRad) >= 0
        ? 1
        : -1;

    const portSideSign = carResolved.spec.params?.chargePortSide === 'right' ? -1 : 1;
    const chargePortStatusLocal = new THREE.Vector3(
      portSideSign * (wM * 0.44),
      hM * 0.56,
      -dM * 0.27
    );

    vehicleRigs.push({
      vehicleItemId: carResolved.spec.id,
      bayIndex,
      roomId: carResolved.spec.roomId ?? 'garage',
      carHolder,
      inwardDotForwardSign,
      chargePortStatusLocal,
      headlightConesGroup,
      headlightGroundMat,
      headlightHazeMat,
      headlightApertureMat,
      taillightGroup,
      taillightSweepMat,
      taillightFloorMat,
      thermalGroup,
      cabinInteriorMats: [shellMat, dashGlowMat],
      bayGuideGroup,
      welcomePuddleMat,
      activeRoofCharge: null,
    });
  });

  // 充能状态微指示条（贴合车侧充口沿线，零悬浮车顶绿条）
  const mountPortChargeStatus = (rig: VehicleFxRig): ActivePortStatusBundle => {
    if (rig.activeRoofCharge) return rig.activeRoofCharge;
    const mat = createEvEnergyFlowShaderMaterial({
      coreColor: 0xf2fffb,
      haloColor: 0x18d69c,
      speed: 0.72,
      intensity: 0,
    });
    const geo = buildFlatStripGeometry(0.16, 0.012);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `car_roof_charge_bar_${rig.vehicleItemId}`;
    const livePort = rig.carHolder.children[0]?.userData?.chargePortLocal as THREE.Vector3 | undefined;
    if (livePort) {
      mesh.position.set(livePort.x, livePort.y + 0.065, livePort.z);
    } else {
      mesh.position.copy(rig.chargePortStatusLocal);
    }
    mesh.rotation.z = Math.PI * 0.5;
    mesh.renderOrder = 8;
    rig.carHolder.add(mesh);
    return (rig.activeRoofCharge = { mesh, geo, mat });
  };

  const releasePortChargeStatus = (rig: VehicleFxRig): void => {
    const bundle = rig.activeRoofCharge;
    if (!bundle) return;
    rig.carHolder.remove(bundle.mesh);
    bundle.geo.dispose();
    bundle.mat.dispose();
    rig.activeRoofCharge = null;
  };

  const releaseChargerBundle = (chRig: ChargerFxRig): void => {
    const bundle = chRig.activeBundle;
    if (!bundle) return;
    chRig.group.clear();
    for (const g of bundle.assembly.geos) g.dispose();
    for (const m of bundle.assembly.mats) m.dispose();
    chRig.activeBundle = null;
  };

  const mountChargerBundle = (chRig: ChargerFxRig): ActiveChargerFxBundle => {
    const liveChModel = chRig.chargerHolder.children[0];
    const liveCarModel = chRig.carHolder.children[0];
    if (
      chRig.activeBundle &&
      chRig.activeBundle.boundChargerModel === liveChModel &&
      chRig.activeBundle.boundCarModel === liveCarModel
    ) {
      return chRig.activeBundle;
    }
    if (chRig.activeBundle) {
      releaseChargerBundle(chRig);
    }

    chRig.chargerHolder.updateMatrixWorld(true);
    chRig.carHolder.updateMatrixWorld(true);
    const startLocal =
      (liveChModel?.userData?.cableAnchorLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0.0, -0.14, 0.09);
    const endLocal =
      (liveCarModel?.userData?.chargePortLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0.92, 0.72, -1.25);

    const startWorld = chRig.chargerHolder.localToWorld(startLocal);
    const endWorld = chRig.carHolder.localToWorld(endLocal);
    const catenaryCurve = buildCatenaryCableCurve(startWorld, endWorld, {
      minFloorY: 0.048,
      sagFactor: 0.34,
      segments: 12,
    });

    const assembly = buildPhysicalEvCableAssembly({
      parent: chRig.group,
      curve: catenaryCurve,
      cableRadiusM: 0.012,
      tubularSegments: 56,
      pulseSpeed: 0.56,
      initialPulseIntensity: 0,
      plugScale: 1.0,
      includePortRing: true,
      includeWallRing: true,
      ringSizeM: 0.16,
      cableMeshName: `ev_catenary_cable_${chRig.chargerItemId}`,
      pulseMeshName: `ev_cable_pulse_${chRig.chargerItemId}`,
      plugMeshName: `ev_charging_plug_${chRig.chargerItemId}`,
      portRingName: `ev_port_ring_${chRig.chargerItemId}`,
      wallRingName: `ev_wall_ring_${chRig.chargerItemId}`,
      renderOrderBase: 7,
    });

    return (chRig.activeBundle = {
      assembly,
      boundChargerModel: liveChModel,
      boundCarModel: liveCarModel,
    });
  };

  chargerItems.forEach((chargerResolved, idx) => {
    const chEntry = built.itemGroups.get(chargerResolved.spec.id);
    if (!chEntry) return;
    const bayIndex: 1 | 2 = idx === 0 ? 1 : 2;
    const targetCarRig = vehicleRigs.find((v) => v.bayIndex === bayIndex) ?? vehicleRigs[0];
    if (!targetCarRig) return;

    const fxGroup = new THREE.Group();
    fxGroup.name = `ev_charging_fx_${chargerResolved.spec.id}`;
    fxGroup.visible = false;
    root.add(fxGroup);

    chargerRigs.push({
      chargerItemId: chargerResolved.spec.id,
      bayIndex,
      roomId: chargerResolved.spec.roomId ?? 'garage',
      chargerHolder: chEntry.group,
      carHolder: targetCarRig.carHolder,
      group: fxGroup,
      activeBundle: null,
    });
  });

  const warmCore = new THREE.Color(0xffe2b0);
  const warmHalo = new THREE.Color(0xd97d26);
  const coolCore = new THREE.Color(0xdcf3ff);
  const coolHalo = new THREE.Color(0x2d9be2);

  return {
    root,
    update(state, _dtSec, elapsedSec) {
      const anyGarageDoorOpen = state.garageDoors.some((gd) => gd.openPercent > 5);

      for (const rig of vehicleRigs) {
        const vState = state.vehicles.find((v) => v.itemId === rig.vehicleItemId);
        if (!vState) continue;

        const holder = built.itemGroups.get(rig.vehicleItemId)?.group;
        const liveCarModel = holder?.children[0];
        const vehicleOpacity =
          typeof holder?.userData?.vehicleOpacity === 'number'
            ? (holder.userData.vehicleOpacity as number)
            : 1;
        const vehicleVisible = holder ? holder.visible && vehicleOpacity > 0.02 : true;

        const bayCharger = state.evChargers.find(
          (ch) => ch.bayIndex === rig.bayIndex && ch.charging && ch.powerKw > 0
        );
        const isChargingAtBay = Boolean(bayCharger && vState.presence === 'parked_home');

        // 1. 多层柔羽化迎宾前照灯
        const showHeadlamp =
          vehicleVisible &&
          (vState.headlightsOn || vState.presence === 'arriving' || isChargingAtBay) &&
          vState.presence !== 'away';
        rig.headlightConesGroup.visible = showHeadlamp;
        const headlampStrength = showHeadlamp
          ? (vState.presence === 'arriving' ? 1.15 : vState.headlightsOn ? 0.95 : 0.78) * vehicleOpacity
          : 0;
        rig.headlightGroundMat.uniforms.uTime.value = elapsedSec;
        rig.headlightGroundMat.uniforms.uIntensity.value = headlampStrength;
        rig.headlightHazeMat.uniforms.uTime.value = elapsedSec;
        rig.headlightHazeMat.uniforms.uIntensity.value = headlampStrength;
        rig.headlightApertureMat.uniforms.uTime.value = elapsedSec;
        rig.headlightApertureMat.uniforms.uIntensity.value = headlampStrength;

        // 2. 贯穿式宝石红尾灯由中向两侧流畅扫光
        const showTaillight =
          vehicleVisible &&
          vState.presence !== 'away' &&
          (vState.headlightsOn ||
            isChargingAtBay ||
            vState.presence === 'arriving' ||
            vState.presence === 'departing' ||
            vState.cabinPrecondition !== 'off');
        rig.taillightGroup.visible = showTaillight;
        const tailStrength = showTaillight
          ? (vState.presence === 'departing' ? 1.18 : 0.96) * vehicleOpacity
          : 0;
        rig.taillightSweepMat.uniforms.uTime.value = elapsedSec;
        rig.taillightSweepMat.uniforms.uIntensity.value = tailStrength;
        rig.taillightFloorMat.uniforms.uTime.value = elapsedSec;
        rig.taillightFloorMat.uniforms.uIntensity.value = tailStrength;

        // 3. 车门两侧极克制贴地迎宾柔光光池（告别过曝刺眼荧光绿方框）
        const showWelcomePuddle =
          vehicleVisible &&
          vState.presence !== 'away' &&
          (anyGarageDoorOpen ||
            vState.headlightsOn ||
            isChargingAtBay ||
            vState.presence === 'arriving' ||
            vState.presence === 'departing');
        rig.bayGuideGroup.visible = showWelcomePuddle;
        rig.welcomePuddleMat.uniforms.uTime.value = elapsedSec;
        rig.welcomePuddleMat.uniforms.uIntensity.value = showWelcomePuddle ? 0.92 * vehicleOpacity : 0;

        // 4. 无分配二次安全门禁：逻辑与 3D 物理门板均必须完全闭合（<= 0.5%）才允许呈现座舱预温内部柔光
        let hasRoomDoor = false;
        let allDoorsClosed = true;
        for (const gd of state.garageDoors) {
          if (gd.roomId === rig.roomId) {
            hasRoomDoor = true;
            if (gd.openPercent > 0.05 || built.getGarageDoorActualOpenFraction(gd.openingId) > 0.005) {
              allDoorsClosed = false;
            }
          }
        }
        if (!hasRoomDoor) {
          for (const gd of state.garageDoors) {
            if (gd.openPercent > 0.05 || built.getGarageDoorActualOpenFraction(gd.openingId) > 0.005) {
              allDoorsClosed = false;
              break;
            }
          }
        }

        const preMode = vState.cabinPrecondition;
        const showThermal = preMode !== 'off' && vState.presence !== 'away' && allDoorsClosed;
        rig.thermalGroup.visible = showThermal;
        if (showThermal) {
          const isHeat = preMode === 'heating';
          const cCore = isHeat ? warmCore : coolCore;
          const cHalo = isHeat ? warmHalo : coolHalo;
          for (const cm of rig.cabinInteriorMats) {
            cm.uniforms.uTime.value = elapsedSec;
            cm.uniforms.uCoreColor.value.copy(cCore);
            cm.uniforms.uHaloColor.value.copy(cHalo);
            cm.uniforms.uIntensity.value = 0.92 * vehicleOpacity;
          }
          applyCarCanopyPreconditionGlow(liveCarModel, preMode, vehicleOpacity, elapsedSec);
        } else {
          for (const cm of rig.cabinInteriorMats) cm.uniforms.uIntensity.value = 0;
          applyCarCanopyPreconditionGlow(liveCarModel, 'off', 0, elapsedSec);
        }

        // 5. 充电端口侧微光指示条（仅在驻车充电时动态挂载）
        if (isChargingAtBay) {
          const portBar = mountPortChargeStatus(rig);
          portBar.mat.uniforms.uTime.value = elapsedSec;
          portBar.mat.uniforms.uIntensity.value = 0.85;
        } else {
          releasePortChargeStatus(rig);
        }
      }

      // 6. 11kW 壁挂充电桩实体悬链线柔性充电缆 + 沿缆翡翠青→纯白能量脉冲光波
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
          const speedScale = Math.max(0.75, Math.min(1.65, chState.powerKw / 9.5));
          const breath = 0.78 + 0.22 * Math.sin(elapsedSec * 3.0);
          bundle.assembly.pulseMat.uniforms.uTime.value = elapsedSec;
          bundle.assembly.pulseMat.uniforms.uSpeed.value = 0.56 * speedScale;
          bundle.assembly.pulseMat.uniforms.uIntensity.value = 1.05;
          if (bundle.assembly.portRingMat) {
            bundle.assembly.portRingMat.uniforms.uTime.value = elapsedSec;
            bundle.assembly.portRingMat.uniforms.uOpacity.value = 0.78 * breath;
          }
          if (bundle.assembly.wallRingMat) {
            bundle.assembly.wallRingMat.uniforms.uTime.value = elapsedSec;
            bundle.assembly.wallRingMat.uniforms.uOpacity.value = 0.56 * breath;
          }
        } else {
          releaseChargerBundle(chRig);
        }
      }
    },
    getShaderMaterials() {
      const live: THREE.ShaderMaterial[] = [...ownedMats];
      for (const rig of vehicleRigs) if (rig.activeRoofCharge) live.push(rig.activeRoofCharge.mat);
      for (const chRig of chargerRigs) {
        if (chRig.activeBundle) live.push(...chRig.activeBundle.assembly.shaderMats);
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
          geometries += chRig.activeBundle.assembly.geos.length;
          materials += chRig.activeBundle.assembly.mats.length;
        }
      }
      return { geometries, materials };
    },
    dispose() {
      for (const chRig of chargerRigs) releaseChargerBundle(chRig);
      for (const rig of vehicleRigs) {
        const liveCarModel = rig.carHolder.children[0];
        applyCarCanopyPreconditionGlow(liveCarModel, 'off', 0, 0);
        releasePortChargeStatus(rig);
        rig.carHolder.remove(rig.headlightConesGroup);
        rig.carHolder.remove(rig.taillightGroup);
        rig.carHolder.remove(rig.thermalGroup);
        rig.carHolder.remove(rig.bayGuideGroup);
      }
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      ownedGeos.length = 0;
      ownedMats.length = 0;
      root.clear();
    },
  };
}

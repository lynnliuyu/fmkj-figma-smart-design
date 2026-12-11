import * as THREE from 'three';
import {
  buildCrossedRibbonGeometry,
  createHoloHudRingShaderMaterial,
  createMicroStardustShaderMaterial,
  OPTICAL_PALETTES,
} from '../assets/poweredFxShaders';
import { mm } from '../core/geometryUtils';
import { resolveVehicleInwardNormal2D, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan } from '../core/types';
import type { SmartHomeState } from './smartHomeTypes';

export type VehicleFxShaderKind =
  | 'ev_energy_flow'
  | 'headlamp_cone'
  | 'laser_guide_line'
  | 'cabin_thermal_filament';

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
  float halo = exp(-across * across * 9.2) * 0.56 * edgeMask;
  float endFade = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.91, vUv.x);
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
}`;

const HEADLAMP_CONE_FRAG = `varying vec2 vUv;
uniform float uTime, uIntensity;
uniform vec3 uColor;
void main() {
  float axial = smoothstep(0.0, 0.08, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.65);
  float lateral = abs(vUv.x * 2.0 - 1.0);
  float edge = pow(max(0.0, 1.0 - lateral), 2.3) * smoothstep(1.0, 0.72, lateral);
  float centerBeam = exp(-lateral * 4.5) * 0.45;
  float shimmer = 0.94 + 0.06 * sin(uTime * 3.0 + vUv.y * 6.0);
  float alpha = clamp((edge * 0.48 + centerBeam * 0.34) * axial * shimmer * uIntensity, 0.0, 0.75);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), centerBeam * 0.55), alpha);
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
    uCoreColor: { value: new THREE.Color(opts?.coreColor ?? OPTICAL_PALETTES.eco.core) },
    uHaloColor: { value: new THREE.Color(opts?.haloColor ?? OPTICAL_PALETTES.eco.halo) },
    uIntensity: { value: opts?.intensity ?? 1.0 },
    uSpeed: { value: opts?.speed ?? 1.4 },
    uPhase: { value: opts?.phase ?? 0 },
  });
}

export function createHeadlampConeShaderMaterial(opts?: {
  color?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return makeVehicleShaderMat('headlamp_cone', HEADLAMP_CONE_FRAG, {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(opts?.color ?? 0xdff5ff) },
    uIntensity: { value: opts?.intensity ?? 0 },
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

export interface CarHomeFxController {
  root: THREE.Group;
  update: (state: SmartHomeState, dtSec: number, elapsedSec: number) => void;
  getShaderMaterials: () => THREE.ShaderMaterial[];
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

function buildQuadGeo(pos: number[], uvs: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  geo.computeBoundingSphere();
  return geo;
}

const buildHeadlampConeGeometry = (lengthM: number, startW: number, endW: number) =>
  buildQuadGeo(
    [-startW * 0.5, 0, 0, startW * 0.5, 0, 0, -endW * 0.5, -0.36, lengthM, endW * 0.5, -0.36, lengthM],
    [0, 0, 1, 0, 0, 1, 1, 1]
  );

const buildFlatStripGeometry = (lengthM: number, widthM: number) => {
  const hw = widthM * 0.5;
  const hl = lengthM * 0.5;
  return buildQuadGeo([-hw, 0, -hl, hw, 0, -hl, -hw, 0, hl, hw, 0, hl], [0, 0, 0, 1, 1, 0, 1, 1]);
};

function buildStardustGeo(
  count: number,
  fill: (i: number, pos: Float32Array, seed: Float32Array, size: Float32Array) => void
): THREE.BufferGeometry {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const size = new Float32Array(count);
  for (let i = 0; i < count; i++) fill(i, pos, seed, size);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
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

    // A) 迎宾前照激光光锥
    const headlightConesGroup = new THREE.Group();
    headlightConesGroup.name = `car_headlight_cones_${carResolved.spec.id}`;
    const headlightConeMat = trackMat(createHeadlampConeShaderMaterial({ color: 0xe6f6ff, intensity: 0 }));
    const coneGeo = trackGeo(buildHeadlampConeGeometry(3.35, 0.34, 1.56));
    for (const sx of [-1, 1] as const) {
      const cone = new THREE.Mesh(coneGeo, headlightConeMat);
      cone.position.set(sx * (wM * 0.3), hM * 0.44, dM * 0.49);
      cone.renderOrder = 6;
      headlightConesGroup.add(cone);
    }
    headlightConesGroup.visible = false;
    carHolder.add(headlightConesGroup);

    // B) 车位地坪激光泊车导引线
    const bayGuideGroup = new THREE.Group();
    bayGuideGroup.name = `car_bay_guide_${carResolved.spec.id}`;
    bayGuideGroup.position.set(mm(carResolved.xMm), 0.009, mm(carResolved.yMm));
    bayGuideGroup.rotation.y = carResolved.rotationRad;
    const sideStripGeo = trackGeo(buildFlatStripGeometry(dM + 0.96, 0.052));
    const sideMat = trackMat(
      createLaserGuideLineShaderMaterial({
        coreColor: OPTICAL_PALETTES.eco.core,
        haloColor: OPTICAL_PALETTES.eco.halo,
        direction: 1.0,
        intensity: 0,
      })
    );
    for (const sx of [-1, 1] as const) {
      const strip = new THREE.Mesh(sideStripGeo, sideMat);
      strip.position.set(sx * (wM * 0.5 + 0.18), 0, -0.15);
      strip.renderOrder = 5;
      bayGuideGroup.add(strip);
    }
    const stopMat = trackMat(
      createLaserGuideLineShaderMaterial({
        coreColor: OPTICAL_PALETTES.cool.core,
        haloColor: OPTICAL_PALETTES.cool.halo,
        direction: 1.0,
        intensity: 0,
      })
    );
    const stopBar = new THREE.Mesh(trackGeo(buildFlatStripGeometry(wM + 0.44, 0.056)), stopMat);
    stopBar.rotation.y = Math.PI * 0.5;
    stopBar.position.set(0, 0, dM * 0.5 + 0.16);
    stopBar.renderOrder = 5;
    bayGuideGroup.add(stopBar);
    bayGuideGroup.visible = false;
    root.add(bayGuideGroup);

    // C) 远程备车座舱热能微流丝 + 星尘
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
    const rx = cabinSize.w * 0.62;
    const rz = cabinSize.d * 0.6;
    const y0 = cabinCenter.y - cabinSize.h * 0.14;
    const y1 = cabinCenter.y + cabinSize.h * 0.58 + 0.56;
    for (let i = 0; i < filamentCount; i++) {
      const ang = (i / filamentCount) * Math.PI * 2;
      const swirl = (i % 2 === 0 ? 1 : -1) * 0.32;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(ang) * rx, y0, cabinCenter.z + Math.sin(ang) * rz),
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
      const ribMat = trackMat(createCabinThermalFilamentShaderMaterial({ phase: i * 0.21, intensity: 0 }));
      thermalMats.push(ribMat);
      const ribMesh = new THREE.Mesh(trackGeo(buildCrossedRibbonGeometry(curve, 0.034, 30)), ribMat);
      ribMesh.renderOrder = 7;
      thermalGroup.add(ribMesh);
    }

    const dustGeo = trackGeo(
      buildStardustGeo(42, (i, pos, seed, size) => {
        const a = (i * 2.39996) % (Math.PI * 2);
        const rFactor = 0.55 + (i % 5) * 0.11;
        pos[i * 3] = Math.cos(a) * cabinSize.w * 0.54 * rFactor;
        pos[i * 3 + 1] = cabinCenter.y - cabinSize.h * 0.2 + ((i * 0.17) % 1) * 0.72;
        pos[i * 3 + 2] = cabinCenter.z + Math.sin(a) * cabinSize.d * 0.5 * rFactor;
        seed[i] = (i * 0.31) % 1;
        size[i] = 0.8 + (i % 3) * 0.35;
      })
    );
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
      bayGuideMats: [sideMat, stopMat],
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
    return (rig.activeRoofCharge = { mesh, geo, mat });
  };

  const releaseRoofCharge = (rig: VehicleFxRig): void => {
    const bundle = rig.activeRoofCharge;
    if (!bundle) return;
    rig.carHolder.remove(bundle.mesh);
    bundle.geo.dispose();
    bundle.mat.dispose();
    rig.activeRoofCharge = null;
  };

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

    const addFlowRibbon = (
      curve: THREE.CatmullRomCurve3,
      width: number,
      segs: number,
      matOpts: Parameters<typeof createEvEnergyFlowShaderMaterial>[0]
    ) => {
      const g = buildCrossedRibbonGeometry(curve, width, segs);
      const m = createEvEnergyFlowShaderMaterial(matOpts);
      geos.push(g);
      mats.push(m);
      flowMats.push(m);
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = 8;
      fxGroup.add(mesh);
    };

    addFlowRibbon(mainCurve, 0.052, 48, {
      coreColor: OPTICAL_PALETTES.eco.core,
      haloColor: OPTICAL_PALETTES.eco.halo,
      speed: 1.45,
      phase: 0,
      intensity: 0,
    });

    for (let strand = 0; strand < 2; strand++) {
      const strandPts: THREE.Vector3[] = [];
      for (let s = 0; s <= 20; s++) {
        const t = s / 20;
        const base = mainCurve.getPoint(t);
        const phaseAngle = t * Math.PI * 5 + strand * Math.PI;
        const rad = 0.028 * Math.sin(t * Math.PI);
        strandPts.push(
          new THREE.Vector3(
            base.x + Math.cos(phaseAngle) * rad,
            base.y + Math.sin(phaseAngle) * rad,
            base.z + Math.cos(phaseAngle + 0.8) * rad * 0.6
          )
        );
      }
      addFlowRibbon(new THREE.CatmullRomCurve3(strandPts), 0.028, 36, {
        coreColor: 0xe8fbff,
        haloColor: 0x38d9ff,
        speed: 1.85,
        phase: strand * 0.5 + 0.2,
        intensity: 0,
      });
    }

    const sparkGeo = buildStardustGeo(34, (i, pos, seed, size) => {
      const t = (i + 0.5) / 34;
      const pt = mainCurve.getPoint(t);
      pos[i * 3] = pt.x + Math.sin(i * 1.9) * 0.025;
      pos[i * 3 + 1] = pt.y + Math.cos(i * 2.3) * 0.025;
      pos[i * 3 + 2] = pt.z + Math.sin(i * 2.7) * 0.025;
      seed[i] = t;
      size[i] = 0.75 + (i % 3) * 0.35;
    });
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

    const addHudRing = (
      sizeM: number,
      radius1: number,
      pos: THREE.Vector3,
      lookTarget: THREE.Vector3
    ) => {
      const g = new THREE.PlaneGeometry(sizeM, sizeM);
      const m = createHoloHudRingShaderMaterial({
        coreColor: OPTICAL_PALETTES.eco.core,
        haloColor: OPTICAL_PALETTES.eco.halo,
        opacity: 0,
        radius1,
        thickness1: 0.018,
      });
      geos.push(g);
      mats.push(m);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.copy(pos);
      mesh.lookAt(lookTarget.x, pos.y, lookTarget.z);
      mesh.renderOrder = 8;
      fxGroup.add(mesh);
      return m;
    };

    const portRingMat = addHudRing(0.3, 0.68, endWorld, startWorld);
    const wallRingMat = addHudRing(0.24, 0.72, startWorld, endWorld);

    return (chRig.activeBundle = { geos, mats, flowMats, dustMat, portRingMat, wallRingMat });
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
    const targetCarRig = vehicleRigs.find((v) => v.bayIndex === bayIndex) ?? vehicleRigs[0];
    if (!targetCarRig) return;

    const chModel = chEntry.group.children[0];
    const carModel = targetCarRig.carHolder.children[0];
    const startLocal =
      (chModel?.userData?.cableAnchorLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0.15, -0.1, 0.09);
    const endLocal =
      (carModel?.userData?.chargePortLocal as THREE.Vector3 | undefined)?.clone() ??
      new THREE.Vector3(0.92, 0.72, -1.25);

    const fxGroup = new THREE.Group();
    fxGroup.name = `ev_charging_fx_${chargerResolved.spec.id}`;
    fxGroup.visible = false;
    root.add(fxGroup);

    chargerRigs.push({
      chargerItemId: chargerResolved.spec.id,
      bayIndex,
      roomId: chargerResolved.spec.roomId ?? 'garage',
      group: fxGroup,
      startWorld: chEntry.group.localToWorld(startLocal.clone()),
      endWorld: targetCarRig.carHolder.localToWorld(endLocal.clone()),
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
        const motionDir = (vState.presence === 'departing' ? -1.0 : 1.0) * rig.inwardDotForwardSign;
        for (const gm of rig.bayGuideMats) {
          gm.uniforms.uTime.value = elapsedSec;
          gm.uniforms.uDirection.value = motionDir;
          gm.uniforms.uIntensity.value = showGuide ? 1.25 : 0;
        }

        // 无分配二次安全门禁：逻辑与 3D 物理门板均必须完全闭合（<= 0.5%）才允许呈现座舱预温热流丝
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

        const bayCharger = state.evChargers.find(
          (ch) => ch.bayIndex === rig.bayIndex && ch.charging && ch.powerKw > 0
        );
        if (bayCharger && vState.presence === 'parked_home') {
          const roof = mountRoofCharge(rig);
          roof.mat.uniforms.uTime.value = elapsedSec;
          roof.mat.uniforms.uIntensity.value = 1.18;
        } else {
          releaseRoofCharge(rig);
        }
      }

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
      for (const rig of vehicleRigs) if (rig.activeRoofCharge) live.push(rig.activeRoofCharge.mat);
      for (const chRig of chargerRigs) if (chRig.activeBundle) live.push(...chRig.activeBundle.mats);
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
      for (const chRig of chargerRigs) releaseChargerBundle(chRig);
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

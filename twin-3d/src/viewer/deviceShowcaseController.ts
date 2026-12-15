import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createPoweredAssetFxRig, type PoweredAssetFxRig } from '../assets/poweredEffects';
import { buildCrossedRibbonGeometry, createLaserStreamShaderMaterial, OPTICAL_PALETTES } from '../assets/poweredFxShaders';
import { getAssetDefinition } from '../assets/registry';
import { GLB_ASSET_OVERRIDES, loadNormalizedGlbAsset } from '../core/glbAdapter';
import { createWhiteModelMaterials } from '../core/materials';
import { createArchitecturalStudioEnvironment, type ArchitecturalStudioEnvHandle } from '../core/studioSoftboxEnv';
import type { WhiteMaterialRole, WhiteModelMaterials } from '../core/types';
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
import { createCabinThermalFilamentShaderMaterial, createLaserGuideLineShaderMaterial } from '../smart/vehicleFxShaders';
import type { DeviceShowcaseSnapshot } from './deviceShowcaseState';
import { createShowcaseHoloPedestal, HOLO_BASE_RADIUS, type HoloPalette, type ShowcaseHoloPedestal } from './showcaseHoloPedestal';

interface CustomShowcaseFx {
  root: THREE.Group;
  setActive: (active: boolean, snapshot: DeviceShowcaseSnapshot) => void;
  replay: () => void;
  update: (dtSec: number, elapsedSec: number) => void;
  dispose: () => void;
}

export interface DeviceShowcaseControllerOptions {
  createRenderer?: (canvasHost: HTMLElement) => THREE.WebGLRenderer;
  disableRaf?: boolean;
  holoPalette?: HoloPalette;
}

export interface DeviceShowcaseStageStats {
  rendererCount: number;
  switchCount: number;
  disposed: boolean;
  currentKey: string | null;
  autoRotate: boolean;
  disposedModelGeometries: number;
  disposedModelMaterials: number;
  holoPalette: HoloPalette;
}

const TEX_PROPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap'] as const;
const SHARED_MATERIAL_ROLES: readonly WhiteMaterialRole[] = [
  'wall', 'wallCutCap', 'floor', 'floorWood', 'floorWet', 'floorGarage', 'floorDeck', 'floorPorch',
  'plinth', 'baseboard', 'windowFrame', 'windowFrameUtility', 'doorEntry', 'doorInterior',
  'lightingMetal', 'lightingDiffuser', 'sanitaryCeramic', 'sanitaryMetal',
  'furniture', 'furnitureSoft', 'furnitureAccent', 'woodLight', 'woodWalnut', 'stoneCounter',
  'cabinet', 'cabinetKitchen', 'cabinetWardrobe', 'cabinetWood', 'cabinetAccent', 'glass',
  'device', 'deviceAccent', 'metal', 'fridgeBody', 'fridgeTrim', 'applianceMist',
  'applianceGunmetal', 'mep', 'mepHighlight', 'plant',
];

function disposeObjectTree(root: THREE.Object3D, sharedMaterials: Set<THREE.Material>): { geometries: number; materials: number } {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();
  const visit = (obj: THREE.Object3D): void => {
    if (obj.userData?.isGlbAsset === true) {
      for (const m of (obj.userData.ownedMaterials as THREE.Material[] | undefined) ?? []) {
        if (m && !sharedMaterials.has(m) && !m.userData?.sharedCachedMaterial) seenMat.add(m);
      }
      for (const t of (obj.userData.ownedTextures as THREE.Texture[] | undefined) ?? []) if (t) seenTex.add(t);
      for (const g of (obj.userData.ownedGeometries as THREE.BufferGeometry[] | undefined) ?? []) if (g) seenGeo.add(g);
      const sp = obj.userData.shadowProxyMesh as THREE.Mesh | undefined;
      if (sp?.geometry) seenGeo.add(sp.geometry);
      const sr = obj.userData.statusRingMesh as THREE.Mesh | undefined;
      if (sr?.geometry) seenGeo.add(sr.geometry);
      return;
    }
    const anyObj = obj as THREE.Mesh | THREE.Line | THREE.Points;
    if (anyObj.geometry) seenGeo.add(anyObj.geometry);
    if (anyObj.material) {
      const list = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
      for (const mat of list) {
        if (!mat || sharedMaterials.has(mat) || mat.userData?.sharedCachedMaterial || seenMat.has(mat)) continue;
        seenMat.add(mat);
        const rec = mat as unknown as Record<string, unknown>;
        for (const p of TEX_PROPS) if (rec[p] instanceof THREE.Texture) seenTex.add(rec[p] as THREE.Texture);
      }
    }
    for (const t of (obj.userData?.ownedTextures as THREE.Texture[] | undefined) ?? []) if (t) seenTex.add(t);
    for (let i = 0; i < obj.children.length; i++) visit(obj.children[i]);
  };
  visit(root);
  seenGeo.forEach((g) => g.dispose());
  seenTex.forEach((t) => t.dispose());
  seenMat.forEach((m) => m.dispose());
  return { geometries: seenGeo.size, materials: seenMat.size };
}
export { disposeObjectTree as disposeShowcaseObjectTree };

function addBoxMesh(parent: THREE.Group, dims: [number, number, number], mat: THREE.Material, pos: [number, number, number]): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(dims[0], dims[1], dims[2]), mat);
  m.position.set(pos[0], pos[1], pos[2]);
  parent.add(m);
  return m;
}

function buildGarageDoorShowcaseModel(materials: WhiteModelMaterials) {
  const group = new THREE.Group();
  group.name = 'showcase_garage_door';
  const [frameMat, doorMat, accentMat] = [materials.get('windowFrame'), materials.get('doorEntry'), materials.get('metal')];
  const [w, h, jambW, depth] = [1.68, 1.18, 0.08, 0.14];
  const jambGeo = new THREE.BoxGeometry(jambW, h, depth);
  const railGeo = new THREE.BoxGeometry(0.03, 0.03, 0.85);
  for (const s of [-1, 1] as const) {
    const j = new THREE.Mesh(jambGeo, frameMat);
    j.position.set(s * (w * 0.5 - jambW * 0.5), h * 0.5, 0);
    const r = new THREE.Mesh(railGeo, accentMat);
    r.position.set(s * (w * 0.5 - jambW - 0.02), h - 0.04, -0.44);
    group.add(j, r);
  }
  addBoxMesh(group, [w, 0.09, depth + 0.02], frameMat, [0, h + 0.045, 0]);
  const slatCount = 5;
  const slatH = (h - 0.04) / slatCount;
  const slatGeo = new THREE.BoxGeometry(w - jambW * 2 - 0.02, slatH - 0.012, 0.045);
  const slats: THREE.Mesh[] = [];
  for (let i = 0; i < slatCount; i++) {
    const slat = new THREE.Mesh(slatGeo, doorMat);
    slat.position.set(0, slatH * (i + 0.5) + 0.01, 0);
    slat.castShadow = slat.receiveShadow = true;
    slat.userData.baseIndex = i;
    group.add(slat);
    slats.push(slat);
  }
  return { group, slats, frameHeight: h };
}

function buildFloorHeatingShowcaseModel(materials: WhiteModelMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'showcase_floor_heating';
  addBoxMesh(group, [1.45, 0.08, 1.45], materials.get('floor'), [0, 0.04, 0]).receiveShadow = true;
  addBoxMesh(
    group,
    [1.38, 0.035, 1.38],
    new THREE.MeshStandardMaterial({ color: 0xd9d2c7, roughness: 0.45, metalness: 0.05, transparent: true, opacity: 0.36 }),
    [0, 0.14, 0],
  );
  const pipePts: THREE.Vector3[] = [];
  const [rows, span] = [5, 1.04];
  for (let r = 0; r < rows; r++) {
    const z = -span * 0.5 + (r / (rows - 1)) * span;
    const x0 = r % 2 === 0 ? -span * 0.5 : span * 0.5;
    pipePts.push(new THREE.Vector3(x0, 0.098, z), new THREE.Vector3(-x0, 0.098, z));
  }
  const pipeMesh = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pipePts, false, 'catmullrom', 0.18), 96, 0.017, 10, false),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: new THREE.Color(0xf97316), emissiveIntensity: 0.85, roughness: 0.32, metalness: 0.15 }),
  );
  pipeMesh.name = 'showcase_floor_heating_pipe';
  group.add(pipeMesh);
  return group;
}

function buildLightStripShowcaseModel(materials: WhiteModelMaterials) {
  const group = new THREE.Group();
  group.name = 'showcase_light_strip';
  addBoxMesh(group, [1.55, 0.46, 0.09], materials.get('wall'), [0, 0.35, -0.08]);
  addBoxMesh(group, [1.36, 0.046, 0.06], materials.get('windowFrame'), [0, 0.35, 0]);
  const diffuserMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, emissive: new THREE.Color(0xffd79e), emissiveIntensity: 2.1, roughness: 0.25, metalness: 0.05 });
  addBoxMesh(group, [1.32, 0.022, 0.032], diffuserMat, [0, 0.35, 0.024]);
  return { group, diffuserMat };
}

function createFxBag(name: string) {
  const root = new THREE.Group();
  root.name = name;
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  return {
    root,
    trackGeo<T extends THREE.BufferGeometry>(g: T): T { geos.push(g); return g; },
    trackMat<T extends THREE.Material>(m: T): T { mats.push(m); return m; },
    addMesh(geo: THREE.BufferGeometry, mat: THREE.Material, renderOrder: number, pos?: [number, number, number]): THREE.Mesh {
      const m = new THREE.Mesh(geo, mat);
      if (pos) m.position.set(pos[0], pos[1], pos[2]);
      m.renderOrder = renderOrder;
      root.add(m);
      return m;
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      root.clear();
    },
  };
}

function createEvVehicleShowcaseFx(modelBox: THREE.Box3, initialSnapshot: DeviceShowcaseSnapshot, modelHost: THREE.Group): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_ev_vehicle');
  const size = modelBox.getSize(new THREE.Vector3());
  const center = modelBox.getCenter(new THREE.Vector3());

  const beamLen = Math.max(0.95, size.z * 0.46);
  const carpetGeo = bag.trackGeo(buildGroundLightCarpetGeometry(size.x * 0.72, beamLen));
  const archGeo = bag.trackGeo(buildFeatheredBeamArchGeometry(beamLen * 0.85, size.x * 0.14, size.x * 0.56, size.y * 0.3, 0.045));
  const apertureGeo = bag.trackGeo(new THREE.PlaneGeometry(size.x * 0.2, size.y * 0.14));
  const headlampMats = [
    bag.trackMat(createLuxuryHeadlampGroundShaderMaterial({ color: 0xe8f6ff, intensity: 0.78 })),
    bag.trackMat(createLuxuryHeadlampVolumetricShaderMaterial({ color: 0xe2f3ff, intensity: 0.72 })),
    bag.trackMat(createLampApertureBloomShaderMaterial({ color: 0xf4fbff, intensity: 0.75 })),
  ];
  for (const side of [-1, 1] as const) {
    bag.addMesh(carpetGeo, headlampMats[0], 16, [side * size.x * 0.27, modelBox.min.y + 0.012, modelBox.max.z - 0.06]);
    bag.addMesh(archGeo, headlampMats[1], 17, [side * size.x * 0.3, modelBox.min.y + size.y * 0.41, modelBox.max.z - 0.03]);
    bag.addMesh(apertureGeo, headlampMats[2], 18, [side * size.x * 0.31, modelBox.min.y + size.y * 0.42, modelBox.max.z + 0.008]);
  }

  const tailSweepMat = bag.trackMat(createRubyTaillightSweepShaderMaterial({ coreColor: 0xffdfe5, rubyColor: 0xdc143c, intensity: 0.86 }));
  bag.addMesh(bag.trackGeo(buildCurvedTaillightBarGeometry(size.x * 0.84, 0.038, 0.042, 26)), tailSweepMat, 18, [center.x, modelBox.min.y + size.y * 0.51, modelBox.min.z - 0.014]);
  const tailFloorMat = bag.trackMat(createRubyFloorWashShaderMaterial({ rubyColor: 0xc81538, intensity: 0.72 }));
  const tailFloorGeo = bag.trackGeo(new THREE.PlaneGeometry(size.x * 1.12, size.x * 0.52).rotateX(-Math.PI * 0.5));
  bag.addMesh(tailFloorGeo, tailFloorMat, 15, [center.x, modelBox.min.y + 0.011, modelBox.min.z - 0.24]);

  const puddleMat = bag.trackMat(createWelcomePuddleShaderMaterial({ coreColor: 0xf4f8fc, edgeColor: 0xb0c8de, intensity: 0.75 }));
  const puddleGeo = bag.trackGeo(new THREE.PlaneGeometry(size.x * 0.42, size.z * 0.38).rotateX(-Math.PI * 0.5));
  for (const side of [-1, 1] as const) {
    bag.addMesh(puddleGeo, puddleMat, 15, [center.x + side * (size.x * 0.64), modelBox.min.y + 0.01, center.z - size.z * 0.04]);
  }

  const portSide = initialSnapshot.itemParams?.chargePortSide === 'right' ? -1 : 1;
  const chargeCurve = buildCatenaryCableCurve(
    new THREE.Vector3(center.x + portSide * (size.x * 0.5 + 0.46), modelBox.min.y + 0.07, center.z - size.z * 0.22),
    new THREE.Vector3(center.x + portSide * (size.x * 0.45), modelBox.min.y + size.y * 0.52, center.z - size.z * 0.26),
    { minFloorY: modelBox.min.y + 0.036, sagFactor: 0.22, segments: 10 },
  );
  const chargeGroup = new THREE.Group();
  chargeGroup.name = 'showcase_tesla_charge_cable';
  bag.root.add(chargeGroup);
  const cable = buildPhysicalEvCableAssembly({
    parent: chargeGroup, curve: chargeCurve, cableRadiusM: 0.011, tubularSegments: 42, pulseSpeed: 0.58,
    initialPulseIntensity: 1.0, plugScale: 0.88, includePortRing: true, includeWallRing: false, ringSizeM: 0.15, renderOrderBase: 17,
  });
  cable.geos.forEach((g) => bag.trackGeo(g));
  cable.mats.forEach((m) => bag.trackMat(m));

  const cabinH = size.y * 0.36;
  const cabinMat = bag.trackMat(createCabinInteriorGlowShaderMaterial({ coreColor: 0xffe2b0, haloColor: 0xd97d26, intensity: 0.72 }));
  const cabinShell = bag.addMesh(
    bag.trackGeo(buildCabinInnerShellGeometry(size.x * 0.72, cabinH, size.z * 0.48)),
    cabinMat,
    17,
    [center.x, Math.min(modelBox.min.y + size.y * 0.72, modelBox.max.y - cabinH * 0.52), center.z - size.z * 0.05],
  );

  let active = initialSnapshot.active;
  let charging = Boolean(initialSnapshot.fxMeta?.charging ?? initialSnapshot.active);
  let precond: 'off' | 'cooling' | 'heating' = initialSnapshot.fxMeta?.cabinPrecondition ?? 'off';
  let replayBoost = 0;

  const syncVisuals = () => {
    chargeGroup.visible = charging || active;
    const showThermal = precond !== 'off' || active;
    const isCool = precond === 'cooling';
    cabinShell.visible = showThermal;
    cabinMat.uniforms.uCoreColor.value.setHex(isCool ? 0xdcf3ff : 0xffe2b0);
    cabinMat.uniforms.uHaloColor.value.setHex(isCool ? 0x2d9be2 : 0xd97d26);
    cabinMat.uniforms.uIntensity.value = showThermal ? (precond !== 'off' ? 0.92 : 0.48) : 0;
  };
  syncVisuals();

  return {
    root: bag.root,
    setActive(nextActive, snap) {
      active = nextActive;
      charging = Boolean(snap.fxMeta?.charging ?? nextActive);
      precond = snap.fxMeta?.cabinPrecondition ?? 'off';
      syncVisuals();
    },
    replay() { replayBoost = 1.0; },
    update(dtSec, elapsedSec) {
      replayBoost = Math.max(0, replayBoost - dtSec * 1.15);
      const boostMult = 1 + replayBoost * 0.65;
      const lit = active || replayBoost > 0.02;
      const hlVal = lit ? 0.88 * boostMult : 0.16;
      for (const m of headlampMats) {
        m.uniforms.uTime.value = elapsedSec;
        m.uniforms.uIntensity.value = hlVal;
      }
      tailSweepMat.uniforms.uTime.value = elapsedSec;
      tailSweepMat.uniforms.uIntensity.value = lit ? 0.96 * boostMult : 0.22;
      tailFloorMat.uniforms.uTime.value = elapsedSec;
      tailFloorMat.uniforms.uIntensity.value = lit ? 0.85 * boostMult : 0.14;
      puddleMat.uniforms.uTime.value = elapsedSec;
      puddleMat.uniforms.uIntensity.value = lit ? 0.82 * boostMult : 0.12;
      cabinMat.uniforms.uTime.value = elapsedSec;
      cable.pulseMat.uniforms.uTime.value = elapsedSec;
      cable.pulseMat.uniforms.uIntensity.value = (charging || lit ? 1.04 : 0) * boostMult;
      if (cable.portRingMat) {
        cable.portRingMat.uniforms.uTime.value = elapsedSec;
        cable.portRingMat.uniforms.uOpacity.value = charging || lit ? 0.75 : 0;
      }
      const carModel = modelHost.children[0];
      if (carModel) {
        const hlMat = carModel.userData.headlightMaterial as THREE.MeshStandardMaterial | undefined;
        const tlMat = carModel.userData.taillightMaterial as THREE.MeshStandardMaterial | undefined;
        if (hlMat) hlMat.emissiveIntensity = lit ? 2.2 * boostMult : 0.28;
        if (tlMat) tlMat.emissiveIntensity = lit ? 1.65 * boostMult : 0.24;
        applyCarCanopyPreconditionGlow(carModel, precond !== 'off' ? precond : lit ? 'heating' : 'off', precond !== 'off' ? 1.0 : lit ? 0.55 : 0, elapsedSec);
        const wheels = carModel.userData.wheelMeshes as THREE.Object3D[] | undefined;
        if (wheels && replayBoost > 0.02) for (const w of wheels) w.rotation.x += dtSec * 3.6 * replayBoost;
      }
    },
    dispose() {
      applyCarCanopyPreconditionGlow(modelHost.children[0], 'off', 0, 0);
      bag.dispose();
    },
  };
}

function createEvChargerShowcaseFx(modelBox: THREE.Box3, initialSnapshot: DeviceShowcaseSnapshot): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_ev_charger');
  const size = modelBox.getSize(new THREE.Vector3());
  const center = modelBox.getCenter(new THREE.Vector3());
  const ledHalfH = Math.max(0.06, size.y * 0.22);
  const ledCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(center.x, center.y + size.y * 0.06 + ledHalfH, modelBox.max.z + 0.014),
    new THREE.Vector3(center.x, center.y + size.y * 0.06, modelBox.max.z + 0.016),
    new THREE.Vector3(center.x, center.y + size.y * 0.06 - ledHalfH, modelBox.max.z + 0.014),
  ]);
  const ledMat = bag.trackMat(
    createLaserStreamShaderMaterial({
      coreColor: 0xf4fffc, haloColor: 0x18d69c, opacity: 0.9, speed: 0.48, pulseFreq: 1.2,
      corePower: 7.2, haloFalloff: 5.4, baseVisibility: 0.62, intensity: 1.45,
    }),
  );
  bag.addMesh(bag.trackGeo(buildCrossedRibbonGeometry(ledCurve, 0.011, 20)), ledMat, 19);

  const { curve } = buildShowcaseHangingCableCurve({ w: size.x, h: size.y, d: size.z, minY: modelBox.min.y, centerY: center.y, maxZ: modelBox.max.z });
  const cable = buildPhysicalEvCableAssembly({
    parent: bag.root, curve, cableRadiusM: 0.0085, tubularSegments: 48, pulseSpeed: 0.62,
    initialPulseIntensity: 1.0, plugScale: 0.72, includePortRing: true, includeWallRing: false, ringSizeM: 0.13, renderOrderBase: 17,
  });
  cable.geos.forEach((g) => bag.trackGeo(g));
  cable.mats.forEach((m) => bag.trackMat(m));

  let active = initialSnapshot.active;
  let replayBoost = 0;
  return {
    root: bag.root,
    setActive(nextActive) { active = nextActive; },
    replay() { replayBoost = 1.0; },
    update(dtSec, elapsedSec) {
      replayBoost = Math.max(0, replayBoost - dtSec * 1.2);
      const show = active || replayBoost > 0.02;
      const breath = 0.82 + 0.18 * Math.sin(elapsedSec * 2.6);
      cable.pulseMesh.visible = show;
      cable.pulseMat.uniforms.uTime.value = elapsedSec;
      cable.pulseMat.uniforms.uIntensity.value = show ? (active ? 1.08 : 0.88) * (1 + replayBoost * 0.5) : 0;
      ledMat.uniforms.uTime.value = elapsedSec;
      ledMat.uniforms.uOpacity.value = active ? 0.9 * breath : 0.24;
      if (cable.portRingMat) {
        cable.portRingMat.uniforms.uTime.value = elapsedSec;
        cable.portRingMat.uniforms.uOpacity.value = show ? 0.76 * breath : 0.12;
      }
    },
    dispose: bag.dispose,
  };
}

function createGarageDoorShowcaseFx(slats: THREE.Mesh[], frameHeight: number, initialSnapshot: DeviceShowcaseSnapshot): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_garage_door');
  const guideGeo = bag.trackGeo(new THREE.PlaneGeometry(1.25, 0.08).rotateX(-Math.PI * 0.5).rotateY(Math.PI * 0.5));
  const guideMat = bag.trackMat(createLaserGuideLineShaderMaterial({ intensity: 0.95, direction: 1.0 }));
  for (const x of [-0.42, 0.42]) bag.addMesh(guideGeo, guideMat, 16, [x, 0.012, 0.36]);

  let targetOpen = (initialSnapshot.fxMeta?.openPercent ?? (initialSnapshot.active ? 100 : 0)) / 100;
  let currentOpen = targetOpen;
  let replayPhase = 0;
  return {
    root: bag.root,
    setActive(nextActive, snap) { targetOpen = (snap.fxMeta?.openPercent ?? (nextActive ? 100 : 0)) / 100; },
    replay() { replayPhase = 1.0; },
    update(dtSec, elapsedSec) {
      if (replayPhase > 0) replayPhase = Math.max(0, replayPhase - dtSec * 0.75);
      const effectiveTarget = replayPhase > 0.5 ? 1 - targetOpen : targetOpen;
      currentOpen += (effectiveTarget - currentOpen) * Math.min(1, dtSec * 5.2);
      const slatCount = Math.max(1, slats.length);
      const slatH = (frameHeight - 0.04) / slatCount;
      for (let i = 0; i < slatCount; i++) {
        const curY = slatH * (i + 0.5) + 0.01 + currentOpen * (frameHeight - 0.06);
        if (curY <= frameHeight - 0.04) {
          slats[i].position.set(0, curY, 0);
          slats[i].rotation.x = 0;
        } else {
          slats[i].position.set(0, frameHeight - 0.04, -(curY - (frameHeight - 0.04)));
          slats[i].rotation.x = -Math.PI * 0.5;
        }
      }
      guideMat.uniforms.uTime.value = elapsedSec;
      guideMat.uniforms.uIntensity.value = 0.25 + currentOpen * 0.85;
    },
    dispose: bag.dispose,
  };
}

function createFloorHeatingShowcaseFx(modelGroup: THREE.Group, initialSnapshot: DeviceShowcaseSnapshot): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_floor_heating');
  const thermalMats: THREE.ShaderMaterial[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const r = 0.22 + (i % 2) * 0.24;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 0.14, z), new THREE.Vector3(x + 0.04, 0.42, z - 0.03), new THREE.Vector3(x - 0.03, 0.74, z + 0.04)]);
    const mat = bag.trackMat(createCabinThermalFilamentShaderMaterial({ coreColor: OPTICAL_PALETTES.warm.core, haloColor: 0xf97316, direction: 1.0, phase: i * 0.19, intensity: 0.92 }));
    thermalMats.push(mat);
    bag.addMesh(bag.trackGeo(buildCrossedRibbonGeometry(curve, 0.024, 24)), mat, 18);
  }
  const pipeObj = modelGroup.getObjectByName('showcase_floor_heating_pipe') as THREE.Mesh | undefined;
  const pipeMat = pipeObj?.material instanceof THREE.MeshStandardMaterial ? pipeObj.material : null;
  let active = initialSnapshot.active;
  let replayBoost = 0;
  return {
    root: bag.root,
    setActive(nextActive) { active = nextActive; },
    replay() { replayBoost = 1.0; },
    update(dtSec, elapsedSec) {
      replayBoost = Math.max(0, replayBoost - dtSec * 1.1);
      const show = active || replayBoost > 0.02;
      const intensity = show ? 0.85 + replayBoost * 0.65 : 0;
      for (const m of thermalMats) {
        m.uniforms.uTime.value = elapsedSec;
        m.uniforms.uIntensity.value = intensity;
      }
      if (pipeMat) pipeMat.emissiveIntensity = show ? 0.95 + 0.25 * Math.sin(elapsedSec * 2.2) + replayBoost * 0.7 : 0.12;
    },
    dispose: bag.dispose,
  };
}

function createLightStripShowcaseFx(diffuserMat: THREE.MeshStandardMaterial, initialSnapshot: DeviceShowcaseSnapshot): CustomShowcaseFx {
  const root = new THREE.Group();
  root.name = 'showcase_fx_light_strip';
  let active = initialSnapshot.active;
  let kelvin = initialSnapshot.fxMeta?.kelvin ?? 3000;
  let replayBoost = 0;
  const syncColor = () => diffuserMat.emissive.setHex(kelvin >= 4600 ? 0xe6f4ff : kelvin >= 3600 ? 0xfff0d4 : 0xffd194);
  syncColor();
  return {
    root,
    setActive(nextActive, snap) { active = nextActive; kelvin = snap.fxMeta?.kelvin ?? kelvin; syncColor(); },
    replay() { replayBoost = 1.0; },
    update(dtSec, elapsedSec) {
      replayBoost = Math.max(0, replayBoost - dtSec * 1.3);
      const target = active ? 2.15 + 0.15 * Math.sin(elapsedSec * 2.0) + replayBoost * 1.1 : 0.08 + replayBoost * 1.6;
      diffuserMat.emissiveIntensity += (target - diffuserMat.emissiveIntensity) * Math.min(1, dtSec * 8);
    },
    dispose() { root.clear(); },
  };
}

/** 单实例「设备 3D 特写棚拍舞台」控制器：全程复用单一 WebGLRenderer / Studio Softbox / OrbitControls */
export class DeviceShowcaseStageController {
  private readonly host: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls | null;
  private readonly studioEnv: ArchitecturalStudioEnvHandle | null;
  private readonly materials: WhiteModelMaterials;
  private readonly sharedMaterialSet: Set<THREE.Material>;
  private readonly stageRoot = new THREE.Group();
  private readonly modelHost = new THREE.Group();
  private readonly fxHost = new THREE.Group();
  private readonly holo: ShowcaseHoloPedestal;
  private readonly resizeObserver: ResizeObserver | null;
  private readonly keyLight: THREE.DirectionalLight;

  private activeRig: PoweredAssetFxRig | null = null;
  private activeCustomFx: CustomShowcaseFx | null = null;
  private currentKey: string | null = null;
  private loadToken = 0;
  private switchCount = 0;
  private disposedModelGeometries = 0;
  private disposedModelMaterials = 0;
  private disposed = false;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private entranceProgress = 1;
  private readonly disableRaf: boolean;

  constructor(host: HTMLElement, options: DeviceShowcaseControllerOptions = {}) {
    this.host = host;
    this.disableRaf = Boolean(options.disableRaf);
    const width = Math.max(host.clientWidth || 380, 120);
    const height = Math.max(host.clientHeight || 280, 120);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 60);
    this.camera.position.set(1.85, 1.32, 2.35);

    this.renderer = options.createRenderer
      ? options.createRenderer(host)
      : new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1);
    this.renderer.setSize(width, height, false);
    this.renderer.setClearColor(0x000000, 0);
    this.scene.background = null;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    Object.assign(this.renderer.domElement.style, { width: '100%', height: '100%', display: 'block' });
    host.appendChild(this.renderer.domElement);

    this.studioEnv = options.createRenderer ? null : createArchitecturalStudioEnvironment(this.renderer);
    if (this.studioEnv) {
      this.scene.environment = this.studioEnv.texture;
      this.scene.environmentIntensity = 0.68;
    }

    const hemi = new THREE.HemisphereLight(0xf6efe4, 0x16181f, 0.72);
    const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.55);
    this.keyLight = keyLight;
    keyLight.position.set(3.8, 5.6, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    Object.assign(keyLight.shadow.camera, { near: 0.5, far: 16, left: -2.2, right: 2.2, top: 2.2, bottom: -2.2 });
    keyLight.shadow.bias = -0.0005;
    const rimLight = new THREE.DirectionalLight(0xf6d39c, 0.92);
    rimLight.position.set(-3.6, 2.8, -3.2);
    const coolFill = new THREE.DirectionalLight(0xcbdaf0, 0.52);
    coolFill.position.set(-2.8, 2.0, 3.2);
    this.scene.add(hemi, keyLight, rimLight, coolFill);

    this.holo = createShowcaseHoloPedestal(options.holoPalette ?? 'night');
    this.scene.add(this.holo.root);

    this.stageRoot.name = 'showcase_stage_root';
    this.modelHost.name = 'showcase_model_host';
    this.fxHost.name = 'showcase_fx_host';
    this.stageRoot.add(this.modelHost, this.fxHost);
    this.scene.add(this.stageRoot);

    this.materials = createWhiteModelMaterials('night');
    this.sharedMaterialSet = new Set<THREE.Material>([...SHARED_MATERIAL_ROLES.map((r) => this.materials.get(r)), this.materials.edgeLine]);

    if (!options.createRenderer && typeof window !== 'undefined') {
      const controls = new OrbitControls(this.camera, this.renderer.domElement);
      Object.assign(controls, {
        enableDamping: true, dampingFactor: 0.075, enablePan: false, enableZoom: true, autoRotate: true, autoRotateSpeed: 1.35,
        minDistance: 1.15, maxDistance: 5.4, minPolarAngle: Math.PI * 0.12, maxPolarAngle: Math.PI * 0.485,
      });
      controls.target.set(0, 0.52, 0);
      controls.addEventListener('start', () => { controls.autoRotate = false; });
      controls.update();
      this.controls = controls;
    } else {
      this.controls = null;
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.disposed) return;
        const [w, h] = [this.host.clientWidth, this.host.clientHeight];
        if (w <= 0 || h <= 0) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h, false);
      });
      this.resizeObserver.observe(host);
    } else {
      this.resizeObserver = null;
    }

    if (!this.disableRaf && typeof requestAnimationFrame !== 'undefined') {
      this.lastFrameMs = performance.now();
      const tick = (nowMs: number) => {
        if (this.disposed) return;
        if (typeof document !== 'undefined' && document.hidden) {
          this.lastFrameMs = nowMs;
          this.rafId = requestAnimationFrame(tick);
          return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
        this.lastFrameMs = nowMs;
        this.step(dt);
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }
  }

  private clearActiveDevice(): void {
    if (this.activeRig) {
      this.fxHost.remove(this.activeRig.root);
      this.activeRig.dispose();
      this.activeRig = null;
    }
    if (this.activeCustomFx) {
      this.fxHost.remove(this.activeCustomFx.root);
      this.activeCustomFx.dispose();
      this.activeCustomFx = null;
    }
    if (this.modelHost.children.length > 0) {
      const counts = disposeObjectTree(this.modelHost, this.sharedMaterialSet);
      this.disposedModelGeometries += counts.geometries;
      this.disposedModelMaterials += counts.materials;
      this.modelHost.clear();
    }
    this.fxHost.clear();
  }

  private normalizeAndFrame(snapshot: DeviceShowcaseSnapshot): THREE.Box3 {
    this.stageRoot.scale.setScalar(1);
    this.stageRoot.position.set(0, 0, 0);
    this.modelHost.updateMatrixWorld(true);

    const rawBox = new THREE.Box3().setFromObject(this.modelHost);
    const rawSize = rawBox.isEmpty() ? new THREE.Vector3(0.6, 0.6, 0.6) : rawBox.getSize(new THREE.Vector3());
    const rawCenter = rawBox.isEmpty() ? new THREE.Vector3(0, 0.3, 0) : rawBox.getCenter(new THREE.Vector3());
    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.08);
    const hasTallTopFx = ['air_purifier', 'smart_lock_hardware', 'fridge_double', 'shower_set'].includes(snapshot.assetId);
    const targetSpan = snapshot.fxKind === 'ev_vehicle' ? 1.62 : hasTallTopFx ? 0.92 : 1.12;
    const scaleFactor = Math.min(4.8, Math.max(0.24, targetSpan / maxDim));

    this.stageRoot.scale.setScalar(scaleFactor);
    const centerY = (rawCenter.y - rawBox.min.y) * scaleFactor + 0.03;
    this.stageRoot.position.set(-rawCenter.x * scaleFactor, -rawBox.min.y * scaleFactor + 0.02, -rawCenter.z * scaleFactor);

    if (this.controls) {
      const isVehicle = snapshot.fxKind === 'ev_vehicle';
      const isWideWall =
        snapshot.assetId === 'tv_wall' || snapshot.assetId === 'ac_wall_indoor' ||
        snapshot.fxKind === 'garage_door' || snapshot.fxKind === 'light_strip';
      const camX = isVehicle ? 1.98 : hasTallTopFx ? 1.56 : isWideWall ? 1.28 : 1.52;
      const camY = isVehicle ? 1.08 : hasTallTopFx ? Math.max(1.16, centerY + 0.66) : Math.max(0.95, centerY + 0.56);
      const camZ = isVehicle ? 2.18 : hasTallTopFx ? 2.38 : isWideWall ? 2.28 : 1.94;
      const targetY = hasTallTopFx ? Math.max(0.5, centerY + 0.06) : Math.max(0.28, centerY - 0.04);
      const dolly = 0.84;
      this.camera.position.set(camX * dolly, targetY + (camY - targetY) * dolly, camZ * dolly);
      this.controls.target.set(0, targetY, 0);
      this.controls.autoRotate = true;
      this.controls.update();
    }
    return rawBox;
  }

  public setTarget(snapshot: DeviceShowcaseSnapshot): void {
    if (this.disposed) return;
    if (this.currentKey === snapshot.key) {
      this.syncActiveState(snapshot);
      return;
    }
    const token = ++this.loadToken;
    this.currentKey = snapshot.key;
    this.switchCount += 1;
    this.entranceProgress = 0;
    this.clearActiveDevice();

    this.holo.setAccent(snapshot.accentHex);
    this.holo.setActive(snapshot.active);
    this.holo.setFootprint(snapshot.fxKind === 'ev_vehicle' ? HOLO_BASE_RADIUS * 1.18 : HOLO_BASE_RADIUS);
    this.holo.scan();

    const mountCustom = (group: THREE.Group, buildFx: () => CustomShowcaseFx) => {
      this.modelHost.add(group);
      this.normalizeAndFrame(snapshot);
      const fx = buildFx();
      this.fxHost.add(fx.root);
      this.activeCustomFx = fx;
      this.renderOnce();
    };
    if (snapshot.fxKind === 'garage_door') {
      const { group, slats, frameHeight } = buildGarageDoorShowcaseModel(this.materials);
      return mountCustom(group, () => createGarageDoorShowcaseFx(slats, frameHeight, snapshot));
    }
    if (snapshot.fxKind === 'floor_heating') {
      const group = buildFloorHeatingShowcaseModel(this.materials);
      return mountCustom(group, () => createFloorHeatingShowcaseFx(group, snapshot));
    }
    if (snapshot.fxKind === 'light_strip') {
      const { group, diffuserMat } = buildLightStripShowcaseModel(this.materials);
      return mountCustom(group, () => createLightStripShowcaseFx(diffuserMat, snapshot));
    }

    const assetDef = getAssetDefinition(snapshot.assetId) ?? getAssetDefinition('air_purifier');
    if (!assetDef) return;
    const targetSize = snapshot.sizeMm ?? assetDef.defaultSize;
    this.modelHost.add(assetDef.build({ size: targetSize, materials: this.materials, showEdges: false, params: snapshot.itemParams }));
    const localBox = this.normalizeAndFrame(snapshot);

    if (snapshot.fxKind === 'ev_vehicle' || snapshot.fxKind === 'ev_charger') {
      const fx =
        snapshot.fxKind === 'ev_vehicle'
          ? createEvVehicleShowcaseFx(localBox, snapshot, this.modelHost)
          : createEvChargerShowcaseFx(localBox, snapshot);
      this.fxHost.add(fx.root);
      this.activeCustomFx = fx;
    } else {
      const rig = createPoweredAssetFxRig(assetDef, targetSize, { showcaseContext: true, bounceTarget: this.modelHost });
      rig.setActive(snapshot.active, { mode: snapshot.fxMode, pm25: snapshot.fxMeta?.pm25 });
      this.fxHost.add(rig.root);
      this.activeRig = rig;
      if (snapshot.active) rig.triggerClickPulse();
    }

    const glbMapping = GLB_ASSET_OVERRIDES[assetDef.id];
    if (glbMapping) {
      loadNormalizedGlbAsset(glbMapping, targetSize, assetDef.pivotY, assetDef.pivotZ, this.materials, {
        assetId: assetDef.id,
        itemParams: snapshot.itemParams,
      })
        .then((glbGroup) => {
          if (this.disposed || token !== this.loadToken) {
            disposeObjectTree(glbGroup, this.sharedMaterialSet);
            return;
          }
          const counts = disposeObjectTree(this.modelHost, this.sharedMaterialSet);
          this.disposedModelGeometries += counts.geometries;
          this.disposedModelMaterials += counts.materials;
          this.modelHost.clear();
          this.modelHost.add(glbGroup);
          this.renderOnce();
        })
        .catch(() => undefined);
    }
    this.renderOnce();
  }

  public syncActiveState(snapshot: DeviceShowcaseSnapshot): void {
    if (this.disposed) return;
    this.holo.setAccent(snapshot.accentHex);
    this.holo.setActive(snapshot.active);
    this.holo.scan();
    if (this.activeRig) {
      this.activeRig.setActive(snapshot.active, { mode: snapshot.fxMode, pm25: snapshot.fxMeta?.pm25 });
      this.activeRig.triggerClickPulse();
    }
    if (this.activeCustomFx) {
      this.activeCustomFx.setActive(snapshot.active, snapshot);
      this.activeCustomFx.replay();
    }
    this.renderOnce();
  }

  public replayFx(): void {
    if (this.disposed) return;
    this.activeRig?.triggerClickPulse();
    this.activeCustomFx?.replay();
    this.holo.scan();
    if (this.controls) this.controls.autoRotate = true;
    this.renderOnce();
  }

  public step(dtSec: number): void {
    if (this.disposed) return;
    this.elapsedSec += dtSec;
    if (this.entranceProgress < 1) {
      this.entranceProgress = Math.min(1, this.entranceProgress + dtSec * 4.5);
      this.modelHost.scale.setScalar(0.92 + 0.08 * (1 - Math.pow(1 - this.entranceProgress, 3)));
    }
    this.activeRig?.update(dtSec, this.elapsedSec);
    this.activeCustomFx?.update(dtSec, this.elapsedSec);
    this.holo.update(dtSec, this.elapsedSec);
    this.controls?.update();
    this.renderOnce();
  }

  public setHoloPalette(palette: HoloPalette): void {
    if (this.disposed) return;
    this.holo.setPalette(palette);
    this.renderOnce();
  }

  public renderOnce(): void {
    if (!this.disposed) this.renderer.render(this.scene, this.camera);
  }

  public getStats(): DeviceShowcaseStageStats {
    return {
      rendererCount: this.disposed ? 0 : 1,
      switchCount: this.switchCount,
      disposed: this.disposed,
      currentKey: this.currentKey,
      autoRotate: this.controls?.autoRotate ?? false,
      disposedModelGeometries: this.disposedModelGeometries,
      disposedModelMaterials: this.disposedModelMaterials,
      holoPalette: this.holo.getPalette(),
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadToken += 1;
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.clearActiveDevice();
    this.controls?.dispose();
    this.studioEnv?.dispose();
    this.materials.dispose();
    this.holo.dispose();
    this.keyLight.shadow.dispose();
    this.scene.clear();
    this.renderer.dispose();
    if (typeof this.renderer.forceContextLoss === 'function') this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

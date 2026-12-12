import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  createPoweredAssetFxRig,
  type PoweredAssetFxRig,
} from '../assets/poweredEffects';
import {
  buildCrossedRibbonGeometry,
  createLaserStreamShaderMaterial,
  OPTICAL_PALETTES,
} from '../assets/poweredFxShaders';
import { getAssetDefinition } from '../assets/registry';
import { GLB_ASSET_OVERRIDES, loadNormalizedGlbAsset } from '../core/glbAdapter';
import { createWhiteModelMaterials } from '../core/materials';
import {
  createArchitecturalStudioEnvironment,
  type ArchitecturalStudioEnvHandle,
} from '../core/studioSoftboxEnv';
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
import {
  createCabinThermalFilamentShaderMaterial,
  createLaserGuideLineShaderMaterial,
} from '../smart/vehicleFxShaders';
import type { DeviceShowcaseSnapshot } from './deviceShowcaseState';

interface CustomShowcaseFx {
  root: THREE.Group;
  setActive: (active: boolean, snapshot: DeviceShowcaseSnapshot) => void;
  replay: () => void;
  update: (dtSec: number, elapsedSec: number) => void;
  dispose: () => void;
}

export interface DeviceShowcaseControllerOptions {
  /** 可选自定义 WebGLRenderer 工厂（主要供 Vitest 无头单测注入轻量模拟 renderer） */
  createRenderer?: (canvasHost: HTMLElement) => THREE.WebGLRenderer;
  /** 可选禁用 rAF 自动驱动（供单测手动步进） */
  disableRaf?: boolean;
}

export interface DeviceShowcaseStageStats {
  rendererCount: number;
  switchCount: number;
  disposed: boolean;
  currentKey: string | null;
  autoRotate: boolean;
  disposedModelGeometries: number;
  disposedModelMaterials: number;
}

function createRadialShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.08,
    size * 0.5,
    size * 0.5,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function disposeObjectTree(
  root: THREE.Object3D,
  sharedMaterials: Set<THREE.Material>
): { geometries: number; materials: number } {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  const visit = (obj: THREE.Object3D): void => {
    // 跳过缓存共享的 GLB 资产子树，仅释放包装层自有克隆材质/纹理/代理几何，避免破坏 glbCache
    if (obj.userData?.isGlbAsset === true) {
      const ownedMats = obj.userData.ownedMaterials as THREE.Material[] | undefined;
      if (ownedMats) {
        for (const m of ownedMats) if (m && !sharedMaterials.has(m)) seenMat.add(m);
      }
      const ownedTexs = obj.userData.ownedTextures as THREE.Texture[] | undefined;
      if (ownedTexs) for (const t of ownedTexs) if (t) seenTex.add(t);
      const shadowProxy = obj.userData.shadowProxyMesh as THREE.Mesh | undefined;
      if (shadowProxy?.geometry) seenGeo.add(shadowProxy.geometry);
      const statusRing = obj.userData.statusRingMesh as THREE.Mesh | undefined;
      if (statusRing?.geometry) seenGeo.add(statusRing.geometry);
      return;
    }

    const anyObj = obj as THREE.Mesh | THREE.Line | THREE.Points;
    if (anyObj.geometry) seenGeo.add(anyObj.geometry);
    const matOrArr = anyObj.material;
    if (matOrArr) {
      const list = Array.isArray(matOrArr) ? matOrArr : [matOrArr];
      for (const mat of list) {
        if (!mat || sharedMaterials.has(mat) || seenMat.has(mat)) continue;
        seenMat.add(mat);
        const record = mat as unknown as Record<string, unknown>;
        for (const prop of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap']) {
          const tex = record[prop];
          if (tex instanceof THREE.Texture) seenTex.add(tex);
        }
      }
    }
    const ownedTexs = obj.userData?.ownedTextures as THREE.Texture[] | undefined;
    if (ownedTexs) for (const t of ownedTexs) if (t) seenTex.add(t);

    const children = obj.children;
    for (let i = 0; i < children.length; i++) visit(children[i]);
  };
  visit(root);

  for (const geo of seenGeo) geo.dispose();
  for (const tex of seenTex) tex.dispose();
  for (const mat of seenMat) mat.dispose();
  return { geometries: seenGeo.size, materials: seenMat.size };
}

function buildGarageDoorShowcaseModel(materials: WhiteModelMaterials): {
  group: THREE.Group;
  slats: THREE.Mesh[];
  frameHeight: number;
} {
  const group = new THREE.Group();
  group.name = 'showcase_garage_door';
  const frameMat = materials.get('windowFrame');
  const doorMat = materials.get('doorEntry');
  const accentMat = materials.get('metal');

  const w = 1.68;
  const h = 1.18;
  const jambW = 0.08;
  const depth = 0.14;

  // 外框左右立柱 + 顶部横梁 + 顶轨滑道
  const jambGeo = new THREE.BoxGeometry(jambW, h, depth);
  const leftJamb = new THREE.Mesh(jambGeo, frameMat);
  leftJamb.position.set(-w * 0.5 + jambW * 0.5, h * 0.5, 0);
  const rightJamb = new THREE.Mesh(jambGeo, frameMat);
  rightJamb.position.set(w * 0.5 - jambW * 0.5, h * 0.5, 0);
  const headerGeo = new THREE.BoxGeometry(w, 0.09, depth + 0.02);
  const header = new THREE.Mesh(headerGeo, frameMat);
  header.position.set(0, h + 0.045, 0);

  const railGeo = new THREE.BoxGeometry(0.03, 0.03, 0.85);
  const leftRail = new THREE.Mesh(railGeo, accentMat);
  leftRail.position.set(-w * 0.5 + jambW + 0.02, h - 0.04, -0.44);
  const rightRail = new THREE.Mesh(railGeo, accentMat);
  rightRail.position.set(w * 0.5 - jambW - 0.02, h - 0.04, -0.44);
  group.add(leftJamb, rightJamb, header, leftRail, rightRail);

  const slatCount = 5;
  const slatW = w - jambW * 2 - 0.02;
  const slatH = (h - 0.04) / slatCount;
  const slatGeo = new THREE.BoxGeometry(slatW, slatH - 0.012, 0.045);
  const slats: THREE.Mesh[] = [];
  for (let i = 0; i < slatCount; i++) {
    const slat = new THREE.Mesh(slatGeo, doorMat);
    slat.position.set(0, slatH * (i + 0.5) + 0.01, 0);
    slat.castShadow = true;
    slat.receiveShadow = true;
    slat.userData.baseIndex = i;
    group.add(slat);
    slats.push(slat);
  }
  return { group, slats, frameHeight: h };
}

function buildFloorHeatingShowcaseModel(materials: WhiteModelMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'showcase_floor_heating';

  const baseGeo = new THREE.BoxGeometry(1.45, 0.08, 1.45);
  const baseMat = materials.get('floor');
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  baseMesh.position.y = 0.04;
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  // 透视石材盖板（微半透，便于观赏下方蛇形地暖盘管）
  const topSlabGeo = new THREE.BoxGeometry(1.38, 0.035, 1.38);
  const topSlabMat = new THREE.MeshStandardMaterial({
    color: 0xd9d2c7,
    roughness: 0.45,
    metalness: 0.05,
    transparent: true,
    opacity: 0.36,
  });
  const topSlab = new THREE.Mesh(topSlabGeo, topSlabMat);
  topSlab.position.y = 0.14;
  group.add(topSlab);

  // 蛇形 PEX 地暖盘管
  const pipePts: THREE.Vector3[] = [];
  const rows = 5;
  const span = 1.04;
  for (let r = 0; r < rows; r++) {
    const z = -span * 0.5 + (r / (rows - 1)) * span;
    const x0 = r % 2 === 0 ? -span * 0.5 : span * 0.5;
    const x1 = -x0;
    pipePts.push(new THREE.Vector3(x0, 0.098, z));
    pipePts.push(new THREE.Vector3(x1, 0.098, z));
  }
  const pipeCurve = new THREE.CatmullRomCurve3(pipePts, false, 'catmullrom', 0.18);
  const pipeGeo = new THREE.TubeGeometry(pipeCurve, 96, 0.017, 10, false);
  const pipeMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: new THREE.Color(0xf97316),
    emissiveIntensity: 0.85,
    roughness: 0.32,
    metalness: 0.15,
  });
  const pipeMesh = new THREE.Mesh(pipeGeo, pipeMat);
  pipeMesh.name = 'showcase_floor_heating_pipe';
  group.add(pipeMesh);

  return group;
}

function buildLightStripShowcaseModel(materials: WhiteModelMaterials): {
  group: THREE.Group;
  diffuserMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  group.name = 'showcase_light_strip';
  const profileMat = materials.get('windowFrame');
  const wallMat = materials.get('wall');

  const backing = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.46, 0.09), wallMat);
  backing.position.set(0, 0.35, -0.08);
  group.add(backing);

  const channel = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.046, 0.06), profileMat);
  channel.position.set(0, 0.35, 0.0);
  group.add(channel);

  const diffuserMat = new THREE.MeshStandardMaterial({
    color: 0xfff5e4,
    emissive: new THREE.Color(0xffd79e),
    emissiveIntensity: 2.1,
    roughness: 0.25,
    metalness: 0.05,
  });
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.022, 0.032), diffuserMat);
  diffuser.position.set(0, 0.35, 0.024);
  group.add(diffuser);

  return { group, diffuserMat };
}

const SHARED_MATERIAL_ROLES: readonly WhiteMaterialRole[] = [
  'wall', 'wallCutCap', 'floor', 'floorWood', 'floorWet', 'floorGarage', 'floorDeck', 'floorPorch',
  'plinth', 'baseboard', 'windowFrame', 'windowFrameUtility', 'doorEntry', 'doorInterior',
  'lightingMetal', 'lightingDiffuser', 'sanitaryCeramic', 'sanitaryMetal',
  'furniture', 'furnitureSoft', 'furnitureAccent', 'woodLight', 'woodWalnut', 'stoneCounter',
  'cabinet', 'cabinetKitchen', 'cabinetWardrobe', 'cabinetWood', 'cabinetAccent', 'glass',
  'device', 'deviceAccent', 'metal', 'fridgeBody', 'fridgeTrim', 'applianceMist',
  'applianceGunmetal', 'mep', 'mepHighlight', 'plant',
];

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
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      root.clear();
    },
  };
}

function createEvVehicleShowcaseFx(
  modelBox: THREE.Box3,
  initialSnapshot: DeviceShowcaseSnapshot,
  modelHost: THREE.Group
): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_ev_vehicle');
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  modelBox.getSize(size);
  modelBox.getCenter(center);

  // 1. 多层柔羽化地面迎宾前照投射光束（无硬边梯形板）
  const beamLen = Math.max(0.95, size.z * 0.46);
  const carpetGeo = bag.trackGeo(buildGroundLightCarpetGeometry(size.x * 0.72, beamLen));
  const archGeo = bag.trackGeo(buildFeatheredBeamArchGeometry(beamLen * 0.85, size.x * 0.14, size.x * 0.56, size.y * 0.3, 0.045));
  const apertureGeo = bag.trackGeo(new THREE.PlaneGeometry(size.x * 0.2, size.y * 0.14));
  const headlampGroundMat = bag.trackMat(createLuxuryHeadlampGroundShaderMaterial({ color: 0xe8f6ff, intensity: 0.78 }));
  const headlampHazeMat = bag.trackMat(createLuxuryHeadlampVolumetricShaderMaterial({ color: 0xe2f3ff, intensity: 0.72 }));
  const headlampApertureMat = bag.trackMat(createLampApertureBloomShaderMaterial({ color: 0xf4fbff, intensity: 0.75 }));

  for (const side of [-1, 1] as const) {
    bag.addMesh(carpetGeo, headlampGroundMat, 16, [side * size.x * 0.27, modelBox.min.y + 0.012, modelBox.max.z - 0.06]);
    bag.addMesh(archGeo, headlampHazeMat, 17, [side * size.x * 0.3, modelBox.min.y + size.y * 0.41, modelBox.max.z - 0.03]);
    bag.addMesh(apertureGeo, headlampApertureMat, 18, [side * size.x * 0.31, modelBox.min.y + size.y * 0.42, modelBox.max.z + 0.008]);
  }

  // 2. 贯穿式宝石红尾灯由中向两侧流畅扫光 + 车尾极柔倒影
  const tailSweepMat = bag.trackMat(createRubyTaillightSweepShaderMaterial({ coreColor: 0xffdfe5, rubyColor: 0xdc143c, intensity: 0.86 }));
  bag.addMesh(
    bag.trackGeo(buildCurvedTaillightBarGeometry(size.x * 0.84, 0.038, 0.042, 26)),
    tailSweepMat,
    18,
    [center.x, modelBox.min.y + size.y * 0.51, modelBox.min.z - 0.014]
  );
  const tailFloorMat = bag.trackMat(createRubyFloorWashShaderMaterial({ rubyColor: 0xc81538, intensity: 0.72 }));
  const tailFloorGeo = bag.trackGeo(new THREE.PlaneGeometry(size.x * 1.12, size.x * 0.52));
  tailFloorGeo.rotateX(-Math.PI * 0.5);
  bag.addMesh(tailFloorGeo, tailFloorMat, 15, [center.x, modelBox.min.y + 0.011, modelBox.min.z - 0.24]);

  // 3. 车门两侧极克制贴地迎宾柔光光池
  const puddleMat = bag.trackMat(createWelcomePuddleShaderMaterial({ coreColor: 0xf4f8fc, edgeColor: 0xb0c8de, intensity: 0.75 }));
  const puddleGeo = bag.trackGeo(new THREE.PlaneGeometry(size.x * 0.42, size.z * 0.38));
  puddleGeo.rotateX(-Math.PI * 0.5);
  for (const side of [-1, 1] as const) {
    bag.addMesh(puddleGeo, puddleMat, 15, [center.x + side * (size.x * 0.5 + size.x * 0.14), modelBox.min.y + 0.01, center.z - size.z * 0.04]);
  }

  // 4. 哑光黑实体柔性充电缆 + 精致插头 + 沿缆翡翠青→纯白脉冲光波
  const portSide = initialSnapshot.itemParams?.chargePortSide === 'right' ? -1 : 1;
  const chargeCurve = buildCatenaryCableCurve(
    new THREE.Vector3(center.x + portSide * (size.x * 0.5 + 0.46), modelBox.min.y + 0.07, center.z - size.z * 0.22),
    new THREE.Vector3(center.x + portSide * (size.x * 0.45), modelBox.min.y + size.y * 0.52, center.z - size.z * 0.26),
    { minFloorY: modelBox.min.y + 0.036, sagFactor: 0.22, segments: 10 }
  );
  const chargeGroup = new THREE.Group();
  chargeGroup.name = 'showcase_tesla_charge_cable';
  bag.root.add(chargeGroup);
  const cableAssembly = buildPhysicalEvCableAssembly({
    parent: chargeGroup,
    curve: chargeCurve,
    cableRadiusM: 0.011,
    tubularSegments: 42,
    pulseSpeed: 0.58,
    initialPulseIntensity: 1.0,
    plugScale: 0.88,
    includePortRing: true,
    includeWallRing: false,
    ringSizeM: 0.15,
    renderOrderBase: 17,
  });
  for (const g of cableAssembly.geos) bag.trackGeo(g);
  for (const m of cableAssembly.mats) bag.trackMat(m);

  // 5. 座舱预热/预冷：严格内嵌全景玻璃天幕与车窗内部的柔光内壳（零车顶外部悬浮水草丝线）
  const cabinH = size.y * 0.36;
  const cabinMat = bag.trackMat(
    createCabinInteriorGlowShaderMaterial({ coreColor: 0xffe2b0, haloColor: 0xd97d26, intensity: 0.72 })
  );
  const cabinShell = bag.addMesh(
    bag.trackGeo(buildCabinInnerShellGeometry(size.x * 0.72, cabinH, size.z * 0.48)),
    cabinMat,
    17,
    [center.x, Math.min(modelBox.min.y + size.y * 0.72, modelBox.max.y - cabinH * 0.52), center.z - size.z * 0.05]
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
      headlampGroundMat.uniforms.uTime.value = elapsedSec;
      headlampGroundMat.uniforms.uIntensity.value = hlVal;
      headlampHazeMat.uniforms.uTime.value = elapsedSec;
      headlampHazeMat.uniforms.uIntensity.value = hlVal;
      headlampApertureMat.uniforms.uTime.value = elapsedSec;
      headlampApertureMat.uniforms.uIntensity.value = hlVal;

      tailSweepMat.uniforms.uTime.value = elapsedSec;
      tailSweepMat.uniforms.uIntensity.value = lit ? 0.96 * boostMult : 0.22;
      tailFloorMat.uniforms.uTime.value = elapsedSec;
      tailFloorMat.uniforms.uIntensity.value = lit ? 0.85 * boostMult : 0.14;
      puddleMat.uniforms.uTime.value = elapsedSec;
      puddleMat.uniforms.uIntensity.value = lit ? 0.82 * boostMult : 0.12;

      cabinMat.uniforms.uTime.value = elapsedSec;
      cableAssembly.pulseMat.uniforms.uTime.value = elapsedSec;
      cableAssembly.pulseMat.uniforms.uIntensity.value = (charging || lit ? 1.04 : 0) * boostMult;
      if (cableAssembly.portRingMat) {
        cableAssembly.portRingMat.uniforms.uTime.value = elapsedSec;
        cableAssembly.portRingMat.uniforms.uOpacity.value = charging || lit ? 0.75 : 0;
      }

      // 同步真实特斯拉 Model 3 GLB 前后灯发光、全景天幕内部柔光与重播四轮缓转演出
      const carModel = modelHost.children[0];
      if (carModel) {
        const hlMat = carModel.userData.headlightMaterial as THREE.MeshStandardMaterial | undefined;
        const tlMat = carModel.userData.taillightMaterial as THREE.MeshStandardMaterial | undefined;
        if (hlMat) hlMat.emissiveIntensity = lit ? 2.2 * boostMult : 0.28;
        if (tlMat) tlMat.emissiveIntensity = lit ? 1.65 * boostMult : 0.24;
        const effectivePrecond = precond !== 'off' ? precond : lit ? 'heating' : 'off';
        applyCarCanopyPreconditionGlow(
          carModel,
          effectivePrecond,
          precond !== 'off' ? 1.0 : lit ? 0.55 : 0,
          elapsedSec
        );
        const wheels = carModel.userData.wheelMeshes as THREE.Object3D[] | undefined;
        if (wheels && replayBoost > 0.02) {
          for (const w of wheels) w.rotation.x += dtSec * 3.6 * replayBoost;
        }
      }
    },
    dispose() {
      applyCarCanopyPreconditionGlow(modelHost.children[0], 'off', 0, 0);
      bag.dispose();
    },
  };
}

function createEvChargerShowcaseFx(
  modelBox: THREE.Box3,
  initialSnapshot: DeviceShowcaseSnapshot
): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_ev_charger');
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  modelBox.getSize(size);
  modelBox.getCenter(center);

  // 1. 壁挂桩正面极简竖向 LED 状态呼吸灯条
  const ledHalfH = Math.max(0.06, size.y * 0.22);
  const ledCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(center.x, center.y + size.y * 0.06 + ledHalfH, modelBox.max.z + 0.014),
    new THREE.Vector3(center.x, center.y + size.y * 0.06, modelBox.max.z + 0.016),
    new THREE.Vector3(center.x, center.y + size.y * 0.06 - ledHalfH, modelBox.max.z + 0.014),
  ]);
  const ledMat = bag.trackMat(
    createLaserStreamShaderMaterial({
      coreColor: 0xf4fffc,
      haloColor: 0x18d69c,
      opacity: 0.9,
      speed: 0.48,
      pulseFreq: 1.2,
      corePower: 7.2,
      haloFalloff: 5.4,
      baseVisibility: 0.62,
      intensity: 1.45,
    })
  );
  bag.addMesh(bag.trackGeo(buildCrossedRibbonGeometry(ledCurve, 0.011, 20)), ledMat, 19);

  // 2. 精致悬垂哑光黑实体枪线 + 枪头 + 沿缆翡翠青→纯白脉冲光波 + 枪口微光环（零散乱火星点点）
  const { curve: hangingCurve } = buildShowcaseHangingCableCurve({
    w: size.x,
    h: size.y,
    d: size.z,
    minY: modelBox.min.y,
    centerY: center.y,
    maxZ: modelBox.max.z,
  });
  const cableAssembly = buildPhysicalEvCableAssembly({
    parent: bag.root,
    curve: hangingCurve,
    cableRadiusM: 0.0085,
    tubularSegments: 48,
    pulseSpeed: 0.62,
    initialPulseIntensity: 1.0,
    plugScale: 0.72,
    includePortRing: true,
    includeWallRing: false,
    ringSizeM: 0.13,
    renderOrderBase: 17,
  });
  for (const g of cableAssembly.geos) bag.trackGeo(g);
  for (const m of cableAssembly.mats) bag.trackMat(m);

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
      cableAssembly.pulseMesh.visible = show;
      cableAssembly.pulseMat.uniforms.uTime.value = elapsedSec;
      cableAssembly.pulseMat.uniforms.uIntensity.value = show ? (active ? 1.08 : 0.88) * (1 + replayBoost * 0.5) : 0;
      ledMat.uniforms.uTime.value = elapsedSec;
      ledMat.uniforms.uOpacity.value = active ? 0.9 * breath : 0.24;
      if (cableAssembly.portRingMat) {
        cableAssembly.portRingMat.uniforms.uTime.value = elapsedSec;
        cableAssembly.portRingMat.uniforms.uOpacity.value = show ? 0.76 * breath : 0.12;
      }
    },
    dispose: bag.dispose,
  };
}

function createGarageDoorShowcaseFx(
  slats: THREE.Mesh[],
  frameHeight: number,
  initialSnapshot: DeviceShowcaseSnapshot
): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_garage_door');

  // 车库地坪激光泊车导引双线
  const guideGeo = bag.trackGeo(new THREE.PlaneGeometry(1.25, 0.08));
  guideGeo.rotateX(-Math.PI * 0.5);
  guideGeo.rotateY(Math.PI * 0.5);
  const guideMat = bag.trackMat(createLaserGuideLineShaderMaterial({ intensity: 0.95, direction: 1.0 }));
  for (const x of [-0.42, 0.42]) bag.addMesh(guideGeo, guideMat, 16, [x, 0.012, 0.36]);

  let targetOpen = (initialSnapshot.fxMeta?.openPercent ?? (initialSnapshot.active ? 100 : 0)) / 100;
  let currentOpen = targetOpen;
  let replayPhase = 0;

  return {
    root: bag.root,
    setActive(nextActive, snap) {
      targetOpen = (snap.fxMeta?.openPercent ?? (nextActive ? 100 : 0)) / 100;
    },
    replay() { replayPhase = 1.0; },
    update(dtSec, elapsedSec) {
      if (replayPhase > 0) replayPhase = Math.max(0, replayPhase - dtSec * 0.75);
      const effectiveTarget = replayPhase > 0.5 ? 1 - targetOpen : targetOpen;
      currentOpen += (effectiveTarget - currentOpen) * Math.min(1, dtSec * 5.2);

      const slatCount = Math.max(1, slats.length);
      const slatH = (frameHeight - 0.04) / slatCount;
      for (let i = 0; i < slatCount; i++) {
        const slat = slats[i];
        const curY = slatH * (i + 0.5) + 0.01 + currentOpen * (frameHeight - 0.06);
        if (curY <= frameHeight - 0.04) {
          slat.position.set(0, curY, 0);
          slat.rotation.x = 0;
        } else {
          slat.position.set(0, frameHeight - 0.04, -(curY - (frameHeight - 0.04)));
          slat.rotation.x = -Math.PI * 0.5;
        }
      }

      guideMat.uniforms.uTime.value = elapsedSec;
      guideMat.uniforms.uIntensity.value = 0.25 + currentOpen * 0.85;
    },
    dispose: bag.dispose,
  };
}

function createFloorHeatingShowcaseFx(
  modelGroup: THREE.Group,
  initialSnapshot: DeviceShowcaseSnapshot
): CustomShowcaseFx {
  const bag = createFxBag('showcase_fx_floor_heating');
  const thermalMats: THREE.ShaderMaterial[] = [];

  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const radius = 0.22 + (i % 2) * 0.24;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, 0.14, z),
      new THREE.Vector3(x + 0.04, 0.42, z - 0.03),
      new THREE.Vector3(x - 0.03, 0.74, z + 0.04),
    ]);
    const geo = bag.trackGeo(buildCrossedRibbonGeometry(curve, 0.024, 24));
    const mat = bag.trackMat(
      createCabinThermalFilamentShaderMaterial({
        coreColor: OPTICAL_PALETTES.warm.core,
        haloColor: 0xf97316,
        direction: 1.0,
        phase: i * 0.19,
        intensity: 0.92,
      })
    );
    thermalMats.push(mat);
    bag.addMesh(geo, mat, 18);
  }

  // 缓存盘管材质引用，避免每帧 getObjectByName 遍历子树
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
      if (pipeMat) {
        pipeMat.emissiveIntensity = show
          ? 0.95 + 0.25 * Math.sin(elapsedSec * 2.2) + replayBoost * 0.7
          : 0.12;
      }
    },
    dispose: bag.dispose,
  };
}

function createLightStripShowcaseFx(
  diffuserMat: THREE.MeshStandardMaterial,
  initialSnapshot: DeviceShowcaseSnapshot
): CustomShowcaseFx {
  const root = new THREE.Group();
  root.name = 'showcase_fx_light_strip';
  let active = initialSnapshot.active;
  let kelvin = initialSnapshot.fxMeta?.kelvin ?? 3000;
  let replayBoost = 0;

  const syncColor = () => {
    const col = kelvin >= 4600 ? 0xe6f4ff : kelvin >= 3600 ? 0xfff0d4 : 0xffd194;
    diffuserMat.emissive.setHex(col);
  };
  syncColor();

  return {
    root,
    setActive(nextActive, snap) {
      active = nextActive;
      kelvin = snap.fxMeta?.kelvin ?? kelvin;
      syncColor();
    },
    replay() {
      replayBoost = 1.0;
    },
    update(dtSec, elapsedSec) {
      replayBoost = Math.max(0, replayBoost - dtSec * 1.3);
      const target = active ? 2.15 + 0.15 * Math.sin(elapsedSec * 2.0) + replayBoost * 1.1 : 0.08 + replayBoost * 1.6;
      diffuserMat.emissiveIntensity += (target - diffuserMat.emissiveIntensity) * Math.min(1, dtSec * 8);
    },
    dispose() {
      root.clear();
    },
  };
}

/**
 * 单实例「设备 3D 特写棚拍舞台」控制器：
 * - 整个特写窗生命周期内严格复用单一 WebGLRenderer / Studio Softbox PMREM / OrbitControls；
 * - 连续点击不同设备通过 setTarget() 原位平滑切换，并即时释放上一件设备的全部几何体/材质/纹理；
 * - 关闭窗口调用 dispose() 时彻底清理全部 GPU 资源并执行 renderer.forceContextLoss() 防止上下文泄漏。
 */
export class DeviceShowcaseStageController {
  private readonly host: HTMLElement;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls | null;
  private readonly studioEnv: ArchitecturalStudioEnvHandle | null;
  private readonly materials: WhiteModelMaterials;
  private readonly sharedMaterialSet: Set<THREE.Material>;
  private readonly stageRoot: THREE.Group;
  private readonly modelHost: THREE.Group;
  private readonly fxHost: THREE.Group;
  private readonly pedestalRingMat: THREE.MeshBasicMaterial;
  private readonly stageGeos: THREE.BufferGeometry[] = [];
  private readonly stageMats: THREE.Material[] = [];
  private readonly stageTextures: THREE.Texture[] = [];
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
      : new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: true,
        });
    this.renderer.setPixelRatio(
      typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1
    );
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    host.appendChild(this.renderer.domElement);

    // 复用暖石灰建筑摄影棚柔光箱 PMREM 环境贴图
    let envHandle: ArchitecturalStudioEnvHandle | null = null;
    if (!options.createRenderer) {
      envHandle = createArchitecturalStudioEnvironment(this.renderer);
      this.scene.environment = envHandle.texture;
      this.scene.environmentIntensity = 0.68;
    }
    this.studioEnv = envHandle;

    // 棚拍三点布光：暖白主光 + 冷蓝天光补光 + 香槟金侧轮廓灯
    const hemi = new THREE.HemisphereLight(0xf6efe4, 0x16181f, 0.72);
    const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.55);
    this.keyLight = keyLight;
    keyLight.position.set(3.8, 5.6, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 16;
    keyLight.shadow.camera.left = -2.2;
    keyLight.shadow.camera.right = 2.2;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -2.2;
    keyLight.shadow.bias = -0.0005;

    const rimLight = new THREE.DirectionalLight(0xf6d39c, 0.92);
    rimLight.position.set(-3.6, 2.8, -3.2);

    const coolFill = new THREE.DirectionalLight(0xcbdaf0, 0.52);
    coolFill.position.set(-2.8, 2.0, 3.2);
    this.scene.add(hemi, keyLight, rimLight, coolFill);

    // 曜石棚拍转盘底座 + 极细香槟金装饰光圈 + 柔和径向接触阴影
    const pedestalGeo = new THREE.CylinderGeometry(1.12, 1.18, 0.045, 56);
    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x111216,
      roughness: 0.74,
      metalness: 0.14,
    });
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
    pedestal.position.y = -0.0225;
    pedestal.receiveShadow = true;
    this.stageGeos.push(pedestalGeo);
    this.stageMats.push(pedestalMat);
    this.scene.add(pedestal);

    const ringGeo = new THREE.TorusGeometry(1.135, 0.0055, 8, 72);
    ringGeo.rotateX(Math.PI * 0.5);
    this.pedestalRingMat = new THREE.MeshBasicMaterial({
      color: 0xdfc293,
      transparent: true,
      opacity: 0.42,
    });
    const ring = new THREE.Mesh(ringGeo, this.pedestalRingMat);
    ring.position.y = 0.003;
    this.stageGeos.push(ringGeo);
    this.stageMats.push(this.pedestalRingMat);
    this.scene.add(ring);

    const shadowTex = createRadialShadowTexture();
    if (shadowTex) {
      this.stageTextures.push(shadowTex);
      const shadowGeo = new THREE.PlaneGeometry(1.82, 1.82);
      shadowGeo.rotateX(-Math.PI * 0.5);
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.66,
        depthWrite: false,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.position.y = 0.002;
      this.stageGeos.push(shadowGeo);
      this.stageMats.push(shadowMat);
      this.scene.add(shadowMesh);
    }

    this.stageRoot = new THREE.Group();
    this.stageRoot.name = 'showcase_stage_root';
    this.modelHost = new THREE.Group();
    this.modelHost.name = 'showcase_model_host';
    this.fxHost = new THREE.Group();
    this.fxHost.name = 'showcase_fx_host';
    this.stageRoot.add(this.modelHost, this.fxHost);
    this.scene.add(this.stageRoot);

    this.materials = createWhiteModelMaterials('night');
    this.sharedMaterialSet = new Set<THREE.Material>([
      ...SHARED_MATERIAL_ROLES.map((role) => this.materials.get(role)),
      this.materials.edgeLine,
    ]);

    if (!options.createRenderer && typeof window !== 'undefined') {
      const controls = new OrbitControls(this.camera, this.renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.075;
      controls.enablePan = false;
      controls.enableZoom = true;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 1.35;
      controls.minDistance = 1.15;
      controls.maxDistance = 5.4;
      controls.minPolarAngle = Math.PI * 0.12;
      controls.maxPolarAngle = Math.PI * 0.485;
      controls.target.set(0, 0.52, 0);
      controls.addEventListener('start', () => {
        controls.autoRotate = false;
      });
      controls.update();
      this.controls = controls;
    } else {
      this.controls = null;
    }

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.disposed) return;
        const w = this.host.clientWidth;
        const h = this.host.clientHeight;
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
      const disposedCounts = disposeObjectTree(this.modelHost, this.sharedMaterialSet);
      this.disposedModelGeometries += disposedCounts.geometries;
      this.disposedModelMaterials += disposedCounts.materials;
      this.modelHost.clear();
    }
    this.fxHost.clear();
  }

  private normalizeAndFrame(snapshot: DeviceShowcaseSnapshot): THREE.Box3 {
    this.stageRoot.scale.setScalar(1);
    this.stageRoot.position.set(0, 0, 0);
    this.modelHost.updateMatrixWorld(true);

    const rawBox = new THREE.Box3().setFromObject(this.modelHost);
    const rawSize = new THREE.Vector3(0.6, 0.6, 0.6);
    const rawCenter = new THREE.Vector3(0, 0.3, 0);
    if (!rawBox.isEmpty()) {
      rawBox.getSize(rawSize);
      rawBox.getCenter(rawCenter);
    }

    const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.08);
    const hasTallTopFx =
      snapshot.assetId === 'air_purifier' ||
      snapshot.assetId === 'smart_lock_hardware' ||
      snapshot.assetId === 'fridge_double' ||
      snapshot.assetId === 'shower_set';
    // 汽车稍宽展示，带顶部上升气流/门锁等竖长器件留出顶部特效呼吸空间
    const targetSpan =
      snapshot.fxKind === 'ev_vehicle' ? 1.62 : hasTallTopFx ? 0.92 : 1.12;
    const scaleFactor = Math.min(4.8, Math.max(0.24, targetSpan / maxDim));

    this.stageRoot.scale.setScalar(scaleFactor);
    const centerY = (rawCenter.y - rawBox.min.y) * scaleFactor + 0.03;
    this.stageRoot.position.set(
      -rawCenter.x * scaleFactor,
      -rawBox.min.y * scaleFactor + 0.02,
      -rawCenter.z * scaleFactor
    );

    if (this.controls) {
      const isVehicle = snapshot.fxKind === 'ev_vehicle';
      const isWideWall =
        snapshot.assetId === 'tv_wall' ||
        snapshot.assetId === 'ac_wall_indoor' ||
        snapshot.fxKind === 'garage_door' ||
        snapshot.fxKind === 'light_strip';
      const camX = isVehicle ? 1.98 : hasTallTopFx ? 1.56 : isWideWall ? 1.28 : 1.52;
      const camY = isVehicle ? 1.08 : hasTallTopFx ? Math.max(1.16, centerY + 0.66) : Math.max(0.95, centerY + 0.56);
      const camZ = isVehicle ? 2.18 : hasTallTopFx ? 2.38 : isWideWall ? 2.28 : 1.94;
      const targetY = hasTallTopFx ? Math.max(0.56, centerY + 0.14) : Math.max(0.32, centerY);
      this.camera.position.set(camX, camY, camZ);
      this.controls.target.set(0, targetY, 0);
      this.controls.autoRotate = true;
      this.controls.update();
    }

    return rawBox;
  }

  /**
   * 切换特写目标设备：同一设备仅同步运行状态；不同设备则原位释放旧模型并无闪烁切换。
   */
  public setTarget(snapshot: DeviceShowcaseSnapshot): void {
    if (this.disposed) return;

    // 同一设备状态更新：仅刷新实时动效，不重建模型、不重置用户拖拽角度
    if (this.currentKey === snapshot.key) {
      this.syncActiveState(snapshot);
      return;
    }

    const token = ++this.loadToken;
    this.currentKey = snapshot.key;
    this.switchCount += 1;
    this.entranceProgress = 0;
    this.clearActiveDevice();

    this.pedestalRingMat.color.set(snapshot.accentHex);

    const mountCustomModel = (group: THREE.Group, buildFx: () => CustomShowcaseFx) => {
      this.modelHost.add(group);
      this.normalizeAndFrame(snapshot);
      const fx = buildFx();
      this.fxHost.add(fx.root);
      this.activeCustomFx = fx;
      this.renderOnce();
    };

    if (snapshot.fxKind === 'garage_door') {
      const { group, slats, frameHeight } = buildGarageDoorShowcaseModel(this.materials);
      mountCustomModel(group, () => createGarageDoorShowcaseFx(slats, frameHeight, snapshot));
      return;
    }
    if (snapshot.fxKind === 'floor_heating') {
      const group = buildFloorHeatingShowcaseModel(this.materials);
      mountCustomModel(group, () => createFloorHeatingShowcaseFx(group, snapshot));
      return;
    }
    if (snapshot.fxKind === 'light_strip') {
      const { group, diffuserMat } = buildLightStripShowcaseModel(this.materials);
      mountCustomModel(group, () => createLightStripShowcaseFx(diffuserMat, snapshot));
      return;
    }

    const assetDef = getAssetDefinition(snapshot.assetId) ?? getAssetDefinition('air_purifier');
    if (!assetDef) return;

    const targetSize = snapshot.sizeMm ?? assetDef.defaultSize;
    const proceduralModel = assetDef.build({
      size: targetSize,
      materials: this.materials,
      showEdges: false,
      params: snapshot.itemParams,
    });
    this.modelHost.add(proceduralModel);
    const localBox = this.normalizeAndFrame(snapshot);

    // 挂载专属物理语义动效
    if (snapshot.fxKind === 'ev_vehicle') {
      const fx = createEvVehicleShowcaseFx(localBox, snapshot, this.modelHost);
      this.fxHost.add(fx.root);
      this.activeCustomFx = fx;
    } else if (snapshot.fxKind === 'ev_charger') {
      const fx = createEvChargerShowcaseFx(localBox, snapshot);
      this.fxHost.add(fx.root);
      this.activeCustomFx = fx;
    } else {
      const rig = createPoweredAssetFxRig(assetDef, targetSize, {
        showcaseContext: true,
        bounceTarget: this.modelHost,
      });
      rig.setActive(snapshot.active, { mode: snapshot.fxMode, pm25: snapshot.fxMeta?.pm25 });
      this.fxHost.add(rig.root);
      this.activeRig = rig;
      if (snapshot.active) {
        rig.triggerClickPulse();
      }
    }

    // 复用 glbAdapter 异步热替换真实 GLB 精模（完整保留已挂接的物理语义动效与单件实例参数）
    const glbMapping = GLB_ASSET_OVERRIDES[assetDef.id];
    if (glbMapping) {
      loadNormalizedGlbAsset(
        glbMapping,
        targetSize,
        assetDef.pivotY,
        assetDef.pivotZ,
        this.materials,
        { assetId: assetDef.id, itemParams: snapshot.itemParams }
      )
        .then((glbGroup) => {
          if (this.disposed || token !== this.loadToken) {
            disposeObjectTree(glbGroup, this.sharedMaterialSet);
            return;
          }
          const disposedCounts = disposeObjectTree(this.modelHost, this.sharedMaterialSet);
          this.disposedModelGeometries += disposedCounts.geometries;
          this.disposedModelMaterials += disposedCounts.materials;
          this.modelHost.clear();
          this.modelHost.add(glbGroup);
          this.renderOnce();
        })
        .catch(() => {
          // 静默保留程序化精模兜底
        });
    }

    this.renderOnce();
  }

  public syncActiveState(snapshot: DeviceShowcaseSnapshot): void {
    if (this.disposed) return;
    this.pedestalRingMat.color.set(snapshot.accentHex);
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
    if (this.activeRig) {
      this.activeRig.triggerClickPulse();
    }
    if (this.activeCustomFx) {
      this.activeCustomFx.replay();
    }
    if (this.controls) {
      this.controls.autoRotate = true;
    }
    this.renderOnce();
  }

  public step(dtSec: number): void {
    if (this.disposed) return;
    this.elapsedSec += dtSec;

    if (this.entranceProgress < 1) {
      this.entranceProgress = Math.min(1, this.entranceProgress + dtSec * 4.5);
      const ease = 1 - Math.pow(1 - this.entranceProgress, 3);
      const pulse = 0.92 + 0.08 * ease;
      this.modelHost.scale.setScalar(pulse);
    }

    this.activeRig?.update(dtSec, this.elapsedSec);
    this.activeCustomFx?.update(dtSec, this.elapsedSec);
    this.controls?.update();
    this.renderOnce();
  }

  public renderOnce(): void {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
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

    for (const g of this.stageGeos) g.dispose();
    for (const t of this.stageTextures) t.dispose();
    for (const m of this.stageMats) m.dispose();
    this.stageGeos.length = 0;
    this.stageTextures.length = 0;
    this.stageMats.length = 0;

    this.keyLight.shadow.dispose();
    this.scene.clear();
    this.renderer.dispose();
    if (typeof this.renderer.forceContextLoss === 'function') {
      this.renderer.forceContextLoss();
    }
    this.renderer.domElement.remove();
  }
}

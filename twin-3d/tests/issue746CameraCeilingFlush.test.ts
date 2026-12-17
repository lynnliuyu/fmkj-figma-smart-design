import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  isCeilingFlushItem,
  RENDERED_FULL_WALL_MAX_HEIGHT_MM,
  resolveCeilingMountElevationMm,
  resolveRoomWallTopElevationMm,
} from '../src/core/ceilingFlushSync';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { COMPACT_PRESET_APT_PLAN } from '../src/demos/compactPresetApt';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import {
  FIRST_PERSON_CEILING_UNDERSIDE_MM,
  getFirstPersonCeilingHeightAtM,
} from '../src/smart/firstPersonCeiling3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import {
  SMART_CAMERA_LED_DROP_M,
  SMART_CAMERA_LED_Z_M,
  SMART_CAMERA_LENS_DROP_M,
} from '../src/smart/smartSecurityFx3D';

const COMPILE_CTX = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function findCameraRigLedY(root: THREE.Object3D): number {
  let found = Number.NaN;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.renderOrder === 8 && o.position.y > 1.5) found = o.position.y;
  });
  return found;
}

function findCameraRigHitY(root: THREE.Object3D): number {
  let found = Number.NaN;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.renderOrder === 0 && o.layers.isEnabled(2) && o.position.y > 1.5) found = o.position.y;
  });
  return found;
}

function findCameraRigFovApexY(root: THREE.Object3D): number {
  let apexY = Number.NaN;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh && o.renderOrder === 8 && o.layers.isEnabled(2) && o.position.y < 1.0) {
      const pos = o.geometry.getAttribute('position');
      if (pos && pos.count > 0) apexY = o.position.y + pos.getY(0);
    }
  });
  return apexY;
}

describe('Issue #746: 全部摄像头贴墙顶/吊顶（零 2.05/2.25m 低挂、零旧白圆柱占位）', () => {
  it('110㎡ 首页样板：玄关与客厅摄像头全部落盘为实体 smart_camera，俯视 0mm 齐平 2680mm 渲染墙顶、第一人称 0mm 贴 2665mm 边吊且零白圆柱占位', () => {
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const smartState = deriveSmartHomeState(compiled110, 'home');
    const wallTopM = RENDERED_FULL_WALL_MAX_HEIGHT_MM / 1000;

    // Exact 2 physical cameras in expected order ([cam_entry_D_ENTRY, cam_living]), ZERO duplicate phantoms
    expect(smartState.security.cameras.map((c) => c.id)).toEqual(['cam_entry_D_ENTRY', 'cam_living']);
    for (const cam of smartState.security.cameras) {
      expect(cam.itemId).toBe(cam.id);
      const item = compiled110.resolvedItems.find((r) => r.spec.id === cam.itemId)!;
      expect(item).toBeDefined();
      expect(item.asset.id).toBe('smart_camera');
      expect(item.elevationMm).toBe(RENDERED_FULL_WALL_MAX_HEIGHT_MM);
      expect(isCeilingFlushItem(item)).toBe(true);
      expect(resolveCeilingMountElevationMm(compiled110, item, false)).toBe(RENDERED_FULL_WALL_MAX_HEIGHT_MM);
      expect(resolveCeilingMountElevationMm(compiled110, item, true)).toBe(FIRST_PERSON_CEILING_UNDERSIDE_MM);
    }

    const mats = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled110, mats, { glbOverrides: {}, mepGlbOverrides: {} });
    const fx = createSmartEffectsController(compiled110, { heroMode: false });
    try {
      fx.update(smartState, 0.016, 1.0, 'night', new Set(), undefined, false);

      for (const cam of smartState.security.cameras) {
        const host = built.itemGroups.get(cam.itemId!)!.group;
        expect(host.position.y).toBeCloseTo(wallTopM, 4);

        const rig = fx.getDeviceObject('camera', cam.id)!;
        expect(rig).toBeDefined();
        // Item-backed camera NEVER creates legacy fallback podMount
        expect(rig.getObjectByName(`sec_cam_pod_${cam.id}`)).toBeUndefined();
        expect(findCameraRigHitY(rig)).toBeCloseTo(wallTopM - SMART_CAMERA_LENS_DROP_M, 3);
        expect(findCameraRigLedY(rig)).toBeCloseTo(wallTopM - SMART_CAMERA_LED_DROP_M, 3);
        expect(findCameraRigFovApexY(rig)).toBeCloseTo(wallTopM - SMART_CAMERA_LENS_DROP_M, 3);
      }

      // First-Person ceiling mode: physical hosts + FX hit/LED/FOV apex ALL snap 0mm flush to 2665mm soffit!
      built.setFirstPersonCeilingMode?.(true);
      fx.setFirstPersonCeilingMode?.(true);
      fx.update(smartState, 0.016, 1.016, 'night', new Set(), undefined, false);
      for (const cam of smartState.security.cameras) {
        const host = built.itemGroups.get(cam.itemId!)!.group;
        const fpYM = FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000;
        expect(host.position.y).toBeCloseTo(fpYM, 4);
        const rig = fx.getDeviceObject('camera', cam.id)!;
        expect(findCameraRigHitY(rig)).toBeCloseTo(fpYM - SMART_CAMERA_LENS_DROP_M, 3);
        expect(findCameraRigLedY(rig)).toBeCloseTo(fpYM - SMART_CAMERA_LED_DROP_M, 3);
        expect(findCameraRigFovApexY(rig)).toBeCloseTo(fpYM - SMART_CAMERA_LENS_DROP_M, 3);
      }

      // Exit FP mode -> cleanly restores to 2680mm rendered wall top!
      built.setFirstPersonCeilingMode?.(false);
      fx.setFirstPersonCeilingMode?.(false);
      fx.update(smartState, 0.016, 1.032, 'night', new Set(), undefined, false);
      for (const cam of smartState.security.cameras) {
        const host = built.itemGroups.get(cam.itemId!)!.group;
        expect(host.position.y).toBeCloseTo(wallTopM, 4);
        const rig = fx.getDeviceObject('camera', cam.id)!;
        expect(findCameraRigHitY(rig)).toBeCloseTo(wallTopM - SMART_CAMERA_LENS_DROP_M, 3);
      }
    } finally {
      fx.dispose();
      built.disposeDynamicMaterials();
      mats.dispose();
    }
  });

  it('180㎡ 双车位别墅：garage_cam_1、玄关与客厅 3 台摄像头全为实体 smart_camera，俯视 0mm 齐平 2680mm 渲染墙顶、第一人称贴 2665mm 吊顶', () => {
    const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, COMPILE_CTX);
    const smartState = deriveSmartHomeState(compiled180, 'home');

    expect(smartState.security.cameras.map((c) => c.itemId)).toEqual(['garage_cam_1', 'cam_entry_D_ENTRY', 'cam_living']);
    for (const cam of smartState.security.cameras) {
      const item = compiled180.resolvedItems.find((r) => r.spec.id === cam.itemId)!;
      expect(item).toBeDefined();
      expect(item.asset.id).toBe('smart_camera');
      expect(item.elevationMm).toBe(RENDERED_FULL_WALL_MAX_HEIGHT_MM);
      expect(isCeilingFlushItem(item)).toBe(true);
      expect(resolveCeilingMountElevationMm(compiled180, item, true)).toBe(FIRST_PERSON_CEILING_UNDERSIDE_MM);
    }

    const mats = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled180, mats, { glbOverrides: {}, mepGlbOverrides: {} });
    const fx = createSmartEffectsController(compiled180, { heroMode: false });
    try {
      fx.update(smartState, 0.016, 1.0, 'night', new Set(), undefined, false);
      built.setFirstPersonCeilingMode?.(true);
      fx.setFirstPersonCeilingMode?.(true);
      fx.update(smartState, 0.016, 1.016, 'night', new Set(), undefined, false);

      for (const cam of smartState.security.cameras) {
        const host = built.itemGroups.get(cam.itemId!)!.group;
        expect(host.position.y).toBeCloseTo(FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000, 4);
        const rig = fx.getDeviceObject('camera', cam.id)!;
        expect(rig.getObjectByName(`sec_cam_pod_${cam.id}`)).toBeUndefined();
        expect(findCameraRigFovApexY(rig)).toBeCloseTo(FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000 - SMART_CAMERA_LENS_DROP_M, 3);
      }
    } finally {
      fx.dispose();
      built.disposeDynamicMaterials();
      mats.dispose();
    }
  });

  it('无 itemId 兜底摄像头（任意自定义户型 / compact_preset_1br）：根除 2.05/2.25m 低挂与白色三圆柱，动态贴墙顶/吊顶且随 FP 升降', () => {
    const compiledCompact = compileFloorPlan(COMPACT_PRESET_APT_PLAN, COMPILE_CTX);
    const smartState = deriveSmartHomeState(compiledCompact, 'home');
    expect(smartState.security.cameras.length).toBeGreaterThanOrEqual(2);
    expect(smartState.security.cameras.every((c) => !c.itemId)).toBe(true);

    const fx = createSmartEffectsController(compiledCompact, { heroMode: false });
    try {
      fx.update(smartState, 0.016, 1.0, 'night', new Set(), undefined, false);

      for (const cam of smartState.security.cameras) {
        const expectedWallTopM = resolveRoomWallTopElevationMm(compiledCompact, cam.roomId, cam.positionMm[0], cam.positionMm[1], false) / 1000;
        expect(expectedWallTopM).toBeCloseTo(RENDERED_FULL_WALL_MAX_HEIGHT_MM / 1000, 3);

        const rig = fx.getDeviceObject('camera', cam.id)!;
        const podMount = rig.getObjectByName(`sec_cam_pod_${cam.id}`)!;
        expect(podMount).toBeDefined();
        expect(podMount.position.y).toBeCloseTo(expectedWallTopM, 4);
        expect(findCameraRigHitY(rig)).toBeCloseTo(expectedWallTopM - SMART_CAMERA_LENS_DROP_M, 3);
        expect(findCameraRigLedY(rig)).toBeCloseTo(expectedWallTopM - SMART_CAMERA_LED_DROP_M, 3);
        expect(findCameraRigFovApexY(rig)).toBeCloseTo(expectedWallTopM - SMART_CAMERA_LENS_DROP_M, 3);

        // Verify fallback geometry sits strictly flush under wall top (max.y === expectedWallTopM, height ≈ 64mm) & ZERO legacy white (0xf1eee9)
        podMount.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(podMount);
        expect(box.max.y).toBeCloseTo(expectedWallTopM, 3);
        expect(box.min.y).toBeCloseTo(expectedWallTopM - 0.064, 2);

        const ledMeshes: THREE.Mesh[] = [];
        rig.traverse((o) => {
          if (o instanceof THREE.Mesh && o.renderOrder === 8 && o.position.y > 1.5) ledMeshes.push(o);
        });
        expect(ledMeshes[0]?.position.z).toBeCloseTo(SMART_CAMERA_LED_Z_M, 4);

        podMount.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const matsArr = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of matsArr) {
            if (m instanceof THREE.MeshStandardMaterial) {
              expect(m.color.getHex()).not.toBe(0xf1eee9);
            }
          }
        });
      }

      // First-Person ceiling mode: fallback podMount + hit + LED + FOV apex ALL shift cleanly to FP ceiling!
      fx.setFirstPersonCeilingMode?.(true);
      fx.update(smartState, 0.016, 1.016, 'night', new Set(), undefined, false);
      for (const cam of smartState.security.cameras) {
        const expectedFpM = getFirstPersonCeilingHeightAtM(compiledCompact, cam.positionMm[0] / 1000, cam.positionMm[1] / 1000);
        const rig = fx.getDeviceObject('camera', cam.id)!;
        const podMount = rig.getObjectByName(`sec_cam_pod_${cam.id}`)!;
        expect(podMount.position.y).toBeCloseTo(expectedFpM, 4);
        expect(findCameraRigHitY(rig)).toBeCloseTo(expectedFpM - SMART_CAMERA_LENS_DROP_M, 3);
        expect(findCameraRigLedY(rig)).toBeCloseTo(expectedFpM - SMART_CAMERA_LED_DROP_M, 3);
        expect(findCameraRigFovApexY(rig)).toBeCloseTo(expectedFpM - SMART_CAMERA_LENS_DROP_M, 3);
      }

      // Wet-area fallback room resolves wetAreaCeilingHeight (2400mm), NEVER 2.05/2.25m
      const bathRoom = compiledCompact.spec.rooms.find((r) => r.type === 'bathroom')!;
      const bathMetric = compiledCompact.roomMetrics.find((m) => m.id === bathRoom.id)!;
      expect(resolveRoomWallTopElevationMm(compiledCompact, bathRoom.id, bathMetric.centroidMm[0], bathMetric.centroidMm[1], false)).toBe(2400);
    } finally {
      fx.dispose();
    }
  });

  it('r2 回归：启用 createSmartFxUnifiedBatcher（cutWallIds 为空）后，无 itemId 兜底摄像头 podMount/Body 与 ledMount 绝不被静态合批冻结在旧标高（零机身/镜头分裂）', () => {
    const compiledCompact = compileFloorPlan(COMPACT_PRESET_APT_PLAN, COMPILE_CTX);
    const smartState = deriveSmartHomeState(compiledCompact, 'home');
    const fx = createSmartEffectsController(compiledCompact, { heroMode: false });

    const bodyGeo = new THREE.CylinderGeometry(0.052, 0.044, 0.064, 12);
    bodyGeo.translate(0, -0.032, 0);
    const bodyMat = new THREE.MeshStandardMaterial({ name: 'Atlas_Opaque', color: 0x2a2e36, roughness: 0.35, metalness: 0.72 });
    const lensGeo = new THREE.SphereGeometry(0.012, 8, 8);
    lensGeo.translate(0, -SMART_CAMERA_LENS_DROP_M, 0.021);
    const lensMat = new THREE.MeshPhysicalMaterial({ name: 'Optical_Lens_Glass', color: 0x0b1a36, transparent: true, opacity: 0.92 });

    try {
      // 1. 俯视模式首帧触发完整 smartUnifiedBatcher.sync(true)
      fx.update(smartState, 0.016, 1.0, 'night', new Set(), undefined, false);

      const livingCam = smartState.security.cameras.find((c) => c.id === 'cam_living')!;
      expect(livingCam).toBeDefined();
      const rig = fx.getDeviceObject('camera', livingCam.id)!;
      const podMount = rig.getObjectByName(`sec_cam_pod_${livingCam.id}`)!;
      const ledMount = rig.getObjectByName(`sec_cam_led_${livingCam.id}`)!;
      expect(podMount.userData.dynamicTransform).toBe(true);
      expect(ledMount.userData.dynamicTransform).toBe(true);

      // 模拟浏览器异步加载 smart_camera.glb（不透明 Body + 透明 Optical_Lens_Glass）并再跑一帧 unified batcher
      const mockGlb = new THREE.Group();
      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.name = 'Camera_Body_Opaque';
      const lensMesh = new THREE.Mesh(lensGeo, lensMat);
      lensMesh.name = 'Optical_Lens_Glass';
      mockGlb.add(bodyMesh, lensMesh);
      podMount.clear();
      podMount.add(mockGlb);
      podMount.updateMatrixWorld(true);

      fx.update(smartState, 0.016, 1.016, 'night', new Set(), undefined, false);

      // 关键断言：Body、Lens、LED 均留在 Layer 0，绝不被 fx_unified_render_batch 挪走至 Layer 2 并烘焙到 2.680m！
      expect((bodyMesh.layers.mask & 1) !== 0).toBe(true);
      expect((lensMesh.layers.mask & 1) !== 0).toBe(true);
      const ledMesh = ledMount.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)!;
      expect((ledMesh.layers.mask & 1) !== 0).toBe(true);

      // 2. 切入第一人称吊顶模式：机身与镜头必须一体同步抬升至吊顶（compact 客厅内凹灯槽 2.785m），零分裂！
      const expectedFpM = getFirstPersonCeilingHeightAtM(compiledCompact, livingCam.positionMm[0] / 1000, livingCam.positionMm[1] / 1000);
      expect(expectedFpM).toBeGreaterThan(2.75); // 确认命中内凹吊顶 2.785m，重现 r1 实测场景
      fx.setFirstPersonCeilingMode?.(true);
      fx.update(smartState, 0.016, 1.032, 'night', new Set(), undefined, false);

      expect((bodyMesh.layers.mask & 1) !== 0).toBe(true);
      expect((ledMesh.layers.mask & 1) !== 0).toBe(true);
      const bodyWorldBox = new THREE.Box3().setFromObject(bodyMesh);
      const lensWorldBox = new THREE.Box3().setFromObject(lensMesh);
      const ledWorldPos = new THREE.Vector3();
      ledMesh.getWorldPosition(ledWorldPos);
      expect(bodyWorldBox.max.y).toBeCloseTo(expectedFpM, 3);
      expect(bodyWorldBox.min.y).toBeCloseTo(expectedFpM - 0.064, 3);
      expect((lensWorldBox.min.y + lensWorldBox.max.y) * 0.5).toBeCloseTo(expectedFpM - SMART_CAMERA_LENS_DROP_M, 3);
      expect(ledWorldPos.y).toBeCloseTo(expectedFpM - SMART_CAMERA_LED_DROP_M, 3);

      // 3. 退出第一人称模式：机身、镜头与 LED 一体同步回落至 2.680m 渲染墙顶
      const wallTopM = RENDERED_FULL_WALL_MAX_HEIGHT_MM / 1000;
      fx.setFirstPersonCeilingMode?.(false);
      fx.update(smartState, 0.016, 1.048, 'night', new Set(), undefined, false);
      const bodyBackBox = new THREE.Box3().setFromObject(bodyMesh);
      expect(bodyBackBox.max.y).toBeCloseTo(wallTopM, 3);
      expect((bodyMesh.layers.mask & 1) !== 0).toBe(true);
    } finally {
      fx.dispose();
      bodyGeo.dispose();
      lensGeo.dispose();
      bodyMat.dispose();
      lensMat.dispose();
    }
  });
});

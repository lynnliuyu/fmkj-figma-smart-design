import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  buildThreeFloorPlan,
  compileFloorPlan,
  computeVehicleOpacityFromDriveProgress,
} from '../src/core/sceneCompiler';
import {
  applyGarageDoorOpenFraction,
  computeGarageDoorBottomEdgeYM,
  computeGarageDoorClearanceFraction,
  type GarageDoorKinematics,
} from '../src/core/wallBuilder';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import { clampShowcaseDragPosition } from '../src/viewer/DeviceShowcaseModal';

describe('Issue #443 boss four refinements', () => {
  it('1) clamps draggable showcase modal safely inside viewport bounds on desktop and small viewports', () => {
    expect(clampShowcaseDragPosition(-120, -40, 284, 340, 1440, 900)).toEqual({
      x: 10,
      y: 10,
    });

    expect(clampShowcaseDragPosition(1400, 880, 284, 340, 1440, 900)).toEqual({
      x: 1440 - 284 - 10,
      y: 900 - 340 - 10,
    });

    expect(clampShowcaseDragPosition(254, 68, 284, 340, 1440, 900)).toEqual({
      x: 254,
      y: 68,
    });

    expect(clampShowcaseDragPosition(50, 90, 380, 500, 390, 844)).toEqual({
      x: 10,
      y: 90,
    });
  });

  it('2) delivers continuous L-shaped 180m2 villa kitchen and 110m2 kitchen with unified 600mm depth, 860mm countertop elevation, and zero spatial collisions', () => {
    const villaCompiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    expect(villaCompiled.issues).toEqual([]);

    const expectedVillaKitchenIds = [
      'kitchen_fridge',
      'kitchen_tall',
      'kitchen_stove',
      'kitchen_hood',
      'kitchen_base_w_corner',
      'kitchen_wall_w_s',
      'kitchen_base_s_corner',
      'kitchen_sink',
      'kitchen_base_s_east',
    ];
    for (const id of expectedVillaKitchenIds) {
      expect(villaCompiled.resolvedItems.some((item) => item.spec.id === id)).toBe(true);
    }

    const villaBaseModules = villaCompiled.resolvedItems.filter((item) =>
      [
        'kitchen_stove',
        'kitchen_base_w_corner',
        'kitchen_base_s_corner',
        'kitchen_sink',
        'kitchen_base_s_east',
      ].includes(item.spec.id)
    );
    expect(villaBaseModules).toHaveLength(5);
    for (const mod of villaBaseModules) {
      expect(mod.size.depth).toBe(600);
      expect(mod.size.height).toBe(860);
    }

    const refCompiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    expect(refCompiled.issues).toEqual([]);
    const refBaseModules = refCompiled.resolvedItems.filter((item) =>
      ['kit_base_n', 'kit_sink', 'kit_base_s_l', 'kit_stove', 'kit_base_s_r'].includes(
        item.spec.id
      )
    );
    expect(refBaseModules).toHaveLength(5);
    for (const mod of refBaseModules) {
      expect(mod.size.depth).toBe(600);
      expect(mod.size.height).toBe(860);
    }

    // Verify kitchen stove/sink/base preserve stoneCounter + applianceGunmetal + windowFrame materials in built 3D scene
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(villaCompiled, materials);
      const stoveGroup = built.itemGroups.get('kitchen_stove')!.group;
      const usedMats = new Set<THREE.Material>();
      stoveGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
          usedMats.add(obj.material);
        }
      });
      expect(usedMats.has(materials.get('stoneCounter'))).toBe(true);
      expect(usedMats.has(materials.get('applianceGunmetal'))).toBe(true);
      expect(usedMats.has(materials.get('windowFrame'))).toBe(true);
      expect(usedMats.has(materials.get('cabinetKitchen'))).toBe(true);
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('3) uses concealed lintel roller box with zero protruding overhead tracks, vertical slat stowage <= 2.8m, and preserves #430 clearance kinematics', () => {
    const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled, materials);
      built.root.updateMatrixWorld(true);

      expect(built.architecture.group.getObjectByName('garage_overhead_track_OP_GARAGE_l')).toBeUndefined();
      expect(built.architecture.group.getObjectByName('garage_overhead_track_OP_GARAGE_r')).toBeUndefined();
      expect(built.architecture.group.getObjectByName('garage_drive_rail_OP_GARAGE')).toBeUndefined();
      expect(built.architecture.group.getObjectByName('garage_drive_motor_OP_GARAGE')).toBeUndefined();

      const rollerBox = built.architecture.group.getObjectByName('garage_roller_box_OP_GARAGE');
      expect(rollerBox).toBeDefined();
      const boxBounds = new THREE.Box3().setFromObject(rollerBox!);
      // Strictly inside 2.8m wall height and compact depth (<= 0.3m)
      expect(boxBounds.max.y).toBeLessThanOrEqual(2.55);
      expect(boxBounds.max.z - boxBounds.min.z).toBeLessThanOrEqual(0.25);

      const pivot = built.architecture.group.getObjectByName('opening_pivot_OP_GARAGE')!;
      const kin = pivot.userData.garageKinematics as GarageDoorKinematics;
      const sections = pivot.userData.garageSections as THREE.Group[];

      // #430 clearance kinematics still accurately clears 1.44m Tesla + 80mm margin
      const reqFrac = computeGarageDoorClearanceFraction(kin, 1.44, 0.08);
      expect(reqFrac).toBeGreaterThan(0.5);
      expect(reqFrac).toBeLessThan(0.95);
      expect(computeGarageDoorBottomEdgeYM(kin, reqFrac)).toBeGreaterThanOrEqual(1.519);

      // Sweeping 0 -> 1 never lifts any visible slat above 2.3m or rotates horizontally
      for (const f of [0, 0.3, 0.6, 0.85, 1]) {
        applyGarageDoorOpenFraction(pivot, f);
        built.root.updateMatrixWorld(true);
        for (const sec of sections) {
          expect(sec.rotation.x).toBe(0);
          if (sec.visible) {
            const sb = new THREE.Box3().setFromObject(sec);
            expect(sb.max.y).toBeLessThanOrEqual(2.26);
          }
        }
      }
      // At 100% open, all slats cleanly stowed inside the lintel roller box
      expect(sections.every((s) => !s.visible)).toBe(true);

      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('4) smoothly fades out departing vehicle after clearing doorway, hides at away, and fades in + restores opaque materials on arrive', () => {
    // Pure helper curve checks
    expect(computeVehicleOpacityFromDriveProgress(0, 0.72, 'parked_home')).toEqual({
      opacity: 1,
      visible: true,
    });
    expect(computeVehicleOpacityFromDriveProgress(0.65, 0.72, 'departing')).toEqual({
      opacity: 1,
      visible: true,
    });
    const midFade = computeVehicleOpacityFromDriveProgress(0.86, 0.72, 'departing');
    expect(midFade.visible).toBe(true);
    expect(midFade.opacity).toBeGreaterThan(0.05);
    expect(midFade.opacity).toBeLessThan(0.9);
    expect(computeVehicleOpacityFromDriveProgress(1, 0.72, 'away')).toEqual({
      opacity: 0,
      visible: false,
    });

    // End-to-end engine + 3D simulation: depart -> door opens -> car exits -> door closes -> car fades & vanishes -> arrive -> fades in -> opaque parked_home
    const engine = new FloorPlanStudioEngine({ initialPlan: VILLA_GARAGE_180_PLAN });
    const compiled = engine.getSnapshot().compiled;
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled, materials);
      const car1Holder = built.itemGroups.get('car_bay_1')!.group;
      const car2Holder = built.itemGroups.get('car_bay_2')!.group;
      const car1Id = engine.getSnapshot().smartState.vehicles.find((v) => v.itemId === 'car_bay_1')!.id;

      const stepFrame = (dt = 0.05) => {
        const st = engine.getSnapshot().smartState;
        const openMap = new Map<string, boolean | number>();
        for (const gd of st.garageDoors) openMap.set(gd.openingId, gd.openPercent / 100);
        built.syncOpeningStates(openMap, 0.25);
        for (const gd of st.garageDoors) {
          engine.reportGarageDoorPhysicalOpenPercent(
            gd.openingId,
            built.getGarageDoorActualOpenFraction(gd.openingId) * 100
          );
        }
        built.syncVehicleStates(st.vehicles, dt, false);
        engine.reportVehicleDoorwayStatuses(built.getVehicleDoorwayStatuses());
      };

      // Trigger depart
      engine.applyAuthoritativeCommands([{ type: 'vehicle.depart', id: car1Id }]);
      let sawPartialFade = false;
      for (let i = 0; i < 240; i++) {
        stepFrame(0.05);
        const op = car1Holder.userData.vehicleOpacity as number;
        if (op > 0.05 && op < 0.9) sawPartialFade = true;
        const curV = engine.getSnapshot().smartState.vehicles.find((v) => v.itemId === 'car_bay_1')!;
        if (curV.presence === 'away' && built.getGarageDoorActualOpenFraction('OP_GARAGE') <= 0.01) {
          break;
        }
      }
      expect(sawPartialFade).toBe(true);
      expect(
        engine.getSnapshot().smartState.vehicles.find((v) => v.itemId === 'car_bay_1')!.presence
      ).toBe('away');
      expect(car1Holder.visible).toBe(false);
      expect(car1Holder.userData.vehicleOpacity).toBe(0);
      expect(built.getGarageDoorActualOpenFraction('OP_GARAGE')).toBeLessThanOrEqual(0.02);
      // Car 2 stayed completely visible & opaque (zero shared-material bleed!)
      expect(car2Holder.visible).toBe(true);
      expect(car2Holder.userData.vehicleOpacity).toBe(1);

      // Trigger arrive: fades back in and restores crisp opaque materials (transparent=false, depthWrite=true, opacity=1)
      engine.applyAuthoritativeCommands([{ type: 'vehicle.arrive', id: car1Id }]);
      let sawFadeIn = false;
      for (let i = 0; i < 240; i++) {
        stepFrame(0.05);
        const op = car1Holder.userData.vehicleOpacity as number;
        if (car1Holder.visible && op > 0.05 && op < 0.9) sawFadeIn = true;
        const curV = engine.getSnapshot().smartState.vehicles.find((v) => v.itemId === 'car_bay_1')!;
        if (
          curV.presence === 'parked_home' &&
          built.getGarageDoorActualOpenFraction('OP_GARAGE') <= 0.01
        ) {
          break;
        }
      }
      expect(sawFadeIn).toBe(true);
      expect(
        engine.getSnapshot().smartState.vehicles.find((v) => v.itemId === 'car_bay_1')!.presence
      ).toBe('parked_home');
      expect(car1Holder.visible).toBe(true);
      expect(car1Holder.userData.vehicleOpacity).toBe(1);

      // Verify opaque body material restored cleanly (depthWrite=true, transparent=false, opacity=1)
      let checkedOpaqueBody = false;
      car1Holder.children[0].traverse((obj) => {
        if (obj instanceof THREE.Mesh && !Array.isArray(obj.material)) {
          const m = obj.material;
          if (m.userData.__origTransparent === false) {
            expect(m.transparent).toBe(false);
            expect(m.depthWrite).toBe(true);
            expect(m.opacity).toBe(1);
            checkedOpaqueBody = true;
          }
        }
      });
      expect(checkedOpaqueBody).toBe(true);

      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });
});

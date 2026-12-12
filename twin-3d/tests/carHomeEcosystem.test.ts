import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  buildThreeFloorPlan,
  compileFloorPlan,
  resolveVehicleInwardNormal2D,
} from '../src/core/sceneCompiler';
import { getWallGeometry } from '../src/core/placementSolver';
import { parseFloorPlanJson } from '../src/core/schema';
import type { FloorPlanSpec, RoomSpec, StudioTheme } from '../src/core/types';
import {
  applyGarageDoorOpenFraction,
  computeGarageDoorBottomEdgeYM,
  computeGarageDoorClearanceFraction,
  computeGarageDoorClearanceVolumeBox3,
  resolveGarageDoorOrientation,
  resolveRoomFloorRole,
  type FloorMaterialRole,
  type GarageDoorKinematics,
} from '../src/core/wallBuilder';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import {
  haStateToTwinMessages,
  mapEeveeAreaTypeToRoomType,
  parseEeveeInboundMessage,
  resolveEeveeDeviceSpec,
  twinIntentToHaServiceCalls,
} from '../src/eevee';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import { applyEeveeCommand, evaluateVehiclePreconditionSafety } from '../src/smart/eeveeBridge';
import type { EeveeOutboundMessage } from '../src/eevee/protocol';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import {
  createCabinThermalFilamentShaderMaterial,
  createCarHomeFxController,
  createEvEnergyFlowShaderMaterial,
  createHeadlampConeShaderMaterial,
  createLaserGuideLineShaderMaterial,
} from '../src/smart/vehicleFxShaders';

function createMockCanvasContext(): CanvasRenderingContext2D {
  const noopGrad = { addColorStop: vi.fn() };
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    createLinearGradient: vi.fn(() => noopGrad),
    createRadialGradient: vi.fn(() => noopGrad),
  } as unknown as CanvasRenderingContext2D;
}

describe('Issue #428: Car-Home-Human 3D Ecosystem & 180㎡ Dual-Garage Villa', () => {
  const ALL_THEMES: StudioTheme[] = ['night', 'mist', 'sunny', 'sunset'];
  const NEW_FLOOR_ROLES: FloorMaterialRole[] = ['floorGarage', 'floorDeck', 'floorPorch'];

  it('dispatches all 6 new room types to exact solid PBR floor roles and keeps them strictly opaque across all 4 themes and translucent blends', () => {
    const poly: Array<[number, number]> = [
      [0, 0],
      [3000, 0],
      [3000, 3000],
      [0, 3000],
    ];
    const cases: Array<[RoomSpec['type'], FloorMaterialRole]> = [
      ['garage', 'floorGarage'],
      ['terrace', 'floorDeck'],
      ['porch', 'floorPorch'],
      ['laundry', 'floorWet'],
      ['utility', 'floorWet'],
      ['closet', 'floorWood'],
    ];

    for (const [type, expected] of cases) {
      expect(
        resolveRoomFloorRole({ id: `r_${type}`, name: type, type, polygon: poly }),
        `resolveRoomFloorRole(${type})`
      ).toBe(expected);
    }

    // Verify Russian/Chinese Eevee area mapping
    expect(mapEeveeAreaTypeToRoomType('garage', '13. Гараж')).toBe('garage');
    expect(mapEeveeAreaTypeToRoomType('terrace', '15. Веранда')).toBe('terrace');
    expect(mapEeveeAreaTypeToRoomType('porch', '14. Крыльцо')).toBe('porch');
    expect(mapEeveeAreaTypeToRoomType('laundry', '5. Постирочная')).toBe('laundry');
    expect(mapEeveeAreaTypeToRoomType('utility', '7. Котельная')).toBe('utility');
    expect(mapEeveeAreaTypeToRoomType('closet', '11. Гардероб')).toBe('closet');
    expect(mapEeveeAreaTypeToRoomType('other', 'Гараж')).toBe('garage');
    expect(mapEeveeAreaTypeToRoomType('other', 'Веранда')).toBe('terrace');
    expect(mapEeveeAreaTypeToRoomType('other', 'Котельная')).toBe('utility');

    // Verify hard opacity invariant across all 4 themes & translucent blends
    const materials = createWhiteModelMaterials('night');
    try {
      for (const theme of ALL_THEMES) {
        materials.setTheme(theme);
        for (const blend of [0, 0.25, 0.5, 0.75, 1]) {
          materials.setTranslucentBlend?.(blend);
          for (const role of NEW_FLOOR_ROLES) {
            const mat = materials.get(role) as THREE.MeshStandardMaterial;
            expect(mat.transparent, `${theme} blend=${blend} ${role} transparent`).toBe(false);
            expect(mat.opacity, `${theme} blend=${blend} ${role} opacity`).toBe(1);
            expect(mat.depthWrite, `${theme} blend=${blend} ${role} depthWrite`).toBe(true);
          }
        }
        materials.setTranslucentMode(true);
        for (const role of NEW_FLOOR_ROLES) {
          const mat = materials.get(role) as THREE.MeshStandardMaterial;
          expect(mat.transparent).toBe(false);
          expect(mat.opacity).toBe(1);
          expect(mat.depthWrite).toBe(true);
        }
        materials.setTranslucentMode(false);
      }
    } finally {
      materials.dispose();
    }
  });

  it('generates and cleanly disposes all 9 new procedural PBR textures for floorGarage, floorDeck, and floorPorch', () => {
    const mockCtx = createMockCanvasContext();
    const origDocument = globalThis.document;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: {
        createElement: vi.fn(() => ({
          width: 0,
          height: 0,
          getContext: () => mockCtx,
        })),
      },
    });

    try {
      const materials = createWhiteModelMaterials('night');
      const spies: Array<ReturnType<typeof vi.spyOn>> = [];

      for (const role of NEW_FLOOR_ROLES) {
        const mat = materials.get(role) as THREE.MeshStandardMaterial;
        expect(mat.map).toBeInstanceOf(THREE.CanvasTexture);
        expect(mat.roughnessMap).toBeInstanceOf(THREE.CanvasTexture);
        expect(mat.bumpMap).toBeInstanceOf(THREE.CanvasTexture);
        expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
        expect(mat.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);
        expect(mat.bumpMap!.colorSpace).toBe(THREE.NoColorSpace);
        for (const tex of [mat.map!, mat.roughnessMap!, mat.bumpMap!]) {
          expect(tex.wrapS).toBe(THREE.RepeatWrapping);
          expect(tex.wrapT).toBe(THREE.RepeatWrapping);
          expect(tex.anisotropy).toBe(8);
          spies.push(vi.spyOn(tex, 'dispose'));
        }
      }

      expect(spies).toHaveLength(9);
      materials.dispose();
      for (const spy of spies) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
    } finally {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: origDocument,
      });
    }
  });

  it('animates 5890mm concealed lintel roller-box garage_door vertically with zero Y-axis swing, zero overhead tracks, and clean stowing', () => {
    const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled, materials);
      built.root.updateMatrixWorld(true);

      // Zero protruding overhead black tracks or suspended ceiling motor box
      expect(built.architecture.group.getObjectByName('garage_overhead_track_OP_GARAGE_l')).toBeUndefined();
      expect(built.architecture.group.getObjectByName('garage_overhead_track_OP_GARAGE_r')).toBeUndefined();
      expect(built.architecture.group.getObjectByName('garage_drive_rail_OP_GARAGE')).toBeUndefined();
      expect(built.architecture.group.getObjectByName('garage_drive_motor_OP_GARAGE')).toBeUndefined();

      const rollerBox = built.architecture.group.getObjectByName('garage_roller_box_OP_GARAGE');
      expect(rollerBox).toBeDefined();
      const rollerBoxBounds = new THREE.Box3().setFromObject(rollerBox!);
      expect(rollerBoxBounds.max.y).toBeLessThanOrEqual(2.8);

      const pivot = built.architecture.group.getObjectByName('opening_pivot_OP_GARAGE');
      expect(pivot).toBeDefined();
      expect(pivot!.userData.openingKind).toBe('garage_door');
      const sections = pivot!.userData.garageSections as THREE.Group[];
      expect(sections).toHaveLength(6);

      const closedBottomY = sections[0].position.y;
      const closedBottomZ = sections[0].position.z;

      // Step through 25%, 50%, 75%, 100% open fractions
      for (const frac of [0.25, 0.5, 0.75, 1]) {
        applyGarageDoorOpenFraction(pivot!, frac);
        // Never rotates around Y or X axis (strictly vertical concealed lintel roll-up)
        expect(pivot!.rotation.y).toBe(0);
        for (const sec of sections) {
          expect(sec.rotation.x).toBe(0);
          expect(Math.abs(sec.position.z - closedBottomZ)).toBeLessThan(0.01);
        }
      }

      // At 100% open: all sections lifted and cleanly stowed inside the lintel roller box
      expect(sections[0].position.y).toBeGreaterThan(closedBottomY + 1.5);
      expect(sections.every((sec) => !sec.visible)).toBe(true);

      // Verify syncOpeningStates smoothly interpolates garage_door without rotating Y
      const openingMap = new Map<string, boolean | number>([['OP_GARAGE', 0]]);
      let steps = 0;
      while (built.syncOpeningStates(openingMap, 0.35) && steps < 40) {
        expect(pivot!.rotation.y).toBe(0);
        steps += 1;
      }
      expect(pivot!.userData.openFraction).toBeCloseTo(0, 2);
      expect(sections[0].position.y).toBeCloseTo(closedBottomY, 2);
      expect(sections.every((sec) => sec.visible)).toBe(true);

      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('upgrades car_sedan, ev_charger_wallbox, alcove bathtub, outdoor terrace furniture, and wall_boiler with exact anchors and wheel rotation', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      const carDef = getAssetDefinition('car_sedan')!;
      const chargerDef = getAssetDefinition('ev_charger_wallbox')!;
      const bathDef = getAssetDefinition('bathtub')!;
      const tableDef = getAssetDefinition('outdoor_dining_table')!;
      const chairDef = getAssetDefinition('outdoor_armchair')!;
      const boilerDef = getAssetDefinition('wall_boiler')!;

      expect(resolveEeveeDeviceSpec('ev-charger').assetId).toBe('ev_charger_wallbox');
      expect(resolveEeveeDeviceSpec('garage-door-ctrl').smartKind).toBe('garage_door');

      const carGroup = carDef.build({
        size: carDef.defaultSize,
        materials,
        params: { bodyColor: '#dde3ec', chargePortSide: 'left' },
      });
      expect(carGroup.userData.wheelMeshes).toHaveLength(4);
      expect(carGroup.userData.headlightMesh).toBeInstanceOf(THREE.Mesh);
      expect(carGroup.userData.taillightMesh).toBeInstanceOf(THREE.Mesh);
      expect(carGroup.userData.chargePortLocal).toBeInstanceOf(THREE.Vector3);

      const chargerGroup = chargerDef.build({ size: chargerDef.defaultSize, materials });
      expect(chargerGroup.userData.cableAnchorLocal).toBeInstanceOf(THREE.Vector3);
      expect(chargerGroup.userData.statusRingMesh).toBeInstanceOf(THREE.Mesh);

      const bathGroup = bathDef.build({
        size: { width: 1850, depth: 860, height: 580 },
        materials,
        params: { style: 'alcove' },
      });
      expect(bathGroup.getObjectByName('bathWaterSurface')).toBeInstanceOf(THREE.Mesh);

      for (const def of [tableDef, chairDef, boilerDef]) {
        const built = def.build({ size: def.defaultSize, materials });
        const box = new THREE.Box3().setFromObject(built);
        expect(box.isEmpty(), `${def.id} non-empty geometry`).toBe(false);
      }

      // Verify syncVehicleStates translates car & rotates all 4 wheels synchronously
      const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const builtScene = buildThreeFloorPlan(compiled, materials);
      // Open garage door first (interlock prevents driving through a closed door)
      applyGarageDoorOpenFraction(
        builtScene.architecture.group.getObjectByName('opening_pivot_OP_GARAGE')!,
        1
      );
      const carHolder = builtScene.itemGroups.get('car_bay_1')!.group;
      const carModel = carHolder.children[0];
      const wheels = carModel.userData.wheelMeshes as THREE.Object3D[];
      const startZ = carHolder.position.z;
      const startWheelRot = wheels[0].rotation.x;

      builtScene.syncVehicleStates(
        [{ itemId: 'car_bay_1', presence: 'departing', headlightsOn: true, cabinPrecondition: 'off' }],
        0.05,
        false
      );
      expect(carHolder.position.z).not.toBeCloseTo(startZ, 4);
      expect(wheels[0].rotation.x).not.toBeCloseTo(startWheelRot, 4);

      builtScene.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('validates all 5 car-home protocol commands, accurate 7kW/11kW power telemetry, closed-door preconditioning, and arrive/depart state machines', () => {
    const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const baseState = deriveSmartHomeState(compiled, 'home');
    expect(baseState.garageDoors).toHaveLength(1);
    expect(baseState.evChargers).toHaveLength(2);
    expect(baseState.vehicles).toHaveLength(2);

    const doorId = baseState.garageDoors[0].id;
    const chargerId = baseState.evChargers[0].id;
    const vehicleId = baseState.vehicles[0].id;
    expect(doorId).toBe('garage_door_OP_GARAGE');
    expect(chargerId).toBe('ev_charger_ev_charger_1');
    expect(vehicleId).toBe('vehicle_car_bay_1');

    // Protocol Zod validation for all 5 new commands
    const parsed = parseEeveeInboundMessage({
      protocol: '1.0',
      kind: 'eevee:state_patch',
      commands: [
        { type: 'garage_door', id: doorId, openPercent: 100 },
        { type: 'ev_charger', id: chargerId, charging: true, powerKw: 11, socPct: 74 },
        { type: 'vehicle.arrive', id: vehicleId },
        { type: 'vehicle.depart', id: vehicleId },
        { type: 'vehicle.precondition', id: vehicleId, mode: 'heating', targetTempC: 24 },
      ],
    });
    expect(parsed.ok).toBe(true);

    // 1. EV charging: 7kW & 11kW exact power accumulation + immediate 0W shutoff
    const baselineW = baseState.totalPowerW;
    const charging7 = applyEeveeCommand(
      baseState,
      { type: 'ev_charger', id: chargerId, charging: true, powerKw: 7 },
      compiled
    );
    expect(charging7.totalPowerW).toBe(baselineW + 7000);

    const charging11 = applyEeveeCommand(
      baseState,
      { type: 'ev_charger', id: chargerId, charging: true, powerKw: 11 },
      compiled
    );
    expect(charging11.totalPowerW).toBe(baselineW + 11000);

    const stopped = applyEeveeCommand(
      charging11,
      { type: 'ev_charger', id: chargerId, charging: false },
      compiled
    );
    expect(stopped.evChargers[0].charging).toBe(false);
    expect(stopped.evChargers[0].powerKw).toBe(0);
    expect(stopped.totalPowerW).toBe(baselineW);

    // 2. Remote cabin preconditioning MUST reject when garage door open > 0% and only succeed at 0%
    const openedDoor84 = applyEeveeCommand(
      baseState,
      { type: 'garage_door', id: doorId, openPercent: 84.24 },
      compiled
    );
    expect(openedDoor84.garageDoors[0].openPercent).toBe(84.24);

    const rejectedAt84 = applyEeveeCommand(
      openedDoor84,
      { type: 'vehicle.precondition', id: vehicleId, mode: 'heating', targetTempC: 24 },
      compiled
    );
    expect(rejectedAt84.garageDoors[0].openPercent).toBe(84.24);
    expect(rejectedAt84.vehicles[0].cabinPrecondition).toBe('off');
    expect(rejectedAt84.lastCommandRejection?.code).toBe('GARAGE_DOOR_OPEN');
    expect(rejectedAt84.lastCommandRejection?.doorOpenPercent).toBe(84.24);

    const closedDoor = applyEeveeCommand(
      openedDoor84,
      { type: 'garage_door', id: doorId, openPercent: 0 },
      compiled
    );
    expect(closedDoor.garageDoors[0].openPercent).toBe(0);

    const preheating = applyEeveeCommand(
      closedDoor,
      { type: 'vehicle.precondition', id: vehicleId, mode: 'heating', targetTempC: 24 },
      compiled
    );
    expect(preheating.garageDoors[0].openPercent).toBe(0);
    expect(
      preheating.security.contacts.find((c) => c.openingId === 'OP_GARAGE')?.open
    ).toBe(false);
    expect(preheating.vehicles[0].cabinPrecondition).toBe('heating');
    expect(preheating.vehicles[0].targetCabinTempC).toBe(24);
    expect(preheating.vehicles[0].headlightsOn).toBe(true);
    expect(preheating.lastCommandRejection).toBeNull();

    // 3. Vehicle depart stops charging (0W), opens garage door, then closing + away scene arms away_armed
    const departing = applyEeveeCommand(
      charging11,
      { type: 'vehicle.depart', id: vehicleId },
      compiled
    );
    expect(departing.evChargers[0].charging).toBe(false);
    expect(departing.evChargers[0].powerKw).toBe(0);
    expect(departing.garageDoors[0].openPercent).toBe(100);
    expect(departing.vehicles[0].presence).toBe('departing');

    const closedAfterDepart = applyEeveeCommand(
      departing,
      { type: 'garage_door', id: doorId, openPercent: 0 },
      compiled
    );
    expect(closedAfterDepart.vehicles[0].presence).toBe('away');
    expect(closedAfterDepart.garageDoors[0].openPercent).toBe(0);

    const armedAway = applyEeveeCommand(
      closedAfterDepart,
      { type: 'scene', sceneId: 'away' },
      compiled
    );
    expect(armedAway.security.armMode).toBe('away_armed');
    expect(armedAway.lights.every((l) => !l.on)).toBe(true);
    expect(armedAway.security.cameras.every((c) => c.on)).toBe(true);

    // 4. Vehicle arrive opens garage door, disarms, unlocks, turns on welcome lights/curtains/AC, then closing door settles parked_home
    const arriving = applyEeveeCommand(
      armedAway,
      { type: 'vehicle.arrive', id: vehicleId },
      compiled
    );
    expect(arriving.garageDoors[0].openPercent).toBe(100);
    expect(arriving.vehicles[0].presence).toBe('arriving');
    expect(arriving.vehicles[0].headlightsOn).toBe(true);
    expect(arriving.security.armMode).toBe('disarmed');
    expect(arriving.security.locks.every((lk) => !lk.locked)).toBe(true);
    expect(arriving.lights.find((l) => l.roomId === 'villa_garage')?.on).toBe(true);
    expect(arriving.lights.find((l) => l.roomId === 'villa_living_dining')?.on).toBe(true);

    const parked = applyEeveeCommand(
      arriving,
      { type: 'garage_door', id: doorId, openPercent: 0 },
      compiled
    );
    expect(parked.vehicles[0].presence).toBe('parked_home');
    expect(parked.garageDoors[0].openPercent).toBe(0);

    // 5. Home Assistant bidirectional translation for garage_door & ev_charger
    const haMsgs = haStateToTwinMessages({
      entity_id: 'cover.villa_garage_door',
      state: 'open',
      attributes: { device_class: 'garage', current_position: 85 },
    });
    expect(haMsgs[0]).toMatchObject({
      kind: 'eevee:state_patch',
      commands: [{ type: 'garage_door', id: 'cover.villa_garage_door', openPercent: 85 }],
    });

    const haCalls = twinIntentToHaServiceCalls({
      protocol: '1.0',
      kind: 'twin:device_intent',
      requestId: 'req_gd',
      timestamp: Date.now(),
      command: { type: 'garage_door', id: 'cover.villa_garage_door', openPercent: 100 },
    });
    expect(haCalls).toEqual([
      {
        domain: 'cover',
        service: 'set_cover_position',
        target: { entity_id: 'cover.villa_garage_door' },
        service_data: { position: 100 },
      },
    ]);
  });

  it('builds AdditiveBlending GLSL vehicle FX shaders cleanly, toggles them with state, and disposes with zero leaks', () => {
    const directShaders = [
      createEvEnergyFlowShaderMaterial(),
      createHeadlampConeShaderMaterial(),
      createLaserGuideLineShaderMaterial(),
      createCabinThermalFilamentShaderMaterial(),
    ];
    for (const sm of directShaders) {
      expect(sm).toBeInstanceOf(THREE.ShaderMaterial);
      expect(sm.transparent).toBe(true);
      expect(sm.depthWrite).toBe(false);
      expect(sm.blending).toBe(THREE.AdditiveBlending);
      sm.dispose();
    }

    const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled, materials);
      const fx = createCarHomeFxController(compiled, built);
      const allShaders = fx.getShaderMaterials();
      expect(allShaders.length).toBeGreaterThan(10);
      for (const sm of allShaders) {
        expect(sm.blending).toBe(THREE.AdditiveBlending);
        expect(sm.depthWrite).toBe(false);
      }

      let state = deriveSmartHomeState(compiled, 'home');
      fx.update(state, 0.016, 1.0);
      const chFx = fx.root.getObjectByName('ev_charging_fx_ev_charger_1')!;
      expect(chFx.visible).toBe(false);

      // Start charging -> energy flow mounts ON and wallbox LED glows emerald
      const baseGpu = fx.getActiveGpuResourceCounts();
      const chargerModel = built.itemGroups.get('ev_charger_1')!.group.children[0];
      const ringMat = chargerModel.userData.statusRingMaterial as THREE.MeshStandardMaterial;
      expect(ringMat.emissive.getHex()).toBe(0x000000);
      expect(ringMat.emissiveIntensity).toBe(0);

      for (let cycle = 0; cycle < 3; cycle++) {
        state = applyEeveeCommand(
          state,
          { type: 'ev_charger', id: 'ev_charger_ev_charger_1', charging: true, powerKw: 11 },
          compiled
        );
        built.syncEvChargerStates(state.evChargers, 1.5 + cycle);
        fx.update(state, 0.016, 2.0 + cycle);
        expect(chFx.visible).toBe(true);
        expect(chFx.children.length).toBeGreaterThan(0);
        const roofBarOn = built.itemGroups
          .get('car_bay_1')!
          .group.getObjectByName('car_roof_charge_bar_car_bay_1');
        expect(roofBarOn).toBeDefined();
        expect(ringMat.emissive.getHex()).toBe(0x22e5a8);
        expect(ringMat.emissiveIntensity).toBeGreaterThan(0.7);
        const activeGpu = fx.getActiveGpuResourceCounts();
        // Issue #501: 实体悬链黑缆 + 沿缆脉冲外鞘 + 枪头 + 桩端护套 + 2 微光环 + 车口微指示条 = +7 geo / +6 mat（共享枪头护套材质，零火星点点）
        expect(activeGpu.geometries).toBe(baseGpu.geometries + 7);
        expect(activeGpu.materials).toBe(baseGpu.materials + 6);

        // Stop charging -> wallbox LED completely extinguished (0x000000, 0) & ALL EV GPU FX (including roofChargeBar) released immediately
        state = applyEeveeCommand(
          state,
          { type: 'ev_charger', id: 'ev_charger_ev_charger_1', charging: false },
          compiled
        );
        built.syncEvChargerStates(state.evChargers, 2.5 + cycle);
        fx.update(state, 0.016, 3.0 + cycle);
        expect(chFx.visible).toBe(false);
        expect(chFx.children.length).toBe(0);
        const roofBarOff = built.itemGroups
          .get('car_bay_1')!
          .group.getObjectByName('car_roof_charge_bar_car_bay_1');
        expect(roofBarOff).toBeUndefined();
        expect(ringMat.emissive.getHex()).toBe(0x000000);
        expect(ringMat.emissiveIntensity).toBe(0);
        expect(fx.getActiveGpuResourceCounts()).toEqual(baseGpu);
      }

      // Precondition heating -> thermal filaments turn ON (door strictly closed 0%)
      state = applyEeveeCommand(
        state,
        { type: 'vehicle.precondition', id: 'vehicle_car_bay_1', mode: 'heating', targetTempC: 24 },
        compiled
      );
      fx.update(state, 0.016, 4.0);
      const carHolder = built.itemGroups.get('car_bay_1')!.group;
      const thermalGroup = carHolder.getObjectByName('car_cabin_thermal_car_bay_1')!;
      expect(thermalGroup.visible).toBe(true);

      // Dispose all shaders cleanly
      const liveShaders = fx.getShaderMaterials();
      const disposeSpies = liveShaders.map((m) => vi.spyOn(m, 'dispose'));
      fx.dispose();
      for (const spy of disposeSpies) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('aligns opening inward normal, garage door overhead tuck direction, and vehicle arrive/depart vector identically on BOTH villa_garage_180 and #427 opposite-winding floorplan', () => {
    // Build #427 villaVision floorplan: south wall runs West->East [0,19350]->[7500,19350] (opposite winding!), swingSide omitted, car_sedan rotationDeg=0 (nose facing south toward door!)
    const plan427: FloorPlanSpec = {
      meta: { id: 'villa_427_contract', name: '#427 对标别墅户型', unit: 'mm' },
      walls: [
        { id: 'north', start: [0, 0], end: [15200, 0], type: 'exterior', thickness: 560 },
        { id: 'west', start: [0, 0], end: [0, 19350], type: 'exterior', thickness: 560 },
        { id: 'garage_south', start: [0, 19350], end: [7500, 19350], type: 'exterior', thickness: 560 },
      ],
      openings: [
        {
          id: 'OP_GARAGE',
          wallId: 'garage_south',
          type: 'garage_door',
          offsetAlongWall: 3835,
          width: 5890,
          height: 2300,
        },
      ],
      rooms: [
        {
          id: 'room_13',
          name: 'Гараж',
          type: 'garage',
          polygon: [
            [560, 12522],
            [7217, 12522],
            [7217, 19073],
            [560, 19073],
          ],
        },
      ],
      items: [
        {
          id: 'car_427_1',
          assetId: 'car_sedan',
          roomId: 'room_13',
          placement: { mode: 'world', position: [2400, 15800], rotationDeg: 0 },
        },
      ],
    };

    const verifyThreeVectors = (plan: FloorPlanSpec, expectedInward: [number, number]) => {
      const compiled = compileFloorPlan(plan, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const materials = createWhiteModelMaterials('night');
      try {
        const built = buildThreeFloorPlan(compiled, materials);
        built.root.updateMatrixWorld(true);

        // Vector 1: opening inward normal (from opening wall normal toward garage interior)
        const garageOpening = compiled.spec.openings.find((o) => o.type === 'garage_door')!;
        const hostWall = compiled.spec.walls.find((w) => w.id === garageOpening.wallId)!;
        const orient = resolveGarageDoorOrientation(
          garageOpening,
          getWallGeometry(hostWall, compiled.standards),
          compiled.spec.rooms,
          compiled.boundsMm
        );
        const vOpening = orient.inwardNormal2D;

        // Vector 2: concealed lintel roller-box interior mount direction from wall centerline (and pure vertical slat roll-up)
        const pivot = built.architecture.group.getObjectByName(`opening_pivot_${garageOpening.id}`)!;
        const rollerBox = built.architecture.group.getObjectByName(`garage_roller_box_${garageOpening.id}`)!;
        const sections = pivot.userData.garageSections as THREE.Group[];
        const topSec = sections[sections.length - 1];
        applyGarageDoorOpenFraction(pivot, 0);
        built.root.updateMatrixWorld(true);
        const pClosed = new THREE.Vector3();
        topSec.getWorldPosition(pClosed);

        applyGarageDoorOpenFraction(pivot, 1);
        built.root.updateMatrixWorld(true);
        const pOpen = new THREE.Vector3();
        topSec.getWorldPosition(pOpen);
        // Pure vertical roll-up into lintel box: zero horizontal ceiling protrusion
        expect(Math.hypot(pOpen.x - pClosed.x, pOpen.z - pClosed.z)).toBeLessThan(0.02);
        expect(topSec.visible).toBe(false);

        const headerObj = built.architecture.group.getObjectByName(`garage_header_${garageOpening.id}`)!;
        const headerWorld = new THREE.Vector3();
        headerObj.getWorldPosition(headerWorld);
        const rollerWorld = new THREE.Vector3();
        rollerBox.getWorldPosition(rollerWorld);
        const boxDx = rollerWorld.x - headerWorld.x;
        const boxDz = rollerWorld.z - headerWorld.z;
        const boxLen = Math.hypot(boxDx, boxDz);
        expect(boxLen).toBeGreaterThan(0.1);
        const vDoorTuck: [number, number] = [boxDx / boxLen, boxDz / boxLen];

        // Vector 3: actual world vehicle arrive displacement (away -> parked_home)
        const carItem = compiled.resolvedItems.find((i) => i.asset.id === 'car_sedan')!;
        const vResolved = resolveVehicleInwardNormal2D(
          compiled,
          carItem.xMm,
          carItem.yMm,
          carItem.rotationRad
        );
        const carHolder = built.itemGroups.get(carItem.spec.id)!.group;
        built.syncVehicleStates(
          [
            {
              itemId: carItem.spec.id,
              presence: 'away',
              headlightsOn: false,
              cabinPrecondition: 'off',
            },
          ],
          0.016,
          true
        );
        const posAway = carHolder.position.clone();

        built.syncVehicleStates(
          [
            {
              itemId: carItem.spec.id,
              presence: 'parked_home',
              headlightsOn: false,
              cabinPrecondition: 'off',
            },
          ],
          0.016,
          true
        );
        const posHome = carHolder.position.clone();

        const arrDx = posHome.x - posAway.x;
        const arrDz = posHome.z - posAway.z;
        const arrLen = Math.hypot(arrDx, arrDz);
        expect(arrLen).toBeGreaterThan(5.0);
        const vVehicleArrive: [number, number] = [arrDx / arrLen, arrDz / arrLen];

        // Assert all 3 vectors strictly agree with expectedInward (dot > 0.999)
        const dot = (a: [number, number], b: [number, number]) => a[0] * b[0] + a[1] * b[1];
        expect(dot(vOpening, expectedInward)).toBeGreaterThan(0.999);
        expect(dot(vDoorTuck, expectedInward)).toBeGreaterThan(0.999);
        expect(dot(vVehicleArrive, expectedInward)).toBeGreaterThan(0.999);
        expect(dot(vResolved, expectedInward)).toBeGreaterThan(0.999);
        expect(dot(vOpening, vDoorTuck)).toBeGreaterThan(0.999);
        expect(dot(vOpening, vVehicleArrive)).toBeGreaterThan(0.999);

        built.disposeDynamicMaterials();
      } finally {
        materials.dispose();
      }
    };

    verifyThreeVectors(VILLA_GARAGE_180_PLAN, [0, -1]);
    verifyThreeVectors(plan427, [0, -1]);
  });

  it('maintains >= 5mm minimum 3D clearance between garage door panels and all overhead tracks/drive mechanism across 0-100% full travel', () => {
    const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled, materials);
      const openingGroup = built.architecture.group.getObjectByName('opening_OP_GARAGE')!;
      const pivot = built.architecture.group.getObjectByName('opening_pivot_OP_GARAGE')!;
      const kin = pivot.userData.garageKinematics as GarageDoorKinematics;
      const sections = pivot.userData.garageSections as THREE.Group[];

      // Full opening travel preserved (never shortened to dodge collision)
      expect(kin.travelM).toBeCloseTo(kin.doorClearHeightM + 0.18, 4);

      const isInsidePivot = (obj: THREE.Object3D): boolean => {
        let p: THREE.Object3D | null = obj;
        while (p) {
          if (p === pivot) return true;
          p = p.parent;
        }
        return false;
      };

      const staticBoxes: THREE.Box3[] = [];
      built.root.updateMatrixWorld(true);
      openingGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !isInsidePivot(obj)) {
          staticBoxes.push(new THREE.Box3().setFromObject(obj));
        }
      });
      expect(staticBoxes.length).toBeGreaterThan(0);

      // Compute exact 3D Euclidean separation distance between two Box3s (negative = penetration)
      const boxSeparationMm = (a: THREE.Box3, b: THREE.Box3): number => {
        const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
        const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
        const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
        if (dx === 0 && dy === 0 && dz === 0) {
          const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
          const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
          const oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
          return -Math.min(ox, oy, oz) * 1000;
        }
        return Math.hypot(dx, dy, dz) * 1000;
      };

      // Check required key fractions AND fine 1% sweep across full 0..100%
      const sampleFractions = [
        0, 0.25, 0.5, 0.75, 0.83, 1.0,
        ...Array.from({ length: 101 }, (_, k) => k / 100),
      ];
      for (const f of sampleFractions) {
        applyGarageDoorOpenFraction(pivot, f);
        built.root.updateMatrixWorld(true);
        let minClearanceMm = Number.POSITIVE_INFINITY;
        for (const sec of sections) {
          if (!sec.visible) continue;
          const secBox = new THREE.Box3().setFromObject(sec);
          for (const stBox of staticBoxes) {
            const sep = boxSeparationMm(secBox, stBox);
            if (sep < minClearanceMm) minClearanceMm = sep;
          }
        }
        if (Number.isFinite(minClearanceMm)) {
          expect(minClearanceMm).toBeGreaterThanOrEqual(5);
        }
      }

      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('enforces closed-door safety gate for vehicle.precondition across 84.24%, 40%, 0%, and physical mid-closing door states with observable UI/protocol rejections', () => {
    const engine = new FloorPlanStudioEngine({ initialPlan: VILLA_GARAGE_180_PLAN });
    const outbound: EeveeOutboundMessage[] = [];
    engine.connectTransport({
      name: 'test-spy',
      connect: () => {},
      send: (msg) => outbound.push(msg),
      disconnect: () => {},
    });

    const compiled = engine.getSnapshot().compiled;
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled, materials);
      const fx = createCarHomeFxController(compiled, built);
      const carHolder = built.itemGroups.get('car_bay_1')!.group;
      const thermalGroup = carHolder.getObjectByName('car_cabin_thermal_car_bay_1')!;

      // Case 1: Door open at 84.24% -> REJECTED with observable notice, protocol event, and ZERO thermal FX
      engine.applyAuthoritativeCommands([
        { type: 'garage_door', id: 'garage_door_OP_GARAGE', openPercent: 84.24 },
      ]);
      outbound.length = 0;
      engine.dispatchUserIntent({
        type: 'vehicle.precondition',
        id: 'vehicle_car_bay_1',
        mode: 'heating',
        targetTempC: 24,
      });
      let snap = engine.getSnapshot();
      expect(snap.smartState.vehicles[0].cabinPrecondition).toBe('off');
      expect(snap.smartState.garageDoors[0].openPercent).toBe(84.24);
      expect(snap.smartState.lastCommandRejection?.code).toBe('GARAGE_DOOR_OPEN');
      expect(snap.smartState.lastCommandRejection?.doorOpenPercent).toBe(84.24);
      expect(snap.lastCommandNotice?.type).toBe('error');
      expect(snap.lastCommandNotice?.message).toContain('车库门未关闭');
      expect(
        outbound.some(
          (m) => m.kind === 'twin:device_toggled' && m.category === 'vehicle' && m.active === false
        )
      ).toBe(true);
      fx.update(snap.smartState, 0.016, 1.0);
      expect(thermalGroup.visible).toBe(false);

      // Case 2: Door half-open at 40% -> REJECTED (also via inbound eevee:state_patch!)
      engine.applyAuthoritativeCommands([
        { type: 'garage_door', id: 'garage_door_OP_GARAGE', openPercent: 40 },
        { type: 'vehicle.precondition', id: 'vehicle_car_bay_1', mode: 'cooling', targetTempC: 22 },
      ]);
      snap = engine.getSnapshot();
      expect(snap.smartState.vehicles[0].cabinPrecondition).toBe('off');
      expect(snap.smartState.lastCommandRejection?.code).toBe('GARAGE_DOOR_OPEN');
      expect(snap.smartState.lastCommandRejection?.doorOpenPercent).toBe(40);
      fx.update(snap.smartState, 0.016, 2.0);
      expect(thermalGroup.visible).toBe(false);

      // Case 3: Logical door set to 0% while physical 3D door panel is STILL mid-closing at 84.24% -> REJECTED!
      engine.applyAuthoritativeCommands([
        { type: 'garage_door', id: 'garage_door_OP_GARAGE', openPercent: 0 },
      ]);
      engine.reportGarageDoorPhysicalOpenPercent('OP_GARAGE', 84.24);
      const physicalCheck = evaluateVehiclePreconditionSafety(
        engine.getSnapshot().smartState,
        'vehicle_car_bay_1',
        'heating',
        new Map([['OP_GARAGE', 84.24]])
      );
      expect(physicalCheck.ok).toBe(false);
      engine.dispatchUserIntent({
        type: 'vehicle.precondition',
        id: 'vehicle_car_bay_1',
        mode: 'heating',
        targetTempC: 24,
      });
      snap = engine.getSnapshot();
      expect(snap.smartState.vehicles[0].cabinPrecondition).toBe('off');
      expect(snap.smartState.lastCommandRejection?.code).toBe('GARAGE_DOOR_OPEN');

      // Case 4: Door completely closed (0% logical AND 0% physical) -> SUCCEEDS & thermal FX turns ON!
      engine.reportGarageDoorPhysicalOpenPercent('OP_GARAGE', 0);
      engine.dispatchUserIntent({
        type: 'vehicle.precondition',
        id: 'vehicle_car_bay_1',
        mode: 'heating',
        targetTempC: 24,
      });
      snap = engine.getSnapshot();
      expect(snap.smartState.vehicles[0].cabinPrecondition).toBe('heating');
      expect(snap.smartState.vehicles[0].targetCabinTempC).toBe(24);
      expect(snap.smartState.lastCommandRejection).toBeNull();
      fx.update(snap.smartState, 0.016, 3.0);
      expect(thermalGroup.visible).toBe(true);

      fx.dispose();
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('enforces geometric door-vehicle bidirectional interlock across BOTH villa_garage_180 and #427 imported plan (both bays), keeping car-door 3D clearance >= 0mm throughout full arrive & depart', () => {
    const plan427DualBay: FloorPlanSpec = {
      meta: { id: 'villa_427_dual_bay', name: '#427 导入双车位户型', unit: 'mm' },
      walls: [
        { id: 'north', start: [0, 0], end: [15200, 0], type: 'exterior', thickness: 560 },
        { id: 'west', start: [0, 0], end: [0, 19350], type: 'exterior', thickness: 560 },
        { id: 'garage_south', start: [0, 19350], end: [7500, 19350], type: 'exterior', thickness: 560 },
      ],
      openings: [
        {
          id: 'OP_GARAGE',
          wallId: 'garage_south',
          type: 'garage_door',
          offsetAlongWall: 3835,
          width: 5890,
          height: 2300,
        },
      ],
      rooms: [
        {
          id: 'room_13',
          name: 'Гараж',
          type: 'garage',
          polygon: [
            [560, 12522],
            [7217, 12522],
            [7217, 19073],
            [560, 19073],
          ],
        },
      ],
      items: [
        {
          id: 'car_427_bay_1',
          assetId: 'car_sedan',
          roomId: 'room_13',
          placement: { mode: 'world', position: [2400, 15800], rotationDeg: 0 },
        },
        {
          id: 'car_427_bay_2',
          assetId: 'car_sedan',
          roomId: 'room_13',
          placement: { mode: 'world', position: [5300, 15800], rotationDeg: 0 },
        },
      ],
    };

    const boxSeparationMm = (a: THREE.Box3, b: THREE.Box3): number => {
      const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
      const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
      const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
      if (dx === 0 && dy === 0 && dz === 0) {
        const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
        const oy = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
        const oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
        return -Math.min(ox, oy, oz) * 1000;
      }
      return Math.hypot(dx, dy, dz) * 1000;
    };

    const testPlanInterlock = (plan: FloorPlanSpec) => {
      const compiled = compileFloorPlan(plan, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const materials = createWhiteModelMaterials('night');
      try {
        const built = buildThreeFloorPlan(compiled, materials);
        const pivot = built.architecture.group.getObjectByName('opening_pivot_OP_GARAGE')!;
        const kin = pivot.userData.garageKinematics as GarageDoorKinematics;
        const sections = pivot.userData.garageSections as THREE.Group[];
        const carItems = compiled.resolvedItems.filter((i) => i.asset.id === 'car_sedan');
        expect(carItems).toHaveLength(2);

        for (const carItem of carItems) {
          const carHolder = built.itemGroups.get(carItem.spec.id)!.group;
          const reqFrac = computeGarageDoorClearanceFraction(
            kin,
            carItem.elevationMm * 0.001 + carItem.size.height * 0.001,
            0.08
          );
          expect(reqFrac).toBeGreaterThan(0.55);
          expect(reqFrac).toBeLessThan(0.8);
          expect(computeGarageDoorBottomEdgeYM(kin, reqFrac)).toBeGreaterThanOrEqual(
            carItem.elevationMm * 0.001 + carItem.size.height * 0.001 + 0.079
          );

          // Reset: door closed 0%, car parked away outside
          applyGarageDoorOpenFraction(pivot, 0);
          built.syncVehicleStates(
            [
              {
                itemId: carItem.spec.id,
                presence: 'away',
                headlightsOn: false,
                cabinPrecondition: 'off',
              },
            ],
            0.016,
            true
          );

          // 1. Arrive simulation: door starts from 0% toward 100% while car requests arriving simultaneously
          const openMap = new Map<string, number>([['OP_GARAGE', 1]]);
          let observedWait = false;
          let minArriveGapMm = Number.POSITIVE_INFINITY;
          for (let step = 0; step < 300; step++) {
            const dt = 0.016;
            built.syncOpeningStates(openMap, Math.min(0.28, dt * 8));
            built.syncVehicleStates(
              [
                {
                  itemId: carItem.spec.id,
                  presence: 'arriving',
                  headlightsOn: true,
                  cabinPrecondition: 'off',
                },
              ],
              dt,
              false
            );
            if (carHolder.userData.waitingForGarageDoor === true) {
              observedWait = true;
            }
            built.root.updateMatrixWorld(true);
            const carBox = new THREE.Box3().setFromObject(carHolder);
            for (const sec of sections) {
              const sep = boxSeparationMm(carBox, new THREE.Box3().setFromObject(sec));
              if (sep < minArriveGapMm) minArriveGapMm = sep;
            }
            if ((carHolder.userData.vehicleDriveProgress as number) <= 0.002) break;
          }
          expect(observedWait).toBe(true);
          expect(carHolder.userData.vehicleDriveProgress).toBeLessThanOrEqual(0.002);
          expect(minArriveGapMm).toBeGreaterThanOrEqual(50);

          // 2. Depart + early close simulation: door starts from 0% -> 100%, then prematurely receives 0% mid-exit;
          //    car must wait inside until door clears, AND door must hold open until car clears outside!
          applyGarageDoorOpenFraction(pivot, 0);
          let observedDepartWait = false;
          let minDepartGapMm = Number.POSITIVE_INFINITY;
          for (let step = 0; step < 360; step++) {
            const dt = 0.016;
            const prog = carHolder.userData.vehicleDriveProgress as number;
            // Send premature close once car is partway out in doorway!
            const doorCmd = prog > 0.35 ? 0 : 1;
            built.syncOpeningStates(new Map([['OP_GARAGE', doorCmd]]), Math.min(0.28, dt * 8));
            built.syncVehicleStates(
              [
                {
                  itemId: carItem.spec.id,
                  presence: 'departing',
                  headlightsOn: true,
                  cabinPrecondition: 'off',
                },
              ],
              dt,
              false
            );
            if (carHolder.userData.waitingForGarageDoor === true) {
              observedDepartWait = true;
            }
            built.root.updateMatrixWorld(true);
            const carBox = new THREE.Box3().setFromObject(carHolder);
            for (const sec of sections) {
              const sep = boxSeparationMm(carBox, new THREE.Box3().setFromObject(sec));
              if (sep < minDepartGapMm) minDepartGapMm = sep;
            }
            if (
              (carHolder.userData.vehicleDriveProgress as number) >= 0.998 &&
              built.getGarageDoorActualOpenFraction('OP_GARAGE') <= 0.005
            ) {
              break;
            }
          }
          expect(observedDepartWait).toBe(true);
          expect(carHolder.userData.vehicleDriveProgress).toBeGreaterThanOrEqual(0.998);
          expect(built.getGarageDoorActualOpenFraction('OP_GARAGE')).toBeLessThanOrEqual(0.005);
          expect(minDepartGapMm).toBeGreaterThanOrEqual(50);
        }

        built.disposeDynamicMaterials();
      } finally {
        materials.dispose();
      }
    };

    testPlanInterlock(VILLA_GARAGE_180_PLAN);
    testPlanInterlock(plan427DualBay);
  });

  it('uses full 3D structural doorway clearance volume for occupancy (covering 26mm/82mm entry inside 560mm wall), holds door without downward dip, and only sets parked_home after car fully exits doorway', () => {
    const plan427DualBay: FloorPlanSpec = {
      meta: { id: 'villa_427_vol_interlock', name: '#427 导入双车位 560mm 墙厚体积互锁', unit: 'mm' },
      walls: [
        { id: 'north', start: [0, 0], end: [15200, 0], type: 'exterior', thickness: 560 },
        { id: 'west', start: [0, 0], end: [0, 19350], type: 'exterior', thickness: 560 },
        { id: 'garage_south', start: [0, 19350], end: [7500, 19350], type: 'exterior', thickness: 560 },
      ],
      openings: [
        {
          id: 'OP_GARAGE',
          wallId: 'garage_south',
          type: 'garage_door',
          offsetAlongWall: 3835,
          width: 5890,
          height: 2300,
        },
      ],
      rooms: [
        {
          id: 'room_13',
          name: 'Гараж',
          type: 'garage',
          polygon: [
            [560, 12522],
            [7217, 12522],
            [7217, 19073],
            [560, 19073],
          ],
        },
      ],
      items: [
        {
          id: 'car_427_bay_1',
          assetId: 'car_sedan',
          roomId: 'room_13',
          placement: { mode: 'world', position: [2400, 15800], rotationDeg: 0 },
        },
        {
          id: 'car_427_bay_2',
          assetId: 'car_sedan',
          roomId: 'room_13',
          placement: { mode: 'world', position: [5300, 15800], rotationDeg: 0 },
        },
      ],
    };

    const runThreeScenarios = (plan: FloorPlanSpec) => {
      const engine = new FloorPlanStudioEngine({ initialPlan: plan });
      const compiled = engine.getSnapshot().compiled;
      const materials = createWhiteModelMaterials('night');
      try {
        const built = buildThreeFloorPlan(compiled, materials);
        const pivot = built.architecture.group.getObjectByName('opening_pivot_OP_GARAGE')!;
        const doorwayBox = computeGarageDoorClearanceVolumeBox3(pivot, 0.02);
        const vehicles = engine.getSnapshot().smartState.vehicles;
        expect(vehicles).toHaveLength(2);

        const stepSim = (dt = 0.016) => {
          const st = engine.getSnapshot().smartState;
          const openMap = new Map<string, number>();
          for (const gd of st.garageDoors) {
            openMap.set(gd.openingId, gd.openPercent / 100);
          }
          built.syncOpeningStates(openMap, Math.min(0.28, dt * 8));
          for (const gd of st.garageDoors) {
            engine.reportGarageDoorPhysicalOpenPercent(
              gd.openingId,
              built.getGarageDoorActualOpenFraction(gd.openingId) * 100
            );
          }
          built.syncVehicleStates(st.vehicles, dt, false);
          engine.reportVehicleDoorwayStatuses(built.getVehicleDoorwayStatuses());
        };

        for (const vehicle of vehicles) {
          const holder = built.itemGroups.get(vehicle.itemId)!.group;
          const resetToArrivingAt70Pct = () => {
            engine.applyAuthoritativeCommands([
              { type: 'vehicle.arrive', id: vehicle.id },
            ]);
            applyGarageDoorOpenFraction(pivot, 0.7);
            engine.reportGarageDoorPhysicalOpenPercent('OP_GARAGE', 70);
            built.syncVehicleStates(
              engine.getSnapshot().smartState.vehicles.map((v) =>
                v.id === vehicle.id ? { ...v, presence: 'away' } : v
              ),
              0.016,
              true
            );
            // Reset vehicle to arriving from outside (progress = 1)
            holder.userData.vehicleDriveProgress = 1;
            holder.userData.lastVehiclePresence = 'arriving';
            built.syncVehicleStates(engine.getSnapshot().smartState.vehicles, 0.001, false);
            engine.reportVehicleDoorwayStatuses(built.getVehicleDoorwayStatuses());
          };

          // Scenario 1: Car enters just 26mm–82mm inside outer structural wall face (NOT across centerline!) -> send garage_door(0)
          resetToArrivingAt70Pct();
          const outerWallZ = doorwayBox.max.z - 0.02; // outer wall face (south)
          let enteredEdge = false;
          for (let i = 0; i < 200; i++) {
            // Keep door physically at 70% while advancing car until nose enters outer wall by >= 26mm
            applyGarageDoorOpenFraction(pivot, 0.7);
            engine.reportGarageDoorPhysicalOpenPercent('OP_GARAGE', 70);
            built.syncVehicleStates(engine.getSnapshot().smartState.vehicles, 0.016, false);
            engine.reportVehicleDoorwayStatuses(built.getVehicleDoorwayStatuses());
            holder.updateMatrixWorld(true);
            const carMinZ = new THREE.Box3().setFromObject(holder.children[0]).min.z;
            if (outerWallZ - carMinZ >= 0.026) {
              enteredEdge = true;
              break;
            }
          }
          expect(enteredEdge).toBe(true);
          const statusAtEdge = built
            .getVehicleDoorwayStatuses()
            .find((s) => s.itemId === vehicle.itemId)!;
          expect(statusAtEdge.inDoorway).toBe(true);

          // Dispatch garage_door(0) at 26mm+ inside outer wall!
          engine.applyAuthoritativeCommands([
            { type: 'garage_door', id: 'garage_door_OP_GARAGE', openPercent: 0 },
          ]);
          const snapImmediately = engine.getSnapshot().smartState;
          expect(snapImmediately.vehicles.find((v) => v.id === vehicle.id)?.presence).not.toBe(
            'parked_home'
          );
          expect(snapImmediately.garageDoors[0].openPercent).toBeGreaterThanOrEqual(69.5);

          // Step frames: while car is in doorway, door MUST hold >= 70% (ZERO downward dip!), presence MUST NOT be parked_home
          let sawHeldWhileInDoorway = false;
          for (let i = 0; i < 360; i++) {
            stepSim(0.016);
            const curDoorFrac = built.getGarageDoorActualOpenFraction('OP_GARAGE');
            const curStatus = built
              .getVehicleDoorwayStatuses()
              .find((s) => s.itemId === vehicle.itemId)!;
            const curPresence = engine
              .getSnapshot()
              .smartState.vehicles.find((v) => v.id === vehicle.id)?.presence;
            if (curStatus.inDoorway) {
              sawHeldWhileInDoorway = true;
              expect(curDoorFrac).toBeGreaterThanOrEqual(0.699); // NO dip below 70%!
              expect(curPresence).not.toBe('parked_home');
            }
            if (curPresence === 'parked_home' && curDoorFrac <= 0.005) {
              break;
            }
          }
          expect(sawHeldWhileInDoorway).toBe(true);
          expect(
            engine.getSnapshot().smartState.vehicles.find((v) => v.id === vehicle.id)?.presence
          ).toBe('parked_home');
          expect(built.getGarageDoorActualOpenFraction('OP_GARAGE')).toBeLessThanOrEqual(0.005);

          // Scenario 2: Car straddling wall centerline -> send garage_door(0) -> holds >= 70% (zero dip), then closes after clearing
          resetToArrivingAt70Pct();
          let reachedCenter = false;
          for (let i = 0; i < 260; i++) {
            applyGarageDoorOpenFraction(pivot, 0.7);
            engine.reportGarageDoorPhysicalOpenPercent('OP_GARAGE', 70);
            built.syncVehicleStates(engine.getSnapshot().smartState.vehicles, 0.016, false);
            engine.reportVehicleDoorwayStatuses(built.getVehicleDoorwayStatuses());
            const carBox = new THREE.Box3().setFromObject(holder.children[0]);
            const wallCenterZ = (doorwayBox.min.z + doorwayBox.max.z) * 0.5;
            if (carBox.min.z < wallCenterZ - 0.3 && carBox.max.z > wallCenterZ + 0.3) {
              reachedCenter = true;
              break;
            }
          }
          expect(reachedCenter).toBe(true);
          engine.applyAuthoritativeCommands([
            { type: 'garage_door', id: 'garage_door_OP_GARAGE', openPercent: 0 },
          ]);
          for (let i = 0; i < 360; i++) {
            stepSim(0.016);
            const curDoorFrac = built.getGarageDoorActualOpenFraction('OP_GARAGE');
            const curStatus = built
              .getVehicleDoorwayStatuses()
              .find((s) => s.itemId === vehicle.itemId)!;
            if (curStatus.inDoorway) {
              expect(curDoorFrac).toBeGreaterThanOrEqual(0.699); // NO downward dip!
            }
            if (
              engine.getSnapshot().smartState.vehicles.find((v) => v.id === vehicle.id)?.presence ===
                'parked_home' &&
              curDoorFrac <= 0.005
            ) {
              break;
            }
          }
          expect(built.getGarageDoorActualOpenFraction('OP_GARAGE')).toBeLessThanOrEqual(0.005);

          // Scenario 3: Car completely exited doorway into bay -> send garage_door(0) -> immediately closes smoothly to 0%
          applyGarageDoorOpenFraction(pivot, 1);
          engine.applyAuthoritativeCommands([
            { type: 'garage_door', id: 'garage_door_OP_GARAGE', openPercent: 100 },
          ]);
          engine.reportGarageDoorPhysicalOpenPercent('OP_GARAGE', 100);
          engine.reportVehicleDoorwayStatuses(built.getVehicleDoorwayStatuses());
          const clearStatus = built
            .getVehicleDoorwayStatuses()
            .find((s) => s.itemId === vehicle.itemId)!;
          expect(clearStatus.inDoorway).toBe(false);
          expect(clearStatus.settledHome).toBe(true);

          engine.applyAuthoritativeCommands([
            { type: 'garage_door', id: 'garage_door_OP_GARAGE', openPercent: 0 },
          ]);
          for (let i = 0; i < 120; i++) {
            stepSim(0.016);
            if (built.getGarageDoorActualOpenFraction('OP_GARAGE') <= 0.005) break;
          }
          expect(built.getGarageDoorActualOpenFraction('OP_GARAGE')).toBeLessThanOrEqual(0.005);
          expect(
            engine.getSnapshot().smartState.vehicles.find((v) => v.id === vehicle.id)?.presence
          ).toBe('parked_home');
        }

        built.disposeDynamicMaterials();
      } finally {
        materials.dispose();
      }
    };

    runThreeScenarios(VILLA_GARAGE_180_PLAN);
    runThreeScenarios(plan427DualBay);
  });

  it('registers villa_garage_180 with exact 15 rooms and 15200x19700mm bounds while preserving zero regression on default reference_residence_110', () => {
    // Default plan stays reference_residence_110 with no garage UI entities
    expect(DEMO_FLOOR_PLANS[0].meta.id).toBe('reference_residence_110');
    const refEngine = new FloorPlanStudioEngine({ initialPlan: DEMO_FLOOR_PLANS[0] });
    const refSnap = refEngine.getSnapshot();
    expect(refSnap.smartState.garageDoors).toHaveLength(0);
    expect(refSnap.smartState.evChargers).toHaveLength(0);
    expect(refSnap.smartState.vehicles).toHaveLength(0);

    // Villa 180㎡ plan passes JSON schema, compiles with 0 issues, exact 15200x19700mm & 15 rooms
    const parsed = parseFloorPlanJson(JSON.stringify(VILLA_GARAGE_180_PLAN));
    expect(parsed.ok).toBe(true);
    expect(VILLA_GARAGE_180_PLAN.rooms).toHaveLength(15);

    const villaEngine = new FloorPlanStudioEngine({ initialPlan: VILLA_GARAGE_180_PLAN });
    const villaSnap = villaEngine.getSnapshot();
    expect(villaSnap.compiled.issues).toEqual([]);
    expect(villaSnap.compiled.boundsMm.width).toBe(15200);
    expect(villaSnap.compiled.boundsMm.depth).toBe(19700);
    expect(villaSnap.smartState.garageDoors).toHaveLength(1);
    expect(villaSnap.smartState.evChargers).toHaveLength(2);
    expect(villaSnap.smartState.vehicles).toHaveLength(2);

    const slots = villaEngine.exportEntitySlots();
    expect(slots.some((s) => s.domain === 'garage_door')).toBe(true);
    expect(slots.some((s) => s.domain === 'ev_charger')).toBe(true);
    expect(slots.some((s) => s.domain === 'vehicle')).toBe(true);
  });
});

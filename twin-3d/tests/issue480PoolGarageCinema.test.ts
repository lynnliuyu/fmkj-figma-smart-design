import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  GARAGE_PAINT_PEARL_WHITE,
  GARAGE_PAINT_STARLIGHT_GRAY,
  enhanceGarageDoubleBayItems,
} from '../src/core/garageAutoBay';
import {
  GLB_ASSET_OVERRIDES,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { isGarageRoom, isSwimmingPoolRoom } from '../src/core/poolWaterBuilder';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { resolveStandards } from '../src/core/standards';
import type { FloorPlanSpec, ItemSpec, RoomSpec, WallSpec } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { mapEeveeAreaTypeToRoomType } from '../src/eevee/pointMapCompiler';
import { getZonePreset } from '../src/presets';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';

function createSpanishPoolVillaSpec(options?: {
  poolRoomType?: RoomSpec['type'];
  poolRoomName?: string;
  garageWidthMm?: number;
  garageDepthMm?: number;
  garageRoomType?: RoomSpec['type'];
  garageRoomName?: string;
  extraItems?: ItemSpec[];
}): FloorPlanSpec {
  const gw = options?.garageWidthMm ?? 6400;
  const gd = options?.garageDepthMm ?? 6200;
  const livingW = 6000;
  const totalW = gw + livingW;

  const walls: WallSpec[] = [
    // 外墙围合：车库 [0..gw, 0..gd] + 客厅 [gw..totalW, 0..gd]
    { id: 'w_north', start: [0, 0], end: [totalW, 0], type: 'exterior', thickness: 240 },
    { id: 'w_east', start: [totalW, 0], end: [totalW, gd], type: 'exterior', thickness: 240 },
    { id: 'w_south_living', start: [totalW, gd], end: [gw, gd], type: 'exterior', thickness: 240 },
    { id: 'w_south_garage', start: [gw, gd], end: [0, gd], type: 'exterior', thickness: 240 },
    { id: 'w_west', start: [0, gd], end: [0, 0], type: 'exterior', thickness: 240 },
    { id: 'w_div_garage_living', start: [gw, 0], end: [gw, gd], type: 'interior', thickness: 180 },
  ];

  const poolRoom: RoomSpec = {
    id: 'room_piscina',
    name: options?.poolRoomName ?? 'Piscina',
    type: options?.poolRoomType ?? 'pool',
    polygon: [
      [gw + 400, gd + 600],
      [totalW - 200, gd + 600],
      [totalW - 200, gd + 4000],
      [gw + 400, gd + 4000],
    ],
  };

  const garageRoom: RoomSpec = {
    id: 'room_parqueo',
    name: options?.garageRoomName ?? 'Parqueo',
    type: options?.garageRoomType ?? 'garage',
    polygon: [
      [0, 0],
      [gw, 0],
      [gw, gd],
      [0, gd],
    ],
  };

  const livingRoom: RoomSpec = {
    id: 'room_salon',
    name: 'Salón',
    type: 'living',
    polygon: [
      [gw, 0],
      [totalW, 0],
      [totalW, gd],
      [gw, gd],
    ],
  };

  return {
    meta: {
      id: 'spanish_pool_villa_test',
      name: '西班牙泳池双车位测试别墅',
      unit: 'mm',
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
    },
    walls,
    openings: [
      {
        id: 'op_garage_door',
        wallId: 'w_south_garage',
        type: 'garage_door',
        offsetAlongWall: Math.round(gw * 0.5),
        width: Math.min(4800, gw - 800),
        height: 2300,
      },
      {
        id: 'op_salon_win',
        wallId: 'w_south_living',
        type: 'floor_window',
        offsetAlongWall: 3000,
        width: 3200,
        height: 2400,
      },
    ],
    rooms: [garageRoom, livingRoom, poolRoom],
    items: [
      {
        id: 'salon_tv',
        assetId: 'tv_wall',
        roomId: 'room_salon',
        placement: {
          mode: 'wall_attach',
          wallId: 'w_north',
          offsetAlongWall: gw + 3000,
          side: 'right',
        },
      },
      ...(options?.extraItems ?? []),
    ],
  };
}

function createMinimalBedroomOnlySpec(): FloorPlanSpec {
  return {
    meta: {
      id: 'minimal_no_living_test',
      name: '无客餐玄关自定义测试户型',
      unit: 'mm',
    },
    walls: [
      { id: 'w1', start: [0, 0], end: [8000, 0], type: 'exterior', thickness: 240 },
      { id: 'w2', start: [8000, 0], end: [8000, 5000], type: 'exterior', thickness: 240 },
      { id: 'w3', start: [8000, 5000], end: [0, 5000], type: 'exterior', thickness: 240 },
      { id: 'w4', start: [0, 5000], end: [0, 0], type: 'exterior', thickness: 240 },
      { id: 'w5', start: [4000, 0], end: [4000, 5000], type: 'interior', thickness: 140 },
    ],
    openings: [],
    rooms: [
      {
        id: 'room_garage_only',
        name: '车库',
        type: 'garage',
        polygon: [
          [0, 0],
          [4000, 0],
          [4000, 5000],
          [0, 5000],
        ],
      },
      {
        id: 'room_master',
        name: '主卧',
        type: 'master_bedroom',
        polygon: [
          [4000, 0],
          [8000, 0],
          [8000, 5000],
          [4000, 5000],
        ],
      },
    ],
    items: [],
  };
}

describe('Issue #480: 3D swimming pool water, double-bay 2-car garage & cinema ambient lighting', () => {
  describe('1. 3D Swimming Pool Water', () => {
    it('recognizes pool rooms by type and multilingual keywords without false positives', () => {
      expect(isSwimmingPoolRoom({ type: 'pool', name: 'Outdoor Area' })).toBe(true);
      expect(isSwimmingPoolRoom({ type: 'terrace', name: '游泳池' })).toBe(true);
      expect(isSwimmingPoolRoom({ type: 'balcony', name: '室外泳池' })).toBe(true);
      expect(isSwimmingPoolRoom({ type: 'living', name: 'Piscina Exterior' })).toBe(true);
      expect(isSwimmingPoolRoom({ type: 'terrace', name: 'Backyard Pool' })).toBe(true);
      expect(isSwimmingPoolRoom({ type: 'terrace', id: 'outdoor_pool_01', name: '庭院' })).toBe(true);

      expect(isSwimmingPoolRoom({ type: 'living', name: '客厅' })).toBe(false);
      expect(isSwimmingPoolRoom({ type: 'garage', name: 'Parqueo' })).toBe(false);
      expect(isSwimmingPoolRoom({ type: 'bathroom', name: '主卫' })).toBe(false);
      expect(isSwimmingPoolRoom({ type: 'terrace', name: '花园露台' })).toBe(false);

      expect(mapEeveeAreaTypeToRoomType('pool', '庭院')).toBe('pool');
      expect(mapEeveeAreaTypeToRoomType('swimming_pool', '')).toBe('pool');
      expect(mapEeveeAreaTypeToRoomType('other', 'Piscina')).toBe('pool');
      expect(mapEeveeAreaTypeToRoomType('other', '室外游泳池')).toBe('pool');
      expect(mapEeveeAreaTypeToRoomType('other', 'Parqueo')).toBe('garage');
      expect(mapEeveeAreaTypeToRoomType('other', 'Garaje Doble')).toBe('garage');
    });

    it('builds translucent azure water surface, luminous basin, coping, and entry steps and keeps them unmerged', () => {
      const spec = createSpanishPoolVillaSpec({ poolRoomType: 'terrace', poolRoomName: 'Piscina Privada' });
      const compiled = compileFloorPlan(spec, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const materials = createWhiteModelMaterials('night');
      const built = buildThreeFloorPlan(compiled, materials);

      try {
        expect(built.hasSwimmingPool).toBe(true);
        expect(built.architecture.poolWaterRigs).toHaveLength(1);

        const rig = built.architecture.poolWaterRigs[0];
        expect(rig.roomId).toBe('room_piscina');
        expect(rig.group.name).toBe('pool_assembly_room_piscina');
        expect(rig.group.userData.keepUnmerged).toBe(true);

        // Translucent azure water with clearcoat reflection
        expect(rig.waterMat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
        expect(rig.waterMat.transparent).toBe(true);
        expect(rig.waterMat.opacity).toBeGreaterThan(0.45);
        expect(rig.waterMat.opacity).toBeLessThan(0.9);
        expect(rig.waterMat.clearcoat).toBeGreaterThanOrEqual(0.9);
        expect(rig.waterMat.roughness).toBeLessThanOrEqual(0.12);
        expect(rig.waterMat.depthWrite).toBe(false);

        // Luminous basin floor & coping & walls & entry steps
        expect(rig.basinFloorMat.emissiveIntensity).toBeGreaterThan(0.35);
        expect(rig.group.getObjectByName('pool_coping_room_piscina')).toBeInstanceOf(THREE.Mesh);
        expect(rig.group.getObjectByName('pool_basin_floor_room_piscina')).toBeInstanceOf(THREE.Mesh);
        expect(rig.group.getObjectByName('pool_basin_walls_room_piscina')).toBeInstanceOf(THREE.Mesh);
        expect(rig.group.getObjectByName('pool_entry_steps_room_piscina')).toBeInstanceOf(THREE.Mesh);
        expect(rig.group.getObjectByName('pool_water_surface_room_piscina')).toBeInstanceOf(THREE.Mesh);

        // Settled batching preserves pool assembly unmerged and visible
        built.setSettledBatchEnabled?.(true);
        expect(rig.group.visible).toBe(true);
        expect(rig.waterMesh.visible).toBe(true);

        // Dynamic theme & lighting sync
        built.syncPoolWater?.(1.25, 'night', [{ roomId: 'room_piscina', on: true, brightness: 80, kelvin: 4500 }]);
        const nightBasinEmissive = rig.basinFloorMat.emissiveIntensity;
        built.syncPoolWater?.(2.5, 'sunny', [{ roomId: 'room_piscina', on: false, brightness: 0, kelvin: 4500 }]);
        const sunnyBasinEmissive = rig.basinFloorMat.emissiveIntensity;
        built.syncPoolWater?.(3.75, 'sunset', [{ roomId: 'room_piscina', on: true, brightness: 50, kelvin: 4500 }]);

        expect(nightBasinEmissive).toBeGreaterThan(sunnyBasinEmissive);
        expect(rig.waterMat.emissiveIntensity).toBeGreaterThan(0.1);
      } finally {
        built.disposeDynamicMaterials();
        materials.dispose();
      }
    });

    it('keeps official 110sqm and 180sqm demos free of unintended swimming pools', () => {
      const materials = createWhiteModelMaterials('night');
      try {
        for (const plan of DEMO_FLOOR_PLANS) {
          const compiled = compileFloorPlan(plan, {
            getAsset: getAssetDefinition,
            getPreset: getZonePreset,
          });
          const built = buildThreeFloorPlan(compiled, materials);
          try {
            expect(built.hasSwimmingPool).toBe(false);
            expect(built.architecture.poolWaterRigs).toHaveLength(0);
          } finally {
            built.disposeDynamicMaterials();
          }
        }
      } finally {
        materials.dispose();
      }
    });
  });

  describe('2. Double-Bay Garage Auto 2-Car Placement', () => {
    it('recognizes garage rooms by type and multilingual keywords', () => {
      expect(isGarageRoom({ type: 'garage', name: '车库' })).toBe(true);
      expect(isGarageRoom({ type: 'utility', name: 'Parqueo Doble' })).toBe(true);
      expect(isGarageRoom({ type: 'living', name: 'Garaje' })).toBe(true);
      expect(isGarageRoom({ type: 'terrace', name: '地下车库' })).toBe(true);
      expect(isGarageRoom({ type: 'living', name: '客厅' })).toBe(false);
    });

    it('auto-places 2 side-by-side clearcoat cars with safe clearance in a double-bay garage (0 initial cars)', () => {
      const spec = createSpanishPoolVillaSpec({
        garageWidthMm: 6400,
        garageDepthMm: 6200,
        garageRoomType: 'utility',
        garageRoomName: 'Parqueo',
      });
      const compiled = compileFloorPlan(spec, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });

      const cars = compiled.resolvedItems.filter((i) => i.asset.id === 'car_sedan');
      expect(cars).toHaveLength(2);

      // Dual-tone luxury paint (starlight gray + pearl white) & opposite charge ports
      const paints = new Set(cars.map((c) => c.spec.params?.bodyColor));
      expect(paints.has(GARAGE_PAINT_STARLIGHT_GRAY)).toBe(true);
      expect(paints.has(GARAGE_PAINT_PEARL_WHITE)).toBe(true);
      const ports = new Set(cars.map((c) => c.spec.params?.chargePortSide));
      expect(ports.has('left')).toBe(true);
      expect(ports.has('right')).toBe(true);

      // Strictly inside garage walls with >= 520mm inter-car lateral gap (no overlap, no wall clip)
      const [c1, c2] = cars;
      const distMm = Math.hypot(c1.xMm - c2.xMm, c1.yMm - c2.yMm);
      expect(distMm).toBeGreaterThanOrEqual(c1.size.width + 520);
      for (const c of cars) {
        expect(c.xMm - c.size.width * 0.5).toBeGreaterThanOrEqual(120);
        expect(c.xMm + c.size.width * 0.5).toBeLessThanOrEqual(6400 - 120);
        expect(c.yMm - c.size.depth * 0.5).toBeGreaterThanOrEqual(120);
        expect(c.yMm + c.size.depth * 0.5).toBeLessThanOrEqual(6200 - 120);
      }

      // Smart home engine derives both vehicles automatically
      const smart = deriveSmartHomeState(compiled, 'home');
      expect(smart.vehicles).toHaveLength(2);
    });

    it('re-centers and adds a contrasting 2nd car when a double-bay garage starts with 1 centered car', () => {
      const spec = createSpanishPoolVillaSpec({
        garageWidthMm: 6400,
        garageDepthMm: 6200,
        extraItems: [
          {
            id: 'custom_car_1',
            assetId: 'car_sedan',
            roomId: 'room_parqueo',
            placement: { mode: 'world', position: [3200, 3100], rotationDeg: 180 },
          },
        ],
      });
      const standards = resolveStandards(spec.meta.standards);
      const enhanced = enhanceGarageDoubleBayItems(spec, spec.items, standards);
      const cars = enhanced.filter((it) => it.assetId === 'car_sedan');
      expect(cars).toHaveLength(2);

      const p1 = cars[0].placement.mode === 'world' ? cars[0].placement.position : [0, 0];
      const p2 = cars[1].placement.mode === 'world' ? cars[1].placement.position : [0, 0];
      expect(Math.hypot(p1[0] - p2[0], p1[1] - p2[1])).toBeGreaterThanOrEqual(1880 + 520);
      expect(cars[0].params?.bodyColor).not.toBe(cars[1].params?.bodyColor);
    });

    it('keeps a compact single-bay garage strictly at 1 car (never crams 2 cars)', () => {
      const compactNoCar = createSpanishPoolVillaSpec({
        garageWidthMm: 3400,
        garageDepthMm: 5800,
      });
      const compiled0 = compileFloorPlan(compactNoCar, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      expect(compiled0.resolvedItems.filter((i) => i.asset.id === 'car_sedan')).toHaveLength(1);

      const compactOneCar = createSpanishPoolVillaSpec({
        garageWidthMm: 3400,
        garageDepthMm: 5800,
        extraItems: [
          {
            id: 'compact_car_1',
            assetId: 'car_sedan',
            roomId: 'room_parqueo',
            placement: { mode: 'world', position: [1700, 2900], rotationDeg: 180 },
          },
        ],
      });
      const compiled1 = compileFloorPlan(compactOneCar, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      expect(compiled1.resolvedItems.filter((i) => i.asset.id === 'car_sedan')).toHaveLength(1);
    });

    it('reuses 24-triangle car_shadow_proxy with clearcoat dual-tone paint for both auto-placed GLB cars', async () => {
      resetGlbAdapterForTest();
      const materials = createWhiteModelMaterials('night');
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdddddd });
        bodyMat.name = 'CarBody';
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
        glassMat.name = 'CarGlass';
        const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.44, 4.72), [bodyMat, glassMat]);
        bodyMesh.name = 'car_body';
        bodyMesh.position.set(0, 0.72, 0);
        root.add(bodyMesh);
        return root;
      });

      const spec = createSpanishPoolVillaSpec({ garageWidthMm: 6400, garageDepthMm: 6200 });
      const compiled = compileFloorPlan(spec, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: { car_sedan: GLB_ASSET_OVERRIDES.car_sedan },
      });

      try {
        await built.glbReadyPromise;
        const carItems = compiled.resolvedItems.filter((i) => i.asset.id === 'car_sedan');
        expect(carItems).toHaveLength(2);

        const bodyHexes = new Set<number>();
        for (const car of carItems) {
          const holder = built.itemGroups.get(car.spec.id)!.group;
          const proxy = holder.getObjectByName('car_shadow_proxy') as THREE.Mesh | undefined;
          expect(proxy).toBeInstanceOf(THREE.Mesh);
          expect(proxy!.castShadow).toBe(true);
          expect(proxy!.userData.triangleCount).toBeLessThanOrEqual(24);

          const body = holder.getObjectByName('car_body') as THREE.Mesh | undefined;
          expect(body).toBeInstanceOf(THREE.Mesh);
          expect(body!.castShadow).toBe(false);
          const mats = Array.isArray(body!.material) ? body!.material : [body!.material];
          const carPaint = mats.find((m) => m.name === 'CarBody') as THREE.MeshPhysicalMaterial | undefined;
          expect(carPaint).toBeInstanceOf(THREE.MeshPhysicalMaterial);
          expect(carPaint!.clearcoat).toBeCloseTo(1.0, 4);
          bodyHexes.add(carPaint!.color.getHex());
        }
        // Both vehicles display contrasting clearcoat colors
        expect(bodyHexes.size).toBe(2);
      } finally {
        resetGlbAdapterForTest();
        built.disposeDynamicMaterials();
        materials.dispose();
      }
    });

    it('leaves official villa_garage_180 double-car demo completely intact', () => {
      const villa180 = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
      const compiled = compileFloorPlan(villa180, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const carIds = compiled.resolvedItems
        .filter((i) => i.asset.id === 'car_sedan')
        .map((i) => i.spec.id)
        .sort();
      expect(carIds).toEqual(['car_bay_1', 'car_bay_2']);
    });
  });

  describe('3. Cinema Scene Ambient Lighting & Anti-Pitch-Black', () => {
    it('keeps warm low-brightness ambient lights, baseboard & recessed strips, and TV bright on all demos + pool villa', () => {
      const specs: FloorPlanSpec[] = [...DEMO_FLOOR_PLANS, createSpanishPoolVillaSpec()];
      for (const spec of specs) {
        const compiled = compileFloorPlan(spec, {
          getAsset: getAssetDefinition,
          getPreset: getZonePreset,
        });
        const home = deriveSmartHomeState(compiled, 'home');
        const cinema = applySmartScene(home, 'cinema', compiled);

        const litLights = cinema.lights.filter((l) => l.on);
        expect(litLights.length).toBeGreaterThanOrEqual(1);

        // Non-pool interior lights use warm 2700K low theater brightness (never pitch-black, never harsh 90%)
        const poolIds = new Set(spec.rooms.filter((r) => isSwimmingPoolRoom(r)).map((r) => r.id));
        const interiorLit = litLights.filter((l) => !poolIds.has(l.roomId));
        expect(interiorLit.length).toBeGreaterThanOrEqual(1);
        for (const l of interiorLit) {
          expect(l.kelvin).toBe(2700);
          expect(l.brightness).toBeGreaterThanOrEqual(18);
          expect(l.brightness).toBeLessThanOrEqual(36);
        }

        // Wall-foot baseboard warm strip + recessed cinema strips ON, curtains closed, TVs ON
        expect(cinema.baseboardStrip.on).toBe(true);
        expect(cinema.baseboardStrip.brightness).toBeGreaterThanOrEqual(40);
        expect(cinema.curtains.every((c) => c.openPercent === 0)).toBe(true);
        expect(cinema.tvs.length).toBeGreaterThanOrEqual(1);
        expect(cinema.tvs.every((tv) => tv.on)).toBe(true);

        const tvBackdrop = cinema.lightStrips.find((s) => s.zone === 'tv_backdrop');
        if (tvBackdrop) expect(tvBackdrop.on).toBe(true);
        const ceilingCove = cinema.lightStrips.find((s) => s.zone === 'ceiling_cove');
        if (ceilingCove) expect(ceilingCove.on).toBe(true);
      }
    });

    it('guarantees >= 1 warm ambient light even on custom floorplans lacking living/dining/entry rooms', () => {
      const minimal = createMinimalBedroomOnlySpec();
      const compiled = compileFloorPlan(minimal, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const home = deriveSmartHomeState(compiled, 'home');
      const cinema = applySmartScene(home, 'cinema', compiled);

      const litLights = cinema.lights.filter((l) => l.on);
      expect(litLights.length).toBeGreaterThanOrEqual(1);
      // Prefers non-garage residential room over garage
      expect(litLights[0].roomId).toBe('room_master');
      expect(litLights[0].kelvin).toBe(2700);
      expect(cinema.baseboardStrip.on).toBe(true);
    });

    it('drives visible 3D cinema ambient, baseboard & TV glow in SmartEffectsController without throwing', () => {
      const spec = createSpanishPoolVillaSpec();
      const compiled = compileFloorPlan(spec, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const fx = createSmartEffectsController(compiled);

      try {
        const home = deriveSmartHomeState(compiled, 'home');
        const cinema = applySmartScene(home, 'cinema', compiled);
        expect(() => fx.update(cinema, 0.016, 1.5, 'night', new Set())).not.toThrow();

        // Confirm 3D effects group contains lit warm cinema ambient lights & visible glow nodes
        let activeLights = 0;
        fx.root.traverse((obj) => {
          if (obj instanceof THREE.PointLight && obj.visible && obj.intensity > 0.05) {
            activeLights++;
          }
        });
        expect(activeLights).toBeGreaterThanOrEqual(1);
      } finally {
        fx.dispose();
      }
    });
  });
});

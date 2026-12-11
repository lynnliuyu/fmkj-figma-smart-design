import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  GLB_ASSET_OVERRIDES,
  inferGlbMaterialSlot,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { applyGarageDoorOpenFraction } from '../src/core/wallBuilder';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';

function createMockTeslaGlbScene(): THREE.Group {
  const root = new THREE.Group();
  const makeMat = (name: string, hex: number) => {
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.4, metalness: 0.2 });
    m.name = name;
    return m;
  };
  const bodyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.198, 1.44, 4.721),
    [makeMat('CarBody', 0xc2c7cf), makeMat('CarGlass', 0x0f141c)]
  );
  bodyMesh.name = 'car_body';
  bodyMesh.position.set(0, 0.72, 0);

  const hlMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.08), makeMat('CarHeadlight', 0xfaf6e8));
  hlMesh.name = 'car_headlight_bar';
  hlMesh.position.set(0, 0.56, 2.34);

  const tlMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.08), makeMat('CarTaillight', 0x9e121e));
  tlMesh.name = 'car_taillight_bar';
  tlMesh.position.set(0, 0.66, -2.34);

  root.add(bodyMesh, hlMesh, tlMesh);

  const wheelNames = ['car_wheel_L_F', 'car_wheel_R_F', 'car_wheel_L_R', 'car_wheel_R_R'] as const;
  const wheelPositions: Array<[number, number, number]> = [
    [0.837, 0.333, 1.568],
    [-0.836, 0.333, 1.568],
    [0.839, 0.338, -1.303],
    [-0.838, 0.338, -1.303],
  ];
  const tireMat = makeMat('CarTire', 0x17171a);
  const rimMat = makeMat('CarRim', 0xadb2ba);
  wheelNames.forEach((name, idx) => {
    const wheelGroup = new THREE.Group();
    wheelGroup.name = name;
    wheelGroup.position.set(...wheelPositions[idx]);
    wheelGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.333, 0.333, 0.24, 12), tireMat));
    wheelGroup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.25, 12), rimMat));
    root.add(wheelGroup);
  });

  return root;
}

describe('Issue #439: 55 GLB catalog expansion, 4 bed variants, and articulated Tesla Model 3', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('validates all 55 GLB binaries (glTF v2, zero external URLs, CREDITS.md present) and Tesla node/material structure', () => {
    const modelsDir = path.resolve(__dirname, '../public/models');
    expect(fs.existsSync(path.join(modelsDir, 'CREDITS.md'))).toBe(true);

    const diskGlbs = fs.readdirSync(modelsDir).filter((f) => f.endsWith('.glb')).sort();
    expect(diskGlbs.length).toBe(55);
    expect(Object.keys(GLB_ASSET_OVERRIDES).length).toBe(55);

    for (const [assetId, mapping] of Object.entries(GLB_ASSET_OVERRIDES)) {
      const diskPath = path.resolve(__dirname, '../public', mapping.url.replace(/^\.\//, ''));
      const buf = fs.readFileSync(diskPath);
      expect(buf.toString('utf8', 0, 4), `${assetId} glTF magic`).toBe('glTF');
      expect(buf.readUInt32LE(4), `${assetId} glTF v2`).toBe(2);
      const jsonChunkLen = buf.readUInt32LE(12);
      const jsonText = buf.toString('utf8', 20, 20 + jsonChunkLen);
      expect(jsonText, `${assetId} zero external URLs`).not.toMatch(/https?:\/\//i);

      if (assetId === 'car_sedan') {
        const gltf = JSON.parse(jsonText) as {
          nodes?: Array<{ name?: string }>;
          materials?: Array<{ name?: string }>;
        };
        const nodeNames = new Set((gltf.nodes ?? []).map((n) => n.name));
        for (const reqNode of [
          'car_body',
          'car_headlight_bar',
          'car_taillight_bar',
          'car_wheel_L_F',
          'car_wheel_R_F',
          'car_wheel_L_R',
          'car_wheel_R_R',
        ]) {
          expect(nodeNames.has(reqNode), `car_sedan.glb missing node ${reqNode}`).toBe(true);
        }
        const matNames = new Set((gltf.materials ?? []).map((m) => m.name));
        for (const reqMat of ['CarBody', 'CarGlass', 'CarTire', 'CarRim', 'CarHeadlight', 'CarTaillight']) {
          expect(matNames.has(reqMat), `car_sedan.glb missing material ${reqMat}`).toBe(true);
        }
      }
    }

    // Verify key new material slot inferences
    expect(inferGlbMaterialSlot('bed_master_king')).toBe('fabric_sofa');
    expect(inferGlbMaterialSlot('bed_guest_minimal')).toBe('fabric_sofa');
    expect(inferGlbMaterialSlot('sofa_l_shape')).toBe('fabric_sofa');
    expect(inferGlbMaterialSlot('double_vanity')).toBe('ceramic');
    expect(inferGlbMaterialSlot('wall_boiler')).toBe('ceramic');
    expect(inferGlbMaterialSlot('tv_console')).toBe('warm_wood');
    expect(inferGlbMaterialSlot('outdoor_armchair')).toBe('warm_wood');
    expect(inferGlbMaterialSlot('patio_lounge_chair')).toBe('warm_wood');
    expect(inferGlbMaterialSlot('bar_stool')).toBe('brushed_metal');
    expect(inferGlbMaterialSlot('ev_charger_wallbox')).toBe('brushed_metal');
    expect(inferGlbMaterialSlot('courtyard_tree')).toBe('foliage');
  });

  it('registers bed_master_king & bed_guest_minimal and equips 3 distinct beds in 180㎡ villa + upgraded beds in 110㎡ apt', () => {
    for (const id of ['bed_master_king', 'bed_guest_minimal', 'bed_double', 'bed_single']) {
      const def = getAssetDefinition(id);
      expect(def, `missing bed asset ${id}`).toBeDefined();
      expect(GLB_ASSET_OVERRIDES[id], `missing GLB override for ${id}`).toBeDefined();
    }

    const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
    const villaCompiled = compileFloorPlan(villaPlan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const masterBed = villaCompiled.resolvedItems.find((i) => i.spec.id === 'master_bed')!;
    const southBed = villaCompiled.resolvedItems.find((i) => i.spec.id === 'beds_bed')!;
    const northBed = villaCompiled.resolvedItems.find((i) => i.spec.id === 'bedn_bed')!;
    expect(masterBed.asset.id).toBe('bed_master_king');
    expect(southBed.asset.id).toBe('bed_double');
    expect(northBed.asset.id).toBe('bed_guest_minimal');

    // Verify dual-bay Tesla Model 3 clearance in 5890mm garage (zero collision, >= 1m gap)
    const car1 = villaCompiled.resolvedItems.find((i) => i.spec.id === 'car_bay_1')!;
    const car2 = villaCompiled.resolvedItems.find((i) => i.spec.id === 'car_bay_2')!;
    const bayGapMm = Math.abs(car2.xMm - car1.xMm) - (car1.size.width + car2.size.width) * 0.5;
    expect(bayGapMm).toBeGreaterThanOrEqual(1000);

    const aptPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
    const aptCompiled = compileFloorPlan(aptPlan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    expect(aptCompiled.resolvedItems.find((i) => i.spec.id === 'master_bed')?.asset.id).toBe('bed_master_king');
    expect(aptCompiled.resolvedItems.find((i) => i.spec.id === 'bed2_bed')?.asset.id).toBe('bed_single');
  });

  it('preserves Tesla Model 3 multi-material finish and binds 4 spinning wheels, lights, and chargePort on GLB hot-swap', async () => {
    const materials = createWhiteModelMaterials('night');
    try {
      setGlbLoadHandlerForTest(async (url) => {
        if (url.includes('car_sedan.glb')) {
          return createMockTeslaGlbScene();
        }
        const g = new THREE.Group();
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial()));
        return g;
      });

      const carGlb = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.car_sedan,
        { width: 2050, depth: 4720, height: 1440 },
        'bottom',
        'center',
        materials,
        { assetId: 'car_sedan', itemParams: { bodyColor: '#e4e0d8', chargePortSide: 'left' } }
      );

      expect(carGlb.userData.glbMaterialMode).toBe('preserve');
      expect(carGlb.userData.wheelMeshes).toHaveLength(4);
      expect(carGlb.userData.wheelRadiusM).toBeGreaterThan(0.25);
      expect(carGlb.userData.wheelRadiusM).toBeLessThan(0.36);
      expect(carGlb.userData.headlightMaterial).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(carGlb.userData.taillightMaterial).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(carGlb.userData.chargePortLocal).toBeInstanceOf(THREE.Vector3);
      expect((carGlb.userData.chargePortLocal as THREE.Vector3).x).toBeGreaterThan(0);

      // Verify full scene hot-swap keeps 4-wheel rotation & headlight/taillight dynamic modulation working
      const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
      const compiled = compileFloorPlan(villaPlan, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: { car_sedan: GLB_ASSET_OVERRIDES.car_sedan },
      });
      await built.glbReadyPromise;

      try {
        applyGarageDoorOpenFraction(
          built.architecture.group.getObjectByName('opening_pivot_OP_GARAGE')!,
          1
        );
        const holder = built.itemGroups.get('car_bay_1')!.group;
        expect(holder.userData.glbSwapped).toBe(true);
        const swappedModel = holder.children[0];
        const wheels = swappedModel.userData.wheelMeshes as THREE.Object3D[];
        expect(wheels).toHaveLength(4);
        const startRot = wheels[0].rotation.x;
        const hlMat = swappedModel.userData.headlightMaterial as THREE.MeshStandardMaterial;

        built.syncVehicleStates(
          [{ itemId: 'car_bay_1', presence: 'departing', headlightsOn: true, cabinPrecondition: 'off' }],
          0.08,
          false
        );
        expect(wheels[0].rotation.x).not.toBeCloseTo(startRot, 4);
        expect(hlMat.emissiveIntensity).toBeGreaterThan(2.0);
      } finally {
        built.disposeDynamicMaterials();
      }
    } finally {
      materials.dispose();
    }
  });
});

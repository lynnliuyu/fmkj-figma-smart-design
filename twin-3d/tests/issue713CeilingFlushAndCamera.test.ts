import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createPoweredAssetFxRig } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { isCeilingFlushItem, RENDERED_FULL_WALL_MAX_HEIGHT_MM, resolveCeilingMountElevationMm } from '../src/core/ceilingFlushSync';
import {
  BLENDER_PACK_EXTERNAL_GLB_OVERRIDES,
  EXTERNAL_BLENDER_PACK_URL_PREFIX,
  GLB_ASSET_OVERRIDES,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  computeMepAlignedLocalTransform,
  MEP_GLB_ASSET_OVERRIDES,
  resolveMepTargetDimensionsMm,
} from '../src/core/mepGlbInstancer';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { EEVEE_DEVICE_SPECS } from '../src/eevee/deviceSpec';
import { getZonePreset } from '../src/presets';
import {
  createFirstPersonCeilingController,
  FIRST_PERSON_CEILING_RECESS_TOP_MM,
  FIRST_PERSON_CEILING_UNDERSIDE_MM,
  getFirstPersonCeilingHeightAtM,
} from '../src/smart/firstPersonCeiling3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { SMART_CAMERA_LED_DROP_M, SMART_CAMERA_LED_Z_M, SMART_CAMERA_LENS_DROP_M } from '../src/smart/smartSecurityFx3D';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_160_PATH = path.join(HERE, 'fixtures', 'issue697-160sqm-shell.json');
const COMPILE_CTX = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function build160CeilingTestPlan(): FloorPlanSpec {
  const raw = JSON.parse(fs.readFileSync(FIXTURE_160_PATH, 'utf8')) as {
    shell: {
      walls: FloorPlanSpec['walls'];
      openings: FloorPlanSpec['openings'];
      rooms: FloorPlanSpec['rooms'];
    };
  };
  const { walls, openings, rooms } = raw.shell;
  const living = rooms.find((r) => r.type === 'living') ?? rooms[0];
  const entry = rooms.find((r) => r.type === 'entry') ?? rooms[0];
  const bath = rooms.find((r) => r.type === 'bathroom') ?? rooms[0];
  const centroid = (poly: ReadonlyArray<readonly [number, number]>): [number, number] => {
    let sx = 0;
    let sy = 0;
    for (const [x, y] of poly) {
      sx += x;
      sy += y;
    }
    return [sx / poly.length, sy / poly.length];
  };
  const [lx, ly] = centroid(living.polygon);
  const [ex, ey] = centroid(entry.polygon);
  const [bx, by] = centroid(bath.polygon);

  return {
    meta: {
      id: 'issue_713_160sqm_ceiling_test',
      name: 'Issue 713 160sqm Ceiling Test',
      unit: 'mm',
      lightingDesignMode: 'no_main_light',
      acDesignMode: 'central',
    },
    walls,
    openings,
    rooms,
    items: [
      { id: 'v2_living_cam', assetId: 'smart_camera', label: '客厅吸顶摄像头', roomId: living.id, placement: { mode: 'world', position: [lx - 900, ly - 500], rotationDeg: 0 } },
      { id: 'v1_entry_cam', assetId: 'smart_camera', label: '玄关吸顶摄像头', roomId: entry.id, placement: { mode: 'world', position: [ex, ey], rotationDeg: 0 } },
      { id: 's2_entry_fp2', assetId: 'sensor_motion', label: '玄关人体存在传感器', roomId: entry.id, placement: { mode: 'world', position: [ex + 220, ey - 180], rotationDeg: 0 } },
      { id: 'l6_living_track', assetId: 'track_light_bar', label: '客厅磁吸轨道灯', roomId: living.id, placement: { mode: 'world', position: [lx, ly], rotationDeg: 0 } },
      { id: 'l7_living_spot', assetId: 'spotlight_fixture', label: '客厅嵌入式防眩射灯', roomId: living.id, placement: { mode: 'world', position: [lx + 420, ly + 360], rotationDeg: 0 } },
      { id: 'l1_entry_downlight', assetId: 'downlight_fixture', label: '玄关嵌入式防眩筒灯', roomId: entry.id, placement: { mode: 'world', position: [ex - 260, ey + 200], rotationDeg: 0 } },
      { id: 'n2_living_ap', assetId: 'wifi_ceiling_ap', label: '客厅吸顶AP', roomId: living.id, placement: { mode: 'world', position: [lx - 420, ly + 320], rotationDeg: 0 } },
      { id: 'bath_heater', assetId: 'bathroom_heater_ceiling', label: '卫生间浴霸', roomId: bath.id, placement: { mode: 'world', position: [bx, by], rotationDeg: 0 } },
      { id: 'bath_downlight', assetId: 'downlight_fixture', label: '卫生间筒灯', roomId: bath.id, placement: { mode: 'world', position: [bx + 240, by], rotationDeg: 0 } },
    ],
  };
}

function makeMockMepPrototype(url: string): THREE.Group {
  const g = new THREE.Group();
  let geo: THREE.BufferGeometry;
  if (url.includes('recessed_anti_glare_spotlight')) {
    // Matches real GLB: Spot_Body y ∈ [0, +0.068]
    geo = new THREE.BoxGeometry(0.095, 0.068, 0.095);
    geo.translate(0, 0.034, 0);
  } else if (url.includes('magnetic_track_light_kit')) {
    // Matches real GLB: y ∈ [-0.065, 0]
    geo = new THREE.BoxGeometry(1.5, 0.065, 0.056);
    geo.translate(0, -0.0325, 0);
  } else if (url.includes('aqara_fp2_sensor')) {
    // Matches real GLB: Z-facing disc, rotated +90° X to ceiling-downward
    geo = new THREE.BoxGeometry(0.055, 0.055, 0.04);
    geo.translate(0, 0, 0.02);
  } else if (url.includes('ceiling_bgm_speaker')) {
    geo = new THREE.CylinderGeometry(0.1, 0.1, 0.08, 16);
    geo.translate(0, -0.04, 0);
  } else if (url.includes('bathroom_heater_ceiling')) {
    geo = new THREE.BoxGeometry(0.6, 0.08, 0.3);
    geo.translate(0, -0.04, 0);
  } else {
    geo = new THREE.BoxGeometry(0.086, 0.086, 0.014);
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xdddddd }));
  g.add(mesh);
  return g;
}

describe('Issue #713: Ceiling-flush MEP fixtures, recessed downlight embedding & ceiling smart_camera', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('removes mid-air hardcoded elevations (2250/2480) for camera & motion-sensor while preserving wall_attach cameras', () => {
    const camSpec = EEVEE_DEVICE_SPECS.find((s) => s.value === 'camera');
    const motionSpec = EEVEE_DEVICE_SPECS.find((s) => s.value === 'motion-sensor');
    expect(camSpec?.elevationMm).toBeUndefined();
    expect(motionSpec?.elevationMm).toBeUndefined();

    const camAsset = getAssetDefinition('smart_camera');
    expect(camAsset?.mountType).toBe('ceiling');
    expect(camAsset?.pivotY).toBe('top');
    expect(camAsset?.pivotZ).toBe('center');
    expect(camAsset?.defaultElevationMm).toBeUndefined();

    const motionAsset = getAssetDefinition('sensor_motion');
    expect(motionAsset?.mountType).toBe('ceiling');
    expect(motionAsset?.pivotY).toBe('top');
    expect(motionAsset?.defaultElevationMm).toBeUndefined();

    // World-placed camera & motion sensor compile at room ceiling height (2800mm living), never 2250/2480
    const compiled160 = compileFloorPlan(build160CeilingTestPlan(), COMPILE_CTX);
    const livingCam = compiled160.resolvedItems.find((i) => i.spec.id === 'v2_living_cam')!;
    const entryFp2 = compiled160.resolvedItems.find((i) => i.spec.id === 's2_entry_fp2')!;
    expect(livingCam.elevationMm).toBe(2800);
    expect(entryFp2.elevationMm).toBe(2800);
    expect(isCeilingFlushItem(livingCam)).toBe(true);
    expect(isCeilingFlushItem(entryFp2)).toBe(true);

    // Wall-mounted garage camera on 180㎡ (#746): mounts 0mm wall-top flush at rendered 2680mm wall top in overview & 2665mm FP ceiling
    const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, COMPILE_CTX);
    const garageCam = compiled180.resolvedItems.find((i) => i.spec.id === 'garage_cam_1')!;
    expect(garageCam.spec.placement.mode).toBe('wall_attach');
    expect(garageCam.elevationMm).toBe(RENDERED_FULL_WALL_MAX_HEIGHT_MM);
    expect(isCeilingFlushItem(garageCam)).toBe(true);
    expect(resolveCeilingMountElevationMm(compiled180, garageCam, false)).toBe(RENDERED_FULL_WALL_MAX_HEIGHT_MM);
    expect(resolveCeilingMountElevationMm(compiled180, garageCam, true)).toBe(FIRST_PERSON_CEILING_UNDERSIDE_MM);

    // Explicit lower sub-ceiling wall_attach override (e.g., elevation: 2200) is still preserved without forced ceiling snap
    const loweredWallPlan: FloorPlanSpec = {
      ...VILLA_GARAGE_180_PLAN,
      items: VILLA_GARAGE_180_PLAN.items.map((it) =>
        it.id === 'garage_cam_1' && it.placement.mode === 'wall_attach'
          ? { ...it, placement: { ...it.placement, elevation: 2200 } }
          : it
      ),
    };
    const loweredGarageCam = compileFloorPlan(loweredWallPlan, COMPILE_CTX).resolvedItems.find((i) => i.spec.id === 'garage_cam_1')!;
    expect(loweredGarageCam.elevationMm).toBe(2200);
    expect(isCeilingFlushItem(loweredGarageCam)).toBe(false);
    expect(resolveCeilingMountElevationMm(compiled180, loweredGarageCam, true)).toBe(2200);
  });

  it('embeds recessed downlight/spotlight/speaker/heater cans into ceiling cavity while keeping track & FP2 0mm flush', () => {
    // 1. Recessed spotlight/downlight: only 5.5–6.5mm trim protrudes below y=0; heatsink embeds upward (y > 0)
    const spotRawBox = new THREE.Box3(new THREE.Vector3(-0.0475, 0, -0.0475), new THREE.Vector3(0.0475, 0.068, 0.0475));
    const dlMap = MEP_GLB_ASSET_OVERRIDES.downlight_fixture;
    const spMap = MEP_GLB_ASSET_OVERRIDES.spotlight_fixture;
    expect(dlMap.recessTrimExposeMm).toBeGreaterThanOrEqual(5);
    expect(dlMap.recessTrimExposeMm).toBeLessThanOrEqual(7);
    expect(spMap.recessTrimExposeMm).toBeGreaterThanOrEqual(5.5);
    expect(spMap.recessTrimExposeMm).toBeLessThanOrEqual(7.5);

    const compiled160 = compileFloorPlan(build160CeilingTestPlan(), COMPILE_CTX);
    const dlResolved = compiled160.resolvedItems.find((i) => i.spec.id === 'l1_entry_downlight')!;
    const spResolved = compiled160.resolvedItems.find((i) => i.spec.id === 'l7_living_spot')!;
    const dlTarget = resolveMepTargetDimensionsMm(dlResolved, dlMap);
    const spTarget = resolveMepTargetDimensionsMm(spResolved, spMap);
    expect(dlTarget.height).toBeGreaterThanOrEqual(46);
    expect(spTarget.height).toBeGreaterThanOrEqual(54);

    const dlLocal = computeMepAlignedLocalTransform(spotRawBox, dlTarget, 'top', 'center', dlMap);
    const dlBox = dlLocal.localAlignedBox;
    expect(dlBox.min.y).toBeCloseTo(-(dlMap.recessTrimExposeMm! / 1000), 4);
    expect(dlBox.max.y).toBeGreaterThan(0.035); // Heatsink embedded cleanly into ceiling plenum!

    const spLocal = computeMepAlignedLocalTransform(spotRawBox, spTarget, 'top', 'center', spMap);
    const spBox = spLocal.localAlignedBox;
    expect(spBox.min.y).toBeCloseTo(-(spMap.recessTrimExposeMm! / 1000), 4);
    expect(spBox.max.y).toBeGreaterThan(0.044);

    // 2. Track light & FP2 presence sensor: top sits 0mm flush at y=0
    const trackRawBox = new THREE.Box3(new THREE.Vector3(-0.75, -0.065, -0.028), new THREE.Vector3(0.75, 0, 0.028));
    const trackLocal = computeMepAlignedLocalTransform(
      trackRawBox,
      { width: 900, depth: 56, height: 56 },
      'top',
      'center',
      MEP_GLB_ASSET_OVERRIDES.track_light_bar
    );
    expect(trackLocal.localAlignedBox.max.y).toBeCloseTo(0, 4);

    const fp2RawBox = new THREE.Box3(new THREE.Vector3(-0.0275, -0.0275, 0), new THREE.Vector3(0.0275, 0.0275, 0.04));
    const fp2Local = computeMepAlignedLocalTransform(
      fp2RawBox,
      { width: 58, depth: 58, height: 28 },
      'top',
      'center',
      MEP_GLB_ASSET_OVERRIDES.sensor_motion
    );
    expect(fp2Local.localAlignedBox.max.y).toBeCloseTo(0, 4);

    // 3. Recessed speaker & bathroom heater embed their back cans above y=0
    const spkRawBox = new THREE.Box3(new THREE.Vector3(-0.1, -0.08, -0.1), new THREE.Vector3(0.1, 0, 0.1));
    const spkLocal = computeMepAlignedLocalTransform(
      spkRawBox,
      { width: 200, depth: 200, height: 80 },
      'top',
      'center',
      MEP_GLB_ASSET_OVERRIDES.ceiling_bgm_speaker
    );
    expect(spkLocal.localAlignedBox.min.y).toBeCloseTo(-(MEP_GLB_ASSET_OVERRIDES.ceiling_bgm_speaker.recessTrimExposeMm! / 1000), 4);
    expect(spkLocal.localAlignedBox.max.y).toBeGreaterThan(0.055);
  });

  it('punches physical circular ceiling cutouts for real downlights/spotlights while preserving parapet & soffit height contracts', () => {
    const planWithLights = build160CeilingTestPlan();
    const planWithoutLights: FloorPlanSpec = {
      ...planWithLights,
      items: planWithLights.items.filter((i) => i.assetId !== 'downlight_fixture' && i.assetId !== 'spotlight_fixture'),
    };
    const ceilingWith = createFirstPersonCeilingController(compileFloorPlan(planWithLights, COMPILE_CTX));
    const ceilingWithout = createFirstPersonCeilingController(compileFloorPlan(planWithoutLights, COMPILE_CTX));
    try {
      const whiteWith = ceilingWith.root.getObjectByName('first_person_indoor_ceiling') as THREE.Mesh;
      const whiteWithout = ceilingWithout.root.getObjectByName('first_person_indoor_ceiling') as THREE.Mesh;
      const blackTrim = ceilingWith.root.getObjectByName('first_person_ceiling_black_trim') as THREE.Mesh;

      // Circular cutouts add real multi-segment hole vertices in BOTH coffer and flat gypsum slabs (curveSegments >= 12)
      expect(whiteWith.geometry.getAttribute('position').count).toBeGreaterThan(
        whiteWithout.geometry.getAttribute('position').count + 80
      );

      // Dedicated flat-room-only hole guard: a single downlight in flat entry/bath must punch >= 24 hole vertices (never curveSegments=1 degenerate dot)
      const planFlatOnlyLight: FloorPlanSpec = {
        ...planWithoutLights,
        items: [...planWithoutLights.items, planWithLights.items.find((i) => i.id === 'l1_entry_downlight')!],
      };
      const ceilingFlatOnly = createFirstPersonCeilingController(compileFloorPlan(planFlatOnlyLight, COMPILE_CTX));
      try {
        const whiteFlatOnly = ceilingFlatOnly.root.getObjectByName('first_person_indoor_ceiling') as THREE.Mesh;
        expect(whiteFlatOnly.geometry.getAttribute('position').count).toBeGreaterThan(
          whiteWithout.geometry.getAttribute('position').count + 24
        );
      } finally {
        ceilingFlatOnly.dispose();
      }

      // Preserve Issue #667 (min.y >= 2.55) & Issue #682 (whiteSlab <= 2.801, roof deck covers recessed cavity > 2.84)
      whiteWith.geometry.computeBoundingBox();
      blackTrim.geometry.computeBoundingBox();
      expect(whiteWith.geometry.boundingBox!.min.y).toBeGreaterThanOrEqual(2.55);
      expect(whiteWith.geometry.boundingBox!.max.y).toBeLessThanOrEqual(2.801);
      expect(blackTrim.geometry.boundingBox!.max.y).toBeGreaterThan(2.84);
    } finally {
      ceilingWith.dispose();
      ceilingWithout.dispose();
    }
  });

  it('snaps all ceiling MEP items (instanced & non-instanced) flush to 2665/2785mm in FP mode and restores cleanly on exit', async () => {
    setGlbLoadHandlerForTest(async (url) => makeMockMepPrototype(url));
    const plan160 = build160CeilingTestPlan();
    const compiled160 = compileFloorPlan(plan160, COMPILE_CTX);
    const mats = createWhiteModelMaterials();
    const built = buildThreeFloorPlan(compiled160, mats, { glbOverrides: {}, mepGlbOverrides: MEP_GLB_ASSET_OVERRIDES });
    try {
      await built.glbReadyPromise;
      // Enable settled batch BEFORE entering FP mode to test non-instanced cache invalidation/rebuild!
      built.setSettledBatchEnabled?.(true);
      expect(built.getSettledBatchStats?.().active).toBe(true);

      // Enter first-person ceiling mode
      built.setFirstPersonCeilingMode?.(true);
      const checkedIds = [
        'v2_living_cam', 'v1_entry_cam', 's2_entry_fp2', 'l6_living_track',
        'l7_living_spot', 'l1_entry_downlight', 'n2_living_ap', 'bath_heater', 'bath_downlight',
      ];
      for (const id of checkedIds) {
        const entry = built.itemGroups.get(id)!;
        expect(entry).toBeDefined();
        const expectedYM = getFirstPersonCeilingHeightAtM(compiled160, entry.resolved.xMm / 1000, entry.resolved.yMm / 1000);
        expect(expectedYM === FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000 || expectedYM === FIRST_PERSON_CEILING_RECESS_TOP_MM / 1000).toBe(true);
        expect(entry.group.position.y).toBeCloseTo(expectedYM, 4);
        // Frozen static matrixWorld must also match updated Y!
        expect(entry.group.matrixWorld.elements[13]).toBeCloseTo(expectedYM, 4);
      }

      // Verify InstancedMesh world matrices for instanced ceiling items (track, spotlight, FP2) also moved to FP ceiling Y!
      const instancedMeshes: THREE.InstancedMesh[] = [];
      built.root.traverse((o) => {
        if (o instanceof THREE.InstancedMesh && o.name.startsWith('mep_inst_')) instancedMeshes.push(o);
      });
      expect(instancedMeshes.length).toBeGreaterThan(0);
      const m4 = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      for (const im of instancedMeshes) {
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, m4);
          pos.setFromMatrixPosition(m4);
          // Every instanced ceiling item must sit within [2.60m, 2.86m], never stuck at 2.40m or 2.80m+floating
          expect(pos.y).toBeGreaterThan(2.60);
          expect(pos.y).toBeLessThan(2.86);
        }
      }

      // Exit first-person ceiling mode -> every item restores to original compiled elevation!
      built.setFirstPersonCeilingMode?.(false);
      for (const id of checkedIds) {
        const entry = built.itemGroups.get(id)!;
        expect(entry.group.position.y).toBeCloseTo(entry.resolved.elevationMm / 1000, 4);
        expect(entry.group.matrixWorld.elements[13]).toBeCloseTo(entry.resolved.elevationMm / 1000, 4);
      }
    } finally {
      built.disposeDynamicMaterials();
      mats.dispose();
    }
  });

  it('syncs recessed aperture FX & security camera FX podY to ceiling-flush heights in FP mode while keeping wall cameras fixed', () => {
    const plan160 = build160CeilingTestPlan();
    const compiled160 = compileFloorPlan(plan160, COMPILE_CTX);
    const smartState = deriveSmartHomeState(compiled160);
    const fx = createSmartEffectsController(compiled160, { heroMode: false });
    try {
      fx.update(smartState, 0.016, 1.0, 'night', new Set(), undefined, false);

      // 1. Recessed spotlight aperture FX sits deep inside the anti-glare baffle (+0.022m local Y, r=17mm), NOT floating below the bezel
      const spotFxGroup = fx.root.getObjectByName('fx_aperture_l7_living_spot');
      expect(spotFxGroup).toBeDefined();
      const spotDisc = spotFxGroup!.children[0] as THREE.Mesh;
      expect(spotDisc.position.y).toBeCloseTo(0.022, 4);

      const spotItem = compiled160.resolvedItems.find((i) => i.spec.id === 'l7_living_spot')!;
      const expectedFpSpotYM = getFirstPersonCeilingHeightAtM(compiled160, spotItem.xMm / 1000, spotItem.yMm / 1000);
      expect(spotFxGroup!.position.y).toBeCloseTo(spotItem.elevationMm / 1000, 4);

      // 2. Security camera rig uses true ceiling-mounted elevation: FOV podY aligned to Optical_Lens_Glass (-40.4mm), LED at 12-o'clock indicator (-26.6mm)
      const camItem = compiled160.resolvedItems.find((i) => i.spec.id === 'v2_living_cam')!;
      const camState = smartState.security.cameras.find((c) => c.itemId === 'v2_living_cam');
      expect(camState).toBeDefined();
      const camRigGroup = fx.getDeviceObject('camera', camState!.id);
      expect(camRigGroup).toBeDefined();
      const findLedPos = (root: THREE.Object3D): THREE.Vector3 => {
        const out: THREE.Vector3[] = [];
        root.traverse((o) => {
          if (o instanceof THREE.Mesh && o.renderOrder === 8 && o.position.y > 1.5) out.push(o.position);
        });
        return out[0];
      };
      const findHitY = (root: THREE.Object3D): number => {
        const ys: number[] = [];
        root.traverse((o) => {
          if (o instanceof THREE.Mesh && o.layers.isEnabled(2) && o.position.y > 1.5) ys.push(o.position.y);
        });
        return ys[0];
      };
      expect(findHitY(camRigGroup!)).toBeCloseTo(2.8 - SMART_CAMERA_LENS_DROP_M, 3);
      expect(findLedPos(camRigGroup!).y).toBeCloseTo(2.8 - SMART_CAMERA_LED_DROP_M, 3);
      expect(findLedPos(camRigGroup!).z).toBeCloseTo(SMART_CAMERA_LED_Z_M, 4);

      // Enter FP mode -> both aperture FX and camera LED/podY shift flush to FP ceiling!
      fx.setFirstPersonCeilingMode?.(true);
      fx.update(smartState, 0.016, 1.016, 'night', new Set(), undefined, false);
      expect(spotFxGroup!.position.y).toBeCloseTo(expectedFpSpotYM, 4);
      const expectedFpCamYM = getFirstPersonCeilingHeightAtM(compiled160, camItem.xMm / 1000, camItem.yMm / 1000);
      expect(findHitY(camRigGroup!)).toBeCloseTo(expectedFpCamYM - SMART_CAMERA_LENS_DROP_M, 3);
      expect(findLedPos(camRigGroup!).y).toBeCloseTo(expectedFpCamYM - SMART_CAMERA_LED_DROP_M, 3);

      // Exit FP mode -> both restore cleanly!
      fx.setFirstPersonCeilingMode?.(false);
      fx.update(smartState, 0.016, 1.032, 'night', new Set(), undefined, false);
      expect(spotFxGroup!.position.y).toBeCloseTo(spotItem.elevationMm / 1000, 4);
      expect(findHitY(camRigGroup!)).toBeCloseTo(2.8 - SMART_CAMERA_LENS_DROP_M, 3);
      expect(findLedPos(camRigGroup!).y).toBeCloseTo(2.8 - SMART_CAMERA_LED_DROP_M, 3);
    } finally {
      fx.dispose();
    }

    // Also verify 180㎡ wall-top garage camera FX aligns to 2.68m rendered wall top in overview and snaps flush to 2.665m FP ceiling!
    const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, COMPILE_CTX);
    const state180 = deriveSmartHomeState(compiled180);
    const fx180 = createSmartEffectsController(compiled180, { heroMode: false });
    try {
      fx180.update(state180, 0.016, 1.0, 'night', new Set(), undefined, false);
      const garageCamState = state180.security.cameras.find((c) => c.itemId === 'garage_cam_1');
      expect(garageCamState).toBeDefined();
      const rig180 = fx180.getDeviceObject('camera', garageCamState!.id);
      const ledYs = (): number[] => {
        const out: number[] = [];
        rig180?.traverse((o) => { if (o instanceof THREE.Mesh && o.renderOrder === 8 && o.position.y > 1.5) out.push(o.position.y); });
        return out;
      };
      const hitYs = (): number[] => {
        const out: number[] = [];
        rig180?.traverse((o) => { if (o instanceof THREE.Mesh && o.layers.isEnabled(2) && o.position.y > 1.5) out.push(o.position.y); });
        return out;
      };
      const wallTopM = RENDERED_FULL_WALL_MAX_HEIGHT_MM / 1000;
      expect(ledYs()[0]).toBeCloseTo(wallTopM - SMART_CAMERA_LED_DROP_M, 3);
      expect(hitYs()[0]).toBeCloseTo(wallTopM - SMART_CAMERA_LENS_DROP_M, 3);
      fx180.setFirstPersonCeilingMode?.(true);
      expect(ledYs()[0]).toBeCloseTo(FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000 - SMART_CAMERA_LED_DROP_M, 3);
      expect(hitYs()[0]).toBeCloseTo(FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000 - SMART_CAMERA_LENS_DROP_M, 3);
      fx180.setFirstPersonCeilingMode?.(false);
      expect(ledYs()[0]).toBeCloseTo(wallTopM - SMART_CAMERA_LED_DROP_M, 3);
      expect(hitYs()[0]).toBeCloseTo(wallTopM - SMART_CAMERA_LENS_DROP_M, 3);
    } finally {
      fx180.dispose();
    }

    // Smoke-check 110㎡ ceiling sync builds and toggles with zero error
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const mats110 = createWhiteModelMaterials();
    const built110 = buildThreeFloorPlan(compiled110, mats110, { glbOverrides: {}, mepGlbOverrides: {} });
    try {
      built110.setFirstPersonCeilingMode?.(true);
      built110.setFirstPersonCeilingMode?.(false);
    } finally {
      built110.disposeDynamicMaterials();
      mats110.dispose();
    }
  });

  it('mounts DeepSeek v3 ultra-thin dome smart_camera.glb (104×104×64mm) from external blender-pack with 0mm top flush, 2 DC preserved PBR+AO+Clearcoat, and exact 22° lens FOV alignment (#730)', async () => {
    const repoPublicDir = path.resolve(HERE, '../../public');
    const twin3dPublicDir = path.resolve(HERE, '../public');
    const extPath = path.join(repoPublicDir, 'models', 'blender-pack', 'smart_camera.glb');
    const legacyPath = path.join(twin3dPublicDir, 'models', 'smart_camera.glb');

    expect(fs.existsSync(extPath)).toBe(true);
    expect(fs.existsSync(legacyPath)).toBe(false);

    const buf = fs.readFileSync(extPath);
    expect(buf.length).toBeLessThanOrEqual(165 * 1024);
    expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
    expect(buf.readUInt32LE(4)).toBe(2);
    const jsonLen = buf.readUInt32LE(12);
    const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
    expect(jsonText).not.toMatch(/https?:\/\//i);

    const gltf = JSON.parse(jsonText) as {
      extensionsUsed?: string[];
      meshes?: Array<{ name?: string; primitives?: Array<{ attributes?: { POSITION?: number } }> }>;
      materials?: Array<{ name?: string; occlusionTexture?: { texCoord?: number }; extensions?: Record<string, unknown> }>;
      accessors?: Array<{ min?: number[]; max?: number[] }>;
    };
    expect(gltf.extensionsUsed ?? []).toContain('KHR_draco_mesh_compression');
    expect(gltf.extensionsUsed ?? []).toContain('KHR_materials_clearcoat');
    expect(gltf.meshes ?? []).toHaveLength(2);

    const atlasMat = (gltf.materials ?? []).find((m) => m.name === 'Atlas_Opaque');
    const lensMat = (gltf.materials ?? []).find((m) => m.name === 'Optical_Lens_Glass');
    expect(atlasMat?.occlusionTexture?.texCoord).toBe(1);
    expect(lensMat?.extensions?.KHR_materials_clearcoat).toBeDefined();

    // v3 ultra-thin dome: Ø104×64mm, top plate strictly flush at y = 0.000, dome hangs to y = -0.064
    const bodyPosIdx = gltf.meshes![0].primitives![0].attributes!.POSITION!;
    const bodyAcc = gltf.accessors![bodyPosIdx];
    expect(bodyAcc.max![1]).toBeCloseTo(0, 4);
    expect(bodyAcc.min![1]).toBeCloseTo(-0.064, 3);
    expect(bodyAcc.max![0] - bodyAcc.min![0]).toBeCloseTo(0.104, 3);
    expect(bodyAcc.max![2] - bodyAcc.min![2]).toBeCloseTo(0.104, 3);

    // Optical_Lens_Glass center matches SMART_CAMERA_LENS_DROP_M (-0.0404m) and projects toward +Z
    const lensPosIdx = gltf.meshes![1].primitives![0].attributes!.POSITION!;
    const lensAcc = gltf.accessors![lensPosIdx];
    const lensCenterY = (lensAcc.min![1] + lensAcc.max![1]) * 0.5;
    expect(lensCenterY).toBeCloseTo(-SMART_CAMERA_LENS_DROP_M, 3);
    expect(lensAcc.max![2]).toBeGreaterThan(0.02);

    // Asset spec defaultSize matches v3 104×104×64mm
    const camAsset = getAssetDefinition('smart_camera')!;
    expect(camAsset.defaultSize).toEqual({ width: 104, depth: 104, height: 64 });

    // Showcase / Asset Lab FOV pan pivot aligns strictly to Optical_Lens_Glass center & 22° pitch
    const fxRig = createPoweredAssetFxRig(camAsset, camAsset.defaultSize, { showcaseContext: true });
    try {
      const panPivot = fxRig.root.getObjectByName('fx_camera_fov_pan_pivot')!;
      expect(panPivot.position.y).toBeCloseTo(-SMART_CAMERA_LENS_DROP_M, 3);
      expect(panPivot.position.z).toBeCloseTo(lensAcc.max![2], 3);
      // Center ray of cameraFan() slopes downward at ~22° (tan 22° ≈ 0.404)
      const fovSheet = fxRig.root.getObjectByName('fx_camera_fov_sheet') as THREE.Mesh;
      const fovPos = fovSheet.geometry.getAttribute('position');
      let farCenterY = 0;
      let farCenterZ = 0;
      for (let i = 0; i < fovPos.count; i++) {
        const x = fovPos.getX(i);
        const y = fovPos.getY(i);
        const z = fovPos.getZ(i);
        if (Math.abs(x) < 0.02 && z > farCenterZ) {
          farCenterZ = z;
          farCenterY = y;
        }
      }
      expect(farCenterZ).toBeGreaterThan(0.9);
      expect(-farCenterY / farCenterZ).toBeCloseTo(Math.tan((22 * Math.PI) / 180), 2);
    } finally {
      fxRig.dispose();
    }

    // Runtime mapping: external blender-pack + materialMode === 'preserve' (never legacy brushed_metal)
    const mapping = GLB_ASSET_OVERRIDES.smart_camera;
    expect(BLENDER_PACK_EXTERNAL_GLB_OVERRIDES.smart_camera).toBeDefined();
    expect(mapping.url).toBe(`${EXTERNAL_BLENDER_PACK_URL_PREFIX}smart_camera.glb`);
    expect(mapping.materialMode).toBe('preserve');
    expect(mapping.materialSlot).toBeUndefined();
    expect(mapping.preserveAspect).toBe(true);

    // Normalized load aligns top plate to y = 0.000, min.y = -0.064 with preserved 2 DC clearcoat & AO materials
    const mockProto = new THREE.Group();
    const mockBodyGeo = new THREE.BoxGeometry(0.104, 0.064, 0.104);
    mockBodyGeo.translate(0, -0.032, 0);
    const mockAoTex = new THREE.DataTexture(new Uint8Array([220, 220, 220, 255]), 1, 1);
    const mockAtlas = new THREE.MeshStandardMaterial({ name: 'Atlas_Opaque', aoMap: mockAoTex });
    const mockLens = new THREE.MeshPhysicalMaterial({ name: 'Optical_Lens_Glass', color: 0x0b1a36, roughness: 0.04, metalness: 0.72, clearcoat: 1.0 });
    const mockLensGeo = new THREE.SphereGeometry(0.011, 8, 8);
    mockLensGeo.translate(0, -0.0404, 0.0206);
    mockProto.add(new THREE.Mesh(mockBodyGeo, mockAtlas), new THREE.Mesh(mockLensGeo, mockLens));

    setGlbLoadHandlerForTest(async () => mockProto);
    const mats = createWhiteModelMaterials('night');
    try {
      const loaded = await loadNormalizedGlbAsset(mapping, camAsset.defaultSize, camAsset.pivotY, camAsset.pivotZ, mats, { assetId: 'smart_camera' });
      loaded.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(loaded);
      expect(box.max.y).toBeCloseTo(0, 4);
      expect(box.min.y).toBeCloseTo(-0.064, 3);
      expect(loaded.userData.glbMaterialMode).toBe('preserve');
      const matsOut: THREE.Material[] = [];
      loaded.traverse((o) => { if (o instanceof THREE.Mesh && !Array.isArray(o.material)) matsOut.push(o.material); });
      expect(matsOut).toHaveLength(2);
      const preservedLens = matsOut.find((m) => m.name === 'Optical_Lens_Glass') as THREE.MeshPhysicalMaterial | undefined;
      expect(preservedLens).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect(preservedLens!.clearcoat).toBeCloseTo(1.0, 2);
      expect(preservedLens!.envMapIntensity).toBeGreaterThanOrEqual(1.35);
    } finally {
      mats.dispose();
      mockBodyGeo.dispose();
      mockLensGeo.dispose();
      mockAtlas.dispose();
      mockLens.dispose();
      mockAoTex.dispose();
    }
  });
});

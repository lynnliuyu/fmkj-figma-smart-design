import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { catalogSection, filterCatalog } from '../src/assets/assetLabCatalog';
import { showcaseFrame, type LabShowcaseSlot } from '../src/assets/assetLabFraming';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { disposeObjectGeometries } from '../src/core/geometryUtils';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { DimensionsMm, FloorPlanSpec, WallSpec } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { atWorld, item, rect, room, wall } from '../src/demos/planHelpers';
import { getZonePreset } from '../src/presets';
import { isPointInPolygon2D } from '../src/smart/roomContourClamp';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { clipRayToWallsMm, prepareWallBoxes } from '../src/smart/visibilityGeometry';
import {
  buildItemFocusTargetMm,
  computeDeviceFocusPose,
} from '../src/viewer/deviceFocusCamera';

const matchingIds = (query: string, section: Parameters<typeof filterCatalog>[1] = 'all') =>
  filterCatalog(query, section).flatMap((g) => g.assets.map((a) => a.id));

function collectMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });
  return meshes;
}

function resolveDim(base: DimensionsMm, partial?: Partial<DimensionsMm>): DimensionsMm {
  return {
    width: partial?.width ?? base.width,
    depth: partial?.depth ?? base.depth,
    height: partial?.height ?? base.height,
  };
}

function makeTestSlot(assetId: string): LabShowcaseSlot {
  const asset = getAssetDefinition(assetId)!;
  return {
    slotId: `test_${assetId}`,
    asset,
    categoryId: 'hvac_ac',
    categoryOrder: 0,
    categoryTitle: 'test',
    gridCol: 0,
    gridRow: 0,
    worldX: 0,
    worldZ: 0,
    mountY: 0,
    scaleFactor: 1,
    plinthKind: 'round',
    focusDistance: 2.45,
  };
}

describe('#585 pantry_shelving & entry_steps high-craft assets', () => {
  it('registers pantry_shelving with multilingual keywords, shared named finishes, low DrawCalls, and wall-flush scaling', () => {
    const asset = getAssetDefinition('pantry_shelving');
    expect(asset).toBeDefined();
    expect(ALL_ASSETS.some((a) => a.id === 'pantry_shelving')).toBe(true);
    expect(catalogSection(asset!)).toBe('kitchen');
    expect(asset!.mountType).toBe('floor');
    expect(asset!.pivotY).toBe('bottom');
    expect(asset!.pivotZ).toBe('back');

    for (const kw of ['储藏间', '家政间', '洗衣房', 'Despensa', 'Lavadero', 'pantry', 'utility']) {
      expect(matchingIds(kw), `keyword ${kw}`).toContain('pantry_shelving');
    }

    const frame = showcaseFrame(makeTestSlot('pantry_shelving'), 16 / 9);
    expect(frame.position.distanceTo(frame.target)).toBeGreaterThan(1.8);

    const materials = createWhiteModelMaterials('night');
    const builtGroups: THREE.Group[] = [];
    try {
      const sizes: DimensionsMm[] = [
        resolveDim(asset!.defaultSize, asset!.minSize),
        asset!.defaultSize,
        resolveDim(asset!.defaultSize, asset!.maxSize),
      ];
      const sharedMatsByInstance: Array<Set<THREE.Material>> = [];

      for (const size of sizes) {
        const group = asset!.build({
          size,
          materials,
          showEdges: false,
          params: { assetLabDetail: true },
        });
        builtGroups.push(group);

        const box = new THREE.Box3().setFromObject(group);
        const tolM = 0.004;
        // 严守贴墙零穿模与贴地零浮空契约：x ∈ [-w/2, w/2], y ∈ [0, h], z ∈ [0, d]
        expect(box.min.y).toBeGreaterThanOrEqual(-tolM);
        expect(box.min.y).toBeLessThanOrEqual(tolM);
        expect(box.max.y).toBeLessThanOrEqual(size.height / 1000 + tolM);
        expect(box.max.y).toBeGreaterThanOrEqual(size.height / 1000 - 0.03);
        expect(box.min.z).toBeGreaterThanOrEqual(-tolM);
        expect(box.max.z).toBeLessThanOrEqual(size.depth / 1000 + tolM);
        expect(box.min.x).toBeGreaterThanOrEqual(-size.width / 2000 - tolM);
        expect(box.max.x).toBeLessThanOrEqual(size.width / 2000 + tolM);

        const meshes = collectMeshes(group);
        // 严控 DrawCalls：6 共享命名材质 + 最多 2 嵌入灯槽节点
        expect(meshes.length).toBeGreaterThanOrEqual(5);
        expect(meshes.length).toBeLessThanOrEqual(8);

        const names = new Set(meshes.map((m) => (m.material as THREE.Material).name));
        expect(names.has('Pantry_MatteCharcoal')).toBe(true);
        expect(names.has('Pantry_WarmOak')).toBe(true);
        expect(names.has('Pantry_CashmereDoor')).toBe(true);
        expect(names.has('Pantry_WovenBin')).toBe(true);
        expect(names.has('Pantry_CeramicJar')).toBe(true);

        const namedMats = new Set(
          meshes
            .map((m) => m.material as THREE.Material)
            .filter((mat) => mat.name.startsWith('Pantry_'))
        );
        sharedMatsByInstance.push(namedMats);
      }

      // 多次实例严格共享同一套命名材质引用，跨实例可合批
      expect(sharedMatsByInstance[0]).toEqual(sharedMatsByInstance[1]);
      expect(sharedMatsByInstance[1]).toEqual(sharedMatsByInstance[2]);
    } finally {
      for (const g of builtGroups) disposeObjectGeometries(g);
      materials.dispose();
    }
  });

  it('registers entry_steps with outdoor keywords, floor-flush treads, low DrawCalls, and night-mode embedded step LED glow', () => {
    const asset = getAssetDefinition('entry_steps');
    expect(asset).toBeDefined();
    expect(ALL_ASSETS.some((a) => a.id === 'entry_steps')).toBe(true);
    expect(catalogSection(asset!)).toBe('outdoor');
    expect(asset!.mountType).toBe('floor');
    expect(asset!.pivotY).toBe('bottom');
    expect(asset!.pivotZ).toBe('center');
    expect(asset!.ignoreFloorCollision).toBe(true);

    for (const kw of ['入户台阶', '室外台阶', '玄关踏步', 'entry steps', 'porch steps']) {
      expect(matchingIds(kw), `keyword ${kw}`).toContain('entry_steps');
    }

    const frame = showcaseFrame(makeTestSlot('entry_steps'), 16 / 9);
    expect(frame.position.distanceTo(frame.target)).toBeGreaterThan(2.0);

    const materials = createWhiteModelMaterials('night');
    const builtGroups: THREE.Group[] = [];
    try {
      const sizes: DimensionsMm[] = [
        resolveDim(asset!.defaultSize, asset!.minSize),
        asset!.defaultSize,
        resolveDim(asset!.defaultSize, asset!.maxSize),
      ];
      for (const size of sizes) {
        const group = asset!.build({
          size,
          materials,
          showEdges: false,
          params: { assetLabDetail: true },
        });
        builtGroups.push(group);

        const box = new THREE.Box3().setFromObject(group);
        const tolM = 0.004;
        // 严守贴地精准落位零穿模零浮空：y ∈ [0, h], x ∈ [-w/2, w/2], z ∈ [-d/2, d/2]
        expect(box.min.y).toBeGreaterThanOrEqual(-tolM);
        expect(box.min.y).toBeLessThanOrEqual(tolM);
        expect(box.max.y).toBeLessThanOrEqual(size.height / 1000 + tolM);
        expect(box.max.y).toBeGreaterThanOrEqual(size.height / 1000 - 0.02);
        expect(box.min.x).toBeGreaterThanOrEqual(-size.width / 2000 - tolM);
        expect(box.max.x).toBeLessThanOrEqual(size.width / 2000 + tolM);
        expect(box.min.z).toBeGreaterThanOrEqual(-size.depth / 2000 - tolM);
        expect(box.max.z).toBeLessThanOrEqual(size.depth / 2000 + tolM);

        const meshes = collectMeshes(group);
        // 4 石材/金属共享网格 + 1 合并灯槽壳 + 1 合并暖光漫射条 = 6 DrawCalls
        expect(meshes.length).toBeLessThanOrEqual(6);

        const names = new Set(meshes.map((m) => (m.material as THREE.Material).name));
        expect(names.has('EntrySteps_LimestoneTread')).toBe(true);
        expect(names.has('EntrySteps_ShadowRiser')).toBe(true);
        expect(names.has('EntrySteps_CheekWall')).toBe(true);
        expect(names.has('EntrySteps_BronzeTrim')).toBe(true);

        const ledDiffuser = group.getObjectByName('entry_steps_led_diffuser') as THREE.Mesh | undefined;
        expect(ledDiffuser).toBeInstanceOf(THREE.Mesh);
        expect(ledDiffuser!.userData.isEmbeddedLightStrip).toBe(true);
        expect(ledDiffuser!.userData.embeddedStripZone).toBe('cabinet_under');
        expect((ledDiffuser!.material as THREE.MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0.5);
      }

      // 日间显式关闭夜光参数时，踏步灯槽呈现素雅无自发光漫射条
      const dayGroup = asset!.build({
        size: asset!.defaultSize,
        materials,
        showEdges: false,
        params: { assetLabDetail: true, nightGlow: false },
      });
      builtGroups.push(dayGroup);
      const dayLed = dayGroup.getObjectByName('entry_steps_led_diffuser') as THREE.Mesh;
      expect((dayLed.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);
    } finally {
      for (const g of builtGroups) disposeObjectGeometries(g);
      materials.dispose();
    }
  });

  it('drives entry_steps recessed tread LEDs via sceneCompiler night vs off lighting states', () => {
    const plan: FloorPlanSpec = {
      meta: { id: 'villa_entry_steps_test', name: 'Villa Entry Steps Test', unit: 'mm' },
      walls: [
        wall('W_N', 0, 0, 6000, 0, 'exterior'),
        wall('W_E', 6000, 0, 6000, 5000, 'exterior'),
        wall('W_S', 6000, 5000, 0, 5000, 'exterior'),
        wall('W_W', 0, 5000, 0, 0, 'exterior'),
      ],
      openings: [],
      rooms: [
        room('living', '客厅', 'living', rect(0, 0, 6000, 5000)),
        room('porch', '入户门廊', 'porch', rect(1600, 5000, 4400, 7200)),
      ],
      items: [
        item('cab_entry', 'entry_cabinet', '玄关柜', 'living', atWorld(1200, 4600)),
        item('villa_steps', 'entry_steps', '入户台阶', 'porch', atWorld(3000, 6000)),
      ],
    };

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {} });
    try {
      const stepsGroup = built.itemGroups.get('villa_steps')!.group;
      const diffuser = stepsGroup.getObjectByName('entry_steps_led_diffuser') as THREE.Mesh;
      expect(diffuser).toBeInstanceOf(THREE.Mesh);

      const nightState = deriveSmartHomeState(compiled, 'home');
      built.syncEmbeddedLightStrips(nightState.lightStrips, 'night');
      expect((diffuser.material as THREE.MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0.4);

      const offState = deriveSmartHomeState(compiled, 'away');
      built.syncEmbeddedLightStrips(offState.lightStrips, 'sunny');
      expect((diffuser.material as THREE.MeshStandardMaterial).emissiveIntensity).toBe(0);
    } finally {
      built.disposeDynamicMaterials();
      disposeObjectGeometries(built.root);
      materials.dispose();
    }
  });
});

describe('#585 deviceFocusCamera small-room & exterior-wall occlusion fix', () => {
  function buildVillaWithCornerLaundry(corner: 'NW' | 'NE' | 'SW' | 'SE', laundryW = 1800, laundryD = 2200) {
    const houseW = 10000;
    const houseD = 8000;
    const lx0 = corner.includes('W') ? 0 : houseW - laundryW;
    const lx1 = lx0 + laundryW;
    const ly0 = corner.includes('N') ? 0 : houseD - laundryD;
    const ly1 = ly0 + laundryD;

    const walls: WallSpec[] = [
      wall('EXT_N', 0, 0, houseW, 0, 'exterior'),
      wall('EXT_E', houseW, 0, houseW, houseD, 'exterior'),
      wall('EXT_S', houseW, houseD, 0, houseD, 'exterior'),
      wall('EXT_W', 0, houseD, 0, 0, 'exterior'),
      // 洗衣房两面内隔墙
      wall(
        'INT_V',
        corner.includes('W') ? lx1 : lx0,
        ly0,
        corner.includes('W') ? lx1 : lx0,
        ly1,
        'interior'
      ),
      wall(
        'INT_H',
        lx0,
        corner.includes('N') ? ly1 : ly0,
        lx1,
        corner.includes('N') ? ly1 : ly0,
        'interior'
      ),
    ];

    const laundryPoly = rect(lx0, ly0, lx1, ly1);
    const housePoly = rect(0, 0, houseW, houseD);

    // 把 L1 洗衣房吸顶灯与筒灯放在贴外墙侧（复现西班牙 H 型独栋实测缺陷）
    const nearExtX = corner.includes('W') ? lx0 + 480 : lx1 - 480;
    const nearExtY = corner.includes('N') ? ly0 + 520 : ly1 - 520;
    const centerX = (lx0 + lx1) * 0.5;
    const centerY = (ly0 + ly1) * 0.5;

    const plan: FloorPlanSpec = {
      meta: { id: `spanish_villa_${corner}`, name: `Spanish Villa ${corner}`, unit: 'mm' },
      walls,
      openings: [],
      rooms: [
        room('laundry', 'L1 洗衣房', 'kitchen', laundryPoly),
        room('hall', '主厅', 'living', housePoly),
        room('porch_out', '室外入户门廊', 'porch', rect(3500, houseD, 6500, houseD + 2200)),
      ],
      items: [
        item('l1_laundry_ceiling', 'ceiling_light', 'L1 洗衣房吸顶灯', 'laundry', atWorld(nearExtX, nearExtY)),
        item('l1_laundry_downlight', 'downlight_fixture', 'L1 洗衣房筒灯', 'laundry', atWorld(centerX, centerY)),
        item('l1_laundry_pantry', 'pantry_shelving', 'L1 储藏架', 'laundry', atWorld(centerX, nearExtY)),
        item('ext_steps', 'entry_steps', '室外入户台阶', 'porch_out', atWorld(houseW * 0.5, houseD + 1100)),
      ],
    };

    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    return { compiled, laundryPoly, housePoly, exteriorWalls: walls.filter((w) => w.type === 'exterior') };
  }

  it.each(['NW', 'NE', 'SW', 'SE'] as const)(
    'keeps camera inside small %s exterior-corner laundry room with zero exterior-wall occlusion for ceiling lights and pantry',
    (corner) => {
      const { compiled, laundryPoly, housePoly, exteriorWalls } = buildVillaWithCornerLaundry(corner);
      const extBoxes = prepareWallBoxes(exteriorWalls, compiled.standards);
      const allBoxes = prepareWallBoxes(compiled.spec.walls, compiled.standards);

      for (const itemId of ['l1_laundry_ceiling', 'l1_laundry_downlight', 'l1_laundry_pantry']) {
        const resolved = compiled.resolvedItems.find((i) => i.spec.id === itemId)!;
        expect(resolved, itemId).toBeDefined();

        const focus = buildItemFocusTargetMm(resolved, compiled);
        expect(focus.inwardDir, `${corner}:${itemId} inwardDir`).toBeDefined();

        const pose = computeDeviceFocusPose(focus);
        const camXMm = pose.pos.x * 1000;
        const camZMm = pose.pos.z * 1000;
        const dxMm = camXMm - focus.x;
        const dzMm = camZMm - focus.z;
        const horizDistMm = Math.hypot(dxMm, dzMm);
        expect(horizDistMm).toBeGreaterThan(260);

        // 1. 聚焦相机绝不能落到外墙外侧，必须留在建筑与小房间内部
        expect(
          isPointInPolygon2D(camXMm, camZMm, housePoly),
          `${corner}:${itemId} camera must stay inside house (${camXMm.toFixed(0)}, ${camZMm.toFixed(0)})`
        ).toBe(true);
        expect(
          isPointInPolygon2D(camXMm, camZMm, laundryPoly),
          `${corner}:${itemId} camera must stay inside laundry room (${camXMm.toFixed(0)}, ${camZMm.toFixed(0)})`
        ).toBe(true);

        // 2. 目标到相机射线穿越 0 面外墙与 0 面室内实墙
        const ux = dxMm / horizDistMm;
        const uz = dzMm / horizDistMm;
        const extClearMm = clipRayToWallsMm(
          [focus.x, focus.z],
          ux,
          uz,
          3600,
          exteriorWalls,
          compiled.standards,
          extBoxes
        );
        const allClearMm = clipRayToWallsMm(
          [focus.x, focus.z],
          ux,
          uz,
          3600,
          compiled.spec.walls,
          compiled.standards,
          allBoxes
        );
        expect(extClearMm, `${corner}:${itemId} must not cross exterior wall`).toBeGreaterThan(horizDistMm);
        expect(allClearMm, `${corner}:${itemId} must not cross any room wall`).toBeGreaterThan(horizDistMm);

        // 3. 合理俯视角度（向下俯看灯具与设备本体，绝不仰拍或贴平）
        const elevDeg = (Math.atan2(pose.pos.y - pose.target.y, horizDistMm / 1000) * 180) / Math.PI;
        expect(elevDeg, `${corner}:${itemId} elevation`).toBeGreaterThanOrEqual(35);
        expect(elevDeg, `${corner}:${itemId} elevation`).toBeLessThanOrEqual(62);
      }

      // 室外入户台阶应站在建筑外侧开阔面观察，不隔着南外墙回看
      const stepsResolved = compiled.resolvedItems.find((i) => i.spec.id === 'ext_steps')!;
      const stepsFocus = buildItemFocusTargetMm(stepsResolved, compiled);
      const stepsPose = computeDeviceFocusPose(stepsFocus);
      const sDx = stepsPose.pos.x * 1000 - stepsFocus.x;
      const sDz = stepsPose.pos.z * 1000 - stepsFocus.z;
      const sHoriz = Math.hypot(sDx, sDz);
      const sExtClear = clipRayToWallsMm(
        [stepsFocus.x, stepsFocus.z],
        sDx / sHoriz,
        sDz / sHoriz,
        3600,
        exteriorWalls,
        compiled.standards,
        extBoxes
      );
      expect(sExtClear, `${corner}:ext_steps must not look through exterior wall`).toBeGreaterThan(sHoriz);
    }
  );

  it('keeps ultra-compact 1.2m × 1.4m utility closet ceiling light unobstructed inside exterior boundary', () => {
    const { compiled, housePoly, exteriorWalls } = buildVillaWithCornerLaundry('SW', 1200, 1400);
    const extBoxes = prepareWallBoxes(exteriorWalls, compiled.standards);
    const lamp = compiled.resolvedItems.find((i) => i.spec.id === 'l1_laundry_ceiling')!;
    const focus = buildItemFocusTargetMm(lamp, compiled);
    const pose = computeDeviceFocusPose(focus);

    const camXMm = pose.pos.x * 1000;
    const camZMm = pose.pos.z * 1000;
    const horizDistMm = Math.hypot(camXMm - focus.x, camZMm - focus.z);
    expect(isPointInPolygon2D(camXMm, camZMm, housePoly)).toBe(true);
    const extClearMm = clipRayToWallsMm(
      [focus.x, focus.z],
      (camXMm - focus.x) / horizDistMm,
      (camZMm - focus.z) / horizDistMm,
      3600,
      exteriorWalls,
      compiled.standards,
      extBoxes
    );
    expect(extClearMm).toBeGreaterThan(horizDistMm);
    expect(pose.pos.y).toBeGreaterThan(pose.target.y + 0.7);
  });

  it('prevents every ceiling light across all bundled demo residences from placing the camera across an exterior wall', () => {
    for (const demo of DEMO_FLOOR_PLANS) {
      const compiled = compileFloorPlan(demo, { getAsset: getAssetDefinition, getPreset: getZonePreset });
      const exteriorWalls = compiled.spec.walls.filter((w) => w.type === 'exterior');
      const extBoxes = prepareWallBoxes(exteriorWalls, compiled.standards);

      const ceilingLights = compiled.resolvedItems.filter((i) => i.asset.mountType === 'ceiling');
      expect(ceilingLights.length).toBeGreaterThan(0);

      for (const light of ceilingLights) {
        const focus = buildItemFocusTargetMm(light, compiled);
        const pose = computeDeviceFocusPose(focus);
        const dxMm = pose.pos.x * 1000 - focus.x;
        const dzMm = pose.pos.z * 1000 - focus.z;
        const horizDistMm = Math.hypot(dxMm, dzMm);
        if (horizDistMm < 1) continue;
        const extClearMm = clipRayToWallsMm(
          [focus.x, focus.z],
          dxMm / horizDistMm,
          dzMm / horizDistMm,
          3600,
          exteriorWalls,
          compiled.standards,
          extBoxes
        );
        expect(
          extClearMm,
          `${demo.meta.id}:${light.spec.id} focus ray must not cross exterior wall`
        ).toBeGreaterThan(horizDistMm);
      }
    }
  });
});

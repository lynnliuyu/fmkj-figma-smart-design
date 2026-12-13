import * as THREE from 'three';
import { WIFI_PANEL_HALF_ANGLE, wifiRadiusM } from '../src/assets/poweredEffectsWifiCoverage';
import { describe, expect, it } from 'vitest';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  buildThreeFloorPlan,
  classifyAssetMaterialGroup,
  compileFloorPlan,
  isInteractiveDeviceAsset,
} from '../src/core/sceneCompiler';
import { buildCompactAiManifest, parseFloorPlanJson } from '../src/core/schema';
import { DEFAULT_RESIDENTIAL_STANDARDS, lookupStandardValue, resolveStandards } from '../src/core/standards';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { ALL_ZONE_PRESETS, getZonePreset } from '../src/presets';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';

describe('Architectural White-Model 3D Engine', () => {
  it('registers all standard assets with unique IDs and valid non-empty 3D geometry', () => {
    expect(ALL_ASSETS.length).toBeGreaterThanOrEqual(48);

    const ids = new Set<string>();
    const materials = createWhiteModelMaterials('night');

    try {
      for (const asset of ALL_ASSETS) {
        expect(ids.has(asset.id)).toBe(false);
        ids.add(asset.id);

        const group = asset.build({
          size: asset.defaultSize,
          materials,
          showEdges: true,
        });

        expect(group).toBeInstanceOf(THREE.Group);
        expect(group.children.length).toBeGreaterThan(0);

        const box = new THREE.Box3().setFromObject(group);
        expect(box.isEmpty()).toBe(false);
        expect(Number.isFinite(box.min.x)).toBe(true);
        expect(Number.isFinite(box.max.y)).toBe(true);
        expect(Number.isFinite(box.max.z)).toBe(true);

        // 验证 pivotY 约定（允许 25mm 几何造型微调余量）
        if (asset.pivotY === 'bottom') {
          expect(box.min.y).toBeGreaterThanOrEqual(-0.03);
        } else if (asset.pivotY === 'top') {
          expect(box.max.y).toBeLessThanOrEqual(0.03);
        }

        // 验证 pivotZ === 'back' 贴墙背面约定
        if (asset.pivotZ === 'back') {
          expect(box.min.z).toBeGreaterThanOrEqual(-0.04);
        }
      }
    } finally {
      materials.dispose();
    }
  });

  it('resolves China residential standards and overrides accurately', () => {
    const std = resolveStandards({
      architecture: { ceilingHeight: 3000 },
      mep: { switchHeight: 1350 },
    });
    expect(std.architecture.ceilingHeight).toBe(3000);
    expect(std.mep.switchHeight).toBe(1350);
    expect(std.mep.generalSocketHeight).toBe(DEFAULT_RESIDENTIAL_STANDARDS.mep.generalSocketHeight);

    const looked = lookupStandardValue(std, 'mep.switchHeight');
    expect(looked?.value).toBe(1350);
  });

  it('compiles all demo floor plans cleanly with valid schema, solved anchors, and Three.js scene', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      for (const plan of DEMO_FLOOR_PLANS) {
        const parsed = parseFloorPlanJson(JSON.stringify(plan));
        expect(parsed.ok).toBe(true);

        const compiled = compileFloorPlan(plan, {
          getAsset: getAssetDefinition,
          getPreset: getZonePreset,
        });

        expect(compiled.resolvedItems.length).toBeGreaterThan(15);
        expect(compiled.roomMetrics.length).toBe(plan.rooms.length);

        const unknownErrors = compiled.issues.filter((i) => i.code === 'UNKNOWN_ASSET');
        expect(unknownErrors).toEqual([]);

        const fallbackWarnings = compiled.issues.filter((i) => i.code === 'PLACEMENT_FALLBACK');
        expect(fallbackWarnings).toEqual([]);

        // 示范户型本身应当达到 0 穿模、0 规范告警标准
        expect(compiled.issues).toEqual([]);

        const built = buildThreeFloorPlan(compiled, materials);
        expect(built.itemGroups.size).toBe(compiled.resolvedItems.length);
        expect(built.architecture.wallHandles.length).toBe(plan.walls.length);

        // 验证智能剖切和低墙模式切换无异常
        const cutLow = built.architecture.setWallDisplayMode('low');
        expect(cutLow.size).toBe(plan.walls.length);
        const cutFull = built.architecture.setWallDisplayMode('full');
        expect(cutFull.size).toBe(0);
      }
    } finally {
      materials.dispose();
    }
  });

  it('places door latch-side switches automatically at standard 1300mm height', () => {
    const plan = DEMO_FLOOR_PLANS[0];
    const compiled = compileFloorPlan(plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const entrySwitch = compiled.resolvedItems.find((i) => i.spec.id === 'mep_entry_switch');
    expect(entrySwitch).toBeDefined();
    expect(entrySwitch?.elevationMm).toBe(1300);
    expect(entrySwitch?.elevationSource).toContain('mep.switchHeight');
  });

  it('exports compact AI manifest covering all assets and zone presets', () => {
    const manifest = buildCompactAiManifest(ALL_ASSETS, ALL_ZONE_PRESETS);
    expect(manifest.assets.length).toBe(ALL_ASSETS.length);
    expect(manifest.zonePresets.length).toBe(ALL_ZONE_PRESETS.length);
    expect(manifest.unit).toBe('mm');
  });

  it('auto-derives smart home entities, scene power telemetry, and 3D smart effects from any floor plan', () => {
    for (const plan of DEMO_FLOOR_PLANS) {
      const compiled = compileFloorPlan(plan, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const homeState = deriveSmartHomeState(compiled, 'home');
      expect(homeState.lights.length).toBe(plan.rooms.length);
      expect(homeState.curtains.length).toBeGreaterThan(0);
      expect(homeState.acs.length).toBeGreaterThan(0);
      expect(homeState.totalPowerW).toBeGreaterThan(100);

      const awayState = applySmartScene(homeState, 'away', compiled);
      expect(awayState.totalPowerW).toBeLessThan(homeState.totalPowerW);
      expect(awayState.lights.every((l) => !l.on)).toBe(true);

      const cinemaState = applySmartScene(homeState, 'cinema', compiled);
      expect(cinemaState.curtains.every((c) => c.openPercent === 0)).toBe(true);
      expect(cinemaState.lights.some((l) => l.on)).toBe(true);
      expect(cinemaState.baseboardStrip.on).toBe(true);
      expect(cinemaState.lightStrips.some((s) => s.zone === 'tv_backdrop' && s.on)).toBe(true);
      expect(cinemaState.lightStrips.some((s) => s.zone === 'cabinet_under' && s.on)).toBe(true);

      // 安防体系派生 + Eevee 指令告警联动验证
      expect(homeState.security.locks.length).toBeGreaterThan(0);
      expect(homeState.security.cameras.length).toBeGreaterThan(0);
      expect(homeState.security.contacts.length).toBeGreaterThan(0);
      expect(homeState.security.activeAlert).toBeNull();

      const armedAway = applyEeveeCommand(
        homeState,
        { type: 'security.arm', armMode: 'away_armed' },
        compiled
      );
      expect(armedAway.security.cameras.every((c) => c.on)).toBe(true);

      const firstContact = armedAway.security.contacts[0];
      const intrusionAlert = applyEeveeCommand(
        armedAway,
        { type: 'security.contact', id: firstContact.id, open: true },
        compiled
      );
      expect(intrusionAlert.security.activeAlert?.kind).toBe('intrusion');

      // Node/Vitest 无 DOM 环境下 3D 智能特效控制器（含安防实体与全设备点击拾取）可安全构建、更新并释放
      const fx = createSmartEffectsController(compiled);
      fx.update(homeState, 0.016, 1.2, 'night', new Set());
      const pickables = fx.getInteractivePickables();
      expect(pickables.length).toBeGreaterThanOrEqual(
        homeState.curtains.length +
          homeState.security.cameras.length +
          homeState.security.locks.length
      );
      if (homeState.security.cameras[0]) {
        expect(fx.getDeviceObject('camera', homeState.security.cameras[0].id)).not.toBeNull();
      }
      if (homeState.security.locks[0]) {
        expect(fx.getDeviceObject('lock', homeState.security.locks[0].id)).not.toBeNull();
      }
      fx.update(intrusionAlert, 0.016, 2.4, 'night', new Set(['W_S_MULTI']));
      fx.dispose();
    }
  });

  it('differentiates wall, cabinet (high-translucency), furniture (lightly translucent), and device (solid tech) materials by category', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      materials.setTranslucentMode(true);
      const wallMat = materials.get('wall') as THREE.MeshPhysicalMaterial;
      const cabMat = materials.get('cabinet') as THREE.MeshPhysicalMaterial;
      const furnMat = materials.get('furniture') as THREE.MeshPhysicalMaterial;
      const softMat = materials.get('furnitureSoft') as THREE.MeshPhysicalMaterial;
      const devMat = materials.get('device') as THREE.MeshPhysicalMaterial;
      const mepMat = materials.get('mep') as THREE.MeshPhysicalMaterial;

      // 微磨砂建筑玻璃墙（较高实体感同时保持通透）
      expect(wallMat.transparent).toBe(true);
      expect(wallMat.opacity).toBeGreaterThanOrEqual(0.4);
      expect(wallMat.opacity).toBeLessThanOrEqual(0.55);
      expect(wallMat.depthWrite).toBe(false);

      // 柜体品类：高通透冷雾亚克力，不挡视野
      expect(cabMat.transparent).toBe(true);
      expect(cabMat.opacity).toBeLessThan(0.42);
      expect(cabMat.depthWrite).toBe(false);

      // 家居品类：纯净奶白仅带一点点通透感（0.82 ~ 0.94）+ depthWrite 防穿帮
      expect(furnMat.transparent).toBe(true);
      expect(furnMat.opacity).toBeGreaterThanOrEqual(0.82);
      expect(furnMat.opacity).toBeLessThanOrEqual(0.94);
      expect(furnMat.depthWrite).toBe(true);
      expect(softMat.opacity).toBeGreaterThanOrEqual(0.85);

      // 设备/卫浴/窗框/灯具：100% 实心且默认无蓝色自发光（仅在开启机电高亮时才亮蓝）
      const devAccentMat = materials.get('deviceAccent') as THREE.MeshPhysicalMaterial;
      expect(devMat.transparent).toBe(false);
      expect(devMat.opacity).toBe(1);
      expect(devMat.emissiveIntensity).toBe(0);
      expect(devAccentMat.emissiveIntensity).toBe(0);
      expect(mepMat.transparent).toBe(false);
      expect(mepMat.opacity).toBe(1);
      expect(mepMat.emissiveIntensity).toBe(0);

      materials.setMepHighlight(true);
      expect(mepMat.emissiveIntensity).toBeGreaterThan(0.5);
      materials.setMepHighlight(false);
      expect(mepMat.emissiveIntensity).toBe(0);

      // 全屋多品类独立材质槽位（窗框双色 / 吸顶吊灯 / 卫浴瓷+五金 / 冰箱 / 洗烘 / 油烟机 / 床品主次卧 / 沙发 / 抱枕 / 地毯 / 岩板 / 浅胡桃 / 分区柜体）
      const categoryRoles = [
        'windowFrame',
        'windowFrameUtility',
        'lightingMetal',
        'sanitaryCeramic',
        'sanitaryMetal',
        'fridgeBody',
        'applianceMist',
        'applianceGunmetal',
        'deviceAccent',
        'bedFrame',
        'bedLinens',
        'bedThrowMaster',
        'bedThrowGuest',
        'sofaFabric',
        'sofaPillow',
        'rugFabric',
        'stoneCounter',
        'woodLight',
        'woodWalnut',
        'cabinetKitchen',
        'cabinetWardrobe',
        'cabinetWood',
      ] as const;
      const distinctColors = new Set(
        categoryRoles.map((r) => (materials.get(r) as THREE.MeshPhysicalMaterial).color.getHex())
      );
      expect(distinctColors.size).toBe(categoryRoles.length);

      // 验证每盏灯按房间独立亮灭 + 单件自定义颜色覆写与恢复
      const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const built = buildThreeFloorPlan(compiled, materials);
      try {
        const homeState = deriveSmartHomeState(compiled, 'home');
        built.syncFixtureLights(homeState.lights, 'night', false);

        // 单件配色覆写 + 恢复默认
        const firstBed = compiled.resolvedItems.find(
          (i) => i.asset.id === 'bed_double' || i.asset.id === 'bed_master_king'
        );
        expect(firstBed).toBeDefined();
        built.setItemColorOverride(firstBed!.spec.id, '#a86f58');
        let matchedOverride = false;
        built.itemGroups.get(firstBed!.spec.id)!.group.traverse((obj) => {
          if (
            obj instanceof THREE.Mesh &&
            obj.material instanceof THREE.MeshStandardMaterial &&
            obj.material.color.getHex() === 0xa86f58
          ) {
            matchedOverride = true;
          }
        });
        expect(matchedOverride).toBe(true);
        built.setItemColorOverride(firstBed!.spec.id, null);
      } finally {
        built.disposeDynamicMaterials();
      }

      // 品类归类校验
      expect(classifyAssetMaterialGroup(getAssetDefinition('wardrobe')!)).toBe('cabinet');
      expect(classifyAssetMaterialGroup(getAssetDefinition('entry_cabinet')!)).toBe('cabinet');
      expect(classifyAssetMaterialGroup(getAssetDefinition('tv_wall')!)).toBe('device');
      expect(classifyAssetMaterialGroup(getAssetDefinition('ac_wall_indoor')!)).toBe('device');
      expect(classifyAssetMaterialGroup(getAssetDefinition('fridge_double')!)).toBe('device');
      expect(classifyAssetMaterialGroup(getAssetDefinition('sofa_curved')!)).toBe('furniture');
      expect(classifyAssetMaterialGroup(getAssetDefinition('bed_double')!)).toBe('furniture');

      materials.setTranslucentMode(false);
      expect(wallMat.transparent).toBe(false);
      expect(wallMat.opacity).toBe(1);
      expect(furnMat.transparent).toBe(false);
      expect(furnMat.opacity).toBe(1);
    } finally {
      materials.dispose();
    }
  });

  it('restricts 3D clickability to smart devices only and supports architectural LED strips + main/no-main lighting modes', () => {
    // 非智能家具/柜体/静态玻璃不可点击
    for (const nonDeviceId of [
      'bed_double',
      'sofa_curved',
      'dining_table',
      'wardrobe',
      'entry_cabinet',
      'kitchen_base_cabinet',
      'tv_console',
      'shower_enclosure',
    ]) {
      const asset = getAssetDefinition(nonDeviceId);
      expect(asset).toBeDefined();
      expect(isInteractiveDeviceAsset(asset!)).toBe(false);
    }

    // 智能硬件/照明/暖通/家电可点击
    for (const deviceId of [
      'ceiling_light',
      'pendant_light',
      'ac_wall_indoor',
      'tv_wall',
      'fridge_double',
      'washer_dryer',
      'range_hood',
      'air_purifier',
      'toilet_standard',
      'shower_set',
      'switch_single',
      'switch_double',
      'switch_triple',
      'switch_quad',
      'smart_control_panel',
      'smart_panel_10',
      'smart_panel_4',
    ]) {
      const asset = getAssetDefinition(deviceId);
      expect(asset).toBeDefined();
      expect(isInteractiveDeviceAsset(asset!)).toBe(true);
    }

    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const fx = createSmartEffectsController(compiled);

    try {
      // 示例项目（reference_residence_110）默认无主灯设计、零普通强电插座、含客厅智能空气净化器
      expect(compiled.spec.items.some((i) => i.assetId.startsWith('socket_'))).toBe(false);
      expect(
        compiled.spec.items.some(
          (i) => i.assetId === 'ceiling_light' || i.assetId === 'pendant_light'
        )
      ).toBe(false);
      expect(compiled.spec.items.some((i) => i.assetId === 'air_purifier')).toBe(true);

      const homeState = deriveSmartHomeState(compiled, 'home');
      expect(homeState.lightingDesignMode).toBe('no_main_light');
      expect(homeState.lightStrips.length).toBeGreaterThanOrEqual(4);
      expect(homeState.appliances.some((a) => a.kind === 'air_purifier')).toBe(true);
      expect(homeState.appliances.some((a) => a.kind === 'washer_dryer')).toBe(true);
      expect(homeState.appliances.some((a) => a.kind === 'range_hood')).toBe(true);

      // 默认无主灯方案：无需切换即激活可点击 3D 防眩筒射灯、磁吸轨道与暗藏灯带
      built.setLightingDesignMode('no_main_light');
      fx.update(homeState, 0.016, 1.0, 'night', new Set());
      const noMainPickables = fx.getInteractivePickables();
      expect(noMainPickables.some((o) => o.userData?.deviceKind === 'light_strip')).toBe(true);
      expect(noMainPickables.some((o) => o.userData?.deviceKind === 'no_main_light')).toBe(true);
      expect(fx.getDeviceObject('light_strip', 'strip_tv_backdrop')).not.toBeNull();
      expect(fx.getDeviceObject('no_main_light', compiled.roomMetrics[0].id)).not.toBeNull();
      expect(fx.root.getObjectByName('fx_purifier_living_air_purifier')).toBeDefined();

      // 另用含主灯的户型（DEMO_FLOOR_PLANS[1]）验证 main_light <-> no_main_light 切换仍完整可用
      const mainLightCompiled = compileFloorPlan(DEMO_FLOOR_PLANS[1], {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const mainLightBuilt = buildThreeFloorPlan(mainLightCompiled, materials);
      const mainLightFx = createSmartEffectsController(mainLightCompiled);
      try {
        const mainState = deriveSmartHomeState(mainLightCompiled, 'home');
        expect(mainState.lightingDesignMode).toBe('main_light');
        mainLightBuilt.setLightingDesignMode('main_light');
        const mainCeilingEntry = Array.from(mainLightBuilt.itemGroups.values()).find(
          (e) => e.resolved.asset.id === 'ceiling_light'
        );
        expect(mainCeilingEntry).toBeDefined();
        expect(mainCeilingEntry!.group.visible).toBe(true);
        mainLightFx.update(mainState, 0.016, 1.0, 'night', new Set());
        expect(
          mainLightFx.getInteractivePickables().some((o) => o.userData?.deviceKind === 'no_main_light')
        ).toBe(false);
        const switchedNoMain = applyEeveeCommand(
          mainState,
          { type: 'lighting_design', mode: 'no_main_light' },
          mainLightCompiled
        );
        expect(switchedNoMain.lightingDesignMode).toBe('no_main_light');
        mainLightBuilt.setLightingDesignMode('no_main_light');
        expect(mainCeilingEntry!.group.visible).toBe(false);
      } finally {
        mainLightFx.dispose();
        mainLightBuilt.disposeDynamicMaterials();
      }

      const noMainState = homeState;

      // 灯带独立开关与调光/色温控制
      const dimmedStrip = applyEeveeCommand(
        noMainState,
        { type: 'light_strip', id: 'strip_tv_backdrop', on: true, brightness: 45, kelvin: 2700 },
        compiled
      );
      const tvStrip = dimmedStrip.lightStrips.find((s) => s.id === 'strip_tv_backdrop');
      expect(tvStrip?.brightness).toBe(45);
      expect(tvStrip?.kelvin).toBe(2700);

      // 暖光（暖居 2700K + 地暖采暖）与柔光（柔光 3200K~3500K）两个氛围场景验证
      const warmVibe = applySmartScene(noMainState, 'warm_vibe', compiled);
      expect(warmVibe.activeScene).toBe('warm_vibe');
      expect(warmVibe.lights.filter((l) => l.on).every((l) => l.kelvin <= 2800)).toBe(true);
      expect(warmVibe.lightStrips.every((s) => s.on && s.kelvin <= 2900)).toBe(true);
      expect(warmVibe.floorHeating.some((f) => f.on && f.waterTempC >= 36)).toBe(true);

      // 全屋水地暖独立控制、透视开关与 3D 盘管/温控器可拾取验证
      const fhZone = warmVibe.floorHeating[0];
      expect(fhZone).toBeDefined();
      const fhAdjusted = applyEeveeCommand(
        warmVibe,
        { type: 'floor_heating', id: fhZone.id, on: true, targetTemp: 27 },
        compiled
      );
      const fhUpdated = fhAdjusted.floorHeating.find((f) => f.id === fhZone.id);
      expect(fhUpdated?.targetTemp).toBe(27);
      expect(fhUpdated?.waterTempC).toBeGreaterThanOrEqual(42);
      const fhXray = applyEeveeCommand(
        fhAdjusted,
        { type: 'floor_heating_xray', visible: true },
        compiled
      );
      expect(fhXray.floorHeatingPipeVisible).toBe(true);
      fx.update(fhXray, 0.016, 2.5, 'night', new Set());
      expect(fx.getInteractivePickables().some((o) => o.userData?.deviceKind === 'floor_heating')).toBe(
        true
      );
      expect(fx.getDeviceObject('floor_heating', fhZone.id)).not.toBeNull();

      const softGlow = applySmartScene(noMainState, 'soft_glow', compiled);
      expect(softGlow.activeScene).toBe('soft_glow');
      expect(softGlow.lights.filter((l) => l.on).every((l) => l.kelvin >= 3100 && l.kelvin <= 3600)).toBe(true);
      expect(softGlow.lightStrips.every((s) => s.on)).toBe(true);

      // 中央空调 / 挂机空调配置方案切换验证
      expect(homeState.acDesignMode).toBe('central');
      const wallAcEntry = Array.from(built.itemGroups.values()).find(
        (e) => e.resolved.asset.id === 'ac_wall_indoor'
      );
      expect(wallAcEntry).toBeDefined();
      built.setAcDesignMode('central');
      expect(wallAcEntry!.group.visible).toBe(false);
      fx.update(homeState, 0.016, 2.4, 'night', new Set());
      expect(fx.getInteractivePickables().some((o) => o.userData?.deviceKind === 'ac_unit')).toBe(true);

      const splitState = applyEeveeCommand(homeState, { type: 'ac_design', mode: 'wall_split' }, compiled);
      expect(splitState.acDesignMode).toBe('wall_split');
      built.setAcDesignMode('wall_split');
      expect(wallAcEntry!.group.visible).toBe(true);
      fx.update(splitState, 0.016, 2.8, 'night', new Set());
      expect(fx.getDeviceObject('ac_unit', 'living_room')).not.toBeNull();
    } finally {
      fx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('animates bidirectional 2D architectural plan <-> 3D residence smoothly and restores exact transforms on finish/skip', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const morph = createBlueprintMorphController(compiled);
    const cam = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100);
    const target = new THREE.Vector3();
    const finalCamPos = new THREE.Vector3(16, 14, 18);
    const finalTarget = new THREE.Vector3(5, 0.12, 5.5);

    try {
      built.setLightingDesignMode('no_main_light');
      built.setAcDesignMode('central');

      const hiddenWallAc = Array.from(built.itemGroups.values()).find(
        (e) => e.resolved.asset.id === 'ac_wall_indoor'
      );
      expect(hiddenWallAc?.group.visible).toBe(false);

      // 1. 2D → 3D 升维（含开场图纸停顿与球坐标环绕运镜）
      morph.enter3D('night', { durationSec: 2.0, holdPlanSec: 0.4 });
      expect(morph.isActive()).toBe(true);
      expect(morph.root.visible).toBe(true);

      const s1 = morph.update(0.05, 'night', built, cam, target, finalCamPos, finalTarget, 32);
      expect(s1.stageId).toBe('blueprint');
      expect(s1.smartIgnition).toBe(0);
      expect(built.architecture.wallHandles.every((w) => w.fullGroup.scale.y <= 0.02)).toBe(true);

      let sMid = s1;
      for (let i = 0; i < 24; i++) {
        sMid = morph.update(0.05, 'night', built, cam, target, finalCamPos, finalTarget, 32);
      }
      expect(sMid.progress).toBeGreaterThan(0.4);
      expect(built.architecture.wallHandles.some((w) => w.fullGroup.scale.y > 0.5)).toBe(true);
      expect(hiddenWallAc?.group.visible).toBe(false);

      let sEnd = sMid;
      for (let i = 0; i < 40; i++) {
        sEnd = morph.update(0.05, 'night', built, cam, target, finalCamPos, finalTarget, 32);
      }
      expect(sEnd.active).toBe(false);
      expect(sEnd.viewMode).toBe('3d');
      expect(sEnd.stageId).toBe('complete');
      expect(morph.root.visible).toBe(false);
      expect(built.architecture.wallHandles.every((w) => w.fullGroup.scale.y === 1)).toBe(true);
      for (const rec of built.itemGroups.values()) {
        expect(rec.group.scale.x).toBe(1);
        expect(rec.group.scale.y).toBe(1);
        expect(rec.group.scale.z).toBe(1);
      }
      expect(hiddenWallAc?.group.visible).toBe(false);

      // 2. 3D → 2D 反向折叠降维至静态建筑平面图纸
      morph.exitTo2D('sunny', finalCamPos, finalTarget, 32, { durationSec: 1.4 });
      expect(morph.isActive()).toBe(true);
      expect(morph.getViewMode()).toBe('2d');
      let sBack = morph.update(0.05, 'sunny', built, cam, target, finalCamPos, finalTarget, 32);
      expect(sBack.direction).toBe('to_2d');
      for (let i = 0; i < 36; i++) {
        sBack = morph.update(0.05, 'sunny', built, cam, target, finalCamPos, finalTarget, 32);
      }
      expect(sBack.active).toBe(false);
      expect(sBack.viewMode).toBe('2d');
      expect(sBack.stageId).toBe('plan_2d');
      expect(morph.root.visible).toBe(true);
      expect(built.architecture.wallHandles.every((w) => w.fullGroup.scale.y <= 0.01)).toBe(true);

      // 3. 随时跳过回到 3D 精确复位
      morph.enter3D('night', { durationSec: 2.0 });
      morph.update(0.05, 'night', built, cam, target, finalCamPos, finalTarget, 32);
      morph.skip(built, '3d');
      expect(morph.isActive()).toBe(false);
      expect(morph.getViewMode()).toBe('3d');
      expect(morph.root.visible).toBe(false);
      expect(built.architecture.wallHandles.every((w) => w.fullGroup.scale.y === 1)).toBe(true);
    } finally {
      morph.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('床体、玻璃展柜、玄关柜、端景台与厨卫柜模型自带原生嵌入式灯槽，且可与智能灯带实时联动并不受换色覆写影响', () => {
    const compiled = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const smartFx = createSmartEffectsController(compiled);

    const collectEmbeddedStrips = (itemId: string) => {
      const group = built.itemGroups.get(itemId)?.group;
      const strips: THREE.Mesh[] = [];
      group?.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.userData?.isEmbeddedLightStrip) {
          strips.push(obj);
        }
      });
      return strips;
    };

    const findItemIdByAsset = (assetId: string) =>
      Array.from(built.itemGroups.values()).find((e) => e.resolved.asset.id === assetId)?.resolved.spec.id;

    try {
      // 床、带 showcase 的玻璃展柜、电视柜、餐边柜、玄关柜、端景台、厨房吊柜/高柜、浴室镜柜均应自带嵌入式灯槽
      expect(collectEmbeddedStrips('master_bed').length).toBeGreaterThanOrEqual(4);
      expect(collectEmbeddedStrips('bed2_bed').length).toBeGreaterThanOrEqual(4);
      expect(collectEmbeddedStrips('master_wardrobe').length).toBeGreaterThanOrEqual(4);
      expect(collectEmbeddedStrips('master_closet_l').length).toBeGreaterThanOrEqual(4);
      expect(collectEmbeddedStrips('multi_storage_wall').length).toBeGreaterThanOrEqual(4);
      expect(collectEmbeddedStrips('cloak_cab_s').length).toBeGreaterThanOrEqual(2);
      expect(collectEmbeddedStrips('entry_pedestal').length).toBeGreaterThanOrEqual(4);

      for (const assetId of ['tv_console', 'sideboard', 'kitchen_wall_cabinet', 'mirror_cabinet']) {
        const id = findItemIdByAsset(assetId);
        if (id) {
          expect(collectEmbeddedStrips(id).length).toBeGreaterThanOrEqual(1);
        }
      }

      // 封闭式普通衣柜不应强行塞入展柜灯带
      expect(collectEmbeddedStrips('bed2_wardrobe_s').length).toBe(0);
      expect(collectEmbeddedStrips('bed2_wardrobe_e').length).toBe(0);
      expect(collectEmbeddedStrips('cloak_cab_n').length).toBe(0);

      // 实时同步开关/亮度：开启时自发光 > 0，关闭时归零
      built.syncEmbeddedLightStrips(
        [
          { zone: 'bed_headboard', on: true, brightness: 80, kelvin: 2800 },
          { zone: 'cabinet_under', on: true, brightness: 85, kelvin: 3200 },
          { zone: 'tv_backdrop', on: true, brightness: 75, kelvin: 3000 },
        ],
        'night'
      );
      const masterBedStripMat = collectEmbeddedStrips('master_bed')[0]
        .material as THREE.MeshStandardMaterial;
      const showcaseStripMat = collectEmbeddedStrips('master_wardrobe')[0]
        .material as THREE.MeshStandardMaterial;
      expect(masterBedStripMat.emissiveIntensity).toBeGreaterThan(1.0);
      expect(showcaseStripMat.emissiveIntensity).toBeGreaterThan(1.0);

      // 单件换色不应覆盖模型内置 LED 灯芯材质
      built.setItemColorOverride('master_bed', '#3b82f6');
      expect(collectEmbeddedStrips('master_bed')[0].material).toBe(masterBedStripMat);

      // 关闭对应分区灯带时，模型内置灯槽熄灭归零
      built.syncEmbeddedLightStrips(
        [
          { zone: 'bed_headboard', on: false, brightness: 0, kelvin: 2800 },
          { zone: 'cabinet_under', on: false, brightness: 0, kelvin: 3200 },
          { zone: 'tv_backdrop', on: false, brightness: 0, kelvin: 3000 },
        ],
        'night'
      );
      expect(masterBedStripMat.emissiveIntensity).toBe(0);
      expect(showcaseStripMat.emissiveIntensity).toBe(0);

      // 智能灯带点击交互热区与光晕层依旧正常可检索
      expect(smartFx.getDeviceObject('light_strip', 'strip_bed_headboard')).not.toBeNull();
      expect(smartFx.getDeviceObject('light_strip', 'strip_cabinet_under')).not.toBeNull();
      expect(smartFx.getDeviceObject('light_strip', 'strip_tv_backdrop')).not.toBeNull();
      expect(smartFx.getDeviceObject('light_strip', 'strip_ceiling_cove')).not.toBeNull();
    } finally {
      smartFx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('registers, compiles, and renders all 16 villa/courtyard/kitchen-bath white-model assets cleanly without interactive MEP coupling', () => {
    const newAssetIds = [
      'staircase_straight',
      'staircase_u_shape',
      'pergola_slatted',
      'courtyard_tree',
      'outdoor_table_round',
      'patio_lounge_chair',
      'car_sedan',
      'kitchen_island',
      'bar_stool',
      'bathtub',
      'double_vanity',
      'dining_table_round',
      'floor_lamp',
      'tea_table',
      'shoe_bench',
      'dressing_table',
    ] as const;

    const materials = createWhiteModelMaterials('night');
    try {
      for (const assetId of newAssetIds) {
        const asset = getAssetDefinition(assetId);
        expect(asset, `missing asset ${assetId}`).toBeDefined();
        expect(isInteractiveDeviceAsset(asset!)).toBe(false);
        const builtGroup = asset!.build({
          size: asset!.defaultSize,
          materials,
          showEdges: true,
        });
        const box = new THREE.Box3().setFromObject(builtGroup);
        expect(box.isEmpty()).toBe(false);
        expect(box.min.y).toBeGreaterThanOrEqual(-0.03);
        if (assetId === 'staircase_straight' || assetId === 'staircase_u_shape') {
          expect(box.min.y, `${assetId} bottom must sit flush on floor`).toBeGreaterThanOrEqual(
            -0.005
          );
          expect(box.min.y, `${assetId} bottom must sit flush on floor`).toBeLessThanOrEqual(0.01);
          expect(box.max.y, `${assetId} must not pierce 2.8m ceiling`).toBeLessThanOrEqual(2.805);
          // 额外验证自定义层高（如 minSize / 2400mm）同样严禁穿顶
          for (const customHeight of [asset!.minSize?.height ?? 1600, 2400]) {
            const customGroup = asset!.build({
              size: { ...asset!.defaultSize, height: customHeight },
              materials,
              showEdges: true,
            });
            const customBox = new THREE.Box3().setFromObject(customGroup);
            expect(customBox.min.y).toBeGreaterThanOrEqual(-0.005);
            expect(customBox.max.y).toBeLessThanOrEqual(customHeight / 1000 + 0.005);
          }
        }
      }

      expect(getAssetDefinition('pergola_slatted')?.ignoreFloorCollision).toBe(true);

      const compiled = compileFloorPlan(
        {
          meta: {
            id: 'test-16-assets',
            name: '16 New Assets Villa Test',
            unit: 'mm',
          },
          rooms: [
            {
              id: 'yard',
              name: '庭院',
              type: 'balcony',
              polygon: [
                [0, 0],
                [12000, 0],
                [12000, 9000],
                [0, 9000],
              ],
            },
          ],
          walls: [
            { id: 'w1', start: [0, 0], end: [12000, 0], type: 'half', thickness: 200, height: 1100 },
            { id: 'w2', start: [12000, 0], end: [12000, 9000], type: 'half', thickness: 200, height: 1100 },
            { id: 'w3', start: [12000, 9000], end: [0, 9000], type: 'exterior', thickness: 240, height: 2800 },
            { id: 'w4', start: [0, 9000], end: [0, 0], type: 'exterior', thickness: 240, height: 2800 },
          ],
          openings: [],
          items: [
            {
              id: 'pergola_1',
              assetId: 'pergola_slatted',
              roomId: 'yard',
              placement: { mode: 'world', position: [3200, 2600], rotationDeg: 0 },
            },
            {
              id: 'outdoor_tbl_1',
              assetId: 'outdoor_table_round',
              roomId: 'yard',
              placement: { mode: 'world', position: [3200, 2600], rotationDeg: 0 },
            },
            {
              id: 'car_1',
              assetId: 'car_sedan',
              roomId: 'yard',
              placement: { mode: 'world', position: [8500, 3000], rotationDeg: 0 },
            },
            ...newAssetIds
              .filter((id) => id !== 'pergola_slatted' && id !== 'outdoor_table_round' && id !== 'car_sedan')
              .map((assetId, idx) => ({
                id: `item_${assetId}`,
                assetId,
                roomId: 'yard',
                placement: {
                  mode: 'world' as const,
                  position: [1500 + (idx % 4) * 2400, 5500 + Math.floor(idx / 4) * 1800] as [number, number],
                  rotationDeg: 0,
                },
              })),
          ],
        },
        {
          getAsset: getAssetDefinition,
          getPreset: getZonePreset,
        }
      );

      expect(compiled.resolvedItems.length).toBe(newAssetIds.length);
      expect(compiled.issues.some((i) => i.message.includes('pergola_1'))).toBe(false);

      const built = buildThreeFloorPlan(compiled, materials);
      expect(built.itemGroups.size).toBe(newAssetIds.length);
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('equips reference residence with 10-inch central panel, 4-inch smart screens, smart 1/2/3/4-gang switches, and expanded whole-house Wi-Fi coverage', () => {
    const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110');
    expect(plan).toBeDefined();

    for (const assetId of [
      'smart_panel_10',
      'smart_panel_4',
      'switch_single',
      'switch_double',
      'switch_triple',
      'switch_quad',
    ]) {
      const def = getAssetDefinition(assetId);
      expect(def).toBeDefined();
      expect(def!.nameZh).toContain('智能');
      expect(isInteractiveDeviceAsset(def!)).toBe(true);
    }

    const items = plan!.items;
    const switches = items.filter((i) => i.assetId.startsWith('switch_'));
    const switchCounts: Record<string, number> = {};
    for (const sw of switches) {
      switchCounts[sw.assetId] = (switchCounts[sw.assetId] ?? 0) + 1;
      expect(sw.label).toContain('智能');
    }
    expect(switchCounts).toEqual({
      switch_single: 4,
      switch_double: 3,
      switch_triple: 3,
      switch_quad: 2,
    });
    expect(switches.length).toBe(12);

    expect(items.some((i) => i.assetId === 'smart_panel_10')).toBe(true);
    expect(items.filter((i) => i.assetId === 'smart_panel_4').length).toBeGreaterThanOrEqual(2);

    const wifiNodes = items.filter((i) => i.assetId.startsWith('wifi_'));
    expect(wifiNodes.length).toBeGreaterThanOrEqual(7);
    const wifiRooms = new Set(wifiNodes.map((n) => n.roomId));
    for (const reqRoom of [
      'living_room',
      'dining_room',
      'kitchen',
      'bedroom_2',
      'master_bedroom',
      'entrance_art',
      'multifunction_room',
    ]) {
      expect(wifiRooms.has(reqRoom)).toBe(true);
    }

    const compiled = compileFloorPlan(plan!, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    expect(compiled.issues).toEqual([]);

    const fx = createSmartEffectsController(compiled);
    const materials = createWhiteModelMaterials('night');
    try {
      const state = deriveSmartHomeState(compiled, 'home');
      fx.update(state, 0.016, 0.1, 'sunny', new Set(), undefined, true);

      // Verify 1/2/3/4-gang switches and 10"/4" smart screens produce dedicated effect rigs
      const expectedSwitchBars: Record<string, number> = {
        switch_single: 1,
        switch_double: 2,
        switch_triple: 3,
        switch_quad: 4,
      };
      for (const sw of switches) {
        const swGroup = fx.root.getObjectByName(`fx_switch_${sw.id}`);
        expect(swGroup).toBeDefined();
        expect(swGroup!.children.length).toBe(expectedSwitchBars[sw.assetId]);
      }

      for (const panel of items.filter(
        (i) => i.assetId === 'smart_panel_10' || i.assetId === 'smart_panel_4'
      )) {
        const screenGroup = fx.root.getObjectByName(`fx_screen_${panel.id}`);
        expect(screenGroup).toBeDefined();
        expect(screenGroup!.children.length).toBe(2);
      }

      // Verify non-spiderweb Wi-Fi (#552): every node is one origin-centred concentric wave disc (complete circles
      // drawn around the emitter + origin pulse core), expanded reach (> 3.1m), AND strict 3D building-contour +
      // floor/ceiling clipping across 25 timestamps
      const wifiGroup = fx.root.getObjectByName('fx_wifi_coverage');
      expect(wifiGroup).toBeDefined();
      expect(wifiGroup!.children.length).toBe(wifiNodes.length);
      for (const nodeGrp of wifiGroup!.children) {
        const discs: THREE.Mesh[] = [];
        nodeGrp.traverse((o) => { if (o instanceof THREE.Mesh) discs.push(o); });
        expect(discs).toHaveLength(1);
        expect((discs[0].material as THREE.Material).userData.fxShaderKind).toBe('wifi_origin_wave');
        // Disc centre is the emitter itself: the first vertex sits exactly at the emitter origin
        expect(discs[0].geometry.getAttribute('position').getX(0)).toBe(0);
        expect(discs[0].geometry.getAttribute('position').getZ(0)).toBe(0);
      }

      // Exact exterior footprint polygon of REFERENCE_RESIDENCE_PLAN (clockwise mm)
      const exteriorPolygonMm: Array<[number, number]> = [
        [0, 0],
        [10695, 0],
        [10695, 10595],
        [6950, 10595],
        [6950, 9150],
        [3550, 9150],
        [3550, 8450],
        [1550, 8450],
        [1550, 9150],
        [0, 9150],
      ];
      const pointInPoly = (x: number, y: number, poly: Array<[number, number]>): boolean => {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const [xi, yi] = poly[i];
          const [xj, yj] = poly[j];
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
            inside = !inside;
          }
        }
        return inside;
      };

      let maxObservedReachM = 0;
      let minVertexY = Infinity;
      let maxVertexY = -Infinity;
      let outOfBoundsVertices = 0;
      const tmpV = new THREE.Vector3();
      const nodeOrigin = new THREE.Vector3();

      for (let step = 0; step < 25; step++) {
        const t = step * 0.1;
        fx.update(state, 0.1, t, 'sunny', new Set(), undefined, true);
        fx.root.updateWorldMatrix(true, true);
        for (const nodeGrp of wifiGroup!.children) {
          nodeOrigin.setFromMatrixPosition(nodeGrp.matrixWorld);
          nodeGrp.traverse((obj: THREE.Object3D) => {
            if (obj instanceof THREE.Mesh) {
              const posAttr = obj.geometry.getAttribute('position');
              if (!posAttr) return;
              for (let vi = 0; vi < posAttr.count; vi++) {
                tmpV.fromBufferAttribute(posAttr, vi).applyMatrix4(obj.matrixWorld);
                const reachM = Math.hypot(tmpV.x - nodeOrigin.x, tmpV.z - nodeOrigin.z);
                if (reachM > maxObservedReachM) maxObservedReachM = reachM;
                if (tmpV.y < minVertexY) minVertexY = tmpV.y;
                if (tmpV.y > maxVertexY) maxVertexY = tmpV.y;
                if (!pointInPoly(tmpV.x * 1000, tmpV.z * 1000, exteriorPolygonMm)) {
                  outOfBoundsVertices += 1;
                }
              }
            }
          });
        }
      }
      expect(maxObservedReachM).toBeGreaterThan(6.5);
      expect(outOfBoundsVertices).toBe(0);
      expect(minVertexY).toBeGreaterThanOrEqual(0.02);
      expect(maxVertexY).toBeLessThanOrEqual(2.8);

      // Verify all 10 rooms achieve high coverage (>= 85%) and 10/10 room centers are covered
      const resolvedWifiNodes = compiled.resolvedItems
        .filter((i) => i.asset.id.startsWith('wifi_'))
        .map((i) => {
          return {
            x: i.xMm,
            y: i.yMm,
            radiusMm: wifiRadiusM(i) * 1000,
            isPanel: i.asset.id === 'wifi_ap_panel',
            fx: Math.sin(i.rotationRad),
            fy: Math.cos(i.rotationRad),
          };
        });
      const panelLimit = Math.cos(WIFI_PANEL_HALF_ANGLE);
      const isPointCovered = (px: number, py: number): boolean =>
        resolvedWifiNodes.some((n) => {
          const dx = px - n.x;
          const dy = py - n.y;
          const dist = Math.hypot(dx, dy);
          if (dist > n.radiusMm) return false;
          if (n.isPanel && dist > 1) {
            const dot = (dx * n.fx + dy * n.fy) / dist;
            if (dot < panelLimit) return false;
          }
          return true;
        });

      let meanCoverage = 0;
      for (const room of plan!.rooms) {
        const xs = room.polygon.map((p) => p[0]);
        const ys = room.polygon.map((p) => p[1]);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        let totalPts = 0;
        let coveredPts = 0;
        let cx = 0;
        let cy = 0;
        for (let x = minX + 50; x <= maxX - 50; x += 100) {
          for (let y = minY + 50; y <= maxY - 50; y += 100) {
            if (!pointInPoly(x, y, room.polygon)) continue;
            totalPts += 1;
            cx += x;
            cy += y;
            if (isPointCovered(x, y)) coveredPts += 1;
          }
        }
        expect(totalPts).toBeGreaterThan(0);
        const coverageRatio = coveredPts / totalPts;
        meanCoverage += coverageRatio;
        expect(isPointCovered(cx / totalPts, cy / totalPts)).toBe(true);
        expect(coverageRatio).toBeGreaterThanOrEqual(0.85);
      }
      expect(meanCoverage / plan!.rooms.length).toBeGreaterThanOrEqual(0.95);

      // Verify 7 interactive appliances + articulated door/window opening swings
      const built = buildThreeFloorPlan(compiled, materials);
      try {
        const openingPickables = built.getOpeningPickables();
        expect(openingPickables.length).toBeGreaterThanOrEqual(6);

        // Unlock entry lock -> entry door opens + welcome light turns on
        const unlocked = applyEeveeCommand(
          state,
          { type: 'security.lock', id: 'lock_D_ENTRY', locked: false },
          compiled
        );
        expect(unlocked.security.locks.find((l) => l.id === 'lock_D_ENTRY')?.locked).toBe(false);
        expect(unlocked.security.contacts.find((c) => c.openingId === 'D_ENTRY')?.open).toBe(true);
        const openingMap = new Map(unlocked.security.contacts.map((c) => [c.openingId, c.open]));
        const moving = built.syncOpeningStates(openingMap, 1);
        expect(moving).toBe(true);
        const entryPivot = built.root.getObjectByName('opening_pivot_D_ENTRY');
        expect(entryPivot).toBeDefined();
        expect(Math.abs(entryPivot!.rotation.y)).toBeGreaterThan(0.5);

        // Toggle washer, range hood, and air purifier via appliance commands
        let appState = applyEeveeCommand(
          unlocked,
          { type: 'appliance', id: 'appliance_home_washer', on: true },
          compiled
        );
        appState = applyEeveeCommand(
          appState,
          { type: 'appliance', id: 'appliance_kit_hood', on: true, mode: 'boost' },
          compiled
        );
        appState = applyEeveeCommand(
          appState,
          { type: 'appliance', id: 'appliance_living_air_purifier', on: true, mode: 'boost' },
          compiled
        );
        expect(appState.appliances.find((a) => a.id === 'appliance_home_washer')?.on).toBe(true);
        expect(appState.appliances.find((a) => a.id === 'appliance_kit_hood')?.on).toBe(true);
        expect(appState.appliances.find((a) => a.id === 'appliance_living_air_purifier')?.on).toBe(true);
        fx.update(appState, 0.05, 1.5, 'night', new Set());
        expect(fx.root.getObjectByName('fx_purifier_living_air_purifier')?.visible).toBe(true);

        // Verify 3D direct-click curtain pickable entityId aligns 1:1 with SmartCurtainState.id
        // and toggles openPercent + animates 3D drape mesh smoothly
        const curtainPickable = fx
          .getInteractivePickables()
          .find((o) => o.userData?.deviceKind === 'curtain' && o.userData?.openingId === 'WIN_LIVING');
        expect(curtainPickable).toBeDefined();
        expect(curtainPickable!.userData.entityId).toBe('curtain_WIN_LIVING');
        const matchedCurtain = state.curtains.find((c) => c.id === curtainPickable!.userData.entityId);
        expect(matchedCurtain).toBeDefined();
        expect(matchedCurtain!.openPercent).toBeGreaterThan(50);

        // Lookup by both full id and bare openingId
        expect(fx.getDeviceObject('curtain', 'curtain_WIN_LIVING')).toBe(curtainPickable);
        expect(fx.getDeviceObject('curtain', 'WIN_LIVING')).toBe(curtainPickable);

        // Toggle open -> closed (0%) and verify 3D drape wing scale expands across window
        fx.update(state, 0.5, 2.0, 'night', new Set());
        const wingsGroup = curtainPickable!.children[1];
        expect(wingsGroup).toBeDefined();
        const scaleBefore = wingsGroup.children[0].scale.x;

        const closedCurtainState = applyEeveeCommand(
          state,
          { type: 'curtain', id: matchedCurtain!.id, openPercent: 0 },
          compiled
        );
        expect(closedCurtainState.curtains.find((c) => c.id === 'curtain_WIN_LIVING')?.openPercent).toBe(0);
        // #397 Item 4: 窗帘开合放慢至 >= 3.0s easeInOutCubic，模拟 3.4s 完整闭合行程
        for (let step = 0; step < 34; step++) {
          fx.update(closedCurtainState, 0.1, 2.2 + step * 0.1, 'night', new Set());
        }
        const scaleClosed = wingsGroup.children[0].scale.x;
        expect(scaleClosed).toBeGreaterThan(scaleBefore + 0.3);
      } finally {
        built.disposeDynamicMaterials();
      }
    } finally {
      fx.dispose();
      materials.dispose();
    }
  });

  it('lazily creates Wi-Fi coverage meshes on ON, genuinely disposes geometries/materials on OFF, and survives 3 ON/OFF cycles cleanly (#423)', () => {
    const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110')!;
    const compiled = compileFloorPlan(plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const state = deriveSmartHomeState(compiled, 'home');
    const fx = createSmartEffectsController(compiled);

    const countMeshesAndGeos = (obj: THREE.Object3D) => {
      let meshes = 0;
      const geoIds = new Set<string>();
      const matIds = new Set<string>();
      obj.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          meshes += 1;
          geoIds.add(o.geometry.uuid);
          if (!Array.isArray(o.material)) matIds.add(o.material.uuid);
        }
      });
      return { meshes, geoIds, matIds };
    };

    try {
      const wifiGroup = fx.root.getObjectByName('fx_wifi_coverage')!;
      expect(wifiGroup).toBeDefined();

      // Cold start OFF: 0 children, 0 meshes, 0 geometries
      fx.update(state, 0.016, 0.1, 'night', new Set(), undefined, false);
      expect(wifiGroup.visible).toBe(false);
      expect(wifiGroup.children.length).toBe(0);
      expect(countMeshesAndGeos(wifiGroup).meshes).toBe(0);

      let prevGeoIds = new Set<string>();
      for (let round = 1; round <= 3; round++) {
        // ON: lazily builds 7 origin-centred wave discs across 7 Wi-Fi nodes (#552: 1 mesh / geometry / material per node)
        fx.update(state, 0.016, round * 1.0, 'night', new Set(), undefined, true);
        expect(wifiGroup.visible).toBe(true);
        const onStats = countMeshesAndGeos(wifiGroup);
        expect(onStats.meshes).toBe(7);
        expect(onStats.geoIds.size).toBe(7);
        expect(onStats.matIds.size).toBe(7);

        // Verify fresh geometries created after previous OFF disposal (no retained stale instances)
        if (round > 1) {
          for (const uuid of onStats.geoIds) {
            expect(prevGeoIds.has(uuid)).toBe(false);
          }
        }
        prevGeoIds = onStats.geoIds;

        // Track dispose() calls on all geometries & materials created in this ON round
        let disposedGeos = 0;
        let disposedMats = 0;
        const seenGeo = new Set<THREE.BufferGeometry>();
        const seenMat = new Set<THREE.Material>();
        wifiGroup.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            if (!seenGeo.has(o.geometry)) {
              seenGeo.add(o.geometry);
              const orig = o.geometry.dispose.bind(o.geometry);
              o.geometry.dispose = () => {
                disposedGeos += 1;
                orig();
              };
            }
            if (!Array.isArray(o.material) && !seenMat.has(o.material)) {
              seenMat.add(o.material);
              const orig = o.material.dispose.bind(o.material);
              o.material.dispose = () => {
                disposedMats += 1;
                orig();
              };
            }
          }
        });

        // OFF: genuinely disposes all 7 geometries and 7 materials and empties fx_wifi_coverage
        fx.update(state, 0.016, round * 1.0 + 0.5, 'night', new Set(), undefined, false);
        expect(wifiGroup.visible).toBe(false);
        expect(wifiGroup.children.length).toBe(0);
        expect(countMeshesAndGeos(wifiGroup).meshes).toBe(0);
        expect(disposedGeos).toBe(7);
        expect(disposedMats).toBe(7);
      }
    } finally {
      fx.dispose();
    }
  });
});

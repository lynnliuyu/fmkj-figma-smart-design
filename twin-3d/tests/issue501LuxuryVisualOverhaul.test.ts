import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredAssetFxRig, POWERED_FX_CATEGORIES } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import {
  buildDualCurtainTrackGeometry,
  buildSerpentineDrapeGeometry,
  computeSerpentineCurtainKinematics,
  CURTAIN_Z_GATHER_THICKEN_MAX,
  resolveCurtainFabricPalette,
  SERPENTINE_MAIN_HORIZONTAL_SEGMENTS,
  SERPENTINE_SHEER_HORIZONTAL_SEGMENTS,
} from '../src/smart/curtainDrape3D';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { buildCatenaryCableCurve, buildCabinInnerShellGeometry } from '../src/smart/evCableBuilder3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { createCarHomeFxController } from '../src/smart/vehicleFxShaders';

function compileVilla180() {
  return compileFloorPlan(VILLA_GARAGE_180_PLAN, {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
}

describe('Issue #501: Luxury Tesla FX, 11kW Catenary Cable, Serpentine Curtains & Minimalist Fridge Cold Mist', () => {
  it('1. Tesla Model 3: eliminates all above-roof thermal seaweed filaments, adds multi-layer headlamps, center-out ruby taillight sweep, internal canopy glow, and restrained door-side welcome puddles', () => {
    const compiled = compileVilla180();
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const fx = createCarHomeFxController(compiled, built);

    try {
      let state = deriveSmartHomeState(compiled, 'home');
      // Turn ON headlights + cabin precondition heating (door strictly closed at 0%)
      state = applyEeveeCommand(
        state,
        { type: 'vehicle.precondition', id: 'vehicle_car_bay_1', mode: 'heating', targetTempC: 24 },
        compiled
      );
      const car1State = state.vehicles.find((v) => v.itemId === 'car_bay_1')!;
      car1State.headlightsOn = true;

      fx.update(state, 0.016, 1.5);

      const carHolder = built.itemGroups.get('car_bay_1')!.group;
      const carModel = carHolder.children[0];
      const carRoofHeightM = 1.44;

      // (a) Cabin thermal group stays strictly INSIDE roof envelope (zero floating above-roof seaweed filaments & zero Points)
      const thermalGroup = carHolder.getObjectByName('car_cabin_thermal_car_bay_1')!;
      expect(thermalGroup).toBeDefined();
      expect(thermalGroup.visible).toBe(true);
      let thermalPointsCount = 0;
      let maxThermalLocalY = -Infinity;
      thermalGroup.traverse((obj) => {
        if (obj instanceof THREE.Points) thermalPointsCount += 1;
        if (obj instanceof THREE.Mesh) {
          const mat = obj.material as THREE.ShaderMaterial;
          expect(mat.userData.vehicleShaderKind).toBe('cabin_interior_glow');
          expect(mat.userData.vehicleShaderKind).not.toBe('cabin_thermal_filament');
          obj.geometry.computeBoundingBox();
          const box = obj.geometry.boundingBox!;
          maxThermalLocalY = Math.max(maxThermalLocalY, obj.position.y + box.max.y);
        }
      });
      expect(thermalPointsCount).toBe(0);
      expect(maxThermalLocalY).toBeLessThanOrEqual(carRoofHeightM + 0.005);

      // Panoramic glass material receives restrained warm amber internal emissive glow on heating
      const canopyMat = carModel.userData.canopyGlassMaterial as THREE.MeshStandardMaterial;
      expect(canopyMat).toBeDefined();
      expect(canopyMat.emissive.getHex()).toBe(0xc96e20);
      expect(canopyMat.emissiveIntensity).toBeGreaterThan(0.2);

      // Switching to cooling shifts canopy glass to glacier blue
      state = applyEeveeCommand(
        state,
        { type: 'vehicle.precondition', id: 'vehicle_car_bay_1', mode: 'cooling', targetTempC: 21 },
        compiled
      );
      fx.update(state, 0.016, 2.0);
      expect(canopyMat.emissive.getHex()).toBe(0x2688d4);
      expect(canopyMat.emissiveIntensity).toBeGreaterThan(0.2);

      // (b) Multi-layer feathered headlamps (ground carpet + curved haze arch + aperture bloom = 6 meshes)
      const headlampGroup = carHolder.getObjectByName('car_headlight_cones_car_bay_1')!;
      expect(headlampGroup.visible).toBe(true);
      expect(headlampGroup.children.length).toBe(6);

      // (c) Full-width ruby taillight sweep + floor wash
      const tailGroup = carHolder.getObjectByName('car_taillight_sweep_car_bay_1')!;
      expect(tailGroup.visible).toBe(true);
      expect(tailGroup.getObjectByName('car_taillight_ruby_bar_car_bay_1')).toBeDefined();
      expect(tailGroup.getObjectByName('car_taillight_floor_wash_car_bay_1')).toBeDefined();

      // (d) Restrained door-side welcome puddles (2 soft floor ovals, no harsh laser guide box)
      const puddleGroup = carHolder.getObjectByName('car_bay_guide_car_bay_1')!;
      expect(puddleGroup.visible).toBe(true);
      expect(puddleGroup.getObjectByName('car_welcome_puddle_l')).toBeDefined();
      expect(puddleGroup.getObjectByName('car_welcome_puddle_r')).toBeDefined();
      puddleGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          expect((obj.material as THREE.ShaderMaterial).userData.vehicleShaderKind).toBe('welcome_puddle');
        }
      });

      // (e) Showcase /asset-lab car_sedan also has zero rooftop filaments, zero Points, and internal cabin shell
      const carDef = getAssetDefinition('car_sedan')!;
      const showcaseCarModel = carDef.build({ size: carDef.defaultSize, materials, showEdges: false });
      const showcaseCarHost = new THREE.Group();
      showcaseCarHost.add(showcaseCarModel);
      const carRig = createPoweredAssetFxRig(carDef, carDef.defaultSize, {
        bounceTarget: showcaseCarHost,
        showcaseContext: true,
      });
      try {
        carRig.setActive(true, { mode: 'heat', immediate: true });
        carRig.update(0.032, 1.2);
        const activeLayer = carRig.root.getObjectByName('fx_active_layer')!;
        let showcasePoints = 0;
        let showcaseThermalFilaments = 0;
        let showcaseMaxY = -Infinity;
        activeLayer.traverse((obj) => {
          if (obj instanceof THREE.Points) showcasePoints += 1;
          if (obj instanceof THREE.Mesh) {
            const mat = obj.material as THREE.Material;
            if (mat instanceof THREE.ShaderMaterial && mat.userData.vehicleShaderKind === 'cabin_thermal_filament') {
              showcaseThermalFilaments += 1;
            }
            obj.geometry.computeBoundingBox();
            showcaseMaxY = Math.max(showcaseMaxY, obj.position.y + obj.geometry.boundingBox!.max.y);
          }
        });
        expect(showcasePoints).toBe(0);
        expect(showcaseThermalFilaments).toBe(0);
        expect(showcaseMaxY).toBeLessThanOrEqual(carRoofHeightM + 0.02);
        expect(activeLayer.getObjectByName('fx_tesla_tail_sweep')).toBeDefined();
        expect(activeLayer.getObjectByName('fx_tesla_puddle_l')).toBeDefined();
        expect(activeLayer.getObjectByName('fx_tesla_charge_cable_solid')).toBeDefined();
      } finally {
        carRig.dispose();
      }

      // Inner shell helper strictly fits within cabin height
      const shellGeo = buildCabinInnerShellGeometry(1.4, 0.5, 2.2);
      try {
        expect(shellGeo.boundingBox!.max.y).toBeLessThanOrEqual(0.251);
      } finally {
        shellGeo.dispose();
      }
    } finally {
      fx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('2. 11kW EV Charger: builds solid matte-black catenary TubeGeometry cable + plug + coaxial emerald-to-white pulse sheath with ZERO scattered spark points (residential + /asset-lab)', () => {
    const compiled = compileVilla180();
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const fx = createCarHomeFxController(compiled, built);

    try {
      // Catenary curve dips smoothly under gravity without clipping underground
      const curve = buildCatenaryCableCurve(new THREE.Vector3(0.2, 1.1, 0), new THREE.Vector3(1.6, 0.78, 0.8));
      const midPt = curve.getPoint(0.5);
      expect(midPt.y).toBeLessThan(0.78);
      expect(midPt.y).toBeGreaterThanOrEqual(0.048);

      let state = deriveSmartHomeState(compiled, 'home');
      state = applyEeveeCommand(
        state,
        { type: 'ev_charger', id: 'ev_charger_ev_charger_1', charging: true, powerKw: 11 },
        compiled
      );
      fx.update(state, 0.016, 2.0);

      const chFx = fx.root.getObjectByName('ev_charging_fx_ev_charger_1')!;
      expect(chFx.visible).toBe(true);

      const solidCable = chFx.getObjectByName('ev_catenary_cable_ev_charger_1') as THREE.Mesh;
      const pulseSheath = chFx.getObjectByName('ev_cable_pulse_ev_charger_1') as THREE.Mesh;
      const gunPlug = chFx.getObjectByName('ev_charging_plug_ev_charger_1') as THREE.Mesh;
      const portRing = chFx.getObjectByName('ev_port_ring_ev_charger_1') as THREE.Mesh;
      expect(solidCable).toBeDefined();
      expect(solidCable.geometry).toBeInstanceOf(THREE.TubeGeometry);
      expect(solidCable.material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect((solidCable.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x15171b);
      expect(pulseSheath).toBeDefined();
      expect(pulseSheath.geometry).toBeInstanceOf(THREE.TubeGeometry);
      expect(pulseSheath.material).toBeInstanceOf(THREE.ShaderMaterial);
      expect(gunPlug).toBeDefined();
      expect(portRing).toBeDefined();

      // Zero flying spark Points anywhere in residential charging rig
      let resPoints = 0;
      chFx.traverse((o) => {
        if (o instanceof THREE.Points) resPoints += 1;
      });
      expect(resPoints).toBe(0);

      // Showcase /asset-lab ev_charger_wallbox: solid hanging J-loop cable + gun + pulse + vertical LED, ZERO spark Points
      const chargerDef = getAssetDefinition('ev_charger_wallbox')!;
      const chargerRig = createPoweredAssetFxRig(chargerDef, chargerDef.defaultSize, {
        showcaseContext: true,
      });
      try {
        chargerRig.setActive(true, { immediate: true });
        chargerRig.update(0.032, 1.5);
        const activeLayer = chargerRig.root.getObjectByName('fx_active_layer')!;
        const labSolidCable = activeLayer.getObjectByName('fx_ev_charger_solid_cable') as THREE.Mesh;
        const labPulse = activeLayer.getObjectByName('fx_ev_charger_11kw_beam') as THREE.Mesh;
        expect(labSolidCable).toBeDefined();
        expect(labSolidCable.geometry).toBeInstanceOf(THREE.TubeGeometry);
        expect(labPulse.geometry).toBeInstanceOf(THREE.TubeGeometry);
        expect(activeLayer.getObjectByName('fx_ev_charger_gun_plug')).toBeDefined();
        expect(activeLayer.getObjectByName('fx_ev_charger_status_hud')).toBeDefined();
        expect(activeLayer.getObjectByName('fx_ev_charger_nozzle_ring')).toBeDefined();
        let labPoints = 0;
        activeLayer.traverse((o) => {
          if (o instanceof THREE.Points) labPoints += 1;
        });
        expect(labPoints).toBe(0);
      } finally {
        chargerRig.dispose();
      }
    } finally {
      fx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('3. Double-Layer Serpentine Curtains: recessed dual-track + silent motor + >=44-seg smooth S-fold main & sheer drapes + natural Z-thickening gather animation', () => {
    expect(SERPENTINE_MAIN_HORIZONTAL_SEGMENTS).toBeGreaterThanOrEqual(44);
    expect(SERPENTINE_SHEER_HORIZONTAL_SEGMENTS).toBeGreaterThanOrEqual(44);

    // Standalone drape geometry has smooth normals and >= (44+1)*(10+1) vertices
    const drapeGeo = buildSerpentineDrapeGeometry({ xStart: 0, xEnd: 1.4, heightM: 2.5 });
    const trackGeo = buildDualCurtainTrackGeometry(2.8, 0.22, 0.15, 0.12);
    try {
      expect(drapeGeo.getAttribute('position').count).toBeGreaterThanOrEqual(45 * 11);
      expect(drapeGeo.getAttribute('normal')).toBeDefined();
      expect(trackGeo.getAttribute('position').count).toBeGreaterThan(24);
    } finally {
      drapeGeo.dispose();
      trackGeo.dispose();
    }

    // Gathering kinematics thickens Z depth smoothly as curtain opens (0% -> 100%)
    const closedKin = computeSerpentineCurtainKinematics(0, 0.04, 0.018, 0, 0);
    const halfKin = computeSerpentineCurtainKinematics(0.5, 0.04, 0.018, 1, 0.4);
    const openKin = computeSerpentineCurtainKinematics(1, 0.04, 0.018, 2, 0);
    expect(closedKin.mainScaleX).toBeCloseTo(1, 4);
    expect(closedKin.mainScaleZ).toBeCloseTo(1, 4);
    expect(openKin.mainScaleX).toBeCloseTo(0.2, 3);
    expect(openKin.mainScaleZ).toBeCloseTo(1 + CURTAIN_Z_GATHER_THICKEN_MAX, 3);
    expect(halfKin.mainScaleZ).toBeGreaterThan(closedKin.mainScaleZ);
    expect(openKin.mainScaleZ).toBeGreaterThan(halfKin.mainScaleZ);
    // Night fabric color is warm greige (never stark dead white 0xeae7e1)
    const nightPal = resolveCurtainFabricPalette('living', 'night');
    expect(nightPal.mainColor).not.toBe(0xeae7e1);
    expect(nightPal.sheerOpacity).toBeGreaterThan(0.2);
    expect(nightPal.sheerOpacity).toBeLessThan(0.6);

    // Residential 180㎡ villa curtains mount dual-track + silent motor + double-layer main & sheer serpentine drapes
    const compiled = compileVilla180();
    const fx = createSmartEffectsController(compiled, { heroMode: false, qualityTier: 'high' });
    const noCut = new Set<string>();
    try {
      const state = deriveSmartHomeState(compiled, 'home');
      const targetCurtain = state.curtains[0]!;
      targetCurtain.openPercent = 55;
      for (let i = 0; i < 40; i++) {
        fx.update(state, 0.1, i * 0.1, 'night', noCut);
      }

      const openingId = targetCurtain.openingId;
      const firstCurtainRoot = fx.getDeviceObject('curtain', openingId)!;
      expect(firstCurtainRoot).toBeDefined();

      expect(firstCurtainRoot.getObjectByName(`curtain_track_extrusion_${openingId}`)).toBeDefined();
      expect(firstCurtainRoot.getObjectByName(`curtain_silent_motor_${openingId}`)).toBeDefined();

      const mainLeft = firstCurtainRoot.getObjectByName(`curtain_main_left_${openingId}`)!;
      const sheerLeft = firstCurtainRoot.getObjectByName(`curtain_sheer_left_${openingId}`)!;
      expect(mainLeft).toBeDefined();
      expect(sheerLeft).toBeDefined();
      // Main drape has thickened Z-depth at 55% open
      expect(mainLeft.scale.z).toBeGreaterThan(1.3);
      // Sheer voile material is semi-transparent
      const sheerMesh = sheerLeft.children[0] as THREE.Mesh;
      expect((sheerMesh.material as THREE.MeshStandardMaterial).transparent).toBe(true);
      // Main drape uses MeshPhysicalMaterial with micro-velvet sheen
      const mainMesh = mainLeft.children[0] as THREE.Mesh;
      expect(mainMesh.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect((mainMesh.material as THREE.MeshPhysicalMaterial).sheen).toBeGreaterThan(0.3);

      // Showcase /asset-lab curtain_motor mounts dual-track + motor + double-layer serpentine drapes
      const motorDef = getAssetDefinition('curtain_motor')!;
      const motorRig = createPoweredAssetFxRig(motorDef, motorDef.defaultSize, {
        showcaseContext: true,
      });
      try {
        motorRig.setActive(true, { immediate: true });
        motorRig.update(0.032, 1.2);
        const showcaseGrp = motorRig.root.getObjectByName('fx_curtain_showcase_serpentine')!;
        expect(showcaseGrp).toBeDefined();
        expect(showcaseGrp.getObjectByName('fx_curtain_showcase_dual_track')).toBeDefined();
        expect(showcaseGrp.getObjectByName('fx_curtain_showcase_motor')).toBeDefined();
        expect(showcaseGrp.getObjectByName('fx_curtain_main_l')).toBeDefined();
        expect(showcaseGrp.getObjectByName('fx_curtain_sheer_l')).toBeDefined();
      } finally {
        motorRig.dispose();
      }
    } finally {
      fx.dispose();
    }
  });

  it('4. Minimalist Luxury Refrigerator: removes ALL microStardust bright cyan snowflake points and uses restrained hairline ice-white seam, temp strip, and particle-free floor cold mist', () => {
    expect(POWERED_FX_CATEGORIES).toHaveLength(16);
    const fridgeDef = getAssetDefinition('fridge_double')!;
    const fridgeRig = createPoweredAssetFxRig(fridgeDef, fridgeDef.defaultSize, {
      showcaseContext: true,
    });

    try {
      fridgeRig.setActive(true, { mode: 'auto', immediate: true });
      fridgeRig.update(0.032, 1.0);

      const activeLayer = fridgeRig.root.getObjectByName('fx_active_layer')!;
      expect(activeLayer.visible).toBe(true);

      let pointsCount = 0;
      let microStardustMatCount = 0;
      const shaderMats: THREE.ShaderMaterial[] = [];

      activeLayer.traverse((obj) => {
        if (obj instanceof THREE.Points) pointsCount += 1;
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          const mat = obj.material;
          if (mat instanceof THREE.ShaderMaterial) {
            shaderMats.push(mat);
            if (mat.userData.fxShaderKind === 'micro_stardust') {
              microStardustMatCount += 1;
            }
          }
        }
      });

      expect(pointsCount).toBe(0);
      expect(microStardustMatCount).toBe(0);
      expect(shaderMats.length).toBe(5);
      expect(activeLayer.getObjectByName('fx_fridge_seam_hairline')).toBeDefined();
      expect(activeLayer.getObjectByName('fx_fridge_temp_strip')).toBeDefined();
      expect(activeLayer.getObjectByName('fx_fridge_floor_mist_core')).toBeDefined();
      expect(activeLayer.getObjectByName('fx_fridge_floor_mist_outer')).toBeDefined();

      // Floor mist opacity stays ultra-restrained (<= 0.15)
      const floorMistMesh = activeLayer.getObjectByName('fx_fridge_floor_mist_core') as THREE.Mesh;
      const floorMistMat = floorMistMesh.material as THREE.ShaderMaterial;
      expect(floorMistMat.uniforms.uOpacity.value).toBeLessThanOrEqual(0.15);
    } finally {
      fridgeRig.dispose();
    }
  });
});

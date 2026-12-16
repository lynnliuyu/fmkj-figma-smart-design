import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BLENDER_HARDWARE_GLBS,
  findBlenderHardwareById,
} from '../src/assets/blenderHardwareCatalog';
import { getAssetDefinition } from '../src/assets/registry';
import { getLuxuryDarkSlotMaterial } from '../src/core/glbAdapter';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { resolveCurtainFabricPalette } from '../src/smart/curtainDrape3D';
import { createFirstPersonCeilingController } from '../src/smart/firstPersonCeiling3D';
import { createFirstPersonLuxuryStageController } from '../src/smart/firstPersonLuxuryStage3D';
import {
  buildTourActCommands,
  evaluateFirstPersonTour,
  resolveFirstPersonTourScript,
  validateTourRouteClearances,
} from '../src/smart/firstPersonTour';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(HERE, '../public');
const COMPILE_CTX = { getAsset: getAssetDefinition, getPreset: getZonePreset };

describe('Issue #682: 3D High-End Visual Polish & Blender GLB Hardware Slot', () => {
  it('seals Act 1 exterior roof with anodized parapet eaves and keeps white ceiling slab below 2.80m within 6 children', () => {
    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const ceiling = createFirstPersonCeilingController(compiled);
    try {
      expect(ceiling.root.children.length).toBeLessThanOrEqual(6);

      const whiteSlab = ceiling.root.getObjectByName('first_person_indoor_ceiling') as THREE.Mesh;
      const blackTrim = ceiling.root.getObjectByName('first_person_ceiling_black_trim') as THREE.Mesh;
      expect(whiteSlab).toBeDefined();
      expect(blackTrim).toBeDefined();

      whiteSlab.geometry.computeBoundingBox();
      blackTrim.geometry.computeBoundingBox();

      // White interior gypsum ceiling never pokes above the 2.80m exterior parapet wall top
      expect(whiteSlab.geometry.boundingBox!.max.y).toBeLessThanOrEqual(2.801);
      // Dark architectural parapet eaves & roof deck cap sit cleanly on top of exterior walls
      expect(blackTrim.geometry.boundingBox!.max.y).toBeGreaterThan(2.83);
    } finally {
      ceiling.dispose();
    }
  });

  it('raises W_TV_DIV to full ceiling height, tucks Wi-Fi router out of living foreground, and applies anti-glare OLED roughness', () => {
    const tvWall = REFERENCE_RESIDENCE_PLAN.walls.find((w) => w.id === 'W_TV_DIV');
    expect(tvWall).toBeDefined();
    expect(tvWall!.type).toBe('interior');
    expect(tvWall!.height).toBeGreaterThanOrEqual(2665);

    const router = REFERENCE_RESIDENCE_PLAN.items.find((i) => i.id === 'mep_living_wifi_router');
    expect(router).toBeDefined();
    expect(router!.placement.mode).toBe('world');
    if (router!.placement.mode === 'world') {
      // Tucked away in cloak/utility cabinet nook, never cluttering foreground living divider
      expect(router!.placement.position[0]).toBeLessThan(3500);
    }

    const oledMat = getLuxuryDarkSlotMaterial('appliance_glass', 'base');
    expect(oledMat.roughness).toBeGreaterThanOrEqual(0.4);
    expect(oledMat.envMapIntensity).toBeLessThanOrEqual(0.25);
  });

  it('polishes master walnut matte roughness, caramel square cushions, floor-length curtains, and softened night curtain tones', () => {
    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const stage = createFirstPersonLuxuryStageController(compiled);
    const fx = createSmartEffectsController(compiled, { heroMode: false, qualityTier: 'high' });
    try {
      const walnutMesh = stage.alwaysGroup.getObjectByName('luxury_walnut_fluted_panels') as THREE.Mesh;
      const bedStyleMesh = stage.alwaysGroup.getObjectByName('luxury_bed_styling') as THREE.Mesh;
      expect(walnutMesh).toBeDefined();
      expect(bedStyleMesh).toBeDefined();

      const walnutMat = walnutMesh.material as THREE.MeshStandardMaterial;
      expect(walnutMat.roughness).toBeGreaterThanOrEqual(0.88);
      expect(walnutMat.envMapIntensity).toBeLessThanOrEqual(0.3);

      // Replaced dark green (0x35463b) with warm caramel linen
      const bedMat = bedStyleMesh.material as THREE.MeshStandardMaterial;
      expect(bedMat.color.getHex()).not.toBe(0x35463b);
      expect(bedMat.color.r).toBeGreaterThan(bedMat.color.g);

      // Night master & living curtains are softened warm taupe linen (significantly brighter than old 0x3b483f)
      const masterNight = resolveCurtainFabricPalette('master_bedroom', 'night');
      expect(masterNight.mainColor).not.toBe(0x3b483f);
      const col = new THREE.Color(masterNight.mainColor);
      const oldCol = new THREE.Color(0x3b483f);
      expect((col.r + col.g + col.b) / 3).toBeGreaterThan(((oldCol.r + oldCol.g + oldCol.b) / 3) * 2);

      // Living & master bay curtains hang full floor length (<= 10mm above floor)
      for (const openingId of ['WIN_LIVING', 'WIN_MASTER']) {
        const curtainRoot = fx.getDeviceObject('curtain', openingId);
        expect(curtainRoot).toBeDefined();
        const wings = curtainRoot!.getObjectByName(`curtain_wings_${openingId}`);
        expect(wings).toBeDefined();
        expect(wings!.position.y).toBeLessThanOrEqual(0.012);
      }
    } finally {
      stage.dispose();
      fx.dispose();
    }
  });

  it('triggers Act 3 cinema early, adds subtle open-kitchen fill in Act 4, and frames Act 6 sleep bed glow unobstructed', () => {
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, COMPILE_CTX);
    const script110 = resolveFirstPersonTourScript(compiled110);
    const script180 = resolveFirstPersonTourScript(compiled180);

    // Clearances pass cleanly on both 110㎡ and 180㎡ after Act 4 & Act 6 camera refinements
    const val110 = validateTourRouteClearances(compiled110, script110);
    const val180 = validateTourRouteClearances(compiled180, script180);
    expect(val110.ok).toBe(true);
    expect(val110.minWallClearanceMm).toBeGreaterThanOrEqual(250);
    expect(val180.ok).toBe(true);
    expect(val180.minWallClearanceMm).toBeGreaterThanOrEqual(250);

    // Act 3 triggers before t=12.0s so TV ignites crisply right as user pivots toward feature wall
    const cinemaAct = script110.acts.find((a) => a.key === 'sofa_cinema')!;
    expect(cinemaAct.smartTriggerSec).toBeLessThanOrEqual(12.0);

    // Act 4 includes gentle warm architectural kitchen fill without overpowering dining/corridor
    const initState = deriveSmartHomeState(compiled110, 'away');
    const corridorCmds = buildTourActCommands('corridor_motion', compiled110, initState);
    const kitchenLight = initState.lights.find((l) => l.roomId === 'kitchen');
    expect(kitchenLight).toBeDefined();
    const kitchenCmd = corridorCmds.find((c) => c.type === 'light' && c.id === kitchenLight!.id);
    expect(kitchenCmd).toBeDefined();
    if (kitchenCmd && kitchenCmd.type === 'light') {
      expect(kitchenCmd.on).toBe(true);
      expect(kitchenCmd.brightness).toBeGreaterThanOrEqual(20);
      expect(kitchenCmd.brightness).toBeLessThanOrEqual(40);
    }

    // Act 6 sleep pose looks back across the King bed & under-bed 2700K floor glow (never blocked by bay curtain)
    const sleepPose = evaluateFirstPersonTour(script110, 29.0);
    expect(sleepPose.position[0]).toBeLessThan(7.8);
    expect(sleepPose.target[0]).toBeGreaterThan(8.3);
    expect(sleepPose.target[1]).toBeLessThan(0.95);

    const sleepCmds = buildTourActCommands('bed_sleep', compiled110, initState);
    const bedStrip = initState.lightStrips.find((s) => s.zone === 'bed_headboard');
    expect(bedStrip).toBeDefined();
    const bedStripCmd = sleepCmds.find((c) => c.type === 'light_strip' && c.id === bedStrip!.id);
    expect(bedStripCmd).toBeDefined();
    if (bedStripCmd && bedStripCmd.type === 'light_strip') {
      expect(bedStripCmd.on).toBe(true);
      expect(bedStripCmd.kelvin).toBe(2700);
      expect(bedStripCmd.brightness).toBeGreaterThanOrEqual(55);
    }
  });

  it('registers real offline Draco Blender hardware GLBs (S1 Plus & H1 Pro) with valid local files and zero external CDN', () => {
    expect(BLENDER_HARDWARE_GLBS.length).toBeGreaterThanOrEqual(2);
    const s1 = findBlenderHardwareById('aqara_panel_s1_plus');
    const h1 = findBlenderHardwareById('aqara_switch_h1_pro');
    expect(s1.id).toBe('aqara_panel_s1_plus');
    expect(h1.id).toBe('aqara_switch_h1_pro');

    const repoPublicDir = path.resolve(PUBLIC_DIR, '../../public');
    for (const entry of BLENDER_HARDWARE_GLBS) {
      const isInBundle = entry.glbUrl.startsWith('./models/hardware/');
      const isExternalPack = entry.glbUrl.startsWith('/models/blender-pack/');
      expect(isInBundle || isExternalPack, `${entry.id} url=${entry.glbUrl}`).toBe(true);
      expect(entry.glbUrl.endsWith('.glb')).toBe(true);
      expect(entry.glbUrl).not.toMatch(/^https?:\/\//i);

      const diskPath = isExternalPack
        ? path.join(repoPublicDir, entry.glbUrl.replace(/^\/+/, ''))
        : path.join(PUBLIC_DIR, entry.glbUrl.replace(/^\.\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
      const buf = fs.readFileSync(diskPath);
      // Valid binary glTF 2.0 header ("glTF")
      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
      expect(buf.readUInt32LE(4)).toBe(2);
      // Verify Draco compression extension exists inside JSON chunk
      const jsonLen = buf.readUInt32LE(12);
      const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
      expect(jsonText).toContain('KHR_draco_mesh_compression');
    }

    // Local offline Draco decoder bundle must be present in twin-3d/public/draco/
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'draco/draco_decoder.wasm'))).toBe(true);
    expect(fs.existsSync(path.join(PUBLIC_DIR, 'draco/draco_wasm_wrapper.js'))).toBe(true);
  });
});

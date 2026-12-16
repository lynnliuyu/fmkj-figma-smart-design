import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  createCyclesLightmapController,
  createCyclesLightmapSharedUniforms,
  computeRoomLightPowerTargets,
} from '../src/core/cyclesLightmapSystem';
import {
  buildWallLightmapAtlas,
  computeFloorLightmapDomain,
  computeFloorLightmapUv,
  getLightmapPackUrls,
  isCyclesLightmapPlan,
} from '../src/core/cyclesLightmapUv';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import {
  buildArchitecturalStudioSoftboxScene,
  resolveStudioEnvIntensity,
  STUDIO_SOFTBOX_PANELS,
} from '../src/core/studioSoftboxEnv';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { createSandboxPedestal } from '../src/smart/sandboxPedestal3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import { getWallGeometry } from '../src/core/placementSolver';
import { computeVisualProfile } from '../src/core/wallBuilder';

function makeMockTex(r: number, g: number, b: number, colorSpace: THREE.ColorSpace): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  tex.flipY = false;
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

describe('Issue #728: Route A Cycles Lightmaps (reference_residence_110) + Route C Global Studio Polish', () => {
  const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
  const compiledCustom = compileFloorPlan(
    { ...VILLA_GARAGE_180_PLAN, meta: { ...VILLA_GARAGE_180_PLAN.meta, id: 'custom_client_plan_99' } },
    {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    }
  );

  it('generates deterministic non-overlapping UV2 floor domain and 44-face wall atlas, and preserves uv1 through build + settled batching', () => {
    expect(isCyclesLightmapPlan('reference_residence_110')).toBe(true);
    expect(isCyclesLightmapPlan('villa_garage_180')).toBe(true);
    expect(isCyclesLightmapPlan('custom_client_plan_99')).toBe(false);

    // Floor domain covers the full pedestal deck cleanly inside [0.002, 0.998]
    const domain = computeFloorLightmapDomain(compiled110.boundsMm);
    const uvMin = computeFloorLightmapUv(compiled110.boundsMm.minX / 1000 - 0.45, compiled110.boundsMm.minY / 1000 - 0.45, domain);
    const uvMax = computeFloorLightmapUv(compiled110.boundsMm.maxX / 1000 + 0.45, compiled110.boundsMm.maxY / 1000 + 0.45, domain);
    expect(uvMin[0]).toBeGreaterThan(0.01);
    expect(uvMin[1]).toBeGreaterThan(0.01);
    expect(uvMax[0]).toBeLessThan(0.99);
    expect(uvMax[1]).toBeLessThan(0.99);

    // Wall atlas packs all 22 walls x 2 faces = 44 rects with zero overlap
    const wallGeos = new Map(compiled110.spec.walls.map((w) => [w.id, getWallGeometry(w, compiled110.standards)]));
    const trims = new Map(
      compiled110.spec.walls.map((w) => {
        const g = wallGeos.get(w.id)!;
        const p = computeVisualProfile(g);
        return [w.id, { startExtMm: p.visualThickMm * 0.5, endExtMm: p.visualThickMm * 0.5 }];
      })
    );
    const atlas = buildWallLightmapAtlas(compiled110.spec.walls, wallGeos, trims);
    expect(atlas.rects).toHaveLength(compiled110.spec.walls.length * 2);
    const rects = atlas.rects;
    for (let i = 0; i < rects.length; i++) {
      const a = rects[i];
      const aU1 = a.u0 + a.uSpan;
      const aV1 = a.v0 + a.vSpan;
      expect(a.u0).toBeGreaterThan(0);
      expect(a.v0).toBeGreaterThan(0);
      expect(aU1).toBeLessThan(1);
      expect(aV1).toBeLessThan(1);
      for (let j = i + 1; j < rects.length; j++) {
        const b = rects[j];
        const bU1 = b.u0 + b.uSpan;
        const bV1 = b.v0 + b.vSpan;
        const overlapX = Math.min(aU1, bU1) - Math.max(a.u0, b.u0);
        const overlapY = Math.min(aV1, bV1) - Math.max(a.v0, b.v0);
        expect(overlapX > 0 && overlapY > 0, `overlap between ${a.wallId}:${a.side} and ${b.wallId}:${b.side}`).toBe(false);
      }
    }

    // Built floor & wall meshes carry valid uv1 before and after settled batching
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled110, materials);
      expect(built.architecture.floorLightmapDomain).not.toBeNull();
      expect(built.architecture.wallLightmapAtlas).not.toBeNull();

      let floorUv1Count = 0;
      let wallUv1Count = 0;
      const wallMat = materials.get('wall');
      const floorMats = new Set([materials.get('floor'), materials.get('floorWood'), materials.get('floorWet')]);
      built.architecture.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const uv1 = obj.geometry.getAttribute('uv1');
        if (floorMats.has(obj.material as THREE.Material) && uv1) floorUv1Count += 1;
        if (obj.material === wallMat && uv1) wallUv1Count += 1;
      });
      expect(floorUv1Count).toBeGreaterThanOrEqual(3);
      expect(wallUv1Count).toBeGreaterThanOrEqual(2);

      // Settled batch keeps uv1 on batched wall/floor meshes
      built.setSettledBatchEnabled?.(true);
      const batchGroup = built.root.getObjectByName('settled_static_batch');
      expect(batchGroup).toBeDefined();
      let batchedWallHasUv1 = false;
      batchGroup?.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material === wallMat && obj.geometry.getAttribute('uv1')) {
          batchedWallHasUv1 = true;
        }
      });
      expect(batchedWallHasUv1).toBe(true);

      // Floor, wall & pedestal deck materials all bind lightmap shader hooks
      expect((materials.get('floor') as THREE.MeshStandardMaterial).userData.cyclesFloorLightmapBound).toBe(true);
      expect((materials.get('floorWood') as THREE.MeshStandardMaterial).userData.cyclesFloorLightmapBound).toBe(true);
      expect((materials.get('floorWet') as THREE.MeshStandardMaterial).userData.cyclesFloorLightmapBound).toBe(true);
      expect((materials.get('wall') as THREE.MeshPhysicalMaterial).userData.cyclesWallLightmapBound).toBe(true);

      const pedestal = createSandboxPedestal(compiled110, materials.cyclesLightmapUniforms);
      const deckMesh = pedestal.root.getObjectByName('pedestal_upper_deck') as THREE.Mesh;
      expect((deckMesh.material as THREE.MeshStandardMaterial).userData.cyclesPlinthLightmapBound).toBe(true);
      pedestal.dispose();
      built.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('makes ZERO lightmap requests on non-baked custom client plans and gracefully keeps uLmBlend === 0', async () => {
    const { uniforms, disposeFallbacks } = createCyclesLightmapSharedUniforms();
    const loaderSpy = vi.fn(async (_url: string, cs: THREE.ColorSpace) => makeMockTex(128, 128, 128, cs));
    const ctrl = createCyclesLightmapController(compiledCustom, uniforms, { textureLoader: loaderSpy });
    const smartState = deriveSmartHomeState(compiledCustom);
    try {
      expect(ctrl.supported).toBe(false);
      expect(ctrl.isLoaded()).toBe(false);
      expect(ctrl.getStatus().requestedUrls).toEqual([]);
      expect(loaderSpy).not.toHaveBeenCalled();

      const anim = ctrl.update({ dtSec: 0.016, indoorWarmBalance: 1, theme: 'night', smartState });
      expect(anim).toBe(false);
      expect(uniforms.uLmBlend.value).toBe(0);
    } finally {
      ctrl.dispose();
      disposeFallbacks();
    }
  });

  it('loads 6 WebP lightmaps on reference_residence_110, interpolates day<->night, and dynamically darkens rooms on away/off without dead-bright floors', async () => {
    const { uniforms, disposeFallbacks } = createCyclesLightmapSharedUniforms();
    const loadedCalls: Array<{ url: string; cs: THREE.ColorSpace }> = [];
    const onLoaded = vi.fn();

    const ctrl = createCyclesLightmapController(compiled110, uniforms, {
      onLoaded,
      textureLoader: async (url, cs) => {
        loadedCalls.push({ url, cs });
        return makeMockTex(200, 180, 150, cs);
      },
    });

    // Wait for async texture load promises to resolve
    await new Promise((r) => setTimeout(r, 10));

    try {
      const expectedUrls = getLightmapPackUrls('reference_residence_110');
      expect(ctrl.supported).toBe(true);
      expect(ctrl.isLoaded()).toBe(true);
      expect(onLoaded).toHaveBeenCalledTimes(1);
      expect(loadedCalls.map((c) => c.url)).toEqual([
        expectedUrls.floorDay,
        expectedUrls.floorNight,
        expectedUrls.floorAo,
        expectedUrls.wallsDay,
        expectedUrls.wallsNight,
        expectedUrls.wallsAo,
      ]);
      expect(loadedCalls[0].cs).toBe(THREE.SRGBColorSpace);
      expect(loadedCalls[2].cs).toBe(THREE.NoColorSpace);
      expect(loadedCalls[5].cs).toBe(THREE.NoColorSpace);

      const homeState = applySmartScene(deriveSmartHomeState(compiled110), 'home', compiled110);
      const cinemaState = applySmartScene(homeState, 'cinema', compiled110);
      const awayState = applySmartScene(homeState, 'away', compiled110);

      // Step frames until blend settles to 1.0 in night home mode
      for (let i = 0; i < 45; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: 1.0, theme: 'night', smartState: homeState });
      }
      expect(uniforms.uLmBlend.value).toBeGreaterThan(0.99);
      expect(uniforms.uLmNightMix.value).toBeGreaterThan(0.99);

      // Helper to sample room mask pixel at a room's centroid
      const sampleRoomPowerByte = (roomId: string): number => {
        const room = compiled110.roomMetrics.find((r) => r.id === roomId)!;
        const [u, v] = computeFloorLightmapUv(room.centroidMm[0] / 1000, room.centroidMm[1] / 1000, ctrl.domain!);
        const px = Math.min(127, Math.max(0, Math.floor(u * 128)));
        const py = Math.min(127, Math.max(0, Math.floor(v * 128)));
        const data = uniforms.uRoomLightMask.value.image.data as Uint8Array;
        return data[(py * 128 + px) * 4];
      };

      const livingHomeByte = sampleRoomPowerByte('living_room');
      const masterHomeByte = sampleRoomPowerByte('master_bedroom');
      expect(livingHomeByte).toBeGreaterThan(170);
      expect(masterHomeByte).toBeGreaterThan(130);

      // Cinema dims living room dramatically while keeping ambient strip floor glow
      for (let i = 0; i < 45; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: 1.0, theme: 'night', smartState: cinemaState });
      }
      const livingCinemaByte = sampleRoomPowerByte('living_room');
      expect(livingCinemaByte).toBeLessThan(livingHomeByte * 0.55);

      // Away mode turns ALL rooms + exterior window spill strictly to 0 (no dead-bright glowing floor/walls!)
      for (let i = 0; i < 60; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: 1.0, theme: 'night', smartState: awayState });
      }
      const awayTargets = computeRoomLightPowerTargets(compiled110, awayState);
      expect(Array.from(awayTargets).every((v) => v === 0)).toBe(true);
      const maskData = uniforms.uRoomLightMask.value.image.data as Uint8Array;
      let maxMaskPowerByte = 0;
      for (let i = 0; i < 128 * 128; i++) {
        if (maskData[i * 4] > maxMaskPowerByte) maxMaskPowerByte = maskData[i * 4];
      }
      expect(maxMaskPowerByte).toBe(0);

      // Single-room live toggle: living OFF while master bedroom stays ON
      const livingOffOnly = {
        ...homeState,
        lights: homeState.lights.map((l) => (l.roomId === 'living_room' ? { ...l, on: false } : l)),
        lightStrips: homeState.lightStrips.map((s) =>
          s.zone === 'ceiling_cove' || s.zone === 'tv_backdrop' ? { ...s, on: false } : s
        ),
      };
      for (let i = 0; i < 60; i++) {
        ctrl.update({ dtSec: 0.032, indoorWarmBalance: 1.0, theme: 'night', smartState: livingOffOnly });
      }
      expect(sampleRoomPowerByte('living_room')).toBe(0);
      expect(sampleRoomPowerByte('master_bedroom')).toBeGreaterThan(130);

      // Smooth day interpolation driven by solar indoorWarmBalance
      const middaySolar = computePhysicalSolarLighting(13.0, 'clear');
      for (let i = 0; i < 60; i++) {
        ctrl.update({
          dtSec: 0.032,
          indoorWarmBalance: middaySolar.indoorWarmBalance,
          theme: 'sunny',
          smartState: homeState,
        });
      }
      expect(uniforms.uLmNightMix.value).toBeCloseTo(middaySolar.indoorWarmBalance, 2);
      expect(uniforms.uLmNightMix.value).toBeLessThan(0.2);

      // Architectural polish smoothly attenuates synthetic flat contact shadows when Cycles lightmap blends in
      const mats = createWhiteModelMaterials('night');
      const built = buildThreeFloorPlan(compiled110, mats);
      const contactMat = built.architecturalPolish.contactShadowMesh.material as THREE.ShaderMaterial;
      const baseOpacity = contactMat.uniforms.uGlobalOpacity.value as number;
      built.architecturalPolish.setCyclesLightmapBlend?.(1.0);
      const bakedOpacity = contactMat.uniforms.uGlobalOpacity.value as number;
      expect(bakedOpacity).toBeLessThan(baseOpacity * 0.4);
      expect(bakedOpacity).toBeGreaterThan(0.05);
      built.disposeDynamicMaterials();
      mats.dispose();
    } finally {
      ctrl.dispose();
      expect(uniforms.uLmBlend.value).toBe(0);
      disposeFallbacks();
    }
  });

  it('upgrades Route C global studio softbox PMREM & ACES Filmic calibration while honoring all existing contracts', () => {
    const studio = buildArchitecturalStudioSoftboxScene();
    try {
      expect(STUDIO_SOFTBOX_PANELS.length).toBeGreaterThanOrEqual(10);
      expect(studio.scene.getObjectByName('softbox_overhead_main')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_cool_sky_reflector')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_champagne_rim_strip')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_light_absorbing_floor')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_linear_cove_west')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_linear_cove_south')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_window_portal_east')).toBeInstanceOf(THREE.Mesh);

      const nightEnv = resolveStudioEnvIntensity('night', 0.048);
      const sunsetEnv = resolveStudioEnvIntensity('sunset', 0.2);
      const mistEnv = resolveStudioEnvIntensity('mist', 0.3);
      const sunnyEnv = resolveStudioEnvIntensity('sunny', 0.3);
      expect(nightEnv).toBeGreaterThanOrEqual(0.24);
      expect(nightEnv).toBeLessThanOrEqual(0.32);
      expect(sunnyEnv).toBeGreaterThan(mistEnv);
      expect(mistEnv).toBeGreaterThan(sunsetEnv);
      expect(sunsetEnv).toBeGreaterThan(nightEnv);

      const nightSolar = computePhysicalSolarLighting(22.0, 'clear');
      const noonSolar = computePhysicalSolarLighting(13.0, 'clear');
      expect(nightSolar.exposure).toBeGreaterThanOrEqual(0.98);
      expect(nightSolar.exposure).toBeLessThanOrEqual(1.06);
      expect(noonSolar.exposure).toBeGreaterThanOrEqual(0.92);
      expect(noonSolar.exposure).toBeLessThanOrEqual(0.98);
    } finally {
      studio.dispose();
    }
  });

  it('enforces an independent <= 8 MiB lightmaps budget in scripts/stakes-public-routes.mjs without breaking public/blenderPack reporting', () => {
    const stakesPath = path.resolve(__dirname, '../../scripts/stakes-public-routes.mjs');
    const src = fs.readFileSync(stakesPath, 'utf8');
    expect(src).toContain('public/models/lightmaps');
    expect(src).toMatch(/lightmapsMb <= 8/);
    expect(src).toMatch(/public=\$\{publicMb\.toFixed\(1\)\}MiB, blenderPack=\$\{blenderPackMb\.toFixed\(2\)\}MiB, lightmaps=\$\{lightmapsMb\.toFixed\(2\)\}MiB/);
  });

  it('ships all 6 valid RIFF/WEBP Cycles OptiX lightmaps for reference_residence_110 within the <= 2.5 MiB pack target', () => {
    const lmDir = path.resolve(__dirname, '../../public/models/lightmaps/reference_residence_110');
    const expectedFiles = [
      'lightmap_floor_day.webp',
      'lightmap_floor_night.webp',
      'lightmap_floor_ao.webp',
      'lightmap_walls_day.webp',
      'lightmap_walls_night.webp',
      'lightmap_walls_ao.webp',
    ];
    let totalBytes = 0;
    for (const file of expectedFiles) {
      const fullPath = path.join(lmDir, file);
      expect(fs.existsSync(fullPath), `${file} exists`).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf.byteLength, `${file} non-empty`).toBeGreaterThan(8 * 1024);
      expect(buf.subarray(0, 4).toString('ascii'), `${file} RIFF header`).toBe('RIFF');
      expect(buf.subarray(8, 12).toString('ascii'), `${file} WEBP magic`).toBe('WEBP');
      totalBytes += buf.byteLength;
    }
    expect(totalBytes, 'total lightmap pack <= 2.5 MiB').toBeLessThanOrEqual(2.5 * 1024 * 1024);
  });

  it('restores all 6 shared uniform texture pointers back to 1x1 fallbacks before disposing on cross-plan switch, releases partial-failure textures, and resets requiresUv1', async () => {
    const { uniforms, fallbacks, disposeFallbacks } = createCyclesLightmapSharedUniforms();
    const createdTextures: THREE.DataTexture[] = [];
    const disposeSpies: Array<ReturnType<typeof vi.spyOn>> = [];

    const ctrl110 = createCyclesLightmapController(compiled110, uniforms, {
      textureLoader: async (_url, cs) => {
        const tex = makeMockTex(210, 190, 160, cs);
        disposeSpies.push(vi.spyOn(tex, 'dispose'));
        createdTextures.push(tex);
        return tex;
      },
    });
    await new Promise((r) => setTimeout(r, 10));

    let ctrlCustom: ReturnType<typeof createCyclesLightmapController> | null = null;
    let ctrlPartial: ReturnType<typeof createCyclesLightmapController> | null = null;
    try {
      expect(ctrl110.isLoaded()).toBe(true);
      expect(createdTextures).toHaveLength(6);
      expect(uniforms.uLmFloorDay.value).toBe(createdTextures[0]);
      expect(uniforms.uLmFloorNight.value).toBe(createdTextures[1]);
      expect(uniforms.uLmFloorAo.value).toBe(createdTextures[2]);
      expect(uniforms.uLmWallsDay.value).toBe(createdTextures[3]);
      expect(uniforms.uLmWallsNight.value).toBe(createdTextures[4]);
      expect(uniforms.uLmWallsAo.value).toBe(createdTextures[5]);

      // Dispose 110㎡ controller and switch to 180㎡ on the SAME shared uniforms
      ctrl110.dispose();
      expect(uniforms.uLmBlend.value).toBe(0);
      expect(uniforms.uLmFloorDay.value).toBe(fallbacks.floorDay);
      expect(uniforms.uLmFloorNight.value).toBe(fallbacks.floorNight);
      expect(uniforms.uLmFloorAo.value).toBe(fallbacks.floorAo);
      expect(uniforms.uLmWallsDay.value).toBe(fallbacks.wallsDay);
      expect(uniforms.uLmWallsNight.value).toBe(fallbacks.wallsNight);
      expect(uniforms.uLmWallsAo.value).toBe(fallbacks.wallsAo);
      for (const spy of disposeSpies) expect(spy).toHaveBeenCalledTimes(1);

      ctrlCustom = createCyclesLightmapController(compiledCustom, uniforms);
      expect(ctrlCustom.supported).toBe(false);
      expect(uniforms.uLmFloorDay.value).toBe(fallbacks.floorDay);
      expect(uniforms.uLmWallsAo.value).toBe(fallbacks.wallsAo);
      expect(uniforms.uLmBlend.value).toBe(0);

      // Partial load failure (4 fulfilled, 2 rejected): all 4 fulfilled textures must be disposed & uniforms remain on fallbacks
      const partialSpies: Array<ReturnType<typeof vi.spyOn>> = [];
      let callIdx = 0;
      ctrlPartial = createCyclesLightmapController(compiled110, uniforms, {
        textureLoader: async (_url, cs) => {
          const idx = callIdx++;
          if (idx === 2 || idx === 5) throw new Error(`simulated failure ${idx}`);
          const tex = makeMockTex(180, 170, 150, cs);
          partialSpies.push(vi.spyOn(tex, 'dispose'));
          return tex;
        },
      });
      await new Promise((r) => setTimeout(r, 10));
      expect(ctrlPartial.isLoaded()).toBe(false);
      expect(ctrlPartial.getStatus().failed).toBe(true);
      expect(partialSpies).toHaveLength(4);
      for (const spy of partialSpies) expect(spy).toHaveBeenCalledTimes(1);
      expect(uniforms.uLmFloorDay.value).toBe(fallbacks.floorDay);
      expect(uniforms.uLmWallsNight.value).toBe(fallbacks.wallsNight);
      expect(uniforms.uLmBlend.value).toBe(0);

      // wallBuilder resets shared material userData.requiresUv1 cleanly across plan switches
      const sharedMats = createWhiteModelMaterials('night');
      try {
        const built110 = buildThreeFloorPlan(compiled110, sharedMats);
        expect(sharedMats.get('wall').userData.requiresUv1).toBe(true);
        expect(sharedMats.get('floor').userData.requiresUv1).toBe(true);
        built110.disposeDynamicMaterials();

        const builtCustom = buildThreeFloorPlan(compiledCustom, sharedMats);
        expect(sharedMats.get('wall').userData.requiresUv1).toBe(false);
        expect(sharedMats.get('floor').userData.requiresUv1).toBe(false);
        builtCustom.disposeDynamicMaterials();
      } finally {
        sharedMats.dispose();
      }
    } finally {
      ctrlCustom?.dispose();
      ctrlPartial?.dispose();
      disposeFallbacks();
    }
  });
});

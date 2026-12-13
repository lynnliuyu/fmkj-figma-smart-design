import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { createWifiCoverageFxSubsystem } from '../src/assets/poweredEffectsWifiCoverage';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import {
  createPedestalShadow,
  createSandboxPedestal,
  createStudioBackdrop,
  fitPedestalShadow,
} from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import type { SmartSceneId } from '../src/smart/smartHomeTypes';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import {
  ADAPTIVE_UPGRADE_IDLE_MS,
  createAdaptiveDprState,
  resolveRenderQuality,
  stepAdaptiveDpr,
} from '../src/viewer/viewportPerfPolicy';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };
const TWIN3D_ROOT = resolve(__dirname, '..');
const REPO_ROOT = resolve(TWIN3D_ROOT, '..');

function compilePlan(planId: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId);
  if (!plan) throw new Error(`Missing demo plan ${planId}`);
  return compileFloorPlan(plan, registry);
}

/** 精确统计 Three.js Layer 0 可见渲染调用数（含 Mesh / Line / LineSegments / Points 与多材质 groups） */
function estimateLayer0DrawCalls(roots: readonly THREE.Object3D[]): number {
  let calls = 0;
  for (const root of roots) {
    root.traverse((obj) => {
      if (
        !(obj instanceof THREE.Mesh) &&
        !(obj instanceof THREE.Line) &&
        !(obj instanceof THREE.Points)
      ) {
        return;
      }
      if (!obj.visible || !obj.layers.isEnabled(0)) return;
      for (let p = obj.parent; p; p = p.parent) {
        if (!p.visible) return;
      }
      const mat = obj.material;
      if (Array.isArray(mat)) {
        const groups = obj.geometry.groups;
        calls += groups.length > 0 ? groups.length : mat.length;
      } else {
        calls += 1;
      }
    });
  }
  return calls;
}

function collectWifiLayerResources(root: THREE.Object3D) {
  const layerNames = ['fx_wifi_coverage', 'fx_wifi_hardware_leds', 'fx_wifi_hardware_halos'] as const;
  const layers = layerNames.map((name) => root.getObjectByName(name)!);
  const geos = new Map<string, THREE.BufferGeometry>();
  const mats = new Map<string, THREE.Material>();
  let meshCount = 0;
  for (const layer of layers) {
    layer.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        meshCount += 1;
        geos.set(o.geometry.uuid, o.geometry);
        const list = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of list) mats.set(m.uuid, m);
      }
    });
  }
  return { layers, geos, mats, meshCount };
}

describe('Issue #597: twin-3d self-hosted HarmonyOS Sans SC font contract', () => {
  it('declares 90 same-origin /fonts/harmonyos-sans-sc/*.woff2 @font-face slices with zero external CDN', () => {
    const cssPath = resolve(TWIN3D_ROOT, 'src/harmonyos-sans.css');
    expect(existsSync(cssPath)).toBe(true);
    const css = readFileSync(cssPath, 'utf8');

    expect(css).not.toMatch(/https?:\/\//i);
    const urls = [...css.matchAll(/url\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
    expect(urls.length).toBe(90);
    for (const u of urls) {
      expect(u.startsWith('/fonts/harmonyos-sans-sc/')).toBe(true);
      expect(u.endsWith('.woff2')).toBe(true);
      const absFont = resolve(REPO_ROOT, 'public', u.slice(1));
      expect(existsSync(absFont)).toBe(true);
    }

    const mainTsx = readFileSync(resolve(TWIN3D_ROOT, 'src/main.tsx'), 'utf8');
    expect(mainTsx).toContain("import './harmonyos-sans.css';");

    const viteCfg = readFileSync(resolve(TWIN3D_ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('/fonts/harmonyos-sans-sc/');
    expect(viteCfg).toContain('configureServer');
    expect(viteCfg).toContain('configurePreviewServer');
  });

  it('places HarmonyOS Sans SC first in index.css, assetFxLab.css, deviceShowcase.css, and blueprintPlanTexture.ts', () => {
    const indexCss = readFileSync(resolve(TWIN3D_ROOT, 'src/index.css'), 'utf8');
    const assetFxLabCss = readFileSync(resolve(TWIN3D_ROOT, 'src/viewer/assetFxLab.css'), 'utf8');
    const deviceShowcaseCss = readFileSync(resolve(TWIN3D_ROOT, 'src/viewer/deviceShowcase.css'), 'utf8');
    const blueprintTs = readFileSync(resolve(TWIN3D_ROOT, 'src/smart/blueprintPlanTexture.ts'), 'utf8');

    expect(indexCss).toMatch(/--sans-font:\s*'HarmonyOS Sans SC'/);
    expect(indexCss).toMatch(/font-family:\s*var\(--sans-font\)/);
    expect(indexCss).toMatch(/button,\s*input,\s*select,\s*textarea\s*\{\s*font-family:\s*inherit;\s*\}/);
    expect(assetFxLabCss).toMatch(/\.asset-lab-shell[\s\S]*?font-family:\s*'HarmonyOS Sans SC'/);
    expect(assetFxLabCss).toMatch(/\.asset-lab-shell button[\s\S]*?font-family:\s*inherit;/);
    expect(deviceShowcaseCss).toMatch(/\.dsm-card[\s\S]*?font:\s*400\s+12px\/1\.5\s+'HarmonyOS Sans SC'/);
    expect(blueprintTs).toMatch(/FONT_TITLE\s*=\s*'600 \{px\}px "HarmonyOS Sans SC"/);
  });
});

describe('Issue #429: Wi-Fi OFF strictly disposes all coverage, LED, and hardware halo geometries (0 residual)', () => {
  for (const planId of ['reference_residence_110', 'villa_garage_180'] as const) {
    it(`returns all 3 Wi-Fi layers (including fx_wifi_hardware_halos) to 0 meshes / 0 geometries / 0 materials across 3 ON<->OFF rounds on ${planId}`, () => {
      const compiled = compilePlan(planId);
      const roomMap = new Map(compiled.spec.rooms.map((r) => [r.id, r]));
      const dummyRadialGlowTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      const subsystem = createWifiCoverageFxSubsystem({
        compiled,
        roomMap,
        radialGlowTex: dummyRadialGlowTex,
      });
      const hostRoot = new THREE.Group();
      hostRoot.add(subsystem.coverageGroup, subsystem.hardwareLedGroup, subsystem.hardwareHaloGroup);

      const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
      const state = deriveSmartHomeState(compiled, 'home');
      const expectedNodes = compiled.resolvedItems.filter(
        (item) =>
          item.asset.id === 'wifi_ac_router' ||
          item.asset.id === 'wifi_ceiling_ap' ||
          item.asset.id === 'wifi_ap_panel' ||
          Boolean(item.spec.params?.eeveeWifiSource)
      ).length;
      expect(expectedNodes).toBeGreaterThan(0);

      try {
        // 1. Direct subsystem check with non-null radialGlowTex (exercises fx_wifi_hardware_halos!)
        subsystem.update(0.1, 'night', false, state.appliances);
        const coldOff = collectWifiLayerResources(hostRoot);
        expect(coldOff.layers.every((l) => !l.visible && l.children.length === 0)).toBe(true);
        expect(coldOff.meshCount).toBe(0);
        expect(coldOff.geos.size).toBe(0);
        expect(coldOff.mats.size).toBe(0);

        let prevGeoIds = new Set<string>();
        let prevMatIds = new Set<string>();

        for (let round = 1; round <= 3; round++) {
          subsystem.update(round * 1.0, 'night', true, state.appliances);
          const onRes = collectWifiLayerResources(hostRoot);
          expect(onRes.layers.every((l) => l.visible)).toBe(true);
          expect(onRes.layers[0].children).toHaveLength(expectedNodes);
          expect(onRes.layers[1].children).toHaveLength(expectedNodes);
          expect(onRes.layers[2].children).toHaveLength(expectedNodes);
          expect(onRes.meshCount).toBe(expectedNodes * 3);
          expect(onRes.geos.size).toBeGreaterThanOrEqual(expectedNodes + 2);
          expect(onRes.mats.size).toBeGreaterThanOrEqual(expectedNodes + Math.min(2, expectedNodes) * 2);

          if (round > 1) {
            for (const id of onRes.geos.keys()) expect(prevGeoIds.has(id)).toBe(false);
            for (const id of onRes.mats.keys()) expect(prevMatIds.has(id)).toBe(false);
          }
          prevGeoIds = new Set(onRes.geos.keys());
          prevMatIds = new Set(onRes.mats.keys());

          // Instrument every geometry and material across coverage + LEDs + hardware halos
          const disposedGeos = new Set<string>();
          const disposedMats = new Set<string>();
          for (const [uuid, geo] of onRes.geos) {
            const orig = geo.dispose.bind(geo);
            geo.dispose = () => {
              disposedGeos.add(uuid);
              orig();
            };
          }
          for (const [uuid, mat] of onRes.mats) {
            const orig = mat.dispose.bind(mat);
            mat.dispose = () => {
              disposedMats.add(uuid);
              orig();
            };
          }

          subsystem.update(round * 1.0 + 0.5, 'night', false, state.appliances);
          const offRes = collectWifiLayerResources(hostRoot);
          expect(offRes.layers.every((l) => !l.visible && l.children.length === 0)).toBe(true);
          expect(offRes.meshCount).toBe(0);
          expect(offRes.geos.size).toBe(0);
          expect(offRes.mats.size).toBe(0);
          expect(disposedGeos.size).toBe(onRes.geos.size);
          expect(disposedMats.size).toBe(onRes.mats.size);
        }

        // 2. End-to-end SmartEffectsController check across 3 ON<->OFF rounds
        fx.update(state, 0.016, 0.1, 'night', new Set(), undefined, false);
        expect(collectWifiLayerResources(fx.root).meshCount).toBe(0);
        for (let round = 1; round <= 3; round++) {
          fx.update(state, 0.016, round * 1.0, 'night', new Set(), undefined, true);
          const ctrlOn = collectWifiLayerResources(fx.root);
          expect(ctrlOn.layers[0].children).toHaveLength(expectedNodes);
          expect(ctrlOn.layers[1].children).toHaveLength(expectedNodes);
          fx.update(state, 0.016, round * 1.0 + 0.5, 'night', new Set(), undefined, false);
          const ctrlOff = collectWifiLayerResources(fx.root);
          expect(ctrlOff.layers.every((l) => !l.visible && l.children.length === 0)).toBe(true);
          expect(ctrlOff.meshCount).toBe(0);
          expect(ctrlOff.geos.size).toBe(0);
          expect(ctrlOff.mats.size).toBe(0);
        }
      } finally {
        subsystem.dispose();
        dummyRadialGlowTex.dispose();
        fx.dispose();
      }
    });
  }
});

describe('Issue #597 / #464: villa_garage_180 night steady-state drawCalls <= 260 and 0-drift cruise invariants', () => {
  it('enforces villa_garage_180 night steady-state Layer-0 drawCalls <= 260 and keeps #464 cruise invariants at 0', () => {
    const compiled = compilePlan('villa_garage_180');
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {} });
    const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    const residenceFx = createPoweredResidenceFxController(compiled, built, fx.root);
    const pedestal = createSandboxPedestal(compiled);
    const backdrop = createStudioBackdrop();
    const pedestalShadow = createPedestalShadow();

    try {
      fitPedestalShadow(pedestalShadow, compiled);
      const solarNight = computePhysicalSolarLighting(22.0, 'clear');
      backdrop.update(solarNight, 7.5, 5.5, 1, 1);

      // Enable settled static batch (matches steady-state 3D runtime)
      built.setSettledBatchEnabled?.(true);
      expect(built.getSettledBatchStats?.().active).toBe(true);

      let state = deriveSmartHomeState(compiled, 'home');
      const emptyCut = new Set<string>();
      fx.update(state, 0.016, 1.0, 'night', emptyCut, undefined, true, 'high');
      residenceFx.update(state, 0.016, 1.0);

      const sceneRoots = [
        built.root,
        fx.root,
        residenceFx.root,
        pedestal.root,
        backdrop.root,
        pedestalShadow,
      ];

      // 1. DrawCalls regression guard (both Wi-Fi ON and Wi-Fi OFF must stay <= 260)
      const drawCallsWifiOn = estimateLayer0DrawCalls(sceneRoots);
      expect(drawCallsWifiOn).toBeGreaterThan(20);
      expect(drawCallsWifiOn).toBeLessThanOrEqual(260);

      fx.update(state, 0.016, 1.5, 'night', emptyCut, undefined, false, 'high');
      residenceFx.update(state, 0.016, 1.5);
      const drawCallsWifiOff = estimateLayer0DrawCalls(sceneRoots);
      expect(drawCallsWifiOff).toBeLessThanOrEqual(drawCallsWifiOn);
      expect(drawCallsWifiOff).toBeLessThanOrEqual(260);

      // Re-enable Wi-Fi for 180-frame #464 cruise check
      fx.update(state, 0.016, 2.0, 'night', emptyCut, undefined, true, 'high');
      residenceFx.update(state, 0.016, 2.0);

      const countVisiblePointLights = () => {
        let count = 0;
        fx.root.traverse((o) => {
          if (!(o instanceof THREE.PointLight) || !o.visible) return;
          for (let p = o.parent; p; p = p.parent) if (!p.visible) return;
          count += 1;
        });
        return count;
      };

      const baselinePointLights = countVisiblePointLights();
      const togglesBefore = built.getSettledBatchStats?.().toggleCount ?? 0;
      const quality = resolveRenderQuality('auto', true, {
        innerWidth: 1440,
        hardwareConcurrency: 8,
        coarsePointer: false,
      });
      const dprState = createAdaptiveDprState(2.0, quality, false, true);
      let dprResizes = 0;
      let nowMs = 5000;

      const openMap = new Map<string, number | boolean>();
      for (const op of compiled.spec.openings) {
        if (op.type === 'garage_door' || op.type === 'interior_door') openMap.set(op.id, 1);
      }

      const scenes: SmartSceneId[] = ['home', 'warm_vibe', 'cinema', 'night', 'away'];
      for (let frame = 1; frame <= 180; frame++) {
        if (frame % 36 === 0) {
          state = applySmartScene(state, scenes[(frame / 36) % scenes.length], compiled);
        }
        fx.update(state, 1 / 60, 2.0 + frame / 60, 'night', emptyCut, undefined, true, 'high');
        residenceFx.update(state, 1 / 60, 2.0 + frame / 60);
        if (frame <= 20) built.syncOpeningStates(openMap, 0.15);

        nowMs += frame % 45 === 0 ? ADAPTIVE_UPGRADE_IDLE_MS + 100 : 16;
        const dprStep = stepAdaptiveDpr(dprState, {
          nowMs,
          frameCostMs: 8,
          ewmaRenderMs: 8,
          devicePixelRatio: 2.0,
          quality,
          isSoftware: false,
          isInteracting: frame % 45 !== 0,
        });
        if (dprStep.changed) dprResizes += 1;

        expect(countVisiblePointLights()).toBe(baselinePointLights);
      }

      // 2. #464 Cruise invariants all strictly 0
      const cameraGeoRebuilds = fx.getCameraGeoRebuildCount?.() ?? 0;
      const settledBatchToggleDelta = (built.getSettledBatchStats?.().toggleCount ?? 0) - togglesBefore;
      expect(cameraGeoRebuilds).toBe(0);
      expect(settledBatchToggleDelta).toBe(0);
      expect(dprResizes).toBe(0);
      expect(built.getSettledBatchStats?.().active).toBe(true);
    } finally {
      residenceFx.dispose();
      fx.dispose();
      pedestal.dispose();
      backdrop.dispose();
      pedestalShadow.geometry.dispose();
      pedestalShadow.material.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});

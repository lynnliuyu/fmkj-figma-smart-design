import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { parseEeveeInboundMessage } from '../src/eevee/protocol';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import { createAtmosphereBackdrop } from '../src/smart/atmosphereBackdrop3D';
import {
  createSandboxPedestal,
  PEDESTAL_BOTTOM_Y,
  PEDESTAL_DECK_MARGIN_M,
} from '../src/smart/sandboxPedestal3D';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function compileDemo(planId: string) {
  const plan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === planId);
  if (!plan) throw new Error(`Missing demo plan: ${planId}`);
  return compileFloorPlan(plan, registry);
}

describe('Issue #663: Restored Original Sculptural Pedestal & Pure Studio Sky Backdrop', () => {
  it('removes all external surroundings/diorama modules and legacy backdrop assets', () => {
    const smartDir = path.resolve(__dirname, '../src/smart');
    for (const removed of [
      'surroundings3D.ts',
      'dioramaCityVolumes3D.ts',
      'dioramaGardenModels.ts',
      'dioramaGardenShaders.ts',
      'dioramaGardenVolumes3D.ts',
    ]) {
      expect(fs.existsSync(path.join(smartDir, removed))).toBe(false);
    }

    const backdropsDir = path.resolve(__dirname, '../public/backdrops');
    expect(fs.existsSync(backdropsDir)).toBe(false);
  });

  it('restores the original inset-waist museum stone pedestal across 110㎡ and 180㎡ plans', () => {
    for (const planId of ['reference_residence_110', 'villa_garage_180'] as const) {
      const compiled = compileDemo(planId);
      const pedestal = createSandboxPedestal(compiled);

      try {
        expect(pedestal.pedestalTopY).toBeCloseTo(-0.052, 4);
        expect(pedestal.pedestalBottomY).toBeCloseTo(PEDESTAL_BOTTOM_Y, 4);

        const upperDeck = pedestal.root.getObjectByName('pedestal_upper_deck') as THREE.Mesh;
        const lowerTier = pedestal.root.getObjectByName('pedestal_lower_tier') as THREE.Mesh;
        const collar = pedestal.root.getObjectByName('pedestal_shadow_collar') as THREE.Mesh;
        const rim = pedestal.root.getObjectByName('pedestal_luminous_rim') as THREE.Mesh;

        expect(upperDeck).toBeInstanceOf(THREE.Mesh);
        expect(lowerTier).toBeInstanceOf(THREE.Mesh);
        expect(collar).toBeInstanceOf(THREE.Mesh);
        expect(rim).toBeInstanceOf(THREE.Mesh);

        // Original 65fb4140 silhouette: upper cantilevered deck is wider than inset lower tier
        const upperSize = new THREE.Box3().setFromObject(upperDeck).getSize(new THREE.Vector3());
        const lowerSize = new THREE.Box3().setFromObject(lowerTier).getSize(new THREE.Vector3());
        expect(upperSize.x).toBeGreaterThan(lowerSize.x + 0.1);
        expect(upperSize.z).toBeGreaterThan(lowerSize.z + 0.1);
        expect(upperSize.x).toBeCloseTo(
          compiled.boundsMm.width / 1000 + PEDESTAL_DECK_MARGIN_M,
          2
        );
      } finally {
        pedestal.dispose();
      }
    }
  });

  it('restores the pure 1-DC volumetric studio sky / obsidian starry backdrop with 2D auto-hide', () => {
    const backdrop = createAtmosphereBackdrop();
    const mat = backdrop.root.material as THREE.ShaderMaterial;

    try {
      // Night: deep obsidian zenith + subtle starry sky
      const nightSolar = computePhysicalSolarLighting(21.3, 'clear');
      expect(nightSolar.backdropZenithColor.getHex()).toBe(0x05070d);
      backdrop.update(nightSolar, 0, 0, 1, 1, 0);
      expect(backdrop.root.visible).toBe(true);
      expect(Number(mat.uniforms.uNightFactor.value)).toBeGreaterThan(0.8);
      expect(Number(mat.uniforms.uStarStrength.value)).toBeGreaterThan(0.25);

      // Day: clean daylight gallery sky, no stars
      const daySolar = computePhysicalSolarLighting(11.2, 'clear');
      backdrop.update(daySolar, 0, 0, 1, 1, 1);
      expect(backdrop.root.visible).toBe(true);
      expect(Number(mat.uniforms.uNightFactor.value)).toBeLessThan(0.05);
      expect(Number(mat.uniforms.uStarStrength.value)).toBeLessThan(0.01);

      // Sunset: golden directional halo
      const sunsetSolar = computePhysicalSolarLighting(17.6, 'clear');
      backdrop.update(sunsetSolar, 0, 0, 1, 1, 2);
      expect(backdrop.root.visible).toBe(true);
      expect(Number(mat.uniforms.uHaloStrength.value)).toBeGreaterThan(0.4);

      // 2D blueprint mode: completely hidden (0 draw calls)
      backdrop.update(daySolar, 0, 0, 0, 1, 3);
      expect(backdrop.root.visible).toBe(false);
    } finally {
      backdrop.dispose();
    }
  });

  it('silently ignores legacy eevee:set_backdrop_style messages without breaking engine state', () => {
    expect(parseEeveeInboundMessage({ kind: 'eevee:set_backdrop_style', style: 'pure' }).ok).toBe(
      true
    );
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialTheme: 'night',
    });

    const before = engine.getSnapshot();
    expect('backdropStyle' in before).toBe(false);

    expect(() =>
      engine.receiveRawMessage({ kind: 'eevee:set_backdrop_style', style: 'city' })
    ).not.toThrow();

    const after = engine.getSnapshot();
    expect(after.plan.meta.id).toBe(before.plan.meta.id);
    expect(after.theme).toBe('night');
  });
});

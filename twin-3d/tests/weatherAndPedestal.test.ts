import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { mm } from '../src/core/geometryUtils';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { CompiledFloorPlan, StudioTheme, WeatherType } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createSandboxPedestal, PEDESTAL_DECK_MARGIN_M } from '../src/smart/sandboxPedestal3D';
import { createWeatherSystem } from '../src/smart/weatherSystem3D';

const ALL_THEMES: StudioTheme[] = ['night', 'mist', 'sunny', 'sunset'];
const ALL_WEATHERS: WeatherType[] = ['clear', 'cloudy', 'rain', 'snow', 'fog'];

function buildDemoCompiled(): CompiledFloorPlan {
  return compileFloorPlan(DEMO_FLOOR_PLANS[0], {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
}

describe('Sandbox Pedestal 3D & Weather System 3D', () => {
  it('builds a z-fighting-free multi-tier sandbox pedestal with accurate geometry bounds', () => {
    const compiled = buildDemoCompiled();
    const pedestal = createSandboxPedestal(compiled);

    try {
      expect(pedestal.root).toBeInstanceOf(THREE.Group);
      expect(pedestal.root.children.length).toBeGreaterThanOrEqual(5);

      // Flush-seated 3mm into the -0.055m room floor slab (zero air gap, strictly below y=0 floor)
      expect(pedestal.pedestalTopY).toBeLessThanOrEqual(-0.048);
      expect(pedestal.pedestalTopY).toBeGreaterThanOrEqual(-0.06);
      expect(pedestal.pedestalTopY).toBeCloseTo(-0.052, 4);
      expect(pedestal.pedestalBottomY).toBeCloseTo(-0.22, 4);

      const box = new THREE.Box3().setFromObject(pedestal.root);
      expect(box.isEmpty()).toBe(false);
      expect(box.max.y).toBeLessThanOrEqual(-0.048);
      expect(box.min.y).toBeCloseTo(pedestal.pedestalBottomY, 3);

      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      expect(center.x).toBeCloseTo(mm(compiled.boundsMm.centerX), 3);
      expect(center.z).toBeCloseTo(mm(compiled.boundsMm.centerY), 3);
      expect(size.x).toBeCloseTo(mm(compiled.boundsMm.width) + PEDESTAL_DECK_MARGIN_M, 2);
      expect(size.z).toBeCloseTo(mm(compiled.boundsMm.depth) + PEDESTAL_DECK_MARGIN_M, 2);

      // Verify single LineSegments scale markings + North compass exist
      const markings = pedestal.root.getObjectByName('pedestal_scale_markings');
      const compass = pedestal.root.getObjectByName('pedestal_north_compass');
      expect(markings).toBeInstanceOf(THREE.LineSegments);
      expect(compass).toBeInstanceOf(THREE.LineSegments);
    } finally {
      pedestal.dispose();
    }
  });

  it('updates pedestal materials across all StudioTheme × WeatherType combinations and disposes cleanly', () => {
    const compiled = buildDemoCompiled();
    const pedestal = createSandboxPedestal(compiled);

    try {
      const deckMesh = pedestal.root.getObjectByName('pedestal_upper_deck') as THREE.Mesh;
      const rimMesh = pedestal.root.getObjectByName('pedestal_luminous_rim') as THREE.Mesh;
      expect(deckMesh).toBeInstanceOf(THREE.Mesh);
      expect(rimMesh).toBeInstanceOf(THREE.Mesh);
      expect(deckMesh.castShadow).toBe(true);
      expect(deckMesh.receiveShadow).toBe(true);

      const deckMat = deckMesh.material as THREE.MeshStandardMaterial;
      const rimMat = rimMesh.material as THREE.MeshBasicMaterial;

      const themeClearColors: Record<StudioTheme, number> = {} as Record<StudioTheme, number>;
      let time = 0;

      for (const theme of ALL_THEMES) {
        for (const weather of ALL_WEATHERS) {
          time += 0.5;
          pedestal.update(theme, weather, time);
          expect(Number.isFinite(deckMat.roughness)).toBe(true);
          expect(Number.isFinite(deckMat.metalness)).toBe(true);
          expect(Number.isFinite(rimMat.opacity)).toBe(true);
          expect(rimMat.opacity).toBeGreaterThan(0);
        }
        pedestal.update(theme, 'clear', 0);
        themeClearColors[theme] = deckMat.color.getHex();
      }

      // Distinct colors across themes
      expect(new Set(Object.values(themeClearColors)).size).toBe(4);

      // Rain wet-stone sheen: lower roughness & higher metalness
      pedestal.update('night', 'clear', 0);
      const dryRoughness = deckMat.roughness;
      const dryMetalness = deckMat.metalness;
      const dryColor = deckMat.color.clone();

      pedestal.update('night', 'rain', 1.0);
      expect(deckMat.roughness).toBeCloseTo(0.24, 2);
      expect(deckMat.roughness).toBeLessThan(dryRoughness);
      expect(deckMat.metalness).toBeGreaterThan(dryMetalness);

      // Snow frosty pale-blue tint
      pedestal.update('night', 'snow', 2.0);
      expect(deckMat.color.b).toBeGreaterThan(dryColor.b);

      // Breathing rim strip varies with elapsedSec
      pedestal.update('night', 'clear', 0);
      const opA = rimMat.opacity;
      pedestal.update('night', 'clear', Math.PI / (2 * 1.45));
      const opB = rimMat.opacity;
      expect(opA).not.toBeCloseTo(opB, 3);
    } finally {
      pedestal.dispose();
      // Idempotent second dispose call
      pedestal.dispose();
    }
  });

  it('toggles weather sub-layers cleanly across all WeatherType × StudioTheme combinations in Node', () => {
    const compiled = buildDemoCompiled();
    const weatherSys = createWeatherSystem(compiled);

    try {
      expect(typeof document).toBe('undefined');
      expect(weatherSys.root).toBeInstanceOf(THREE.Group);
      expect(weatherSys.root.position.x).toBeCloseTo(mm(compiled.boundsMm.centerX), 4);
      expect(weatherSys.root.position.z).toBeCloseTo(mm(compiled.boundsMm.centerY), 4);

      const starField = weatherSys.root.getObjectByName('star_field')!;
      const cloudLayer = weatherSys.root.getObjectByName('cloud_layer')!;
      const rainLayer = weatherSys.root.getObjectByName('rain_layer')!;
      const snowLayer = weatherSys.root.getObjectByName('snow_layer')!;
      const mistLayer = weatherSys.root.getObjectByName('mist_layer')!;

      expect(starField).toBeDefined();
      expect(cloudLayer).toBeDefined();
      expect(rainLayer).toBeDefined();
      expect(snowLayer).toBeDefined();
      expect(mistLayer).toBeDefined();

      for (const theme of ALL_THEMES) {
        for (const weather of ALL_WEATHERS) {
          const result = weatherSys.update(weather, theme, 0.016, 1.0);
          expect(result.lightningFlash).toBeGreaterThanOrEqual(0);
          expect(result.lightningFlash).toBeLessThanOrEqual(1);

          expect(starField.visible).toBe(weather === 'clear' && theme === 'night');
          expect(cloudLayer.visible).toBe(
            weather === 'cloudy' || weather === 'rain' || weather === 'snow'
          );
          expect(rainLayer.visible).toBe(weather === 'rain');
          expect(snowLayer.visible).toBe(weather === 'snow');
          expect(mistLayer.visible).toBe(weather === 'fog');
        }
      }
    } finally {
      weatherSys.dispose();
    }
  });

  it('animates rain streaks, pedestal ripples, lightning flashes, and snowflakes across frames', () => {
    const compiled = buildDemoCompiled();
    const weatherSys = createWeatherSystem(compiled);

    try {
      // Rain animation check
      weatherSys.update('rain', 'night', 0, 0);
      const rainStreaks = weatherSys.root.getObjectByName('rain_streaks') as THREE.LineSegments;
      const rainPosAttr = rainStreaks.geometry.getAttribute('position') as THREE.BufferAttribute;
      const rainPosBefore = new Float32Array(rainPosAttr.array as Float32Array);

      const ripplesGroup = weatherSys.root.getObjectByName('rain_ripples') as THREE.Group;
      expect(ripplesGroup.children.length).toBe(14);
      const firstRipple = ripplesGroup.children[0] as THREE.Mesh;
      expect(firstRipple.position.y).toBeCloseTo(-0.049, 4);
      const rippleScaleBefore = firstRipple.scale.x;

      weatherSys.update('rain', 'night', 0.05, 0.05);
      const rainPosAfter = rainPosAttr.array as Float32Array;
      let movedRainVerts = 0;
      for (let i = 1; i < rainPosBefore.length; i += 3) {
        if (Math.abs(rainPosAfter[i] - rainPosBefore[i]) > 1e-4) {
          movedRainVerts++;
        }
      }
      expect(movedRainVerts).toBe(rainPosBefore.length / 3);
      expect(firstRipple.scale.x).not.toBeCloseTo(rippleScaleBefore, 4);

      // Lightning flash fires in rain window and stays 0 outside rain
      const noFlashClear = weatherSys.update('clear', 'night', 0.016, 8.28);
      expect(noFlashClear.lightningFlash).toBe(0);
      const rainFlash = weatherSys.update('rain', 'night', 0.016, 8.28);
      expect(rainFlash.lightningFlash).toBeGreaterThan(0.5);
      expect(rainFlash.lightningFlash).toBeLessThanOrEqual(1);

      // Snow animation check
      weatherSys.update('snow', 'sunny', 0, 0);
      const snowPoints = weatherSys.root.getObjectByName('snow_layer') as THREE.Points;
      const snowPosAttr = snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const snowPosBefore = new Float32Array(snowPosAttr.array as Float32Array);

      weatherSys.update('snow', 'sunny', 0.1, 0.5);
      const snowPosAfter = snowPosAttr.array as Float32Array;
      let movedSnowVerts = 0;
      for (let i = 0; i < snowPosBefore.length; i += 3) {
        if (
          Math.abs(snowPosAfter[i] - snowPosBefore[i]) > 1e-4 ||
          Math.abs(snowPosAfter[i + 1] - snowPosBefore[i + 1]) > 1e-4
        ) {
          movedSnowVerts++;
        }
      }
      expect(movedSnowVerts).toBe(snowPosBefore.length / 3);
    } finally {
      weatherSys.dispose();
    }
  });

  it('configures and maintains scene.fog per weather/theme and clears owned fog on dispose', () => {
    const compiled = buildDemoCompiled();
    const weatherSys = createWeatherSystem(compiled);
    const scene = new THREE.Scene();

    weatherSys.update('clear', 'night', 0, 0, scene);
    expect(scene.fog).toBeInstanceOf(THREE.FogExp2);
    const clearNightDensity = (scene.fog as THREE.FogExp2).density;
    expect(clearNightDensity).toBeCloseTo(0.003, 4);
    expect((scene.fog as THREE.FogExp2).color.getHex()).toBe(0x0a0b0f);

    weatherSys.update('clear', 'mist', 0, 0.5, scene);
    expect((scene.fog as THREE.FogExp2).density).toBeCloseTo(0.009, 4);
    expect((scene.fog as THREE.FogExp2).color.getHex()).toBe(0x7c818a);

    weatherSys.update('cloudy', 'sunny', 0, 1.0, scene);
    expect((scene.fog as THREE.FogExp2).density).toBeCloseTo(0.007, 4);
    expect((scene.fog as THREE.FogExp2).color.getHex()).toBe(0x7b96b2);

    weatherSys.update('rain', 'sunset', 0, 1.5, scene);
    expect((scene.fog as THREE.FogExp2).density).toBeCloseTo(0.011, 4);
    expect((scene.fog as THREE.FogExp2).color.getHex()).toBe(0x6c4f33);

    weatherSys.update('fog', 'mist', 0, 2.0, scene);
    expect((scene.fog as THREE.FogExp2).density).toBeCloseTo(0.022, 4);

    weatherSys.dispose();
    expect(scene.fog).toBeNull();
    // Idempotent second dispose
    weatherSys.dispose();
  });
});

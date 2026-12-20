import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSceneInteractionFxOverlay, deriveRefinedInteractionColors } from '../src/assets/poweredEffectsLifecycle';
import { buildOpticalFx } from '../src/assets/poweredEffectsOptics';
import {
  sampleWifiWaveCadence,
  WIFI_FIELD_BREATH_PERIOD_SEC,
  WIFI_LED_BREATH_PERIOD_SEC,
  WIFI_WAVE_CYCLE_SEC,
  WIFI_WAVE_EMIT_PERIOD_SEC,
  WIFI_WAVE_RING_COUNT,
  wifiRadiusM,
} from '../src/assets/poweredEffectsWifiCoverage';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { applyEeveeCommand } from '../src/smart/eeveeBridge';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

const registry = { getAsset: getAssetDefinition, getPreset: getZonePreset };
const reference = compileFloorPlan(DEMO_FLOOR_PLANS[0], registry);

const meshesOf = (root: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
  return out;
};

describe('#552 origin-centred Wi-Fi waves, ghost-lock removal and refined click FX', () => {
  it('draws every AP / router as one disc centred on its own emitter, sized by its coverage radius, and clears to zero when off', () => {
    const fx = createSmartEffectsController(reference);
    const state = deriveSmartHomeState(reference, 'home');
    try {
      fx.update(state, 0.016, 1.3, 'night', new Set(), undefined, true);
      fx.root.updateWorldMatrix(true, true);
      const wifiGroup = fx.root.getObjectByName('fx_wifi_coverage')!;
      const sources = reference.resolvedItems.filter((i) => i.asset.id.startsWith('wifi_'));
      expect(wifiGroup.children).toHaveLength(sources.length);
      const centre = new THREE.Vector3();
      sources.forEach((item, idx) => {
        const discs = meshesOf(wifiGroup.children[idx]);
        expect(discs).toHaveLength(1);
        const mat = discs[0].material as THREE.ShaderMaterial;
        expect(mat.userData.fxShaderKind).toBe('wifi_origin_wave');
        expect(mat.uniforms.uRadius.value).toBeCloseTo(wifiRadiusM(item), 5);
        expect(mat.uniforms.uTime.value).toBeCloseTo(1.3, 5);
        // The disc origin (vertex 0) is the emitter: within the device footprint horizontally
        centre.fromBufferAttribute(discs[0].geometry.getAttribute('position'), 0).applyMatrix4(discs[0].matrixWorld);
        const horiz = Math.hypot(centre.x - item.xMm / 1000, centre.z - item.yMm / 1000);
        expect(horiz).toBeLessThan(Math.max(item.size.width, item.size.depth) / 1000 + 0.02);
        // Issue #778: projected cleanly to floor-hugging plane (~55mm above its room floor) so waves never float mid-air slicing through walls
        const roomFloorM = (reference.spec.rooms.find((r) => r.id === item.spec.roomId)?.floorElevationMm ?? 0) / 1000;
        expect(centre.y - roomFloorM).toBeGreaterThanOrEqual(0.03);
        expect(centre.y - roomFloorM).toBeLessThan(0.1);
        // Disc spans a full revolution of angles around the emitter (complete circles, no 178° fan)
        const pos = discs[0].geometry.getAttribute('position');
        const quadrants = new Set<number>();
        for (let i = 1; i < pos.count; i++) {
          const x = pos.getX(i), z = pos.getZ(i);
          if (Math.hypot(x, z) > 1e-3) quadrants.add(Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 4) % 4);
        }
        expect(quadrants.size).toBe(4);
      });

      fx.update(state, 0.016, 1.5, 'night', new Set(), undefined, false);
      expect(wifiGroup.visible).toBe(false);
      expect(meshesOf(wifiGroup)).toHaveLength(0);
    } finally {
      fx.dispose();
    }
  });

  it('slows concentric Wi-Fi wave emission to 4.0s per ring (12.0s cycle) and synchronizes harmonic LED / field breathing (#752)', () => {
    // 1. Exported cadence constants enforce 4.0s emission interval (0.25 Hz), 12.0s cycle, and harmonic 8.0s LED / 12.0s field breath
    expect(WIFI_WAVE_EMIT_PERIOD_SEC).toBeCloseTo(4.0, 6);
    expect(WIFI_WAVE_CYCLE_SEC).toBeCloseTo(12.0, 6);
    expect(WIFI_WAVE_CYCLE_SEC / WIFI_WAVE_RING_COUNT).toBeCloseTo(4.0, 6);
    expect(WIFI_LED_BREATH_PERIOD_SEC).toBeCloseTo(8.0, 6);
    expect(WIFI_LED_BREATH_PERIOD_SEC / WIFI_WAVE_EMIT_PERIOD_SEC).toBeCloseTo(2.0, 6);
    expect(WIFI_FIELD_BREATH_PERIOD_SEC).toBeCloseTo(12.0, 6);
    expect(WIFI_FIELD_BREATH_PERIOD_SEC).toBeCloseTo(WIFI_WAVE_CYCLE_SEC, 6);

    // 2. Time-series verification: ring progress wraps cleanly every 4.0s (emitPhase repeats at t + 4.0s)
    const t0 = sampleWifiWaveCadence(0.25, 0.13);
    const t1 = sampleWifiWaveCadence(4.25, 0.13);
    expect(t1.emitPhase).toBeCloseTo(t0.emitPhase, 6);
    // Explicit t=0 / t=2.0 / t=4.0 cadence consistency: t=0 and t=4.0 share emitPhase=0, while t=2.0 is exact half-beat (0.5)
    const at0 = sampleWifiWaveCadence(0.0, 0);
    const at200 = sampleWifiWaveCadence(2.0, 0);
    const at400 = sampleWifiWaveCadence(4.0, 0);
    expect(at0.emitPhase).toBeCloseTo(0, 6);
    expect(at200.emitPhase).toBeCloseTo(0.5, 6);
    expect(at400.emitPhase).toBeCloseTo(at0.emitPhase, 6);
    // At t = 0.0 (phase = 0), slot 0 launches at 0.0; at t = 2.0 each ring advances by 1/6 cycle; at t = 4.0/8.0/12.0 slots launch sequentially
    expect(at0.ringProgress[0]).toBeCloseTo(0, 6);
    expect(at200.ringProgress[0]).toBeCloseTo(1 / 6, 6);
    expect(at200.ringProgress[1]).toBeCloseTo(0.5, 6);
    expect(at200.ringProgress[2]).toBeCloseTo(5 / 6, 6);
    expect(at400.ringProgress[2]).toBeCloseTo(0, 6);
    expect(sampleWifiWaveCadence(8.0, 0).ringProgress[1]).toBeCloseTo(0, 6);
    expect(sampleWifiWaveCadence(12.0, 0).ringProgress[0]).toBeCloseTo(0, 6);

    // 3. Live shader material & hardware LED / field opacity cadence on compiled floorplan
    const fx = createSmartEffectsController(reference);
    const state = deriveSmartHomeState(reference, 'home');
    try {
      fx.update(state, 0.016, 0, 'night', new Set(), undefined, true);
      const wifiGroup = fx.root.getObjectByName('fx_wifi_coverage')!;
      const firstDisc = meshesOf(wifiGroup.children[0])[0];
      const mat = firstDisc.material as THREE.ShaderMaterial;
      const batchedDisc = fx.root.getObjectByName('fx_wifi_origin_waves_batched') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      expect(batchedDisc).toBeDefined();
      for (const shaderSrc of [mat.fragmentShader, batchedDisc.material.fragmentShader]) {
        // Removes old faster frequencies (0.85 Hz, 2.3 rad/s, 1.0 Hz, old 2.5s=0.400000 Hz) while retaining #552 origin core
        expect(shaderSrc).not.toContain('uTime*.85');
        expect(shaderSrc).not.toContain('uTime*2.3');
        expect(shaderSrc).not.toContain('uTime*1.000000');
        expect(shaderSrc).not.toContain('uTime*0.400000');
        expect(shaderSrc).toContain('exp(-r*r*240.)');
        expect(shaderSrc).toContain(`uTime*${(1 / WIFI_WAVE_CYCLE_SEC).toFixed(6)}`);
        expect(shaderSrc).toContain(`uTime*${(1 / WIFI_WAVE_EMIT_PERIOD_SEC).toFixed(6)}`);
        expect(shaderSrc).toContain(`uTime*${((Math.PI * 2) / WIFI_LED_BREATH_PERIOD_SEC).toFixed(6)}`);
      }
      expect(batchedDisc.material.fragmentShader).toContain(`uTime*${((Math.PI * 2) / WIFI_FIELD_BREATH_PERIOD_SEC).toFixed(6)}`);

      // Hardware LED opacity repeats every WIFI_LED_BREATH_PERIOD_SEC (8.0s)
      const ledGroup = fx.root.getObjectByName('fx_wifi_hardware_leds')!;
      const ledMesh = meshesOf(ledGroup)[0];
      const ledMat = ledMesh.material as THREE.MeshBasicMaterial;
      const ledPeakT = WIFI_LED_BREATH_PERIOD_SEC / 4;
      fx.update(state, 0.016, ledPeakT, 'night', new Set(), undefined, true);
      const opAtPeak = ledMat.opacity;
      fx.update(state, 0.016, ledPeakT + WIFI_LED_BREATH_PERIOD_SEC / 2, 'night', new Set(), undefined, true);
      const opAtTrough = ledMat.opacity;
      fx.update(state, 0.016, ledPeakT + WIFI_LED_BREATH_PERIOD_SEC, 'night', new Set(), undefined, true);
      const opAtFull = ledMat.opacity;
      expect(Math.abs(opAtTrough - opAtPeak)).toBeGreaterThan(0.01);
      expect(opAtFull).toBeCloseTo(opAtPeak, 5);

      // Underlying field veil opacity repeats every WIFI_FIELD_BREATH_PERIOD_SEC (12.0s)
      const fieldPeakT = WIFI_FIELD_BREATH_PERIOD_SEC / 4;
      fx.update(state, 0.016, fieldPeakT, 'night', new Set(), undefined, true);
      const fieldAtPeak = mat.uniforms.uFieldOpacity.value as number;
      fx.update(state, 0.016, fieldPeakT + WIFI_FIELD_BREATH_PERIOD_SEC / 2, 'night', new Set(), undefined, true);
      const fieldAtTrough = mat.uniforms.uFieldOpacity.value as number;
      fx.update(state, 0.016, fieldPeakT + WIFI_FIELD_BREATH_PERIOD_SEC, 'night', new Set(), undefined, true);
      const fieldAtFull = mat.uniforms.uFieldOpacity.value as number;
      expect(Math.abs(fieldAtTrough - fieldAtPeak)).toBeGreaterThan(0.005);
      expect(fieldAtFull).toBeCloseTo(fieldAtPeak, 5);
    } finally {
      fx.dispose();
    }
  });

  it('wifi optical rings are omnidirectional concentric circles on an almost flat front with 4.0s (0.25 Hz) origin cadence while keeping smart_speaker acoustic unchanged (#752)', () => {
    const asset = getAssetDefinition('wifi_ac_router')!;
    const parent = new THREE.Group();
    const w = asset.defaultSize.width / 1000, h = asset.defaultSize.height / 1000, d = asset.defaultSize.depth / 1000;
    const optics = buildOpticalFx('wifi_ac_router', parent, { w, h, d, minY: 0, maxY: h, centerY: h / 2, minZ: -d / 2, maxZ: d / 2, centerZ: 0 });
    const spkAsset = getAssetDefinition('smart_speaker')!;
    const spkParent = new THREE.Group();
    const sw = spkAsset.defaultSize.width / 1000, sh = spkAsset.defaultSize.height / 1000, sd = spkAsset.defaultSize.depth / 1000;
    const spkOptics = buildOpticalFx('smart_speaker', spkParent, { w: sw, h: sh, d: sd, minY: 0, maxY: sh, centerY: sh / 2, minZ: -sd / 2, maxZ: sd / 2, centerZ: 0 });
    try {
      const arcs = parent.getObjectByName('fx_wifi_signal_arcs') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      expect(arcs).toBeDefined();
      arcs.geometry.computeBoundingBox();
      const bb = arcs.geometry.boundingBox!;
      const radius = bb.max.x;
      // Bowed rise is at most ~15% of radius (was 82%: arcs floated on a deep bowl)
      expect(bb.max.z - bb.min.z).toBeLessThan(radius * 0.15);
      expect(arcs.material.uniforms.uAcoustic.value).toBe(0);
      expect(arcs.material.fragmentShader).not.toContain('cos(a+.25)');
      expect(arcs.material.fragmentShader).not.toContain('uTime*.85');
      expect(arcs.material.fragmentShader).not.toContain('uTime*2.3');
      expect(arcs.material.fragmentShader).toContain('mix(.25,.39,sound)');
      expect(arcs.material.fragmentShader).toContain('beat=fract(uTime*.25)');
      expect(arcs.material.fragmentShader).toContain('sin(uTime*1.5707963)');
      expect(arcs.material.fragmentShader).toContain('origin');

      // smart_speaker (uAcoustic == 1) retains exact 0.39 acoustic speed and (1.-sound) excludes origin beat
      const soundwave = spkParent.getObjectByName('fx_speaker_soundwave') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      expect(soundwave).toBeDefined();
      expect(soundwave.material.uniforms.uAcoustic.value).toBe(1);
      expect(soundwave.material.fragmentShader).toContain('mix(.25,.39,sound)');
      expect(soundwave.material.fragmentShader).toContain('origin=(1.-sound)*');
    } finally {
      optics.dispose();
      spkOptics.dispose();
    }
  });

  it('removes the floating black lock body / hit box from the security layer and keeps only a hidden-by-default threshold glow', () => {
    const fx = createSmartEffectsController(reference);
    const home = deriveSmartHomeState(reference, 'home');
    const lock = home.security.locks[0]!;
    try {
      fx.update(home, 0.016, 1, 'night', new Set());
      const rig = fx.getDeviceObject('lock', lock.id)!;
      expect(rig).not.toBeNull();
      const meshes = meshesOf(rig);
      // Only the two floor glow rings remain: no standard-material escutcheon, no invisible hit box, no LED slit
      expect(meshes).toHaveLength(2);
      for (const mesh of meshes) {
        expect(mesh.material).toBeInstanceOf(THREE.MeshBasicMaterial);
        expect(mesh.geometry).toBeInstanceOf(THREE.RingGeometry);
        expect(mesh.raycast).not.toBe(THREE.Mesh.prototype.raycast);
        expect(mesh.visible).toBe(false);
      }
      // Rig sits on the threshold floor, never at handle height in the open doorway
      rig.updateWorldMatrix(true, true);
      const worldY = new THREE.Vector3().setFromMatrixPosition(meshes[0].matrixWorld).y;
      expect(worldY).toBeLessThan(0.05);

      const unlocked = applyEeveeCommand(home, { type: 'security.lock', id: lock.id, locked: false }, reference);
      let peak = 0;
      for (let i = 0; i < 60; i++) {
        fx.update(unlocked, 0.016, 1 + i * 0.016, 'night', new Set());
        peak = Math.max(peak, ...meshes.map((m) => (m.material as THREE.MeshBasicMaterial).opacity));
        if (i === 0) expect(peak).toBeLessThan(0.2);
      }
      expect(meshes[0].visible).toBe(true);
      expect(peak).toBeGreaterThan(0.2);
      expect(peak).toBeLessThanOrEqual(0.62);

      for (let i = 0; i < 240; i++) fx.update(home, 0.016, 3 + i * 0.016, 'night', new Set());
      expect(meshes.every((m) => !m.visible)).toBe(true);
    } finally {
      fx.dispose();
    }
  });

  it('click / hover / selected overlay uses hairline low-saturation rings and a soft, jump-free pulse', () => {
    const accent = new THREE.Color(0x38d9ff);
    const refined = deriveRefinedInteractionColors(0x38d9ff);
    const hsl = { h: 0, s: 0, l: 0 };
    const accentS = accent.getHSL(hsl).s;
    expect(refined.halo.getHSL(hsl).s).toBeLessThan(accentS * 0.75);
    const warmHalo = deriveRefinedInteractionColors(0xfbbf24).halo.getHSL(hsl);
    expect(warmHalo.h).toBeGreaterThan(0.05);
    expect(warmHalo.h).toBeLessThan(0.17);

    const scene = new THREE.Scene();
    const overlay = createSceneInteractionFxOverlay(scene);
    const host = new THREE.Group();
    host.userData = { selectableType: 'item', itemId: 'demo_router' };
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.1), new THREE.MeshBasicMaterial());
    body.position.y = 0.9;
    host.add(body);
    scene.add(host);
    try {
      overlay.setSelectedTarget(host, 0x38d9ff);
      overlay.update(0.016, 0.5);
      const anchor = overlay.root.getObjectByName('scene_selected_anchor_ring') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      const u = anchor.material.uniforms;
      expect(u.uThickness1.value).toBeLessThanOrEqual(0.005);
      expect(u.uThickness2.value).toBeLessThanOrEqual(0.005);
      expect(u.uRadius2.value).toBeGreaterThan(0.01);
      expect(u.uTickCount.value).toBeGreaterThanOrEqual(24);
      expect(u.uIntensity.value).toBeLessThanOrEqual(1.1);
      // Ring encloses the footprint instead of hiding under the device
      expect(anchor.scale.x * u.uRadius1.value * 0.5).toBeGreaterThan(0.14);

      overlay.triggerClickPulse(host, 0x38d9ff);
      const pulseLines: THREE.LineBasicMaterial[] = [];
      overlay.root.traverse((o) => {
        if (o instanceof THREE.LineSegments && o.parent?.name === '' && o.parent !== overlay.root) pulseLines.push(o.material as THREE.LineBasicMaterial);
      });
      expect(pulseLines.length).toBeGreaterThan(0);
      expect(pulseLines.every((m) => m.opacity === 0)).toBe(true);
      let peakFlash = 0;
      let peakBounce = 0;
      for (let i = 0; i < 40 && overlay.getActivePulseCount() > 0; i++) {
        overlay.update(0.016, 0.6 + i * 0.016);
        peakFlash = Math.max(peakFlash, ...pulseLines.map((m) => m.opacity));
        peakBounce = Math.max(peakBounce, Math.abs(host.scale.x - 1));
      }
      expect(peakFlash).toBeGreaterThan(0.05);
      expect(peakFlash).toBeLessThanOrEqual(0.4);
      expect(peakBounce).toBeGreaterThan(0.001);
      expect(peakBounce).toBeLessThan(0.015);
    } finally {
      overlay.dispose();
      body.geometry.dispose();
      (body.material as THREE.Material).dispose();
    }
  });
});

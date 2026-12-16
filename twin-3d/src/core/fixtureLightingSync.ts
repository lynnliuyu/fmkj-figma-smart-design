import * as THREE from 'three';
import type { StudioTheme } from './types';

export interface FixtureDiffuserEntry {
  itemId: string;
  roomId: string;
  material: THREE.MeshStandardMaterial;
  preserveOpaqueWarmGlow?: boolean;
}

export interface FixtureLightState {
  roomId: string;
  on: boolean;
  brightness: number;
  kelvin: number;
}

export interface FixtureSyncSnapshot {
  lights: ReadonlyArray<FixtureLightState>;
  theme: StudioTheme;
  mepHighlight: boolean;
}

const fixtureKelvinToHex = (k: number) => (k <= 2900 ? 0xffcf92 : k <= 3900 ? 0xffe6c2 : 0xf7f6f2);

/** Apply smart-home light states (home / cinema / away) to both procedural diffusers and preserve GLB Warm_Glow layers. */
export function applyFixtureDiffuserStates(
  fixtureDiffusers: ReadonlyArray<FixtureDiffuserEntry>,
  roomAccum: Map<string, { count: number; sumB: number; sumK: number }>,
  lights: ReadonlyArray<FixtureLightState>,
  theme: StudioTheme,
  mepHighlight: boolean
): void {
  roomAccum.clear();
  for (const l of lights) {
    if (!l.on) continue;
    let acc = roomAccum.get(l.roomId);
    if (!acc) roomAccum.set(l.roomId, (acc = { count: 0, sumB: 0, sumK: 0 }));
    acc.count += 1;
    acc.sumB += Math.max(10, Math.min(100, l.brightness));
    acc.sumK += l.kelvin;
  }

  const isNight = theme === 'night';
  const themeGain = isNight ? 0.78 : theme === 'sunset' ? 0.56 : 0.32;
  const warmGlowGain = isNight ? 1.15 : theme === 'sunset' ? 0.85 : 0.55;

  for (const entry of fixtureDiffusers) {
    const mat = entry.material;
    if (entry.preserveOpaqueWarmGlow) {
      mat.transparent = false;
      mat.opacity = 1.0;
      if (mepHighlight) {
        mat.color.setHex(0x38bdf8);
        mat.emissive.setHex(0x0284c7);
        mat.emissiveIntensity = 0.85;
        continue;
      }
      const stats = roomAccum.get(entry.roomId);
      if (stats && stats.count > 0) {
        const factor = stats.sumB / stats.count / 100;
        const kHex = fixtureKelvinToHex(stats.sumK / stats.count);
        mat.color.setHex(0xfff1dc);
        mat.emissive.setHex(kHex);
        mat.emissiveIntensity = (0.38 + 1.12 * factor) * warmGlowGain;
      } else {
        mat.color.setHex(isNight ? 0xd2ccc2 : 0xeae5dc);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }
      continue;
    }

    if (mepHighlight) {
      mat.color.setHex(0x38bdf8);
      mat.emissive.setHex(0x0284c7);
      mat.emissiveIntensity = 0.68;
      mat.opacity = 0.85;
      continue;
    }
    const stats = roomAccum.get(entry.roomId);
    if (stats && stats.count > 0) {
      const factor = stats.sumB / stats.count / 100;
      const kHex = fixtureKelvinToHex(stats.sumK / stats.count);
      mat.color.setHex(kHex);
      mat.emissive.setHex(kHex);
      mat.emissiveIntensity = (0.3 + 0.58 * factor) * themeGain;
      mat.opacity = 0.56 + 0.2 * factor;
    } else {
      mat.color.setHex(isNight ? 0xb4b6bc : 0xdadce0);
      mat.emissive.setHex(0x000000);
      mat.emissiveIntensity = 0;
      mat.opacity = isNight ? 0.34 : 0.42;
    }
  }
}

/** Replace stale procedural diffuser entries for `itemId` and bind any Warm_Glow diffuser layers from a preserve GLB. */
export function rebindGlbWarmGlowDiffusers(
  fixtureDiffusers: FixtureDiffuserEntry[],
  itemId: string,
  roomId: string,
  glbGroup: THREE.Object3D
): boolean {
  for (let i = fixtureDiffusers.length - 1; i >= 0; i--) {
    if (fixtureDiffusers[i].itemId === itemId) {
      fixtureDiffusers[i].material.dispose();
      fixtureDiffusers.splice(i, 1);
    }
  }
  let bound = false;
  glbGroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial && m.userData?.isWarmGlowDiffuser === true) {
        fixtureDiffusers.push({ itemId, roomId, material: m, preserveOpaqueWarmGlow: true });
        bound = true;
      }
    }
  });
  return bound;
}

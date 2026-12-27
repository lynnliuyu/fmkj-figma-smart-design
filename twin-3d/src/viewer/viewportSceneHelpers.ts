import type React from 'react';
import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getPoweredFxSpec, type SceneInteractionHostTarget } from '../assets/poweredEffects';
import { disposeObjectGeometries } from '../core/geometryUtils';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { SelectedSmartDevice, SmartEffectsController } from '../smart/smartEffects3D';
import type { SavedOrbitControlsInteractionState } from './reelDirector';
import { collectItemHostTargets } from './viewportHeroFraming';

export function disposeSubsystemRef<T extends { root: THREE.Object3D; dispose: () => void }>(
  scene: THREE.Scene | null,
  ref: React.MutableRefObject<T | null>,
): void {
  const inst = ref.current;
  if (!inst) return;
  scene?.remove(inst.root);
  inst.dispose();
  ref.current = null;
}

export function disposeBuiltRef(
  scene: THREE.Scene | null,
  ref: React.MutableRefObject<BuiltThreeFloorPlan | null>,
): void {
  const built = ref.current;
  if (!built) return;
  scene?.remove(built.root);
  built.disposeDynamicMaterials();
  disposeObjectGeometries(built.root);
  ref.current = null;
}

export function clearTimerRef(ref: React.MutableRefObject<number>): void {
  if (ref.current) {
    window.clearTimeout(ref.current);
    ref.current = 0;
  }
}

export function snapCameraPose(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  pos: THREE.Vector3,
  target: THREE.Vector3,
  fov: number,
  lookAtNow = false,
): void {
  camera.position.copy(pos);
  controls.target.copy(target);
  if (Math.abs(camera.fov - fov) > 1e-3) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  if (lookAtNow) {
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
  }
}

export function applyOrbitRotate(
  controls: OrbitControls,
  allowRot: boolean,
  directorLocked: boolean,
  savedState: SavedOrbitControlsInteractionState | null,
): void {
  if (!directorLocked) {
    controls.enableRotate = allowRot;
    controls.mouseButtons.LEFT = allowRot ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  } else if (savedState) {
    savedState.enableRotate = allowRot;
  }
}

export function resolveInitialHeroTranslucentFactor(
  embedHero: boolean,
  liveHeroProgress: number | null,
  translucentMode: boolean,
): number {
  if (embedHero && liveHeroProgress !== null && liveHeroProgress < 0.38) return 0;
  return translucentMode ? 1 : 0;
}

export function resolveSelectedTargetHighlight(
  selectedItemId: string | null,
  selectedSmartDevice: SelectedSmartDevice | null,
  built: BuiltThreeFloorPlan,
  smartEffects: SmartEffectsController | null,
): { targetObj: SceneInteractionHostTarget; accentColor: number } {
  if (selectedItemId) {
    const entry = built.itemGroups.get(selectedItemId);
    const targetObj = collectItemHostTargets(built, selectedItemId);
    const accentColor = entry
      ? (entry.resolved.asset.poweredFx ?? getPoweredFxSpec(entry.resolved.asset.id))?.accentColor ?? 0x38d9ff
      : 0x38d9ff;
    return { targetObj, accentColor };
  }
  if (selectedSmartDevice && smartEffects) {
    const { kind, entityId, segmentName, itemId } = selectedSmartDevice;
    if (kind === 'garage_door') {
      const targetObj = built.architecture.group.getObjectByName(`opening_pivot_${entityId.replace(/^garage_door_/, '')}`) ?? null;
      return { targetObj, accentColor: 0x22e5a8 };
    }
    if (kind === 'lock') {
      const itemEntry = itemId ? built.itemGroups.get(itemId) : null;
      const itemHost = itemEntry && itemEntry.resolved.spec.params?.eeveeBoundToEntryDoor !== true ? itemEntry.group : null;
      const doorPivot = built.architecture.group.getObjectByName(`opening_pivot_${entityId.replace(/^lock_/, '')}`) ?? null;
      const targetObj = itemHost ?? doorPivot ?? smartEffects.getDeviceObject(kind, entityId, segmentName);
      return { targetObj, accentColor: 0x22e5a8 };
    }
    const targetObj = smartEffects.getDeviceObject(kind, entityId, segmentName);
    const accentColor = kind === 'curtain' || kind === 'light_strip' || kind === 'no_main_light'
      ? 0xf5c77e
      : kind === 'floor_heating'
        ? 0xfb923c
        : kind === 'camera' || kind === 'contact'
          ? 0x22e5a8
          : 0x38d9ff;
    return { targetObj, accentColor };
  }
  return { targetObj: null, accentColor: 0x38d9ff };
}

export function buildClosedDoorOverridesMap(
  ...overrideMaps: ReadonlyArray<ReadonlyMap<string, number> | undefined>
): Map<string, number> {
  const closed = new Map<string, number>();
  for (const map of overrideMaps) {
    if (!map) continue;
    for (const openingId of map.keys()) closed.set(openingId, 0);
  }
  return closed;
}

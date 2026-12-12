import * as THREE from 'three';
import {
  getPoweredFxSpec,
  type PoweredResidenceFxController,
  type SceneInteractionHostTarget,
} from '../assets/poweredEffects';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { ResolvedItem } from '../core/types';
import type {
  SelectedSmartDevice,
  SmartEffectsController,
  SmartInteractiveKind,
} from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import { collectItemHostTargets } from './viewportHeroFraming';

export type RaycastPickTarget =
  | { kind: 'item'; resolved: ResolvedItem }
  | { kind: 'smart_device'; device: SelectedSmartDevice };

export interface PickTargetMeta {
  hostObj: SceneInteractionHostTarget;
  accentColor: number;
  title: string;
  hint: string;
}

const AMBIENT_FALLBACK_KINDS = new Set<SmartInteractiveKind>([
  'light_strip',
  'no_main_light',
  'floor_heating',
  'hazard',
]);

export function resolveViewportRaycastTarget(params: {
  clientX: number;
  clientY: number;
  domElement: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  raycaster: THREE.Raycaster;
  pointerNdc: THREE.Vector2;
  pickablesBuf: THREE.Object3D[];
  built: BuiltThreeFloorPlan | null;
  smartFx: SmartEffectsController | null;
  poweredResFx: PoweredResidenceFxController | null;
  smartState: SmartHomeState;
}): RaycastPickTarget | null {
  const {
    clientX, clientY, domElement, camera, raycaster, pointerNdc,
    pickablesBuf, built, smartFx, poweredResFx, smartState,
  } = params;
  const rect = domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  pointerNdc.set(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(pointerNdc, camera);

  pickablesBuf.length = 0;
  if (smartFx) {
    const list = smartFx.getInteractivePickables();
    for (let i = 0; i < list.length; i++) pickablesBuf.push(list[i]);
  }
  if (built) {
    const openList = built.getOpeningPickables();
    for (let i = 0; i < openList.length; i++) pickablesBuf.push(openList[i]);
    const linkedVehicles = smartState.vehicles;
    for (const { group, resolved } of built.itemGroups.values()) {
      const isLinkedVehicle =
        resolved.asset.id === 'car_sedan' &&
        linkedVehicles.some((v) => v.itemId === resolved.spec.id);
      if (group.visible && (group.userData?.interactiveDevice === true || isLinkedVehicle)) {
        pickablesBuf.push(group);
      }
    }
  }
  if (poweredResFx && poweredResFx.root.visible) pickablesBuf.push(poweredResFx.root);

  const hits = raycaster.intersectObjects(pickablesBuf, true);
  let ambientFallback: RaycastPickTarget | null = null;

  for (const hit of hits) {
    if (!(hit.object instanceof THREE.Mesh)) continue;
    let cur: THREE.Object3D | null = hit.object;
    while (cur) {
      if (cur.userData?.selectableType === 'smart_device' && cur.userData.entityId) {
        const dev: SelectedSmartDevice = {
          kind: cur.userData.deviceKind as SmartInteractiveKind,
          entityId: cur.userData.entityId as string,
          segmentName: cur.userData.segmentName as string | undefined,
          itemId: cur.userData.itemId as string | undefined,
        };
        if (AMBIENT_FALLBACK_KINDS.has(dev.kind)) {
          if (!ambientFallback) ambientFallback = { kind: 'smart_device', device: dev };
          break;
        }
        return { kind: 'smart_device', device: dev };
      }
      if (cur.userData?.selectableType === 'item' && cur.userData.itemId && built) {
        const entry = built.itemGroups.get(cur.userData.itemId as string);
        const isLinkedVehicle =
          entry?.resolved.asset.id === 'car_sedan' &&
          smartState.vehicles.some((v) => v.itemId === entry.resolved.spec.id);
        if (entry && entry.group.visible && (cur.userData.interactiveDevice === true || isLinkedVehicle)) {
          return { kind: 'item', resolved: entry.resolved };
        }
      }
      cur = cur.parent;
    }
  }
  return ambientFallback;
}

export function resolvePickTargetMeta(
  target: RaycastPickTarget,
  built: BuiltThreeFloorPlan | null,
  smartFx: SmartEffectsController | null,
  curSmart: SmartHomeState
): PickTargetMeta {
  if (target.kind === 'item') {
    const hostObj = collectItemHostTargets(built, target.resolved.spec.id);
    const fallbackTitle = target.resolved.spec.label || target.resolved.asset.nameZh;
    if (target.resolved.asset.id === 'car_sedan') {
      const veh = curSmart.vehicles.find((v) => v.itemId === target.resolved.spec.id);
      return { hostObj, accentColor: 0x22e5a8, title: veh?.name ?? fallbackTitle, hint: '点击打开 3D 车家特写与充能联动' };
    }
    const fxSpec = target.resolved.asset.poweredFx ?? getPoweredFxSpec(target.resolved.asset.id);
    return { hostObj, accentColor: fxSpec?.accentColor ?? 0x38bdf8, title: fallbackTitle, hint: fxSpec?.actionHintZh ?? '点击切换设备状态' };
  }

  const { kind, entityId, itemId } = target.device;
  const opId = entityId.replace(/^(lock|contact|curtain)_/, '');
  const hostObj =
    (itemId ? built?.itemGroups.get(itemId)?.group : null) ??
    built?.architecture.group.getObjectByName(`opening_pivot_${opId}`) ??
    smartFx?.getDeviceObject(kind, entityId) ??
    null;
  const mk = (accentColor: number, title: string, hint: string): PickTargetMeta => ({ hostObj, accentColor, title, hint });

  if (kind === 'curtain') {
    const c = curSmart.curtains.find((x) => x.id === entityId || x.openingId === entityId);
    return mk(0xfbbf24, c?.name ?? '电动窗帘', c && c.openPercent > 50 ? '点击静音合拢窗帘' : '点击平滑拉开窗帘');
  }
  if (kind === 'lock') {
    const l = curSmart.security.locks.find((x) => x.id === entityId) ?? curSmart.security.locks[0];
    return mk(0x34d399, l?.name ?? '智能入户门锁', l?.locked ? '点击开锁并推开入户门' : '点击关闭并反锁入户门');
  }
  if (kind === 'contact') {
    const ct = curSmart.security.contacts.find((x) => x.id === entityId || x.openingId === entityId);
    return mk(0x34d399, ct?.name ?? '智能门窗', ct?.open ? '点击关闭门窗' : '点击平滑开启门窗');
  }
  if (kind === 'ac_unit') {
    const ac = curSmart.acs.find((x) => x.id === entityId || x.roomId === entityId);
    return mk(ac?.mode === 'heat' ? 0xfb923c : 0x38bdf8, ac?.name ?? '智能空调', ac?.on ? '点击关闭空调送风' : '点击开启空调送风');
  }
  if (kind === 'garage_door') {
    const gd = curSmart.garageDoors.find((d) => d.id === entityId || d.openingId === entityId) ?? curSmart.garageDoors[0];
    return mk(0x22e5a8, gd?.name ?? '电动卷帘车库门', gd && gd.openPercent > 50 ? '点击关闭车库门' : '点击升起车库门');
  }
  if (kind === 'camera') {
    const cam = curSmart.security.cameras.find((c) => c.id === entityId || (itemId && c.itemId === itemId)) ?? curSmart.security.cameras[0];
    return mk(0x22e5a8, cam?.name ?? '智能安防摄像头', cam?.on ? '点击切换隐私休眠并查看特写' : '点击开启扇形巡检扫描');
  }
  if (kind === 'floor_heating') {
    const fh = curSmart.floorHeating.find((f) => f.id === entityId || f.roomId === entityId) ?? curSmart.floorHeating[0];
    return mk(0xfb923c, fh?.name ?? '全屋水地暖分区', fh?.on ? '点击关闭分区地暖' : '点击开启分区地暖');
  }
  if (kind === 'light_strip' || kind === 'no_main_light') {
    return mk(0xfde047, kind === 'light_strip' ? '智能氛围灯带' : '无主灯照明组', '点击切换照明状态');
  }
  return mk(0x38bdf8, '智能用电设备', '点击交互体验');
}

export function collectSmartStatePulseTargets(
  prev: SmartHomeState,
  next: SmartHomeState,
  built: BuiltThreeFloorPlan,
  smartFx: SmartEffectsController | null
): Array<{ obj: SceneInteractionHostTarget; color: number }> {
  const out: Array<{ obj: SceneInteractionHostTarget; color: number }> = [];
  const pushVisibleItem = (itemId: string | undefined, color: number) => {
    if (!itemId) return;
    const entry = built.itemGroups.get(itemId);
    if (entry?.group.visible) out.push({ obj: entry.group, color });
  };
  const pushPivot = (openingId: string, color: number) => {
    const pivot = built.architecture.group.getObjectByName(`opening_pivot_${openingId}`);
    if (pivot) out.push({ obj: pivot, color });
  };

  for (const strip of next.lightStrips) {
    if (!strip.itemId) continue;
    const old = prev.lightStrips.find((s) => s.id === strip.id);
    if (old && old.on !== strip.on) {
      const host = collectItemHostTargets(built, strip.itemId);
      if (host) out.push({ obj: host, color: 0xf5c77e });
    }
  }
  for (const app of next.appliances ?? []) {
    const old = prev.appliances?.find((a) => a.id === app.id);
    if (old && (old.on !== app.on || old.mode !== app.mode)) {
      const entry = built.itemGroups.get(app.itemId);
      if (entry?.group.visible) {
        const spec = entry.resolved.asset.poweredFx ?? getPoweredFxSpec(entry.resolved.asset.id);
        out.push({ obj: entry.group, color: spec?.accentColor ?? 0x38bdf8 });
      }
    }
  }
  for (const tv of next.tvs) {
    const old = prev.tvs.find((t) => t.id === tv.id);
    if (old && old.on !== tv.on) pushVisibleItem(tv.itemId, 0x818cf8);
  }
  for (const lock of next.security.locks) {
    const old = prev.security.locks.find((l) => l.id === lock.id);
    if (old && old.locked !== lock.locked) pushPivot(lock.openingId, 0x34d399);
  }
  for (const curtain of next.curtains) {
    const old = prev.curtains.find((c) => c.id === curtain.id);
    if (old && Math.abs(old.openPercent - curtain.openPercent) >= 15) {
      const obj = smartFx?.getDeviceObject('curtain', curtain.id);
      if (obj) out.push({ obj, color: 0xfbbf24 });
    }
  }
  for (const gd of next.garageDoors) {
    const old = prev.garageDoors.find((d) => d.id === gd.id);
    if (old && Math.abs(old.openPercent - gd.openPercent) >= 10) pushPivot(gd.openingId, 0x22e5a8);
  }
  for (const ch of next.evChargers) {
    const old = prev.evChargers.find((c) => c.id === ch.id);
    if (old && old.charging !== ch.charging) pushVisibleItem(ch.itemId, 0x22e5a8);
  }
  for (const veh of next.vehicles) {
    const old = prev.vehicles.find((v) => v.id === veh.id);
    if (old && (old.headlightsOn !== veh.headlightsOn || old.cabinPrecondition !== veh.cabinPrecondition || old.presence !== veh.presence)) {
      pushVisibleItem(veh.itemId, 0x22e5a8);
    }
  }
  return out;
}

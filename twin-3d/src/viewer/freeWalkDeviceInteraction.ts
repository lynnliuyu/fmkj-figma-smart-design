import * as THREE from 'three';
import {
  getPoweredFxSpec,
  type PoweredResidenceFxController,
  type SceneInteractionHostTarget,
} from '../assets/poweredEffects';
import { clamp, mm } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, ResolvedItem } from '../core/types';
import { resolveArchitecturalTrayCoffers } from '../smart/firstPersonCeiling3D';
import type {
  SelectedSmartDevice,
  SmartEffectsController,
  SmartInteractiveKind,
} from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import {
  buildFreeWalkInteractionPlan,
  buildSceneCycleCommands,
  FREEWALK_SCENE_CYCLE,
  getNextSceneCycle,
  getSceneCycleLabel,
  inferCurrentSceneCycle,
  type FreeWalkInteractionPlan,
} from './freeWalkInteractionActions';
import { collectItemHostTargets } from './viewportHeroFraming';

export {
  buildFreeWalkInteractionPlan,
  buildSceneCycleCommands,
  FREEWALK_SCENE_CYCLE,
  getNextSceneCycle,
  getSceneCycleLabel,
  inferCurrentSceneCycle,
  type FreeWalkInteractionPlan,
};

/** 自由漫游允许点击/按 E 互动的最大射线距离（米） */
export const FREEWALK_MAX_INTERACT_DIST_M = 6.5;
/** 区分「点击互动」与「拖拽旋转视角」的最大指针位移阈值（像素） */
export const FREEWALK_CLICK_MAX_DRAG_PX = 6;

export type FreeWalkTargetCategory =
  | 'light'
  | 'curtain'
  | 'tv'
  | 'door'
  | 'smart_panel'
  | 'appliance';

export type FreeWalkSceneCycleId = 'home' | 'cinema' | 'guest' | 'sleep';

export interface FreeWalkInteractTarget {
  key: string;
  category: FreeWalkTargetCategory;
  title: string;
  actionLabel: string;
  promptText: string;
  compactPromptText: string;
  distanceM: number;
  roomId?: string;
  openingId?: string;
  accentColor: number;
  hostObj: SceneInteractionHostTarget;
  raw:
    | { kind: 'item'; resolved: ResolvedItem }
    | { kind: 'smart_device'; device: SelectedSmartDevice }
    | { kind: 'fixture_light'; roomId: string; roomName: string; label: string; isTvBackdrop?: boolean };
}

export interface WallOccluderSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  heightM: number;
}

export interface FreeWalkLightHotspot {
  key: string;
  label: string;
  roomId: string;
  roomName: string;
  center: THREE.Vector3;
  radiusM: number;
  isTvBackdrop?: boolean;
}

export interface FreeWalkSpatialIndex {
  wallOccluders: readonly WallOccluderSegment[];
  lightHotspots: readonly FreeWalkLightHotspot[];
}

const AMBIENT_LOW_PRIORITY_KINDS = new Set<SmartInteractiveKind>([
  'light_strip',
  'no_main_light',
  'floor_heating',
  'hazard',
]);

const SMART_PANEL_ASSETS = new Set(['smart_panel_10', 'smart_panel_4', 'smart_control_panel']);
const INTERACTIVE_EXTRA_ASSETS = new Set([
  'tv_wall',
  'smart_panel_10',
  'smart_panel_4',
  'smart_control_panel',
  'switch_single',
  'switch_double',
  'switch_triple',
  'switch_quad',
  'ac_wall_indoor',
  'air_purifier',
  'washer_dryer',
  'range_hood',
  'fridge_double',
  'shower_set',
  'toilet_standard',
  'ev_charger_wallbox',
  'smart_camera',
  'smart_speaker',
  'robot_vacuum',
  'wifi_ac_router',
  'wifi_ceiling_ap',
  'wifi_ap_panel',
  'smart_gateway',
  'light_strip_bar',
]);

function localToWorldXZ(item: ResolvedItem, localX: number, localZ: number): [number, number] {
  const cos = Math.cos(item.rotationRad);
  const sin = Math.sin(item.rotationRad);
  const wx = mm(item.worldCenterMm.x) + localX * cos + localZ * sin;
  const wz = mm(item.worldCenterMm.z) - localX * sin + localZ * cos;
  return [wx, wz];
}

/** 预构建实体墙面遮挡线段（扣除门洞与窗洞）与高定合批灯具零 DC 虚拟拾取热区 */
export function buildFreeWalkSpatialIndex(compiled: CompiledFloorPlan): FreeWalkSpatialIndex {
  const wallOccluders: WallOccluderSegment[] = [];
  for (const wall of compiled.spec.walls) {
    const wg = getWallGeometry(wall, compiled.standards);
    if (wg.length < 60) continue;
    const heightM = mm(wall.height ?? (wall.type === 'half' ? 1650 : 2680));
    const openings = compiled.spec.openings
      .filter((o) => o.wallId === wall.id)
      .map((o) => ({ o, dim: getOpeningDimensions(o, compiled.standards) }));

    const cuts: Array<[number, number]> = [];
    for (const { o, dim } of openings) {
      cuts.push([
        Math.max(0, o.offsetAlongWall - dim.width * 0.5 - 30),
        Math.min(wg.length, o.offsetAlongWall + dim.width * 0.5 + 30),
      ]);
    }
    cuts.sort((a, b) => a[0] - b[0]);

    let cursor = 0;
    const pushSpan = (s0: number, s1: number) => {
      if (s1 - s0 < 80) return;
      wallOccluders.push({
        ax: mm(wall.start[0] + wg.tx * s0),
        az: mm(wall.start[1] + wg.ty * s0),
        bx: mm(wall.start[0] + wg.tx * s1),
        bz: mm(wall.start[1] + wg.ty * s1),
        heightM,
      });
    };
    for (const [c0, c1] of cuts) {
      if (c0 > cursor) pushSpan(cursor, c0);
      cursor = Math.max(cursor, c1);
    }
    if (wg.length > cursor) pushSpan(cursor, wg.length);
  }

  const lightHotspots: FreeWalkLightHotspot[] = [];
  const roomNameById = new Map(compiled.spec.rooms.map((r) => [r.id, r.name]));

  // 1. 主卧双侧香槟金双球吊灯热区（零 Draw Call 拾取）
  const masterBed = compiled.resolvedItems.find(
    (it) =>
      it.asset.id === 'bed_master_king' ||
      (it.asset.id.startsWith('bed_') && Boolean(it.spec.roomId?.includes('master'))),
  );
  if (masterBed) {
    const bedW = mm(masterBed.size.width);
    const bedD = mm(masterBed.size.depth);
    const rId = masterBed.spec.roomId ?? 'master_bedroom';
    const rName = roomNameById.get(rId) ?? '主卧';
    for (const side of [-1, 1] as const) {
      const [px, pz] = localToWorldXZ(masterBed, side * (bedW * 0.5 + 0.31), -bedD * 0.5 + 0.34);
      lightHotspots.push({
        key: `fixture_master_pendant_${side > 0 ? 'r' : 'l'}`,
        label: `${rName}床头吊灯`,
        roomId: rId,
        roomName: rName,
        center: new THREE.Vector3(px, 1.48, pz),
        radiusM: 0.28,
      });
    }
  }

  // 2. 餐厅香槟金飞碟吊灯热区
  const diningAnchor = compiled.resolvedItems.find(
    (it) => it.asset.id === 'island_dining_combo' || it.asset.id === 'dining_table',
  );
  if (diningAnchor) {
    const localX = diningAnchor.asset.id === 'island_dining_combo' ? 0.52 : 0;
    const [dx, dz] = localToWorldXZ(diningAnchor, localX, 0);
    const rId = diningAnchor.spec.roomId ?? 'dining_room';
    const rName = roomNameById.get(rId) ?? '餐厅';
    lightHotspots.push({
      key: 'fixture_dining_pendant',
      label: `${rName}吊灯`,
      roomId: rId,
      roomName: rName,
      center: new THREE.Vector3(dx, 2.1, dz),
      radiusM: 0.3,
    });
  }

  // 3. 电视背景墙双侧香槟金壁灯热区
  const tvItem = compiled.resolvedItems.find((it) => it.asset.id === 'tv_wall');
  if (tvItem) {
    const tvW = mm(tvItem.size.width);
    const sconceY = Math.min(1.24, mm(tvItem.elevationMm + tvItem.size.height * 0.48));
    const rId = tvItem.spec.roomId ?? 'living_room';
    const rName = roomNameById.get(rId) ?? '客厅';
    for (const side of [-1, 1] as const) {
      const [sx, sz] = localToWorldXZ(tvItem, side * (tvW * 0.5 + 0.34), 0.04);
      lightHotspots.push({
        key: `fixture_tv_sconce_${side > 0 ? 'r' : 'l'}`,
        label: `${rName}电视壁灯`,
        roomId: rId,
        roomName: rName,
        center: new THREE.Vector3(sx, sconceY, sz),
        radiusM: 0.18,
        isTvBackdrop: true,
      });
    }
  }

  // 4. 内凹跌级吊顶主顶与过道/玄关天花筒灯热区
  for (const c of resolveArchitecturalTrayCoffers(compiled)) {
    const matchingRoom =
      compiled.spec.rooms.find((r) => r.id === c.zoneId) ??
      compiled.spec.rooms.find((r) =>
        c.group === 'master' ? r.type === 'master_bedroom' : r.type === 'living' || r.type === 'living_dining',
      );
    const rId = matchingRoom?.id ?? c.zoneId;
    const rName = matchingRoom?.name ?? (c.group === 'master' ? '主卧' : '客厅');
    lightHotspots.push({
      key: `fixture_ceiling_${c.zoneId}`,
      label: `${rName}吊顶照明`,
      roomId: rId,
      roomName: rName,
      center: new THREE.Vector3(mm(c.cxMm), 2.74, mm(c.cyMm)),
      radiusM: 0.65,
    });
  }
  for (const rm of compiled.roomMetrics) {
    if (rm.type !== 'entry' && rm.type !== 'hallway' && rm.type !== 'kitchen') continue;
    lightHotspots.push({
      key: `fixture_ceiling_${rm.id}`,
      label: `${rm.name}筒灯照明`,
      roomId: rm.id,
      roomName: rm.name,
      center: new THREE.Vector3(mm(rm.centroidMm[0]), 2.64, mm(rm.centroidMm[1])),
      radiusM: 0.45,
    });
  }

  return { wallOccluders, lightHotspots };
}

/** 极速解析射线到最近实体墙面的距离（< 0.01ms，防止穿墙误选中隔壁房间设备） */
export function computeWallOcclusionDistance(
  ray: THREE.Ray,
  wallOccluders: readonly WallOccluderSegment[],
  maxDistM = FREEWALK_MAX_INTERACT_DIST_M,
): number {
  let closest = maxDistM + 1;
  const { x: ox, y: oy, z: oz } = ray.origin;
  const { x: dx, y: dy, z: dz } = ray.direction;

  for (let i = 0; i < wallOccluders.length; i++) {
    const w = wallOccluders[i];
    const sx = w.bx - w.ax;
    const sz = w.bz - w.az;
    const denom = dx * sz - dz * sx;
    if (Math.abs(denom) < 1e-6) continue;
    const qpx = w.ax - ox;
    const qpz = w.az - oz;
    const t = (qpx * sz - qpz * sx) / denom;
    if (t <= 0.06 || t >= closest) continue;
    const u = (qpx * dz - qpz * dx) / denom;
    if (u < 0 || u > 1) continue;
    const hitY = oy + dy * t;
    if (hitY < 0 || hitY > w.heightM) continue;
    closest = t;
  }
  return closest;
}

function intersectRaySphereDistance(ray: THREE.Ray, center: THREE.Vector3, radiusM: number): number | null {
  const ocx = ray.origin.x - center.x;
  const ocy = ray.origin.y - center.y;
  const ocz = ray.origin.z - center.z;
  const b = ocx * ray.direction.x + ocy * ray.direction.y + ocz * ray.direction.z;
  const c = ocx * ocx + ocy * ocy + ocz * ocz - radiusM * radiusM;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t > 0.08) return t;
  const tFar = -b + Math.sqrt(disc);
  return tFar > 0.08 ? tFar : null;
}

function describeCandidate(params: {
  raw: FreeWalkInteractTarget['raw'];
  distanceM: number;
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  built: BuiltThreeFloorPlan | null;
  smartFx: SmartEffectsController | null;
  sceneCycleId: FreeWalkSceneCycleId;
  doorOpenLookup?: (openingId: string) => boolean;
  localToggleStates?: ReadonlyMap<string, boolean>;
}): FreeWalkInteractTarget | null {
  const { raw, distanceM, compiled, smartState, built, smartFx, sceneCycleId, doorOpenLookup, localToggleStates } = params;
  const roomNameOf = (roomId?: string) =>
    (roomId ? compiled.spec.rooms.find((r) => r.id === roomId)?.name : undefined) ?? '全屋';

  const makeTarget = (
    key: string,
    category: FreeWalkTargetCategory,
    title: string,
    verb: string,
    accentColor: number,
    hostObj: SceneInteractionHostTarget,
    extra?: { roomId?: string; openingId?: string },
  ): FreeWalkInteractTarget => ({
    key,
    category,
    title,
    actionLabel: `点击或按 E ${verb}`,
    promptText: `${title} · 点击或按 E ${verb}`,
    compactPromptText: `${title} · 轻触${verb}`,
    distanceM,
    roomId: extra?.roomId,
    openingId: extra?.openingId,
    accentColor,
    hostObj,
    raw,
  });

  if (raw.kind === 'fixture_light') {
    if (raw.isTvBackdrop) {
      const strip = smartState.lightStrips.find((s) => s.zone === 'tv_backdrop');
      return makeTarget(`light_tv_${raw.roomId}`, 'light', raw.label, strip?.on ? '关闭壁灯' : '点亮壁灯', 0xf5c77e, null, {
        roomId: raw.roomId,
      });
    }
    const roomLights = smartState.lights.filter((l) => l.roomId === raw.roomId);
    const anyOn = roomLights.length > 0 ? roomLights.some((l) => l.on && l.brightness > 10) : smartState.lights.some((l) => l.on);
    return makeTarget(`light_room_${raw.roomId}`, 'light', raw.label, anyOn ? '熄灯' : '开灯', 0xf5c77e, null, {
      roomId: raw.roomId,
    });
  }

  if (raw.kind === 'smart_device') {
    const { kind, entityId, itemId } = raw.device;
    const opId = entityId.replace(/^(lock|contact|curtain|garage_door)_/, '');
    const hostObj =
      (itemId ? built?.itemGroups.get(itemId)?.group : null) ??
      built?.architecture.group.getObjectByName(`opening_pivot_${opId}`) ??
      smartFx?.getDeviceObject(kind, entityId) ??
      null;

    if (kind === 'curtain') {
      const c = smartState.curtains.find((x) => x.id === entityId || x.openingId === entityId || x.openingId === opId);
      const isOpen = (c?.openPercent ?? 0) > 50;
      const title = c?.name ?? `${roomNameOf(c?.roomId)}窗帘`;
      return makeTarget(`curtain_${c?.id ?? entityId}`, 'curtain', title, isOpen ? '合拢' : '拉开', 0xfbbf24, hostObj, {
        roomId: c?.roomId,
        openingId: c?.openingId ?? opId,
      });
    }
    if (kind === 'lock' || kind === 'contact') {
      const opening = compiled.spec.openings.find((o) => o.id === opId || o.id === entityId);
      // 窗户上的门窗磁传感器若配电动窗帘，在第一人称漫游中直接映射为操作该窗帘（避免误报「客厅窗磁 · 开门」）
      const isWindowOpening =
        opening?.type === 'standard_window' ||
        opening?.type === 'floor_window' ||
        opening?.type === 'bay_window';
      if (isWindowOpening) {
        const linkedCurtain = smartState.curtains.find((x) => x.openingId === opening.id);
        if (linkedCurtain) {
          const isOpen = linkedCurtain.openPercent > 50;
          const title = linkedCurtain.name || `${roomNameOf(linkedCurtain.roomId)}窗帘`;
          return makeTarget(`curtain_${linkedCurtain.id}`, 'curtain', title, isOpen ? '合拢' : '拉开', 0xfbbf24, hostObj, {
            roomId: linkedCurtain.roomId,
            openingId: linkedCurtain.openingId,
          });
        }
        return null;
      }
      const lock = smartState.security.locks.find((l) => l.id === entityId || l.openingId === opId);
      const contact = smartState.security.contacts.find((ct) => ct.id === entityId || ct.openingId === opId);
      const isEntry = opening?.type === 'entry_door' || Boolean(lock);
      const isOpen = doorOpenLookup ? doorOpenLookup(opening?.id ?? opId) : Boolean(contact?.open || (lock && !lock.locked));
      const cleanDoorName = contact?.name?.replace(/(智能)?门磁$/, '').trim();
      const title = isEntry ? '入户门' : cleanDoorName ? (cleanDoorName.endsWith('门') ? cleanDoorName : `${cleanDoorName}门`) : '室内房门';
      return makeTarget(`door_${opening?.id ?? opId}`, 'door', title, isOpen ? '关门' : '开门', 0x34d399, hostObj, {
        openingId: opening?.id ?? opId,
      });
    }
    if (kind === 'garage_door') {
      const gd = smartState.garageDoors.find((d) => d.id === entityId || d.openingId === opId) ?? smartState.garageDoors[0];
      return makeTarget(`garage_${gd?.id ?? entityId}`, 'door', gd?.name ?? '电动卷帘车库门', (gd?.openPercent ?? 0) > 50 ? '关闭' : '开启', 0x22e5a8, hostObj, {
        openingId: gd?.openingId ?? opId,
      });
    }
    if (kind === 'light_strip') {
      const s = smartState.lightStrips.find((x) => x.id === entityId);
      return makeTarget(`strip_${s?.id ?? entityId}`, 'light', s?.name ?? '氛围灯带', s?.on ? '关闭' : '点亮', 0xfde047, hostObj);
    }
    if (kind === 'ac_unit') {
      const ac = smartState.acs.find((a) => a.id === entityId || a.roomId === entityId);
      return makeTarget(`ac_${ac?.id ?? entityId}`, 'appliance', ac?.name ?? '智能空调', ac?.on ? '关闭' : '开启', 0x38bdf8, hostObj, {
        roomId: ac?.roomId,
      });
    }
    if (kind === 'camera') {
      const cam = smartState.security.cameras.find((c) => c.id === entityId || (itemId && c.itemId === itemId));
      return makeTarget(`cam_${cam?.id ?? entityId}`, 'appliance', cam?.name ?? '智能摄像头', cam?.on ? '休眠' : '开启', 0x22e5a8, hostObj, {
        roomId: cam?.roomId,
      });
    }
    return null;
  }

  const item = raw.resolved;
  const aid = item.asset.id;
  const hostObj = collectItemHostTargets(built, item.spec.id);
  const label = item.spec.label || item.asset.nameZh;
  const rName = roomNameOf(item.spec.roomId);

  if (aid === 'tv_wall') {
    const tv = smartState.tvs.find((t) => t.itemId === item.spec.id) ?? smartState.tvs.find((t) => t.roomId === item.spec.roomId) ?? smartState.tvs[0];
    return makeTarget(`tv_${tv?.id ?? item.spec.id}`, 'tv', tv?.name ?? label, tv?.on ? '关闭' : '开启', 0xe8c78a, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  if (SMART_PANEL_ASSETS.has(aid)) {
    return makeTarget(`panel_${item.spec.id}`, 'smart_panel', label, `切换情景（当前：${getSceneCycleLabel(sceneCycleId)}）`, 0xe8c78a, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  if (aid.startsWith('switch_')) {
    const roomLights = smartState.lights.filter((l) => l.roomId === item.spec.roomId);
    const anyOn = roomLights.length > 0 ? roomLights.some((l) => l.on && l.brightness > 10) : smartState.lights.some((l) => l.on);
    return makeTarget(`switch_${item.spec.id}`, 'light', `${rName}照明开关`, anyOn ? '熄灯' : '开灯', 0xf5c77e, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  if (aid === 'light_strip_bar') {
    const s = smartState.lightStrips.find((x) => x.itemId === item.spec.id) ?? smartState.lightStrips[0];
    return makeTarget(`strip_item_${item.spec.id}`, 'light', s?.name ?? label, s?.on ? '关闭' : '点亮', 0xfde047, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  if (aid === 'ac_wall_indoor') {
    const ac = smartState.acs.find((a) => a.itemId === item.spec.id) ?? smartState.acs.find((a) => a.roomId === item.spec.roomId) ?? smartState.acs[0];
    return makeTarget(`ac_item_${item.spec.id}`, 'appliance', ac?.name ?? label, ac?.on ? '关闭' : '开启', 0x38bdf8, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  if (aid === 'ev_charger_wallbox') {
    const ch = smartState.evChargers.find((c) => c.itemId === item.spec.id);
    return makeTarget(`ev_${item.spec.id}`, 'appliance', ch?.name ?? label, ch?.charging ? '停止充电' : '开始充电', 0x22e5a8, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  if (aid === 'smart_camera') {
    const cam = smartState.security.cameras.find((c) => c.itemId === item.spec.id) ?? smartState.security.cameras[0];
    return makeTarget(`cam_item_${item.spec.id}`, 'appliance', cam?.name ?? label, cam?.on ? '休眠' : '开启', 0x22e5a8, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  const app = smartState.appliances.find((a) => a.itemId === item.spec.id);
  if (app) {
    const fxSpec = item.asset.poweredFx ?? getPoweredFxSpec(aid);
    return makeTarget(`app_${app.id}`, 'appliance', app.name || label, app.on ? '关闭' : '开启', fxSpec?.accentColor ?? 0x38bdf8, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  if (INTERACTIVE_EXTRA_ASSETS.has(aid)) {
    const fxSpec = item.asset.poweredFx ?? getPoweredFxSpec(aid);
    const localOn = localToggleStates?.get(item.spec.id) ?? false;
    return makeTarget(`extra_${item.spec.id}`, 'appliance', label, localOn ? '关闭' : '开启', fxSpec?.accentColor ?? 0x38bdf8, hostObj, {
      roomId: item.spec.roomId,
    });
  }
  return null;
}

/** 第一人称自由漫游射线拾取（<= 6.5m + 防穿墙实墙遮挡 + 3D 设备与零 DC 灯具热区） */
export function resolveFreeWalkTarget(params: {
  ndcX: number;
  ndcY: number;
  camera: THREE.PerspectiveCamera;
  raycaster: THREE.Raycaster;
  pointerNdc: THREE.Vector2;
  pickablesBuf: THREE.Object3D[];
  compiled: CompiledFloorPlan;
  spatialIndex: FreeWalkSpatialIndex;
  built: BuiltThreeFloorPlan | null;
  smartFx: SmartEffectsController | null;
  poweredResFx: PoweredResidenceFxController | null;
  smartState: SmartHomeState;
  sceneCycleId: FreeWalkSceneCycleId;
  doorOpenLookup?: (openingId: string) => boolean;
  localToggleStates?: ReadonlyMap<string, boolean>;
}): FreeWalkInteractTarget | null {
  const {
    ndcX, ndcY, camera, raycaster, pointerNdc, pickablesBuf, compiled, spatialIndex,
    built, smartFx, poweredResFx, smartState, sceneCycleId, doorOpenLookup, localToggleStates,
  } = params;

  pointerNdc.set(clamp(ndcX, -1, 1), clamp(ndcY, -1, 1));
  raycaster.layers.enable(1);
  raycaster.layers.enable(2);
  raycaster.setFromCamera(pointerNdc, camera);
  raycaster.far = FREEWALK_MAX_INTERACT_DIST_M;

  const wallDistM = computeWallOcclusionDistance(raycaster.ray, spatialIndex.wallOccluders, FREEWALK_MAX_INTERACT_DIST_M);
  const maxAllowedDist = Math.min(FREEWALK_MAX_INTERACT_DIST_M, wallDistM + 0.24);

  pickablesBuf.length = 0;
  if (smartFx) {
    const list = smartFx.getInteractivePickables();
    for (let i = 0; i < list.length; i++) pickablesBuf.push(list[i]);
  }
  if (built) {
    const openList = built.getOpeningPickables();
    for (let i = 0; i < openList.length; i++) pickablesBuf.push(openList[i]);
    for (const { group, resolved } of built.itemGroups.values()) {
      if (group.visible && (group.userData?.interactiveDevice === true || INTERACTIVE_EXTRA_ASSETS.has(resolved.asset.id))) {
        pickablesBuf.push(group);
      }
    }
  }
  if (poweredResFx && poweredResFx.root.visible) pickablesBuf.push(poweredResFx.root);

  let bestPrimary: FreeWalkInteractTarget | null = null;
  let bestAmbient: FreeWalkInteractTarget | null = null;

  const hits = raycaster.intersectObjects(pickablesBuf, true);
  for (const hit of hits) {
    if (hit.distance > maxAllowedDist) break;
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
        const candidate = describeCandidate({
          raw: { kind: 'smart_device', device: dev },
          distanceM: hit.distance,
          compiled, smartState, built, smartFx, sceneCycleId, doorOpenLookup, localToggleStates,
        });
        if (candidate) {
          if (AMBIENT_LOW_PRIORITY_KINDS.has(dev.kind)) {
            if (!bestAmbient || candidate.distanceM < bestAmbient.distanceM) bestAmbient = candidate;
          } else if (!bestPrimary || candidate.distanceM < bestPrimary.distanceM) {
            bestPrimary = candidate;
          }
        }
        break;
      }
      if (cur.userData?.selectableType === 'item' && cur.userData.itemId && built) {
        const entry = built.itemGroups.get(cur.userData.itemId as string);
        if (entry && entry.group.visible && (cur.userData.interactiveDevice === true || INTERACTIVE_EXTRA_ASSETS.has(entry.resolved.asset.id))) {
          const candidate = describeCandidate({
            raw: { kind: 'item', resolved: entry.resolved },
            distanceM: hit.distance,
            compiled, smartState, built, smartFx, sceneCycleId, doorOpenLookup, localToggleStates,
          });
          if (candidate && (!bestPrimary || candidate.distanceM < bestPrimary.distanceM)) {
            bestPrimary = candidate;
          }
          break;
        }
      }
      cur = cur.parent;
    }
  }

  for (const hs of spatialIndex.lightHotspots) {
    const t = intersectRaySphereDistance(raycaster.ray, hs.center, hs.radiusM);
    if (t === null || t > maxAllowedDist) continue;
    const isCeiling = hs.key.startsWith('fixture_ceiling_');
    const candidate = describeCandidate({
      raw: { kind: 'fixture_light', roomId: hs.roomId, roomName: hs.roomName, label: hs.label, isTvBackdrop: hs.isTvBackdrop },
      distanceM: t,
      compiled, smartState, built, smartFx, sceneCycleId, doorOpenLookup, localToggleStates,
    });
    if (!candidate) continue;
    if (isCeiling) {
      if (!bestAmbient || candidate.distanceM < bestAmbient.distanceM) bestAmbient = candidate;
    } else if (!bestPrimary || candidate.distanceM < bestPrimary.distanceM) {
      bestPrimary = candidate;
    }
  }

  return bestPrimary ?? bestAmbient;
}

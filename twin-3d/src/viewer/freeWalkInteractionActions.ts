import type { CompiledFloorPlan } from '../core/types';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import type {
  FreeWalkInteractTarget,
  FreeWalkSceneCycleId,
} from './freeWalkDeviceInteraction';

export const FREEWALK_SCENE_CYCLE: readonly { id: FreeWalkSceneCycleId; label: string }[] = [
  { id: 'home', label: '归家' },
  { id: 'cinema', label: '影院' },
  { id: 'guest', label: '会客' },
  { id: 'sleep', label: '睡眠' },
];

export interface FreeWalkInteractionPlan {
  commands: EeveeDeviceCommand[];
  feedbackText: string;
  manualDoorToggle?: { openingId: string; nextOpen: boolean };
  nextSceneCycleId?: FreeWalkSceneCycleId;
  localToggleKey?: string;
}

const SMART_PANEL_ASSETS = new Set(['smart_panel_10', 'smart_panel_4', 'smart_control_panel']);

export function getSceneCycleLabel(sceneId: FreeWalkSceneCycleId): string {
  return FREEWALK_SCENE_CYCLE.find((s) => s.id === sceneId)?.label ?? '归家';
}

export function getNextSceneCycle(cur: FreeWalkSceneCycleId): { id: FreeWalkSceneCycleId; label: string } {
  const idx = FREEWALK_SCENE_CYCLE.findIndex((s) => s.id === cur);
  return FREEWALK_SCENE_CYCLE[(idx + 1) % FREEWALK_SCENE_CYCLE.length];
}

export function inferCurrentSceneCycle(smartState: SmartHomeState): FreeWalkSceneCycleId {
  if (smartState.activeScene === 'cinema') return 'cinema';
  if (smartState.activeScene === 'night') return 'sleep';
  if (smartState.activeScene === 'soft_glow' || smartState.activeScene === 'bright') return 'guest';
  return 'home';
}

/** 为墙面中控屏 4 组情景循环（归家 → 影院 → 会客 → 睡眠）生成完整全屋灯帘光影联动指令 */
export function buildSceneCycleCommands(
  nextScene: FreeWalkSceneCycleId,
  compiled: CompiledFloorPlan,
  smartState: SmartHomeState,
): EeveeDeviceCommand[] {
  const cmds: EeveeDeviceCommand[] = [];
  if (nextScene === 'home') {
    cmds.push({ type: 'scene', sceneId: 'home' });
    for (const c of smartState.curtains) cmds.push({ type: 'curtain', id: c.id, openPercent: 68 });
    for (const tv of smartState.tvs) cmds.push({ type: 'tv', id: tv.id, on: false });
    return cmds;
  }
  if (nextScene === 'cinema') {
    cmds.push({ type: 'scene', sceneId: 'cinema' });
    for (const c of smartState.curtains) cmds.push({ type: 'curtain', id: c.id, openPercent: 0 });
    for (const tv of smartState.tvs) cmds.push({ type: 'tv', id: tv.id, on: true });
    for (const s of smartState.lightStrips) {
      if (s.zone === 'tv_backdrop') cmds.push({ type: 'light_strip', id: s.id, on: true, brightness: 88, kelvin: 2700 });
      else if (s.zone === 'ceiling_cove') cmds.push({ type: 'light_strip', id: s.id, on: true, brightness: 36, kelvin: 2700 });
    }
    return cmds;
  }
  if (nextScene === 'guest') {
    cmds.push({ type: 'scene', sceneId: 'soft_glow' });
    const publicRoomIds = new Set(
      compiled.spec.rooms
        .filter((r) => r.type === 'living' || r.type === 'living_dining' || r.type === 'dining' || r.type === 'entry' || r.type === 'hallway')
        .map((r) => r.id),
    );
    for (const l of smartState.lights) {
      if (publicRoomIds.has(l.roomId)) {
        cmds.push({ type: 'light', id: l.id, on: true, brightness: 92, kelvin: 3200 });
      }
    }
    for (const c of smartState.curtains) cmds.push({ type: 'curtain', id: c.id, openPercent: 86 });
    return cmds;
  }
  // sleep 睡眠模式：全屋主灯熄灭 + 窗帘 0% 全遮光 + 仅留 2700K 低位起夜微光
  cmds.push({ type: 'scene', sceneId: 'night' });
  for (const l of smartState.lights) cmds.push({ type: 'light', id: l.id, on: false, brightness: 0 });
  for (const c of smartState.curtains) cmds.push({ type: 'curtain', id: c.id, openPercent: 0 });
  for (const tv of smartState.tvs) cmds.push({ type: 'tv', id: tv.id, on: false });
  for (const s of smartState.lightStrips) {
    if (s.zone === 'bed_headboard' || s.zone === 'cabinet_under') {
      cmds.push({ type: 'light_strip', id: s.id, on: true, brightness: 22, kelvin: 2700 });
    } else {
      cmds.push({ type: 'light_strip', id: s.id, on: false, brightness: 0 });
    }
  }
  return cmds;
}

/** 将命中的自由漫游设备转换为真实原子 EeveeDeviceCommand 列表与微提示反馈文案 */
export function buildFreeWalkInteractionPlan(params: {
  target: FreeWalkInteractTarget;
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  sceneCycleId: FreeWalkSceneCycleId;
  doorOpenLookup?: (openingId: string) => boolean;
  localToggleStates?: ReadonlyMap<string, boolean>;
}): FreeWalkInteractionPlan {
  const { target, compiled, smartState, sceneCycleId, doorOpenLookup, localToggleStates } = params;
  const cmds: EeveeDeviceCommand[] = [];

  if (target.raw.kind === 'fixture_light') {
    const fixtureRaw = target.raw;
    if (fixtureRaw.isTvBackdrop) {
      const strip = smartState.lightStrips.find((s) => s.zone === 'tv_backdrop');
      const nextOn = !strip?.on;
      if (strip) cmds.push({ type: 'light_strip', id: strip.id, on: nextOn, brightness: nextOn ? 86 : 0, kelvin: 2700 });
      return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已点亮' : '已关闭'}` };
    }
    const roomLights = smartState.lights.filter((l) => l.roomId === fixtureRaw.roomId);
    const list = roomLights.length > 0 ? roomLights : smartState.lights;
    const nextOn = !list.some((l) => l.on && l.brightness > 10);
    for (const l of list) {
      cmds.push({ type: 'light', id: l.id, on: nextOn, brightness: nextOn ? Math.max(l.brightness, 84) : 0, kelvin: 2950 });
    }
    if (fixtureRaw.roomId.includes('master')) {
      const bedStrip = smartState.lightStrips.find((s) => s.zone === 'bed_headboard');
      if (bedStrip) cmds.push({ type: 'light_strip', id: bedStrip.id, on: nextOn, brightness: nextOn ? 72 : 0, kelvin: 2700 });
    }
    return { commands: cmds, feedbackText: `${fixtureRaw.roomName}照明 · ${nextOn ? '已开启' : '已熄灭'}` };
  }

  if (target.raw.kind === 'smart_device') {
    const { kind, entityId, itemId } = target.raw.device;
    const opId = entityId.replace(/^(lock|contact|curtain|garage_door)_/, '');
    if (kind === 'curtain' || target.category === 'curtain') {
      const c = smartState.curtains.find(
        (x) => x.id === entityId || x.openingId === entityId || x.openingId === opId || x.openingId === target.openingId,
      );
      if (c) {
        const nextPct = c.openPercent > 50 ? 0 : 100;
        cmds.push({ type: 'curtain', id: c.id, openPercent: nextPct });
        return { commands: cmds, feedbackText: `${target.title} · ${nextPct === 0 ? '正在合拢' : '正在拉开'}` };
      }
    }
    if (kind === 'lock' || kind === 'contact') {
      const openingId = target.openingId ?? opId;
      const lock = smartState.security.locks.find((l) => l.id === entityId || l.openingId === openingId);
      const contact = smartState.security.contacts.find((ct) => ct.id === entityId || ct.openingId === openingId);
      const curOpen = doorOpenLookup ? doorOpenLookup(openingId) : Boolean(contact?.open || (lock && !lock.locked));
      const nextOpen = !curOpen;
      if (lock) cmds.push({ type: 'security.lock', id: lock.id, locked: !nextOpen });
      if (contact) cmds.push({ type: 'security.contact', id: contact.id, open: nextOpen });
      return {
        commands: cmds,
        manualDoorToggle: { openingId, nextOpen },
        feedbackText: `${target.title} · ${nextOpen ? '已推开' : '已关闭'}`,
      };
    }
    if (kind === 'garage_door') {
      const gd = smartState.garageDoors.find((d) => d.id === entityId || d.openingId === opId) ?? smartState.garageDoors[0];
      if (gd) {
        const nextPct = gd.openPercent > 50 ? 0 : 100;
        cmds.push({ type: 'garage_door', id: gd.id, openPercent: nextPct });
        return { commands: cmds, feedbackText: `${target.title} · ${nextPct === 0 ? '正在关闭' : '正在开启'}` };
      }
    }
    if (kind === 'light_strip') {
      const s = smartState.lightStrips.find((x) => x.id === entityId);
      if (s) {
        const nextOn = !s.on;
        cmds.push({ type: 'light_strip', id: s.id, on: nextOn, brightness: nextOn ? Math.max(s.brightness, 80) : 0, kelvin: 2800 });
        return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已点亮' : '已关闭'}` };
      }
    }
    if (kind === 'ac_unit') {
      const ac = smartState.acs.find((a) => a.id === entityId || a.roomId === entityId);
      if (ac) {
        const nextOn = !ac.on;
        cmds.push({ type: 'ac', id: ac.id, on: nextOn });
        return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? `已开启 (${ac.targetTemp}°C)` : '已关闭'}` };
      }
    }
    if (kind === 'camera') {
      const cam = smartState.security.cameras.find((c) => c.id === entityId || (itemId && c.itemId === itemId));
      if (cam) {
        const nextOn = !cam.on;
        cmds.push({ type: 'security.camera', id: cam.id, on: nextOn });
        return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已开启巡检' : '已切至休眠'}` };
      }
    }
    return { commands: cmds, feedbackText: `${target.title} · 已联动` };
  }

  // raw.kind === 'item'
  const item = target.raw.resolved;
  const aid = item.asset.id;

  if (aid === 'tv_wall') {
    const tv = smartState.tvs.find((t) => t.itemId === item.spec.id) ?? smartState.tvs.find((t) => t.roomId === item.spec.roomId) ?? smartState.tvs[0];
    if (tv) {
      const nextOn = !tv.on;
      cmds.push({ type: 'tv', id: tv.id, on: nextOn });
      const tvStrip = smartState.lightStrips.find((s) => s.zone === 'tv_backdrop');
      if (tvStrip) cmds.push({ type: 'light_strip', id: tvStrip.id, on: nextOn, brightness: nextOn ? 88 : 0, kelvin: 2700 });
      return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已开启（含背光壁灯）' : '已关闭'}` };
    }
  }
  if (SMART_PANEL_ASSETS.has(aid)) {
    const next = getNextSceneCycle(sceneCycleId);
    return {
      commands: buildSceneCycleCommands(next.id, compiled, smartState),
      nextSceneCycleId: next.id,
      feedbackText: `全屋情景切换 · ${next.label}模式`,
    };
  }
  if (aid.startsWith('switch_')) {
    const roomLights = smartState.lights.filter((l) => l.roomId === item.spec.roomId);
    const list = roomLights.length > 0 ? roomLights : smartState.lights;
    const nextOn = !list.some((l) => l.on && l.brightness > 10);
    for (const l of list) {
      cmds.push({ type: 'light', id: l.id, on: nextOn, brightness: nextOn ? Math.max(l.brightness, 84) : 0, kelvin: 2950 });
    }
    return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已开启' : '已关闭'}` };
  }
  if (aid === 'light_strip_bar') {
    const s = smartState.lightStrips.find((x) => x.itemId === item.spec.id) ?? smartState.lightStrips[0];
    if (s) {
      const nextOn = !s.on;
      cmds.push({ type: 'light_strip', id: s.id, on: nextOn, brightness: nextOn ? Math.max(s.brightness, 80) : 0, kelvin: 2800 });
      return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已点亮' : '已关闭'}` };
    }
  }
  if (aid === 'ac_wall_indoor') {
    const ac = smartState.acs.find((a) => a.itemId === item.spec.id) ?? smartState.acs.find((a) => a.roomId === item.spec.roomId) ?? smartState.acs[0];
    if (ac) {
      const nextOn = !ac.on;
      cmds.push({ type: 'ac', id: ac.id, on: nextOn });
      return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? `已开启 (${ac.targetTemp}°C)` : '已关闭'}` };
    }
  }
  if (aid === 'ev_charger_wallbox') {
    const ch = smartState.evChargers.find((c) => c.itemId === item.spec.id);
    if (ch) {
      const nextCharging = !ch.charging;
      cmds.push({ type: 'ev_charger', id: ch.id, charging: nextCharging, powerKw: nextCharging ? ch.ratedKw || 11 : 0 });
      return { commands: cmds, feedbackText: `${target.title} · ${nextCharging ? '开始充电' : '已停止充电'}` };
    }
  }
  if (aid === 'smart_camera') {
    const cam = smartState.security.cameras.find((c) => c.itemId === item.spec.id) ?? smartState.security.cameras[0];
    if (cam) {
      const nextOn = !cam.on;
      cmds.push({ type: 'security.camera', id: cam.id, on: nextOn });
      return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已开启' : '已关闭'}` };
    }
  }
  const app = smartState.appliances.find((a) => a.itemId === item.spec.id);
  if (app) {
    const nextOn = !app.on;
    cmds.push({ type: 'appliance', id: app.id, on: nextOn });
    return { commands: cmds, feedbackText: `${target.title} · ${nextOn ? '已开启' : '已关闭'}` };
  }

  const prevLocal = localToggleStates?.get(item.spec.id) ?? false;
  return {
    commands: cmds,
    localToggleKey: item.spec.id,
    feedbackText: `${target.title} · ${!prevLocal ? '已开启' : '已关闭'}`,
  };
}

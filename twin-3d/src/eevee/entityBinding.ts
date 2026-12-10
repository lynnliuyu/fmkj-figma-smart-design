import type { CompiledFloorPlan } from '../core/types';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import type { EntitySlotDescriptor } from './protocol';

/**
 * 双向设备绑定表：负责在 Eevee 真实设备 ID 与 3D 孪生内部实体 ID 之间无感互译
 */
export class EntityBindingRegistry {
  private twinToExternal = new Map<string, string>();
  private externalToTwin = new Map<string, string>();

  constructor(initial?: Record<string, string>) {
    if (initial) this.setBindings(initial);
  }

  /** 批量设置绑定映射（key = twinEntityId, value = Eevee externalEntityId） */
  setBindings(bindings: Record<string, string>): void {
    for (const [twinId, externalId] of Object.entries(bindings)) {
      const prevExternal = this.twinToExternal.get(twinId);
      if (prevExternal) this.externalToTwin.delete(prevExternal);
      const prevTwin = this.externalToTwin.get(externalId);
      if (prevTwin) this.twinToExternal.delete(prevTwin);

      this.twinToExternal.set(twinId, externalId);
      this.externalToTwin.set(externalId, twinId);
    }
  }

  clear(): void {
    this.twinToExternal.clear();
    this.externalToTwin.clear();
  }

  /** 将入站 ID（可能是 Eevee 外部 ID，也可能已是 twinId）解析为内部 twinEntityId */
  toTwinId(id: string): string {
    return this.externalToTwin.get(id) ?? id;
  }

  /** 将内部 twinEntityId 解析为外部 Eevee ID（未绑定时返回原 twinId） */
  toExternalId(twinId: string): string {
    return this.twinToExternal.get(twinId) ?? twinId;
  }

  getBoundExternalId(twinId: string): string | undefined {
    return this.twinToExternal.get(twinId);
  }

  exportMap(): Record<string, string> {
    return Object.fromEntries(this.twinToExternal.entries());
  }

  /** 转换一条入站指令中的 id：Eevee 外部 ID -> 3D 内部 twinEntityId */
  normalizeInboundCommand(cmd: EeveeDeviceCommand): EeveeDeviceCommand {
    if ('id' in cmd) {
      return { ...cmd, id: this.toTwinId(cmd.id) };
    }
    return cmd;
  }

  /** 转换一条出站意图中的 id：3D 内部 twinEntityId -> Eevee 外部 ID */
  toOutboundCommand(cmd: EeveeDeviceCommand): {
    command: EeveeDeviceCommand;
    twinEntityId?: string;
    externalEntityId?: string;
  } {
    if ('id' in cmd) {
      const twinEntityId = cmd.id;
      const externalEntityId = this.toExternalId(twinEntityId);
      return {
        command: { ...cmd, id: externalEntityId },
        twinEntityId,
        externalEntityId,
      };
    }
    return { command: cmd };
  }
}

/** 扫描当前编译户型与智能状态，导出全量可绑定设备槽位供 Eevee 后台配对 */
export function discoverEntitySlots(
  compiled: CompiledFloorPlan,
  smartState: SmartHomeState,
  bindings?: EntityBindingRegistry
): EntitySlotDescriptor[] {
  const roomNameMap = new Map(compiled.spec.rooms.map((r) => [r.id, r.name]));
  const slots: EntitySlotDescriptor[] = [];

  const withBinding = (slot: Omit<EntitySlotDescriptor, 'boundExternalId'>): EntitySlotDescriptor => ({
    ...slot,
    boundExternalId: bindings?.getBoundExternalId(slot.twinEntityId),
  });

  slots.push(
    withBinding({
      twinEntityId: 'baseboard_strip',
      domain: 'baseboard',
      roomId: 'all',
      roomName: '全屋',
      name: '全屋踢脚线氛围灯带',
      capabilities: ['on_off', 'brightness'],
    })
  );

  for (const strip of smartState.lightStrips) {
    slots.push(
      withBinding({
        twinEntityId: strip.id,
        domain: 'light_strip',
        roomId: strip.roomId,
        roomName: roomNameMap.get(strip.roomId) ?? strip.roomId,
        name: strip.name,
        capabilities: ['on_off', 'brightness', 'color_temp_kelvin'],
      })
    );
  }

  for (const l of smartState.lights) {
    slots.push(
      withBinding({
        twinEntityId: l.id,
        domain: 'light',
        roomId: l.roomId,
        roomName: roomNameMap.get(l.roomId) ?? l.roomId,
        name: l.name,
        capabilities: ['on_off', 'brightness', 'color_temp_kelvin'],
      })
    );
  }

  for (const c of smartState.curtains) {
    slots.push(
      withBinding({
        twinEntityId: c.id,
        domain: 'curtain',
        roomId: c.roomId,
        roomName: roomNameMap.get(c.roomId) ?? c.roomId,
        name: c.name,
        capabilities: ['position_percent'],
      })
    );
  }

  for (const a of smartState.acs) {
    slots.push(
      withBinding({
        twinEntityId: a.id,
        domain: 'ac',
        roomId: a.roomId,
        roomName: roomNameMap.get(a.roomId) ?? a.roomId,
        name: a.name,
        capabilities: ['on_off', 'mode_cool_heat_fan', 'target_temp_c'],
      })
    );
  }

  for (const fh of smartState.floorHeating) {
    slots.push(
      withBinding({
        twinEntityId: fh.id,
        domain: 'floor_heating',
        roomId: fh.roomId,
        roomName: roomNameMap.get(fh.roomId) ?? fh.roomId,
        name: fh.name,
        capabilities: ['on_off', 'target_temp_c', 'pipe_xray'],
      })
    );
  }

  for (const t of smartState.tvs) {
    slots.push(
      withBinding({
        twinEntityId: t.id,
        domain: 'tv',
        roomId: t.roomId,
        roomName: roomNameMap.get(t.roomId) ?? t.roomId,
        name: t.name,
        capabilities: ['on_off'],
      })
    );
  }

  for (const lk of smartState.security.locks) {
    slots.push(
      withBinding({
        twinEntityId: lk.id,
        domain: 'lock',
        roomId: lk.roomId,
        roomName: roomNameMap.get(lk.roomId) ?? lk.roomId,
        name: lk.name,
        capabilities: ['lock_unlock', 'battery_pct'],
      })
    );
  }

  for (const ct of smartState.security.contacts) {
    slots.push(
      withBinding({
        twinEntityId: ct.id,
        domain: 'contact',
        roomId: ct.roomId,
        roomName: roomNameMap.get(ct.roomId) ?? ct.roomId,
        name: ct.name,
        capabilities: ['open_closed'],
      })
    );
  }

  for (const cam of smartState.security.cameras) {
    slots.push(
      withBinding({
        twinEntityId: cam.id,
        domain: 'camera',
        roomId: cam.roomId,
        roomName: roomNameMap.get(cam.roomId) ?? cam.roomId,
        name: cam.name,
        capabilities: ['privacy_on_off', 'motion_alert', 'fov_overlay'],
      })
    );
  }

  for (const p of smartState.security.presence) {
    slots.push(
      withBinding({
        twinEntityId: p.id,
        domain: 'presence',
        roomId: p.roomId,
        roomName: roomNameMap.get(p.roomId) ?? p.roomId,
        name: p.name,
        capabilities: ['occupied'],
      })
    );
  }

  for (const h of smartState.security.hazards) {
    slots.push(
      withBinding({
        twinEntityId: h.id,
        domain: 'hazard',
        roomId: h.roomId,
        roomName: roomNameMap.get(h.roomId) ?? h.roomId,
        name: h.name,
        capabilities: [h.kind === 'smoke' ? 'smoke_alert' : 'water_leak_alert'],
      })
    );
  }

  for (const gd of smartState.garageDoors) {
    slots.push(
      withBinding({
        twinEntityId: gd.id,
        domain: 'garage_door',
        roomId: gd.roomId,
        roomName: roomNameMap.get(gd.roomId) ?? gd.roomId,
        name: gd.name,
        capabilities: ['open_percent'],
      })
    );
  }

  for (const ev of smartState.evChargers) {
    slots.push(
      withBinding({
        twinEntityId: ev.id,
        domain: 'ev_charger',
        roomId: ev.roomId,
        roomName: roomNameMap.get(ev.roomId) ?? ev.roomId,
        name: ev.name,
        capabilities: ['charging_on_off', 'power_kw', 'soc_pct'],
      })
    );
  }

  for (const v of smartState.vehicles) {
    slots.push(
      withBinding({
        twinEntityId: v.id,
        domain: 'vehicle',
        roomId: v.roomId,
        roomName: roomNameMap.get(v.roomId) ?? v.roomId,
        name: v.name,
        capabilities: ['arrive', 'depart', 'cabin_precondition'],
      })
    );
  }

  for (const r of compiled.spec.rooms) {
    slots.push(
      withBinding({
        twinEntityId: `climate_${r.id}`,
        domain: 'climate_sensor',
        roomId: r.id,
        roomName: r.name,
        name: `${r.name}温湿度传感`,
        capabilities: ['temp_c', 'humidity_pct', 'pm25'],
      })
    );
  }

  slots.push(
    withBinding({
      twinEntityId: 'meter_whole_home',
      domain: 'power_meter',
      roomId: 'all',
      roomName: '全屋',
      name: '全屋实时电表',
      capabilities: ['power_w', 'today_kwh', 'hourly_series'],
    })
  );

  return slots;
}

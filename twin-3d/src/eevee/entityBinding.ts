import type { CompiledFloorPlan } from '../core/types';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import type { EntitySlotDescriptor, SmartEntityDomain } from './protocol';

/** 双向设备绑定表：负责在 Eevee 真实设备 ID 与 3D 孪生内部实体 ID 之间无感互译 */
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

  toTwinId(id: string): string {
    return this.externalToTwin.get(id) ?? id;
  }

  toExternalId(twinId: string): string {
    return this.twinToExternal.get(twinId) ?? twinId;
  }

  getBoundExternalId(twinId: string): string | undefined {
    return this.twinToExternal.get(twinId);
  }

  exportMap(): Record<string, string> {
    return Object.fromEntries(this.twinToExternal.entries());
  }

  normalizeInboundCommand(cmd: EeveeDeviceCommand): EeveeDeviceCommand {
    return 'id' in cmd ? { ...cmd, id: this.toTwinId(cmd.id) } : cmd;
  }

  toOutboundCommand(cmd: EeveeDeviceCommand): {
    command: EeveeDeviceCommand;
    twinEntityId?: string;
    externalEntityId?: string;
  } {
    if ('id' in cmd) {
      const twinEntityId = cmd.id;
      const externalEntityId = this.toExternalId(twinEntityId);
      return { command: { ...cmd, id: externalEntityId }, twinEntityId, externalEntityId };
    }
    return { command: cmd };
  }
}

/** 扫描当前编译户型与智能状态，导出全量可绑定设备槽位供 Eevee 后台配对 */
export function discoverEntitySlots(
  compiled: CompiledFloorPlan,
  smartState: SmartHomeState,
  bindings?: EntityBindingRegistry,
): EntitySlotDescriptor[] {
  const roomNameMap = new Map(compiled.spec.rooms.map((r) => [r.id, r.name]));
  const slots: EntitySlotDescriptor[] = [];

  const push = (
    twinEntityId: string,
    domain: SmartEntityDomain,
    roomId: string,
    name: string,
    capabilities: string[],
    roomName?: string,
  ): void => {
    slots.push({
      twinEntityId,
      domain,
      roomId,
      roomName: roomName ?? roomNameMap.get(roomId) ?? roomId,
      name,
      capabilities,
      boundExternalId: bindings?.getBoundExternalId(twinEntityId),
    });
  };

  const pushGroup = <T extends { id: string; roomId: string; name: string }>(
    list: readonly T[],
    domain: SmartEntityDomain,
    capabilities: string[] | ((item: T) => string[]),
  ): void => {
    for (const item of list) {
      push(item.id, domain, item.roomId, item.name, typeof capabilities === 'function' ? capabilities(item) : capabilities);
    }
  };

  push('baseboard_strip', 'baseboard', 'all', '全屋踢脚线氛围灯带', ['on_off', 'brightness'], '全屋');
  pushGroup(smartState.lightStrips, 'light_strip', ['on_off', 'brightness', 'color_temp_kelvin']);
  pushGroup(smartState.lights, 'light', ['on_off', 'brightness', 'color_temp_kelvin']);
  pushGroup(smartState.curtains, 'curtain', ['position_percent']);
  pushGroup(smartState.acs, 'ac', ['on_off', 'mode_cool_heat_fan', 'target_temp_c']);
  pushGroup(smartState.floorHeating, 'floor_heating', ['on_off', 'target_temp_c', 'pipe_xray']);
  pushGroup(smartState.tvs, 'tv', ['on_off']);
  pushGroup(smartState.security.locks, 'lock', ['lock_unlock', 'battery_pct']);
  pushGroup(smartState.security.contacts, 'contact', ['open_closed']);
  pushGroup(smartState.security.cameras, 'camera', ['privacy_on_off', 'motion_alert', 'fov_overlay']);
  pushGroup(smartState.security.presence, 'presence', ['occupied']);
  pushGroup(smartState.security.hazards, 'hazard', (h) => [h.kind === 'smoke' ? 'smoke_alert' : 'water_leak_alert']);
  pushGroup(smartState.garageDoors, 'garage_door', ['open_percent']);
  pushGroup(smartState.evChargers, 'ev_charger', ['charging_on_off', 'power_kw', 'soc_pct']);
  pushGroup(smartState.vehicles, 'vehicle', ['arrive', 'depart', 'cabin_precondition']);
  for (const r of compiled.spec.rooms) {
    push(`climate_${r.id}`, 'climate_sensor', r.id, `${r.name}温湿度传感`, ['temp_c', 'humidity_pct', 'pm25'], r.name);
  }
  push('meter_whole_home', 'power_meter', 'all', '全屋实时电表', ['power_w', 'today_kwh', 'hourly_series'], '全屋');

  return slots;
}

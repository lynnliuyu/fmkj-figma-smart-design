import { z } from 'zod';
import { floorPlanSchema } from '../core/schema';
import type {
  AcDesignMode,
  CinemaCameraPresetId,
  FloorPlanSpec,
  LightingDesignMode,
  StudioTheme,
  WeatherType,
} from '../core/types';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { EeveeProjectTwinPayload } from './pointMapCompiler';

export const EEVEE_PROTOCOL_VERSION = '1.0' as const;

export type EeveeEmbedMode = 'standalone' | 'design' | 'share' | 'live' | 'hero';

export type HeroShowcaseStage =
  | 'plan_2d'
  | 'normalize'
  | 'points'
  | '3d_day'
  | '3d_night'
  | '3d_heating'
  | 'quote'
  | 'closing';

export type SmartEntityDomain =
  | 'light'
  | 'light_strip'
  | 'baseboard'
  | 'curtain'
  | 'ac'
  | 'floor_heating'
  | 'tv'
  | 'lock'
  | 'contact'
  | 'camera'
  | 'presence'
  | 'hazard'
  | 'climate_sensor'
  | 'power_meter'
  | 'garage_door'
  | 'ev_charger'
  | 'vehicle';

/** 3D 孪生自动发现的可绑定设备槽位描述（上报给 Eevee 用于设备映射） */
export interface EntitySlotDescriptor {
  twinEntityId: string;
  domain: SmartEntityDomain;
  roomId: string;
  roomName: string;
  name: string;
  capabilities: string[];
  boundExternalId?: string;
}

const deviceCommandSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('scene'),
    sceneId: z.enum(['home', 'warm_vibe', 'soft_glow', 'cinema', 'bright', 'night', 'away']),
  }),
  z.object({ type: z.literal('lighting_design'), mode: z.enum(['main_light', 'no_main_light']) }),
  z.object({ type: z.literal('ac_design'), mode: z.enum(['central', 'wall_split']) }),
  z.object({
    type: z.literal('light'),
    id: z.string().min(1),
    on: z.boolean().optional(),
    brightness: z.number().min(0).max(100).optional(),
    kelvin: z.number().min(2000).max(7000).optional(),
  }),
  z.object({
    type: z.literal('light_strip'),
    id: z.string().min(1),
    on: z.boolean().optional(),
    brightness: z.number().min(0).max(100).optional(),
    kelvin: z.number().min(2000).max(7000).optional(),
  }),
  z.object({
    type: z.literal('baseboard'),
    on: z.boolean().optional(),
    brightness: z.number().min(0).max(100).optional(),
  }),
  z.object({
    type: z.literal('curtain'),
    id: z.string().min(1),
    openPercent: z.number().min(0).max(100),
  }),
  z.object({
    type: z.literal('ac'),
    id: z.string().min(1),
    on: z.boolean().optional(),
    mode: z.enum(['cool', 'heat', 'fan']).optional(),
    targetTemp: z.number().min(16).max(30).optional(),
  }),
  z.object({
    type: z.literal('floor_heating'),
    id: z.string().min(1),
    on: z.boolean().optional(),
    targetTemp: z.number().min(16).max(30).optional(),
  }),
  z.object({
    type: z.literal('floor_heating_all'),
    on: z.boolean(),
    targetTemp: z.number().min(16).max(30).optional(),
  }),
  z.object({
    type: z.literal('floor_heating_xray'),
    visible: z.boolean(),
  }),
  z.object({ type: z.literal('tv'), id: z.string().min(1), on: z.boolean() }),
  z.object({
    type: z.literal('appliance'),
    id: z.string().min(1),
    on: z.boolean().optional(),
    mode: z.enum(['auto', 'boost', 'quiet']).optional(),
  }),
  z.object({
    type: z.literal('security.arm'),
    armMode: z.enum(['disarmed', 'home_armed', 'away_armed']),
  }),
  z.object({ type: z.literal('security.lock'), id: z.string().min(1), locked: z.boolean() }),
  z.object({ type: z.literal('security.contact'), id: z.string().min(1), open: z.boolean() }),
  z.object({
    type: z.literal('security.camera'),
    id: z.string().min(1),
    on: z.boolean(),
    motionDetected: z.boolean().optional(),
  }),
  z.object({ type: z.literal('security.presence'), id: z.string().min(1), occupied: z.boolean() }),
  z.object({ type: z.literal('security.hazard'), id: z.string().min(1), triggered: z.boolean() }),
  z.object({
    type: z.literal('garage_door'),
    id: z.string().min(1),
    openPercent: z.number().min(0).max(100),
  }),
  z.object({
    type: z.literal('ev_charger'),
    id: z.string().min(1),
    charging: z.boolean(),
    powerKw: z.number().min(0).max(50).optional(),
    socPct: z.number().min(0).max(100).optional(),
  }),
  z.object({ type: z.literal('vehicle.arrive'), id: z.string().min(1) }),
  z.object({ type: z.literal('vehicle.depart'), id: z.string().min(1) }),
  z.object({
    type: z.literal('vehicle.precondition'),
    id: z.string().min(1),
    mode: z.enum(['off', 'cooling', 'heating']),
    targetTempC: z.number().min(16).max(30).optional(),
  }),
]);

const eeveeSheetPayloadSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().nullable().optional(),
  width: z.number().positive(),
  height: z.number().positive(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  mmPerUnit: z.number().positive().nullable().optional(),
  sourceWidth: z.number().positive().optional(),
  sourceHeight: z.number().positive().optional(),
  contentBox: z
    .object({
      x: z.number().min(0),
      y: z.number().min(0),
      width: z.number().positive(),
      height: z.number().positive(),
    })
    .optional(),
});

const eeveeAreaPayloadSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  areaType: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive(),
  height: z.number().positive(),
  poly: z.array(z.tuple([z.number().finite(), z.number().finite()])).optional(),
});

const eeveePointPayloadSchema = z.object({
  id: z.string().min(1),
  code: z.string(),
  deviceType: z.string().min(1),
  productId: z.string().nullable().optional(),
  productName: z.string().nullable().optional(),
  productModel: z.string().nullable().optional(),
  brandName: z.string().nullable().optional(),
  productImageUrl: z.string().nullable().optional(),
  categoryName: z.string().nullable().optional(),
  unitPrice: z.number().finite().nullable().optional(),
  quoteId: z.string().nullable().optional(),
  quoteItemId: z.string().nullable().optional(),
  quoteQty: z.number().finite().nullable().optional(),
  coverageRadiusMm: z.number().positive().nullable().optional(),
  coverageAngleDeg: z.number().min(10).max(350).nullable().optional(),
  areaId: z.string().nullable().optional(),
  cx: z.number().finite().optional(),
  cy: z.number().finite().optional(),
  rx: z.number().finite().nullable().optional(),
  ry: z.number().finite().nullable().optional(),
  angle: z.number().finite().optional(),
  stripPath: z
    .array(z.tuple([z.number().finite(), z.number().finite()]))
    .nullish()
    .transform((v) => v ?? undefined),
  stripLengthMm: z.number().finite().nonnegative().nullable().optional(),
  customData: z.record(z.unknown()).optional(),
});

const eeveeQuoteContextSchema = z.object({
  hasQuote: z.boolean(),
  quoteId: z.string().nullable().optional(),
  quoteName: z.string().nullable().optional(),
  isFinalized: z.boolean(),
  lockDesignModes: z.boolean(),
  lockReason: z.string().nullable().optional(),
  derivedLightingMode: z.enum(['main_light', 'no_main_light']),
  derivedAcMode: z.enum(['central', 'wall_split']),
});

const eeveeProjectTwinPayloadSchema = z.object({
  projectId: z.string().min(1),
  projectName: z.string().min(1),
  community: z.string().optional(),
  platform: z.string().optional(),
  sheet: eeveeSheetPayloadSchema.nullable().optional(),
  areas: z.array(eeveeAreaPayloadSchema).optional(),
  points: z.array(eeveePointPayloadSchema).optional(),
  quoteContext: eeveeQuoteContextSchema.nullable().optional(),
  shell: z.object({
    backdrop2d: floorPlanSchema.shape.meta.shape.backdrop2d,
    walls: floorPlanSchema.shape.walls,
    openings: floorPlanSchema.shape.openings,
    rooms: floorPlanSchema.shape.rooms.optional(),
    furniture: floorPlanSchema.shape.items.optional(),
    zones: floorPlanSchema.shape.zones,
    lightingDesignMode: z.enum(['main_light', 'no_main_light']).optional(),
    acDesignMode: z.enum(['central', 'wall_split']).optional(),
    standards: floorPlanSchema.shape.meta.shape.standards,
    itemColorOverrides: z.record(z.string()).optional(),
    entityBindings: z.record(z.string()).optional(),
  }),
});

/** Eevee -> 3D 孪生入站消息协议 */
export const eeveeInboundMessageSchema = z.discriminatedUnion('kind', [
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:init_plan'),
    plan: floorPlanSchema,
    bindings: z.record(z.string()).optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:init_from_project'),
    project: eeveeProjectTwinPayloadSchema,
    embedMode: z.enum(['standalone', 'design', 'share', 'live', 'hero']).optional(),
    initialViewMode: z.enum(['2d', '3d']).optional(),
    autoPlayMorph: z.boolean().optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:bind_entities'),
    /** key = twinEntityId, value = Eevee externalId */
    bindings: z.record(z.string()),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:state_patch'),
    /** 支持一次推送单条或多条状态更新（id 可传外部 Eevee ID 或内部 twinEntityId） */
    commands: z.array(deviceCommandSchema).min(1),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:telemetry_override'),
    /** 允许 Eevee 直接推送真实温湿度、PM2.5 与电表功耗数据覆盖模拟值 */
    totalPowerW: z.number().min(0).optional(),
    todayEnergyKwh: z.number().min(0).optional(),
    hourlyEnergySeries: z.array(z.number().min(0)).optional(),
    rooms: z
      .record(
        z.object({
          tempC: z.number().optional(),
          humidityPct: z.number().min(0).max(100).optional(),
          pm25: z.number().min(0).optional(),
        })
      )
      .optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:camera_focus'),
    roomId: z.string().min(1).optional(),
    preset: z.enum(['iso', 'perspective', 'top']).optional(),
    cinemaPreset: z.enum(['overview', 'living_golden', 'master_mood', 'kitchen_bath']).optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_viewport_active'),
    active: z.boolean(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_view_mode'),
    viewMode: z.enum(['2d', '3d']),
    animate: z.boolean().optional(),
    durationSec: z.number().min(0.4).max(8).optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:highlight_points'),
    pointIds: z.array(z.string().min(1)),
    focus: z.boolean().optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:request_snapshot'),
    requestId: z.string().min(1),
    maxWidth: z.number().min(640).max(3840).optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_mood'),
    theme: z.enum(['night', 'mist', 'sunny', 'sunset']),
    translucentMode: z.boolean().optional(),
    weather: z.enum(['clear', 'cloudy', 'rain', 'snow']).optional(),
    solarHour: z.number().min(0).max(24).optional(),
    lightingDesignMode: z.enum(['main_light', 'no_main_light']).optional(),
    acDesignMode: z.enum(['central', 'wall_split']).optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_wifi_coverage'),
    visible: z.boolean(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_theme'),
    theme: z.enum(['night', 'mist', 'sunny', 'sunset']),
    solarHour: z.number().min(0).max(24).optional(),
    weather: z.enum(['clear', 'cloudy', 'rain', 'snow']).optional(),
    translucentMode: z.boolean().optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_mep_highlight'),
    enabled: z.boolean(),
    showEdges: z.boolean().optional(),
    showAnnotations: z.boolean().optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_floor_heating_xray'),
    visible: z.boolean(),
    turnOnAllZones: z.boolean().optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_scene'),
    sceneId: z.enum(['home', 'warm_vibe', 'soft_glow', 'cinema', 'bright', 'night', 'away']),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_hero_progress'),
    progress: z.number().min(0).max(1),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:set_hero_stage'),
    stage: z.enum([
      'plan_2d',
      'normalize',
      'points',
      '3d_day',
      '3d_night',
      '3d_heating',
      'quote',
      'closing',
    ]),
    animateMorph: z.boolean().optional(),
    durationSec: z.number().min(0.4).max(8).optional(),
  }),
  z.object({
    protocol: z.literal(EEVEE_PROTOCOL_VERSION).optional(),
    kind: z.literal('eevee:command_ack'),
    requestId: z.string().min(1),
    ok: z.boolean(),
    error: z.string().optional(),
  }),
]);

export type EeveeInboundMessage =
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:init_plan';
      plan: FloorPlanSpec;
      bindings?: Record<string, string>;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:init_from_project';
      project: EeveeProjectTwinPayload;
      embedMode?: EeveeEmbedMode;
      initialViewMode?: '2d' | '3d';
      autoPlayMorph?: boolean;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:bind_entities';
      bindings: Record<string, string>;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:state_patch';
      commands: EeveeDeviceCommand[];
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:telemetry_override';
      totalPowerW?: number;
      todayEnergyKwh?: number;
      hourlyEnergySeries?: number[];
      rooms?: Record<string, { tempC?: number; humidityPct?: number; pm25?: number }>;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:camera_focus';
      roomId?: string;
      preset?: 'iso' | 'perspective' | 'top';
      cinemaPreset?: CinemaCameraPresetId;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_viewport_active';
      active: boolean;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_view_mode';
      viewMode: '2d' | '3d';
      animate?: boolean;
      durationSec?: number;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:highlight_points';
      pointIds: string[];
      focus?: boolean;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:request_snapshot';
      requestId: string;
      maxWidth?: number;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_mood';
      theme: StudioTheme;
      translucentMode?: boolean;
      weather?: WeatherType;
      solarHour?: number;
      lightingDesignMode?: LightingDesignMode;
      acDesignMode?: AcDesignMode;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_wifi_coverage';
      visible: boolean;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_theme';
      theme: StudioTheme;
      solarHour?: number;
      weather?: WeatherType;
      translucentMode?: boolean;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_mep_highlight';
      enabled: boolean;
      showEdges?: boolean;
      showAnnotations?: boolean;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_floor_heating_xray';
      visible: boolean;
      turnOnAllZones?: boolean;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_scene';
      sceneId: 'home' | 'warm_vibe' | 'soft_glow' | 'cinema' | 'bright' | 'night' | 'away';
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_hero_progress';
      progress: number;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:set_hero_stage';
      stage: HeroShowcaseStage;
      animateMorph?: boolean;
      durationSec?: number;
    }
  | {
      protocol?: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'eevee:command_ack';
      requestId: string;
      ok: boolean;
      error?: string;
    };

/** 3D 孪生 -> Eevee 出站事件协议 */
export type EeveeOutboundMessage =
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:ready';
      planId: string;
      entityCount: number;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:entities_discovered';
      planId: string;
      entities: EntitySlotDescriptor[];
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:device_intent';
      requestId: string;
      timestamp: number;
      /** 已自动映射回外部 Eevee 设备 ID（未绑定时保留 twinEntityId） */
      command: EeveeDeviceCommand;
      twinEntityId?: string;
      externalEntityId?: string;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:room_selected';
      roomId: string | 'all';
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:item_selected';
      itemId: string | null;
      assetId: string | null;
      roomId: string | null;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:device_toggled';
      category:
        | 'lock_door_window'
        | 'curtain'
        | 'ac'
        | 'washer'
        | 'hood'
        | 'purifier'
        | 'switch_panel'
        | 'fridge'
        | 'tv'
        | 'bathroom'
        | 'network'
        | 'garage_door'
        | 'ev_charger'
        | 'vehicle';
      entityId: string;
      label: string;
      actionText: string;
      active: boolean;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:point_selected';
      pointId: string | null;
      pointCode?: string;
      deviceType?: string;
      deviceLabel?: string | null;
      categoryName?: string | null;
      productId?: string | null;
      productName?: string | null;
      productModel?: string | null;
      brandName?: string | null;
      productImageUrl?: string | null;
      unitPrice?: number | null;
      quoteId?: string | null;
      quoteItemId?: string | null;
      quoteQty?: number | null;
      itemId?: string | null;
      roomId?: string | null;
      roomName?: string | null;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:open_quote_item';
      pointId: string;
      quoteId?: string | null;
      quoteItemId?: string | null;
      productId?: string | null;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:view_mode_changed';
      viewMode: '2d' | '3d';
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:snapshot_ready';
      requestId: string;
      ok: boolean;
      dataUrl?: string;
      width?: number;
      height?: number;
      error?: string;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:hero_wheel';
      deltaY: number;
    }
  | {
      protocol: typeof EEVEE_PROTOCOL_VERSION;
      kind: 'twin:loading_progress';
      percent: number;
      stage: string;
      loadedCount: number;
      totalCount: number;
      loadedBytes: number;
      totalBytes: number;
      done: boolean;
    };

/** 校验来自外部 WebSocket / postMessage 的原始 Eevee 消息 */
export function parseEeveeInboundMessage(
  raw: unknown
): { ok: true; message: EeveeInboundMessage } | { ok: false; error: string } {
  const res = eeveeInboundMessageSchema.safeParse(raw);
  if (!res.success) {
    return {
      ok: false,
      error: res.error.issues
        .slice(0, 4)
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('; '),
    };
  }
  return { ok: true, message: res.data as EeveeInboundMessage };
}

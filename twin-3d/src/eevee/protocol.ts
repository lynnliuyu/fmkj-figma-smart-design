import { floorPlanFieldValidators, floorPlanSchema } from '../core/schema';
import type { AcDesignMode, CinemaCameraPresetId, FloorPlanSpec, LightingDesignMode, StudioTheme, WeatherType } from '../core/types';
import {
  createSchema, vAny, vArr, vBool, vEnum, vLit, vNullishToUndef, vNullOpt,
  vNum, vObj, vOpt, vRec, vStr, vUnion, vVec2, type Validator,
} from '../core/validate';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { EeveeProjectTwinPayload } from './pointMapCompiler';

export const EEVEE_PROTOCOL_VERSION = '1.0' as const;
export type EeveeEmbedMode = 'standalone' | 'design' | 'share' | 'live' | 'hero';
export type HeroShowcaseStage = 'plan_2d' | 'normalize' | 'points' | '3d_day' | '3d_night' | '3d_heating' | 'quote' | 'closing';
export type SmartEntityDomain =
  | 'light' | 'light_strip' | 'baseboard' | 'curtain' | 'ac' | 'floor_heating' | 'tv'
  | 'lock' | 'contact' | 'camera' | 'presence' | 'hazard' | 'climate_sensor' | 'power_meter'
  | 'garage_door' | 'ev_charger' | 'vehicle';

export interface EntitySlotDescriptor {
  twinEntityId: string; domain: SmartEntityDomain; roomId: string; roomName: string;
  name: string; capabilities: string[]; boundExternalId?: string;
}

const str1 = vStr(true), strOpt = vOpt(vStr()), strNullOpt = vNullOpt(vStr()), boolOpt = vOpt(vBool);
const fin = vNum(), finOpt = vOpt(fin), finNullOpt = vNullOpt(fin), pos = vNum({ positive: true }), posOpt = vOpt(pos);
const nonNeg = vNum({ min: 0 }), pct = vNum({ min: 0, max: 100 }), pctOpt = vOpt(pct);
const tempOpt = vOpt(vNum({ min: 16, max: 30 })), kelvinOpt = vOpt(vNum({ min: 2000, max: 7000 }));
const sceneEnum = vEnum(['home', 'warm_vibe', 'soft_glow', 'cinema', 'bright', 'night', 'away']);
const lightModeEnum = vEnum(['main_light', 'no_main_light']);
const acModeEnum = vEnum(['central', 'wall_split']);
const themeEnum = vEnum(['night', 'mist', 'sunny', 'sunset']);
const weatherEnum = vEnum(['clear', 'cloudy', 'rain', 'snow']);
const viewModeEnum = vEnum(['2d', '3d']);
const heroStageEnum = vEnum(['plan_2d', 'normalize', 'points', '3d_day', '3d_night', '3d_heating', 'quote', 'closing']);
const durationOpt = vOpt(vNum({ min: 0.4, max: 8 })), solarOpt = vOpt(vNum({ min: 0, max: 24 }));
const strRec = vRec(vStr()), protoOpt = vOpt(vLit(EEVEE_PROTOCOL_VERSION));

const msg = (kind: string, fields: Record<string, Validator<unknown>>) => vObj({ protocol: protoOpt, kind: vLit(kind), ...fields });
const lightCmd = (type: string) => vObj({ type: vLit(type), id: str1, on: boolOpt, brightness: pctOpt, kelvin: kelvinOpt });

const deviceCommandV = vUnion('type', {
  scene: vObj({ type: vLit('scene'), sceneId: sceneEnum }),
  lighting_design: vObj({ type: vLit('lighting_design'), mode: lightModeEnum }),
  ac_design: vObj({ type: vLit('ac_design'), mode: acModeEnum }),
  light: lightCmd('light'),
  light_strip: lightCmd('light_strip'),
  baseboard: vObj({ type: vLit('baseboard'), on: boolOpt, brightness: pctOpt }),
  curtain: vObj({ type: vLit('curtain'), id: str1, openPercent: pct }),
  ac: vObj({ type: vLit('ac'), id: str1, on: boolOpt, mode: vOpt(vEnum(['cool', 'heat', 'fan'])), targetTemp: tempOpt }),
  floor_heating: vObj({ type: vLit('floor_heating'), id: str1, on: boolOpt, targetTemp: tempOpt }),
  floor_heating_all: vObj({ type: vLit('floor_heating_all'), on: vBool, targetTemp: tempOpt }),
  floor_heating_xray: vObj({ type: vLit('floor_heating_xray'), visible: vBool }),
  tv: vObj({ type: vLit('tv'), id: str1, on: vBool }),
  appliance: vObj({ type: vLit('appliance'), id: str1, on: boolOpt, mode: vOpt(vEnum(['auto', 'boost', 'quiet'])) }),
  'security.arm': vObj({ type: vLit('security.arm'), armMode: vEnum(['disarmed', 'home_armed', 'away_armed']) }),
  'security.lock': vObj({ type: vLit('security.lock'), id: str1, locked: vBool }),
  'security.contact': vObj({ type: vLit('security.contact'), id: str1, open: vBool }),
  'security.camera': vObj({ type: vLit('security.camera'), id: str1, on: vBool, motionDetected: boolOpt }),
  'security.presence': vObj({ type: vLit('security.presence'), id: str1, occupied: vBool }),
  'security.hazard': vObj({ type: vLit('security.hazard'), id: str1, triggered: vBool }),
  garage_door: vObj({ type: vLit('garage_door'), id: str1, openPercent: pct }),
  ev_charger: vObj({ type: vLit('ev_charger'), id: str1, charging: vBool, powerKw: vOpt(vNum({ min: 0, max: 50 })), socPct: pctOpt }),
  'vehicle.arrive': vObj({ type: vLit('vehicle.arrive'), id: str1 }),
  'vehicle.depart': vObj({ type: vLit('vehicle.depart'), id: str1 }),
  'vehicle.precondition': vObj({ type: vLit('vehicle.precondition'), id: str1, mode: vEnum(['off', 'cooling', 'heating']), targetTempC: tempOpt }),
});

const eeveeProjectTwinPayloadV = vObj({
  projectId: str1, projectName: str1, community: strOpt, platform: strOpt,
  sheet: vNullOpt(vObj({
    id: str1, name: str1, imageUrl: strNullOpt, width: pos, height: pos, x: finOpt, y: finOpt,
    mmPerUnit: vNullOpt(pos), sourceWidth: posOpt, sourceHeight: posOpt,
    contentBox: vOpt(vObj({ x: nonNeg, y: nonNeg, width: pos, height: pos })),
  })),
  areas: vOpt(vArr(vObj({ id: str1, name: str1, areaType: str1, x: fin, y: fin, width: pos, height: pos, poly: vOpt(vArr(vVec2)) }))),
  points: vOpt(vArr(vObj({
    id: str1, code: vStr(), deviceType: str1,
    productId: strNullOpt, productName: strNullOpt, productModel: strNullOpt,
    brandName: strNullOpt, productImageUrl: strNullOpt, categoryName: strNullOpt,
    unitPrice: finNullOpt, quoteId: strNullOpt, quoteItemId: strNullOpt, quoteQty: finNullOpt,
    coverageRadiusMm: vNullOpt(pos), coverageAngleDeg: vNullOpt(vNum({ min: 10, max: 350 })),
    areaId: strNullOpt, cx: finOpt, cy: finOpt, rx: finNullOpt, ry: finNullOpt, angle: finOpt,
    stripPath: vNullishToUndef(vArr(vVec2)), stripLengthMm: vNullOpt(nonNeg), customData: vOpt(vRec(vAny)),
  }))),
  quoteContext: vNullOpt(vObj({
    hasQuote: vBool, quoteId: strNullOpt, quoteName: strNullOpt, isFinalized: vBool,
    lockDesignModes: vBool, lockReason: strNullOpt, derivedLightingMode: lightModeEnum, derivedAcMode: acModeEnum,
  })),
  shell: vObj({
    backdrop2d: floorPlanFieldValidators.backdrop2dOpt, walls: floorPlanFieldValidators.walls,
    openings: floorPlanFieldValidators.openings, rooms: vOpt(floorPlanFieldValidators.rooms),
    furniture: vOpt(floorPlanFieldValidators.items), zones: floorPlanFieldValidators.zonesOpt,
    lightingDesignMode: vOpt(lightModeEnum), acDesignMode: vOpt(acModeEnum),
    standards: floorPlanFieldValidators.standardsOpt, itemColorOverrides: vOpt(strRec), entityBindings: vOpt(strRec),
  }),
});

export const eeveeInboundMessageSchema = createSchema<EeveeInboundMessage>(
  vUnion('kind', {
    'eevee:init_plan': msg('eevee:init_plan', { plan: floorPlanSchema._v, bindings: vOpt(strRec) }),
    'eevee:init_from_project': msg('eevee:init_from_project', {
      project: eeveeProjectTwinPayloadV, embedMode: vOpt(vEnum(['standalone', 'design', 'share', 'live', 'hero'])),
      initialViewMode: vOpt(viewModeEnum), autoPlayMorph: boolOpt,
    }),
    'eevee:bind_entities': msg('eevee:bind_entities', { bindings: strRec }),
    'eevee:state_patch': msg('eevee:state_patch', { commands: vArr(deviceCommandV, 1) }),
    'eevee:telemetry_override': msg('eevee:telemetry_override', {
      totalPowerW: vOpt(nonNeg), todayEnergyKwh: vOpt(nonNeg), hourlyEnergySeries: vOpt(vArr(nonNeg)),
      rooms: vOpt(vRec(vObj({ tempC: vOpt(vNum({ finite: false })), humidityPct: pctOpt, pm25: vOpt(nonNeg) }))),
    }),
    'eevee:camera_focus': msg('eevee:camera_focus', {
      roomId: vOpt(str1), preset: vOpt(vEnum(['iso', 'perspective', 'top'])),
      cinemaPreset: vOpt(vEnum(['overview', 'living_golden', 'master_mood', 'kitchen_bath'])),
    }),
    'eevee:set_viewport_active': msg('eevee:set_viewport_active', { active: vBool }),
    'eevee:set_view_mode': msg('eevee:set_view_mode', { viewMode: viewModeEnum, animate: boolOpt, durationSec: durationOpt }),
    'eevee:highlight_points': msg('eevee:highlight_points', { pointIds: vArr(str1), focus: boolOpt }),
    'eevee:request_snapshot': msg('eevee:request_snapshot', { requestId: str1, maxWidth: vOpt(vNum({ min: 640, max: 3840 })) }),
    'eevee:set_mood': msg('eevee:set_mood', {
      theme: themeEnum, translucentMode: boolOpt, weather: vOpt(weatherEnum),
      solarHour: solarOpt, lightingDesignMode: vOpt(lightModeEnum), acDesignMode: vOpt(acModeEnum),
    }),
    'eevee:set_wifi_coverage': msg('eevee:set_wifi_coverage', { visible: vBool }),
    'eevee:toggle_wifi': msg('eevee:toggle_wifi', { visible: boolOpt }),
    'eevee:set_theme': msg('eevee:set_theme', { theme: themeEnum, solarHour: solarOpt, weather: vOpt(weatherEnum), translucentMode: boolOpt }),
    'eevee:set_weather': msg('eevee:set_weather', { weather: weatherEnum }),
    'eevee:set_backdrop_style': msg('eevee:set_backdrop_style', { style: vEnum(['pure', 'city', 'garden']) }),
    'eevee:set_solar_hour': msg('eevee:set_solar_hour', { solarHour: vNum({ min: 0, max: 24 }) }),
    'eevee:set_mep_highlight': msg('eevee:set_mep_highlight', { enabled: vBool, showEdges: boolOpt, showAnnotations: boolOpt }),
    'eevee:set_floor_heating_xray': msg('eevee:set_floor_heating_xray', { visible: vBool, turnOnAllZones: boolOpt }),
    'eevee:set_scene': msg('eevee:set_scene', { sceneId: sceneEnum }),
    'eevee:apply_scene': msg('eevee:apply_scene', { sceneId: sceneEnum }),
    'eevee:toggle_smart_panel': msg('eevee:toggle_smart_panel', { collapsed: boolOpt }),
    'eevee:set_smart_panel_open': msg('eevee:set_smart_panel_open', { open: vBool }),
    'eevee:set_hud_mode': msg('eevee:set_hud_mode', { hud: vEnum(['default', 'frameless']) }),
    'eevee:set_hero_progress': msg('eevee:set_hero_progress', { progress: vNum({ min: 0, max: 1 }) }),
    'eevee:set_hero_stage': msg('eevee:set_hero_stage', { stage: heroStageEnum, animateMorph: boolOpt, durationSec: durationOpt }),
    'eevee:first_person_tour': msg('eevee:first_person_tour', {
      action: vEnum(['start', 'pause', 'resume', 'stop', 'restart', 'jump', 'seek']),
      actIndex: vOpt(vNum({ min: 0, max: 5 })), timeSec: vOpt(vNum({ min: 0, max: 60 })),
    }),
    'eevee:record_reel': msg('eevee:record_reel', {
      requestId: str1,
      durationSec: vOpt(vNum({ min: 3, max: 20 })),
      fps: vOpt(vNum({ min: 15, max: 60 })),
    }),
    'eevee:cancel_reel': msg('eevee:cancel_reel', { requestId: strOpt }),
    'eevee:command_ack': msg('eevee:command_ack', { requestId: str1, ok: vBool, error: strOpt }),
  }),
);

type InboundBase = { protocol?: typeof EEVEE_PROTOCOL_VERSION };
type SceneIdLit = 'home' | 'warm_vibe' | 'soft_glow' | 'cinema' | 'bright' | 'night' | 'away';

export type EeveeInboundMessage = InboundBase & (
  | { kind: 'eevee:init_plan'; plan: FloorPlanSpec; bindings?: Record<string, string> }
  | { kind: 'eevee:init_from_project'; project: EeveeProjectTwinPayload; embedMode?: EeveeEmbedMode; initialViewMode?: '2d' | '3d'; autoPlayMorph?: boolean }
  | { kind: 'eevee:bind_entities'; bindings: Record<string, string> }
  | { kind: 'eevee:state_patch'; commands: EeveeDeviceCommand[] }
  | { kind: 'eevee:telemetry_override'; totalPowerW?: number; todayEnergyKwh?: number; hourlyEnergySeries?: number[]; rooms?: Record<string, { tempC?: number; humidityPct?: number; pm25?: number }> }
  | { kind: 'eevee:camera_focus'; roomId?: string; preset?: 'iso' | 'perspective' | 'top'; cinemaPreset?: CinemaCameraPresetId }
  | { kind: 'eevee:set_viewport_active'; active: boolean }
  | { kind: 'eevee:set_view_mode'; viewMode: '2d' | '3d'; animate?: boolean; durationSec?: number }
  | { kind: 'eevee:highlight_points'; pointIds: string[]; focus?: boolean }
  | { kind: 'eevee:request_snapshot'; requestId: string; maxWidth?: number }
  | { kind: 'eevee:set_mood'; theme: StudioTheme; translucentMode?: boolean; weather?: WeatherType; solarHour?: number; lightingDesignMode?: LightingDesignMode; acDesignMode?: AcDesignMode }
  | { kind: 'eevee:set_wifi_coverage'; visible: boolean }
  | { kind: 'eevee:toggle_wifi'; visible?: boolean }
  | { kind: 'eevee:set_theme'; theme: StudioTheme; solarHour?: number; weather?: WeatherType; translucentMode?: boolean }
  | { kind: 'eevee:set_weather'; weather: WeatherType }
  | { kind: 'eevee:set_backdrop_style'; style: 'pure' | 'city' | 'garden' }
  | { kind: 'eevee:set_solar_hour'; solarHour: number }
  | { kind: 'eevee:set_mep_highlight'; enabled: boolean; showEdges?: boolean; showAnnotations?: boolean }
  | { kind: 'eevee:set_floor_heating_xray'; visible: boolean; turnOnAllZones?: boolean }
  | { kind: 'eevee:set_scene'; sceneId: SceneIdLit }
  | { kind: 'eevee:apply_scene'; sceneId: SceneIdLit }
  | { kind: 'eevee:toggle_smart_panel'; collapsed?: boolean }
  | { kind: 'eevee:set_smart_panel_open'; open: boolean }
  | { kind: 'eevee:set_hud_mode'; hud: 'default' | 'frameless' }
  | { kind: 'eevee:set_hero_progress'; progress: number }
  | { kind: 'eevee:set_hero_stage'; stage: HeroShowcaseStage; animateMorph?: boolean; durationSec?: number }
  | { kind: 'eevee:first_person_tour'; action: 'start' | 'pause' | 'resume' | 'stop' | 'restart' | 'jump' | 'seek'; actIndex?: number; timeSec?: number }
  | { kind: 'eevee:record_reel'; requestId: string; durationSec?: number; fps?: number }
  | { kind: 'eevee:cancel_reel'; requestId?: string }
  | { kind: 'eevee:command_ack'; requestId: string; ok: boolean; error?: string }
);

export type EeveeOutboundMessage = { protocol: typeof EEVEE_PROTOCOL_VERSION } & (
  | { kind: 'twin:ready'; planId: string; entityCount: number }
  | { kind: 'twin:entities_discovered'; planId: string; entities: EntitySlotDescriptor[] }
  | { kind: 'twin:device_intent'; requestId: string; timestamp: number; command: EeveeDeviceCommand; twinEntityId?: string; externalEntityId?: string }
  | { kind: 'twin:room_selected'; roomId: string | 'all' }
  | { kind: 'twin:item_selected'; itemId: string | null; assetId: string | null; roomId: string | null }
  | {
      kind: 'twin:device_toggled';
      category: 'lock_door_window' | 'curtain' | 'ac' | 'washer' | 'hood' | 'purifier' | 'switch_panel' | 'fridge' | 'tv' | 'bathroom' | 'network' | 'garage_door' | 'ev_charger' | 'vehicle';
      entityId: string; label: string; actionText: string; active: boolean;
    }
  | {
      kind: 'twin:point_selected'; pointId: string | null; pointCode?: string; deviceType?: string; deviceLabel?: string | null;
      categoryName?: string | null; productId?: string | null; productName?: string | null; productModel?: string | null;
      brandName?: string | null; productImageUrl?: string | null; unitPrice?: number | null;
      quoteId?: string | null; quoteItemId?: string | null; quoteQty?: number | null;
      itemId?: string | null; roomId?: string | null; roomName?: string | null;
    }
  | { kind: 'twin:open_quote_item'; pointId: string; quoteId?: string | null; quoteItemId?: string | null; productId?: string | null }
  | { kind: 'twin:view_mode_changed'; viewMode: '2d' | '3d' }
  | { kind: 'eevee:smart_panel_state'; open: boolean }
  | { kind: 'twin:snapshot_ready'; requestId: string; ok: boolean; dataUrl?: string; width?: number; height?: number; error?: string }
  | { kind: 'twin:hero_wheel'; deltaY: number }
  | { kind: 'twin:loading_progress'; percent: number; stage: string; loadedCount: number; totalCount: number; loadedBytes: number; totalBytes: number; done: boolean }
  | { kind: 'twin:first_person_tour_state'; active: boolean; status: 'idle' | 'playing' | 'paused' | 'completed'; actIndex: number; actTitle: string; actSubtitle: string; elapsedSec: number; durationSec: number }
  | { kind: 'eevee:reel_progress'; requestId: string; elapsedSec: number; durationSec: number; progress: number; stage: 'orbit' | 'focus' | 'pullback'; sceneCue?: string }
  | { kind: 'eevee:reel_ready'; requestId: string; mimeType: string; extension: 'mp4' | 'webm'; durationSec: number; width: number; height: number; sizeBytes: number; buffer: ArrayBuffer }
  | { kind: 'eevee:reel_error'; requestId: string; code: 'unsupported' | 'cancelled' | 'busy' | 'not_ready' | 'failed'; error: string }
);

export function parseEeveeInboundMessage(raw: unknown): { ok: true; message: EeveeInboundMessage } | { ok: false; error: string } {
  const res = eeveeInboundMessageSchema.safeParse(raw);
  if (!res.success) {
    return { ok: false, error: res.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || 'root'}: ${i.message}`).join('; ') };
  }
  return { ok: true, message: res.data };
}

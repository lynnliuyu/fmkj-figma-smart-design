import { ALL_ASSETS, getAssetDefinition } from '../assets/registry';
import { compileFloorPlan, type VehiclePhysicalDoorwayStatus } from '../core/sceneCompiler';
import { buildCompactAiManifest } from '../core/schema';
import type {
  AcDesignMode, CameraPreset, CinemaCameraPresetId, CompiledFloorPlan,
  FloorPlanSpec, LightingDesignMode, StudioTheme, WeatherType,
} from '../core/types';
import { defaultSolarHourForTheme, themeFromSolarHour } from '../smart/solarLighting';
import { EntityBindingRegistry, discoverEntitySlots } from '../eevee/entityBinding';
import {
  compileEeveeProjectToFloorPlan, type CompiledEeveeProjectResult,
  type EeveeCompiledPointMeta, type EeveeProjectTwinPayload, type EeveeQuoteContext,
} from '../eevee/pointMapCompiler';
import {
  EEVEE_PROTOCOL_VERSION, parseEeveeInboundMessage, type EeveeEmbedMode,
  type EeveeInboundMessage, type EeveeOutboundMessage, type EntitySlotDescriptor,
} from '../eevee/protocol';
import { ALL_ZONE_PRESETS, getZonePreset } from '../presets';
import { applyEeveeCommand, evaluateVehiclePreconditionSafety, type EeveeDeviceCommand } from '../smart/eeveeBridge';
import { deriveSmartHomeState, recomputeTelemetry } from '../smart/smartHomeEngine';
import type { SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';
import {
  areGarageDoorsClosedForVehicle,
  buildCarScriptCommands,
  filterStaleArrivalDoorwayStatus,
  planSerializedCabinScript,
  shouldCancelPendingCabinPrecondition,
  type CarScriptId,
  type CarScriptTriggerResult,
  type PendingCabinPrecondition,
} from '../viewer/reelDirector';

/**
 * 状态同步策略：
 * - optimistic: 立即本地生效并上报（无回滚）
 * - optimistic_confirmed: 推荐！立即触发 3D 动效，同时等待 Eevee/HA 回执（eevee:command_ack 或 state_patch）；失败或超时自动回滚
 * - authoritative: 仅上报控制意图，等待 Eevee 下发真实状态后才驱动 3D
 */
export type EngineSyncMode = 'optimistic' | 'optimistic_confirmed' | 'authoritative';

export interface CommandNotice {
  type: 'rollback' | 'error' | 'info';
  message: string;
  requestId?: string;
  timestamp: number;
}

export interface EeveeTransportAdapter {
  readonly name: string;
  connect(onInbound: (rawMessage: unknown) => void): void;
  send(message: EeveeOutboundMessage): void;
  disconnect(): void;
}

export interface StudioEngineSnapshot {
  plan: FloorPlanSpec;
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  lightingDesignMode: LightingDesignMode;
  acDesignMode: AcDesignMode;
  theme: StudioTheme;
  weather: WeatherType;
  solarHour: number;
  translucentMode: boolean;
  wifiCoverageVisible: boolean;
  activeRoomId: string | 'all';
  cameraPreset: CameraPreset;
  cameraRequestSeq: number;
  cinemaCameraPreset: CinemaCameraPresetId | null;
  cinemaCameraRequestSeq: number;
  viewportActive: boolean;
  connectionName: string;
  syncMode: EngineSyncMode;
  /** 纯前端 WebGL 沙盒模式（允许自由控制 3D 设备与场景，严格零回写 `twin:device_intent`） */
  sandboxMode: boolean;
  pendingEntityIds: string[];
  pendingCount: number;
  lastCommandNotice: CommandNotice | null;
  /** 来自 Eevee 项目载荷的真实点位元信息索引（纯展示家具不在其中） */
  eeveePointMetaByPointId: Record<string, EeveeCompiledPointMeta>;
  eeveePointMetaByItemId: Record<string, EeveeCompiledPointMeta>;
  /** 报价阶段与方案模式锁定上下文（定稿报价阶段锁定无主灯与空调方案） */
  quoteContext: EeveeQuoteContext | null;
  /** 宿主下发高亮的 Eevee 点位 ID 列表与触发序列 */
  highlightedPointIds: string[];
  highlightedPointFocus: boolean;
  highlightSeq: number;
  /** 宿主下发切换 2D/3D 视图请求 */
  viewModeRequest: {
    seq: number;
    viewMode: '2d' | '3d';
    animate?: boolean;
    durationSec?: number;
  } | null;
  /** 宿主请求导出 2K 渲染图（用于插入 Eevee 横版方案 PDF） */
  snapshotRequest: {
    seq: number;
    requestId: string;
    maxWidth?: number;
  } | null;
  /** 宿主下发的单件软装配色覆写（来自 Projects.twin3d.itemColorOverrides） */
  shellItemColorOverrides: Record<string, string>;
  /** 宿主指定的嵌入模式（standalone / design / share / live / hero） */
  embedModeOverride: EeveeEmbedMode | null;
  /** 宿主指定的 HUD 外框模式（default / frameless） */
  hudModeOverride: 'default' | 'frameless' | null;
  /** 宿主触发的全屋智控面板展开/收起请求 */
  smartPanelToggleRequest: { seq: number; collapsed?: boolean } | null;
  /** 宿主驱动的强弱电/智能点位高亮与线框/标注显隐状态 */
  mepHighlight: boolean;
  showEdges: boolean;
  showAnnotations: boolean;
  visualFlagsSeq: number;
  /** 官网首页连续滚轮进度（0..1，null 表示非连续滚轮模式） */
  heroProgress: number | null;
  heroProgressSeq: number;
  /** 宿主触发的第一人称沉浸漫游指令请求（#667） */
  firstPersonTourRequest: {
    seq: number;
    action: 'start' | 'pause' | 'resume' | 'stop' | 'restart' | 'jump' | 'seek';
    actIndex?: number;
    timeSec?: number;
  } | null;
}

export interface StudioEngineOptions {
  initialPlan: FloorPlanSpec;
  initialScene?: SmartSceneId;
  initialLightingDesignMode?: LightingDesignMode;
  initialAcDesignMode?: AcDesignMode;
  initialTheme?: StudioTheme;
  initialWeather?: WeatherType;
  initialSolarHour?: number;
  initialTranslucent?: boolean;
  initialWifiCoverageVisible?: boolean;
  initialShowAnnotations?: boolean;
  syncMode?: EngineSyncMode;
  /** 纯前端 3D 沙盒零回写模式（Issue #527 · D3） */
  sandboxMode?: boolean;
  /** optimistic_confirmed 模式下等待回执的超时毫秒数（默认 5000ms） */
  ackTimeoutMs?: number;
  bindings?: Record<string, string>;
}

interface PendingIntentEntry {
  requestId: string;
  entityKey: string;
  command: EeveeDeviceCommand;
  baselineState: SmartHomeState;
  timer: ReturnType<typeof setTimeout> | null;
}

const DEFAULT_ACK_TIMEOUT_MS = 5000;

const CMD_ENTITY_KEYS: Partial<Record<EeveeDeviceCommand['type'], string>> = {
  baseboard: 'baseboard_strip', lighting_design: 'lighting_design', ac_design: 'ac_design',
  floor_heating_all: 'floor_heating_all', floor_heating_xray: 'floor_heating_xray', 'security.arm': 'security_arm',
};
const getCommandEntityKey = (cmd: EeveeDeviceCommand): string => ('id' in cmd ? cmd.id : CMD_ENTITY_KEYS[cmd.type] ?? 'scene');

function restoreById<T extends { id: string }>(cur: T[], base: T[], id: string): T[] | null {
  const prev = base.find((x) => x.id === id);
  return prev ? cur.map((x) => (x.id === id ? prev : x)) : null;
}

const TOP_ROLLBACK_KEY: Partial<Record<EeveeDeviceCommand['type'], ['lightStrips' | 'lights' | 'curtains' | 'acs' | 'floorHeating' | 'tvs' | 'appliances' | 'garageDoors' | 'evChargers', boolean]>> = {
  light_strip: ['lightStrips', true], light: ['lights', true], curtain: ['curtains', false],
  ac: ['acs', true], floor_heating: ['floorHeating', true], tv: ['tvs', true],
  appliance: ['appliances', true], garage_door: ['garageDoors', true], ev_charger: ['evChargers', true],
};
const SEC_ROLLBACK_KEY: Partial<Record<EeveeDeviceCommand['type'], ['locks' | 'contacts' | 'cameras' | 'presence' | 'hazards', boolean, boolean]>> = {
  'security.lock': ['locks', false, false], 'security.contact': ['contacts', false, true],
  'security.camera': ['cameras', true, false], 'security.presence': ['presence', false, false],
  'security.hazard': ['hazards', false, true],
};

/** 仅回滚单条指令对应的实体切片，避免误伤其他并行成功设备 */
function rollbackEntitySlice(current: SmartHomeState, baseline: SmartHomeState, cmd: EeveeDeviceCommand): SmartHomeState {
  if ('id' in cmd) {
    const top = TOP_ROLLBACK_KEY[cmd.type];
    if (top) {
      const nextList = restoreById(current[top[0]] as Array<{ id: string }>, baseline[top[0]] as Array<{ id: string }>, cmd.id);
      if (!nextList) return current;
      const next = { ...current, [top[0]]: nextList } as SmartHomeState;
      return top[1] ? recomputeTelemetry(next) : next;
    }
    const sec = SEC_ROLLBACK_KEY[cmd.type];
    if (sec) {
      const nextList = restoreById(current.security[sec[0]] as Array<{ id: string }>, baseline.security[sec[0]] as Array<{ id: string }>, cmd.id);
      if (!nextList) return current;
      const next: SmartHomeState = {
        ...current,
        security: { ...current.security, [sec[0]]: nextList, ...(sec[2] ? { activeAlert: baseline.security.activeAlert } : {}) },
      };
      return sec[1] ? recomputeTelemetry(next) : next;
    }
  }
  switch (cmd.type) {
    case 'lighting_design': return recomputeTelemetry({ ...current, lightingDesignMode: baseline.lightingDesignMode, lightStrips: baseline.lightStrips });
    case 'ac_design': return recomputeTelemetry({ ...current, acDesignMode: baseline.acDesignMode });
    case 'baseboard': return recomputeTelemetry({ ...current, baseboardStrip: baseline.baseboardStrip });
    case 'floor_heating_all': return recomputeTelemetry({ ...current, floorHeating: baseline.floorHeating });
    case 'floor_heating_xray': return { ...current, floorHeatingPipeVisible: baseline.floorHeatingPipeVisible };
    case 'security.arm': return recomputeTelemetry({ ...current, security: { ...current.security, armMode: baseline.security.armMode, activeAlert: baseline.security.activeAlert } });
    default: return baseline;
  }
}

interface HeroStagePreset {
  theme?: StudioTheme;
  solarHour?: number;
  weather?: WeatherType;
  mepHighlight: boolean;
  showEdges: boolean;
  showAnnotations: boolean;
  sceneId?: SmartSceneId;
  fhAllOn?: boolean;
  fhXray: boolean;
  viewMode: '2d' | '3d';
  defaultAnimate: boolean;
  defaultDurationSec?: number;
  isoResetOnStatic?: boolean;
  alwaysIsoReset?: boolean;
}

const HERO_STAGE_PRESETS: Record<string, HeroStagePreset> = {
  plan_2d: { theme: 'sunny', solarHour: 11.2, mepHighlight: false, showEdges: false, showAnnotations: false, fhXray: false, viewMode: '2d', defaultAnimate: false },
  normalize: { theme: 'sunny', solarHour: 11.2, mepHighlight: false, showEdges: true, showAnnotations: false, fhXray: false, viewMode: '2d', defaultAnimate: false },
  points: { theme: 'sunny', solarHour: 11.2, mepHighlight: true, showEdges: true, showAnnotations: true, fhXray: false, viewMode: '2d', defaultAnimate: false },
  '3d_day': { theme: 'sunny', solarHour: 11.2, weather: 'clear', mepHighlight: false, showEdges: false, showAnnotations: true, sceneId: 'bright', fhXray: false, viewMode: '3d', defaultAnimate: true, defaultDurationSec: 1.5, isoResetOnStatic: true },
  '3d_night': { theme: 'night', solarHour: 21.5, weather: 'clear', mepHighlight: false, showEdges: false, showAnnotations: true, sceneId: 'warm_vibe', fhXray: false, viewMode: '3d', defaultAnimate: false, isoResetOnStatic: true },
  '3d_heating': { theme: 'night', solarHour: 21.0, weather: 'clear', mepHighlight: false, showEdges: false, showAnnotations: true, sceneId: 'warm_vibe', fhAllOn: true, fhXray: true, viewMode: '3d', defaultAnimate: false, isoResetOnStatic: true },
  _default: { mepHighlight: false, showEdges: false, showAnnotations: false, fhXray: false, viewMode: '3d', defaultAnimate: false, alwaysIsoReset: true },
};

/**
 * 与 UI 框架（React/Vue/Electron/iframe）完全解耦的无头 3D 智控核心引擎 SDK
 * 职责：
 * 1. 编译声明式 FloorPlanSpec JSON 并自动发现全屋可绑定设备槽位；
 * 2. 维护设备绑定表（Eevee / Home Assistant 外部设备 ID <-> 3D 内部 twinEntityId）；
 * 3. 管理双向状态同步与「先触发动效 + 等待确认 + 失败/超时回滚」回执状态机；
 * 4. 为下游平面图识图 AI 提供极简资产协议字典。
 */
export class FloorPlanStudioEngine {
  private plan: FloorPlanSpec;
  private compiled: CompiledFloorPlan;
  private smartState: SmartHomeState;
  private theme: StudioTheme;
  private weather: WeatherType;
  private solarHour: number;
  private translucentMode: boolean;
  private wifiCoverageVisible = true;
  private activeRoomId: string | 'all' = 'all';
  private cameraPreset: CameraPreset = 'iso';
  private cameraRequestSeq = 0;
  private cinemaCameraPreset: CinemaCameraPresetId | null = null;
  private cinemaCameraRequestSeq = 0;
  private viewportActive = true;
  private syncMode: EngineSyncMode;
  private sandboxMode = false;
  private ackTimeoutMs: number;
  private readonly bindings: EntityBindingRegistry;
  private transport: EeveeTransportAdapter | null = null;
  private listeners = new Set<(snap: StudioEngineSnapshot) => void>();
  private heroProgressListeners = new Set<(progress: number) => void>();
  private intentSeq = 1;
  private pendingIntents = new Map<string, PendingIntentEntry>();
  private garageDoorPhysicalOpenPct = new Map<string, number>();
  private vehicleDoorwayStatuses = new Map<string, VehiclePhysicalDoorwayStatus>();
  private deferredGarageDoorClose = new Map<string, { doorId: string; openPercent: number }>();
  private awaitingArrivalLeaveHome = new Set<string>();
  private pendingCabinPrecondition: PendingCabinPrecondition | null = null;
  private lastCommandNotice: CommandNotice | null = null;
  private eeveePointMetaByPointId: Record<string, EeveeCompiledPointMeta> = {};
  private eeveePointMetaByItemId: Record<string, EeveeCompiledPointMeta> = {};
  private quoteContext: EeveeQuoteContext | null = null;
  private highlightedPointIds: string[] = [];
  private highlightedPointFocus = true;
  private highlightSeq = 0;
  private viewModeRequestSeq = 0;
  private viewModeRequest: StudioEngineSnapshot['viewModeRequest'] = null;
  private snapshotRequestSeq = 0;
  private snapshotRequest: StudioEngineSnapshot['snapshotRequest'] = null;
  private shellItemColorOverrides: Record<string, string> = {};
  private embedModeOverride: EeveeEmbedMode | null = null;
  private hudModeOverride: 'default' | 'frameless' | null = null;
  private smartPanelToggleSeq = 0;
  private smartPanelToggleRequest: StudioEngineSnapshot['smartPanelToggleRequest'] = null;
  private mepHighlight = false;
  private showEdges = false;
  private showAnnotations = true;
  private visualFlagsSeq = 0;
  private heroProgress: number | null = null;
  private heroProgressSeq = 0;
  private firstPersonTourReqSeq = 0;
  private firstPersonTourRequest: StudioEngineSnapshot['firstPersonTourRequest'] = null;

  constructor(options: StudioEngineOptions) {
    this.plan = options.initialPlan;
    this.theme = options.initialTheme ?? 'night';
    this.weather = options.initialWeather ?? 'clear';
    this.solarHour = options.initialSolarHour ?? defaultSolarHourForTheme(this.theme);
    this.translucentMode = options.initialTranslucent ?? true;
    if (options.initialWifiCoverageVisible !== undefined) {
      this.wifiCoverageVisible = options.initialWifiCoverageVisible;
    }
    if (options.initialShowAnnotations !== undefined) {
      this.showAnnotations = options.initialShowAnnotations;
    }
    this.syncMode = options.syncMode ?? 'optimistic';
    this.sandboxMode = Boolean(options.sandboxMode);
    this.ackTimeoutMs = Math.max(200, options.ackTimeoutMs ?? DEFAULT_ACK_TIMEOUT_MS);
    this.bindings = new EntityBindingRegistry(options.bindings);

    this.compiled = compileFloorPlan(this.plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    this.smartState = deriveSmartHomeState(
      this.compiled,
      options.initialScene ?? 'home',
      options.initialLightingDesignMode,
      options.initialAcDesignMode
    );
  }

  getSnapshot(): StudioEngineSnapshot {
    const pendingEntityIds: string[] = [];
    for (const entry of this.pendingIntents.values()) {
      if (!pendingEntityIds.includes(entry.entityKey)) {
        pendingEntityIds.push(entry.entityKey);
      }
    }
    return {
      plan: this.plan,
      compiled: this.compiled,
      smartState: this.smartState,
      lightingDesignMode: this.smartState.lightingDesignMode,
      acDesignMode: this.smartState.acDesignMode,
      theme: this.theme,
      weather: this.weather,
      solarHour: this.solarHour,
      translucentMode: this.translucentMode,
      wifiCoverageVisible: this.wifiCoverageVisible,
      activeRoomId: this.activeRoomId,
      cameraPreset: this.cameraPreset,
      cameraRequestSeq: this.cameraRequestSeq,
      cinemaCameraPreset: this.cinemaCameraPreset,
      cinemaCameraRequestSeq: this.cinemaCameraRequestSeq,
      viewportActive: this.viewportActive,
      connectionName: this.transport?.name ?? 'local-standalone',
      syncMode: this.syncMode,
      sandboxMode: this.sandboxMode,
      pendingEntityIds,
      pendingCount: this.pendingIntents.size,
      lastCommandNotice: this.lastCommandNotice,
      eeveePointMetaByPointId: this.eeveePointMetaByPointId,
      eeveePointMetaByItemId: this.eeveePointMetaByItemId,
      quoteContext: this.quoteContext,
      highlightedPointIds: this.highlightedPointIds,
      highlightedPointFocus: this.highlightedPointFocus,
      highlightSeq: this.highlightSeq,
      viewModeRequest: this.viewModeRequest,
      snapshotRequest: this.snapshotRequest,
      shellItemColorOverrides: this.shellItemColorOverrides,
      embedModeOverride: this.embedModeOverride,
      hudModeOverride: this.hudModeOverride,
      smartPanelToggleRequest: this.smartPanelToggleRequest,
      mepHighlight: this.mepHighlight,
      showEdges: this.showEdges,
      showAnnotations: this.showAnnotations,
      visualFlagsSeq: this.visualFlagsSeq,
      heroProgress: this.heroProgress,
      heroProgressSeq: this.heroProgressSeq,
      firstPersonTourRequest: this.firstPersonTourRequest,
    };
  }

  subscribe(listener: (snap: StudioEngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 官网连续滚轮高频进度零重渲染直通订阅（直接驱动 ref 与 WebGL rAF，不触发 React setSnapshot） */
  subscribeHeroProgress(listener: (progress: number) => void): () => void {
    this.heroProgressListeners.add(listener);
    return () => {
      this.heroProgressListeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  clearCommandNotice(): void {
    if (this.lastCommandNotice) {
      this.lastCommandNotice = null;
      this.notify();
    }
  }

  private clearAllPending(): void {
    for (const entry of this.pendingIntents.values()) {
      if (entry.timer !== null) clearTimeout(entry.timer);
    }
    this.pendingIntents.clear();
  }

  private settlePendingByRequestId(requestId: string, ok: boolean, error?: string): void {
    const entry = this.pendingIntents.get(requestId);
    if (!entry) return;

    if (entry.timer !== null) clearTimeout(entry.timer);
    this.pendingIntents.delete(requestId);

    if (ok) {
      if (this.lastCommandNotice?.requestId === requestId) {
        this.lastCommandNotice = null;
      }
      this.notify();
      return;
    }

    this.smartState = rollbackEntitySlice(
      this.smartState,
      entry.baselineState,
      entry.command
    );
    this.lastCommandNotice = {
      type: 'rollback',
      message: error ? `设备执行失败，已自动回滚：${error}` : '设备未确认该控制，已自动回滚',
      requestId,
      timestamp: Date.now(),
    };
    this.notify();
  }

  private settlePendingByEntityKey(entityKey: string): void {
    for (const [reqId, entry] of this.pendingIntents.entries()) {
      if (entry.entityKey === entityKey) {
        if (entry.timer !== null) clearTimeout(entry.timer);
        this.pendingIntents.delete(reqId);
      }
    }
  }

  /** 挂载 Eevee 通信传输层（MockLocal / PostMessage / WebSocket / HomeAssistant）并自动发送握手与设备发现 */
  connectTransport(transport: EeveeTransportAdapter): void {
    if (this.transport) {
      this.transport.disconnect();
    }
    this.clearAllPending();
    this.transport = transport;
    this.transport.connect((raw) => {
      this.receiveRawMessage(raw);
    });
    this.announceReady();
    this.notify();
  }

  disconnectTransport(): void {
    this.clearAllPending();
    if (this.transport) {
      this.transport.disconnect();
      this.transport = null;
      this.notify();
    }
  }

  private emitOutbound(msg: EeveeOutboundMessage): void {
    // Issue #527 · D3 沙盒零回写防线：严禁向父窗口或网关透出任何实机写指令
    if (this.sandboxMode && msg.kind === 'twin:device_intent') {
      return;
    }
    this.transport?.send(msg);
  }

  /** 动态切换同步模式（如宿主下发 embedMode 切换时同步生效，切入 optimistic 立即清理未决超时计时器） */
  setSyncMode(mode: EngineSyncMode): void {
    if (this.syncMode === mode) return;
    this.syncMode = mode;
    if (mode === 'optimistic') {
      this.clearAllPending();
    }
    this.notify();
  }

  /** 动态切换纯前端 3D 沙盒零回写模式（Issue #527 · D3） */
  setSandboxMode(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.sandboxMode === next) return;
    this.sandboxMode = next;
    if (next) {
      this.clearAllPending();
    }
    this.notify();
  }

  isSandboxMode(): boolean {
    return this.sandboxMode;
  }
  private applyCmd(cmd: EeveeDeviceCommand): void {
    this.smartState = applyEeveeCommand(this.smartState, cmd, this.compiled);
  }

  private announceReady(): void {
    const entities = this.exportEntitySlots();
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:ready', planId: this.plan.meta.id, entityCount: entities.length });
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:entities_discovered', planId: this.plan.meta.id, entities });
  }

  /** 加载新户型 JSON（来自本地 Demo、JSON 编辑器或 Eevee / AI 识图服务） */
  loadFloorPlan(
    plan: FloorPlanSpec,
    opts?: {
      bindings?: Record<string, string>;
      initialScene?: SmartSceneId;
      initialLightingDesignMode?: LightingDesignMode;
      initialAcDesignMode?: AcDesignMode;
      keepEeveePointMeta?: boolean;
    }
  ): void {
    this.clearAllPending();
    this.garageDoorPhysicalOpenPct.clear();
    this.vehicleDoorwayStatuses.clear();
    this.deferredGarageDoorClose.clear();
    this.awaitingArrivalLeaveHome.clear();
    this.pendingCabinPrecondition = null;
    this.lastCommandNotice = null;
    this.plan = plan;
    if (!opts?.keepEeveePointMeta) {
      this.eeveePointMetaByPointId = {};
      this.eeveePointMetaByItemId = {};
      this.quoteContext = null;
      this.highlightedPointIds = [];
      this.shellItemColorOverrides = {};
    }
    if (opts?.bindings) {
      this.bindings.clear();
      this.bindings.setBindings(opts.bindings);
    }
    this.compiled = compileFloorPlan(this.plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    this.smartState = deriveSmartHomeState(
      this.compiled,
      opts?.initialScene ?? 'home',
      opts?.initialLightingDesignMode ?? plan.meta.lightingDesignMode,
      opts?.initialAcDesignMode ?? plan.meta.acDesignMode
    );
    this.activeRoomId = 'all';
    this.announceReady();
    this.notify();
  }

  /** 直接加载 Eevee 项目载荷（Sheet 底图 + Areas + 真实点位 + 纯空间 3D 壳），自动编译并保留点位映射 */
  loadEeveeProject(
    payload: EeveeProjectTwinPayload,
    opts?: {
      embedMode?: EeveeEmbedMode;
      initialViewMode?: '2d' | '3d';
      autoPlayMorph?: boolean;
      initialScene?: SmartSceneId;
    }
  ): CompiledEeveeProjectResult {
    const result = compileEeveeProjectToFloorPlan(payload);
    this.eeveePointMetaByPointId = result.pointMetaByPointId;
    this.eeveePointMetaByItemId = result.pointMetaByItemId;
    this.quoteContext = result.quoteContext;
    this.highlightedPointIds = [];
    this.shellItemColorOverrides = { ...(payload.shell.itemColorOverrides ?? {}) };
    if (opts?.embedMode) {
      this.embedModeOverride = opts.embedMode;
    }
    if (opts?.initialViewMode) {
      this.viewModeRequest = {
        seq: ++this.viewModeRequestSeq,
        viewMode: opts.initialViewMode,
        animate: opts.autoPlayMorph ?? false,
      };
    }
    this.loadFloorPlan(result.plan, {
      bindings: payload.shell.entityBindings,
      initialScene: opts?.initialScene ?? 'home',
      initialLightingDesignMode: result.plan.meta.lightingDesignMode,
      initialAcDesignMode: result.plan.meta.acDesignMode,
      keepEeveePointMeta: true,
    });
    return result;
  }

  /** 批量绑定 Eevee / Home Assistant 外部设备 ID */
  setEntityBindings(bindings: Record<string, string>): void {
    this.bindings.setBindings(bindings);
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:entities_discovered',
      planId: this.plan.meta.id,
      entities: this.exportEntitySlots(),
    });
  }

  /**
   * 由用户在 3D 或面板中触发的控制意图：
   * - optimistic: 立即更新 3D + 上报 Eevee
   * - optimistic_confirmed: 立即触发 3D 动效 + 上报 Eevee，等待 eevee:command_ack / state_patch 确认，失败或超时自动回滚
   * - authoritative: 仅上报 Eevee，等待下发真实状态
   */
  isDesignModeLocked(): boolean {
    return Boolean(this.quoteContext?.lockDesignModes || this.embedModeOverride === 'share');
  }

  getDesignModeLockReason(): string {
    return (
      this.quoteContext?.lockReason ??
      '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    );
  }

  private rejectIfLockedDesignMode(cmd: EeveeDeviceCommand): boolean {
    if (cmd.type !== 'lighting_design' && cmd.type !== 'ac_design') return false;
    if (!this.isDesignModeLocked()) return false;
    this.lastCommandNotice = {
      type: 'info',
      message: this.getDesignModeLockReason(),
      timestamp: Date.now(),
    };
    this.notify();
    return true;
  }

  /** 由 3D 视口上报车库门门板实时物理开度（0..100），供引擎侧座舱预温安全硬门禁、闭门序列化续发与无下探保持校验 */
  reportGarageDoorPhysicalOpenPercent(openingId: string, openPercent: number): void {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(openPercent) ? openPercent : 0));
    this.garageDoorPhysicalOpenPct.set(openingId, clamped);
    if (
      this.pendingCabinPrecondition &&
      areGarageDoorsClosedForVehicle(
        this.smartState,
        this.pendingCabinPrecondition.command.id,
        this.garageDoorPhysicalOpenPct
      )
    ) {
      const pending = this.pendingCabinPrecondition;
      this.pendingCabinPrecondition = null;
      this.dispatchUserIntent(pending.command);
    }
  }

  /** 执行「人·车·家」一键导演脚本（cabin 在车库门未物理归零时自动先闭门，待物理开度到达 0% 后经 #430 安全门禁续发预温） */
  executeCarScript(scriptId: CarScriptId): CarScriptTriggerResult {
    this.pendingCabinPrecondition = null;
    if (scriptId === 'cabin') {
      const plan = planSerializedCabinScript(this.smartState, this.garageDoorPhysicalOpenPct);
      if (!plan.result.ok) return plan.result;
      for (const cmd of plan.immediateCommands) {
        this.dispatchUserIntent(cmd);
      }
      if (plan.deferredPrecondition) {
        if (
          areGarageDoorsClosedForVehicle(
            this.smartState,
            plan.deferredPrecondition.command.id,
            this.garageDoorPhysicalOpenPct
          )
        ) {
          this.dispatchUserIntent(plan.deferredPrecondition.command);
          return { ...plan.result, pending: false };
        }
        this.pendingCabinPrecondition = plan.deferredPrecondition;
        return { ...plan.result, pending: true };
      }
      return plan.result;
    }

    const result = buildCarScriptCommands(scriptId, this.smartState);
    if (result.ok) {
      for (const cmd of result.commands) {
        this.dispatchUserIntent(cmd);
      }
    }
    return result;
  }

  /**
   * 由 3D 视口上报车辆实时 3D 门洞净空体积占用与到位状态：
   * 1. 仅在车身 3D 包围盒完全离开门洞占用体积且到位后，才将 arriving/departing 落定为 parked_home/away；
   * 2. 当所有车辆完全离开门洞占用体积后，自动执行此前因门洞被占用而延迟的关门指令。
   */
  reportVehicleDoorwayStatuses(statuses: ReadonlyArray<VehiclePhysicalDoorwayStatus>): void {
    for (const st of statuses) {
      if (!filterStaleArrivalDoorwayStatus(this.awaitingArrivalLeaveHome, st)) {
        continue;
      }
      this.vehicleDoorwayStatuses.set(st.itemId, st);
    }

    let nextState = this.smartState;
    let stateChanged = false;
    const openingsReadyToAutoClose = new Set<string>();

    // 1. 仅当车身完全离开门洞占用体积且停稳后才置位 parked_home / away；
    //    离家驶出清空门洞后或回家入库停稳后，安全触发对应车库门平滑关闭（严守 #430 防夹）
    const settledVehicles = nextState.vehicles.map((v) => {
      const st = this.vehicleDoorwayStatuses.get(v.itemId);
      if (!st || st.inDoorway) return v;
      if (v.presence === 'arriving' && st.settledHome) {
        stateChanged = true;
        if (st.openingId) openingsReadyToAutoClose.add(st.openingId);
        return { ...v, presence: 'parked_home' as const, headlightsOn: false };
      }
      if (v.presence === 'departing') {
        if (st.clearedOutside && st.openingId) {
          openingsReadyToAutoClose.add(st.openingId);
        }
        if (st.settledAway) {
          stateChanged = true;
          if (st.openingId) openingsReadyToAutoClose.add(st.openingId);
          return { ...v, presence: 'away' as const, headlightsOn: false };
        }
      }
      return v;
    });
    if (stateChanged) {
      nextState = recomputeTelemetry({ ...nextState, vehicles: settledVehicles });
    }

    // 1b. 整车离洞后或回家入库停稳后平滑关闭车库门（仅当该门洞已无其他车辆占用/进出时执行）
    if (openingsReadyToAutoClose.size > 0) {
      for (const openingId of openingsReadyToAutoClose) {
        const door = nextState.garageDoors.find((gd) => gd.openingId === openingId);
        if (!door || door.openPercent <= 0.05) continue;
        const anyCarBlockingDoor = nextState.vehicles.some((v) => {
          const st = this.vehicleDoorwayStatuses.get(v.itemId);
          if (!st || st.openingId !== openingId) return false;
          if (st.inDoorway) return true;
          if (v.presence === 'arriving') return true;
          if (v.presence === 'departing' && !st.clearedOutside) return true;
          return false;
        });
        if (!anyCarBlockingDoor) {
          nextState = this.applyGarageDoorGuarded(nextState, {
            type: 'garage_door',
            id: door.id,
            openPercent: 0,
          });
          stateChanged = true;
        }
      }
    }

    // 2. 若此前有关门指令因车在门洞内被暂停，待该门洞占用完全清空后平滑闭门至目标开度
    if (this.deferredGarageDoorClose.size > 0) {
      for (const [openingId, deferred] of Array.from(this.deferredGarageDoorClose.entries())) {
        const stillOccupied = Array.from(this.vehicleDoorwayStatuses.values()).some(
          (st) => st.openingId === openingId && st.inDoorway
        );
        if (!stillOccupied) {
          this.deferredGarageDoorClose.delete(openingId);
          nextState = this.applyGarageDoorGuarded(nextState, {
            type: 'garage_door',
            id: deferred.doorId,
            openPercent: deferred.openPercent,
          });
          stateChanged = true;
        }
      }
    }

    if (stateChanged) {
      this.smartState = nextState;
      this.notify();
    }
  }

  /**
   * 车库门指令安全守卫（供全部入口共享）：
   * - 门洞净空体积被任意车身占用时收到关门指令：保持当前物理开度不做下探，记录延迟关门，绝不早报 parked_home；
   * - 车尚未完全离开门洞并停稳到位时收到关门指令：绝不提前将 arriving/departing 置位为 parked_home/away。
   */
  private applyGarageDoorGuarded(
    baseState: SmartHomeState,
    cmd: Extract<EeveeDeviceCommand, { type: 'garage_door' }>
  ): SmartHomeState {
    const targetDoor = baseState.garageDoors.find(
      (gd) => gd.id === cmd.id || gd.openingId === cmd.id
    );
    if (!targetDoor) {
      return applyEeveeCommand(baseState, cmd, this.compiled);
    }

    const requestedPct = Math.max(0, Math.min(100, Math.round(cmd.openPercent * 100) / 100));
    const roomVehicles = baseState.vehicles.filter((v) => v.roomId === targetDoor.roomId);
    const hasPhysicalTelemetry = roomVehicles.some((v) =>
      this.vehicleDoorwayStatuses.has(v.itemId)
    );

    if (requestedPct > 0.05) {
      this.deferredGarageDoorClose.delete(targetDoor.openingId);
      return applyEeveeCommand(baseState, cmd, this.compiled);
    }

    if (!hasPhysicalTelemetry) {
      return applyEeveeCommand(baseState, cmd, this.compiled);
    }

    const anyOccupied = roomVehicles.some((v) => {
      const st = this.vehicleDoorwayStatuses.get(v.itemId);
      return Boolean(st && st.inDoorway);
    });

    if (anyOccupied) {
      // 车身 3D 包围盒仍与门洞净空体积相交：严格保持当前开度（零下探），暂缓关门且绝不置位 parked_home
      const physicalPct = this.garageDoorPhysicalOpenPct.get(targetDoor.openingId);
      const holdPct = Number(
        Math.max(0, Math.min(100, physicalPct ?? targetDoor.openPercent)).toFixed(2)
      );
      this.deferredGarageDoorClose.set(targetDoor.openingId, {
        doorId: targetDoor.id,
        openPercent: requestedPct,
      });
      this.lastCommandNotice = {
        type: 'info',
        message: '检测到车身位于门洞净空区内，车库门保持当前开度待车辆完全离开',
        timestamp: Date.now(),
      };
      return recomputeTelemetry({
        ...baseState,
        activeScene: 'custom',
        garageDoors: baseState.garageDoors.map((gd) =>
          gd.id === targetDoor.id ? { ...gd, openPercent: holdPct } : gd
        ),
      });
    }

    // 门洞未被占用，但仍有车尚未停稳到位：允许关门，但严禁把未停入车位的车辆提前标为 parked_home / away
    const applied = applyEeveeCommand(baseState, cmd, this.compiled);
    const preservedVehicles = applied.vehicles.map((v) => {
      if (v.roomId !== targetDoor.roomId) return v;
      const prev = baseState.vehicles.find((pv) => pv.id === v.id);
      const st = this.vehicleDoorwayStatuses.get(v.itemId);
      if (!prev || !st) return v;
      if (prev.presence === 'arriving' && (!st.settledHome || st.inDoorway)) {
        return { ...v, presence: 'arriving' as const, headlightsOn: prev.headlightsOn };
      }
      if (prev.presence === 'departing' && (!st.settledAway || st.inDoorway)) {
        return { ...v, presence: 'departing' as const, headlightsOn: prev.headlightsOn };
      }
      return v;
    });
    return recomputeTelemetry({
      ...applied,
      vehicles: preservedVehicles,
    });
  }

  private applyCommandThroughSafetyGate(
    baseState: SmartHomeState,
    normalized: EeveeDeviceCommand
  ): { state: SmartHomeState; rejected: boolean } {
    if (
      this.pendingCabinPrecondition &&
      shouldCancelPendingCabinPrecondition(normalized, this.pendingCabinPrecondition)
    ) {
      this.pendingCabinPrecondition = null;
    }

    if (normalized.type === 'vehicle.arrive') {
      const targetVehicle = baseState.vehicles.find(
        (v) => v.id === normalized.id || v.itemId === normalized.id
      );
      if (targetVehicle) {
        const cachedSt = this.vehicleDoorwayStatuses.get(targetVehicle.itemId);
        if (
          targetVehicle.presence === 'parked_home' ||
          cachedSt?.settledHome ||
          (cachedSt !== undefined && cachedSt.driveProgress < 0.15)
        ) {
          this.awaitingArrivalLeaveHome.add(targetVehicle.itemId);
          this.vehicleDoorwayStatuses.delete(targetVehicle.itemId);
        }
        for (const gd of baseState.garageDoors) {
          if (gd.roomId === targetVehicle.roomId) {
            this.deferredGarageDoorClose.delete(gd.openingId);
          }
        }
      }
    }

    if (normalized.type === 'vehicle.precondition' && normalized.mode !== 'off') {
      const safety = evaluateVehiclePreconditionSafety(
        baseState,
        normalized.id,
        normalized.mode,
        this.garageDoorPhysicalOpenPct
      );
      if (!safety.ok) {
        const targetVehicle = baseState.vehicles.find(
          (v) => v.id === normalized.id || v.itemId === normalized.id
        );
        this.lastCommandNotice = {
          type: 'error',
          message: safety.rejection.reason,
          timestamp: safety.rejection.timestamp,
        };
        this.emitOutbound({
          protocol: EEVEE_PROTOCOL_VERSION,
          kind: 'twin:device_toggled',
          category: 'vehicle',
          entityId: safety.rejection.entityId,
          label: targetVehicle?.name ?? safety.rejection.entityId,
          actionText: safety.rejection.reason,
          active: false,
        });
        return {
          state: {
            ...baseState,
            lastCommandRejection: safety.rejection,
          },
          rejected: true,
        };
      }
    }

    if (normalized.type === 'garage_door') {
      return {
        state: this.applyGarageDoorGuarded(baseState, normalized),
        rejected: false,
      };
    }

    const nextState = applyEeveeCommand(baseState, normalized, this.compiled);
    if (this.awaitingArrivalLeaveHome.size > 0) {
      for (const v of nextState.vehicles) {
        if (v.presence !== 'arriving') {
          this.awaitingArrivalLeaveHome.delete(v.itemId);
        }
      }
    }
    return {
      state: nextState,
      rejected: false,
    };
  }

  dispatchUserIntent(cmd: EeveeDeviceCommand): string {
    if (this.rejectIfLockedDesignMode(cmd)) return '';
    const requestId = `req_${this.intentSeq++}`;
    const outbound = this.bindings.toOutboundCommand(cmd);
    const normalized = this.bindings.normalizeInboundCommand(cmd);
    const emitIntent = () =>
      this.emitOutbound({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'twin:device_intent',
        requestId,
        timestamp: Date.now(),
        command: outbound.command,
        twinEntityId: outbound.twinEntityId,
        externalEntityId: outbound.externalEntityId,
      });

    if (this.sandboxMode) {
      const gated = this.applyCommandThroughSafetyGate(this.smartState, normalized);
      this.smartState = gated.state;
      this.notify();
      return gated.rejected ? '' : requestId;
    }

    if (this.syncMode === 'optimistic' || this.syncMode === 'optimistic_confirmed') {
      const isConfirmed = this.syncMode === 'optimistic_confirmed';
      const entityKey = isConfirmed ? getCommandEntityKey(normalized) : '';
      let baselineState = this.smartState;
      if (isConfirmed) {
        for (const [oldReqId, oldEntry] of this.pendingIntents.entries()) {
          if (oldEntry.entityKey === entityKey) {
            baselineState = oldEntry.baselineState;
            if (oldEntry.timer !== null) clearTimeout(oldEntry.timer);
            this.pendingIntents.delete(oldReqId);
          }
        }
      }
      const gated = this.applyCommandThroughSafetyGate(this.smartState, normalized);
      this.smartState = gated.state;
      if (gated.rejected) {
        this.notify();
        return '';
      }
      if (isConfirmed) {
        const timer = setTimeout(() => {
          this.settlePendingByRequestId(requestId, false, '设备响应超时');
        }, this.ackTimeoutMs);
        this.pendingIntents.set(requestId, {
          requestId,
          entityKey,
          command: normalized,
          baselineState,
          timer,
        });
      }
      emitIntent();
      this.notify();
      return requestId;
    }

    if (normalized.type === 'vehicle.precondition' && normalized.mode !== 'off') {
      const gated = this.applyCommandThroughSafetyGate(this.smartState, normalized);
      if (gated.rejected) {
        this.smartState = gated.state;
        this.notify();
        return '';
      }
    }
    emitIntent();
    return requestId;
  }

  /** 直接应用外部权威状态命令（不反向触发用户意图回环，同时核销对应设备的待确认态） */
  applyAuthoritativeCommands(commands: EeveeDeviceCommand[]): void {
    let next = this.smartState;
    for (const cmd of commands) {
      if (
        this.isDesignModeLocked() &&
        (cmd.type === 'lighting_design' || cmd.type === 'ac_design')
      ) {
        this.lastCommandNotice = {
          type: 'info',
          message: this.getDesignModeLockReason(),
          timestamp: Date.now(),
        };
        continue;
      }
      const normalized = this.bindings.normalizeInboundCommand(cmd);
      const gated = this.applyCommandThroughSafetyGate(next, normalized);
      next = gated.state;
      if (gated.rejected) {
        continue;
      }
      this.settlePendingByEntityKey(getCommandEntityKey(normalized));
    }
    this.smartState = next;
    this.notify();
  }

  /** 接收并校验原始 Eevee 入站消息 */
  receiveRawMessage(raw: unknown): { ok: true } | { ok: false; error: string } {
    const parsed = parseEeveeInboundMessage(raw);
    if (!parsed.ok) return parsed;
    this.handleInboundMessage(parsed.message);
    return { ok: true };
  }

  handleInboundMessage(msg: EeveeInboundMessage): void {
    switch (msg.kind) {
      case 'eevee:init_plan':
        this.loadFloorPlan(msg.plan, { bindings: msg.bindings });
        return;

      case 'eevee:init_from_project':
        this.loadEeveeProject(msg.project, {
          embedMode: msg.embedMode,
          initialViewMode: msg.initialViewMode,
          autoPlayMorph: msg.autoPlayMorph,
        });
        return;

      case 'eevee:set_view_mode':
        this.viewModeRequest = {
          seq: ++this.viewModeRequestSeq,
          viewMode: msg.viewMode,
          animate: msg.animate,
          durationSec: msg.durationSec,
        };
        this.notify();
        return;

      case 'eevee:highlight_points':
        this.highlightedPointIds = [...msg.pointIds];
        this.highlightedPointFocus = msg.focus ?? true;
        this.highlightSeq += 1;
        if (msg.pointIds.length > 0) {
          const meta = this.eeveePointMetaByPointId[msg.pointIds[0]];
          if (meta?.roomId) {
            this.activeRoomId = meta.roomId;
          }
        }
        this.notify();
        return;

      case 'eevee:set_wifi_coverage':
        this.wifiCoverageVisible = msg.visible;
        this.notify();
        return;

      case 'eevee:toggle_wifi':
        this.wifiCoverageVisible = msg.visible !== undefined ? msg.visible : !this.wifiCoverageVisible;
        this.notify();
        return;

      case 'eevee:set_theme':
        this.theme = msg.theme;
        this.solarHour = msg.solarHour !== undefined ? msg.solarHour : defaultSolarHourForTheme(msg.theme);
        if (msg.weather !== undefined) this.weather = msg.weather;
        if (msg.translucentMode !== undefined) this.translucentMode = msg.translucentMode;
        this.notify();
        return;

      case 'eevee:set_weather':
        this.weather = msg.weather;
        this.notify();
        return;

      case 'eevee:set_backdrop_style':
        // Issue #663: 恢复原版纯净展馆天幕，兼容遗留外链消息静默忽略
        return;

      case 'eevee:set_solar_hour':
        this.setSolarHour(msg.solarHour);
        return;

      case 'eevee:set_mep_highlight':
        this.mepHighlight = msg.enabled;
        if (msg.showEdges !== undefined) this.showEdges = msg.showEdges;
        if (msg.showAnnotations !== undefined) this.showAnnotations = msg.showAnnotations;
        this.visualFlagsSeq += 1;
        this.notify();
        return;

      case 'eevee:set_floor_heating_xray':
        if (msg.turnOnAllZones) this.applyCmd({ type: 'floor_heating_all', on: true });
        this.applyCmd({ type: 'floor_heating_xray', visible: msg.visible });
        this.notify();
        return;

      case 'eevee:set_scene':
      case 'eevee:apply_scene':
        this.applyCmd({ type: 'scene', sceneId: msg.sceneId });
        this.notify();
        return;

      case 'eevee:toggle_smart_panel':
        this.smartPanelToggleRequest = {
          seq: ++this.smartPanelToggleSeq,
          collapsed: msg.collapsed,
        };
        this.notify();
        return;

      case 'eevee:set_smart_panel_open':
        this.smartPanelToggleRequest = {
          seq: ++this.smartPanelToggleSeq,
          collapsed: !msg.open,
        };
        this.notify();
        return;

      case 'eevee:set_hud_mode':
        this.hudModeOverride = msg.hud;
        this.notify();
        return;

      case 'eevee:set_hero_progress': {
        const clamped = Math.max(0, Math.min(1, msg.progress));
        this.heroProgress = clamped;
        this.heroProgressSeq += 1;
        if (this.heroProgressListeners.size > 0) this.heroProgressListeners.forEach((fn) => fn(clamped));
        else this.notify();
        return;
      }

      case 'eevee:set_hero_stage': {
        this.heroProgress = null;
        this.activeRoomId = 'all';
        const cfg = HERO_STAGE_PRESETS[msg.stage] ?? HERO_STAGE_PRESETS._default;
        const animate = msg.animateMorph ?? cfg.defaultAnimate;
        if (cfg.theme) this.theme = cfg.theme;
        if (cfg.solarHour !== undefined) this.solarHour = cfg.solarHour;
        if (cfg.weather) this.weather = cfg.weather;
        this.mepHighlight = cfg.mepHighlight;
        this.showEdges = cfg.showEdges;
        this.showAnnotations = cfg.showAnnotations;
        this.visualFlagsSeq += 1;
        if (cfg.sceneId) this.applyCmd({ type: 'scene', sceneId: cfg.sceneId });
        if (cfg.fhAllOn) this.applyCmd({ type: 'floor_heating_all', on: true });
        this.applyCmd({ type: 'floor_heating_xray', visible: cfg.fhXray });
        if (cfg.alwaysIsoReset || (cfg.isoResetOnStatic && !animate)) {
          this.cameraPreset = 'iso';
          this.cameraRequestSeq += 1;
        }
        this.viewModeRequest = { seq: ++this.viewModeRequestSeq, viewMode: cfg.viewMode, animate, durationSec: msg.durationSec ?? cfg.defaultDurationSec };
        this.notify();
        return;
      }

      case 'eevee:request_snapshot':
        this.snapshotRequest = { seq: ++this.snapshotRequestSeq, requestId: msg.requestId, maxWidth: msg.maxWidth };
        this.notify();
        return;

      case 'eevee:first_person_tour':
        this.firstPersonTourRequest = {
          seq: ++this.firstPersonTourReqSeq,
          action: msg.action,
          ...(msg.actIndex !== undefined ? { actIndex: msg.actIndex } : {}),
          ...(msg.timeSec !== undefined ? { timeSec: msg.timeSec } : {}),
        };
        this.notify();
        return;

      case 'eevee:bind_entities': this.setEntityBindings(msg.bindings); return;
      case 'eevee:state_patch': this.applyAuthoritativeCommands(msg.commands); return;
      case 'eevee:command_ack': this.settlePendingByRequestId(msg.requestId, msg.ok, msg.error); return;

      case 'eevee:telemetry_override': {
        const nextRooms = { ...this.smartState.rooms };
        if (msg.rooms) {
          for (const [roomKey, patch] of Object.entries(msg.rooms)) {
            const roomId = roomKey.startsWith('climate_') ? roomKey.slice('climate_'.length) : this.bindings.toTwinId(roomKey).replace(/^climate_/, '');
            const existing = nextRooms[roomId];
            if (!existing) continue;
            nextRooms[roomId] = { ...existing, tempC: patch.tempC ?? existing.tempC, humidityPct: patch.humidityPct ?? existing.humidityPct, pm25: patch.pm25 ?? existing.pm25 };
          }
        }
        this.smartState = {
          ...this.smartState, rooms: nextRooms,
          totalPowerW: msg.totalPowerW ?? this.smartState.totalPowerW,
          todayEnergyKwh: msg.todayEnergyKwh ?? this.smartState.todayEnergyKwh,
          hourlyEnergySeries: msg.hourlyEnergySeries ?? this.smartState.hourlyEnergySeries,
        };
        this.notify();
        return;
      }

      case 'eevee:camera_focus':
        if (msg.cinemaPreset !== undefined) {
          this.activeRoomId = 'all';
          this.cinemaCameraPreset = msg.cinemaPreset;
          this.cinemaCameraRequestSeq += 1;
          this.notify();
          return;
        }
        if (msg.roomId !== undefined) this.activeRoomId = msg.roomId;
        if (msg.preset !== undefined) this.cameraPreset = msg.preset;
        if (msg.preset !== undefined || msg.roomId === 'all' || msg.roomId === undefined) this.cameraRequestSeq += 1;
        this.notify();
        return;

      case 'eevee:set_viewport_active':
        if (this.viewportActive !== msg.active) { this.viewportActive = msg.active; this.notify(); }
        return;

      case 'eevee:set_mood':
        this.theme = msg.theme;
        this.solarHour = msg.solarHour !== undefined ? msg.solarHour : defaultSolarHourForTheme(msg.theme);
        if (msg.weather !== undefined) this.weather = msg.weather;
        if (msg.translucentMode !== undefined) this.translucentMode = msg.translucentMode;
        if (msg.lightingDesignMode !== undefined && !this.isDesignModeLocked()) this.applyCmd({ type: 'lighting_design', mode: msg.lightingDesignMode });
        if (msg.acDesignMode !== undefined && !this.isDesignModeLocked()) this.applyCmd({ type: 'ac_design', mode: msg.acDesignMode });
        this.notify();
        return;
    }
  }

  selectRoom(roomId: string | 'all'): void {
    this.activeRoomId = roomId;
    if (roomId === 'all') { this.cameraPreset = 'iso'; this.cameraRequestSeq += 1; }
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:room_selected', roomId });
    this.notify();
  }
  setTheme(theme: StudioTheme): void { this.theme = theme; this.solarHour = defaultSolarHourForTheme(theme); this.notify(); }
  setWeather(weather: WeatherType): void { this.weather = weather; this.notify(); }
  setSolarHour(hour: number): void { const clamped = Math.max(0, Math.min(24, hour)); this.solarHour = clamped; this.theme = themeFromSolarHour(clamped); this.notify(); }
  setLightingDesignMode(mode: LightingDesignMode): void {
    if (this.rejectIfLockedDesignMode({ type: 'lighting_design', mode })) return;
    this.applyCmd({ type: 'lighting_design', mode }); this.notify();
  }
  setAcDesignMode(mode: AcDesignMode): void {
    if (this.rejectIfLockedDesignMode({ type: 'ac_design', mode })) return;
    this.applyCmd({ type: 'ac_design', mode }); this.notify();
  }
  setTranslucentMode(enabled: boolean): void { this.translucentMode = enabled; this.notify(); }
  setWifiCoverageVisible(enabled: boolean): void { this.wifiCoverageVisible = enabled; this.notify(); }
  /** 原子更新导演控制口视觉与环境参数（单次 notify，避免多帧级联重渲染） */
  applyStudioOptions(opts: {
    theme?: StudioTheme;
    translucent?: boolean;
    wifi?: boolean;
    underfloorHeating?: boolean;
    weather?: WeatherType;
    solarHour?: number;
    showAnnotations?: boolean;
  }): void {
    let changed = false;
    if (opts.theme !== undefined) {
      this.theme = opts.theme;
      if (opts.solarHour === undefined) this.solarHour = defaultSolarHourForTheme(opts.theme);
      changed = true;
    }
    if (opts.solarHour !== undefined && Number.isFinite(opts.solarHour)) {
      const clamped = Math.max(0, Math.min(24, opts.solarHour));
      this.solarHour = clamped;
      if (opts.theme === undefined) this.theme = themeFromSolarHour(clamped);
      changed = true;
    }
    if (opts.weather !== undefined) {
      this.weather = opts.weather;
      changed = true;
    }
    if (opts.translucent !== undefined) {
      this.translucentMode = opts.translucent;
      changed = true;
    }
    if (opts.wifi !== undefined) {
      this.wifiCoverageVisible = opts.wifi;
      changed = true;
    }
    if (opts.showAnnotations !== undefined) {
      this.showAnnotations = opts.showAnnotations;
      changed = true;
    }
    if (opts.underfloorHeating !== undefined) {
      this.applyCmd({ type: 'floor_heating_all', on: opts.underfloorHeating });
      this.applyCmd({ type: 'floor_heating_xray', visible: opts.underfloorHeating });
      changed = true;
    }
    if (changed) this.notify();
  }
  setCameraPreset(preset: CameraPreset): void { this.cameraPreset = preset; this.cameraRequestSeq += 1; this.notify(); }
  setCinemaCameraPreset(preset: CinemaCameraPresetId): void { this.activeRoomId = 'all'; this.cinemaCameraPreset = preset; this.cinemaCameraRequestSeq += 1; this.notify(); }
  setViewportActive(active: boolean): void { if (this.viewportActive !== active) { this.viewportActive = active; this.notify(); } }

  emitLoadingProgress(payload: { percent: number; stage: string; loadedCount: number; totalCount: number; loadedBytes: number; totalBytes: number; done: boolean }): void {
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:loading_progress', ...payload, percent: Math.max(0, Math.min(100, Math.round(payload.percent))) });
  }
  notifyDeviceToggled(payload: {
    category: 'lock_door_window' | 'curtain' | 'ac' | 'washer' | 'hood' | 'purifier' | 'switch_panel' | 'fridge' | 'tv' | 'bathroom' | 'network' | 'garage_door' | 'ev_charger' | 'vehicle';
    entityId: string; label: string; actionText: string; active: boolean;
  }): void {
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:device_toggled', ...payload });
  }
  notifyItemSelected(itemId: string | null, assetId: string | null, roomId: string | null): void {
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:item_selected', itemId, assetId, roomId });
    const ptMeta = itemId ? this.eeveePointMetaByItemId[itemId] : undefined;
    if (ptMeta) {
      this.emitOutbound({
        protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:point_selected',
        pointId: ptMeta.pointId, pointCode: ptMeta.pointCode, deviceType: ptMeta.deviceType, deviceLabel: ptMeta.deviceLabel,
        categoryName: ptMeta.categoryName ?? null, productId: ptMeta.productId ?? null, productName: ptMeta.productName ?? null,
        productModel: ptMeta.productModel ?? null, brandName: ptMeta.brandName ?? null, productImageUrl: ptMeta.productImageUrl ?? null,
        unitPrice: ptMeta.unitPrice ?? null, quoteId: ptMeta.quoteId ?? null, quoteItemId: ptMeta.quoteItemId ?? null,
        quoteQty: ptMeta.quoteQty ?? null, itemId: ptMeta.itemId ?? itemId, roomId: ptMeta.roomId, roomName: ptMeta.roomName ?? null,
      });
    } else if (itemId !== null && Object.keys(this.eeveePointMetaByPointId).length === 0) {
      const resolved = this.compiled.resolvedItems.find((it) => it.spec.id === itemId);
      if (resolved?.asset.category === 'mep') {
        const targetRoomId = resolved.spec.roomId ?? roomId ?? null;
        const label = resolved.spec.label ?? resolved.asset.nameZh;
        this.emitOutbound({
          protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:point_selected',
          pointId: resolved.spec.id, deviceType: resolved.asset.id, deviceLabel: label, categoryName: '智能与强弱电点位',
          productId: null, productName: label, productModel: null, brandName: null, productImageUrl: null,
          unitPrice: null, quoteId: null, quoteItemId: null, quoteQty: null,
          itemId: resolved.spec.id, roomId: targetRoomId,
          roomName: (targetRoomId ? this.compiled.roomMetrics.find((rm) => rm.id === targetRoomId)?.name : undefined) ?? null,
        });
      }
    } else if (itemId === null) {
      this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:point_selected', pointId: null });
    }
  }
  notifyPointSelected(meta: EeveeCompiledPointMeta): void {
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:point_selected',
      pointId: meta.pointId,
      pointCode: meta.pointCode,
      deviceType: meta.deviceType,
      deviceLabel: meta.deviceLabel,
      categoryName: meta.categoryName ?? null,
      productId: meta.productId ?? null,
      productName: meta.productName ?? null,
      productModel: meta.productModel ?? null,
      brandName: meta.brandName ?? null,
      productImageUrl: meta.productImageUrl ?? null,
      unitPrice: meta.unitPrice ?? null,
      quoteId: meta.quoteId ?? null,
      quoteItemId: meta.quoteItemId ?? null,
      quoteQty: meta.quoteQty ?? null,
      itemId: meta.itemId ?? null,
      roomId: meta.roomId,
      roomName: meta.roomName ?? null,
    });
  }
  notifyOpenQuoteItem(meta: EeveeCompiledPointMeta): void {
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:open_quote_item', pointId: meta.pointId, quoteId: meta.quoteId ?? null, quoteItemId: meta.quoteItemId ?? null, productId: meta.productId ?? null });
  }
  notifyViewModeChanged(viewMode: '2d' | '3d'): void { this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:view_mode_changed', viewMode }); }
  notifySmartPanelState(open: boolean): void { this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'eevee:smart_panel_state', open }); }
  notifyFirstPersonTourState(payload: {
    active: boolean;
    status: 'idle' | 'playing' | 'paused' | 'completed';
    actIndex: number;
    actTitle: string;
    actSubtitle: string;
    elapsedSec: number;
    durationSec: number;
  }): void {
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:first_person_tour_state', ...payload });
  }
  /** 仅本地原子施加第一人称漫游剧本的智能状态变更（零回写外部硬件，退出漫游时由 restoreSmartStateSnapshot 完整复原） */
  applyLocalTourCommands(commands: ReadonlyArray<EeveeDeviceCommand>): void {
    if (commands.length === 0) return;
    let next = this.smartState;
    for (const cmd of commands) {
      next = applyEeveeCommand(next, cmd, this.compiled);
    }
    this.smartState = next;
    this.notify();
  }
  /** 退出第一人称漫游时原子还原进入前的智能家居状态快照 */
  restoreSmartStateSnapshot(snapshotState: SmartHomeState): void {
    this.smartState = snapshotState;
    this.notify();
  }
  notifyHeroWheel(deltaY: number): void { if (Number.isFinite(deltaY) && deltaY !== 0) this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:hero_wheel', deltaY }); }
  emitSnapshotResult(payload: { requestId: string; ok: boolean; dataUrl?: string; width?: number; height?: number; error?: string }): void {
    this.emitOutbound({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'twin:snapshot_ready', ...payload });
  }
  exportEntitySlots(): EntitySlotDescriptor[] { return discoverEntitySlots(this.compiled, this.smartState, this.bindings); }
  exportAiManifest() { return buildCompactAiManifest(ALL_ASSETS, ALL_ZONE_PRESETS); }
  getBindings(): EntityBindingRegistry { return this.bindings; }
  dispose(): void { this.pendingCabinPrecondition = null; this.awaitingArrivalLeaveHome.clear(); this.clearAllPending(); this.disconnectTransport(); this.listeners.clear(); this.heroProgressListeners.clear(); }
}

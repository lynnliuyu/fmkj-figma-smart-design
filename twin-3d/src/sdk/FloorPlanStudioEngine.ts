import { ALL_ASSETS, getAssetDefinition } from '../assets/registry';
import { compileFloorPlan } from '../core/sceneCompiler';
import { buildCompactAiManifest } from '../core/schema';
import type {
  AcDesignMode,
  CameraPreset,
  CinemaCameraPresetId,
  CompiledFloorPlan,
  FloorPlanSpec,
  LightingDesignMode,
  StudioTheme,
  WeatherType,
} from '../core/types';
import { defaultSolarHourForTheme, themeFromSolarHour } from '../smart/solarLighting';
import { EntityBindingRegistry, discoverEntitySlots } from '../eevee/entityBinding';
import {
  compileEeveeProjectToFloorPlan,
  type CompiledEeveeProjectResult,
  type EeveeCompiledPointMeta,
  type EeveeProjectTwinPayload,
  type EeveeQuoteContext,
} from '../eevee/pointMapCompiler';
import {
  EEVEE_PROTOCOL_VERSION,
  parseEeveeInboundMessage,
  type EeveeEmbedMode,
  type EeveeInboundMessage,
  type EeveeOutboundMessage,
  type EntitySlotDescriptor,
} from '../eevee/protocol';
import { ALL_ZONE_PRESETS, getZonePreset } from '../presets';
import {
  applyEeveeCommand,
  evaluateVehiclePreconditionSafety,
  type EeveeDeviceCommand,
} from '../smart/eeveeBridge';
import { deriveSmartHomeState, recomputeTelemetry } from '../smart/smartHomeEngine';
import type { SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';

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
  /** 宿主驱动的强弱电/智能点位高亮与线框/标注显隐状态 */
  mepHighlight: boolean;
  showEdges: boolean;
  showAnnotations: boolean;
  visualFlagsSeq: number;
  /** 官网首页连续滚轮进度（0..1，null 表示非连续滚轮模式） */
  heroProgress: number | null;
  heroProgressSeq: number;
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
  syncMode?: EngineSyncMode;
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

function getCommandEntityKey(cmd: EeveeDeviceCommand): string {
  if ('id' in cmd) return cmd.id;
  if (cmd.type === 'baseboard') return 'baseboard_strip';
  if (cmd.type === 'lighting_design') return 'lighting_design';
  if (cmd.type === 'ac_design') return 'ac_design';
  if (cmd.type === 'floor_heating_all') return 'floor_heating_all';
  if (cmd.type === 'floor_heating_xray') return 'floor_heating_xray';
  if (cmd.type === 'security.arm') return 'security_arm';
  return 'scene';
}

/** 仅回滚单条指令对应的实体切片，避免误伤其他并行成功设备 */
function rollbackEntitySlice(
  current: SmartHomeState,
  baseline: SmartHomeState,
  cmd: EeveeDeviceCommand
): SmartHomeState {
  switch (cmd.type) {
    case 'scene':
      return baseline;
    case 'lighting_design':
      return recomputeTelemetry({
        ...current,
        lightingDesignMode: baseline.lightingDesignMode,
        lightStrips: baseline.lightStrips,
      });
    case 'ac_design':
      return recomputeTelemetry({
        ...current,
        acDesignMode: baseline.acDesignMode,
      });
    case 'baseboard':
      return recomputeTelemetry({ ...current, baseboardStrip: baseline.baseboardStrip });
    case 'light_strip': {
      const prev = baseline.lightStrips.find((s) => s.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        lightStrips: current.lightStrips.map((s) => (s.id === cmd.id ? prev : s)),
      });
    }
    case 'light': {
      const prev = baseline.lights.find((l) => l.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        lights: current.lights.map((l) => (l.id === cmd.id ? prev : l)),
      });
    }
    case 'curtain': {
      const prev = baseline.curtains.find((c) => c.id === cmd.id);
      if (!prev) return current;
      return {
        ...current,
        curtains: current.curtains.map((c) => (c.id === cmd.id ? prev : c)),
      };
    }
    case 'ac': {
      const prev = baseline.acs.find((a) => a.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        acs: current.acs.map((a) => (a.id === cmd.id ? prev : a)),
      });
    }
    case 'floor_heating': {
      const prev = baseline.floorHeating.find((f) => f.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        floorHeating: current.floorHeating.map((f) => (f.id === cmd.id ? prev : f)),
      });
    }
    case 'floor_heating_all':
      return recomputeTelemetry({
        ...current,
        floorHeating: baseline.floorHeating,
      });
    case 'floor_heating_xray':
      return {
        ...current,
        floorHeatingPipeVisible: baseline.floorHeatingPipeVisible,
      };
    case 'tv': {
      const prev = baseline.tvs.find((t) => t.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        tvs: current.tvs.map((t) => (t.id === cmd.id ? prev : t)),
      });
    }
    case 'security.arm':
      return recomputeTelemetry({
        ...current,
        security: {
          ...current.security,
          armMode: baseline.security.armMode,
          activeAlert: baseline.security.activeAlert,
        },
      });
    case 'security.lock': {
      const prev = baseline.security.locks.find((l) => l.id === cmd.id);
      if (!prev) return current;
      return {
        ...current,
        security: {
          ...current.security,
          locks: current.security.locks.map((l) => (l.id === cmd.id ? prev : l)),
        },
      };
    }
    case 'security.contact': {
      const prev = baseline.security.contacts.find((c) => c.id === cmd.id);
      if (!prev) return current;
      return {
        ...current,
        security: {
          ...current.security,
          contacts: current.security.contacts.map((c) => (c.id === cmd.id ? prev : c)),
          activeAlert: baseline.security.activeAlert,
        },
      };
    }
    case 'security.camera': {
      const prev = baseline.security.cameras.find((c) => c.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        security: {
          ...current.security,
          cameras: current.security.cameras.map((c) => (c.id === cmd.id ? prev : c)),
        },
      });
    }
    case 'security.presence': {
      const prev = baseline.security.presence.find((p) => p.id === cmd.id);
      if (!prev) return current;
      return {
        ...current,
        security: {
          ...current.security,
          presence: current.security.presence.map((p) => (p.id === cmd.id ? prev : p)),
        },
      };
    }
    case 'appliance': {
      const prev = baseline.appliances.find((a) => a.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        appliances: current.appliances.map((a) => (a.id === cmd.id ? prev : a)),
      });
    }
    case 'security.hazard': {
      const prev = baseline.security.hazards.find((h) => h.id === cmd.id);
      if (!prev) return current;
      return {
        ...current,
        security: {
          ...current.security,
          hazards: current.security.hazards.map((h) => (h.id === cmd.id ? prev : h)),
          activeAlert: baseline.security.activeAlert,
        },
      };
    }
    case 'garage_door': {
      const prev = baseline.garageDoors.find((gd) => gd.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        garageDoors: current.garageDoors.map((gd) => (gd.id === cmd.id ? prev : gd)),
      });
    }
    case 'ev_charger': {
      const prev = baseline.evChargers.find((ch) => ch.id === cmd.id);
      if (!prev) return current;
      return recomputeTelemetry({
        ...current,
        evChargers: current.evChargers.map((ch) => (ch.id === cmd.id ? prev : ch)),
      });
    }
    case 'vehicle.arrive':
    case 'vehicle.depart':
    case 'vehicle.precondition':
      return baseline;
  }
}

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
  private ackTimeoutMs: number;
  private readonly bindings: EntityBindingRegistry;
  private transport: EeveeTransportAdapter | null = null;
  private listeners = new Set<(snap: StudioEngineSnapshot) => void>();
  private heroProgressListeners = new Set<(progress: number) => void>();
  private intentSeq = 1;
  private pendingIntents = new Map<string, PendingIntentEntry>();
  private garageDoorPhysicalOpenPct = new Map<string, number>();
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
  private mepHighlight = false;
  private showEdges = false;
  private showAnnotations = true;
  private visualFlagsSeq = 0;
  private heroProgress: number | null = null;
  private heroProgressSeq = 0;

  constructor(options: StudioEngineOptions) {
    this.plan = options.initialPlan;
    this.theme = options.initialTheme ?? 'night';
    this.weather = options.initialWeather ?? 'clear';
    this.solarHour = options.initialSolarHour ?? defaultSolarHourForTheme(this.theme);
    this.translucentMode = options.initialTranslucent ?? true;
    this.syncMode = options.syncMode ?? 'optimistic';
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
      mepHighlight: this.mepHighlight,
      showEdges: this.showEdges,
      showAnnotations: this.showAnnotations,
      visualFlagsSeq: this.visualFlagsSeq,
      heroProgress: this.heroProgress,
      heroProgressSeq: this.heroProgressSeq,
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

  setSyncMode(mode: EngineSyncMode): void {
    this.syncMode = mode;
    if (mode !== 'optimistic_confirmed') {
      this.clearAllPending();
    }
    this.notify();
  }

  setAckTimeoutMs(timeoutMs: number): void {
    this.ackTimeoutMs = Math.max(200, timeoutMs);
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
    this.transport?.send(msg);
  }

  private announceReady(): void {
    const entities = this.exportEntitySlots();
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:ready',
      planId: this.plan.meta.id,
      entityCount: entities.length,
    });
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:entities_discovered',
      planId: this.plan.meta.id,
      entities,
    });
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

  /** 由 3D 视口上报车库门门板实时物理开度（0..100），供引擎侧座舱预温安全硬门禁校验 */
  reportGarageDoorPhysicalOpenPercent(openingId: string, openPercent: number): void {
    const clamped = Math.max(0, Math.min(100, Number.isFinite(openPercent) ? openPercent : 0));
    this.garageDoorPhysicalOpenPct.set(openingId, clamped);
  }

  private rejectIfUnsafeVehiclePrecondition(cmd: EeveeDeviceCommand): boolean {
    if (cmd.type !== 'vehicle.precondition' || cmd.mode === 'off') return false;
    const safety = evaluateVehiclePreconditionSafety(
      this.smartState,
      cmd.id,
      cmd.mode,
      this.garageDoorPhysicalOpenPct
    );
    if (safety.ok) return false;

    const targetVehicle = this.smartState.vehicles.find(
      (v) => v.id === cmd.id || v.itemId === cmd.id
    );
    this.smartState = {
      ...this.smartState,
      lastCommandRejection: safety.rejection,
    };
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
    this.notify();
    return true;
  }

  dispatchUserIntent(cmd: EeveeDeviceCommand): string {
    if (this.rejectIfLockedDesignMode(cmd)) {
      return '';
    }
    const requestId = `req_${this.intentSeq++}`;
    const outbound = this.bindings.toOutboundCommand(cmd);
    const normalized = this.bindings.normalizeInboundCommand(cmd);
    if (this.rejectIfUnsafeVehiclePrecondition(normalized)) {
      return '';
    }

    if (this.syncMode === 'optimistic') {
      this.smartState = applyEeveeCommand(this.smartState, normalized, this.compiled);
      this.emitOutbound({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'twin:device_intent',
        requestId,
        timestamp: Date.now(),
        command: outbound.command,
        twinEntityId: outbound.twinEntityId,
        externalEntityId: outbound.externalEntityId,
      });
      this.notify();
      return requestId;
    }

    if (this.syncMode === 'optimistic_confirmed') {
      const entityKey = getCommandEntityKey(normalized);

      // 若同一设备已有未确认操作（例如快速拖动滑块），保留最早未确认前的基线状态供回滚
      let baselineState = this.smartState;
      for (const [oldReqId, oldEntry] of this.pendingIntents.entries()) {
        if (oldEntry.entityKey === entityKey) {
          baselineState = oldEntry.baselineState;
          if (oldEntry.timer !== null) clearTimeout(oldEntry.timer);
          this.pendingIntents.delete(oldReqId);
        }
      }

      this.smartState = applyEeveeCommand(this.smartState, normalized, this.compiled);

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

      this.emitOutbound({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'twin:device_intent',
        requestId,
        timestamp: Date.now(),
        command: outbound.command,
        twinEntityId: outbound.twinEntityId,
        externalEntityId: outbound.externalEntityId,
      });
      this.notify();
      return requestId;
    }

    // authoritative 模式：仅发送意图
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:device_intent',
      requestId,
      timestamp: Date.now(),
      command: outbound.command,
      twinEntityId: outbound.twinEntityId,
      externalEntityId: outbound.externalEntityId,
    });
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
      if (normalized.type === 'vehicle.precondition' && normalized.mode !== 'off') {
        const safety = evaluateVehiclePreconditionSafety(
          next,
          normalized.id,
          normalized.mode,
          this.garageDoorPhysicalOpenPct
        );
        if (!safety.ok) {
          const targetVehicle = next.vehicles.find(
            (v) => v.id === normalized.id || v.itemId === normalized.id
          );
          next = {
            ...next,
            lastCommandRejection: safety.rejection,
          };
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
          continue;
        }
      }
      this.settlePendingByEntityKey(getCommandEntityKey(normalized));
      next = applyEeveeCommand(next, normalized, this.compiled);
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

      case 'eevee:set_theme':
        this.theme = msg.theme;
        this.solarHour =
          msg.solarHour !== undefined ? msg.solarHour : defaultSolarHourForTheme(msg.theme);
        if (msg.weather !== undefined) {
          this.weather = msg.weather;
        }
        if (msg.translucentMode !== undefined) {
          this.translucentMode = msg.translucentMode;
        }
        this.notify();
        return;

      case 'eevee:set_mep_highlight':
        this.mepHighlight = msg.enabled;
        if (msg.showEdges !== undefined) this.showEdges = msg.showEdges;
        if (msg.showAnnotations !== undefined) this.showAnnotations = msg.showAnnotations;
        this.visualFlagsSeq += 1;
        this.notify();
        return;

      case 'eevee:set_floor_heating_xray':
        if (msg.turnOnAllZones) {
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_all', on: true },
            this.compiled
          );
        }
        this.smartState = applyEeveeCommand(
          this.smartState,
          { type: 'floor_heating_xray', visible: msg.visible },
          this.compiled
        );
        this.notify();
        return;

      case 'eevee:set_scene':
        this.smartState = applyEeveeCommand(
          this.smartState,
          { type: 'scene', sceneId: msg.sceneId },
          this.compiled
        );
        this.notify();
        return;

      case 'eevee:set_hero_progress': {
        const clamped = Math.max(0, Math.min(1, msg.progress));
        this.heroProgress = clamped;
        this.heroProgressSeq += 1;
        if (this.heroProgressListeners.size > 0) {
          for (const fn of this.heroProgressListeners) {
            fn(clamped);
          }
        } else {
          this.notify();
        }
        return;
      }

      case 'eevee:set_hero_stage': {
        this.heroProgress = null;
        const dur = msg.durationSec;
        this.activeRoomId = 'all';
        if (msg.stage === 'plan_2d') {
          this.theme = 'sunny';
          this.solarHour = 11.2;
          this.mepHighlight = false;
          this.showEdges = false;
          this.showAnnotations = false;
          this.visualFlagsSeq += 1;
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_xray', visible: false },
            this.compiled
          );
          this.viewModeRequest = {
            seq: ++this.viewModeRequestSeq,
            viewMode: '2d',
            animate: msg.animateMorph ?? false,
            durationSec: dur,
          };
        } else if (msg.stage === 'normalize') {
          this.theme = 'sunny';
          this.solarHour = 11.2;
          this.mepHighlight = false;
          this.showEdges = true;
          this.showAnnotations = false;
          this.visualFlagsSeq += 1;
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_xray', visible: false },
            this.compiled
          );
          this.viewModeRequest = {
            seq: ++this.viewModeRequestSeq,
            viewMode: '2d',
            animate: msg.animateMorph ?? false,
            durationSec: dur,
          };
        } else if (msg.stage === 'points') {
          this.theme = 'sunny';
          this.solarHour = 11.2;
          this.mepHighlight = true;
          this.showEdges = true;
          this.showAnnotations = true;
          this.visualFlagsSeq += 1;
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_xray', visible: false },
            this.compiled
          );
          this.viewModeRequest = {
            seq: ++this.viewModeRequestSeq,
            viewMode: '2d',
            animate: msg.animateMorph ?? false,
            durationSec: dur,
          };
        } else if (msg.stage === '3d_day') {
          const animate = msg.animateMorph ?? true;
          this.theme = 'sunny';
          this.solarHour = 11.2;
          this.weather = 'clear';
          this.mepHighlight = false;
          this.showEdges = false;
          this.showAnnotations = true;
          this.visualFlagsSeq += 1;
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'scene', sceneId: 'bright' },
            this.compiled
          );
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_xray', visible: false },
            this.compiled
          );
          if (!animate) {
            this.cameraPreset = 'iso';
            this.cameraRequestSeq += 1;
          }
          this.viewModeRequest = {
            seq: ++this.viewModeRequestSeq,
            viewMode: '3d',
            animate,
            durationSec: dur ?? 1.5,
          };
        } else if (msg.stage === '3d_night') {
          const animate = msg.animateMorph ?? false;
          this.theme = 'night';
          this.solarHour = 21.5;
          this.weather = 'clear';
          this.mepHighlight = false;
          this.showEdges = false;
          this.showAnnotations = true;
          this.visualFlagsSeq += 1;
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'scene', sceneId: 'warm_vibe' },
            this.compiled
          );
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_xray', visible: false },
            this.compiled
          );
          if (!animate) {
            this.cameraPreset = 'iso';
            this.cameraRequestSeq += 1;
          }
          this.viewModeRequest = {
            seq: ++this.viewModeRequestSeq,
            viewMode: '3d',
            animate,
            durationSec: dur,
          };
        } else if (msg.stage === '3d_heating') {
          const animate = msg.animateMorph ?? false;
          this.theme = 'night';
          this.solarHour = 21.0;
          this.weather = 'clear';
          this.mepHighlight = false;
          this.showEdges = false;
          this.showAnnotations = true;
          this.visualFlagsSeq += 1;
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'scene', sceneId: 'warm_vibe' },
            this.compiled
          );
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_all', on: true },
            this.compiled
          );
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_xray', visible: true },
            this.compiled
          );
          if (!animate) {
            this.cameraPreset = 'iso';
            this.cameraRequestSeq += 1;
          }
          this.viewModeRequest = {
            seq: ++this.viewModeRequestSeq,
            viewMode: '3d',
            animate,
            durationSec: dur,
          };
        } else {
          // quote / closing：保持完整 3D 全景等轴测展示态
          this.mepHighlight = false;
          this.showEdges = false;
          this.showAnnotations = false;
          this.visualFlagsSeq += 1;
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'floor_heating_xray', visible: false },
            this.compiled
          );
          this.cameraPreset = 'iso';
          this.cameraRequestSeq += 1;
          this.viewModeRequest = {
            seq: ++this.viewModeRequestSeq,
            viewMode: '3d',
            animate: msg.animateMorph ?? false,
            durationSec: dur,
          };
        }
        this.notify();
        return;
      }

      case 'eevee:request_snapshot':
        this.snapshotRequest = {
          seq: ++this.snapshotRequestSeq,
          requestId: msg.requestId,
          maxWidth: msg.maxWidth,
        };
        this.notify();
        return;

      case 'eevee:bind_entities':
        this.setEntityBindings(msg.bindings);
        return;

      case 'eevee:state_patch':
        this.applyAuthoritativeCommands(msg.commands);
        return;

      case 'eevee:command_ack':
        this.settlePendingByRequestId(msg.requestId, msg.ok, msg.error);
        return;

      case 'eevee:telemetry_override': {
        const nextRooms = { ...this.smartState.rooms };
        if (msg.rooms) {
          for (const [roomKey, patch] of Object.entries(msg.rooms)) {
            const roomId = roomKey.startsWith('climate_')
              ? roomKey.slice('climate_'.length)
              : this.bindings.toTwinId(roomKey).replace(/^climate_/, '');
            const existing = nextRooms[roomId];
            if (!existing) continue;
            nextRooms[roomId] = {
              ...existing,
              tempC: patch.tempC ?? existing.tempC,
              humidityPct: patch.humidityPct ?? existing.humidityPct,
              pm25: patch.pm25 ?? existing.pm25,
            };
          }
        }
        this.smartState = {
          ...this.smartState,
          rooms: nextRooms,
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
        if (msg.preset !== undefined || msg.roomId === 'all' || msg.roomId === undefined) {
          this.cameraRequestSeq += 1;
        }
        this.notify();
        return;

      case 'eevee:set_viewport_active':
        if (this.viewportActive !== msg.active) {
          this.viewportActive = msg.active;
          this.notify();
        }
        return;

      case 'eevee:set_mood':
        this.theme = msg.theme;
        this.solarHour =
          msg.solarHour !== undefined ? msg.solarHour : defaultSolarHourForTheme(msg.theme);
        if (msg.weather !== undefined) {
          this.weather = msg.weather;
        }
        if (msg.translucentMode !== undefined) {
          this.translucentMode = msg.translucentMode;
        }
        if (msg.lightingDesignMode !== undefined && !this.isDesignModeLocked()) {
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'lighting_design', mode: msg.lightingDesignMode },
            this.compiled
          );
        }
        if (msg.acDesignMode !== undefined && !this.isDesignModeLocked()) {
          this.smartState = applyEeveeCommand(
            this.smartState,
            { type: 'ac_design', mode: msg.acDesignMode },
            this.compiled
          );
        }
        this.notify();
        return;
    }
  }

  selectRoom(roomId: string | 'all'): void {
    this.activeRoomId = roomId;
    if (roomId === 'all') {
      this.cameraPreset = 'iso';
      this.cameraRequestSeq += 1;
    }
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:room_selected',
      roomId,
    });
    this.notify();
  }

  setTheme(theme: StudioTheme): void {
    this.theme = theme;
    this.solarHour = defaultSolarHourForTheme(theme);
    this.notify();
  }

  setWeather(weather: WeatherType): void {
    this.weather = weather;
    this.notify();
  }

  setSolarHour(hour: number): void {
    const clamped = Math.max(0, Math.min(24, hour));
    this.solarHour = clamped;
    this.theme = themeFromSolarHour(clamped);
    this.notify();
  }

  setLightingDesignMode(mode: LightingDesignMode): void {
    if (this.rejectIfLockedDesignMode({ type: 'lighting_design', mode })) return;
    this.smartState = applyEeveeCommand(
      this.smartState,
      { type: 'lighting_design', mode },
      this.compiled
    );
    this.notify();
  }

  setAcDesignMode(mode: AcDesignMode): void {
    if (this.rejectIfLockedDesignMode({ type: 'ac_design', mode })) return;
    this.smartState = applyEeveeCommand(
      this.smartState,
      { type: 'ac_design', mode },
      this.compiled
    );
    this.notify();
  }

  setTranslucentMode(enabled: boolean): void {
    this.translucentMode = enabled;
    this.notify();
  }

  setWifiCoverageVisible(enabled: boolean): void {
    this.wifiCoverageVisible = enabled;
    this.notify();
  }

  setCameraPreset(preset: CameraPreset): void {
    this.cameraPreset = preset;
    this.cameraRequestSeq += 1;
    this.notify();
  }

  setCinemaCameraPreset(preset: CinemaCameraPresetId): void {
    this.activeRoomId = 'all';
    this.cinemaCameraPreset = preset;
    this.cinemaCameraRequestSeq += 1;
    this.notify();
  }

  setViewportActive(active: boolean): void {
    if (this.viewportActive === active) return;
    this.viewportActive = active;
    this.notify();
  }

  emitLoadingProgress(payload: {
    percent: number;
    stage: string;
    loadedCount: number;
    totalCount: number;
    loadedBytes: number;
    totalBytes: number;
    done: boolean;
  }): void {
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:loading_progress',
      percent: Math.max(0, Math.min(100, Math.round(payload.percent))),
      stage: payload.stage,
      loadedCount: payload.loadedCount,
      totalCount: payload.totalCount,
      loadedBytes: payload.loadedBytes,
      totalBytes: payload.totalBytes,
      done: payload.done,
    });
  }

  notifyDeviceToggled(payload: {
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
  }): void {
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:device_toggled',
      ...payload,
    });
  }

  notifyItemSelected(itemId: string | null, assetId: string | null, roomId: string | null): void {
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:item_selected',
      itemId,
      assetId,
      roomId,
    });
    const ptMeta = itemId ? this.eeveePointMetaByItemId[itemId] : undefined;
    if (ptMeta) {
      this.emitOutbound({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'twin:point_selected',
        pointId: ptMeta.pointId,
        pointCode: ptMeta.pointCode,
        deviceType: ptMeta.deviceType,
        deviceLabel: ptMeta.deviceLabel,
        categoryName: ptMeta.categoryName ?? null,
        productId: ptMeta.productId ?? null,
        productName: ptMeta.productName ?? null,
        productModel: ptMeta.productModel ?? null,
        brandName: ptMeta.brandName ?? null,
        productImageUrl: ptMeta.productImageUrl ?? null,
        unitPrice: ptMeta.unitPrice ?? null,
        quoteId: ptMeta.quoteId ?? null,
        quoteItemId: ptMeta.quoteItemId ?? null,
        quoteQty: ptMeta.quoteQty ?? null,
        itemId: ptMeta.itemId ?? itemId,
        roomId: ptMeta.roomId,
        roomName: ptMeta.roomName ?? null,
      });
    } else if (itemId !== null && Object.keys(this.eeveePointMetaByPointId).length === 0) {
      const resolved = this.compiled.resolvedItems.find((it) => it.spec.id === itemId);
      if (resolved && resolved.asset.category === 'mep') {
        const targetRoomId = resolved.spec.roomId ?? roomId ?? null;
        const roomMetric = targetRoomId
          ? this.compiled.roomMetrics.find((rm) => rm.id === targetRoomId)
          : undefined;
        this.emitOutbound({
          protocol: EEVEE_PROTOCOL_VERSION,
          kind: 'twin:point_selected',
          pointId: resolved.spec.id,
          deviceType: resolved.asset.id,
          deviceLabel: resolved.spec.label ?? resolved.asset.nameZh,
          categoryName: '智能与强弱电点位',
          productId: null,
          productName: resolved.spec.label ?? resolved.asset.nameZh,
          productModel: null,
          brandName: null,
          productImageUrl: null,
          unitPrice: null,
          quoteId: null,
          quoteItemId: null,
          quoteQty: null,
          itemId: resolved.spec.id,
          roomId: targetRoomId,
          roomName: roomMetric?.name ?? null,
        });
      }
    } else if (itemId === null) {
      this.emitOutbound({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'twin:point_selected',
        pointId: null,
      });
    }
  }

  notifyOpenQuoteItem(meta: EeveeCompiledPointMeta): void {
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:open_quote_item',
      pointId: meta.pointId,
      quoteId: meta.quoteId ?? null,
      quoteItemId: meta.quoteItemId ?? null,
      productId: meta.productId ?? null,
    });
  }

  notifyViewModeChanged(viewMode: '2d' | '3d'): void {
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:view_mode_changed',
      viewMode,
    });
  }

  notifyHeroWheel(deltaY: number): void {
    if (!Number.isFinite(deltaY) || deltaY === 0) return;
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:hero_wheel',
      deltaY,
    });
  }

  emitSnapshotResult(payload: {
    requestId: string;
    ok: boolean;
    dataUrl?: string;
    width?: number;
    height?: number;
    error?: string;
  }): void {
    this.emitOutbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:snapshot_ready',
      ...payload,
    });
  }

  exportEntitySlots(): EntitySlotDescriptor[] {
    return discoverEntitySlots(this.compiled, this.smartState, this.bindings);
  }

  exportAiManifest() {
    return buildCompactAiManifest(ALL_ASSETS, ALL_ZONE_PRESETS);
  }

  getBindings(): EntityBindingRegistry {
    return this.bindings;
  }

  dispose(): void {
    this.clearAllPending();
    this.disconnectTransport();
    this.listeners.clear();
    this.heroProgressListeners.clear();
  }
}

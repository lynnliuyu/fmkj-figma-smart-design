import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DEMO_FLOOR_PLANS } from '../demos';
import { FloorPlanStudioEngine } from '../sdk/FloorPlanStudioEngine';
import type { createViewportPerfProbe } from '../viewer/viewportPerfProbe';
import { EEVEE_PROTOCOL_VERSION } from '../eevee/protocol';
import { Eevee3dCardApp } from './Eevee3dCardApp';
import {
  buildBoundEntityLiveViews,
  buildHaBindingIndex,
  buildHaServiceCallForBinding,
  DEFAULT_AUTHENTICATED_SNAPSHOT_URL,
  fetchSnapshotPayloadWithAuthRetry,
  haDeltaToDeviceCommands,
  HaBindingIndex,
  HaHassDeltaTracker,
  isFloorPlanSpec,
  isProjectTwinPayload,
  isSafeSnapshotUrl,
  parseEeveeHaSnapshot,
  resolveCardSnapshotUrl,
  sanitizeCardConfig,
  type HaCardControlAction,
} from './haCardBridge';
import { EEVEE_3D_CARD_SHADOW_CSS } from './haCardStyles';
import type {
  BoundEntityLiveView,
  EeveeHaCardConfig,
  EeveeHaSnapshot,
  HomeAssistantLike,
  ResolvedHaBinding,
} from './haCardTypes';

export const EEVEE_3D_CARD_TAG = 'eevee-3d-card';
export const EEVEE_3D_CARD_EDITOR_TAG = 'eevee-3d-card-editor';
export const DEFAULT_SNAPSHOT_URL = DEFAULT_AUTHENTICATED_SNAPSHOT_URL;

const CACHE_KEY_PREFIX = 'eevee_3d_card_snapshot_v1:';
const DEFAULT_STUB_CONFIG: EeveeHaCardConfig = {
  type: `custom:${EEVEE_3D_CARD_TAG}`,
  title: 'Eevee 3D 全屋',
  snapshot_url: DEFAULT_SNAPSHOT_URL,
  demandRender: true,
  theme: 'night',
  wallMode: 'cutaway',
  show_header: true,
  show_device_bar: true,
  disable_remote_glbs: true,
};

interface CustomCardRegistration {
  type: string;
  name: string;
  description: string;
  preview?: boolean;
  documentationURL?: string;
}

declare global {
  interface Window {
    customCards?: CustomCardRegistration[];
  }
}

function readCachedSnapshot(cacheKey: string): EeveeHaSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = parseEeveeHaSnapshot(JSON.parse(raw));
    return parsed.ok ? parsed.snapshot : null;
  } catch {
    return null;
  }
}

function writeCachedSnapshot(cacheKey: string, snapshot: EeveeHaSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(cacheKey, JSON.stringify(snapshot));
  } catch {
    // 存储配额受限时静默忽略，不影响实时展示
  }
}

/**
 * 原生 Home Assistant Lovelace 自定义 3D 卡片（Web Component `<eevee-3d-card>`）。
 * - 原生接收 HA `set hass(hass)`，通过 `this._hass.fetchWithAuth` 拉取受保护的 `/api/eevee_3d/snapshot`；
 * - 通过 `HaHassDeltaTracker` 按绑定实体差量直驱 Three.js 场景，无关实体变化时 0 React 重渲染、0 RAF 唤醒；
 * - 默认开启 `demandRender: true`（静置 0% GPU），支持 `project_id` 多项目隔离与本地缓存兜底。
 */
export class Eevee3dCardElement extends HTMLElement {
  private _config: EeveeHaCardConfig = { ...DEFAULT_STUB_CONFIG };
  private _hass: HomeAssistantLike | null = null;
  private _snapshot: EeveeHaSnapshot | null = null;
  private _engine: FloorPlanStudioEngine | null = null;
  private _bindingIndex: HaBindingIndex = new HaBindingIndex([]);
  private _deltaTracker = new HaHassDeltaTracker();
  private _liveViews: BoundEntityLiveView[] = [];
  private _syncing = false;
  private _statusMessage: string | null = null;
  private _loadedSnapshotUrl: string | null = null;
  private _needsAuthRetryUrl: string | null = null;
  private _inFlightUnauthUrl: string | null = null;
  private _shadow: ShadowRoot;
  private _mountEl: HTMLDivElement;
  private _reactRoot: Root | null = null;
  private _perfProbe: ReturnType<typeof createViewportPerfProbe> | null = null;
  private _selectBindingFn: ((entityId: string | null) => void) | null = null;
  private _fetchController: AbortController | null = null;
  private _hassUpdateCount = 0;
  private _hassAppliedDeltaCount = 0;

  constructor() {
    super();
    this._shadow = this.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = EEVEE_3D_CARD_SHADOW_CSS;
    this._mountEl = document.createElement('div');
    this._mountEl.style.width = '100%';
    this._mountEl.style.height = '100%';
    this._shadow.append(styleEl, this._mountEl);
  }

  static getStubConfig(): EeveeHaCardConfig {
    return { ...DEFAULT_STUB_CONFIG };
  }

  static getConfigElement(): HTMLElement {
    return document.createElement(EEVEE_3D_CARD_EDITOR_TAG);
  }

  /** Home Assistant 2024.11+ 原生声明式可视化编辑器 Schema */
  static getConfigForm() {
    return {
      schema: [
        { name: 'title', selector: { text: {} } },
        { name: 'project_id', selector: { text: {} } },
        { name: 'snapshot_url', selector: { text: {} } },
        { name: 'demandRender', selector: { boolean: {} } },
        {
          name: 'theme',
          selector: {
            select: {
              options: [
                { value: 'night', label: '暗夜灯光' },
                { value: 'sunny', label: '日光晴朗' },
                { value: 'sunset', label: '暮色暖光' },
                { value: 'mist', label: '晨雾柔和' },
              ],
            },
          },
        },
        {
          name: 'wallMode',
          selector: {
            select: {
              options: [
                { value: 'cutaway', label: '智能半切墙' },
                { value: 'full', label: '完整建筑墙' },
                { value: 'low', label: '低墙俯视' },
              ],
            },
          },
        },
        { name: 'show_header', selector: { boolean: {} } },
        { name: 'show_device_bar', selector: { boolean: {} } },
      ],
    };
  }

  getCardSize(): number {
    return 8;
  }

  getLayoutOptions() {
    return {
      grid_columns: 4,
      grid_min_columns: 2,
      grid_rows: 6,
      grid_min_rows: 4,
    };
  }

  setConfig(config: EeveeHaCardConfig): void {
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error('eevee-3d-card: 配置对象无效');
    }
    const rawSnapshotUrl = (config as Record<string, unknown>).snapshot_url;
    if (typeof rawSnapshotUrl === 'string' && rawSnapshotUrl.trim() && !isSafeSnapshotUrl(rawSnapshotUrl)) {
      throw new Error('eevee-3d-card: snapshot_url 仅支持同源相对路径或 HTTPS 地址');
    }

    const sanitized = sanitizeCardConfig(config) ?? {};
    const resolvedUrl = resolveCardSnapshotUrl(sanitized);
    const merged: EeveeHaCardConfig = {
      ...DEFAULT_STUB_CONFIG,
      ...sanitized,
      snapshot_url: resolvedUrl,
    };
    this._config = merged;
    this.ensureEngine();

    if (merged.snapshot) {
      const parsed = parseEeveeHaSnapshot(merged.snapshot);
      if (parsed.ok) {
        this.applySnapshot(parsed.snapshot);
      } else {
        this._statusMessage = parsed.error;
      }
    } else if (merged.snapshot_url && merged.snapshot_url !== this._loadedSnapshotUrl) {
      const cached = readCachedSnapshot(CACHE_KEY_PREFIX + merged.snapshot_url);
      if (cached) this.applySnapshot(cached);
      if (this.isConnected) void this.fetchSnapshotFromUrl(merged.snapshot_url);
    } else {
      this.rebuildBindings();
    }

    if (this._config.theme && this._engine) {
      this._engine.setTheme(this._config.theme);
    }
    this.renderApp();
  }

  set hass(hass: HomeAssistantLike) {
    const prevHasAuth = Boolean(this._hass?.fetchWithAuth);
    this._hass = hass;
    this._hassUpdateCount += 1;
    if (!this._engine) return;

    // 若 connectedCallback/setConfig 先于 set hass 触发（已 401 或正在无鉴权请求中），收到 hass.fetchWithAuth 后立即带鉴权重试
    if (!prevHasAuth && hass?.fetchWithAuth && this.isConnected) {
      const retryUrl = this._needsAuthRetryUrl ?? this._inFlightUnauthUrl;
      if (retryUrl && retryUrl !== this._loadedSnapshotUrl) {
        this._needsAuthRetryUrl = null;
        this._inFlightUnauthUrl = null;
        void this.fetchSnapshotFromUrl(retryUrl);
      }
    }

    const changed = this._deltaTracker.diff(hass?.states);
    if (changed.length === 0) return;

    this._hassAppliedDeltaCount += 1;
    const commands = haDeltaToDeviceCommands(changed, this._bindingIndex);
    if (commands.length > 0) {
      this._engine.receiveRawMessage({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'eevee:state_patch',
        commands,
      });
    }
    this._liveViews = buildBoundEntityLiveViews(this._bindingIndex, hass?.states);
    this.renderApp();
  }

  get hass(): HomeAssistantLike | null {
    return this._hass;
  }

  connectedCallback(): void {
    this.ensureEngine();
    if (!this._reactRoot) {
      this._reactRoot = createRoot(this._mountEl);
    }
    this.renderApp();
    if (!this._config.snapshot && this._config.snapshot_url && this._loadedSnapshotUrl !== this._config.snapshot_url) {
      void this.fetchSnapshotFromUrl(this._config.snapshot_url);
    }
  }

  disconnectedCallback(): void {
    this._fetchController?.abort();
    this._fetchController = null;
    if (this._reactRoot) {
      this._reactRoot.unmount();
      this._reactRoot = null;
    }
    this._perfProbe = null;
    this._selectBindingFn = null;
  }

  /** 供自动化验收与调试读取性能状态、按需休眠指标与实体绑定统计 */
  getPerfSnapshot() {
    return {
      viewport: this._perfProbe?.snapshot() ?? null,
      demandRender: this._config.demandRender ?? true,
      hassUpdateCount: this._hassUpdateCount,
      hassAppliedDeltaCount: this._hassAppliedDeltaCount,
      boundCount: this._bindingIndex.list.length,
    };
  }

  getBoundViews(): BoundEntityLiveView[] {
    return this._liveViews;
  }

  /** 供测试直接触发某一绑定实体的交互（与点击 3D 设备 / 胶囊一致） */
  async triggerBoundEntity(entityId: string, action: HaCardControlAction = { type: 'toggle' }): Promise<boolean> {
    const binding = this._bindingIndex.getPrimaryByEntityId(entityId);
    if (!binding) return false;
    this._selectBindingFn?.(entityId);
    await this.invokeHaService(binding, action);
    return true;
  }

  private ensureEngine(): FloorPlanStudioEngine {
    if (!this._engine) {
      this._engine = new FloorPlanStudioEngine({
        initialPlan: DEMO_FLOOR_PLANS[0],
        initialScene: 'home',
        initialTheme: this._config.theme ?? 'night',
        initialWeather: 'clear',
        initialWifiCoverageVisible: false,
        initialShowAnnotations: false,
        syncMode: 'optimistic',
        sandboxMode: false,
      });
    }
    return this._engine;
  }

  private applySnapshot(snapshot: EeveeHaSnapshot): void {
    this._snapshot = snapshot;
    this._statusMessage = null;
    const engine = this.ensureEngine();

    if (snapshot.cardConfig) {
      if (this._config.demandRender === undefined && snapshot.cardConfig.demandRender !== undefined) {
        this._config = { ...this._config, demandRender: snapshot.cardConfig.demandRender };
      }
      if (!this._config.title && snapshot.cardConfig.title) {
        this._config = { ...this._config, title: snapshot.cardConfig.title };
      }
    }

    if (snapshot.floorplan) {
      if (isProjectTwinPayload(snapshot.floorplan)) {
        engine.loadEeveeProject(snapshot.floorplan, {
          embedMode: 'live',
          initialViewMode: '3d',
          autoPlayMorph: false,
        });
      } else if (isFloorPlanSpec(snapshot.floorplan)) {
        engine.loadFloorPlan(snapshot.floorplan);
      }
    }

    this.rebuildBindings();
  }

  private rebuildBindings(): void {
    const engine = this.ensureEngine();
    const snap = engine.getSnapshot();
    this._bindingIndex = buildHaBindingIndex({
      bindings: this._snapshot?.bindings ?? [],
      entityOverrides: this._config.entities,
      compiled: snap.compiled,
      smartState: snap.smartState,
      pointMetaByPointId: snap.eeveePointMetaByPointId,
    });
    engine.setEntityBindings(this._bindingIndex.exportRegistryMap());
    this._deltaTracker.setTrackedEntities(this._bindingIndex.byEntityId.keys());
    this._deltaTracker.reset();

    if (this._hass?.states) {
      const initialChanges = this._deltaTracker.diff(this._hass.states);
      if (initialChanges.length > 0) {
        const commands = haDeltaToDeviceCommands(initialChanges, this._bindingIndex);
        if (commands.length > 0) {
          engine.receiveRawMessage({
            protocol: EEVEE_PROTOCOL_VERSION,
            kind: 'eevee:state_patch',
            commands,
          });
        }
      }
    }
    this._liveViews = buildBoundEntityLiveViews(this._bindingIndex, this._hass?.states);
  }

  private async fetchSnapshotFromUrl(url: string, forceBust = false): Promise<void> {
    if (!isSafeSnapshotUrl(url)) {
      this._statusMessage = '快照地址不安全，已拦截';
      this.renderApp();
      return;
    }
    this._fetchController?.abort();
    const controller = new AbortController();
    this._fetchController = controller;
    const isRelativePath = url.startsWith('/') && !url.startsWith('//');
    this._inFlightUnauthUrl = isRelativePath && !this._hass?.fetchWithAuth ? url : null;
    this._syncing = true;
    this.renderApp();

    try {
      const result = await fetchSnapshotPayloadWithAuthRetry({
        url,
        forceBust,
        signal: controller.signal,
        getFetchWithAuth: () => this._hass?.fetchWithAuth,
      });
      if (controller.signal.aborted) return;
      if (result.kind === 'needs_auth_retry') {
        this._needsAuthRetryUrl = url;
        return;
      }
      this._loadedSnapshotUrl = url;
      this._needsAuthRetryUrl = null;
      writeCachedSnapshot(CACHE_KEY_PREFIX + url, result.snapshot);
      this.applySnapshot(result.snapshot);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (!this._snapshot) {
        this._statusMessage = '暂未加载到项目快照，当前以默认示范户型展示';
      } else {
        this._statusMessage = `刷新失败，继续使用本地缓存（${err instanceof Error ? err.message : '网络异常'}）`;
      }
    } finally {
      if (this._fetchController === controller) {
        this._inFlightUnauthUrl = null;
        if (!controller.signal.aborted) {
          this._syncing = false;
          this.renderApp();
        }
      }
    }
  }

  private handleSyncNow = async (): Promise<void> => {
    if (this._syncing) return;
    this._syncing = true;
    this.renderApp();
    try {
      if (this._hass?.callService) {
        try {
          await this._hass.callService('eevee_3d', 'sync_now', {});
        } catch {
          // 仅卡片独立使用未装后端集成或非管理员时直接回退拉取 snapshot_url
        }
      }
      if (this._config.snapshot_url) {
        await this.fetchSnapshotFromUrl(this._config.snapshot_url, true);
      }
    } finally {
      this._syncing = false;
      this.renderApp();
    }
  };

  private invokeHaService = async (
    binding: ResolvedHaBinding,
    action: HaCardControlAction = { type: 'toggle' },
  ): Promise<void> => {
    const current = this._hass?.states?.[binding.entityId];
    const dispatch = buildHaServiceCallForBinding(binding, current, action);
    if (!dispatch) return;
    if (!this._hass?.callService) {
      throw new Error('Home Assistant 连接未就绪');
    }
    await this._hass.callService(dispatch.domain, dispatch.service, dispatch.serviceData);
  };

  private renderApp(): void {
    if (!this._reactRoot || !this._engine) return;
    const isPanelMode = this.hasAttribute('data-panel-mode') || this.getAttribute('mode') === 'panel';
    this._reactRoot.render(
      React.createElement(Eevee3dCardApp, {
        engine: this._engine,
        bindingIndex: this._bindingIndex,
        config: this._config,
        snapshot: this._snapshot,
        hass: this._hass,
        liveViews: this._liveViews,
        syncing: this._syncing,
        statusMessage: this._statusMessage,
        isPanelMode,
        onSyncNow: () => void this.handleSyncNow(),
        onCallService: this.invokeHaService,
        onRegisterPerfProbe: (probe) => {
          this._perfProbe = probe;
        },
        onRegisterSelectBinding: (fn) => {
          this._selectBindingFn = fn;
        },
      }),
    );
  }
}

/** 轻量 HA Lovelace 可视化配置编辑器（兼容未启用 getConfigForm 的旧版 HA） */
export class Eevee3dCardEditorElement extends HTMLElement {
  private _config: EeveeHaCardConfig = { ...DEFAULT_STUB_CONFIG };
  private _shadow: ShadowRoot;

  constructor() {
    super();
    this._shadow = this.attachShadow({ mode: 'open' });
  }

  setConfig(config: EeveeHaCardConfig): void {
    this._config = { ...DEFAULT_STUB_CONFIG, ...(sanitizeCardConfig(config) ?? {}) };
    this.render();
  }

  private emitChange(patch: Partial<EeveeHaCardConfig>): void {
    this._config = { ...this._config, ...patch };
    this.dispatchEvent(
      new CustomEvent('config-changed', {
        detail: { config: this._config },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private render(): void {
    this._shadow.innerHTML = '';
    const style = document.createElement('style');
    style.textContent = `
      .ed { display: grid; gap: 10px; font-family: inherit; font-size: 13px; padding: 6px 0; }
      label { display: grid; gap: 4px; }
      input[type="text"], select { padding: 7px 10px; border-radius: 8px; border: 1px solid rgba(128,128,128,0.35); background: transparent; color: inherit; }
      .row { display: flex; align-items: center; gap: 8px; }
    `;
    const wrap = document.createElement('div');
    wrap.className = 'ed';

    const mkText = (label: string, key: 'title' | 'project_id' | 'snapshot_url') => {
      const el = document.createElement('label');
      el.textContent = label;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = String(this._config[key] ?? '');
      input.addEventListener('change', () => this.emitChange({ [key]: input.value.trim() }));
      el.appendChild(input);
      return el;
    };

    const mkBool = (label: string, key: 'demandRender' | 'show_header' | 'show_device_bar') => {
      const el = document.createElement('label');
      el.className = 'row';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = this._config[key] !== false;
      input.addEventListener('change', () => this.emitChange({ [key]: input.checked }));
      el.append(input, document.createTextNode(label));
      return el;
    };

    wrap.append(
      mkText('卡片标题', 'title'),
      mkText('项目 ID（可选，多项目隔离）', 'project_id'),
      mkText('同步快照地址（snapshot_url）', 'snapshot_url'),
      mkBool('按需渲染（静置 0% GPU）', 'demandRender'),
      mkBool('显示顶部工具栏', 'show_header'),
      mkBool('显示底部设备快捷条', 'show_device_bar'),
    );
    this._shadow.append(style, wrap);
  }
}

export function registerEevee3dCard(): void {
  if (typeof customElements !== 'undefined') {
    if (!customElements.get(EEVEE_3D_CARD_TAG)) {
      customElements.define(EEVEE_3D_CARD_TAG, Eevee3dCardElement);
    }
    if (!customElements.get(EEVEE_3D_CARD_EDITOR_TAG)) {
      customElements.define(EEVEE_3D_CARD_EDITOR_TAG, Eevee3dCardEditorElement);
    }
  }
  if (typeof window !== 'undefined') {
    window.customCards = window.customCards ?? [];
    if (!window.customCards.some((c) => c.type === EEVEE_3D_CARD_TAG)) {
      window.customCards.push({
        type: EEVEE_3D_CARD_TAG,
        name: 'Eevee 3D 全屋智能',
        description: '原生接入 Home Assistant，按需渲染静置 0% GPU 的可交互 3D 全屋仪表盘卡片',
        preview: true,
      });
    }
  }
}

registerEevee3dCard();

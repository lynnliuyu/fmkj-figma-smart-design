import type { FloorPlanSpec, StudioTheme, WallDisplayMode } from '../core/types';
import type { HaEntityState } from '../eevee/homeAssistantAdapter';
import type { EeveeProjectTwinPayload } from '../eevee/pointMapCompiler';

/** 与 Lane 1 (#902 / #905) 对齐的单个点位 ↔ Home Assistant 实体绑定项 */
export interface EeveeHaBindingItem {
  pointId: string;
  entityId: string;
  domain: string;
  room?: string;
  label?: string;
}

/** Lovelace 卡片配置（兼容 getStubConfig、YAML、可视化编辑器与 #905 推送配置） */
export interface EeveeHaCardConfig {
  type?: string;
  title?: string;
  project_id?: string;
  snapshot_url?: string;
  /** 兼容 #905 推送配置中可能附带的字段（卡片侧出于安全策略忽略，仅由后端集成使用） */
  sync_url?: string;
  snapshot?: EeveeHaSnapshot;
  demandRender?: boolean;
  theme?: StudioTheme;
  wallMode?: WallDisplayMode;
  height?: string | number;
  show_header?: boolean;
  show_device_bar?: boolean;
  disable_remote_glbs?: boolean;
  entities?: Record<string, string>;
}

/** 与 Lane 1 (#902 / #905) 对齐的统一同步快照契约（version: 1） */
export interface EeveeHaSnapshot {
  version: 1;
  projectId: string;
  projectName: string;
  updatedAt: string;
  floorplan: EeveeProjectTwinPayload | FloorPlanSpec | null;
  bindings: EeveeHaBindingItem[];
  cardConfig?: EeveeHaCardConfig;
}

/** Home Assistant 注入给 Lovelace 自定义卡片与 Panel 的标准 `hass` 接口子集 */
export interface HomeAssistantLike {
  states: Record<string, HaEntityState | undefined>;
  callService: (
    domain: string,
    service: string,
    serviceData?: Record<string, unknown>,
    target?: { entity_id?: string | string[] },
  ) => Promise<unknown> | unknown;
  fetchWithAuth?: (path: string, init?: RequestInit) => Promise<Response>;
  language?: string;
  themes?: { darkMode?: boolean };
}

export type ResolvedTwinTargetKind =
  | 'light'
  | 'light_strip'
  | 'baseboard'
  | 'curtain'
  | 'garage_door'
  | 'ac'
  | 'floor_heating'
  | 'tv'
  | 'appliance'
  | 'lock'
  | 'contact'
  | 'camera'
  | 'presence'
  | 'hazard'
  | 'ev_charger'
  | 'generic';

export interface ResolvedHaBinding {
  pointId: string;
  entityId: string;
  domain: string;
  room: string;
  label: string;
  twinEntityId: string;
  twinKind: ResolvedTwinTargetKind;
  itemId?: string;
  roomId?: string;
  openingId?: string;
}

export interface HaCardServiceDispatch {
  domain: string;
  service: string;
  serviceData: Record<string, unknown>;
}

export interface BoundEntityLiveView {
  binding: ResolvedHaBinding;
  state: string;
  available: boolean;
  active: boolean;
  alert: boolean;
  summaryText: string;
  brightnessPct?: number;
  kelvin?: number;
  positionPct?: number;
  targetTempC?: number;
  currentTempC?: number;
  hvacMode?: string;
  deviceClass?: string;
  percentage?: number;
  unit?: string;
}

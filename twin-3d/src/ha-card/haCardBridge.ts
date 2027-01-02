import { clamp } from '../core/geometryUtils';
import type { CompiledFloorPlan, FloorPlanSpec, ResolvedItem, StudioTheme, WallDisplayMode } from '../core/types';
import type { HaEntityState } from '../eevee/homeAssistantAdapter';
import type { EeveeCompiledPointMeta, EeveeProjectTwinPayload } from '../eevee/pointMapCompiler';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { SelectedSmartDevice } from '../smart/smartEffects3D';
import type { AcMode, SmartHomeState } from '../smart/smartHomeTypes';
import type {
  BoundEntityLiveView,
  EeveeHaBindingItem,
  EeveeHaCardConfig,
  EeveeHaSnapshot,
  HaCardServiceDispatch,
  ResolvedHaBinding,
  ResolvedTwinTargetKind,
} from './haCardTypes';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isFin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const lowerStr = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '');

export const DEFAULT_AUTHENTICATED_SNAPSHOT_URL = '/api/eevee_3d/snapshot';

const VALID_THEMES = new Set<StudioTheme>(['night', 'mist', 'sunny', 'sunset']);
const VALID_WALL_MODES = new Set<WallDisplayMode>(['full', 'low', 'cutaway']);
const ENTITY_ID_RE = /^[a-z0-9_]+\.[a-z0-9_]+$/i;
const SAFE_PROJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;

const CONTACT_CLASSES = new Set(['door', 'window', 'opening', 'garage_door']);
const PRESENCE_CLASSES = new Set(['occupancy', 'motion', 'presence', 'moving']);
const HAZARD_CLASSES = new Set(['smoke', 'moisture', 'gas', 'carbon_monoxide', 'safety', 'heat']);

const HA_CLIMATE_MODES: Record<string, { on: boolean; mode?: AcMode }> = {
  off: { on: false },
  cool: { on: true, mode: 'cool' },
  heat: { on: true, mode: 'heat' },
  fan_only: { on: true, mode: 'fan' },
  heat_cool: { on: true, mode: 'cool' },
  auto: { on: true, mode: 'cool' },
  dry: { on: true, mode: 'cool' },
};

/** 仅允许同源相对路径（如 `/api/eevee_3d/snapshot`）或 HTTPS URL，拦截 `javascript:` / `file:` / 协议相对路径。 */
export function isSafeSnapshotUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeProjectId(projectId: string): boolean {
  const trimmed = projectId.trim();
  if (!trimmed || trimmed.includes('..')) return false;
  return SAFE_PROJECT_ID_RE.test(trimmed);
}

export function isProjectTwinPayload(v: unknown): v is EeveeProjectTwinPayload {
  return (
    isRecord(v) &&
    typeof v.projectId === 'string' &&
    typeof v.projectName === 'string' &&
    isRecord(v.shell) &&
    Array.isArray(v.shell.walls)
  );
}

export function isFloorPlanSpec(v: unknown): v is FloorPlanSpec {
  return (
    isRecord(v) &&
    isRecord(v.meta) &&
    typeof v.meta.id === 'string' &&
    Array.isArray(v.walls) &&
    Array.isArray(v.rooms)
  );
}

/**
 * 清洗并白名单化 Lovelace 卡片配置：
 * - 接受 `project_id`（与 #905 推送契约对齐）；
 * - 出于安全边界主动忽略 `sync_url`（避免前端直接携带同步源地址）；
 * - 校验 `snapshot_url` / `theme` / `wallMode` / `height` / `entities`。
 */
export function sanitizeCardConfig(raw: unknown): EeveeHaCardConfig | undefined {
  if (!isRecord(raw)) return undefined;
  const out: EeveeHaCardConfig = {};
  if (typeof raw.type === 'string') out.type = raw.type;
  if (typeof raw.title === 'string') out.title = raw.title.trim().slice(0, 80);
  if (typeof raw.project_id === 'string' && isSafeProjectId(raw.project_id)) {
    out.project_id = raw.project_id.trim();
  }
  if (typeof raw.snapshot_url === 'string' && isSafeSnapshotUrl(raw.snapshot_url)) {
    out.snapshot_url = raw.snapshot_url.trim();
  }
  if (raw.snapshot !== undefined && isRecord(raw.snapshot)) {
    out.snapshot = raw.snapshot as unknown as EeveeHaSnapshot;
  }
  if (typeof raw.demandRender === 'boolean') out.demandRender = raw.demandRender;
  if (typeof raw.theme === 'string' && VALID_THEMES.has(raw.theme as StudioTheme)) {
    out.theme = raw.theme as StudioTheme;
  }
  if (typeof raw.wallMode === 'string' && VALID_WALL_MODES.has(raw.wallMode as WallDisplayMode)) {
    out.wallMode = raw.wallMode as WallDisplayMode;
  }
  if (typeof raw.show_header === 'boolean') out.show_header = raw.show_header;
  if (typeof raw.show_device_bar === 'boolean') out.show_device_bar = raw.show_device_bar;
  if (typeof raw.disable_remote_glbs === 'boolean') out.disable_remote_glbs = raw.disable_remote_glbs;
  if (typeof raw.height === 'number' && Number.isFinite(raw.height) && raw.height >= 240 && raw.height <= 2400) {
    out.height = Math.round(raw.height);
  } else if (typeof raw.height === 'string' && /^\d+(?:px|vh|svh|%)$/.test(raw.height.trim())) {
    out.height = raw.height.trim();
  }
  if (isRecord(raw.entities)) {
    const entities: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.entities)) {
      if (typeof v === 'string' && ENTITY_ID_RE.test(v.trim())) {
        entities[k] = v.trim();
      }
    }
    if (Object.keys(entities).length > 0) out.entities = entities;
  }
  return out;
}

/**
 * 解析卡片实际应拉取的快照 URL：
 * - 若显式提供 `snapshot_url`（且安全），直接使用；
 * - 否则若提供 `project_id`，自动拼接 `/api/eevee_3d/snapshot?project_id=...`；
 * - 否则回落至 `/api/eevee_3d/snapshot`。
 */
export function resolveCardSnapshotUrl(config: EeveeHaCardConfig): string {
  if (config.snapshot_url && isSafeSnapshotUrl(config.snapshot_url)) {
    return config.snapshot_url.trim();
  }
  if (config.project_id && isSafeProjectId(config.project_id)) {
    return `${DEFAULT_AUTHENTICATED_SNAPSHOT_URL}?project_id=${encodeURIComponent(config.project_id.trim())}`;
  }
  return DEFAULT_AUTHENTICATED_SNAPSHOT_URL;
}

export type SnapshotFetchResult =
  | { kind: 'ok'; snapshot: EeveeHaSnapshot }
  | { kind: 'needs_auth_retry' };

/**
 * 带单次鉴权重试的快照拉取器：
 * - 发起前记录 `usedAuth`，避免「先发起无鉴权 fetch → 同步收到 `card.hass` → 401 返回时误判已有鉴权而直接抛错」竞态；
 * - 若无鉴权请求返回 401 且此刻 `getFetchWithAuth()` 已就绪，立即带鉴权重试一次（仅一次，绝不死循环）；
 * - 若此时仍未收到 `hass.fetchWithAuth`，返回 `needs_auth_retry` 待 `set hass` 到位后补拉。
 */
export async function fetchSnapshotPayloadWithAuthRetry(params: {
  url: string;
  forceBust?: boolean;
  signal?: AbortSignal;
  getFetchWithAuth: () => ((path: string, init?: RequestInit) => Promise<Response>) | undefined;
  baseFetch?: typeof fetch;
}): Promise<SnapshotFetchResult> {
  const { url, forceBust = false, signal, getFetchWithAuth, baseFetch = fetch } = params;
  const fetchUrl = forceBust ? `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}` : url;
  const isRelativePath = fetchUrl.startsWith('/') && !fetchUrl.startsWith('//');
  const initialAuthFetch = isRelativePath ? getFetchWithAuth() : undefined;
  const usedAuth = Boolean(initialAuthFetch);

  let resp = usedAuth
    ? await initialAuthFetch!(fetchUrl, { signal, cache: 'no-store' })
    : await baseFetch(fetchUrl, { signal, cache: 'no-store' });

  if (resp.status === 401 && isRelativePath && !usedAuth) {
    const lateAuthFetch = getFetchWithAuth();
    if (!lateAuthFetch) {
      return { kind: 'needs_auth_retry' };
    }
    resp = await lateAuthFetch(fetchUrl, { signal, cache: 'no-store' });
  }

  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const json: unknown = await resp.json();
  const parsed = parseEeveeHaSnapshot(json);
  if (!parsed.ok) throw new Error(parsed.error);
  return { kind: 'ok', snapshot: parsed.snapshot };
}

/** 轻量纯 TS 解析并校验与 Lane 1 (#902 / #905) 对齐的同步快照 JSON（不引入 zod；按 pointId 去重）。 */
export function parseEeveeHaSnapshot(raw: unknown): { ok: true; snapshot: EeveeHaSnapshot } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: '快照格式无效：根对象必须为 JSON Object' };
  const version = raw.version ?? 1;
  if (version !== 1) return { ok: false, error: `不支持的快照版本：${String(version)}` };

  const projectId = typeof raw.projectId === 'string' && raw.projectId.trim() ? raw.projectId.trim() : '';
  const projectName = typeof raw.projectName === 'string' && raw.projectName.trim() ? raw.projectName.trim() : 'Eevee 3D 全屋';
  if (!projectId) return { ok: false, error: '快照缺少 projectId' };

  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : new Date().toISOString();

  let floorplan: EeveeProjectTwinPayload | FloorPlanSpec | null = null;
  if (raw.floorplan !== undefined && raw.floorplan !== null) {
    if (isProjectTwinPayload(raw.floorplan) || isFloorPlanSpec(raw.floorplan)) {
      floorplan = raw.floorplan;
    } else {
      return { ok: false, error: '快照 floorplan 字段无效（需为 twin3d 项目载荷或 FloorPlanSpec）' };
    }
  }

  // 与 #905 对齐：按 pointId 去重，允许多个 3D 灯点/回路绑定到同一 HA 实体（如共享继电器）
  const bindings: EeveeHaBindingItem[] = [];
  if (Array.isArray(raw.bindings)) {
    const seenPoint = new Set<string>();
    for (const item of raw.bindings) {
      if (!isRecord(item)) continue;
      const pointId = typeof item.pointId === 'string' ? item.pointId.trim() : '';
      const entityId = typeof item.entityId === 'string' ? item.entityId.trim() : '';
      if (!pointId || !ENTITY_ID_RE.test(entityId)) continue;
      if (seenPoint.has(pointId)) continue;
      seenPoint.add(pointId);
      const dot = entityId.indexOf('.');
      const domain = (typeof item.domain === 'string' && item.domain.trim() ? item.domain.trim() : entityId.slice(0, dot)).toLowerCase();
      bindings.push({
        pointId,
        entityId,
        domain,
        ...(typeof item.room === 'string' && item.room.trim() ? { room: item.room.trim() } : {}),
        ...(typeof item.label === 'string' && item.label.trim() ? { label: item.label.trim() } : {}),
      });
    }
  }

  return {
    ok: true,
    snapshot: {
      version: 1,
      projectId,
      projectName,
      updatedAt,
      floorplan,
      bindings,
      cardConfig: sanitizeCardConfig(raw.cardConfig),
    },
  };
}

export class HaBindingIndex {
  readonly list: ResolvedHaBinding[];
  /** 单实体可映射到多个 3D 点位（例如多盏射灯共享一个 HA 灯光/继电器实体） */
  readonly byEntityId = new Map<string, ResolvedHaBinding[]>();
  readonly byPointId = new Map<string, ResolvedHaBinding>();
  readonly byTwinEntityId = new Map<string, ResolvedHaBinding>();
  readonly byItemId = new Map<string, ResolvedHaBinding>();

  constructor(resolved: ResolvedHaBinding[]) {
    this.list = resolved;
    for (const item of resolved) {
      const group = this.byEntityId.get(item.entityId);
      if (group) group.push(item);
      else this.byEntityId.set(item.entityId, [item]);

      this.byPointId.set(item.pointId, item);
      if (!this.byTwinEntityId.has(item.twinEntityId)) {
        this.byTwinEntityId.set(item.twinEntityId, item);
      }
      if (item.itemId && !this.byItemId.has(item.itemId)) {
        this.byItemId.set(item.itemId, item);
      }
    }
  }

  getByEntityId(entityId: string): readonly ResolvedHaBinding[] {
    return this.byEntityId.get(entityId) ?? [];
  }

  getPrimaryByEntityId(entityId: string): ResolvedHaBinding | undefined {
    return this.byEntityId.get(entityId)?.[0];
  }

  exportRegistryMap(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const item of this.list) {
      out[item.twinEntityId] = item.entityId;
    }
    return out;
  }
}

function findDirectSmartTarget(
  candidateId: string,
  smartState: SmartHomeState,
): { twinEntityId: string; twinKind: ResolvedTwinTargetKind; roomId?: string; itemId?: string; openingId?: string } | null {
  if (candidateId === 'baseboard_strip') return { twinEntityId: 'baseboard_strip', twinKind: 'baseboard' };
  const light = smartState.lights.find((x) => x.id === candidateId);
  if (light) return { twinEntityId: light.id, twinKind: 'light', roomId: light.roomId };
  const strip = smartState.lightStrips.find((x) => x.id === candidateId || x.itemId === candidateId || x.eeveePointId === candidateId);
  if (strip) return { twinEntityId: strip.id, twinKind: 'light_strip', roomId: strip.roomId, itemId: strip.itemId };
  const curtain = smartState.curtains.find((x) => x.id === candidateId || x.openingId === candidateId);
  if (curtain) return { twinEntityId: curtain.id, twinKind: 'curtain', roomId: curtain.roomId, openingId: curtain.openingId };
  const gd = smartState.garageDoors.find((x) => x.id === candidateId || x.openingId === candidateId);
  if (gd) return { twinEntityId: gd.id, twinKind: 'garage_door', roomId: gd.roomId, openingId: gd.openingId };
  const ac = smartState.acs.find((x) => x.id === candidateId);
  if (ac) return { twinEntityId: ac.id, twinKind: 'ac', roomId: ac.roomId };
  const fh = smartState.floorHeating.find((x) => x.id === candidateId);
  if (fh) return { twinEntityId: fh.id, twinKind: 'floor_heating', roomId: fh.roomId };
  const tv = smartState.tvs.find((x) => x.id === candidateId || x.itemId === candidateId);
  if (tv) return { twinEntityId: tv.id, twinKind: 'tv', roomId: tv.roomId, itemId: tv.itemId };
  const app = smartState.appliances.find((x) => x.id === candidateId || x.itemId === candidateId);
  if (app) return { twinEntityId: app.id, twinKind: 'appliance', roomId: app.roomId, itemId: app.itemId };
  const lock = smartState.security.locks.find((x) => x.id === candidateId || x.openingId === candidateId);
  if (lock) return { twinEntityId: lock.id, twinKind: 'lock', roomId: lock.roomId, openingId: lock.openingId };
  const contact = smartState.security.contacts.find((x) => x.id === candidateId || x.openingId === candidateId);
  if (contact) return { twinEntityId: contact.id, twinKind: 'contact', roomId: contact.roomId, openingId: contact.openingId };
  const cam = smartState.security.cameras.find((x) => x.id === candidateId || x.itemId === candidateId);
  if (cam) return { twinEntityId: cam.id, twinKind: 'camera', roomId: cam.roomId, itemId: cam.itemId };
  const pres = smartState.security.presence.find((x) => x.id === candidateId);
  if (pres) return { twinEntityId: pres.id, twinKind: 'presence', roomId: pres.roomId };
  const haz = smartState.security.hazards.find((x) => x.id === candidateId);
  if (haz) return { twinEntityId: haz.id, twinKind: 'hazard', roomId: haz.roomId };
  const ev = smartState.evChargers.find((x) => x.id === candidateId || x.itemId === candidateId);
  if (ev) return { twinEntityId: ev.id, twinKind: 'ev_charger', roomId: ev.roomId, itemId: ev.itemId };
  return null;
}

function matchByRoomAndDomain(
  roomId: string | undefined,
  domain: string,
  entityId: string,
  smartState: SmartHomeState,
  usedTwinIds: Set<string>,
): { twinEntityId: string; twinKind: ResolvedTwinTargetKind; roomId?: string; itemId?: string; openingId?: string } | null {
  const pickUnused = <T extends { id: string; roomId: string }>(list: readonly T[]) => {
    const scoped = roomId ? list.filter((x) => x.roomId === roomId) : list;
    return scoped.find((x) => !usedTwinIds.has(x.id)) ?? scoped[0];
  };

  if (domain === 'light') {
    if (entityId.includes('strip') || entityId.includes('cove')) {
      const s = pickUnused(smartState.lightStrips);
      if (s) return { twinEntityId: s.id, twinKind: 'light_strip', roomId: s.roomId, itemId: s.itemId };
    }
    const l = pickUnused(smartState.lights);
    if (l) return { twinEntityId: l.id, twinKind: 'light', roomId: l.roomId };
    const s = pickUnused(smartState.lightStrips);
    if (s) return { twinEntityId: s.id, twinKind: 'light_strip', roomId: s.roomId, itemId: s.itemId };
  }
  if (domain === 'switch' || domain === 'fan') {
    if (entityId.includes('ev_charger')) {
      const ev = pickUnused(smartState.evChargers);
      if (ev) return { twinEntityId: ev.id, twinKind: 'ev_charger', roomId: ev.roomId, itemId: ev.itemId };
    }
    const app = pickUnused(smartState.appliances);
    if (domain === 'fan' && app) return { twinEntityId: app.id, twinKind: 'appliance', roomId: app.roomId, itemId: app.itemId };
    const l = pickUnused(smartState.lights);
    if (l) return { twinEntityId: l.id, twinKind: 'light', roomId: l.roomId };
    if (app) return { twinEntityId: app.id, twinKind: 'appliance', roomId: app.roomId, itemId: app.itemId };
    const s = pickUnused(smartState.lightStrips);
    if (s) return { twinEntityId: s.id, twinKind: 'light_strip', roomId: s.roomId, itemId: s.itemId };
  }
  if (domain === 'cover') {
    if (entityId.includes('garage')) {
      const g = pickUnused(smartState.garageDoors);
      if (g) return { twinEntityId: g.id, twinKind: 'garage_door', roomId: g.roomId, openingId: g.openingId };
    }
    const c = pickUnused(smartState.curtains);
    if (c) return { twinEntityId: c.id, twinKind: 'curtain', roomId: c.roomId, openingId: c.openingId };
  }
  if (domain === 'climate') {
    if (entityId.includes('floor') || entityId.includes('heat')) {
      const fh = pickUnused(smartState.floorHeating);
      if (fh) return { twinEntityId: fh.id, twinKind: 'floor_heating', roomId: fh.roomId };
    }
    const ac = pickUnused(smartState.acs);
    if (ac) return { twinEntityId: ac.id, twinKind: 'ac', roomId: ac.roomId };
    const fh = pickUnused(smartState.floorHeating);
    if (fh) return { twinEntityId: fh.id, twinKind: 'floor_heating', roomId: fh.roomId };
  }
  if (domain === 'lock') {
    const lk = pickUnused(smartState.security.locks);
    if (lk) return { twinEntityId: lk.id, twinKind: 'lock', roomId: lk.roomId, openingId: lk.openingId };
  }
  if (domain === 'binary_sensor') {
    const idLower = entityId.toLowerCase();
    if (/smoke|leak|water|gas|flood/.test(idLower)) {
      const h = pickUnused(smartState.security.hazards);
      if (h) return { twinEntityId: h.id, twinKind: 'hazard', roomId: h.roomId };
    }
    if (/door|window|contact/.test(idLower)) {
      const ct = pickUnused(smartState.security.contacts);
      if (ct) return { twinEntityId: ct.id, twinKind: 'contact', roomId: ct.roomId, openingId: ct.openingId };
    }
    const p = pickUnused(smartState.security.presence);
    if (p) return { twinEntityId: p.id, twinKind: 'presence', roomId: p.roomId };
    const ct = pickUnused(smartState.security.contacts);
    if (ct) return { twinEntityId: ct.id, twinKind: 'contact', roomId: ct.roomId, openingId: ct.openingId };
    const h = pickUnused(smartState.security.hazards);
    if (h) return { twinEntityId: h.id, twinKind: 'hazard', roomId: h.roomId };
  }
  if (domain === 'media_player') {
    const tv = pickUnused(smartState.tvs);
    if (tv) return { twinEntityId: tv.id, twinKind: 'tv', roomId: tv.roomId, itemId: tv.itemId };
  }
  if (domain === 'camera') {
    const cam = pickUnused(smartState.security.cameras);
    if (cam) return { twinEntityId: cam.id, twinKind: 'camera', roomId: cam.roomId, itemId: cam.itemId };
  }
  return null;
}

/** 将快照中的 `bindings`（以及可选的卡片 `entities` 覆写）解析并索引到 3D 孪生实体。 */
export function buildHaBindingIndex(params: {
  bindings: readonly EeveeHaBindingItem[];
  entityOverrides?: Record<string, string>;
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  pointMetaByPointId?: Record<string, EeveeCompiledPointMeta>;
}): HaBindingIndex {
  const { bindings, entityOverrides, compiled, smartState, pointMetaByPointId = {} } = params;
  const roomByName = new Map<string, string>();
  const roomNameById = new Map<string, string>();
  for (const r of compiled.spec.rooms) {
    roomByName.set(r.name.trim(), r.id);
    roomByName.set(r.id.trim(), r.id);
    roomNameById.set(r.id, r.name);
  }

  const merged: EeveeHaBindingItem[] = [...bindings];
  if (entityOverrides) {
    const existingPoints = new Set(merged.map((b) => b.pointId));
    for (const [key, entityId] of Object.entries(entityOverrides)) {
      if (!ENTITY_ID_RE.test(entityId)) continue;
      if (existingPoints.has(key)) {
        const idx = merged.findIndex((b) => b.pointId === key);
        if (idx >= 0) {
          merged[idx] = { ...merged[idx], entityId, domain: entityId.slice(0, entityId.indexOf('.')).toLowerCase() };
        }
      } else {
        merged.push({
          pointId: key,
          entityId,
          domain: entityId.slice(0, entityId.indexOf('.')).toLowerCase(),
        });
      }
    }
  }

  const resolved: ResolvedHaBinding[] = [];
  const usedTwinIds = new Set<string>();

  for (const b of merged) {
    const meta = pointMetaByPointId[b.pointId];
    let target = findDirectSmartTarget(b.pointId, smartState);
    if (!target && meta?.boundLockId) target = findDirectSmartTarget(meta.boundLockId, smartState);
    if (!target && meta?.boundOpeningId) target = findDirectSmartTarget(meta.boundOpeningId, smartState);
    if (!target && meta?.itemId) target = findDirectSmartTarget(meta.itemId, smartState);
    const hintedRoomId = meta?.roomId ?? (b.room ? roomByName.get(b.room) : undefined);
    if (!target) {
      target = matchByRoomAndDomain(hintedRoomId, b.domain, b.entityId, smartState, usedTwinIds);
    }

    const twinEntityId = target?.twinEntityId ?? b.pointId;
    usedTwinIds.add(twinEntityId);
    const roomId = target?.roomId ?? hintedRoomId;
    const room = b.room || (roomId ? roomNameById.get(roomId) : undefined) || meta?.roomName || '全屋';
    const label = b.label || meta?.productName || meta?.deviceLabel || b.entityId;

    resolved.push({
      pointId: b.pointId,
      entityId: b.entityId,
      domain: b.domain,
      room,
      label,
      twinEntityId,
      twinKind: target?.twinKind ?? 'generic',
      itemId: target?.itemId ?? meta?.itemId,
      roomId,
      openingId: target?.openingId ?? meta?.boundOpeningId ?? undefined,
    });
  }

  return new HaBindingIndex(resolved);
}

/**
 * 零多余重渲染差量追踪器：
 * Home Assistant 每秒可能多次推送 `hass` 引用（因全屋其它传感器刷新）。
 * - 对无关实体：0 工作、0 RAF 唤醒；
 * - 对先前在线但后续从 `hass.states` 消失的实体：主动发出 `unavailable` 差量，使卡片即时置为离线。
 */
export class HaHassDeltaTracker {
  private lastObjRef = new Map<string, HaEntityState>();
  private lastSig = new Map<string, string>();
  private trackedIds: string[] = [];

  setTrackedEntities(entityIds: Iterable<string>): void {
    const next = [...new Set(entityIds)];
    this.trackedIds = next;
    const keep = new Set(next);
    for (const k of [...this.lastObjRef.keys()]) {
      if (!keep.has(k)) {
        this.lastObjRef.delete(k);
        this.lastSig.delete(k);
      }
    }
    for (const k of [...this.lastSig.keys()]) {
      if (!keep.has(k)) this.lastSig.delete(k);
    }
  }

  reset(): void {
    this.lastObjRef.clear();
    this.lastSig.clear();
  }

  diff(states: Record<string, HaEntityState | undefined> | undefined): HaEntityState[] {
    if (!states || this.trackedIds.length === 0) return [];
    const changed: HaEntityState[] = [];
    for (const id of this.trackedIds) {
      const cur = states[id];
      if (!cur || typeof cur.state !== 'string') {
        // 先前在线实体突然从 hass.states 消失 -> 发出 unavailable 差量让 UI 及时置离线
        if (this.lastSig.has(id) && this.lastSig.get(id) !== '__MISSING__') {
          this.lastObjRef.delete(id);
          this.lastSig.set(id, '__MISSING__');
          changed.push({ entity_id: id, state: 'unavailable', attributes: {} });
        }
        continue;
      }
      if (this.lastObjRef.get(id) === cur) continue;
      const sig = buildEntitySignature(cur);
      this.lastObjRef.set(id, cur);
      if (this.lastSig.get(id) === sig) continue;
      this.lastSig.set(id, sig);
      changed.push(cur);
    }
    return changed;
  }
}

function buildEntitySignature(e: HaEntityState): string {
  const a = e.attributes ?? {};
  return [
    e.state,
    a.brightness ?? '',
    a.color_temp_kelvin ?? '',
    a.color_temp ?? '',
    a.current_position ?? '',
    a.temperature ?? '',
    a.current_temperature ?? '',
    a.current_humidity ?? '',
    a.hvac_action ?? '',
    a.device_class ?? '',
    a.percentage ?? '',
    a.unit_of_measurement ?? '',
  ].join('|');
}

function resolveLightKelvin(attrs: Record<string, unknown>): number | undefined {
  if (isFin(attrs.color_temp_kelvin) && attrs.color_temp_kelvin > 0) {
    return clamp(Math.round(attrs.color_temp_kelvin), 2000, 7000);
  }
  if (isFin(attrs.color_temp) && attrs.color_temp > 0) {
    return clamp(Math.round(1_000_000 / attrs.color_temp), 2000, 7000);
  }
  return undefined;
}

/** 将差量变化的 HA 实体状态翻译为直达 Three.js `FloorPlanStudioEngine` 的设备指令（单实体同步驱动所有绑定点位）。 */
export function haDeltaToDeviceCommands(
  changedStates: readonly HaEntityState[],
  index: HaBindingIndex,
): EeveeDeviceCommand[] {
  const commands: EeveeDeviceCommand[] = [];
  for (const entity of changedStates) {
    const bindings = index.byEntityId.get(entity.entity_id);
    if (!bindings || bindings.length === 0) continue;
    const state = entity.state.trim().toLowerCase();
    const attrs = entity.attributes ?? {};
    const unavailable = state === 'unavailable' || state === 'unknown';
    if (unavailable) continue;

    for (const binding of bindings) {
      const id = binding.twinEntityId;
      switch (binding.domain) {
        case 'light': {
          if (state !== 'on' && state !== 'off') break;
          const on = state === 'on';
          const brightness = isFin(attrs.brightness) ? clamp(Math.round((attrs.brightness / 255) * 100), 0, 100) : undefined;
          const kelvin = resolveLightKelvin(attrs);
          if (binding.twinKind === 'baseboard') {
            commands.push({ type: 'baseboard', on, ...(brightness !== undefined ? { brightness } : {}) });
          } else if (binding.twinKind === 'light_strip') {
            commands.push({ type: 'light_strip', id, on, ...(brightness !== undefined ? { brightness } : {}), ...(kelvin !== undefined ? { kelvin } : {}) });
          } else {
            commands.push({ type: 'light', id, on, ...(brightness !== undefined ? { brightness } : {}), ...(kelvin !== undefined ? { kelvin } : {}) });
          }
          break;
        }
        case 'switch':
        case 'fan': {
          if (state !== 'on' && state !== 'off') break;
          const on = state === 'on';
          if (binding.twinKind === 'ev_charger') {
            commands.push({ type: 'ev_charger', id, charging: on });
          } else if (binding.twinKind === 'appliance') {
            commands.push({ type: 'appliance', id, on });
          } else if (binding.twinKind === 'light_strip') {
            commands.push({ type: 'light_strip', id, on });
          } else if (binding.twinKind === 'light') {
            commands.push({ type: 'light', id, on });
          }
          break;
        }
        case 'cover': {
          const openPercent = isFin(attrs.current_position)
            ? clamp(Math.round(attrs.current_position), 0, 100)
            : state === 'open' || state === 'opening'
              ? 100
              : state === 'closed' || state === 'closing'
                ? 0
                : undefined;
          if (openPercent === undefined) break;
          const isGarage = binding.twinKind === 'garage_door' || lowerStr(attrs.device_class) === 'garage';
          commands.push({ type: isGarage ? 'garage_door' : 'curtain', id, openPercent });
          break;
        }
        case 'climate': {
          const mapped = HA_CLIMATE_MODES[state];
          if (!mapped) break;
          const targetTemp = isFin(attrs.temperature) ? clamp(attrs.temperature, 16, 30) : undefined;
          if (binding.twinKind === 'floor_heating') {
            commands.push({ type: 'floor_heating', id, on: mapped.on, ...(targetTemp !== undefined ? { targetTemp } : {}) });
          } else {
            commands.push({
              type: 'ac',
              id,
              on: mapped.on,
              ...(mapped.mode !== undefined ? { mode: mapped.mode } : {}),
              ...(targetTemp !== undefined ? { targetTemp } : {}),
            });
          }
          break;
        }
        case 'lock': {
          if (!/^(?:un)?lock(?:ed|ing)$/.test(state)) break;
          commands.push({ type: 'security.lock', id, locked: state === 'locked' || state === 'locking' });
          break;
        }
        case 'binary_sensor': {
          if (state !== 'on' && state !== 'off') break;
          const active = state === 'on';
          const cls = lowerStr(attrs.device_class);
          if (binding.twinKind === 'hazard' || HAZARD_CLASSES.has(cls)) {
            commands.push({ type: 'security.hazard', id, triggered: active });
          } else if (binding.twinKind === 'contact' || CONTACT_CLASSES.has(cls)) {
            commands.push({ type: 'security.contact', id, open: active });
          } else if (binding.twinKind === 'presence' || PRESENCE_CLASSES.has(cls)) {
            commands.push({ type: 'security.presence', id, occupied: active });
          }
          break;
        }
        case 'media_player': {
          commands.push({ type: 'tv', id, on: !['off', 'standby'].includes(state) });
          break;
        }
        case 'camera': {
          commands.push({ type: 'security.camera', id, on: state !== 'off' });
          break;
        }
        case 'alarm_control_panel': {
          if (state === 'armed_away') commands.push({ type: 'security.arm', armMode: 'away_armed' });
          else if (state === 'armed_home' || state === 'armed_night') commands.push({ type: 'security.arm', armMode: 'home_armed' });
          else if (state === 'disarmed') commands.push({ type: 'security.arm', armMode: 'disarmed' });
          break;
        }
        default:
          break;
      }
    }
  }
  return commands;
}

export type HaCardControlAction =
  | { type: 'toggle' }
  | { type: 'set_brightness'; brightnessPct: number }
  | { type: 'set_kelvin'; kelvin: number }
  | { type: 'set_position'; positionPct: number }
  | { type: 'set_climate_mode'; hvacMode: 'off' | 'cool' | 'heat' | 'fan_only' }
  | { type: 'set_temperature'; temperature: number }
  | { type: 'set_lock'; locked: boolean };

/** 构造直接调用 `this._hass.callService(domain, service, serviceData)` 的标准服务载荷。 */
export function buildHaServiceCallForBinding(
  binding: ResolvedHaBinding,
  currentEntity: HaEntityState | undefined,
  action: HaCardControlAction = { type: 'toggle' },
): HaCardServiceDispatch | null {
  const state = (currentEntity?.state ?? '').trim().toLowerCase();
  const attrs = currentEntity?.attributes ?? {};
  const entity_id = binding.entityId;

  switch (binding.domain) {
    case 'light': {
      if (action.type === 'set_brightness') {
        const pct = Math.round(clamp(action.brightnessPct, 0, 100));
        if (pct <= 0) return { domain: 'light', service: 'turn_off', serviceData: { entity_id } };
        return { domain: 'light', service: 'turn_on', serviceData: { entity_id, brightness_pct: pct } };
      }
      if (action.type === 'set_kelvin') {
        return {
          domain: 'light',
          service: 'turn_on',
          serviceData: { entity_id, color_temp_kelvin: Math.round(clamp(action.kelvin, 2000, 7000)) },
        };
      }
      return { domain: 'light', service: state === 'on' ? 'turn_off' : 'turn_on', serviceData: { entity_id } };
    }
    case 'switch': {
      return { domain: 'switch', service: state === 'on' ? 'turn_off' : 'turn_on', serviceData: { entity_id } };
    }
    case 'fan': {
      return { domain: 'fan', service: state === 'on' ? 'turn_off' : 'turn_on', serviceData: { entity_id } };
    }
    case 'cover': {
      if (action.type === 'set_position') {
        return {
          domain: 'cover',
          service: 'set_cover_position',
          serviceData: { entity_id, position: Math.round(clamp(action.positionPct, 0, 100)) },
        };
      }
      const pos = isFin(attrs.current_position) ? attrs.current_position : state === 'open' || state === 'opening' ? 100 : 0;
      return { domain: 'cover', service: pos > 50 ? 'close_cover' : 'open_cover', serviceData: { entity_id } };
    }
    case 'climate': {
      if (action.type === 'set_climate_mode') {
        if (action.hvacMode === 'off') return { domain: 'climate', service: 'turn_off', serviceData: { entity_id } };
        return { domain: 'climate', service: 'set_hvac_mode', serviceData: { entity_id, hvac_mode: action.hvacMode } };
      }
      if (action.type === 'set_temperature') {
        return {
          domain: 'climate',
          service: 'set_temperature',
          serviceData: { entity_id, temperature: Math.round(clamp(action.temperature, 16, 30) * 2) / 2 },
        };
      }
      const isOff = !state || state === 'off' || state === 'unavailable' || state === 'unknown';
      return isOff
        ? { domain: 'climate', service: 'set_hvac_mode', serviceData: { entity_id, hvac_mode: 'cool' } }
        : { domain: 'climate', service: 'turn_off', serviceData: { entity_id } };
    }
    case 'lock': {
      if (action.type === 'set_lock') {
        return { domain: 'lock', service: action.locked ? 'lock' : 'unlock', serviceData: { entity_id } };
      }
      return { domain: 'lock', service: state === 'locked' ? 'unlock' : 'lock', serviceData: { entity_id } };
    }
    case 'media_player':
      return {
        domain: 'media_player',
        service: ['off', 'standby', 'unavailable', 'unknown', ''].includes(state) ? 'turn_on' : 'turn_off',
        serviceData: { entity_id },
      };
    case 'camera':
      return {
        domain: 'camera',
        service: state === 'off' ? 'turn_on' : 'turn_off',
        serviceData: { entity_id },
      };
    case 'binary_sensor':
    case 'sensor':
      return null;
    default:
      return null;
  }
}

/** 将 3D 场景中的点击命中目标反向解析为对应的 HA 实体绑定项。 */
export function resolveClicked3dTargetToBinding(params: {
  item: ResolvedItem | null;
  smartDevice: SelectedSmartDevice | null;
  index: HaBindingIndex;
  pointMetaByItemId?: Record<string, EeveeCompiledPointMeta>;
}): ResolvedHaBinding | null {
  const { item, smartDevice, index, pointMetaByItemId = {} } = params;
  if (smartDevice) {
    const direct =
      index.byTwinEntityId.get(smartDevice.entityId) ??
      (smartDevice.itemId ? index.byItemId.get(smartDevice.itemId) : undefined);
    if (direct) return direct;
    const itemMeta = smartDevice.itemId ? pointMetaByItemId[smartDevice.itemId] : undefined;
    if (itemMeta) {
      const byPt = index.byPointId.get(itemMeta.pointId);
      if (byPt) return byPt;
    }
    const stripped = smartDevice.entityId.replace(/^(?:lock|contact|curtain|garage_door)_/, '');
    const byOpening = index.list.find((b) => b.openingId === stripped || b.openingId === smartDevice.entityId);
    if (byOpening) return byOpening;
  }

  if (item) {
    const directItem = index.byItemId.get(item.spec.id) ?? index.byTwinEntityId.get(item.spec.id);
    if (directItem) return directItem;
    const meta = pointMetaByItemId[item.spec.id];
    if (meta) {
      const byPt = index.byPointId.get(meta.pointId);
      if (byPt) return byPt;
    }
    const roomId = item.spec.roomId;
    if (roomId) {
      const aid = item.asset.id;
      const preferredDomain = /light|lamp|downlight|spot|track|chandelier|pendant|strip|switch/.test(aid)
        ? 'light'
        : /curtain|blind/.test(aid)
          ? 'cover'
          : /ac_|thermostat|boiler|heater/.test(aid)
            ? 'climate'
            : /lock/.test(aid)
              ? 'lock'
              : /sensor|smoke|leak/.test(aid)
                ? 'binary_sensor'
                : /tv/.test(aid)
                  ? 'media_player'
                  : /fan|ventilator|purifier/.test(aid)
                    ? 'fan'
                    : null;
      if (preferredDomain) {
        const match = index.list.find(
          (b) => b.roomId === roomId && (b.domain === preferredDomain || (preferredDomain === 'light' && b.domain === 'switch')),
        );
        if (match) return match;
      }
    }
  }
  return null;
}

/** 构造用于 HUD 胶囊与控制浮窗的实时实体视图摘要（按唯一 entityId 去重，避免多点共享实体重复胶囊）。 */
export function buildBoundEntityLiveViews(
  index: HaBindingIndex,
  states: Record<string, HaEntityState | undefined> | undefined,
): BoundEntityLiveView[] {
  const views: BoundEntityLiveView[] = [];
  for (const [entityId, group] of index.byEntityId.entries()) {
    const binding = group[0];
    if (!binding) continue;
    const raw = states?.[entityId];
    const state = (raw?.state ?? 'unknown').trim().toLowerCase();
    const rawDisplayState = (raw?.state ?? '').trim();
    const attrs = raw?.attributes ?? {};
    const available = Boolean(raw) && state !== 'unavailable' && state !== 'unknown';
    const brightnessPct = isFin(attrs.brightness) ? clamp(Math.round((attrs.brightness / 255) * 100), 0, 100) : undefined;
    const kelvin = resolveLightKelvin(attrs);
    const positionPct = isFin(attrs.current_position) ? clamp(Math.round(attrs.current_position), 0, 100) : undefined;
    const targetTempC = isFin(attrs.temperature) ? attrs.temperature : undefined;
    const currentTempC = isFin(attrs.current_temperature) ? attrs.current_temperature : undefined;
    const percentage = isFin(attrs.percentage) ? clamp(Math.round(attrs.percentage), 0, 100) : undefined;
    const unit = typeof attrs.unit_of_measurement === 'string' && attrs.unit_of_measurement.trim()
      ? attrs.unit_of_measurement.trim()
      : undefined;
    const deviceClass = lowerStr(attrs.device_class) || undefined;

    let active = false;
    let alert = false;
    let summaryText = available ? rawDisplayState || state : '离线';

    if (available) {
      if (binding.domain === 'light') {
        active = state === 'on';
        summaryText = active ? (brightnessPct !== undefined ? `开 · ${brightnessPct}%` : '已开启') : '已关闭';
      } else if (binding.domain === 'switch') {
        active = state === 'on';
        summaryText = active ? '已开启' : '已关闭';
      } else if (binding.domain === 'fan') {
        active = state === 'on';
        summaryText = active ? (percentage !== undefined ? `开 · ${percentage}%` : '已开启') : '已关闭';
      } else if (binding.domain === 'sensor') {
        active = true;
        summaryText = unit ? `${rawDisplayState} ${unit}` : rawDisplayState || state;
      } else if (binding.domain === 'cover') {
        const pos = positionPct ?? (state === 'open' ? 100 : 0);
        active = pos > 5;
        summaryText = pos >= 98 ? '全开' : pos <= 2 ? '闭合' : `开度 ${pos}%`;
      } else if (binding.domain === 'climate') {
        active = state !== 'off';
        const modeZh = state === 'cool' ? '制冷' : state === 'heat' ? '制热' : state === 'fan_only' ? '送风' : state === 'off' ? '已关闭' : state;
        summaryText = active && targetTempC !== undefined ? `${modeZh} ${targetTempC}°C` : modeZh;
      } else if (binding.domain === 'lock') {
        active = state === 'locked';
        alert = state === 'unlocked';
        summaryText = state === 'locked' ? '已反锁' : state === 'unlocked' ? '未上锁' : state;
      } else if (binding.domain === 'binary_sensor') {
        active = state === 'on';
        alert = active && (HAZARD_CLASSES.has(deviceClass ?? '') || CONTACT_CLASSES.has(deviceClass ?? ''));
        if (HAZARD_CLASSES.has(deviceClass ?? '')) summaryText = active ? '告警触发' : '正常';
        else if (CONTACT_CLASSES.has(deviceClass ?? '')) summaryText = active ? '已打开' : '已闭合';
        else if (PRESENCE_CLASSES.has(deviceClass ?? '')) summaryText = active ? '有人移动' : '无人';
        else summaryText = active ? '触发' : '正常';
      } else if (binding.domain === 'media_player') {
        active = !['off', 'standby'].includes(state);
        summaryText = active ? '播放中' : '待机';
      } else if (binding.domain === 'camera') {
        active = state !== 'off';
        summaryText = active ? '布防中' : '休眠';
      }
    }

    views.push({
      binding,
      state,
      available,
      active,
      alert,
      summaryText,
      brightnessPct,
      kelvin,
      positionPct,
      targetTempC,
      currentTempC,
      hvacMode: binding.domain === 'climate' ? state : undefined,
      deviceClass,
      percentage,
      unit,
    });
  }
  return views;
}

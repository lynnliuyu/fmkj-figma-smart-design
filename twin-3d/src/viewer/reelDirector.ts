import { clamp, mm } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import type {
  CompiledFloorPlan,
  ResolvedItem,
  RoomType,
  StudioTheme,
  WallDisplayMode,
  WeatherType,
} from '../core/types';
import type { EeveeEmbedMode } from '../eevee/protocol';
import type { VehiclePhysicalDoorwayStatus } from '../core/sceneCompiler';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { SmartHomeState } from '../smart/smartHomeTypes';

export type Vec3Tuple = [number, number, number];

export interface DirectorCameraPoseInput {
  position: Vec3Tuple;
  target: Vec3Tuple;
  fov?: number;
  durationSec?: number;
}

export interface NormalizedDirectorCameraPose {
  position: Vec3Tuple;
  target: Vec3Tuple;
  fov: number | null;
  durationMs: number;
}

export interface WorldBoxMeters {
  min: Vec3Tuple;
  max: Vec3Tuple;
  center: Vec3Tuple;
  size: Vec3Tuple;
}

export interface SceneRoomBoundsMeters extends WorldBoxMeters {
  id: string;
  roomId: string;
  name: string;
  type: RoomType;
  areaSqm: number;
}

export interface SceneFocusItemBoundsMeters {
  id: string;
  assetId: string;
  label: string;
  roomId: string | null;
  kind: 'item' | 'opening';
  center: Vec3Tuple;
  size: Vec3Tuple;
  rotationRad?: number;
}

export interface SceneBoundsSnapshot {
  planId: string;
  planName: string;
  unit: 'm';
  plan: WorldBoxMeters;
  rooms: SceneRoomBoundsMeters[];
  focusItems: SceneFocusItemBoundsMeters[];
  byAssetId: Record<string, SceneFocusItemBoundsMeters[]>;
}

export interface StudioOptionsPatch {
  theme?: StudioTheme;
  translucent?: boolean;
  wallMode?: WallDisplayMode;
  wifi?: boolean;
  underfloorHeating?: boolean;
  weather?: WeatherType;
  solarHour?: number;
  showAnnotations?: boolean;
}
export type NormalizedStudioOptionsPatch = StudioOptionsPatch;

export type CarScriptId = 'arrival' | 'charge' | 'departure' | 'cabin';

export interface CarScriptTriggerResult {
  ok: boolean;
  scriptId: CarScriptId;
  commands: EeveeDeviceCommand[];
  pending?: boolean;
  reason?: string;
}

export interface OrbitControlsLockTarget {
  enabled: boolean;
  enableRotate: boolean;
  enableZoom: boolean;
  enablePan: boolean;
}
export type SavedOrbitControlsInteractionState = OrbitControlsLockTarget;

export interface PendingCabinPrecondition {
  vehicleItemId: string;
  command: Extract<EeveeDeviceCommand, { type: 'vehicle.precondition' }>;
}

export interface SerializedCabinScriptPlan {
  result: CarScriptTriggerResult;
  immediateCommands: EeveeDeviceCommand[];
  deferredPrecondition: PendingCabinPrecondition | null;
}

const VALID_THEMES = new Set<string>(['night', 'mist', 'sunny', 'sunset']);
const VALID_WEATHERS = new Set<string>(['clear', 'cloudy', 'rain', 'snow']);
const VALID_WALL_MODES = new Set<string>(['cutaway', 'full', 'low']);

const FOCUS_ASSET_EXACT_IDS = new Set<string>([
  'car_sedan', 'ev_charger_wallbox', 'tv_console', 'tv_wall', 'fridge_double', 'range_hood',
  'air_purifier', 'washer_dryer', 'bathtub', 'smart_camera', 'smart_doorbell',
  'wifi_ac_router', 'wifi_ceiling_ap', 'ac_wall_indoor', 'dining_table',
  'outdoor_dining_table', 'island_dining_combo',
]);
const FOCUS_ASSET_PREFIXES = ['bed_', 'sofa_', 'coffee_table', 'smart_panel', 'car_', 'ev_charger', 'tv_', 'swimming_pool'] as const;

const round3 = (v: number): number => Number(v.toFixed(3));
const tuple3 = (x: number, y: number, z: number): Vec3Tuple => [round3(x), round3(y), round3(z)];
const isFiniteTuple3 = (v: unknown): v is Vec3Tuple =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

const resolveDoorsForVehicle = (state: SmartHomeState, roomId: string) => {
  const roomDoors = state.garageDoors.filter((gd) => gd.roomId === roomId);
  return roomDoors.length > 0 ? roomDoors : state.garageDoors;
};

/** 解析 URL 布尔开关（支持 1/0/true/false；缺省或非法值返回 undefined） */
export function parseBooleanUrlParam(raw: string | null): boolean | undefined {
  if (raw === null) return undefined;
  const n = raw.trim().toLowerCase();
  return n === '1' || n === 'true' ? true : n === '0' || n === 'false' ? false : undefined;
}

/** 解析初始导演相关 URL 开关（?translucent=1&annotations=0） */
export function resolveInitialUrlDirectorFlags(
  params: URLSearchParams,
  embedMode: EeveeEmbedMode,
): { initialTranslucent: boolean; initialShowAnnotations: boolean } {
  return {
    initialTranslucent: parseBooleanUrlParam(params.get('translucent')) ?? false,
    initialShowAnnotations: parseBooleanUrlParam(params.get('annotations')) ?? embedMode !== 'hero',
  };
}

/** 校验并归一化导演相机位姿；传 null 表示释放导演机位锁定 */
export function normalizeDirectorCameraPose(
  input: DirectorCameraPoseInput | null | undefined,
): NormalizedDirectorCameraPose | null {
  if (!input || !isFiniteTuple3(input.position) || !isFiniteTuple3(input.target)) return null;
  const [px, py, pz] = input.position;
  const [tx, ty, tz] = input.target;
  const distSq = (px - tx) ** 2 + (py - ty) ** 2 + (pz - tz) ** 2;
  const rawDurationSec = typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) ? Math.max(0, input.durationSec) : 0;
  return {
    position: distSq < 1e-6 ? [px, py + 0.05, pz + 0.05] : [px, py, pz],
    target: [tx, ty, tz],
    fov: typeof input.fov === 'number' && Number.isFinite(input.fov) ? clamp(input.fov, 10, 110) : null,
    durationMs: rawDurationSec === 0 ? 0 : Math.round(rawDurationSec * 1000),
  };
}

/** 导演锁镜期禁用 OrbitControls 交互，释放时精确恢复锁前交互状态 */
export function applyOrbitControlsDirectorLock(
  controls: OrbitControlsLockTarget,
  locked: boolean,
  saved: SavedOrbitControlsInteractionState | null,
): SavedOrbitControlsInteractionState | null {
  if (locked) {
    const snapshot = saved ?? {
      enabled: controls.enabled,
      enableRotate: controls.enableRotate,
      enableZoom: controls.enableZoom,
      enablePan: controls.enablePan,
    };
    controls.enabled = controls.enableRotate = controls.enableZoom = controls.enablePan = false;
    return snapshot;
  }
  if (saved) Object.assign(controls, saved);
  else controls.enabled = true;
  return null;
}

/** 校验并过滤 setStudioOptions 入参 */
export function normalizeStudioOptionsPatch(opts: StudioOptionsPatch | null | undefined): NormalizedStudioOptionsPatch {
  if (!opts || typeof opts !== 'object') return {};
  const out: NormalizedStudioOptionsPatch = {};
  if (typeof opts.theme === 'string' && VALID_THEMES.has(opts.theme)) out.theme = opts.theme as StudioTheme;
  if (typeof opts.translucent === 'boolean') out.translucent = opts.translucent;
  if (typeof opts.wallMode === 'string' && VALID_WALL_MODES.has(opts.wallMode)) out.wallMode = opts.wallMode as WallDisplayMode;
  if (typeof opts.wifi === 'boolean') out.wifi = opts.wifi;
  if (typeof opts.underfloorHeating === 'boolean') out.underfloorHeating = opts.underfloorHeating;
  if (typeof opts.weather === 'string' && VALID_WEATHERS.has(opts.weather)) out.weather = opts.weather as WeatherType;
  if (typeof opts.solarHour === 'number' && Number.isFinite(opts.solarHour)) out.solarHour = clamp(opts.solarHour, 0, 24);
  if (typeof opts.showAnnotations === 'boolean') out.showAnnotations = opts.showAnnotations;
  return out;
}

const isKeyFocusAsset = (id: string): boolean =>
  FOCUS_ASSET_EXACT_IDS.has(id) || FOCUS_ASSET_PREFIXES.some((p) => id.startsWith(p));

function isItemVisibleUnderDesignModes(item: ResolvedItem, smartState?: SmartHomeState): boolean {
  if (!smartState) return true;
  if (smartState.lightingDesignMode === 'no_main_light' && (item.asset.id === 'ceiling_light' || item.asset.id === 'pendant_light')) return false;
  return !(smartState.acDesignMode === 'central' && item.asset.id === 'ac_wall_indoor');
}

function computePolygonBoundsM(pts: readonly [number, number][]): { minX: number; maxX: number; minZ: number; maxZ: number } {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    const xm = mm(x), zm = mm(z);
    if (xm < minX) minX = xm;
    if (xm > maxX) maxX = xm;
    if (zm < minZ) minZ = zm;
    if (zm > maxZ) maxZ = zm;
  }
  return { minX, maxX, minZ, maxZ };
}

/** 计算当前已编译户型的世界坐标包围盒（米）、各房间边界与关键焦点设备中心点 */
export function computeSceneBounds(
  compiled: CompiledFloorPlan,
  options?: { smartState?: SmartHomeState; hiddenItemIds?: ReadonlySet<string> },
): SceneBoundsSnapshot {
  const minX = mm(compiled.boundsMm.minX), maxX = mm(compiled.boundsMm.maxX);
  const minZ = mm(compiled.boundsMm.minY), maxZ = mm(compiled.boundsMm.maxY);

  let maxHeightMm = compiled.standards.architecture.ceilingHeight;
  for (const w of compiled.spec.walls) if (typeof w.height === 'number' && w.height > maxHeightMm) maxHeightMm = w.height;
  for (const rm of compiled.roomMetrics) if (rm.ceilingHeightMm > maxHeightMm) maxHeightMm = rm.ceilingHeightMm;
  const maxY = mm(maxHeightMm);

  const plan: WorldBoxMeters = {
    min: tuple3(minX, 0, minZ),
    max: tuple3(maxX, maxY, maxZ),
    center: tuple3((minX + maxX) * 0.5, maxY * 0.5, (minZ + maxZ) * 0.5),
    size: tuple3(maxX - minX, maxY, maxZ - minZ),
  };

  const metricByRoomId = new Map(compiled.roomMetrics.map((m) => [m.id, m]));
  const rooms: SceneRoomBoundsMeters[] = compiled.spec.rooms.map((room) => {
    const b = computePolygonBoundsM(room.polygon);
    const rMinX = Number.isFinite(b.minX) ? b.minX : minX;
    const rMaxX = Number.isFinite(b.maxX) ? b.maxX : maxX;
    const rMinZ = Number.isFinite(b.minZ) ? b.minZ : minZ;
    const rMaxZ = Number.isFinite(b.maxZ) ? b.maxZ : maxZ;
    const metric = metricByRoomId.get(room.id);
    const rMinY = mm(room.floorElevationMm ?? 0);
    const rMaxY = mm(metric?.ceilingHeightMm ?? room.ceilingHeight ?? compiled.standards.architecture.ceilingHeight);
    const cx = metric ? mm(metric.centroidMm[0]) : (rMinX + rMaxX) * 0.5;
    const cz = metric ? mm(metric.centroidMm[1]) : (rMinZ + rMaxZ) * 0.5;
    return {
      id: room.id, roomId: room.id, name: room.name, type: room.type, areaSqm: round3(metric?.areaSqm ?? 0),
      min: tuple3(rMinX, rMinY, rMinZ), max: tuple3(rMaxX, rMaxY, rMaxZ),
      center: tuple3(cx, (rMinY + rMaxY) * 0.5, cz),
      size: tuple3(Math.max(0.05, rMaxX - rMinX), Math.max(0.1, rMaxY - rMinY), Math.max(0.05, rMaxZ - rMinZ)),
    };
  });

  const focusItems: SceneFocusItemBoundsMeters[] = [];
  const byAssetId: Record<string, SceneFocusItemBoundsMeters[]> = {};
  const pushFocus = (entry: SceneFocusItemBoundsMeters) => {
    focusItems.push(entry);
    (byAssetId[entry.assetId] ??= []).push(entry);
  };

  for (const item of compiled.resolvedItems) {
    if (!isKeyFocusAsset(item.asset.id) || options?.hiddenItemIds?.has(item.spec.id) || !isItemVisibleUnderDesignModes(item, options?.smartState)) continue;
    const size = item.footprintCornersMm.length >= 3
      ? (() => {
          const b = computePolygonBoundsM(item.footprintCornersMm);
          return tuple3(Math.max(0.01, b.maxX - b.minX), Math.max(0.01, mm(item.size.height)), Math.max(0.01, b.maxZ - b.minZ));
        })()
      : tuple3(Math.max(0.01, mm(item.size.width)), Math.max(0.01, mm(item.size.height)), Math.max(0.01, mm(item.size.depth)));
    pushFocus({
      id: item.spec.id, assetId: item.asset.id, label: item.spec.label ?? item.asset.nameZh,
      roomId: item.spec.roomId ?? null, kind: 'item',
      center: tuple3(mm(item.worldCenterMm.x), mm(item.worldCenterMm.y), mm(item.worldCenterMm.z)),
      size, rotationRad: round3(item.rotationRad),
    });
  }

  const wallById = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  const garageRoomId = compiled.spec.rooms.find((r) => r.type === 'garage')?.id ?? null;
  const entryRoomId = compiled.spec.rooms.find((r) => r.type === 'entry')?.id ?? null;

  for (const opening of compiled.spec.openings) {
    if (opening.type !== 'garage_door' && opening.type !== 'entry_door') continue;
    const wall = wallById.get(opening.wallId);
    if (!wall) continue;
    const geo = getWallGeometry(wall, compiled.standards);
    const dim = getOpeningDimensions(opening, compiled.standards);
    const sizeXMm = Math.abs(geo.tx) * dim.width + Math.abs(geo.normalRight[0]) * geo.thickness;
    const sizeZMm = Math.abs(geo.ty) * dim.width + Math.abs(geo.normalRight[1]) * geo.thickness;
    pushFocus({
      id: opening.id, assetId: opening.type,
      label: opening.type === 'garage_door' ? '电动卷帘车库门' : '入户装甲智能门',
      roomId: opening.type === 'garage_door' ? garageRoomId : entryRoomId,
      kind: 'opening',
      center: tuple3(mm(wall.start[0] + geo.tx * opening.offsetAlongWall), mm(dim.sillHeight + dim.height * 0.5), mm(wall.start[1] + geo.ty * opening.offsetAlongWall)),
      size: tuple3(Math.max(0.05, mm(sizeXMm)), Math.max(0.1, mm(dim.height)), Math.max(0.05, mm(sizeZMm))),
    });
  }

  return { planId: compiled.spec.meta.id, planName: compiled.spec.meta.name, unit: 'm', plan, rooms, focusItems, byAssetId };
}

/** 规划「人·车·家」一键导演脚本命令序列 */
export function buildCarScriptCommands(scriptId: CarScriptId, smartState: SmartHomeState): CarScriptTriggerResult {
  const veh = smartState.vehicles[0];
  const ch = smartState.evChargers[0];
  const door = smartState.garageDoors[0];
  const fail = (reason: string): CarScriptTriggerResult => ({ ok: false, scriptId, commands: [], reason });

  if (scriptId === 'arrival') {
    if (veh) return { ok: true, scriptId, commands: [{ type: 'vehicle.arrive', id: veh.id }] };
    if (door) return { ok: true, scriptId, commands: [{ type: 'garage_door', id: door.id, openPercent: 100 }] };
    return fail('当前户型未配置车库车辆或卷帘车库门');
  }
  if (scriptId === 'charge') {
    return ch ? { ok: true, scriptId, commands: [{ type: 'ev_charger', id: ch.id, charging: true, powerKw: ch.ratedKw || 11 }] } : fail('当前户型未配置壁挂 EV 智能充电桩');
  }
  if (scriptId === 'departure') {
    return veh ? { ok: true, scriptId, commands: [{ type: 'vehicle.depart', id: veh.id }] } : fail('当前户型未配置车库车辆');
  }
  if (scriptId === 'cabin') {
    if (!veh) return fail('当前户型未配置车库车辆');
    const commands: EeveeDeviceCommand[] = [];
    if (door && door.openPercent > 0.05) commands.push({ type: 'garage_door', id: door.id, openPercent: 0 });
    commands.push({ type: 'vehicle.precondition', id: veh.id, mode: 'heating', targetTempC: 24 });
    return { ok: true, scriptId, commands };
  }
  return fail(`不支持的车家脚本标识：${String(scriptId)}`);
}

/** 校验目标车辆所在车库的所有车库门是否逻辑与物理开度均已严格闭合至 <= 0.05% */
export function areGarageDoorsClosedForVehicle(
  state: SmartHomeState,
  vehicleId: string,
  physicalDoorOpenPct: ReadonlyMap<string, number>,
): boolean {
  const veh = state.vehicles.find((v) => v.id === vehicleId || v.itemId === vehicleId);
  if (!veh) return true;
  return resolveDoorsForVehicle(state, veh.roomId).every(
    (gd) => Math.max(clamp(gd.openPercent, 0, 100), clamp(physicalDoorOpenPct.get(gd.openingId) ?? 0, 0, 100)) <= 0.05,
  );
}

/** 序列化编排 `cabin` 座舱预温脚本 */
export function planSerializedCabinScript(
  state: SmartHomeState,
  physicalDoorOpenPct: ReadonlyMap<string, number>,
): SerializedCabinScriptPlan {
  const veh = state.vehicles[0];
  if (!veh) {
    return {
      result: { ok: false, scriptId: 'cabin', commands: [], reason: '当前户型未配置车库车辆' },
      immediateCommands: [],
      deferredPrecondition: null,
    };
  }
  const closeCommands: EeveeDeviceCommand[] = [];
  let hasPhysicalDoorOpen = false;
  for (const gd of resolveDoorsForVehicle(state, veh.roomId)) {
    const physicalPct = clamp(physicalDoorOpenPct.get(gd.openingId) ?? 0, 0, 100);
    if (physicalPct > 0.05) hasPhysicalDoorOpen = true;
    if (gd.openPercent > 0.05 || physicalPct > 0.05) closeCommands.push({ type: 'garage_door', id: gd.id, openPercent: 0 });
  }
  const preconditionCmd: Extract<EeveeDeviceCommand, { type: 'vehicle.precondition' }> = {
    type: 'vehicle.precondition', id: veh.id, mode: 'heating', targetTempC: 24,
  };
  return {
    result: { ok: true, scriptId: 'cabin', commands: [...closeCommands, preconditionCmd], pending: hasPhysicalDoorOpen },
    immediateCommands: closeCommands,
    deferredPrecondition: { vehicleItemId: veh.itemId, command: preconditionCmd },
  };
}

/** 判断后续命令是否与待执行的闭门预温序列冲突 */
export function shouldCancelPendingCabinPrecondition(cmd: EeveeDeviceCommand, pending: PendingCabinPrecondition): boolean {
  if (cmd.type === 'scene' || cmd.type === 'vehicle.arrive' || cmd.type === 'vehicle.depart') return true;
  if (cmd.type === 'garage_door') return cmd.openPercent > 0.05;
  return cmd.type === 'vehicle.precondition' && (cmd.id === pending.command.id || cmd.id === pending.vehicleItemId);
}

/** 过滤车辆在库内停稳触发 arrival 时的跨帧过时状态上报 */
export function filterStaleArrivalDoorwayStatus(
  awaitingArrivalLeaveHome: Set<string>,
  st: VehiclePhysicalDoorwayStatus,
): boolean {
  if (!awaitingArrivalLeaveHome.has(st.itemId)) return true;
  if (!st.settledHome && st.driveProgress >= 0.15) {
    awaitingArrivalLeaveHome.delete(st.itemId);
    return true;
  }
  return false;
}

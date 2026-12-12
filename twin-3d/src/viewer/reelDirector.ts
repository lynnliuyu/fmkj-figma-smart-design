import { mm } from '../core/geometryUtils';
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
  /** null 表示沿用当前相机 FOV */
  fov: number | null;
  /** 0 表示瞬间硬切，>0 表示平滑缓动推轨/横移/拉升毫秒时长 */
  durationMs: number;
}

export interface WorldBoxMeters {
  min: Vec3Tuple;
  max: Vec3Tuple;
  center: Vec3Tuple;
  size: Vec3Tuple;
}

export interface SceneRoomBoundsMeters {
  id: string;
  roomId: string;
  name: string;
  type: RoomType;
  areaSqm: number;
  min: Vec3Tuple;
  max: Vec3Tuple;
  center: Vec3Tuple;
  size: Vec3Tuple;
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

export interface NormalizedStudioOptionsPatch {
  theme?: StudioTheme;
  translucent?: boolean;
  wallMode?: WallDisplayMode;
  wifi?: boolean;
  underfloorHeating?: boolean;
  weather?: WeatherType;
  solarHour?: number;
  showAnnotations?: boolean;
}

export type CarScriptId = 'arrival' | 'charge' | 'departure' | 'cabin';

export interface CarScriptTriggerResult {
  ok: boolean;
  scriptId: CarScriptId;
  commands: EeveeDeviceCommand[];
  /** 当脚本需先等待物理门板完全闭合后再续发指令（如闭门后座舱预温）时为 true */
  pending?: boolean;
  reason?: string;
}

export interface OrbitControlsLockTarget {
  enabled: boolean;
  enableRotate: boolean;
  enableZoom: boolean;
  enablePan: boolean;
}

export interface SavedOrbitControlsInteractionState {
  enabled: boolean;
  enableRotate: boolean;
  enableZoom: boolean;
  enablePan: boolean;
}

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
  'car_sedan',
  'ev_charger_wallbox',
  'tv_console',
  'tv_wall',
  'fridge_double',
  'range_hood',
  'air_purifier',
  'washer_dryer',
  'bathtub',
  'smart_camera',
  'smart_doorbell',
  'wifi_ac_router',
  'wifi_ceiling_ap',
  'ac_wall_indoor',
  'dining_table',
  'outdoor_dining_table',
  'island_dining_combo',
]);

const FOCUS_ASSET_PREFIXES = [
  'bed_',
  'sofa_',
  'coffee_table',
  'smart_panel',
  'car_',
  'ev_charger',
  'tv_',
  'swimming_pool',
] as const;

const round3 = (v: number): number => Number(v.toFixed(3));
const tuple3 = (x: number, y: number, z: number): Vec3Tuple => [round3(x), round3(y), round3(z)];

function isFiniteTuple3(v: unknown): v is Vec3Tuple {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    typeof v[2] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Number.isFinite(v[2])
  );
}

/** 解析 URL 布尔开关（支持 1/0/true/false；缺省或非法值返回 undefined 以 100% 保持原默认值） */
export function parseBooleanUrlParam(raw: string | null): boolean | undefined {
  if (raw === null) return undefined;
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return true;
  if (normalized === '0' || normalized === 'false') return false;
  return undefined;
}

/** 解析初始导演相关 URL 开关（?translucent=1&annotations=0），未传时严格保持既有默认值 */
export function resolveInitialUrlDirectorFlags(
  params: URLSearchParams,
  embedMode: EeveeEmbedMode
): { initialTranslucent: boolean; initialShowAnnotations: boolean } {
  const translucentParam = parseBooleanUrlParam(params.get('translucent'));
  const annotationsParam = parseBooleanUrlParam(params.get('annotations'));
  return {
    initialTranslucent: translucentParam ?? false,
    initialShowAnnotations: annotationsParam ?? embedMode !== 'hero',
  };
}

/** 校验并归一化导演相机位姿；传 null 表示释放导演机位锁定 */
export function normalizeDirectorCameraPose(
  input: DirectorCameraPoseInput | null | undefined
): NormalizedDirectorCameraPose | null {
  if (!input) return null;
  if (!isFiniteTuple3(input.position) || !isFiniteTuple3(input.target)) return null;

  const dx = input.position[0] - input.target[0];
  const dy = input.position[1] - input.target[1];
  const dz = input.position[2] - input.target[2];
  const distSq = dx * dx + dy * dy + dz * dz;
  // 防止 position 与 target 重合导致 lookAt / Spherical 退化
  const safePosition: Vec3Tuple =
    distSq < 1e-6
      ? [input.position[0], input.position[1] + 0.05, input.position[2] + 0.05]
      : [input.position[0], input.position[1], input.position[2]];

  const fov =
    typeof input.fov === 'number' && Number.isFinite(input.fov)
      ? Math.max(10, Math.min(110, input.fov))
      : null;

  const rawDurationSec =
    typeof input.durationSec === 'number' && Number.isFinite(input.durationSec)
      ? Math.max(0, input.durationSec)
      : 0;

  return {
    position: safePosition,
    target: [input.target[0], input.target[1], input.target[2]],
    fov,
    durationMs: rawDurationSec === 0 ? 0 : Math.round(rawDurationSec * 1000),
  };
}

/**
 * 导演锁镜期禁用 OrbitControls 交互（enabled + rotate/zoom/pan 全关闭），
 * 防止 Three.js DOM 滚轮/拖拽监听在锁镜期间直接改写相机坐标；
 * 释放锁镜时精确恢复锁前交互状态。
 */
export function applyOrbitControlsDirectorLock(
  controls: OrbitControlsLockTarget,
  locked: boolean,
  saved: SavedOrbitControlsInteractionState | null
): SavedOrbitControlsInteractionState | null {
  if (locked) {
    const snapshot = saved ?? {
      enabled: controls.enabled,
      enableRotate: controls.enableRotate,
      enableZoom: controls.enableZoom,
      enablePan: controls.enablePan,
    };
    controls.enabled = false;
    controls.enableRotate = false;
    controls.enableZoom = false;
    controls.enablePan = false;
    return snapshot;
  }
  if (saved) {
    controls.enabled = saved.enabled;
    controls.enableRotate = saved.enableRotate;
    controls.enableZoom = saved.enableZoom;
    controls.enablePan = saved.enablePan;
  } else {
    controls.enabled = true;
  }
  return null;
}

/** 校验并过滤 setStudioOptions 入参 */
export function normalizeStudioOptionsPatch(
  opts: StudioOptionsPatch | null | undefined
): NormalizedStudioOptionsPatch {
  if (!opts || typeof opts !== 'object') return {};
  const out: NormalizedStudioOptionsPatch = {};
  if (typeof opts.theme === 'string' && VALID_THEMES.has(opts.theme)) {
    out.theme = opts.theme as StudioTheme;
  }
  if (typeof opts.translucent === 'boolean') {
    out.translucent = opts.translucent;
  }
  if (typeof opts.wallMode === 'string' && VALID_WALL_MODES.has(opts.wallMode)) {
    out.wallMode = opts.wallMode as WallDisplayMode;
  }
  if (typeof opts.wifi === 'boolean') {
    out.wifi = opts.wifi;
  }
  if (typeof opts.underfloorHeating === 'boolean') {
    out.underfloorHeating = opts.underfloorHeating;
  }
  if (typeof opts.weather === 'string' && VALID_WEATHERS.has(opts.weather)) {
    out.weather = opts.weather as WeatherType;
  }
  if (typeof opts.solarHour === 'number' && Number.isFinite(opts.solarHour)) {
    out.solarHour = Math.max(0, Math.min(24, opts.solarHour));
  }
  if (typeof opts.showAnnotations === 'boolean') {
    out.showAnnotations = opts.showAnnotations;
  }
  return out;
}

function isKeyFocusAsset(assetId: string): boolean {
  if (FOCUS_ASSET_EXACT_IDS.has(assetId)) return true;
  for (const prefix of FOCUS_ASSET_PREFIXES) {
    if (assetId.startsWith(prefix)) return true;
  }
  return false;
}

function isItemVisibleUnderDesignModes(
  item: ResolvedItem,
  smartState?: SmartHomeState
): boolean {
  if (!smartState) return true;
  if (
    smartState.lightingDesignMode === 'no_main_light' &&
    (item.asset.id === 'ceiling_light' || item.asset.id === 'pendant_light')
  ) {
    return false;
  }
  if (smartState.acDesignMode === 'central' && item.asset.id === 'ac_wall_indoor') {
    return false;
  }
  return true;
}

function computeItemWorldSizeM(item: ResolvedItem): Vec3Tuple {
  if (item.footprintCornersMm.length >= 3) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [cx, cz] of item.footprintCornersMm) {
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cz < minZ) minZ = cz;
      if (cz > maxZ) maxZ = cz;
    }
    return tuple3(
      Math.max(0.01, mm(maxX - minX)),
      Math.max(0.01, mm(item.size.height)),
      Math.max(0.01, mm(maxZ - minZ))
    );
  }
  return tuple3(
    Math.max(0.01, mm(item.size.width)),
    Math.max(0.01, mm(item.size.height)),
    Math.max(0.01, mm(item.size.depth))
  );
}

/** 计算当前已编译户型的世界坐标包围盒（米）、各房间边界与关键焦点设备中心点 */
export function computeSceneBounds(
  compiled: CompiledFloorPlan,
  options?: {
    smartState?: SmartHomeState;
    hiddenItemIds?: ReadonlySet<string>;
  }
): SceneBoundsSnapshot {
  const minX = mm(compiled.boundsMm.minX);
  const maxX = mm(compiled.boundsMm.maxX);
  const minZ = mm(compiled.boundsMm.minY);
  const maxZ = mm(compiled.boundsMm.maxY);

  let maxHeightMm = compiled.standards.architecture.ceilingHeight;
  for (const wall of compiled.spec.walls) {
    if (typeof wall.height === 'number' && wall.height > maxHeightMm) {
      maxHeightMm = wall.height;
    }
  }
  for (const rm of compiled.roomMetrics) {
    if (rm.ceilingHeightMm > maxHeightMm) {
      maxHeightMm = rm.ceilingHeightMm;
    }
  }
  const minY = 0;
  const maxY = mm(maxHeightMm);

  const plan: WorldBoxMeters = {
    min: tuple3(minX, minY, minZ),
    max: tuple3(maxX, maxY, maxZ),
    center: tuple3((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5),
    size: tuple3(maxX - minX, maxY - minY, maxZ - minZ),
  };

  const metricByRoomId = new Map(compiled.roomMetrics.map((m) => [m.id, m]));
  const rooms: SceneRoomBoundsMeters[] = compiled.spec.rooms.map((room) => {
    let rMinX = Infinity;
    let rMaxX = -Infinity;
    let rMinZ = Infinity;
    let rMaxZ = -Infinity;
    for (const [px, py] of room.polygon) {
      const xm = mm(px);
      const zm = mm(py);
      if (xm < rMinX) rMinX = xm;
      if (xm > rMaxX) rMaxX = xm;
      if (zm < rMinZ) rMinZ = zm;
      if (zm > rMaxZ) rMaxZ = zm;
    }
    if (!Number.isFinite(rMinX)) {
      rMinX = minX;
      rMaxX = maxX;
      rMinZ = minZ;
      rMaxZ = maxZ;
    }
    const metric = metricByRoomId.get(room.id);
    const rMinY = mm(room.floorElevationMm ?? 0);
    const rMaxY = mm(
      metric?.ceilingHeightMm ?? room.ceilingHeight ?? compiled.standards.architecture.ceilingHeight
    );
    const cx = metric ? mm(metric.centroidMm[0]) : (rMinX + rMaxX) * 0.5;
    const cz = metric ? mm(metric.centroidMm[1]) : (rMinZ + rMaxZ) * 0.5;
    return {
      id: room.id,
      roomId: room.id,
      name: room.name,
      type: room.type,
      areaSqm: round3(metric?.areaSqm ?? 0),
      min: tuple3(rMinX, rMinY, rMinZ),
      max: tuple3(rMaxX, rMaxY, rMaxZ),
      center: tuple3(cx, (rMinY + rMaxY) * 0.5, cz),
      size: tuple3(Math.max(0.05, rMaxX - rMinX), Math.max(0.1, rMaxY - rMinY), Math.max(0.05, rMaxZ - rMinZ)),
    };
  });

  const focusItems: SceneFocusItemBoundsMeters[] = [];
  const byAssetId: Record<string, SceneFocusItemBoundsMeters[]> = {};
  const pushFocus = (entry: SceneFocusItemBoundsMeters) => {
    focusItems.push(entry);
    const list = byAssetId[entry.assetId] ?? [];
    list.push(entry);
    byAssetId[entry.assetId] = list;
  };

  for (const item of compiled.resolvedItems) {
    if (!isKeyFocusAsset(item.asset.id)) continue;
    if (options?.hiddenItemIds?.has(item.spec.id)) continue;
    if (!isItemVisibleUnderDesignModes(item, options?.smartState)) continue;
    pushFocus({
      id: item.spec.id,
      assetId: item.asset.id,
      label: item.spec.label ?? item.asset.nameZh,
      roomId: item.spec.roomId ?? null,
      kind: 'item',
      center: tuple3(mm(item.worldCenterMm.x), mm(item.worldCenterMm.y), mm(item.worldCenterMm.z)),
      size: computeItemWorldSizeM(item),
      rotationRad: round3(item.rotationRad),
    });
  }

  // 同步暴露关键建筑洞口（电动卷帘车库门 / 入户智能门）的世界中心与尺寸，便于车家直录直接对齐机位
  const wallById = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  const garageRoomId = compiled.spec.rooms.find((r) => r.type === 'garage')?.id ?? null;
  const entryRoomId = compiled.spec.rooms.find((r) => r.type === 'entry')?.id ?? null;

  for (const opening of compiled.spec.openings) {
    if (opening.type !== 'garage_door' && opening.type !== 'entry_door') continue;
    const wall = wallById.get(opening.wallId);
    if (!wall) continue;
    const geo = getWallGeometry(wall, compiled.standards);
    const dim = getOpeningDimensions(opening, compiled.standards);
    const oxMm = wall.start[0] + geo.tx * opening.offsetAlongWall;
    const ozMm = wall.start[1] + geo.ty * opening.offsetAlongWall;
    const oyMm = dim.sillHeight + dim.height * 0.5;
    const sizeXMm = Math.abs(geo.tx) * dim.width + Math.abs(geo.normalRight[0]) * geo.thickness;
    const sizeZMm = Math.abs(geo.ty) * dim.width + Math.abs(geo.normalRight[1]) * geo.thickness;
    pushFocus({
      id: opening.id,
      assetId: opening.type,
      label: opening.type === 'garage_door' ? '电动卷帘车库门' : '入户装甲智能门',
      roomId: opening.type === 'garage_door' ? garageRoomId : entryRoomId,
      kind: 'opening',
      center: tuple3(mm(oxMm), mm(oyMm), mm(ozMm)),
      size: tuple3(Math.max(0.05, mm(sizeXMm)), Math.max(0.1, mm(dim.height)), Math.max(0.05, mm(sizeZMm))),
    });
  }

  return {
    planId: compiled.spec.meta.id,
    planName: compiled.spec.meta.name,
    unit: 'm',
    plan,
    rooms,
    focusItems,
    byAssetId,
  };
}

/** 规划「人·车·家」一键导演脚本命令序列（严格遵守引擎侧闭门预温安全不变量） */
export function buildCarScriptCommands(
  scriptId: CarScriptId,
  smartState: SmartHomeState
): CarScriptTriggerResult {
  const primaryVehicle = smartState.vehicles[0];
  const primaryCharger = smartState.evChargers[0];
  const primaryDoor = smartState.garageDoors[0];

  if (scriptId === 'arrival') {
    if (primaryVehicle) {
      return {
        ok: true,
        scriptId,
        commands: [{ type: 'vehicle.arrive', id: primaryVehicle.id }],
      };
    }
    if (primaryDoor) {
      return {
        ok: true,
        scriptId,
        commands: [{ type: 'garage_door', id: primaryDoor.id, openPercent: 100 }],
      };
    }
    return {
      ok: false,
      scriptId,
      commands: [],
      reason: '当前户型未配置车库车辆或卷帘车库门',
    };
  }

  if (scriptId === 'charge') {
    if (!primaryCharger) {
      return {
        ok: false,
        scriptId,
        commands: [],
        reason: '当前户型未配置壁挂 EV 智能充电桩',
      };
    }
    return {
      ok: true,
      scriptId,
      commands: [
        {
          type: 'ev_charger',
          id: primaryCharger.id,
          charging: true,
          powerKw: primaryCharger.ratedKw || 11,
        },
      ],
    };
  }

  if (scriptId === 'departure') {
    if (!primaryVehicle) {
      return {
        ok: false,
        scriptId,
        commands: [],
        reason: '当前户型未配置车库车辆',
      };
    }
    return {
      ok: true,
      scriptId,
      commands: [{ type: 'vehicle.depart', id: primaryVehicle.id }],
    };
  }

  if (scriptId === 'cabin') {
    if (!primaryVehicle) {
      return {
        ok: false,
        scriptId,
        commands: [],
        reason: '当前户型未配置车库车辆',
      };
    }
    const commands: EeveeDeviceCommand[] = [];
    // 若车库门当前逻辑开度 > 0%，先下发闭门指令再发起座舱预温（引擎侧物理门禁仍全程兜底）
    if (primaryDoor && primaryDoor.openPercent > 0.05) {
      commands.push({ type: 'garage_door', id: primaryDoor.id, openPercent: 0 });
    }
    commands.push({
      type: 'vehicle.precondition',
      id: primaryVehicle.id,
      mode: 'heating',
      targetTempC: 24,
    });
    return {
      ok: true,
      scriptId,
      commands,
    };
  }

  return {
    ok: false,
    scriptId,
    commands: [],
    reason: `不支持的车家脚本标识：${String(scriptId)}`,
  };
}

/** 校验目标车辆所在车库的所有车库门是否逻辑与物理开度均已严格闭合至 <= 0.05%（与 #430 安全门禁口径一致） */
export function areGarageDoorsClosedForVehicle(
  state: SmartHomeState,
  vehicleId: string,
  physicalDoorOpenPct: ReadonlyMap<string, number>
): boolean {
  const targetVehicle = state.vehicles.find(
    (v) => v.id === vehicleId || v.itemId === vehicleId
  );
  if (!targetVehicle) return true;
  const roomDoors = state.garageDoors.filter((gd) => gd.roomId === targetVehicle.roomId);
  const doorsToCheck = roomDoors.length > 0 ? roomDoors : state.garageDoors;
  for (const gd of doorsToCheck) {
    const logicalPct = Math.max(0, Math.min(100, gd.openPercent));
    const physicalPct = Math.max(0, Math.min(100, physicalDoorOpenPct.get(gd.openingId) ?? 0));
    if (Math.max(logicalPct, physicalPct) > 0.05) {
      return false;
    }
  }
  return true;
}

/**
 * 序列化编排 `cabin` 座舱预温脚本：
 * 若车库门逻辑或 3D 物理开度 > 0.05%，仅先下发关门命令并挂起 `vehicle.precondition`，
 * 等待 3D 物理门板真实闭合到 0% 后再通过引擎侧 #430 安全门禁自动续发预温，严禁并发撞门禁或绕过门禁。
 */
export function planSerializedCabinScript(
  state: SmartHomeState,
  physicalDoorOpenPct: ReadonlyMap<string, number>
): SerializedCabinScriptPlan {
  const primaryVehicle = state.vehicles[0];
  if (!primaryVehicle) {
    return {
      result: {
        ok: false,
        scriptId: 'cabin',
        commands: [],
        reason: '当前户型未配置车库车辆',
      },
      immediateCommands: [],
      deferredPrecondition: null,
    };
  }

  const roomDoors = state.garageDoors.filter((gd) => gd.roomId === primaryVehicle.roomId);
  const doorsToCheck = roomDoors.length > 0 ? roomDoors : state.garageDoors;
  const closeCommands: EeveeDeviceCommand[] = [];
  let hasPhysicalDoorOpen = false;

  for (const gd of doorsToCheck) {
    const physicalPct = Math.max(0, Math.min(100, physicalDoorOpenPct.get(gd.openingId) ?? 0));
    if (physicalPct > 0.05) {
      hasPhysicalDoorOpen = true;
    }
    if (gd.openPercent > 0.05 || physicalPct > 0.05) {
      closeCommands.push({ type: 'garage_door', id: gd.id, openPercent: 0 });
    }
  }

  const preconditionCmd: Extract<EeveeDeviceCommand, { type: 'vehicle.precondition' }> = {
    type: 'vehicle.precondition',
    id: primaryVehicle.id,
    mode: 'heating',
    targetTempC: 24,
  };
  const plannedCommands: EeveeDeviceCommand[] = [...closeCommands, preconditionCmd];

  return {
    result: {
      ok: true,
      scriptId: 'cabin',
      commands: plannedCommands,
      pending: hasPhysicalDoorOpen,
    },
    immediateCommands: closeCommands,
    deferredPrecondition: {
      vehicleItemId: primaryVehicle.itemId,
      command: preconditionCmd,
    },
  };
}

/** 判断后续命令是否与待执行的闭门预温序列冲突，若冲突则取消待续发预温 */
export function shouldCancelPendingCabinPrecondition(
  cmd: EeveeDeviceCommand,
  pending: PendingCabinPrecondition
): boolean {
  if (cmd.type === 'scene') return true;
  if (cmd.type === 'garage_door') return cmd.openPercent > 0.05;
  if (cmd.type === 'vehicle.arrive' || cmd.type === 'vehicle.depart') return true;
  if (cmd.type === 'vehicle.precondition') {
    return cmd.id === pending.command.id || cmd.id === pending.vehicleItemId;
  }
  return false;
}

/**
 * 过滤「车辆已在库内停稳（parked_home）时直接触发 arrival」的跨帧过时状态上报：
 * 在 3D 视口把车辆复位至库外车道（!settledHome && driveProgress >= 0.15）之前，
 * 忽略旧帧继续上报的 settledHome: true，避免将刚下发的 arriving 瞬时覆写回 parked_home 并自动关门。
 */
export function filterStaleArrivalDoorwayStatus(
  awaitingArrivalLeaveHome: Set<string>,
  st: VehiclePhysicalDoorwayStatus
): boolean {
  if (!awaitingArrivalLeaveHome.has(st.itemId)) return true;
  if (!st.settledHome && st.driveProgress >= 0.15) {
    awaitingArrivalLeaveHome.delete(st.itemId);
    return true;
  }
  return false;
}

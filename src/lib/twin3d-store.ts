import type {
  Twin3dMultiFloorStore,
  Twin3dShell,
  Twin3dStoredValue,
  Twin3dVec2Mm,
} from '@/lib/twin3d-types'

const FORBIDDEN_TOP_KEYS = new Set([
  'points',
  'pointMap',
  'quotes',
  'quote',
  'productId',
  'sku',
  'price',
  'unitPrice',
  'cost',
  'costPrice',
  'smartDevices',
  'products',
  'mep',
  'circuit',
])

const FORBIDDEN_FURNITURE_KEYS = new Set([
  'productId',
  'sku',
  'price',
  'unitPrice',
  'cost',
  'costPrice',
  'deviceType',
  'mep',
  'circuit',
])

const WALL_TYPES = new Set(['exterior', 'interior', 'partition', 'half'])
const CUTAWAY_PRIORITIES = new Set(['auto', 'always_cut', 'never_cut'])
const OPENING_TYPES = new Set([
  'entry_door',
  'interior_door',
  'sliding_door',
  'garage_door',
  'archway',
  'standard_window',
  'bay_window',
  'floor_window',
])
const OPENING_TYPE_ALIASES: Record<string, Twin3dShell['openings'][number]['type']> = {
  door: 'interior_door',
  entry: 'entry_door',
  main_door: 'entry_door',
  front_door: 'entry_door',
  balcony_door: 'sliding_door',
  patio_door: 'sliding_door',
  garage_door_double: 'garage_door',
  double_garage_door: 'garage_door',
  window: 'standard_window',
  floor_to_ceiling_window: 'floor_window',
}
const ROOM_TYPES = new Set([
  'living',
  'dining',
  'living_dining',
  'bedroom',
  'master_bedroom',
  'study',
  'kitchen',
  'bathroom',
  'entry',
  'balcony',
  'hallway',
  'garage',
  'terrace',
  'porch',
  'laundry',
  'utility',
  'closet',
  'pool',
])
const ROOM_TYPE_ALIASES: Record<string, NonNullable<Twin3dShell['rooms']>[number]['type']> = {
  living_room: 'living',
  livingroom: 'living',
  master: 'master_bedroom',
  bath: 'bathroom',
  toilet: 'bathroom',
  restroom: 'bathroom',
  foyer: 'entry',
  entrance: 'entry',
  corridor: 'hallway',
  aisle: 'hallway',
  storage: 'closet',
  cloakroom: 'closet',
}

export function isVec2(v: unknown): v is Twin3dVec2Mm {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === 'number' &&
    Number.isFinite(v[0]) &&
    typeof v[1] === 'number' &&
    Number.isFinite(v[1])
  )
}

export function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v))
}

export const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim())
export const isFinNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
export const isPosNum = (v: unknown): v is number => isFinNum(v) && v > 0
export const isNonNegNum = (v: unknown): v is number => isFinNum(v) && v >= 0

function cleanStringRecord(raw: unknown): Record<string, string> | undefined {
  if (!isPlainRecord(raw)) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) out[k] = v.trim()
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function normalizeOpeningType(raw: unknown): Twin3dShell['openings'][number]['type'] {
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase()
    if (OPENING_TYPES.has(key)) return key as Twin3dShell['openings'][number]['type']
    if (key in OPENING_TYPE_ALIASES) return OPENING_TYPE_ALIASES[key]
  }
  return 'interior_door'
}

function normalizeRoomType(raw: unknown): NonNullable<Twin3dShell['rooms']>[number]['type'] {
  if (typeof raw === 'string') {
    const key = raw.trim().toLowerCase()
    if (ROOM_TYPES.has(key)) return key as NonNullable<Twin3dShell['rooms']>[number]['type']
    if (key in ROOM_TYPE_ALIASES) return ROOM_TYPE_ALIASES[key]
  }
  return 'living'
}

function normalizeBackdrop2d(
  raw: unknown,
  fallbackSize?: { width?: number; height?: number },
): Twin3dShell['backdrop2d'] | undefined {
  if (!isPlainRecord(raw) || !isNonEmptyStr(raw.imageUrl)) return undefined
  const imageUrl = raw.imageUrl.trim()
  const sourceWidth = isPosNum(raw.sourceWidth)
    ? raw.sourceWidth
    : isPosNum(raw.widthPx)
      ? raw.widthPx
      : isPosNum(raw.width)
        ? raw.width
        : isPosNum(fallbackSize?.width)
          ? fallbackSize.width
          : 1200
  const sourceHeight = isPosNum(raw.sourceHeight)
    ? raw.sourceHeight
    : isPosNum(raw.heightPx)
      ? raw.heightPx
      : isPosNum(raw.height)
        ? raw.height
        : isPosNum(fallbackSize?.height)
          ? fallbackSize.height
          : 800
  const out: NonNullable<Twin3dShell['backdrop2d']> = { imageUrl, sourceWidth, sourceHeight }
  if (
    isPlainRecord(raw.cropPx) &&
    isNonNegNum(raw.cropPx.left) &&
    isNonNegNum(raw.cropPx.top) &&
    isPosNum(raw.cropPx.right) &&
    isPosNum(raw.cropPx.bottom)
  ) {
    out.cropPx = {
      left: raw.cropPx.left,
      top: raw.cropPx.top,
      right: raw.cropPx.right,
      bottom: raw.cropPx.bottom,
    }
  }
  if (
    isPlainRecord(raw.wallBoundsPx) &&
    isFinNum(raw.wallBoundsPx.west) &&
    isFinNum(raw.wallBoundsPx.east) &&
    isFinNum(raw.wallBoundsPx.north) &&
    isFinNum(raw.wallBoundsPx.south)
  ) {
    out.wallBoundsPx = {
      west: raw.wallBoundsPx.west,
      east: raw.wallBoundsPx.east,
      north: raw.wallBoundsPx.north,
      south: raw.wallBoundsPx.south,
    }
  }
  if (
    isPlainRecord(raw.wallBoundsMm) &&
    isFinNum(raw.wallBoundsMm.minX) &&
    isFinNum(raw.wallBoundsMm.maxX) &&
    isFinNum(raw.wallBoundsMm.minY) &&
    isFinNum(raw.wallBoundsMm.maxY)
  ) {
    out.wallBoundsMm = {
      minX: raw.wallBoundsMm.minX,
      maxX: raw.wallBoundsMm.maxX,
      minY: raw.wallBoundsMm.minY,
      maxY: raw.wallBoundsMm.maxY,
    }
  }
  return out
}

/** 禁止把 SKU、单价、成本或点位集合塞进 Projects.twin3d 纯空间白模壳（兼容 v1 单层与 v2 多楼层） */
export function hasForbiddenShellCommerceData(raw: unknown): boolean {
  if (!isPlainRecord(raw)) return false
  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_TOP_KEYS.has(key)) return true
  }
  if (raw.version === 2 && isPlainRecord(raw.sheets)) {
    for (const sheetShell of Object.values(raw.sheets)) {
      if (hasForbiddenShellCommerceData(sheetShell)) return true
    }
  }
  if (Array.isArray(raw.furniture)) {
    for (const item of raw.furniture) {
      if (!isPlainRecord(item)) return true
      for (const k of Object.keys(item)) {
        if (FORBIDDEN_FURNITURE_KEYS.has(k)) return true
      }
    }
  }
  return false
}

export function isValidTwin3dShell(raw: unknown): raw is Twin3dShell {
  if (
    !isPlainRecord(raw) ||
    hasForbiddenShellCommerceData(raw) ||
    !Array.isArray(raw.walls) ||
    !raw.walls.length ||
    !Array.isArray(raw.openings)
  ) {
    return false
  }
  if (
    !raw.walls.every(
      (w) => isPlainRecord(w) && isNonEmptyStr(w.id) && isVec2(w.start) && isVec2(w.end),
    )
  ) {
    return false
  }
  if (
    !raw.openings.every(
      (o) =>
        isPlainRecord(o) &&
        isNonEmptyStr(o.id) &&
        isNonEmptyStr(o.wallId) &&
        isNonEmptyStr(o.type) &&
        typeof o.offsetAlongWall === 'number' &&
        Number.isFinite(o.offsetAlongWall),
    )
  ) {
    return false
  }
  if (
    raw.rooms !== undefined &&
    (!Array.isArray(raw.rooms) ||
      !raw.rooms.every(
        (r) =>
          isPlainRecord(r) &&
          isNonEmptyStr(r.id) &&
          isNonEmptyStr(r.name) &&
          isNonEmptyStr(r.type) &&
          Array.isArray(r.polygon) &&
          r.polygon.length >= 3 &&
          r.polygon.every(isVec2),
      ))
  ) {
    return false
  }
  if (
    raw.furniture !== undefined &&
    (!Array.isArray(raw.furniture) ||
      !raw.furniture.every(
        (item) =>
          isPlainRecord(item) &&
          isNonEmptyStr(item.id) &&
          isNonEmptyStr(item.assetId) &&
          isPlainRecord(item.placement) &&
          typeof item.placement.mode === 'string',
      ))
  ) {
    return false
  }
  return true
}

/**
 * 清洗并规范化存入 / 读出的纯空间 3D 壳：
 * - 白名单抽取建筑与白模软装字段；
 * - 分享模式下额外剥离 entityBindings（HA 内部实体绑定）。
 */
export function normalizeTwin3dShell(
  raw: unknown,
  opts?: { redactForShare?: boolean; fallbackBackdropSize?: { width?: number; height?: number } },
): Twin3dShell | null {
  if (!isValidTwin3dShell(raw)) return null
  const r = raw as Twin3dShell
  const shell: Twin3dShell = {
    walls: r.walls.map((w) => ({
      id: w.id,
      start: [w.start[0], w.start[1]],
      end: [w.end[0], w.end[1]],
      ...(typeof w.type === 'string' && WALL_TYPES.has(w.type) ? { type: w.type } : {}),
      ...(isPosNum(w.thickness) ? { thickness: w.thickness } : {}),
      ...(isPosNum(w.height) ? { height: w.height } : {}),
      ...(typeof w.cutawayPriority === 'string' && CUTAWAY_PRIORITIES.has(w.cutawayPriority)
        ? { cutawayPriority: w.cutawayPriority }
        : {}),
    })),
    openings: r.openings.map((o) => ({
      id: o.id,
      wallId: o.wallId,
      type: normalizeOpeningType(o.type),
      offsetAlongWall: o.offsetAlongWall,
      ...(isPosNum(o.width) ? { width: o.width } : {}),
      ...(isPosNum(o.height) ? { height: o.height } : {}),
      ...(isNonNegNum(o.sillHeight) ? { sillHeight: o.sillHeight } : {}),
      ...(o.swingSide === 'left' || o.swingSide === 'right' ? { swingSide: o.swingSide } : {}),
      ...(o.hingeAt === 'start' || o.hingeAt === 'end' ? { hingeAt: o.hingeAt } : {}),
      ...(isFinNum(o.openAngleDeg) && o.openAngleDeg >= 0 && o.openAngleDeg <= 160
        ? { openAngleDeg: o.openAngleDeg }
        : {}),
    })),
  }

  const normalizedBackdrop = normalizeBackdrop2d(r.backdrop2d, opts?.fallbackBackdropSize)
  if (normalizedBackdrop) {
    shell.backdrop2d = normalizedBackdrop
  }
  if (Array.isArray(r.rooms) && r.rooms.length > 0) {
    shell.rooms = r.rooms.map((rm) => ({
      id: rm.id,
      name: rm.name.trim() || rm.id,
      type: normalizeRoomType(rm.type),
      polygon: rm.polygon.map(([px, py]) => [px, py]),
      ...(isPosNum(rm.ceilingHeight) ? { ceilingHeight: rm.ceilingHeight } : {}),
      ...(isNonNegNum(rm.floorElevationMm) ? { floorElevationMm: rm.floorElevationMm } : {}),
      ...(typeof rm.isWetArea === 'boolean' ? { isWetArea: rm.isWetArea } : {}),
    }))
  }
  if (Array.isArray(r.furniture) && r.furniture.length > 0) {
    shell.furniture = r.furniture.map((item) => ({
      id: item.id,
      assetId: item.assetId,
      ...(typeof item.label === 'string' && item.label ? { label: item.label } : {}),
      ...(typeof item.roomId === 'string' && item.roomId ? { roomId: item.roomId } : {}),
      placement: { ...item.placement },
      ...(item.size && isPlainRecord(item.size) ? { size: { ...item.size } } : {}),
      ...(item.params && isPlainRecord(item.params) ? { params: { ...item.params } } : {}),
      ...(typeof item.sourceZoneId === 'string' && item.sourceZoneId
        ? { sourceZoneId: item.sourceZoneId }
        : {}),
    }))
  }
  if (Array.isArray(r.zones) && r.zones.length > 0) shell.zones = r.zones.map((z) => ({ ...z }))
  if (r.lightingDesignMode === 'main_light' || r.lightingDesignMode === 'no_main_light') {
    shell.lightingDesignMode = r.lightingDesignMode
  }
  if (r.acDesignMode === 'central' || r.acDesignMode === 'wall_split') {
    shell.acDesignMode = r.acDesignMode
  }
  if (r.standards && isPlainRecord(r.standards)) shell.standards = { ...r.standards }
  const cleanColors = cleanStringRecord(r.itemColorOverrides)
  if (cleanColors) shell.itemColorOverrides = cleanColors
  if (!opts?.redactForShare) {
    const cleanBindings = cleanStringRecord(r.entityBindings)
    if (cleanBindings) shell.entityBindings = cleanBindings
  }
  return shell
}

/** 判定是否为 v2 多楼层 3D 存储结构（至少包含一个有效楼层壳体且无非法商业字段）。 */
export function isTwin3dMultiFloorStore(raw: unknown): raw is Twin3dMultiFloorStore {
  if (!isPlainRecord(raw) || raw.version !== 2 || !isPlainRecord(raw.sheets)) return false
  if (hasForbiddenShellCommerceData(raw)) return false
  const entries = Object.entries(raw.sheets)
  if (entries.length === 0) return false
  return entries.some(([sid, shell]) => sid.trim().length > 0 && isValidTwin3dShell(shell))
}

/** 判断项目 `Projects.twin3d` 是否存在至少一个有效 3D 壳体（同时兼容 v1 历史单层与 v2 多楼层）。 */
export function hasAnyTwin3dShell(raw: unknown): boolean {
  return isValidTwin3dShell(raw) || isTwin3dMultiFloorStore(raw)
}

/** 提取 `Projects.twin3d` 中全部有效楼层壳体列表（供底图代理白名单、分享与巡检共用）。 */
export function listTwin3dShells(
  raw: unknown,
  opts?: { redactForShare?: boolean },
): Array<{ sheetId: string | null; shell: Twin3dShell }> {
  if (isTwin3dMultiFloorStore(raw)) {
    const out: Array<{ sheetId: string | null; shell: Twin3dShell }> = []
    for (const [sid, rawShell] of Object.entries(raw.sheets)) {
      const cleanId = sid.trim()
      if (!cleanId) continue
      const normalized = normalizeTwin3dShell(rawShell, { redactForShare: opts?.redactForShare })
      if (normalized) out.push({ sheetId: cleanId, shell: normalized })
    }
    return out
  }
  const single = normalizeTwin3dShell(raw, { redactForShare: opts?.redactForShare })
  return single ? [{ sheetId: null, shell: single }] : []
}

export type ResolvedTwin3dFloor = {
  version: 1 | 2 | null
  sheetId: string | null
  shell: Twin3dShell | null
  defaultSheetId: string | null
  generatedSheetIds: string[]
}

/**
 * 按 `sheetId` 解析项目对应楼层的 3D 壳体（100% 兼容历史 v1 单层 JSON）：
 * - v2 容器：若显式传 `requestedSheetId`，严格只返回该楼层（不存在则 `shell: null`，绝不串层）；
 *   缺省时优先取 `defaultSheetId`，其次按 `availableSheetIds` 顺序取首张已生成楼层。
 * - v1 老项目：自动挂接到 `primarySheetId`（若存在）；显式请求其它楼层时返回 `shell: null` 以允许独立补生。
 */
export function resolveTwin3dShellForSheet(
  raw: unknown,
  opts?: {
    requestedSheetId?: string | null
    availableSheetIds?: readonly string[]
    primarySheetId?: string | null
    redactForShare?: boolean
    fallbackBackdropSizes?: ReadonlyMap<string, { width?: number; height?: number }>
  },
): ResolvedTwin3dFloor {
  const reqId = typeof opts?.requestedSheetId === 'string' ? opts.requestedSheetId.trim() : ''
  const primaryId = typeof opts?.primarySheetId === 'string' ? opts.primarySheetId.trim() : ''
  const available = opts?.availableSheetIds ?? []

  if (isTwin3dMultiFloorStore(raw)) {
    const validMap = new Map<string, Twin3dShell>()
    for (const [sid, rawShell] of Object.entries(raw.sheets)) {
      const cleanId = sid.trim()
      if (!cleanId) continue
      const normalized = normalizeTwin3dShell(rawShell, {
        redactForShare: opts?.redactForShare,
        fallbackBackdropSize: opts?.fallbackBackdropSizes?.get(cleanId),
      })
      if (normalized) validMap.set(cleanId, normalized)
    }
    const generatedSheetIds = Array.from(validMap.keys())
    const rawDefault = typeof raw.defaultSheetId === 'string' ? raw.defaultSheetId.trim() : ''
    const defaultSheetId =
      (rawDefault && validMap.has(rawDefault) ? rawDefault : null) ??
      available.find((sid) => validMap.has(sid)) ??
      generatedSheetIds[0] ??
      null

    if (reqId) {
      return {
        version: 2,
        sheetId: reqId,
        shell: validMap.get(reqId) ?? null,
        defaultSheetId,
        generatedSheetIds,
      }
    }

    const pickedId = defaultSheetId
    return {
      version: 2,
      sheetId: pickedId,
      shell: pickedId ? (validMap.get(pickedId) ?? null) : null,
      defaultSheetId,
      generatedSheetIds,
    }
  }

  const singleFallbackSize = primaryId ? opts?.fallbackBackdropSizes?.get(primaryId) : undefined
  const legacyShell = normalizeTwin3dShell(raw, {
    redactForShare: opts?.redactForShare,
    fallbackBackdropSize: singleFallbackSize,
  })
  if (!legacyShell) {
    return {
      version: null,
      sheetId: reqId || primaryId || null,
      shell: null,
      defaultSheetId: null,
      generatedSheetIds: [],
    }
  }

  const boundSheetId = primaryId || null
  const generatedSheetIds = boundSheetId ? [boundSheetId] : []
  if (reqId && boundSheetId && reqId !== boundSheetId) {
    // 历史单层项目已有 1F，用户切换到 2F 时绝不把 1F 壳体串层渲染到 2F
    return {
      version: 1,
      sheetId: reqId,
      shell: null,
      defaultSheetId: boundSheetId,
      generatedSheetIds,
    }
  }

  return {
    version: 1,
    sheetId: reqId || boundSheetId,
    shell: legacyShell,
    defaultSheetId: boundSheetId,
    generatedSheetIds,
  }
}

/**
 * 写入或删除指定 `sheetId` 的 3D 壳体（自动保留已有其他楼层及历史 v1 1F 数据，零破坏升级为 v2）。
 */
export function upsertTwin3dFloorShell(
  existingRaw: unknown,
  opts: {
    sheetId?: string | null
    shell: Twin3dShell | null
    legacySheetId?: string | null
    availableSheetIds?: readonly string[]
    setAsDefault?: boolean
  },
): Twin3dStoredValue | null {
  const targetId = typeof opts.sheetId === 'string' ? opts.sheetId.trim() : ''
  const legacyId = typeof opts.legacySheetId === 'string' ? opts.legacySheetId.trim() : ''
  const available = opts.availableSheetIds ?? []

  // 未指定 sheetId 时：v2 多楼层必须先解析默认/首张有效楼层，仅覆盖或清空该楼层（绝不误删整栋其它楼层）
  if (!targetId) {
    if (isTwin3dMultiFloorStore(existingRaw)) {
      const validIds: string[] = []
      for (const [sid, rawShell] of Object.entries(existingRaw.sheets)) {
        const cleanId = sid.trim()
        if (!cleanId) continue
        if (normalizeTwin3dShell(rawShell, { redactForShare: false })) {
          validIds.push(cleanId)
        }
      }
      const validSet = new Set(validIds)
      const rawDefault =
        typeof existingRaw.defaultSheetId === 'string' ? existingRaw.defaultSheetId.trim() : ''
      const effectiveTarget =
        (rawDefault && validSet.has(rawDefault) ? rawDefault : null) ??
        available.find((sid) => validSet.has(sid)) ??
        (legacyId && validSet.has(legacyId) ? legacyId : null) ??
        validIds[0] ??
        (rawDefault || legacyId || '')
      if (effectiveTarget) {
        return upsertTwin3dFloorShell(existingRaw, {
          sheetId: effectiveTarget,
          shell: opts.shell,
          legacySheetId: legacyId,
          availableSheetIds: available,
          setAsDefault: opts.setAsDefault,
        })
      }
    }
    if (opts.shell === null) return null
    return opts.shell
  }

  const nextSheets: Record<string, Twin3dShell> = {}
  let prevDefault: string | null = null

  if (isTwin3dMultiFloorStore(existingRaw)) {
    prevDefault =
      typeof existingRaw.defaultSheetId === 'string' && existingRaw.defaultSheetId.trim()
        ? existingRaw.defaultSheetId.trim()
        : null
    for (const [sid, rawShell] of Object.entries(existingRaw.sheets)) {
      const cleanId = sid.trim()
      if (!cleanId) continue
      const normalized = normalizeTwin3dShell(rawShell, { redactForShare: false })
      if (normalized) nextSheets[cleanId] = normalized
    }
  } else {
    const legacyShell = normalizeTwin3dShell(existingRaw, { redactForShare: false })
    if (legacyShell && legacyId && legacyId !== targetId) {
      nextSheets[legacyId] = legacyShell
      prevDefault = legacyId
    }
  }

  if (opts.shell) {
    nextSheets[targetId] = opts.shell
  } else {
    delete nextSheets[targetId]
  }

  const remainingIds = Object.keys(nextSheets)
  if (remainingIds.length === 0) return null

  const defaultSheetId =
    (opts.setAsDefault && nextSheets[targetId] ? targetId : null) ??
    (prevDefault && nextSheets[prevDefault] ? prevDefault : null) ??
    (legacyId && nextSheets[legacyId] ? legacyId : null) ??
    available.find((sid) => Boolean(nextSheets[sid])) ??
    remainingIds[0]!

  return {
    version: 2,
    defaultSheetId,
    sheets: nextSheets,
  }
}

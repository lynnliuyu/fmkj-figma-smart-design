import type { AreaType } from '@/lib/area-types'
import { LIGHTING_DEVICE_TYPES, type NormPoint } from '@/lib/point-map-smart-vision-prompt'

export type FallbackRoomLike = {
  id: string
  name: string
  areaType: AreaType
  poly: NormPoint[]
  bbox: [number, number, number, number]
}

export type FallbackPlacementLike = {
  roomId: string
  roomName: string
  deviceType: string
  x: number
  y: number
  canvasX: number
  canvasY: number
  origin: 'original_plan' | 'ai_supplement'
  reason?: string
}

const WALL_SWITCH_OR_PANEL_TYPES = new Set<string>([
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'touch-panel',
])
const AUTO_LIGHT_CONTROLLER_TYPES = new Set<string>([
  ...WALL_SWITCH_OR_PANEL_TYPES,
  'motion-sensor',
])
const MAIN_LIGHT_SWITCH_ROOM_TYPES = new Set<AreaType>([
  'living',
  'dining',
  'bedroom',
  'kids',
  'study',
  'kitchen',
  'garage',
  'theater',
  'leisure',
  'porch',
  'terrace',
])
const TERRACE_OR_COURTYARD_NAME_RE = /露台|庭院|泳池|后院|花园|terrace|patio|courtyard|pool/i

function pickFallbackWallSwitchType(
  areaType: AreaType,
  filterDeviceType?: (deviceType: string) => boolean,
): string | null {
  const candidates =
    areaType === 'living'
      ? ['switch-3', 'switch-2', 'switch-1']
      : areaType === 'dining' ||
          areaType === 'bedroom' ||
          areaType === 'kids' ||
          areaType === 'study' ||
          areaType === 'theater' ||
          areaType === 'leisure'
        ? ['switch-2', 'switch-1']
        : ['switch-1', 'switch-2']
  return candidates.find((dt) => !filterDeviceType || filterDeviceType(dt)) ?? null
}

/**
 * 视觉布点服务端兜底补全（仅在 `allowSupplement === true` 时运行，严禁触碰 `preserve_only`）：
 * 1. 户外大露台 / 泳池庭院：开启照明时兜底补全防雨户外壁灯（`wall-light`），并在无户外监控且未达整层上限时补全后院安防监控（`camera`）；
 * 2. 门廊 / 车库 / 含灯具主空间与露台：若漏配墙面智能开关或中控屏，在房内贴墙位置补全 1 枚墙面开关（`switch-1/2/3`）。
 */
export function applySmartPointCoverageFallbacks<
  TRoom extends FallbackRoomLike,
  TPlacement extends FallbackPlacementLike,
>(opts: {
  rooms: readonly TRoom[]
  placements: TPlacement[]
  lockedOriginalPlacements: readonly TPlacement[]
  countByType: Map<string, number>
  maxTotal: number
  cameraCap: number
  includeLighting: boolean
  sheetX: number
  sheetY: number
  sheetW: number
  sheetH: number
  autoMmPerUnit: number | null
  minSuppToOrigPx: number
  filterDeviceType?: (deviceType: string) => boolean
  clampPointIntoRoom: (room: TRoom, rawX: number, rawY: number, deviceType: string) => NormPoint
  deOverlapPointInRoom: (
    room: TRoom,
    desiredX: number,
    desiredY: number,
    deviceType: string,
    placed: ReadonlyArray<{ canvasX: number; canvasY: number; deviceType: string }>,
    sheetX: number,
    sheetY: number,
    sheetW: number,
    sheetH: number,
    mmPerUnit?: number | null,
  ) => NormPoint
}): void {
  const {
    rooms,
    placements,
    lockedOriginalPlacements,
    countByType,
    maxTotal,
    cameraCap,
    includeLighting,
    sheetX,
    sheetY,
    sheetW,
    sheetH,
    autoMmPerUnit,
    minSuppToOrigPx,
    filterDeviceType,
    clampPointIntoRoom,
    deOverlapPointInRoom,
  } = opts

  const hasAnyNonLightingPoint = placements.some((p) => !LIGHTING_DEVICE_TYPES.has(p.deviceType))
  if (
    placements.length === 0 ||
    placements.length >= maxTotal ||
    (!hasAnyNonLightingPoint && rooms.length < 3)
  ) {
    return
  }

  const tryAddPoint = (
    room: TRoom,
    deviceType: string,
    rawX: number,
    rawY: number,
    reason: string,
  ): boolean => {
    if (placements.length >= maxTotal) return false
    if (filterDeviceType && !filterDeviceType(deviceType)) return false
    const [clampedX, clampedY] = clampPointIntoRoom(room, rawX, rawY, deviceType)
    const [finalX, finalY] = deOverlapPointInRoom(
      room,
      clampedX,
      clampedY,
      deviceType,
      placements,
      sheetX,
      sheetY,
      sheetW,
      sheetH,
      autoMmPerUnit,
    )
    const canvasX = Math.round(sheetX + finalX * sheetW)
    const canvasY = Math.round(sheetY + finalY * sheetH)
    if (
      lockedOriginalPlacements.some(
        (orig) => Math.hypot(canvasX - orig.canvasX, canvasY - orig.canvasY) < minSuppToOrigPx,
      )
    ) {
      return false
    }
    placements.push({
      roomId: room.id,
      roomName: room.name,
      deviceType,
      x: Number(finalX.toFixed(4)),
      y: Number(finalY.toFixed(4)),
      canvasX,
      canvasY,
      origin: 'ai_supplement',
      reason,
    } as TPlacement)
    countByType.set(deviceType, (countByType.get(deviceType) ?? 0) + 1)
    return true
  }

  // Pass A：户外大露台 / 泳池周边庭院防雨照明与后院安防监控补强（Issue #591）
  const outdoorRooms = rooms.filter(
    (r) =>
      r.areaType === 'terrace' ||
      (r.areaType !== 'living' &&
        r.areaType !== 'bedroom' &&
        r.areaType !== 'bathroom' &&
        TERRACE_OR_COURTYARD_NAME_RE.test(r.name)),
  )
  if (rooms.length >= 3 && outdoorRooms.length > 0) {
    const hasOutdoorCamera = placements.some(
      (p) => p.deviceType === 'camera' && outdoorRooms.some((r) => r.id === p.roomId),
    )
    let addedOutdoorCamera = hasOutdoorCamera

    for (const room of outdoorRooms) {
      if (placements.length >= maxTotal) break
      const roomPlacements = placements.filter((p) => p.roomId === room.id)
      const [minX, minY, maxX, maxY] = room.bbox
      const hasWallLight = roomPlacements.some((p) => p.deviceType === 'wall-light')
      const hasAnyLight = roomPlacements.some((p) => LIGHTING_DEVICE_TYPES.has(p.deviceType))

      // 1) 开启照明时，户外露台/泳池庭院若无防雨壁灯则补 1 盏防雨壁灯
      if (includeLighting && !hasWallLight && !hasAnyLight) {
        tryAddPoint(
          room,
          'wall-light',
          minX + (maxX - minX) * 0.22,
          minY + (maxY - minY) * 0.2,
          `${room.name}户外防雨壁灯补强`,
        )
      }

      // 2) 多房住宅且开启非照明弱电布点时，露台/后院若无安防监控且未超整层上限则补 1 个后院监控
      if (
        hasAnyNonLightingPoint &&
        !addedOutdoorCamera &&
        (countByType.get('camera') ?? 0) < cameraCap
      ) {
        const added = tryAddPoint(
          room,
          'camera',
          minX + (maxX - minX) * 0.84,
          minY + (maxY - minY) * 0.2,
          `${room.name}后院安防监控补强`,
        )
        if (added) addedOutdoorCamera = true
      }
    }
  }

  // Pass B：主空间、车库、门廊与有灯房间墙面开关覆盖兜底（#584 + #591）
  for (const room of rooms) {
    if (placements.length >= maxTotal) break
    const roomPlacements = placements.filter((p) => p.roomId === room.id)
    const hasLight = roomPlacements.some((p) => LIGHTING_DEVICE_TYPES.has(p.deviceType))
    const hasWallSwitchOrPanel = roomPlacements.some((p) =>
      WALL_SWITCH_OR_PANEL_TYPES.has(p.deviceType),
    )
    const hasAnyController = roomPlacements.some((p) =>
      AUTO_LIGHT_CONTROLLER_TYPES.has(p.deviceType),
    )

    // 门廊即使尚无任何点位，在多房住宅中也兜底补 1 枚墙面开关（防漏配门廊迎宾开关）
    const porchNeedsSwitch =
      room.areaType === 'porch' &&
      !hasWallSwitchOrPanel &&
      (roomPlacements.length > 0 || (rooms.length >= 3 && hasAnyNonLightingPoint))

    if (!porchNeedsSwitch && !roomPlacements.length) continue

    const needsWallSwitch =
      porchNeedsSwitch ||
      (room.areaType === 'garage' && !hasWallSwitchOrPanel) ||
      (MAIN_LIGHT_SWITCH_ROOM_TYPES.has(room.areaType) && hasLight && !hasWallSwitchOrPanel) ||
      (hasLight && !hasAnyController)
    if (!needsWallSwitch) continue

    const switchType = pickFallbackWallSwitchType(room.areaType, filterDeviceType)
    if (!switchType) continue
    const [minX, minY, maxX, maxY] = room.bbox
    tryAddPoint(
      room,
      switchType,
      minX + (maxX - minX) * 0.14,
      (minY + maxY) / 2,
      `${room.name}墙面开关覆盖兜底`,
    )
  }
}

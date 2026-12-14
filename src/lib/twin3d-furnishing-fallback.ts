import type { SupportedTwin3dFurnitureAssetId, Twin3dBedAssetId } from '@/lib/twin3d-assets'
import { getDefaultFurnitureFootprint, scoreWallBackedPose } from '@/lib/twin3d-furniture-fit'
import type {
  Twin3dFurnitureSpec,
  Twin3dRoomSpec,
  Twin3dVec2Mm,
  Twin3dShell,
} from '@/lib/twin3d-payload'

type Furnishing = readonly [assetId: SupportedTwin3dFurnitureAssetId, width: number, depth: number]

const SMALL_BEDROOM_AREA_MM2 = 10_000_000
const NARROW_BEDROOM_SPAN_MM = 2600
const MASTER_KING_MIN_SPAN_MM = 2800
const SMALL_OR_KIDS_ROOM_RE = /(?:儿童|小孩|保姆|单人|kids?|child|single|nursery)/i
const STUDY_WITH_BED_RE = /(?:卧|床|客房|榻榻米|guest|bed|tatami)/i
const ACTIVITY_ROOM_RE =
  /(?:多功能|活动室|家庭室|家庭活动|亲子|手工|画室|桌游|multi[_\s-]*purpose|activity|family[_\s-]*room)/iu
const ISLAND_DINING_ROOM_RE =
  /(?:餐岛|带岛台|岛台餐桌|西厨岛台|island[_\s-]*dining|dining[_\s-]*island)/iu
const PANTRY_UTILITY_RE = /(?:储藏|家政|杂物|pantry|despensa|storage)/i
const BOILER_UTILITY_RE = /(?:锅炉|设备|热泵|boiler|котельн)/i
const WALK_IN_CLOSET_ISLAND_MIN_AREA_MM2 = 9_000_000
const WALK_IN_CLOSET_ISLAND_MIN_SPAN_MM = 2800
const MIRROR_CABINET_ELEVATION_MM = 1320
const MIRROR_CABINET_DEPTH_MM = 160
const MIRROR_CABINET_HEIGHT_MM = 750

const BED_FURNISHINGS: Record<Twin3dBedAssetId, Furnishing> = {
  bed_master_king: ['bed_master_king', 1800, 2100],
  bed_double: ['bed_double', 1650, 2050],
  bed_guest_minimal: ['bed_guest_minimal', 1600, 2050],
  bed_single: ['bed_single', 1000, 2000],
}

const NIGHTSTAND_FURNISHING: Furnishing = ['nightstand', 420, 420]

/**
 * 缺省摆件全量优先选用 52 件收集 GLB 精模；仅随墙拉伸橱柜（kitchen_sink_cabinet / kitchen_base_cabinet）
 * 等无固定模型构件才回退程序化自建。
 */
const FURNISHINGS: Partial<Record<Twin3dRoomSpec['type'], Furnishing[]>> = {
  living: [
    ['sofa_curved', 2100, 900],
    ['coffee_table_round_set', 900, 650],
    ['potted_plant', 420, 420],
  ],
  living_dining: [
    ['sofa_curved', 2100, 900],
    ['coffee_table_round_set', 900, 650],
    ['potted_plant', 420, 420],
  ],
  dining: [
    ['dining_table', 1600, 900],
    ['dining_chair', 480, 500],
  ],
  entry: [
    ['entry_cabinet', 1200, 380],
    ['shoe_bench', 900, 380],
  ],
  study: [
    ['desk_study', 1400, 680],
    ['office_chair', 600, 600],
    ['bookshelf', 900, 350],
  ],
  kitchen: [
    ['kitchen_sink_cabinet', 1000, 600],
    ['kitchen_base_cabinet', 900, 600],
  ],
  bathroom: [
    ['bathroom_vanity', 650, 480],
    ['toilet_standard', 410, 650],
  ],
}

export function pointInTwin3dPolygon(
  x: number,
  y: number,
  polygon: readonly Twin3dVec2Mm[],
): boolean {
  let inside = false
  for (const [index, [ax, ay]] of polygon.entries()) {
    const [bx, by] = polygon[(index + 1) % polygon.length]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
  }
  return inside
}

export function isFurnitureInTwin3dRoom(item: Twin3dFurnitureSpec, room: Twin3dRoomSpec) {
  if (item.roomId) return item.roomId === room.id
  const placement = item.placement
  return placement.mode === 'world'
    ? pointInTwin3dPolygon(...placement.position, room.polygon)
    : 'roomId' in placement && placement.roomId === room.id
}

function occupiedRooms(rooms: Twin3dRoomSpec[], furniture: Twin3dFurnitureSpec[]) {
  const occupied = new Set<string>()
  for (const { roomId, placement } of furniture) {
    if (roomId) occupied.add(roomId)
    if (placement.mode === 'world') {
      const [x, y] = placement.position
      for (const room of rooms) {
        if (pointInTwin3dPolygon(x, y, room.polygon)) occupied.add(room.id)
      }
    } else if ('roomId' in placement && placement.roomId) {
      occupied.add(placement.roomId)
    } else if (!roomId) {
      return new Set(rooms.map(({ id }) => id))
    }
  }
  return occupied
}

const CAR: Furnishing = ['car_sedan', 1850, 4600]
const DOOR_WIDTHS = {
  entry_door: 1000,
  interior_door: 900,
  sliding_door: 1600,
  archway: 1200,
  garage_door: 5400,
}
const SPECIAL_FURNISHINGS: Partial<Record<Twin3dRoomSpec['type'], Furnishing[]>> = {
  bathroom: [['bathtub', 1700, 750]],
  laundry: [['washer_dryer', 650, 700]],
  utility: [['wall_boiler', 500, 350]],
  terrace: [
    ['outdoor_dining_table', 1800, 950],
    ['outdoor_armchair', 850, 850],
  ],
}

type Footprint = {
  center: Twin3dVec2Mm
  rotationDeg: number
  width: number
  depth: number
}

const rectangle = ({ center: [x, y], rotationDeg, width, depth }: Footprint, padding = 0) => {
  const radians = (rotationDeg * Math.PI) / 180
  const u = Math.cos(radians)
  const v = Math.sin(radians)
  const halfWidth = width / 2 + padding
  const halfDepth = depth / 2 + padding
  const corner = (along: number, across: number): Twin3dVec2Mm => [
    x + u * along + v * across,
    y - v * along + u * across,
  ]
  return [
    corner(-halfWidth, -halfDepth),
    corner(halfWidth, -halfDepth),
    corner(halfWidth, halfDepth),
    corner(-halfWidth, halfDepth),
  ]
}

function intersects(first: Twin3dVec2Mm[], second: Twin3dVec2Mm[]) {
  return [first, second].every((polygon) =>
    polygon.every(([x, y], index) => {
      const [nextX, nextY] = polygon[(index + 1) % polygon.length]
      const project = ([px, py]: Twin3dVec2Mm) => px * (nextY - y) - py * (nextX - x)
      const lhs = first.map(project)
      const rhs = second.map(project)
      return Math.max(...lhs) >= Math.min(...rhs) && Math.max(...rhs) >= Math.min(...lhs)
    }),
  )
}

function polygonArea(polygon: readonly Twin3dVec2Mm[]) {
  return (
    Math.abs(
      polygon.reduce((sum, [x, y], index) => {
        const [nextX, nextY] = polygon[(index + 1) % polygon.length]
        return sum + x * nextY - y * nextX
      }, 0),
    ) / 2
  )
}

function polygonMinSpan(polygon: readonly Twin3dVec2Mm[]) {
  if (polygon.length < 3) return 0
  const xs = polygon.map(([x]) => x)
  const ys = polygon.map(([, y]) => y)
  return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
}

function isSmallOrNarrowBedroom(room: Pick<Twin3dRoomSpec, 'name' | 'polygon'>) {
  return (
    polygonArea(room.polygon) < SMALL_BEDROOM_AREA_MM2 ||
    polygonMinSpan(room.polygon) < NARROW_BEDROOM_SPAN_MM ||
    SMALL_OR_KIDS_ROOM_RE.test(room.name)
  )
}

/**
 * 按房型、尺寸与次卧次序差异化匹配 4 款收集床精模：
 * - `master_bedroom`（宽裕主卧）→ `bed_master_king`
 * - 第 1 间常规 `bedroom`（次卧）→ `bed_double`
 * - 第 2 间及后续常规 `bedroom`（次卧 2 / 客房）→ `bed_guest_minimal`
 * - 面积 `< 10㎡` 或偏窄小卧室 / 儿童房 / 书房兼卧 → `bed_single`
 */
export function selectBedroomBedAsset(
  room: Pick<Twin3dRoomSpec, 'type' | 'name' | 'polygon'>,
  regularBedroomIndex = 0,
): Twin3dBedAssetId {
  if (room.type === 'master_bedroom') {
    const area = polygonArea(room.polygon)
    const minSpan = polygonMinSpan(room.polygon)
    if (area >= SMALL_BEDROOM_AREA_MM2 && minSpan >= MASTER_KING_MIN_SPAN_MM) {
      return 'bed_master_king'
    }
    if (area >= SMALL_BEDROOM_AREA_MM2 && minSpan >= NARROW_BEDROOM_SPAN_MM) {
      return 'bed_double'
    }
    return 'bed_single'
  }
  if (room.type === 'study') {
    return 'bed_single'
  }
  if (isSmallOrNarrowBedroom(room)) {
    return 'bed_single'
  }
  return regularBedroomIndex === 0 ? 'bed_double' : 'bed_guest_minimal'
}

function resolveSpecialFurnishingsForRoom(room: Twin3dRoomSpec): Furnishing[] {
  if (
    room.type === 'utility' &&
    PANTRY_UTILITY_RE.test(room.name) &&
    !BOILER_UTILITY_RE.test(room.name)
  ) {
    return [['pantry_shelving', 1100, 420]]
  }
  return SPECIAL_FURNISHINGS[room.type] ?? []
}

function resolveFallbackFurnishingsForRoom(
  room: Twin3dRoomSpec,
  regularBedroomIndex: number,
): Furnishing[] {
  if (room.type === 'master_bedroom' || room.type === 'bedroom') {
    const bedId = selectBedroomBedAsset(room, regularBedroomIndex)
    return [BED_FURNISHINGS[bedId], NIGHTSTAND_FURNISHING]
  }
  if (
    (room.type === 'dining' || room.type === 'living_dining' || room.type === 'kitchen') &&
    ISLAND_DINING_ROOM_RE.test(room.name)
  ) {
    return [
      ['island_dining_combo', 2600, 900],
      ['dining_chair', 480, 500],
    ]
  }
  if (room.type === 'study') {
    if (STUDY_WITH_BED_RE.test(room.name)) {
      return [BED_FURNISHINGS.bed_single, ['desk_study', 1200, 600]]
    }
    if (ACTIVITY_ROOM_RE.test(room.name)) {
      return [
        ['activity_table', 2100, 920],
        ['dining_chair', 480, 500],
      ]
    }
  }
  if (
    room.type === 'closet' &&
    polygonArea(room.polygon) >= WALK_IN_CLOSET_ISLAND_MIN_AREA_MM2 &&
    polygonMinSpan(room.polygon) >= WALK_IN_CLOSET_ISLAND_MIN_SPAN_MM
  ) {
    return [['closet_island', 1500, 760]]
  }
  return FURNISHINGS[room.type] ?? []
}

function buildMirrorCabinetAboveVanity(
  room: Twin3dRoomSpec,
  vanity: Twin3dFurnitureSpec,
  walls: Twin3dShell['walls'],
  usedIds: Set<string>,
): Twin3dFurnitureSpec | null {
  const defaultVanity = getDefaultFurnitureFootprint(vanity.assetId)
  const vanityW = vanity.size?.width ?? defaultVanity.width
  const vanityD = vanity.size?.depth ?? defaultVanity.depth
  const mirrorW = Math.round(Math.max(500, Math.min(1800, vanityW)))
  const baseId = `fallback_${room.id}_mirror_cabinet`
  let id = baseId
  for (let suffix = 2; usedIds.has(id); suffix += 1) id = `${baseId}_${suffix}`

  if (vanity.placement.mode === 'wall_attach') {
    usedIds.add(id)
    return {
      id,
      assetId: 'mirror_cabinet',
      roomId: room.id,
      placement: {
        ...vanity.placement,
        roomId: vanity.placement.roomId ?? room.id,
        elevation: MIRROR_CABINET_ELEVATION_MM,
      },
      size: {
        width: mirrorW,
        depth: MIRROR_CABINET_DEPTH_MM,
        height: MIRROR_CABINET_HEIGHT_MM,
      },
    }
  }

  if (vanity.placement.mode !== 'world') return null

  const rotDeg = vanity.placement.rotationDeg ?? 0
  const rotRad = (rotDeg * Math.PI) / 180
  const fwdX = Math.sin(rotRad)
  const fwdY = Math.cos(rotRad)
  const backX = vanity.placement.position[0] - fwdX * (vanityD * 0.5)
  const backY = vanity.placement.position[1] - fwdY * (vanityD * 0.5)

  // 优先吸附台盆背后的真实浴室墙段（wall_attach 0mm 精准贴墙，避免空中悬浮）
  let bestWall: {
    wallId: string
    side: 'left' | 'right'
    offsetAlongWall: number
    gap: number
  } | null = null
  for (const wall of walls) {
    const dx = wall.end[0] - wall.start[0]
    const dy = wall.end[1] - wall.start[1]
    const len = Math.hypot(dx, dy)
    if (len < 300) continue
    const tx = dx / len
    const ty = dy / len
    // 墙体走向需与台盆背板近似平行（法线与台盆朝向一致）
    if (Math.abs(tx * fwdX + ty * fwdY) > 0.25) continue
    const relX = backX - wall.start[0]
    const relY = backY - wall.start[1]
    const sAlong = relX * tx + relY * ty
    if (sAlong < -120 || sAlong > len + 120) continue
    const signedPerp = relX * -ty + relY * tx
    const side: 'left' | 'right' = signedPerp >= 0 ? 'right' : 'left'
    const nx = side === 'right' ? -ty : ty
    const ny = side === 'right' ? tx : -tx
    // 确认镜柜法线朝向与台盆一致（朝室内正对使用者）
    if (nx * fwdX + ny * fwdY < 0.7) continue
    const halfThick = (wall.thickness ?? 240) * 0.5
    const surfaceGap = Math.abs(Math.abs(signedPerp) - halfThick)
    if (surfaceGap > 320) continue
    const clampedAlong =
      len >= mirrorW ? Math.max(mirrorW * 0.5, Math.min(len - mirrorW * 0.5, sAlong)) : len * 0.5
    if (!bestWall || surfaceGap < bestWall.gap) {
      bestWall = {
        wallId: wall.id,
        side,
        offsetAlongWall: Math.round(clampedAlong),
        gap: surfaceGap,
      }
    }
  }

  usedIds.add(id)
  if (bestWall) {
    return {
      id,
      assetId: 'mirror_cabinet',
      roomId: room.id,
      placement: {
        mode: 'wall_attach',
        wallId: bestWall.wallId,
        side: bestWall.side,
        roomId: room.id,
        anchor: 'start',
        offsetAlongWall: bestWall.offsetAlongWall,
        elevation: MIRROR_CABINET_ELEVATION_MM,
      },
      size: {
        width: mirrorW,
        depth: MIRROR_CABINET_DEPTH_MM,
        height: MIRROR_CABINET_HEIGHT_MM,
      },
    }
  }

  // 退化兜底（无对应墙段记录时）：在台盆背板正上方居中对齐，保证贴齐台盆后背与同朝向
  return {
    id,
    assetId: 'mirror_cabinet',
    roomId: room.id,
    placement: {
      mode: 'world',
      position: [
        Math.round(backX + fwdX * (MIRROR_CABINET_DEPTH_MM * 0.5)),
        Math.round(backY + fwdY * (MIRROR_CABINET_DEPTH_MM * 0.5)),
      ],
      ...(rotDeg ? { rotationDeg: rotDeg } : {}),
      elevation: MIRROR_CABINET_ELEVATION_MM,
    },
    size: {
      width: mirrorW,
      depth: MIRROR_CABINET_DEPTH_MM,
      height: MIRROR_CABINET_HEIGHT_MM,
    },
  }
}

export function furnishEmptyTwin3dRooms(
  rooms: Twin3dRoomSpec[],
  walls: Twin3dShell['walls'],
  openings: Twin3dShell['openings'],
  furniture: Twin3dFurnitureSpec[],
): Twin3dFurnitureSpec[] {
  const occupied = occupiedRooms(rooms, furniture)
  const usedIds = new Set(furniture.map(({ id }) => id))
  const wallsById = new Map(walls.map((wall) => [wall.id, wall]))
  const doors = openings.flatMap((opening) => {
    if (!(opening.type in DOOR_WIDTHS)) return []
    const wall = wallsById.get(opening.wallId)
    if (!wall) return []
    const width = opening.width ?? DOOR_WIDTHS[opening.type as keyof typeof DOOR_WIDTHS]
    const dx = wall.end[0] - wall.start[0]
    const dy = wall.end[1] - wall.start[1]
    const length = Math.hypot(dx, dy)
    if (!length) return []
    const locate = (along: number): Twin3dVec2Mm => [
      wall.start[0] + (dx * along) / length,
      wall.start[1] + (dy * along) / length,
    ]
    return [
      {
        opening,
        wall,
        start: locate(Math.max(0, opening.offsetAlongWall - width / 2)),
        end: locate(Math.min(length, opening.offsetAlongWall + width / 2)),
        clearance:
          opening.type === 'garage_door' || opening.type === 'sliding_door'
            ? 850
            : Math.max(850, width),
      },
    ]
  })
  const result = [...furniture]
  const footprints = furniture.flatMap((item) => {
    const { placement } = item
    if (placement.mode !== 'world') return []
    const known =
      item.assetId === CAR[0]
        ? CAR
        : Object.values(SPECIAL_FURNISHINGS)
            .flat()
            .find(([id]) => id === item.assetId)
    return [
      {
        assetId: item.assetId,
        center: placement.position,
        rotationDeg: placement.rotationDeg ?? 0,
        width: item.size?.width ?? known?.[1] ?? getDefaultFurnitureFootprint(item.assetId).width,
        depth: item.size?.depth ?? known?.[2] ?? getDefaultFurnitureFootprint(item.assetId).depth,
      },
    ]
  })
  const save = (
    room: Twin3dRoomSpec,
    assetId: SupportedTwin3dFurnitureAssetId,
    footprint: Footprint,
    elevation?: number,
  ) => {
    const { center, rotationDeg, width, depth } = footprint
    const baseId = `fallback_${room.id}_${assetId}`
    let id = baseId
    for (let suffix = 2; usedIds.has(id); suffix += 1) id = `${baseId}_${suffix}`
    usedIds.add(id)
    footprints.push({ assetId, ...footprint })
    result.push({
      id,
      assetId,
      roomId: room.id,
      placement: {
        mode: 'world',
        position: center,
        ...(rotationDeg ? { rotationDeg } : {}),
        ...(elevation === undefined ? {} : { elevation }),
      },
      size: { width, depth },
    })
  }
  let regularBedroomIndex = 0
  for (const room of rooms) {
    const isRegularBedroom =
      room.type === 'bedroom' && room.polygon.length >= 3 && !isSmallOrNarrowBedroom(room)
    const bedroomOrdinal = regularBedroomIndex
    if (isRegularBedroom) regularBedroomIndex += 1
    const options = occupied.has(room.id)
      ? []
      : resolveFallbackFurnishingsForRoom(room, bedroomOrdinal)
    const special = resolveSpecialFurnishingsForRoom(room)
    if ((!options.length && !special.length && room.type !== 'garage') || room.polygon.length < 3) {
      continue
    }
    const xs = room.polygon.map(([x]) => x)
    const ys = room.polygon.map(([, y]) => y)
    const minX = Math.min(...xs)
    const minY = Math.min(...ys)
    const spanX = Math.max(...xs) - minX
    const spanY = Math.max(...ys) - minY
    const columns = Math.min(24, Math.max(4, Math.ceil(spanX / 220)))
    const rows = Math.min(24, Math.max(4, Math.ceil(spanY / 220)))
    const candidates = Array.from({ length: columns * rows }, (_, index): Twin3dVec2Mm => [
      Math.round(minX + (spanX * ((index % columns) + 0.5)) / columns),
      Math.round(minY + (spanY * (Math.floor(index / columns) + 0.5)) / rows),
    ]).filter(([x, y]) => pointInTwin3dPolygon(x, y, room.polygon))

    const fits = (footprint: Footprint, assetId: string) => {
      const padded = rectangle(footprint, 50)
      return (
        padded.every(([x, y]) => pointInTwin3dPolygon(x, y, room.polygon)) &&
        room.polygon.every(
          (start, index) =>
            !intersects(padded, [start, room.polygon[(index + 1) % room.polygon.length]]),
        ) &&
        walls.every(
          (wall) =>
            !intersects(rectangle(footprint, (wall.thickness ?? 240) / 2 + 50), [
              wall.start,
              wall.end,
            ]),
        ) &&
        doors.every(
          ({ start, end, clearance }) => !intersects(rectangle(footprint, clearance), [start, end]),
        ) &&
        footprints.every(
          (other) =>
            !intersects(
              rectangle(footprint, assetId === CAR[0] && other.assetId === CAR[0] ? 849 : 180),
              rectangle(other),
            ),
        )
      )
    }

    if (room.type === 'garage') {
      const [assetId, width, depth] = CAR
      const existing = furniture.filter(
        (item) => item.assetId === assetId && isFurnitureInTwin3dRoom(item, room),
      ).length
      for (const door of doors) {
        if (door.opening.type !== 'garage_door') continue
        const dx = door.end[0] - door.start[0]
        const dy = door.end[1] - door.start[1]
        const length = Math.hypot(dx, dy)
        if (length < width + 100) continue
        const tangent: Twin3dVec2Mm = [dx / length, dy / length]
        const origin: Twin3dVec2Mm = [door.start[0] + dx / 2, door.start[1] + dy / 2]
        const probe = (door.wall.thickness ?? 240) / 2 + 300
        const inward = [-1, 1].find((side) =>
          pointInTwin3dPolygon(
            origin[0] - tangent[1] * probe * side,
            origin[1] + tangent[0] * probe * side,
            room.polygon,
          ),
        )
        if (!inward) continue
        const normal: Twin3dVec2Mm = [-tangent[1] * inward, tangent[0] * inward]
        const rotationDeg = (Math.atan2(-normal[0], -normal[1]) * 180) / Math.PI
        const double = length >= width * 2 + 950
        const spacing = (width + 850) / 2
        const offsets = double ? [-spacing, spacing, 0] : [0]
        let count = existing
        for (const side of offsets) {
          if (count >= (double ? 2 : 1) || (double && side === 0 && count > 0)) break
          const candidate = candidates
            .map(([x, y]) => (x - origin[0]) * normal[0] + (y - origin[1]) * normal[1])
            .filter((along) => along > depth / 2 + door.clearance)
            .sort((a, b) => b - a)
            .map((along): Footprint => ({
              center: [
                origin[0] + tangent[0] * side + normal[0] * along,
                origin[1] + tangent[1] * side + normal[1] * along,
              ],
              width,
              depth,
              rotationDeg,
            }))
            .find((footprint) => fits(footprint, assetId))
          if (candidate) {
            save(room, assetId, candidate)
            count++
          }
        }
        if (count > existing) break
      }
    }

    for (const [assetId, width, depth] of special) {
      if (assetId === 'bathtub' && polygonArea(room.polygon) <= 7_000_000) continue
      if (
        furniture.some((item) => item.assetId === assetId && isFurnitureInTwin3dRoom(item, room))
      ) {
        continue
      }
      const rotations = spanY > spanX ? [90, 0] : [0, 90]
      const candidate = rotations
        .flatMap((rotationDeg) =>
          candidates.map((center) => ({ center, rotationDeg, width, depth })),
        )
        .find((footprint) => fits(footprint, assetId))
      if (candidate) save(room, assetId, candidate, assetId === 'wall_boiler' ? 1400 : undefined)
    }

    const openingSpansForRoom = openings.flatMap((op) => {
      const wall = wallsById.get(op.wallId)
      if (!wall) return []
      const dx = wall.end[0] - wall.start[0]
      const dy = wall.end[1] - wall.start[1]
      const len = Math.hypot(dx, dy)
      if (!len) return []
      const opW = op.width ?? (op.type.includes('window') ? 1500 : 900)
      const t0 = Math.max(0, op.offsetAlongWall - opW * 0.5) / len
      const t1 = Math.min(len, op.offsetAlongWall + opW * 0.5) / len
      return [
        {
          type: op.type,
          isDoor: !op.type.includes('window'),
          wallId: op.wallId,
          start: [wall.start[0] + dx * t0, wall.start[1] + dy * t0] as Twin3dVec2Mm,
          end: [wall.start[0] + dx * t1, wall.start[1] + dy * t1] as Twin3dVec2Mm,
        },
      ]
    })

    /**
     * 0°/90°/180°/270° 四向 OBB 靠实墙避门窗摆位求解（替代固定 0° 外接圆），
     * 窄间自动择优旋转朝向并尽量背靠实墙、避开门洞与已有摆件。
     */
    const findObbWallBackedPlacement = (
      assetId: SupportedTwin3dFurnitureAssetId,
      width: number,
      depth: number,
    ): Footprint | null => {
      const spec = getDefaultFurnitureFootprint(assetId)
      const primaryAngles: Array<0 | 90 | 180 | 270> = spanY > spanX + 300 ? [90, 270] : [0, 180]
      const secondaryAngles: Array<0 | 90 | 180 | 270> = spanY > spanX + 300 ? [0, 180] : [90, 270]

      const searchAngles = (
        angles: ReadonlyArray<0 | 90 | 180 | 270>,
        w: number,
        d: number,
      ): Footprint | null => {
        let best: { fp: Footprint; score: number } | null = null
        for (const rotationDeg of angles) {
          for (const center of candidates) {
            const fp: Footprint = { center, rotationDeg, width: w, depth: d }
            if (!fits(fp, assetId)) continue
            const score = scoreWallBackedPose(
              center[0],
              center[1],
              w,
              d,
              rotationDeg,
              room.polygon,
              openingSpansForRoom,
              Boolean(spec.wallBacked),
            )
            if (!best || score > best.score) {
              best = { fp, score }
            }
          }
        }
        return best?.fp ?? null
      }

      const primary = searchAngles(primaryAngles, width, depth)
      if (primary) return primary
      const secondary = searchAngles(secondaryAngles, width, depth)
      if (secondary) return secondary

      // 兜底：若默认尺寸略超小房净空，适度等比收敛 86% 再尝试一次四向 OBB
      const shrinkW = Math.max(spec.minWidth ?? 400, Math.round(width * 0.86))
      const shrinkD = Math.max(spec.minDepth ?? 400, Math.round(depth * 0.86))
      if (shrinkW < width || shrinkD < depth) {
        return (
          searchAngles(primaryAngles, shrinkW, shrinkD) ??
          searchAngles(secondaryAngles, shrinkW, shrinkD)
        )
      }
      return null
    }

    for (const [assetId, width, depth] of options) {
      const placedFp = findObbWallBackedPlacement(assetId, width, depth)
      if (placedFp) {
        save(room, assetId, placedFp)
        continue
      }
      // 宽床受限于异形多边形或门洞净空时，平滑回退单人收集精模床，避免空卧室无床
      if (
        assetId === 'bed_master_king' ||
        assetId === 'bed_double' ||
        assetId === 'bed_guest_minimal'
      ) {
        const [fallbackId, fallbackW, fallbackD] = BED_FURNISHINGS.bed_single
        const fallbackFp = findObbWallBackedPlacement(fallbackId, fallbackW, fallbackD)
        if (fallbackFp) {
          save(room, fallbackId, fallbackFp)
        }
      } else if (assetId === 'island_dining_combo') {
        const fallbackFp = findObbWallBackedPlacement('dining_table', 1600, 900)
        if (fallbackFp) save(room, 'dining_table', fallbackFp)
      } else if (assetId === 'activity_table') {
        const fallbackFp = findObbWallBackedPlacement('desk_study', 1400, 680)
        if (fallbackFp) save(room, 'desk_study', fallbackFp)
      }
    }
  }

  // 卫生间（含紧凑型南次卫/外卫/客卫）已有台盆且缺少镜柜时，自动在其正上方贴墙对齐补配 mirror_cabinet
  for (const room of rooms) {
    if (room.type !== 'bathroom' || room.polygon.length < 3) continue
    const roomItems = result.filter((item) => isFurnitureInTwin3dRoom(item, room))
    if (roomItems.some((item) => item.assetId === 'mirror_cabinet')) continue
    const vanity = roomItems.find(
      (item) => item.assetId === 'bathroom_vanity' || item.assetId === 'double_vanity',
    )
    if (!vanity) continue
    const mirror = buildMirrorCabinetAboveVanity(room, vanity, walls, usedIds)
    if (mirror) result.push(mirror)
  }

  return result
}

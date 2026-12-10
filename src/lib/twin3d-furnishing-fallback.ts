import type { SupportedTwin3dFurnitureAssetId } from '@/lib/twin3d-assets'
import type {
  Twin3dFurnitureSpec,
  Twin3dRoomSpec,
  Twin3dVec2Mm,
  Twin3dShell,
} from '@/lib/twin3d-payload'

type Furnishing = readonly [assetId: SupportedTwin3dFurnitureAssetId, width: number, depth: number]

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
  master_bedroom: [
    ['bed_double', 1650, 2050],
    ['nightstand', 420, 420],
  ],
  bedroom: [
    ['bed_single', 1000, 2000],
    ['nightstand', 420, 420],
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

function distanceToSegment([px, py]: Twin3dVec2Mm, [ax, ay]: Twin3dVec2Mm, [bx, by]: Twin3dVec2Mm) {
  const dx = bx - ax
  const dy = by - ay
  const lengthSquared = dx * dx + dy * dy
  const along = lengthSquared
    ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSquared))
    : 0
  return Math.hypot(px - ax - dx * along, py - ay - dy * along)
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

function polygonArea(polygon: Twin3dVec2Mm[]) {
  return (
    Math.abs(
      polygon.reduce((sum, [x, y], index) => {
        const [nextX, nextY] = polygon[(index + 1) % polygon.length]
        return sum + x * nextY - y * nextX
      }, 0),
    ) / 2
  )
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
        clearance: opening.type === 'garage_door' ? 850 : Math.max(850, width),
      },
    ]
  })
  const placed: Array<{ center: Twin3dVec2Mm; radius: number }> = []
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
        width: item.size?.width ?? known?.[1] ?? 900,
        depth: item.size?.depth ?? known?.[2] ?? 900,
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
    placed.push({ center, radius: Math.hypot(width, depth) / 2 })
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
  for (const room of rooms) {
    const options = occupied.has(room.id) ? [] : (FURNISHINGS[room.type] ?? [])
    const special = SPECIAL_FURNISHINGS[room.type] ?? []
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

    for (const [assetId, width, depth] of options) {
      const radius = Math.hypot(width, depth) / 2
      const center = candidates.find(
        (point) =>
          room.polygon.every(
            (start, index) =>
              distanceToSegment(point, start, room.polygon[(index + 1) % room.polygon.length]) >
              radius + 50,
          ) &&
          walls.every(
            (wall) =>
              distanceToSegment(point, wall.start, wall.end) >
              radius + (wall.thickness ?? 240) / 2 + 50,
          ) &&
          doors.every(
            ({ start, end, clearance }) =>
              distanceToSegment(point, start, end) > radius + clearance,
          ) &&
          placed.every(
            (other) =>
              Math.hypot(point[0] - other.center[0], point[1] - other.center[1]) >
              radius + other.radius + 180,
          ),
      )
      if (!center) continue
      save(room, assetId, { center, rotationDeg: 0, width, depth })
    }
  }
  return result
}

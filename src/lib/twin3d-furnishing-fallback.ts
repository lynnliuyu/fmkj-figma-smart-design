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

const DOOR_WIDTHS = { entry_door: 1000, interior_door: 900, sliding_door: 1600, archway: 1200 }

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
        start: locate(Math.max(0, opening.offsetAlongWall - width / 2)),
        end: locate(Math.min(length, opening.offsetAlongWall + width / 2)),
        clearance: Math.max(850, width),
      },
    ]
  })
  const placed: Array<{ center: Twin3dVec2Mm; radius: number }> = []
  const result = [...furniture]
  for (const room of rooms) {
    const options = FURNISHINGS[room.type]
    if (occupied.has(room.id) || !options) continue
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
      const baseId = `fallback_${room.id}_${assetId}`
      let id = baseId
      for (let suffix = 2; usedIds.has(id); suffix += 1) id = `${baseId}_${suffix}`
      usedIds.add(id)
      placed.push({ center, radius })
      result.push({
        id,
        assetId,
        roomId: room.id,
        placement: { mode: 'world', position: center },
        size: { width, depth },
      })
    }
  }
  return result
}

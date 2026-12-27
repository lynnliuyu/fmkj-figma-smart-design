import type { Twin3dOpeningSpec } from '@/lib/twin3d-payload'

const DEFAULT_OPENING_WIDTH_MM: Readonly<Record<Twin3dOpeningSpec['type'], number>> = {
  entry_door: 980,
  interior_door: 860,
  sliding_door: 1800,
  garage_door: 2800,
  archway: 1000,
  standard_window: 1400,
  bay_window: 1800,
  floor_window: 2200,
}

const VISION_OPENING_PRIORITY: Readonly<Record<Twin3dOpeningSpec['type'], number>> = {
  garage_door: 80,
  entry_door: 70,
  sliding_door: 60,
  interior_door: 50,
  bay_window: 40,
  floor_window: 35,
  standard_window: 30,
  archway: 20,
}

const WALL_CORNER_MARGIN_MM = 20
const PIER_GAP_MM = 12
const MIN_OPENING_WIDTH_MM = 240

/**
 * 将 AI 识别出的单洞口中心偏移安全收敛在墙体有效区间内，避免门框/门洞戳出墙端转角。
 */
export function clampOpeningOffsetToWall(
  rawOffset: number,
  wallLengthMm: number,
  type: Twin3dOpeningSpec['type'],
  explicitWidthMm?: number | null,
): number {
  const wallLen = Math.max(0, Math.round(wallLengthMm))
  const effWidth = Math.min(
    explicitWidthMm && explicitWidthMm > 100 ? explicitWidthMm : DEFAULT_OPENING_WIDTH_MM[type],
    Math.max(MIN_OPENING_WIDTH_MM, wallLen - WALL_CORNER_MARGIN_MM * 2),
  )
  const halfW = effWidth * 0.5
  if (wallLen <= effWidth + WALL_CORNER_MARGIN_MM * 2) {
    return Math.round(wallLen * 0.5)
  }
  const minCenter = Math.ceil(halfW + WALL_CORNER_MARGIN_MM)
  const maxCenter = Math.floor(wallLen - halfW - WALL_CORNER_MARGIN_MM)
  return Math.max(minCenter, Math.min(maxCenter, Math.round(rawOffset)))
}

/**
 * 同墙重复/重叠门窗洞口去重（高优先级门体优先保留），防止视觉模型在同一门位输出双门或门+拱洞叠加。
 */
export function deduplicateWallOpenings(
  openings: ReadonlyArray<Twin3dOpeningSpec>,
  wallLengthById: ReadonlyMap<string, number>,
): Twin3dOpeningSpec[] {
  if (openings.length <= 1) return [...openings]

  const byWall = new Map<string, Twin3dOpeningSpec[]>()
  for (const op of openings) {
    const list = byWall.get(op.wallId)
    if (list) list.push(op)
    else byWall.set(op.wallId, [op])
  }

  const result: Twin3dOpeningSpec[] = []
  for (const [wallId, list] of byWall.entries()) {
    if (list.length === 1) {
      result.push(list[0])
      continue
    }
    const wallLen = wallLengthById.get(wallId) ?? 0
    const ranked = list
      .map((op, idx) => {
        const effW = op.width ?? DEFAULT_OPENING_WIDTH_MM[op.type]
        return {
          op,
          idx,
          effW,
          prio: VISION_OPENING_PRIORITY[op.type] ?? 10,
        }
      })
      .sort((a, b) => {
        if (b.prio !== a.prio) return b.prio - a.prio
        if (b.effW !== a.effW) return b.effW - a.effW
        return a.idx - b.idx
      })

    const kept: Array<{ op: Twin3dOpeningSpec; s0: number; s1: number }> = []
    for (const { op, effW } of ranked) {
      let s0 = op.offsetAlongWall - effW * 0.5
      let s1 = op.offsetAlongWall + effW * 0.5
      let drop = false
      for (const existing of kept) {
        const overlap = Math.min(s1, existing.s1) - Math.max(s0, existing.s0)
        if (overlap <= 0) continue
        const minW = Math.min(s1 - s0, existing.s1 - existing.s0)
        const contained = s0 >= existing.s0 - 10 && s1 <= existing.s1 + 10
        if (contained || overlap > 120 || overlap > minW * 0.3) {
          drop = true
          break
        }
        if (s0 < existing.s0 && s1 <= existing.s1) {
          s1 = existing.s0 - PIER_GAP_MM
        } else if (s0 >= existing.s0 && s1 > existing.s1) {
          s0 = existing.s1 + PIER_GAP_MM
        } else {
          drop = true
          break
        }
      }
      if (drop) continue
      const newW = Math.round(s1 - s0)
      if (newW < MIN_OPENING_WIDTH_MM) continue
      const adjustedCenter = Math.round((s0 + s1) * 0.5)
      const safeOffset =
        wallLen > 0
          ? clampOpeningOffsetToWall(adjustedCenter, wallLen, op.type, newW)
          : adjustedCenter
      const trimmed = newW < effW - 4
      kept.push({
        op: {
          ...op,
          offsetAlongWall: safeOffset,
          ...(trimmed ? { width: newW } : {}),
        },
        s0,
        s1,
      })
    }
    kept.sort((a, b) => a.op.offsetAlongWall - b.op.offsetAlongWall)
    for (const item of kept) result.push(item.op)
  }

  return result
}

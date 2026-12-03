import { normAngle } from '@/board/core/geometry'
import { sheetAt, symbolsOf, updateObject } from '@/board/core/ops'
import type { CoveragePatch, PackCoverage } from '@/board/core/pack'
import type { BoardDoc, SymbolObj } from '@/board/core/types'
import {
  COVERAGE_ANGLE,
  COVERAGE_RADIUS,
  coverageOverrides,
  coverageSpec,
} from '@/lib/device-coverage'
import { SHEET } from '@/lib/sheet-spec'

/** 未标定时按标准图纸的户型宽约 14 m 换算。 */
export const ESTIMATED_MM_PER_UNIT = 14_000 / (SHEET.width * (1 - 2 * SHEET.padding))

export function pointCoverage(doc: BoardDoc, point: SymbolObj) {
  const spec = coverageSpec(point.data.deviceType)
  if (!spec) return null
  const { coverageRadiusM, coverageAngleDeg } = coverageOverrides(point.data)
  const radiusM = coverageRadiusM ?? spec.radiusM
  const mm = sheetAt(doc, point.x, point.y)?.mmPerUnit
  const calibrated = typeof mm === 'number' && Number.isFinite(mm) && mm > 0
  return {
    id: point.id,
    x: point.x,
    y: point.y,
    radiusM,
    r: (radiusM * 1000) / (calibrated ? mm : ESTIMATED_MM_PER_UNIT),
    angleDeg: coverageAngleDeg ?? spec.angleDeg,
    direction: Number.isFinite(point.angle) ? normAngle(point.angle) : 0,
    color: spec.color,
    estimated: !calibrated,
  }
}

function updateCoverage(doc: BoardDoc, id: string, patch: CoveragePatch) {
  return updateObject<SymbolObj>(doc, id, (point) => {
    if (point.kind !== 'symbol') return null
    const spec = coverageSpec(point.data.deviceType)
    if (!spec) return null
    const data = { ...point.data }
    if (patch.radiusM === null) delete data.coverageRadiusM
    else if (typeof patch.radiusM === 'number' && Number.isFinite(patch.radiusM))
      data.coverageRadiusM = Math.max(
        COVERAGE_RADIUS.min,
        Math.min(COVERAGE_RADIUS.max, patch.radiusM),
      )
    if (patch.angleDeg === null) delete data.coverageAngleDeg
    else if (spec.angleDeg && typeof patch.angleDeg === 'number' && Number.isFinite(patch.angleDeg))
      data.coverageAngleDeg = Math.max(
        COVERAGE_ANGLE.min,
        Math.min(COVERAGE_ANGLE.max, patch.angleDeg),
      )
    const angle =
      spec.angleDeg && Number.isFinite(patch.direction) ? normAngle(patch.direction!) : point.angle
    return data.coverageRadiusM === point.data.coverageRadiusM &&
      data.coverageAngleDeg === point.data.coverageAngleDeg &&
      angle === point.angle
      ? null
      : { ...point, angle, data }
  })
}

export const smartHomeCoverage: PackCoverage = {
  build(doc, ids) {
    const shapes = []
    for (const point of symbolsOf(doc)) {
      if (ids && !ids.has(point.id)) continue
      const shape = pointCoverage(doc, point)
      if (shape) shapes.push(shape)
    }
    return shapes
  },
  update: updateCoverage,
}

/** 判断某次历史提交（包括撤销、重做）是否编辑了现有点位的范围。 */
export function coverageChanged(before: BoardDoc, after: BoardDoc) {
  const previous = new Map(symbolsOf(before).map((point) => [point.id, point]))
  return symbolsOf(after).some((point) => {
    const old = previous.get(point.id)
    const spec = coverageSpec(point.data.deviceType)
    if (!old || old === point || !spec || old.data.deviceType !== point.data.deviceType)
      return false
    return (
      old.data.coverageRadiusM !== point.data.coverageRadiusM ||
      old.data.coverageAngleDeg !== point.data.coverageAngleDeg ||
      Boolean(spec.angleDeg && old.angle !== point.angle)
    )
  })
}

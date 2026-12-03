import { describe, expect, it } from 'vitest'

import { coverageHandles, coveragePath } from '@/board/canvas/coverage-geometry'
import {
  analyzeScene,
  buildPointElements,
  buildSheetElements,
  compactScene,
} from '@/lib/point-scene'

import { decodeScene, encodeDoc } from './codec'
import { coverageChanged, ESTIMATED_MM_PER_UNIT, smartHomeCoverage } from './coverage'
import { changePointType } from './ops'

function fixture() {
  const ap = buildPointElements({ deviceType: 'ceiling-ap', cx: 420, cy: 240, code: 'N1' })
  const sensor = buildPointElements({ deviceType: 'motion-sensor', cx: 500, cy: 280, code: 'S1' })
  const sheet = buildSheetElements({ index: 0, name: '一楼', fileId: 'test' })
  return { ap: ap[0].id, sensor: sensor[0].id, elements: [...sheet, ...ap, ...sensor] }
}

describe('device coverage', () => {
  it('uses device defaults on old scenes and converts custom meters with the sheet scale', () => {
    const { ap, sensor, elements } = fixture()
    const legacy = decodeScene({ elements })
    expect(smartHomeCoverage.build(legacy, new Set([ap]))[0]).toMatchObject({
      radiusM: 8,
      r: 8000 / ESTIMATED_MM_PER_UNIT,
      estimated: true,
    })
    elements[0].customData!.mmPerUnit = 20
    const calibrated = decodeScene({ elements })
    const edited = smartHomeCoverage.update(calibrated, sensor, {
      radiusM: 3.2,
      angleDeg: 55,
      direction: Math.PI / 2,
    })
    expect(smartHomeCoverage.build(edited, new Set([sensor]))[0]).toMatchObject({
      radiusM: 3.2,
      angleDeg: 55,
      r: 160,
      direction: Math.PI / 2,
      estimated: false,
    })
    const encoded = compactScene(encodeDoc(edited), {})
    expect(smartHomeCoverage.build(decodeScene(encoded))).toEqual(smartHomeCoverage.build(edited))
    const legacyPoints = analyzeScene(compactScene(encodeDoc(calibrated), {})).points
    expect(analyzeScene(encoded).points).toEqual(
      legacyPoints.map((point) => (point.id === sensor ? { ...point, angle: Math.PI / 2 } : point)),
    )
    expect(coverageChanged(calibrated, edited)).toBe(true)
    expect(coverageChanged(edited, calibrated)).toBe(true)
  })

  it('removes overrides on reset and on type change and drops invalid values at the save boundary', () => {
    const { sensor, ap, elements } = fixture()
    const legacy = decodeScene({ elements })
    const edited = smartHomeCoverage.update(legacy, sensor, { radiusM: 2, angleDeg: 55 })
    const reset = smartHomeCoverage.update(edited, sensor, { radiusM: null, angleDeg: null })
    expect(smartHomeCoverage.build(reset)).toEqual(smartHomeCoverage.build(legacy))
    expect(encodeDoc(reset).find((el) => el.id === sensor)?.customData).not.toHaveProperty(
      'coverageRadiusM',
    )
    const camera = changePointType(edited, sensor, 'camera')
    expect(smartHomeCoverage.build(camera, new Set([sensor]))[0]).toMatchObject({
      radiusM: 8,
      angleDeg: 90,
    })
    const invalid = elements.find((el) => el.id === ap)!
    Object.assign(invalid.customData!, { coverageRadiusM: '5', coverageAngleDeg: 90 })
    const saved = compactScene(elements, {}).elements.find((el) => el.id === ap)!
    expect(saved.customData).not.toHaveProperty('coverageRadiusM')
    expect(saved.customData).not.toHaveProperty('coverageAngleDeg')
  })

  it('draws a large sector and keeps both drag targets accessible when its arc is out of view', () => {
    const { sensor, elements } = fixture()
    const edited = smartHomeCoverage.update(decodeScene({ elements }), sensor, {
      radiusM: 100,
      angleDeg: 220,
    })
    const shape = smartHomeCoverage.build(edited, new Set([sensor]))[0]
    expect(coveragePath(shape)).toContain(' 0 1 1 ')
    const handles = coverageHandles(shape, { x: 100, y: 100, w: 800, h: 360 }, 1)
    expect(handles.map(({ kind }) => kind)).toEqual(['radius', 'angle'])
    for (const h of handles) {
      expect(h.x).toBeGreaterThan(100)
      expect(h.x).toBeLessThan(900)
      expect(h.y).toBeGreaterThan(100)
      expect(h.y).toBeLessThan(460)
    }
  })
})

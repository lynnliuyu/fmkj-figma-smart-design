import { describe, expect, it } from 'vitest'
import { clampOpeningOffsetToWall, deduplicateWallOpenings } from '@/lib/twin3d-vision-openings'
import { parseAndAlignTwin3dVisionResult } from '@/lib/twin3d-vision-parse'

describe('twin3d-vision-openings · AI 门洞越界收敛与同墙重叠去重 (#828)', () => {
  it('clamps opening offsets strictly inside wall span with corner margin', () => {
    // 980mm 入户门放在 3000mm 墙的 120mm 处 -> 必须收回至 >= 490 + 20 = 510mm
    expect(clampOpeningOffsetToWall(120, 3000, 'entry_door', 980)).toBe(510)
    // 860mm 室内门放在 3000mm 墙的 2950mm 处 -> 必须收回至 <= 3000 - 430 - 20 = 2550mm
    expect(clampOpeningOffsetToWall(2950, 3000, 'interior_door', 860)).toBe(2550)
    // 窄墙（墙长 920mm 仅略大于洞宽 900mm）直接居中
    expect(clampOpeningOffsetToWall(100, 920, 'interior_door', 900)).toBe(460)
  })

  it('deduplicates overlapping openings on the same wall by architectural priority while preserving distinct openings', () => {
    const wallLengths = new Map([['W1', 6000]])
    const out = deduplicateWallOpenings(
      [
        { id: 'OP_ARCH', wallId: 'W1', type: 'archway', offsetAlongWall: 1200, width: 920 },
        { id: 'OP_ENTRY', wallId: 'W1', type: 'entry_door', offsetAlongWall: 1280, width: 980 },
        { id: 'OP_WIN', wallId: 'W1', type: 'standard_window', offsetAlongWall: 4200, width: 1600 },
      ],
      wallLengths,
    )

    expect(out.map((o) => o.id)).toEqual(['OP_ENTRY', 'OP_WIN'])
  })

  it('sanitizes duplicate overlapping doors and corner-overflow openings in parseAndAlignTwin3dVisionResult', () => {
    const rawVision = JSON.stringify({
      unit: 'mm',
      walls: [
        { id: 'W1', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 240 },
        { id: 'W2', start: [6000, 0], end: [6000, 4500], type: 'exterior', thickness: 240 },
        { id: 'W3', start: [6000, 4500], end: [0, 4500], type: 'exterior', thickness: 240 },
        { id: 'W4', start: [0, 4500], end: [0, 0], type: 'exterior', thickness: 240 },
      ],
      openings: [
        { id: 'O_ENTRY', wallId: 'W1', type: 'entry_door', offsetAlongWall: 120, width: 980 },
        { id: 'O_DUP', wallId: 'W1', type: 'interior_door', offsetAlongWall: 520, width: 860 },
        { id: 'O_WIN', wallId: 'W1', type: 'standard_window', offsetAlongWall: 4200, width: 1600 },
      ],
      rooms: [
        {
          id: 'R1',
          name: '客厅',
          type: 'living',
          polygon: [
            [0, 0],
            [6000, 0],
            [6000, 4500],
            [0, 4500],
          ],
        },
      ],
      furniture: [],
    })

    const shell = parseAndAlignTwin3dVisionResult(rawVision, {
      imageUrl: '/media/test.png',
      sourceWidth: 1200,
      sourceHeight: 900,
      areas: [],
    })

    const w1Openings = shell.openings.filter((o) => o.wallId === 'W1')
    // 重复门 O_DUP 与收回后的 O_ENTRY 重叠而被去重，保留 O_ENTRY + O_WIN
    expect(w1Openings.map((o) => o.type)).toEqual(['entry_door', 'standard_window'])
    const entry = w1Openings.find((o) => o.type === 'entry_door')!
    expect(entry.offsetAlongWall).toBeGreaterThanOrEqual(510)
  })
})

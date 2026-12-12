import type { OverlayLink, OverlayMark, OverlayShapes, PackOverlay } from '@/board/core/pack'
import { pointInPolygon, polyArea } from '@/board/core/geometry'
import { areaPoly, areasOf, sheetAtIn, sheetsOf, symbolsOf } from '@/board/core/ops'
import type { AreaObj, BoardDoc, SymbolObj } from '@/board/core/types'
import { categoryOfType } from '@/lib/device-types'
import { buildPointDisplayEffects } from '@/lib/point-display-effects'
import { coverageSpec } from '@/lib/device-coverage'

import { ESTIMATED_MM_PER_UNIT } from './coverage'

const deviceTypeOf = (o: SymbolObj) =>
  typeof o.data.deviceType === 'string' ? o.data.deviceType : ''
const categoryOf = (o: SymbolObj) => categoryOfType(deviceTypeOf(o))?.slug ?? null
const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  (a.x - b.x) ** 2 + (a.y - b.y) ** 2

function displayEffects(doc: BoardDoc): OverlayShapes {
  return {
    effects: buildPointDisplayEffects(
      symbolsOf(doc)
        // 灯带（折线与单段兜底）已在画布本体绘制精确贴墙线性洗墙光晕，避免叠加错位椭圆光斑
        .filter((o) => !coverageSpec(deviceTypeOf(o)) && deviceTypeOf(o) !== 'light-strip')
        .map((o) => ({
          id: o.id,
          deviceType: deviceTypeOf(o),
          x: o.x,
          y: o.y,
          angle: o.angle,
        })),
      24,
    ),
  }
}

/** 每个符号所在的区域：多个区域重叠时取面积最小的那个（更具体的房间） */
function areaIndex(doc: BoardDoc) {
  const areas = areasOf(doc)
    .map((a) => ({ a, poly: areaPoly(a), size: Math.abs(polyArea(areaPoly(a))) }))
    .sort((x, y) => x.size - y.size)
  return (o: SymbolObj): AreaObj | null =>
    areas.find((x) => pointInPolygon({ x: o.x, y: o.y }, x.poly))?.a ?? null
}

/** 能自动控制灯光的设备：房间里有它们时，没有墙壁开关也不算漏配 */
const LIGHT_CONTROLLERS = new Set(['motion-sensor', 'touch-panel'])
/** 房间里找不到开关时，允许连到门外这么近的开关（卫生间、衣帽间的开关常装在门外走廊） */
const NEARBY_SWITCH_METERS = 3.5

/**
 * 推断开关控灯关系：
 * 1. 同一房间里的每盏灯连到最近的开关；
 * 2. 房间里有人体传感器或中控屏时视为已有控制；
 * 3. 否则连到同一张图纸上 3.5 m 内最近的开关（门外开关）；仍找不到的灯具记为「没有开关控制」。
 * 完全没画房间区域时按图纸分组，只连 6 m 内的开关。
 */
export function inferLightLinks(doc: BoardDoc) {
  const syms = symbolsOf(doc)
  const sheets = sheetsOf(doc)
  const sheetOf = (o: SymbolObj) => sheetAtIn(sheets, o.x, o.y)
  const areaOf = areaIndex(doc)
  const hasAreas = areasOf(doc).length > 0
  const mmAt = (o: SymbolObj) => sheetOf(o)?.mmPerUnit ?? ESTIMATED_MM_PER_UNIT
  const switches = syms.filter((o) => categoryOf(o) === 'switch')
  const groups = new Map<
    string,
    { switches: SymbolObj[]; lights: SymbolObj[]; controlled: boolean; reach2: number | null }
  >()
  for (const o of syms) {
    const cat = categoryOf(o)
    const controller = LIGHT_CONTROLLERS.has(deviceTypeOf(o))
    if (cat !== 'switch' && cat !== 'lighting' && !controller) continue
    let key: string | null = null
    let reach2: number | null = null
    if (hasAreas) key = areaOf(o)?.id ?? null
    else {
      const sheet = sheetOf(o)
      if (sheet) {
        key = sheet.id
        reach2 = (6000 / (sheet.mmPerUnit ?? ESTIMATED_MM_PER_UNIT)) ** 2
      }
    }
    if (!key) key = `__loose:${sheetOf(o)?.id ?? 'none'}`
    const g = groups.get(key) ?? { switches: [], lights: [], controlled: false, reach2 }
    if (cat === 'switch') g.switches.push(o)
    else if (cat === 'lighting') g.lights.push(o)
    else g.controlled = true
    groups.set(key, g)
  }
  const nearest = (light: SymbolObj, pool: SymbolObj[], max2: number | null) => {
    let best: SymbolObj | null = null
    let bestD = Infinity
    for (const s of pool) {
      const d = dist2(s, light)
      if (d < bestD && (max2 === null || d <= max2)) {
        best = s
        bestD = d
      }
    }
    return best
  }
  const links: OverlayLink[] = []
  const orphans: SymbolObj[] = []
  for (const [key, g] of groups) {
    const loose = key.startsWith('__loose:')
    for (const light of g.lights) {
      const inRoom = loose ? null : nearest(light, g.switches, g.reach2)
      if (inRoom) {
        links.push({
          id: `${inRoom.id}->${light.id}`,
          from: { x: inRoom.x, y: inRoom.y },
          to: { x: light.x, y: light.y },
          color: '#2563eb',
        })
        continue
      }
      if (g.controlled && !loose) continue
      const sheetId = sheetOf(light)?.id
      const reach = (NEARBY_SWITCH_METERS * 1000) / mmAt(light)
      const outside = nearest(
        light,
        switches.filter((s) => sheetOf(s)?.id === sheetId),
        reach * reach,
      )
      if (outside)
        links.push({
          id: `${outside.id}->${light.id}`,
          from: { x: outside.x, y: outside.y },
          to: { x: light.x, y: light.y },
          color: '#60a5fa',
        })
      else orphans.push(light)
    }
  }
  return { links, orphans }
}

/** 没有任何开关 / 自动控制的灯具，附所在房间（检查规则与辅助图层共用同一套推断） */
export function unswitchedLights(doc: BoardDoc) {
  const areaOf = areaIndex(doc)
  return inferLightLinks(doc).orphans.map((light) => ({ light, area: areaOf(light) }))
}

function lightLinks(doc: BoardDoc): OverlayShapes {
  const { links, orphans } = inferLightLinks(doc)
  const marks: OverlayMark[] = orphans.map((o) => ({
    id: o.id,
    x: o.x,
    y: o.y,
    color: '#dc2626',
    title: `${o.code || '灯具'} 所在房间没有开关或人体传感器`,
  }))
  return { links, marks }
}

export const SMART_HOME_OVERLAYS: PackOverlay[] = [
  {
    id: 'display-effects',
    name: '展示效果',
    hint: '传感器提示与灯光光晕',
    build: displayEffects,
  },
  {
    id: 'light-links',
    name: '开关控灯关联',
    hint: '按房间推断，无开关的灯具标红',
    build: lightLinks,
  },
]

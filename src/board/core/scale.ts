import { SHEET, type SheetOrientation } from '@/lib/sheet-spec'

import { clamp } from './geometry'
import { fittingScale, type PaperId } from './paper'

/**
 * 点位图建筑标尺与图标比例联动引擎（画布、导出、分享、打印、AI 识图共用唯一真值源）。
 *
 * 设计基线（Issue #506 选项 A）：
 * - 锚点：常规 120㎡ 住宅（REF_MM_PER_UNIT = 14 mm/unit，1m ≈ 71.4 场景单位）为 1.0×；
 * - 随标尺缩放：scaleFactor = clamp((14 / mmPerUnit)^0.72, 0.48, 1.30)；
 *   - 500㎡ 竖长大平层（mmPerUnit ≈ 28–40）自动收精致至 ~0.48×–0.61×；
 *   - 100㎡ 常规户型（mmPerUnit ≈ 12–15）保持 ~0.95×–1.12× 清晰饱满；
 *   - 未标定时（mmPerUnit == null）默认 1.0×，历史项目零变化。
 * - 自动标尺严格携带来源标记 `scaleSource: 'auto' | 'manual'`，绝不覆盖用户手动 `C` 标定。
 */

export type ScaleSource = 'auto' | 'manual'

export const REF_MM_PER_UNIT = 14
export const SCALE_POWER = 0.72
export const MIN_SYMBOL_SCALE_FACTOR = 0.48
export const MAX_SYMBOL_SCALE_FACTOR = 1.3

/** 自动标尺物理合理边界护栏：户型最大跨度 5m–65m，mmPerUnit ∈ [4.5, 65] */
export const AUTO_SCALE_BOUNDS = {
  minSpanMm: 5_000,
  maxSpanMm: 65_000,
  minMmPerUnit: 4.5,
  maxMmPerUnit: 65,
  minAreaM2: 15,
  maxAreaM2: 3_000,
} as const

/** 按图纸真实比例计算图标柔和联动系数（与右上角小/中/大档位正交相乘；real 模式不乘此系数）。 */
export function sheetSymbolScaleFactor(mmPerUnit: number | null | undefined): number {
  if (typeof mmPerUnit !== 'number' || !Number.isFinite(mmPerUnit) || mmPerUnit <= 0) return 1
  return clamp(
    Math.pow(REF_MM_PER_UNIT / mmPerUnit, SCALE_POWER),
    MIN_SYMBOL_SCALE_FACTOR,
    MAX_SYMBOL_SCALE_FACTOR,
  )
}

/** 随标尺比例联动的代号文字字号（大平层自动收细防互压，保留清晰可读下限 6.2）。 */
export function effectiveLabelSize(mmPerUnit: number | null | undefined, baseSize = 9): number {
  const sf = sheetSymbolScaleFactor(mmPerUnit)
  if (Math.abs(sf - 1) < 1e-4) return baseSize
  return Math.round(clamp(baseSize * Math.pow(sf, 0.55), 6.2, 10.8) * 10) / 10
}

/** 随标尺比例联动的折线灯带线宽/发光宽度系数（大平层柔和收细，不压墙线）。 */
export function effectiveStripWidthScale(mmPerUnit: number | null | undefined): number {
  const sf = sheetSymbolScaleFactor(mmPerUnit)
  if (Math.abs(sf - 1) < 1e-4) return 1
  return Math.round(clamp(Math.pow(sf, 0.65), 0.62, 1.18) * 100) / 100
}

/** 随标尺比例联动的 AI 智能布点防重叠最小间距（场景单位）。 */
export function effectiveDeOverlapGapPx(
  mmPerUnit: number | null | undefined,
  baseGapPx = 28,
): number {
  const sf = sheetSymbolScaleFactor(mmPerUnit)
  return Math.round(clamp(baseGapPx * clamp(sf, 0.55, 1.15), 14, 34))
}

/** 从项目名 / 图纸名 / 备注文本中提取可选建筑面积线索（㎡ / 平 / m2）。 */
export function parseAreaM2Hint(text: string | null | undefined): number | null {
  if (!text || typeof text !== 'string') return null
  const m = text.match(/(\d{2,4}(?:\.\d{1,2})?)\s*(?:㎡|m²|m2|平方(?:米)?|平米|平(?![面层台]))/i)
  if (!m) return null
  const v = Number(m[1])
  if (!Number.isFinite(v) || v < AUTO_SCALE_BOUNDS.minAreaM2 || v > AUTO_SCALE_BOUNDS.maxAreaM2) {
    return null
  }
  return v
}

export type PlanDimensionsHint = {
  widthMm: number
  heightMm: number
  areaM2: number
}

/**
 * 从项目名 / 图纸名 / 备注文本中提取显式平面总长宽线索：
 * - 米制：`7.2×11m`、`7.2x11米`、`7.186*10.975m`、`7.2m×11m`（严格排除 `4x5MP` / `10x12MB` 等后缀词）；
 * - 毫米制：`7186×10975mm`、`7200×11000毫米`（必须带显式 `mm`/`毫米` 单位，严禁误把 `villa_5120x3840.jpg` 等像素文件名当毫米尺寸）。
 */
export function parsePlanDimensionsHint(
  text: string | null | undefined,
): PlanDimensionsHint | null {
  if (!text || typeof text !== 'string') return null

  const meterMatch = text.match(
    /(?<![\d.])(\d{1,2}(?:\.\d{1,3})?)\s*(?:m(?![a-zA-Z²2])|米)?\s*[×xX*]\s*(\d{1,2}(?:\.\d{1,3})?)\s*(?:m(?![a-zA-Z²2])|米)/i,
  )
  if (meterMatch) {
    const a = Number(meterMatch[1])
    const b = Number(meterMatch[2])
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 3 && a <= 65 && b >= 3 && b <= 65) {
      const widthMm = Math.round(a * 1000)
      const heightMm = Math.round(b * 1000)
      const areaM2 = Math.round((widthMm * heightMm) / 100_000) / 10
      if (areaM2 >= AUTO_SCALE_BOUNDS.minAreaM2 && areaM2 <= AUTO_SCALE_BOUNDS.maxAreaM2) {
        return { widthMm, heightMm, areaM2 }
      }
    }
  }

  const mmMatch = text.match(
    /(?<![\d.])(\d{4,5})\s*(?:mm(?![a-zA-Z])|毫米)?\s*[×xX*]\s*(\d{4,5})\s*(?:mm(?![a-zA-Z])|毫米)/i,
  )
  if (mmMatch) {
    const a = Number(mmMatch[1])
    const b = Number(mmMatch[2])
    if (
      Number.isFinite(a) &&
      Number.isFinite(b) &&
      a >= 3_000 &&
      a <= 65_000 &&
      b >= 3_000 &&
      b <= 65_000
    ) {
      const areaM2 = Math.round((a * b) / 100_000) / 10
      if (areaM2 >= AUTO_SCALE_BOUNDS.minAreaM2 && areaM2 <= AUTO_SCALE_BOUNDS.maxAreaM2) {
        return { widthMm: Math.round(a), heightMm: Math.round(b), areaM2 }
      }
    }
  }

  return null
}

/** 将 `widthMm × heightMm` 按目标画幅/建筑外框长宽比自动匹配横竖方向（兼容 `11×7.2m` 与 `7.2×11m`）。 */
export function orientPlanDimensions(
  dim: { widthMm: number; heightMm: number },
  targetAspect: number,
): { widthMm: number; heightMm: number } {
  if (!Number.isFinite(targetAspect) || targetAspect <= 0) {
    return { widthMm: dim.widthMm, heightMm: dim.heightMm }
  }
  const direct = dim.widthMm / Math.max(1, dim.heightMm)
  const swapped = dim.heightMm / Math.max(1, dim.widthMm)
  const errDirect = Math.abs(Math.log(direct / targetAspect))
  const errSwapped = Math.abs(Math.log(swapped / targetAspect))
  return errSwapped < errDirect
    ? { widthMm: dim.heightMm, heightMm: dim.widthMm }
    : { widthMm: dim.widthMm, heightMm: dim.heightMm }
}

export type AutoSheetScale = {
  mmPerUnit: number
  scaleSource: 'auto'
  estimatedWidthMm: number
  estimatedHeightMm: number
  basis: string
  /** 是否触发了建筑本体物理常识锚点校正 */
  physicsAdjusted?: boolean
  /** 物理锚点校正放大倍数（未触发时为 1） */
  physicsMultiplier?: number
}

export type ScaleRoomAnchor = {
  name?: string | null
  areaType?: string | null
  /** 归一化坐标 0..1 多边形顶点 */
  poly?: ReadonlyArray<readonly [number, number]>
  /** 归一化包围盒 [minX, minY, maxX, maxY] */
  bbox?: readonly [number, number, number, number]
  /** 可选：该房间内已识别车辆数（>=2 明确判定双车库） */
  carCount?: number
}

export type PhysicalRoomMeasure = {
  name?: string | null
  areaType?: string | null
  widthMm: number
  heightMm: number
  areaMm2: number
  carCount?: number
}

export type PhysicalScaleCorrection = {
  triggered: boolean
  multiplier: number
  reasons: string[]
  anchorsChecked: number
  triggeredCount: number
}

const OUTDOOR_SCALE_AREA_TYPES = new Set([
  'terrace',
  'porch',
  'balcony',
  'pool',
  'courtyard',
  'garden',
  'yard',
  'lawn',
  'driveway',
])
const OUTDOOR_SCALE_NAME_RE =
  /泳池|游泳池|草坪|花园|庭院|车道|露台|门廊|阳台|后院|前院|pool|lawn|garden|yard|courtyard|driveway|terrace|porch|balcony/i
const INDOOR_OVERRIDE_NAME_RE =
  /车库|客厅|餐厅|主卧|次卧|卧室|厨房|卫生间|主卫|公卫|客卫|书房|洗衣|储藏|玄关|garage/i
const GARAGE_NAME_RE = /车库|garage|parqueo|garaje|cochera|гараж/i
const DOUBLE_GARAGE_NAME_RE = /双车|两车|2车|双位|双门|double|two[- ]?car|2[- ]?car/i
const MASTER_BED_NAME_RE = /主卧|主套|套房|\bmaster\b|(?:главн|хозяйск)\p{L}*\s+спальн/iu
const HALF_BATH_NAME_RE =
  /半卫|客厕|公厕|淋浴区|淋浴间|洗漱区|洗手区|干区|湿区|马桶间|如厕区|powder|half[- ]?bath|shower|vanity/i

/** 判断空间是否属于室外/庭院/泳池/露台区域（不计入室内建筑本体面积与室内门房锚点）。 */
export function isOutdoorScaleRoom(room: {
  name?: string | null
  areaType?: string | null
}): boolean {
  const areaType = (room.areaType ?? '').trim().toLowerCase()
  const name = (room.name ?? '').trim()
  if (OUTDOOR_SCALE_AREA_TYPES.has(areaType)) return true
  if (areaType === 'garage') return false
  if (name && OUTDOOR_SCALE_NAME_RE.test(name) && !INDOOR_OVERRIDE_NAME_RE.test(name)) return true
  return false
}

function isGarageScaleRoom(room: { name?: string | null; areaType?: string | null }): boolean {
  const areaType = (room.areaType ?? '').trim().toLowerCase()
  if (areaType === 'garage') return true
  return Boolean(room.name && GARAGE_NAME_RE.test(room.name))
}

function isDoubleGarageMeasure(room: PhysicalRoomMeasure, indoorCount: number): boolean {
  if (!isGarageScaleRoom(room)) return false
  if ((room.carCount ?? 0) >= 2) return true
  if (room.name && DOUBLE_GARAGE_NAME_RE.test(room.name)) return true
  const shortSide = Math.min(room.widthMm, room.heightMm)
  const longSide = Math.max(room.widthMm, room.heightMm)
  if (longSide <= 0) return false
  // 双车库平面通常接近方正/宽矩形（短边/长边 >= 0.62），而单车库偏窄长（~3m×5.5m ≈ 0.55）
  return shortSide / longSide >= 0.62 && indoorCount >= 8
}

function median(values: number[]): number {
  if (!values.length) return 1
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function normPolyArea(poly: ReadonlyArray<readonly [number, number]>): number {
  if (poly.length < 3) return 0
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]!
    const [x2, y2] = poly[(i + 1) % poly.length]!
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum) / 2
}

function measureScaleRoomAnchor(
  room: ScaleRoomAnchor,
  sw: number,
  sh: number,
): { widthUnits: number; heightUnits: number; areaUnits2: number } | null {
  if (room.poly && room.poly.length >= 3) {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const [x, y] of room.poly) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null
    const widthUnits = (maxX - minX) * sw
    const heightUnits = (maxY - minY) * sh
    const areaUnits2 = normPolyArea(room.poly) * sw * sh
    if (areaUnits2 <= 0) return null
    return { widthUnits, heightUnits, areaUnits2 }
  }
  if (room.bbox && room.bbox.length === 4) {
    const [x0, y0, x1, y1] = room.bbox
    if (![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) return null
    const widthUnits = (x1 - x0) * sw
    const heightUnits = (y1 - y0) * sh
    return { widthUnits, heightUnits, areaUnits2: widthUnits * heightUnits }
  }
  return null
}

/**
 * 建筑本体物理常识锚点校正器（仅用于 `scaleSource === 'auto'`，绝不覆盖用户手动标定）：
 *
 * 按人类居住建筑不可违背的物理尺度下限联合核验：
 * - 双车库：进深 >= 5.5m、宽 >= 5.4m（实测双车位基准 ~5.8–6.0m）；单车库：进深 >= 5.2m、宽 >= 2.9m；
 * - 主卧：短边 >= 3.0m、面积 >= 11㎡；常规次卧/儿童房：短边 >= 2.4m；
 * - 完整卫生间：中位短边 >= 1.4m；室内门洞：750–950mm；
 * - 多房独栋（>= 9 间室内空间）：室内总面积不得低于人类基本房均面积下限。
 *
 * 仅当至少 2 项独立物理锚点同时明显低于下限（或存在极端严重压缩 >= 1.35×）时才触发等比放大，
 * 保证常规 90–130㎡ 公寓与小户型 0 误伤。
 */
export function computePhysicalScaleCorrection(opts: {
  rooms: ReadonlyArray<PhysicalRoomMeasure>
  interiorDoorWidthsMm?: ReadonlyArray<number>
  entryDoorWidthsMm?: ReadonlyArray<number>
  doubleGarageDoorWidthsMm?: ReadonlyArray<number>
  /** 可选：超尺度固定家具（床/马桶/洗衣机/沙发等）的 expected/measured 比例（均 < 1），仅作防膨胀佐证 */
  oversizedFurnitureRatios?: ReadonlyArray<number>
}): PhysicalScaleCorrection {
  const indoorRooms = opts.rooms.filter(
    (r) =>
      !isOutdoorScaleRoom(r) &&
      Number.isFinite(r.widthMm) &&
      Number.isFinite(r.heightMm) &&
      Number.isFinite(r.areaMm2) &&
      r.widthMm > 10 &&
      r.heightMm > 10 &&
      r.areaMm2 > 100,
  )

  type AnchorSignal = {
    label: string
    floorMult: number
    refMult: number
    triggerMult: number
    severe: boolean
    critical: boolean
    soloAllowed?: boolean
  }

  const HABITABLE_ROOM_TYPES = new Set([
    'living',
    'dining',
    'living_dining',
    'bedroom',
    'master_bedroom',
    'kids',
    'study',
    'kitchen',
    'garage',
  ])

  const triggered: AnchorSignal[] = []
  let anchorsChecked = 0

  // 1. 车库锚点（双车库 / 单车库）
  for (const room of indoorRooms) {
    if (!isGarageScaleRoom(room)) continue
    anchorsChecked++
    const shortSide = Math.min(room.widthMm, room.heightMm)
    const longSide = Math.max(room.widthMm, room.heightMm)
    if (isDoubleGarageMeasure(room, indoorRooms.length)) {
      if (shortSide < 5200 || longSide < 5400) {
        const floorMult = Math.max(5500 / shortSide, 5500 / longSide)
        const refMult = Math.max(5850 / shortSide, 6000 / longSide)
        const triggerMult = Math.max(5200 / shortSide, 5400 / longSide)
        triggered.push({
          label: '双车库尺度',
          floorMult,
          refMult,
          triggerMult,
          severe: shortSide < 4800 || longSide < 4800,
          critical: true,
        })
      }
    } else if (longSide < 4800 || shortSide < 2700) {
      const floorMult = Math.max(5200 / longSide, 2900 / shortSide)
      const refMult = Math.max(5500 / longSide, 3200 / shortSide)
      const triggerMult = Math.max(4800 / longSide, 2700 / shortSide)
      triggered.push({
        label: '单车库尺度',
        floorMult,
        refMult,
        triggerMult,
        severe: longSide < 4300 || shortSide < 2400,
        critical: true,
      })
    }
  }

  // 2. 主卧锚点（短边 >= 3.0m，面积 >= 11㎡）
  const masterBeds = indoorRooms.filter((r) => {
    const at = (r.areaType ?? '').trim().toLowerCase()
    const nm = (r.name ?? '').trim()
    return at === 'master_bedroom' || (at === 'bedroom' && MASTER_BED_NAME_RE.test(nm))
  })
  if (masterBeds.length > 0) {
    anchorsChecked++
    const primary = masterBeds.slice().sort((a, b) => b.areaMm2 - a.areaMm2)[0]!
    const shortSide = Math.min(primary.widthMm, primary.heightMm)
    const areaM2 = primary.areaMm2 / 1_000_000
    if (shortSide < 2750 || areaM2 < 9.5) {
      const floorMult = Math.max(3000 / shortSide, Math.sqrt(11 / Math.max(0.2, areaM2)))
      const refMult = Math.max(3500 / shortSide, Math.sqrt(15 / Math.max(0.2, areaM2)))
      const triggerMult = Math.max(2750 / shortSide, Math.sqrt(9.5 / Math.max(0.2, areaM2)))
      triggered.push({
        label: '主卧尺度',
        floorMult,
        refMult,
        triggerMult,
        severe: shortSide < 2550 || areaM2 < 7.5,
        critical: true,
      })
    }
  }

  // 3. 常规卧室聚合锚点（中位短边 >= 2.4m）
  const regularBeds = indoorRooms.filter((r) => {
    const at = (r.areaType ?? '').trim().toLowerCase()
    const nm = (r.name ?? '').trim()
    if (at === 'master_bedroom') return false
    if (at === 'bedroom' && MASTER_BED_NAME_RE.test(nm)) return false
    return at === 'bedroom' || at === 'kids'
  })
  if (regularBeds.length > 0) {
    anchorsChecked++
    const medShort = median(regularBeds.map((r) => Math.min(r.widthMm, r.heightMm)))
    if (medShort < 2200) {
      triggered.push({
        label: '卧室短边',
        floorMult: 2400 / medShort,
        refMult: 2800 / medShort,
        triggerMult: 2200 / medShort,
        severe: medShort < 1950,
        critical: false,
      })
    }
  }

  // 4. 完整卫生间聚合锚点（中位短边 >= 1.4m、中位面积 >= 2.5㎡，忽略显式半卫）
  const fullBaths = indoorRooms.filter((r) => {
    const at = (r.areaType ?? '').trim().toLowerCase()
    const nm = (r.name ?? '').trim()
    return at === 'bathroom' && !HALF_BATH_NAME_RE.test(nm)
  })
  if (fullBaths.length > 0) {
    anchorsChecked++
    const medShort = median(fullBaths.map((r) => Math.min(r.widthMm, r.heightMm)))
    const medAreaM2 = median(fullBaths.map((r) => r.areaMm2 / 1_000_000))
    if (medShort < 1250 || medAreaM2 < 2.1) {
      const floorMult = Math.max(
        medShort < 1250 ? 1400 / medShort : 1,
        medAreaM2 < 2.1 ? Math.sqrt(2.5 / Math.max(0.15, medAreaM2)) : 1,
      )
      const refMult = Math.max(
        medShort < 1250 ? 1600 / medShort : 1,
        medAreaM2 < 2.1 ? Math.sqrt(3.2 / Math.max(0.15, medAreaM2)) : 1,
      )
      const triggerMult = Math.max(
        medShort < 1250 ? 1250 / medShort : 1,
        medAreaM2 < 2.1 ? Math.sqrt(2.1 / Math.max(0.15, medAreaM2)) : 1,
      )
      triggered.push({
        label: '卫生间尺度',
        floorMult,
        refMult,
        triggerMult,
        severe: medShort < 1050 || medAreaM2 < 1.35,
        critical: false,
      })
    }
  }

  // 5. 室内门洞锚点（750–950mm）
  const validDoors = (opts.interiorDoorWidthsMm ?? []).filter(
    (w) => Number.isFinite(w) && w > 120 && w <= 2200,
  )
  if (validDoors.length >= 2) {
    anchorsChecked++
    const medDoor = median(validDoors)
    if (medDoor < 680) {
      triggered.push({
        label: '室内门洞',
        floorMult: 750 / medDoor,
        refMult: 850 / medDoor,
        triggerMult: 680 / medDoor,
        severe: medDoor < 600,
        critical: false,
      })
    }
  }

  // 6. 双车库门洞宽度锚点（4800–5800mm）
  const validGarageDoors = (opts.doubleGarageDoorWidthsMm ?? []).filter(
    (w) => Number.isFinite(w) && w > 1200,
  )
  if (validGarageDoors.length > 0) {
    anchorsChecked++
    const maxDoor = Math.max(...validGarageDoors)
    if (maxDoor < 4400) {
      triggered.push({
        label: '双车库门洞',
        floorMult: 4800 / maxDoor,
        refMult: 5200 / maxDoor,
        triggerMult: 4400 / maxDoor,
        severe: maxDoor < 3900,
        critical: true,
      })
    }
  }

  // 7. 多房独栋/别墅与超大平层总室内面积合理下限（需含 >= 7 间主要居室，避免把干湿三分离的 2 室小公寓误当 10 房别墅放大）
  const totalIndoorM2 = indoorRooms.reduce((sum, r) => sum + r.areaMm2, 0) / 1_000_000
  const habitableCount = indoorRooms.filter((r) =>
    HABITABLE_ROOM_TYPES.has((r.areaType ?? '').trim().toLowerCase()),
  ).length
  if (indoorRooms.length >= 9 && habitableCount >= 7 && totalIndoorM2 > 0) {
    anchorsChecked++
    const avgPerRoom = totalIndoorM2 / indoorRooms.length
    if (avgPerRoom < 9.5) {
      const minExpectedM2 = indoorRooms.length * 12.2
      const refExpectedM2 = indoorRooms.length * 14.5
      triggered.push({
        label: `${indoorRooms.length}房室内总面积`,
        floorMult: Math.sqrt(minExpectedM2 / totalIndoorM2),
        refMult: Math.sqrt(refExpectedM2 / totalIndoorM2),
        triggerMult: Math.sqrt((indoorRooms.length * 9.5) / totalIndoorM2),
        severe: avgPerRoom < 7.5,
        critical: true,
      })
    } else if (indoorRooms.length >= 16 && habitableCount >= 7 && avgPerRoom < 14.5) {
      const minExpectedM2 = indoorRooms.length * 16.0
      const refExpectedM2 = indoorRooms.length * 18.2
      triggered.push({
        label: `${indoorRooms.length}房大宅室内总面积`,
        floorMult: Math.sqrt(minExpectedM2 / totalIndoorM2),
        refMult: Math.sqrt(refExpectedM2 / totalIndoorM2),
        triggerMult: Math.sqrt((indoorRooms.length * 14.5) / totalIndoorM2),
        severe: avgPerRoom < 11.5,
        critical: true,
        soloAllowed: true,
      })
    }
  }

  const hasCriticalTriggered = triggered.some((s) => s.critical)
  const severeCritical = triggered.some((s) => s.critical && s.severe && s.floorMult >= 1.35)
  const soloAllowed = triggered.some((s) => s.soloAllowed)
  const shouldTrigger = triggered.length >= 2 || severeCritical || soloAllowed
  const allowUpscale =
    shouldTrigger &&
    !(
      !hasCriticalTriggered &&
      indoorRooms.length >= 6 &&
      totalIndoorM2 >= indoorRooms.length * 14.5
    )

  if (allowUpscale) {
    const refMedian = median(triggered.map((s) => s.refMult))
    const criticalFloor = triggered
      .filter((s) => s.critical)
      .reduce((m, s) => Math.max(m, s.floorMult), 1)
    const sortedTriggers = triggered.map((s) => s.triggerMult).sort((a, b) => b - a)
    const secondTriggerClear = sortedTriggers.length >= 2 ? sortedTriggers[1]! * 1.015 : 1
    let multiplier = Math.max(refMedian, criticalFloor, secondTriggerClear)
    // 绝对物理边界上限（替代相对倍率截断以保证任何极小壳体二次调用均严格幂等）：
    // 1) 总室内面积上限 maxSaneAreaM2；2) 单间跨度绝对上限 78m（与 3D 护栏 MAX_SCALED_SPAN_MM 一致）
    if (indoorRooms.length >= 1 && totalIndoorM2 > 0) {
      const maxSaneAreaM2 = Math.max(380, indoorRooms.length * 26)
      const maxByArea = Math.sqrt(maxSaneAreaM2 / totalIndoorM2)
      multiplier = Math.min(multiplier, Math.max(criticalFloor, maxByArea))
    }
    const maxRoomSpanMm = indoorRooms.reduce((mx, r) => Math.max(mx, r.widthMm, r.heightMm), 0)
    if (maxRoomSpanMm > 0) {
      multiplier = Math.min(multiplier, 78_000 / maxRoomSpanMm)
    }
    if (Number.isFinite(multiplier) && multiplier > 1.02) {
      return {
        triggered: true,
        multiplier: Math.round(multiplier * 1000) / 1000,
        reasons: triggered.map((s) => s.label),
        anchorsChecked,
        triggeredCount: triggered.length,
      }
    }
  }

  // 8. 双向防膨胀（回缩）物理锚点自检（Issue #877）：
  // 人类建筑门洞（室内门 750–950mm、入户单门 900–1100mm）与标准卧具/厨卫构件不会随住宅档次等比放大至 1.5×–2×。
  // 仅当至少 2 项独立膨胀锚点同时命中（且必须含门洞物理硬锚点）或 >= 3 扇室内门整体严重膨胀时触发等比回缩，
  // 保证合法 180㎡–500㎡ 别墅与大平层（室内门均在 800–950mm）0 误伤，且二次调用严格幂等。
  type InflationSignal = {
    label: string
    refMult: number
    ceilMult: number
    critical: boolean
    soloAllowed?: boolean
  }
  const inflation: InflationSignal[] = []
  const hasAnyGarage = indoorRooms.some((r) => isGarageScaleRoom(r))

  // I1: 室内门洞异常膨胀（中位数 > 1050mm）
  const medInteriorDoor = validDoors.length >= 2 ? median(validDoors) : null
  const interiorDoorsConfirmedNormal =
    validDoors.length >= 2 && medInteriorDoor !== null && medInteriorDoor <= 1050
  if (medInteriorDoor !== null && medInteriorDoor > 1050) {
    const oversizedCount = validDoors.filter((w) => w > 1100).length
    inflation.push({
      label: '室内门洞过宽',
      refMult: 850 / medInteriorDoor,
      ceilMult: 950 / medInteriorDoor,
      critical: true,
      soloAllowed: validDoors.length >= 3 && oversizedCount >= 3 && medInteriorDoor >= 1220,
    })
  }

  // I2: 入户门异常膨胀（当室内门已确认处于正常区间 <= 1050mm 时，严禁凭双开入户门触发回缩，避免误伤 1400mm 子母门/双开门豪宅）
  const validEntryDoors = (opts.entryDoorWidthsMm ?? []).filter(
    (w) => Number.isFinite(w) && w > 300 && w <= 2600,
  )
  if (validEntryDoors.length > 0) {
    anchorsChecked++
    const maxEntry = Math.max(...validEntryDoors)
    const entryThreshold = validDoors.length >= 2 ? 1250 : 1450
    if (!interiorDoorsConfirmedNormal && maxEntry > entryThreshold) {
      inflation.push({
        label: '入户门过宽',
        refMult: 980 / maxEntry,
        ceilMult: 1120 / maxEntry,
        critical: true,
      })
    }
  }

  // I3: 非别墅小居室数（<= 6 主要居室且无车库）卧室明显超常规膨胀（仅作佐证，不单独触发）
  const primaryMaster =
    masterBeds.length > 0 ? masterBeds.slice().sort((a, b) => b.areaMm2 - a.areaMm2)[0]! : null
  const masterShort = primaryMaster ? Math.min(primaryMaster.widthMm, primaryMaster.heightMm) : null
  const masterAreaM2 = primaryMaster ? primaryMaster.areaMm2 / 1_000_000 : null
  const regBedMedShort =
    regularBeds.length > 0 ? median(regularBeds.map((r) => Math.min(r.widthMm, r.heightMm))) : null
  if (!hasAnyGarage && habitableCount <= 6 && indoorRooms.length <= 12) {
    const regInflated = regBedMedShort !== null && regBedMedShort > 3800
    const masterInflated =
      masterShort !== null && masterAreaM2 !== null && masterShort > 4500 && masterAreaM2 > 25
    if (regInflated || masterInflated) {
      const refMult = Math.min(
        regInflated ? 3000 / regBedMedShort! : 1,
        masterInflated ? 3600 / masterShort! : 1,
      )
      const ceilMult = Math.min(
        regInflated ? 3600 / regBedMedShort! : 1,
        masterInflated ? 4400 / masterShort! : 1,
      )
      inflation.push({
        label: '非别墅卧室超常规膨胀',
        refMult,
        ceilMult,
        critical: false,
      })
    }
  }

  // I4: 多件固定人体尺度家具（床/沙发/马桶/洗衣机）同时严重超规（仅作佐证）
  const validFurnRatios = (opts.oversizedFurnitureRatios ?? []).filter(
    (r) => Number.isFinite(r) && r > 0.25 && r < 0.88,
  )
  if (validFurnRatios.length >= 2) {
    anchorsChecked++
    const medRatio = median(validFurnRatios)
    inflation.push({
      label: '家具尺度异常膨胀',
      refMult: medRatio,
      ceilMult: Math.min(0.92, medRatio * 1.12),
      critical: false,
    })
  }

  const hasCriticalInflation = inflation.some((s) => s.critical)
  const shouldShrink =
    (inflation.length >= 2 && hasCriticalInflation) || inflation.some((s) => s.soloAllowed)

  if (shouldShrink) {
    const refMedian = median(inflation.map((s) => s.refMult))
    const criticalCeil = inflation
      .filter((s) => s.critical)
      .reduce((m, s) => Math.min(m, s.ceilMult), 1)
    let k = Math.min(refMedian, criticalCeil)

    // 反向保底护栏：保证回缩后不越过任何上调放大底线，确保二次调用严格幂等
    let minSafeK = 0.38
    if (medInteriorDoor !== null) {
      minSafeK = Math.max(minSafeK, 740 / medInteriorDoor)
    }
    if (masterShort !== null && masterAreaM2 !== null) {
      minSafeK = Math.max(
        minSafeK,
        2850 / masterShort,
        Math.sqrt(10.0 / Math.max(0.5, masterAreaM2)),
      )
    }
    if (regBedMedShort !== null) {
      minSafeK = Math.max(minSafeK, 2300 / regBedMedShort)
    }
    if (fullBaths.length >= 2) {
      const medBathShort = median(fullBaths.map((r) => Math.min(r.widthMm, r.heightMm)))
      const medBathAreaM2 = median(fullBaths.map((r) => r.areaMm2 / 1_000_000))
      if (medBathShort > 0) minSafeK = Math.max(minSafeK, 1300 / medBathShort)
      if (medBathAreaM2 > 0) minSafeK = Math.max(minSafeK, Math.sqrt(2.2 / medBathAreaM2))
    }
    if (validGarageDoors.length > 0) {
      minSafeK = Math.max(minSafeK, 4600 / Math.max(...validGarageDoors))
    }
    if (indoorRooms.length >= 9 && habitableCount >= 7 && totalIndoorM2 > 0) {
      const minPerRoom = indoorRooms.length >= 16 ? 15.0 : 10.0
      minSafeK = Math.max(minSafeK, Math.sqrt((indoorRooms.length * minPerRoom) / totalIndoorM2))
    }
    for (const room of indoorRooms) {
      if (!isGarageScaleRoom(room)) continue
      const shortSide = Math.min(room.widthMm, room.heightMm)
      const longSide = Math.max(room.widthMm, room.heightMm)
      if (isDoubleGarageMeasure(room, indoorRooms.length)) {
        minSafeK = Math.max(minSafeK, 5400 / shortSide, 5500 / longSide)
      } else {
        minSafeK = Math.max(minSafeK, 5000 / longSide, 2800 / shortSide)
      }
    }
    k = Math.max(k, minSafeK)

    if (Number.isFinite(k) && k < 0.97) {
      return {
        triggered: true,
        multiplier: Math.round(k * 1000) / 1000,
        reasons: inflation.map((s) => s.label),
        anchorsChecked,
        triggeredCount: inflation.length,
      }
    }
  }

  return {
    triggered: false,
    multiplier: 1,
    reasons: [],
    anchorsChecked,
    triggeredCount: triggered.length,
  }
}

/**
 * 综合 AI 图面估算尺寸（mm）、项目面积线索、建筑本体房间集合与物理常识锚点，推算带护栏的初始 `mmPerUnit`。
 * - 严格钳制在户型最大跨度 5m–65m 与 mmPerUnit ∈ [4.5, 65] 内；
 * - 带大片草坪/泳池/车道的图纸不再拿整张画布外框按普通公寓硬除，而是按室内建筑本体房间及物理锚点校正；
 * - 仅用于 `scaleSource === 'auto'`，100% 尊重用户手动标定 `scaleSource === 'manual'`。
 */
export function computeAutoSheetScale(opts: {
  sheetWidth: number
  sheetHeight: number
  contentBounds?: [number, number, number, number] | null
  estimatedWidthMm?: number | null
  estimatedHeightMm?: number | null
  estimatedAreaM2?: number | null
  projectAreaM2?: number | null
  planDimensions?: PlanDimensionsHint | null
  roomsCount?: number
  rooms?: ReadonlyArray<ScaleRoomAnchor>
  basis?: string | null
}): AutoSheetScale | null {
  const sw = opts.sheetWidth > 0 ? opts.sheetWidth : SHEET.width
  const sh = opts.sheetHeight > 0 ? opts.sheetHeight : SHEET.height
  const pad = Math.min(sw, sh) * SHEET.padding
  const [bx0, by0, bx1, by1] =
    opts.contentBounds &&
    opts.contentBounds.length === 4 &&
    opts.contentBounds[2] > opts.contentBounds[0] + 0.1 &&
    opts.contentBounds[3] > opts.contentBounds[1] + 0.1
      ? opts.contentBounds
      : [pad / sw, pad / sh, 1 - pad / sw, 1 - pad / sh]

  const contentW = Math.max(80, sw * (bx1 - bx0))
  const contentH = Math.max(80, sh * (by1 - by0))
  const longContent = Math.max(contentW, contentH)

  // 提取室内建筑本体房间几何（剔除草坪/泳池/车道/露台等室外留白）
  const measuredRooms: Array<{
    anchor: ScaleRoomAnchor
    widthUnits: number
    heightUnits: number
    areaUnits2: number
    outdoor: boolean
  }> = []
  for (const room of opts.rooms ?? []) {
    const m = measureScaleRoomAnchor(room, sw, sh)
    if (!m) continue
    measuredRooms.push({
      anchor: room,
      ...m,
      outdoor: isOutdoorScaleRoom(room),
    })
  }
  const indoorMeasured = measuredRooms.filter((r) => !r.outdoor)
  const indoorAreaUnits2 = indoorMeasured.reduce((sum, r) => sum + r.areaUnits2, 0)
  // 建筑室内房间净面积之和 ≈ 建筑面积的 85%（墙体约占 15%），即毛建筑面积 ≈ 室内面积之和 × 1.15
  const grossBuildingUnits2 = indoorAreaUnits2 > 0 ? indoorAreaUnits2 * 1.15 : 0
  const canvasAreaUnits2 = contentW * contentH
  const hasLargeExteriorYard =
    indoorMeasured.length >= 2 &&
    grossBuildingUnits2 > 0 &&
    grossBuildingUnits2 < canvasAreaUnits2 * 0.72

  const validDim = (v: number | null | undefined) =>
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= AUTO_SCALE_BOUNDS.minSpanMm * 0.55 &&
    v <= AUTO_SCALE_BOUNDS.maxSpanMm

  const orientedHint = opts.planDimensions
    ? orientPlanDimensions(opts.planDimensions, contentW / Math.max(1, contentH))
    : null
  const estW = validDim(opts.estimatedWidthMm)
    ? opts.estimatedWidthMm!
    : validDim(orientedHint?.widthMm)
      ? orientedHint!.widthMm
      : null
  const estH = validDim(opts.estimatedHeightMm)
    ? opts.estimatedHeightMm!
    : validDim(orientedHint?.heightMm)
      ? orientedHint!.heightMm
      : null

  let mmFromDims: number | null = null
  if (estW && estH) {
    const mw = estW / contentW
    const mh = estH / contentH
    const ratio = mw / Math.max(1e-6, mh)
    // 宽高比例基本自洽时取几何平均，偏差较大时以长边为主
    mmFromDims =
      ratio >= 0.65 && ratio <= 1.55 ? Math.sqrt(mw * mh) : contentH >= contentW ? mh : mw
  } else if (estW) {
    mmFromDims = estW / contentW
  } else if (estH) {
    mmFromDims = estH / contentH
  }

  const validArea = (v: number | null | undefined) =>
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= AUTO_SCALE_BOUNDS.minAreaM2 &&
    v <= AUTO_SCALE_BOUNDS.maxAreaM2
  const areaM2 = validArea(opts.projectAreaM2)
    ? opts.projectAreaM2!
    : validArea(opts.planDimensions?.areaM2)
      ? opts.planDimensions!.areaM2
      : validArea(opts.estimatedAreaM2)
        ? opts.estimatedAreaM2!
        : null

  // 带大片庭院/泳池留白时按室内建筑本体面积反推，不再用含大草坪的整张画布硬除
  const effectiveAreaDenom = hasLargeExteriorYard ? grossBuildingUnits2 : canvasAreaUnits2 / 1.22
  const mmFromArea = areaM2 ? Math.sqrt((areaM2 * 1_000_000) / effectiveAreaDenom) : null

  let rawMm: number | null = null
  let basis = opts.basis?.trim() || ''

  if (mmFromDims !== null && mmFromArea !== null) {
    const ratio = mmFromDims / Math.max(1e-6, mmFromArea)
    if (ratio >= 0.68 && ratio <= 1.48) {
      rawMm = mmFromDims * 0.65 + mmFromArea * 0.35
      if (!basis) basis = '图面尺寸与面积联合估算'
    } else {
      // AI 尺寸与项目/图面面积明显背离时向面积约束收敛
      rawMm = clamp(mmFromDims, mmFromArea * 0.72, mmFromArea * 1.38)
      if (!basis) basis = '按建筑面积边界校核估算'
    }
  } else if (mmFromDims !== null) {
    rawMm = mmFromDims
    if (!basis) basis = '按图面尺寸标注与建筑构件估算'
  } else if (mmFromArea !== null) {
    rawMm = mmFromArea
    if (!basis) basis = `按户型面积约 ${Math.round(areaM2!)}㎡ 估算`
  } else {
    const effectiveRoomsCount =
      indoorMeasured.length >= 3
        ? indoorMeasured.length
        : typeof opts.roomsCount === 'number'
          ? opts.roomsCount
          : 0
    if (effectiveRoomsCount >= 3) {
      // 兜底：无图面尺寸也无面积时，按室内功能空间数与建筑本体占图面积保守估算
      const heuristicArea = clamp(effectiveRoomsCount * 16.5, 65, 560)
      rawMm = Math.sqrt((heuristicArea * 1_000_000) / effectiveAreaDenom)
      basis = `按 ${effectiveRoomsCount} 个功能空间保守估算`
    }
  }

  if (rawMm === null || !Number.isFinite(rawMm) || rawMm <= 0) return null

  // 建筑本体物理常识锚点自校验：若当前估算使双车库/主卧/卧室/卫生间/多房总面积同时明显缩水，按稳健中位数等比放大
  let physicsAdjusted = false
  let physicsMultiplier = 1
  if (measuredRooms.length > 0) {
    const correction = computePhysicalScaleCorrection({
      rooms: measuredRooms.map((r) => ({
        name: r.anchor.name,
        areaType: r.anchor.areaType,
        widthMm: r.widthUnits * rawMm!,
        heightMm: r.heightUnits * rawMm!,
        areaMm2: r.areaUnits2 * rawMm! * rawMm!,
        carCount: r.anchor.carCount,
      })),
    })
    if (correction.triggered && correction.multiplier > 1.02) {
      rawMm = rawMm * correction.multiplier
      physicsAdjusted = true
      physicsMultiplier = correction.multiplier
      basis = `物理锚点校正(${correction.reasons.slice(0, 2).join('/')})`
    }
  }

  const minBySpan = AUTO_SCALE_BOUNDS.minSpanMm / longContent
  const maxBySpan = AUTO_SCALE_BOUNDS.maxSpanMm / longContent
  const clampedMm = clamp(
    rawMm,
    Math.max(AUTO_SCALE_BOUNDS.minMmPerUnit, minBySpan),
    Math.min(AUTO_SCALE_BOUNDS.maxMmPerUnit, maxBySpan),
  )
  const mmPerUnit = Math.round(clampedMm * 100) / 100

  return {
    mmPerUnit,
    scaleSource: 'auto',
    estimatedWidthMm: Math.round(contentW * mmPerUnit),
    estimatedHeightMm: Math.round(contentH * mmPerUnit),
    basis: basis.slice(0, 48),
    ...(physicsAdjusted ? { physicsAdjusted: true, physicsMultiplier } : {}),
  }
}

/** 从视觉 AI 输出 JSON 中提取 scaleEstimate 字段（容错 mm / m / 面积等多种写法） */
export function parseRawVisionScaleEstimate(raw: unknown): {
  estimatedWidthMm: number | null
  estimatedHeightMm: number | null
  estimatedAreaM2: number | null
  basis: string | null
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { estimatedWidthMm: null, estimatedHeightMm: null, estimatedAreaM2: null, basis: null }
  }
  const rec = raw as Record<string, unknown>
  const toMm = (mmVal: unknown, mVal: unknown): number | null => {
    const nMm = Number(mmVal)
    if (Number.isFinite(nMm) && nMm > 0) return nMm >= 300 ? nMm : nMm * 1000
    const nM = Number(mVal)
    if (Number.isFinite(nM) && nM > 0) return nM >= 300 ? nM : nM * 1000
    return null
  }
  const estimatedWidthMm = toMm(
    rec.widthMm ?? rec.planWidthMm ?? rec.totalWidthMm,
    rec.widthM ?? rec.planWidthM,
  )
  const estimatedHeightMm = toMm(
    rec.heightMm ?? rec.planHeightMm ?? rec.totalHeightMm,
    rec.heightM ?? rec.planHeightM,
  )
  const rawArea = Number(rec.areaM2 ?? rec.estimatedAreaM2 ?? rec.area)
  const estimatedAreaM2 = Number.isFinite(rawArea) && rawArea > 0 ? rawArea : null
  const basis =
    typeof rec.basis === 'string' && rec.basis.trim() ? rec.basis.trim().slice(0, 48) : null
  return { estimatedWidthMm, estimatedHeightMm, estimatedAreaM2, basis }
}

export type ArchScaleSummary = {
  scale: number
  paper: PaperId
  orientation: SheetOrientation
  orientationLabel: string
  ratioText: string
  source: ScaleSource
  sourceLabel: string
  /** 底部状态栏短标签，如「1:150 · 自动估算」或「1:50 · 已标定」 */
  statusText: string
  /** 左下比例尺说明，如「A3 竖版 1:150 · 自动估算」 */
  scaleBarText: string
}

/** 计算当前图纸的标准建筑比例与状态文案（自动匹配横/竖版纸张与 1:20 / 1:50 / 1:100 / 1:150 / 1:200）。 */
export function resolveArchScaleSummary(opts: {
  sheetW: number
  sheetH: number
  mmPerUnit: number
  scaleSource?: ScaleSource | null
  paper?: PaperId
}): ArchScaleSummary {
  const paper = opts.paper ?? 'A3'
  const orientation: SheetOrientation = opts.sheetH > opts.sheetW ? 'portrait' : 'landscape'
  const orientationLabel = orientation === 'portrait' ? '竖版' : '横版'
  const scale =
    fittingScale(
      opts.sheetW,
      opts.sheetH,
      opts.mmPerUnit,
      paper,
      12,
      { w: 0, h: 0 },
      orientation,
    ) ?? 200
  const source: ScaleSource = opts.scaleSource === 'auto' ? 'auto' : 'manual'
  const sourceLabel = source === 'auto' ? '自动估算' : '已标定'
  const ratioText = `1:${scale}`
  return {
    scale,
    paper,
    orientation,
    orientationLabel,
    ratioText,
    source,
    sourceLabel,
    statusText: `${ratioText} · ${sourceLabel}`,
    scaleBarText: `${paper} ${orientationLabel} ${ratioText} · ${sourceLabel}`,
  }
}

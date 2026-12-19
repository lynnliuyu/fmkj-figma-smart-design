/**
 * 8 图层施工 CAD（R2010 / AC1024 UTF-8 .dxf）纯 TS 导出引擎（Issue #770）。
 *
 * 设计红线：
 * - 严格零 DOM / React / Three / Next 依赖；
 * - 直接复用 `extractValidPointMapPoints`（经 `extractValidSceneData`）与 `wiringSpecOf`；
 * - 生成 R2010（AC1024）UTF-8 标准 DXF，含 8 个中文专业施工图层、数学向上 `+Y` 真实毫米坐标、
 *   房间多段线、矢量设备符号与代号文字、开关→灯具回路示意线、比例尺与图框图例，
 *   可被 `@mlightcad/cad-simple-viewer` 与主流 CAD 软件 0 报错直接解析。
 */
import { wiringSpecOf } from '@/app/(frontend)/print/_components/wiring-spec'
import { normalizeDeviceType, SWITCH_TYPES, WEAK_HUB_TYPES } from '@/lib/device-groups'
import { categoryOfType, deviceTypeOf } from '@/lib/device-types'
import { polygonCentroid } from '@/lib/point-map-audit-geometry'
import {
  areaOutline,
  areaSize,
  type AreaInfo,
  type PointInfo,
  type SheetInfo,
  type StoredScene,
} from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'

import {
  computeWiringBom,
  extractValidSceneData,
  resolveSheetMmPerUnit,
  type CalibrationStatus,
  type RoomWiringBom,
  type WiringBomInput,
  type WiringBomSummary,
} from './dxf-construction-bom'
import {
  allocateR2010SkeletonHandles,
  DxfHandleAllocator,
  serializeR2010DxfDocument,
  type DxfR2010SkeletonHandles,
} from './dxf-r2010-skeleton'

export {
  computeWiringBom,
  type CalibrationStatus,
  type RoomWiringBom,
  type WiringBomInput,
  type WiringBomSummary,
}

/** R3 资源安全上限：防恶意/异常图纸比例或海量实体拖死单线程。 */
export const MAX_DXF_SHEET_DIM_MM = 200_000
export const MAX_DXF_GRID_LINES_PER_AXIS = 60
export const MAX_DXF_ENTITIES = 50_000

export class DxfExportLimitError extends Error {
  readonly status = 422
  constructor(message: string) {
    super(message)
    this.name = 'DxfExportLimitError'
  }
}

export type ConstructionCadLayerName =
  | '01_参考网格（非结构轴线）'
  | '02_房间分区标注'
  | '03_智能开关中控'
  | '04_强电插座窗帘'
  | '05_受控照明点位'
  | '06_弱电AP传感安防'
  | '07_布线回路示意'
  | '08_图框与设备图例'

export type ConstructionCadLayerSpec = {
  name: ConstructionCadLayerName
  aci: number
  hex: string
  linetype: 'CONTINUOUS' | 'DASHED'
  description: string
}

export const CONSTRUCTION_CAD_LAYERS: readonly ConstructionCadLayerSpec[] = [
  {
    name: '01_参考网格（非结构轴线）',
    aci: 8,
    hex: '#808080',
    linetype: 'CONTINUOUS',
    description: '图纸范围框与等距参考网格（非建筑结构轴线）',
  },
  {
    name: '02_房间分区标注',
    aci: 9,
    hex: '#a3a3a3',
    linetype: 'CONTINUOUS',
    description: '房间分区多段线轮廓与名称',
  },
  {
    name: '03_智能开关中控',
    aci: 5,
    hex: '#2563eb',
    linetype: 'CONTINUOUS',
    description: '零火智能开关与中控屏点位',
  },
  {
    name: '04_强电插座窗帘',
    aci: 30,
    hex: '#ea580c',
    linetype: 'CONTINUOUS',
    description: '强电插座、电动窗帘与空调供电',
  },
  {
    name: '05_受控照明点位',
    aci: 2,
    hex: '#ca8a04',
    linetype: 'CONTINUOUS',
    description: '筒灯、射灯、轨道灯、灯带等照明',
  },
  {
    name: '06_弱电AP传感安防',
    aci: 3,
    hex: '#16a34a',
    linetype: 'CONTINUOUS',
    description: 'Cat6A 网线 AP、网关、雷达与安防',
  },
  {
    name: '07_布线回路示意',
    aci: 6,
    hex: '#c026d3',
    linetype: 'DASHED',
    description: '开关控灯回路与弱电汇聚示意线',
  },
  {
    name: '08_图框与设备图例',
    aci: 7,
    hex: '#18181b',
    linetype: 'CONTINUOUS',
    description: '施工图框、比例尺、图例与 BOM 摘要',
  },
] as const

export type ConstructionDxfInput = {
  projectName?: string | null
  community?: string | null
  address?: string | null
  platform?: string | null
  scene: Partial<StoredScene> | null | undefined
  /** 可选：显式指定像素比例（px / 米），优先级高于图纸自带 mmPerUnit */
  scalePxPerMeter?: number | null
  /** 可选：仅导出指定楼层图纸（未传时导出全部楼层或主图纸） */
  sheetId?: string | null
  /** 可选：图框日期文本（默认当日 YYYY-MM-DD） */
  dateLabel?: string | null
}

export type ConstructionDxfResult = {
  dxf: string
  bytes: Uint8Array
  fileName: string
  layers: readonly ConstructionCadLayerSpec[]
  entityCount: number
  validPointCount: number
  calibrated: boolean
  calibrationStatus: CalibrationStatus
  scaleLabel: string
  bom: WiringBomSummary
}

/** 结合 `wiringSpecOf` 与设备品类将点位映射到对应的专业施工 CAD 图层。 */
export function constructionLayerForDevice(deviceType: string): ConstructionCadLayerName {
  const dt = normalizeDeviceType(deviceType)
  const spec = wiringSpecOf(dt)
  const cat = categoryOfType(dt)?.slug
  if (spec.category === 'zero-live') return '03_智能开关中控'
  if (spec.category === 'lighting') return '05_受控照明点位'
  if (spec.category === 'network' || cat === 'sensor' || cat === 'lock' || cat === 'security') {
    return '06_弱电AP传感安防'
  }
  if (spec.category === 'power-220v') return '04_强电插座窗帘'
  if (cat === 'gateway') return '06_弱电AP传感安防'
  return '04_强电插座窗帘'
}

/** G10：清洗控制字符、转义 AutoCAD `%%` 控制码并限制 255 字符上限。 */
function sanitizeDxfText(raw: string, maxLen = 255): string {
  const clean = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/%%/g, '% %')
    .trim()
  return clean.length > maxLen ? `${clean.slice(0, Math.max(1, maxLen - 1))}…` : clean
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|'()]/g, '_')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
  return cleaned || '智能家居施工图'
}

function shanghaiTodayLabel(): string {
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

/** Y9：按 CJK=1.0h、ASCII=0.58h 估算 CAD 文本真实渲染宽度，防 $EXTMAX 与居中裁切。 */
function estimateDxfTextWidth(text: string, height: number): number {
  let units = 0
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0x7f ? 1.0 : 0.58
  }
  return units * height
}

/** Y9：将过长标题/地址按栏宽自动折行（最多 maxLines 行，末行超长加省略号）。 */
function wrapDxfText(text: string, height: number, maxWidthMm: number, maxLines = 2): string[] {
  const safe = sanitizeDxfText(text)
  if (!safe) return []
  if (estimateDxfTextWidth(safe, height) <= maxWidthMm) return [safe]
  const lines: string[] = []
  let current = ''
  let currentW = 0
  const chars = [...safe]
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!
    const cw = (ch.charCodeAt(0) > 0x7f ? 1.0 : 0.58) * height
    if (currentW + cw > maxWidthMm && current.length > 0) {
      if (lines.length === maxLines - 1) {
        const trimmed = current.length > 1 ? current.slice(0, -1) : current
        lines.push(`${trimmed}…`)
        return lines
      }
      lines.push(current)
      current = ch
      currentW = cw
    } else {
      current += ch
      currentW += cw
    }
  }
  if (current) lines.push(current)
  return lines
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const rounded = Math.round(n * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/** 轻量 R2010 DXF 实体累积器：分配唯一句柄、写入完整 `100` 子类标记，并维护外接框。 */
class DxfEntityBuilder {
  readonly alloc = new DxfHandleAllocator()
  readonly handles: DxfR2010SkeletonHandles = allocateR2010SkeletonHandles(this.alloc)
  readonly lines: string[] = []
  entityCount = 0
  minX = Infinity
  minY = Infinity
  maxX = -Infinity
  maxY = -Infinity

  private track(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (x < this.minX) this.minX = x
    if (y < this.minY) this.minY = y
    if (x > this.maxX) this.maxX = x
    if (y > this.maxY) this.maxY = y
  }

  private pushPairs(pairs: ReadonlyArray<readonly [number, string | number]>) {
    for (const [code, val] of pairs) {
      this.lines.push(String(code), typeof val === 'number' ? fmtNum(val) : val)
    }
  }

  private beginEntity(
    entityType: 'LINE' | 'CIRCLE' | 'LWPOLYLINE' | 'TEXT',
    layer: ConstructionCadLayerName,
    linetype?: 'CONTINUOUS' | 'DASHED',
  ) {
    if (this.entityCount >= MAX_DXF_ENTITIES) {
      throw new DxfExportLimitError(
        `施工 CAD 实体数量超过安全上限（${MAX_DXF_ENTITIES}），请拆分楼层或检查异常图纸尺寸`,
      )
    }
    this.entityCount++
    const ltName = linetype === 'DASHED' ? 'DASHED' : linetype === 'CONTINUOUS' ? 'Continuous' : ''
    this.pushPairs([
      [0, entityType],
      [5, this.alloc.next()],
      [330, this.handles.modelBlockRecord],
      [100, 'AcDbEntity'],
      [8, layer],
      ...(ltName ? ([[6, ltName]] as const) : []),
    ])
  }

  addLine(
    layer: ConstructionCadLayerName,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    linetype?: 'CONTINUOUS' | 'DASHED',
  ) {
    if (![x1, y1, x2, y2].every(Number.isFinite)) return
    this.track(x1, y1)
    this.track(x2, y2)
    this.beginEntity('LINE', layer, linetype)
    this.pushPairs([
      [100, 'AcDbLine'],
      [10, x1],
      [20, y1],
      [30, 0],
      [11, x2],
      [21, y2],
      [31, 0],
    ])
  }

  addCircle(layer: ConstructionCadLayerName, cx: number, cy: number, radius: number) {
    if (![cx, cy, radius].every(Number.isFinite)) return
    const r = Math.max(10, radius)
    this.track(cx - r, cy - r)
    this.track(cx + r, cy + r)
    this.beginEntity('CIRCLE', layer)
    this.pushPairs([
      [100, 'AcDbCircle'],
      [10, cx],
      [20, cy],
      [30, 0],
      [40, r],
    ])
  }

  addPolyline(
    layer: ConstructionCadLayerName,
    pts: ReadonlyArray<readonly [number, number]>,
    closed: boolean,
    linetype?: 'CONTINUOUS' | 'DASHED',
  ) {
    const validPts = pts.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
    if (validPts.length < 2) return
    for (const [x, y] of validPts) this.track(x, y)
    this.beginEntity('LWPOLYLINE', layer, linetype)
    this.pushPairs([
      [100, 'AcDbPolyline'],
      [90, validPts.length],
      [70, closed ? 1 : 0],
      [43, 0],
    ])
    for (const [x, y] of validPts) {
      this.pushPairs([
        [10, x],
        [20, y],
      ])
    }
  }

  addRect(
    layer: ConstructionCadLayerName,
    x: number,
    y: number,
    w: number,
    h: number,
    linetype?: 'CONTINUOUS' | 'DASHED',
  ) {
    if (![x, y, w, h].every(Number.isFinite)) return
    this.addPolyline(
      layer,
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      true,
      linetype,
    )
  }

  addText(layer: ConstructionCadLayerName, x: number, y: number, height: number, text: string) {
    if (![x, y, height].every(Number.isFinite)) return
    const safe = sanitizeDxfText(text)
    if (!safe) return
    const h = Math.max(40, height)
    this.track(x, y)
    this.track(x + estimateDxfTextWidth(safe, h), y + h)
    this.beginEntity('TEXT', layer)
    // AutoCAD R2000+/R2010 规范要求 TEXT 实体尾部附第二条 AcDbText 子类标记
    this.pushPairs([
      [100, 'AcDbText'],
      [10, x],
      [20, y],
      [30, 0],
      [40, h],
      [1, safe],
      [7, 'Standard'],
      [100, 'AcDbText'],
    ])
  }
}

/** 按设备品类绘制清晰可辨的 CAD 矢量符号（圆/方框/十字/双框/折线灯带）。 */
function drawDeviceSymbol(
  b: DxfEntityBuilder,
  layer: ConstructionCadLayerName,
  dt: string,
  x: number,
  y: number,
  r: number,
  stripMm?: ReadonlyArray<readonly [number, number]>,
) {
  if (dt === 'light-strip' && stripMm && stripMm.length >= 2) {
    b.addPolyline(layer, stripMm, false)
    b.addCircle(layer, x, y, r * 0.45)
    return
  }
  const cat = categoryOfType(dt)?.slug
  if (dt === 'touch-panel') {
    b.addRect(layer, x - r * 1.15, y - r * 0.85, r * 2.3, r * 1.7)
    b.addRect(layer, x - r * 0.8, y - r * 0.55, r * 1.6, r * 1.1)
  } else if (SWITCH_TYPES.has(dt)) {
    b.addRect(layer, x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7)
    b.addLine(layer, x - r * 0.6, y - r * 0.6, x + r * 0.6, y + r * 0.6)
  } else if (dt === 'curtain-track') {
    b.addLine(layer, x - r * 1.5, y + r * 0.35, x + r * 1.5, y + r * 0.35)
    b.addLine(layer, x - r * 1.5, y - r * 0.35, x + r * 1.5, y - r * 0.35)
    b.addCircle(layer, x - r * 1.2, y, r * 0.3)
    b.addCircle(layer, x + r * 1.2, y, r * 0.3)
  } else if (cat === 'lighting') {
    b.addCircle(layer, x, y, r)
    b.addLine(layer, x - r * 0.7, y - r * 0.7, x + r * 0.7, y + r * 0.7)
    b.addLine(layer, x - r * 0.7, y + r * 0.7, x + r * 0.7, y - r * 0.7)
  } else if (cat === 'socket') {
    b.addCircle(layer, x, y, r * 0.85)
    b.addLine(layer, x, y - r * 0.85, x, y + r * 0.85)
  } else if (cat === 'network' || cat === 'gateway') {
    b.addPolyline(
      layer,
      [
        [x, y + r],
        [x + r, y],
        [x, y - r],
        [x - r, y],
      ],
      true,
    )
    b.addCircle(layer, x, y, r * 0.35)
  } else {
    b.addCircle(layer, x, y, r * 0.85)
    b.addCircle(layer, x, y, r * 0.32)
  }
}

function drawFloorSheet(opts: {
  b: DxfEntityBuilder
  sheet: SheetInfo | null
  sheetIndex: number
  offsetXMm: number
  areas: readonly AreaInfo[]
  points: readonly PointInfo[]
  mmPerUnit: number
}) {
  const { b, sheet, sheetIndex, offsetXMm, areas, points, mmPerUnit } = opts
  const sx0 = sheet?.x ?? 0
  const sy0 = sheet?.y ?? 0
  const sw =
    sheet?.width && Number.isFinite(sheet.width) && sheet.width > 0 ? sheet.width : SHEET.width
  const sh =
    sheet?.height && Number.isFinite(sheet.height) && sheet.height > 0 ? sheet.height : SHEET.height
  const rawWidthMm = Math.round(sw * mmPerUnit)
  const rawHeightMm = Math.round(sh * mmPerUnit)
  if (rawWidthMm > MAX_DXF_SHEET_DIM_MM || rawHeightMm > MAX_DXF_SHEET_DIM_MM) {
    throw new DxfExportLimitError(
      `图纸换算尺寸（${rawWidthMm}×${rawHeightMm}mm）超出安全上限（${MAX_DXF_SHEET_DIM_MM}mm），请重新核对比例尺`,
    )
  }
  const widthMm = Math.max(1000, rawWidthMm)
  const heightMm = Math.max(1000, rawHeightMm)

  // 2D 像素坐标 -> CAD 毫米坐标（数学向上 +Y）
  const toCadX = (x: number) => offsetXMm + (x - sx0) * mmPerUnit
  const toCadY = (y: number) => (sy0 + sh - y) * mmPerUnit

  // Layer 01（Y12 / R3）：图纸外框与受上限保护的等距参考网格（不画假结构轴号圈，避免施工误引）
  b.addRect('01_参考网格（非结构轴线）', offsetXMm, 0, widthMm, heightMm)
  const baseGridStep = widthMm >= 16000 ? 3000 : 2000
  const gridStepX = Math.max(baseGridStep, Math.ceil(widthMm / MAX_DXF_GRID_LINES_PER_AXIS))
  const gridStepY = Math.max(baseGridStep, Math.ceil(heightMm / MAX_DXF_GRID_LINES_PER_AXIS))
  for (let gx = gridStepX; gx < widthMm; gx += gridStepX) {
    b.addLine('01_参考网格（非结构轴线）', offsetXMm + gx, 0, offsetXMm + gx, heightMm, 'DASHED')
  }
  for (let gy = gridStepY; gy < heightMm; gy += gridStepY) {
    b.addLine('01_参考网格（非结构轴线）', offsetXMm, gy, offsetXMm + widthMm, gy, 'DASHED')
  }
  if (sheet?.name) {
    b.addText(
      '01_参考网格（非结构轴线）',
      offsetXMm,
      heightMm + 320,
      240,
      `${sheetIndex + 1}F · ${sheet.name}`,
    )
  }

  // Layer 02（Y9）：房间分区多段线与基于多边形形心（polygonCentroid）的居中名称标注
  const placedLabelBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  for (const area of areas) {
    if (![area.x, area.y, area.width, area.height].every(Number.isFinite)) continue
    const polyMm: Array<[number, number]> = areaOutline(area)
      .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
      .map(([x, y]) => [toCadX(x), toCadY(y)])
    if (polyMm.length < 2) continue
    b.addPolyline('02_房间分区标注', polyMm, true)
    const [cx, cy] =
      polyMm.length >= 3
        ? polygonCentroid(polyMm)
        : [toCadX(area.x + area.width * 0.5), toCadY(area.y + area.height * 0.5)]
    const rawArea = areaSize(area)
    const areaSqm =
      Number.isFinite(rawArea) && rawArea > 0 ? (rawArea * mmPerUnit * mmPerUnit) / 1_000_000 : 0
    const label = areaSqm >= 1 ? `${area.name} (${areaSqm.toFixed(1)}㎡)` : area.name
    const labelW = estimateDxfTextWidth(label, 180)
    const labelX = cx - labelW * 0.5
    const labelY = cy - 90
    b.addText('02_房间分区标注', labelX, labelY, 180, label)
    placedLabelBoxes.push({ x1: labelX, y1: labelY, x2: labelX + labelW, y2: labelY + 180 })
  }

  // Layer 03–06（Y9）：智能设备点位矢量符号与多方向避让代号/名称文字（避开他点符号与已有文字）
  const symbolRadius = Math.max(95, Math.min(150, Math.round(widthMm * 0.0085)))
  const textHeight = Math.max(120, Math.min(180, Math.round(symbolRadius * 1.2)))
  const cadCoords = new Map<string, [number, number]>()
  const symbolBoxes: Array<{ id: string; x1: number; y1: number; x2: number; y2: number }> = []
  const switches: PointInfo[] = []
  const lights: PointInfo[] = []
  const networkNodes: PointInfo[] = []
  let weakHub: PointInfo | null = null

  for (const pt of points) {
    if (!Number.isFinite(pt.cx) || !Number.isFinite(pt.cy)) continue
    const cx = toCadX(pt.cx)
    const cy = toCadY(pt.cy)
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue
    cadCoords.set(pt.id, [cx, cy])
    symbolBoxes.push({
      id: pt.id,
      x1: cx - symbolRadius,
      y1: cy - symbolRadius,
      x2: cx + symbolRadius,
      y2: cy + symbolRadius,
    })
  }

  for (const pt of points) {
    const pos = cadCoords.get(pt.id)
    if (!pos) continue
    const [cx, cy] = pos
    const dt = normalizeDeviceType(pt.deviceType)
    const layer = constructionLayerForDevice(dt)

    const stripMm =
      dt === 'light-strip' && pt.stripPath && pt.stripPath.length >= 2
        ? pt.stripPath
            .filter(([rx, ry]) => Number.isFinite(rx) && Number.isFinite(ry))
            .map(([rx, ry]) => [toCadX(sx0 + rx * sw), toCadY(sy0 + ry * sh)] as const)
        : undefined
    drawDeviceSymbol(b, layer, dt, cx, cy, symbolRadius, stripMm)
    const typeName = deviceTypeOf(dt)?.name ?? '设备'
    const tag = pt.code ? `${pt.code} ${typeName}` : typeName
    const tagW = estimateDxfTextWidth(tag, textHeight)
    const padX = symbolRadius * 1.25
    const candidates: Array<[number, number]> = [
      [cx + padX, cy - textHeight * 0.35],
      [cx - padX - tagW, cy - textHeight * 0.35],
      [cx + padX, cy + symbolRadius * 1.15],
      [cx + padX, cy - symbolRadius * 1.15 - textHeight],
      [cx - padX - tagW, cy + symbolRadius * 1.15],
      [cx - padX - tagW, cy - symbolRadius * 1.15 - textHeight],
      [cx - tagW * 0.5, cy + symbolRadius * 1.3],
      [cx - tagW * 0.5, cy - symbolRadius * 1.3 - textHeight],
    ]
    let chosenPos = candidates[0]!
    let bestScore = Infinity
    for (const [lx, ly] of candidates) {
      const box = { x1: lx, y1: ly, x2: lx + tagW, y2: ly + textHeight }
      let score = 0
      for (const prev of placedLabelBoxes) {
        if (
          box.x1 < prev.x2 + 40 &&
          box.x2 + 40 > prev.x1 &&
          box.y1 < prev.y2 + 30 &&
          box.y2 + 30 > prev.y1
        ) {
          score += 10
        }
      }
      for (const sym of symbolBoxes) {
        if (sym.id === pt.id) continue
        if (box.x1 < sym.x2 && box.x2 > sym.x1 && box.y1 < sym.y2 && box.y2 > sym.y1) {
          score += 3
        }
      }
      if (score < bestScore) {
        bestScore = score
        chosenPos = [lx, ly]
        if (score === 0) break
      }
    }
    placedLabelBoxes.push({
      x1: chosenPos[0],
      y1: chosenPos[1],
      x2: chosenPos[0] + tagW,
      y2: chosenPos[1] + textHeight,
    })
    b.addText(layer, chosenPos[0], chosenPos[1], textHeight, tag)

    if (SWITCH_TYPES.has(dt)) switches.push(pt)
    if (categoryOfType(dt)?.slug === 'lighting') lights.push(pt)
    if (wiringSpecOf(dt).category === 'network') {
      if (WEAK_HUB_TYPES.has(dt) && !weakHub) weakHub = pt
      else networkNodes.push(pt)
    }
  }

  // Layer 07：布线回路示意（开关 -> 同房间/最近受控灯具，以及弱电箱 -> AP/网关星型虚线）
  for (const light of lights) {
    const lPos = cadCoords.get(light.id)
    if (!lPos) continue
    let bestSw: PointInfo | null = null
    let bestD = Infinity
    for (const sw of switches) {
      if (light.areaId && sw.areaId && light.areaId !== sw.areaId) continue
      const sPos = cadCoords.get(sw.id)
      if (!sPos) continue
      const d = Math.hypot(lPos[0] - sPos[0], lPos[1] - sPos[1])
      if (d < bestD) {
        bestD = d
        bestSw = sw
      }
    }
    if (!bestSw) {
      for (const sw of switches) {
        const sPos = cadCoords.get(sw.id)
        if (!sPos) continue
        const d = Math.hypot(lPos[0] - sPos[0], lPos[1] - sPos[1])
        if (d <= 4500 && d < bestD) {
          bestD = d
          bestSw = sw
        }
      }
    }
    if (bestSw) {
      const sPos = cadCoords.get(bestSw.id)!
      b.addLine('07_布线回路示意', sPos[0], sPos[1], lPos[0], lPos[1], 'DASHED')
    }
  }

  if (weakHub) {
    const hPos = cadCoords.get(weakHub.id)!
    for (const node of networkNodes) {
      const nPos = cadCoords.get(node.id)
      if (!nPos) continue
      // 正交 L 型弱电主干示意线
      b.addPolyline('07_布线回路示意', [hPos, [nPos[0], hPos[1]], nPos], false, 'DASHED')
    }
  }

  return { widthMm, heightMm }
}

function drawTitleBlockAndLegend(opts: {
  b: DxfEntityBuilder
  drawWidthMm: number
  drawHeightMm: number
  projectName: string
  metaLine: string
  scaleLabel: string
  dateLabel: string
  bom: WiringBomSummary
}) {
  const { b, drawWidthMm, drawHeightMm, projectName, metaLine, scaleLabel, dateLabel, bom } = opts
  const pad = 900
  const legendW = 4600
  const frameX = -pad
  const frameY = -pad
  const frameW = drawWidthMm + pad * 2 + legendW + 500
  const frameH = Math.max(drawHeightMm + pad * 2 + 500, 8600)

  // 外图框 + 内双线施工图框
  b.addRect('08_图框与设备图例', frameX, frameY, frameW, frameH)
  b.addRect('08_图框与设备图例', frameX + 180, frameY + 180, frameW - 360, frameH - 360)

  // 右侧图例与标题栏面板
  const lx = drawWidthMm + pad + 320
  const lw = legendW
  const topY = frameY + frameH - 320
  b.addRect('08_图框与设备图例', lx, frameY + 180, lw, frameH - 360)

  // 1. 施工图标题栏（底部，Y9：按栏宽自动折行防溢出；Y12：备注非结构轴线与底图口径）
  const titleH = 2480
  const titleY = frameY + 180
  const maxTextW = lw - 440
  b.addLine('08_图框与设备图例', lx, titleY + titleH, lx + lw, titleY + titleH)
  b.addText('08_图框与设备图例', lx + 220, titleY + 2040, 240, '智能家居强弱电施工图')

  const projLines = wrapDxfText(`项目：${projectName}`, 175, maxTextW, 2)
  projLines.forEach((line, idx) => {
    b.addText('08_图框与设备图例', lx + 220, titleY + 1680 - idx * 240, 175, line)
  })
  const metaStartY = titleY + (projLines.length > 1 ? 1160 : 1320)
  if (metaLine) {
    const metaLines = wrapDxfText(metaLine, 135, maxTextW, 2)
    metaLines.forEach((line, idx) => {
      b.addText('08_图框与设备图例', lx + 220, metaStartY - idx * 200, 135, line)
    })
  }
  b.addText('08_图框与设备图例', lx + 220, titleY + 620, 145, `比例：${scaleLabel}`)
  b.addText(
    '08_图框与设备图例',
    lx + 220,
    titleY + 360,
    125,
    '注：底图墙体请参照原户型图；参考网格非结构轴线',
  )
  b.addText('08_图框与设备图例', lx + 220, titleY + 120, 135, `日期：${dateLabel}  单位：mm`)

  // 2. 比例尺标尺条（2000mm 实体长度）
  const barY = titleY + titleH + 380
  const barX = lx + 240
  b.addLine('08_图框与设备图例', barX, barY, barX + 2000, barY)
  b.addLine('08_图框与设备图例', barX, barY - 80, barX, barY + 80)
  b.addLine('08_图框与设备图例', barX + 1000, barY - 60, barX + 1000, barY + 60)
  b.addLine('08_图框与设备图例', barX + 2000, barY - 80, barX + 2000, barY + 80)
  b.addText('08_图框与设备图例', barX - 40, barY + 130, 120, '0')
  b.addText('08_图框与设备图例', barX + 860, barY + 130, 120, '1000')
  b.addText('08_图框与设备图例', barX + 1800, barY + 130, 120, '2000mm')

  // 3. 8 图层设备图例表（顶部向下排布）
  let cursorY = topY - 360
  b.addText('08_图框与设备图例', lx + 220, cursorY, 220, '图层与设备图例（8 图层）')
  cursorY -= 380
  for (const layerSpec of CONSTRUCTION_CAD_LAYERS) {
    b.addLine(layerSpec.name, lx + 220, cursorY + 65, lx + 720, cursorY + 65, layerSpec.linetype)
    b.addText('08_图框与设备图例', lx + 840, cursorY, 145, layerSpec.name)
    cursorY -= 320
  }

  // 4. 强弱电线材 / 底盒 BOM 简表
  cursorY -= 180
  b.addLine('08_图框与设备图例', lx, cursorY + 260, lx + lw, cursorY + 260)
  b.addText('08_图框与设备图例', lx + 220, cursorY, 200, '强弱电施工工程量估算 (BOM)')
  cursorY -= 320
  const bomRows = [
    `有效智能点位：${bom.validPointCount} 个（无线免布线 ${bom.wirelessPointCount} 个）`,
    `86 型零火深底盒(>=50mm)：${bom.deepBox86Count} 处（连体参考 ${bom.multiGangBoxGroupCount} 组）`,
    `Cat6A 超六类网线：${bom.cat6aDropCount} 点 / 约 ${bom.cat6aEstimatedMeters} m`,
    `BV2.5 强电路径：约 ${bom.bv25EstimatedMeters} m（采购按三线）`,
    `BV1.5 照明路径：约 ${bom.bv15EstimatedMeters} m（采购按双线）`,
    `PVC 穿线管(4m/根)：约 ${bom.pvcConduitPipes} 根`,
  ]
  for (const row of bomRows) {
    const fitted = wrapDxfText(row, 130, maxTextW, 1)[0] ?? row
    b.addText('08_图框与设备图例', lx + 220, cursorY, 130, fitted)
    cursorY -= 260
  }
}

function serializeAc1024Dxf(b: DxfEntityBuilder): string {
  return serializeR2010DxfDocument({
    alloc: b.alloc,
    handles: b.handles,
    layers: CONSTRUCTION_CAD_LAYERS,
    entityLines: b.lines,
    minX: b.minX,
    minY: b.minY,
    maxX: b.maxX,
    maxY: b.maxY,
  })
}

/**
 * 统一入口：由项目 2D 点位图场景生成 8 图层 UTF-8 施工 CAD（R2010 / AC1024 `.dxf`）与施工 BOM。
 * 零点位、未标定比例或脏输入均安全生成合法 8 图层 DXF；超安全上限时抛出 `DxfExportLimitError`。
 */
export function buildConstructionDxf(input: ConstructionDxfInput): ConstructionDxfResult {
  const projectName = sanitizeDxfText(input.projectName || '') || '智能家居项目'
  const dateLabel = sanitizeDxfText(input.dateLabel || '') || shanghaiTodayLabel()
  // G4：单次解析场景并透传给 BOM 计算引擎，消除重复 analyzeScene
  const resolved = extractValidSceneData(input.scene, input.sheetId)
  const { sheets, areas, points, validCount } = resolved
  const bom = computeWiringBom({
    scene: input.scene,
    scalePxPerMeter: input.scalePxPerMeter,
    sheetId: input.sheetId,
    preResolved: resolved,
  })

  const builder = new DxfEntityBuilder()
  let totalWidthMm = 0
  let maxHeightMm = 0

  if (sheets.length > 0) {
    const primarySheetId = resolved.primarySheetId ?? sheets[0]!.id
    let cursorXMm = 0
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i]!
      const isPrimary = sheet.id === primarySheetId
      const { mmPerUnit } = resolveSheetMmPerUnit(sheet, input.scalePxPerMeter)
      const sheetAreas = areas.filter((a) => a.sheetId === sheet.id || (isPrimary && !a.sheetId))
      const sheetPoints = points.filter((p) => p.sheetId === sheet.id || (isPrimary && !p.sheetId))
      const dim = drawFloorSheet({
        b: builder,
        sheet,
        sheetIndex: i,
        offsetXMm: cursorXMm,
        areas: sheetAreas,
        points: sheetPoints,
        mmPerUnit,
      })
      cursorXMm += dim.widthMm + (i < sheets.length - 1 ? 2400 : 0)
      maxHeightMm = Math.max(maxHeightMm, dim.heightMm)
    }
    totalWidthMm = cursorXMm
  } else {
    const { mmPerUnit } = resolveSheetMmPerUnit(null, input.scalePxPerMeter)
    const dim = drawFloorSheet({
      b: builder,
      sheet: null,
      sheetIndex: 0,
      offsetXMm: 0,
      areas,
      points,
      mmPerUnit,
    })
    totalWidthMm = dim.widthMm
    maxHeightMm = dim.heightMm
  }

  if (validCount === 0) {
    builder.addText(
      '08_图框与设备图例',
      Math.round(totalWidthMm * 0.25),
      Math.round(maxHeightMm * 0.5),
      260,
      '当前项目暂无已布置智能点位（空施工图模板）',
    )
  }

  const metaLine = [input.community, input.address, input.platform]
    .map((v) => sanitizeDxfText(v || ''))
    .filter(Boolean)
    .join(' · ')
  // Y10：严格区分全楼层已标定 / 部分楼层未标定 / 未标定示意比例
  const scaleLabel =
    bom.calibrationStatus === 'all'
      ? '1:1 真实毫米（已标定比例）'
      : bom.calibrationStatus === 'partial'
        ? '部分楼层未标定（混合比例）'
        : '未标定示意比例'

  drawTitleBlockAndLegend({
    b: builder,
    drawWidthMm: totalWidthMm,
    drawHeightMm: maxHeightMm,
    projectName,
    metaLine,
    scaleLabel,
    dateLabel,
    bom,
  })

  const dxf = serializeAc1024Dxf(builder)
  const bytes = new TextEncoder().encode(dxf)
  const fileName = `${sanitizeFileName(projectName)}-强弱电施工图.dxf`

  return {
    dxf,
    bytes,
    fileName,
    layers: CONSTRUCTION_CAD_LAYERS,
    entityCount: builder.entityCount,
    validPointCount: validCount,
    calibrated: bom.calibrated,
    calibrationStatus: bom.calibrationStatus,
    scaleLabel,
    bom,
  }
}

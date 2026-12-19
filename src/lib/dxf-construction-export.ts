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
import { extractValidPointMapPoints } from '@/app/(frontend)/(workspace)/projects/[id]/quotes/quote-drift'
import { wiringSpecOf } from '@/app/(frontend)/print/_components/wiring-spec'
import { categoryOfType, deviceTypeOf, isDeviceType, isWifiApAlias } from '@/lib/device-types'
import {
  areaOutline,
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
  type RoomWiringBom,
  type WiringBomInput,
  type WiringBomSummary,
} from './dxf-construction-bom'

export { computeWiringBom, type RoomWiringBom, type WiringBomInput, type WiringBomSummary }

export type ConstructionCadLayerName =
  | '01_建筑底图轴网'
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
    name: '01_建筑底图轴网',
    aci: 8,
    hex: '#808080',
    linetype: 'CONTINUOUS',
    description: '建筑图纸边界与参考轴网',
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
  scaleLabel: string
  bom: WiringBomSummary
}

const SWITCH_TYPES = new Set(['switch-1', 'switch-2', 'switch-3', 'switch-4'])
const WEAK_HUB_TYPES = new Set(['ac-router', 'gateway'])

function normalizeType(dt: string): string {
  if (isDeviceType(dt)) return dt
  if (isWifiApAlias(dt)) return 'ap-node'
  return 'other'
}

/** 结合 `wiringSpecOf` 与设备品类将点位映射到对应的专业施工 CAD 图层。 */
export function constructionLayerForDevice(deviceType: string): ConstructionCadLayerName {
  const dt = normalizeType(deviceType)
  const spec = wiringSpecOf(dt)
  if (spec.category === 'zero-live') return '03_智能开关中控'
  if (spec.category === 'lighting') return '05_受控照明点位'
  if (spec.category === 'network') return '06_弱电AP传感安防'
  if (spec.category === 'power-220v') return '04_强电插座窗帘'
  const cat = categoryOfType(dt)?.slug
  if (cat === 'sensor' || cat === 'lock' || cat === 'security' || cat === 'gateway') {
    return '06_弱电AP传感安防'
  }
  return '04_强电插座窗帘'
}

function sanitizeDxfText(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').trim()
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
  return cleaned || '智能家居施工图'
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const rounded = Math.round(n * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/** 轻量 DXF 实体累积器：同步维护图纸外接框以写入准确的 $EXTMIN / $EXTMAX。 */
class DxfEntityBuilder {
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

  addLine(
    layer: ConstructionCadLayerName,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    linetype?: 'CONTINUOUS' | 'DASHED',
  ) {
    this.track(x1, y1)
    this.track(x2, y2)
    this.entityCount++
    this.pushPairs([
      [0, 'LINE'],
      [8, layer],
      ...(linetype ? ([[6, linetype]] as const) : []),
      [10, x1],
      [20, y1],
      [30, 0],
      [11, x2],
      [21, y2],
      [31, 0],
    ])
  }

  addCircle(layer: ConstructionCadLayerName, cx: number, cy: number, radius: number) {
    const r = Math.max(10, radius)
    this.track(cx - r, cy - r)
    this.track(cx + r, cy + r)
    this.entityCount++
    this.pushPairs([
      [0, 'CIRCLE'],
      [8, layer],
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
    if (pts.length < 2) return
    for (const [x, y] of pts) this.track(x, y)
    this.entityCount++
    this.pushPairs([
      [0, 'LWPOLYLINE'],
      [8, layer],
      ...(linetype ? ([[6, linetype]] as const) : []),
      [90, pts.length],
      [70, closed ? 1 : 0],
    ])
    for (const [x, y] of pts) {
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
    const safe = sanitizeDxfText(text)
    if (!safe) return
    const h = Math.max(40, height)
    this.track(x, y)
    this.track(x + safe.length * h * 0.75, y + h)
    this.entityCount++
    this.pushPairs([
      [0, 'TEXT'],
      [8, layer],
      [7, 'Standard'],
      [10, x],
      [20, y],
      [30, 0],
      [40, h],
      [1, safe],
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
  const sw = sheet?.width && sheet.width > 0 ? sheet.width : SHEET.width
  const sh = sheet?.height && sheet.height > 0 ? sheet.height : SHEET.height
  const widthMm = Math.round(sw * mmPerUnit)
  const heightMm = Math.round(sh * mmPerUnit)

  // 2D 像素坐标 -> CAD 毫米坐标（数学向上 +Y）
  const toCadX = (x: number) => offsetXMm + (x - sx0) * mmPerUnit
  const toCadY = (y: number) => (sy0 + sh - y) * mmPerUnit

  // Layer 01：建筑图纸外框与 2m 参考轴网
  b.addRect('01_建筑底图轴网', offsetXMm, 0, widthMm, heightMm)
  const gridStep = widthMm >= 16000 ? 3000 : 2000
  let colIdx = 1
  for (let gx = gridStep; gx < widthMm; gx += gridStep) {
    b.addLine('01_建筑底图轴网', offsetXMm + gx, 0, offsetXMm + gx, heightMm, 'DASHED')
    b.addCircle('01_建筑底图轴网', offsetXMm + gx, heightMm + 320, 180)
    b.addText('01_建筑底图轴网', offsetXMm + gx - 65, heightMm + 250, 150, String(colIdx))
    colIdx++
  }
  const rowLetters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  let rowIdx = 0
  for (let gy = gridStep; gy < heightMm; gy += gridStep) {
    b.addLine('01_建筑底图轴网', offsetXMm, gy, offsetXMm + widthMm, gy, 'DASHED')
    b.addCircle('01_建筑底图轴网', offsetXMm - 320, gy, 180)
    b.addText(
      '01_建筑底图轴网',
      offsetXMm - 385,
      gy - 70,
      150,
      rowLetters[rowIdx % rowLetters.length] ?? 'A',
    )
    rowIdx++
  }
  if (sheet?.name) {
    b.addText(
      '01_建筑底图轴网',
      offsetXMm,
      heightMm + 620,
      260,
      `${sheetIndex + 1}F · ${sheet.name}`,
    )
  }

  // Layer 02：房间分区多段线与名称面积标注
  for (const area of areas) {
    const polyMm = areaOutline(area).map(([x, y]) => [toCadX(x), toCadY(y)] as const)
    b.addPolyline('02_房间分区标注', polyMm, true)
    const cx = toCadX(area.x + area.width * 0.5)
    const cy = toCadY(area.y + area.height * 0.5)
    const areaSqm = (area.width * area.height * mmPerUnit * mmPerUnit) / 1_000_000
    const label = areaSqm >= 1 ? `${area.name} (${areaSqm.toFixed(1)}㎡)` : area.name
    b.addText('02_房间分区标注', cx - Math.min(800, label.length * 70), cy, 180, label)
  }

  // Layer 03–06：智能设备点位矢量符号与代号/名称文字
  const symbolRadius = Math.max(95, Math.min(150, Math.round(widthMm * 0.0085)))
  const textHeight = Math.max(120, Math.min(180, Math.round(symbolRadius * 1.2)))
  const cadCoords = new Map<string, [number, number]>()
  const switches: PointInfo[] = []
  const lights: PointInfo[] = []
  const networkNodes: PointInfo[] = []
  let weakHub: PointInfo | null = null

  for (const pt of points) {
    const dt = normalizeType(pt.deviceType)
    const layer = constructionLayerForDevice(dt)
    const cx = toCadX(pt.cx)
    const cy = toCadY(pt.cy)
    cadCoords.set(pt.id, [cx, cy])

    const stripMm =
      dt === 'light-strip' && pt.stripPath && pt.stripPath.length >= 2
        ? pt.stripPath.map(([rx, ry]) => [toCadX(sx0 + rx * sw), toCadY(sy0 + ry * sh)] as const)
        : undefined
    drawDeviceSymbol(b, layer, dt, cx, cy, symbolRadius, stripMm)
    const typeName = deviceTypeOf(dt)?.name ?? '设备'
    const tag = pt.code ? `${pt.code} ${typeName}` : typeName
    b.addText(layer, cx + symbolRadius * 1.25, cy - textHeight * 0.35, textHeight, tag)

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

  // 1. 施工图标题栏（底部）
  const titleH = 2100
  const titleY = frameY + 180
  b.addLine('08_图框与设备图例', lx, titleY + titleH, lx + lw, titleY + titleH)
  b.addText('08_图框与设备图例', lx + 220, titleY + 1650, 260, '智能家居强弱电施工图')
  b.addText('08_图框与设备图例', lx + 220, titleY + 1250, 190, `项目：${projectName}`)
  if (metaLine) {
    b.addText('08_图框与设备图例', lx + 220, titleY + 920, 150, metaLine)
  }
  b.addText('08_图框与设备图例', lx + 220, titleY + 580, 160, `比例：${scaleLabel}`)
  b.addText('08_图框与设备图例', lx + 220, titleY + 260, 140, `日期：${dateLabel}  单位：mm`)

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
    `BV2.5 强电估算：约 ${bom.bv25EstimatedMeters} m`,
    `BV1.5 照明估算：约 ${bom.bv15EstimatedMeters} m`,
    `PVC 穿线管(4m/根)：约 ${bom.pvcConduitPipes} 根`,
  ]
  for (const row of bomRows) {
    b.addText('08_图框与设备图例', lx + 220, cursorY, 135, row)
    cursorY -= 280
  }
}

function serializeAc1024Dxf(b: DxfEntityBuilder): string {
  const minX = Number.isFinite(b.minX) ? b.minX : 0
  const minY = Number.isFinite(b.minY) ? b.minY : 0
  const maxX = Number.isFinite(b.maxX) ? b.maxX : 12000
  const maxY = Number.isFinite(b.maxY) ? b.maxY : 8000

  const out: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1024',
    '9',
    '$DWGCODEPAGE',
    '3',
    'UTF-8',
    '9',
    '$INSUNITS',
    '70',
    '4',
    '9',
    '$MEASUREMENT',
    '70',
    '1',
    '9',
    '$EXTMIN',
    '10',
    fmtNum(minX),
    '20',
    fmtNum(minY),
    '30',
    '0',
    '9',
    '$EXTMAX',
    '10',
    fmtNum(maxX),
    '20',
    fmtNum(maxY),
    '30',
    '0',
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'TABLES',
    '0',
    'TABLE',
    '2',
    'LTYPE',
    '70',
    '2',
    '0',
    'LTYPE',
    '2',
    'CONTINUOUS',
    '70',
    '0',
    '3',
    'Solid line',
    '72',
    '65',
    '73',
    '0',
    '40',
    '0',
    '0',
    'LTYPE',
    '2',
    'DASHED',
    '70',
    '0',
    '3',
    'Dashed __ __',
    '72',
    '65',
    '73',
    '2',
    '40',
    '240',
    '49',
    '160',
    '49',
    '-80',
    '0',
    'ENDTAB',
    '0',
    'TABLE',
    '2',
    'STYLE',
    '70',
    '1',
    '0',
    'STYLE',
    '2',
    'Standard',
    '70',
    '0',
    '40',
    '0',
    '41',
    '1',
    '50',
    '0',
    '71',
    '0',
    '42',
    '200',
    '3',
    'simsun.ttf',
    '4',
    '',
    '0',
    'ENDTAB',
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    String(CONSTRUCTION_CAD_LAYERS.length),
  ]

  for (const layer of CONSTRUCTION_CAD_LAYERS) {
    out.push('0', 'LAYER', '2', layer.name, '70', '0', '62', String(layer.aci), '6', layer.linetype)
  }

  out.push('0', 'ENDTAB', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES')
  out.push(...b.lines)
  out.push('0', 'ENDSEC', '0', 'EOF', '')
  return out.join('\r\n')
}

/**
 * 统一入口：由项目 2D 点位图场景生成 8 图层 UTF-8 施工 CAD（R2010 / AC1024 `.dxf`）与施工 BOM。
 * 零点位、未标定比例或脏输入均安全生成合法 8 图层 DXF，绝不抛错。
 */
export function buildConstructionDxf(input: ConstructionDxfInput): ConstructionDxfResult {
  const projectName = sanitizeDxfText(input.projectName || '') || '智能家居项目'
  const dateLabel = sanitizeDxfText(input.dateLabel || '') || new Date().toISOString().slice(0, 10)
  const validRawCount = input.scene ? extractValidPointMapPoints(input.scene).length : 0
  const { sheets, areas, points, validCount } = extractValidSceneData(input.scene, input.sheetId)
  const bom = computeWiringBom({
    scene: input.scene,
    scalePxPerMeter: input.scalePxPerMeter,
    sheetId: input.sheetId,
  })

  const builder = new DxfEntityBuilder()
  let totalWidthMm = 0
  let maxHeightMm = 0
  let anyCalibrated = false

  if (sheets.length > 0) {
    const primarySheetId = sheets[0]!.id
    let cursorXMm = 0
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i]!
      const isPrimary = sheet.id === primarySheetId
      const { mmPerUnit, calibrated } = resolveSheetMmPerUnit(sheet, input.scalePxPerMeter)
      if (calibrated) anyCalibrated = true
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
    const { mmPerUnit, calibrated } = resolveSheetMmPerUnit(null, input.scalePxPerMeter)
    anyCalibrated = calibrated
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

  if (validRawCount === 0 || validCount === 0) {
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
  const scaleLabel = anyCalibrated ? '1:1 真实毫米（已标定比例）' : '未标定示意比例'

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
    calibrated: anyCalibrated,
    scaleLabel,
    bom,
  }
}

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AcDbDatabase, AcDbFileType } from '@mlightcad/data-model'

import {
  EXPLICIT_BATTERY_DEVICE_TYPES,
  WIRING_SPEC_DEVICE_TYPES,
  wiringSpecOf,
} from '@/app/(frontend)/print/_components/wiring-spec'
import { DEVICE_TYPES } from '@/lib/device-types'
import {
  buildConstructionDxf,
  computeWiringBom,
  CONSTRUCTION_CAD_LAYERS,
  constructionLayerForDevice,
  DxfExportLimitError,
} from '@/lib/dxf-construction-export'
import { markerFileId } from '@/lib/point-markers'
import * as ps from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'

function makeScene(opts?: {
  sheetId?: string
  mmPerUnit?: number | null
  areas?: Array<{
    id?: string
    name: string
    areaType: string
    x: number
    y: number
    width: number
    height: number
  }>
  points?: Array<{
    id?: string
    deviceType: string
    cx: number
    cy: number
    code?: string
  }>
  extraElements?: ps.SceneEl[]
}): ps.StoredScene {
  const sheetId = opts?.sheetId ?? 'sh-1'
  const fileId = `file-${sheetId}`
  const files: Record<string, ps.SceneFile> = {
    [fileId]: { id: fileId, dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
  }
  const sheetEls = ps.buildSheetElements({
    index: 0,
    name: '一层平面图',
    fileId,
    sheetId,
  })
  if (opts?.mmPerUnit !== null) {
    sheetEls[0]!.customData = {
      ...sheetEls[0]!.customData,
      mmPerUnit: opts?.mmPerUnit ?? 10,
      scaleSource: 'manual',
    }
  }
  const elements: ps.SceneEl[] = [...sheetEls]
  for (const a of opts?.areas ?? []) {
    const built = ps.buildAreaElements({
      name: a.name,
      areaType: a.areaType as never,
      x: a.x,
      y: a.y,
      width: a.width,
      height: a.height,
    })
    if (a.id) built[0]!.id = a.id
    elements.push(...built)
  }
  for (const p of opts?.points ?? []) {
    files[markerFileId(p.deviceType)] = ps.markerFile(p.deviceType)
    const built = ps.buildPointElements({
      deviceType: p.deviceType,
      cx: p.cx,
      cy: p.cy,
      code: p.code ?? 'P1',
      productId: null,
    })
    if (p.id) built[0]!.id = p.id
    elements.push(...built)
  }
  if (opts?.extraElements) elements.push(...opts.extraElements)
  return { elements, files }
}

describe('dxf-construction-export · 8 图层施工 CAD 导出与强弱电 BOM (#770)', () => {
  it('严格纯 TS 零耦合：严禁引入 React / DOM / Three / Next，且同源复用 point-filter 与 wiringSpecOf', () => {
    for (const rel of [
      'src/lib/dxf-construction-export.ts',
      'src/lib/dxf-construction-bom.ts',
      'src/lib/dxf-r2010-skeleton.ts',
      'src/lib/point-filter.ts',
      'src/lib/device-groups.ts',
    ]) {
      const src = readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      expect(src, rel).not.toMatch(/from\s+['"](react|react-dom|three|next\/|next)['"]/)
      expect(src, rel).not.toMatch(/\b(window|document)\b/)
      if (rel === 'src/lib/dxf-construction-bom.ts') {
        expect(src, rel).toContain('iterateValidPointElements')
        expect(src, rel).toContain('wiringSpecOf')
      }
      if (rel === 'src/lib/dxf-construction-export.ts') {
        expect(src, rel).toContain('wiringSpecOf')
      }
    }
  })

  it('生成标准 R2010 (AC1024) UTF-8 8 图层 DXF，@mlightcad/data-model 可 0 报错解析全部 8 个中文图层与实体', async () => {
    const scene = makeScene({
      mmPerUnit: null,
      areas: [
        { id: 'a1', name: '客厅', areaType: 'living', x: 100, y: 100, width: 500, height: 400 },
        { id: 'a2', name: '主卧', areaType: 'bedroom', x: 640, y: 100, width: 420, height: 400 },
      ],
      points: [
        { id: 'k1', deviceType: 'switch-2', cx: 140, cy: 180, code: 'K1' },
        { id: 'g1', deviceType: 'touch-panel', cx: 165, cy: 180, code: 'G1' },
        { id: 'z1', deviceType: 'socket', cx: 220, cy: 420, code: 'Z1' },
        { id: 'c1', deviceType: 'curtain-track', cx: 850, cy: 480, code: 'C1' },
        { id: 'l1', deviceType: 'spotlight', cx: 300, cy: 240, code: 'L1' },
        { id: 'l2', deviceType: 'ceiling-light', cx: 780, cy: 260, code: 'L2' },
        { id: 'n1', deviceType: 'ac-router', cx: 120, cy: 120, code: 'N1' },
        { id: 'n2', deviceType: 'ceiling-ap', cx: 480, cy: 280, code: 'N2' },
        { id: 's1', deviceType: 'motion-sensor', cx: 400, cy: 300, code: 'S1' },
        { id: 'd1', deviceType: 'smart-lock', cx: 110, cy: 220, code: 'D1' },
      ],
    })

    // 显式指定 scalePxPerMeter = 100 (100px = 1m => 10mm/px)
    const result = buildConstructionDxf({
      projectName: '静安府 160㎡',
      community: '静安府',
      platform: '米家',
      scene,
      scalePxPerMeter: 100,
      dateLabel: '2026-12-20',
    })

    expect(result.calibrated).toBe(true)
    expect(result.scaleLabel).toContain('真实毫米')
    expect(result.validPointCount).toBe(10)
    expect(result.bytes.byteLength).toBeGreaterThan(2000)
    expect(result.dxf).toContain('$ACADVER\r\n1\r\nAC1024')
    expect(result.dxf).toContain('EOF')

    // 使用真实的 @mlightcad/data-model 解析器验证 0 报错且 8 个中文图层全部完好
    const db = new AcDbDatabase()
    await db.read(result.bytes.buffer as ArrayBuffer, { readOnly: true }, AcDbFileType.DXF)

    const parsedLayers = new Map<string, number | undefined>()
    for (const rec of db.tables.layerTable.newIterator()) {
      parsedLayers.set(rec.name, rec.color?.colorIndex)
    }
    for (const expected of CONSTRUCTION_CAD_LAYERS) {
      expect(parsedLayers.has(expected.name), `missing layer ${expected.name}`).toBe(true)
      expect(parsedLayers.get(expected.name)).toBe(expected.aci)
    }

    const entityLayers = new Set<string>()
    const texts: string[] = []
    let circleYOfK1: number | null = null
    let circleYOfZ1: number | null = null
    for (const ent of db.tables.blockTable.modelSpace.newIterator()) {
      entityLayers.add(ent.layer)
      const txt = (ent as { textString?: string; contents?: string }).textString
      if (txt) texts.push(txt)
      const et = ent.type.toUpperCase()
      if (et === 'CIRCLE') {
        const center = (ent as { center?: { x: number; y: number } }).center
        if (center && ent.layer === '04_强电插座窗帘' && Math.abs(center.x - 2200) < 5) {
          circleYOfZ1 = center.y
        }
      }
      if (et === 'POLYLINE' || et === 'LWPOLYLINE') {
        // K1 位于 y=180 (靠近画布上方), Z1 位于 y=420 (靠近画布下方)
        const v0 = (
          ent as { getPoint2dAt?: (i: number) => { x: number; y: number } }
        ).getPoint2dAt?.(0)
        if (v0 && ent.layer === '03_智能开关中控' && Math.abs(v0.x - 1400) < 200) circleYOfK1 = v0.y
      }
    }

    // 全部 8 个专业图层均应有真实实体落图
    for (const expected of CONSTRUCTION_CAD_LAYERS) {
      expect(entityLayers.has(expected.name), `layer ${expected.name} has no entities`).toBe(true)
    }
    // 中文标注不乱码
    expect(texts.some((t) => t.includes('静安府 160㎡'))).toBe(true)
    expect(texts.some((t) => t.includes('K1'))).toBe(true)
    expect(texts.some((t) => t.includes('客厅'))).toBe(true)
    // 验证 CAD 数学向上 +Y：画布上方 K1(cy=180) 的 CAD Y 应显著高于画布下方 Z1(cy=420)
    // K1 yMm = (800 - 180) * 10 = 6200; Z1 yMm = (800 - 420) * 10 = 3800
    expect(circleYOfK1).not.toBeNull()
    expect(circleYOfZ1).not.toBeNull()
    expect(circleYOfK1!).toBeGreaterThan(circleYOfZ1!)
    expect(Math.round(circleYOfZ1!)).toBe(Math.round((SHEET.height - 420) * 10))
  })

  it('未标定比例时安全回退并在图框比例栏注明「未标定示意比例」，空项目安全生成合法 8 图层 DXF', async () => {
    const uncalScene = makeScene({
      mmPerUnit: null,
      points: [{ id: 'sw-1', deviceType: 'switch-1', cx: 200, cy: 200, code: 'K1' }],
    })
    const resUncal = buildConstructionDxf({ projectName: '未标定测试', scene: uncalScene })
    expect(resUncal.calibrated).toBe(false)
    expect(resUncal.scaleLabel).toBe('未标定示意比例')
    expect(resUncal.dxf).toContain('未标定示意比例')

    const resEmpty = buildConstructionDxf({
      projectName: '空项目',
      scene: { elements: [], files: {} },
    })
    expect(resEmpty.validPointCount).toBe(0)
    expect(resEmpty.bom.deepBox86Count).toBe(0)
    expect(resEmpty.bom.pvcConduitPipes).toBe(0)
    expect(resEmpty.dxf).toContain('未标定示意比例')
    const db = new AcDbDatabase()
    await db.read(resEmpty.bytes.buffer as ArrayBuffer, { readOnly: true }, AcDbFileType.DXF)
    const names = [...db.tables.layerTable.newIterator()].map((r) => r.name)
    for (const l of CONSTRUCTION_CAD_LAYERS) expect(names).toContain(l.name)
  })

  it('computeWiringBom 精准统计 86 深底盒、连体参考组、Cat6A、BV2.5/BV1.5、PVC 管与无线点位，并剔除脏图元', () => {
    expect(computeWiringBom(null)).toMatchObject({
      validPointCount: 0,
      deepBox86Count: 0,
      multiGangBoxGroupCount: 0,
      cat6aDropCount: 0,
      cat6aEstimatedMeters: 0,
      bv25EstimatedMeters: 0,
      bv15EstimatedMeters: 0,
      pvcConduitPipes: 0,
      wirelessPointCount: 0,
      rooms: [],
    })

    const scene = makeScene({
      mmPerUnit: 10,
      areas: [
        { id: 'a-living', name: '客厅', areaType: 'living', x: 50, y: 50, width: 600, height: 500 },
        { id: 'a-bed', name: '主卧', areaType: 'bedroom', x: 680, y: 50, width: 450, height: 500 },
      ],
      points: [
        // 客厅入口并排双开关+中控屏（间距 200mm <= 450mm => 1 组建议连体底盒）
        { id: 'k1', deviceType: 'switch-2', cx: 100, cy: 150, code: 'K1' },
        { id: 'g1', deviceType: 'touch-panel', cx: 120, cy: 150, code: 'G1' },
        // 主卧独立开关
        { id: 'k2', deviceType: 'switch-1', cx: 720, cy: 150, code: 'K2' },
        // 强电插座 + 窗帘
        { id: 'z1', deviceType: 'socket', cx: 300, cy: 400, code: 'Z1' },
        { id: 'c1', deviceType: 'curtain-track', cx: 950, cy: 480, code: 'C1' },
        // 弱电汇聚 AC 路由 + 2 个网线直通点位（吸顶 AP + 摄像头）
        { id: 'n1', deviceType: 'ac-router', cx: 80, cy: 80, code: 'N1' },
        { id: 'n2', deviceType: 'ceiling-ap', cx: 400, cy: 300, code: 'N2' },
        { id: 'v1', deviceType: 'camera', cx: 100, cy: 450, code: 'V1' },
        // 2 盏灯具
        { id: 'l1', deviceType: 'spotlight', cx: 350, cy: 200, code: 'L1' },
        { id: 'l2', deviceType: 'ceiling-light', cx: 850, cy: 280, code: 'L2' },
        // 2 个显式免布线电池点位（门磁 + 智能门锁）
        { id: 's1', deviceType: 'contact-sensor', cx: 420, cy: 380, code: 'S1' },
        { id: 'd1', deviceType: 'smart-lock', cx: 80, cy: 260, code: 'D1' },
      ],
      extraElements: [
        // 脏数据：已删除开关、重复 ID、非 image 矩形
        {
          id: 'del-k',
          type: 'image',
          x: 100,
          y: 100,
          width: 24,
          height: 24,
          isDeleted: true,
          customData: { deviceType: 'switch-4', pointCode: 'K99' },
        },
        {
          id: 'k1',
          type: 'image',
          x: 88,
          y: 138,
          width: 24,
          height: 24,
          customData: { deviceType: 'switch-2', pointCode: 'K1' },
        },
        {
          id: 'raw-box',
          type: 'rectangle',
          x: 200,
          y: 200,
          width: 40,
          height: 40,
          customData: { deviceType: 'socket' },
        },
      ],
    })

    const bom = computeWiringBom({ scene })
    expect(bom.validPointCount).toBe(12)
    expect(bom.calibrated).toBe(true)
    expect(bom.deepBox86Count).toBe(3) // k1, g1, k2
    expect(bom.multiGangBoxGroupCount).toBe(1) // k1 + g1 (200mm)
    expect(bom.cat6aDropCount).toBe(2) // n2 + v1 (n1 is ac-router hub)
    expect(bom.cat6aEstimatedMeters).toBeGreaterThan(15)
    expect(bom.bv25EstimatedMeters).toBeGreaterThan(25)
    expect(bom.bv15EstimatedMeters).toBeGreaterThan(8)
    expect(bom.pvcConduitPipes).toBeGreaterThan(5)
    expect(bom.wirelessPointCount).toBe(2) // contact-sensor + smart-lock
    expect(bom.rooms).toHaveLength(2)
    expect(bom.estimationNote).toContain('工程估算口径')

    // 设备到 8 图层映射一致性
    expect(constructionLayerForDevice('switch-2')).toBe('03_智能开关中控')
    expect(constructionLayerForDevice('touch-panel')).toBe('03_智能开关中控')
    expect(constructionLayerForDevice('socket')).toBe('04_强电插座窗帘')
    expect(constructionLayerForDevice('curtain-track')).toBe('04_强电插座窗帘')
    expect(constructionLayerForDevice('spotlight')).toBe('05_受控照明点位')
    expect(constructionLayerForDevice('ceiling-ap')).toBe('06_弱电AP传感安防')
    expect(constructionLayerForDevice('motion-sensor')).toBe('06_弱电AP传感安防')
  })

  it('严格符合 AutoCAD R2010 (AC1024) 结构：ANSI_936、唯一十六进制句柄与 $HANDSEED、100 子类标记、BLOCKS 与 OBJECTS', async () => {
    const scene = makeScene({
      areas: [
        { id: 'a1', name: '客厅', areaType: 'living', x: 80, y: 80, width: 480, height: 360 },
      ],
      points: [
        { id: 'k1', deviceType: 'switch-2', cx: 140, cy: 160, code: 'K1' },
        { id: 'l1', deviceType: 'spotlight', cx: 300, cy: 220, code: 'D1' },
        { id: 'n1', deviceType: 'ceiling-ap', cx: 420, cy: 260, code: 'AP1' },
      ],
    })
    const res = buildConstructionDxf({ projectName: '合标校验项目', scene })
    const rawLines = res.dxf.split('\r\n')
    const pairs: Array<[number, string]> = []
    for (let i = 0; i + 1 < rawLines.length; i += 2) {
      const codeStr = rawLines[i]!.trim()
      if (!codeStr) continue
      pairs.push([Number(codeStr), rawLines[i + 1]!])
    }

    // 1. HEADER: AC1024 + ANSI_936 + $HANDSEED
    expect(res.dxf).toContain('$ACADVER\r\n1\r\nAC1024')
    expect(res.dxf).toContain('$DWGCODEPAGE\r\n3\r\nANSI_936')
    expect(res.dxf).not.toContain('$DWGCODEPAGE\r\n3\r\nUTF-8')
    const handseedIdx = pairs.findIndex(([c, v]) => c === 9 && v === '$HANDSEED')
    expect(handseedIdx).toBeGreaterThan(-1)
    const handseedHex = pairs[handseedIdx + 1]?.[1] ?? ''
    expect(handseedHex).toMatch(/^[0-9A-F]+$/)
    const handseedNum = parseInt(handseedHex, 16)

    // 2. 收集 HEADER 之后全部 5 / 105 句柄并断言严格唯一且 < $HANDSEED
    const handles: string[] = []
    let inHeader = false
    let currentEntity = ''
    let textSubclassCount = 0
    const textEntitySubclassCounts: number[] = []
    const flushText = () => {
      if (currentEntity === 'TEXT') textEntitySubclassCounts.push(textSubclassCount)
    }

    for (let i = 0; i < pairs.length; i++) {
      const [c, v] = pairs[i]!
      if (c === 2 && i > 0 && pairs[i - 1]?.[0] === 0 && pairs[i - 1]?.[1] === 'SECTION') {
        inHeader = v === 'HEADER'
      }
      if (c === 0) {
        flushText()
        currentEntity = v
        textSubclassCount = 0
      }
      if (currentEntity === 'TEXT' && c === 100 && v === 'AcDbText') {
        textSubclassCount++
      }
      if (!inHeader && (c === 5 || (c === 105 && currentEntity === 'DIMSTYLE'))) {
        expect(v).toMatch(/^[0-9A-F]+$/)
        handles.push(v)
      }
    }
    flushText()

    expect(handles.length).toBeGreaterThan(30)
    expect(new Set(handles).size).toBe(handles.length)
    for (const h of handles) {
      expect(parseInt(h, 16)).toBeLessThan(handseedNum)
    }

    // 3. 强制表、段与 100 子类标记完备性（含双 AcDbText）
    expect(textEntitySubclassCounts.length).toBeGreaterThan(5)
    for (const count of textEntitySubclassCounts) {
      expect(count).toBe(2)
    }
    for (const marker of [
      'AcDbSymbolTable',
      'AcDbSymbolTableRecord',
      'AcDbLayerTableRecord',
      'AcDbLinetypeTableRecord',
      'AcDbTextStyleTableRecord',
      'AcDbRegAppTableRecord',
      'AcDbDimStyleTableRecord',
      'AcDbBlockTableRecord',
      'AcDbEntity',
      'AcDbLine',
      'AcDbCircle',
      'AcDbPolyline',
      'AcDbText',
      'AcDbDictionary',
      'AcDbPlotSettings',
      'AcDbLayout',
    ]) {
      expect(
        pairs.some(([c, v]) => c === 100 && v === marker),
        `missing 100/${marker}`,
      ).toBe(true)
    }
    for (const required of [
      'SECTION\r\n2\r\nCLASSES',
      '1\r\nACDBDICTIONARYWDFLT',
      '1\r\nACDBPLACEHOLDER',
      '1\r\nLAYOUT',
      '$ACADMAINTVER\r\n70\r\n6',
      'SECTION\r\n2\r\nBLOCKS',
      'SECTION\r\n2\r\nOBJECTS',
      '0\r\nLTYPE\r\n5\r\n',
      '2\r\nByBlock',
      '2\r\nByLayer',
      '2\r\n0\r\n70\r\n0\r\n62\r\n7',
      '2\r\nACAD',
      '2\r\n*Model_Space',
      '2\r\n*Paper_Space',
      '67\r\n1',
      '0\r\nACDBPLACEHOLDER',
      '3\r\nACAD_GROUP',
      '3\r\nACAD_MLINESTYLE',
      '3\r\nACAD_MLEADERSTYLE',
      '3\r\nACAD_TABLESTYLE',
      '0\r\nEOF',
    ]) {
      expect(res.dxf, `missing ${required}`).toContain(required)
    }

    // 4. @mlightcad/data-model 0 报错解析，且图层 0 + 8 个中文施工图层完好
    const db = new AcDbDatabase()
    await db.read(res.bytes.buffer as ArrayBuffer, { readOnly: true }, AcDbFileType.DXF)
    const names = new Set([...db.tables.layerTable.newIterator()].map((r) => r.name))
    expect(names.has('0')).toBe(true)
    for (const l of CONSTRUCTION_CAD_LAYERS) expect(names.has(l.name)).toBe(true)
  })

  it('脏坐标（NaN / undefined / Infinity）与非法比例下，BOM 绝不输出 NaN 且 DXF 绝不含 NaN / Infinity', async () => {
    const dirtyScene: ps.StoredScene = {
      elements: [
        {
          id: 'dirty-sw',
          type: 'image',
          x: Number.NaN,
          y: undefined as unknown as number,
          width: 36,
          height: 36,
          customData: { deviceType: 'switch-2', pointCode: 'K1' },
        },
        {
          id: 'dirty-ap',
          type: 'image',
          x: Number.POSITIVE_INFINITY,
          y: Number.NEGATIVE_INFINITY,
          width: 36,
          height: 36,
          customData: { deviceType: 'ceiling-ap', pointCode: 'AP1' },
        },
        {
          id: 'ok-light',
          type: 'image',
          x: 240,
          y: 220,
          width: 36,
          height: 36,
          customData: { deviceType: 'spotlight', pointCode: 'D1' },
        },
      ],
      files: {},
    }

    for (const badScale of [undefined, 0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      const bom = computeWiringBom({ scene: dirtyScene, scalePxPerMeter: badScale })
      for (const val of [
        bom.validPointCount,
        bom.deepBox86Count,
        bom.multiGangBoxGroupCount,
        bom.standardBox86Count,
        bom.cat6aDropCount,
        bom.cat6aEstimatedMeters,
        bom.bv25EstimatedMeters,
        bom.bv15EstimatedMeters,
        bom.pvcConduitPipes,
        bom.wirelessPointCount,
      ]) {
        expect(Number.isFinite(val)).toBe(true)
        expect(val).toBeGreaterThanOrEqual(0)
      }

      const dxfRes = buildConstructionDxf({
        projectName: '脏坐标回归测试',
        scene: dirtyScene,
        scalePxPerMeter: badScale,
      })
      expect(dxfRes.dxf).not.toContain('NaN')
      expect(dxfRes.dxf).not.toContain('Infinity')
      const db = new AcDbDatabase()
      await db.read(dxfRes.bytes.buffer as ArrayBuffer, { readOnly: true }, AcDbFileType.DXF)
    }
  })

  it('R4 强制护栏：DEVICE_TYPES 每一项必须显式登记在布线表或电池白名单，充电桩/车库门控不计入无线免布线', () => {
    for (const def of DEVICE_TYPES) {
      const inWired = WIRING_SPEC_DEVICE_TYPES.has(def.value)
      const inBattery = EXPLICIT_BATTERY_DEVICE_TYPES.has(def.value)
      expect(
        inWired || inBattery,
        `设备类型 ${def.value} (${def.name}) 既未在 SPEC_TABLE 登记布线规范，也不在 EXPLICIT_BATTERY_DEVICE_TYPES 白名单中`,
      ).toBe(true)
      expect(inWired && inBattery, `设备类型 ${def.value} 不应同时属于有线和电池白名单`).toBe(false)
    }
    expect(wiringSpecOf('ev-charger').category).toBe('power-220v')
    expect(wiringSpecOf('ev-charger').cable).toContain('6mm²')
    expect(wiringSpecOf('garage-door-ctrl').category).toBe('power-220v')
    expect(wiringSpecOf('motion-sensor').category).toBe('power-220v')

    const evScene = makeScene({
      points: [
        { id: 'ev1', deviceType: 'ev-charger', cx: 200, cy: 200, code: 'EV1' },
        { id: 'gd1', deviceType: 'garage-door-ctrl', cx: 300, cy: 200, code: 'Q1' },
        { id: 'ms1', deviceType: 'motion-sensor', cx: 400, cy: 200, code: 'S1' },
      ],
    })
    const bom = computeWiringBom({ scene: evScene })
    expect(bom.wirelessPointCount).toBe(0)
    expect(bom.evDedicatedCircuitCount).toBe(1)
    expect(bom.bv25EstimatedMeters).toBeGreaterThan(0)
    expect(bom.estimationNote).toContain('6mm²')
  })

  it('R3 / Y9 / Y10 / Y11 / Y12 / G10 综合回归：超大图纸拒爆、混合标定实话实说、%% 转义、房间灯光串联防高估', () => {
    // 1. R3：大比例（mmPerUnit=150 => 180m 宽）触发网格上限（<=60 条/轴）不爆实体；异常超大比例/尺寸抛 DxfExportLimitError (422)
    const largeScaleScene = makeScene({
      mmPerUnit: 150,
      points: [{ id: 'k1', deviceType: 'switch-2', cx: 200, cy: 200, code: 'K1' }],
    })
    const boundedRes = buildConstructionDxf({
      projectName: '大比例网格上限测试',
      scene: largeScaleScene,
    })
    expect(boundedRes.entityCount).toBeLessThan(300)

    const hugeScaleScene = makeScene({
      mmPerUnit: 1e6,
      points: [{ id: 'k1', deviceType: 'switch-2', cx: 200, cy: 200, code: 'K1' }],
    })
    expect(() =>
      buildConstructionDxf({ projectName: '极端比例测试', scene: hugeScaleScene }),
    ).toThrow(DxfExportLimitError)

    const hugeSheetScene: ps.StoredScene = {
      elements: [
        {
          id: 'huge-sheet',
          type: 'image',
          x: 0,
          y: 0,
          width: 1e7,
          height: 1e7,
          customData: { kind: 'sheet', sheetId: 'huge', name: '超大异常图', mmPerUnit: 10 },
        },
      ],
      files: {},
    }
    expect(() =>
      buildConstructionDxf({ projectName: '超大尺寸测试', scene: hugeSheetScene }),
    ).toThrow(DxfExportLimitError)

    // 2. Y10：多楼层混合标定（1F 标定 + 2F 未标定）=> partial，不误报已标定
    const sh1 = ps.buildSheetElements({ index: 0, name: '一层', fileId: 'f1', sheetId: 's1' })
    const sh2 = ps.buildSheetElements({ index: 1, name: '二层', fileId: 'f2', sheetId: 's2' })
    sh1[0]!.customData = { ...sh1[0]!.customData, mmPerUnit: 10, scaleSource: 'manual' }
    const p1 = ps.buildPointElements({
      deviceType: 'switch-1',
      cx: 200,
      cy: 200,
      code: 'K1',
      productId: null,
    })
    const p2 = ps.buildPointElements({
      deviceType: 'switch-1',
      cx: sh2[0]!.x + 200,
      cy: sh2[0]!.y + 200,
      code: 'K2',
      productId: null,
    })
    const mixedRes = buildConstructionDxf({
      projectName: '超长项目名称%%c测试静安府一期二期三期全屋智能灯光暖通弱电一体化设计方案',
      address: '上海市静安区大宁国际社区 888 号 18 栋 3201 室全景复式豪宅',
      scene: {
        elements: [...sh1, ...sh2, ...p1, ...p2],
        files: {
          f1: { id: 'f1', dataURL: '/a.png', mimeType: 'image/png' },
          f2: { id: 'f2', dataURL: '/b.png', mimeType: 'image/png' },
          [markerFileId('switch-1')]: ps.markerFile('switch-1'),
        },
      },
    })
    expect(mixedRes.calibrated).toBe(false)
    expect(mixedRes.calibrationStatus).toBe('partial')
    expect(mixedRes.scaleLabel).toContain('部分楼层未标定')
    // G10：%% 控制码被安全转义，不透传原始 %%c
    expect(mixedRes.dxf).not.toContain('%%c')
    // Y12：图层 01 使用参考网格且不画假结构轴线圆圈
    expect(CONSTRUCTION_CAD_LAYERS[0]?.name).toBe('01_参考网格（非结构轴线）')
    expect(mixedRes.dxf).toContain('参考网格非结构轴线')

    // 3. Y11：客厅 8 盏筒灯按房间开关→首灯→灯间串联 MST，显著低于星型高估（< 30m）
    const chainScene = makeScene({
      areas: [
        { id: 'a1', name: '客厅', areaType: 'living', x: 100, y: 100, width: 600, height: 400 },
      ],
      points: [
        { id: 'sw1', deviceType: 'switch-2', cx: 120, cy: 150, code: 'K1' },
        { id: 'l1', deviceType: 'downlight', cx: 200, cy: 180, code: 'L1' },
        { id: 'l2', deviceType: 'downlight', cx: 320, cy: 180, code: 'L2' },
        { id: 'l3', deviceType: 'downlight', cx: 440, cy: 180, code: 'L3' },
        { id: 'l4', deviceType: 'downlight', cx: 560, cy: 180, code: 'L4' },
        { id: 'l5', deviceType: 'downlight', cx: 200, cy: 320, code: 'L5' },
        { id: 'l6', deviceType: 'downlight', cx: 320, cy: 320, code: 'L6' },
        { id: 'l7', deviceType: 'downlight', cx: 440, cy: 320, code: 'L7' },
        { id: 'l8', deviceType: 'downlight', cx: 560, cy: 320, code: 'L8' },
      ],
    })
    const chainBom = computeWiringBom({ scene: chainScene })
    expect(chainBom.bv15EstimatedMeters).toBeGreaterThan(10)
    expect(chainBom.bv15EstimatedMeters).toBeLessThan(30)

    // 4. Y9：间距 180mm 的联排开关与中控屏自动左右分侧避让，文字互不压盖符号
    const pairScene = makeScene({
      areas: [
        { id: 'a1', name: '客厅', areaType: 'living', x: 80, y: 80, width: 540, height: 420 },
      ],
      points: [
        { id: 'k1', deviceType: 'switch-3', cx: 200, cy: 200, code: 'K1' },
        { id: 'g1', deviceType: 'touch-panel', cx: 218, cy: 200, code: 'G1' },
      ],
    })
    const pairRes = buildConstructionDxf({ projectName: '联排避让测试', scene: pairScene })
    const pairLines = pairRes.dxf.split('\n')
    const findTextX = (needle: string): number => {
      const idx = pairLines.findIndex((l) => l.trim().startsWith(needle))
      expect(idx).toBeGreaterThan(0)
      for (let i = idx - 1; i >= Math.max(0, idx - 14); i--) {
        if (pairLines[i]?.trim() === '10') return Number(pairLines[i + 1]?.trim())
      }
      return NaN
    }
    const k1x = findTextX('K1 ')
    const g1x = findTextX('G1 ')
    // K1 在左（符号 x=2000mm），标签向西避让；G1 在右（符号 x=2180mm），标签向东避让
    expect(k1x).toBeLessThan(2000)
    expect(g1x).toBeGreaterThan(2180)
  })
})

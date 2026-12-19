import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { auditIgnoreStorageKey, auditPointMap, filterAuditFindings } from '@/lib/point-map-audit'
import { markerFileId } from '@/lib/point-markers'
import * as ps from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'
import type { EeveeProjectTwinPayload, Twin3dShell } from '@/lib/twin3d-types'

/** 构造带标定比例（10mm/场景单位 => 1200×800 图纸 = 12000×8000mm）的 2D 测试场景。 */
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
    angle?: number
    extra?: Record<string, unknown>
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
    if (typeof p.angle === 'number') built[0]!.angle = p.angle
    if (p.extra) built[0]!.customData = { ...built[0]!.customData, ...p.extra }
    elements.push(...built)
  }

  if (opts?.extraElements) elements.push(...opts.extraElements)
  return { elements, files }
}

/** 标准 10m×8m 3D 矩形壳体，wallBoundsMm = [0..10000, 0..8000]，与 1200×800 图纸 1:1 映射（mmPerUnit=10 仅限 [0..12000]，故用 rx/ry 映射最直观）。 */
function makeBasicShell(over?: Partial<Twin3dShell>): Twin3dShell {
  return {
    walls: [
      { id: 'w-north', start: [0, 0], end: [10000, 0], thickness: 200, type: 'exterior' },
      { id: 'w-east', start: [10000, 0], end: [10000, 8000], thickness: 200, type: 'exterior' },
      { id: 'w-south', start: [10000, 8000], end: [0, 8000], thickness: 200, type: 'exterior' },
      { id: 'w-west', start: [0, 8000], end: [0, 0], thickness: 200, type: 'exterior' },
    ],
    openings: [
      {
        id: 'door-entry',
        wallId: 'w-north',
        type: 'entry_door',
        offsetAlongWall: 2000,
        width: 960,
        hingeAt: 'start',
        swingSide: 'right',
        openAngleDeg: 90,
      },
    ],
    rooms: [
      {
        id: 'room-living',
        name: '客厅',
        type: 'living',
        polygon: [
          [0, 0],
          [10000, 0],
          [10000, 8000],
          [0, 8000],
        ],
      },
    ],
    furniture: [],
    ...over,
  }
}

/** 将毫米坐标转为 1200×800 图纸的场景坐标（在无 mmPerUnit 时按比例精准映射到 10000×8000mm 壳体）。 */
const mmToScene = (xMm: number, yMm: number): [number, number] => [
  (xMm / 10000) * SHEET.width,
  (yMm / 8000) * SHEET.height,
]

describe('point-map-audit · 智能家居点位避坑体检纯 TS 核心引擎 (#768)', () => {
  it('严格纯 TS 零耦合：严禁引入 React / DOM / Three', () => {
    for (const rel of [
      'src/lib/point-map-audit.ts',
      'src/lib/point-map-audit-geometry.ts',
      'src/lib/point-map-audit-spatial.ts',
    ]) {
      const src = readFileSync(path.resolve(process.cwd(), rel), 'utf8')
      expect(src, rel).not.toMatch(/from\s+['"](react|react-dom|three|next\/)/)
      expect(src, rel).not.toMatch(/\b(window|document)\b/)
    }
    const core = readFileSync(path.resolve(process.cwd(), 'src/lib/point-map-audit.ts'), 'utf8')
    expect(core).toContain('extractValidPointMapPoints')
  })

  it('空项目 / 无效输入 / 仅含脏图元（已删除/非 image/非设备/重复 ID）静默返回空结论且零报错', () => {
    expect(auditPointMap(null)).toEqual({
      mode: '2d_fallback',
      calibrated: true,
      validPointCount: 0,
      findings: [],
      errorCount: 0,
      warningCount: 0,
      summaryText: '',
    })
    expect(auditPointMap({ scene: { elements: [], files: {} } }).validPointCount).toBe(0)

    const dirtyScene = makeScene({
      points: [{ id: 'pt-valid', deviceType: 'ac-router', cx: 300, cy: 300, code: 'N1' }],
      extraElements: [
        // 已删除点位
        {
          id: 'pt-deleted',
          type: 'image',
          x: 290,
          y: 290,
          width: 24,
          height: 24,
          isDeleted: true,
          customData: { deviceType: 'switch-2', pointCode: 'K9' },
        },
        // 重复 ID 脏拷贝（与 pt-valid 坐标重叠，若不去重会误报重叠）
        {
          id: 'pt-valid',
          type: 'image',
          x: 288,
          y: 288,
          width: 24,
          height: 24,
          customData: { deviceType: 'ac-router', pointCode: 'N1' },
        },
        // 辅助矩形/文字图元
        {
          id: 'raw-rect',
          type: 'rectangle',
          x: 288,
          y: 288,
          width: 40,
          height: 40,
          customData: { deviceType: 'switch-1' },
        },
        {
          id: 'raw-label',
          type: 'image',
          x: 288,
          y: 288,
          width: 24,
          height: 24,
          customData: { kind: 'label', deviceType: 'switch-1' },
        },
      ],
    })
    const res = auditPointMap({ scene: dirtyScene })
    expect(res.validPointCount).toBe(1)
    expect(res.findings).toHaveLength(0)
    expect(res.summaryText).toBe('体检 ✓')
  })

  it('规则 1（3D 模式）：开关/中控屏落入平开门开启弧线或门后盲区报 error，门锁拉手侧安全位零误报', () => {
    const shell = makeBasicShell()
    // 门在北墙 offset=2000, width=960 => hingeAt start => H=(1520,0), latch=(2480,0), swingSide right => normalRight=(0,1)
    const [badArcX, badArcY] = mmToScene(1900, 420) // 落入开启弧线内
    const [badBlindX, badBlindY] = mmToScene(1420, 140) // 落入门轴侧门后盲区
    const [goodLatchX, goodLatchY] = mmToScene(2720, 140) // 门锁拉手侧 240mm 处（安全位）
    const [lightX, lightY] = mmToScene(2720, 340) // 同房间合规灯具
    const [routerX, routerY] = mmToScene(5000, 4000)

    const scene = makeScene({
      mmPerUnit: null,
      points: [
        {
          id: 'sw-arc',
          deviceType: 'switch-2',
          cx: badArcX,
          cy: badArcY,
          code: 'K1',
          extra: { neutralConfirmed: true },
        },
        {
          id: 'tp-blind',
          deviceType: 'touch-panel',
          cx: badBlindX,
          cy: badBlindY,
          code: 'G1',
          extra: { neutralConfirmed: true },
        },
        {
          id: 'sw-good',
          deviceType: 'switch-2',
          cx: goodLatchX,
          cy: goodLatchY,
          code: 'K2',
          extra: { neutralConfirmed: true },
        },
        { id: 'l-1', deviceType: 'ceiling-light', cx: lightX, cy: lightY, code: 'L1' },
        { id: 'r-1', deviceType: 'ac-router', cx: routerX, cy: routerY, code: 'N1' },
      ],
    })

    const report = auditPointMap({ scene, twin3d: shell })
    expect(report.mode).toBe('3d_geometry')
    const doorFindings = report.findings.filter((f) => f.category === 'door_swing_conflict')
    expect(doorFindings.map((f) => f.pointId).sort()).toEqual(['sw-arc', 'tp-blind'])
    expect(doorFindings.every((f) => f.severity === 'error')).toBe(true)
    expect(doorFindings.find((f) => f.pointId === 'sw-good')).toBeUndefined()
  })

  it('规则 2（3D 模式）：雷达/插座与衣柜/洗烘塔空间重叠报 error，雷达正对高柜被遮挡报遮挡告警，畅通位零误报', () => {
    const shell = makeBasicShell({
      openings: [],
      furniture: [
        {
          id: 'furn-wardrobe',
          assetId: 'wardrobe',
          label: '主卧通顶衣柜',
          placement: { mode: 'world', position: [3000, 1000], rotationDeg: 0 },
          size: { width: 2000, depth: 600, height: 2400 },
        },
        {
          id: 'furn-washer',
          assetId: 'washer_dryer',
          label: '洗烘塔',
          placement: { mode: 'world', position: [8000, 1000], rotationDeg: 0 },
          size: { width: 650, depth: 650, height: 1850 },
        },
      ],
    })
    const [sockInX, sockInY] = mmToScene(3000, 1000) // 直接落入衣柜内部
    const [radarInWasherX, radarInWasherY] = mmToScene(8000, 1000) // 与洗烘塔重叠
    const [radarBlockedX, radarBlockedY] = mmToScene(3000, 1750) // 在衣柜正前方 450mm，朝北 (-PI/2) 正对衣柜
    const [radarClearX, radarClearY] = mmToScene(6000, 4500) // 开阔区畅通

    const scene = makeScene({
      mmPerUnit: null,
      points: [
        { id: 'sock-1', deviceType: 'socket', cx: sockInX, cy: sockInY, code: 'Z1' },
        {
          id: 'rad-wash',
          deviceType: 'motion-sensor',
          cx: radarInWasherX,
          cy: radarInWasherY,
          code: 'S1',
        },
        {
          id: 'rad-blk',
          deviceType: 'motion-sensor',
          cx: radarBlockedX,
          cy: radarBlockedY,
          code: 'S2',
          angle: -Math.PI / 2,
        },
        {
          id: 'rad-ok',
          deviceType: 'motion-sensor',
          cx: radarClearX,
          cy: radarClearY,
          code: 'S3',
          angle: Math.PI / 2,
        },
        {
          id: 'n1',
          deviceType: 'ac-router',
          cx: mmToScene(6000, 6000)[0],
          cy: mmToScene(6000, 6000)[1],
          code: 'N1',
        },
      ],
    })

    const report = auditPointMap({ scene, twin3d: shell })
    const occ = report.findings.filter((f) => f.category === 'furniture_occlusion')
    expect(occ.find((f) => f.pointId === 'sock-1' && f.severity === 'error')).toBeTruthy()
    expect(occ.find((f) => f.pointId === 'rad-wash' && f.severity === 'error')).toBeTruthy()
    expect(
      occ.find((f) => f.pointId === 'rad-blk' && f.ruleId === 'furniture-occlusion'),
    ).toBeTruthy()
    expect(occ.find((f) => f.pointId === 'rad-ok')).toBeUndefined()
  })

  it('规则 3（3D 模式）：电动窗帘净空撞床头/书桌报 error，磁吸轨道/射灯过近空调风管机包梁报冲突', () => {
    const shell = makeBasicShell({
      openings: [],
      acDesignMode: 'central',
      furniture: [
        {
          id: 'furn-bed',
          assetId: 'bed_master_king',
          label: '主卧双人床',
          placement: { mode: 'world', position: [2000, 6800], rotationDeg: 0 },
          size: { width: 2000, depth: 2200, height: 1100 },
        },
        {
          id: 'furn-ac',
          assetId: 'ac_wall_indoor',
          label: '客厅风管机内机',
          placement: { mode: 'world', position: [7000, 500], rotationDeg: 0 },
          size: { width: 1200, depth: 450, height: 300 },
        },
      ],
    })
    const [curX, curY] = mmToScene(2000, 7850) // 紧贴床尾仅 0~50mm 净空
    const [trackX, trackY] = mmToScene(7000, 880) // 距风管机边缘仅 ~155mm
    const [okTrackX, okTrackY] = mmToScene(5000, 3500)

    const scene = makeScene({
      mmPerUnit: null,
      points: [
        { id: 'c1', deviceType: 'curtain-track', cx: curX, cy: curY, code: 'C1' },
        { id: 't1', deviceType: 'track-light', cx: trackX, cy: trackY, code: 'L1' },
        { id: 't2', deviceType: 'track-light', cx: okTrackX, cy: okTrackY, code: 'L2' },
        {
          id: 'n1',
          deviceType: 'ac-router',
          cx: mmToScene(5000, 5000)[0],
          cy: mmToScene(5000, 5000)[1],
          code: 'N1',
        },
      ],
    })

    const report = auditPointMap({ scene, twin3d: shell })
    const clearFindings = report.findings.filter((f) => f.category === 'curtain_hvac_clearance')
    expect(clearFindings.find((f) => f.pointId === 'c1' && f.severity === 'error')).toBeTruthy()
    expect(clearFindings.find((f) => f.pointId === 't1' && f.severity === 'error')).toBeTruthy()
    expect(clearFindings.find((f) => f.pointId === 't2')).toBeUndefined()
  })

  it('规则 4：零火开关/中控屏深底盒提醒、电动窗帘缺供电插座、缺强弱电箱基准点提示', () => {
    const scene = makeScene({
      points: [
        { id: 'sw1', deviceType: 'switch-2', cx: 100, cy: 100, code: 'K1' },
        { id: 'tp1', deviceType: 'touch-panel', cx: 200, cy: 100, code: 'G1' },
        { id: 'c1', deviceType: 'curtain-track', cx: 600, cy: 100, code: 'C1' },
        { id: 'l1', deviceType: 'ceiling-light', cx: 150, cy: 200, code: 'L1' },
      ],
    })
    const report = auditPointMap({ scene })
    const power = report.findings.filter((f) => f.category === 'power_infrastructure')
    expect(power.some((f) => f.ruleId === 'power-zero-fire-box')).toBe(true)
    expect(power.some((f) => f.ruleId === 'power-curtain-outlet' && f.pointId === 'c1')).toBe(true)
    expect(power.some((f) => f.ruleId === 'missing-distribution-box')).toBe(true)

    // 补齐窗帘供电插座 + AC 路由基准点 + 零火确认后全部消除
    const fixed = makeScene({
      points: [
        {
          id: 'sw1',
          deviceType: 'switch-2',
          cx: 100,
          cy: 100,
          code: 'K1',
          extra: { neutralConfirmed: true },
        },
        { id: 'c1', deviceType: 'curtain-track', cx: 600, cy: 100, code: 'C1' },
        { id: 'z1', deviceType: 'socket', cx: 640, cy: 100, code: 'Z1' },
        { id: 'n1', deviceType: 'ac-router', cx: 300, cy: 300, code: 'N1' },
        { id: 'l1', deviceType: 'ceiling-light', cx: 150, cy: 200, code: 'L1' },
      ],
    })
    const fixedReport = auditPointMap({ scene: fixed })
    expect(fixedReport.findings.filter((f) => f.category === 'power_infrastructure')).toHaveLength(
      0,
    )
  })

  it('规则 5（2D 平滑降级）：射灯贴墙 <150mm 报 error、离墙 >600mm 按房间聚合 warning、居中筒灯零误报，孤立开关降级 warning', () => {
    // 10mm/unit，客厅区域 [100..600, 100..500] => 5000×4000mm (20㎡)
    const scene = makeScene({
      areas: [
        {
          id: 'area-living',
          name: '客厅',
          areaType: 'living',
          x: 100,
          y: 100,
          width: 500,
          height: 400,
        },
        {
          id: 'area-study',
          name: '书房',
          areaType: 'study',
          x: 700,
          y: 100,
          width: 350,
          height: 350,
        },
      ],
      points: [
        { id: 'sp-close', deviceType: 'spotlight', cx: 110, cy: 250, code: 'L1' }, // 距西边 100mm (<150)
        { id: 'sp-far', deviceType: 'spotlight', cx: 350, cy: 300, code: 'L2' }, // 距所有边 >=2000mm (>600)
        { id: 'sp-far-2', deviceType: 'spotlight', cx: 400, cy: 300, code: 'L4' }, // 同房第 2 盏远墙射灯，应聚合为 1 条
        { id: 'dl-center', deviceType: 'downlight', cx: 350, cy: 260, code: 'L5' }, // Y2：居中基础照明筒灯不误报
        { id: 'sp-ok', deviceType: 'spotlight', cx: 132, cy: 350, code: 'L3' }, // 距西边 320mm (合规)
        {
          id: 'sw-ok',
          deviceType: 'switch-2',
          cx: 105,
          cy: 160,
          code: 'K1',
          extra: { neutralConfirmed: true },
        },
        {
          id: 'sw-orphan',
          deviceType: 'switch-1',
          cx: 980,
          cy: 420,
          code: 'K2',
          extra: { neutralConfirmed: true },
        }, // 书房无灯且距客厅灯 >3.5m
        { id: 'n1', deviceType: 'ac-router', cx: 400, cy: 450, code: 'N1' },
      ],
    })

    const report = auditPointMap({ scene })
    expect(report.mode).toBe('2d_fallback')
    const lighting = report.findings.filter((f) => f.category === 'lighting_circuit')
    expect(lighting.find((f) => f.pointId === 'sp-close' && f.severity === 'error')).toBeTruthy()
    const farWarnings = lighting.filter((f) => f.ruleId === 'downlight-wall-too-far')
    expect(farWarnings).toHaveLength(1) // Y2：同房多盏射灯聚合 1 条且不包含 dl-center
    expect(farWarnings[0]?.id).toBe('light-wall-far:sh-1:area-living')
    expect(farWarnings[0]?.relatedPointIds).toEqual(['sp-far', 'sp-far-2'])
    expect(lighting.find((f) => f.pointId === 'dl-center')).toBeUndefined()
    expect(lighting.find((f) => f.pointId === 'sp-ok')).toBeUndefined()
    // Y1：孤立开关降级为 warning，不阻塞
    expect(lighting.find((f) => f.pointId === 'sw-orphan' && f.severity === 'warning')).toBeTruthy()
    expect(lighting.find((f) => f.pointId === 'sw-ok')).toBeUndefined()
  })

  it('规则 6（2D/3D）：按安装面分组判重叠、联排 86 墙盒不误报、覆盖告警带 sheetKey 前缀', () => {
    const scene = makeScene({
      areas: [
        // 600×500 units @ 10mm/unit = 6m×5m = 30㎡ 大客厅
        {
          id: 'area-big',
          name: '大横厅',
          areaType: 'living',
          x: 100,
          y: 100,
          width: 600,
          height: 500,
        },
      ],
      points: [
        { id: 'p-a', deviceType: 'socket', cx: 200, cy: 200, code: 'Z1' },
        { id: 'p-dup', deviceType: 'socket', cx: 203, cy: 200, code: 'Z2' }, // 30mm (<60 重复误贴 => error)
        { id: 'p-gang', deviceType: 'switch-2', cx: 218, cy: 200, code: 'K1' }, // 180mm 联排墙盒 => 零误报
        { id: 'p-ceil-1', deviceType: 'ceiling-light', cx: 200, cy: 200, code: 'L1' }, // 与墙面插座不同安装面 => 零误报
        { id: 'p-ceil-2', deviceType: 'ceiling-light', cx: 220, cy: 200, code: 'L2' }, // 同吸顶面 200mm => warning
        { id: 'p-far', deviceType: 'ac-router', cx: 600, cy: 500, code: 'N0' }, // G16：弱电箱 AC 路由不计入房间 WiFi 覆盖
      ],
    })
    const report = auditPointMap({ scene })
    const spacing = report.findings.filter((f) => f.category === 'spacing_coverage')
    const overlaps = spacing.filter((f) => f.ruleId === 'device-overlap')
    expect(
      overlaps.find((f) => f.id === 'overlap:p-a:p-dup' && f.severity === 'error'),
    ).toBeTruthy()
    expect(overlaps.find((f) => f.id.includes('p-gang'))).toBeUndefined()
    expect(overlaps.find((f) => f.id.includes('p-a') && f.id.includes('p-ceil-1'))).toBeUndefined()
    expect(
      overlaps.find((f) => f.id === 'overlap:p-ceil-1:p-ceil-2' && f.severity === 'warning'),
    ).toBeTruthy()
    expect(spacing.some((f) => f.id === 'coverage-radar:sh-1:area-big')).toBe(true)
    expect(spacing.some((f) => f.id === 'coverage-ap:sh-1:area-big')).toBe(true)

    // 补配人体雷达 + 吸顶 AP 后大房间覆盖告警消失
    const covered = makeScene({
      areas: [
        {
          id: 'area-big',
          name: '大横厅',
          areaType: 'living',
          x: 100,
          y: 100,
          width: 600,
          height: 500,
        },
      ],
      points: [
        { id: 's1', deviceType: 'motion-sensor', cx: 400, cy: 350, code: 'S1' },
        { id: 'ap1', deviceType: 'ceiling-ap', cx: 480, cy: 350, code: 'N1' },
        { id: 'g1', deviceType: 'gateway', cx: 150, cy: 150, code: 'G1' },
      ],
    })
    const coveredReport = auditPointMap({ scene: covered })
    expect(
      coveredReport.findings.filter(
        (f) => f.ruleId === 'large-room-missing-radar' || f.ruleId === 'large-room-missing-ap',
      ),
    ).toHaveLength(0)
  })

  it('3D twinPayload 直接输入与忽略机制（filterAuditFindings）全链路同源且准确', () => {
    const shell = makeBasicShell()
    const payload: EeveeProjectTwinPayload = {
      projectId: 'proj-768',
      projectName: '测试大平层',
      sheet: { id: 'sh-1', name: '一层', width: SHEET.width, height: SHEET.height, x: 0, y: 0 },
      areas: [
        {
          id: 'a1',
          name: '客厅',
          areaType: 'living',
          x: 0,
          y: 0,
          width: SHEET.width,
          height: SHEET.height,
        },
      ],
      points: [
        {
          id: 'pt-door-sw',
          code: 'K1',
          deviceType: 'switch-2',
          rx: 1900 / 10000,
          ry: 420 / 8000,
          areaId: 'a1',
        },
        {
          id: 'pt-light',
          code: 'L1',
          deviceType: 'ceiling-light',
          rx: 5000 / 10000,
          ry: 4000 / 8000,
          areaId: 'a1',
        },
        {
          id: 'pt-router',
          code: 'N1',
          deviceType: 'ac-router',
          rx: 8000 / 10000,
          ry: 6000 / 8000,
          areaId: 'a1',
        },
      ],
      shell,
    }

    const report = auditPointMap({ twinPayload: payload })
    expect(report.mode).toBe('3d_geometry')
    expect(report.validPointCount).toBe(3)
    const doorErr = report.findings.find((f) => f.id === 'door-swing:pt-door-sw:door-entry')
    expect(doorErr).toBeTruthy()
    expect(doorErr?.severity).toBe('error')
    expect(doorErr?.coords).toHaveLength(2)

    // 忽略全部问题后应返回 0 活跃问题 & 「体检 ✓」
    expect(auditIgnoreStorageKey('proj-768')).toBe('fmkj:point-map:audit-ignored:proj-768')
    const allIds = report.findings.map((f) => f.id)
    const filtered = filterAuditFindings(report, allIds)
    expect(filtered.active).toHaveLength(0)
    expect(filtered.ignored).toHaveLength(allIds.length)
    expect(filtered.errorCount).toBe(0)
    expect(filtered.warningCount).toBe(0)
    expect(filtered.summaryText).toBe('体检 ✓')
  })

  it('3D wall_attach/relative_to 家具解析、2D 全量降级规则与无坐标 3D 载荷安全防误报', () => {
    // 1. wall_attach 衣柜 + relative_to 高柜的 3D 碰撞解析
    const wallShell = makeBasicShell({
      openings: [],
      furniture: [
        {
          id: 'w-wardrobe',
          assetId: 'wardrobe',
          label: '贴墙衣柜',
          roomId: 'room-living',
          placement: {
            mode: 'wall_attach',
            wallId: 'w-north',
            side: 'right',
            anchor: 'start',
            offsetAlongWall: 1500,
            wallGap: 20,
          },
          size: { width: 1600, depth: 600, height: 2400 },
        },
      ],
    })
    const [sx, sy] = mmToScene(1500, 380) // 位于贴墙衣柜正内部 (y in [120..720])
    const resWall = auditPointMap({
      scene: makeScene({
        mmPerUnit: null,
        points: [
          { id: 'sock-wall', deviceType: 'socket', cx: sx, cy: sy, code: 'Z1' },
          {
            id: 'n1',
            deviceType: 'ac-router',
            cx: mmToScene(6000, 4000)[0],
            cy: mmToScene(6000, 4000)[1],
            code: 'N1',
          },
        ],
      }),
      twin3d: { version: 2, defaultSheetId: 'sh-1', sheets: { 'sh-1': wallShell } },
      sheetId: 'sh-1',
    })
    expect(resWall.mode).toBe('3d_geometry')
    expect(resWall.findings.some((f) => f.id === 'furniture-overlap:sock-wall:w-wardrobe')).toBe(
      true,
    )

    // 2. 2D 降级：开关撞门锁 + AP 挤墙角（雷达墙角不误报 G14）+ 无 3D 时不误报 hvac-vrf（G15）+ 电动窗帘远离窗边
    const fallback2d = auditPointMap({
      scene: makeScene({
        areas: [
          { id: 'a-1', name: '卧室', areaType: 'bedroom', x: 100, y: 100, width: 400, height: 400 },
        ],
        points: [
          { id: 'lk', deviceType: 'smart-lock', cx: 110, cy: 200, code: 'D1' },
          {
            id: 'sw',
            deviceType: 'switch-2',
            cx: 122,
            cy: 200,
            code: 'K1',
            extra: { neutralConfirmed: true },
          }, // 120mm < 220mm
          { id: 'rd', deviceType: 'motion-sensor', cx: 108, cy: 108, code: 'S1' }, // G14：墙角雷达标准安装位不误报
          { id: 'ap-corner', deviceType: 'ap-node', cx: 492, cy: 108, code: 'N2' }, // 墙角 AP 报 corner-occlusion-2d
          { id: 'vrf', deviceType: 'vrf-controller', cx: 300, cy: 140, code: 'AC1' },
          { id: 'tr', deviceType: 'track-light', cx: 330, cy: 140, code: 'L1' }, // G15：2D 无 3D 壳体不以墙面面板当风管机
          { id: 'cur', deviceType: 'curtain-track', cx: 300, cy: 300, code: 'C1' }, // 距四边均 2000mm > 650mm
          { id: 'z1', deviceType: 'socket', cx: 340, cy: 300, code: 'Z1' },
          { id: 'n1', deviceType: 'ac-router', cx: 450, cy: 450, code: 'N1' },
        ],
      }),
    })
    expect(fallback2d.mode).toBe('2d_fallback')
    expect(fallback2d.findings.some((f) => f.id === 'door-swing-2d:sw:lk')).toBe(true)
    expect(fallback2d.findings.some((f) => f.id === 'corner-occlusion-2d:rd')).toBe(false)
    expect(fallback2d.findings.some((f) => f.id === 'corner-occlusion-2d:ap-corner')).toBe(true)
    expect(fallback2d.findings.some((f) => f.id === 'hvac-vrf:tr:vrf')).toBe(false)
    expect(fallback2d.findings.some((f) => f.id === 'curtain-edge-2d:cur')).toBe(true)

    // 3. 3D 载荷中缺少坐标的测试点位不应误报互相重叠
    const noCoordsReport = auditPointMap({
      twinPayload: {
        projectId: 'p-nocoord',
        projectName: '无坐标载荷',
        sheet: { id: 'sh-1', name: '一层', width: SHEET.width, height: SHEET.height, x: 0, y: 0 },
        points: [
          { id: 'p1', code: 'L1', deviceType: 'ceiling-light' },
          { id: 'p2', code: 'N1', deviceType: 'ac-router' },
        ],
        shell: makeBasicShell({ openings: [] }),
      },
    })
    expect(noCoordsReport.findings.filter((f) => f.ruleId === 'device-overlap')).toHaveLength(0)
  })

  it('R1 回归：历史 v1 单层 twin3d + 两张图纸 + sheetId=2F 时绝不把 1F 壳体串层套到 2F（mode === 2d_fallback）', () => {
    const file1 = 'file-f1'
    const file2 = 'file-f2'
    const sh1 = ps.buildSheetElements({
      index: 0,
      name: '一层平面图',
      fileId: file1,
      sheetId: 'sh-1f',
    })
    const sh2 = ps.buildSheetElements({
      index: 1,
      name: '二层平面图',
      fileId: file2,
      sheetId: 'sh-2f',
    })
    sh1[0]!.customData = { ...sh1[0]!.customData, mmPerUnit: 10, scaleSource: 'manual' }
    sh2[0]!.customData = { ...sh2[0]!.customData, mmPerUnit: 10, scaleSource: 'manual' }

    const sh2X = sh2[0]!.x
    const sh2Y = sh2[0]!.y
    const pt1 = ps.buildPointElements({
      deviceType: 'switch-2',
      cx: 200,
      cy: 200,
      code: 'K1',
      productId: null,
    })
    const pt2 = ps.buildPointElements({
      deviceType: 'switch-2',
      cx: sh2X + 190,
      cy: sh2Y + 42,
      code: 'K2',
      productId: null,
    })
    const scene: ps.StoredScene = {
      elements: [...sh1, ...sh2, ...pt1, ...pt2],
      files: {
        [file1]: { id: file1, dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
        [file2]: { id: file2, dataURL: '/demo-plans/gy-1f-light.png', mimeType: 'image/png' },
        [markerFileId('switch-2')]: ps.markerFile('switch-2'),
      },
    }
    const legacyV1Shell = makeBasicShell()
    const report2f = auditPointMap({ scene, twin3d: legacyV1Shell, sheetId: 'sh-2f' })
    expect(report2f.mode).toBe('2d_fallback')
    expect(report2f.findings.some((f) => f.category === 'door_swing_conflict')).toBe(false)

    const report1f = auditPointMap({ scene, twin3d: legacyV1Shell, sheetId: 'sh-1f' })
    expect(report1f.mode).toBe('3d_geometry')
  })

  it('R2 回归：未标定比例 2D 图纸且无 3D 壳体时跳过毫米级 error 规则并给出「未标定比例，以下仅作参考」提示', () => {
    const uncalScene = makeScene({
      mmPerUnit: null,
      areas: [
        {
          id: 'a-big',
          name: '大客厅',
          areaType: 'living',
          x: 100,
          y: 100,
          width: 600,
          height: 500,
        },
      ],
      points: [
        { id: 'sp-1', deviceType: 'spotlight', cx: 105, cy: 200, code: 'L1' },
        { id: 'sw-1', deviceType: 'switch-2', cx: 120, cy: 200, code: 'K1' },
        { id: 'z-1', deviceType: 'socket', cx: 121, cy: 200, code: 'Z1' },
      ],
    })
    const report = auditPointMap({ scene: uncalScene })
    expect(report.mode).toBe('2d_fallback')
    expect(report.calibrated).toBe(false)
    expect(report.errorCount).toBe(0)
    expect(
      report.findings.some(
        (f) => f.ruleId === 'uncalibrated-scale' && f.title.includes('未标定比例'),
      ),
    ).toBe(true)
    expect(report.findings.some((f) => f.ruleId === 'power-zero-fire-box')).toBe(true)
    expect(report.findings.some((f) => f.ruleId === 'downlight-wall-too-close')).toBe(false)
  })

  it('Y3 + G12 回归：冰箱/洗烘塔旁专用插座豁免重叠 error，衣柜仍报 error，且倒序 relative_to 家具正常解析', () => {
    const shell = makeBasicShell({
      openings: [],
      furniture: [
        // G12：relative_to 放在目标家具之前，多遍拓扑解析后仍能精准落位
        {
          id: 'furn-rel-wardrobe',
          assetId: 'wardrobe',
          label: '关联高柜',
          placement: {
            mode: 'relative_to',
            targetItemId: 'furn-fridge',
            relation: 'right',
            gap: 200,
          },
          size: { width: 1000, depth: 600, height: 2400 },
        },
        {
          id: 'furn-fridge',
          assetId: 'fridge_double',
          label: '双开门冰箱',
          placement: { mode: 'world', position: [3000, 1000], rotationDeg: 0 },
          size: { width: 900, depth: 700, height: 1850 },
        },
      ],
    })
    const [fridgeSockX, fridgeSockY] = mmToScene(3000, 1000)
    // furn-rel-wardrobe 中心在 x = 3000 + 450 + 500 + 200 = 4150, y = 1000
    const [wardrobeSockX, wardrobeSockY] = mmToScene(4150, 1000)
    const scene = makeScene({
      mmPerUnit: null,
      points: [
        { id: 'sock-fridge', deviceType: 'socket', cx: fridgeSockX, cy: fridgeSockY, code: 'Z1' },
        {
          id: 'sock-wardrobe',
          deviceType: 'socket',
          cx: wardrobeSockX,
          cy: wardrobeSockY,
          code: 'Z2',
        },
      ],
    })
    const report = auditPointMap({ scene, twin3d: shell })
    const occ = report.findings.filter((f) => f.category === 'furniture_occlusion')
    expect(occ.find((f) => f.pointId === 'sock-fridge')).toBeUndefined()
    expect(
      occ.find(
        (f) =>
          f.id === 'furniture-overlap:sock-wardrobe:furn-rel-wardrobe' && f.severity === 'error',
      ),
    ).toBeTruthy()
  })

  it('3D 壳体无 rooms 且 2D 图纸未标定时，不退回未标定 2D 区域框伪造超大面积告警', () => {
    const basePayload = {
      projectId: 'proj-3d-clean',
      projectName: '3D 洁净校验',
      sheet: { id: 'sh-1', name: '一层', width: SHEET.width, height: SHEET.height, x: 0, y: 0 },
      areas: [
        {
          id: 'a1',
          name: '客厅',
          areaType: 'living' as const,
          x: 0,
          y: 0,
          width: SHEET.width,
          height: SHEET.height,
        },
      ],
      points: [
        {
          id: 'pt-ac',
          code: 'N1',
          deviceType: 'ac-router',
          rx: 5000 / 10000,
          ry: 4000 / 8000,
          areaId: 'a1',
        },
        {
          id: 'pt-radar',
          code: 'S1',
          deviceType: 'motion-sensor',
          rx: 6000 / 10000,
          ry: 4000 / 8000,
          areaId: 'a1',
        },
      ],
      shell: {
        walls: [
          {
            id: 'w-n',
            start: [0, 0] as [number, number],
            end: [10000, 0] as [number, number],
            thickness: 200,
            type: 'exterior' as const,
          },
          {
            id: 'w-e',
            start: [10000, 0] as [number, number],
            end: [10000, 8000] as [number, number],
            thickness: 200,
            type: 'exterior' as const,
          },
          {
            id: 'w-s',
            start: [10000, 8000] as [number, number],
            end: [0, 8000] as [number, number],
            thickness: 200,
            type: 'exterior' as const,
          },
          {
            id: 'w-w',
            start: [0, 8000] as [number, number],
            end: [0, 0] as [number, number],
            thickness: 200,
            type: 'exterior' as const,
          },
        ],
        openings: [],
        rooms: [],
        furniture: [],
      },
    }

    const cleanReport = auditPointMap({ twinPayload: basePayload })
    expect(cleanReport.mode).toBe('3d_geometry')
    expect(cleanReport.calibrated).toBe(true)
    expect(cleanReport.findings).toHaveLength(0)

    // 一旦 3D 壳体包含真实 80㎡ 客厅多边形，则仍准确按真实 3D 面积报缺 WiFi AP（G16：ac-router 不算房间 AP）
    const withRoomReport = auditPointMap({
      twinPayload: {
        ...basePayload,
        shell: {
          ...basePayload.shell,
          rooms: [
            {
              id: 'r1',
              name: '客厅',
              type: 'living',
              polygon: [
                [0, 0],
                [10000, 0],
                [10000, 8000],
                [0, 8000],
              ],
            },
          ],
        },
      },
    })
    expect(withRoomReport.findings.some((f) => f.id === 'coverage-ap:sh-1:r1')).toBe(true)
    expect(withRoomReport.findings.find((f) => f.id === 'coverage-ap:sh-1:r1')?.title).toContain(
      '80㎡',
    )
  })
})

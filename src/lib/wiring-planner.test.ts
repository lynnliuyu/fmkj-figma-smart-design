import { describe, expect, it } from 'vitest'

import {
  buildFilletedSvgPath,
  buildSceneFromEeveeProject,
  buildSceneFromUploadedImage,
  classifyEeveeDeviceToWiringSystem,
  computeBackdropCanvasSize,
  computeImageFitRect,
  computeWiringLayout,
  createDefaultWiringScene,
  mapNormalizedPointToBackdrop,
  offsetPolyline,
  rotateWallSide,
  SAMPLE_FLOORPLAN_SPEC,
  simplifyPolyline,
} from './wiring-planner'

describe('wiring-planner · 纯几何布管与平行车道算法', () => {
  it('offsetPolyline 对斜向折线生成严格等距平行偏移且无 NaN', () => {
    const spine = [
      [730, 812],
      [656, 748],
      [462, 616],
      [454, 278],
    ] as const
    const left = offsetPolyline(spine, 12)
    const right = offsetPolyline(spine, -12)

    expect(left).toHaveLength(spine.length)
    expect(right).toHaveLength(spine.length)
    for (const p of [...left, ...right]) {
      expect(Number.isFinite(p[0])).toBe(true)
      expect(Number.isFinite(p[1])).toBe(true)
    }
    // 起点处左右偏移间距严格等于 24px
    const startGap = Math.hypot(left[0]![0] - right[0]![0], left[0]![1] - right[0]![1])
    expect(startGap).toBeCloseTo(24, 2)
  })

  it('buildFilletedSvgPath 在折角处生成平滑圆弧命令（A）且弧长小于原尖折线', () => {
    const pts = [
      [0, 200],
      [0, 0],
      [200, 0],
    ] as const
    const sharpLen = 400
    const res = buildFilletedSvgPath(pts, 36, 0)
    expect(res.svgPath).toContain(' A ')
    expect(res.bendCount).toBe(1)
    expect(res.lengthPx).toBeLessThan(sharpLen)
    expect(res.lengthPx).toBeGreaterThan(360)
  })

  it('simplifyPolyline 合并过近点与共线点', () => {
    const simplified = simplifyPolyline([
      [0, 0],
      [1, 0],
      [50, 0],
      [100, 0],
      [100, 100],
    ])
    expect(simplified).toEqual([
      [0, 0],
      [100, 0],
      [100, 100],
    ])
  })
})

describe('wiring-planner · 默认三室两厅样板与强弱电分离成束', () => {
  it('内置样板覆盖全屋三室两厅空间与强/弱/给水三套系统', () => {
    const scene = createDefaultWiringScene()
    expect(scene.width).toBe(SAMPLE_FLOORPLAN_SPEC.width)
    expect(scene.height).toBe(SAMPLE_FLOORPLAN_SPEC.height)
    expect(scene.panels.map((p) => p.system).sort()).toEqual(['strong', 'weak'])
    expect(scene.trunk.length).toBeGreaterThanOrEqual(4)
    expect(scene.nodes.filter((n) => n.system === 'strong').length).toBeGreaterThanOrEqual(16)
    expect(scene.nodes.filter((n) => n.system === 'weak').length).toBeGreaterThanOrEqual(5)
    expect(scene.nodes.filter((n) => n.system === 'water').length).toBeGreaterThanOrEqual(3)
  })

  it('走廊主干多条红管车道互不重叠，且弱电蓝管束与强电红管束保持安全分离间距', () => {
    const scene = createDefaultWiringScene()
    const layout = computeWiringLayout(scene, 'sweep')

    const strongTrunk = layout.conduits.filter((c) => c.system === 'strong' && c.usesTrunk)
    const weakTrunk = layout.conduits.filter((c) => c.system === 'weak' && c.usesTrunk)

    expect(strongTrunk.length).toBeGreaterThanOrEqual(5)
    expect(weakTrunk.length).toBeGreaterThanOrEqual(2)

    // 每条主干红管的车道偏置唯一，相邻间距 >= 6px，绝不糊成一团
    const strongOffsets = [...strongTrunk.map((c) => c.laneOffsetPx)].sort((a, b) => a - b)
    for (let i = 1; i < strongOffsets.length; i++) {
      expect(strongOffsets[i]! - strongOffsets[i - 1]!).toBeGreaterThanOrEqual(5.5)
    }

    // 主干弱电蓝管最内侧车道与强电最外侧车道保持 >= 15px 规范隔离带
    const maxStrong = Math.max(...strongOffsets)
    const minWeak = Math.min(...weakTrunk.map((c) => c.laneOffsetPx))
    expect(minWeak - maxStrong).toBeGreaterThanOrEqual(15)

    // 每条管线均生成合法 SVG path 且包含圆弧过渡
    for (const c of layout.conduits) {
      expect(c.svgPath.startsWith('M ')).toBe(true)
      expect(c.svgPath).not.toContain('NaN')
      expect(c.lengthMeters).toBeGreaterThan(0)
    }
  })

  it('活线大弯模式较横平竖直模式更省管，且工程量估算完整闭合', () => {
    const scene = createDefaultWiringScene()
    const sweep = computeWiringLayout(scene, 'sweep')
    const ortho = computeWiringLayout(scene, 'orthogonal')

    const sweepTotal = sweep.estimate.strongPipeMeters + sweep.estimate.weakPipeMeters
    const orthoTotal = ortho.estimate.strongPipeMeters + ortho.estimate.weakPipeMeters
    expect(sweepTotal).toBeLessThan(orthoTotal)
    expect(sweep.estimate.savedMetersVsOther).toBeGreaterThan(0)
    expect(sweep.estimate.savedPercentVsOther).toBeGreaterThan(0)
    expect(ortho.estimate.savedMetersVsOther).toBeLessThan(0)

    // 强电穿线按 3 芯估算、弱电按 >1 冗余估算
    expect(sweep.estimate.strongWireMeters).toBeGreaterThan(sweep.estimate.strongPipeMeters * 2.8)
    expect(sweep.estimate.weakWireMeters).toBeGreaterThan(sweep.estimate.weakPipeMeters)
    expect(sweep.estimate.byRoom.length).toBeGreaterThanOrEqual(6)
    expect(sweep.estimate.strongBoxCount).toBe(
      scene.nodes.filter((n) => n.system === 'strong').length,
    )
    expect(sweep.estimate.weakBoxCount).toBe(scene.nodes.filter((n) => n.system === 'weak').length)
  })
})

describe('wiring-planner · Eevee 项目自动映射与本地上传底图', () => {
  it('将灯具/开关/插座/空调/窗帘映射为强电，将 AP/网关/摄像头/中控屏映射为弱电', () => {
    for (const strongType of [
      'downlight',
      'switch-3',
      'socket',
      'curtain-track',
      'vrf-controller',
    ]) {
      expect(classifyEeveeDeviceToWiringSystem(strongType), strongType).toBe('strong')
    }
    for (const weakType of ['ceiling-ap', 'ap-node', 'gateway', 'camera', 'touch-panel']) {
      expect(classifyEeveeDeviceToWiringSystem(weakType), weakType).toBe('weak')
    }
  })

  it('buildSceneFromEeveeProject 保留图纸比例尺并产出完整可布管场景', () => {
    const scene = buildSceneFromEeveeProject({
      projectId: 'p-1',
      projectName: '御翠园 8-101',
      sheetId: 's-1',
      sheetName: '一层平面',
      url: '/demo-plans/plan1.png',
      width: 1200,
      height: 800,
      mmPerUnit: 10,
      areas: [
        {
          id: 'a-ent',
          name: '玄关',
          areaType: 'entrance',
          rx0: 0.78,
          ry0: 0.75,
          rx1: 0.94,
          ry1: 0.95,
        },
        { id: 'a-liv', name: '客厅', areaType: 'living', rx0: 0.1, ry0: 0.4, rx1: 0.55, ry1: 0.85 },
      ],
      points: [
        {
          id: 'pt-1',
          deviceType: 'downlight',
          code: 'L01',
          rx: 0.25,
          ry: 0.5,
          roomName: '客厅',
          areaId: 'a-liv',
        },
        {
          id: 'pt-2',
          deviceType: 'switch-3',
          code: 'K01',
          rx: 0.14,
          ry: 0.62,
          roomName: '客厅',
          areaId: 'a-liv',
        },
        {
          id: 'pt-3',
          deviceType: 'ceiling-ap',
          code: 'N01',
          rx: 0.35,
          ry: 0.55,
          roomName: '客厅',
          areaId: 'a-liv',
        },
        {
          id: 'pt-4',
          deviceType: 'camera',
          code: 'V01',
          rx: 0.82,
          ry: 0.82,
          roomName: '玄关',
          areaId: 'a-ent',
        },
      ],
    })

    expect(scene.floorplanKind).toBe('project')
    expect(scene.backgroundUrl).toBe('/demo-plans/plan1.png')
    expect(scene.nodes.filter((n) => n.system === 'strong')).toHaveLength(2)
    expect(scene.nodes.filter((n) => n.system === 'weak')).toHaveLength(2)

    const layout = computeWiringLayout(scene, 'sweep')
    expect(layout.conduits.length).toBeGreaterThanOrEqual(3)
    expect(layout.estimate.strongPipeMeters).toBeGreaterThan(0)
    expect(layout.estimate.weakPipeMeters).toBeGreaterThan(0)
  })

  it('buildSceneFromUploadedImage 根据参考宽度正确计算比例尺', () => {
    const scene = buildSceneFromUploadedImage({
      name: 'my-flat.png',
      dataUrl: 'data:image/png;base64,AAA=',
      imageWidth: 1600,
      imageHeight: 1200,
      referenceWidthMeters: 12,
    })
    expect(scene.floorplanKind).toBe('upload')
    expect(scene.title).toBe('my-flat')
    expect(scene.mmPerPx).toBeCloseTo((12 * 1000) / scene.imageRect.width, 1)
  })

  it('严格 1:1 底图坐标映射：宽图 16:9 与竖图 3:4 导入 (0.5, 0.5) / (0.1, 0.9) 精确落于底图像素、误差 < 0.5px', () => {
    const cases = [
      { label: '16:9 宽图', width: 1920, height: 1080 },
      { label: '3:4 竖图', width: 900, height: 1200 },
      { label: '350m2 超高竖图', width: 1440, height: 2160 },
    ]

    for (const c of cases) {
      const size = computeBackdropCanvasSize(c.width, c.height)
      const rect = computeImageFitRect(size.width, size.height, c.width, c.height)
      // 画布与底图宽高比一致，无强制钳制产生的大幅留白
      expect(Math.abs(rect.width / rect.height - c.width / c.height), c.label).toBeLessThan(0.002)
      expect(Math.abs(size.width - rect.width), `${c.label} x margin`).toBeLessThan(1)
      expect(Math.abs(size.height - rect.height), `${c.label} y margin`).toBeLessThan(1)

      const scene = buildSceneFromEeveeProject({
        projectId: `p-${c.label}`,
        projectName: c.label,
        sheetId: 's-1',
        sheetName: '一层',
        url: '/demo-plans/gy-1f-light.png',
        width: c.width,
        height: c.height,
        mmPerUnit: 10,
        areas: [],
        points: [
          {
            id: 'center',
            deviceType: 'downlight',
            code: 'L1',
            rx: 0.5,
            ry: 0.5,
            roomName: '客厅',
            areaId: null,
          },
          {
            id: 'corner',
            deviceType: 'switch-2',
            code: 'K1',
            rx: 0.1,
            ry: 0.9,
            roomName: '客厅',
            areaId: null,
          },
          {
            id: 'edge',
            deviceType: 'socket',
            code: 'S1',
            rx: 0.015,
            ry: 0.985,
            roomName: '客厅',
            areaId: null,
          },
        ],
      })

      const expectedCenter = mapNormalizedPointToBackdrop(0.5, 0.5, scene.imageRect)
      const expectedCorner = mapNormalizedPointToBackdrop(0.1, 0.9, scene.imageRect)
      const expectedEdge = mapNormalizedPointToBackdrop(0.015, 0.985, scene.imageRect)

      const nCenter = scene.nodes.find((n) => n.id === 'proj-center')!
      const nCorner = scene.nodes.find((n) => n.id === 'proj-corner')!
      const nEdge = scene.nodes.find((n) => n.id === 'proj-edge')!

      // 断言反算回底图像素的误差严格 < 0.5px
      expect(
        Math.hypot(nCenter.x - expectedCenter[0], nCenter.y - expectedCenter[1]),
        `${c.label} center`,
      ).toBeLessThan(0.5)
      expect(
        Math.hypot(nCorner.x - expectedCorner[0], nCorner.y - expectedCorner[1]),
        `${c.label} corner`,
      ).toBeLessThan(0.5)
      expect(
        Math.hypot(nEdge.x - expectedEdge[0], nEdge.y - expectedEdge[1]),
        `${c.label} edge`,
      ).toBeLessThan(0.5)

      // 归一化反推严格吻合原 rx / ry（误差 < 0.5px / dim）
      const backRx = (nCorner.x - scene.imageRect.x) / scene.imageRect.width
      const backRy = (nCorner.y - scene.imageRect.y) / scene.imageRect.height
      expect(Math.abs(backRx - 0.1) * scene.imageRect.width, `${c.label} rx px`).toBeLessThan(0.5)
      expect(Math.abs(backRy - 0.9) * scene.imageRect.height, `${c.label} ry px`).toBeLessThan(0.5)

      // 顶面筒灯居中零偏移，墙面开关自动推断贴墙方向
      expect(nCenter.side).toBe('center')
      expect(nCorner.side).not.toBe('center')
    }
  })

  it('跨房强电分桶按房间独立计数，且 rotateWallSide 按顺时针 4 向循环', () => {
    const scene = buildSceneFromEeveeProject({
      projectId: 'p-rooms',
      projectName: '跨房测试',
      sheetId: 's-1',
      sheetName: '一层',
      url: '/demo-plans/gy-1f-light.png',
      width: 1200,
      height: 800,
      mmPerUnit: 10,
      areas: [],
      points: [
        {
          id: '1',
          deviceType: 'downlight',
          code: 'L1',
          rx: 0.2,
          ry: 0.2,
          roomName: '客厅',
          areaId: null,
        },
        {
          id: '2',
          deviceType: 'downlight',
          code: 'L2',
          rx: 0.5,
          ry: 0.2,
          roomName: '主卧',
          areaId: null,
        },
        {
          id: '3',
          deviceType: 'downlight',
          code: 'L3',
          rx: 0.8,
          ry: 0.2,
          roomName: '餐厅',
          areaId: null,
        },
        {
          id: '4',
          deviceType: 'downlight',
          code: 'L4',
          rx: 0.25,
          ry: 0.25,
          roomName: '客厅',
          areaId: null,
        },
        {
          id: '5',
          deviceType: 'downlight',
          code: 'L5',
          rx: 0.3,
          ry: 0.25,
          roomName: '客厅',
          areaId: null,
        },
        {
          id: '6',
          deviceType: 'downlight',
          code: 'L6',
          rx: 0.35,
          ry: 0.25,
          roomName: '客厅',
          areaId: null,
        },
      ],
    })

    const living = scene.nodes.filter((n) => n.room === '客厅')
    expect(living.map((n) => n.circuitGroup)).toEqual([
      '客厅-strong-0',
      '客厅-strong-0',
      '客厅-strong-0',
      '客厅-strong-1',
    ])
    expect(scene.nodes.find((n) => n.room === '主卧')?.circuitGroup).toBe('主卧-strong-0')
    expect(scene.nodes.find((n) => n.room === '餐厅')?.circuitGroup).toBe('餐厅-strong-0')

    expect(rotateWallSide('top')).toBe('right')
    expect(rotateWallSide('right')).toBe('bottom')
    expect(rotateWallSide('bottom')).toBe('left')
    expect(rotateWallSide('left')).toBe('top')
    expect(rotateWallSide('center')).toBe('top')
  })
})

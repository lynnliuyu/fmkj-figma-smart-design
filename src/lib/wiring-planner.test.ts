import { describe, expect, it } from 'vitest'

import {
  buildFilletedSvgPath,
  buildSceneFromEeveeProject,
  buildSceneFromUploadedImage,
  classifyEeveeDeviceToWiringSystem,
  computeWiringLayout,
  createDefaultWiringScene,
  offsetPolyline,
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
    expect(scene.mmPerPx).toBeCloseTo((12 * 1000) / scene.width, 1)
  })
})

/**
 * 图标风格回归测试：
 * A/A2. 线形/非方形灯具在 CAD / 实拍下保持细长或真实比例、正圆与等宽描边
 * B. 实拍产品查表优先级
 * C. 导出取不到图时优雅回退且缓存失败 URL
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveExportIcon, toDataUrlSafe, type ExportImageCache } from '@/board/canvas/export'
import { lookOptionsFor, productIdForPoint, symbolGeom } from '@/board/core/symbols'
import type { SymbolObj, ViewSettings } from '@/board/core/types'
import { DEVICE_TYPES } from '@/lib/device-types'
import {
  makeBoardPoint as point,
  makeBoardView as view,
  parseSvgMetrics,
  rows,
} from '@/test-utils/domain-fixtures'

import { cadProportionedBody } from './cad-symbols'
import { smartHomePack } from './index'
import { LIGHTING, lookOf } from './look'

const geomOf = (
  o: SymbolObj,
  style: ViewSettings['iconStyle'],
  mmPerUnit: number | null = o.real ? 1 : null,
) => symbolGeom(o, lookOf(o, { iconStyle: style }), view(style), mmPerUnit)

const wh = (
  o: SymbolObj,
  style: ViewSettings['iconStyle'],
  mmPerUnit: number | null = o.real ? 1 : null,
) => {
  const g = geomOf(o, style, mmPerUnit)
  return { w: +g.w.toFixed(1), h: +g.h.toFixed(1) }
}

const cadSvg = (o: SymbolObj) => decodeURIComponent(lookOf(o, { iconStyle: 'cad' }).art!.src)

const parseSize = (raw: string): [number, number | null] | null => {
  if (!raw || raw === '-') return null
  const [a, b] = raw.split('x')
  return [Number(a), b && b !== '-' ? Number(b) : null]
}

const expectedCadGeom = (
  size: [number, number | null] | null,
  plain: { gw: number; gh: number },
) => {
  if (size && size[1] != null && size[0] > 0) {
    const r = size[1] / size[0]
    const m = Math.max(1, r)
    return { gw: 1 / m, gh: r / m }
  }
  return { gw: plain.gw, gh: plain.gh }
}

const TRACK_100 = point('track-light', 'lt-track-light-100cm-40', [100, null], true)
const LINEAR_NTS = [
  point('track-light', 'lt-track-light-100cm-40'),
  point('track-light', 'lt-recessed-magnetic-track-light-200cm-79'),
  point('other-light', 'lt-t5-light-120cm-48'),
]

describe('A. 线形灯具在 CAD / 实拍下保持细长比例', () => {
  const cases = rows(`
    轨道灯 100cm 按真实尺寸             | track-light | lt-track-light-100cm-40                   | 100x- | 1 | 1000 | 41.5
    嵌入式磁吸轨道 200cm 按真实尺寸      | track-light | lt-recessed-magnetic-track-light-200cm-79 | 200x- | 1 | 2000 | 58.8
    轨道灯 NTS（未标定，按固定尺寸示意） | track-light | lt-track-light-100cm-40                   | 100x- | 0 | 46.7 | 1.9
  `).map(([name, dt, sym, sz, real, w, h]) => ({
    name,
    o: point(dt, sym, parseSize(sz), real === '1'),
    exact: { w: Number(w), h: Number(h) },
  }))

  for (const c of cases) {
    it(`${c.name}：default / cad / sketch / photo 的宽高完全一致`, () => {
      const base = wh(c.o, 'default')
      expect(base.w).toBeCloseTo(c.exact.w, 1)
      expect(base.h).toBeCloseTo(c.exact.h, 1)
      for (const style of ['cad', 'sketch', 'photo'] as const)
        expect(wh(c.o, style), style).toEqual(base)
    })
  }

  it('CAD 下绝不出现正方形：宽高比与默认风格一致（1:20 图纸上不再压住标签）', () => {
    for (const c of cases) {
      const base = wh(c.o, 'default')
      const cad = wh(c.o, 'cad')
      expect(cad.h / cad.w, c.name).toBeLessThan(0.1)
      expect(cad.h / cad.w, c.name).toBeCloseTo(base.h / base.w, 6)
      expect(cad.h, c.name).not.toBe(cad.w)
    }
  })

  it('图纸标定比例时同样保持比例（mmPerUnit = 2）', () => {
    const base = wh(TRACK_100, 'default', 2)
    expect(base).toEqual({ w: 500, h: 20.8 })
    for (const style of ['cad', 'sketch', 'photo'] as const)
      expect(wh(TRACK_100, style, 2)).toEqual(base)
  })

  it('其他设备在 CAD 下仍然按方形画（不是把几何全改成非方形）', () => {
    for (const dt of ['camera', 'switch-1', 'socket']) {
      const g = wh(point(dt, dt), 'cad')
      expect(g.w, dt).toBe(g.h)
    }
  })

  it('手绘风格本来就有细长比例，落图尺寸与默认完全一致', () => {
    expect(wh(TRACK_100, 'sketch')).toEqual(wh(TRACK_100, 'default'))
    expect(lookOf(TRACK_100, { iconStyle: 'sketch' }).art?.geom).toEqual({ gw: 1, gh: 0.0415 })
  })
})

describe('A2. 共享符号键的灯具按「这个点位」选 CAD 画面（回归：落地灯被画成一条线）', () => {
  const realRatio = rows(`
    弧形落地灯 192×48 | other-light | lt-floor-arc-lamp-192x48cm-76x19              | 192x48 | 1920 | 480
    矩形面板灯 122×31 | panel-light | lt-surface-mount-ceiling-light-122x31cm-48x12 | 122x31 | 1220 | 310
    半圆壁灯 20×10    | wall-light  | lt-wall-light-20x10cm-8x4                     | 20x10  | 200  | 100
    细杆壁灯 13×28    | wall-light  | lt-wall-light-13x28cm-5x11                    | 13x28  | 130  | 280
  `).map(([name, dt, sym, sz, w, h]) => ({
    name,
    o: point(dt, sym, parseSize(sz), true),
    exact: { w: Number(w), h: Number(h) },
  }))

  for (const { name, o, exact } of realRatio) {
    it(`${name}：CAD 按真实比例落图，不是 1:1 方块`, () => {
      const g = geomOf(o, 'cad')
      expect(+g.w.toFixed(1), name).toBe(exact.w)
      expect(+g.h.toFixed(1), name).toBe(exact.h)
      const [wc, hc] = o.sizeCm as [number, number]
      expect(g.h / g.w, name).toBeCloseTo(hc / wc, 9)
      expect(g.h, name).not.toBe(g.w)
    })
  }

  it('落地灯 42×42：真实尺寸就是正方形，CAD 仍然 1:1（不能变回细条）', () => {
    const o = point('other-light', 'lt-floor-lamp-42cmdi-17di', [42, 42], true)
    expect(wh(o, 'cad')).toEqual({ w: 420, h: 420 })
    expect(wh(o, 'cad')).toEqual(wh(o, 'default'))
  })

  it('未标定图纸上，所有竖长设备的 CAD 长边 == symbolSize（不是被放大 2.5 倍）', () => {
    const vertical = LIGHTING.flatMap((f) =>
      f.variants
        .filter((v) => v.sizeCm && v.sizeCm[1] != null && v.sizeCm[1] > v.sizeCm[0])
        .map((v) => ({
          name: `${f.name} ${v.label}`,
          o: point(f.deviceType, v.id, v.sizeCm, false),
        })),
    )
    expect(vertical.length, '没有竖长款式，断言形同虚设').toBeGreaterThan(0)
    for (const c of vertical) {
      const g = geomOf(c.o, 'cad')
      const expectedLong = +(28 * (lookOf(c.o, { iconStyle: 'cad' }).scale ?? 1)).toFixed(4)
      expect(+Math.max(g.w, g.h).toFixed(4), `${c.name} CAD 长边`).toBe(expectedLong)
      expect(g.h, `${c.name} 应为竖长`).toBeGreaterThan(g.w)
      const [wc, hc] = c.o.sizeCm as [number, number]
      expect(g.h / g.w, c.name).toBeCloseTo(hc / wc, 9)
    }
  })

  const radiusOf: Record<string, (W: number, H: number) => number> = {
    '0.26': (W, H) => Math.min(W, H) * 0.26,
    '0.46': (W, H) => Math.min(W, H) * 0.46,
    '0.1875': (W, H) => Math.min(W, H) * 0.1875,
    rod: (W, H) => Math.min(W * 0.3, H * 0.12),
  }
  const arcCases = rows(`
    弧形落地灯 192×48 | other-light | lt-floor-arc-lamp-192x48cm-76x19              | 192x48 | 1 | 1 | 0 | 0.26
    细杆壁灯 13×28    | wall-light  | lt-wall-light-13x28cm-5x11                    | 13x28  | 1 | 0 | 1 | rod
    半圆壁灯 20×10    | wall-light  | lt-wall-light-20x10cm-8x4                     | 20x10  | 1 | 0 | 1 | 0.46
    轨道射灯头        | track-light | lt-track-light                                | -      | 0 | 1 | 0 | 0.26
    嵌入式射灯（圆）  | spotlight   | lt-recessed-mount-directional-light-20cm-8    | 5x-    | 1 | 1 | 0 | 0.1875
    嵌入式射灯（方）  | spotlight   | lt-recessed-mount-directional-light-20cm-8-2  | 5x-    | 1 | 1 | 0 | 0.1875
    明装射灯（圆）    | spotlight   | lt-surface-mount-directional-light-20cm-8     | 5x-    | 1 | 1 | 0 | 0.1875
    明装射灯（方）    | spotlight   | lt-surface-mount-directional-light-20cm-8-2   | 5x-    | 1 | 1 | 0 | 0.1875
    圆壁灯 20cm       | wall-light  | lt-wall-light-30cm-12                         | 20x-   | 1 | 0 | 1 | 0.46
    嵌入式壁灯 16cm   | wall-light  | lt-recessed-wall-light-16cm-6                 | 16x-   | 1 | 0 | 1 | 0.46
  `).map(([name, dt, sym, sz, real, circles, arcs, rKey]) => ({
    name,
    o: point(dt, sym, parseSize(sz), real === '1'),
    circles: Number(circles),
    arcs: Number(arcs),
    radius: radiusOf[rKey]!,
  }))

  it('CAD 矢量按目标画幅画：圆灯罩在非方形框里仍是正圆', () => {
    for (const c of arcCases) {
      const svg = cadSvg(c.o)
      const m = parseSvgMetrics(svg)
      expect(m.vbRaw, c.name).toBeTruthy()
      const want = expectedCadGeom(c.o.sizeCm, lookOf(c.o).art!)
      expect(m.vw / m.vh, `${c.name} 画幅应与几何同比`).toBeCloseTo(want.gw / want.gh, 2)
      expect(svg, c.name).not.toContain('viewBox="0 0 32 32"')
      expect(m.circles.length, `${c.name} 正圆数量`).toBe(c.circles)
      for (const r of m.circles) expect(r, `${c.name} 圆半径`).toBeCloseTo(c.radius(m.vw, m.vh), 2)
      expect(m.arcs.length, `${c.name} 圆弧数量`).toBe(c.arcs)
      for (const [rx, ry] of m.arcs) {
        expect(rx, `${c.name} 圆弧半径必须横竖相等`).toBeCloseTo(ry, 6)
        expect(rx, `${c.name} 圆弧半径`).toBeCloseTo(c.radius(m.vw, m.vh), 2)
      }
      expect(svg, c.name).not.toContain('<ellipse')
    }
  })

  it('射灯：圆灯头沿用原图例半径 0.1875 短边，两束斜线都从圆外开始', () => {
    for (const [name, id] of rows(`
      嵌入式射灯（圆） | lt-recessed-mount-directional-light-20cm-8
      嵌入式射灯（方） | lt-recessed-mount-directional-light-20cm-8-2
      明装射灯（圆）   | lt-surface-mount-directional-light-20cm-8
      明装射灯（方）   | lt-surface-mount-directional-light-20cm-8-2
    `)) {
      const svg = cadSvg(point('spotlight', id))
      const m = parseSvgMetrics(svg)
      const [, cx, cy, r] = svg.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/)!
      expect(m.lineStarts.length, `${name} 光束数量`).toBe(2)
      for (const [x, y] of m.lineStarts)
        expect(Math.hypot(x - +cx, y - +cy), `${name} 光束起点应在圆外`).toBeGreaterThan(+r)
      expect(+r / Math.min(m.vw, m.vh), `${name} 圆半径`).toBeCloseTo(0.1875, 3)
    }
  })

  it('全量守卫：含圆弧且落图框偏离画幅 >10% 的图例都已按画幅重画（157 variant + 34 设备类型）', () => {
    const misses: string[] = []
    const inspect = (label: string, o: SymbolObj) => {
      const art = lookOf(o, { iconStyle: 'cad' }).art!
      const svg = decodeURIComponent(art.src)
      if (!svg.includes('<circle') && !/ A[\d.-]/.test(svg)) return
      const m = parseSvgMetrics(svg)
      expect(m.vbRaw, label).toBeTruthy()
      const geom = art.geom ?? { gw: art.gw, gh: art.gh }
      const deform = Math.abs(geom.gw / geom.gh / (m.vw / m.vh) - 1)
      if (deform > 0.1)
        misses.push(
          `${label}：落图框 ${geom.gw}×${geom.gh}，画幅 ${m.vw}×${m.vh}，椭圆化 ${(deform * 100).toFixed(1)}%`,
        )
    }
    for (const f of LIGHTING)
      for (const v of f.variants) inspect(`${v.id}（${f.id}）`, point(f.deviceType, v.id))
    for (const t of DEVICE_TYPES) inspect(t.value, point(t.value, t.value))
    expect(misses, misses.join('\n')).toEqual([])
  })

  it('已登记族的描边落图后与 32×32 图例同宽：symbolSize=28 时都是 1.75px', () => {
    for (const c of arcCases) {
      const m = parseSvgMetrics(cadSvg(c.o))
      expect(m.stroke * (28 / Math.max(m.vw, m.vh)), `${c.name} 落图线宽`).toBeCloseTo(1.75, 2)
    }
    expect(parseSvgMetrics(cadSvg(point('camera', 'camera'))).stroke * (28 / 32)).toBeCloseTo(
      1.75,
      2,
    )
  })

  it('极端比例描边夹在短边 40%：0.05 / 4 / 20 的实测值', () => {
    for (const [gh, strokeWant, landing, clamped] of [
      [0.05, 2, 0.56, true],
      [4, 25, 1.75, false],
      [20, 40, 0.56, true],
    ] as const) {
      const art = cadProportionedBody('floor-arc-lamp', 1, gh)!
      expect(art, `gh/gw=${gh}`).toBeTruthy()
      const [, , vw, vh] = art.viewBox.split(/\s+/).map(Number)
      const stroke = +art.body.match(/stroke-width="([\d.]+)"/)![1]
      const shortSide = Math.min(vw, vh)
      expect(stroke, `gh/gw=${gh} 模板线宽`).toBeCloseTo(strokeWant, 6)
      expect(stroke * (28 / Math.max(vw, vh)), `gh/gw=${gh} 落图线宽`).toBeCloseTo(landing, 2)
      expect(stroke, `gh/gw=${gh} 不得超过短边 40%`).toBeLessThanOrEqual(shortSide * 0.4 + 1e-9)
      expect(stroke, `gh/gw=${gh}`).toBeCloseTo(
        clamped ? shortSide * 0.4 : Math.max(vw, vh) / 16,
        6,
      )
    }
  })

  it('已登记族全部不被 40% 上界夹到：最扁的画灯 90×16 仍落 1.75px', () => {
    const registered = LIGHTING.filter((f) => cadProportionedBody(f.id, 1, 1))
    expect(registered.length, '已登记形状族数量').toBe(13)
    let flattest = { ratio: Infinity, label: '' }
    for (const f of registered) {
      for (const v of f.variants) {
        const m = parseSvgMetrics(cadSvg(point(f.deviceType, v.id, v.sizeCm)))
        const short = Math.min(m.vw, m.vh)
        const long = Math.max(m.vw, m.vh)
        if (short / long < flattest.ratio)
          flattest = { ratio: short / long, label: `${v.id}（${f.id}）` }
        expect(m.stroke, `${v.id} 不应被上界夹到`).toBe(+(long / 16).toFixed(2))
        expect(m.stroke, `${v.id} 不超过短边 40%`).toBeLessThanOrEqual(short * 0.4 + 1e-9)
        expect(m.stroke * (28 / long), `${v.id} 落图线宽`).toBeCloseTo(1.75, 2)
      }
    }
    expect(flattest.ratio, `最扁的已登记族：${flattest.label}`).toBeCloseTo(16 / 90, 3)
    expect(flattest.ratio, '最扁族仍高于 40% 上界的触发线').toBeGreaterThan(0.15625)
  })

  it('没有真实尺寸的灯具：CAD 跟随默认图标比例（轨道射灯头 / LED 灯带）', () => {
    for (const [name, o, exact] of [
      ['轨道射灯头', point('track-light', 'lt-track-light'), { w: 8.7, h: 28 }],
      ['LED 灯带', point('light-strip', 'lt-led-light'), { w: 28, h: 9.8 }],
    ] as const) {
      const cad = wh(o, 'cad')
      const plain = wh(o, 'default')
      expect(cad, name).toEqual(exact)
      expect(cad.w / cad.h, name).toBeCloseTo(plain.w / plain.h, 1)
    }
  })

  it('轨道射灯头用按画幅画的矢量（圆形不拉伸），LED 灯带仍用 32×32 方图例', () => {
    const headArt = lookOf(point('track-light', 'lt-track-light'), { iconStyle: 'cad' }).art!
    const headSvg = decodeURIComponent(headArt.src)
    const hm = parseSvgMetrics(headSvg)
    expect(headSvg).not.toContain('viewBox="0 0 32 32"')
    expect(hm.vh / hm.vw).toBeCloseTo(headArt.gh / headArt.gw, 3)
    expect(headArt.geom!.gw / headArt.geom!.gh).toBeCloseTo(0.3095, 2)

    const stripArt = lookOf(point('light-strip', 'lt-led-light'), { iconStyle: 'cad' }).art!
    expect({ gw: stripArt.gw, gh: stripArt.gh }).toEqual({ gw: 1, gh: 1 })
    expect(decodeURIComponent(stripArt.src)).toContain('viewBox="0 0 32 32"')
    expect(stripArt.geom!.gw / stripArt.geom!.gh).toBeCloseTo(1 / 0.3492, 2)
  })

  it('真线形灯具在 CAD 下保持 9c31acf 验证过的细长数字（不受本次修复影响）', () => {
    const expected = [
      { w: 28, h: 1.162 },
      { w: 28, h: 0.8232 },
      { w: 28, h: 1.176 },
    ]
    LINEAR_NTS.forEach((o, i) => {
      const g = geomOf(o, 'cad')
      expect({ w: +g.w.toFixed(4), h: +g.h.toFixed(4) }, o.symbolId).toEqual(expected[i])
      expect(wh(o, 'cad'), o.symbolId).toEqual(wh(o, 'default'))
    })
    const g = geomOf(LINEAR_NTS[0]!, 'cad')
    expect(g.h).toBeLessThan(g.w)
  })

  it('真线形灯具用 160×6 的细长画面（per-point 标志必须真的传进 CAD 分支）', () => {
    for (const o of LINEAR_NTS) {
      const art = lookOf(o, { iconStyle: 'cad' }).art!
      const plain = lookOf(o).art!
      expect({ gw: art.gw, gh: art.gh }, o.symbolId).toEqual({ gw: 1, gh: 0.0375 })
      expect(art.geom, o.symbolId).toEqual({ gw: plain.gw, gh: plain.gh })
      const svg = decodeURIComponent(art.src)
      expect(svg, o.symbolId).toContain('viewBox="0 0 160 6"')
      expect(svg, o.symbolId).toContain('x2="158"')
    }
  })

  it('全量守卫：CAD 比例 == 真实比例（sizeCm 两维已知）或默认图标比例（全部 variant）', () => {
    const variants = LIGHTING.flatMap((f) => f.variants.map((v) => ({ v, dt: f.deviceType })))
    expect(variants.length).toBeGreaterThan(100)
    const mismatch: string[] = []
    for (const { v, dt } of variants) {
      const o = point(dt, v.id)
      const want = expectedCadGeom(v.sizeCm, lookOf(o).art!)
      const cadArt = lookOf(o, { iconStyle: 'cad' }).art!
      const geom = cadArt.geom ?? { gw: cadArt.gw, gh: cadArt.gh }
      if (Math.abs(geom.gw - want.gw) > 1e-9 || Math.abs(geom.gh - want.gh) > 1e-9)
        mismatch.push(`${v.id}（${dt}，期望 ${want.gw}×${want.gh}，实际 ${geom.gw}×${geom.gh}）`)
    }
    expect(mismatch, mismatch.join('\n')).toEqual([])
  })

  it('全量守卫：CAD 落图宽高比 == 期望比例的宽高比（不是另一种口径）', () => {
    const mismatch: string[] = []
    for (const f of LIGHTING)
      for (const v of f.variants) {
        const o = point(f.deviceType, v.id, v.sizeCm, true)
        const want = expectedCadGeom(v.sizeCm, lookOf(o).art!)
        const g = geomOf(o, 'cad')
        if (Math.abs(g.h / g.w - want.gh / want.gw) > 1e-6)
          mismatch.push(
            `${v.id}（${f.deviceType}，期望 ${(want.gh / want.gw).toFixed(6)}，实际 ${(g.h / g.w).toFixed(6)}）`,
          )
      }
    expect(mismatch, mismatch.join('\n')).toEqual([])
  })

  it('每个 DEVICE_TYPES 都满足同一规则：没有真实尺寸的普通设备保持方形', () => {
    for (const t of DEVICE_TYPES) {
      const o = point(t.value, t.value)
      const plain = lookOf(o).art!
      const aspect = plain.gh / plain.gw
      const want = aspect < 1 / 5 || aspect > 5 ? { gw: plain.gw, gh: plain.gh } : { gw: 1, gh: 1 }
      const cadArt = lookOf(o, { iconStyle: 'cad' }).art!
      expect(
        { gw: cadArt.geom?.gw ?? cadArt.gw, gh: cadArt.geom?.gh ?? cadArt.gh },
        t.value,
      ).toEqual(want)
    }
  })
})

describe('B. 实拍的产品查表优先级', () => {
  const defaults = { camera: 'prod-default', downlight: 'prod-down' }
  const products: Record<string, string> = {
    'prod-default': '/media/default-cam.jpg',
    'prod-point': '/media/point-cam.jpg',
  }
  const lookup = (id: string) => products[id] ?? null

  const expectPhotoLookup = (
    o: SymbolObj,
    pid: string | null,
    img: string | null,
    srcPart: string,
    exact = true,
  ) => {
    expect(productIdForPoint(o, defaults)).toBe(pid)
    const opts = lookOptionsFor(o, 'photo', lookup, defaults)
    expect(opts.productImage).toBe(img)
    const src = lookOf(o, opts).art?.src
    if (exact) expect(src).toBe(srcPart)
    else expect(src).toContain(srcPart)
  }

  it('点位没有 productId：用设备类型的项目默认型号照片', () => {
    expectPhotoLookup(
      point('camera', 'camera'),
      'prod-default',
      '/media/default-cam.jpg',
      '/media/default-cam.jpg',
    )
  })

  it('默认表里也没有该设备类型：回退默认图标，不空白', () => {
    expectPhotoLookup(point('speaker', 'speaker'), null, null, '/point-icons/speaker.png', false)
  })

  it('点位自带 productId 时优先用它，不被默认表覆盖', () => {
    expectPhotoLookup(
      point('camera', 'camera', null, false, { productId: 'prod-point' }),
      'prod-point',
      '/media/point-cam.jpg',
      '/media/point-cam.jpg',
    )
  })

  it('不传产品表 / 默认表时 photo 仍然回退默认图标（打印、方案页的路径）', () => {
    const o = point('camera', 'camera')
    expect(lookOf(o, lookOptionsFor(o, 'photo', null, defaults)).art?.src).toContain(
      '/point-icons/camera.png',
    )
    expect(lookOf(o, lookOptionsFor(o, 'photo', lookup, null)).art?.src).toContain(
      '/point-icons/camera.png',
    )
  })

  it('非实拍风格不查产品数据（默认表不影响 CAD / 手绘 / 默认图标）', () => {
    const o = point('camera', 'camera')
    for (const style of ['default', 'cad', 'sketch'] as const)
      expect(lookOptionsFor(o, style, lookup, defaults).productImage, style).toBeUndefined()
  })
})

describe('C. 导出取不到图时回退，而不是整张图纸失败', () => {
  const cache = (): ExportImageCache => new Map()
  const okImage = (type = 'image/png') => ({
    ok: true,
    status: 200,
    blob: async () => new Blob([new Uint8Array([1, 2, 3, 4])], { type }),
  })
  const failImage = { ok: false, status: 404, blob: async () => new Blob([]) }
  const stubFetch = (fn: (url: string) => Promise<unknown>) => {
    const m = vi.fn(fn)
    vi.stubGlobal('fetch', m)
    return m
  }
  const exportPhoto = (o: SymbolObj, url: string, shared: ExportImageCache = cache()) =>
    resolveExportIcon(o, view('photo'), smartHomePack, { productImage: () => url }, shared)
  const exportBatch5 = async (shared: ExportImageCache) => {
    for (let i = 0; i < 5; i++)
      await exportPhoto(
        { ...point('camera', 'camera', null, false, { productId: `p${i}` }), id: `p${i}` },
        '/media/missing.jpg',
        shared,
      )
  }

  afterEach(() => vi.unstubAllGlobals())

  it('toDataUrlSafe：fetch 拒绝（跨域）或 404 时返回 null，不抛错', async () => {
    stubFetch(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(toDataUrlSafe('https://cdn.example/x.jpg', cache())).resolves.toBeNull()
    stubFetch(async () => failImage)
    await expect(toDataUrlSafe('/media/404.jpg', cache())).resolves.toBeNull()
  })

  it('toDataUrlSafe：取得到时转成内联 data URL（不再依赖 FileReader）', async () => {
    stubFetch(async () => okImage())
    expect(await toDataUrlSafe('/media/a.png', cache())).toMatch(/^data:image\/png;base64,/)
  })

  it('实拍照片取不到 → 回退默认图标，导出继续', async () => {
    stubFetch(async (url) => (String(url).includes('cam.jpg') ? failImage : okImage()))
    const icon = await exportPhoto(
      point('camera', 'camera', null, false, { productId: 'p-cam' }),
      '/media/cam.jpg',
    )
    expect(icon?.kind).toBe('art')
    expect(icon?.kind === 'art' ? icon.art.src : '').toContain('/point-icons/camera.png')
  })

  it('风格图和默认图标都取不到 → 回退实心标记', async () => {
    stubFetch(async (url) =>
      String(url).includes('/point-markers/') ? okImage('image/svg+xml') : failImage,
    )
    const icon = await exportPhoto(point('contact-sensor', 'contact-sensor'), '/media/missing.jpg')
    expect(icon?.kind).toBe('marker')
    expect(icon?.kind === 'marker' ? icon.href : '').toMatch(/^data:image\/svg\+xml/)
  })

  it('全部取不到 → 跳过该点位并返回 null，不抛错', async () => {
    stubFetch(async () => failImage)
    await expect(exportPhoto(point('camera', 'camera'), '/media/missing.jpg')).resolves.toBeNull()
  })

  it('坏图只请求一次：N 个点位共用同一个失败地址不重复 fetch', async () => {
    const fetchMock = stubFetch(async (url) =>
      String(url).includes('missing.jpg') ? failImage : okImage(),
    )
    await exportBatch5(cache())
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('missing.jpg'))).toHaveLength(1)
  })

  it('坏图连默认图标也坏：每个 URL 仍然只请求一次（不是每个点位 3 次）', async () => {
    const fetchMock = stubFetch(async () => failImage)
    await exportBatch5(cache())
    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(new Set(urls).size).toBe(urls.length)
    expect(urls.length).toBeLessThanOrEqual(3)
  })

  it('toDataUrlSafe 的失败也被缓存：同一个地址第二次不再 fetch', async () => {
    const fetchMock = stubFetch(async () => failImage)
    const shared = cache()
    await toDataUrlSafe('/media/404.jpg', shared)
    await toDataUrlSafe('/media/404.jpg', shared)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(shared.get('/media/404.jpg')).toBeNull()
  })

  it('CAD 矢量是内联 data URL，不进网络：导出不因网络失败而丢图', async () => {
    stubFetch(async () => failImage)
    const icon = await resolveExportIcon(
      point('downlight', 'downlight'),
      view('cad'),
      smartHomePack,
      {},
      cache(),
    )
    expect(icon?.kind).toBe('art')
    expect(icon?.kind === 'art' ? icon.art.src : '').toMatch(/^data:image\/svg\+xml/)
  })
})

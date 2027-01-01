// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import { PlanFigure } from './plan-figure'

let container: HTMLDivElement
let root: Root

async function mount(ui: React.ReactElement) {
  await act(async () => {
    root.render(ui)
    await Promise.resolve()
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

describe('PlanFigure（#564 点位图比例、产品图与折线灯带渲染）', () => {
  it('传入竖版图纸真实尺寸时，使用竖版 viewBox/aspectRatio 且底图 1:1 铺满不留白边', async () => {
    await mount(
      <PlanFigure
        sheetUrl="/demo-plans/portrait.png"
        sheetWidth={856}
        sheetHeight={1200}
        mmPerUnit={28}
        mode="product"
        points={[
          {
            id: 'pt-sw',
            deviceType: 'switch-2',
            code: 'K1',
            rx: 0.25,
            ry: 0.3,
            image: '/api/media/file/switch.png',
          },
          {
            id: 'pt-dl',
            deviceType: 'downlight',
            code: 'D1',
            rx: 0.6,
            ry: 0.5,
            image: null,
          },
          {
            id: 'pt-strip',
            deviceType: 'light-strip',
            code: 'LD1',
            rx: 0.5,
            ry: 0.7,
            image: '/api/media/file/strip.png',
            stripPath: [
              [0.2, 0.7],
              [0.8, 0.7],
            ],
            stripLengthMm: 4200,
          },
        ]}
        areas={[{ id: 'a-1', name: '客厅', x0: 0.1, y0: 0.1, x1: 0.9, y1: 0.8 }]}
        className="w-full"
      />,
    )

    const wrap = container.firstElementChild as HTMLElement
    expect(wrap.style.aspectRatio).toBe('1712 / 2400')

    const svg = container.querySelector('svg[aria-label="点位方案图"]') as SVGSVGElement
    expect(svg.getAttribute('viewBox')).toBe('0 0 1712 2400')

    // 底图与真实画板坐标 1:1 对齐
    const sheetImg = svg.querySelector('image[href="/demo-plans/portrait.png"]')
    expect(sheetImg).not.toBeNull()
    expect(sheetImg?.getAttribute('width')).toBe('1712')
    expect(sheetImg?.getAttribute('height')).toBe('2400')
    expect(sheetImg?.getAttribute('preserveAspectRatio')).toBe('none')

    // 产品图节点：使用纯白底 + 按 mmPerUnit=28 缩放后的半径（不再硬编码 78/2=39）
    const prodNode = svg.querySelector('[data-plan-product-node="true"]')
    expect(prodNode).not.toBeNull()
    const circles = prodNode?.querySelectorAll('circle') ?? []
    expect(circles.length).toBe(2)
    const badgeCircle = circles[1]!
    expect(badgeCircle.getAttribute('fill')).toBe('#ffffff')
    const r = Number(badgeCircle.getAttribute('r'))
    expect(r).toBeLessThan(26)
    expect(r).toBeGreaterThanOrEqual(18)

    // 没有产品图的点位平滑回退到设备图标
    const fallbackImages = Array.from(svg.querySelectorAll('image')).filter((img) =>
      (img.getAttribute('href') ?? '').includes('downlight'),
    )
    expect(fallbackImages.length).toBe(1)

    // 折线灯带在 product 模式下仍保留发光折线与长度标注，绝不退化成圆点
    const stripGroup = svg.querySelector('[data-share-light-strip="true"]')
    expect(stripGroup).not.toBeNull()
    expect(stripGroup?.textContent).toContain('4.2m')
  })

  it('未传图纸尺寸时保持 3:2 兼容回退且不拉伸未知比例底图', async () => {
    await mount(
      <PlanFigure sheetUrl="/demo-plans/gy-1f-light.png" points={[]} className="w-full" />,
    )
    const svg = container.querySelector('svg[aria-label="点位方案图"]') as SVGSVGElement
    expect(svg.getAttribute('viewBox')).toBe('0 0 2400 1600')
    const sheetImg = svg.querySelector('image[href="/demo-plans/gy-1f-light.png"]')
    expect(sheetImg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet')
  })

  it('默认不叠画生硬区域框（showAreas 默认 false），显式开启 showAreas 时以极淡细虚线呈现 (#616)', async () => {
    const sampleAreas = [{ id: 'a-living', name: '客厅', x0: 0.1, y0: 0.1, x1: 0.6, y1: 0.7 }]

    // 1. 默认态：即使传入 areas，也不在建筑底图上叠画生硬灰框
    await mount(
      <PlanFigure
        sheetUrl="/demo-plans/gy-1f-light.png"
        points={[]}
        areas={sampleAreas}
        className="w-full"
      />,
    )
    const svgDefault = container.querySelector('svg[aria-label="点位方案图"]') as SVGSVGElement
    expect(svgDefault.querySelectorAll('[data-plan-area]').length).toBe(0)
    expect(svgDefault.querySelectorAll('polygon').length).toBe(0)

    // 2. 显式开启 showAreas={true}：极淡细虚线 + 克制轻量标签
    await mount(
      <PlanFigure
        sheetUrl="/demo-plans/gy-1f-light.png"
        points={[]}
        areas={sampleAreas}
        showAreas
        className="w-full"
      />,
    )
    const svgShown = container.querySelector('svg[aria-label="点位方案图"]') as SVGSVGElement
    const areaGroup = svgShown.querySelector('[data-plan-area="a-living"]')
    expect(areaGroup).not.toBeNull()
    const poly = areaGroup?.querySelector('polygon')
    expect(poly).not.toBeNull()
    expect(poly?.getAttribute('stroke-dasharray')).toBe('10 8')
    expect(Number(poly?.getAttribute('stroke-opacity'))).toBeLessThanOrEqual(0.4)
    expect(Number(poly?.getAttribute('stroke-width'))).toBeLessThanOrEqual(1.5)
    expect(Number(poly?.getAttribute('fill-opacity'))).toBeLessThanOrEqual(0.02)

    const label = areaGroup?.querySelector('text')
    expect(label?.textContent).toBe('客厅')
    expect(Number(label?.getAttribute('fill-opacity'))).toBeLessThanOrEqual(0.7)
    expect(label?.getAttribute('font-weight')).toBe('500')
  })
})

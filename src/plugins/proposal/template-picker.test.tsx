// @vitest-environment happy-dom
/**
 * 归档页 TemplatePicker 开发期 React key 回归测试（#307）。
 *
 * 复现根因：服务端 ProjectArchivePage 经 RSC Flight 传入 `thumbs[t.value]`
 * （流式 `$L...` lazy element，无 `key`、`_owner` 为 ProjectArchivePage）。
 * 在 `TemplatePicker` 的卡片封面容器 `<div className="relative border-b bg-muted/40">`
 * 中，该封面节点与状态徽章/对比勾选框同处多子节点数组 `[thumbs[t.value], Badge, span]`。
 * 当流式 chunk 在渲染阶段处于待解析态随后兑现时，React 19 开发期会报错：
 *   Each child in a list should have a unique "key" prop.
 *   Check the render method of `TemplatePicker`. It was passed a child from ProjectArchivePage.
 */
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BUILTIN_PROPOSAL_TEMPLATES } from './templates'
import { toPickerTemplate } from './picker-data'
import { Swatches, TemplatePicker } from './template-picker'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('TemplatePicker key 稳定性（#307）', () => {
  it('传入服务端流式未加 key 的 thumbs 封面节点时，开发模式 0 条 unique key 警告（含对比与切换交互）', () => {
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map((a) => String(a)).join(' '))
    })

    // @astryxdesign/core 的 Theme 注入提示走 warn，不混入 console.error 校验
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    // 模拟 Next.js RSC Flight 序列化传来的 ProjectArchivePage 封面元素（无 key、流式 REACT_LAZY_TYPE）
    function ProjectArchivePage() {
      return null
    }
    const base = BUILTIN_PROPOSAL_TEMPLATES[0]!
    const items = ['mono', 'mono-b', 'mono-c', 'mono-d'].map((value, idx) =>
      toPickerTemplate({ ...base, value, label: `${base.label} ${idx + 1}` }),
    )
    const thumbs: Record<string, React.ReactNode> = {}

    for (const item of items) {
      const serverCoverEl = {
        $$typeof: Symbol.for('react.transitional.element'),
        type: 'div',
        key: null,
        ref: null,
        props: { children: item.label },
        _owner: { tag: 0, type: ProjectArchivePage, name: 'ProjectArchivePage' },
        _store: { validated: 0 },
      }
      const chunk = { status: 'pending', value: null as unknown }
      thumbs[item.value] = {
        $$typeof: Symbol.for('react.lazy'),
        _payload: chunk,
        _init: (p: { status: string; value: unknown }) => {
          if (p.status === 'fulfilled') return p.value
          // 模拟渲染执行 TemplatePicker 后 chunk 刚好在 reconcileChildrenArray 前落地
          p.status = 'fulfilled'
          p.value = serverCoverEl
          return serverCoverEl
        },
      } as unknown as React.ReactNode
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)

    try {
      flushSync(() => {
        root.render(
          <TemplatePicker
            templates={items}
            thumbs={thumbs}
            value={items[0]!.value}
            previewHref={Object.fromEntries(items.map((t) => [t.value, `/preview/${t.value}`]))}
            trigger={<button type="button">选择方案模板</button>}
          />,
        )
      })

      // 初始关闭态不预挂载 <dialog>（#823 按需挂载）
      expect(host.querySelector('dialog')).toBeNull()
      const triggerBtn = [...host.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('选择方案模板'),
      )
      expect(triggerBtn).toBeTruthy()
      flushSync(() => {
        triggerBtn!.click()
      })

      // 进入对比选择模式，触发 compareMode 条件分支（多子节点数组第 3 项）重渲染
      const compareBtn = [...host.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('对比模板'),
      )
      expect(compareBtn).toBeTruthy()
      flushSync(() => {
        compareBtn!.click()
      })
    } finally {
      root.unmount()
    }

    const keyWarnings = errors.filter(
      (msg) => /unique "key" prop/i.test(msg) || /same key/i.test(msg) || /warning-keys/i.test(msg),
    )
    expect(keyWarnings).toEqual([])
  })

  it('Swatches 允许重复色值而不触发 duplicate key 警告，且前插/重排时复用 DOM 实例不重建', () => {
    const errors: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      errors.push(args.map((a) => String(a)).join(' '))
    })

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    try {
      const swatchSpans = () => [...host.querySelectorAll('span > span')]
      const initial = ['#ffffff', '#171717', '#ffffff', '#f5f5f5']
      flushSync(() => {
        root.render(<Swatches colors={initial} />)
      })
      const before = swatchSpans()
      expect(before).toHaveLength(4)

      // 头部插入新色值：使用脱离数组下标的按色值出现次序 key，原有 4 个节点全部复用原 DOM 实例
      flushSync(() => {
        root.render(<Swatches colors={['#0071e3', ...initial]} />)
      })
      const afterPrepend = swatchSpans()
      expect(afterPrepend).toHaveLength(5)
      expect(afterPrepend[1]).toBe(before[0])
      expect(afterPrepend[2]).toBe(before[1])
      expect(afterPrepend[3]).toBe(before[2])
      expect(afterPrepend[4]).toBe(before[3])

      // 交换两项位置（包括相同色值的区分或不同色值重排）：DOM 实例按语义色块随之换位，不原地复用错位节点
      flushSync(() => {
        root.render(<Swatches colors={['#ff0000', '#00ff00']} />)
      })
      const pairBefore = swatchSpans()
      expect(pairBefore).toHaveLength(2)
      flushSync(() => {
        root.render(<Swatches colors={['#00ff00', '#ff0000']} />)
      })
      const pairAfter = swatchSpans()
      expect(pairAfter[0]).toBe(pairBefore[1])
      expect(pairAfter[1]).toBe(pairBefore[0])
    } finally {
      root.unmount()
    }

    expect(errors.filter((msg) => /key/i.test(msg))).toEqual([])
  })
})

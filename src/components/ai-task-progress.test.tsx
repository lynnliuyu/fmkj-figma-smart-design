// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AI_TASK_PRESETS,
  AiTaskProgressCard,
  formatElapsedZh,
  resolveAiTaskStepIndex,
} from './ai-task-progress'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-12T10:00:00.000Z'))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  host.remove()
  vi.useRealTimers()
})

describe('AiTaskProgressCard 实时读秒计时与 3 段步骤安抚 (#492)', () => {
  it('formatElapsedZh 正确格式化秒与分秒', () => {
    expect(formatElapsedZh(-5)).toBe('已耗时 0 秒')
    expect(formatElapsedZh(0)).toBe('已耗时 0 秒')
    expect(formatElapsedZh(42)).toBe('已耗时 42 秒')
    expect(formatElapsedZh(60)).toBe('已耗时 1 分 00 秒')
    expect(formatElapsedZh(125)).toBe('已耗时 2 分 05 秒')
  })

  it('resolveAiTaskStepIndex 按任务预设准确切换 1/3 → 2/3 → 3/3', () => {
    expect(resolveAiTaskStepIndex('standardize', 0)).toBe(0)
    expect(resolveAiTaskStepIndex('standardize', 12)).toBe(1)
    expect(resolveAiTaskStepIndex('standardize', 32)).toBe(2)

    expect(resolveAiTaskStepIndex('smart-points', 0)).toBe(0)
    expect(resolveAiTaskStepIndex('smart-points', 18)).toBe(1)
    expect(resolveAiTaskStepIndex('smart-points', 52)).toBe(2)

    expect(resolveAiTaskStepIndex('twin-3d', 0)).toBe(0)
    expect(resolveAiTaskStepIndex('twin-3d', 22)).toBe(1)
    expect(resolveAiTaskStepIndex('twin-3d', 65)).toBe(2)
  })

  it('3D 生成加载态每秒更新真实耗时，依次推进 3 段步骤，并在长耗时后切换安抚文案；重启后归零', () => {
    act(() => {
      root.render(
        React.createElement(AiTaskProgressCard, {
          task: 'twin-3d',
          active: true,
          dataSlot: 'twin3d-generating-status',
        }),
      )
    })

    const card = () => host.querySelector('[data-slot="twin3d-generating-status"]')!
    const elapsed = () => card().querySelector('[data-slot="ai-task-elapsed"]')!.textContent
    const stepStates = () =>
      Array.from(card().querySelectorAll('[data-slot="ai-task-steps"] > li')).map((li) =>
        li.getAttribute('data-step-state'),
      )

    expect(card()).not.toBeNull()
    expect(elapsed()).toBe('已耗时 0 秒')
    expect(stepStates()).toEqual(['active', 'pending', 'pending'])
    expect(card().textContent).toContain('1/3 识图解析墙体与空间')
    expect(card().textContent).toContain('2/3 匹配精模与点位')
    expect(card().textContent).toContain('3/3 写入交互场景')

    // 25 秒：进入 2/3 阶段
    act(() => {
      vi.advanceTimersByTime(25_000)
    })
    expect(elapsed()).toBe('已耗时 25 秒')
    expect(stepStates()).toEqual(['done', 'active', 'pending'])

    // 累计 70 秒：进入 3/3 阶段并转为分秒格式
    act(() => {
      vi.advanceTimersByTime(45_000)
    })
    expect(elapsed()).toBe('已耗时 1 分 10 秒')
    expect(stepStates()).toEqual(['done', 'done', 'active'])

    // 累计 115 秒：触发长耗时安抚提示
    act(() => {
      vi.advanceTimersByTime(45_000)
    })
    expect(elapsed()).toBe('已耗时 1 分 55 秒')
    expect(card().textContent).toContain(AI_TASK_PRESETS['twin-3d'].slowHint)

    // 结束后隐藏，再次开启时计时器重置为 0 秒
    act(() => {
      root.render(
        React.createElement(AiTaskProgressCard, {
          task: 'twin-3d',
          active: false,
          dataSlot: 'twin3d-generating-status',
        }),
      )
    })
    expect(host.querySelector('[data-slot="twin3d-generating-status"]')).toBeNull()

    act(() => {
      root.render(
        React.createElement(AiTaskProgressCard, {
          task: 'twin-3d',
          active: true,
          dataSlot: 'twin3d-generating-status',
        }),
      )
    })
    expect(elapsed()).toBe('已耗时 0 秒')
    expect(stepStates()).toEqual(['active', 'pending', 'pending'])
  })

  it('规范复刻与智能布点预设均展示 3 段步骤与实时读秒', () => {
    for (const task of ['standardize', 'smart-points'] as const) {
      act(() => {
        root.render(
          React.createElement(AiTaskProgressCard, {
            task,
            active: true,
            dataSlot: `status-${task}`,
          }),
        )
      })
      const el = host.querySelector(`[data-slot="status-${task}"]`)!
      expect(el.textContent).toContain('已耗时 0 秒')
      expect(el.textContent).toContain('1/3')
      expect(el.textContent).toContain('2/3')
      expect(el.textContent).toContain('3/3')
    }
  })
})

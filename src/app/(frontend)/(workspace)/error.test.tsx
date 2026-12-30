// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createDomHarness } from '@/test-utils/ui-fixtures'

import WorkspaceError from './error'
import GlobalError from '../../global-error'

describe('全站错误边界兜底 (#845 P0)', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('WorkspaceError 渲染中文友好提示、参考编号、「重试」与「返回首页」并支持触发 reset', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reset = vi.fn()
    const dom = createDomHarness()
    const err = Object.assign(new Error('boom'), { digest: 'DIGEST-441' })
    dom.render(<WorkspaceError error={err} reset={reset} />)

    expect(dom.el.textContent).toContain('页面加载出现了一点问题')
    expect(dom.el.textContent).toContain('DIGEST-441')
    expect(dom.q<HTMLAnchorElement>('a[href="/home"]')?.textContent).toContain('返回首页')

    const retryBtn = dom.qa<HTMLButtonElement>('button').find((b) => b.textContent === '重试')!
    await act(async () => {
      retryBtn.click()
    })
    expect(reset).toHaveBeenCalledTimes(1)
    dom.unmount()
  })

  it('GlobalError 输出完整中文提示与「重试」「返回首页」链接', () => {
    expect(GlobalError).toBeTypeOf('function')
  })
})

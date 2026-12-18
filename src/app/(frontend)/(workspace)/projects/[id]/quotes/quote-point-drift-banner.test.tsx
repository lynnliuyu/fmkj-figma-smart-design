// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createDomHarness } from '@/test-utils/commerce-fixtures'

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  showToast: vi.fn(),
  syncQuoteFromPointMap: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: mocks.refresh, replace: vi.fn() }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => mocks.showToast,
}))

vi.mock('./actions', () => ({
  syncQuoteFromPointMap: (...args: unknown[]) => mocks.syncQuoteFromPointMap(...args),
}))

import type { QuotePointDriftReport } from './quote-drift'
import { QuotePointDriftBanner } from './quote-point-drift-banner'

const dom = createDomHarness()

function makeReport(over: Partial<QuotePointDriftReport> = {}): QuotePointDriftReport {
  return {
    hasPoints: true,
    scope: 'all',
    allValidPointCount: 12,
    pointCount: 12,
    resolvablePointCount: 12,
    pendingPointCount: 0,
    quoteDeviceCount: 8,
    delta: 4,
    diffCount: 4,
    needsSync: true,
    hasDrift: true,
    categoryDiffs: [
      {
        deviceType: 'downlight',
        label: '筒灯',
        pointCount: 7,
        quoteCount: 4,
        delta: 3,
        pendingCount: 0,
      },
      {
        deviceType: 'switch-2',
        label: '双开',
        pointCount: 3,
        quoteCount: 2,
        delta: 1,
        pendingCount: 0,
      },
    ],
    pendingCategories: [],
    pointMapSignature: 'sig-v1',
    ...over,
  }
}

async function clickAsync(el: HTMLElement | null) {
  expect(el).not.toBeNull()
  await act(async () => {
    el!.click()
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  dom.mount()
  mocks.refresh.mockReset()
  mocks.showToast.mockReset()
  mocks.syncQuoteFromPointMap.mockReset()
})

afterEach(() => {
  dom.unmountSync()
  vi.restoreAllMocks()
})

describe('Issue #760 · QuotePointDriftBanner 列表页直调 Server Action（!onSync）与签名复位回归', () => {
  it('服务端返回 pending=0 时隐藏横幅、弹出成功提示并调用 router.refresh()；点位图签名变化后自动复位再显', async () => {
    mocks.syncQuoteFromPointMap.mockResolvedValueOnce({
      ok: true,
      quoteId: 'q-list-1',
      pending: 0,
      total: 2593,
      scope: 'all',
    })

    dom.renderSync(
      <QuotePointDriftBanner
        report={makeReport({ pointMapSignature: 'sig-v1' })}
        projectId="proj-1"
        quoteId="q-list-1"
      />,
    )

    expect(dom.slot('quote-point-drift-banner')).not.toBeNull()
    await clickAsync(dom.slot<HTMLButtonElement>('quote-drift-sync-button'))

    expect(mocks.syncQuoteFromPointMap).toHaveBeenCalledWith('q-list-1', 'all')
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
    expect(mocks.showToast).toHaveBeenCalledWith({
      body: '已一键同步点位数量，原有手工改价与型号均已保留',
    })
    // 同步完成且 pending === 0，横幅立即本地隐藏
    expect(dom.slot('quote-point-drift-banner')).toBeNull()

    // 点位图再次变更导致 pointMapSignature 改变时，syncedLocally 自动复位，横幅重新呈现
    dom.renderSync(
      <QuotePointDriftBanner
        report={makeReport({ pointCount: 15, diffCount: 7, pointMapSignature: 'sig-v2' })}
        projectId="proj-1"
        quoteId="q-list-1"
      />,
    )
    expect(dom.slot('quote-point-drift-banner')).not.toBeNull()
    expect(dom.slotText('quote-drift-headline')).toContain('2D 点位 15 个')
  })

  it('以服务端返回值 res.pending === 0 为准：即使初始 report.pendingPointCount 为 0，服务端返回 pending>0 时不误隐藏横幅', async () => {
    mocks.syncQuoteFromPointMap.mockResolvedValueOnce({
      ok: true,
      quoteId: 'q-list-2',
      pending: 2,
      total: 1800,
      scope: 'all',
    })

    dom.renderSync(
      <QuotePointDriftBanner
        report={makeReport({ pendingPointCount: 0, pointMapSignature: 'sig-pending-1' })}
        projectId="proj-1"
        quoteId="q-list-2"
      />,
    )

    await clickAsync(dom.slot<HTMLButtonElement>('quote-drift-sync-button'))

    expect(mocks.syncQuoteFromPointMap).toHaveBeenCalledWith('q-list-2', 'all')
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
    expect(mocks.showToast).toHaveBeenCalledWith({
      body: '已同步点位数量（保留手工改价），另有 2 个点位暂缺匹配型号',
    })
    // res.pending > 0 时横幅保持可见
    expect(dom.slot('quote-point-drift-banner')).not.toBeNull()
  })

  it('服务端同步失败时弹错误 toast、保留横幅且不调用 router.refresh()', async () => {
    mocks.syncQuoteFromPointMap.mockResolvedValueOnce({
      ok: false,
      error: '该报价已用于已签合同，无法修改',
    })

    dom.renderSync(
      <QuotePointDriftBanner
        report={makeReport({ pointMapSignature: 'sig-err-1' })}
        projectId="proj-1"
        quoteId="q-locked"
      />,
    )

    await clickAsync(dom.slot<HTMLButtonElement>('quote-drift-sync-button'))

    expect(mocks.syncQuoteFromPointMap).toHaveBeenCalledWith('q-locked', 'all')
    expect(mocks.showToast).toHaveBeenCalledWith({
      body: '该报价已用于已签合同，无法修改',
      type: 'error',
    })
    expect(mocks.refresh).not.toHaveBeenCalled()
    expect(dom.slot('quote-point-drift-banner')).not.toBeNull()
  })
})

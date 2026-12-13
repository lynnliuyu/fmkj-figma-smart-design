// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    React.createElement('a', { href, ...rest }, children),
}))

vi.mock('../project-form', () => ({
  ProjectForm: ({ initial, onCancel }: { initial: { name: string }; onCancel?: () => void }) =>
    React.createElement(
      'form',
      { 'data-testid': 'mock-project-form' },
      React.createElement('span', null, `编辑表单:${initial.name}`),
      React.createElement('button', { type: 'button', onClick: onCancel }, '取消编辑'),
    ),
}))

import { BUILTIN_DEMO_SHEETS } from '@/lib/builtin-demo-sheets'
import { BLANK_SHEET_URL, markerFileId } from '@/lib/point-markers'
import {
  buildAreaElements,
  buildPointElements,
  buildSheetElements,
  markerFile,
  type SceneEl,
  type SceneFile,
} from '@/lib/point-scene'
import { hashSharePassword } from '@/lib/project-access'
import { SHEET, sheetOrigin } from '@/lib/sheet-spec'

import {
  buildProjectVisualOverview,
  buildShareOverviewState,
  countPendingQuoteItems,
  sanitizeOverviewSheetUrl,
} from './overview-summary'
import { ProjectOverview, type ProjectOverviewData } from './project-overview'

function buildSampleScene() {
  const elements: SceneEl[] = []
  const files: Record<string, SceneFile> = {}
  BUILTIN_DEMO_SHEETS.slice(0, 2).forEach((sheet, idx) => {
    const fileId = `sheet-file-${sheet.id}`
    files[fileId] = { id: fileId, dataURL: sheet.url, mimeType: 'image/png' }
    elements.push(
      ...buildSheetElements({ index: idx, name: sheet.name, fileId, sheetId: sheet.id }),
    )
    const origin = sheetOrigin(idx)
    for (const a of sheet.areas) {
      elements.push(
        ...buildAreaElements({
          name: a.name,
          x: origin.x + Math.round(a.x0 * SHEET.width),
          y: origin.y + Math.round(a.y0 * SHEET.height),
          width: Math.max(20, Math.round((a.x1 - a.x0) * SHEET.width)),
          height: Math.max(20, Math.round((a.y1 - a.y0) * SHEET.height)),
        }),
      )
    }
    for (const p of sheet.points.slice(0, 12)) {
      const mId = markerFileId(p.type)
      files[mId] = markerFile(p.type)
      elements.push(
        ...buildPointElements({
          deviceType: p.type,
          cx: origin.x + Math.round(p.rx * SHEET.width),
          cy: origin.y + Math.round(p.ry * SHEET.height),
          code: p.code,
          productId: null,
        }),
      )
    }
  })
  return { elements, files }
}

const sampleShell = {
  walls: [
    { id: 'W1', start: [0, 0], end: [8000, 0] },
    { id: 'W2', start: [8000, 0], end: [8000, 6000] },
  ],
  openings: [{ id: 'OP1', wallId: 'W1', type: 'entry_door', offsetAlongWall: 1200 }],
}

const baseProjectData: ProjectOverviewData = {
  id: '11111111-1111-4111-8111-111111111111',
  displayName: '御翠园独栋 8-101',
  customerName: '林志远',
  customerPhone: '13812345678',
  community: '御翠园独栋',
  address: '8栋 101室',
  platform: '米家',
  budget: 85000,
  notes: '客厅做无主灯联动',
  needSummary: '三层独栋全屋智能升级',
  updated: '2026年12月13日',
  stage: { label: '已签约', variant: 'success' },
}

describe('Issue #567 项目详情页可视化总览（overview-summary & ProjectOverview）', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
  })

  it('sanitizeOverviewSheetUrl 仅放行本项目安全底图并拦截跨项目 mcp-floor-* 私图与非法协议', () => {
    const pid = '11111111-1111-4111-8111-111111111111'
    const otherPid = '22222222-2222-4222-8222-222222222222'

    expect(sanitizeOverviewSheetUrl('/demo-plans/gy-1f-light.png', pid)).toBe(
      '/demo-plans/gy-1f-light.png',
    )
    expect(sanitizeOverviewSheetUrl(`/api/media/file/mcp-floor-${pid}-plan.png`, pid)).toBe(
      `/api/media/file/mcp-floor-${pid}-plan.png`,
    )
    expect(
      sanitizeOverviewSheetUrl(`/api/media/file/mcp-floor-${otherPid}-plan.png`, pid),
    ).toBeNull()
    expect(sanitizeOverviewSheetUrl('/api/media/file/public-plan.png', pid)).toBe(
      '/api/media/file/public-plan.png',
    )
    expect(sanitizeOverviewSheetUrl(BLANK_SHEET_URL, pid)).toBeNull()
    expect(sanitizeOverviewSheetUrl('https://evil.example.com/leak.png', pid)).toBeNull()
    expect(sanitizeOverviewSheetUrl('javascript:alert(1)', pid)).toBeNull()
  })

  it('countPendingQuoteItems 严格遵循 #526 pricePending 口径，区分待报价与 0 元赠品', () => {
    expect(
      countPendingQuoteItems([
        { id: '1', name: '智能开关', price: 199, pricePending: false },
        { id: '2', name: '0元赠品面板', price: 0, pricePending: false },
        { id: '3', name: '待报价定制灯带', price: 0, pricePending: true },
        { id: '4', name: '已补正价灯具', price: 299, pricePending: true },
        { id: '5', name: '待核价机柜', price: 0, pricePending: true },
      ]),
    ).toBe(2)
  })

  it('buildShareOverviewState 完整区分未开启/公开/密码保护/已过期且绝不透出敏感凭证', () => {
    const off = buildShareOverviewState(null)
    expect(off).toMatchObject({ status: 'off', active: false, label: '未开启' })

    const pub = buildShareOverviewState({
      enabled: true,
      token: 'secret-token-123456',
      role: 'read',
      expiresAt: null,
      passwordHash: null,
    })
    expect(pub).toMatchObject({ status: 'public', active: true, label: '已开启 · 公开' })
    expect(JSON.stringify(pub)).not.toContain('secret-token')

    const pwd = buildShareOverviewState({
      enabled: true,
      token: 'secret-token-abcdef',
      role: 'read',
      expiresAt: null,
      passwordHash: hashSharePassword('8888'),
    })
    expect(pwd).toMatchObject({
      status: 'password',
      active: true,
      hasPassword: true,
      label: '已开启 · 密码锁',
    })
    expect(JSON.stringify(pwd)).not.toContain('secret-token')
    expect(JSON.stringify(pwd)).not.toContain(hashSharePassword('8888'))

    const expired = buildShareOverviewState({
      enabled: true,
      token: 'secret-token-expired',
      role: 'read',
      expiresAt: '2020-01-01T00:00:00.000Z',
    })
    expect(expired).toMatchObject({
      status: 'expired',
      active: false,
      expired: true,
      label: '已过期',
    })
  })

  it('成熟多楼层项目渲染 4 项 KPI、5 步进度条、楼层切换预览、房间/设备分布与最近报价，且不含「交付进度」/「现场勘测」', async () => {
    const scene = buildSampleScene()
    const s0 = BUILTIN_DEMO_SHEETS[0]!
    const summary = buildProjectVisualOverview({
      projectId: baseProjectData.id,
      projectName: baseProjectData.displayName,
      pointMap: scene,
      twin3d: { version: 2, defaultSheetId: s0.id, sheets: { [s0.id]: sampleShell } },
      twin3dEnabled: true,
      quotes: [
        {
          id: 'q-1',
          title: '御翠园独栋 8-101 · 全屋智能旗舰方案',
          status: 'accepted',
          total: 68420,
          items: [
            { id: 'i1', name: '射灯', price: 249, pricePending: false },
            { id: 'i2', name: '定制灯带', price: 0, pricePending: true },
            { id: 'i3', name: '弱电机柜', price: 0, pricePending: true },
          ],
          updatedAt: '2026-12-13T08:00:00.000Z',
        },
        {
          id: 'q-2',
          title: '御翠园独栋 8-101 · 初稿',
          status: 'draft',
          total: 32000,
          items: [{ id: 'i4', name: '开关', price: 189, pricePending: false }],
          updatedAt: '2026-12-12T08:00:00.000Z',
        },
      ],
      contract: { id: 'c-1', status: 'signed', number: 'HT20261213-01', amount: 68420 },
      contractQuoteId: 'q-1',
      share: buildShareOverviewState({
        enabled: true,
        token: 'share-token-12345678',
        passwordHash: hashSharePassword('1234'),
      }),
    })

    expect(summary.floorCount).toBe(2)
    expect(summary.pointCount).toBe(24)
    expect(summary.twin3d).toEqual({ enabled: true, totalFloors: 2, readyFloors: 1 })
    expect(summary.quotes.primary?.pendingPriceCount).toBe(2)
    expect(summary.quotes.primary?.title).toBe('全屋智能旗舰方案')
    expect(summary.workflow.steps).toHaveLength(5)
    expect(summary.workflow.completedCount).toBe(5)

    await act(async () => {
      root.render(
        <ProjectOverview
          data={baseProjectData}
          summary={summary}
          form={{ id: baseProjectData.id, name: baseProjectData.displayName }}
          readOnly={false}
          twin3dEnabled
          danger={<div data-testid="mock-delete-project">删除项目区块</div>}
        />,
      )
    })

    const text = host.textContent ?? ''
    expect(text).toContain('24 点位')
    expect(text).toContain('¥68,420.00')
    expect(text).toContain('含 2 项待报价')
    expect(text).toContain('1/2 层就绪')
    expect(text).toContain('已签订')
    expect(text).toContain('已开启 · 密码锁')
    expect(text).toContain('全流程进度')
    expect(text).toContain('户型点位预览')
    expect(text).toContain('房间点位分布')
    expect(text).toContain('设备系统构成')
    expect(text).toContain('最近报价单')
    expect(text).not.toContain('交付进度')
    expect(text).not.toContain('现场勘测')

    // 4 列 KPI 卡片均存在
    expect(host.querySelector('[data-slot="kpi-card-point-map"]')).toBeTruthy()
    expect(host.querySelector('[data-slot="kpi-card-quote"]')).toBeTruthy()
    expect(host.querySelector('[data-slot="kpi-card-twin3d"]')).toBeTruthy()
    expect(host.querySelector('[data-slot="kpi-card-contract-share"]')).toBeTruthy()

    // 切换楼层标签
    const floorRadios = host.querySelectorAll(
      '[data-slot="overview-floor-switcher"] [role="radio"]',
    )
    expect(floorRadios.length).toBe(2)
    await act(async () => {
      ;(floorRadios[1] as HTMLElement).click()
    })
    expect(host.textContent).toContain('去生成本层 3D')

    // 点击编辑信息进入 ProjectForm 且展示 owner 删除区块
    const editBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('编辑信息'),
    )!
    await act(async () => {
      editBtn.click()
    })
    expect(host.querySelector('[data-testid="mock-project-form"]')).toBeTruthy()
    expect(host.querySelector('[data-testid="mock-delete-project"]')).toBeTruthy()
  })

  it('twin3dEnabled=false 时隐藏 3D 指标卡并收敛为 3 列，空项目展示优雅上传底图引导态', async () => {
    const emptySummary = buildProjectVisualOverview({
      projectId: 'p-empty',
      projectName: '星河湾 3-1802',
      twin3dEnabled: false,
      quotes: [],
      share: buildShareOverviewState(null),
    })

    expect(emptySummary.workflow.steps).toHaveLength(4)
    expect(emptySummary.workflow.nextAction.ctaLabel).toBe('去上传底图')

    await act(async () => {
      root.render(
        <ProjectOverview
          data={{
            id: 'p-empty',
            displayName: '星河湾 3-1802',
            customerName: null,
            customerPhone: null,
            community: null,
            address: null,
            platform: null,
            budget: null,
            notes: null,
            needSummary: null,
            updated: '2026年12月13日',
            stage: { label: '进行中', variant: 'neutral' },
          }}
          summary={emptySummary}
          form={{ id: 'p-empty', name: '星河湾 3-1802' }}
          readOnly
          twin3dEnabled={false}
        />,
      )
    })

    const grid = host.querySelector('[data-slot="overview-kpi-grid"]')
    expect(grid?.className).toContain('sm:grid-cols-3')
    expect(host.querySelector('[data-slot="kpi-card-twin3d"]')).toBeNull()
    expect(host.querySelector('[data-slot="overview-floorplan-empty"]')).toBeTruthy()
    expect(host.textContent).toContain('尚未上传户型底图')
    expect(host.textContent).toContain('尚未生成')
    expect(host.textContent).toContain('未起草')
    expect(host.textContent).toContain('未开启')
    expect(host.textContent).not.toContain('编辑信息')
  })

  it('空白报价草稿展示「—」而非 ¥0.00，0 元赠品非空草稿正常展示 ¥0.00 且不误报待报价', () => {
    const blankDraftSummary = buildProjectVisualOverview({
      projectId: 'p-draft',
      projectName: '空白草稿项目',
      twin3dEnabled: false,
      quotes: [
        {
          id: 'q-empty',
          title: '空白草稿项目 · 报价 1',
          status: 'draft',
          total: 0,
          items: [],
          fees: [],
          updatedAt: '2026-12-13T08:00:00.000Z',
        },
      ],
      share: buildShareOverviewState(null),
    })
    expect(blankDraftSummary.quotes.primary?.totalDisplay).toBe('—')
    expect(blankDraftSummary.quotes.primary?.pendingPriceCount).toBe(0)
    expect(blankDraftSummary.workflow.steps.find((s) => s.key === 'quote')?.state).not.toBe('done')

    const giftSummary = buildProjectVisualOverview({
      projectId: 'p-gift',
      projectName: '赠品项目',
      twin3dEnabled: false,
      quotes: [
        {
          id: 'q-gift',
          title: '赠品项目 · 报价 1',
          status: 'draft',
          total: 0,
          items: [{ id: 'g1', name: '0元赠品面板', price: 0, pricePending: false }],
          fees: [],
          updatedAt: '2026-12-13T08:00:00.000Z',
        },
      ],
      share: buildShareOverviewState(null),
    })
    expect(giftSummary.quotes.primary?.totalDisplay).toBe('¥0.00')
    expect(giftSummary.quotes.primary?.pendingPriceCount).toBe(0)
    expect(giftSummary.workflow.steps.find((s) => s.key === 'quote')?.state).toBe('done')
  })
})

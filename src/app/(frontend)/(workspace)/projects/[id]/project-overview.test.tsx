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

vi.mock('@/components/twin-3d/Twin3dIframeViewport', () => ({
  Twin3dIframeViewport: ({
    mode,
    payload,
  }: {
    mode: string
    payload: { projectId?: string; sheet?: { id?: string } | null } | null
  }) =>
    React.createElement('div', {
      'data-slot': 'twin3d-iframe-host',
      'data-mode': mode,
      'data-project-id': payload?.projectId ?? '',
      'data-sheet-id': payload?.sheet?.id ?? '',
    }),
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
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'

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
    { id: 'W1', start: [0, 0] as [number, number], end: [8000, 0] as [number, number] },
    { id: 'W2', start: [8000, 0] as [number, number], end: [8000, 6000] as [number, number] },
  ],
  openings: [{ id: 'OP1', wallId: 'W1', type: 'entry_door' as const, offsetAlongWall: 1200 }],
}

const sampleTwinPayload: EeveeProjectTwinPayload = {
  projectId: '11111111-1111-4111-8111-111111111111',
  projectName: '御翠园独栋 8-101',
  sheet: {
    id: BUILTIN_DEMO_SHEETS[0]!.id,
    name: BUILTIN_DEMO_SHEETS[0]!.name,
    imageUrl: BUILTIN_DEMO_SHEETS[0]!.url,
    width: SHEET.width,
    height: SHEET.height,
  },
  areas: [],
  points: [],
  quoteContext: null,
  shell: sampleShell,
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
  updated: '2026年12月14日',
  stage: { label: '已签约', variant: 'success' },
}

describe('Issue #619 项目总览页极简三块布局（overview-summary & ProjectOverview）', () => {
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
    expect(
      sanitizeOverviewSheetUrl('https://evil.example.com/api/media/file/leak.png', pid),
    ).toBeNull()
    expect(sanitizeOverviewSheetUrl('javascript:alert(1)', pid)).toBeNull()
    expect(sanitizeOverviewSheetUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', pid)).toBeNull()

    // Issue #681 P2-1：生产 PUBLIC_URL 绝对同源地址（如 https://fmkj.top/api/media/file/...）自动规整为相对安全路径，
    // 防止总览页把已上传的 1 楼层图纸误判为空态；跨项目 mcp-floor-* 绝对路径仍严格拦截。
    expect(sanitizeOverviewSheetUrl('https://fmkj.top/api/media/file/mr-wang-160.jpg', pid)).toBe(
      '/api/media/file/mr-wang-160.jpg',
    )
    expect(
      sanitizeOverviewSheetUrl('http://127.0.0.1:3681/api/media/file/local-sheet.jpg', pid),
    ).toBe('/api/media/file/local-sheet.jpg')
    expect(
      sanitizeOverviewSheetUrl(`https://fmkj.top/api/media/file/mcp-floor-${pid}-plan.png`, pid),
    ).toBe(`/api/media/file/mcp-floor-${pid}-plan.png`)
    expect(
      sanitizeOverviewSheetUrl(
        `https://fmkj.top/api/media/file/mcp-floor-${otherPid}-plan.png`,
        pid,
      ),
    ).toBeNull()
    // PR #683 r2 安全加固：/demo-plans/ 分支同样解码后分段校验，拦截 %2e%2e / 双重编码 / 反斜杠 / 空字节路径穿越
    expect(sanitizeOverviewSheetUrl('https://fmkj.top/demo-plans/gy-1f-light.png', pid)).toBe(
      '/demo-plans/gy-1f-light.png',
    )
    expect(
      sanitizeOverviewSheetUrl(
        `/demo-plans/%2e%2e/api/media/file/mcp-floor-${otherPid}-plan.png`,
        pid,
      ),
    ).toBeNull()
    expect(
      sanitizeOverviewSheetUrl(
        `https://fmkj.top/demo-plans/%2e%2e/api/media/file/mcp-floor-${otherPid}-plan.png`,
        pid,
      ),
    ).toBeNull()
    expect(sanitizeOverviewSheetUrl('/demo-plans/.%2e/secret.png', pid)).toBeNull()
    expect(sanitizeOverviewSheetUrl('/demo-plans/%252e%252e/secret.png', pid)).toBeNull()
    expect(sanitizeOverviewSheetUrl('/demo-plans/foo%5cbar.png', pid)).toBeNull()
    expect(sanitizeOverviewSheetUrl('/demo-plans/foo%00.png', pid)).toBeNull()
    expect(sanitizeOverviewSheetUrl('/demo-plans/%E0%A4%A.png', pid)).toBeNull()

    // 单楼层生产绝对地址写入 scene 后，总览 2D 舞台必须解析出真实相对底图路径，绝不回落「尚未上传户型底图」
    const absScene = {
      elements: buildSheetElements({
        index: 0,
        name: '一层',
        fileId: 'sh-abs',
        sheetId: 'sheet-abs-1',
      }),
      files: {
        'sh-abs': {
          id: 'sh-abs',
          dataURL: 'https://fmkj.top/api/media/file/mr-wang-160.jpg',
          mimeType: 'image/jpeg',
        },
      },
    }
    const overview = buildProjectVisualOverview({
      projectId: pid,
      projectName: '实测-160平大横厅改造',
      pointMap: absScene,
      twin3d: null,
      twin3dEnabled: true,
      quotes: [],
      share: buildShareOverviewState({ enabled: true, token: 'share-token-abcdef123456' }),
    })
    expect(overview.floors).toHaveLength(1)
    expect(overview.floors[0]?.url).toBe('/api/media/file/mr-wang-160.jpg')
    expect(overview.share.active).toBe(true)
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

  it('成熟多楼层项目渲染极简三块布局：单行页头、2D(无区域框)/3D(已生成交互 + 未生成引导)切换与报价/方案双预览卡，移除全部冗余模块', async () => {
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
            { id: 'i1', name: '防眩深杯射灯 7W', quantity: 12, price: 249, pricePending: false },
            { id: 'i2', name: '零火三键开关', quantity: 6, price: 189, pricePending: false },
            { id: 'i3', name: '定制线性灯带', quantity: 2, price: 0, pricePending: true },
            { id: 'i4', name: '弱电机柜套件', quantity: 1, price: 0, pricePending: true },
            { id: 'i5', name: '电动窗帘电机', quantity: 4, price: 799, pricePending: false },
            { id: 'i6', name: '中枢网关', quantity: 1, price: 599, pricePending: false },
          ],
          updatedAt: '2026-12-14T08:00:00.000Z',
        },
        {
          id: 'q-2',
          title: '御翠园独栋 8-101 · 初稿',
          status: 'draft',
          total: 32000,
          items: [{ id: 'i7', name: '开关', quantity: 4, price: 189, pricePending: false }],
          updatedAt: '2026-12-12T08:00:00.000Z',
        },
      ],
      contract: { id: 'c-1', status: 'signed', number: 'HT20261214-01', amount: 68420 },
      contractQuoteId: 'q-1',
      share: buildShareOverviewState({
        enabled: true,
        token: 'share-token-12345678',
        passwordHash: hashSharePassword('1234'),
      }),
    })

    expect(summary.floorCount).toBe(2)
    expect(summary.pointCount).toBe(24)
    expect(summary.twin3d).toEqual({
      enabled: true,
      totalFloors: 2,
      readyFloors: 1,
      defaultSheetId: s0.id,
    })
    expect(summary.quotes.primary?.pendingPriceCount).toBe(2)
    expect(summary.quotes.primary?.itemCount).toBe(6)
    expect(summary.quotes.primary?.totalQuantity).toBe(26)
    expect(summary.quotes.primary?.previewItems).toHaveLength(5)
    expect(summary.quotes.primary?.previewItems[2]).toMatchObject({
      name: '定制线性灯带',
      pendingPrice: true,
      subtotalDisplay: '待定价',
    })

    await act(async () => {
      root.render(
        <ProjectOverview
          data={baseProjectData}
          summary={summary}
          twinPayloadsBySheetId={{ [s0.id]: sampleTwinPayload }}
          form={{ id: baseProjectData.id, name: baseProjectData.displayName }}
          readOnly={false}
          twin3dEnabled
          danger={<div data-testid="mock-delete-project">删除项目区块</div>}
        />,
      )
    })

    // 1. 极简页头：项目名称、状态标签、单行元信息、编辑信息按钮；彻底移除旧 KPI/进度条/底部档案卡
    expect(host.querySelector('[data-slot="overview-minimal-header"]')).toBeTruthy()
    expect(host.querySelector('[data-slot="overview-kpi-grid"]')).toBeNull()
    expect(host.querySelector('[data-slot="overview-workflow-bar"]')).toBeNull()
    expect(host.querySelector('[data-slot="overview-archive-section"]')).toBeNull()

    const text = host.textContent ?? ''
    expect(text).toContain('御翠园独栋 8-101')
    expect(text).toContain('林志远 · 御翠园独栋 · 米家')
    expect(text).toContain('2D 平面与点位')
    expect(text).toContain('3D 空间视图')
    expect(text).toContain('进入编辑')
    expect(text).not.toContain('全流程进度')
    expect(text).not.toContain('房间点位分布')
    expect(text).not.toContain('设备系统构成')
    expect(text).not.toContain('客户与房屋档案')
    expect(text).not.toContain('下一步建议')

    // 2. 2D 视图默认渲染 PlanFigure 且 showAreas={false}（不叠生硬区域框线与框文字）
    const stage2d = host.querySelector('[data-slot="overview-stage-2d"]')
    expect(stage2d).toBeTruthy()
    expect(stage2d?.querySelector('svg[role="img"]')).toBeTruthy()
    expect(stage2d?.querySelector('svg polygon')).toBeNull()

    // 3. 切到 3D 空间视图 → 1F 已生成 3D，直接内嵌 Twin3dIframeViewport + 全屏入口
    const modeRadios = host.querySelectorAll(
      '[data-slot="overview-stage-mode-switcher"] [role="radio"]',
    )
    expect(modeRadios.length).toBe(2)
    await act(async () => {
      ;(modeRadios[1] as HTMLElement).click()
    })
    expect(host.querySelector('[data-slot="overview-stage-3d"]')).toBeTruthy()
    const twinHost = host.querySelector('[data-slot="twin3d-iframe-host"]')
    expect(twinHost).toBeTruthy()
    expect(twinHost?.getAttribute('data-mode')).toBe('design')
    expect(twinHost?.getAttribute('data-project-id')).toBe(baseProjectData.id)
    expect(twinHost?.getAttribute('data-sheet-id')).toBe(s0.id)
    expect(host.querySelector('[data-slot="overview-enter-3d-link"]')?.textContent).toContain(
      '全屏进入 3D 空间',
    )

    // 4. 在 3D 视图切到 2F（尚未生成 3D）→ 呈现优雅空态提示与「去生成 3D 视图」主按钮
    const floorRadios = host.querySelectorAll(
      '[data-slot="overview-floor-switcher"] [role="radio"]',
    )
    expect(floorRadios.length).toBe(2)
    await act(async () => {
      ;(floorRadios[1] as HTMLElement).click()
    })
    const empty3d = host.querySelector('[data-slot="overview-3d-empty"]')
    expect(empty3d).toBeTruthy()
    expect(empty3d?.textContent).toContain('尚未生成 3D 视图')
    expect(empty3d?.textContent).toContain('去生成 3D 视图')

    // 5. 下方仅 2 张精致预览卡（报价单预览 + 方案预览）
    const dualSection = host.querySelector('[data-slot="overview-dual-preview"]')
    expect(dualSection?.children.length).toBe(2)
    const quoteCard = host.querySelector('[data-slot="overview-quote-card"]')
    expect(quoteCard?.textContent).toContain('报价单预览')
    expect(quoteCard?.textContent).toContain('¥68,420.00')
    expect(quoteCard?.textContent).toContain('含 2 项待定价')
    expect(quoteCard?.textContent).toContain('26 件设备')
    expect(quoteCard?.textContent).toContain('防眩深杯射灯 7W')
    expect(quoteCard?.textContent).toContain('定制线性灯带')
    expect(quoteCard?.textContent).toContain('待定价')
    expect(quoteCard?.textContent).toContain('另有 1 项设备明细')

    const proposalCard = host.querySelector('[data-slot="overview-proposal-card"]')
    expect(proposalCard?.textContent).toContain('方案预览')
    expect(proposalCard?.textContent).toContain('已开启 · 密码锁')
    expect(proposalCard?.textContent).toContain('HT20261214-01')
    expect(proposalCard?.textContent).toContain('进入完整方案与分享中心')

    // 6. 点击右上「编辑信息」仍可完整打开 ProjectForm 与 owner 删除区块
    const editBtn = [...host.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('编辑信息'),
    )!
    await act(async () => {
      editBtn.click()
    })
    expect(host.querySelector('[data-testid="mock-project-form"]')).toBeTruthy()
    expect(host.querySelector('[data-testid="mock-delete-project"]')).toBeTruthy()
  })

  it('未生成 3D 的空白项目：2D 显示上传底图引导、3D 显示「当前项目尚未生成 3D 视图」与「去生成 3D 视图」，无报价显示「去生成报价单」', async () => {
    const emptySummary = buildProjectVisualOverview({
      projectId: 'p-empty',
      projectName: '星河湾 3-1802',
      twin3dEnabled: true,
      quotes: [],
      share: buildShareOverviewState(null),
    })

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
            updated: '2026年12月14日',
            stage: { label: '进行中', variant: 'neutral' },
          }}
          summary={emptySummary}
          form={{ id: 'p-empty', name: '星河湾 3-1802' }}
          readOnly
          twin3dEnabled
        />,
      )
    })

    expect(host.querySelector('[data-slot="overview-floorplan-empty"]')).toBeTruthy()
    expect(host.textContent).toContain('去上传户型图并布点')
    expect(host.querySelector('[data-slot="overview-quote-empty"]')).toBeTruthy()
    expect(host.textContent).toContain('去生成报价单')
    expect(host.textContent).toContain('未开启')
    expect(host.textContent).not.toContain('编辑信息')

    // 切到 3D 视图 → 显示项目级未生成 3D 空态提示卡
    const modeRadios = host.querySelectorAll(
      '[data-slot="overview-stage-mode-switcher"] [role="radio"]',
    )
    await act(async () => {
      ;(modeRadios[1] as HTMLElement).click()
    })
    const empty3d = host.querySelector('[data-slot="overview-3d-empty"]')
    expect(empty3d?.textContent).toContain('当前项目尚未生成 3D 视图')
    expect(empty3d?.textContent).toContain('去生成 3D 视图')
    const gen3dLink = empty3d?.querySelector('a[href="/projects/p-empty/twin-3d"]')
    expect(gen3dLink).toBeTruthy()
  })

  it('严格区分「空白草稿(—)」「全待定价(待定价)」与「0 元赠品(¥0.00)」', () => {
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
          updatedAt: '2026-12-14T08:00:00.000Z',
        },
      ],
      share: buildShareOverviewState(null),
    })
    expect(blankDraftSummary.quotes.primary?.totalDisplay).toBe('—')
    expect(blankDraftSummary.quotes.primary?.pendingPriceCount).toBe(0)

    const allPendingSummary = buildProjectVisualOverview({
      projectId: 'p-pending',
      projectName: '全待定价项目',
      twin3dEnabled: false,
      quotes: [
        {
          id: 'q-pending',
          title: '全待定价项目 · 报价 1',
          status: 'draft',
          total: 0,
          items: [{ id: 'p1', name: '定制中控屏', quantity: 2, price: 0, pricePending: true }],
          fees: [],
          updatedAt: '2026-12-14T08:00:00.000Z',
        },
      ],
      share: buildShareOverviewState(null),
    })
    expect(allPendingSummary.quotes.primary?.totalDisplay).toBe('待定价')
    expect(allPendingSummary.quotes.primary?.pendingPriceCount).toBe(1)
    expect(allPendingSummary.quotes.primary?.previewItems[0]?.subtotalDisplay).toBe('待定价')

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
          items: [{ id: 'g1', name: '0元赠品面板', quantity: 1, price: 0, pricePending: false }],
          fees: [],
          updatedAt: '2026-12-14T08:00:00.000Z',
        },
      ],
      share: buildShareOverviewState(null),
    })
    expect(giftSummary.quotes.primary?.totalDisplay).toBe('¥0.00')
    expect(giftSummary.quotes.primary?.pendingPriceCount).toBe(0)
    expect(giftSummary.quotes.primary?.previewItems[0]?.subtotalDisplay).toBe('¥0.00')
  })
})

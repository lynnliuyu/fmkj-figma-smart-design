// @vitest-environment happy-dom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))
vi.mock('./archive/actions', () => ({
  setProjectArchived: vi.fn(async () => ({ ok: true as const })),
}))
vi.mock('next/link', () => ({
  default: ({ href, children, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('@/components/twin-3d/Twin3dIframeViewport', async () => {
  const React = await import('react')
  return {
    Twin3dIframeViewport: React.forwardRef(function MockTwin3dIframeViewport(
      { mode, hud, initialTheme, intro, payload, onReady }: any,
      ref,
    ) {
      const onReadyRef = React.useRef(onReady)
      onReadyRef.current = onReady
      React.useImperativeHandle(ref, () => ({
        setTheme: vi.fn(),
        setSmartPanelOpen: vi.fn(),
        setViewMode: vi.fn(),
        controlFirstPersonTour: vi.fn(),
        isReady: () => true,
      }))
      React.useEffect(() => {
        onReadyRef.current?.()
      }, [])
      return (
        <div
          data-slot="twin3d-iframe-host"
          data-mode={mode}
          data-hud={hud ?? 'default'}
          data-initial-theme={initialTheme ?? ''}
          data-intro={String(intro)}
          data-project-id={payload?.projectId ?? ''}
          data-sheet-id={payload?.sheet?.id ?? ''}
        />
      )
    }),
  }
})
vi.mock('../project-form', () => ({
  ProjectForm: ({ initial, onCancel }: any) => (
    <form data-testid="mock-project-form">
      <span>{`编辑表单:${initial.name}`}</span>
      <button type="button" onClick={onCancel}>
        取消编辑
      </button>
    </form>
  ),
}))

import { BUILTIN_DEMO_SHEETS } from '@/lib/builtin-demo-sheets'
import { BLANK_SHEET_URL, markerFileId } from '@/lib/point-markers'
import * as ps from '@/lib/point-scene'
import { hashSharePassword } from '@/lib/project-access'
import { SHEET, sheetOrigin } from '@/lib/sheet-spec'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import * as fx from '@/test-utils/ui-fixtures'
import * as ov from './overview-summary'
import { ProjectOverview, type ProjectOverviewData } from './project-overview'

const PID = '11111111-1111-4111-8111-111111111111'
const s0 = BUILTIN_DEMO_SHEETS[0]!
const sampleShell = {
  walls: [
    { id: 'W1', start: [0, 0] as [number, number], end: [8000, 0] as [number, number] },
    { id: 'W2', start: [8000, 0] as [number, number], end: [8000, 6000] as [number, number] },
  ],
  openings: [{ id: 'OP1', wallId: 'W1', type: 'entry_door' as const, offsetAlongWall: 1200 }],
}
const sampleTwinPayload: EeveeProjectTwinPayload = {
  projectId: PID,
  projectName: '御翠园独栋 8-101',
  sheet: { id: s0.id, name: s0.name, imageUrl: s0.url, width: SHEET.width, height: SHEET.height },
  areas: [],
  points: [],
  quoteContext: null,
  shell: sampleShell,
}
const makeProjectData = (over: Partial<ProjectOverviewData> = {}): ProjectOverviewData =>
  fx.kv(
    `customerName=null|customerPhone=null|community=null|address=null|platform=null|budget=null|notes=null|needSummary=null|id=${PID}|displayName=御翠园独栋 8-101|updated=2026年12月14日`,
    { stage: { label: '进行中', variant: 'neutral' }, ...over },
  ) as unknown as ProjectOverviewData
const baseProjectData = makeProjectData(
  fx.kv(
    'customerName=林志远|customerPhone=13812345678|community=御翠园独栋|address=8栋 101室|platform=米家|budget=#85000|notes=客厅做无主灯联动|needSummary=三层独栋全屋智能升级',
    { stage: { label: '已签约', variant: 'success' } },
  ) as Partial<ProjectOverviewData>,
)
const quoteRows = (raw: string) => fx.table('id name quantity price pricePending', raw)
const overviewOf = (over: Record<string, unknown>) =>
  ov.buildProjectVisualOverview({
    projectId: PID,
    projectName: baseProjectData.displayName,
    twin3dEnabled: true,
    quotes: [],
    share: ov.buildShareOverviewState(null),
    ...over,
  } as any)

function buildSampleScene() {
  const elements: ps.SceneEl[] = []
  const files: Record<string, ps.SceneFile> = {}
  BUILTIN_DEMO_SHEETS.slice(0, 2).forEach((sheet, idx) => {
    const [fileId, o] = [`sheet-file-${sheet.id}`, sheetOrigin(idx)]
    files[fileId] = { id: fileId, dataURL: sheet.url, mimeType: 'image/png' }
    elements.push(
      ...ps.buildSheetElements({ index: idx, name: sheet.name, fileId, sheetId: sheet.id }),
    )
    for (const a of sheet.areas)
      elements.push(
        ...ps.buildAreaElements({
          name: a.name,
          x: o.x + Math.round(a.x0 * SHEET.width),
          y: o.y + Math.round(a.y0 * SHEET.height),
          width: Math.max(20, Math.round((a.x1 - a.x0) * SHEET.width)),
          height: Math.max(20, Math.round((a.y1 - a.y0) * SHEET.height)),
        }),
      )
    for (const p of sheet.points.slice(0, 12)) {
      files[markerFileId(p.type)] = ps.markerFile(p.type)
      elements.push(
        ...ps.buildPointElements({
          deviceType: p.type,
          cx: o.x + Math.round(p.rx * SHEET.width),
          cy: o.y + Math.round(p.ry * SHEET.height),
          code: p.code,
          productId: null,
        }),
      )
    }
  })
  return { elements, files }
}

describe('Issue #619 项目总览页极简三块布局（overview-summary & ProjectOverview）', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  beforeEach(() => {
    fx.stubBrowserApis('animate')
    dom = fx.createDomHarness()
  })
  afterEach(async () => {
    await dom.unmountAsync()
    vi.restoreAllMocks()
  })

  it('sanitizeOverviewSheetUrl 仅放行本项目安全底图并拦截跨项目 mcp-floor-* 私图与非法协议', () => {
    const ownMcp = `/api/media/file/mcp-floor-${PID}-plan.png`
    const otherMcp = '/api/media/file/mcp-floor-22222222-2222-4222-8222-222222222222-plan.png'
    for (const url of [
      '/demo-plans/gy-1f-light.png',
      ownMcp,
      '/api/media/file/public-plan.png',
      'https://fmkj.top/api/media/file/mr-wang-160.jpg',
      'http://127.0.0.1:3681/api/media/file/local-sheet.jpg',
      `https://fmkj.top${ownMcp}`,
      'https://fmkj.top/demo-plans/gy-1f-light.png',
    ])
      expect(ov.sanitizeOverviewSheetUrl(url, PID), url).toBe(url.replace(/^https?:\/\/[^/]+/, ''))

    for (const url of [
      otherMcp,
      BLANK_SHEET_URL,
      `https://fmkj.top${otherMcp}`,
      `/demo-plans/%2e%2e${otherMcp}`,
      `https://fmkj.top/demo-plans/%2e%2e${otherMcp}`,
      ...'https://evil.example.com/leak.png|https://evil.example.com/api/media/file/leak.png|javascript:alert(1)|data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=|/api/media/file/%252e%252e%252fsecret.png|/api/media/file/foo%0d%0abar.png|/demo-plans/.%2e/secret.png|/demo-plans/%252e%252e/secret.png|/demo-plans/foo%5cbar.png|/demo-plans/foo%00.png|/demo-plans/%E0%A4%A.png'.split(
        '|',
      ),
    ])
      expect(ov.sanitizeOverviewSheetUrl(url, PID), url).toBeNull()

    const overview = overviewOf({
      projectName: '实测-160平大横厅改造',
      pointMap: {
        elements: ps.buildSheetElements({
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
      },
      twin3d: null,
      share: ov.buildShareOverviewState({ enabled: true, token: 'share-token-abcdef123456' }),
    })
    expect([overview.floors.length, overview.floors[0]?.url, overview.share.active]).toEqual([
      1,
      '/api/media/file/mr-wang-160.jpg',
      true,
    ])
  })

  it('countPendingQuoteItems 严格遵循 #526 pricePending 口径，区分待报价与 0 元赠品', () => {
    expect(
      ov.countPendingQuoteItems(
        quoteRows(
          '1|智能开关|#1|#199|false\n2|0元赠品面板|#1|#0|false\n3|待报价定制灯带|#1|#0|true\n4|已补正价灯具|#1|#299|true\n5|待核价机柜|#1|#0|true',
        ) as any,
      ),
    ).toBe(2)
  })

  it('buildShareOverviewState 完整区分未开启/公开/密码保护/已过期且绝不透出敏感凭证', () => {
    const shareOf = (over: Record<string, unknown>) =>
      ov.buildShareOverviewState(
        fx.kv('enabled=true|role=read|expiresAt=null|passwordHash=null', over) as any,
      )

    expect(ov.buildShareOverviewState(null)).toMatchObject(
      fx.kv('status=off|active=false|label=未开启'),
    )

    const pub = shareOf({ token: 'secret-token-123456' })
    expect(pub).toMatchObject(fx.kv('status=public|active=true|label=已开启 · 公开'))
    expect(JSON.stringify(pub)).not.toContain('secret-token')

    const hash = hashSharePassword('8888')
    const pwd = shareOf({ token: 'secret-token-abcdef', passwordHash: hash })
    expect(pwd).toMatchObject(
      fx.kv('status=password|active=true|hasPassword=true|label=已开启 · 密码锁'),
    )
    fx.expectTexts(JSON.stringify(pwd), '', ['secret-token', hash])

    expect(
      shareOf({ token: 'secret-token-expired', expiresAt: '2020-01-01T00:00:00.000Z' }),
    ).toMatchObject(fx.kv('status=expired|active=false|expired=true|label=已过期'))
  })

  it('成熟多楼层项目渲染极简三块布局：单行页头、2D(无区域框)/3D(已生成交互 + 未生成引导)切换与报价/方案双预览卡，移除全部冗余模块', async () => {
    const q1Items = quoteRows(
      'i1|防眩深杯射灯 7W|#12|#249|false\ni2|零火三键开关|#6|#189|false\ni3|定制线性灯带|#2|#0|true\ni4|弱电机柜套件|#1|#0|true\ni5|电动窗帘电机|#4|#799|false\ni6|中枢网关|#1|#599|false',
    )
    const summary = overviewOf({
      pointMap: buildSampleScene(),
      twin3d: { version: 2, defaultSheetId: s0.id, sheets: { [s0.id]: sampleShell } },
      quotes: [
        fx.makeQuote(
          fx.kv(
            'id=q-1|title=御翠园独栋 8-101 · 全屋智能旗舰方案|status=accepted|total=#68420|updatedAt=2026-12-14T08:00:00.000Z',
            {
              items: q1Items,
            },
          ),
        ),
        fx.makeQuote(
          fx.kv(
            'id=q-2|title=御翠园独栋 8-101 · 初稿|total=#32000|updatedAt=2026-12-12T08:00:00.000Z',
            {
              items: quoteRows('i7|开关|#4|#189|false'),
            },
          ),
        ),
      ],
      contract: fx.kv('id=c-1|status=signed|number=HT20261214-01|amount=#68420'),
      contractQuoteId: 'q-1',
      share: ov.buildShareOverviewState({
        enabled: true,
        token: 'share-token-12345678',
        passwordHash: hashSharePassword('1234'),
      }),
    })

    expect([summary.floorCount, summary.pointCount]).toEqual([2, 24])
    expect(summary.twin3d).toEqual(
      fx.kv(`enabled=true|totalFloors=#2|readyFloors=#1|defaultSheetId=${s0.id}`),
    )
    expect(summary.quotes.primary).toMatchObject(
      fx.kv('pendingPriceCount=#2|itemCount=#6|totalQuantity=#26'),
    )
    expect(summary.quotes.primary?.previewItems).toHaveLength(5)
    expect(summary.quotes.primary?.previewItems[2]).toMatchObject(
      fx.kv('name=定制线性灯带|pendingPrice=true|subtotalDisplay=待定价'),
    )

    await dom.renderAsync(
      <ProjectOverview
        data={baseProjectData}
        summary={summary}
        twinPayloadsBySheetId={{ [s0.id]: sampleTwinPayload }}
        form={{ id: PID, name: baseProjectData.displayName }}
        readOnly={false}
        twin3dEnabled
        danger={<div data-testid="mock-delete-project">删除项目区块</div>}
      />,
    )

    dom.expectPresent('[data-slot="overview-minimal-header"]')
    dom.expectAbsent(
      '[data-slot="overview-kpi-grid"]|[data-slot="overview-workflow-bar"]|[data-slot="overview-archive-section"]',
    )
    fx.expectTexts(
      dom.el.textContent,
      '御翠园独栋 8-101|林志远 · 御翠园独栋 · 米家|2D 平面与点位|3D 空间视图|进入编辑',
      '全流程进度|房间点位分布|设备系统构成|客户与房屋档案|下一步建议',
    )

    const stage2d = dom.slot('overview-stage-2d')
    expect(stage2d?.querySelector('svg[role="img"]')).toBeTruthy()
    expect(stage2d?.querySelector('svg polygon')).toBeNull()

    const modeRadios = dom.qa('[data-slot="overview-stage-mode-switcher"] [role="radio"]')
    expect(modeRadios).toHaveLength(2)
    await dom.clickAsync(modeRadios[1]!)
    expect(dom.slot('overview-stage-3d')).toBeTruthy()
    fx.expectAttrs(dom.slot('twin3d-iframe-host'), {
      'data-mode': 'design',
      'data-hud': 'frameless',
      'data-initial-theme': 'night',
      'data-intro': 'false',
      'data-project-id': PID,
      'data-sheet-id': s0.id,
    })
    expect(dom.slot('overview-stage-3d')?.getAttribute('data-density')).toBe('card')
    expect(
      dom.slot('overview-stage-3d')?.querySelector('[data-action="cycle-weather"]'),
    ).toBeTruthy()
    expect(
      dom.slot('overview-stage-3d')?.querySelector('[data-action="smart-control-toggle"]'),
    ).toBeTruthy()
    expect(dom.slot('overview-enter-3d-link')?.textContent).toContain('全屏进入 3D 空间')

    const floorRadios = dom.qa('[data-slot="overview-floor-switcher"] [role="radio"]')
    expect(floorRadios).toHaveLength(2)
    await dom.clickAsync(floorRadios[1]!)
    fx.expectTexts(dom.slot('overview-3d-empty')?.textContent, '尚未生成 3D 视图|去生成 3D 视图')

    expect(dom.slot('overview-dual-preview')?.children.length).toBe(2)
    const quoteCard = dom.slot('overview-quote-card')!
    fx.expectTexts(
      quoteCard.textContent,
      '报价单预览|编辑|进入打印页|¥68,420.00|含 2 项待定价|26 件设备|防眩深杯射灯 7W|定制线性灯带|待定价|另有 1 项设备明细',
    )
    expect(
      quoteCard.querySelector('[data-slot="overview-quote-edit-btn"]')?.getAttribute('href'),
    ).toBe(`/projects/${PID}/quotes`)
    expect(
      quoteCard.querySelector('[data-slot="overview-quote-print-link"]')?.getAttribute('href'),
    ).toBe(`/print/quotes/q-1?from=${encodeURIComponent(`/projects/${PID}`)}`)
    const proposalCard = dom.slot('overview-proposal-card')!
    expect(proposalCard).toBeTruthy()
    fx.expectTexts(
      proposalCard.textContent,
      '方案预览|完整方案书|进入完整方案页',
      '已开启 · 密码锁|HT20261214-01|楼层图纸|设备点位|3D 空间|业主免登录分享|合同状态|覆盖空间',
    )
    expect(
      proposalCard.querySelector('[data-slot="overview-proposal-full-link"]')?.getAttribute('href'),
    ).toBe(
      `/print/projects/${PID}/proposal?template=qixu&quoteId=q-1&from=${encodeURIComponent(`/projects/${PID}`)}`,
    )
    const proposalHost = proposalCard.querySelector<HTMLElement>(
      '[data-slot="overview-proposal-iframe-host"]',
    )
    expect(proposalHost?.getAttribute('data-iframe-src')).toBe(
      `/print/projects/${PID}/proposal?template=qixu&quoteId=q-1&embed=1`,
    )

    await dom.clickAsync(dom.byText('button', '编辑信息')!)
    dom.expectPresent('[data-testid="mock-project-form"]|[data-testid="mock-delete-project"]')
  })

  it('未生成 3D 的空白项目：2D 显示上传底图引导、3D 显示「当前项目尚未生成 3D 视图」与「去生成 3D 视图」，无报价显示「去生成报价单」，方案预览显示极简空态', async () => {
    const emptySummary = overviewOf({ projectId: 'p-empty', projectName: '星河湾 3-1802' })
    await dom.renderAsync(
      <ProjectOverview
        data={makeProjectData({ id: 'p-empty', displayName: '星河湾 3-1802' })}
        summary={emptySummary}
        form={{ id: 'p-empty', name: '星河湾 3-1802' }}
        readOnly
        twin3dEnabled
      />,
    )

    dom.expectPresent(
      '[data-slot="overview-floorplan-empty"]|[data-slot="overview-quote-empty"]|[data-slot="overview-proposal-empty"]',
    )
    fx.expectTexts(
      dom.el.textContent,
      '去上传户型图并布点|去生成报价单|尚未生成方案书|去布置点位',
      '编辑信息|未开启|业主免登录分享|合同状态|覆盖空间',
    )

    await dom.clickAsync(dom.qa('[data-slot="overview-stage-mode-switcher"] [role="radio"]')[1]!)
    const empty3d = dom.slot('overview-3d-empty')
    fx.expectTexts(empty3d?.textContent, '当前项目尚未生成 3D 视图|去生成 3D 视图')
    expect(empty3d?.querySelector('a[href="/projects/p-empty/twin-3d"]')).toBeTruthy()
  })

  it('严格区分「空白草稿(—)」「全待定价(待定价)」与「0 元赠品(¥0.00)」', () => {
    const quoteSummary = (projectId: string, projectName: string, items: unknown[]) =>
      overviewOf({
        projectId,
        projectName,
        twin3dEnabled: false,
        quotes: [
          fx.makeQuote({
            id: `q-${projectId}`,
            title: `${projectName} · 报价 1`,
            items,
            updatedAt: '2026-12-14T08:00:00.000Z',
          }),
        ],
      }).quotes.primary

    expect(quoteSummary('p-draft', '空白草稿项目', [])).toMatchObject({
      totalDisplay: '—',
      pendingPriceCount: 0,
    })

    const pending = quoteSummary('p-pending', '全待定价项目', quoteRows('p1|定制中控屏|#2|#0|true'))
    expect(pending).toMatchObject({ totalDisplay: '待定价', pendingPriceCount: 1 })
    expect(pending?.previewItems[0]?.subtotalDisplay).toBe('待定价')

    const gift = quoteSummary('p-gift', '赠品项目', quoteRows('g1|0元赠品面板|#1|#0|false'))
    expect(gift).toMatchObject({ totalDisplay: '¥0.00', pendingPriceCount: 0 })
    expect(gift?.previewItems[0]?.subtotalDisplay).toBe('¥0.00')
  })

  it('Issue #758：已有底图与点位但未生成 3D 时，「3D 空间视图」分段展示轻提示小点并强化 10 秒视频空态说明', async () => {
    const readyFor3d = overviewOf({ pointMap: buildSampleScene(), twin3d: null })
    await dom.renderAsync(
      <ProjectOverview
        data={baseProjectData}
        summary={readyFor3d}
        form={{ id: PID, name: baseProjectData.displayName }}
        readOnly={false}
        twin3dEnabled
      />,
    )
    expect(dom.slot('overview-3d-ready-dot')).toBeTruthy()
    await dom.clickAsync(dom.qa('[data-slot="overview-stage-mode-switcher"] [role="radio"]')[1]!)
    fx.expectTexts(
      dom.slot('overview-3d-empty')?.textContent,
      '自动继承当前 12 个 2D 点位与户型|录 10 秒 3D 视频给业主看|去生成 3D 视图',
    )
  })

  it('Issue #758：已生成 3D 的楼层与空白项目均不展示「3D 空间视图」轻提示小点', async () => {
    const with1f3d = overviewOf({
      pointMap: buildSampleScene(),
      twin3d: { version: 2, defaultSheetId: s0.id, sheets: { [s0.id]: sampleShell } },
    })
    await dom.renderAsync(
      <ProjectOverview
        data={baseProjectData}
        summary={with1f3d}
        twinPayloadsBySheetId={{ [s0.id]: sampleTwinPayload }}
        form={{ id: PID, name: baseProjectData.displayName }}
        readOnly={false}
        twin3dEnabled
      />,
    )
    expect(dom.slot('overview-3d-ready-dot')).toBeNull()
  })

  it('Issue #758：无底图空白项目不展示「3D 空间视图」轻提示小点', async () => {
    const blank = overviewOf({ projectId: 'p-blank', projectName: '空白项目' })
    await dom.renderAsync(
      <ProjectOverview
        data={makeProjectData({ id: 'p-blank', displayName: '空白项目' })}
        summary={blank}
        form={{ id: 'p-blank', name: '空白项目' }}
        readOnly={false}
        twin3dEnabled
      />,
    )
    expect(dom.slot('overview-3d-ready-dot')).toBeNull()
  })

  it('Issue #780：2D 外引线展示匹配商品实图与未选型品类、点选双向脉冲高亮、点击放大 Lightbox（缩放/实图切换/隐藏引线/Esc 关闭）且 0 点位楼层无空侧栏', async () => {
    // 构造 2 层场景：1F 含已匹配商品与未选型品类点位，2F 为 0 点位干净楼层
    const s1 = BUILTIN_DEMO_SHEETS[0]!
    const s2 = BUILTIN_DEMO_SHEETS[1]!
    const elements: ps.SceneEl[] = [
      ...ps.buildSheetElements({ index: 0, name: '1F 首层', fileId: 'f1', sheetId: s1.id }),
      ...ps.buildSheetElements({ index: 1, name: '2F 二层', fileId: 'f2', sheetId: s2.id }),
      ...ps.buildPointElements({
        deviceType: 'downlight',
        cx: 180,
        cy: 220,
        code: 'L1',
        productId: null,
      }),
      ...ps.buildPointElements({
        deviceType: 'downlight',
        cx: 260,
        cy: 300,
        code: 'L2',
        productId: null,
      }),
      ...ps.buildPointElements({
        deviceType: 'touch-panel',
        cx: 960,
        cy: 320,
        code: 'G1',
        productId: 'prod-panel-s1',
      }),
      ...ps.buildPointElements({
        deviceType: 'motion-sensor',
        cx: 920,
        cy: 560,
        code: 'S1',
        productId: null,
      }),
    ]
    const files: Record<string, ps.SceneFile> = {
      f1: { id: 'f1', dataURL: s1.url, mimeType: 'image/png' },
      f2: { id: 'f2', dataURL: s2.url, mimeType: 'image/png' },
      [markerFileId('downlight')]: ps.markerFile('downlight'),
      [markerFileId('touch-panel')]: ps.markerFile('touch-panel'),
      [markerFileId('motion-sensor')]: ps.markerFile('motion-sensor'),
    }

    const summary = overviewOf({
      pointMap: { elements, files },
      catalog: [
        {
          id: 'prod-panel-s1',
          name: 'Aqara 妙控屏 S1 Plus',
          shortName: '妙控屏 S1 Plus',
          sku: 'AQ-S1P',
          deviceType: 'touch-panel',
          status: 'active',
          brandName: 'Aqara',
          imageUrl: '/api/media/file/s1-plus.png',
        },
        {
          id: 'prod-dl-t2',
          name: 'Aqara 极光筒灯 T2',
          shortName: '极光筒灯 T2',
          sku: 'AQ-DL-T2',
          deviceType: 'downlight',
          status: 'active',
          brandName: 'Aqara',
          imageUrl: '/api/media/file/dl-t2.png',
        },
      ],
      quotes: [
        fx.makeQuote({
          id: 'q-780',
          title: '旗舰报价',
          status: 'accepted',
          total: 1697,
          items: [
            {
              id: 'qi-dl',
              product: 'prod-dl-t2',
              deviceType: 'downlight',
              name: 'Aqara 极光筒灯 T2',
              shortName: '极光筒灯 T2',
              sku: 'AQ-DL-T2',
              price: 199,
              quantity: 2,
              pricePending: false,
            },
          ],
        }),
      ],
    })

    await dom.renderAsync(
      <ProjectOverview
        data={makeProjectData({ proposalTemplate: 'mono' })}
        summary={summary}
        form={{ id: PID, name: '御翠园独栋 8-101' }}
        readOnly={false}
        twin3dEnabled
      />,
    )

    // 方案预览卡使用项目指定的 mono 模板直出真实方案书 iframe
    expect(
      dom.q('[data-slot="overview-proposal-iframe-host"]')?.getAttribute('data-iframe-src'),
    ).toBe(`/print/projects/${PID}/proposal?template=mono&quoteId=q-780&embed=1`)

    // 1F 左右外引线卡片：已匹配商品展示型号与真实商品缩略图，未选型展示品类与「待选型」
    const leftCards = dom.qa(
      '[data-slot="overview-callout-col-left"] [data-slot="overview-callout-card"]',
    )
    const rightCards = dom.qa(
      '[data-slot="overview-callout-col-right"] [data-slot="overview-callout-card"]',
    )
    expect(leftCards).toHaveLength(1)
    expect(rightCards).toHaveLength(2)
    expect(leftCards[0]?.textContent).toContain('极光筒灯 T2')
    expect(leftCards[0]?.textContent).toContain('×2')
    expect(leftCards[0]?.querySelector('img')?.getAttribute('src')).toBe(
      '/api/media/file/dl-t2.png',
    )
    expect(rightCards.some((c) => c.textContent?.includes('妙控屏 S1 Plus'))).toBe(true)
    expect(rightCards.some((c) => c.textContent?.includes('待选型'))).toBe(true)

    // 点选左侧「极光筒灯 T2」卡片 -> 平面图上 2 个筒灯点位全部同步高亮
    await dom.clickAsync(leftCards[0]!)
    const highlighted = dom.qa('[data-slot="overview-stage-2d"] [data-plan-highlighted="true"]')
    expect(highlighted).toHaveLength(2)

    // 点击 2D 平面图打开高清放大 Lightbox
    await dom.clickAsync(dom.slot('overview-2d-plan-trigger')!)
    const lightbox = dom.slot('overview-2d-lightbox')!
    expect(lightbox).toBeTruthy()
    expect(dom.slot('lightbox-zoom-value')?.textContent).toBe('100%')

    // 放大两次 -> 150%，复位 -> 100%
    await dom.clickAsync(dom.slot('lightbox-zoom-in')!)
    await dom.clickAsync(dom.slot('lightbox-zoom-in')!)
    expect(dom.slot('lightbox-zoom-value')?.textContent).toBe('150%')
    await dom.clickAsync(dom.slot('lightbox-zoom-reset')!)
    expect(dom.slot('lightbox-zoom-value')?.textContent).toBe('100%')

    // 切换为「商品实图」模式 -> 平面图内渲染真实商品缩略图节点
    const lightboxModeRadios = dom.qa('[data-slot="lightbox-marker-mode"] [role="radio"]')
    await dom.clickAsync(lightboxModeRadios[1]!)
    expect(
      lightbox.querySelectorAll('[data-plan-product-node="true"]').length,
    ).toBeGreaterThanOrEqual(2)

    // 隐藏外引线 -> Lightbox 内侧栏卡片收起
    await dom.clickAsync(dom.slot('lightbox-toggle-callouts')!)
    expect(lightbox.querySelector('[data-slot="overview-callout-col-left"]')).toBeNull()

    // Esc 关闭 Lightbox
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(dom.slot('overview-2d-lightbox')).toBeNull()

    // 切到 0 点位 2F 楼层 -> 无任何空侧栏，保持纯净居中平面图
    const floorRadios = dom.qa('[data-slot="overview-floor-switcher"] [role="radio"]')
    await dom.clickAsync(floorRadios[1]!)
    expect(dom.slot('overview-callout-col-left')).toBeNull()
    expect(dom.slot('overview-callout-col-right')).toBeNull()
  })
})

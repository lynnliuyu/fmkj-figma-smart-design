// @vitest-environment happy-dom
import * as fs from 'node:fs'
import * as path from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...rest
  }: {
    href: string
    children: React.ReactNode
    prefetch?: boolean
  }) => (
    <a data-next-link="" href={href} {...rest}>
      {children}
    </a>
  ),
}))

import {
  CasaSerraHome,
  GROWTH_KEYFRAMES,
  GROWTH_MS,
  RETURN_TO_PLAN_MS,
  growthProgressAt,
  returnProgressAt,
} from '@/components/home-stage/casa-serra-home'
import {
  HOME_BACKDROP_STORAGE_KEY,
  defaultBackdropForDemo,
  nextBackdropStyle,
  parseHomeBackdropStyle,
} from '@/components/home-stage/gallery-controls'
import {
  AUTOMATION_SCRIPTS,
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  DELIVERY_PACKAGE_ITEMS,
  LINKABLE_HOME_APPLIANCES,
  PAYMENT_MILESTONES,
  QUOTE_ECOSYSTEM_PLANS,
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_QUOTE_ITEMS,
  REFERENCE_RESIDENCE_ROOMS,
  ROUGH_IN_STANDARDS,
  SCENE_ENTITY_BINDINGS_BY_LINE_SUFFIX,
  computeEcosystemGrandTotal,
  computeEcosystemHardwareTotal,
  computeEcosystemPricePerSqm,
  computeEcosystemServiceTotal,
  computeReferenceQuoteTotal,
  formatCny,
  getQuoteEcosystemPlan,
  getSceneEntityBindingsForQuoteLine,
  groupEcosystemItemsByRoom,
  groupEcosystemItemsBySystem,
} from '@/components/home-stage/stage-data'
import { ICP_FILING_NUMBER, ICP_FILING_URL } from '@/lib/brand'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import { buildTwin3dIframeSrc } from '@/lib/twin3d-payload'

const UNRELEASED_MANIFEST: DesktopReleaseManifest = {
  app: 'fanmeng-space',
  windows: null,
  mac: null,
}

const RELEASED_MANIFEST: DesktopReleaseManifest = {
  app: 'fanmeng-space',
  windows: {
    version: '1.2.3',
    releaseDate: '2026-12-01T00:00:00.000Z',
    assets: [
      {
        file: 'fanmeng-space-setup-1.2.3.exe',
        url: '/downloads/desktop/fanmeng-space-setup-1.2.3.exe',
        size: 98 * 1024 * 1024,
        arch: 'x64',
        format: 'exe',
      },
    ],
  },
  mac: {
    version: '1.2.3',
    releaseDate: '2026-12-01T00:00:00.000Z',
    assets: [
      {
        file: 'fanmeng-space-1.2.3-arm64.dmg',
        url: '/downloads/desktop/fanmeng-space-1.2.3-arm64.dmg',
        size: 112 * 1024 * 1024,
        arch: 'arm64',
        format: 'dmg',
      },
      {
        file: 'fanmeng-space-1.2.3-x64.dmg',
        url: '/downloads/desktop/fanmeng-space-1.2.3-x64.dmg',
        size: 118 * 1024 * 1024,
        arch: 'x64',
        format: 'dmg',
      },
    ],
  },
}

describe('首页画廊', () => {
  let container: HTMLElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('section')
    document.body.append(container)
    root = createRoot(container)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      finished: Promise.resolve(),
    } as unknown as Animation)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
  })

  it('首屏只保留双样板、演示、报价入口、下载和备案', () => {
    const html = renderToStaticMarkup(
      <CasaSerraHome desktopAllowed={false} desktopReleases={UNRELEASED_MANIFEST} />,
    )
    expect(html).toContain('繁梦空间')
    expect(html).toContain('110㎡ 平层')
    expect(html).toContain('180㎡ 独栋')
    expect(html).toContain('报价 / 方案')
    expect(html).toContain('自动播放')
    expect(html).toContain('点击设备查看 3D')
    // #579 / #655：底部中央控制栏与外部场景列表彻底移除；顶栏中段居中展示 时间 / 天气 / 背景 / 演示 / 音乐，
    // 右侧无框纵列极简收口为唯一「全屋智控」手机入口，全屋场景全部在钛金属 iPhone 内部操控
    expect(html).not.toMatch(/gallery-console|gallery-hint|gallery-touch-hint/)
    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    for (const label of [
      '时间',
      '天气',
      '点击切换天气',
      '背景',
      '自动播放',
      '报价 / 方案',
      '微信',
      '下载桌面端',
    ]) {
      expect(header).toContain(label)
    }
    expect(header).toContain('data-picker="time"')
    expect(header).not.toContain('wechat-contact-popover')
    expect(header).not.toMatch(/aria-label="场景"/)
    const rail = html.slice(
      html.indexOf('data-slot="gallery-rail"'),
      html.indexOf('</fieldset>', html.indexOf('data-slot="gallery-rail"')),
    )
    expect(html.indexOf('data-slot="gallery-rail"')).toBeGreaterThan(html.indexOf('</header>'))
    expect(rail).toContain('智控')
    expect(rail).toContain('data-picker="smart"')
    expect(rail).not.toContain('data-picker="time"')
    expect(rail).not.toContain('data-picker="scene"')
    expect(rail).not.toContain('data-slot="scene-rail"')
    expect(rail).not.toContain('data-slot="scene-popover"')
    for (const removedSceneLabel of [
      '场景',
      '归家欢迎',
      '亲友会客',
      '家庭影院',
      '柔和起夜',
      '离家布防',
    ]) {
      expect(rail).not.toContain(removedSceneLabel)
    }
    // 顶栏零实心按钮 / 分段胶囊：不再使用 Astryx Button / IconButton / SegmentedControl 盒子
    expect(header).not.toMatch(/astryx-button|astryx-icon-button|astryx-segmented-control/)
    expect(html).toContain(ICP_FILING_NUMBER)
    expect(html).toContain(ICP_FILING_URL)
    expect(html).not.toMatch(/参考预算|¥|29,?535|50,?203|proposal-drawer|进入工作台/)
    expect(html).not.toMatch(
      /点位|全景沙盘|黄金角|主卧氛围|厨卫特写|透视墙|地暖|Wi-Fi|资产展台|车位快充|home-device-chain|hero-scroll-track|fm-liquid-glass|<filter/,
    )
  })

  it('无 WebGL 仍可查看方案和前往下载页', () => {
    act(() =>
      root.render(<CasaSerraHome desktopAllowed={false} desktopReleases={UNRELEASED_MANIFEST} />),
    )
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain('开启硬件加速')
    expect(container.querySelector('#desktop a')?.getAttribute('href')).toBe('/download')
    expect(container.querySelector('a[href="/projects"]')).toBeNull()
    act(() => container.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!.click())
    expect(container.querySelector('dialog')?.textContent).toContain('¥29,535')
    expect(container.querySelector('[data-slot="proposal-wechat-strip"]')?.textContent).toContain(
      '扫码加微信获取完整方案',
    )
  })

  it('顶栏无框「微信」轻弹窗展示二维码、支持 Esc/点外关闭并与报价抽屉互斥 (#600)', () => {
    act(() =>
      root.render(<CasaSerraHome desktopAllowed={false} desktopReleases={UNRELEASED_MANIFEST} />),
    )

    const wechatBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="wechat-contact-toggle"]',
    )!
    expect(wechatBtn).not.toBeNull()
    expect(wechatBtn.className).toContain('gallery-link')
    expect(wechatBtn.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-slot="wechat-contact-popover"]')).toBeNull()

    // 点击「微信」弹出轻卡片，展示 /brand/wechat-contact-qr.jpg 与标题副标题
    act(() => wechatBtn.click())
    expect(wechatBtn.getAttribute('aria-expanded')).toBe('true')
    const popover = container.querySelector('[data-slot="wechat-contact-popover"]')
    expect(popover).not.toBeNull()
    expect(popover?.textContent).toContain('微信咨询 · 智能玩家-L宇')
    expect(popover?.textContent).toContain('扫码加微信 · 方案演示 / 定制合作 / 客户端体验')
    const qrImg = popover?.querySelector('img')
    expect(qrImg?.getAttribute('src')).toBe('/brand/wechat-contact-qr.jpg')

    // 按 Esc 关闭
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('[data-slot="wechat-contact-popover"]')).toBeNull()
    expect(wechatBtn.getAttribute('aria-expanded')).toBe('false')

    // 再次打开后点击外部关闭
    act(() => wechatBtn.click())
    expect(container.querySelector('[data-slot="wechat-contact-popover"]')).not.toBeNull()
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(container.querySelector('[data-slot="wechat-contact-popover"]')).toBeNull()

    // 与报价抽屉互斥：打开微信再点报价 → 关闭微信并展开抽屉；打开抽屉再点微信 → 关闭抽屉并弹出微信
    act(() => wechatBtn.click())
    expect(container.querySelector('[data-slot="wechat-contact-popover"]')).not.toBeNull()
    act(() => container.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!.click())
    expect(container.querySelector('[data-slot="wechat-contact-popover"]')).toBeNull()
    expect(container.querySelector('[data-slot="proposal-drawer"]')).not.toBeNull()

    act(() => wechatBtn.click())
    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()
    expect(container.querySelector('[data-slot="wechat-contact-popover"]')).not.toBeNull()
  })

  it('有安装包时保留 /download 和原生直链，桌面客户端可进工作台', () => {
    act(() =>
      root.render(<CasaSerraHome desktopAllowed={false} desktopReleases={RELEASED_MANIFEST} />),
    )
    const desktop = container.querySelector('#desktop')!
    expect(desktop.querySelector('a[href="/download"]')).not.toBeNull()
    for (const target of ['windows', 'mac-arm64', 'mac-x64']) {
      const link = desktop.querySelector(`a[href="/downloads/desktop/latest/${target}"]`)
      expect(link).not.toBeNull()
      expect(link?.hasAttribute('data-next-link')).toBe(false)
    }
    act(() => root.render(<CasaSerraHome desktopAllowed desktopReleases={RELEASED_MANIFEST} />))
    expect(container.querySelector('a[href="/projects"]')?.textContent).toBe('进入工作台')
  })

  it('电影级 2D→3D 升维与回落缓动曲线严格单调且覆盖 5 阶段高光节点 (#553)', () => {
    expect(RETURN_TO_PLAN_MS).toBeGreaterThanOrEqual(650)
    expect(RETURN_TO_PLAN_MS).toBeLessThanOrEqual(800)
    expect(GROWTH_MS).toBeGreaterThanOrEqual(5800)
    expect(GROWTH_MS).toBeLessThanOrEqual(6400)

    expect(returnProgressAt(0)).toBe(1)
    expect(returnProgressAt(RETURN_TO_PLAN_MS)).toBe(0)
    let prevRet = 1
    for (let t = 20; t <= RETURN_TO_PLAN_MS; t += 20) {
      const cur = returnProgressAt(t)
      expect(cur).toBeLessThanOrEqual(prevRet)
      prevRet = cur
    }

    for (const [ms, expected] of GROWTH_KEYFRAMES) {
      expect(growthProgressAt(ms)).toBeCloseTo(expected, 6)
    }
    let prevGrow = 0
    for (let t = 50; t <= GROWTH_MS; t += 50) {
      const cur = growthProgressAt(t)
      expect(cur).toBeGreaterThanOrEqual(prevGrow)
      prevGrow = cur
    }
  })
})

describe('stage-data & twin-3d hero URL builder', () => {
  it('builds clean embed=hero and interactive /demo iframe URLs for reference_residence_110', () => {
    const heroUrl = buildTwin3dIframeSrc({
      mode: 'hero',
      plan: REFERENCE_RESIDENCE_PLAN_ID,
      view: '3d',
      theme: 'night',
      intro: false,
      hostOrigin: 'https://fmkj.example.com',
    })
    expect(heroUrl).toContain('embed=hero')
    expect(heroUrl).toContain('plan=reference_residence_110')
    expect(heroUrl).toContain('view=3d')
    expect(heroUrl).toContain('theme=night')
    expect(heroUrl).toContain('intro=0')
    expect(heroUrl).toContain('origin=https%3A%2F%2Ffmkj.example.com')

    const demoUrl = buildTwin3dIframeSrc({
      mode: 'share',
      plan: REFERENCE_RESIDENCE_PLAN_ID,
      interactive: true,
      hostOrigin: 'https://fmkj.example.com',
      title: REFERENCE_RESIDENCE_META.fullTitle,
    })
    expect(demoUrl).toContain('embed=share')
    expect(demoUrl).toContain('plan=reference_residence_110')
    expect(demoUrl).not.toContain('perm=view')
  })

  it('enforces single-source reconciliation, real 2026 retail SKUs, 3D alignment, and zero cost/commerce leaks across both ecosystems (Issue #395)', () => {
    expect(QUOTE_ECOSYSTEM_PLANS).toHaveLength(2)
    expect(DEFAULT_QUOTE_ECOSYSTEM_ID).toBe('mijia_practical')

    const validRoomIds = new Set(REFERENCE_RESIDENCE_ROOMS.map((r) => r.id))
    const roomSwitchQty = REFERENCE_RESIDENCE_ROOMS.reduce(
      (sum, room) =>
        sum +
        room.devices.filter((d) => d.subsystem === 'switch').reduce((acc, d) => acc + d.qty, 0),
      0,
    )
    expect(roomSwitchQty).toBe(15)

    // 全屋自动化剧本 6 套均具备结构化逐条 steps（每步专属真实 3D 指令 + 1150–1350ms 演播节奏）
    expect(AUTOMATION_SCRIPTS.map((s) => s.shortTitle)).toEqual([
      '归家欢迎',
      '家庭影院',
      '亲友会客',
      '柔和起夜',
      '离家布防',
      '厨卫守护',
    ])
    for (const script of AUTOMATION_SCRIPTS) {
      expect(script.steps.length, `${script.id} steps`).toBeGreaterThanOrEqual(3)
      for (const step of script.steps) {
        expect(step.id).toBeTruthy()
        expect(step.label).toBeTruthy()
        expect(step.detail).toBeTruthy()
        expect(step.commands.length, `${script.id}:${step.id} commands`).toBeGreaterThan(0)
        expect(step.durationMs).toBeGreaterThanOrEqual(1150)
        expect(step.durationMs).toBeLessThanOrEqual(1350)
      }
    }
    // 既有家电 5 类单列，不进入硬装智能报价单
    expect(LINKABLE_HOME_APPLIANCES).toHaveLength(5)
    expect(AUTOMATION_SCRIPTS).toHaveLength(6)
    expect(ROUGH_IN_STANDARDS).toHaveLength(5)
    expect(DELIVERY_PACKAGE_ITEMS).toHaveLength(4)
    expect(PAYMENT_MILESTONES.map((m) => m.ratio)).toEqual(['30%', '50%', '20%'])
    expect(PAYMENT_MILESTONES.reduce((sum, m) => sum + Number.parseInt(m.ratio, 10), 0)).toBe(100)

    for (const plan of QUOTE_ECOSYSTEM_PLANS) {
      expect(plan.items).toHaveLength(23)
      expect(plan.services).toHaveLength(2)

      // 1) 每行 roomAllocations 之和严格等于 qty 且全部落入有效 10 间房间
      for (const item of plan.items) {
        expect(validRoomIds.has(item.primaryRoomId)).toBe(true)
        const allocSum = item.roomAllocations.reduce((s, a) => {
          expect(validRoomIds.has(a.roomId)).toBe(true)
          expect(a.qty).toBeGreaterThan(0)
          return s + a.qty
        }, 0)
        expect(allocSum, `${plan.id}:${item.id}`).toBe(item.qty)
      }

      // 2) 单源精确对账：按系统求和 === 按 10 间房间求和 === 硬件小计；硬件 + 工程服务 === 总计（0 元误差）
      const hardwareTotal = computeEcosystemHardwareTotal(plan)
      const serviceTotal = computeEcosystemServiceTotal(plan)
      const grandTotal = computeEcosystemGrandTotal(plan)
      const bySystemSum = groupEcosystemItemsBySystem(plan).reduce((s, g) => s + g.subtotal, 0)
      const byRoomGroups = groupEcosystemItemsByRoom(plan, REFERENCE_RESIDENCE_ROOMS)
      const byRoomSum = byRoomGroups.reduce((s, g) => s + g.subtotal, 0)

      expect(byRoomGroups).toHaveLength(10)
      expect(bySystemSum, `${plan.id} bySystem`).toBe(hardwareTotal)
      expect(byRoomSum, `${plan.id} byRoom`).toBe(hardwareTotal)
      expect(hardwareTotal + serviceTotal, `${plan.id} grand`).toBe(grandTotal)
      expect(formatCny(grandTotal)).toMatch(/^¥[\d,]+$/)

      // 3) 与 3D 物理点位严格对齐：12 开关 + 3 中控屏 = 15；6 窗帘电机 + 18m 轨道；7 无线网点 + 1 PoE；5 存在 + 2 水浸 + 1 烟雾 + 2 门窗；1 VRF + 5 地暖区；1 门锁 + 1 中枢
      const switchQty = plan.items
        .filter((i) => i.subsystem === 'switch')
        .reduce((s, i) => s + i.qty, 0)
      expect(switchQty, `${plan.id} switches+panels`).toBe(15)
      expect(
        plan.items.filter((i) => i.id.includes('-sw-')).map((i) => i.qty),
        `${plan.id} 4-gang split`,
      ).toEqual([4, 3, 3, 2])
      expect(
        plan.items
          .filter((i) => i.subsystem === 'switch' && i.id.includes('-panel-'))
          .map((i) => i.qty),
        `${plan.id} panel split`,
      ).toEqual([1, 2])

      expect(plan.items.find((i) => i.id.endsWith('-curtain-motor'))?.qty).toBe(6)
      expect(plan.items.find((i) => i.id.endsWith('-curtain-track'))?.qty).toBe(18)
      expect(plan.items.find((i) => i.id.endsWith('-light-downlight'))?.qty).toBe(22)
      expect(plan.items.find((i) => i.id.endsWith('-light-strip'))?.qty).toBe(36)
      expect(plan.items.find((i) => i.id.endsWith('-light-driver'))?.qty).toBe(6)
      expect(plan.items.find((i) => i.id.endsWith('-net-router'))?.qty).toBe(1)
      expect(plan.items.find((i) => i.id.endsWith('-net-poe'))?.qty).toBe(1)
      expect(plan.items.find((i) => i.id.endsWith('-net-ceiling-ap'))?.qty).toBe(2)
      expect(plan.items.find((i) => i.id.endsWith('-net-panel-ap'))?.qty).toBe(4)
      expect(plan.items.find((i) => i.id.endsWith('-sensor-presence'))?.qty).toBe(5)
      expect(plan.items.find((i) => i.id.endsWith('-sensor-leak'))?.qty).toBe(2)
      expect(plan.items.find((i) => i.id.endsWith('-sensor-smoke'))?.qty).toBe(1)
      expect(plan.items.find((i) => i.id.endsWith('-sensor-contact'))?.qty).toBe(2)
      expect(plan.items.find((i) => i.id.endsWith('-hvac-vrf'))?.qty).toBe(1)
      expect(plan.items.find((i) => i.id.endsWith('-heating-zone'))?.qty).toBe(5)
      expect(plan.items.find((i) => i.id.endsWith('-lock'))?.qty).toBe(1)
      expect(plan.items.find((i) => i.id.endsWith('-hub'))?.qty).toBe(1)

      // 4) 所有标准硬件行均标注正式库公开脱敏 catalogSku，定制轨道行明确标注 catalogNote
      for (const item of plan.items) {
        if (item.id.endsWith('-curtain-track')) {
          expect(item.catalogSku, `${plan.id}:${item.id}`).toBeUndefined()
          expect(item.catalogNote, `${plan.id}:${item.id}`).toContain('定制轨道辅材')
        } else {
          expect(item.catalogSku, `${plan.id}:${item.id}`).toBeTruthy()
        }
      }

      // 5) 空气净化器 / 电视 / 冰箱 / 洗衣机 / 油烟机绝不作为硬装智能报价 SKU 计费
      const productNamesJoined = plan.items.map((i) => i.productName).join(' ')
      expect(productNamesJoined).not.toMatch(/空气净化器|洗衣机|洗烘一体|油烟机|冰箱|电视/)
      const itemJoined = plan.items
        .map((i) => `${i.brand} ${i.systemName} ${i.productName} ${i.spec}`)
        .join(' ')
      expect(itemJoined).not.toMatch(/DEMO-[A-Z]/)
      expect(itemJoined).not.toMatch(/智能[a-z][a-z0-9-]*设备/i)
      expect(itemJoined).not.toMatch(
        /\bswitch-\d\b|\bdownlight\b|\bmotion-sensor\b|\btouch-panel\b/i,
      )
      expect(itemJoined).not.toMatch(
        /成本价|进货价|底价|渠道价|taobao|jd\.com|tmall|淘口令|右侧|鼠标/i,
      )
    }

    // 6) 精确校验双生态正式产品库公开零售口径总额区间与单方造价
    const mijiaPlan = getQuoteEcosystemPlan('mijia_practical')
    expect(computeEcosystemHardwareTotal(mijiaPlan)).toBe(25535)
    expect(computeEcosystemServiceTotal(mijiaPlan)).toBe(4000)
    expect(computeEcosystemGrandTotal(mijiaPlan)).toBe(29535)
    expect(computeEcosystemPricePerSqm(mijiaPlan, REFERENCE_RESIDENCE_META.areaSqm)).toBe(260)
    expect(computeReferenceQuoteTotal(REFERENCE_RESIDENCE_QUOTE_ITEMS)).toBe(25535)

    const aqaraPlan = getQuoteEcosystemPlan('aqara_flagship')
    expect(computeEcosystemHardwareTotal(aqaraPlan)).toBe(45403)
    expect(computeEcosystemServiceTotal(aqaraPlan)).toBe(4800)
    expect(computeEcosystemGrandTotal(aqaraPlan)).toBe(50203)
    expect(computeEcosystemPricePerSqm(aqaraPlan, REFERENCE_RESIDENCE_META.areaSqm)).toBe(443)

    // 6) 全方案书文本（含剧本、交底、交付、既有家电）零泄露检查
    const allProposalCopy = [
      ...QUOTE_ECOSYSTEM_PLANS.flatMap((p) => [
        p.name,
        p.shortName,
        p.tagline,
        p.warrantyLabel,
        p.highlights.join(' '),
        ...p.services.map((s) => `${s.title} ${s.detail}`),
      ]),
      ...AUTOMATION_SCRIPTS.map((s) => `${s.title} ${s.trigger} ${s.actions.join(' ')}`),
      ...ROUGH_IN_STANDARDS.map(
        (r) => `${r.trade} ${r.title} ${r.hardSpecs.join(' ')} ${r.pitfallNote}`,
      ),
      ...DELIVERY_PACKAGE_ITEMS.map((d) => `${d.title} ${d.detail}`),
      ...LINKABLE_HOME_APPLIANCES.map((a) => `${a.name} ${a.linkageNote}`),
    ].join(' ')
    expect(allProposalCopy).not.toMatch(
      /成本价|进货价|底价|渠道价|\bcost\b|taobao|jd\.com|tmall|淘口令|右侧|鼠标/i,
    )
  })

  it('reconciles 3D physical scene entity bindings (12 switches, 3 panels, 7 Wi-Fi + 1 PoE weak-box, 4 openings -> 6 curtain motors, 1 lock) against twin-3d referenceResidence.ts', () => {
    const refPlanPath = path.resolve(process.cwd(), 'twin-3d/src/demos/referenceResidence.ts')
    const refPlanSource = fs.readFileSync(refPlanPath, 'utf8')

    // 校验 12 个确定性 3D 绑定行后缀全覆盖且每条 sceneEntityId 真实存在于 referenceResidence.ts 中
    const suffixes = Object.keys(SCENE_ENTITY_BINDINGS_BY_LINE_SUFFIX)
    expect(suffixes).toHaveLength(12)

    for (const plan of QUOTE_ECOSYSTEM_PLANS) {
      let boundSwitchTotal = 0
      let boundPanelTotal = 0
      let boundWifiWirelessTotal = 0
      let boundPoeTotal = 0
      let boundCurtainMotorTotal = 0
      let boundLockTotal = 0

      for (const item of plan.items) {
        const bindings = getSceneEntityBindingsForQuoteLine(item.id)
        if (bindings.length === 0) continue

        // 每条绑定行的 units 总和严格等于报价数量 qty
        const unitSum = bindings.reduce((s, b) => s + b.units, 0)
        expect(unitSum, `${plan.id}:${item.id} binding units`).toBe(item.qty)

        // 按房间汇总的绑定件数必须与 roomAllocations 严格一致
        const allocByRoom = new Map<string, number>()
        for (const a of item.roomAllocations) {
          allocByRoom.set(a.roomId, (allocByRoom.get(a.roomId) ?? 0) + a.qty)
        }
        const bindByRoom = new Map<string, number>()
        for (const b of bindings) {
          bindByRoom.set(b.roomId, (bindByRoom.get(b.roomId) ?? 0) + b.units)
          expect(
            refPlanSource,
            `${plan.id}:${item.id} -> ${b.sceneEntityId} must exist in referenceResidence.ts`,
          ).toContain(`'${b.sceneEntityId}'`)
        }
        expect(bindByRoom, `${plan.id}:${item.id} room parity`).toEqual(allocByRoom)

        if (item.id.includes('-sw-')) boundSwitchTotal += unitSum
        if (item.subsystem === 'switch' && item.id.includes('-panel-')) boundPanelTotal += unitSum
        if (
          item.id.endsWith('-net-router') ||
          item.id.endsWith('-net-ceiling-ap') ||
          item.id.endsWith('-net-panel-ap')
        ) {
          boundWifiWirelessTotal += unitSum
        }
        if (item.id.endsWith('-net-poe')) boundPoeTotal += unitSum
        if (item.id.endsWith('-curtain-motor')) {
          boundCurtainMotorTotal += unitSum
          expect(bindings.map((b) => b.sceneEntityId)).toEqual([
            'WIN_LIVING',
            'WIN_MASTER',
            'WIN_MULTI',
            'WIN_BED2',
          ])
        }
        if (item.id.endsWith('-lock')) boundLockTotal += unitSum
      }

      expect(boundSwitchTotal).toBe(12)
      expect(boundPanelTotal).toBe(3)
      expect(boundWifiWirelessTotal).toBe(7)
      expect(boundPoeTotal).toBe(1)
      expect(boundCurtainMotorTotal).toBe(6)
      expect(boundLockTotal).toBe(1)
    }
  })

  it('首页背景辅助函数支持按户型默认解析、循环切换与 URL 透传 (#636)', () => {
    expect(HOME_BACKDROP_STORAGE_KEY).toBe('eevee_home_backdrop_style')
    expect(defaultBackdropForDemo('reference_residence_110')).toBe('city')
    expect(defaultBackdropForDemo('villa_garage_180')).toBe('garden')
    expect(nextBackdropStyle('city').id).toBe('garden')
    expect(nextBackdropStyle('garden').id).toBe('pure')
    expect(nextBackdropStyle('pure').id).toBe('city')
    expect(parseHomeBackdropStyle('garden')).toBe('garden')
    expect(parseHomeBackdropStyle('bad-value')).toBeNull()

    const src = buildTwin3dIframeSrc({
      mode: 'hero',
      hostOrigin: 'http://localhost:3000',
      plan: 'reference_residence_110',
      backdrop: 'garden',
    })
    expect(src).toContain('backdrop=garden')
  })
})

// @vitest-environment happy-dom
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as React from 'react'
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

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    unoptimized: _unoptimized,
    fill: _fill,
    priority: _priority,
    ...rest
  }: {
    src: string
    alt: string
    unoptimized?: boolean
    fill?: boolean
    priority?: boolean
  }) => <span role="img" aria-label={alt} data-image-src={src} {...rest} />,
}))

import { CasaSerraHome } from '@/components/home-stage/casa-serra-home'
import { HomeControlHints } from '@/components/home-stage/home-frameless-hud'
import { resolveHomeHudTokens } from '@/components/home-stage/home-hud-tokens'
import {
  AUTOMATION_SCRIPTS,
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  DELIVERY_PACKAGE_ITEMS,
  FREE_EXPLORE_THRESHOLD,
  HERO_MORPH_LAYERS,
  HERO_MORPH_STAGES,
  LIGHTING_ZONE_THRESHOLD,
  LINKABLE_HOME_APPLIANCES,
  PAYMENT_MILESTONES,
  QUOTE_ECOSYSTEM_PLANS,
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_PLAN_ID,
  REFERENCE_RESIDENCE_QUOTE_ITEMS,
  REFERENCE_RESIDENCE_ROOMS,
  ROUGH_IN_STANDARDS,
  SCENE_ENTITY_BINDINGS_BY_LINE_SUFFIX,
  STAGE_CHAPTERS,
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
  mapScrollToEngineProgress,
  resolveHeroMorphLayer,
  resolveHeroMorphStage,
  resolveHeroStageForChapter,
  resolveStageFromProgress,
} from '@/components/home-stage/stage-data'
import { ICP_FILING_NUMBER, ICP_FILING_URL } from '@/lib/brand'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import { buildTwin3dIframeSrc, EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-payload'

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

describe('stage-data & twin-3d hero URL builder', () => {
  it('resolves all 7 stages and maps hero chapters + 3D visual modes accurately', () => {
    expect(STAGE_CHAPTERS).toHaveLength(7)
    expect(REFERENCE_RESIDENCE_ROOMS).toHaveLength(10)
    expect(REFERENCE_RESIDENCE_META.id).toBe('reference_residence_110')

    expect(resolveStageFromProgress(-0.1)).toBe(0)
    expect(resolveStageFromProgress(0)).toBe(0)
    expect(resolveStageFromProgress(0.1)).toBe(1)
    expect(resolveStageFromProgress(0.18)).toBe(2)
    expect(resolveStageFromProgress(0.32)).toBe(3)
    expect(resolveStageFromProgress(0.55)).toBe(4)
    expect(resolveStageFromProgress(0.75)).toBe(5)
    expect(resolveStageFromProgress(0.92)).toBe(6)
    expect(resolveStageFromProgress(1.5)).toBe(6)

    expect(resolveHeroStageForChapter(0, 'day')).toBe('plan_2d')
    expect(resolveHeroStageForChapter(1, 'day')).toBe('plan_2d')
    expect(resolveHeroStageForChapter(2, 'day')).toBe('normalize')
    expect(resolveHeroStageForChapter(3, 'day')).toBe('points')
    expect(resolveHeroStageForChapter(4, 'day')).toBe('3d_day')
    expect(resolveHeroStageForChapter(4, 'night')).toBe('3d_night')
    expect(resolveHeroStageForChapter(4, 'heating')).toBe('3d_heating')
    expect(resolveHeroStageForChapter(5, 'day')).toBe('quote')
    expect(resolveHeroStageForChapter(6, 'day')).toBe('closing')

    // Continuous 4-stage Apple hero morph & 6-layer progression (#397 Item 6 & 7)
    expect(HERO_MORPH_STAGES).toHaveLength(4)
    expect(resolveHeroMorphStage(0).id).toBe('normalize')
    expect(resolveHeroMorphStage(0.1).id).toBe('normalize')
    expect(resolveHeroMorphStage(0.3).id).toBe('walls')
    expect(resolveHeroMorphStage(0.55).id).toBe('furniture')
    expect(resolveHeroMorphStage(0.85).id).toBe('devices')

    // 6 层严格按工单次序：规范线稿 → 墙体 → 门窗 → 家具 → 灯光 → 设备
    expect(HERO_MORPH_LAYERS.map((l) => l.id)).toEqual([
      'plan_lines',
      'walls_extrude',
      'openings_frames',
      'furniture_waves',
      'ambient_lighting',
      'smart_devices',
    ])
    expect(HERO_MORPH_LAYERS).toHaveLength(6)
    expect(resolveHeroMorphLayer(0.05).id).toBe('plan_lines')
    expect(resolveHeroMorphLayer(0.2).id).toBe('walls_extrude')
    expect(resolveHeroMorphLayer(0.36).id).toBe('openings_frames')
    expect(resolveHeroMorphLayer(0.54).id).toBe('furniture_waves')
    expect(resolveHeroMorphLayer(0.72).id).toBe('ambient_lighting')
    expect(resolveHeroMorphLayer(0.9).id).toBe('smart_devices')

    // 各层工程区间首尾相接、引擎进度单调不回头
    for (let i = 1; i < HERO_MORPH_LAYERS.length; i++) {
      expect(HERO_MORPH_LAYERS[i].scrollRange[0]).toBeCloseTo(
        HERO_MORPH_LAYERS[i - 1].scrollRange[1],
        6,
      )
      expect(HERO_MORPH_LAYERS[i].engineRange[0]).toBeCloseTo(
        HERO_MORPH_LAYERS[i - 1].engineRange[1],
        6,
      )
    }

    // #397 Item 7 scroll quota invariants: 2D <= 15%, 3D total >= 55% (even walls+devices+lighting >= 55%), finale speed <= 1.2x adjacent
    const layer2dSpan = HERO_MORPH_LAYERS[0].scrollRange[1] - HERO_MORPH_LAYERS[0].scrollRange[0]
    const layer3dTotalSpan = 1 - layer2dSpan
    const layer3dLateSpan = 1 - HERO_MORPH_LAYERS[3].scrollRange[0]
    expect(layer2dSpan).toBeCloseTo(0.14, 4)
    expect(layer3dTotalSpan).toBeGreaterThanOrEqual(0.85)
    expect(layer3dLateSpan).toBeGreaterThanOrEqual(0.55)

    const speedOf = (idx: number) => {
      const l = HERO_MORPH_LAYERS[idx]
      return (l.engineRange[1] - l.engineRange[0]) / (l.scrollRange[1] - l.scrollRange[0])
    }
    expect(speedOf(5) / speedOf(4)).toBeLessThanOrEqual(1.2)
    expect(mapScrollToEngineProgress(0)).toBeCloseTo(0, 6)
    expect(mapScrollToEngineProgress(LIGHTING_ZONE_THRESHOLD)).toBeCloseTo(0.72, 6)
    expect(mapScrollToEngineProgress(FREE_EXPLORE_THRESHOLD)).toBeCloseTo(0.94, 6)
    expect(mapScrollToEngineProgress(1)).toBeCloseTo(1, 6)
  })

  it('builds clean embed=hero and interactive /demo iframe URLs for reference_residence_110', () => {
    const heroUrl = buildTwin3dIframeSrc({
      mode: 'hero',
      plan: REFERENCE_RESIDENCE_PLAN_ID,
      view: '2d',
      theme: 'sunny',
      intro: false,
      hostOrigin: 'https://fmkj.example.com',
    })
    expect(heroUrl).toContain('embed=hero')
    expect(heroUrl).toContain('plan=reference_residence_110')
    expect(heroUrl).toContain('view=2d')
    expect(heroUrl).toContain('theme=sunny')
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
})

describe('CasaSerraHome SSR, twin-3d hero integration & smoke contracts', () => {
  let container: HTMLDivElement
  let root: Root
  const dom = (
    window as unknown as {
      happyDOM: {
        settings: { fetch: { interceptor: unknown } }
        waitUntilComplete: () => Promise<void>
      }
    }
  ).happyDOM
  const originalFetchInterceptor = dom.settings.fetch.interceptor

  beforeEach(() => {
    dom.settings.fetch.interceptor = {
      async beforeAsyncRequest({
        request,
        window: iframeWindow,
      }: {
        request: Request
        window: { Response: typeof Response }
      }) {
        if (new URL(request.url).pathname === '/twin-3d/index.html') {
          return new iframeWindow.Response('<!doctype html><html lang="zh-CN"></html>')
        }
      },
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => {
      await dom.waitUntilComplete()
      root.unmount()
    })
    container.remove()
    dom.settings.fetch.interceptor = originalFetchInterceptor
  })

  it('renders single-track 3D homepage with no #closing-section, autoplay trigger, ICP filing, and web-mode #desktop contract', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    const text = container.textContent ?? ''
    expect(text).toContain('繁梦空间')
    expect(text).toContain('10.7m × 10.6m 改善三居')
    expect(text).toContain('每一套全屋智能')
    expect(text).toContain('查看方案')
    expect(text).toContain('自动演进')
    expect(text).toContain('28 件')
    expect(text).toContain('58 处')

    // Round 3 硬门禁：不再下拉到 #closing-section，首页停在 3D 自由探索；无顶栏，零「右侧」「鼠标」
    expect(container.querySelector('#closing-section')).toBeNull()
    expect(container.querySelector('[data-slot="hero-scroll-track"]')).not.toBeNull()
    expect(container.querySelector('header')).toBeNull()
    expect(container.querySelector('[data-slot="desktop-left-rail"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="desktop-right-rail"]')).not.toBeNull()
    expect(container.querySelector('[data-action="toggle-autoplay"]')).not.toBeNull()
    expect(text).not.toContain('右侧')
    expect(text).not.toContain('鼠标')
    expect(text).not.toContain('DWG · FMKJ-A10')

    // 工信部 ICP 备案链接合规校验
    const icpAnchor = container.querySelector(`a[href="${ICP_FILING_URL}"]`)
    expect(icpAnchor).not.toBeNull()
    expect(icpAnchor?.textContent).toContain(ICP_FILING_NUMBER)
    expect(icpAnchor?.getAttribute('target')).toBe('_blank')
    expect(icpAnchor?.getAttribute('rel')).toContain('noopener')

    // 普通浏览器：必须含 /download、/express，零 /demo 入口，且不得含指向 /projects 的「进入工作台」
    expect(container.querySelector('a[href="/download"]')).not.toBeNull()
    expect(container.querySelector('a[href="/express"]')).not.toBeNull()
    expect(container.querySelector('a[href="/demo"]')).toBeNull()
    const projectLinks = Array.from(container.querySelectorAll('a[href="/projects"]'))
    expect(projectLinks.filter((el) => el.textContent?.includes('进入工作台'))).toHaveLength(0)

    // 极简 4 维控台默认态：默认夜间 + 晴朗 + 透视墙开启（地暖/Wi-Fi 默认关闭），零设备互动按钮、零参考小图
    const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('night')
    expect(rootEl?.getAttribute('data-mode')).toBe('home')
    expect(rootEl?.getAttribute('data-weather')).toBe('clear')
    expect(rootEl?.getAttribute('data-translucent')).toBe('true')
    expect(rootEl?.getAttribute('data-floor-heating')).toBe('false')
    expect(rootEl?.getAttribute('data-wifi-coverage')).toBe('false')
    expect(container.querySelector('button[data-weather-btn="fog"]')).toBeNull()
    expect(container.querySelectorAll('button[data-weather-btn]')).toHaveLength(3)

    // #402 项 1：彻底移除首屏及降级态对 /brand/reference-floorplan-2d.jpg 的图片渲染
    expect(container.querySelector('[data-image-src*="reference-floorplan-2d"]')).toBeNull()
    expect(container.querySelector('img[src*="reference-floorplan-2d"]')).toBeNull()

    // #402 项 3：彻底删除 8 个「设备互动」按钮，保留 6 套自动化剧本逐条演示与 3 个空间透视开关
    expect(container.querySelectorAll('button[data-device-btn]')).toHaveLength(0)
    expect(container.querySelectorAll('button[data-script-btn]')).toHaveLength(6)
    expect(container.querySelector('button[data-action="toggle-mep-points"]')).toBeNull()

    const translucentBtn = container.querySelector(
      'button[data-action="toggle-translucent-walls"]',
    ) as HTMLButtonElement | null
    const heatingBtn = container.querySelector(
      'button[data-action="toggle-floor-heating"]',
    ) as HTMLButtonElement | null
    const wifiBtn = container.querySelector(
      'button[data-action="toggle-wifi-coverage"]',
    ) as HTMLButtonElement | null
    expect(translucentBtn).not.toBeNull()
    expect(heatingBtn).not.toBeNull()
    expect(wifiBtn).not.toBeNull()
    act(() => {
      translucentBtn!.click()
      heatingBtn!.click()
      wifiBtn!.click()
    })
    expect(rootEl?.getAttribute('data-translucent')).toBe('false')
    expect(rootEl?.getAttribute('data-floor-heating')).toBe('true')
    expect(rootEl?.getAttribute('data-wifi-coverage')).toBe('true')

    // 独立天气切换（飘雪）绝不改写上方「夜间」时段，仅更新天气、温度气泡与自动开启地暖透视
    const snowBtn = container.querySelector(
      'button[data-weather-btn="snow"]',
    ) as HTMLButtonElement | null
    expect(snowBtn).not.toBeNull()
    act(() => {
      snowBtn!.click()
    })
    expect(rootEl?.getAttribute('data-weather')).toBe('snow')
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('night')
    expect(rootEl?.getAttribute('data-floor-heating')).toBe('true')
    const climateCard = container.querySelector('[data-slot="climate-summary-card"]')
    expect(climateCard?.textContent).toContain('夜间')
    expect(climateCard?.textContent).toContain('漫天飘雪')
    expect(climateCard?.textContent).toContain('-2°C')
    expect(climateCard?.textContent).toContain('22.8°C')

    // 自动化剧本点击（家庭影院）绝不改写时段与天气，并打开顶部实时逐条演示卡
    const cinemaScriptBtn = container.querySelector(
      'button[data-script-btn="script-cinema"]',
    ) as HTMLButtonElement | null
    expect(cinemaScriptBtn).not.toBeNull()
    act(() => {
      cinemaScriptBtn!.click()
    })
    expect(rootEl?.getAttribute('data-mode')).toBe('cinema')
    expect(rootEl?.getAttribute('data-active-script')).toBe('script-cinema')
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('night')
    expect(rootEl?.getAttribute('data-weather')).toBe('snow')
    const playerCard = container.querySelector('[data-slot="automation-player-card"]')
    expect(playerCard).not.toBeNull()
    expect(playerCard?.textContent).toContain('家庭影院')

    // 时段独立切换（日间）仅改写时段，保留当前模式与天气
    const dayBtn = container.querySelector(
      'button[data-time-btn="day"]',
    ) as HTMLButtonElement | null
    expect(dayBtn).not.toBeNull()
    act(() => {
      dayBtn!.click()
    })
    expect(rootEl?.getAttribute('data-time-of-day')).toBe('day')
    expect(rootEl?.getAttribute('data-mode')).toBe('cinema')
    expect(rootEl?.getAttribute('data-weather')).toBe('snow')

    // 未发布桌面端时 #desktop 不得出现 /downloads/desktop/ 直链
    const desktopSection = container.querySelector('#desktop')
    expect(desktopSection).not.toBeNull()
    expect(desktopSection?.querySelectorAll('a[href*="/downloads/desktop/"]')).toHaveLength(0)
    expect(desktopSection?.querySelector('a[href="/download"]')).not.toBeNull()
  })

  it('renders native direct download links (not next/link) and never shows 即将上线 when released', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={RELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    const desktopSection = container.querySelector('#desktop')
    expect(desktopSection).not.toBeNull()
    expect(desktopSection?.textContent).not.toContain('即将上线')

    for (const path of [
      '/downloads/desktop/latest/windows',
      '/downloads/desktop/latest/mac-arm64',
      '/downloads/desktop/latest/mac-x64',
    ]) {
      const anchor = desktopSection?.querySelector(`a[href="${path}"]`)
      expect(anchor, path).not.toBeNull()
      expect(anchor?.hasAttribute('data-next-link')).toBe(false)
    }
  })

  it('shows 进入工作台 linking to /projects when desktopAllowed is true', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={true}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    const projectLinks = Array.from(container.querySelectorAll('a[href="/projects"]'))
    expect(projectLinks.some((el) => el.textContent?.includes('进入工作台'))).toBe(true)
  })

  it('opens the 4-tab delivery proposal drawer, syncs dual-ecosystem budget with homepage pill, blanks integrator prices, previews automation in 3D, and closes via Escape', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
    const budgetPill = container.querySelector('[data-slot="home-budget-pill"]')
    expect(rootEl?.getAttribute('data-ecosystem')).toBe('mijia_practical')
    expect(budgetPill?.textContent).toContain('米家实战版')
    expect(budgetPill?.textContent).toContain('¥29,535')
    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()

    const openBtn = container.querySelector(
      'button[data-action="open-proposal-drawer"]',
    ) as HTMLButtonElement | null
    expect(openBtn).not.toBeNull()
    act(() => {
      openBtn!.click()
    })

    const drawer = container.querySelector('[data-slot="proposal-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.getAttribute('data-ecosystem')).toBe('mijia_practical')
    expect(drawer?.getAttribute('data-active-tab')).toBe('quote')
    expect(drawer?.textContent).toContain('全屋智能交付方案书')
    expect(drawer?.textContent).toContain('¥29,535')
    expect(drawer?.textContent).toContain('Yeelight T3 智能筒灯 2.0')
    expect(drawer?.textContent).toContain('领普')
    expect(drawer?.textContent).toContain('可联动既有家电（不计入硬装报价）')
    expect(drawer?.textContent).not.toContain('右侧')
    expect(drawer?.textContent).not.toContain('鼠标')

    // 切换至生态 B（Aqara 绿米旗舰 · 易来 Pro · 锐捷专业版）→ 抽屉内与首页底部预算胶囊实时同步至 ¥50,203
    const aqaraBtn = drawer?.querySelector(
      'button[data-ecosystem-btn="aqara_flagship"]',
    ) as HTMLButtonElement | null
    expect(aqaraBtn).not.toBeNull()
    act(() => {
      aqaraBtn!.click()
    })
    expect(drawer?.getAttribute('data-ecosystem')).toBe('aqara_flagship')
    expect(rootEl?.getAttribute('data-ecosystem')).toBe('aqara_flagship')
    expect(drawer?.textContent).toContain('¥50,203')
    expect(drawer?.textContent).toContain('Aqara 妙控屏 S1 Plus')
    expect(drawer?.textContent).toContain('锐捷')
    expect(budgetPill?.textContent).toContain('Aqara 旗舰版')
    expect(budgetPill?.textContent).toContain('¥50,203')

    // 切换「按 10 间房间」视图，校验 10 个房间均可展示明细与小计
    const byRoomBtn = drawer?.querySelector(
      'button[data-quote-view-btn="room"]',
    ) as HTMLButtonElement | null
    expect(byRoomBtn).not.toBeNull()
    act(() => {
      byRoomBtn!.click()
    })
    expect(drawer?.getAttribute('data-quote-view')).toBe('room')
    expect(drawer?.textContent).toContain('主卧套房')
    expect(drawer?.textContent).toContain('玄关 · 时光一隅')
    expect(drawer?.textContent).toContain('家政 / 鞋帽间')

    // 切换「集成商留白报价」→ 报价单 Tab 内全部单价/小计/服务/总额/单方造价彻底留白，零 ¥ 金额泄露
    const integratorBtn = drawer?.querySelector(
      'button[data-quote-mode-btn="integrator"]',
    ) as HTMLButtonElement | null
    expect(integratorBtn).not.toBeNull()
    act(() => {
      integratorBtn!.click()
    })
    expect(drawer?.getAttribute('data-quote-mode')).toBe('integrator')
    const quoteTabEl = drawer?.querySelector('[data-slot="proposal-tab-quote"]')
    expect(quoteTabEl?.textContent).toContain('待定价')
    expect(quoteTabEl?.textContent).toContain('待填入报价')
    expect(quoteTabEl?.textContent).not.toMatch(/¥[\d,]+/)

    // 切回业主透明价
    const ownerBtn = drawer?.querySelector(
      'button[data-quote-mode-btn="owner"]',
    ) as HTMLButtonElement | null
    expect(ownerBtn).not.toBeNull()
    act(() => {
      ownerBtn!.click()
    })
    expect(drawer?.getAttribute('data-quote-mode')).toBe('owner')
    expect(quoteTabEl?.textContent).toContain('¥50,203')

    // Tab 3 · 水电与施工交底（5 大工种真实硬参数）
    const roughinTabBtn = drawer?.querySelector(
      'button[data-proposal-tab="roughin"]',
    ) as HTMLButtonElement | null
    expect(roughinTabBtn).not.toBeNull()
    act(() => {
      roughinTabBtn!.click()
    })
    expect(drawer?.getAttribute('data-active-tab')).toBe('roughin')
    const roughinText =
      drawer?.querySelector('[data-slot="proposal-tab-roughin"]')?.textContent ?? ''
    expect(roughinText).toContain('86 底盒零火线与加深预埋')
    expect(roughinText).toContain('≥ 50mm')
    expect(roughinText).toContain('≥ 150mm')
    expect(roughinText).toContain('≥ 220mm')
    expect(roughinText).toContain('Φ75mm')
    expect(roughinText).toContain('485')
    expect(roughinText).toContain('Cat6')

    // Tab 4 · 十区点位与交付标准（10 房间 + 交付 4 件套 + 30/50/20 + 6 步工作流）
    const deliveryTabBtn = drawer?.querySelector(
      'button[data-proposal-tab="delivery"]',
    ) as HTMLButtonElement | null
    expect(deliveryTabBtn).not.toBeNull()
    act(() => {
      deliveryTabBtn!.click()
    })
    expect(drawer?.getAttribute('data-active-tab')).toBe('delivery')
    const deliveryText =
      drawer?.querySelector('[data-slot="proposal-tab-delivery"]')?.textContent ?? ''
    expect(deliveryText).toContain('主卧套房')
    expect(deliveryText).toContain('玄关 · 时光一隅')
    expect(deliveryText).toContain('深化点位与水电施工交底图')
    expect(deliveryText).toContain('30%')
    expect(deliveryText).toContain('50%')
    expect(deliveryText).toContain('20%')
    expect(deliveryText).toContain('2D 平面图输入')
    expect(deliveryText).toContain('整套交付方案')

    // Tab 2 · 自动化剧本（6 套真实剧本 + 一键触发 3D 影院模式预览）
    const automationTabBtn = drawer?.querySelector(
      'button[data-proposal-tab="automation"]',
    ) as HTMLButtonElement | null
    expect(automationTabBtn).not.toBeNull()
    act(() => {
      automationTabBtn!.click()
    })
    expect(drawer?.getAttribute('data-active-tab')).toBe('automation')
    const automationText =
      drawer?.querySelector('[data-slot="proposal-tab-automation"]')?.textContent ?? ''
    for (const title of ['归家欢迎', '家庭影院', '亲友会客', '柔和起夜', '离家布防', '厨卫守护']) {
      expect(automationText).toContain(title)
    }

    // 点击「家庭影院」一键 3D 逐条演示 → 关闭抽屉、切入 cinema 模式并打开主页顶部实时演播卡
    const previewCinemaBtn = drawer?.querySelector(
      'button[data-preview-script="script-cinema"]',
    ) as HTMLButtonElement | null
    expect(previewCinemaBtn).not.toBeNull()
    act(() => {
      previewCinemaBtn!.click()
    })
    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()
    expect(rootEl?.getAttribute('data-mode')).toBe('cinema')
    expect(rootEl?.getAttribute('data-active-script')).toBe('script-cinema')
    expect(container.querySelector('[data-slot="automation-player-card"]')?.textContent).toContain(
      '家庭影院',
    )

    // 再次打开抽屉后按 Escape 可干净关闭
    act(() => {
      openBtn!.click()
    })
    expect(container.querySelector('[data-slot="proposal-drawer"]')).not.toBeNull()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()
  })

  it('focuses 3D room from proposal drawer quote/room click and resets via top panoramic pill', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    const openBtn = container.querySelector(
      'button[data-action="open-proposal-drawer"]',
    ) as HTMLButtonElement | null
    expect(openBtn).not.toBeNull()
    act(() => {
      openBtn!.click()
    })

    // 抽屉内同样不含 /demo 链接
    const drawer = container.querySelector('[data-slot="proposal-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.querySelector('a[href="/demo"]')).toBeNull()

    // 点击客厅卡片或客厅报价行：收起抽屉、设置聚焦房间并显示顶部「当前聚焦：客厅 · 返回全景」胶囊
    const livingRoomBtn = drawer?.querySelector(
      'button[data-focus-room="living_room"]',
    ) as HTMLButtonElement | null
    expect(livingRoomBtn).not.toBeNull()
    act(() => {
      livingRoomBtn!.click()
    })

    expect(container.querySelector('[data-slot="proposal-drawer"]')).toBeNull()
    const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
    expect(rootEl?.getAttribute('data-focused-room')).toBe('living_room')

    const pill = container.querySelector('[data-slot="focused-room-pill"]')
    expect(pill).not.toBeNull()
    expect(pill?.textContent).toContain('当前聚焦：客厅')
    expect(pill?.textContent).toContain('返回全景')

    const resetBtn = pill?.querySelector(
      'button[data-action="reset-panoramic"]',
    ) as HTMLButtonElement | null
    expect(resetBtn).not.toBeNull()
    act(() => {
      resetBtn!.click()
    })
    expect(rootEl?.getAttribute('data-focused-room')).toBe('')
    expect(container.querySelector('[data-slot="focused-room-pill"]')).toBeNull()
  })

  it('completes autoplay to 100% despite >150ms frame stall before delayed scroll event, while honoring manual wheel and scrollbar drag interrupts', () => {
    let fakeNow = 1000
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow)

    let currentScrollY = 0
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    const origInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    const origScrollHeight = Object.getOwnPropertyDescriptor(
      document.documentElement,
      'scrollHeight',
    )

    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => currentScrollY,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 900,
    })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 9000,
    })

    const maxScrollable = 9000 - 900
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((arg?: unknown) => {
      const top =
        typeof arg === 'object' && arg !== null && 'top' in arg
          ? Number((arg as { top?: number }).top ?? 0)
          : 0
      currentScrollY = Math.max(0, Math.min(maxScrollable, top))
    })

    const rafQueue = new Map<number, FrameRequestCallback>()
    let nextRafId = 1
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextRafId++
        rafQueue.set(id, cb)
        return id
      })
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafQueue.delete(id)
    })

    const advanceFrames = (count: number, deltaMs: number) => {
      act(() => {
        for (let frame = 0; frame < count && rafQueue.size > 0; frame += 1) {
          fakeNow += deltaMs
          const callbacks = Array.from(rafQueue.values())
          rafQueue.clear()
          for (const callback of callbacks) callback(fakeNow)
        }
      })
    }

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })

      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
      const autoPlayBtn = container.querySelector(
        'button[data-action="toggle-autoplay"]',
      ) as HTMLButtonElement | null
      expect(autoPlayBtn).not.toBeNull()
      expect(autoPlayBtn?.textContent).toContain('自动演进')

      // 启动自动演进
      act(() => {
        autoPlayBtn!.click()
      })
      expect(autoPlayBtn?.textContent).toContain('暂停')

      advanceFrames(110, 80)
      const progressBeforeStall = Number(rootEl?.getAttribute('data-visual-progress'))
      expect(progressBeforeStall).toBeGreaterThanOrEqual(0.8)
      expect(progressBeforeStall).toBeLessThan(1)

      // 模拟单帧 >150ms 卡顿（220ms）后，浏览器异步派发与上次 scrollTo 一致的 scroll 事件
      fakeNow += 220
      act(() => {
        window.dispatchEvent(new Event('scroll'))
      })
      // 不得被误判为用户手动打断，仍处于自动演进中
      expect(autoPlayBtn?.textContent).toContain('暂停')

      // 继续推进至演进完毕：必须 100% 稳定到达 1.000 + 自由探索中 + 按钮变为「重播」
      advanceFrames(60, 80)
      expect(rootEl?.getAttribute('data-visual-progress')).toBe('1.000')
      expect(container.textContent).toContain('自由探索中')
      expect(autoPlayBtn?.textContent).toContain('重播')
      expect(currentScrollY).toBeLessThanOrEqual(maxScrollable)

      // 点击「重播」重新开始，过启动宽限期后模拟真实拖动滚动条滑块离开程序位置 >64px → 应立即停止自动演进
      act(() => {
        autoPlayBtn!.click()
      })
      expect(autoPlayBtn?.textContent).toContain('暂停')
      advanceFrames(2, 110)
      currentScrollY = Math.min(maxScrollable, currentScrollY + 420)
      act(() => {
        window.dispatchEvent(new Event('scroll'))
      })
      expect(autoPlayBtn?.textContent).not.toContain('暂停')

      // 再次开启自动演进并触发真实 wheel 事件 → 应立即停止自动演进
      act(() => {
        autoPlayBtn!.click()
      })
      expect(autoPlayBtn?.textContent).toContain('暂停')
      act(() => {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120 }))
      })
      expect(autoPlayBtn?.textContent).not.toContain('暂停')
    } finally {
      nowSpy.mockRestore()
      scrollToSpy.mockRestore()
      rafSpy.mockRestore()
      cancelRafSpy.mockRestore()
      if (origScrollY) Object.defineProperty(window, 'scrollY', origScrollY)
      if (origInnerHeight) Object.defineProperty(window, 'innerHeight', origInnerHeight)
      if (origScrollHeight)
        Object.defineProperty(document.documentElement, 'scrollHeight', origScrollHeight)
    }
  })

  it('renders frosted-glass loading bar, pauses via IntersectionObserver, and switches 4 cinema camera presets (Issue #392)', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origIO = globalThis.IntersectionObserver
    const ioCallbacks: IntersectionObserverCallback[] = []
    const observedTargets: Element[] = []
    const postedMessages: unknown[] = []

    // 模拟支持 WebGL2 以挂载真实 Twin3dIframeHost 与毛玻璃加载进度条
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null
      readonly rootMargin = '0px'
      readonly scrollMargin = '0px'
      readonly thresholds = [0.01]
      constructor(cb: IntersectionObserverCallback) {
        ioCallbacks.push(cb)
      }
      observe(target: Element) {
        observedTargets.push(target)
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return []
      }
    }
    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })

      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
      const loadingBar = container.querySelector('[data-slot="home-3d-loading-bar"]')
      expect(loadingBar).not.toBeNull()
      expect(loadingBar?.getAttribute('data-loading-variant')).toBe('fullscreen-curtain')
      expect(loadingBar?.textContent).toContain('繁梦空间')
      expect(loadingBar?.textContent).toContain('FANMENG SPACE · 3D ARCHITECTURAL TWIN')
      expect(loadingBar?.textContent).toContain('示例 01 · 110㎡ 极简改善三居')
      expect(loadingBar?.textContent).toContain('08%')
      expect(loadingBar?.textContent).toContain('正在启动 3D 引擎')
      expect(loadingBar?.textContent).toContain('引擎初始化')
      expect(loadingBar?.textContent).toContain('实景精模')
      expect(loadingBar?.textContent).toContain('光影校准')
      expect(loadingBar?.className).toContain('fixed')
      expect(loadingBar?.className).toContain('inset-0')
      expect(loadingBar?.className).toContain('z-[70]')
      expect(loadingBar?.className).toContain('pointer-events-auto')
      expect(rootEl?.getAttribute('data-loading-done')).toBe('false')

      // #402 项 1：WebGL 启动加载期也绝不渲染 reference-floorplan-2d.jpg 小图
      expect(container.querySelector('[data-image-src*="reference-floorplan-2d"]')).toBeNull()
      expect(container.querySelector('img[src*="reference-floorplan-2d"]')).toBeNull()
      expect(container.querySelector('[data-slot="reference-fallback-stage"]')).not.toBeNull()

      const iframe = container.querySelector('iframe') as HTMLIFrameElement | null
      expect(iframe).not.toBeNull()
      const iframeWin = iframe!.contentWindow
      expect(iframeWin).not.toBeNull()
      vi.spyOn(iframeWin!, 'postMessage').mockImplementation((msg: unknown) => {
        postedMessages.push(msg)
      })

      const dispatchFromIframe = (data: unknown) => {
        const evt = new MessageEvent('message', {
          origin: window.location.origin,
          source: iframeWin,
          data,
        })
        window.dispatchEvent(evt)
      }

      // 模拟 iframe 回传 twin:ready 与实时加载进度 58% -> 100%
      act(() => {
        dispatchFromIframe({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:ready',
          planId: 'reference_residence_110',
          entityCount: 58,
        })
        dispatchFromIframe({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:loading_progress',
          percent: 58,
          stage: '正在加载精选家居模型 (10/17)',
          loadedCount: 10,
          totalCount: 17,
          loadedBytes: 420_000,
          totalBytes: 795_000,
          done: false,
        })
      })
      expect(rootEl?.getAttribute('data-loading-percent')).toBe('58')
      expect(loadingBar?.textContent).toContain('58%')
      expect(loadingBar?.textContent).toContain('正在加载精选家居模型 (10/17)')
      expect(loadingBar?.textContent).not.toContain('(10/17)10/17')
      expect(
        loadingBar?.querySelectorAll('[data-milestone-status="active"]')[0]?.textContent,
      ).toContain('实景精模')

      act(() => {
        dispatchFromIframe({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:loading_progress',
          percent: 100,
          stage: '正在点亮暗夜无主灯',
          loadedCount: 17,
          totalCount: 17,
          loadedBytes: 795_000,
          totalBytes: 795_000,
          done: true,
        })
      })
      expect(rootEl?.getAttribute('data-loading-done')).toBe('true')
      expect(loadingBar?.className).toContain('opacity-0')
      expect(loadingBar?.className).toContain('scale-[1.02]')
      expect(loadingBar?.className).toContain('pointer-events-none')

      // 触发 IntersectionObserver 离开视口 -> 自动向 twin-3d 发送 eevee:set_viewport_active(false)
      const stageTarget = container.querySelector('[data-slot="hero-twin3d-stage"]')!
      expect(observedTargets).toContain(stageTarget)
      act(() => {
        for (const cb of ioCallbacks) {
          cb(
            [{ target: stageTarget, isIntersecting: false } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          )
        }
      })
      expect(rootEl?.getAttribute('data-viewport-active')).toBe('false')
      expect(
        postedMessages.some(
          (m) =>
            typeof m === 'object' &&
            m !== null &&
            (m as { kind?: string; active?: boolean }).kind === 'eevee:set_viewport_active' &&
            (m as { active?: boolean }).active === false,
        ),
      ).toBe(true)

      // 滚回视口 -> 毫秒恢复
      act(() => {
        for (const cb of ioCallbacks) {
          cb(
            [{ target: stageTarget, isIntersecting: true } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          )
        }
      })
      expect(rootEl?.getAttribute('data-viewport-active')).toBe('true')

      // 校验四个电影级机位胶囊渲染与点击交互
      const cinemaBar = container.querySelector('[data-slot="home-cinema-cameras"]')
      expect(cinemaBar).not.toBeNull()
      for (const label of ['全景沙盘', '客厅黄金角', '主卧氛围', '厨卫特写']) {
        expect(cinemaBar?.textContent).toContain(label)
      }
      const livingBtn = cinemaBar?.querySelector(
        'button[data-cinema-preset="living_golden"]',
      ) as HTMLButtonElement | null
      expect(livingBtn).not.toBeNull()
      act(() => {
        livingBtn!.click()
      })
      expect(rootEl?.getAttribute('data-cinema-camera')).toBe('living_golden')

      // 校验「柔和起夜」与「厨卫安全守护」两套剧本在 3D 引擎发出精确设备命令（Issue #396 r2）
      const openBtn = container.querySelector(
        'button[data-action="open-proposal-drawer"]',
      ) as HTMLButtonElement | null
      expect(openBtn).not.toBeNull()

      // 先推进到 Stage 4（直接模拟已处于 100% 自由探索态，以便命令立刻发出）
      const stage4Btn = container.querySelector(
        'button[data-stage-btn="devices"]',
      ) as HTMLButtonElement | null
      if (stage4Btn) {
        act(() => {
          stage4Btn.click()
        })
      }

      // 1) 点击「柔和起夜」：必须关闭抽屉、设置 data-active-script，展示顶部实时演示卡，且不发 eevee:camera_focus
      act(() => {
        openBtn!.click()
      })
      const autoTab1 = container.querySelector(
        'button[data-proposal-tab="automation"]',
      ) as HTMLButtonElement | null
      act(() => {
        autoTab1!.click()
      })
      const gentleBtn = container.querySelector(
        'button[data-preview-script="script-gentle-night"]',
      ) as HTMLButtonElement | null
      expect(gentleBtn).not.toBeNull()
      const gentleScript = AUTOMATION_SCRIPTS.find((s) => s.id === 'script-gentle-night')
      expect(gentleScript?.previewMode).toBeUndefined()
      expect(gentleScript?.previewCommands).toEqual(
        expect.arrayContaining([
          { type: 'scene', sceneId: 'night' },
          { type: 'light', id: 'light_master_bath', on: false },
          { type: 'light', id: 'light_public_bath', on: false },
          {
            type: 'light_strip',
            id: 'strip_bed_headboard',
            on: true,
            brightness: 20,
            kelvin: 2700,
          },
          {
            type: 'light_strip',
            id: 'strip_cabinet_under',
            on: true,
            brightness: 20,
            kelvin: 2700,
          },
          { type: 'baseboard', on: true, brightness: 20 },
          { type: 'security.presence', id: 'presence_master_bedroom', occupied: true },
        ]),
      )
      const cameraFocusCountBeforeScripts = postedMessages.filter(
        (m) =>
          typeof m === 'object' &&
          m !== null &&
          (m as { kind?: string }).kind === 'eevee:camera_focus',
      ).length
      act(() => {
        gentleBtn!.click()
      })
      // #397 项 3 & #402：触发自动化剧本仅改灯光与设备状态，绝不改聚焦房间或自动飞镜
      expect(rootEl?.getAttribute('data-focused-room')).toBe('')
      expect(rootEl?.getAttribute('data-active-script')).toBe('script-gentle-night')
      expect(
        container
          .querySelector('button[data-script-btn="script-welcome-home"]')
          ?.getAttribute('aria-pressed'),
      ).toBe('false')
      const gentleClimateText =
        container.querySelector('[data-slot="climate-summary-card"]')?.textContent ?? ''
      expect(gentleClimateText).toContain('居家布防')
      expect(gentleClimateText).toContain('20% 2700K')
      expect(gentleClimateText).not.toContain('安防撤防')
      expect(
        container.querySelector('[data-slot="automation-player-card"]')?.textContent,
      ).toContain('柔和起夜')

      // 2) 点击「厨卫守护」：必须具备 leak_kitchen & smoke_kitchen hazard 告警 + 逃生照明 100% + 油烟机 boost 强排，且同样零相机飞镜
      act(() => {
        openBtn!.click()
      })
      const autoTab2 = container.querySelector(
        'button[data-proposal-tab="automation"]',
      ) as HTMLButtonElement | null
      act(() => {
        autoTab2!.click()
      })
      const kitchenBtn = container.querySelector(
        'button[data-preview-script="script-kitchen-safety"]',
      ) as HTMLButtonElement | null
      expect(kitchenBtn).not.toBeNull()
      const kitchenScript = AUTOMATION_SCRIPTS.find((s) => s.id === 'script-kitchen-safety')
      expect(kitchenScript?.previewCommands).toEqual(
        expect.arrayContaining([
          { type: 'security.hazard', id: 'leak_kitchen', triggered: true },
          { type: 'security.hazard', id: 'smoke_kitchen', triggered: true },
          { type: 'light', id: 'light_kitchen', on: true, brightness: 100, kelvin: 4500 },
          { type: 'light', id: 'light_entrance_art', on: true, brightness: 100, kelvin: 4500 },
          { type: 'appliance', id: 'appliance_kit_hood', on: true, mode: 'boost' },
        ]),
      )
      act(() => {
        kitchenBtn!.click()
      })
      expect(rootEl?.getAttribute('data-focused-room')).toBe('')
      expect(
        container.querySelector('[data-slot="automation-player-card"]')?.textContent,
      ).toContain('厨卫守护')

      // 同时验证切换主页自动化剧本与天气（细雨 / 飘雪）绝不触发 eevee:camera_focus
      for (const sel of [
        'button[data-script-btn="script-cinema"]',
        'button[data-script-btn="script-away-guard"]',
        'button[data-script-btn="script-welcome-home"]',
        'button[data-weather-btn="rain"]',
        'button[data-weather-btn="snow"]',
      ]) {
        const btn = container.querySelector(sel) as HTMLButtonElement | null
        expect(btn, `missing ${sel}`).not.toBeNull()
        act(() => {
          btn!.click()
        })
      }
      const cameraFocusCountAfterScriptsAndModes = postedMessages.filter(
        (m) =>
          typeof m === 'object' &&
          m !== null &&
          (m as { kind?: string }).kind === 'eevee:camera_focus',
      ).length
      expect(cameraFocusCountAfterScriptsAndModes).toBe(cameraFocusCountBeforeScripts)

      // 3D 画布直接点击设备回传 twin:device_toggled 仍正常显示实时反馈胶囊
      act(() => {
        dispatchFromIframe({
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          kind: 'twin:device_toggled',
          category: 'curtain',
          entityId: 'curtain_WIN_LIVING',
          label: '客厅窗帘',
          actionText: '客厅双轨电动窗帘已展开',
          active: true,
        })
      })
      expect(container.querySelector('[data-slot="spatial-action-toast"]')?.textContent).toContain(
        '客厅双轨电动窗帘已展开',
      )

      // 新增 4 类设备直点反馈（冰箱/电视/卫浴/网络节点）正常显示且不篡改右栏 Wi-Fi 覆盖层开关
      const wifiBefore = rootEl?.getAttribute('data-wifi-coverage')
      for (const sample of [
        {
          category: 'fridge',
          entityId: 'appliance_kit_fridge',
          label: '双开门嵌入式冰箱',
          actionText: '双开门嵌入式冰箱已切至节能静默恒温 · 冷藏 4°C / 冷冻 -18°C',
          active: false,
        },
        {
          category: 'tv',
          entityId: 'tv_living_tv_wall',
          label: '客厅 75 寸壁挂电视',
          actionText: '客厅 75 寸壁挂电视已息屏待机',
          active: false,
        },
        {
          category: 'bathroom',
          entityId: 'appliance_pbath_shower',
          label: '公卫淋浴花洒',
          actionText: '公卫淋浴花洒已开启恒温淋浴 (38°C) · 顶喷水雾与落滴波环启动',
          active: true,
        },
        {
          category: 'network',
          entityId: 'appliance_mep_living_wifi_router',
          label: '客厅旗舰 AC 主路由 / 网关',
          actionText: '客厅旗舰 AC 主路由 / 网关已开启高速组网自检 · Mesh 信号脉冲发射',
          active: true,
        },
      ] as const) {
        act(() => {
          dispatchFromIframe({
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'twin:device_toggled',
            ...sample,
          })
        })
        expect(
          container.querySelector('[data-slot="spatial-action-toast"]')?.textContent,
        ).toContain(sample.actionText)
      }
      expect(rootEl?.getAttribute('data-wifi-coverage')).toBe(wifiBefore)

      // 3) 暗色抽屉面板必须局部覆写 --color-text-primary 为浅色，杜绝系统浅色模式下 h2/h3 落成黑底黑字（#396 r4）
      act(() => {
        openBtn!.click()
      })
      const darkPanel = container.querySelector('[data-slot="proposal-drawer-panel"]')
      expect(darkPanel?.className).toContain('bg-[#161618]')
      expect(darkPanel?.className).toContain('[--color-text-primary:#F5F5F7]')
      expect(darkPanel?.className).toContain('[--color-text-secondary:#A1A1A6]')
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      globalThis.IntersectionObserver = origIO
    }
  })

  it('defaults to obsidian night + translucent walls from 0% with zero daytime flash and renders 6-layer morph rail (#397 Item 5 & 6)', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })

      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
      expect(rootEl?.getAttribute('data-visual-progress')).toBe('0.000')
      expect(rootEl?.getAttribute('data-engine-progress')).toBe('0.000')
      expect(rootEl?.getAttribute('data-morph-layer')).toBe('plan_lines')
      expect(rootEl?.getAttribute('data-dark-stage')).toBe('true')
      expect(rootEl?.getAttribute('data-time-of-day')).toBe('night')
      expect(rootEl?.getAttribute('data-translucent')).toBe('true')
      expect(rootEl?.className).toContain('bg-[#0A0A0C]')
      expect(rootEl?.className).toContain('[--color-text-primary:#F5F5F7]')

      // iframe 初始化 URL 必须直接带 theme=night，杜绝首帧闪白昼
      const iframe = container.querySelector('iframe')
      expect(iframe?.getAttribute('src')).toContain('theme=night')
      expect(iframe?.getAttribute('src')).not.toContain('theme=sunny')

      // 左栏渲染 6 层分步演进微轨
      const layerBtns = container.querySelectorAll('[data-slot="morph-layer-rail"] button')
      expect(layerBtns).toHaveLength(6)
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      if (origScrollY) Object.defineProperty(window, 'scrollY', origScrollY)
    }
  })

  it('keeps mid-scroll position when switching weather/time, and smoothly enters 3D then runs step-by-step automation commands one by one without timer leaks (#402)', () => {
    vi.useFakeTimers()
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    const origInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    const origScrollHeight = Object.getOwnPropertyDescriptor(
      document.documentElement,
      'scrollHeight',
    )
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext

    let currentScrollY = 5292
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => currentScrollY,
    })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 9000,
    })
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((arg?: unknown) => {
      if (typeof arg === 'object' && arg !== null && 'top' in arg) {
        currentScrollY = Number((arg as { top?: number }).top ?? 0)
      }
    })

    const postedStatePatches: Array<{ commands: unknown[] }> = []

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })
      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')
      const iframe = container.querySelector('iframe') as HTMLIFrameElement | null
      const iframeWin = iframe!.contentWindow!
      vi.spyOn(iframeWin, 'postMessage').mockImplementation((msg: unknown) => {
        if (
          typeof msg === 'object' &&
          msg !== null &&
          (msg as { kind?: string }).kind === 'eevee:state_patch'
        ) {
          postedStatePatches.push(msg as { commands: unknown[] })
        }
      })
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: window.location.origin,
            source: iframeWin,
            data: {
              protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
              kind: 'twin:ready',
              planId: 'reference_residence_110',
              entityCount: 58,
            },
          }),
        )
      })

      const progressBefore = Number(rootEl?.getAttribute('data-visual-progress') ?? '0')
      expect(progressBefore).toBeGreaterThan(0.6)
      expect(progressBefore).toBeLessThan(0.7)
      scrollToSpy.mockClear()

      // 切换天气与时段：严格保持当前中段进度，绝不自动滚到结尾
      for (const sel of [
        'button[data-weather-btn="rain"]',
        'button[data-weather-btn="snow"]',
        'button[data-time-btn="sunset"]',
      ]) {
        const btn = container.querySelector(sel) as HTMLButtonElement | null
        expect(btn, `missing ${sel}`).not.toBeNull()
        act(() => {
          btn!.click()
        })
      }
      expect(scrollToSpy).not.toHaveBeenCalled()
      expect(rootEl?.getAttribute('data-weather')).toBe('snow')
      expect(rootEl?.getAttribute('data-time-of-day')).toBe('sunset')
      expect(Number(rootEl?.getAttribute('data-visual-progress') ?? '0')).toBeCloseTo(
        progressBefore,
        3,
      )

      // 现在将页面滚动至 100% 3D 自由探索态，测试逐条实时演播引擎（一步发一步、绝不一股脑全发）
      currentScrollY = 8100
      act(() => {
        window.dispatchEvent(new Event('scroll'))
      })
      act(() => {
        vi.advanceTimersByTime(1500)
      })
      postedStatePatches.length = 0

      const welcomeBtn = container.querySelector(
        'button[data-script-btn="script-welcome-home"]',
      ) as HTMLButtonElement | null
      expect(welcomeBtn).not.toBeNull()
      act(() => {
        welcomeBtn!.click()
      })

      // 若仍在逼近 1.0，推进少量时间确保抵达 >= 0.94 并启动第 1 步
      if (
        container
          .querySelector('[data-slot="automation-player-card"]')
          ?.getAttribute('data-playback-status') === 'waiting_3d'
      ) {
        act(() => {
          vi.advanceTimersByTime(600)
        })
      }

      const player = container.querySelector('[data-slot="automation-player-card"]')
      expect(player).not.toBeNull()
      expect(player?.getAttribute('data-script-id')).toBe('script-welcome-home')
      expect(player?.getAttribute('data-playback-status')).toBe('running')
      expect(player?.getAttribute('data-current-step')).toBe('1')
      expect(player?.querySelectorAll('[data-automation-step-status="running"]')).toHaveLength(1)
      expect(player?.querySelectorAll('[data-automation-step-status="pending"]')).toHaveLength(3)
      // 第 1 步仅下发开锁/开门指令，尚未下发窗帘或空调
      expect(postedStatePatches).toHaveLength(1)
      expect(JSON.stringify(postedStatePatches[0].commands)).toContain('lock_D_ENTRY')
      expect(JSON.stringify(postedStatePatches[0].commands)).not.toContain('curtain_WIN_LIVING')

      // 推进第 1 步时长 → 自动切到第 2 步（灯光缓亮）
      act(() => {
        vi.advanceTimersByTime(1250)
      })
      expect(player?.getAttribute('data-current-step')).toBe('2')
      expect(player?.querySelectorAll('[data-automation-step-status="done"]')).toHaveLength(1)
      expect(player?.querySelectorAll('[data-automation-step-status="running"]')).toHaveLength(1)
      expect(postedStatePatches).toHaveLength(2)
      expect(JSON.stringify(postedStatePatches[1].commands)).toContain('light_living_room')

      // 中途切换为「厨卫守护」：必须立即清理归家欢迎旧定时器，零串台！
      const safetyBtn = container.querySelector(
        'button[data-script-btn="script-kitchen-safety"]',
      ) as HTMLButtonElement | null
      expect(safetyBtn).not.toBeNull()
      act(() => {
        safetyBtn!.click()
      })
      expect(player?.getAttribute('data-script-id')).toBe('script-kitchen-safety')
      expect(player?.getAttribute('data-current-step')).toBe('1')
      const countAfterSwitch = postedStatePatches.length
      expect(JSON.stringify(postedStatePatches[countAfterSwitch - 1].commands)).toContain(
        'leak_kitchen',
      )

      // 依次推进厨卫守护剩余 2 步直至播完（done）
      act(() => {
        vi.advanceTimersByTime(1300)
      })
      expect(player?.getAttribute('data-current-step')).toBe('2')
      expect(JSON.stringify(postedStatePatches[postedStatePatches.length - 1].commands)).toContain(
        'light_kitchen',
      )

      act(() => {
        vi.advanceTimersByTime(1300)
      })
      expect(player?.getAttribute('data-current-step')).toBe('3')
      expect(JSON.stringify(postedStatePatches[postedStatePatches.length - 1].commands)).toContain(
        'appliance_kit_hood',
      )

      act(() => {
        vi.advanceTimersByTime(1300)
      })
      expect(player?.getAttribute('data-playback-status')).toBe('done')
      expect(player?.querySelectorAll('[data-automation-step-status="done"]')).toHaveLength(3)

      // 重播与收起
      const replayBtn = player?.querySelector(
        'button[data-action="replay-automation"]',
      ) as HTMLButtonElement | null
      act(() => {
        replayBtn!.click()
      })
      expect(player?.getAttribute('data-playback-status')).toBe('running')
      expect(player?.getAttribute('data-current-step')).toBe('1')

      const closeBtn = player?.querySelector(
        'button[data-action="close-automation-player"]',
      ) as HTMLButtonElement | null
      act(() => {
        closeBtn!.click()
      })
      expect(container.querySelector('[data-slot="automation-player-card"]')).toBeNull()
    } finally {
      vi.useRealTimers()
      scrollToSpy.mockRestore()
      HTMLCanvasElement.prototype.getContext = origGetContext
      if (origScrollY) Object.defineProperty(window, 'scrollY', origScrollY)
      if (origInnerHeight) Object.defineProperty(window, 'innerHeight', origInnerHeight)
      if (origScrollHeight)
        Object.defineProperty(document.documentElement, 'scrollHeight', origScrollHeight)
    }
  })

  it('queues cold-start automation script until twin:ready without premature done, then dispatches all 4 steps in exact order (#405 item 1)', () => {
    vi.useFakeTimers()
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    const origInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    const origScrollHeight = Object.getOwnPropertyDescriptor(
      document.documentElement,
      'scrollHeight',
    )
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext

    let currentScrollY = 0
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => currentScrollY,
    })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 9000,
    })
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation((arg?: unknown) => {
      if (typeof arg === 'object' && arg !== null && 'top' in arg) {
        currentScrollY = Number((arg as { top?: number }).top ?? 0)
      }
    })

    const postedStatePatches: Array<{ commands: unknown[] }> = []

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })

      const iframe = container.querySelector('iframe') as HTMLIFrameElement | null
      expect(iframe).not.toBeNull()
      const iframeWin = iframe!.contentWindow!
      vi.spyOn(iframeWin, 'postMessage').mockImplementation((msg: unknown) => {
        if (
          typeof msg === 'object' &&
          msg !== null &&
          (msg as { kind?: string }).kind === 'eevee:state_patch'
        ) {
          postedStatePatches.push(msg as { commands: unknown[] })
        }
      })

      // 冷启动阶段（twin:ready 尚未到达）直接点击「归家欢迎」
      const welcomeBtn = container.querySelector(
        'button[data-script-btn="script-welcome-home"]',
      ) as HTMLButtonElement | null
      expect(welcomeBtn).not.toBeNull()
      act(() => {
        welcomeBtn!.click()
      })

      // 推进整整 10 秒（远超原 5.87s 提前报完成窗口）：引擎未就绪前绝不得置完成态，也不得提前跑计时器或丢步
      act(() => {
        vi.advanceTimersByTime(10_000)
      })
      const player = container.querySelector('[data-slot="automation-player-card"]')
      expect(player).not.toBeNull()
      expect(player?.getAttribute('data-script-id')).toBe('script-welcome-home')
      expect(player?.getAttribute('data-playback-status')).toBe('waiting_3d')
      expect(player?.getAttribute('data-current-step')).toBe('0')
      expect(player?.querySelectorAll('[data-automation-step-status="done"]')).toHaveLength(0)
      expect(player?.querySelectorAll('[data-automation-step-status="running"]')).toHaveLength(0)
      expect(player?.querySelectorAll('[data-automation-step-status="pending"]')).toHaveLength(4)
      expect(postedStatePatches).toHaveLength(0)

      // 此时 3D 引擎终于就绪（twin:ready 到达）→ 必须立即从第 1 步开始，且四步依次全部到达引擎
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: window.location.origin,
            source: iframeWin,
            data: {
              protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
              kind: 'twin:ready',
              planId: 'reference_residence_110',
              entityCount: 58,
            },
          }),
        )
      })

      // 引擎就绪瞬间：先补发一次常驻基线（居家模式 + 晴朗天气），随后立即从第 1 步开始
      expect(player?.getAttribute('data-playback-status')).toBe('running')
      expect(player?.getAttribute('data-current-step')).toBe('1')
      const lastPatchAfterReady = postedStatePatches[postedStatePatches.length - 1]
      expect(JSON.stringify(lastPatchAfterReady.commands)).toContain('lock_D_ENTRY')
      // 未就绪期间绝不提前下发后续步骤指令
      expect(
        postedStatePatches.some((p) => JSON.stringify(p.commands).includes('curtain_WIN_LIVING')),
      ).toBe(false)
      // 之后只统计剧本步骤：每步恰好一批，绝不合并、绝不丢失
      postedStatePatches.length = 0

      // 第 2 步：客餐厅无主灯缓亮
      act(() => {
        vi.advanceTimersByTime(1250)
      })
      expect(player?.getAttribute('data-current-step')).toBe('2')
      expect(postedStatePatches).toHaveLength(1)
      expect(JSON.stringify(postedStatePatches[0].commands)).toContain('light_living_room')
      postedStatePatches.length = 0

      // 第 3 步：双轨电动窗帘拉开
      act(() => {
        vi.advanceTimersByTime(1350)
      })
      expect(player?.getAttribute('data-current-step')).toBe('3')
      expect(postedStatePatches).toHaveLength(1)
      expect(JSON.stringify(postedStatePatches[0].commands)).toContain('curtain_WIN_LIVING')
      postedStatePatches.length = 0

      // 第 4 步：中央空调舒适送风
      act(() => {
        vi.advanceTimersByTime(1350)
      })
      expect(player?.getAttribute('data-current-step')).toBe('4')
      expect(postedStatePatches).toHaveLength(1)
      expect(JSON.stringify(postedStatePatches[0].commands)).toContain('ac_central_living_room')
      postedStatePatches.length = 0

      // 第 4 步播完后才进入 done
      act(() => {
        vi.advanceTimersByTime(1250)
      })
      expect(player?.getAttribute('data-playback-status')).toBe('done')
      expect(player?.querySelectorAll('[data-automation-step-status="done"]')).toHaveLength(4)
    } finally {
      vi.useRealTimers()
      scrollToSpy.mockRestore()
      HTMLCanvasElement.prototype.getContext = origGetContext
      if (origScrollY) Object.defineProperty(window, 'scrollY', origScrollY)
      if (origInnerHeight) Object.defineProperty(window, 'innerHeight', origInnerHeight)
      if (origScrollHeight)
        Object.defineProperty(document.documentElement, 'scrollHeight', origScrollHeight)
    }
  })

  it('renders seamless dark backdrop + loading bar from SSR frame 0 with zero fallback title card flash on normal WebGL path (#405 item 2)', () => {
    const ssrHtml = renderToStaticMarkup(
      <CasaSerraHome
        desktopAllowed={false}
        desktopReleases={UNRELEASED_MANIFEST}
        wechatQrUrl="/brand/wechat-contact-qr.jpg"
        wechatQrCaption="扫码添加微信"
      />,
    )

    // 首帧 SSR HTML（含脚本延迟 1s 场景）：必须已是 data-fallback="false" + 加载进度条，严禁闪现降级标题卡
    expect(ssrHtml).toContain('data-slot="reference-fallback-stage"')
    expect(ssrHtml).toContain('data-fallback="false"')
    expect(ssrHtml).not.toContain('data-fallback="true"')
    expect(ssrHtml).not.toContain('data-slot="reduced-motion-architectural-backdrop"')
    expect(ssrHtml).toContain('data-slot="home-3d-loading-bar"')
    expect(ssrHtml).toContain('data-loading-variant="fullscreen-curtain"')
    expect(ssrHtml).toContain('繁梦空间')
    expect(ssrHtml).not.toContain('reference-floorplan-2d')

    // 客户端明确无 WebGL 时才切入降级卡并收起进度条
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })
    const fallbackStage = container.querySelector('[data-slot="reference-fallback-stage"]')
    expect(fallbackStage?.getAttribute('data-fallback')).toBe('true')
    expect(
      container.querySelector('[data-slot="reduced-motion-architectural-backdrop"]'),
    ).not.toBeNull()
    expect(container.querySelector('[data-slot="home-3d-loading-bar"]')).toBeNull()
  })

  it('keeps automation details collapsed by default and toggles them without double-counting steps (#406)', () => {
    act(() => {
      root.render(
        <CasaSerraHome
          desktopAllowed={false}
          desktopReleases={UNRELEASED_MANIFEST}
          wechatQrUrl="/brand/wechat-contact-qr.jpg"
          wechatQrCaption="扫码添加微信"
        />,
      )
    })

    // 触发剧本后，收起详情清单时仍保留 4 步状态。
    const welcomeBtn = container.querySelector(
      'button[data-script-btn="script-welcome-home"]',
    ) as HTMLButtonElement | null
    expect(welcomeBtn).not.toBeNull()
    act(() => {
      welcomeBtn!.click()
    })
    const player = container.querySelector('[data-slot="automation-player-card"]')
    expect(player).not.toBeNull()
    expect(player?.getAttribute('data-expanded')).toBe('false')
    expect(player?.querySelector('[data-slot="automation-player-details"]')).toBeNull()
    expect(player?.querySelectorAll('[data-automation-step-status]')).toHaveLength(4)

    // 展开详情后显示触发条件，步骤仍只计数一次。
    const toggleBtn = player?.querySelector(
      'button[data-action="toggle-automation-details"]',
    ) as HTMLButtonElement | null
    expect(toggleBtn).not.toBeNull()
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('false')
    act(() => {
      toggleBtn!.click()
    })
    expect(player?.getAttribute('data-expanded')).toBe('true')
    expect(toggleBtn?.getAttribute('aria-expanded')).toBe('true')
    const details = player?.querySelector('[data-slot="automation-player-details"]')
    expect(details).not.toBeNull()
    expect(details?.textContent).toContain('触发条件：')
    expect(player?.querySelectorAll('[data-automation-step-status]')).toHaveLength(4)

    act(() => {
      toggleBtn!.click()
    })
    expect(player?.getAttribute('data-expanded')).toBe('false')
    expect(player?.querySelector('[data-slot="automation-player-details"]')).toBeNull()
  })

  it('switches curtain badge on villa demo and enforces 15s slow-network safety unlock + exit cleanup (#447)', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    vi.useFakeTimers()

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })

      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')!
      const frame1 = container.querySelector('iframe')!
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: window.location.origin,
            source: frame1.contentWindow,
            data: {
              protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
              kind: 'twin:loading_progress',
              percent: 100,
              stage: '正在点亮暗夜无主灯',
              loadedCount: 17,
              totalCount: 17,
              loadedBytes: 795_000,
              totalBytes: 795_000,
              done: true,
            },
          }),
        )
      })
      expect(rootEl.getAttribute('data-loading-done')).toBe('true')
      // 700ms 揭幕淡出完成后自动退出 DOM / 合成层
      act(() => {
        vi.advanceTimersByTime(720)
      })
      expect(container.querySelector('[data-slot="home-3d-loading-bar"]')).toBeNull()

      // 切换至示例 02（180㎡ 双车位私宅别墅），幕布立即重新挂载并切换户型徽标
      const villaBtn = container.querySelector(
        'button[data-demo-select="villa_garage_180"]',
      ) as HTMLButtonElement | null
      expect(villaBtn).not.toBeNull()
      act(() => {
        villaBtn!.click()
      })
      const villaCurtain = container.querySelector('[data-slot="home-3d-loading-bar"]')
      expect(villaCurtain).not.toBeNull()
      expect(villaCurtain?.getAttribute('data-loading-done')).toBe('false')
      expect(villaCurtain?.textContent).toContain('示例 02 · 180㎡ 双车位私宅别墅')
      expect(villaCurtain?.className).toContain('opacity-100')

      // 模拟弱网停滞在 42% 长达 15 秒 -> 触发极端慢网安全解锁护栏并平滑退场
      const frame2 = container.querySelector('iframe')!
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: window.location.origin,
            source: frame2.contentWindow,
            data: {
              protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
              kind: 'twin:loading_progress',
              percent: 42,
              stage: '正在加载精选家居模型 (7/17)',
              loadedCount: 7,
              totalCount: 17,
              loadedBytes: 330_000,
              totalBytes: 795_000,
              done: false,
            },
          }),
        )
      })
      expect(rootEl.getAttribute('data-loading-percent')).toBe('42')

      act(() => {
        vi.advanceTimersByTime(15_000)
      })
      expect(rootEl.getAttribute('data-loading-done')).toBe('true')
      expect(container.querySelector('[data-slot="home-3d-loading-bar"]')?.className).toContain(
        'pointer-events-none',
      )

      act(() => {
        vi.advanceTimersByTime(720)
      })
      expect(container.querySelector('[data-slot="home-3d-loading-bar"]')).toBeNull()
    } finally {
      vi.useRealTimers()
      HTMLCanvasElement.prototype.getContext = origGetContext
    }
  })

  it('turns every homepage control into a frameless gallery HUD with large progress, operation hints and zero heavy GPU layers (#468)', async () => {
    const styles = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/(frontend)/styles.css'),
      'utf8',
    )
    for (const token of [
      '.fm-hud-item-dark',
      '.fm-hud-item-light',
      '.fm-hud-active-dark',
      '.fm-hud-active-light',
      '.fm-hud-cta-dark',
      '.fm-hud-cta-light',
      '.fm-hud-thread',
    ]) {
      expect(styles).toContain(token)
    }
    // 激活态：香槟金发丝（暗夜 #E5CA9B / 日间深古铜 #6F522B）
    expect(styles).toContain('#e5ca9b')
    expect(styles).toContain('#6f522b')
    // 胶囊液体玻璃外框体系已整体拆除（仅保留实色幕布上的户型徽标）
    expect(styles).not.toMatch(
      /\.fm-liquid-glass-(dark|light|track|subtrack|chip|active|cta|interactive)/,
    )
    // #458 / #468 硬门禁：0 SVG 滤镜、backdrop-filter 半径 <= 12px、-webkit- 前缀永远写在标准属性之前
    expect(styles).not.toContain('url(#fm-liquid-glass-refract)')
    expect(styles).not.toMatch(/\n\s*backdrop-filter:[^\n]+\n\s*-webkit-backdrop-filter:/)
    const hudSection = styles.slice(styles.indexOf('画廊级无框隐形 HUD'))
    expect(hudSection).not.toMatch(/backdrop-filter:[^;]*blur\((1[3-9]|[2-9][0-9])px\)/)
    expect(hudSection).not.toMatch(/(?<!-webkit-)backdrop-filter:\s*blur/)

    const origGetContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })

      const badge = container.querySelector('[data-slot="preloader-floorplan-badge"]')
      expect(badge?.className).toContain('fm-liquid-glass-badge-champagne')

      // 1) 暗夜：示例切换 / 机位条 / 方案入口 / 主次按钮全部无框，激活态为香槟金发丝
      const activeDemoBtn = container.querySelector('[data-demo-select="reference_residence_110"]')
      expect(activeDemoBtn?.className).toContain('fm-hud-active-dark')
      const idleDemoBtn = container.querySelector('[data-demo-select="villa_garage_180"]')
      expect(idleDemoBtn?.className).toContain('fm-hud-item-dark')
      expect(idleDemoBtn?.className).not.toContain('fm-hud-active-dark')
      const cinemaDockGroup = container.querySelector(
        '[data-slot="home-cinema-cameras"] [role="group"]',
      )
      expect(cinemaDockGroup?.className).not.toMatch(/rounded-full|border|bg-|fm-hud-veil/)
      expect(
        container.querySelector('[data-slot="home-cinema-cameras"] [data-cinema-preset="overview"]')
          ?.className,
      ).toContain('fm-hud-active-dark')
      const budgetPill = container.querySelector('[data-slot="home-budget-pill"]')
      expect(budgetPill?.className).toContain('fm-hud-item-dark')
      expect(budgetPill?.className).not.toMatch(/rounded-2xl|fm-hud-veil|bg-/)
      const primaryCta = container.querySelector(
        '[data-slot="desktop-left-rail"] a[href="/express"]',
      )
      expect(primaryCta?.className).toContain('fm-hud-cta-dark')
      const secondaryCta = container.querySelector(
        '[data-slot="desktop-left-rail"] [data-action="open-proposal-drawer"]',
      )
      expect(secondaryCta?.className).toContain('fm-hud-item-dark')
      expect(secondaryCta?.className).not.toMatch(/fm-hud-cta|fm-hud-veil/)

      // 2) 左右两栏更窄更贴边、文字光晕可读，且仍做绘制隔离
      for (const slot of ['desktop-left-rail', 'desktop-right-rail']) {
        const rail = container.querySelector(`[data-slot="${slot}"]`)
        expect(rail?.className).toContain('w-[204px]')
        expect(rail?.className).toContain('xl:w-[216px]')
        expect(rail?.className).toContain('fm-hud-halo-dark')
      }
      for (const slot of [
        'desktop-left-rail',
        'desktop-right-rail',
        'home-cinema-cameras',
        'mobile-top-mark',
        'mobile-bottom-pill',
      ]) {
        expect(container.querySelector(`[data-slot="${slot}"]`)?.className).toContain(
          '[contain:layout_style_paint]',
        )
      }
      const rightRailTimeTrack = container.querySelector(
        '[data-slot="desktop-right-rail"] [aria-label="时段天光切换"]',
      )
      expect(rightRailTimeTrack?.className).toContain('fm-hud-group')
      expect(rightRailTimeTrack?.className).not.toMatch(/rounded|border|bg-/)

      // 3) 大字无框流程：大序号 + 中文阶段名 + 百分比 + 1px 丝线 + 文字自动演进按钮，0 底板 0 外框
      const progress = container.querySelector('[data-slot="home-frameless-progress"]')!
      expect(progress.className).not.toMatch(/rounded|border|bg-|fm-hud-veil|shadow/)
      expect(progress.querySelector('[data-slot="progress-stage-code"]')?.className).toContain(
        'text-[42px]',
      )
      const stageButtons = progress.querySelectorAll('nav[aria-label="空间演进阶段"] button')
      expect(Array.from(stageButtons).map((b) => b.textContent)).toEqual([
        '01线稿',
        '02建墙',
        '03软装',
        '04智控',
      ])
      expect(progress.querySelector('[data-slot="progress-percent"]')?.textContent).toMatch(
        /^\d+%$/,
      )
      expect(progress.querySelector('[data-slot="progress-thread"]')?.className).toContain(
        'fm-hud-thread',
      )
      expect(progress.querySelector('[data-action="toggle-autoplay"]')?.className).toContain(
        'fm-hud-item-dark',
      )

      // 4) 常驻极简无框操作说明（桌面 + 移动），零边框零底板
      const desktopHints = container.querySelector(
        '[data-slot="home-control-hints"][data-hint-variant="desktop"]',
      )!
      const mobileHints = container.querySelector(
        '[data-slot="home-control-hints"][data-hint-variant="mobile"]',
      )!
      expect(desktopHints.className).not.toMatch(/rounded|border|bg-/)
      expect(mobileHints.className).not.toMatch(/rounded|border|bg-/)

      // 5) 日间：同一套无框 HUD 切换为深古铜激活态
      const dayBtn = container.querySelector('[data-time-btn="day"]') as HTMLButtonElement | null
      expect(dayBtn).not.toBeNull()
      await act(async () => {
        dayBtn!.click()
      })
      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')!
      expect(rootEl.getAttribute('data-dark-stage')).toBe('false')
      expect(
        container.querySelector('[data-demo-select="reference_residence_110"]')?.className,
      ).toContain('fm-hud-active-light')
      expect(container.querySelector('[data-time-btn="day"]')?.className).toContain(
        'fm-hud-active-light',
      )
      expect(container.querySelector('[data-slot="home-budget-pill"]')?.className).toContain(
        'fm-hud-item-light',
      )
      expect(
        container.querySelector('[data-slot="desktop-left-rail"] a[href="/express"]')?.className,
      ).toContain('fm-hud-cta-light')
      expect(container.querySelector('[data-slot="desktop-left-rail"]')?.className).toContain(
        'fm-hud-halo-light',
      )
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
    }
  })

  it('renders the exact desktop and mobile operation hints once the 3D stage is explorable (#468)', () => {
    const desktopHtml = renderToStaticMarkup(
      <HomeControlHints
        variant="desktop"
        isFreeExplore
        isDarkChrome
        hud={resolveHomeHudTokens(true)}
      />,
    )
    const mobileHtml = renderToStaticMarkup(
      <HomeControlHints
        variant="mobile"
        isFreeExplore
        isDarkChrome={false}
        hud={resolveHomeHudTokens(false)}
      />,
    )
    const toText = (html: string) => html.replace(/<[^>]+>/g, '')
    expect(toText(desktopHtml)).toBe(
      '左键拖拽 旋转视角 · 滚轮 缩放 · 右键 平移 · 点击设备 看 3D 动效',
    )
    expect(toText(mobileHtml)).toBe('单指旋转 · 双指缩放 · 点按设备看特写')
    expect(desktopHtml).toContain('fm-hud-halo-dark')
    expect(mobileHtml).toContain('fm-hud-halo-light')
  })

  it('never mounts SVG displacement refraction filter on Chromium, Safari, or Firefox (#458)', () => {
    const origUaDesc = Object.getOwnPropertyDescriptor(window.navigator, 'userAgent')
    const origCssSupports = window.CSS?.supports
    const origChrome = (window as unknown as { chrome?: unknown }).chrome

    try {
      // Simulate Chromium desktop with CSS.supports returning true -> MUST still mount 0 SVG filter nodes
      Object.defineProperty(window.navigator, 'userAgent', {
        configurable: true,
        value:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
      })
      ;(window as unknown as { chrome?: unknown }).chrome = {}
      if (window.CSS) {
        window.CSS.supports = () => true
      }

      act(() => {
        root.render(
          <CasaSerraHome
            key="chromium-check"
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })
      const chromiumRoot = container.querySelector('[data-slot="apple-home-studio"]')!
      expect(chromiumRoot.getAttribute('data-liquid-refraction')).toBe('gpu-css')
      expect(container.querySelectorAll('[data-slot="liquid-glass-svg-filter"]')).toHaveLength(0)

      // Safari & Firefox also use pure GPU CSS with zero SVG filter
      delete (window as unknown as { chrome?: unknown }).chrome
      Object.defineProperty(window.navigator, 'userAgent', {
        configurable: true,
        value:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
      })
      act(() => {
        root.render(
          <CasaSerraHome
            key="safari-check"
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })
      expect(
        container
          .querySelector('[data-slot="apple-home-studio"]')
          ?.getAttribute('data-liquid-refraction'),
      ).toBe('gpu-css')
      expect(container.querySelectorAll('[data-slot="liquid-glass-svg-filter"]')).toHaveLength(0)
    } finally {
      if (origUaDesc) {
        Object.defineProperty(window.navigator, 'userAgent', origUaDesc)
      }
      if (window.CSS && origCssSupports) {
        window.CSS.supports = origCssSupports
      }
      if (origChrome !== undefined) {
        ;(window as unknown as { chrome?: unknown }).chrome = origChrome
      } else {
        delete (window as unknown as { chrome?: unknown }).chrome
      }
    }
  })

  it('caches trackSpanRef with zero offsetHeight/scrollHeight reads inside 60fps RAF auto-play ticks and throttles programmatic scrollTo (#458)', () => {
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origScrollHeight = Object.getOwnPropertyDescriptor(
      document.documentElement,
      'scrollHeight',
    )
    const origOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    const origInnerHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    const origScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY')
    const origScrollTo = window.scrollTo
    const origRaf = window.requestAnimationFrame
    const origCancelRaf = window.cancelAnimationFrame
    const origPerfNow = performance.now.bind(performance)

    let scrollHeightVal = 9720
    let scrollHeightReads = 0
    let offsetHeightReads = 0
    let currentScrollY = 0
    let fakeNow = 2000
    let rafId = 0
    const rafQueue = new Map<number, FrameRequestCallback>()

    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      getExtension: () => ({ loseContext: () => {} }),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    Object.defineProperty(window, 'scrollY', { configurable: true, get: () => currentScrollY })
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      get: () => {
        scrollHeightReads += 1
        return scrollHeightVal
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get() {
        offsetHeightReads += 1
        return 9720
      },
    })
    const scrollToSpy = vi.fn((opts?: ScrollToOptions | number, y?: number) => {
      if (typeof opts === 'number') {
        currentScrollY = typeof y === 'number' ? y : opts
      } else if (opts && typeof opts.top === 'number') {
        currentScrollY = opts.top
      }
    })
    window.scrollTo = scrollToSpy as unknown as typeof window.scrollTo
    performance.now = () => fakeNow
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafId += 1
      rafQueue.set(rafId, cb)
      return rafId
    }) as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = ((id: number) => {
      rafQueue.delete(id)
    }) as typeof window.cancelAnimationFrame

    const advanceFrames = (frames: number, stepMs = 16.7) => {
      for (let i = 0; i < frames; i += 1) {
        fakeNow += stepMs
        const pending = Array.from(rafQueue.entries())
        rafQueue.clear()
        act(() => {
          for (const [, cb] of pending) {
            cb(fakeNow)
          }
        })
      }
    }

    try {
      act(() => {
        root.render(
          <CasaSerraHome
            desktopAllowed={false}
            desktopReleases={UNRELEASED_MANIFEST}
            wechatQrUrl="/brand/wechat-contact-qr.jpg"
            wechatQrCaption="扫码添加微信"
          />,
        )
      })

      const autoPlayBtn = container.querySelector(
        'button[data-action="toggle-autoplay"]',
      ) as HTMLButtonElement
      expect(autoPlayBtn).not.toBeNull()

      // Reset counters after mount measurement; during 60fps auto-play RAF, layout reads MUST stay 0
      scrollHeightReads = 0
      offsetHeightReads = 0
      scrollToSpy.mockClear()

      act(() => {
        autoPlayBtn.click()
      })
      advanceFrames(60, 16.7)

      expect(offsetHeightReads).toBe(0)
      expect(scrollHeightReads).toBe(0)
      // Programmatic window.scrollTo is throttled well below 60Hz (<= 35 calls across 60 frames)
      expect(scrollToSpy.mock.calls.length).toBeGreaterThan(0)
      expect(scrollToSpy.mock.calls.length).toBeLessThanOrEqual(35)

      // Resizing the window refreshes the cached trackSpanRef exactly via resize listener
      scrollHeightVal = 8100
      act(() => {
        window.dispatchEvent(new Event('resize'))
      })
      expect(scrollHeightReads).toBeGreaterThan(0)
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext
      if (origScrollHeight) {
        Object.defineProperty(document.documentElement, 'scrollHeight', origScrollHeight)
      }
      if (origOffsetHeight) {
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', origOffsetHeight)
      }
      if (origInnerHeight) {
        Object.defineProperty(window, 'innerHeight', origInnerHeight)
      }
      if (origScrollY) {
        Object.defineProperty(window, 'scrollY', origScrollY)
      }
      window.scrollTo = origScrollTo
      window.requestAnimationFrame = origRaf
      window.cancelAnimationFrame = origCancelRaf
      performance.now = origPerfNow
    }
  })
})

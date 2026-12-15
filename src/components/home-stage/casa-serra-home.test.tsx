// @vitest-environment happy-dom
import * as fs from 'node:fs'
import * as path from 'node:path'
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _p, ...r }: any) => (
    <a data-next-link="" href={href} {...r}>
      {children}
    </a>
  ),
}))

import * as home from '@/components/home-stage/casa-serra-home'
import * as stage from '@/components/home-stage/stage-data'
import { ICP_FILING_NUMBER, ICP_FILING_URL } from '@/lib/brand'
import { buildTwin3dIframeSrc } from '@/lib/twin3d-payload'
import * as fx from '@/test-utils/ui-fixtures'

const { CasaSerraHome } = home
const RELEASED_MANIFEST = fx.makeReleasedDesktopManifest()

describe('首页画廊', () => {
  let dom: ReturnType<typeof fx.createDomHarness>

  const renderHome = (desktopAllowed = false, desktopReleases = fx.UNRELEASED_DESKTOP_MANIFEST) =>
    dom.render(<CasaSerraHome desktopAllowed={desktopAllowed} desktopReleases={desktopReleases} />)

  beforeEach(() => {
    dom = fx.createDomHarness('section')
    fx.stubBrowserApis('animate', null)
  })
  afterEach(() => (dom.unmount(), vi.restoreAllMocks()))

  it('首屏只保留双样板、演示、报价入口、下载和备案', () => {
    const html = renderToStaticMarkup(
      <CasaSerraHome desktopAllowed={false} desktopReleases={fx.UNRELEASED_DESKTOP_MANIFEST} />,
    )
    fx.expectTexts(
      html,
      `繁梦空间|110㎡ 平层|180㎡ 独栋|报价 / 方案|自动播放|点击设备查看 3D|${ICP_FILING_NUMBER}|${ICP_FILING_URL}`,
    )
    expect(html).not.toMatch(
      /gallery-console|gallery-hint|gallery-touch-hint|参考预算|¥|29,?535|50,?203|proposal-drawer|进入工作台/,
    )
    expect(html).not.toMatch(
      /点位|全景沙盘|黄金角|主卧氛围|厨卫特写|透视墙|地暖|Wi-Fi|资产展台|车位快充|home-device-chain|hero-scroll-track|fm-liquid-glass|<filter/,
    )

    const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'))
    fx.expectTexts(
      header,
      '时间|天气|点击切换天气|背景|自动播放|报价 / 方案|微信|下载桌面端|data-picker="time"',
      'wechat-contact-popover',
    )
    expect(header).not.toMatch(
      /aria-label="场景"|astryx-button|astryx-icon-button|astryx-segmented-control/,
    )

    const railStart = html.indexOf('data-slot="gallery-rail"')
    const rail = html.slice(railStart, html.indexOf('</fieldset>', railStart))
    expect(railStart).toBeGreaterThan(html.indexOf('</header>'))
    fx.expectTexts(
      rail,
      '智控|data-picker="smart"',
      'data-picker="time"|data-picker="scene"|data-slot="scene-rail"|data-slot="scene-popover"|场景|归家欢迎|亲友会客|家庭影院|柔和起夜|离家布防',
    )
  })

  it('无 WebGL 仍可查看方案和前往下载页', () => {
    renderHome()
    dom.expectAbsent('iframe|a[href="/projects"]')
    expect(dom.el.textContent).toContain('开启硬件加速')
    expect(dom.q('#desktop a')?.getAttribute('href')).toBe('/download')
    dom.click('[aria-haspopup="dialog"]')
    expect(dom.q('dialog')?.textContent).toContain('¥29,535')
    expect(dom.slot('proposal-wechat-strip')?.textContent).toContain('扫码加微信获取完整方案')
  })

  it('顶栏无框「微信」轻弹窗展示二维码、支持 Esc/点外关闭并与报价抽屉互斥 (#600)', () => {
    renderHome()
    const wechatBtn = dom.q<HTMLButtonElement>('[data-action="wechat-contact-toggle"]')!
    const popover = () => dom.slot('wechat-contact-popover')
    const expectOpen = (open: boolean) => {
      expect(wechatBtn.getAttribute('aria-expanded')).toBe(String(open))
      expect(Boolean(popover())).toBe(open)
    }

    expect(wechatBtn.className).toContain('gallery-link')
    expectOpen(false)
    dom.click(wechatBtn)
    expectOpen(true)
    fx.expectTexts(
      popover()?.textContent,
      '微信咨询 · 智能玩家-L宇|扫码加微信 · 方案演示 / 定制合作 / 客户端体验',
    )
    expect(popover()?.querySelector('img')?.getAttribute('src')).toBe(
      '/brand/wechat-contact-qr.jpg',
    )

    dom.key(document, 'Escape')
    expectOpen(false)

    dom.click(wechatBtn)
    expectOpen(true)
    act(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(popover()).toBeNull()

    dom.click(wechatBtn)
    expect(popover()).not.toBeNull()
    dom.click('[aria-haspopup="dialog"]')
    expect([popover(), Boolean(dom.slot('proposal-drawer'))]).toEqual([null, true])

    dom.click(wechatBtn)
    expect([dom.slot('proposal-drawer'), Boolean(popover())]).toEqual([null, true])
  })

  it('有安装包时保留 /download 和原生直链，桌面客户端可进工作台', () => {
    renderHome(false, RELEASED_MANIFEST)
    const desktop = dom.q('#desktop')!
    expect(desktop.querySelector('a[href="/download"]')).not.toBeNull()
    for (const target of ['windows', 'mac-arm64', 'mac-x64']) {
      const link = desktop.querySelector(`a[href="/downloads/desktop/latest/${target}"]`)
      expect(link).not.toBeNull()
      expect(link?.hasAttribute('data-next-link')).toBe(false)
    }
    renderHome(true, RELEASED_MANIFEST)
    expect(dom.q('a[href="/projects"]')?.textContent).toBe('进入工作台')
  })

  it('电影级 2D→3D 升维与回落缓动曲线严格单调且覆盖 5 阶段高光节点 (#553)', () => {
    const checkMono = (fn: (t: number) => number, step: number, max: number, asc: boolean) => {
      for (let t = step, prev = fn(0); t <= max; t += step) {
        const cur = fn(t)
        if (asc) expect(cur).toBeGreaterThanOrEqual(prev)
        else expect(cur).toBeLessThanOrEqual(prev)
        prev = cur
      }
    }
    expect(home.RETURN_TO_PLAN_MS).toBeGreaterThanOrEqual(650)
    expect(home.RETURN_TO_PLAN_MS).toBeLessThanOrEqual(800)
    expect(home.GROWTH_MS).toBeGreaterThanOrEqual(5800)
    expect(home.GROWTH_MS).toBeLessThanOrEqual(6400)
    expect([home.returnProgressAt(0), home.returnProgressAt(home.RETURN_TO_PLAN_MS)]).toEqual([
      1, 0,
    ])
    checkMono(home.returnProgressAt, 20, home.RETURN_TO_PLAN_MS, false)
    for (const [ms, expected] of home.GROWTH_KEYFRAMES)
      expect(home.growthProgressAt(ms)).toBeCloseTo(expected, 6)
    checkMono(home.growthProgressAt, 50, home.GROWTH_MS, true)
  })
})

describe('stage-data & twin-3d hero URL builder', () => {
  const twinSrc = (over: Partial<Parameters<typeof buildTwin3dIframeSrc>[0]>) =>
    buildTwin3dIframeSrc({
      mode: 'hero',
      plan: stage.REFERENCE_RESIDENCE_PLAN_ID,
      hostOrigin: 'https://fmkj.example.com',
      ...over,
    })

  it('builds clean embed=hero and interactive /demo iframe URLs for reference_residence_110', () => {
    fx.expectTexts(
      twinSrc({ mode: 'hero', view: '3d', theme: 'night', intro: false }),
      'embed=hero|plan=reference_residence_110|view=3d|theme=night|intro=0|origin=https%3A%2F%2Ffmkj.example.com',
    )
    fx.expectTexts(
      twinSrc({
        mode: 'share',
        interactive: true,
        title: stage.REFERENCE_RESIDENCE_META.fullTitle,
      }),
      'embed=share|plan=reference_residence_110',
      'perm=view',
    )
  })

  it('enforces single-source reconciliation, real 2026 retail SKUs, 3D alignment, and zero cost/commerce leaks across both ecosystems (Issue #395)', () => {
    const {
      QUOTE_ECOSYSTEM_PLANS: plans,
      REFERENCE_RESIDENCE_ROOMS: rooms,
      AUTOMATION_SCRIPTS: scripts,
    } = stage
    expect([plans.length, stage.DEFAULT_QUOTE_ECOSYSTEM_ID]).toEqual([2, 'mijia_practical'])
    const validRoomIds = new Set(rooms.map((r) => r.id))
    const swSum = (list: ReadonlyArray<{ subsystem: string; qty: number }>) =>
      list.filter((d) => d.subsystem === 'switch').reduce((a, d) => a + d.qty, 0)
    expect(rooms.reduce((s, r) => s + swSum(r.devices), 0)).toBe(15)
    expect(scripts.map((s) => s.shortTitle)).toEqual(
      '归家欢迎|家庭影院|亲友会客|柔和起夜|离家布防|厨卫守护'.split('|'),
    )
    for (const s of scripts) {
      expect(s.steps.length, `${s.id} steps`).toBeGreaterThanOrEqual(3)
      for (const st of s.steps) {
        expect(st.id && st.label && st.detail).toBeTruthy()
        expect(st.commands.length, `${s.id}:${st.id} commands`).toBeGreaterThan(0)
        expect(st.durationMs).toBeGreaterThanOrEqual(1150)
        expect(st.durationMs).toBeLessThanOrEqual(1350)
      }
    }
    expect(stage.LINKABLE_HOME_APPLIANCES).toHaveLength(5)
    expect(scripts).toHaveLength(6)
    expect(stage.ROUGH_IN_STANDARDS).toHaveLength(5)
    expect(stage.DELIVERY_PACKAGE_ITEMS).toHaveLength(4)
    expect(stage.PAYMENT_MILESTONES.map((m) => m.ratio)).toEqual(['30%', '50%', '20%'])
    expect(stage.PAYMENT_MILESTONES.reduce((s, m) => s + Number.parseInt(m.ratio, 10), 0)).toBe(100)

    const lineQtys =
      '-curtain-motor:6 -curtain-track:18 -light-downlight:22 -light-strip:36 -light-driver:6 -net-router:1 -net-poe:1 -net-ceiling-ap:2 -net-panel-ap:4 -sensor-presence:5 -sensor-leak:2 -sensor-smoke:1 -sensor-contact:2 -hvac-vrf:1 -heating-zone:5 -lock:1 -hub:1'
        .split(' ')
        .map((p) => p.split(':') as [string, string])

    for (const plan of plans) {
      expect([plan.items.length, plan.services.length]).toEqual([23, 2])
      for (const item of plan.items) {
        expect(validRoomIds.has(item.primaryRoomId)).toBe(true)
        const allocSum = item.roomAllocations.reduce((s, a) => {
          expect(validRoomIds.has(a.roomId)).toBe(true)
          expect(a.qty).toBeGreaterThan(0)
          return s + a.qty
        }, 0)
        expect(allocSum, `${plan.id}:${item.id}`).toBe(item.qty)
        if (item.id.endsWith('-curtain-track')) {
          expect(item.catalogSku, `${plan.id}:${item.id}`).toBeUndefined()
          expect(item.catalogNote, `${plan.id}:${item.id}`).toContain('定制轨道辅材')
        } else expect(item.catalogSku, `${plan.id}:${item.id}`).toBeTruthy()
      }

      const hw = stage.computeEcosystemHardwareTotal(plan)
      const svc = stage.computeEcosystemServiceTotal(plan)
      const grand = stage.computeEcosystemGrandTotal(plan)
      const byRoom = stage.groupEcosystemItemsByRoom(plan, rooms)
      expect(byRoom).toHaveLength(10)
      expect(stage.groupEcosystemItemsBySystem(plan).reduce((s, g) => s + g.subtotal, 0)).toBe(hw)
      expect(byRoom.reduce((s, g) => s + g.subtotal, 0)).toBe(hw)
      expect(hw + svc).toBe(grand)
      expect(stage.formatCny(grand)).toMatch(/^¥[\d,]+$/)

      expect(swSum(plan.items)).toBe(15)
      expect(plan.items.filter((i) => i.id.includes('-sw-')).map((i) => i.qty)).toEqual([
        4, 3, 3, 2,
      ])
      expect(
        plan.items
          .filter((i) => i.subsystem === 'switch' && i.id.includes('-panel-'))
          .map((i) => i.qty),
      ).toEqual([1, 2])
      for (const [sfx, q] of lineQtys)
        expect(plan.items.find((i) => i.id.endsWith(sfx))?.qty, sfx).toBe(Number(q))

      expect(plan.items.map((i) => i.productName).join(' ')).not.toMatch(
        /空气净化器|洗衣机|洗烘一体|油烟机|冰箱|电视/,
      )
      expect(
        plan.items.map((i) => `${i.brand} ${i.systemName} ${i.productName} ${i.spec}`).join(' '),
      ).not.toMatch(
        /DEMO-[A-Z]|智能[a-z][a-z0-9-]*设备|\bswitch-\d\b|\bdownlight\b|\bmotion-sensor\b|\btouch-panel\b|成本价|进货价|底价|渠道价|taobao|jd\.com|tmall|淘口令|右侧|鼠标/i,
      )
    }

    for (const [id, hw, svc, grand, sqm] of [
      ['mijia_practical', 25535, 4000, 29535, 260],
      ['aqara_flagship', 45403, 4800, 50203, 443],
    ] as const) {
      const p = stage.getQuoteEcosystemPlan(id)
      expect(stage.computeEcosystemHardwareTotal(p)).toBe(hw)
      expect(stage.computeEcosystemServiceTotal(p)).toBe(svc)
      expect(stage.computeEcosystemGrandTotal(p)).toBe(grand)
      expect(stage.computeEcosystemPricePerSqm(p, stage.REFERENCE_RESIDENCE_META.areaSqm)).toBe(sqm)
    }
    expect(stage.computeReferenceQuoteTotal(stage.REFERENCE_RESIDENCE_QUOTE_ITEMS)).toBe(25535)

    const copy = [
      ...plans.flatMap((p) => [
        p.name,
        p.shortName,
        p.tagline,
        p.warrantyLabel,
        ...p.highlights,
        ...p.services.map((s) => `${s.title} ${s.detail}`),
      ]),
      ...scripts.map((s) => `${s.title} ${s.trigger} ${s.actions.join(' ')}`),
      ...stage.ROUGH_IN_STANDARDS.map(
        (r) => `${r.trade} ${r.title} ${r.hardSpecs.join(' ')} ${r.pitfallNote}`,
      ),
      ...stage.DELIVERY_PACKAGE_ITEMS.map((d) => `${d.title} ${d.detail}`),
      ...stage.LINKABLE_HOME_APPLIANCES.map((a) => `${a.name} ${a.linkageNote}`),
    ].join(' ')
    expect(copy).not.toMatch(
      /成本价|进货价|底价|渠道价|\bcost\b|taobao|jd\.com|tmall|淘口令|右侧|鼠标/i,
    )
  })

  it('reconciles 3D physical scene entity bindings (12 switches, 3 panels, 7 Wi-Fi + 1 PoE weak-box, 4 openings -> 6 curtain motors, 1 lock) against twin-3d referenceResidence.ts', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'twin-3d/src/demos/referenceResidence.ts'),
      'utf8',
    )
    expect(Object.keys(stage.SCENE_ENTITY_BINDINGS_BY_LINE_SUFFIX)).toHaveLength(12)
    const sumRooms = (rows: ReadonlyArray<[string, number]>) =>
      rows.reduce((m, [id, n]) => m.set(id, (m.get(id) ?? 0) + n), new Map<string, number>())

    for (const plan of stage.QUOTE_ECOSYSTEM_PLANS) {
      const t = { sw: 0, panel: 0, wifi: 0, poe: 0, curtain: 0, lock: 0 }
      for (const item of plan.items) {
        const bindings = stage.getSceneEntityBindingsForQuoteLine(item.id)
        if (!bindings.length) continue
        const unitSum = bindings.reduce((s, b) => s + b.units, 0)
        expect(unitSum, `${plan.id}:${item.id}`).toBe(item.qty)
        for (const b of bindings) expect(src, b.sceneEntityId).toContain(`'${b.sceneEntityId}'`)
        expect(sumRooms(bindings.map((b) => [b.roomId, b.units]))).toEqual(
          sumRooms(item.roomAllocations.map((a) => [a.roomId, a.qty])),
        )
        if (item.id.includes('-sw-')) t.sw += unitSum
        if (item.subsystem === 'switch' && item.id.includes('-panel-')) t.panel += unitSum
        if (/-net-(router|ceiling-ap|panel-ap)$/.test(item.id)) t.wifi += unitSum
        if (item.id.endsWith('-net-poe')) t.poe += unitSum
        if (item.id.endsWith('-curtain-motor')) {
          t.curtain += unitSum
          expect(bindings.map((b) => b.sceneEntityId)).toEqual(
            'WIN_LIVING|WIN_MASTER|WIN_MULTI|WIN_BED2'.split('|'),
          )
        }
        if (item.id.endsWith('-lock')) t.lock += unitSum
      }
      expect(t).toEqual({ sw: 12, panel: 3, wifi: 7, poe: 1, curtain: 6, lock: 1 })
    }
  })

  it('首页 URL 构建不再透传已移除的 backdrop 参数 (#663)', () => {
    fx.expectTexts(
      twinSrc({ mode: 'hero', hostOrigin: 'http://localhost:3000', view: '2d', theme: 'night' }),
      'plan=reference_residence_110|theme=night',
      'backdrop=',
    )
  })
})

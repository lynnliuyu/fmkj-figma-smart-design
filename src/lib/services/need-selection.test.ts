import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getPayloadClient: vi.fn() }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))

import * as fx from '@/test-utils/ui-fixtures'
import { buildNeedResult, needSummary } from './need-service'

const { expectTexts, kv, makeNeedProduct: product } = fx
type Row = Record<string, unknown>
type NeedRes = Awaited<ReturnType<typeof buildNeedResult>>
const FLAT_3B2L = { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 }
const FLAT_2B1L = { type: 'flat', bedrooms: 2, livingRooms: 1, area: 80 }

const catalog = (rows: Row[]) =>
  mocks.getPayloadClient.mockResolvedValue({ find: vi.fn(async () => ({ docs: rows })) })
const need = (answers: Row, rows: Row[] = []) => (catalog(rows), buildNeedResult(answers))
const need2b = (rows: Row[] = []) =>
  need({ house: FLAT_2B1L, ecosystem: { primary: 'mijia' } }, rows)
const need3b = (over: Row, rows: Row[] = []) => need({ house: FLAT_3B2L, ...over }, rows)
const dev = (s: NeedRes['structured'], type: string) => s.devices.find((d) => d.deviceType === type)
const hasPending = (s: NeedRes['structured'], key: string) =>
  s.pendingScenes.some((p) => p.key === key)

beforeEach(() => mocks.getPayloadClient.mockReset())

describe('需求清单的选型与待确认状态', () => {
  it.each(
    'mijia:米家|apple:Apple Home|harmony:华为鸿蒙智家|knx:KNX|orvibo:待定|ha:待定'
      .split('|')
      .map((s) => s.split(':')),
  )('把选择的生态 %s 映射到项目主平台 %s', async (primary, platform) => {
    expect((await need({ ecosystem: { primary } })).platform).toBe(platform)
  })

  it('显示中文设备名称与数量，并推荐库存和平台都满足的真实品牌型号', async () => {
    const { structured } = await need2b([
      product(),
      product(kv('id=g-1|name=米家中枢网关|sku=MJ-GW|deviceType=gateway|stock=#10')),
    ])
    expect(structured.devices.map((d) => d.name)).toEqual(['智能网关', '双键开关'])
    expect(dev(structured, 'switch-2')).toMatchObject({
      qty: expect.any(Number),
      recommendation: kv('brand=小米|name=米家双键开关|sku=MJ-SW-2'),
    })
    expect(structured.devices.every((d) => d.qty > 0)).toBe(true)
  })

  it('推荐单品仅暴露 productId 与布尔 hasTaobao，绝不泄露 tbItemId / tbUrl / tbTpwd / tbSyncedAt', async () => {
    const { structured } = await need2b([
      product(
        kv(
          'id=tb-prod-1|name=智能网关带口令|sku=GW-TB-1|deviceType=gateway|stock=#10|tbItemId=765432109876|tbUrl=https://s.click.taobao.com/secret|tbTpwd=￥TbSecret9988￥|tbSyncedAt=2026-12-09T08:00:00.000Z',
        ),
      ),
      product(kv('id=no-tb-prod-2|name=米家双键开关|sku=MJ-SW-2')),
    ])
    expect(dev(structured, 'gateway')?.recommendation).toEqual(
      kv('productId=tb-prod-1|brand=小米|name=智能网关带口令|sku=GW-TB-1|hasTaobao=true'),
    )
    expect(dev(structured, 'switch-2')?.recommendation).toEqual(
      kv('productId=no-tb-prod-2|brand=小米|name=米家双键开关|sku=MJ-SW-2|hasTaobao=false'),
    )
    expectTexts(
      JSON.stringify(structured),
      '',
      'tbItemId|tbUrl|tbTpwd|tbSyncedAt|765432109876|s.click.taobao.com|TbSecret9988',
    )
  })

  it('库存不足、平台不符或缺少型号时不给推荐，但保留类别与数量', async () => {
    const { structured } = await need3b({ ecosystem: { primary: 'mijia' } }, [
      product({ stock: 1 }),
      product(kv('id=p-2|sku=|deviceType=gateway|stock=#10')),
      product({ id: 'p-3', platforms: ['Apple Home'], deviceType: 'gateway', stock: 10 }),
    ])
    for (const d of structured.devices) {
      expect(d.recommendation).toBeNull()
      expect(d.name).toBeTruthy()
      expect(d.qty).toBeGreaterThan(0)
    }
  })

  it('安防场景未确认监控时明确待确认，且不擅自添加摄像头', async () => {
    const { structured } = await need3b({
      sceneCards: ['security', 'lighting'],
      security: { camera: 'door', cameraConfirmed: false },
    })
    expect(dev(structured, 'camera')).toBeUndefined()
    expect(structured.pendingScenes).toContainEqual(
      expect.objectContaining({ key: 'security', label: '安防' }),
    )
  })

  it('用户明确选了监控才添加摄像头；确认后不再挂起安防', async () => {
    const { structured } = await need3b({
      sceneCards: ['security'],
      security: { camera: 'door', cameraConfirmed: true },
    })
    expect([dev(structured, 'camera')?.name, hasPending(structured, 'security')]).toEqual([
      '摄像头',
      false,
    ])
  })

  it('已勾选的安防传感器会进入清单，带中文名称', async () => {
    const { structured } = await need3b({
      sceneCards: ['security'],
      security: { camera: 'none', cameraConfirmed: true, sensors: ['water', 'smoke'] },
    })
    expect([dev(structured, 'water-sensor')?.name, dev(structured, 'smoke-sensor')?.name]).toEqual([
      '水浸',
      '烟雾',
    ])
  })

  it('暖通、影音、门锁和未确认监控都给出明确待确认，不编造型号与价格', async () => {
    const { structured, pricing } = await need3b({
      sceneCards: ['hvac', 'av', 'security'],
      panels: { lock: true },
    })
    expect(structured.pendingScenes.map((s) => s.key)).toEqual(['security', 'hvac', 'av', 'lock'])
    expect([dev(structured, 'smart-lock'), pricing.totals.equipment]).toEqual([undefined, 0])
  })

  it('用详细选择重算厅数、灯带、筒灯和开关，并保留真实待查价', async () => {
    catalog([])
    const original = await buildNeedResult({
      house: { bedrooms: 2, livingRooms: 1 },
      scenes: ['wake'],
    })
    const updated = await buildNeedResult({
      house: { bedrooms: 3, livingRooms: 2 },
      scenes: ['wake'],
      controls: { hvac: 'both', voice: false, curtain: false },
      deviceEdits: { 'switch-2': 11, 'ambient-light-strip': 6, 'smart-downlight': 4 },
    })
    expect(updated.structured.rooms.length).toBe(original.structured.rooms.length + 2)
    const quantities = Object.fromEntries(
      updated.structured.devices.map((i) => [i.deviceType, i.qty]),
    )
    expect(quantities).toMatchObject({
      'switch-2': 11,
      'ambient-light-strip': 6,
      'smart-downlight': 4,
    })
    expect(quantities).not.toHaveProperty('smart-speaker')
    expect(quantities).not.toHaveProperty('curtain-track')
    expect(updated.pricing.pendingPrice.map((i) => i.name)).toEqual(
      expect.arrayContaining(['空调控制', '地暖控制']),
    )
    expect(updated.pricing.install).toContainEqual(
      expect.objectContaining({ key: 'light_strip', qty: 6 }),
    )
    expect(updated.pricing.install).toContainEqual(
      expect.objectContaining({
        key: 'downlight_install',
        qty: 4 + (quantities['smart-ceiling-light'] ?? 0),
      }),
    )
  })

  it('销售备注用中文名称、推荐型号或待选型，不再出现内部 deviceType', async () => {
    const result = await need3b({ ecosystem: { primary: 'mijia' }, sceneCards: ['hvac'] }, [
      product(kv('deviceType=gateway|id=g-1|sku=MJ-GW|stock=#10')),
    ])
    const notes = needSummary(result)
    expectTexts(notes, '智能网关×|推荐 小米 MJ-GW|双键开关×|（待选型）|暖通待确认')
    expect(notes).not.toMatch(/gateway×|switch-2×/)
  })

  it('未知或非白名单答案不会凭空产生设备', async () => {
    const { structured } = await need3b({
      sceneCards: ['made-up-scene'],
      security: { camera: 'made-up', sensors: ['made-up-sensor'] },
    })
    expect(structured.sceneCards).toEqual([])
    expect(structured.devices.map((d) => d.deviceType).sort()).toEqual(['gateway', 'switch-2'])
    expect(structured.pendingScenes).toEqual([])
  })
})

describe('#259 按预算和问卷估算', () => {
  const basic = {
    house: { bedrooms: 3, livingRooms: 2, area: 100 },
    ecosystem: { primary: 'mijia' },
  }
  const standardCatalog = [
    product(kv('marketPrice=#100|priceSource=https://example.com/mijia-switch')),
    product(
      kv('id=apple|sku=APPLE-SW|marketPrice=#360|priceSource=https://example.com/apple-switch', {
        platforms: ['Apple Home'],
      }),
    ),
    ...fx
      .table(
        'id deviceType name marketPrice flag',
        'gw|gateway|米家双键开关|#400|\napple-gw|gateway|米家双键开关|#800|apple\nceiling|ceiling-light|暖光主灯|#4300|\ntunable|ceiling-light|冷暖可调主灯|#4500|\ndownlight|downlight|冷暖筒灯|#300|\nstrip|light-strip|RGB 灯带|#80|m\ntunable-strip|light-strip|冷暖灯带|#100|m\nscreen|touch-panel|带屏开关|#350|\nwall|touch-panel|墙挂中控屏|#1200|\ndesk|touch-panel|桌面中控屏|#600|\ncurtain|curtain-track|电动窗帘|#350|\nspeaker|speaker|语音音箱|#300|',
      )
      .map(({ flag, ...r }) =>
        product({
          ...r,
          ...(flag === 'apple' ? { platforms: ['Apple Home'] } : {}),
          ...(flag === 'm' ? { unit: '米' } : {}),
        }),
      ),
  ]
  const est = (over: Row = {}) => buildNeedResult({ ...basic, ...over })
  const qty = (r: NeedRes, type: string) => dev(r.structured, type)?.qty ?? 0
  const equip = (r: NeedRes, type: string) => r.pricing.equipment.find((l) => l.deviceType === type)

  it('按已知参考价反推预算档覆盖，高预算增加主灯覆盖，显式超预算需求依然保留', async () => {
    catalog(standardCatalog)
    const [low, mid, high] = await Promise.all(
      (['b1', 'b2', 'b3'] as const).map((budgetBand) => est({ budgetBand })),
    )
    expect([qty(low, 'smart-ceiling-light'), qty(mid, 'smart-ceiling-light')]).toEqual([3, 6])
    expect(qty(high, 'smart-ceiling-light')).toBeGreaterThan(6)
    expect(low.pricing.totals.total).toBeLessThan(mid.pricing.totals.total)
    expect(mid.pricing.totals.total).toBeLessThan(high.pricing.totals.total)
    expect(high.pricing.totals.total).toBeLessThanOrEqual(80000)

    const over = await est({ budgetBand: 'b1', deviceEdits: { 'smart-ceiling-light': 8 } })
    expect(qty(over, 'smart-ceiling-light')).toBe(8)
    expect(over.structured.budget?.message).toContain('超出预算')
    expect(needSummary(over)).toContain('预算：1–2 万元')

    const unknown = await need(
      { ...basic, budgetBand: 'b4' },
      standardCatalog.filter(({ id }) => id !== 'ceiling'),
    )
    expect(unknown.structured.budget?.message).toContain('待查价')
  })

  it('混合灯光覆盖介于主灯与无主灯，冷暖和 RGB 分别用目录对应价格', async () => {
    catalog(standardCatalog)
    const [main, part, none] = await Promise.all(
      (['main', 'partial', 'none'] as const).map((design) =>
        est({ lighting: { design, color: 'tunable' } }),
      ),
    )
    expect(qty(main, 'smart-downlight')).toBe(0)
    expect(qty(part, 'smart-downlight')).toBeGreaterThan(0)
    expect(qty(none, 'smart-downlight')).toBeGreaterThan(qty(part, 'smart-downlight'))
    expect(qty(part, 'smart-ceiling-light')).toBeLessThan(qty(main, 'smart-ceiling-light'))
    expect(part.pricing.install.find((line) => line.key === 'magnetic_track')?.qty).toBe(7.5)

    const rgb = await est({ lighting: { design: 'none', color: 'rgb' } })
    expect(equip(rgb, 'ambient-light-strip')).toMatchObject({ unitMarketPrice: 80 })
    expect(rgb.pricing.pendingPrice).toContainEqual(
      expect.objectContaining({ deviceType: 'smart-downlight' }),
    )
    expect(needSummary(part)).toContain('光色：冷暖可调')
  })

  it('生态影响实际参考价，带屏开关替换普通开关，两个中控屏形态分别估算', async () => {
    catalog(standardCatalog)
    const [mijia, apple, wall, desk] = await Promise.all([
      est(),
      est({ ecosystem: { primary: 'apple' } }),
      est({ panels: { screenSwitch: true, centralScreen: 'wall' } }),
      est({ panels: { screenSwitch: true, centralScreen: 'desk' } }),
    ])
    expect(equip(apple, 'switch-2')).toMatchObject(
      kv('unitMarketPrice=#360|priceSource=https://example.com/apple-switch'),
    )
    expect(apple.pricing.totals.total).toBeGreaterThan(mijia.pricing.totals.total)
    expect(qty(wall, 'screen-switch') + qty(wall, 'switch-2')).toBe(qty(mijia, 'switch-2'))
    expect(wall.pricing.totals.total - desk.pricing.totals.total).toBe(600)
    expectTexts(needSummary(wall), '带屏开关|客厅墙挂')
  })

  it('语音与场景按需增配，清单数量变更同步电机、轨道费和顾问摘要', async () => {
    catalog(standardCatalog)
    const answer = { level: { prefer: 'voice' }, scenes: ['home', 'movie', 'unknown'] }
    const before = await est(answer)
    const after = await est({
      ...answer,
      deviceEdits: { 'curtain-track': 0, gateway: 0, 'switch-2': 2.3 },
    })
    expect(qty(before, 'smart-speaker')).toBe(1)
    expect(qty(before, 'curtain-track')).toBeGreaterThan(0)
    expect(hasPending(before.structured, 'av')).toBe(true)
    expect(qty(after, 'curtain-track')).toBe(0)
    expect(qty(after, 'gateway')).toBe(1)
    expect(qty(after, 'switch-2')).toBe(qty(before, 'switch-2'))
    expect(
      after.pricing.install.some(({ key }) => key === 'curtain_track' || key === 'curtain_motor'),
    ).toBe(false)
    expect(after.pricing.totals.total).toBeLessThan(before.pricing.totals.total)
    const summary = needSummary(after)
    expect(summary).toContain('联动：回家、观影')
    expect(summary).not.toMatch(/unknown|窗帘电机×0/)
  })
})

describe('安防待确认的四种语义', () => {
  const sec = (security: Row) => need3b({ sceneCards: ['security'], security })
  const secState = async (security: Row) => {
    const { structured } = await sec(security)
    return [Boolean(dev(structured, 'camera')), hasPending(structured, 'security')]
  }

  it('页面初始值（未点过监控）→ 待确认，且不加摄像头', async () => {
    expect(await secState({ camera: 'none', sensors: [] })).toEqual([false, true])
  })

  it('明确选「不需要」（cameraConfirmed）→ 不提示待确认', async () => {
    expect(await secState({ camera: 'none', cameraConfirmed: true, sensors: [] })).toEqual([
      false,
      false,
    ])
  })

  it('仅勾传感器、未确认监控 → 传感器进清单，同时仍提示安防待确认', async () => {
    const { structured } = await sec({ camera: 'none', sensors: ['gas', 'contact', 'presence'] })
    expect(dev(structured, 'camera')).toBeUndefined()
    expect(dev(structured, 'gas-sensor')?.name).toBe('燃气传感器')
    expect(hasPending(structured, 'security')).toBe(true)
  })

  it('明确选仅门口 → 加摄像头，不提示待确认', async () => {
    const { structured } = await sec({ camera: 'door', cameraConfirmed: true, sensors: [] })
    expect(dev(structured, 'camera')?.qty).toBeGreaterThan(0)
    expect(hasPending(structured, 'security')).toBe(false)
  })

  it('销售备注不含内部代号（rough/main/light/场景键/deviceType）', async () => {
    const notes = needSummary(
      await need({
        house: { ...FLAT_3B2L, stage: 'rough' },
        lighting: { design: 'main' },
        level: { tier: 'light' },
        sceneCards: ['lighting', 'security', 'curtain'],
        security: { camera: 'none', sensors: [] },
      }),
    )
    expectTexts(notes, '装修阶段：毛坯|灯光：传统主灯|档次：轻智能|场景：照明、安防、窗帘')
    for (const code of 'rough|main|light|switch-2|curtain-track|gateway|lighting|security|curtain'.split(
      '|',
    ))
      expect(notes, `备注不应含 ${code}`).not.toMatch(
        new RegExp(`(^|[^a-zA-Z-])${code}([^a-zA-Z-]|$)`),
      )
  })
})

describe('填写页模板与 WXML 表达式兼容性', () => {
  const wxml = readFileSync(
    new URL('../../../miniprogram/pages/need/index.wxml', import.meta.url),
    'utf8',
  )

  it('模板里不调用 indexOf —— WXML 表达式不支持方法调用，会永远得到 false', () => {
    const markup = wxml.replace(/<wxs\b[^>]*>[\s\S]*?<\/wxs>/g, '')
    for (const expr of markup.matchAll(/\{\{([\s\S]*?)\}\}/g))
      expect(expr[1]).not.toMatch(/\.indexOf\s*\(/)
  })

  it('安防细项由预计算字段驱动（camerasView / sensorsView）', () => {
    expectTexts(
      wxml,
      'camerasView|sensorsView|selectedSensors|sceneCardsView|camerasView: camerasView|sensorsView: sensorsView',
    )
  })
})

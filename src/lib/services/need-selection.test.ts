import { readFileSync } from 'node:fs'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getPayloadClient: vi.fn() }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: mocks.getPayloadClient }))

import { buildNeedResult, needSummary } from './need-service'

type Row = Record<string, unknown>

const product = (over: Row = {}): Row => ({
  id: 'p-1',
  name: '米家双键开关',
  sku: 'MJ-SW-2',
  status: 'active',
  deviceType: 'switch-2',
  brand: { id: 'b-1', name: '小米' },
  platforms: ['米家'],
  price: 99,
  stock: 100,
  image: { id: 'm-1', filename: 'switch.png' },
  marketPrice: null,
  priceSource: null,
  ...over,
})

function catalog(rows: Row[]) {
  mocks.getPayloadClient.mockResolvedValue({
    find: vi.fn(async () => ({ docs: rows })),
  })
}

beforeEach(() => {
  mocks.getPayloadClient.mockReset()
})

describe('需求清单的选型与待确认状态', () => {
  it.each([
    ['mijia', '米家'],
    ['apple', 'Apple Home'],
    ['harmony', '华为鸿蒙智家'],
    ['knx', 'KNX'],
    ['orvibo', '待定'],
    ['ha', '待定'],
  ])('把选择的生态 %s 映射到项目主平台 %s', async (primary, platform) => {
    catalog([])
    const result = await buildNeedResult({ ecosystem: { primary } })
    expect(result.platform).toBe(platform)
  })

  it('显示中文设备名称与数量，并推荐库存和平台都满足的真实品牌型号', async () => {
    catalog([
      product(),
      product({ id: 'g-1', name: '米家中枢网关', sku: 'MJ-GW', deviceType: 'gateway', stock: 10 }),
    ])
    const { structured } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 2, livingRooms: 1, area: 80 },
      ecosystem: { primary: 'mijia' },
    })
    expect(structured.devices.map((d) => d.name)).toEqual(['智能网关', '双键开关'])
    expect(structured.devices.find((d) => d.deviceType === 'switch-2')).toMatchObject({
      qty: expect.any(Number),
      recommendation: { brand: '小米', name: '米家双键开关', sku: 'MJ-SW-2' },
    })
    expect(structured.devices.every((d) => d.qty > 0)).toBe(true)
  })

  it('推荐单品仅暴露 productId 与布尔 hasTaobao，绝不泄露 tbItemId / tbUrl / tbTpwd / tbSyncedAt', async () => {
    catalog([
      product({
        id: 'tb-prod-1',
        name: '智能网关带口令',
        sku: 'GW-TB-1',
        deviceType: 'gateway',
        stock: 10,
        tbItemId: '765432109876',
        tbUrl: 'https://s.click.taobao.com/secret',
        tbTpwd: '￥TbSecret9988￥',
        tbSyncedAt: '2026-12-09T08:00:00.000Z',
      }),
      product({
        id: 'no-tb-prod-2',
        name: '米家双键开关',
        sku: 'MJ-SW-2',
      }),
    ])
    const { structured } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 2, livingRooms: 1, area: 80 },
      ecosystem: { primary: 'mijia' },
    })
    const gw = structured.devices.find((d) => d.deviceType === 'gateway')
    const sw = structured.devices.find((d) => d.deviceType === 'switch-2')
    expect(gw?.recommendation).toEqual({
      productId: 'tb-prod-1',
      brand: '小米',
      name: '智能网关带口令',
      sku: 'GW-TB-1',
      hasTaobao: true,
    })
    expect(sw?.recommendation).toEqual({
      productId: 'no-tb-prod-2',
      brand: '小米',
      name: '米家双键开关',
      sku: 'MJ-SW-2',
      hasTaobao: false,
    })
    const json = JSON.stringify(structured)
    for (const secret of [
      'tbItemId',
      'tbUrl',
      'tbTpwd',
      'tbSyncedAt',
      '765432109876',
      's.click.taobao.com',
      'TbSecret9988',
    ]) {
      expect(json).not.toContain(secret)
    }
  })

  it('库存不足、平台不符或缺少型号时不给推荐，但保留类别与数量', async () => {
    catalog([
      product({ stock: 1 }),
      product({ id: 'p-2', sku: '', deviceType: 'gateway', stock: 10 }),
      product({ id: 'p-3', platforms: ['Apple Home'], deviceType: 'gateway', stock: 10 }),
    ])
    const { structured } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
      ecosystem: { primary: 'mijia' },
    })
    for (const d of structured.devices) {
      expect(d.recommendation).toBeNull()
      expect(d.name).toBeTruthy()
      expect(d.qty).toBeGreaterThan(0)
    }
  })

  it('安防场景未确认监控时明确待确认，且不擅自添加摄像头', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
      sceneCards: ['security', 'lighting'],
      security: { camera: 'door', cameraConfirmed: false },
    })
    expect(structured.devices.some((d) => d.deviceType === 'camera')).toBe(false)
    expect(structured.pendingScenes).toContainEqual(
      expect.objectContaining({ key: 'security', label: '安防' }),
    )
  })

  it('用户明确选了监控才添加摄像头；确认后不再挂起安防', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
      sceneCards: ['security'],
      security: { camera: 'door', cameraConfirmed: true },
    })
    expect(structured.devices.find((d) => d.deviceType === 'camera')?.name).toBe('摄像头')
    expect(structured.pendingScenes.some((s) => s.key === 'security')).toBe(false)
  })

  it('已勾选的安防传感器会进入清单，带中文名称', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
      sceneCards: ['security'],
      security: { camera: 'none', cameraConfirmed: true, sensors: ['water', 'smoke'] },
    })
    expect(structured.devices.find((d) => d.deviceType === 'water-sensor')?.name).toBe('水浸')
    expect(structured.devices.find((d) => d.deviceType === 'smoke-sensor')?.name).toBe('烟雾')
  })

  it('暖通、影音、门锁和未确认监控都给出明确待确认，不编造型号与价格', async () => {
    catalog([])
    const { structured, pricing } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
      sceneCards: ['hvac', 'av', 'security'],
      panels: { lock: true },
    })
    expect(structured.pendingScenes.map((s) => s.key)).toEqual(['security', 'hvac', 'av', 'lock'])
    expect(structured.devices.some((d) => d.deviceType === 'smart-lock')).toBe(false)
    expect(pricing.totals.equipment).toBe(0)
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
      updated.structured.devices.map((item) => [item.deviceType, item.qty]),
    )
    expect(quantities).toMatchObject({
      'switch-2': 11,
      'ambient-light-strip': 6,
      'smart-downlight': 4,
    })
    expect(quantities).not.toHaveProperty('smart-speaker')
    expect(quantities).not.toHaveProperty('curtain-track')
    expect(updated.pricing.pendingPrice.map((item) => item.name)).toEqual(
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
    catalog([product({ deviceType: 'gateway', id: 'g-1', sku: 'MJ-GW', stock: 10 })])
    const result = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
      ecosystem: { primary: 'mijia' },
      sceneCards: ['hvac'],
    })
    const notes = needSummary(result)
    expect(notes).toContain('智能网关×')
    expect(notes).toContain('推荐 小米 MJ-GW')
    expect(notes).toContain('双键开关×')
    expect(notes).toContain('（待选型）')
    expect(notes).toContain('暖通待确认')
    expect(notes).not.toMatch(/gateway×|switch-2×/)
  })

  it('未知或非白名单答案不会凭空产生设备', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
      sceneCards: ['made-up-scene'],
      security: { camera: 'made-up', sensors: ['made-up-sensor'] },
    })
    expect(structured.sceneCards).toEqual([])
    expect(structured.devices.map((d) => d.deviceType).sort()).toEqual(['gateway', 'switch-2'])
    expect(structured.pendingScenes).toEqual([])
  })
})

describe('#259 按预算和问卷估算', () => {
  const house = { bedrooms: 3, livingRooms: 2, area: 100 }
  const standardCatalog = [
    product({ marketPrice: 100, priceSource: 'https://example.com/mijia-switch' }),
    product({
      id: 'apple',
      sku: 'APPLE-SW',
      platforms: ['Apple Home'],
      marketPrice: 360,
      priceSource: 'https://example.com/apple-switch',
    }),
    product({ id: 'gw', deviceType: 'gateway', marketPrice: 400 }),
    product({ id: 'apple-gw', deviceType: 'gateway', platforms: ['Apple Home'], marketPrice: 800 }),
    product({ id: 'ceiling', deviceType: 'ceiling-light', name: '暖光主灯', marketPrice: 4300 }),
    product({
      id: 'tunable',
      deviceType: 'ceiling-light',
      name: '冷暖可调主灯',
      marketPrice: 4500,
    }),
    product({ id: 'downlight', deviceType: 'downlight', name: '冷暖筒灯', marketPrice: 300 }),
    product({
      id: 'strip',
      deviceType: 'light-strip',
      name: 'RGB 灯带',
      marketPrice: 80,
      unit: '米',
    }),
    product({
      id: 'tunable-strip',
      deviceType: 'light-strip',
      name: '冷暖灯带',
      marketPrice: 100,
      unit: '米',
    }),
    product({ id: 'screen', deviceType: 'touch-panel', name: '带屏开关', marketPrice: 350 }),
    product({ id: 'wall', deviceType: 'touch-panel', name: '墙挂中控屏', marketPrice: 1200 }),
    product({ id: 'desk', deviceType: 'touch-panel', name: '桌面中控屏', marketPrice: 600 }),
    product({ id: 'curtain', deviceType: 'curtain-track', name: '电动窗帘', marketPrice: 350 }),
    product({ id: 'speaker', deviceType: 'speaker', name: '语音音箱', marketPrice: 300 }),
  ]
  const basic = { house, ecosystem: { primary: 'mijia' } }
  const qty = (result: Awaited<ReturnType<typeof buildNeedResult>>, type: string) =>
    result.structured.devices.find((d) => d.deviceType === type)?.qty ?? 0

  it('按已知参考价反推预算档覆盖，高预算增加主灯覆盖，显式超预算需求依然保留', async () => {
    catalog(standardCatalog)
    const low = await buildNeedResult({ ...basic, budgetBand: 'b1' })
    const mid = await buildNeedResult({ ...basic, budgetBand: 'b2' })
    const high = await buildNeedResult({ ...basic, budgetBand: 'b3' })
    expect(qty(low, 'smart-ceiling-light')).toBe(3)
    expect(qty(mid, 'smart-ceiling-light')).toBe(6)
    expect(qty(high, 'smart-ceiling-light')).toBeGreaterThan(6)
    expect(low.pricing.totals.total).toBeLessThan(mid.pricing.totals.total)
    expect(mid.pricing.totals.total).toBeLessThan(high.pricing.totals.total)
    expect(high.pricing.totals.total).toBeLessThanOrEqual(80000)
    const over = await buildNeedResult({
      ...basic,
      budgetBand: 'b1',
      deviceEdits: { 'smart-ceiling-light': 8 },
    })
    expect(qty(over, 'smart-ceiling-light')).toBe(8)
    expect(over.structured.budget?.message).toContain('超出预算')
    expect(needSummary(over)).toContain('预算：1–2 万元')
    catalog(standardCatalog.filter(({ id }) => id !== 'ceiling'))
    const unknown = await buildNeedResult({ ...basic, budgetBand: 'b4' })
    expect(unknown.structured.budget?.message).toContain('待查价')
  })

  it('混合灯光覆盖介于主灯与无主灯，冷暖和 RGB 分别用目录对应价格', async () => {
    catalog(standardCatalog)
    const main = await buildNeedResult({ ...basic, lighting: { design: 'main', color: 'tunable' } })
    const part = await buildNeedResult({
      ...basic,
      lighting: { design: 'partial', color: 'tunable' },
    })
    const none = await buildNeedResult({ ...basic, lighting: { design: 'none', color: 'tunable' } })
    expect(qty(main, 'smart-downlight')).toBe(0)
    expect(qty(part, 'smart-downlight')).toBeGreaterThan(0)
    expect(qty(none, 'smart-downlight')).toBeGreaterThan(qty(part, 'smart-downlight'))
    expect(qty(part, 'smart-ceiling-light')).toBeLessThan(qty(main, 'smart-ceiling-light'))
    expect(part.pricing.install.find((line) => line.key === 'magnetic_track')?.qty).toBe(7.5)
    const rgb = await buildNeedResult({ ...basic, lighting: { design: 'none', color: 'rgb' } })
    expect(
      rgb.pricing.equipment.find((line) => line.deviceType === 'ambient-light-strip'),
    ).toMatchObject({ unitMarketPrice: 80 })
    expect(rgb.pricing.pendingPrice).toContainEqual(
      expect.objectContaining({ deviceType: 'smart-downlight' }),
    )
    expect(needSummary(part)).toContain('光色：冷暖可调')
  })

  it('生态影响实际参考价，带屏开关替换普通开关，两个中控屏形态分别估算', async () => {
    catalog(standardCatalog)
    const mijia = await buildNeedResult(basic)
    const apple = await buildNeedResult({ ...basic, ecosystem: { primary: 'apple' } })
    expect(apple.pricing.equipment.find((line) => line.deviceType === 'switch-2')).toMatchObject({
      unitMarketPrice: 360,
      priceSource: 'https://example.com/apple-switch',
    })
    expect(apple.pricing.totals.total).toBeGreaterThan(mijia.pricing.totals.total)
    const wall = await buildNeedResult({
      ...basic,
      panels: { screenSwitch: true, centralScreen: 'wall' },
    })
    const desk = await buildNeedResult({
      ...basic,
      panels: { screenSwitch: true, centralScreen: 'desk' },
    })
    expect(qty(wall, 'screen-switch') + qty(wall, 'switch-2')).toBe(qty(mijia, 'switch-2'))
    expect(wall.pricing.totals.total - desk.pricing.totals.total).toBe(600)
    expect(needSummary(wall)).toContain('带屏开关')
    expect(needSummary(wall)).toContain('客厅墙挂')
  })

  it('语音与场景按需增配，清单数量变更同步电机、轨道费和顾问摘要', async () => {
    catalog(standardCatalog)
    const answer = { ...basic, level: { prefer: 'voice' }, scenes: ['home', 'movie', 'unknown'] }
    const before = await buildNeedResult(answer)
    const after = await buildNeedResult({
      ...answer,
      deviceEdits: { 'curtain-track': 0, gateway: 0, 'switch-2': 2.3 },
    })
    expect(qty(before, 'smart-speaker')).toBe(1)
    expect(qty(before, 'curtain-track')).toBeGreaterThan(0)
    expect(before.structured.pendingScenes.map(({ key }) => key)).toContain('av')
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
  const base = {
    house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100 },
    sceneCards: ['security'],
  }

  it('页面初始值（未点过监控）→ 待确认，且不加摄像头', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      ...base,
      security: { camera: 'none', sensors: [] },
    })
    expect(structured.devices.some((d) => d.deviceType === 'camera')).toBe(false)
    expect(structured.pendingScenes.some((s) => s.key === 'security')).toBe(true)
  })

  it('明确选「不需要」（cameraConfirmed）→ 不提示待确认', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      ...base,
      security: { camera: 'none', cameraConfirmed: true, sensors: [] },
    })
    expect(structured.devices.some((d) => d.deviceType === 'camera')).toBe(false)
    expect(structured.pendingScenes.some((s) => s.key === 'security')).toBe(false)
  })

  it('仅勾传感器、未确认监控 → 传感器进清单，同时仍提示安防待确认', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      ...base,
      security: { camera: 'none', sensors: ['gas', 'contact', 'presence'] },
    })
    expect(structured.devices.some((d) => d.deviceType === 'camera')).toBe(false)
    expect(structured.devices.find((d) => d.deviceType === 'gas-sensor')?.name).toBe('燃气传感器')
    expect(structured.pendingScenes.some((s) => s.key === 'security')).toBe(true)
  })

  it('明确选仅门口 → 加摄像头，不提示待确认', async () => {
    catalog([])
    const { structured } = await buildNeedResult({
      ...base,
      security: { camera: 'door', cameraConfirmed: true, sensors: [] },
    })
    expect(structured.devices.find((d) => d.deviceType === 'camera')?.qty).toBeGreaterThan(0)
    expect(structured.pendingScenes.some((s) => s.key === 'security')).toBe(false)
  })

  it('销售备注不含内部代号（rough/main/light/场景键/deviceType）', async () => {
    catalog([])
    const result = await buildNeedResult({
      house: { type: 'flat', bedrooms: 3, livingRooms: 2, area: 100, stage: 'rough' },
      lighting: { design: 'main' },
      level: { tier: 'light' },
      sceneCards: ['lighting', 'security', 'curtain'],
      security: { camera: 'none', sensors: [] },
    })
    const notes = needSummary(result)
    expect(notes).toContain('装修阶段：毛坯')
    expect(notes).toContain('灯光：传统主灯')
    expect(notes).toContain('档次：轻智能')
    expect(notes).toContain('场景：照明、安防、窗帘')
    for (const code of [
      'rough',
      'main',
      'light',
      'switch-2',
      'curtain-track',
      'gateway',
      'lighting',
      'security',
      'curtain',
    ]) {
      expect(notes, `备注不应含 ${code}`).not.toMatch(
        new RegExp(`(^|[^a-zA-Z-])${code}([^a-zA-Z-]|$)`),
      )
    }
  })
})

describe('填写页模板与 WXML 表达式兼容性', () => {
  const wxml = readFileSync(
    new URL('../../../miniprogram/pages/need/index.wxml', import.meta.url),
    'utf8',
  )

  it('模板里不调用 indexOf —— WXML 表达式不支持方法调用，会永远得到 false', () => {
    // #229 首轮失败就栽在这：`answers.sceneCards.indexOf(item.value) >= 0` 编译后是函数调用，
    // 求值失败 → 勾了安防也永远不高亮、安防区永不渲染。
    const markup = wxml.replace(/<wxs\b[^>]*>[\s\S]*?<\/wxs>/g, '')
    for (const expression of markup.matchAll(/\{\{([\s\S]*?)\}\}/g)) {
      expect(expression[1]).not.toMatch(/\.indexOf\s*\(/)
    }
  })

  it('安防细项由预计算字段驱动（camerasView / sensorsView）', () => {
    for (const field of ['camerasView', 'sensorsView', 'selectedSensors', 'sceneCardsView']) {
      expect(wxml).toContain(field)
    }
    // 模板必须把这三个字段传进去，否则模板内部拿不到
    expect(wxml).toContain('camerasView: camerasView')
    expect(wxml).toContain('sensorsView: sensorsView')
  })
})

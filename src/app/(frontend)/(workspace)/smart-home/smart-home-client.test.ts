// @vitest-environment happy-dom

/**
 * HC-3 / HC-4 行为测试：真挂载 `SmartHomeClient`，注入 mock `window.fanmengDesktop`，
 * 断言真实 DOM 渲染与服务调用参数。
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getDesktopHa, type HaEntityState } from '@/lib/desktop-ha'
import {
  deferred,
  HA_CONFIGURED_STATUS,
  type HaBridgeOptions,
  haSensor,
  haState as state,
  installDesktopHaBridge as installBridge,
} from '@/test-utils/domain-fixtures'

import { SmartHomeClient } from './smart-home-client'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const temp = (id: string, val: string, name: string, area?: string) =>
  haSensor(id, val, name, 'temperature', '°C', area ? { area_name: area } : {})
const hum = (id: string, val: string, name: string) => haSensor(id, val, name, 'humidity', '%')
const bulk = (n: number, prefix: string, st: string, label: string) =>
  Array.from({ length: n }, (_, i) => state(`${prefix}${i}`, st, { friendly_name: `${label}${i}` }))

const livingLight = state('light.living_room', 'on', { friendly_name: '客厅灯', area_name: '客厅' })
const offLivingLight = state('light.living_room', 'off', { friendly_name: '客厅灯' })
const temperatureSensor = temp('sensor.temperature', '23.5', '温度传感器', '客厅')
const humiditySensor = hum('sensor.humidity', '48', '湿度传感器')
const offlineLight = state('light.broken', 'unavailable', { friendly_name: '坏掉的灯' })
const UNCONFIGURED = { configured: false, baseUrl: null, connected: false } as const

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  window.localStorage.clear()
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
  delete (window as unknown as { fanmengDesktop?: unknown }).fanmengDesktop
  window.localStorage.clear()
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const settle = () =>
  act(async () => {
    await tick()
  })

async function actAndSettle(fn: () => void | Promise<void>) {
  await act(async () => {
    await fn()
    await tick()
  })
  await settle()
}

async function render() {
  await act(async () => {
    root.render(React.createElement(SmartHomeClient))
  })
  await settle()
  await settle()
}

async function mount(statesOrOpts: HaEntityState[] | HaBridgeOptions) {
  const bridge = installBridge(
    Array.isArray(statesOrOpts) ? { getStates: async () => statesOrOpts } : statesOrOpts,
  )
  await render()
  return bridge
}

async function setInputValue(selector: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(selector)
  expect(input, `找不到输入框 ${selector}`).not.toBeNull()
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  await actAndSettle(() => {
    setter!.call(input, value)
    input!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function click(testId: string) {
  const button = container.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)
  expect(button, `找不到按钮 ${testId}`).not.toBeNull()
  await actAndSettle(() => button!.click())
}

const byId = <T extends Element = Element>(testId: string) =>
  container.querySelector<T>(`[data-testid="${testId}"]`)
const testIds = (prefix: string) =>
  [...container.querySelectorAll(`[data-testid^="${prefix}"]`)].map((el) =>
    el.getAttribute('data-testid'),
  )

const expectText = (has: string[], lacks: string[] = [], el: Element | null = container) => {
  for (const s of has) expect(el?.textContent).toContain(s)
  for (const s of lacks) expect(el?.textContent).not.toContain(s)
}

const expectIds = (present: string[], absent: string[] = []) => {
  for (const id of present) expect(byId(id)).not.toBeNull()
  for (const id of absent) expect(byId(id)).toBeNull()
}

const expectService = (
  ha: ReturnType<typeof installBridge>['ha'],
  domain: string,
  service: string,
  entityId: string,
  data?: Record<string, unknown>,
) =>
  expect(ha.callService).toHaveBeenCalledWith({
    domain,
    service,
    entityId,
    ...(data ? { data } : {}),
  })

const statesSeq = (...steps: Array<HaEntityState[] | Error | Promise<HaEntityState[]>>) => {
  const fn = vi.fn<() => Promise<HaEntityState[]>>()
  for (const step of steps) {
    if (step instanceof Error) fn.mockRejectedValueOnce(step)
    else if (step instanceof Promise) fn.mockImplementationOnce(() => step)
    else fn.mockResolvedValueOnce(step)
  }
  return fn
}

describe('SmartHomeClient 桌面桥分支', () => {
  it('无桥时说明桌面端要求，并提供下载入口', async () => {
    await render()
    expectText(['此功能需在桌面客户端使用'], ['网页版', '还没有连接 Home Assistant'])
    expect(container.querySelector('a[href="/download"]')?.textContent).toContain('下载客户端')
    expectIds([], ['ha-open-settings'])
  })

  it('有桥但未配置：显示客户端空态 + 去设置', async () => {
    const { openSettings } = await mount({ status: async () => UNCONFIGURED })
    expectText(['客户端还没有连接 Home Assistant'], ['此功能需在桌面客户端使用'])
    await click('ha-open-settings')
    expect(openSettings).toHaveBeenCalledTimes(1)
  })

  it('已配置时渲染 getStates 的实时实体与连接信息', async () => {
    await mount([livingLight, temperatureSensor])
    expectText(
      ['客厅灯', '温度传感器', '已连接', 'HA 2025.1.0', '最后更新'],
      ['此功能需在桌面客户端使用'],
    )
    expectIds(['ha-refresh', 'ha-open-settings'])
  })

  it('汇总按可控设备 / 离线 / 环境读数统计，不再显示区域或实体总数', async () => {
    await mount([livingLight, temperatureSensor, humiditySensor, offlineLight])
    expectIds([], ['ha-stat-areas', 'ha-stat-total', 'ha-stat-active'])
    expectText(['可控设备', '开启 1'], [], byId('ha-stat-controllable'))
    expectText(['1', '不可用或未知'], [], byId('ha-stat-offline'))
    expectText(['2', '温度 · 湿度'], [], byId('ha-stat-sensors'))
  })

  it('connected=false 时直接错误态，不再调用 getStates，错误原因可见', async () => {
    const { ha } = await mount({
      status: async () => ({
        configured: true,
        baseUrl: 'http://10.0.0.110:8123',
        connected: false,
        error: '令牌无效或已过期，请重新生成长期访问令牌',
      }),
    })
    expect(ha.getStates).not.toHaveBeenCalled()
    expectText(['连接失败', '令牌无效或已过期'], ['此功能需在桌面客户端使用'])
    expectIds(['ha-retry', 'ha-open-settings'])
  })

  it('connected=false 且没有 error 时给出默认检查提示', async () => {
    const { ha } = await mount({
      status: async () => ({
        configured: true,
        baseUrl: 'http://10.0.0.110:8123',
        connected: false,
      }),
    })
    expect(ha.getStates).not.toHaveBeenCalled()
    expectText(['无法连接 Home Assistant，请检查地址或令牌。'])
  })

  it('3000 个实体时首屏有界，展开全部设备后每次最多 30 行', async () => {
    const domains = ['light', 'switch', 'cover', 'climate', 'sensor']
    await mount(
      Array.from({ length: 3000 }, (_, i) => {
        const d = domains[i % domains.length]
        return state(`${d}.bulk_${i}`, d === 'sensor' ? '21' : 'on', { friendly_name: `设备${i}` })
      }),
    )
    expect(testIds('ha-device-').length).toBeGreaterThan(0)
    expect(testIds('ha-device-').length).toBeLessThanOrEqual(24)
    expect(testIds('ha-row-')).toHaveLength(0)
    expectText(['全部设备（3000）'])

    await click('ha-all-devices-toggle')
    const rows = testIds('ha-row-')
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThanOrEqual(30)
    expectText(['显示更多（剩余 2970）'])
  })

  it('温湿度 sensor 出现在环境读数，且没有控制按钮', async () => {
    await mount([livingLight, temperatureSensor, humiditySensor])
    const temperature = byId('ha-reading-sensor.temperature')
    expectText(['温度传感器', '23.5', '°C'], [], temperature)
    expectText(['湿度传感器', '48', '%'], [], byId('ha-reading-sensor.humidity'))
    expect(temperature?.querySelector('button')).toBeNull()
    expectIds([], ['ha-control-sensor.temperature-toggle'])
  })

  it('电池传感器不会进入环境读数', async () => {
    await mount([
      livingLight,
      haSensor('sensor.battery_level', '87', '门锁电量', 'battery', '%'),
      haSensor('sensor.front_door_battery', '87', '前门电量', undefined, '%'),
      humiditySensor,
    ])
    expectIds(
      ['ha-reading-sensor.humidity'],
      ['ha-reading-sensor.battery_level', 'ha-reading-sensor.front_door_battery'],
    )
    expectText(['1'], [], byId('ha-stat-sensors'))
  })

  it('缺失温度 / 位置时不显示成 0（显式 null 与空串）', async () => {
    await mount([
      state('cover.no_position', 'closed', { friendly_name: '无位置窗帘', current_position: null }),
      state('climate.no_temperature', 'off', {
        friendly_name: '无温度空调',
        temperature: '',
        current_temperature: null,
      }),
    ])
    expectText(['位置 —'], ['位置 0%'], byId('ha-device-cover.no_position'))
    expectText(['关闭'], ['0°C'], byId('ha-device-climate.no_temperature'))
    for (const id of [
      'ha-control-cover.no_position-position-up',
      'ha-control-cover.no_position-position-down',
      'ha-control-climate.no_temperature-temp-up',
    ]) {
      expect(byId<HTMLButtonElement>(id)?.disabled).toBe(true)
    }
  })

  it('unavailable / unknown 实体出现在「需要处理」', async () => {
    await mount([
      livingLight,
      offlineLight,
      state('switch.ghost', 'unknown', { friendly_name: '未知开关' }),
    ])
    expectText(['坏掉的灯', '不可用'], [], byId('ha-attention-light.broken'))
    expectText(['未知开关', '未知'], [], byId('ha-attention-switch.ghost'))
    expectText(['需要处理'])
  })

  it('「显示其余 N 个」能展开被截断的设备', async () => {
    await mount(bulk(8, 'light.room_', 'on', '灯'))
    expect(testIds('ha-device-').length).toBe(6)
    expectText(['显示其余 2 个'])
    await click('ha-group-more-light')
    expect(testIds('ha-device-').length).toBe(8)
    expectText([], ['显示其余 2 个'])
  })

  it('刷新期间保留旧数据与展开状态，成功后就地替换', async () => {
    const lights = bulk(8, 'light.room_', 'on', '灯')
    const pendingRefresh = deferred<HaEntityState[]>()
    await mount({ getStates: statesSeq(lights, pendingRefresh.promise) })

    await click('ha-group-more-light')
    await click('ha-all-devices-toggle')
    expect(testIds('ha-device-')).toHaveLength(8)
    expect(testIds('ha-row-')).toHaveLength(8)

    await click('ha-refresh')
    expectText([], ['正在连接 Home Assistant…'])
    expect(testIds('ha-device-')).toHaveLength(8)
    expect(testIds('ha-row-')).toHaveLength(8)

    await actAndSettle(() =>
      pendingRefresh.resolve([...lights, state('light.new', 'on', { friendly_name: '新灯' })]),
    )
    expect(testIds('ha-device-')).toHaveLength(9)
    expect(testIds('ha-row-')).toHaveLength(9)
  })

  it('刷新失败保留上一份数据，并在连接条就地提示', async () => {
    await mount({ getStates: statesSeq([livingLight], new Error('boom')) })
    expect(testIds('ha-device-')).toHaveLength(1)

    await click('ha-refresh')
    expect(testIds('ha-device-')).toHaveLength(1)
    expectText(
      ['刷新失败：', '无法读取 Home Assistant 实体状态', '连接异常'],
      ['无法读取 Home Assistant 数据', '已连接'],
    )
  })

  it('搜索 + 显示更多后刷新，输入框值与行数不变', async () => {
    await mount(bulk(60, 'light.device_', 'on', '设备'))
    await click('ha-all-devices-toggle')
    await setInputValue('[placeholder="搜索设备名称 / ID"]', '设备')
    expect(testIds('ha-row-')).toHaveLength(30)

    await click('ha-rows-more')
    expect(testIds('ha-row-')).toHaveLength(60)

    await click('ha-refresh')
    expect(
      container.querySelector<HTMLInputElement>('[placeholder="搜索设备名称 / ID"]')?.value,
    ).toBe('设备')
    expect(testIds('ha-row-')).toHaveLength(60)
  })

  it('刷新失败后单设备操作成功，会清掉残留提示', async () => {
    await mount({ getStates: statesSeq([livingLight], new Error('boom'), [offLivingLight]) })
    await click('ha-refresh')
    expectText(['刷新失败：'])
    await click('ha-control-light.living_room-toggle')
    expectText([], ['刷新失败：'])
    expectText(['关'], [], byId('ha-device-light.living_room'))
  })

  it('先发起的刷新不会覆盖后完成的设备操作结果', async () => {
    const pendingRefresh = deferred<HaEntityState[]>()
    await mount({ getStates: statesSeq([livingLight], pendingRefresh.promise, [offLivingLight]) })
    await click('ha-refresh')
    await click('ha-control-light.living_room-toggle')
    expectText(['关'], [], byId('ha-device-light.living_room'))

    await actAndSettle(() => pendingRefresh.resolve([livingLight]))
    expectText(['关'], [], byId('ha-device-light.living_room'))
  })

  it('灯的开/关按钮调用正确参数，成功后重新 getStates', async () => {
    const { ha } = await mount([livingLight])
    await click('ha-control-light.living_room-toggle')
    expectService(ha, 'light', 'turn_off', 'light.living_room')
    expect(ha.getStates).toHaveBeenCalledTimes(2)
  })

  it('操作 pending 时按钮禁用，重复点击不会重复 callService', async () => {
    const pendingAction = deferred<{ ok: boolean }>()
    const { ha } = await mount({
      getStates: vi.fn(async () => [livingLight]),
      callService: vi.fn(() => pendingAction.promise),
    })
    const button = byId<HTMLButtonElement>('ha-control-light.living_room-toggle')
    expect(button).not.toBeNull()

    await act(async () => {
      button!.click()
      await tick()
    })
    expect(button!.disabled).toBe(true)
    button!.click()
    await settle()
    expect(ha.callService).toHaveBeenCalledTimes(1)
    await actAndSettle(() => pendingAction.resolve({ ok: true }))
  })

  it('窗帘位置和空调温度/模式调用正确参数', async () => {
    const { ha } = await mount([
      state('cover.bedroom_curtain', 'open', { friendly_name: '卧室窗帘', current_position: 50 }),
      state('climate.living_room', 'heat', {
        friendly_name: '客厅空调',
        temperature: 22,
        current_temperature: 28,
        target_temp_step: 0.5,
        hvac_modes: ['off', 'heat', 'cool'],
      }),
    ])
    expectText(['当前温度 28°C', '设定温度 22°C'], [], byId('ha-device-climate.living_room'))

    await click('ha-control-cover.bedroom_curtain-position-up')
    expectService(ha, 'cover', 'set_cover_position', 'cover.bedroom_curtain', { position: 60 })
    await click('ha-control-climate.living_room-temp-up')
    expectService(ha, 'climate', 'set_temperature', 'climate.living_room', { temperature: 22.5 })
    await click('ha-control-climate.living_room-mode-cool')
    expectService(ha, 'climate', 'set_hvac_mode', 'climate.living_room', { hvac_mode: 'cool' })
  })

  it('操作失败就地显示错误，不刷新出假状态', async () => {
    const { ha } = await mount({
      getStates: vi.fn(async () => [livingLight]),
      callService: async () => ({ ok: false, error: '设备离线' }),
    })
    await click('ha-control-light.living_room-toggle')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('设备离线')
    expect(ha.getStates).toHaveBeenCalledTimes(1)
    expectText(['开'], [], byId('ha-device-light.living_room'))
  })

  it('非白名单实体没有控制按钮', async () => {
    await mount([livingLight, temperatureSensor])
    expectIds([], ['ha-control-sensor.temperature-toggle'])
    const controlIds = testIds('ha-control-')
    expect(controlIds).not.toContain('ha-control-sensor.temperature-toggle')
    expect(controlIds).toContain('ha-control-light.living_room-toggle')
  })

  it('旧客户端的桥缺少方法时，提供打开客户端深链', async () => {
    const { ha } = installBridge({ getStates: async () => [livingLight] })
    delete (ha as Partial<typeof ha>).callService
    expect(getDesktopHa()).toBeNull()
    await render()
    expect(container.querySelector('a[href="fanmeng://open/smart-home"]')?.textContent).toContain(
      '打开客户端',
    )
    expectText([], ['客厅灯'])
    expect(ha.available).not.toHaveBeenCalled()
  })

  it('桌面桥探测抛错时显示桌面端提示', async () => {
    await mount({
      available: async () => {
        throw new Error('bridge unavailable')
      },
    })
    expectText(['此功能需在桌面客户端使用'])
  })

  it('已配置但 getStates 抛错：明确错误态 + 去设置，不伪造数据', async () => {
    await mount({
      getStates: async () => {
        throw new Error('unauthorized')
      },
    })
    expectText(['无法读取 Home Assistant 数据'], ['此功能需在桌面客户端使用'])
    expectIds(['ha-open-settings'])
    const reason = '无法读取 Home Assistant 实体状态，请检查连接或令牌。'
    expect(container.textContent!.split(reason).length - 1).toBe(1)
  })

  it('错误态的「重试」会重新拉取 states 并恢复实时视图', async () => {
    const { ha } = await mount({ getStates: statesSeq(new Error('unauthorized'), [livingLight]) })
    expectText(['无法读取 Home Assistant 数据'])
    await click('ha-retry')
    expect(ha.getStates).toHaveBeenCalledTimes(2)
    expectText(['客厅灯'], ['无法读取 Home Assistant 数据'])
  })

  it('读数 / 需要处理超出上限时提示还有多少', async () => {
    const readings = Array.from({ length: 10 }, (_, i) =>
      temp(`sensor.temp_${i}`, '20', `温度${i}`),
    )
    await mount([...readings, ...bulk(22, 'light.off_', 'unavailable', '离线灯')])
    expect(testIds('ha-reading-')).toHaveLength(8)
    expect(testIds('ha-attention-')).toHaveLength(20)
    expectText(['还有 2 个读数未显示。', '还有 2 个未列出。'])
  })

  it('置顶按 baseUrl 隔离', async () => {
    const { ha } = await mount([livingLight])
    await click('ha-pin-light.living_room')
    expect(byId('ha-pin-light.living_room')?.getAttribute('aria-label')).toBe('取消置顶 客厅灯')
    expect(window.localStorage.getItem('fmkj:ha:pins:http://homeassistant.local:8123')).toContain(
      'light.living_room',
    )

    ha.status.mockResolvedValue({ ...HA_CONFIGURED_STATUS, baseUrl: 'http://other.local:8123' })
    await click('ha-refresh')
    expect(byId('ha-pin-light.living_room')?.getAttribute('aria-label')).toBe('置顶 客厅灯')
    expect(window.localStorage.getItem('fmkj:ha:pins:http://other.local:8123')).toBeNull()
  })
})

describe('SmartHomeClient 旗舰重构交互与 KPI (#599)', () => {
  it('4 项 KPI 正确计算环境温湿度均值与在线健康率，无温湿度时显示 —', async () => {
    await mount([
      livingLight,
      offlineLight,
      temp('sensor.living_t', '24.8', '客厅温度'),
      temp('sensor.bed_t', '24.4', '卧室温度'),
      hum('sensor.living_h', '52', '客厅湿度'),
      hum('sensor.bed_h', '54', '卧室湿度'),
    ])
    expectText(['24.6°C · 53%'], [], byId('ha-stat-sensors'))
    expectText(['83%', '5/6 在线'], [], byId('ha-stat-health'))
    expectIds(['ha-jump-attention'])
  })

  it('无温湿度传感器时环境气候 KPI 显示 —，且零离线时展示运行平稳', async () => {
    await mount([livingLight])
    expectText(['—'], [], byId('ha-stat-sensors'))
    expectText(['运行平稳'], [], byId('ha-stat-offline'))
    expectIds([], ['ha-jump-attention'])
  })

  it('灯光带 brightness 时显示百分比并支持调光步进（严格读回，无乐观更新）', async () => {
    const dim = (brightness: number) =>
      state('light.living_dim', 'on', {
        friendly_name: '客厅无主灯',
        area_name: '客厅',
        brightness,
      })
    const { ha } = await mount({ getStates: statesSeq([dim(204)], [dim(166)]) })

    expectText(['80%'], [], byId('ha-device-light.living_dim'))
    await click('ha-control-light.living_dim-brightness-down')
    expectService(ha, 'light', 'turn_on', 'light.living_dim', { brightness: 166 })
    expect(ha.getStates).toHaveBeenCalledTimes(2)
    expectText(['65%'], [], byId('ha-device-light.living_dim'))
  })

  it('点击灯磁贴上半区也可一键切换开关', async () => {
    const { ha } = await mount([livingLight])
    await click('ha-tile-hit-light.living_room')
    expectService(ha, 'light', 'turn_off', 'light.living_room')
  })

  it('品类分段芯片可一键筛选品类并显示实时开启计数', async () => {
    await mount([
      livingLight,
      state('light.dining', 'off', { friendly_name: '餐厅灯' }),
      state('climate.living_ac', 'cool', {
        friendly_name: '客厅空调',
        current_temperature: 25,
        temperature: 23,
      }),
      state('switch.fresh_air', 'on', { friendly_name: '新风开关' }),
    ])
    expectText(['照明', '1/2'], [], byId('ha-filter-light'))

    await click('ha-filter-climate')
    expectIds(
      ['ha-device-climate.living_ac'],
      ['ha-device-light.living_room', 'ha-device-switch.fresh_air'],
    )

    await click('ha-filter-all')
    expectIds(['ha-device-light.living_room', 'ha-device-switch.fresh_air'])
  })

  it('星标置顶后在顶部独立渲染「常用速控」横排，可取消置顶', async () => {
    await mount([livingLight])
    expectIds([], ['ha-pinned-section'])
    await click('ha-pin-light.living_room')
    expectIds(['ha-pinned-section', 'ha-pinned-card-light.living_room'])
    expect(testIds('ha-device-')).toHaveLength(1)
    await click('ha-pinned-unpin-light.living_room')
    expectIds([], ['ha-pinned-section'])
  })

  it('空调磁贴电源按钮调用 turn_off / turn_on', async () => {
    const { ha } = await mount([
      state('climate.master_ac', 'cool', {
        friendly_name: '主卧空调',
        current_temperature: 24,
        temperature: 23,
      }),
    ])
    await click('ha-control-climate.master_ac-power')
    expectService(ha, 'climate', 'turn_off', 'climate.master_ac')
  })

  it('桌面未配置与无桥引导态提供 3 步指引与明确示意角标，不伪造真实设备', async () => {
    await mount({ status: async () => UNCONFIGURED })
    expectText([
      '打开客户端设置',
      '填入局域网地址与长效令牌',
      '自动同步全屋实时设备',
      '示意 · 接入后自动呈现真实设备',
    ])
    expect(testIds('ha-device-')).toHaveLength(0)
  })

  it('异常列表支持折叠与展开', async () => {
    await mount([livingLight, offlineLight])
    expectIds(['ha-attention-light.broken'])
    await click('ha-toggle-attention')
    expectIds([], ['ha-attention-light.broken'])
    await click('ha-toggle-attention')
    expectIds(['ha-attention-light.broken'])
  })
})

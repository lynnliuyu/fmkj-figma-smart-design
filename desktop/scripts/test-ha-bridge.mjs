// HA 主进程桥测试：不启动 Electron，用假的 ipcMain/tokenStore/client 验证
// 来源校验、服务白名单、实体白名单，以及返回值不含令牌。
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const { ALLOWED_SERVICES_BY_DOMAIN, createHaBridge } = require('../src/ha/bridge.js')

const TOKEN = 'super-secret-token'

function harness(options = {}) {
  const handlers = new Map()
  const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) }

  const tokenStore = {
    config: options.config || null,
    isEncryptionAvailable: () => options.encryptionAvailable !== false,
    isSecureStorageAvailable: () => options.encryptionAvailable !== false && options.secureStorageAvailable !== false,
    load() {
      return this.config
    },
    save(value) {
      if (options.failSave) throw new Error('disk full')
      this.config = { ...value }
    },
    clear() {
      this.config = null
    },
  }

  const calls = []
  const apiCalls = []
  const discoverCalls = []
  const statesResult = options.statesResult || {
    ok: true,
    data: [
      {
        entity_id: 'light.kitchen',
        state: 'on',
        attributes: { brightness: 180 },
        last_changed: '2026-01-01T00:00:00.000Z',
        ignored: 'drop me',
      },
    ],
  }
  const apiResult = options.apiResult || { ok: true, data: { version: '2024.10.2' } }

  const clientFactory = (config) => ({
    getApi: async () => {
      apiCalls.push(config)
      return apiResult
    },
    getStates: async () => statesResult,
    callService: async (input) => {
      calls.push({ config, input })
      return options.serviceResult || { ok: true }
    },
  })

  createHaBridge({
    ipcMain,
    fromTrusted: (event) => Boolean(event && event.trusted),
    fromLocal: (event) => Boolean(event && event.local),
    tokenStore,
    clientFactory,
    discover: async (opts) => {
      discoverCalls.push(opts)
      return options.devices || [{ name: 'Home', baseUrl: 'http://192.168.1.50:8123' }]
    },
  })

  const invoke = (channel, event = { trusted: true, local: true }, ...args) => {
    const handler = handlers.get(channel)
    assert.ok(handler, `没有注册 ${channel}`)
    return handler(event, ...args)
  }

  return { apiCalls, calls, discoverCalls, handlers, invoke, tokenStore }
}

test('configure/status 的返回值都不含令牌', async () => {
  const h = harness()

  const configured = await h.invoke('ha:configure', { local: true }, { baseUrl: 'http://ha.local:8123', token: TOKEN })
  assert.deepEqual(configured, { ok: true })
  assert.ok(!JSON.stringify(configured).includes(TOKEN))

  const status = await h.invoke('ha:status')
  assert.deepEqual(status, { configured: true, baseUrl: 'http://ha.local:8123', connected: true, version: '2024.10.2' })
  assert.ok(!JSON.stringify(status).includes(TOKEN), 'status 不能带出令牌')

  const states = await h.invoke('ha:get-states')
  assert.ok(!JSON.stringify(states).includes(TOKEN))
})

test('未配置时 status 返回 configured=false，getStates 返回空数组', async () => {
  const h = harness()
  assert.deepEqual(await h.invoke('ha:status'), { configured: false, baseUrl: null, connected: false })
  assert.deepEqual(await h.invoke('ha:get-states'), [])
  assert.equal(h.calls.length, 0)
})

test('连接失败时 status 暴露 error，但不暴露令牌', async () => {
  const h = harness({
    config: { baseUrl: 'http://ha.local:8123', token: TOKEN },
    apiResult: { ok: false, error: '无法连接到 Home Assistant，请检查地址和网络' },
  })
  const status = await h.invoke('ha:status')
  assert.equal(status.configured, true)
  assert.equal(status.connected, false)
  assert.match(status.error, /无法连接/)
  assert.ok(!JSON.stringify(status).includes(TOKEN))
})

test('来源校验：数据类拒绝非信任来源，设置类拒绝非本地页面', async () => {
  const h = harness({ config: { baseUrl: 'http://ha.local:8123', token: TOKEN } })

  await assert.rejects(async () => h.invoke('ha:status', { trusted: false, local: true }), /FORBIDDEN/)
  await assert.rejects(async () => h.invoke('ha:get-states', { trusted: false, local: true }), /FORBIDDEN/)
  await assert.rejects(async () => h.invoke('ha:call-service', { trusted: false, local: true }, {}), /FORBIDDEN/)

  await assert.rejects(async () => h.invoke('ha:configure', { trusted: true, local: false }, {}), /FORBIDDEN/)
  await assert.rejects(async () => h.invoke('ha:test', { trusted: true, local: false }, {}), /FORBIDDEN/)
  await assert.rejects(async () => h.invoke('ha:clear', { trusted: true, local: false }), /FORBIDDEN/)
  await assert.rejects(async () => h.invoke('ha:discover', { trusted: true, local: false }), /FORBIDDEN/)
})

test('ha:test：测试新地址/令牌不覆写已保存配置；更换地址且令牌留空时严禁把旧令牌发给新地址', async () => {
  const h = harness({ config: { baseUrl: 'http://saved.local:8123', token: TOKEN } })
  await h.invoke('ha:get-states')

  // 1) 更换地址但令牌留空 → 必须拒绝，绝不能把旧 TOKEN 发往新地址
  const crossOriginLeak = await h.invoke(
    'ha:test',
    { local: true },
    { baseUrl: 'http://attacker.local:8123', token: '' },
  )
  assert.equal(crossOriginLeak.ok, false)
  assert.match(crossOriginLeak.error, /更换.*地址.*令牌/)
  assert.equal(h.apiCalls.length, 0, '更换地址未填新令牌时不得发起任何探测请求')

  // 2) 同源留空令牌 → 允许复用已保存令牌测试
  const sameOriginOk = await h.invoke(
    'ha:test',
    { local: true },
    { baseUrl: 'http://saved.local:8123/', token: '' },
  )
  assert.equal(sameOriginOk.ok, true)
  assert.equal(h.apiCalls.length, 1)
  assert.deepEqual(h.apiCalls[0], { baseUrl: 'http://saved.local:8123', token: TOKEN })

  // 3) 更换地址且提供新令牌 → 使用新令牌探测，且不覆写已保存配置
  const okRes = await h.invoke(
    'ha:test',
    { local: true },
    { baseUrl: 'http://candidate.local:8123', token: 'candidate-token-xyz' },
  )
  assert.deepEqual(okRes, {
    ok: true,
    baseUrl: 'http://candidate.local:8123',
    connected: true,
    version: '2024.10.2',
  })
  assert.deepEqual(h.apiCalls[1], { baseUrl: 'http://candidate.local:8123', token: 'candidate-token-xyz' })
  assert.ok(!JSON.stringify(okRes).includes('candidate-token-xyz'))
  assert.ok(!JSON.stringify(okRes).includes(TOKEN))
  // 已保存配置未被覆写，且 lastEntities 未被清空
  assert.deepEqual(h.tokenStore.config, { baseUrl: 'http://saved.local:8123', token: TOKEN })
  const stillAllowed = await h.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'turn_on',
    entityId: 'light.kitchen',
  })
  assert.deepEqual(stillAllowed, { ok: true })
})

test('configure：地址/令牌格式校验、加密不可用、写入失败都返回 ok=false', async () => {
  const invalidUrl = harness()
  assert.equal((await invalidUrl.invoke('ha:configure', { local: true }, { baseUrl: 'ftp://x', token: TOKEN })).ok, false)

  const noToken = harness()
  const missing = await noToken.invoke('ha:configure', { local: true }, { baseUrl: 'http://ha.local:8123' })
  assert.equal(missing.ok, false)
  assert.match(missing.error, /令牌/)

  const noStorage = harness({ encryptionAvailable: false })
  const refused = await noStorage.invoke('ha:configure', { local: true }, { baseUrl: 'http://ha.local:8123', token: TOKEN })
  assert.equal(refused.ok, false)
  assert.match(refused.error, /密钥环/)
  assert.equal(noStorage.tokenStore.config, null)

  // Linux basic_text：Electron 报 available，但后端是硬编码密钥，也必须拒绝。
  const weakBackend = harness({ secureStorageAvailable: false })
  const weak = await weakBackend.invoke('ha:configure', { local: true }, { baseUrl: 'http://ha.local:8123', token: TOKEN })
  assert.equal(weak.ok, false)
  assert.match(weak.error, /密钥环/)
  assert.equal(weakBackend.tokenStore.config, null)

  const saveFails = harness({ failSave: true })
  const failed = await saveFails.invoke('ha:configure', { local: true }, { baseUrl: 'http://ha.local:8123', token: TOKEN })
  assert.equal(failed.ok, false)
})

test('configure：仅严格同源允许令牌留空复用，更换地址留空令牌必须拒绝', async () => {
  const h = harness({ config: { baseUrl: 'http://old.local:8123', token: TOKEN } })

  // 更换地址但令牌留空 → 拒绝，防止把旧令牌静默绑定到新主机
  const crossOrigin = await h.invoke('ha:configure', { local: true }, { baseUrl: 'http://new.local:8123', token: '' })
  assert.equal(crossOrigin.ok, false)
  assert.match(crossOrigin.error, /更换.*地址.*令牌/)
  assert.deepEqual(h.tokenStore.config, { baseUrl: 'http://old.local:8123', token: TOKEN })

  // 同源留空令牌 → 允许沿用原令牌
  const sameOrigin = await h.invoke('ha:configure', { local: true }, { baseUrl: 'http://old.local:8123/', token: '' })
  assert.deepEqual(sameOrigin, { ok: true })
  assert.deepEqual(h.tokenStore.config, { baseUrl: 'http://old.local:8123', token: TOKEN })

  // 更换地址并提供新令牌 → 允许更新
  const withNewToken = await h.invoke(
    'ha:configure',
    { local: true },
    { baseUrl: 'http://new.local:8123', token: 'fresh-token-123' },
  )
  assert.deepEqual(withNewToken, { ok: true })
  assert.deepEqual(h.tokenStore.config, { baseUrl: 'http://new.local:8123', token: 'fresh-token-123' })
})

test('getStates 映射字段，未知字段不在返回值里', async () => {
  const h = harness({ config: { baseUrl: 'http://ha.local:8123', token: TOKEN } })
  const states = await h.invoke('ha:get-states')
  assert.deepEqual(states, [
    {
      entityId: 'light.kitchen',
      state: 'on',
      attributes: { brightness: 180 },
      lastChanged: '2026-01-01T00:00:00.000Z',
    },
  ])
})

test('callService：白名单拒绝任意 domain/service', async () => {
  const h = harness({ config: { baseUrl: 'http://ha.local:8123', token: TOKEN } })
  await h.invoke('ha:get-states')

  const badDomain = await h.invoke('ha:call-service', undefined, {
    domain: 'automation',
    service: 'turn_on',
    entityId: 'light.kitchen',
  })
  assert.equal(badDomain.ok, false)

  const badService = await h.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'restart',
    entityId: 'light.kitchen',
  })
  assert.equal(badService.ok, false)

  // 原型链污染防御
  const protoDomain = await h.invoke('ha:call-service', undefined, {
    domain: '__proto__',
    service: 'toString',
    entityId: '__proto__.x',
  })
  assert.equal(protoDomain.ok, false)
  assert.equal(h.calls.length, 0, '白名单拒绝的请求不能到达客户端')
})

test('D7 callService：强制分域一对一白名单 + entityId 前缀与 domain 一致校验', async () => {
  assert.ok(ALLOWED_SERVICES_BY_DOMAIN.light.has('turn_on'))
  assert.ok(ALLOWED_SERVICES_BY_DOMAIN.cover.has('open_cover'))
  assert.ok(ALLOWED_SERVICES_BY_DOMAIN.cover.has('close_cover'))
  assert.ok(ALLOWED_SERVICES_BY_DOMAIN.cover.has('stop_cover'))
  assert.ok(ALLOWED_SERVICES_BY_DOMAIN.cover.has('set_cover_position'))
  assert.ok(ALLOWED_SERVICES_BY_DOMAIN.climate.has('set_temperature'))
  assert.ok(ALLOWED_SERVICES_BY_DOMAIN.climate.has('set_hvac_mode'))

  const h = harness({
    config: { baseUrl: 'http://ha.local:8123', token: TOKEN },
    statesResult: {
      ok: true,
      data: [
        { entity_id: 'light.kitchen', state: 'on', attributes: {}, last_changed: '2026-01-01T00:00:00Z' },
        { entity_id: 'switch.socket_1', state: 'off', attributes: {}, last_changed: '2026-01-01T00:00:00Z' },
        { entity_id: 'cover.living_curtain', state: 'open', attributes: {}, last_changed: '2026-01-01T00:00:00Z' },
        { entity_id: 'climate.ac_1', state: 'cool', attributes: {}, last_changed: '2026-01-01T00:00:00Z' },
      ],
    },
  })
  await h.invoke('ha:get-states')

  // 1) 跨类伪造：domain 与 entityId 前缀不一致必须拒绝
  const forgedEntity = await h.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'turn_on',
    entityId: 'climate.ac_1',
  })
  assert.equal(forgedEntity.ok, false)
  assert.match(forgedEntity.error, /不匹配/)

  const forgedCoverToSwitch = await h.invoke('ha:call-service', undefined, {
    domain: 'switch',
    service: 'turn_off',
    entityId: 'cover.living_curtain',
  })
  assert.equal(forgedCoverToSwitch.ok, false)

  // 2) 跨域服务伪造：light 调 set_temperature / set_cover_position，climate 调 set_cover_position / toggle
  const lightTemp = await h.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'set_temperature',
    entityId: 'light.kitchen',
  })
  assert.equal(lightTemp.ok, false)

  const switchCover = await h.invoke('ha:call-service', undefined, {
    domain: 'switch',
    service: 'set_cover_position',
    entityId: 'switch.socket_1',
  })
  assert.equal(switchCover.ok, false)

  const coverTemp = await h.invoke('ha:call-service', undefined, {
    domain: 'cover',
    service: 'set_temperature',
    entityId: 'cover.living_curtain',
  })
  assert.equal(coverTemp.ok, false)

  const climateCover = await h.invoke('ha:call-service', undefined, {
    domain: 'climate',
    service: 'open_cover',
    entityId: 'climate.ac_1',
  })
  assert.equal(climateCover.ok, false)

  const climateToggle = await h.invoke('ha:call-service', undefined, {
    domain: 'climate',
    service: 'toggle',
    entityId: 'climate.ac_1',
  })
  assert.equal(climateToggle.ok, false)

  assert.equal(h.calls.length, 0, '任何跨域/跨类伪造请求不得到达 HA 客户端')

  // 3) 各域合法调用全部放行
  assert.deepEqual(
    await h.invoke('ha:call-service', undefined, { domain: 'light', service: 'toggle', entityId: 'light.kitchen' }),
    { ok: true },
  )
  assert.deepEqual(
    await h.invoke('ha:call-service', undefined, { domain: 'switch', service: 'turn_on', entityId: 'switch.socket_1' }),
    { ok: true },
  )
  assert.deepEqual(
    await h.invoke('ha:call-service', undefined, {
      domain: 'cover',
      service: 'open_cover',
      entityId: 'cover.living_curtain',
    }),
    { ok: true },
  )
  assert.deepEqual(
    await h.invoke('ha:call-service', undefined, {
      domain: 'cover',
      service: 'set_cover_position',
      entityId: 'cover.living_curtain',
      data: { position: 60 },
    }),
    { ok: true },
  )
  assert.deepEqual(
    await h.invoke('ha:call-service', undefined, {
      domain: 'climate',
      service: 'set_temperature',
      entityId: 'climate.ac_1',
      data: { temperature: 24 },
    }),
    { ok: true },
  )
  assert.deepEqual(
    await h.invoke('ha:call-service', undefined, {
      domain: 'climate',
      service: 'set_hvac_mode',
      entityId: 'climate.ac_1',
      data: { hvac_mode: 'cool' },
    }),
    { ok: true },
  )
  assert.equal(h.calls.length, 6)
})

test('callService：实体必须出现在最近一次 getStates 结果里', async () => {
  const h = harness({ config: { baseUrl: 'http://ha.local:8123', token: TOKEN } })

  const beforeStates = await h.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'turn_on',
    entityId: 'light.kitchen',
  })
  assert.equal(beforeStates.ok, false)

  await h.invoke('ha:get-states')

  const unknown = await h.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'turn_on',
    entityId: 'light.bedroom',
  })
  assert.equal(unknown.ok, false)

  const allowed = await h.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'turn_on',
    entityId: 'light.kitchen',
    data: {
      brightness: 80,
      entity_id: 'light.evil',
      area_id: 'area.evil',
      AREA_ID: 'AREA.EVIL',
      device_id: 'device.evil',
      floor_id: 'floor.evil',
      label_id: 'label.evil',
      Exclude: ['light.evil'],
    },
  })
  assert.deepEqual(allowed, { ok: true })
  assert.equal(h.calls.length, 1)
  assert.deepEqual(h.calls[0].input, {
    domain: 'light',
    service: 'turn_on',
    entityId: 'light.kitchen',
    data: { brightness: 80 },
  })
})

test('getStates 读取失败时 reject（不能伪装成空列表）', async () => {
  const config = { baseUrl: 'http://ha.local:8123', token: TOKEN }

  const http500 = harness({ config, statesResult: { ok: false, error: 'Home Assistant 返回 HTTP 500' } })
  await assert.rejects(async () => http500.invoke('ha:get-states'), /HTTP 500/)
  const after500 = await http500.invoke('ha:call-service', undefined, {
    domain: 'light',
    service: 'toggle',
    entityId: 'light.kitchen',
  })
  assert.equal(after500.ok, false)

  const timeout = harness({ config, statesResult: { ok: false, error: '连接超时，请检查地址和网络' } })
  await assert.rejects(async () => timeout.invoke('ha:get-states'), /超时/)

  const badShape = harness({ config, statesResult: { ok: true, data: 'not-an-array' } })
  await assert.rejects(async () => badShape.invoke('ha:get-states'), /格式不正确/)
})

test('getStates 成功但 0 个实体时返回空数组', async () => {
  const h = harness({
    config: { baseUrl: 'http://ha.local:8123', token: TOKEN },
    statesResult: { ok: true, data: [] },
  })
  assert.deepEqual(await h.invoke('ha:get-states'), [])
})

test('clear 清除配置后 status 回到未配置', async () => {
  const h = harness({ config: { baseUrl: 'http://ha.local:8123', token: TOKEN } })
  assert.deepEqual(await h.invoke('ha:clear', { local: true }), { ok: true })
  assert.deepEqual(await h.invoke('ha:status'), { configured: false, baseUrl: null, connected: false })
})

test('discover：本地页面可调用，超时被限制在 250ms–15s', async () => {
  const h = harness({ devices: [{ name: '客厅', baseUrl: 'http://192.168.1.50:8123' }] })

  const devices = await h.invoke('ha:discover', { local: true }, { timeoutMs: 99999 })
  assert.deepEqual(devices, [{ name: '客厅', baseUrl: 'http://192.168.1.50:8123' }])
  assert.equal(h.discoverCalls[0].timeoutMs, 15000)

  await h.invoke('ha:discover', { local: true }, { timeoutMs: 1 })
  assert.equal(h.discoverCalls[1].timeoutMs, 250)

  await h.invoke('ha:discover', { local: true })
  assert.equal(h.discoverCalls[2].timeoutMs, 3000)
})

test('discover 内部异常时返回空数组而不是抛错', async () => {
  const handlers = new Map()
  createHaBridge({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    fromTrusted: () => true,
    fromLocal: () => true,
    tokenStore: { load: () => null, isEncryptionAvailable: () => true },
    discover: async () => {
      throw new Error('network down')
    },
  })
  const result = await handlers.get('ha:discover')({ local: true }, {})
  assert.deepEqual(result, [])
})

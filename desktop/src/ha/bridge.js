'use strict'

// 主进程 HA 桥：IPC 来源校验 + 服务/实体白名单 + 令牌不出主进程。
//
// 依赖注入是为了让 scripts/test-ha-bridge.mjs 不启动 Electron 也能跑：
// ipcMain、tokenStore、clientFactory、discover 都可以由调用方传入。

const { createHaClient, normalizeHaBaseUrl } = require('./client')
const { discover: defaultDiscover } = require('./discovery')

// 提案 §3 + D7 安全加锁：按设备域一对一限制允许调用的服务白名单，
// 拒绝跨类伪造（如 domain='light' 调 set_temperature 或 entityId='climate.ac_1'）。
// 注：cover 同时兼容前端已有的 turn_on/turn_off 及 HA 标准 open_cover/close_cover/stop_cover/set_cover_position。
const ALLOWED_SERVICES_BY_DOMAIN = Object.freeze({
  light: new Set(['turn_on', 'turn_off', 'toggle']),
  switch: new Set(['turn_on', 'turn_off', 'toggle']),
  cover: new Set(['open_cover', 'close_cover', 'stop_cover', 'set_cover_position', 'turn_on', 'turn_off', 'toggle']),
  climate: new Set(['turn_on', 'turn_off', 'set_temperature', 'set_hvac_mode']),
})
const ALLOWED_DOMAINS = new Set(Object.keys(ALLOWED_SERVICES_BY_DOMAIN))
const ALLOWED_SERVICES = new Set(Object.values(ALLOWED_SERVICES_BY_DOMAIN).flatMap((services) => [...services]))

function sanitizeData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
  try {
    const parsed = JSON.parse(JSON.stringify(data))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    // 只允许调用用户点选的那个实体：目标选择类字段一律剔除（大小写变体一起）。
    const blocked = new Set(['entity_id', 'area_id', 'device_id', 'floor_id', 'label_id', 'exclude'])
    for (const key of Object.keys(parsed)) {
      if (blocked.has(key.toLowerCase())) delete parsed[key]
    }
    return parsed
  } catch {
    return {}
  }
}

function createHaBridge({ ipcMain, fromTrusted, fromLocal, tokenStore, clientFactory = createHaClient, discover = defaultDiscover } = {}) {
  if (!ipcMain || typeof ipcMain.handle !== 'function') throw new Error('IPC_MAIN_REQUIRED')
  if (typeof fromTrusted !== 'function' || typeof fromLocal !== 'function') throw new Error('GUARDS_REQUIRED')
  if (!tokenStore || typeof tokenStore.load !== 'function') throw new Error('TOKEN_STORE_REQUIRED')

  // 最近一次成功 getStates 返回的实体；callService 只认这个集合。
  const lastEntities = new Set()

  // 与 main.js 相同的来源校验模式：顶层框架 URL 不合法就直接抛 FORBIDDEN。
  const guard = (check, handler) => (event, ...args) => {
    if (!check(event)) throw new Error('FORBIDDEN')
    return handler(event, ...args)
  }

  const loadConfig = () => tokenStore.load()
  const clientFor = (config) => clientFactory({ baseUrl: config.baseUrl, token: config.token })

  ipcMain.handle(
    'ha:status',
    guard(fromTrusted, async () => {
      const config = loadConfig()
      if (!config) return { configured: false, baseUrl: null, connected: false }

      const result = await clientFor(config).getApi()
      if (!result.ok) {
        return { configured: true, baseUrl: config.baseUrl, connected: false, error: result.error }
      }
      const version = result.data && result.data.version
      return {
        configured: true,
        baseUrl: config.baseUrl,
        connected: true,
        ...(version ? { version: String(version) } : {}),
      }
    }),
  )

  ipcMain.handle(
    'ha:discover',
    guard(fromLocal, async (_event, options) => {
      const requested = options && Number(options.timeoutMs)
      const timeoutMs = Number.isFinite(requested) ? Math.min(Math.max(requested, 250), 15000) : 3000
      try {
        const found = await discover({ timeoutMs })
        return Array.isArray(found) ? found : []
      } catch {
        return []
      }
    }),
  )

  ipcMain.handle(
    'ha:test',
    guard(fromLocal, async (_event, input) => {
      const value = input && typeof input === 'object' ? input : {}
      const existing = loadConfig()
      const existingOrigin = existing ? normalizeHaBaseUrl(existing.baseUrl) : null
      const typedUrl = typeof value.baseUrl === 'string' ? value.baseUrl.trim() : ''
      const baseUrl = typedUrl ? normalizeHaBaseUrl(typedUrl) : existingOrigin
      if (!baseUrl) {
        return { ok: false, connected: false, error: '请输入有效的地址，例如 http://homeassistant.local:8123' }
      }

      const typedToken = typeof value.token === 'string' ? value.token.trim() : ''
      const sameSavedOrigin = Boolean(existingOrigin && baseUrl === existingOrigin)
      // 安全红线：仅严格同源才允许留空复用已保存令牌，切换地址必须重新输入令牌，防止把旧令牌发往新主机。
      if (!typedToken && existing && !sameSavedOrigin) {
        return { ok: false, baseUrl, connected: false, error: '更换 Home Assistant 地址后请重新填写长期访问令牌' }
      }
      const token = typedToken || (sameSavedOrigin ? existing.token : '')
      if (!token) return { ok: false, baseUrl, connected: false, error: '请填写 Home Assistant 长期访问令牌' }

      // 只探测连通性，绝不写入 tokenStore，也不清空已保存配置的 lastEntities。
      const result = await clientFactory({ baseUrl, token }).getApi()
      if (!result || !result.ok) {
        return { ok: false, baseUrl, connected: false, error: (result && result.error) || '无法连接到 Home Assistant' }
      }
      const version = result.data && result.data.version
      return {
        ok: true,
        baseUrl,
        connected: true,
        ...(version ? { version: String(version) } : {}),
      }
    }),
  )

  ipcMain.handle(
    'ha:configure',
    guard(fromLocal, async (_event, input) => {
      const value = input && typeof input === 'object' ? input : {}
      const baseUrl = normalizeHaBaseUrl(value.baseUrl)
      if (!baseUrl) return { ok: false, error: '请输入有效的地址，例如 http://homeassistant.local:8123' }

      const existing = loadConfig()
      const existingOrigin = existing ? normalizeHaBaseUrl(existing.baseUrl) : null
      const typedToken = typeof value.token === 'string' ? value.token.trim() : ''
      const sameSavedOrigin = Boolean(existingOrigin && baseUrl === existingOrigin)
      // 与 ha:test 保持一致：仅严格同源时允许留空沿用旧令牌，更换地址必须提供新令牌。
      if (!typedToken && existing && !sameSavedOrigin) {
        return { ok: false, error: '更换 Home Assistant 地址后请重新填写长期访问令牌' }
      }
      const token = typedToken || (sameSavedOrigin ? existing.token : '')
      if (!token) return { ok: false, error: '请填写 Home Assistant 长期访问令牌' }

      // basic_text 后端虽然 isEncryptionAvailable() 为 true，但用的是硬编码密钥，
      // 等同于弱加密；必须和「完全不可用」一样拒绝保存。
      const secureStorage =
        typeof tokenStore.isSecureStorageAvailable === 'function'
          ? tokenStore.isSecureStorageAvailable()
          : tokenStore.isEncryptionAvailable()
      if (!secureStorage) {
        return { ok: false, error: '系统密钥环不可用，无法安全保存令牌（Linux 请安装并解锁 gnome-keyring 或 KWallet）' }
      }

      try {
        tokenStore.save({ baseUrl, token })
      } catch {
        return { ok: false, error: '保存配对信息失败' }
      }

      // 地址变了以后，旧实体集合不能继续用于新实例。
      lastEntities.clear()
      return { ok: true }
    }),
  )

  ipcMain.handle(
    'ha:clear',
    guard(fromLocal, () => {
      lastEntities.clear()
      try {
        tokenStore.clear()
      } catch {
        return { ok: false, error: '清除配对信息失败' }
      }
      return { ok: true }
    }),
  )

  ipcMain.handle(
    'ha:get-states',
    guard(fromTrusted, async () => {
      const config = loadConfig()
      // 未配置按契约返回空数组；读取失败必须 reject，让调用方走错误视图，
      // 不能用 [] 伪装成「已连接但没有实体」。
      if (!config) return []

      const result = await clientFor(config).getStates()
      if (!result || !result.ok) throw new Error((result && result.error) || '读取实体失败')
      if (!Array.isArray(result.data)) throw new Error('Home Assistant 返回的实体列表格式不正确')

      lastEntities.clear()
      const states = []
      for (const item of result.data) {
        if (!item || typeof item.entity_id !== 'string' || !item.entity_id) continue
        lastEntities.add(item.entity_id)
        states.push({
          entityId: item.entity_id,
          state: item.state == null ? '' : String(item.state),
          attributes: item.attributes && typeof item.attributes === 'object' ? item.attributes : {},
          lastChanged: item.last_changed == null ? '' : String(item.last_changed),
        })
      }
      return states
    }),
  )

  ipcMain.handle(
    'ha:call-service',
    guard(fromTrusted, async (_event, input) => {
      const value = input && typeof input === 'object' ? input : {}
      const domain = typeof value.domain === 'string' ? value.domain : ''
      const service = typeof value.service === 'string' ? value.service : ''
      const entityId = typeof value.entityId === 'string' ? value.entityId : ''

      const allowedServices =
        ALLOWED_DOMAINS.has(domain) && Object.prototype.hasOwnProperty.call(ALLOWED_SERVICES_BY_DOMAIN, domain)
          ? ALLOWED_SERVICES_BY_DOMAIN[domain]
          : null
      if (!allowedServices || !allowedServices.has(service)) {
        return { ok: false, error: '该服务不在允许范围内' }
      }
      // 强制校验实体前缀与调用域一致，杜绝 domain='light' 控制 climate.ac_1 等跨类伪造。
      if (!entityId || !entityId.startsWith(`${domain}.`)) {
        return { ok: false, error: '实体与目标设备域不匹配' }
      }
      // 必须先成功拉过一次状态，且实体必须出现在那份结果里。
      if (!lastEntities.has(entityId)) {
        return { ok: false, error: '该实体不在最近一次读取的实体列表中' }
      }

      const config = loadConfig()
      if (!config) return { ok: false, error: '还没有配置 Home Assistant' }

      const result = await clientFor(config).callService({ domain, service, entityId, data: sanitizeData(value.data) })
      // 契约只暴露 ok/error，不透传 HA 的原始响应体。
      return result.ok ? { ok: true } : { ok: false, error: result.error || '调用服务失败' }
    }),
  )

  return { channels: ['ha:status', 'ha:discover', 'ha:test', 'ha:configure', 'ha:clear', 'ha:get-states', 'ha:call-service'] }
}

module.exports = { ALLOWED_DOMAINS, ALLOWED_SERVICES, ALLOWED_SERVICES_BY_DOMAIN, createHaBridge }

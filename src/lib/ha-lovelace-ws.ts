/**
 * Home Assistant 原生 WebSocket 协议工具（浏览器直连 & Mock 测试桩通用）。
 *
 * 🔴 安全不变量（issue #902）：
 * - 本模块绝不发送任何 `call_service` 设备控制指令；
 * - 只读拉取仅使用 `auth` + `get_states`；
 * - 一键生成仪表盘仅使用 `auth` + `lovelace/dashboards/create` + `lovelace/config/save`；
 * - 用户的 HA 长期访问令牌仅在内存/本地会话中使用，绝不发往 Eevee 服务端。
 */
import type { HaEntityState } from '@/lib/desktop-ha'
import { sanitizeLovelaceUrlPath } from '@/lib/ha-dashboard'

export type MinimalHaWebSocket = {
  readyState?: number
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onerror: ((ev: unknown) => void) | null
  onclose: ((ev: unknown) => void) | null
  send: (data: string) => void
  close: () => void
}

export type WebSocketFactory = (url: string) => MinimalHaWebSocket

const ALLOWED_WS_OUTBOUND_TYPES = new Set([
  'auth',
  'get_states',
  'lovelace/dashboards/create',
  'lovelace/config/save',
])

const ALREADY_EXISTS_RE = /already exists|already in use|url_path.*exists|unique/i

export function normalizeHaWsUrl(
  rawUrl: string,
): { ok: true; wsUrl: string; httpBaseUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim()
  if (!trimmed) return { ok: false, error: '请输入 Home Assistant 地址' }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, error: 'Home Assistant 地址格式无效' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '地址中不要包含用户名或密码' }
  }
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
    return { ok: false, error: '仅支持 http / https / ws / wss 协议' }
  }
  const httpProto = parsed.protocol === 'wss:' || parsed.protocol === 'https:' ? 'https:' : 'http:'
  const wsProto = httpProto === 'https:' ? 'wss:' : 'ws:'
  const cleanPath = parsed.pathname.replace(/\/api\/websocket\/?$/i, '').replace(/\/+$/, '')
  return {
    ok: true,
    wsUrl: `${wsProto}//${parsed.host}${cleanPath}/api/websocket`,
    httpBaseUrl: `${httpProto}//${parsed.host}${cleanPath}`,
  }
}

function sendSafeWsMessage(ws: MinimalHaWebSocket, payload: Record<string, unknown>) {
  const type = typeof payload.type === 'string' ? payload.type : ''
  if (!ALLOWED_WS_OUTBOUND_TYPES.has(type)) {
    throw new Error(`禁止发送非白名单 HA WebSocket 消息类型：${type}`)
  }
  ws.send(JSON.stringify(payload))
}

function parseWsData(data: unknown): Record<string, unknown> | null {
  try {
    const raw = typeof data === 'string' ? JSON.parse(data) : null
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function defaultCreateWebSocket(url: string): MinimalHaWebSocket {
  return new WebSocket(url) as unknown as MinimalHaWebSocket
}

async function withAuthenticatedHaWs<T>(opts: {
  baseUrl: string
  token: string
  createWebSocket?: WebSocketFactory
  timeoutMs?: number
  run: (
    request: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>,
    httpBaseUrl: string,
  ) => Promise<T>
}): Promise<T> {
  const normalized = normalizeHaWsUrl(opts.baseUrl)
  if (!normalized.ok) throw new Error(normalized.error)
  const token = opts.token.trim()
  if (!token) throw new Error('请输入 Home Assistant 长期访问令牌')

  const createSocket = opts.createWebSocket ?? defaultCreateWebSocket
  const timeoutMs = opts.timeoutMs ?? 8000
  let ws: MinimalHaWebSocket
  try {
    ws = createSocket(normalized.wsUrl)
  } catch (error) {
    const errName = error instanceof Error ? error.name : ''
    if (errName === 'SecurityError' || /mixed|insecure|security/i.test(String(error))) {
      throw new Error(
        '当前 HTTPS 页面无法直连明文 ws:// 地址，请改用 wss:// 或在 Eevee 桌面客户端中操作',
        { cause: error },
      )
    }
    throw new Error(
      error instanceof Error && error.message ? error.message : '无法建立 HA WebSocket 连接',
      { cause: error },
    )
  }

  let nextId = 1
  let closed = false
  const pending = new Map<
    number,
    { resolve: (msg: Record<string, unknown>) => void; reject: (err: Error) => void }
  >()

  let authResolve: (() => void) | null = null
  let authReject: ((err: Error) => void) | null = null
  const authReady = new Promise<void>((resolve, reject) => {
    authResolve = resolve
    authReject = reject
  })

  const rejectAll = (err: Error) => {
    if (authReject) {
      authReject(err)
      authReject = null
      authResolve = null
    }
    for (const waiter of pending.values()) waiter.reject(err)
    pending.clear()
  }

  const timer = setTimeout(() => {
    rejectAll(new Error('连接 Home Assistant WebSocket 超时'))
    try {
      ws.close()
    } catch {
      // ignore close errors
    }
  }, timeoutMs)

  ws.onmessage = (event) => {
    const msg = parseWsData(event.data)
    if (!msg) return
    const type = typeof msg.type === 'string' ? msg.type : ''

    if (type === 'auth_required') {
      try {
        sendSafeWsMessage(ws, { type: 'auth', access_token: token })
      } catch (error) {
        rejectAll(error instanceof Error ? error : new Error('发送 HA 鉴权消息失败'))
      }
      return
    }
    if (type === 'auth_ok') {
      if (authResolve) {
        authResolve()
        authResolve = null
        authReject = null
      }
      return
    }
    if (type === 'auth_invalid') {
      const detail =
        typeof msg.message === 'string' && msg.message.trim() ? msg.message.trim() : '令牌校验失败'
      rejectAll(new Error(`Home Assistant 鉴权失败：${detail}`))
      return
    }
    if (type === 'result' && typeof msg.id === 'number') {
      const waiter = pending.get(msg.id)
      if (!waiter) return
      pending.delete(msg.id)
      waiter.resolve(msg)
    }
  }

  ws.onerror = () => {
    rejectAll(new Error('无法连接 Home Assistant WebSocket，请确认地址、CORS 或 HTTPS 证书'))
  }

  ws.onclose = () => {
    if (!closed) rejectAll(new Error('Home Assistant WebSocket 连接已断开'))
  }

  const request = (payload: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const id = nextId
      nextId += 1
      pending.set(id, { resolve, reject })
      try {
        sendSafeWsMessage(ws, { ...payload, id })
      } catch (error) {
        pending.delete(id)
        reject(error instanceof Error ? error : new Error('发送 HA WebSocket 请求失败'))
      }
    })

  try {
    await authReady
    return await opts.run(request, normalized.httpBaseUrl)
  } finally {
    closed = true
    clearTimeout(timer)
    try {
      ws.close()
    } catch {
      // ignore close errors
    }
  }
}

/** 通过 WebSocket 只读拉取 HA 实体状态（`get_states`），不触发任何设备控制。 */
export async function fetchHaStatesViaWs(opts: {
  baseUrl: string
  token: string
  createWebSocket?: WebSocketFactory
  timeoutMs?: number
}): Promise<
  { ok: true; states: HaEntityState[]; httpBaseUrl: string } | { ok: false; error: string }
> {
  try {
    return await withAuthenticatedHaWs({
      ...opts,
      run: async (request, httpBaseUrl) => {
        const res = await request({ type: 'get_states' })
        if (res.success !== true || !Array.isArray(res.result)) {
          const errObj = res.error as { message?: unknown } | undefined
          const msg = typeof errObj?.message === 'string' ? errObj.message : '读取实体状态失败'
          return { ok: false as const, error: msg }
        }
        const states: HaEntityState[] = []
        for (const item of res.result) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) continue
          const rec = item as Record<string, unknown>
          const entityId = typeof rec.entity_id === 'string' ? rec.entity_id.trim() : ''
          if (!entityId) continue
          states.push({
            entityId,
            state: typeof rec.state === 'string' && rec.state.trim() ? rec.state.trim() : 'unknown',
            attributes:
              rec.attributes && typeof rec.attributes === 'object' && !Array.isArray(rec.attributes)
                ? (rec.attributes as Record<string, unknown>)
                : {},
            lastChanged: typeof rec.last_changed === 'string' ? rec.last_changed : '',
          })
        }
        return { ok: true as const, states, httpBaseUrl }
      },
    })
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error && error.message ? error.message : '连接 Home Assistant 失败',
    }
  }
}

export type PushDashboardResult =
  | { ok: true; created: boolean; urlPath: string; dashboardUrl: string }
  | { ok: false; error: string }

/**
 * 一键推送 Eevee 3D 仪表盘到 Home Assistant 左侧栏：
 * 1. `lovelace/dashboards/create`（若已存在则无缝复用并更新配置）
 * 2. `lovelace/config/save`（写入全屏 Panel 视图配置）
 * 严格零 `call_service`！
 */
export async function pushEeveeDashboardToHa(opts: {
  baseUrl: string
  token: string
  title?: string
  urlPath?: string
  icon?: string
  dashboardConfig: Record<string, unknown>
  createWebSocket?: WebSocketFactory
  timeoutMs?: number
}): Promise<PushDashboardResult> {
  const urlPath = sanitizeLovelaceUrlPath(opts.urlPath ?? 'eevee-3d')
  const title = (opts.title?.trim() || 'Eevee 3D 全屋').slice(0, 60)
  const icon = opts.icon?.trim() || 'mdi:floor-plan'

  try {
    return await withAuthenticatedHaWs({
      baseUrl: opts.baseUrl,
      token: opts.token,
      createWebSocket: opts.createWebSocket,
      timeoutMs: opts.timeoutMs,
      run: async (request, httpBaseUrl) => {
        let created = false
        const createRes = await request({
          type: 'lovelace/dashboards/create',
          url_path: urlPath,
          title,
          icon,
          show_in_sidebar: true,
          mode: 'storage',
          require_admin: false,
        })

        if (createRes.success === true) {
          created = true
        } else {
          const errObj = createRes.error as { message?: unknown; code?: unknown } | undefined
          const errText = [errObj?.code, errObj?.message]
            .filter((v): v is string => typeof v === 'string')
            .join(' ')
          if (!ALREADY_EXISTS_RE.test(errText)) {
            return {
              ok: false as const,
              error: `创建 HA 左侧栏仪表盘失败：${errText || '请确认令牌具有管理员权限'}`,
            }
          }
        }

        const saveRes = await request({
          type: 'lovelace/config/save',
          url_path: urlPath,
          config: opts.dashboardConfig,
        })
        if (saveRes.success !== true) {
          const errObj = saveRes.error as { message?: unknown } | undefined
          const errMsg = typeof errObj?.message === 'string' ? errObj.message : '写入配置失败'
          return { ok: false as const, error: `写入仪表盘配置失败：${errMsg}` }
        }

        return {
          ok: true as const,
          created,
          urlPath,
          dashboardUrl: `${httpBaseUrl}/${urlPath}`,
        }
      },
    })
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error && error.message ? error.message : '推送 HA 仪表盘失败',
    }
  }
}

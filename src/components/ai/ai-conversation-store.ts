/**
 * AI 活跃会话跨页续接与 URL 同步纯工具（#836）。
 *
 * 目标：
 * 1. 按 userId 隔离在 sessionStorage 中记住活跃会话 ID，切去点位图再回 /ai 或展开右侧悬浮 AI 自动续聊；
 * 2. 独立 /ai 页同步 `?c=<id>` 到 URL，支持刷新、后退与直链打开；
 * 3. 项目页（`/projects/[id]/**`）优先自动带出该项目关联的最近会话；
 * 4. 只有用户显式点击「新对话」才写入空串清空记忆，不会在切页时悄悄重置成空白。
 */

export type ConvMeta = {
  id: string
  title: string
  updatedAt?: string
  projectId?: string | null
  projectName?: string | null
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const ACTIVE_CONV_PREFIX = 'fmkj:ai-active-conv'
const AI_PANEL_OPEN_PREFIX = 'fmkj:ai-panel-open'

export function activeConvStorageKey(userId: string): string {
  return `${ACTIVE_CONV_PREFIX}:${userId}`
}

export function aiPanelOpenStorageKey(userId: string): string {
  return `${AI_PANEL_OPEN_PREFIX}:${userId}`
}

export function readAiPanelOpen(storage: StorageLike | null, userId: string): boolean {
  if (!storage || !userId) return false
  try {
    return storage.getItem(aiPanelOpenStorageKey(userId)) === '1'
  } catch {
    return false
  }
}

export function writeAiPanelOpen(storage: StorageLike | null, userId: string, open: boolean): void {
  if (!storage || !userId) return
  try {
    if (open) storage.setItem(aiPanelOpenStorageKey(userId), '1')
    else storage.removeItem(aiPanelOpenStorageKey(userId))
  } catch {
    // 隐私模式或空间满不影响当前会话
  }
}

export function getConvStorage(
  read: () => StorageLike | null = () =>
    typeof window === 'undefined' ? null : window.sessionStorage,
): StorageLike | null {
  try {
    return read()
  } catch {
    return null
  }
}

export function readActiveConvId(storage: StorageLike | null, userId: string): string | null {
  if (!storage || !userId) return null
  try {
    const raw = storage.getItem(activeConvStorageKey(userId))
    return raw ? raw : null
  } catch {
    return null
  }
}

export function writeActiveConvId(
  storage: StorageLike | null,
  userId: string,
  conversationId: string | null,
): void {
  if (!storage || !userId) return
  try {
    if (conversationId) storage.setItem(activeConvStorageKey(userId), conversationId)
    else storage.removeItem(activeConvStorageKey(userId))
  } catch {
    // 隐私模式或空间满不影响当前对话
  }
}

export function readConvIdFromSearch(search: string): string | null {
  if (!search) return null
  try {
    const val = new URLSearchParams(search).get('c')?.trim()
    return val ? val : null
  } catch {
    return null
  }
}

/** 仅在独立 `/ai` 页面将活跃会话 ID 同步到 URL 查询参数 `?c=<id>`（不触发页面重载）。 */
export function syncConvIdToUrl(pathname: string, conversationId: string | null): void {
  if (typeof window === 'undefined' || !/^\/ai\/?$/.test(pathname)) return
  try {
    const url = new URL(window.location.href)
    if (conversationId) url.searchParams.set('c', conversationId)
    else url.searchParams.delete('c')
    const next = `${url.pathname}${url.search}${url.hash}`
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== current) {
      window.history.replaceState(null, '', next)
    }
  } catch {
    // 忽略受限环境
  }
}

/**
 * 解析挂载或切换项目时应自动恢复的会话 ID：
 * 1. 独立 `/ai` 的 URL `?c=<id>` 优先级最高；
 * 2. 项目页优先带出关联到当前项目的最近一条会话；若该项目暂无关联会话，则仅在活跃会话未绑定其他项目时延续；
 * 3. 非项目页（含 `/ai`）自动延续 sessionStorage 中仍在列表里的活跃会话。
 */
export function resolveInitialConversationId(args: {
  urlConvId: string | null
  storedConvId: string | null
  routeProjectId: string | null
  conversations: readonly ConvMeta[]
}): string | null {
  const { urlConvId, storedConvId, routeProjectId, conversations } = args
  if (urlConvId) return urlConvId

  const storedMatch = storedConvId
    ? (conversations.find((c) => c.id === storedConvId) ?? null)
    : null

  if (routeProjectId) {
    const projectConv = conversations.find((c) => c.projectId === routeProjectId)
    if (projectConv) return projectConv.id
    if (storedMatch && (!storedMatch.projectId || storedMatch.projectId === routeProjectId)) {
      return storedMatch.id
    }
    return null
  }

  return storedMatch?.id ?? null
}

/** 格式化最近对话时间戳（紧凑中文，供欢迎页卡片展示）。 */
export function formatConversationTime(iso?: string, nowMs = Date.now()): string {
  if (!iso) return ''
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return ''
  const diffSec = Math.max(0, Math.round((nowMs - ts) / 1000))
  if (diffSec < 60) return '刚刚'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`
  const date = new Date(ts)
  const now = new Date(nowMs)
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  if (sameDay) return `今天 ${hh}:${mm}`
  const yesterday = new Date(nowMs - 86_400_000)
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  if (isYesterday) return `昨天 ${hh}:${mm}`
  return `${date.getMonth() + 1}/${date.getDate()}`
}

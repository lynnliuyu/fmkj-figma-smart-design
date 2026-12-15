import {
  isMcpFloorMediaOwnedByProject,
  MCP_FLOOR_PREFIX,
  mcpFloorFilenameProject,
} from '@/lib/mcp-floor-media'
import { getPayloadClient } from '@/lib/payload'
import { normalizeScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import {
  parseShareConfig,
  shareLinkMatches,
  shareLinkState,
  type ShareLinkState,
} from '@/lib/project-access'
import { checkShareUnlocked } from '@/lib/share-unlock'
import { listTwin3dShells } from '@/lib/twin3d-payload'
import type { Project } from '@/payload-types'

const MEDIA_FILE_PREFIX = '/api/media/file/'
const DEMO_PLAN_PREFIX = '/demo-plans/'
const BLANK_SHEET_PATH = '/blank-sheet.svg'
/** 显式拦截 ASCII 控制字符（含 NUL / CR / LF），防止路径与响应头注入 */
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i
const RAW_TRAVERSAL_RE = /(?:^|[\\/])\.\.(?:[\\/]|$)|%2e%2e|%2f|%5c/i
const HTTP_SCHEME_RE = /^https?:\/\//i
/** 合并路径内重复斜杠（对齐反向代理 merge_slashes），防止 `https://host//api/media/file/...` 绕过前缀校验。 */
const collapseSlashes = (pathname: string) => pathname.replace(/\/{2,}/g, '/')

export type ShareIndexedProject = Pick<Project, 'id'> & {
  shareConfig?: unknown
  shareToken?: string | null
  pointMap?: unknown
  twin3d?: unknown
}

export type ResolvedShareAccess<T extends ShareIndexedProject = ShareIndexedProject> =
  | { status: 'invalid' }
  | { status: 'expired'; project: T }
  | { status: 'password-required'; project: T; passwordHash: string | null }
  | { status: 'ok'; project: T; passwordHash: string | null; isDemo: boolean }

/**
 * 通过顶层 `shareToken` 索引列 O(1) 直查项目（彻底消除 `limit: 1000` 全表扫上限）。
 * 查询返回后仍会用 `shareLinkState` 严格核验 `shareConfig` 的开启状态、凭证一致与有效期。
 */
export async function findProjectByShareToken(
  token: string,
  opts?: { select?: Record<string, true>; fullDoc?: boolean },
): Promise<ShareIndexedProject | null> {
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (trimmed.length < 12 || trimmed.length > 80) return null
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'projects',
    where: { shareToken: { equals: trimmed } },
    limit: 1,
    pagination: false,
    depth: 0,
    overrideAccess: true,
    ...(opts?.fullDoc
      ? {}
      : {
          select: {
            shareConfig: true,
            shareToken: true,
            ...(opts?.select ?? {}),
          } as never,
        }),
  })
  const doc = (res.docs[0] as unknown as ShareIndexedProject | undefined) ?? null
  return doc
}

/**
 * 按业主分享链接的凭证找到项目 ID（服务端使用）。
 * 走 `projects.shareToken` 索引直查，且凭证必须完全一致、未关闭、未过期。
 */
export async function findProjectIdByShareToken(token: string): Promise<string | null> {
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (trimmed.length < 12 || trimmed.length > 80) return null
  const doc = await findProjectByShareToken(trimmed)
  if (!doc || !shareLinkMatches(doc.shareConfig, trimmed)) return null
  return String(doc.id)
}

/**
 * 统一分享访问判定（供 `/share/[token]`、3D 数据接口、底图代理接口与意向提交共用）：
 * - 优先命中 `projects.shareToken` 索引列（O(1)，无 1000 项目上限）；
 * - 区分 invalid / expired / password-required / ok；
 * - 当 `checkUnlockCookie: true` 且项目设了密码时，强校验签名解锁 Cookie。
 */
export async function resolveShareProjectAccess<
  T extends ShareIndexedProject = ShareIndexedProject,
>(
  token: string,
  opts?: {
    allowDemo?: boolean
    checkUnlockCookie?: boolean
    select?: Record<string, true>
    fullDoc?: boolean
  },
): Promise<ResolvedShareAccess<T>> {
  const trimmed = typeof token === 'string' ? token.trim() : ''
  if (!trimmed || trimmed.length < 4 || trimmed.length > 80) return { status: 'invalid' }

  if (opts?.allowDemo && trimmed === 'demo') {
    const payload = await getPayloadClient()
    const demoRes = await payload.find({
      collection: 'projects',
      where: { isDemoTemplate: { equals: true } },
      limit: 1,
      pagination: false,
      depth: 0,
      overrideAccess: true,
      ...(opts.fullDoc
        ? {}
        : {
            select: {
              name: true,
              shareConfig: true,
              ...(opts.select ?? {}),
            } as never,
          }),
    })
    const demoProject = (demoRes.docs[0] as unknown as T | undefined) ?? null
    if (!demoProject) return { status: 'invalid' }
    return { status: 'ok', project: demoProject, passwordHash: null, isDemo: true }
  }

  if (trimmed.length < 12) return { status: 'invalid' }
  const doc = (await findProjectByShareToken(trimmed, {
    select: opts?.select,
    fullDoc: opts?.fullDoc,
  })) as T | null
  if (!doc) return { status: 'invalid' }

  const st: ShareLinkState = shareLinkState(doc.shareConfig, trimmed)
  if (st.status === 'invalid') return { status: 'invalid' }
  if (st.status === 'expired') return { status: 'expired', project: doc }

  const cfg = parseShareConfig(doc.shareConfig)
  if (st.status === 'password-required') {
    if (opts?.checkUnlockCookie && (await checkShareUnlocked(trimmed, cfg.passwordHash))) {
      return {
        status: 'ok',
        project: doc,
        passwordHash: cfg.passwordHash ?? null,
        isDemo: false,
      }
    }
    return {
      status: 'password-required',
      project: doc,
      passwordHash: cfg.passwordHash ?? null,
    }
  }

  return {
    status: 'ok',
    project: doc,
    passwordHash: cfg.passwordHash ?? null,
    isDemo: false,
  }
}

/** 从站内媒体 URL 中安全提取单一文件名（拒绝路径穿越、多段路径、协议相对双斜杠与控制字符）。 */
export function extractMediaFilenameFromUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  let pathname = trimmed
  if (HTTP_SCHEME_RE.test(trimmed)) {
    try {
      pathname = collapseSlashes(new URL(trimmed).pathname)
    } catch {
      return null
    }
  } else {
    if (pathname.startsWith('//')) return null
    const q = pathname.indexOf('?')
    if (q >= 0) pathname = pathname.slice(0, q)
    const h = pathname.indexOf('#')
    if (h >= 0) pathname = pathname.slice(0, h)
    pathname = collapseSlashes(pathname)
  }
  if (!pathname.toLowerCase().startsWith(MEDIA_FILE_PREFIX)) return null
  const encoded = pathname.slice(MEDIA_FILE_PREFIX.length)
  if (!encoded) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(encoded)
  } catch {
    return null
  }
  if (
    !decoded ||
    decoded.includes('/') ||
    decoded.includes('\\') ||
    CONTROL_CHAR_RE.test(decoded) ||
    decoded === '.' ||
    decoded === '..' ||
    decoded.includes('..')
  ) {
    return null
  }
  return decoded
}

/** 从 `/demo-plans/<file>` 安全提取单一文件名（解码后严格拦截路径穿越、多段路径与控制字符）。 */
export function extractDemoPlanFilename(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const raw = rawUrl.trim()
  if (!raw || raw.startsWith('//')) return null
  let trimmed = raw
  if (HTTP_SCHEME_RE.test(raw)) {
    try {
      trimmed = collapseSlashes(new URL(raw).pathname)
    } catch {
      return null
    }
  } else {
    trimmed = collapseSlashes(raw.split(/[?#]/, 1)[0] ?? '')
  }
  if (!trimmed.toLowerCase().startsWith(DEMO_PLAN_PREFIX)) return null
  const encoded = trimmed.slice(DEMO_PLAN_PREFIX.length)
  if (!encoded) return null
  let name: string
  try {
    name = decodeURIComponent(encoded)
  } catch {
    return null
  }
  if (
    !name ||
    name.includes('/') ||
    name.includes('\\') ||
    CONTROL_CHAR_RE.test(name) ||
    name === '.' ||
    name === '..' ||
    name.includes('..')
  ) {
    return null
  }
  return name
}

/**
 * 分享页底图 URL 安全校验与代理改写（默认拒绝）：
 * - 拒绝控制字符、`javascript:` / `data:text/html` / `data:image/svg+xml` / 协议相对 `//` 及任何编码路径穿越；
 * - 对 `/api/media/file/*`（含绝对 URL 含重复斜杠如 `https://host//api/media/file/*`）统一归一并必须通过单一文件名提取；
 *   其中归属当前项目的私有图纸（`mcp-floor-<projectId>-*`）改写为带 share token 校验的只读代理路由，跨项目引用污染直接返回 `null` 阻断；
 * - 仅放行通过校验的公开媒体、`/demo-plans/<file>`、`/blank-sheet.svg`、`data:image/(png|jpeg|jpg|webp|gif);base64,...` 及合法 http(s) URL。
 */
export function toShareBackdropUrl(
  shareToken: string,
  rawUrl: string | null | undefined,
  projectId?: string | number | null,
): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmedUrl = rawUrl.trim()
  if (!trimmedUrl || CONTROL_CHAR_RE.test(trimmedUrl) || trimmedUrl.startsWith('//')) return null
  const rawBeforeQuery = trimmedUrl.split(/[?#]/, 1)[0] ?? ''
  if (RAW_TRAVERSAL_RE.test(rawBeforeQuery)) return null

  const cleanToken = typeof shareToken === 'string' ? shareToken.trim() : ''

  // 1. 站内媒体路径（含绝对 URL 指向 /api/media/file/ 或 //api/media/file/）：统一归一斜杠并严格通过文件名提取
  let parsedHttp: URL | null = null
  if (HTTP_SCHEME_RE.test(trimmedUrl)) {
    try {
      parsedHttp = new URL(trimmedUrl)
    } catch {
      return null
    }
  }
  const suffixIdx = parsedHttp ? -1 : trimmedUrl.search(/[?#]/)
  const rawPath = parsedHttp
    ? parsedHttp.pathname
    : suffixIdx >= 0
      ? trimmedUrl.slice(0, suffixIdx)
      : trimmedUrl
  const rawSuffix = !parsedHttp && suffixIdx >= 0 ? trimmedUrl.slice(suffixIdx) : ''
  const normalizedPathname = collapseSlashes(rawPath)
  const normalizedPathnameLower = normalizedPathname.toLowerCase()
  const normalizedReturnUrl = parsedHttp
    ? `${parsedHttp.origin}${normalizedPathname}${parsedHttp.search}${parsedHttp.hash}`
    : `${normalizedPathname}${rawSuffix}`

  if (normalizedPathnameLower.startsWith(MEDIA_FILE_PREFIX)) {
    const filename = extractMediaFilenameFromUrl(trimmedUrl)
    if (!filename) return null
    if (filename.toLowerCase().startsWith(MCP_FLOOR_PREFIX)) {
      if (!cleanToken || CONTROL_CHAR_RE.test(cleanToken)) return null
      if (projectId != null && !isMcpFloorMediaOwnedByProject(filename, projectId)) {
        return null
      }
      if (!mcpFloorFilenameProject(filename)) {
        return null
      }
      return `/api/share/${encodeURIComponent(cleanToken)}/twin-3d/backdrop?file=${encodeURIComponent(filename)}`
    }
    return normalizedReturnUrl
  }

  // 2. 内置示例平面图：统一归一斜杠并通过解码后的单文件名校验
  if (normalizedPathnameLower.startsWith(DEMO_PLAN_PREFIX)) {
    return extractDemoPlanFilename(normalizedPathname) ? normalizedReturnUrl : null
  }

  // 3. 空白占位底图、安全栅格 base64 图片或已解析的常规 http(s) 图片 URL
  if (trimmedUrl === BLANK_SHEET_PATH) return trimmedUrl
  if (SAFE_DATA_IMAGE_RE.test(trimmedUrl)) return trimmedUrl
  if (parsedHttp && (parsedHttp.protocol === 'https:' || parsedHttp.protocol === 'http:')) {
    return trimmedUrl
  }

  return null
}

export type ProjectBackdropAllowlist = {
  /** 本项目点位图/3D 实际引用的媒体文件名白名单（已过滤跨项目私有图纸） */
  allowedMediaFiles: Set<string>
  /** 本项目引用的内置示例图文件名白名单（仅 demo-plans） */
  allowedDemoFiles: Set<string>
  /** sheetId -> { kind, filename } */
  bySheetId: Map<string, { kind: 'media' | 'demo'; filename: string }>
  /** 主底图（优先 twin3d.backdrop2d，否则首个带图 sheet） */
  primary: { kind: 'media' | 'demo'; filename: string } | null
}

/**
 * 提取单个项目实际引用的全部底图白名单（仅限 `pointMap` sheets 与 `twin3d.backdrop2d`）。
 * 同步复用 `isMcpFloorMediaOwnedByProject` 校验私有图纸项目归属：即使项目 JSON 被注入其他项目的 `mcp-floor-*` 文件名，也绝不放行。
 */
export function collectProjectBackdropAllowlist(project: {
  id?: string | number | null
  pointMap?: unknown
  twin3d?: unknown
}): ProjectBackdropAllowlist {
  const allowedMediaFiles = new Set<string>()
  const allowedDemoFiles = new Set<string>()
  const bySheetId = new Map<string, { kind: 'media' | 'demo'; filename: string }>()
  let primary: { kind: 'media' | 'demo'; filename: string } | null = null

  const registerUrl = (rawUrl: string | null | undefined) => {
    const mediaFile = extractMediaFilenameFromUrl(rawUrl)
    if (mediaFile) {
      if (
        mediaFile.toLowerCase().startsWith(MCP_FLOOR_PREFIX) &&
        !isMcpFloorMediaOwnedByProject(mediaFile, project.id)
      ) {
        return null
      }
      allowedMediaFiles.add(mediaFile)
      return { kind: 'media' as const, filename: mediaFile }
    }
    const demoFile = extractDemoPlanFilename(rawUrl)
    if (demoFile) {
      allowedDemoFiles.add(demoFile)
      return { kind: 'demo' as const, filename: demoFile }
    }
    return null
  }

  for (const { sheetId, shell } of listTwin3dShells(project.twin3d)) {
    if (!shell.backdrop2d?.imageUrl) continue
    const ref = registerUrl(shell.backdrop2d.imageUrl)
    if (ref) {
      if (sheetId) bySheetId.set(sheetId, ref)
      if (!primary) primary = ref
    }
  }

  const rawPointMap = project.pointMap
  const safePointMap: Partial<StoredScene> | null =
    rawPointMap &&
    typeof rawPointMap === 'object' &&
    !Array.isArray(rawPointMap) &&
    ((rawPointMap as { elements?: unknown }).elements === undefined ||
      Array.isArray((rawPointMap as { elements?: unknown }).elements)) &&
    ((rawPointMap as { files?: unknown }).files === undefined ||
      ((rawPointMap as { files?: unknown }).files !== null &&
        typeof (rawPointMap as { files?: unknown }).files === 'object' &&
        !Array.isArray((rawPointMap as { files?: unknown }).files)))
      ? (rawPointMap as Partial<StoredScene>)
      : null
  const scene = normalizeScene(safePointMap)
  const sheets = sceneSheets(scene.elements, scene.files)
  for (const s of sheets) {
    if (!s.url) continue
    const ref = registerUrl(s.url)
    if (ref) {
      bySheetId.set(s.id, ref)
      if (!primary) primary = ref
    }
  }

  return { allowedMediaFiles, allowedDemoFiles, bySheetId, primary }
}

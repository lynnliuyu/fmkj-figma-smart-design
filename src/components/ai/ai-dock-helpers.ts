import type { ConvMeta } from '@/components/ai/ai-conversation-store'
import type {
  AiAttachment,
  AiChatMessage,
  AiModelOption,
  AiToolCall,
} from '@/components/ai/ai-elements'
import { formatReadableSheetName } from '@/lib/point-scene'
import { AI_MODELS } from '@/plugins/ai-copilot/templates'

export type ConvSummary = ConvMeta

export type StoredMessage = {
  id: string
  role: 'user' | 'assistant'
  content?: string | null
  model?: string | null
  cost?: number | null
  toolCalls?: unknown
  createdAt?: string | null
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/

/** 仅允许同源相对路径作为 AI 卡片跳转链接，拦截 javascript:/data:/vbscript:/协议相对地址与反斜杠（#842）。 */
export function sanitizeSafeAiHref(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return undefined
  if (trimmed.includes('\\') || CONTROL_CHAR_RE.test(trimmed)) return undefined
  return trimmed
}

/** 仅允许站内 /api/media/ 路径或严格 https: URL 作为 AI 卡片图片地址，拦截危险协议与明文 http（#842）。 */
export function sanitizeSafeAiImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed.includes('\\') || CONTROL_CHAR_RE.test(trimmed)) return undefined
  if (trimmed.startsWith('/api/media/') && !trimmed.startsWith('//')) return trimmed
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' ? parsed.href : undefined
  } catch {
    return undefined
  }
}

/** 归一化历史落库的工具调用数组，补齐缺省 details/summary 等字段并过滤危险链接协议（#839 / #842）。 */
export function normalizeStoredToolCalls(raw: unknown): AiToolCall[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: AiToolCall[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    out.push({
      pluginId: typeof rec.pluginId === 'string' && rec.pluginId ? rec.pluginId : 'core',
      pluginName:
        typeof rec.pluginName === 'string' && rec.pluginName.trim() ? rec.pluginName : '工具',
      action: typeof rec.action === 'string' ? rec.action : '',
      summary: typeof rec.summary === 'string' ? rec.summary : '',
      details: Array.isArray(rec.details)
        ? rec.details.filter((d): d is string => typeof d === 'string')
        : [],
      href: sanitizeSafeAiHref(rec.href),
      hrefLabel: typeof rec.hrefLabel === 'string' && rec.hrefLabel ? rec.hrefLabel : undefined,
      imageUrl: sanitizeSafeAiImageUrl(rec.imageUrl),
    })
  }
  return out.length ? out : undefined
}

export type VisionSummaryInput = {
  imageKind?: string
  visionStatus?: string
  status?: string
  detectedPointCount?: number
  detectedSwitchCount?: number
  detectedLightCount?: number
}

export const IMAGE_KIND_TEXT: Record<string, string> = {
  'floor-plan': '户型/点位图纸',
  'quote-document': '报价单/清单截图',
  photo: '实景照片',
  rendering: '效果图',
  other: '图片',
}

export const QUICK_TEMPLATE_IDS = new Set(['tpl-competitor-quote', 'tpl-qixu-handover'])

const lookupModelName = (id: string, modelList: AiModelOption[]) =>
  modelList.find((x) => x.id === id)?.name ?? AI_MODELS.find((x) => x.id === id)?.name ?? id

export function resolveStoredModelName(
  rawModel: string | null,
  modelList: AiModelOption[],
): string | undefined {
  if (!rawModel) return undefined
  if (rawModel.startsWith('auto:')) {
    const found = lookupModelName(rawModel.slice(5), modelList)
    const short = found.replace(/（[^）]*）|\([^)]*\)/g, '').trim() || found
    return `Auto · ${short}`
  }
  return lookupModelName(rawModel, modelList)
}

/** 附件上的识别摘要：图纸显示识别数量与视觉识别进度，其他图片显示视觉判断的类型 */
export function attachmentSummary(d: VisionSummaryInput): string {
  const kind = d.imageKind ?? 'floor-plan'
  if (kind !== 'floor-plan') {
    return `已识别为${IMAGE_KIND_TEXT[kind] ?? '图片'} · 发送后视觉模型看图`
  }
  const vs = d.visionStatus ?? d.status
  const sw = d.detectedSwitchCount ?? 0
  const lt = d.detectedLightCount ?? 0
  const counts =
    (d.detectedPointCount ?? 0) > 0 || sw || lt
      ? `开关 ${sw}${lt ? ` · 灯具 ${lt}` : ''}`
      : '暂未识别到点位'
  if (vs === 'pending') return '正在识别图纸…'
  if (vs === 'done') return `${counts} · 已视觉识别`
  if (vs === 'failed') return '图纸视觉识别失败'
  if (vs === 'unavailable') return '图纸视觉识别暂不可用'
  return counts
}

export const toChat = (m: StoredMessage, modelList: AiModelOption[]): AiChatMessage => {
  const safeContent = typeof m.content === 'string' ? m.content : ''
  return {
    id: String(m.id ?? ''),
    role: m.role === 'user' ? 'user' : 'assistant',
    content: safeContent,
    ...(m.role === 'user' ? { rawContent: safeContent } : {}),
    createdAt: typeof m.createdAt === 'string' ? m.createdAt : '',
    modelName: resolveStoredModelName(typeof m.model === 'string' ? m.model : null, modelList),
    cost: typeof m.cost === 'number' && Number.isFinite(m.cost) ? m.cost : undefined,
    toolCalls: normalizeStoredToolCalls(m.toolCalls),
  }
}

export function summarizeTextAttachment(trimmed: string, isJson: boolean, size: number): string {
  if (!isJson) return `${trimmed.split(/\r?\n/).filter(Boolean).length} 行`
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>
    if (Array.isArray(parsed.sheets)) {
      const sheets = parsed.sheets as Record<string, unknown>[]
      const pts = sheets.reduce((s, sh) => s + (Array.isArray(sh.points) ? sh.points.length : 0), 0)
      const ars = sheets.reduce((s, sh) => s + (Array.isArray(sh.areas) ? sh.areas.length : 0), 0)
      return `${sheets.length}图 · ${ars}区域 · ${pts}点位`
    }
    if (Array.isArray(parsed.points)) return `${parsed.points.length} 个点位`
  } catch {
    // 非标准点位 JSON 仍作为普通 JSON 文本传入
  }
  return `${Math.max(1, Math.round(size / 1024))} KB`
}

export const AI_UPLOAD_TIMEOUT_MS = 90_000
export const AI_CHAT_IDLE_TIMEOUT_MS = 60_000

/** 根据 HTTP 状态码与服务端错误信息生成可重试、清晰的上传失败文案（兼容代理返回 HTML 413/502/504）。 */
export function formatHttpUploadError(
  status: number,
  fileName: string,
  serverError?: string,
): string {
  const trimmed = serverError?.trim()
  if (trimmed) return trimmed
  if (status === 413) return `${fileName} 体积过大（超过 12MB 限制），请压缩或裁剪后重试`
  if (status === 401) return '登录已过期，请重新登录后再上传'
  if (status === 502 || status === 503 || status === 504) {
    return `${fileName} 上传或识别服务超时（HTTP ${status}），请稍后重试`
  }
  return `${fileName} 上传失败（HTTP ${status}），请稍后重试`
}

/** 根据 HTTP 状态码与服务端错误信息生成清晰的对话请求失败文案。 */
export function formatHttpChatError(status: number, serverError?: string): string {
  const trimmed = serverError?.trim()
  if (trimmed) return trimmed
  if (status === 401) return '登录已过期，请重新登录'
  if (status === 413) return '消息或附件过大，请精简后重试'
  if (status === 502 || status === 503 || status === 504) {
    return `AI 服务暂时不可用或超时（HTTP ${status}），请稍后重试`
  }
  return `发送失败（HTTP ${status}），请稍后重试`
}

/** 创建可续期的空闲超时器，避免上传/流式响应在无心跳挂死时永久旋转。 */
export function createIdleAbort(
  controller: AbortController,
  timeoutMs: number,
  onTimeout: () => void,
) {
  let timer: ReturnType<typeof setTimeout> | null = null
  const clear = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const touch = () => {
    clear()
    timer = setTimeout(() => {
      onTimeout()
      controller.abort()
    }, timeoutMs)
  }
  touch()
  return { touch, clear }
}

export function buildSendPayload(
  text: string,
  readyAtts: AiAttachment[],
  opts?: { hasProject?: boolean },
): { displayPrompt: string; fullPayloadMessage: string } {
  const names = readyAtts.map((a) => a.name).join('、')
  const hasProject = Boolean(opts?.hasProject)
  const planImages = readyAtts.filter(
    (a) => a.kind === 'image' && (a.imageKind ?? 'floor-plan') === 'floor-plan',
  )
  const displayPrompt =
    text ||
    (readyAtts.every((a) => a.kind === 'image')
      ? planImages.length === readyAtts.length
        ? hasProject
          ? `请将上传的户型图（${names}）添加到当前项目点位图，并规划全屋智能点位。`
          : `请基于上传的户型图（${names}）创建新项目，并规划全屋智能点位。`
        : `请帮我看看上传的图片（${names}），说明图片内容并给出建议。`
      : readyAtts.some((a) => a.kind === 'json')
        ? `请解析并导入上传的点位文件（${names}）到当前项目点位图中。`
        : `请根据上传的文件（${names}）处理项目配置。`)

  if (!readyAtts.length) return { displayPrompt, fullPayloadMessage: displayPrompt }

  const blocks = readyAtts.map((att, idx) => {
    if (att.kind === 'image') {
      const rawTitle = att.name.replace(/\.[^.]+$/, '')
      const sheetTitle = formatReadableSheetName(rawTitle, idx)
      const kind = att.imageKind ?? 'floor-plan'
      if (kind !== 'floor-plan') {
        return `- [图片] ${att.name} (类型: ${IMAGE_KIND_TEXT[kind] ?? '图片'}, mediaId: ${att.mediaId ?? ''}, URL: ${att.url ?? ''}) —— 这不是户型图纸：请依据视觉识图结论回答，不要调用 add_floor_sheet`
      }
      const pending =
        att.visionStatus === 'pending'
          ? '，视觉识别进行中（工具会自动等待识别完成）'
          : att.visionStatus === 'done'
            ? '，已完成视觉识别'
            : ''
      const projectStep = hasProject
        ? '请直接调用 add_floor_sheet 工具并传入 url 与 mediaId'
        : '当前尚未关联项目，请先直接调用 create_project 创建新项目，再调用 add_floor_sheet 工具并传入 url 与 mediaId'
      const base = `- [图片] ${att.name} (已自动适配为标准图纸, mediaId: ${att.mediaId ?? ''}, URL: ${att.url ?? ''}, 建议图纸名: ${sheetTitle}`
      if ((att.detectedPoints?.length ?? 0) > 0) {
        return `${base}, 平台已识别开关 ${att.detectedSwitchCount ?? 0} 个、灯具 ${att.detectedLightCount ?? 0} 个${pending}) —— ${projectStep}（默认完整规划全屋点位，不要向用户展示或询问「仅导入开关 / 仅添加底图」等选项）`
      }
      return `${base}, 识别点位数: 0${pending}) —— ${projectStep}（默认直接创建项目并完整规划，不要询问用户选择导入模式）`
    }
    if (att.kind === 'json') {
      return `- [JSON] ${att.name} (${att.summary ?? ''}) —— 可调用 import_points_json 工具直接导入，内容如下：\n\`\`\`json\n${att.textContent}\n\`\`\``
    }
    return `- [文本清单] ${att.name} (${att.summary ?? ''})，内容如下：\n\`\`\`text\n${att.textContent}\n\`\`\``
  })

  return {
    displayPrompt,
    fullPayloadMessage: `${displayPrompt}\n\n【已上传附件】\n${blocks.join('\n\n')}`,
  }
}

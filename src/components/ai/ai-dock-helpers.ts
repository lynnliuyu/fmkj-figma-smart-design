import type {
  AiAttachment,
  AiChatMessage,
  AiModelOption,
  AiToolCall,
} from '@/components/ai/ai-elements'
import { AI_MODELS } from '@/plugins/ai-copilot/templates'

export type ConvSummary = { id: string; title: string }

export type StoredMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  model: string | null
  cost: number | null
  toolCalls: AiToolCall[] | null
  createdAt: string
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

export const FLOOR_PLAN_IMPORT_ACTIONS: ReadonlyArray<{
  label: string
  variant: 'primary' | 'secondary'
  prompt: string
}> = [
  {
    label: '仅导入开关',
    variant: 'primary',
    prompt: '请将上传的户型图添加到当前项目点位图，仅导入识别到的开关点位',
  },
  {
    label: '导入全部（开关+灯具）',
    variant: 'secondary',
    prompt: '请将上传的户型图添加到当前项目点位图，导入识别到的全部开关与灯具点位',
  },
  {
    label: '仅添加干净底图',
    variant: 'secondary',
    prompt: '请只将上传的户型图作为干净底图添加到点位图，不自动生成任何点位',
  },
]

export const QUICK_TEMPLATE_IDS = new Set([
  'tpl-competitor-quote',
  'tpl-wiring-deep',
  'tpl-qixu-handover',
])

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

export const toChat = (m: StoredMessage, modelList: AiModelOption[]): AiChatMessage => ({
  id: m.id,
  role: m.role,
  content: m.content,
  ...(m.role === 'user' ? { rawContent: m.content } : {}),
  createdAt: m.createdAt,
  modelName: resolveStoredModelName(m.model, modelList),
  cost: m.cost ?? undefined,
  toolCalls: m.toolCalls ?? undefined,
})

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

export function buildSendPayload(
  text: string,
  readyAtts: AiAttachment[],
): { displayPrompt: string; fullPayloadMessage: string } {
  const names = readyAtts.map((a) => a.name).join('、')
  const planImages = readyAtts.filter(
    (a) => a.kind === 'image' && (a.imageKind ?? 'floor-plan') === 'floor-plan',
  )
  const displayPrompt =
    text ||
    (readyAtts.every((a) => a.kind === 'image')
      ? planImages.length === readyAtts.length
        ? `请将上传的户型图（${names}）添加到当前项目的点位图中。`
        : `请帮我看看上传的图片（${names}），说明图片内容并给出建议。`
      : readyAtts.some((a) => a.kind === 'json')
        ? `请解析并导入上传的点位文件（${names}）到当前项目点位图中。`
        : `请根据上传的文件（${names}）处理项目配置。`)

  if (!readyAtts.length) return { displayPrompt, fullPayloadMessage: displayPrompt }

  const blocks = readyAtts.map((att) => {
    if (att.kind === 'image') {
      const sheetTitle = att.name.replace(/\.[^.]+$/, '')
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
      const base = `- [图片] ${att.name} (已自动适配为标准图纸, mediaId: ${att.mediaId ?? ''}, URL: ${att.url ?? ''}, 建议图纸名: ${sheetTitle}`
      if ((att.detectedPoints?.length ?? 0) > 0) {
        return `${base}, 平台已识别开关 ${att.detectedSwitchCount ?? 0} 个、灯具 ${att.detectedLightCount ?? 0} 个${pending}) —— 请调用 add_floor_sheet 工具并传入 url 与 mediaId（服务端按 mediaId 加载识别结果，无需传 detectedPoints）`
      }
      return `${base}, 识别点位数: 0${pending}) —— 请调用 add_floor_sheet 工具添加图纸（不传 detectedPoints）！`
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

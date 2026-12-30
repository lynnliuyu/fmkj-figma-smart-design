import { getWorkspaceAiModels } from '@/lib/ai-models-cache'
import { isBusinessRejection, reserveAiUsage } from '@/lib/credit-charge'
import { getPayloadClient } from '@/lib/payload'
import { loadProjectDocs } from '@/lib/project-docs'
import { recordAiErrorDiagnostic } from '@/lib/usage-diagnostics'
import type { User } from '@/payload-types'
import { getPluginFlags } from '@/plugins/state'

import { UsageLedger } from './billing'
import {
  AiError,
  availableTools,
  complete,
  rankModelsForScene,
  runTool,
  streamTurn,
  stripDsml,
  systemPrompt,
  type LlmMessage,
  type StreamTurnResult,
  type ToolContext,
} from './server'
import { saveAssistantReplyAndCharge } from './reply-billing'
import type { AiModelConfig } from './templates'
import type { ToolImage } from './tools/context'
import {
  awaitRecognition,
  type CachedDetectedBundle,
  getCachedDetectedBundle,
  IMAGE_KIND_LABEL,
  type UploadImageKind,
} from './upload-handler'
import { callVision, loadImageDataUrlForVision, rankVisionModels } from './vision'

const MAX_INPUT = 32000
const HISTORY = 24
const MAX_STEPS = 10
const BRIEF_MARKER = '\n\n【视觉识图结论】'
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })

type ImageRef = { name: string; mediaId: string; url: string }
type ToolLogEntry = {
  pluginId: string
  pluginName: string
  summary: string
  href?: string
  hrefLabel?: string
  imageUrl?: string
  details?: string[]
}

/** 从消息文本的【已上传附件】段落中提取上传图片的元信息（name, mediaId, url） */
function parseUploadedImageRefs(text: string): ImageRef[] {
  const attachmentStart = text.indexOf('\n【已上传附件】\n')
  if (attachmentStart < 0) return []
  const attachments = text.slice(attachmentStart).split(BRIEF_MARKER, 1)[0]
  const refs: ImageRef[] = []
  const re =
    /- \[图片\]\s*([^\s(]+)[^\n]*?mediaId:\s*([^\s,)]*),\s*URL:\s*((?:https?:\/\/[^/\s,)]+)?\/api\/media\/file\/[^\s,)]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attachments)) !== null) {
    refs.push({
      name: m[1]?.trim() || '图片',
      mediaId: m[2]?.trim() || '',
      url: m[3]?.trim() || '',
    })
  }
  return refs
}

// Only questions that ask for fresh visual observation need the original pixels again.
const asksForVisualDetail = (text: string) =>
  /^(?:请(?:帮我)?)?看图[。！!？?]*$|看看.{0,8}(?:图片|照片)|图(?:纸)?[上中里].{0,30}(?:写了|尺寸|颜色|材质|朝向|什么|能否看到)|看得清|读出|转写|放大|仔细看|看清|这是什么图/.test(
    text,
  )

function uploadedJson(text: string): string | undefined {
  const start = text.indexOf('\n【已上传附件】\n')
  if (start < 0) return undefined
  return text
    .slice(start)
    .split(BRIEF_MARKER, 1)[0]
    .match(/^- \[JSON\][^\n]+\n```json\n[\s\S]+?\n```(?=\n|$)/m)?.[0]
}

const visiblePart = (text: string) => text.replace(/\n*【已上传附件】[\s\S]*$/, '').trim()
const shortName = (m: AiModelConfig) => m.name.replace(/（[^）]*）|\([^)]*\)/g, '').trim() || m.name
const firstSentence = (s: string) => {
  const plain = s
    .replace(/[#*`>|_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const cut = plain.search(/[。！？；\n]/)
  return (cut > 8 ? plain.slice(0, cut) : plain).slice(0, 60)
}

function describePage(path: unknown, projectName?: string | null): string | null {
  if (typeof path !== 'string' || !path.startsWith('/')) return null
  const p = path.split('?')[0]
  const rules: [RegExp, string][] = [
    [/^\/projects\/new/, '新建项目页'],
    [/^\/projects\/[^/]+\/point-map/, '点位图编辑页'],
    [/^\/projects\/[^/]+\/quotes\/[^/]+/, '报价单编辑页'],
    [/^\/projects\/[^/]+\/quotes/, '项目报价列表'],
    [/^\/projects\/[^/]+\/proposal/, '方案与交付页'],
    [/^\/projects\/[^/]+\/archive/, '方案与交付页'],
    [/^\/projects\/[^/]+\/after-sales/, '售后维保页'],
    [/^\/projects\/[^/]+$/, '项目概览页'],
    [/^\/projects$/, '项目列表'],
    [/^\/products/, '产品库'],
    [/^\/quotes/, '报价单列表'],
    [/^\/membership/, '积分与账单页'],
    [/^\/settings/, '设置页'],
    [/^\/ai/, 'AI 对话全屏页'],
  ]
  for (const [re, label] of rules) {
    if (!re.test(p)) continue
    return projectName && /^\/projects\/(?!new)[^/]+/.test(p)
      ? `${label}（项目「${projectName}」）`
      : label
  }
  return null
}

/** 较早的历史消息：折叠大段附件内容与旧的看图结论，控制上下文长度 */
function compactHistoryContent(content: string, keepFull: boolean): string {
  if (keepFull) return content
  let out = content.replace(/```(?:json|text)?\n[\s\S]*?```/g, '[附件内容已省略]')
  const bi = out.indexOf(BRIEF_MARKER)
  if (bi >= 0) {
    const brief = out.slice(bi + BRIEF_MARKER.length)
    out = out.slice(0, bi) + BRIEF_MARKER + brief.slice(0, 280) + (brief.length > 280 ? '…' : '')
  }
  return out.length > 6000 ? `${out.slice(0, 6000)}…` : out
}

function imageFacts(
  img: { mediaId?: string | null; url?: string | null; kind?: string | null; name?: string },
  i: number,
  bundle: CachedDetectedBundle | null = null,
) {
  const kind = (bundle?.imageKind ?? img.kind ?? 'floor-plan') as UploadImageKind
  const parts = [`图${i + 1}「${img.name ?? '图片'}」：${IMAGE_KIND_LABEL[kind] ?? '图片'}`]
  if (kind === 'floor-plan' && bundle) {
    if (bundle.summary?.confirmText)
      parts.push(`平台识别结果：${bundle.summary.confirmText.replace(/\n/g, '；')}`)
    if (bundle.vision?.status === 'pending') parts.push('视觉识别仍在进行，请勿补写点位')
    if (bundle.vision?.drawingType) parts.push(`图纸类型：${bundle.vision.drawingType}`)
    if (bundle.areas.length) parts.push(`房间：${bundle.areas.map(({ name }) => name).join('、')}`)
    if (bundle.vision?.legend?.length)
      parts.push(`图例：${bundle.vision.legend.slice(0, 8).join('；')}`)
    if (bundle.vision?.issues?.length) parts.push(`识别存疑：${bundle.vision.issues.join('；')}`)
  }
  const overview = bundle?.vision?.brief || bundle?.vision?.summary || bundle?.vision?.caption
  if (overview) parts.push(`概述：${overview}`)
  if (bundle?.vision?.error) parts.push(bundle.vision.error)
  return `- ${parts.join('；')}`
}

const VISION_BRIEF_SYSTEM =
  '你是「繁梦空间」全屋智能设计平台的视觉分析助手，负责替主对话模型看图。只陈述图中能确认的事实；看不清的写「无法辨认」；不要编造型号、数量或价格。'

function buildBriefPrompt(question: string, images: ToolImage[]) {
  return [
    `用户的问题/指令：${question || '（用户只上传了图片，请概括图片内容并判断用途）'}`,
    '平台已知的图片信息：',
    ...images.map((img, i) => imageFacts(img, i)),
    '请输出 Markdown（900 字以内）：',
    '1. 图片类型与整体概况；',
    '2. 关键信息——户型/点位图：房间清单、图例含义、各房间开关/灯具/智能设备的数量与位置特点、图中文字标注（与平台识别结果核对，指出不一致之处）；报价单/清单截图：逐行转写为表格（品名｜品牌｜型号规格｜数量｜单价｜金额）并给出合计；实景照片/效果图：空间类型、风格、材质色调、灯光氛围、可见的智能设备与可改进之处；',
    '3. 与用户问题直接相关的判断与建议；',
    '4. 存疑或看不清的地方。',
  ].join('\n')
}

function truncateToolOutput(json: string) {
  return json.length > 14000 ? `${json.slice(0, 14000)}…（结果过长已截断）` : json
}

/**
 * AI 对话（网页侧栏和微信小程序共用）：{ conversationId?, message, modelId, projectId?, pluginIds?, pagePath? }
 * 返回 NDJSON 流：meta → status* → tool* → reasoning* / delta* → done | error。
 *
 * - 图纸复用上传识别结果，其他图片和开放式视觉追问按需看图，结论随消息保存；
 * - 正文与思考过程流式输出，支持多步连续调用工具；
 * - 模型出错时自动切换到同场景的下一个可用模型；
 * - 按每个模型的真实价格分别计费后合计，调用成功后才扣费。
 */
export async function handleAiChat(request: Request, user: User): Promise<Response> {
  const [flags, aiModels] = await Promise.all([getPluginFlags(user.id), getWorkspaceAiModels()])
  if (!flags['ai-copilot']) return fail(404, '「AI 对话」插件已关闭')

  const body = (await request.json().catch(() => null)) as {
    conversationId?: unknown
    message?: unknown
    projectId?: unknown
    pluginIds?: unknown
    pagePath?: unknown
  } | null
  // 重新发送历史消息时，去掉上次保存的看图结论
  const text =
    typeof body?.message === 'string'
      ? body.message.replace(/\n*【视觉识图结论】[\s\S]*$/, '').trim()
      : ''
  if (!text) return fail(400, '请输入内容')
  if (text.length > MAX_INPUT) return fail(400, `单条消息最多 ${MAX_INPUT} 字`)
  const visibleText = visiblePart(text)

  const pluginIds = Array.isArray(body?.pluginIds)
    ? body.pluginIds.filter((v): v is string => typeof v === 'string')
    : []

  const payload = await getPayloadClient()
  const me = await payload.findByID({
    collection: 'users',
    id: user.id,
    depth: 0,
    overrideAccess: true,
    select: { aiCredits: true },
  })
  if ((me.aiCredits ?? 0) < 1)
    return fail(402, '积分已用完，请在「会员与积分」页兑换或联系管理员发放')

  // 会话：沿用自己的会话，或新建
  let conversationId =
    typeof body?.conversationId === 'string' && body.conversationId ? body.conversationId : null
  let history: LlmMessage[] = []
  let convProjectId: string | null = null
  const currentJson = uploadedJson(text)
  let jsonAttachment = currentJson
  const sessionUploads: ImageRef[] = []
  if (conversationId) {
    const conv = await payload
      .findByID({
        collection: 'ai-conversations',
        id: conversationId,
        depth: 0,
        user,
        overrideAccess: false,
      })
      .catch(() => null)
    if (!conv) return fail(404, '会话不存在')
    if (conv.project)
      convProjectId =
        typeof conv.project === 'object' && conv.project !== null && 'id' in conv.project
          ? String((conv.project as { id: unknown }).id)
          : String(conv.project)
    const { docs } = await payload.find({
      collection: 'ai-messages',
      where: { conversation: { equals: conversationId } },
      sort: '-createdAt',
      limit: HISTORY,
      depth: 0,
      user,
      overrideAccess: false,
      select: { role: true, content: true, toolCalls: true },
    })
    const chronological = docs.reverse()
    for (const m of chronological) {
      if (m.role !== 'user' || typeof m.content !== 'string') continue
      for (const ref of parseUploadedImageRefs(m.content))
        if (!sessionUploads.some((u) => u.url === ref.url)) sessionUploads.push(ref)
    }
    for (let index = chronological.length - 1; index >= 0 && !jsonAttachment; index--) {
      const message = chronological[index]
      if (message.role === 'user') jsonAttachment = uploadedJson(message.content ?? '')
    }
    if (!jsonAttachment && docs.length === HISTORY) {
      const older = await payload.find({
        collection: 'ai-messages',
        where: {
          conversation: { equals: conversationId },
          role: { equals: 'user' },
          content: { contains: '\n- [JSON] ' },
        },
        sort: '-createdAt',
        limit: 1,
        depth: 0,
        user,
        overrideAccess: false,
        select: { content: true },
      })
      jsonAttachment = uploadedJson(older.docs[0]?.content ?? '')
    }
    history = chronological.map((m, idx) => {
      let msgContent = compactHistoryContent(m.content, idx >= chronological.length - 4)
      if (m.role === 'assistant' && Array.isArray(m.toolCalls) && m.toolCalls.length > 0) {
        const toolSummary = (m.toolCalls as Array<{ pluginName?: string; summary?: string }>)
          .map((t) => `${t.pluginName ?? '工具'}：${t.summary ?? '已执行'}`)
          .join('；')
        msgContent = `${msgContent}\n\n[历史已执行工具记录：${toolSummary}]`
      }
      return { role: m.role, content: msgContent } as LlmMessage
    })
  }

  // 本轮图片：本条消息附带的图片；追问里提到图纸/图片时自动带上本会话最近一张
  const currentRefs = parseUploadedImageRefs(text)
  for (const ref of currentRefs)
    if (!sessionUploads.some((u) => u.url === ref.url)) sessionUploads.push(ref)
  const openVisualQuestion = asksForVisualDetail(visibleText)
  const imageRefs = currentRefs.length
    ? currentRefs.slice(0, 3)
    : openVisualQuestion
      ? sessionUploads.slice(-1)
      : []

  const projectId =
    (typeof body?.projectId === 'string' && body.projectId ? body.projectId : null) ?? convProjectId
  const [project, loadedImages] = await Promise.all([
    projectId ? loadProjectDocs(projectId, user).catch(() => null) : Promise.resolve(null),
    Promise.all(
      imageRefs.map(async (ref): Promise<ToolImage | null> => {
        const kind =
          (await getCachedDetectedBundle(ref.mediaId, ref.url))?.imageKind ?? 'floor-plan'
        const dataUrl = await loadImageDataUrlForVision(
          { mediaId: ref.mediaId, url: ref.url },
          kind === 'floor-plan' ? 2048 : 1600,
        )
        return dataUrl
          ? { dataUrl, mediaId: ref.mediaId, url: ref.url, kind, name: ref.name }
          : null
      }),
    ),
  ])
  const images = loadedImages.filter((i): i is ToolImage => Boolean(i))
  const hasImages = images.length > 0
  const visionModels = rankVisionModels(aiModels)
  const visionCandidates = visionModels.slice(0, 3)
  const textModels = rankModelsForScene(aiModels, 'fast').slice(0, 3)
  const useDirectMultimodal = imageRefs.length > 0 && hasImages && visionCandidates.length > 0
  const primary = useDirectMultimodal ? visionCandidates[0] : textModels[0]
  if (!primary)
    return fail(
      503,
      useDirectMultimodal
        ? 'AI 视觉模型暂时不可用，请在后台配置可用的 Gemini 4 Neon 或 GPT 6.3 Astra 模型'
        : 'AI 暂时不可用，请在后台配置可用的 DeepSeek 模型',
    )
  let activeModel = primary
  let usingVisionChain = useDirectMultimodal
  let usedBriefFallback = false

  if (!conversationId) {
    const cleanTitle = visibleText || (hasImages ? '图片识别与处理' : '新对话')
    const conv = await payload.create({
      collection: 'ai-conversations',
      data: {
        title: cleanTitle.slice(0, 30),
        owner: user.id,
        ...(project ? { project: projectId } : {}),
        model: 'auto',
      },
      user,
      overrideAccess: false,
      depth: 0,
    })
    conversationId = String(conv.id)
  }
  const userMsgDoc = await payload.create({
    collection: 'ai-messages',
    data: { conversation: conversationId, owner: user.id, role: 'user', content: text },
    overrideAccess: true,
    depth: 0,
  })

  const tools = availableTools(pluginIds, flags, {
    pagePath: body?.pagePath,
    message: visibleText,
    hasJsonAttachment: Boolean(jsonAttachment),
  })
  if (jsonAttachment && !currentJson) {
    const previousAttachment = jsonAttachment
    const inHistory = history.some(
      (message) =>
        message.role === 'user' &&
        typeof message.content === 'string' &&
        message.content.includes(previousAttachment),
    )
    if (!inHistory) {
      history.push({ role: 'user', content: '【本会话之前上传的附件】\n' + previousAttachment })
    }
  }
  const toolDefs = tools.map((t) => t.definition)
  const toolTitle = (name: string) => tools.find((t) => t.spec.name === name)?.pluginName ?? name
  const messages: LlmMessage[] = [
    {
      role: 'system',
      content: systemPrompt(project, tools, pluginIds, flags, sessionUploads, {
        userName: user.name,
        credits: me.aiCredits ?? 0,
        pageLabel: describePage(body?.pagePath, project?.project.name),
      }),
    },
    ...history,
    { role: 'user', content: text },
  ]
  const userIndex = messages.length - 1
  const encoder = new TextEncoder()

  const displayModelLabel = (m: AiModelConfig) => `Auto · ${shortName(m)}`

  const settle = await reserveAiUsage(payload, user.id, 'AI 对话').catch((error: unknown) => {
    if (isBusinessRejection(error)) return fail(error.status, error.message)
    console.error('[ai] chat reservation failed', error)
    return fail(503, '积分服务暂不可用，请稍后重试')
  })
  if (settle instanceof Response) return settle

  const body$ = new ReadableStream({
    async start(controller) {
      let closed = false
      const send = (o: Record<string, unknown>) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(o)}\n`))
        } catch {
          closed = true
        }
      }
      // 看图、工具调用与深度推理期间每 8 秒发一次心跳，防止小程序、移动网络或反向代理空闲断开
      const heartbeat = setInterval(() => send({ type: 'ping' }), 8000)
      const emitMeta = () =>
        send({
          type: 'meta',
          conversationId,
          modelId: activeModel.id,
          modelName: displayModelLabel(activeModel),
        })
      emitMeta()

      const ledger = new UsageLedger()
      const toolLog: ToolLogEntry[] = []
      const pendingConvLinks: Promise<void>[] = []
      let lastLinkedProjectId: string | null = convProjectId
      const persistConversationProject = (targetProjectId: string) => {
        if (!conversationId || !targetProjectId || targetProjectId === lastLinkedProjectId) return
        lastLinkedProjectId = targetProjectId
        const cid = conversationId
        const write = payload
          .update({
            collection: 'ai-conversations',
            id: cid,
            data: { project: targetProjectId },
            overrideAccess: true,
            depth: 0,
          })
          .then(() => undefined)
          .catch((error: unknown) => {
            if (lastLinkedProjectId === targetProjectId) lastLinkedProjectId = null
            console.error('[ai] bind conversation project failed', {
              conversationId: cid,
              projectId: targetProjectId,
              error: error instanceof Error ? error.message : String(error),
            })
          })
        pendingConvLinks.push(write)
      }
      if (projectId) persistConversationProject(projectId)
      const ctx: ToolContext = {
        user,
        projectId,
        project,
        mutated: false,
        onProjectChange(proj) {
          persistConversationProject(proj.id)
          send({ type: 'project', project: proj })
        },
        images,
        visionModels,
        recordUsage: (model, usage, fallback) => ledger.add(model, usage, fallback),
        notify: (status) => send({ type: 'status', text: status }),
      }
      const promptText = () =>
        messages
          .map((m) =>
            typeof m.content === 'string'
              ? m.content
              : Array.isArray(m.content)
                ? m.content
                    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
                    .map((p) => p.text)
                    .join('\n')
                : '',
          )
          .join('\n')

      try {
        // 1) 带图任务：直接路由给 Gemini 4 Neon（主）/ GPT 6.3 Astra（备）多模态模型处理理解与工具编排；
        //    纯文字回合继续走默认 DeepSeek；图纸复用上传阶段已完成的缓存识别事实，不重复调一次视觉模型。
        let imageFactsText = ''
        let hasRecognition = false
        if (imageRefs.length) {
          const bundles = new Map<ToolImage, CachedDetectedBundle | null>()
          const floorImages = images.filter((image) => image.kind === 'floor-plan')
          if (floorImages.length) {
            send({ type: 'status', text: '正在读取图纸识别结果…' })
            await Promise.all(
              floorImages.map(async (image) => {
                const bundle = await awaitRecognition(image.mediaId, image.url)
                bundles.set(image, bundle)
                if (bundle?.summary || bundle?.vision?.status === 'done') hasRecognition = true
                if (bundle?.vision?.error) send({ type: 'status', text: bundle.vision.error })
              }),
            )
          }
          imageFactsText = images.length
            ? images.map((img, i) => imageFacts(img, i, bundles.get(img))).join('\n')
            : '- 图片读取失败，无法看图，请提示用户重新上传。'

          if (useDirectMultimodal) {
            const injected = `${BRIEF_MARKER}\n${imageFactsText}`
            messages[userIndex] = {
              role: 'user',
              content: [
                ...images.map((image) => ({
                  type: 'image_url' as const,
                  image_url: { url: image.dataUrl },
                })),
                { type: 'text' as const, text: `${text}${injected}` },
              ],
            }
            void payload
              .update({
                collection: 'ai-messages',
                id: userMsgDoc.id,
                data: { content: `${text}${injected}`.slice(0, 60000) },
                overrideAccess: true,
                depth: 0,
              })
              .catch(() => null)
          } else {
            if (!images.length) {
              send({ type: 'status', text: '图片读取失败，请重新上传后再试' })
            } else if (!visionModels.length) {
              send({ type: 'status', text: '后台尚未配置视觉模型，无法进一步看图' })
            }
            const conclusion = hasRecognition
              ? ''
              : '（本轮没有可用的视觉模型或图片读取失败，请如实说明状态，严禁推测图纸内容或点位坐标。）'
            const injected = `${BRIEF_MARKER}\n${imageFactsText}${conclusion ? `\n\n${conclusion}` : ''}`
            messages[userIndex] = { role: 'user', content: `${text}${injected}` }
            void payload
              .update({
                collection: 'ai-messages',
                id: userMsgDoc.id,
                data: { content: `${text}${injected}`.slice(0, 60000) },
                overrideAccess: true,
                depth: 0,
              })
              .catch(() => null)
          }
        }

        // 2) 主对话：流式输出 + 多步工具调用 + 出错自动切换模型
        let fullContent = ''
        let needSeparator = false
        let emittedThisTurn = false
        const pushDelta = (t: string) => {
          if (!t) return
          if (needSeparator && fullContent.trim()) {
            fullContent += '\n\n'
            send({ type: 'delta', text: '\n\n' })
          }
          needSeparator = false
          emittedThisTurn = true
          fullContent += t
          send({ type: 'delta', text: t })
        }
        const onReasoning = (t: string) => send({ type: 'reasoning', text: t })

        const fallbackToVisionBriefThenText = async (): Promise<boolean> => {
          if (
            !usingVisionChain ||
            usedBriefFallback ||
            !textModels.length ||
            request.signal.aborted
          )
            return false
          usedBriefFallback = true
          usingVisionChain = false
          let visionBrief = ''
          send({
            type: 'status',
            text: '多模态直连暂不可用，正在切换为视觉识图结论 + DeepSeek 继续处理…',
          })
          const brief = await callVision({
            images: images.map((image) => image.dataUrl),
            system: VISION_BRIEF_SYSTEM,
            prompt: buildBriefPrompt(visibleText, images),
            models: visionCandidates,
            maxTokens: 1800,
            timeoutMs: 75_000,
            hardCapMs: 120_000,
            signal: request.signal,
            recordUsage: ctx.recordUsage,
          })
          if (brief) {
            visionBrief = brief.text.trim()
            const entry: ToolLogEntry = {
              pluginId: 'vision',
              pluginName: '视觉识图',
              summary: `已由 ${shortName(brief.model)} 看图：${firstSentence(visionBrief)}`,
              details: [visionBrief.slice(0, 4000)],
            }
            toolLog.push(entry)
            send({ type: 'tool', ...entry })
          } else if (!hasRecognition) {
            send({ type: 'status', text: '视觉模型暂时无法回答本次看图问题' })
            return false
          }
          const conclusion = visionBrief || ''
          const injected = `${BRIEF_MARKER}\n${imageFactsText}${conclusion ? `\n\n${conclusion}` : ''}`
          messages[userIndex] = { role: 'user', content: `${text}${injected}` }
          ctx.visionBrief = visionBrief
          void payload
            .update({
              collection: 'ai-messages',
              id: userMsgDoc.id,
              data: { content: `${text}${injected}`.slice(0, 60000) },
              overrideAccess: true,
              depth: 0,
            })
            .catch(() => null)
          activeModel = textModels[0]
          emitMeta()
          return true
        }

        const runTurn = async (withTools: boolean): Promise<StreamTurnResult> => {
          let lastError: unknown = null
          const pool = usingVisionChain ? visionCandidates : textModels
          for (const candidate of [
            activeModel,
            ...pool.filter((model) => model.id !== activeModel.id),
          ]) {
            emittedThisTurn = false
            const input = promptText()
            let turn: StreamTurnResult | null = null
            try {
              turn = await streamTurn(candidate, messages, {
                tools: withTools ? toolDefs : undefined,
                onDelta: pushDelta,
                onReasoning,
                signal: request.signal,
                preserveImages: usingVisionChain,
              })
            } catch (error) {
              lastError = error
              if (emittedThisTurn) throw error
              try {
                const msg = await complete(candidate, messages, withTools ? toolDefs : undefined, {
                  preserveImages: usingVisionChain,
                })
                turn = {
                  content: msg.content ?? '',
                  reasoning: '',
                  tool_calls: msg.tool_calls ?? [],
                  usage: msg.usage ?? null,
                }
                if (turn.content) pushDelta(turn.content)
              } catch (error2) {
                lastError = error2
              }
            }
            if (!turn) continue
            ledger.add(candidate, turn.usage, {
              input,
              output: turn.content + turn.reasoning + JSON.stringify(turn.tool_calls),
            })
            if (candidate.id !== activeModel.id) {
              activeModel = candidate
              emitMeta()
              send({
                type: 'status',
                text: `原模型暂时不可用，已自动切换到 ${shortName(activeModel)}`,
              })
            }
            return turn
          }
          if (!emittedThisTurn && (await fallbackToVisionBriefThenText())) {
            return runTurn(withTools)
          }
          throw lastError instanceof AiError
            ? lastError
            : new AiError('AI 服务暂时不可用，请稍后重试')
        }

        let finished = false
        for (let step = 0; step < MAX_STEPS; step++) {
          if (request.signal.aborted) break
          const turn = await runTurn(toolDefs.length > 0)
          if (!turn.tool_calls.length) {
            finished = true
            break
          }
          messages.push({
            role: 'assistant',
            content: turn.content || null,
            tool_calls: turn.tool_calls,
          })
          for (const call of turn.tool_calls) {
            send({ type: 'status', text: `正在执行：${toolTitle(call.function.name)}…` })
            const r = await runTool(tools, call, ctx)
            if (r.tool) {
              ledger.tool(call.function.name)
              const entry: ToolLogEntry = {
                pluginId: r.tool.pluginId ?? 'core',
                pluginName: r.tool.pluginName,
                summary: r.summary ?? '',
                href: r.href,
                hrefLabel: r.hrefLabel,
                imageUrl: r.imageUrl,
              }
              toolLog.push(entry)
              send({ type: 'tool', ...entry })
            }
            messages.push({
              role: 'tool',
              tool_call_id: call.id,
              content: truncateToolOutput(JSON.stringify(r.output)),
            })
          }
          needSeparator = true
        }
        // 工具轮次用完或模型只调用工具不说话：再让模型不带工具总结一次
        if (!request.signal.aborted && (!finished || !fullContent.trim())) {
          if (!fullContent.trim() && toolLog.some((t) => t.pluginId !== 'vision'))
            needSeparator = false
          try {
            await runTurn(false)
          } catch (error) {
            if (!fullContent.trim() && !toolLog.length) throw error
          }
        }
        let content = stripDsml(fullContent)
        if (!content.trim() && toolLog.length) {
          content = `已完成以下操作：\n${toolLog.map((t, i) => `${i + 1}. **${t.pluginName}**：${t.summary}`).join('\n')}`
          send({ type: 'delta', text: content })
        }
        if (!content.trim()) throw new AiError('AI 没有返回内容，请重试')

        const cost = ledger.credits()
        const usage = {
          inputTokens: ledger.inputTokens,
          outputTokens: ledger.outputTokens,
          toolCalls: ledger.tools.length,
          estimated: ledger.estimated > 0,
        }
        const savedModelId = `auto:${activeModel.id}`
        // 先以 cost=0 落库，扣费成功后再定稿；402 等业务拒绝会直接抛出（消息保持 0 = 未计费）。
        const billed = await saveAssistantReplyAndCharge(payload, {
          conversationId: conversationId!,
          ownerId: user.id,
          content,
          model: savedModelId,
          toolCalls: toolLog.length ? toolLog : undefined,
          cost,
          currentBalance: me.aiCredits ?? 0,
          settle,
          reason: `AI 对话 · ${ledger.summary()}`,
          ledgerModel: activeModel.id,
        })
        if (pendingConvLinks.length) await Promise.allSettled(pendingConvLinks)
        await payload
          .update({
            collection: 'ai-conversations',
            id: conversationId!,
            data: {
              model: 'auto',
              ...(ctx.projectId ? { project: ctx.projectId } : {}),
            },
            overrideAccess: true,
            depth: 0,
          })
          .catch((error: unknown) => {
            console.error('[ai] update conversation metadata failed', {
              conversationId,
              projectId: ctx.projectId,
              error: error instanceof Error ? error.message : String(error),
            })
          })
        send({
          type: 'done',
          messageId: String(billed.messageId),
          // 只报告真正扣掉的积分：基础设施故障未记账时为 0。
          cost: billed.charged,
          usage,
          balance: billed.balance,
          mutated: ctx.mutated,
          projectId: ctx.projectId,
          modelId: activeModel.id,
          modelName: displayModelLabel(activeModel),
        })
      } catch (error) {
        // 业务拒绝（402 积分不足等）是确定性的用户可见结果，原样告诉用户；不记成 AI 故障。
        const rejected = isBusinessRejection(error)
        const errMsg = rejected
          ? (error as Error).message
          : error instanceof AiError
            ? error.message
            : 'AI 服务出错，请稍后重试'
        if (!rejected) {
          recordAiErrorDiagnostic({
            userId: String(user.id),
            userName: user.name || user.email || '用户',
            modelId: activeModel.id,
            modelName: displayModelLabel(activeModel),
            projectId: ctx.projectId,
            promptPreview: visibleText.slice(0, 120),
            errorMessage: errMsg,
          })
        }
        // code 让客户端区分「业务拒绝」和普通 AI 故障：前者即使已经流式输出过内容也要提示用户。
        send({ type: 'error', error: errMsg, ...(rejected ? { code: 'billing_rejected' } : {}) })
        if (!(error instanceof AiError) && !rejected) console.error('[ai] chat failed', error)
      } finally {
        const used = ledger.modelIds.length > 0 || ledger.tools.length > 0
        await settle(used ? ledger.credits() : 0).catch((error: unknown) => {
          console.error('[ai] chat settlement failed', error)
        })
        clearInterval(heartbeat)
        closed = true
        try {
          controller.close()
        } catch {
          // ignore if already closed
        }
      }
    },
  })

  return new Response(body$, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  })
}

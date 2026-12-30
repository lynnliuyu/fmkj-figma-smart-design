/**
 * AI 对话上传与 NDJSON 流读取客户端模块（从 ai-sidebar-dock.tsx 拆出，保持组件 < 1,000 行且便于单测）。
 */
import {
  AI_CHAT_IDLE_TIMEOUT_MS,
  AI_UPLOAD_TIMEOUT_MS,
  attachmentSummary,
  createIdleAbort,
  formatHttpChatError,
  formatHttpUploadError,
} from '@/components/ai/ai-dock-helpers'
import { compressAiImage } from '@/components/ai/ai-image-compress'
import type { AiAttachment } from '@/components/ai/ai-elements'
import { SHEET } from '@/lib/sheet-spec'

export type AiStreamEvent = { type: string; [key: string]: unknown }
export type AiAbortReason = 'user' | 'upload_timeout' | 'chat_timeout' | null

/** 发送前依次压缩并上传暂存图片附件，任何超时/413/4xx/5xx 均抛出清晰中文错误。 */
export async function uploadStagedAttachments(args: {
  attachments: AiAttachment[]
  controller: AbortController
  onStatus: (text: string) => void
  onTimeout: () => void
  onUploaded?: (updated: AiAttachment) => void
  uploadTimeoutMs?: number
}): Promise<AiAttachment[]> {
  const {
    attachments,
    controller,
    onStatus,
    onTimeout,
    onUploaded,
    uploadTimeoutMs = AI_UPLOAD_TIMEOUT_MS,
  } = args
  const nextAtts: AiAttachment[] = []
  let activeTimer: ReturnType<typeof createIdleAbort> | null = null
  const clearTimer = () => {
    activeTimer?.clear()
    activeTimer = null
  }
  try {
    for (const att of attachments) {
      if (!att.staged || !att.file) {
        nextAtts.push(att)
        continue
      }
      onStatus('正在优化图片大小…')
      const preparedFile = await compressAiImage(att.file)
      if (controller.signal.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      if (preparedFile.size > SHEET.maxUploadBytes) {
        throw new Error(
          `${att.name} 体积超过 ${Math.round(SHEET.maxUploadBytes / 1024 / 1024)}MB 限制，请裁剪或压缩后重试`,
        )
      }
      onStatus('正在上传并识别图片…')
      const form = new FormData()
      form.append('file', preparedFile)
      clearTimer()
      activeTimer = createIdleAbort(controller, uploadTimeoutMs, onTimeout)
      const uploadRes = await fetch('/ai/upload', {
        method: 'POST',
        body: form,
        signal: controller.signal,
      })
      const contentType = (uploadRes.headers.get('content-type') ?? '').toLowerCase()
      if (uploadRes.ok && contentType.includes('text/html')) {
        clearTimer()
        throw new Error(
          `${att.name} 上传失败：登录态可能已失效或网关返回异常页面，请刷新页面重新登录后重试`,
        )
      }
      const uploadData = (await uploadRes.json().catch(() => ({}))) as {
        ok?: boolean
        url?: string
        mediaId?: string
        imageKind?: string
        visionStatus?: string
        detectedPointCount?: number
        detectedSwitchCount?: number
        detectedLightCount?: number
        detectedPoints?: { type: string; x: number; y: number }[]
        error?: string
      }
      clearTimer()
      if (!uploadRes.ok || !uploadData.ok || !uploadData.url) {
        throw new Error(formatHttpUploadError(uploadRes.status, att.name, uploadData.error))
      }
      const uploaded: AiAttachment = {
        ...att,
        staged: false,
        file: undefined,
        status: 'ready',
        url: uploadData.url,
        mediaId: uploadData.mediaId,
        imageKind: uploadData.imageKind ?? 'floor-plan',
        visionStatus: uploadData.visionStatus,
        detectedPoints: uploadData.detectedPoints ?? [],
        detectedSwitchCount: uploadData.detectedSwitchCount ?? 0,
        detectedLightCount: uploadData.detectedLightCount ?? 0,
        summary: attachmentSummary(uploadData),
      }
      onUploaded?.(uploaded)
      nextAtts.push(uploaded)
    }
    return nextAtts
  } finally {
    clearTimer()
  }
}

/** 发起 /ai/chat 请求并按行消费 NDJSON 流；带空闲续期超时、尾包刷新与提前断流检出。 */
export async function readAiChatStream(args: {
  payload: Record<string, unknown>
  controller: AbortController
  onEvent: (ev: AiStreamEvent) => void
  onTimeout: () => void
  idleTimeoutMs?: number
}): Promise<void> {
  const { payload, controller, onEvent, onTimeout, idleTimeoutMs = AI_CHAT_IDLE_TIMEOUT_MS } = args
  const activeTimer = createIdleAbort(controller, idleTimeoutMs, onTimeout)
  try {
    const res = await fetch('/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    activeTimer.touch()
    if (!res.ok || !res.body) {
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      throw new Error(formatHttpChatError(res.status, data.error))
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let sawDone = false
    const dispatchLine = (line: string) => {
      if (!line.trim()) return
      const ev = JSON.parse(line) as AiStreamEvent
      if (ev.type === 'done') sawDone = true
      onEvent(ev)
    }

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        activeTimer.touch()
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) dispatchLine(line)
      }
      buffer += decoder.decode()
      if (buffer.trim()) dispatchLine(buffer)
      if (!sawDone && !controller.signal.aborted) {
        throw new Error('响应连接中断，请重试')
      }
    } finally {
      void reader.cancel().catch(() => undefined)
    }
  } finally {
    activeTimer.clear()
  }
}

/** 将终止原因转换为用户可理解的错误对象。 */
export function resolveAiRequestError(
  error: unknown,
  reason: AiAbortReason,
): Error & { code?: string } {
  if (reason === 'upload_timeout') {
    return new Error('图片上传或识别超时，请检查网络或换小一点的图片重试')
  }
  if (reason === 'chat_timeout') {
    return new Error('AI 响应超时，连接已断开，请重试')
  }
  return error as Error & { code?: string }
}

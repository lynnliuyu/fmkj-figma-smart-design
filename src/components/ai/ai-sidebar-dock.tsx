'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import {
  AlertCircle,
  ChevronDown,
  Coins,
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  Settings,
  Sparkles,
  SquarePen,
  Trash2,
  Upload,
  X,
} from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuGroup,
  DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { useToast } from '@astryxdesign/core/Toast'
import {
  attachmentSummary,
  buildSendPayload,
  FLOOR_PLAN_IMPORT_ACTIONS,
  QUICK_TEMPLATE_IDS,
  summarizeTextAttachment,
  toChat,
  type ConvSummary,
  type StoredMessage,
} from '@/components/ai/ai-dock-helpers'
import {
  AiMessageBubble,
  AiPromptComposer,
  type AiAttachment,
  type AiChatMessage,
  type AiConnectablePlugin,
  type AiModelOption,
  type AiProjectContext,
} from '@/components/ai/ai-elements'
import { AiPageSuggestions } from '@/components/ai/ai-page-suggestions'
import { GuardedLink } from '@/components/guarded-link'
import { TickScrollArea } from '@/components/tick-scrollbar'
import { dispatchAiPageAction } from '@/lib/ai-bridge'
import {
  aiDraftKey,
  draftOnKeyChange,
  getDraftStorage,
  readAiDraft,
  resolveDraftOnFailure,
  useDraftAcceptedClear,
  writeAiDraft,
  type AiDraftState,
} from '@/lib/ai-draft'
import { aiPageSuggestions, projectIdFromPath } from '@/lib/ai-page-context'
import { cn } from '@/lib/utils'
import { AI_MODELS, DEFAULT_AI_TEMPLATES } from '@/plugins/ai-copilot/templates'

export type AiDockProps = {
  floating?: boolean
  pageContext?: string
  droppedFiles?: File[]
  plugins: AiConnectablePlugin[]
  projects: AiProjectContext[]
  credits: number
  configured: boolean
  models?: AiModelOption[]
  initialInput?: string
  userId: string
  onClose?: () => void
}

const COMPOSER_TEMPLATES = DEFAULT_AI_TEMPLATES.filter((t) => QUICK_TEMPLATE_IDS.has(t.id)).map(
  ({ id, name }) => ({ id, name }),
)
const WELCOME_STARTERS = DEFAULT_AI_TEMPLATES.slice(0, 4)

/** AI 对话：真实调用服务端 /ai/chat（流式），会话和积分存在 Payload。 */
export function AiSidebarDock({
  plugins,
  projects: initialProjects,
  credits: initialCredits,
  configured,
  models: customModels,
  floating = false,
  pageContext,
  droppedFiles,
  initialInput,
  userId,
  onClose,
}: AiDockProps) {
  const availableModels = customModels?.length ? customModels : AI_MODELS
  const pathname = usePathname()
  const suggestionsPath = pageContext ?? pathname
  const router = useRouter()
  const showToast = useToast()

  const [projectList, setProjectList] = useState(initialProjects)
  useEffect(() => setProjectList(initialProjects), [initialProjects])

  const routeProjectId = projectIdFromPath(pathname)
  const [selectedProjectId, setProjectId] = useState<string | null>(null)
  const projectId = routeProjectId ?? selectedProjectId
  const [pageActionsOpen, setPageActionsOpen] = useState(false)
  const importedFiles = useRef<File[] | undefined>(undefined)

  const [connected, setConnected] = useState(() =>
    plugins.filter((p) => p.status === 'ready' && p.enabled).map((p) => p.id),
  )
  const [credits, setCredits] = useState(initialCredits)
  const [conversations, setConversations] = useState<ConvSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<AiChatMessage[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [thinking, setThinking] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [attachments, setAttachments] = useState<AiAttachment[]>([])
  const [dockDragging, setDockDragging] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => setCredits(initialCredits), [initialCredits])

  const project = projectList.find((p) => p.id === projectId) ?? null
  const activeTitle = conversations.find((c) => c.id === activeId)?.title ?? '新对话'
  const draftKey = aiDraftKey(userId, activeId)

  const [input, setInputState] = useState(
    () => initialInput || (readAiDraft(getDraftStorage(), draftKey) ?? ''),
  )
  const setInput = useCallback(
    (value: string) => {
      setInputState(value)
      writeAiDraft(getDraftStorage(), draftKey, value)
    },
    [draftKey],
  )

  const handleAcceptedClear = useCallback(
    (t: AiDraftState<AiAttachment>) => {
      setInput(t.input)
      setAttachments(t.attachments)
    },
    [setInput],
  )
  const { acceptedRef, onEvent: emitAcceptedClear } =
    useDraftAcceptedClear<AiAttachment>(handleAcceptedClear)

  const draftKeyRef = useRef(draftKey)
  const draftInitRef = useRef(false)
  useEffect(() => {
    const storage = getDraftStorage()
    if (!draftInitRef.current) {
      draftInitRef.current = true
      if (initialInput) {
        writeAiDraft(storage, draftKey, initialInput)
        return
      }
    }
    const sync = draftOnKeyChange(draftKeyRef.current, draftKey, storage, input)
    if (!sync.changed) return
    draftKeyRef.current = draftKey
    setInputState(sync.value)
  }, [draftKey, initialInput, input])

  const liveDraftRef = useRef({ input, attachments })
  useLayoutEffect(() => {
    liveDraftRef.current = { input, attachments }
  }, [input, attachments])

  useEffect(() => {
    void (async () => {
      const res = await fetch('/ai/conversations').catch(() => null)
      const data = (await res?.json().catch(() => null)) as { conversations?: ConvSummary[] } | null
      if (data?.conversations) setConversations(data.conversations)
    })()
  }, [])

  useEffect(() => {
    scroller.current?.scrollTo({ top: messages.length ? scroller.current.scrollHeight : 0 })
  }, [messages])

  async function openConversation(id: string) {
    if (streaming) return
    setActiveId(id)
    setLoadingHistory(true)
    setMessages([])
    try {
      const res = await fetch(`/ai/conversations/${id}`)
      const data = (await res.json()) as { messages?: StoredMessage[]; error?: string }
      if (!res.ok || !data.messages) throw new Error(data.error)
      setMessages(data.messages.map((m) => toChat(m, availableModels)))
    } catch {
      showToast({ body: '读取会话失败', type: 'error' })
    } finally {
      setLoadingHistory(false)
    }
  }

  function startNew() {
    if (streaming) return
    setActiveId(null)
    setMessages([])
    setAttachments([])
  }

  async function deleteConversation(id: string) {
    const res = await fetch(`/ai/conversations/${id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) {
      showToast({ body: '删除失败', type: 'error' })
      return
    }
    setConversations((prev) => prev.filter((c) => c.id !== id))
    if (id === activeId) startNew()
  }

  const pollRecognition = useCallback(async (attId: string, mediaId: string) => {
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 3000))
      const res = await fetch(`/ai/upload?mediaId=${encodeURIComponent(mediaId)}`, {
        cache: 'no-store',
      }).catch(() => null)
      const data = (await res?.json().catch(() => null)) as {
        ok?: boolean
        status?: string
        imageKind?: string
        detectedPointCount?: number
        detectedSwitchCount?: number
        detectedLightCount?: number
      } | null
      if (!data?.ok || data.status === 'pending') continue
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === attId
            ? {
                ...a,
                visionStatus: data.status,
                detectedSwitchCount: data.detectedSwitchCount ?? a.detectedSwitchCount,
                detectedLightCount: data.detectedLightCount ?? a.detectedLightCount,
                summary: attachmentSummary({
                  ...data,
                  imageKind: data.imageKind ?? 'floor-plan',
                  visionStatus: data.status,
                }),
              }
            : a,
        ),
      )
      return
    }
  }, [])

  const handleAddFiles = useCallback(
    async (fileList: FileList | File[]) => {
      for (const file of Array.from(fileList)) {
        const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const lower = file.name.toLowerCase()
        const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|dxf)$/i.test(lower)
        const isJson = file.type === 'application/json' || /\.(json|excalidraw)$/i.test(lower)
        const isText = file.type.startsWith('text/') || /\.(csv|txt|md|tsv)$/i.test(lower)

        if (!isImage && !isJson && !isText) {
          showToast({
            body: `暂不支持「${file.name}」，请拖入 PNG/JPG 户型图、CAD .dxf 文件、JSON 点位文件或 CSV/TXT 清单`,
            type: 'error',
          })
          continue
        }

        if (isImage) {
          const isDxf = /\.dxf$/i.test(lower)
          setAttachments((prev) => [
            ...prev,
            {
              id,
              name: file.name,
              kind: 'image',
              size: file.size,
              status: 'uploading',
              url: isDxf ? undefined : URL.createObjectURL(file),
              summary: isDxf ? '解析 CAD 中…' : '上传识图中…',
            },
          ])
          try {
            const form = new FormData()
            form.append('file', file)
            const res = await fetch('/ai/upload', { method: 'POST', body: form })
            const data = (await res.json().catch(() => ({}))) as {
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
            if (!res.ok || !data.ok || !data.url) throw new Error(data.error ?? '上传失败')
            setAttachments((prev) =>
              prev.map((a) =>
                a.id === id
                  ? {
                      ...a,
                      status: 'ready',
                      url: data.url,
                      mediaId: data.mediaId,
                      imageKind: data.imageKind ?? 'floor-plan',
                      visionStatus: data.visionStatus,
                      detectedPoints: data.detectedPoints ?? [],
                      detectedSwitchCount: data.detectedSwitchCount ?? 0,
                      detectedLightCount: data.detectedLightCount ?? 0,
                      summary: attachmentSummary(data),
                    }
                  : a,
              ),
            )
            if (data.visionStatus === 'pending' && data.mediaId) {
              void pollRecognition(id, data.mediaId)
            }
          } catch (err) {
            showToast({
              body: `${file.name}：${(err as Error).message || '上传失败'}`,
              type: 'error',
            })
            setAttachments((prev) => prev.filter((a) => a.id !== id))
          }
          continue
        }

        try {
          const trimmed = (await file.text()).trim()
          if (!trimmed) {
            showToast({ body: `${file.name} 内容为空`, type: 'error' })
            continue
          }
          setAttachments((prev) => [
            ...prev,
            {
              id,
              name: file.name,
              kind: isJson ? 'json' : 'text',
              size: file.size,
              status: 'ready',
              textContent: trimmed.slice(0, 24000),
              summary: summarizeTextAttachment(trimmed, isJson, file.size),
            },
          ])
        } catch {
          showToast({ body: `读取文件 ${file.name} 失败`, type: 'error' })
        }
      }
    },
    [pollRecognition, showToast],
  )

  useEffect(() => {
    if (!droppedFiles || importedFiles.current === droppedFiles) return
    importedFiles.current = droppedFiles
    void handleAddFiles(droppedFiles)
  }, [droppedFiles, handleAddFiles])

  function pickTemplate(id: string) {
    const tpl = DEFAULT_AI_TEMPLATES.find((t) => t.id === id)
    if (!tpl) return
    setConnected((prev) => Array.from(new Set([...prev, ...tpl.requiredPlugins])))
    setInput(tpl.promptTemplate)
  }

  async function send(raw: string) {
    const readyAtts = attachments.filter((a) => a.status === 'ready')
    const text = raw.trim()
    if ((!text && !readyAtts.length) || streaming) return
    if (!configured) {
      showToast({ body: '还没有配置 AI 密钥', type: 'error' })
      return
    }
    if (credits < 1) {
      showToast({ body: '积分已用完，请在「会员与积分」页兑换或联系管理员发放', type: 'error' })
      return
    }

    const { displayPrompt, fullPayloadMessage } = buildSendPayload(text, readyAtts)
    const draftSnapshot = { input, attachments }
    const now = new Date().toISOString()
    const replyId = `pending-${Date.now()}`

    setMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: 'user',
        content: displayPrompt,
        rawContent: fullPayloadMessage,
        createdAt: now,
        attachments: readyAtts.map(({ id, name, kind, url, summary }) => ({
          id,
          name,
          kind,
          url,
          summary,
        })),
      },
      {
        id: replyId,
        role: 'assistant',
        content: '',
        createdAt: now,
        modelName: '智能自动',
        toolCalls: [],
      },
    ])

    acceptedRef.current = false
    setStreaming(true)
    setThinking(true)
    setStatusText(readyAtts.some((a) => a.kind === 'image') ? '正在由视觉模型看图…' : '')
    const patchReply = (fn: (m: AiChatMessage) => AiChatMessage) =>
      setMessages((prev) => prev.map((m) => (m.id === replyId ? fn(m) : m)))
    const dropReply = () => setMessages((prev) => prev.filter((m) => m.id !== replyId || m.content))

    const controller = new AbortController()
    abortRef.current = controller
    let latestProjectId: string | null = projectId
    let touchedPointMap = false

    try {
      const res = await fetch('/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: activeId,
          message: fullPayloadMessage,
          modelId: 'auto',
          projectId,
          pluginIds: connected,
          pagePath: suggestionsPath,
        }),
        signal: controller.signal,
      })
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error ?? '发送失败，请稍后重试')
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.trim()) continue
          const ev = JSON.parse(line) as { type: string; [k: string]: unknown }
          if (ev.type === 'error') {
            const err = new Error(String(ev.error)) as Error & { code?: string }
            err.code = typeof ev.code === 'string' ? ev.code : undefined
            throw err
          }
          emitAcceptedClear(ev.type)
          if (ev.type === 'meta' && typeof ev.conversationId === 'string') {
            const cid = ev.conversationId
            if (!activeId) {
              setActiveId(cid)
              setConversations((prev) => [
                { id: cid, title: displayPrompt.slice(0, 30) },
                ...prev.filter((c) => c.id !== cid),
              ])
            }
            if (typeof ev.modelName === 'string' && ev.modelName) {
              patchReply((m) => ({ ...m, modelName: String(ev.modelName) }))
            }
          } else if (ev.type === 'tool') {
            const href = typeof ev.href === 'string' ? ev.href : undefined
            if (href?.includes('/point-map')) touchedPointMap = true
            patchReply((m) => ({
              ...m,
              toolCalls: [
                ...(m.toolCalls ?? []),
                {
                  pluginId: String(ev.pluginId),
                  pluginName: String(ev.pluginName),
                  action: '',
                  summary: String(ev.summary ?? ''),
                  details: Array.isArray(ev.details)
                    ? (ev.details as unknown[]).filter((d): d is string => typeof d === 'string')
                    : [],
                  href,
                  hrefLabel: ev.hrefLabel as string | undefined,
                  imageUrl: typeof ev.imageUrl === 'string' ? ev.imageUrl : undefined,
                },
              ],
            }))
          } else if (ev.type === 'project' && ev.project && typeof ev.project === 'object') {
            const p = ev.project as AiProjectContext
            latestProjectId = p.id
            setProjectList((prev) => [p, ...prev.filter((x) => x.id !== p.id)])
            setProjectId(p.id)
          } else if (ev.type === 'status' && typeof ev.text === 'string') {
            setStatusText(ev.text)
          } else if (ev.type === 'reasoning' && typeof ev.text === 'string') {
            const piece = ev.text
            setThinking(false)
            patchReply((m) => ({ ...m, reasoning: (m.reasoning ?? '') + piece }))
          } else if (ev.type === 'delta') {
            setThinking(false)
            setStatusText('')
            patchReply((m) => ({ ...m, content: m.content + String(ev.text) }))
          } else if (ev.type === 'done') {
            patchReply((m) => ({
              ...m,
              id: String(ev.messageId),
              cost: Number(ev.cost),
              ...(typeof ev.modelName === 'string' && ev.modelName
                ? { modelName: String(ev.modelName) }
                : {}),
            }))
            if (typeof ev.balance === 'number') setCredits(ev.balance)
            if (ev.mutated) {
              if (
                touchedPointMap &&
                latestProjectId &&
                pathname !== `/projects/${latestProjectId}/point-map`
              ) {
                router.push(`/projects/${latestProjectId}/point-map`)
              } else {
                router.refresh()
              }
            }
          }
        }
      }
    } catch (error) {
      const err = error as Error & { code?: string }
      const decision = resolveDraftOnFailure(
        acceptedRef.current,
        getDraftStorage(),
        draftKey,
        draftSnapshot,
        () => liveDraftRef.current,
      )
      if (decision.kind === 'restore-draft') {
        setInputState(decision.draft.input)
        setAttachments(decision.draft.attachments)
        dropReply()
      }
      if (err.name === 'AbortError') {
        dropReply()
      } else if (err.code === 'billing_rejected') {
        showToast({ body: err.message || '积分不足，本次回复未计费', type: 'error' })
      } else if (decision.kind === 'restore-draft') {
        showToast({ body: err.message || '发送失败，请稍后重试', type: 'error' })
      } else {
        patchReply((m) =>
          m.content
            ? m
            : { ...m, content: `发送失败：${err.message || '请稍后重试'}`, error: true },
        )
      }
    } finally {
      setStreaming(false)
      setThinking(false)
      setStatusText('')
      abortRef.current = null
    }
  }

  function regenerate(assistantId: string) {
    const idx = messages.findIndex((m) => m.id === assistantId)
    for (let i = idx - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.role === 'user') {
        void send(m.rawContent ?? m.content)
        return
      }
    }
  }

  function submit(raw: string, fromComposer = false) {
    if (streaming || attachments.some((a) => a.status === 'uploading')) return
    const command = raw
      .trim()
      .replace(/^(?:请(?:帮我)?\s*)?(?:打开|查看)?\s*/, '')
      .replace(/[。！!]$/, '')
    const suggestion =
      floating &&
      aiPageSuggestions(suggestionsPath).find(
        (item) =>
          'action' in item &&
          (item.label === command ||
            (item.action === 'generate-points' && command === '生成点位') ||
            (item.action === 'sync-quote' && /^(同步报价|生成报价)$/.test(command))),
      )
    if (suggestion && 'action' in suggestion && routeProjectId) {
      if (dispatchAiPageAction(suggestion.action, routeProjectId)) {
        if (fromComposer) setInput('')
        onClose?.()
      } else {
        showToast({ body: '当前页面无法执行此操作', type: 'error' })
      }
      return
    }
    void send(raw)
  }

  const uploadingAny = attachments.some((a) => a.status === 'uploading')
  const pageSuggestions = (
    <AiPageSuggestions
      pathname={suggestionsPath}
      onPrompt={(prompt) => void send(prompt)}
      onAction={submit}
      compact={messages.length > 0}
      sending={streaming || uploadingAny}
      onPick={() => setPageActionsOpen(false)}
    />
  )

  const hasReadyFloorPlan =
    !streaming &&
    attachments.some(
      (a) =>
        a.status === 'ready' &&
        a.kind === 'image' &&
        (a.imageKind ?? 'floor-plan') === 'floor-plan',
    )

  const floorPlanImportBar = hasReadyFloorPlan ? (
    <div className="mb-2 flex flex-wrap items-center gap-1.5 px-1">
      <span className="text-[11px] text-muted-foreground">一键导入：</span>
      {FLOOR_PLAN_IMPORT_ACTIONS.map((action) => (
        <Button
          key={action.label}
          type="button"
          variant={action.variant}
          size="sm"
          label={action.label}
          className={cn(
            'rounded-full text-xs',
            action.variant === 'secondary' && 'text-muted-foreground',
          )}
          onClick={() => void send(action.prompt)}
        />
      ))}
    </div>
  ) : null

  const unconfiguredNotice = !configured ? (
    <div className="flex w-full items-start gap-2 rounded-[16px] border border-dashed border-border-strong bg-[var(--openui-sunk)] p-3 text-left text-xs text-muted-foreground">
      <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
      <span>尚未配置 AI 密钥，请联系管理员在后台配置。</span>
    </div>
  ) : null

  const composerElement = (
    <AiPromptComposer
      value={input}
      onChange={setInput}
      onSubmit={() => submit(input, true)}
      streaming={streaming}
      onStop={() => abortRef.current?.abort()}
      plugins={plugins}
      connectedPluginIds={connected}
      onTogglePlugin={(id) =>
        setConnected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
      }
      projects={projectList}
      selectedProjectId={projectId}
      onSelectProject={routeProjectId ? undefined : setProjectId}
      templates={COMPOSER_TEMPLATES}
      onPickTemplate={pickTemplate}
      attachments={attachments}
      onAddFiles={(files) => void handleAddFiles(files)}
      onRemoveAttachment={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
    />
  )

  const isStandaloneWelcome = !floating && !loadingHistory && messages.length === 0

  return (
    <div
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return
        e.preventDefault()
        setDockDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        setDockDragging(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer?.files?.length) return
        e.preventDefault()
        setDockDragging(false)
        void handleAddFiles(e.dataTransfer.files)
      }}
      data-slot="ai-sidebar-dock"
      data-floating={floating ? 'true' : 'false'}
      className="relative flex h-full min-h-0 flex-col bg-[var(--openui-surface)] text-foreground"
    >
      <header
        data-slot="ai-panel-header"
        className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-2.5"
      >
        <DropdownMenu
          menuWidth="16rem"
          placement="below"
          renderTrigger={(props) => (
            <button
              {...props}
              type="button"
              aria-label={`AI 对话：${activeTitle}`}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--openui-highlight)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <MessageSquareText className="size-4 shrink-0 text-[var(--openui-accent-text)]" />
              <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-foreground">
                {activeTitle}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          )}
        >
          <DropdownMenuGroup title="最近对话">
            {conversations.length === 0 ? <DropdownMenuItem label="还没有对话" isDisabled /> : null}
            {conversations.map((c) => (
              <DropdownMenuItem
                key={c.id}
                label={
                  <span className={cn('truncate', c.id === activeId && 'font-medium')}>
                    {c.title}
                  </span>
                }
                onClick={() => void openConversation(c.id)}
              />
            ))}
          </DropdownMenuGroup>
        </DropdownMenu>

        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          label="新对话"
          tooltip="新对话"
          onClick={startNew}
          icon={<SquarePen />}
        />
        <DropdownMenu
          placement="below"
          alignment="end"
          menuWidth="12rem"
          renderTrigger={(props) => (
            <IconButton
              {...props}
              type="button"
              variant="ghost"
              size="sm"
              label="更多"
              tooltip="更多"
              icon={<MoreHorizontal />}
            />
          )}
        >
          <DropdownMenuGroup title={<span className="tabular-nums">剩余 {credits} 积分</span>} />
          <DropdownMenuDivider />
          <DropdownMenuItem
            label="删除当前对话"
            icon={<Trash2 className="size-4" />}
            variant="destructive"
            isDisabled={!activeId}
            onClick={() => {
              if (activeId) void deleteConversation(activeId)
            }}
          />
        </DropdownMenu>

        {onClose ? (
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            label="关闭 AI 会话"
            tooltip="关闭 AI 会话"
            icon={<X />}
            onClick={onClose}
          />
        ) : null}
      </header>

      <section data-slot="ai-panel-content" className="relative flex min-h-0 flex-1 flex-col">
        {dockDragging ? (
          <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-[var(--openui-accent)] bg-[var(--openui-surface)]/95 p-6 text-center shadow-sm">
            <div className="flex size-10 items-center justify-center rounded-full bg-[var(--openui-accent-soft)] text-[var(--openui-accent-text)]">
              <Upload className="size-5" />
            </div>
            <p className="text-sm font-medium text-foreground">松开上传文件</p>
            <p className="text-xs text-muted-foreground">支持户型图、点位 JSON、CSV / TXT 清单</p>
          </div>
        ) : null}

        {isStandaloneWelcome ? (
          <TickScrollArea
            className="min-h-0 flex-1"
            viewportRef={scroller}
            viewportClassName="relative flex flex-col items-center justify-center px-6 py-8"
            data-slot="ai-welcome-screen"
            label="AI 欢迎页滚动刻度"
          >
            <div aria-hidden className="openui-welcome-dither" />
            <div className="relative z-10 flex w-full max-w-[680px] flex-col items-center gap-5 text-center">
              {unconfiguredNotice}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--openui-accent-soft)] px-3 py-1 text-xs font-medium text-[var(--openui-accent-text)]">
                <Sparkles aria-hidden className="size-3.5" />
                <span>繁梦空间 · AI 原生全屋智能设计台</span>
              </span>
              <h1 className="text-[26px] leading-[1.2] font-semibold tracking-[-0.03em] text-foreground sm:text-[30px]">
                丢一张户型图，剩下的交给繁梦 AI。
              </h1>
              <p className="-mt-2 max-w-[540px] text-sm text-muted-foreground">
                {project ? `当前关联「${project.name}」 · ` : ''}
                自动完成点位规划、对接真实产品库、生成 2D/3D 方案与精准报价
              </p>
              <div className="w-full text-left">
                {floorPlanImportBar}
                {composerElement}
              </div>
              <div className="flex w-full flex-col gap-2 text-left">
                <p className="px-1 text-xs font-medium text-muted-foreground">常用任务</p>
                <div
                  data-slot="ai-starter-grid"
                  className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2"
                >
                  {WELCOME_STARTERS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      data-slot="ai-starter-card"
                      onClick={() => pickTemplate(t.id)}
                      className="flex min-w-0 flex-col gap-1 rounded-[18px] border border-border bg-[var(--openui-sunk)] px-4 py-3.5 text-left transition-all hover:-translate-y-0.5 hover:border-border-strong hover:bg-[var(--openui-surface)] hover:shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
                    >
                      <strong className="truncate text-[13px] font-semibold text-foreground">
                        {t.name}
                      </strong>
                      <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {t.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </TickScrollArea>
        ) : (
          <>
            <TickScrollArea
              className="min-h-0 flex-1"
              viewportRef={scroller}
              viewportClassName="flex flex-col gap-4 px-4 py-4"
              tickCount={floating ? 18 : 21}
              data-slot="ai-messages-scroller"
              label="AI 对话滚动刻度"
            >
              <div
                className={cn('flex w-full flex-col gap-4', !floating && 'mx-auto max-w-[760px]')}
              >
                {unconfiguredNotice}
                {loadingHistory ? (
                  <div className="flex flex-1 items-center justify-center py-12">
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex w-full flex-col gap-3.5 animate-enter">
                    <div className="rounded-[18px] border border-border bg-[var(--openui-sunk)] p-4">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--openui-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--openui-accent-text)]">
                        <Sparkles aria-hidden className="size-3" />
                        <span>繁梦 AI 副驾</span>
                      </span>
                      <p className="mt-2 text-sm font-medium text-foreground">
                        {project
                          ? `正在协助「${project.name}」`
                          : '描述需求，或直接拖入户型图与清单'}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        可实时联动当前页面的点位、产品库选型与报价单，支持直接拖拽文件识图。
                      </p>
                    </div>
                    {pageSuggestions}
                  </div>
                ) : (
                  messages.map((m, idx) => {
                    const isLastReply = m.role === 'assistant' && idx === messages.length - 1
                    if (m.role === 'assistant' && !m.content && !m.reasoning && thinking) {
                      return (
                        <div key={m.id} className="flex flex-col gap-1.5">
                          {m.toolCalls?.map((c, i) => (
                            <span key={i} className="text-xs text-muted-foreground">
                              {c.summary
                                ? `${c.pluginName}：${c.summary}`
                                : `已使用 ${c.pluginName}`}
                            </span>
                          ))}
                          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin" />
                            {statusText || '正在回复…'}
                          </span>
                        </div>
                      )
                    }
                    return (
                      <div key={m.id} className="flex flex-col gap-1.5">
                        <AiMessageBubble
                          message={m}
                          isLast={isLastReply && !streaming}
                          onRegenerate={
                            !streaming && m.role === 'assistant'
                              ? () => regenerate(m.id)
                              : undefined
                          }
                          onQuickAction={!streaming ? (prompt) => void send(prompt) : undefined}
                        />
                        {isLastReply && streaming && statusText ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Loader2 className="size-3 animate-spin" />
                            {statusText}
                          </span>
                        ) : null}
                      </div>
                    )
                  })
                )}
              </div>
            </TickScrollArea>

            <div className="shrink-0 px-4 pt-1.5 pb-3.5">
              <div className={cn('w-full', !floating && 'mx-auto max-w-[760px]')}>
                {floating && messages.length > 0 ? (
                  <section className="mb-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      label="本页功能"
                      aria-expanded={pageActionsOpen}
                      onClick={() => setPageActionsOpen(!pageActionsOpen)}
                      icon={<ChevronDown />}
                    />
                    {pageActionsOpen ? (
                      <section className="mt-1 max-h-36 overflow-y-auto">{pageSuggestions}</section>
                    ) : null}
                  </section>
                ) : null}
                {floorPlanImportBar}
                {composerElement}
              </div>
            </div>
          </>
        )}

        <footer
          data-slot="ai-panel-footer"
          className={cn(
            'flex shrink-0 items-center gap-1 border-t border-border px-3 text-xs text-muted-foreground',
            floating ? 'h-10' : 'h-11',
          )}
        >
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <Coins className="size-3.5 shrink-0" />
            <span className="truncate">
              剩余{' '}
              <span className="font-medium tabular-nums text-foreground">
                {credits.toLocaleString('zh-CN')}
              </span>{' '}
              积分
            </span>
          </span>
          <GuardedLink
            href="/membership"
            className="inline-flex h-7 shrink-0 items-center justify-center rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground"
          >
            会员
          </GuardedLink>
          <GuardedLink
            href="/settings"
            aria-label="设置"
            title="设置"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground"
          >
            <Settings className="size-3.5" />
          </GuardedLink>
        </footer>
      </section>
    </div>
  )
}

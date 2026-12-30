'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  ArrowUp,
  Blocks,
  Check,
  Copy,
  FileCode2,
  FileText,
  FolderKanban,
  ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Upload,
  X,
} from 'lucide-react'

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuDivider,
  DropdownMenuItem,
  DropdownMenuSubMenu,
} from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { sanitizeSafeAiHref, sanitizeSafeAiImageUrl } from '@/components/ai/ai-dock-helpers'
import { cn } from '@/lib/utils'

import { MarkdownText } from './markdown'

export type AiModelOption = {
  id: string
  name: string
  provider: string
  tag: string
  cost: number
  reasoning?: boolean
  description: string
}
export type AiConnectablePlugin = {
  id: string
  name: string
  description: string
  status: 'ready' | 'coming-soon'
  enabled: boolean
  where: string
  provides: string[]
}
export type AiProjectContext = {
  id: string
  name: string
  customerName: string | null
  platform: string | null
  pointCount: number
}
export type AiToolCall = {
  pluginId: string
  pluginName: string
  action?: string
  summary?: string | null
  details?: string[] | null
  href?: string | null
  hrefLabel?: string | null
  imageUrl?: string | null
}
export type AiAttachment = {
  id: string
  name: string
  kind: 'image' | 'json' | 'text'
  size: number
  status: 'uploading' | 'ready' | 'error'
  /** 仅本地暂存待发送（拖图/选图阶段绝不提前上传或触发 AI 识图） */
  staged?: boolean
  /** 待发送的原始文件引用（发送时才正式上传至 /ai/upload） */
  file?: File
  url?: string
  mediaId?: string
  detectedPoints?: { type: string; x: number; y: number }[]
  imageKind?: string
  visionStatus?: string
  detectedSwitchCount?: number
  detectedLightCount?: number
  textContent?: string
  summary?: string
  error?: string
}
export type AiChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  rawContent?: string
  createdAt: string
  modelName?: string
  cost?: number
  reasoning?: string
  toolCalls?: AiToolCall[]
  attachments?: Pick<AiAttachment, 'id' | 'name' | 'kind' | 'url' | 'summary'>[]
  error?: boolean
}

type Suggestion = { label: string; prompt: string }
type SuggestionPair = readonly [label: string, prompt: string]

const toSuggestions = (pairs: readonly SuggestionPair[]): Suggestion[] =>
  pairs.map(([label, prompt]) => ({ label, prompt }))

const FOLLOW_UP_RULES: ReadonlyArray<{
  match: (calls: AiToolCall[]) => boolean
  items: readonly SuggestionPair[]
}> = [
  {
    match: (calls) => calls.some((c) => /\/point-map/.test(c.href ?? '')),
    items: [
      [
        '视觉智能布点',
        '请用视觉智能布点，按设计规范为当前户型规划 AP、窗帘、传感器、网关、中控屏等智能设备点位',
      ],
      ['智能选型并出报价', '请按标准档为当前项目一键智能选型，并直接生成报价单'],
      ['生成 3D 空间', '请基于当前项目的户型与点位生成可交互 3D 空间视图'],
    ],
  },
  {
    match: (calls) => calls.some((c) => /\/quotes/.test(c.href ?? '')),
    items: [
      ['生成施工合同', '请根据当前报价单生成施工合同（默认三期付款）'],
      ['检查点位完整度', '请检查当前项目每个房间的点位配置是否完整，列出缺失项和优化建议'],
      ['导出报价单', '请给我当前项目报价单与方案的打印/导出链接'],
    ],
  },
  {
    match: (calls) => calls.some((c) => /\/contract/.test(c.href ?? '')),
    items: [
      ['导出合同', '请给我当前项目合同的打印/导出链接'],
      ['生成方案演示', '请为当前项目推荐合适的方案模板并给出方案演示链接'],
    ],
  },
  {
    match: (calls) => calls.some((c) => Boolean(c.imageUrl)),
    items: [
      ['换个风格再来一张', '保持空间和构图，换一种设计风格再生成一张效果图'],
      ['改成夜间灯光氛围', '保持空间和构图，改成夜间灯光氛围再生成一张'],
      ['生成横版效果图', '把刚才的画面生成一张 1536*1024 的横版效果图'],
    ],
  },
]

const ICON_BTN_CLASS =
  'inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden'
const SEND_BTN_CLASS =
  'inline-flex size-[34px] shrink-0 items-center justify-center rounded-full bg-[var(--openui-inverted-bg)] text-[var(--openui-text-inverted)] transition-[opacity,transform] hover:opacity-85 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-35'
const SURFACE_CARD = 'rounded-[14px] border border-border bg-[var(--openui-surface)]'

/** 从历史消息文本中分离出用户可见正文与附带的附件摘要 */
function parseStoredUserContent(raw: unknown): {
  text: string
  fileBadges: { name: string; kind: string; url?: string }[]
} {
  let safeRaw = typeof raw === 'string' ? raw : ''
  const briefIdx = safeRaw.indexOf('\n\n【视觉识图结论】')
  if (briefIdx !== -1) safeRaw = safeRaw.slice(0, briefIdx)
  const marker = '\n\n【已上传附件】'
  const idx = safeRaw.indexOf(marker)
  if (idx === -1) return { text: safeRaw, fileBadges: [] }
  const badges: { name: string; kind: string; url?: string }[] = []
  for (const line of safeRaw.slice(idx + marker.length).split('\n')) {
    const imgMatch = /^- \[图片\] ([^\s(]+).*?URL:\s*(\/api\/media\/file\/[^\s,)]+)/.exec(line)
    if (imgMatch) {
      badges.push({ name: imgMatch[1], kind: 'image', url: imgMatch[2] })
      continue
    }
    const fileMatch = /^- \[(JSON|文本清单)\] ([^\s(]+)/.exec(line)
    if (fileMatch)
      badges.push({ name: fileMatch[2], kind: fileMatch[1] === 'JSON' ? 'json' : 'text' })
  }
  return { text: safeRaw.slice(0, idx).trim(), fileBadges: badges }
}

/** 根据这条回复执行过的工具，给出可一键发送的下一步（只在最后一条回复下显示） */
export function followUpSuggestions(message: AiChatMessage): Suggestion[] {
  const calls = Array.isArray(message.toolCalls)
    ? message.toolCalls.filter((c): c is AiToolCall => Boolean(c && typeof c === 'object'))
    : []
  if (!calls.length || message.error) return []
  const matched = FOLLOW_UP_RULES.find((rule) => rule.match(calls))
  if (matched) return toSuggestions(matched.items)
  const vision = calls.find((c) => c.pluginId === 'vision')
  if (!vision) return []
  const detail =
    Array.isArray(vision.details) && typeof vision.details[0] === 'string' ? vision.details[0] : ''
  if (/报价|单价|清单/.test(detail)) {
    return toSuggestions([
      ['生成对比报价单', '请按看图转写的外店报价明细，在当前项目生成对比报价单并分析差价'],
    ])
  }
  if (/户型|开关|房间|点位|图例/.test(detail)) {
    return toSuggestions([
      ['添加到项目点位图', '请基于这张户型图创建或更新项目点位图，并规划全屋智能点位'],
      ['视觉智能布点', '请用视觉智能布点，按设计规范为这张户型规划 AP、窗帘、传感器等智能设备点位'],
    ])
  }
  return toSuggestions([['据此生成效果图', '请参考这张图片生成一张全屋智能场景效果图']])
}

function AttachmentGlyph({
  kind,
  name,
  url,
  status,
  imgClass,
  iconClass,
}: {
  kind: string
  name: string
  url?: string
  status?: AiAttachment['status']
  imgClass: string
  iconClass: string
}) {
  const [imgFailed, setImgFailed] = useState(false)
  useEffect(() => {
    setImgFailed(false)
  }, [url])
  if (status === 'uploading') {
    return <Loader2 className={cn(iconClass, 'animate-spin text-muted-foreground')} />
  }
  if (kind === 'image' && url && !imgFailed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={name} className={imgClass} onError={() => setImgFailed(true)} />
    )
  }
  if (kind === 'image')
    return <ImageIcon className={cn(iconClass, 'text-[var(--openui-accent-text)]')} />
  if (kind === 'json')
    return <FileCode2 className={cn(iconClass, 'text-[var(--openui-accent-text)]')} />
  return <FileText className={cn(iconClass, 'text-muted-foreground')} />
}

function OpenUiToolCallCard({ call }: { call: AiToolCall }) {
  const details = Array.isArray(call.details)
    ? call.details.filter((line): line is string => typeof line === 'string')
    : []
  const shortHighlights = details
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 4)
  const pluginName =
    typeof call.pluginName === 'string' && call.pluginName.trim() ? call.pluginName : '工具'
  const summary = typeof call.summary === 'string' ? call.summary : ''
  const imageUrl = sanitizeSafeAiImageUrl(call.imageUrl) ?? null
  const href = sanitizeSafeAiHref(call.href) ?? null

  return (
    <div
      data-slot="openui-sunk-card"
      className="flex flex-col gap-3 rounded-[20px] border border-border bg-[var(--openui-sunk)] p-4"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Blocks aria-hidden className="size-3.5 shrink-0 text-[var(--openui-accent-text)]" />
            <h4 className="truncate text-[13.5px] font-semibold tracking-[-0.015em] text-foreground">
              {pluginName}
            </h4>
          </div>
          {summary ? (
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{summary}</p>
          ) : null}
        </div>
        <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--openui-success-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--openui-success)]">
          已执行
        </span>
      </div>

      {shortHighlights.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {shortHighlights.map((item, idx) => (
            <div key={idx} className={cn(SURFACE_CARD, 'px-3 py-2 text-xs text-foreground')}>
              {item}
            </div>
          ))}
        </div>
      ) : null}

      {details[0] ? (
        <details className={cn(SURFACE_CARD, 'px-3 py-2')}>
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground select-none hover:text-foreground">
            {call.pluginId === 'vision' ? '查看视觉识图结论' : '查看执行详情'}
          </summary>
          <MarkdownText text={details[0]} className="mt-2 text-xs text-foreground" />
        </details>
      ) : null}

      {imageUrl ? (
        <a
          href={imageUrl}
          target="_blank"
          rel="noreferrer"
          className={cn(SURFACE_CARD, 'block w-fit overflow-hidden')}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageUrl} alt="AI 生成图片" className="max-h-64 max-w-full object-contain" />
        </a>
      ) : null}

      {href ? (
        <Link
          href={href}
          className={cn(
            SURFACE_CARD,
            'flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-foreground transition-all hover:border-border-strong hover:shadow-2xs',
          )}
        >
          <span className="truncate">{call.hrefLabel ?? '查看详情'}</span>
          <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        </Link>
      ) : null}
    </div>
  )
}

/** 一条消息：OpenUI 风格用户右侧非对称气泡 + AI 标识头/正文/Sunk 工具卡/FollowUp 胶囊组。 */
export function AiMessageBubble({
  message,
  onRegenerate,
  onQuickAction,
  isLast = false,
}: {
  message: AiChatMessage
  onRegenerate?: () => void
  onQuickAction?: (prompt: string) => void
  isLast?: boolean
}) {
  const [copied, setCopied] = useState(false)
  if (message.role === 'user') {
    const parsed = parseStoredUserContent(message.content)
    const items =
      message.attachments?.map(({ name, kind, url }) => ({ name, kind, url })) ?? parsed.fileBadges
    return (
      <div className="flex justify-end">
        <div className="flex max-w-[86%] flex-col items-end gap-1.5">
          {items.length > 0 ? (
            <div className="flex flex-wrap justify-end gap-1.5">
              {items.map((att, i) => (
                <div
                  key={`${att.name}-${i}`}
                  className={cn(
                    SURFACE_CARD,
                    'flex items-center gap-2 px-2.5 py-1.5 text-xs shadow-2xs',
                  )}
                >
                  <AttachmentGlyph
                    kind={att.kind}
                    name={att.name}
                    url={att.url}
                    imgClass="size-8 rounded-lg object-cover"
                    iconClass="size-4 shrink-0"
                  />
                  <span className="max-w-40 truncate font-medium text-foreground">{att.name}</span>
                </div>
              ))}
            </div>
          ) : null}
          {parsed.text ? (
            <div className="rounded-[18px] rounded-br-[6px] bg-[var(--openui-chat-user-bg)] px-4 py-2.5 text-[13.5px] leading-[1.55] whitespace-pre-wrap text-foreground">
              {parsed.text}
            </div>
          ) : null}
        </div>
      </div>
    )
  }

  const followUps = onQuickAction && isLast ? followUpSuggestions(message) : []

  return (
    <div className="group flex flex-col gap-2.5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span
          aria-hidden
          className="inline-flex size-[22px] shrink-0 items-center justify-center rounded-[7px] bg-[var(--openui-inverted-bg)] text-[11px] font-bold text-[var(--openui-text-inverted)]"
        >
          E
        </span>
        <span className="font-semibold text-foreground">繁梦 AI</span>
        {message.modelName ? (
          <span className="truncate text-[11.5px] text-muted-foreground">
            · {message.modelName}
            {typeof message.cost === 'number' && message.cost > 0 ? ` · ${message.cost} 积分` : ''}
          </span>
        ) : null}
      </div>

      {message.reasoning ? (
        <details
          className="rounded-[14px] border border-border bg-[var(--openui-sunk)] px-3 py-2"
          open={!message.content}
        >
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground select-none hover:text-foreground">
            {message.content ? '深度思考过程' : '深度思考中…'}
          </summary>
          <div className="mt-1.5 max-h-60 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {message.reasoning}
          </div>
        </details>
      ) : null}

      {(Array.isArray(message.toolCalls)
        ? message.toolCalls.filter((c): c is AiToolCall => Boolean(c && typeof c === 'object'))
        : []
      ).map((c, i) => (
        <OpenUiToolCallCard key={i} call={c} />
      ))}

      {message.error ? (
        <div className="rounded-[16px] border border-destructive/35 bg-destructive/8 px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground">
          {typeof message.content === 'string' ? message.content : ''}
        </div>
      ) : typeof message.content === 'string' && message.content ? (
        <MarkdownText
          text={message.content}
          className="text-[13.5px] leading-[1.6] text-foreground"
        />
      ) : null}

      {followUps.length > 0 ? (
        <div data-slot="ai-followup-group" className="mt-0.5 flex flex-wrap items-center gap-1.5">
          {followUps.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => onQuickAction?.(s.prompt)}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-[var(--openui-surface)] px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:bg-[var(--openui-highlight)] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <Sparkles aria-hidden className="size-3 shrink-0 text-[var(--openui-accent-text)]" />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-1 text-muted-foreground">
        <div
          className={cn(
            'flex items-center gap-0.5 transition-opacity',
            message.error
              ? 'opacity-100'
              : 'opacity-80 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100',
          )}
        >
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            label="复制"
            onClick={() => {
              void navigator.clipboard?.writeText(
                typeof message.content === 'string' ? message.content : '',
              )
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            }}
            icon={copied ? <Check /> : <Copy />}
          />
          {onRegenerate ? (
            <IconButton
              type="button"
              variant="ghost"
              size="sm"
              label="重新生成"
              onClick={onRegenerate}
              icon={<RotateCcw />}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** OpenUI 54px 悬浮胶囊输入框：支持拖拽/粘贴/回形针上传、项目关联与能力开关。 */
export function AiPromptComposer({
  value,
  onChange,
  onSubmit,
  disabled,
  streaming,
  onStop,
  plugins,
  connectedPluginIds,
  onTogglePlugin,
  projects,
  selectedProjectId,
  onSelectProject,
  templates,
  onPickTemplate,
  attachments = [],
  onAddFiles,
  onRemoveAttachment,
  placeholder,
}: {
  value: string
  onChange: (next: string) => void
  onSubmit: () => void
  disabled?: boolean
  streaming?: boolean
  onStop?: () => void
  plugins: AiConnectablePlugin[]
  connectedPluginIds: string[]
  onTogglePlugin: (pluginId: string) => void
  projects: AiProjectContext[]
  selectedProjectId: string | null
  onSelectProject?: (projectId: string | null) => void
  templates?: { id: string; name: string }[]
  onPickTemplate?: (id: string) => void
  attachments?: AiAttachment[]
  onAddFiles?: (files: FileList | File[]) => void
  onRemoveAttachment?: (id: string) => void
  placeholder?: string
}) {
  const router = useRouter()
  const ref = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const project = projects.find((p) => p.id === selectedProjectId) ?? null
  const usable = plugins.filter((p) => p.status === 'ready' && p.enabled)
  const uploading = attachments.some((a) => a.status === 'uploading')
  const canSend =
    !disabled &&
    !uploading &&
    (Boolean(value.trim()) || attachments.some((a) => a.status === 'ready'))

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!value) {
      el.style.height = ''
      return
    }
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [value])

  useEffect(() => {
    if (!dragging) return
    const clear = () => setDragging(false)
    window.addEventListener('drop', clear, true)
    window.addEventListener('dragend', clear, true)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('drop', clear, true)
      window.removeEventListener('dragend', clear, true)
      window.removeEventListener('blur', clear)
    }
  }, [dragging])

  return (
    <div
      data-slot="ai-composer"
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes('Files')) return
        e.preventDefault()
        e.stopPropagation()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
        setDragging(false)
      }}
      onDragEnd={() => setDragging(false)}
      onDrop={(e) => {
        setDragging(false)
        if (!e.dataTransfer?.files?.length) return
        e.preventDefault()
        e.stopPropagation()
        onAddFiles?.(e.dataTransfer.files)
      }}
      className={cn(
        'openui-composer relative flex w-full flex-col justify-center',
        dragging && 'ring-2 ring-[var(--openui-accent)]',
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.webp,.dxf,.json,.csv,.txt,.md,.excalidraw"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) onAddFiles?.(e.target.files)
          e.target.value = ''
        }}
      />

      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-[28px] bg-[var(--openui-popover)]/95 text-xs font-medium text-[var(--openui-accent-text)]">
          <Upload className="size-4" />
          <span>松开上传户型图、JSON 或清单</span>
        </div>
      ) : null}

      {project || attachments.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pt-2.5 pb-0.5">
          {project ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--openui-sunk)] px-2.5 py-0.5 text-xs text-muted-foreground">
              <FolderKanban className="size-3" />
              <span className="max-w-40 truncate">{project.name}</span>
              {onSelectProject ? (
                <button
                  type="button"
                  aria-label="取消关联项目"
                  onClick={() => onSelectProject(null)}
                  className="hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </span>
          ) : null}
          {attachments.map((att) =>
            att.kind === 'image' ? (
              <span
                key={att.id}
                data-slot="ai-staged-attachment"
                data-staged={att.staged ? 'true' : 'false'}
                className={cn(
                  'inline-flex max-w-full items-center gap-2 rounded-xl border border-border bg-[var(--openui-sunk)] py-1 pr-2.5 pl-1 text-xs text-foreground',
                  att.status === 'error' &&
                    'border-destructive/40 bg-destructive/10 text-destructive',
                )}
              >
                <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-background ring-1 ring-border/70">
                  <AttachmentGlyph
                    kind={att.kind}
                    name={att.name}
                    url={att.url}
                    status={att.status}
                    imgClass="size-full object-cover"
                    iconClass="size-4"
                  />
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="max-w-40 truncate font-medium">{att.name}</span>
                  {att.summary ? (
                    <span className="mt-0.5 text-[11px] text-muted-foreground">{att.summary}</span>
                  ) : null}
                </span>
                <button
                  type="button"
                  aria-label={`移除 ${att.name}`}
                  onClick={() => onRemoveAttachment?.(att.id)}
                  className="ml-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </span>
            ) : (
              <span
                key={att.id}
                data-slot="ai-staged-attachment"
                className={cn(
                  'inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-[var(--openui-sunk)] px-2.5 py-1 text-xs text-foreground',
                  att.status === 'error' &&
                    'border-destructive/40 bg-destructive/10 text-destructive',
                )}
              >
                <AttachmentGlyph
                  kind={att.kind}
                  name={att.name}
                  url={att.url}
                  status={att.status}
                  imgClass="size-4 shrink-0 rounded-full object-cover"
                  iconClass="size-3.5 shrink-0"
                />
                <span className="max-w-36 truncate font-medium">{att.name}</span>
                {att.summary ? (
                  <span className="shrink-0 text-xs text-muted-foreground">({att.summary})</span>
                ) : null}
                <button
                  type="button"
                  aria-label={`移除 ${att.name}`}
                  onClick={() => onRemoveAttachment?.(att.id)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </span>
            ),
          )}
        </div>
      ) : null}

      <div className="flex min-h-[54px] items-center gap-1.5 py-2 pr-2.5 pl-2.5">
        <div className="flex shrink-0 items-center gap-0.5">
          <DropdownMenu
            placement="above"
            menuWidth="14rem"
            renderTrigger={(props) => (
              <button
                {...props}
                type="button"
                aria-label="更多"
                title="更多工具与模板"
                className={ICON_BTN_CLASS}
              >
                <Plus className="size-4" />
              </button>
            )}
          >
            <DropdownMenuItem
              label="上传户型图 / 点位文件"
              icon={<Upload className="size-4" />}
              onClick={() => fileInputRef.current?.click()}
            />
            <DropdownMenuDivider />
            {templates?.length && onPickTemplate ? (
              <DropdownMenuSubMenu label="常用模板" menuWidth="14rem">
                {templates.map((t) => (
                  <DropdownMenuItem
                    key={t.id}
                    label={t.name}
                    onClick={() => onPickTemplate(t.id)}
                  />
                ))}
              </DropdownMenuSubMenu>
            ) : null}
            {onSelectProject ? (
              <DropdownMenuSubMenu label="关联项目" menuWidth="14rem">
                <DropdownMenuItem label="不关联" onClick={() => onSelectProject(null)} />
                {projects.map((p) => (
                  <DropdownMenuItem
                    key={p.id}
                    label={<span className="truncate">{p.name}</span>}
                    onClick={() => onSelectProject(p.id)}
                  />
                ))}
              </DropdownMenuSubMenu>
            ) : null}
            <DropdownMenuSubMenu label="能力" menuWidth="14rem">
              {usable.map((p) => (
                <DropdownMenuCheckboxItem
                  key={p.id}
                  label={p.name}
                  value={connectedPluginIds.includes(p.id)}
                  onChange={() => onTogglePlugin(p.id)}
                />
              ))}
              <DropdownMenuDivider />
              <DropdownMenuItem
                label="管理能力"
                href="/capabilities"
                onClick={(e) => {
                  e.preventDefault()
                  router.push('/capabilities')
                }}
              />
            </DropdownMenuSubMenu>
          </DropdownMenu>

          <button
            type="button"
            aria-label="上传文件"
            title="上传户型图（PNG/JPG）、点位 JSON 或 CSV/TXT 清单（支持直接拖入）"
            onClick={() => fileInputRef.current?.click()}
            className={ICON_BTN_CLASS}
          >
            <Paperclip className="size-4" />
          </button>
        </div>

        <textarea
          ref={ref}
          rows={1}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            const files = e.clipboardData?.files
            if (files?.length && onAddFiles) {
              e.preventDefault()
              onAddFiles(files)
            }
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing &&
              e.nativeEvent.keyCode !== 229
            ) {
              e.preventDefault()
              if (canSend) onSubmit()
            }
          }}
          placeholder={
            placeholder ??
            (attachments.length ? '补充要求，或直接回车发送…' : '描述需求、拖入户型图或直接提问…')
          }
          className="block max-h-[180px] min-h-[24px] w-full flex-1 resize-none bg-transparent px-1 py-1 text-[13.5px] leading-6 text-foreground caret-foreground outline-none placeholder:text-muted-foreground"
        />

        <button
          type="button"
          aria-label={streaming ? '停止' : '发送'}
          title={streaming ? '停止生成' : '发送'}
          disabled={!streaming && !canSend}
          onClick={streaming ? onStop : onSubmit}
          className={SEND_BTN_CLASS}
        >
          {streaming ? <Square className="size-3 fill-current" /> : <ArrowUp className="size-4" />}
        </button>
      </div>
    </div>
  )
}

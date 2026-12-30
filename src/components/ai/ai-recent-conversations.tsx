'use client'

import { FolderKanban, MessageSquareText } from 'lucide-react'

import { formatConversationTime } from '@/components/ai/ai-conversation-store'
import type { ConvSummary } from '@/components/ai/ai-dock-helpers'

/** `/ai` 欢迎页直露的「最近对话」轻量列表（最多 5 条，一键续聊，关联项目清晰可见）。 */
export function AiRecentConversations({
  conversations,
  onOpen,
  maxItems = 5,
}: {
  conversations: readonly ConvSummary[]
  onOpen: (id: string) => void
  maxItems?: number
}) {
  const items = conversations.slice(0, maxItems)
  if (!items.length) return null

  return (
    <section
      aria-label="最近对话"
      data-slot="ai-recent-conversations"
      className="flex w-full flex-col gap-2 pt-2 text-left"
    >
      <div className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
        <span>最近对话</span>
        <span className="tabular-nums">{conversations.length}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {items.map((c) => {
          const timeLabel = formatConversationTime(c.updatedAt)
          return (
            <button
              key={c.id}
              type="button"
              data-slot="ai-recent-conversation-item"
              onClick={() => onOpen(c.id)}
              className="flex w-full items-center gap-2.5 rounded-[14px] border border-border bg-[var(--openui-surface)] px-3.5 py-2.5 text-left transition-colors hover:border-border-strong hover:bg-[var(--openui-highlight)] focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              <MessageSquareText
                aria-hidden
                className="size-3.5 shrink-0 text-[var(--openui-accent-text)]"
              />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                {c.title}
              </span>
              {c.projectName ? (
                <span className="hidden max-w-44 shrink-0 items-center gap-1 rounded-full bg-[var(--openui-sunk)] px-2 py-0.5 text-[11px] text-muted-foreground sm:inline-flex">
                  <FolderKanban aria-hidden className="size-3 shrink-0" />
                  <span className="truncate">{c.projectName}</span>
                </span>
              ) : null}
              {timeLabel ? (
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                  {timeLabel}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </section>
  )
}

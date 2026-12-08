'use client'

import Link from 'next/link'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { aiPageSuggestions } from '@/lib/ai-page-context'
import { cn } from '@/lib/utils'

const CARD_CLASS = cn(
  'flex min-w-0 w-full items-center justify-between gap-2.5 rounded-[14px] border border-border',
  'bg-[var(--openui-sunk)] px-3.5 py-2.5 text-left transition-all',
  'hover:border-border-strong hover:bg-[var(--openui-surface)] hover:shadow-2xs',
  'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
  'disabled:cursor-not-allowed disabled:opacity-50',
)

export function AiPageSuggestions({
  pathname,
  onPrompt,
  onAction,
  compact = false,
  signIn = false,
  localOnly = false,
  sending = false,
  onPick,
}: {
  pathname: string
  onPrompt?: (prompt: string) => void
  onAction?: (label: string) => void
  compact?: boolean
  signIn?: boolean
  localOnly?: boolean
  sending?: boolean
  onPick?: () => void
}) {
  const suggestions = aiPageSuggestions(pathname).filter(
    (item) => !localOnly || 'href' in item || ('action' in item && item.action !== 'open-ai-style'),
  )
  return (
    <section data-slot="ai-page-suggestions" className="grid min-w-0 gap-2">
      {!compact ? (
        <h2 className="px-1 text-xs font-medium text-muted-foreground">本页快捷功能</h2>
      ) : null}
      {suggestions.map((item) => {
        const inner = (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-[13px] font-medium text-foreground">{item.label}</span>
              {!compact && item.description ? (
                <span className="line-clamp-2 text-xs text-muted-foreground">
                  {item.description}
                </span>
              ) : null}
            </span>
            {'href' in item ? (
              <ExternalLink aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            )}
          </>
        )

        if (signIn) {
          return (
            <Link key={item.label} href="/login?from=%2Fprojects" className={CARD_CLASS}>
              {inner}
            </Link>
          )
        }
        if ('href' in item) {
          return (
            <a
              key={item.label}
              href={item.href}
              target="_blank"
              rel="noreferrer"
              className={CARD_CLASS}
            >
              {inner}
            </a>
          )
        }
        return (
          <button
            key={item.label}
            type="button"
            disabled={sending}
            className={CARD_CLASS}
            onClick={() => {
              onPick?.()
              if ('prompt' in item) onPrompt?.(item.prompt)
              else onAction?.(item.label)
            }}
          >
            {inner}
          </button>
        )
      })}
    </section>
  )
}

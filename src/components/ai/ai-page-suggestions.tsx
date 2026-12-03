'use client'

import { ArrowRight, ExternalLink } from 'lucide-react'
import { ListItem } from '@astryxdesign/core/List'
import { aiPageSuggestions } from '@/lib/ai-page-context'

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
    <section data-slot="ai-page-suggestions" className="grid min-w-0 gap-1">
      {!compact && <h2 className="px-2 text-xs font-medium text-muted-foreground">本页功能</h2>}
      {suggestions.map((item) => (
        <ListItem
          key={item.label}
          className="min-w-0 rounded-lg bg-subtle"
          label={item.label}
          description={compact ? undefined : item.description}
          endContent={
            'href' in item ? <ExternalLink className="size-4" /> : <ArrowRight className="size-4" />
          }
          {...(signIn
            ? { href: '/login?next=%2Fprojects' }
            : 'href' in item
              ? { href: item.href, target: '_blank' }
              : {
                  isDisabled: sending,
                  onClick: () => {
                    onPick?.()
                    if ('prompt' in item) onPrompt?.(item.prompt)
                    else onAction?.(item.label)
                  },
                })}
        />
      ))}
    </section>
  )
}

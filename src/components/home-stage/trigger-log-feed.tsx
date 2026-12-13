'use client'

import { IconButton } from '@astryxdesign/core/IconButton'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { TriggerLogEntry } from './trigger-log'

export interface TriggerLogFeedProps {
  entries: readonly TriggerLogEntry[]
  playing: boolean
}

export function TriggerLogFeed({ entries, playing }: TriggerLogFeedProps) {
  const [collapsed, setCollapsed] = useState(false)
  const [isCompactViewport, setIsCompactViewport] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 48rem)')
    const sync = () => {
      setIsCompactViewport(mq.matches)
      if (mq.matches) setCollapsed(true)
    }
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  if (entries.length === 0) return null

  const latest = entries[entries.length - 1]
  const visibleEntries = collapsed ? [latest] : entries

  return (
    <aside
      aria-label="实时触发日志"
      data-slot="trigger-log-feed"
      data-collapsed={collapsed ? 'true' : 'false'}
      data-playing={playing ? 'true' : 'false'}
      className="home-trigger-log"
    >
      <section className="home-trigger-log-shell">
        <HStack vAlign="center" hAlign="between" gap={2} className="home-trigger-log-header">
          <HStack vAlign="center" gap={1.5} className="min-w-0 flex-1">
            <i
              aria-hidden
              className="home-trigger-dot"
              data-tone={playing ? 'blueprint' : latest.tone}
              data-pulse={playing ? 'true' : 'false'}
            />
            {collapsed ? (
              <HStack vAlign="center" gap={1.5} className="min-w-0 flex-1">
                <Text
                  type="code"
                  size="sm"
                  color="secondary"
                  hasTabularNumbers
                  className="shrink-0 text-[11px]"
                >
                  {latest.timestamp}
                </Text>
                <Text
                  type="supporting"
                  color="primary"
                  maxLines={1}
                  hasTruncateTooltip={false}
                  className="min-w-0 flex-1 truncate font-medium"
                >
                  {latest.title}
                </Text>
              </HStack>
            ) : (
              <Text type="supporting" color="secondary" weight="medium" className="tracking-wider">
                实时触发 · {playing ? '升维连播中' : '联动就绪'}
              </Text>
            )}
          </HStack>
          <section className="home-trigger-log-toggle">
            <IconButton
              variant="ghost"
              size="sm"
              label={collapsed ? '展开触发日志' : '收起触发日志'}
              aria-expanded={!collapsed}
              icon={
                collapsed ? (
                  <ChevronUp className="size-3.5" aria-hidden />
                ) : (
                  <ChevronDown className="size-3.5" aria-hidden />
                )
              }
              onClick={() => setCollapsed((prev) => !prev)}
            />
          </section>
        </HStack>

        {!collapsed && (
          <VStack
            as="ol"
            gap={1.5}
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            className="home-trigger-log-list"
          >
            {visibleEntries.map((entry, idx) => {
              const age = visibleEntries.length - 1 - idx
              return (
                <li
                  key={entry.id}
                  data-log-entry=""
                  data-tone={entry.tone}
                  data-age={Math.min(age, 3)}
                  className="home-trigger-log-item"
                >
                  <HStack vAlign="center" gap={1.5} className="min-w-0">
                    <i aria-hidden className="home-trigger-item-dot" data-tone={entry.tone} />
                    <Text
                      type="code"
                      size="sm"
                      color="secondary"
                      hasTabularNumbers
                      className="shrink-0 text-[11px] leading-4"
                    >
                      {entry.timestamp}
                    </Text>
                    <Text
                      type="supporting"
                      color="primary"
                      weight={age === 0 ? 'medium' : 'normal'}
                      maxLines={1}
                      hasTruncateTooltip={false}
                      className="min-w-0 flex-1 truncate"
                    >
                      {entry.title}
                    </Text>
                  </HStack>
                  {entry.detail && (!isCompactViewport || age === 0) && (
                    <Text
                      type="supporting"
                      color="secondary"
                      maxLines={1}
                      hasTruncateTooltip={false}
                      className="home-trigger-log-detail truncate"
                    >
                      {entry.detail}
                    </Text>
                  )}
                </li>
              )
            })}
          </VStack>
        )}
      </section>
    </aside>
  )
}

'use client'

import { VStack } from '@astryxdesign/core/Stack'
import { Text } from '@astryxdesign/core/Text'
import { useEffect, useState } from 'react'

import type { TriggerLogEntry } from './trigger-log'

export interface TriggerLogFeedProps {
  entries: readonly TriggerLogEntry[]
  playing: boolean
}

/** 窄屏只保留最近两行，避免压住 3D 主体 */
const COMPACT_VISIBLE_LOGS = 2

/**
 * 左下实时步骤触发日志（#579 无框版）：电影字幕 / 建筑遥测式纯浮字流。
 * 无容器、无边框、无底色、无阴影卡片；最新一行在底部、带呼吸圆点，越往上越淡。
 * 整块 `pointer-events: none`，不阻挡 3D 拖拽与缩放。
 */
export function TriggerLogFeed({ entries, playing }: TriggerLogFeedProps) {
  const [isCompactViewport, setIsCompactViewport] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 48rem)')
    const sync = () => setIsCompactViewport(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  if (entries.length === 0) return null

  const visibleEntries = isCompactViewport ? entries.slice(-COMPACT_VISIBLE_LOGS) : entries

  return (
    <aside
      aria-label="实时触发日志"
      data-slot="trigger-log-feed"
      data-playing={playing ? 'true' : 'false'}
      className="home-trigger-log"
    >
      <p className="sr-only">实时触发 · {playing ? '升维连播中' : '联动就绪'}</p>
      <VStack
        as="ol"
        gap={1}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        className="home-trigger-log-list"
      >
        {visibleEntries.map((entry, idx) => {
          const age = visibleEntries.length - 1 - idx
          const latest = age === 0
          return (
            <li
              key={entry.id}
              data-log-entry=""
              data-tone={entry.tone}
              data-age={Math.min(age, 3)}
              className="home-trigger-log-item"
            >
              <i
                aria-hidden
                className="home-trigger-item-dot"
                data-tone={playing && latest ? 'blueprint' : entry.tone}
                data-pulse={latest ? 'true' : 'false'}
              />
              <Text
                type="code"
                size="sm"
                color="secondary"
                hasTabularNumbers
                className="home-trigger-log-time"
              >
                {entry.timestamp}
              </Text>
              <Text
                type="supporting"
                color="primary"
                weight={latest ? 'medium' : 'normal'}
                maxLines={1}
                hasTruncateTooltip={false}
                className="home-trigger-log-title"
              >
                {entry.title}
              </Text>
              {latest && entry.detail && (
                <Text
                  type="supporting"
                  color="secondary"
                  maxLines={1}
                  hasTruncateTooltip={false}
                  className="home-trigger-log-detail"
                >
                  {entry.detail}
                </Text>
              )}
            </li>
          )
        })}
      </VStack>
    </aside>
  )
}

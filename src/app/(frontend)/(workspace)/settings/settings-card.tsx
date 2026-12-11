'use client'

import type { ReactNode } from 'react'

import { Card } from '@astryxdesign/core/Card'
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout'
import { cn } from '@/lib/utils'

/**
 * 设置页与运维报表共用的区块卡片壳：
 * 统一承载 Astryx Card + Layout + LayoutHeader + LayoutContent，消除多处重复样板。
 */
export function SettingsCard({
  id,
  className,
  title,
  titleClassName,
  description,
  descriptionClassName,
  headerRight,
  headerClassName,
  contentPadding = 5,
  children,
}: {
  id?: string
  className?: string
  title?: ReactNode
  titleClassName?: string
  description?: ReactNode
  descriptionClassName?: string
  headerRight?: ReactNode
  headerClassName?: string
  contentPadding?: 0 | 5
  children: ReactNode
}) {
  const titleBlock = (
    <div className={headerRight ? undefined : cn('grid gap-1.5', headerClassName)}>
      {title ? (
        <div className={cn('font-heading text-base font-semibold tracking-tight', titleClassName)}>
          {title}
        </div>
      ) : null}
      {description ? (
        <div className={cn('text-sm text-muted-foreground', descriptionClassName)}>
          {description}
        </div>
      ) : null}
    </div>
  )

  return (
    <Card
      id={id}
      padding={0}
      className={cn(
        'border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border',
        className,
      )}
    >
      <Layout
        height="auto"
        header={
          title || description || headerRight ? (
            <LayoutHeader padding={5} paddingBlockEnd={0}>
              {headerRight ? (
                <div
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-3 pb-3',
                    headerClassName,
                  )}
                >
                  {titleBlock}
                  {headerRight}
                </div>
              ) : (
                titleBlock
              )}
            </LayoutHeader>
          ) : undefined
        }
        content={
          <LayoutContent padding={contentPadding} isScrollable={false}>
            {children}
          </LayoutContent>
        }
      />
    </Card>
  )
}

'use client'

import { useState } from 'react'

import { Tab, TabList } from '@astryxdesign/core/TabList'
import { docVars } from '@/documents/theme'
import type { DocLayout, DocStyle } from '@/documents/types'
import type { CompanyInfo } from '@/lib/cached-data'
import type { LandingShowcase, ShowcaseQuote } from '@/lib/landing-showcase'

import { QuoteSheet } from './quote-sheet'
import { money } from './section'
import { ShowcaseZoomDialog, ShowcaseZoomTrigger } from './showcase-shared'

function StyleTabs({
  styles,
  value,
  onChange,
  panelId,
  fill,
}: {
  styles: DocStyle[]
  value: string
  onChange: (v: string) => void
  panelId?: string
  fill?: boolean
}) {
  return (
    <TabList
      value={value}
      onChange={onChange}
      layout={fill ? 'fill' : undefined}
      size="sm"
      aria-label="报价单风格"
    >
      {styles.map((s) => (
        <Tab
          key={s.id}
          value={s.id}
          label={s.name}
          panelId={panelId}
          icon={
            <span
              aria-hidden
              style={docVars(s)}
              className={
                fill
                  ? 'size-2.5 rounded-full bg-doc-accent ring-1 ring-foreground/15 dark:ring-foreground/40'
                  : 'size-2 rounded-full bg-doc-accent'
              }
            />
          }
        />
      ))}
    </TabList>
  )
}

/**
 * 首页与分享页报价单样张：支持 6 套报价版式 × 7 套视觉风格即时切换。
 */
export function QuoteShowcase({
  data,
  quote,
  styles,
  layouts,
  company,
}: {
  data: LandingShowcase
  quote: ShowcaseQuote
  styles: DocStyle[]
  layouts: DocLayout[]
  company: CompanyInfo
}) {
  const [styleId, setStyleId] = useState(() =>
    styles.some((s) => s.id === 'qixu') ? 'qixu' : (styles[0]?.id ?? ''),
  )
  const [layoutId, setLayoutId] = useState<string>('system')
  const [zoomOpen, setZoomOpen] = useState(false)
  const active = styles.find((s) => s.id === styleId) ?? styles[0]!
  const activeLayout = layouts.find((l) => l.value === layoutId) ?? layouts[0]!
  const sheetProps = { style: active, layout: layoutId, quote, data, company }

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
      <div className="lg:sticky lg:top-28 lg:col-span-5 lg:self-start xl:col-span-4">
        <h2 id="quote-title" className="text-headline font-medium">
          报价单
        </h2>
        <p className="mt-5 text-lead text-muted-foreground">
          6 种版式应对不同场合，7 套风格跟着方案走。
        </p>

        <div className="mt-7 space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-xs font-medium text-foreground">报价版式</span>
            <span className="text-xs text-muted-foreground">{activeLayout?.label}</span>
          </div>
          <TabList
            value={layoutId}
            onChange={setLayoutId}
            layout="fill"
            size="sm"
            aria-label="报价单版式"
          >
            {layouts.map((l) => (
              <Tab key={l.value} value={l.value} label={l.label} panelId="quote-preview" />
            ))}
          </TabList>
        </div>

        <div className="mt-5 space-y-2">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-medium text-foreground">视觉风格</span>
            <span className="text-muted-foreground">{active.name}</span>
          </div>
          <StyleTabs
            styles={styles}
            value={styleId}
            onChange={setStyleId}
            panelId="quote-preview"
            fill
          />
        </div>
      </div>

      <div className="relative min-w-0 rounded-[var(--radius-container)] bg-muted/40 p-2 sm:p-4 lg:col-span-7 xl:col-span-8">
        <ShowcaseZoomTrigger ariaLabel="放大查看报价单" onClick={() => setZoomOpen(true)} />
        <div
          id="quote-preview"
          role="region"
          onClick={() => setZoomOpen(true)}
          title="点击放大查看"
          aria-label={`报价单样张（${activeLayout?.label ?? '标准版'} · ${active.name}风格）：${quote.title}，合计 ${money(quote.total)}`}
          className="cursor-zoom-in"
        >
          <QuoteSheet {...sheetProps} />
        </div>
        {/* 专供「下载方案与报价 PDF」使用的完整展开版（固定标准桌面 A4 宽度，包含全部系统与全部设备明细） */}
        <div
          aria-hidden
          className="pointer-events-none fixed top-0 -left-[9999px] -z-10 w-[794px] opacity-0"
        >
          <QuoteSheet {...sheetProps} expanded exportPage />
        </div>
      </div>

      <ShowcaseZoomDialog
        isOpen={zoomOpen}
        onOpenChange={setZoomOpen}
        width="min(94vw,1080px)"
        title={`报价单 · ${data.project.name}`}
        subtitle="高清放大浏览完整报价单，支持切换版式与视觉风格"
        controls={
          <>
            <TabList value={layoutId} onChange={setLayoutId} size="sm" aria-label="报价单版式">
              {layouts.map((l) => (
                <Tab key={l.value} value={l.value} label={l.label} />
              ))}
            </TabList>
            <StyleTabs styles={styles} value={styleId} onChange={setStyleId} />
          </>
        }
      >
        <QuoteSheet {...sheetProps} expanded />
      </ShowcaseZoomDialog>
    </div>
  )
}

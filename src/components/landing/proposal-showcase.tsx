'use client'

import { useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

import { IconButton } from '@astryxdesign/core/IconButton'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { DocRoot } from '@/documents/parts'
import { docVars } from '@/documents/theme'
import type { CompanyInfo } from '@/lib/cached-data'
import type { LandingShowcase } from '@/lib/landing-showcase'
import { cn } from '@/lib/utils'
import {
  DECK_THEMES,
  deckVars,
  type DeckTheme,
  type DeckThemeId,
} from '@/plugins/proposal/deck/themes'

import { ShowcaseSlide, type ChapterId } from './proposal-slides'
import { buildShowcaseTopology, type ShowcaseTopology } from './proposal-topology'
import {
  buildDemoFacts,
  ShowcaseZoomDialog,
  ShowcaseZoomTrigger,
  useElementScale,
  type DemoFacts,
} from './showcase-shared'

const SLIDE_W = 1440
const SLIDE_H = 960
const THEME_IDS: DeckThemeId[] = ['qixu', 'noir', 'grove', 'jade', 'azure', 'dawn', 'mono']

const FRAMEWORKS: {
  value: 'full' | 'story' | 'budget'
  label: string
  chapters: ChapterId[]
}[] = [
  { value: 'full', label: '完整提案', chapters: ['cover', 'plan', 'system', 'zone', 'service'] },
  { value: 'story', label: '场景故事', chapters: ['cover', 'zone', 'plan', 'system', 'service'] },
  { value: 'budget', label: '精简汇报', chapters: ['cover', 'system', 'service'] },
]

function ScaledSlide({
  data,
  company,
  theme,
  facts,
  topology,
  chapterId,
  pageIndex,
  pageTotal,
  scale,
  thumbnail = false,
  exportSlide = false,
}: {
  data: LandingShowcase
  company: CompanyInfo
  theme: DeckTheme
  facts: DemoFacts
  topology: ShowcaseTopology
  chapterId: ChapterId
  pageIndex: number
  pageTotal: string
  scale: number
  thumbnail?: boolean
  exportSlide?: boolean
}) {
  return (
    <div
      aria-hidden={thumbnail || undefined}
      data-doc-style={thumbnail ? theme.style.id : undefined}
      data-export-page={exportSlide ? 'slide' : undefined}
      style={{
        ...(thumbnail ? docVars(theme.style) : {}),
        ...deckVars(theme),
        width: SLIDE_W,
        height: SLIDE_H,
        transform: `scale(${scale})`,
        transformOrigin: 'top left',
        ...(thumbnail ? { pointerEvents: 'none' as const } : {}),
      }}
      className={
        thumbnail ? 'doc-body bg-doc-paper text-doc-ink' : 'bg-doc-paper text-doc-ink select-none'
      }
    >
      <ShowcaseSlide
        data={data}
        company={company}
        theme={theme}
        facts={facts}
        topology={topology}
        chapterId={chapterId}
        pageNo={String(pageIndex + 1).padStart(2, '0')}
        pageTotal={pageTotal}
      />
    </div>
  )
}

/**
 * 首页与分享页「方案演示」模块：
 * 左侧吸顶切换「方案结构」与「视觉主题」，右侧单页预览 + 缩略图条 + 高清放大弹窗。
 */
export function ProposalShowcase({
  data,
  company,
  initialTheme,
  initialFramework,
}: {
  data: LandingShowcase
  company: CompanyInfo
  initialTheme?: DeckThemeId
  initialFramework?: 'full' | 'story' | 'budget'
}) {
  const [themeId, setThemeId] = useState<DeckThemeId>(initialTheme ?? 'qixu')
  const [frameworkId, setFrameworkId] = useState<'full' | 'story' | 'budget'>(
    initialFramework ?? 'full',
  )
  const [zoomOpen, setZoomOpen] = useState(false)
  const [page, setPage] = useState(0)
  const theme = DECK_THEMES[themeId] ?? DECK_THEMES.qixu

  const themeIds = useMemo(
    () =>
      initialTheme && !THEME_IDS.includes(initialTheme) ? [initialTheme, ...THEME_IDS] : THEME_IDS,
    [initialTheme],
  )
  const activeFramework = FRAMEWORKS.find((f) => f.value === frameworkId) ?? FRAMEWORKS[0]!
  const activeChapters = useMemo(
    () =>
      data.sheets.length
        ? activeFramework.chapters
        : activeFramework.chapters.filter((c) => c !== 'plan' && c !== 'zone'),
    [activeFramework.chapters, data.sheets.length],
  )

  // 点位事实与拓扑仅在顶层计算一次，所有页/缩略图/放大视图共享同一份引用
  const facts = useMemo(() => buildDemoFacts(data), [data])
  const topology = useMemo(() => buildShowcaseTopology(data, facts), [data, facts])

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const scale = useElementScale(viewportRef, SLIDE_W, 0.55)
  const modalViewportRef = useRef<HTMLDivElement | null>(null)
  const modalScale = useElementScale(modalViewportRef, SLIDE_W, 0.85, zoomOpen, 20)

  const safePage = Math.min(page, activeChapters.length - 1)
  const activeChapter = activeChapters[safePage]!
  const pageTotal = String(activeChapters.length).padStart(2, '0')
  const slideShared = { data, company, theme, facts, topology, pageTotal }

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
      <div className="lg:sticky lg:top-28 lg:col-span-4 lg:self-start xl:col-span-4">
        <h2 id="proposal-title" className="text-headline font-medium">
          方案演示
        </h2>
        <p className="mt-5 text-lead text-muted-foreground">
          三种方案结构、四种视觉主题，按业主偏好选。
        </p>

        <div className="mt-7">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-xs font-medium text-foreground">方案结构</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {activeChapters.length} 页
            </span>
          </div>
          <TabList
            value={frameworkId}
            onChange={(v) => setFrameworkId(v as 'full' | 'story' | 'budget')}
            layout="fill"
            size="sm"
            aria-label="方案结构"
          >
            {FRAMEWORKS.map((f) => (
              <Tab key={f.value} value={f.value} label={f.label} panelId="proposal-slide-preview" />
            ))}
          </TabList>
        </div>

        <div className="mt-5">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="text-xs font-medium text-foreground">视觉主题</span>
            <span className="text-xs text-muted-foreground">{theme.label}</span>
          </div>
          <div role="radiogroup" aria-label="方案视觉主题" className="grid grid-cols-2 gap-1.5">
            {themeIds.map((id) => {
              const t = DECK_THEMES[id]
              const active = id === themeId
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setThemeId(id as DeckThemeId)}
                  className={cn(
                    'flex items-center gap-2 rounded-[var(--radius-element)] border px-2.5 py-2 text-left text-xs transition-colors',
                    active
                      ? 'border-foreground/25 bg-background font-medium text-foreground shadow-xs'
                      : 'border-transparent text-muted-foreground hover:bg-muted',
                  )}
                >
                  <span
                    aria-hidden
                    className="size-3 shrink-0 rounded-full ring-1 ring-foreground/15 dark:ring-foreground/40"
                    style={{ backgroundColor: t.style.colors.accent }}
                  />
                  <span className="truncate">{t.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <div className="relative min-w-0 lg:col-span-8 xl:col-span-8">
        <div className="relative overflow-hidden rounded-[var(--radius-container)] border bg-muted/40 p-2 sm:p-4">
          <ShowcaseZoomTrigger ariaLabel="放大查看方案" onClick={() => setZoomOpen(true)} />
          <div
            id="proposal-slide-preview"
            ref={viewportRef}
            role="region"
            aria-label={`方案演示样张（${activeFramework.label} · ${theme.label}）第 ${safePage + 1} 页，共 ${activeChapters.length} 页`}
            className="relative aspect-3/2 w-full overflow-hidden rounded-[var(--radius-element)] bg-doc-paper shadow-sm ring-1 ring-foreground/10"
          >
            <button
              type="button"
              onClick={() => setZoomOpen(true)}
              title="点击放大查看"
              className="absolute inset-0 z-[1] cursor-zoom-in"
              aria-label="点击放大查看整套方案"
            />
            <DocRoot style={theme.style} className="size-full">
              <ScaledSlide
                key={`${activeChapter}-${safePage}`}
                {...slideShared}
                chapterId={activeChapter}
                pageIndex={safePage}
                scale={scale}
                exportSlide
              />
            </DocRoot>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
          <IconButton
            type="button"
            variant="secondary"
            onClick={() => setPage((n) => Math.max(0, n - 1))}
            isDisabled={page === 0}
            aria-label="上一页"
            className="shrink-0"
            label="上一页"
            icon={<ChevronLeft />}
            size="sm"
          />
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {activeChapters.map((chapterId, index) => {
              const active = index === safePage
              return (
                <div
                  key={chapterId}
                  className={cn(
                    'group relative shrink-0 overflow-hidden rounded-[var(--radius-inner)] ring-1 transition-all',
                    active
                      ? 'ring-2 ring-foreground/60'
                      : 'opacity-60 ring-foreground/10 hover:opacity-100',
                  )}
                  style={{ width: 84, height: 56 }}
                >
                  <button
                    type="button"
                    onClick={() => setPage(index)}
                    aria-label={`第 ${index + 1} 页`}
                    aria-current={active ? 'true' : undefined}
                    className="absolute inset-0 z-10 cursor-pointer focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  />
                  <ScaledSlide
                    {...slideShared}
                    chapterId={chapterId}
                    pageIndex={index}
                    scale={84 / SLIDE_W}
                    thumbnail
                  />
                </div>
              )
            })}
          </div>
          <IconButton
            type="button"
            variant="secondary"
            onClick={() => setPage((n) => Math.min(activeChapters.length - 1, n + 1))}
            isDisabled={page >= activeChapters.length - 1}
            aria-label="下一页"
            className="shrink-0"
            label="下一页"
            icon={<ChevronRight />}
            size="sm"
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground tabular-nums">
          第 {safePage + 1} / {activeChapters.length} 页 · 点击画面放大
        </p>
      </div>

      <ShowcaseZoomDialog
        isOpen={zoomOpen}
        onOpenChange={setZoomOpen}
        width="min(94vw,1360px)"
        title={`方案演示 · ${data.project.name}`}
        subtitle="高清放大浏览整套横版智能家居方案，支持切换方案结构与视觉主题"
        controls={
          <>
            <TabList
              value={frameworkId}
              onChange={(v) => setFrameworkId(v as 'full' | 'story' | 'budget')}
              size="sm"
              aria-label="方案结构"
            >
              {FRAMEWORKS.map((f) => (
                <Tab key={f.value} value={f.value} label={f.label} />
              ))}
            </TabList>
            <TabList
              value={themeId}
              onChange={(v) => setThemeId(v as DeckThemeId)}
              size="sm"
              aria-label="方案视觉主题"
            >
              {themeIds.map((id) => (
                <Tab
                  key={id}
                  value={id}
                  label={DECK_THEMES[id].label}
                  icon={
                    <span
                      aria-hidden
                      className="size-2 rounded-full"
                      style={{ backgroundColor: DECK_THEMES[id].style.colors.accent }}
                    />
                  }
                />
              ))}
            </TabList>
          </>
        }
      >
        <div ref={modalViewportRef} className="mx-auto max-w-[1240px]">
          <DocRoot style={theme.style} className="space-y-6 overflow-hidden">
            {activeChapters.map((chapterId, index) => (
              <div
                key={chapterId}
                className="relative aspect-3/2 w-full overflow-hidden rounded-lg shadow-md ring-1 ring-foreground/10"
              >
                <ScaledSlide
                  {...slideShared}
                  chapterId={chapterId}
                  pageIndex={index}
                  scale={modalScale}
                />
              </div>
            ))}
          </DocRoot>
        </div>
      </ShowcaseZoomDialog>
    </div>
  )
}

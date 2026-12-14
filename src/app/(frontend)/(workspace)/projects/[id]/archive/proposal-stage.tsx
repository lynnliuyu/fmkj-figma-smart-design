'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowUpRight, BookOpen, Loader2, Printer } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useToast } from '@astryxdesign/core/Toast'
import { cn } from '@/lib/utils'

import { setDeliverables } from './actions'

export type ProposalStageStyle = {
  value: string
  label: string
  swatch: string
  embedUrl: string
  fullUrl: string
}

type StageMode = 'owner' | 'construction'

const PREFERRED_STYLE_ORDER = ['qixu', 'mono', 'noir', 'grove', 'slate']

/** 响应式按容器宽度等比缩放 1440px / A4 横版画册预览（仅展示本项目实时方案书） */
function ScaledDeckIframe({
  src,
  nativeWidth,
  title,
}: {
  src: string
  nativeWidth: number
  title: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const scale = size.w > 0 ? size.w / nativeWidth : 0
  const loaded = loadedSrc === src

  return (
    <div
      ref={hostRef}
      data-slot="archive-proposal-iframe-host"
      className="relative h-[460px] w-full overflow-hidden rounded-xl bg-neutral-100 ring-1 ring-border/75 sm:h-[540px] lg:h-[580px] dark:bg-neutral-900"
    >
      {scale > 0 ? (
        <iframe
          key={src}
          title={title}
          src={src}
          onLoad={() => setLoadedSrc(src)}
          className={cn(
            'absolute top-0 left-0 border-0 bg-transparent transition-opacity duration-300',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
          style={{
            width: nativeWidth,
            height: size.h / scale,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        />
      ) : null}
      {!loaded ? (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" />
          <span>正在加载方案画册实时预览…</span>
        </div>
      ) : null}
    </div>
  )
}

/**
 * 工作区「方案与交付」首屏主舞台：
 * - 一进来直接呈现本项目真实方案画册的等比实时预览（支持在业主方案书与施工交底间切换）；
 * - 内置精致风格快捷切换胶囊（选中即保存为本项目交付方案模板，并可打开完整模板库）；
 * - 右侧直达一键打印 / 导出 PDF 与全屏查看。
 */
export function ProposalStage({
  projectId,
  projectName,
  hasPoints,
  editable,
  activeTemplate,
  styles,
  constructionEmbedUrl,
  constructionFullUrl,
  allTemplatesPicker,
}: {
  projectId: string
  projectName: string
  hasPoints: boolean
  editable: boolean
  activeTemplate: string | null
  styles: ProposalStageStyle[]
  constructionEmbedUrl: string | null
  constructionFullUrl: string | null
  allTemplatesPicker?: React.ReactNode
}) {
  const router = useRouter()
  const showToast = useToast()
  const [mode, setMode] = useState<StageMode>('owner')
  const [selectedTemplate, setSelectedTemplate] = useState<string>(
    activeTemplate ?? styles[0]?.value ?? '',
  )
  const [saving, startSaving] = useTransition()

  // 外层模板弹窗修改后同步高亮
  useEffect(() => {
    if (activeTemplate) setSelectedTemplate(activeTemplate)
  }, [activeTemplate])

  const quickStyles = useMemo(() => {
    const byVal = new Map(styles.map((s) => [s.value, s]))
    const picked: ProposalStageStyle[] = []
    const pushIf = (v: string | null | undefined) => {
      if (!v) return
      const item = byVal.get(v)
      if (item && !picked.some((x) => x.value === item.value)) picked.push(item)
    }
    pushIf(selectedTemplate)
    for (const id of PREFERRED_STYLE_ORDER) {
      if (picked.length >= 5) break
      pushIf(id)
    }
    for (const s of styles) {
      if (picked.length >= 5) break
      pushIf(s.value)
    }
    return picked
  }, [styles, selectedTemplate])

  const activeStyle = styles.find((s) => s.value === selectedTemplate) ?? styles[0] ?? null

  const isConstruction = mode === 'construction' && Boolean(constructionEmbedUrl)
  const activeEmbedUrl = isConstruction ? constructionEmbedUrl : (activeStyle?.embedUrl ?? null)
  const activeFullUrl = isConstruction ? constructionFullUrl : (activeStyle?.fullUrl ?? null)

  function handleQuickStyle(style: ProposalStageStyle) {
    if (style.value === selectedTemplate || saving) return
    const prev = selectedTemplate
    setSelectedTemplate(style.value)
    if (!editable) return
    startSaving(async () => {
      const res = await setDeliverables(projectId, { proposalTemplate: style.value })
      if (!res.ok) {
        setSelectedTemplate(prev)
        showToast({ body: res.error, type: 'error' })
        return
      }
      showToast({ body: `方案风格已切换为「${style.label}」` })
      router.refresh()
    })
  }

  return (
    <Card
      padding={0}
      data-slot="archive-proposal-stage"
      className="overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
    >
      {/* 顶部极简控制条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-5 py-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          {constructionEmbedUrl ? (
            <SegmentedControl
              size="sm"
              label="切换方案画册视图"
              data-slot="archive-stage-mode-switcher"
              value={mode}
              onChange={(v) => setMode(v === 'construction' ? 'construction' : 'owner')}
            >
              <SegmentedControlItem value="owner" label="业主方案书" />
              <SegmentedControlItem value="construction" label="施工交底" />
            </SegmentedControl>
          ) : (
            <span className="text-sm font-medium tracking-[-0.01em] text-foreground">
              业主方案画册
            </span>
          )}

          {!isConstruction && quickStyles.length > 0 ? (
            <div
              role="radiogroup"
              aria-label="切换方案画册风格"
              data-slot="archive-style-switcher"
              className="flex flex-wrap items-center gap-1 border-l border-border/70 pl-3"
            >
              {quickStyles.map((style) => {
                const active = style.value === activeStyle?.value
                return (
                  <button
                    key={style.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={saving}
                    onClick={() => handleQuickStyle(style)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                      active
                        ? 'bg-foreground text-background'
                        : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'size-2 shrink-0 rounded-full ring-1',
                        active ? 'ring-background/40' : 'ring-foreground/20',
                      )}
                      style={{ backgroundColor: style.swatch }}
                    />
                    <span>{style.label}</span>
                  </button>
                )
              })}
              {allTemplatesPicker ? <div className="ml-1">{allTemplatesPicker}</div> : null}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hasPoints && activeFullUrl ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                as={Link}
                href={activeFullUrl}
                icon={<Printer className="size-3.5" />}
                label="打印 / 导出 PDF"
              />
              <Link
                href={activeFullUrl}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <span>全屏</span>
                <ArrowUpRight className="size-3.5" />
              </Link>
            </>
          ) : null}
        </div>
      </div>

      {/* 主画册实时预览区 */}
      <div className="bg-subtle/45 p-4 sm:p-6">
        {hasPoints && activeEmbedUrl ? (
          <div className="space-y-2.5">
            <ScaledDeckIframe
              src={activeEmbedUrl}
              nativeWidth={isConstruction ? 1160 : 1480}
              title={`${projectName} · ${isConstruction ? '施工交底' : (activeStyle?.label ?? '方案画册')}`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
              <span>
                {isConstruction
                  ? '施工交底（不含价格）· 点位图、房间配置、设备与逐点核对表'
                  : `当前风格：${activeStyle?.label ?? '默认'} · 上下滚动可逐页预览完整方案书`}
              </span>
              <span className="tabular-nums">支持 A4 横版打印与无损 PDF 导出</span>
            </div>
          </div>
        ) : (
          <div
            data-slot="archive-proposal-empty"
            className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-card/80 px-6 py-12 text-center"
          >
            <span className="flex size-11 items-center justify-center rounded-2xl bg-subtle text-muted-foreground ring-1 ring-border/70">
              <BookOpen className="size-5" />
            </span>
            <p className="mt-4 text-sm font-medium text-foreground">尚未布置设备点位</p>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
              完成户型底图上传与智能点位布置后，这里将自动呈现完整方案书画册，并支持一键导出与分享。
            </p>
            <div className="mt-5">
              <Button
                variant="primary"
                size="sm"
                as={Link}
                href={`/projects/${projectId}/point-map`}
                label="去布置点位"
              />
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}

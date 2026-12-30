'use client'

import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Compass,
  HelpCircle,
  Layers,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wrench,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { GuestExpertReviewDialog } from '@/app/(frontend)/express/_components/owner-planner-dialogs'
import { ContextualBackLink } from '@/components/contextual-back-link'
import { cn } from '@/lib/utils'

import {
  GUIDE_CATEGORY_GUIDES,
  GUIDE_CONSTRUCTION_PHASES,
  GUIDE_ECOSYSTEMS,
  GUIDE_FAQS,
  GUIDE_SECTIONS,
  type GuideCategoryId,
  type GuideSectionId,
  type GuideStageFilter,
} from '../_data/guide-content'
import type { GuideCategoryProducts } from '../_lib/guide-products'
import { GuideProductCard } from './guide-product-card'

export type GuideInteractiveProps = {
  from?: string | null
  activeProductTotal: number
  buyableProductTotal: number
  productsByCategory: Record<GuideCategoryId, GuideCategoryProducts>
}

function NoPrefetchLink(props: ComponentProps<typeof Link>) {
  return <Link prefetch={false} {...props} />
}

export function GuideInteractive({
  from,
  activeProductTotal,
  buyableProductTotal,
  productsByCategory,
}: GuideInteractiveProps) {
  const [activeSection, setActiveSection] = useState<GuideSectionId>('ecosystems')
  const [stageFilter, setStageFilter] = useState<GuideStageFilter>('all')
  const [selectedCategory, setSelectedCategory] = useState<GuideCategoryId | 'all'>('all')
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({})
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    [GUIDE_FAQS[0].id]: true,
  })
  const [advisorOpen, setAdvisorOpen] = useState(false)

  const totalChecklistCount = useMemo(
    () => GUIDE_CONSTRUCTION_PHASES.reduce((sum, phase) => sum + phase.items.length, 0),
    [],
  )
  const checkedCount = useMemo(() => Object.values(checkedIds).filter(Boolean).length, [checkedIds])

  const visibleEcosystems = useMemo(
    () =>
      stageFilter === 'all'
        ? GUIDE_ECOSYSTEMS
        : GUIDE_ECOSYSTEMS.filter((eco) => eco.stages.includes(stageFilter)),
    [stageFilter],
  )

  const visibleCategories = useMemo(
    () =>
      selectedCategory === 'all'
        ? GUIDE_CATEGORY_GUIDES
        : GUIDE_CATEGORY_GUIDES.filter((cat) => cat.id === selectedCategory),
    [selectedCategory],
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return
    const elements = GUIDE_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => Boolean(el),
    )
    if (elements.length === 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const topId = visible[0]?.target.id as GuideSectionId | undefined
        if (topId) setActiveSection(topId)
      },
      { rootMargin: '-18% 0px -65% 0px', threshold: 0 },
    )
    for (const el of elements) observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function toggleChecklistItem(id: string) {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  function toggleFaq(id: string) {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-6 pb-20 sm:px-6 lg:px-8 lg:pt-10">
      {/* 顶部智能来源返回 + 轻面包屑 */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ContextualBackLink from={from} fallbackHref="/home" fallbackLabel="返回首页" />
          <span aria-hidden className="text-border">
            /
          </span>
          <span className="text-xs font-medium text-muted-foreground">业主实战方案手册</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/40 px-2.5 py-1">
            <BookOpen className="size-3.5 text-primary" aria-hidden />
            免登录公开阅读
          </span>
          {activeProductTotal > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/40 px-2.5 py-1 tabular-nums">
              <ShoppingBag className="size-3.5 text-primary" aria-hidden />
              实时连通 {activeProductTotal} 款在售参考品
            </span>
          ) : null}
        </div>
      </div>

      {/* Hero 区：Apple / Stripe Docs 级克制清晰排版 */}
      <section
        aria-labelledby="guide-hero-title"
        className="border-b border-border/70 pb-8 sm:pb-10"
      >
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-subtle/70 px-3 py-1 text-xs font-medium text-muted-foreground">
            <Compass className="size-3.5 text-primary" aria-hidden />
            <span>从 0 到 1 独立规划全屋智能 · 2026 实战指南</span>
          </div>
          <h1
            id="guide-hero-title"
            className="text-2xl font-semibold tracking-tight text-foreground sm:text-4xl sm:leading-tight"
          >
            我应该如何制作我的智能家居方案
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
            不卖玄学概念，也不堆砌营销话术。这份手册按真实装修时间线，一次讲清五大主流生态怎么选、七大核心品类看什么参数、装修布线与木工油漆怎么配合验收，以及业主最常踩的
            10 个坑——并直接连通真实在售产品库，帮你 10 分钟做出可落地、能直接交底的自家方案。
          </p>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <Button
            as={Link}
            href="/express"
            variant="primary"
            size="sm"
            className="h-9 rounded-full px-4"
            icon={<Sparkles className="size-3.5" />}
            label="开始创作我家 2D 点位图"
          />
          <Button
            as={NoPrefetchLink}
            href="/demo/110"
            variant="secondary"
            size="sm"
            className="h-9 rounded-full px-3.5"
            label="看 110㎡ 示例项目"
          />
          <Button
            as={NoPrefetchLink}
            href="/demo/180"
            variant="secondary"
            size="sm"
            className="h-9 rounded-full px-3.5"
            label="看 180㎡ 独栋示例"
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 rounded-full px-3.5"
            onClick={() => setAdvisorOpen(true)}
            icon={<MessageCircle className="size-3.5 text-primary" />}
            label="¥20 专属顾问 1 对 1 审方案"
          />
        </div>
      </section>

      {/* 移动端横向章节快速跳转胶囊（< 1024px 显示，零横向整页溢出） */}
      <nav
        aria-label="手册章节快速跳转"
        data-slot="guide-mobile-toc"
        className="sticky top-16 z-30 -mx-4 mt-4 border-b border-border/70 bg-background/95 px-4 py-2.5 backdrop-blur-md lg:hidden"
      >
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {GUIDE_SECTIONS.map((section) => {
            const active = activeSection === section.id
            return (
              <a
                key={section.id}
                href={`#${section.id}`}
                onClick={() => setActiveSection(section.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border/80 bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                <span className="font-mono text-[10px] opacity-70">{section.chapter}</span>
                <span>{section.shortLabel}</span>
              </a>
            )
          })}
        </div>
      </nav>

      {/* 主体双栏：桌面左侧吸顶目录 + 右侧宽舒阅读主列 */}
      <div className="mt-8 flex flex-col gap-10 lg:mt-10 lg:flex-row lg:items-start lg:gap-12">
        <aside
          aria-label="手册目录"
          data-slot="guide-desktop-toc"
          className="hidden w-56 shrink-0 lg:sticky lg:top-24 lg:block"
        >
          <p className="mb-3 px-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            章节目录
          </p>
          <nav className="space-y-1">
            {GUIDE_SECTIONS.map((section) => {
              const active = activeSection === section.id
              return (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  onClick={() => setActiveSection(section.id)}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                    active
                      ? 'bg-muted font-medium text-foreground'
                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                  )}
                >
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {section.chapter}
                  </span>
                  <span className="truncate">{section.shortLabel}</span>
                </a>
              )
            })}
          </nav>

          <div className="mt-6 rounded-xl border border-border/70 bg-subtle/50 p-3.5 text-xs">
            <p className="font-medium text-foreground">边看边画自家方案</p>
            <p className="mt-1 leading-relaxed text-muted-foreground">
              上传开发商户型图或手机拍图，免费生成全屋 2D 智能点位与实时报价。
            </p>
            <Button
              as={Link}
              href="/express"
              variant="secondary"
              size="sm"
              className="mt-3 w-full justify-center rounded-lg"
              icon={<ArrowRight className="size-3.5" />}
              label="进入极简创作台"
            />
          </div>
        </aside>

        <div className="min-w-0 flex-1 space-y-16 sm:space-y-20">
          {/* 第 1 章：五大主流生态对比与必备条件 */}
          <section id="ecosystems" aria-labelledby="sec-ecosystems" className="scroll-mt-28">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-4">
              <div className="space-y-1">
                <p className="font-mono text-xs text-primary">CHAPTER 01</p>
                <h2
                  id="sec-ecosystems"
                  className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                  五大主流生态深度对比与必备条件
                </h2>
              </div>
              <div
                role="group"
                aria-label="按装修阶段筛选生态"
                className="inline-flex rounded-full border border-border/80 bg-muted/40 p-0.5 text-xs"
              >
                {(
                  [
                    { id: 'all', label: '全部 5 大生态' },
                    { id: 'rough', label: '毛坯前装' },
                    { id: 'finished', label: '精装 / 旧房改造' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    data-slot={`guide-stage-filter-${tab.id}`}
                    aria-pressed={stageFilter === tab.id}
                    onClick={() => setStageFilter(tab.id)}
                    className={cn(
                      'cursor-pointer rounded-full px-3 py-1 font-medium transition-colors',
                      stageFilter === tab.id
                        ? 'bg-background text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              选生态的第一原则不是「谁最贵」，而是匹配你的<strong>装修阶段（毛坯 vs 精装）</strong>
              、<strong>手机与常用家电阵营</strong>以及<strong>真实预算带</strong>。下表按 100–180㎡
              常见住宅口径整理，方便先一眼定方向：
            </p>

            {/* 对比总表（独立横向滚动容器，保证 390px 绝不撑破页面宽度） */}
            <div className="mt-5 overflow-x-auto rounded-xl border border-border/80 bg-card">
              <table
                data-slot="guide-ecosystem-table"
                className="w-full min-w-[680px] border-collapse text-left text-xs"
              >
                <thead>
                  <tr className="border-b border-border/80 bg-muted/40 text-muted-foreground">
                    <th className="min-w-[144px] px-3.5 py-3 font-semibold text-foreground">
                      生态体系
                    </th>
                    <th className="px-3.5 py-3 font-semibold text-foreground">核心协议</th>
                    <th className="px-3.5 py-3 font-semibold text-foreground">必备条件与中枢</th>
                    <th className="min-w-[136px] px-3.5 py-3 font-semibold text-foreground">
                      参考预算（100–180㎡）
                    </th>
                    <th className="px-3.5 py-3 font-semibold text-foreground">一句话选型</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {visibleEcosystems.map((eco) => (
                    <tr key={eco.id} className="align-top transition-colors hover:bg-muted/20">
                      <td className="px-3.5 py-3 font-medium text-foreground">
                        <div>{eco.name}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {eco.stages.includes('rough') ? (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              毛坯适合
                            </span>
                          ) : null}
                          {eco.stages.includes('finished') ? (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
                              精装可改
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-muted-foreground">{eco.protocol}</td>
                      <td className="px-3.5 py-3 text-muted-foreground">{eco.coreHardware}</td>
                      <td className="px-3.5 py-3 font-medium tabular-nums text-foreground">
                        {eco.budgetRange}
                      </td>
                      <td className="px-3.5 py-3 text-muted-foreground">{eco.recommendedFor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 五大生态深度拆解卡 */}
            <div className="mt-6 grid gap-4">
              {visibleEcosystems.map((eco) => (
                <article
                  key={eco.id}
                  data-slot="guide-ecosystem-card"
                  className="rounded-2xl border border-border/80 bg-card p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-foreground">{eco.name}</h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">{eco.subtitle}</p>
                    </div>
                    <Badge variant="neutral" label={eco.budgetRange} />
                  </div>

                  <dl className="mt-4 grid gap-3 rounded-xl bg-subtle/55 p-3.5 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="font-medium text-foreground">前置条件与配电要求</dt>
                      <dd className="mt-1 leading-relaxed text-muted-foreground">
                        {eco.prerequisites}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-medium text-foreground">断网本地化表现</dt>
                      <dd className="mt-1 leading-relaxed text-muted-foreground">
                        {eco.offlineLocal}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <p className="font-medium text-foreground">核心优势</p>
                      <ul className="space-y-1 text-muted-foreground">
                        {eco.pros.map((line) => (
                          <li key={line} className="flex items-start gap-1.5">
                            <CheckCircle2
                              className="mt-0.5 size-3.5 shrink-0 text-success"
                              aria-hidden
                            />
                            <span className="leading-relaxed">{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="space-y-1.5">
                      <p className="font-medium text-foreground">局限与避坑点</p>
                      <ul className="space-y-1 text-muted-foreground">
                        {eco.cons.map((line) => (
                          <li key={line} className="flex items-start gap-1.5">
                            <AlertTriangle
                              className="mt-0.5 size-3.5 shrink-0 text-warning"
                              aria-hidden
                            />
                            <span className="leading-relaxed">{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* 第 2 章：七大核心品类拆解 + 实时连通 Postgres 真库 Products 京东/淘宝直买 */}
          <section id="categories" aria-labelledby="sec-categories" className="scroll-mt-28">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-4">
              <div className="space-y-1">
                <p className="font-mono text-xs text-primary">CHAPTER 02</p>
                <h2
                  id="sec-categories"
                  className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                  七大核心品类拆解与真库参考选品
                </h2>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {activeProductTotal > 0
                  ? `已连通产品库 ${activeProductTotal} 款在售商品${buyableProductTotal > 0 ? `（含 ${buyableProductTotal} 款京东/淘宝直买）` : ''}`
                  : '严守零假数据 · 后台上架在售商品后自动同步展示'}
              </span>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              每个品类先看<strong>工作原理、关键预留尺寸与避坑口诀</strong>
              ，下方参考商品全部实时读取自系统真实在售产品库，点击即可通过安全同域跳转直达京东 /
              淘宝查看现价与评价，不编造任何假链接。
            </p>

            {/* 品类快速筛选标签 */}
            <div role="group" aria-label="按品类筛选" className="mt-4 flex flex-wrap gap-1.5">
              <button
                type="button"
                data-slot="guide-category-tab-all"
                aria-pressed={selectedCategory === 'all'}
                onClick={() => setSelectedCategory('all')}
                className={cn(
                  'cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  selectedCategory === 'all'
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border/80 bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                全部 7 大品类
              </button>
              {GUIDE_CATEGORY_GUIDES.map((cat) => {
                const count = productsByCategory[cat.id]?.totalCount ?? 0
                const active = selectedCategory === cat.id
                return (
                  <button
                    key={cat.id}
                    type="button"
                    data-slot={`guide-category-tab-${cat.id}`}
                    aria-pressed={active}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'border-foreground bg-foreground text-background'
                        : 'border-border/80 bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{cat.shortLabel}</span>
                    {count > 0 ? (
                      <span className="font-mono text-[10px] opacity-70">{count}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>

            <div className="mt-6 space-y-8">
              {visibleCategories.map((cat) => {
                const bucket = productsByCategory[cat.id] ?? { totalCount: 0, items: [] }
                return (
                  <article
                    key={cat.id}
                    id={`cat-${cat.id}`}
                    data-slot={`guide-category-section-${cat.id}`}
                    className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-primary">
                            {cat.indexLabel}
                          </span>
                          <h3 className="text-base font-semibold text-foreground sm:text-lg">
                            {cat.title}
                          </h3>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{cat.subtitle}</p>
                      </div>
                      <Badge
                        variant="neutral"
                        label={
                          bucket.totalCount > 0 ? `${bucket.totalCount} 款在售参考` : '待产品库上架'
                        }
                      />
                    </div>

                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                      {cat.principle}
                    </p>

                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <div className="rounded-xl bg-subtle/55 p-3.5 text-xs">
                        <p className="flex items-center gap-1.5 font-medium text-foreground">
                          <Layers className="size-3.5 text-primary" aria-hidden />
                          关键参数与预留尺寸
                        </p>
                        <ul className="mt-2 space-y-1.5 text-muted-foreground">
                          {cat.specs.map((spec) => (
                            <li key={spec} className="flex items-start gap-1.5 leading-relaxed">
                              <span
                                aria-hidden
                                className="mt-1.5 size-1 shrink-0 rounded-full bg-primary"
                              />
                              <span>{spec}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="rounded-xl bg-subtle/55 p-3.5 text-xs">
                        <p className="flex items-center gap-1.5 font-medium text-foreground">
                          <AlertTriangle className="size-3.5 text-warning" aria-hidden />
                          高频避坑口诀
                        </p>
                        <ul className="mt-2 space-y-1.5 text-muted-foreground">
                          {cat.pitfalls.map((pitfall) => (
                            <li key={pitfall} className="flex items-start gap-1.5 leading-relaxed">
                              <span
                                aria-hidden
                                className="mt-1.5 size-1 shrink-0 rounded-full bg-warning"
                              />
                              <span>{pitfall}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {/* 真实数据库 Products 京东/淘宝直买卡（0 假数据） */}
                    <div className="mt-5">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-foreground">
                          在售参考型号（实时同步产品库）
                        </p>
                        {bucket.totalCount > bucket.items.length ? (
                          <Link
                            href="/catalog"
                            className="text-xs text-primary hover:underline underline-offset-4"
                          >
                            查看全部 {bucket.totalCount} 款 →
                          </Link>
                        ) : null}
                      </div>

                      {bucket.items.length > 0 ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {bucket.items.map((item) => (
                            <GuideProductCard key={item.id} item={item} />
                          ))}
                        </div>
                      ) : (
                        <div
                          data-slot={`guide-category-empty-${cat.id}`}
                          className="rounded-xl border border-dashed border-border bg-muted/25 px-4 py-3.5 text-xs leading-relaxed text-muted-foreground"
                        >
                          <p className="font-medium text-foreground">
                            暂无匹配在售参考商品（后台上架后自动同步展示）
                          </p>
                          <p className="mt-1">{cat.emptyCatalogSpecHint}</p>
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </section>

          {/* 第 3 章：安装、预留、施工配合与调试 4 阶段避坑清单 */}
          <section id="construction" aria-labelledby="sec-construction" className="scroll-mt-28">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-4">
              <div className="space-y-1">
                <p className="font-mono text-xs text-primary">CHAPTER 03</p>
                <h2
                  id="sec-construction"
                  className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                  安装、预留、施工配合与调试 4 阶段避坑清单
                </h2>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span
                  data-slot="guide-checklist-progress"
                  className="rounded-full border border-border/80 bg-muted/40 px-2.5 py-1 font-medium tabular-nums text-foreground"
                >
                  已核对 {checkedCount} / {totalChecklistCount} 项
                </span>
                {checkedCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setCheckedIds({})}
                    className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="size-3" aria-hidden />
                    重置
                  </button>
                ) : null}
              </div>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              以下为<strong>纯前端阅读辅助核对清单</strong>
              （供现场施工核对与竣工验收时逐条对照，不会修改项目数据库）。标有
              <span className="mx-1 inline-block rounded bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium text-warning">
                必查
              </span>
              的项目一旦遗漏，封槽后返工代价极高。
            </p>

            <div className="mt-6 space-y-5">
              {GUIDE_CONSTRUCTION_PHASES.map((phase) => (
                <article
                  key={phase.id}
                  data-slot={`guide-phase-${phase.id}`}
                  className="rounded-2xl border border-border/80 bg-card p-5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
                        {phase.stepLabel}
                      </span>
                      <h3 className="text-base font-semibold text-foreground">{phase.title}</h3>
                    </div>
                    <span className="text-xs text-muted-foreground">{phase.timing}</span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                    {phase.summary}
                  </p>

                  <ul className="mt-4 divide-y divide-border/60 rounded-xl border border-border/70 bg-subtle/35">
                    {phase.items.map((item) => {
                      const checked = Boolean(checkedIds[item.id])
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            data-slot={`guide-check-${item.id}`}
                            onClick={() => toggleChecklistItem(item.id)}
                            className="flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left transition-colors hover:bg-muted/40"
                          >
                            <span
                              className={cn(
                                'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors',
                                checked
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-border bg-background text-transparent',
                              )}
                            >
                              {checked ? (
                                <Check className="size-3" strokeWidth={2.5} aria-hidden />
                              ) : (
                                <Circle className="size-3" aria-hidden />
                              )}
                            </span>
                            <span className="min-w-0 flex-1 space-y-0.5">
                              <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                                <span
                                  className={cn(
                                    checked
                                      ? 'text-muted-foreground line-through'
                                      : 'text-foreground',
                                  )}
                                >
                                  {item.label}
                                </span>
                                {item.critical ? (
                                  <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                                    必查
                                  </span>
                                ) : null}
                              </span>
                              <span className="block text-xs leading-relaxed text-muted-foreground">
                                {item.detail}
                              </span>
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </article>
              ))}
            </div>
          </section>

          {/* 第 4 章：10 大业主高频 FAQ */}
          <section id="faq" aria-labelledby="sec-faq" className="scroll-mt-28">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border/70 pb-4">
              <div className="space-y-1">
                <p className="font-mono text-xs text-primary">CHAPTER 04</p>
                <h2
                  id="sec-faq"
                  className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                  10 大业主高频常见问题 FAQ
                </h2>
              </div>
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <HelpCircle className="size-3.5" aria-hidden />
                点击任意问题展开完整解答
              </span>
            </div>

            <div className="mt-5 divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-card">
              {GUIDE_FAQS.map((faq) => {
                const open = Boolean(openFaqIds[faq.id])
                return (
                  <div key={faq.id} data-slot={`guide-faq-${faq.id}`}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => toggleFaq(faq.id)}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-muted/30 sm:px-5"
                    >
                      <span className="text-sm font-medium text-foreground">{faq.question}</span>
                      <ChevronDown
                        aria-hidden
                        className={cn(
                          'size-4 shrink-0 text-muted-foreground transition-transform',
                          open && 'rotate-180 text-foreground',
                        )}
                      />
                    </button>
                    {open ? (
                      <div className="space-y-2.5 border-t border-border/50 bg-subtle/35 px-4 py-4 text-sm leading-relaxed text-muted-foreground sm:px-5">
                        <p className="whitespace-pre-line">{faq.answer}</p>
                        <p className="inline-flex items-start gap-1.5 rounded-lg bg-primary/8 px-3 py-2 text-xs font-medium text-foreground">
                          <ShieldCheck
                            className="mt-0.5 size-3.5 shrink-0 text-primary"
                            aria-hidden
                          />
                          <span>一句话结论：{faq.takeaway}</span>
                        </p>
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>

          {/* 第 5 章：底部自然转化闭环 */}
          <section id="next-steps" aria-labelledby="sec-next-steps" className="scroll-mt-28">
            <div className="rounded-2xl border border-border/80 bg-card p-6 sm:p-8">
              <div className="max-w-2xl space-y-2">
                <p className="font-mono text-xs text-primary">CHAPTER 05 · NEXT STEPS</p>
                <h2
                  id="sec-next-steps"
                  className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                  把这份手册落成你家自己的全屋智能方案
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  不用从零画
                  CAD，也不用被不透明套餐绑架。直接上传你家户型图，按房间勾选需要的品类与在售型号，生成透明报价与设备清单。
                </p>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <Link
                  href="/express"
                  data-slot="guide-cta-express"
                  className="group flex flex-col justify-between gap-3 rounded-xl border border-foreground/15 bg-foreground p-4 text-background transition-opacity hover:opacity-92"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold">
                        <Sparkles className="size-4" aria-hidden />
                        开始创作我家 2D 点位图（免费）
                      </span>
                      <ArrowRight
                        className="size-4 transition-transform group-hover:translate-x-0.5"
                        aria-hidden
                      />
                    </div>
                    <p className="text-xs opacity-80">
                      上传开发商户型图或手机照片，一键生成全屋点位与实时报价清单。
                    </p>
                  </div>
                </Link>

                <div className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-subtle/50 p-4">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">先看完整示例项目详情</p>
                    <p className="text-xs text-muted-foreground">
                      直接体验 110㎡ 平层与 180㎡ 独栋的 2D 点位图、分类勾选与透明清单。
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      as={NoPrefetchLink}
                      href="/demo/110"
                      variant="secondary"
                      size="sm"
                      data-slot="guide-cta-demo-110"
                      label="110㎡ 平层示例"
                    />
                    <Button
                      as={NoPrefetchLink}
                      href="/demo/180"
                      variant="secondary"
                      size="sm"
                      data-slot="guide-cta-demo-180"
                      label="180㎡ 独栋示例"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  data-slot="guide-cta-advisor"
                  onClick={() => setAdvisorOpen(true)}
                  className="group flex cursor-pointer flex-col justify-between gap-2 rounded-xl border border-border/80 bg-subtle/50 p-4 text-left transition-colors hover:border-primary/40 hover:bg-subtle/80"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <MessageCircle className="size-4 text-primary" aria-hidden />
                      ¥20 专属顾问 1 对 1 审方案
                    </span>
                    <Badge variant="neutral" label="¥20 / 次" />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    拿不准梁位、吊顶尺寸或网关选型？扫码加专属顾问，逐间把关微调至你满意确认。
                  </p>
                </button>

                <Link
                  href="/install-hall"
                  data-slot="guide-cta-install-hall"
                  className="group flex flex-col justify-between gap-2 rounded-xl border border-border/80 bg-subtle/50 p-4 transition-colors hover:border-foreground/30 hover:bg-subtle/80"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <Wrench className="size-4 text-primary" aria-hidden />
                      匹配靠谱安装调试服务商
                    </span>
                    <ArrowRight
                      className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                      aria-hidden
                    />
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    自购设备透明省钱，按自家点位方案自主心理出价，撮合本地专业调试师傅上门。
                  </p>
                </Link>
              </div>
            </div>
          </section>
        </div>
      </div>

      <GuestExpertReviewDialog open={advisorOpen} onOpenChange={setAdvisorOpen} />
    </main>
  )
}

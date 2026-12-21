'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Box,
  FolderKanban,
  Laptop,
  MessageCircle,
  ShoppingBag,
  Sparkles,
  Wrench,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import {
  WechatContactModal,
  type WechatContactModalVariant,
} from '@/components/landing/wechat-contact-modal'
import { yuan } from '@/lib/quotes'

export type HomeDemoCardData = {
  slug: '110' | '180'
  title: string
  metaLine: string
  floorCount: number
  pointCount: number
  categoryCount: number
  totalPriceYuan: number | null
  pendingLineCount: number
  ecosystemLabel: string
  thumbnailUrl: string
  thumbnailWidth: number
  thumbnailHeight: number
  detailHref: string
  proposalHref: string
  showcaseHref: string
}

export type HomeHubViewProps = {
  activeCatalogCount: number
  demos: readonly HomeDemoCardData[]
  desktopAllowed: boolean
}

const GUIDE_CHAPTER_PREVIEWS = [
  '五大主流生态对比（米家 / Apple Home / 鸿蒙智家 / KNX / Aqara）',
  '七大核心品类选型参数与真库在售参考价直连',
  '水电布线 · 木工吊顶 · 调试收尾四阶段避坑清单',
  '10 大业主高频决策 FAQ，免登录随时查阅',
] as const

/**
 * 极简白底苹果编辑风功能主首页（`/home`，Issue #809）：
 * 与 `/guide`、`/demo/110`、`/demo/180` 保持 100% 统一视觉语言；
 * 全部商品总数、样板点位数、实时总价均由服务端直读真实 `Products` 目录与 `computeDemoProjectState` 生成（零假价/零假数据）。
 */
export function HomeHubView({ activeCatalogCount, demos, desktopAllowed }: HomeHubViewProps) {
  const [modalOpen, setModalOpen] = useState(false)
  const [modalVariant, setModalVariant] = useState<WechatContactModalVariant>('contact')

  function openWechatModal(variant: WechatContactModalVariant) {
    setModalVariant(variant)
    setModalOpen(true)
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
      {/* 1. 首屏 Hero：单焦点清晰表达 + 实时真品库状态 */}
      <section
        aria-labelledby="home-hub-title"
        data-slot="home-hub-hero"
        className="border-b border-border/60 pt-10 pb-10 sm:pt-14 sm:pb-12"
      >
        <div className="max-w-4xl space-y-4 sm:space-y-5">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-subtle/70 px-3 py-1 font-medium text-foreground">
              <Sparkles className="size-3.5 text-primary" aria-hidden />
              繁梦空间 · 业主自助规划全屋智能
            </span>
            <span
              data-slot="home-live-catalog-count"
              className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-muted/35 px-3 py-1 tabular-nums"
            >
              <ShoppingBag className="size-3.5 text-primary" aria-hidden />
              {activeCatalogCount > 0
                ? `${activeCatalogCount} 款在售真品实时连通`
                : '产品库暂未上架在售商品'}
            </span>
          </div>

          <h1
            id="home-hub-title"
            className="text-[1.875rem] leading-[1.2] font-semibold tracking-[-0.03em] text-foreground sm:text-[2.75rem] sm:leading-[1.16]"
          >
            <span className="inline-block">上传你家户型图，</span>
            <br className="hidden sm:inline" />
            <span className="inline-block">免费生成全屋智能</span>{' '}
            <span className="inline-block">2D 点位图与实时报价</span>
          </h1>

          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground sm:text-base">
            免费 2D · 首单免费体验 3D / 第 2 次起 ¥9.9 · 京东/淘宝透明比价 · 自主出价找师傅装调
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button
              as={Link}
              href="/express"
              variant="primary"
              size="md"
              className="h-10 rounded-full px-5"
              icon={<Sparkles className="size-4" />}
              label="开始创作我家 2D 点位图"
            />
            <Button
              as={Link}
              href="/"
              variant="secondary"
              size="md"
              className="h-10 rounded-full px-5"
              icon={<Box className="size-4" />}
              label="沉浸看 3D 样板间"
            />
            <Link
              href="/guide?from=/home"
              data-slot="home-guide-inline-link"
              className="inline-flex items-center gap-1 px-2 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <span>先读《智能家居方案手册》</span>
              <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* 2. 双真实样板示例卡片（实时点位 + 实时在售报价 + 等比零变形 2D 缩略图） */}
      <section
        aria-labelledby="home-demos-title"
        data-slot="home-demo-section"
        className="border-b border-border/60 py-10 sm:py-12"
      >
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <h2
              id="home-demos-title"
              className="text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl"
            >
              真实样板项目
            </h2>
            <p className="text-sm text-muted-foreground">
              免登录直接进入示例详情页，实时汇总当前产品库公开在售零售价，与上传自家户型后的体验一致。
            </p>
          </div>
          <Link
            href="/catalog"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <span>浏览全部在售设备</span>
            <ArrowUpRight aria-hidden className="size-3.5" />
          </Link>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {demos.map((demo) => {
            const hasPriced = demo.totalPriceYuan !== null && demo.totalPriceYuan > 0
            return (
              <article
                key={demo.slug}
                data-slot={`home-demo-card-${demo.slug}`}
                className="group flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border/75 bg-card transition-shadow hover:shadow-sm"
              >
                <Link
                  href={demo.detailHref}
                  aria-label={`打开${demo.title}`}
                  className="flex aspect-[16/10] w-full items-center justify-center overflow-hidden border-b border-border/60 bg-subtle/45 p-4"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- 静态本地 2D 户型底图，严格按原图横竖比收缩包覆零拉伸 */}
                  <img
                    src={demo.thumbnailUrl}
                    alt={`${demo.title} 2D 户型平面图`}
                    width={demo.thumbnailWidth}
                    height={demo.thumbnailHeight}
                    className="h-auto max-h-full w-auto max-w-full rounded-lg object-contain shadow-2xs transition-transform duration-300 group-hover:scale-[1.015]"
                  />
                </Link>

                <div className="flex flex-1 flex-col gap-5 p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold tracking-[-0.015em] text-foreground">
                          {demo.title}
                        </h3>
                        <Badge variant="neutral" label={demo.ecosystemLabel} />
                      </div>
                      <p className="text-xs text-muted-foreground">{demo.metaLine}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p
                        data-slot={`home-demo-total-${demo.slug}`}
                        className="font-mono text-xl leading-none font-semibold tracking-[-0.02em] text-foreground tabular-nums"
                      >
                        {hasPriced ? yuan(demo.totalPriceYuan!) : '待选型'}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                        {demo.pendingLineCount > 0
                          ? `含 ${demo.pendingLineCount} 项待选型`
                          : '全部设备已定价'}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground tabular-nums">
                    {demo.pointCount} 个智能点位 · {demo.categoryCount} 大品类 · {demo.floorCount}{' '}
                    张楼层图纸
                  </p>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
                    <Link
                      href={demo.detailHref}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-colors hover:text-primary"
                    >
                      <span>进入项目详情</span>
                      <ArrowRight aria-hidden className="size-3.5" />
                    </Link>

                    <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
                      <Link
                        href={demo.proposalHref}
                        prefetch={false}
                        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                      >
                        <span>查看方案书</span>
                        <ArrowUpRight aria-hidden className="size-3" />
                      </Link>
                      <span aria-hidden className="h-3 w-px bg-border/80" />
                      <Link
                        href={demo.showcaseHref}
                        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                      >
                        <span>3D 展厅</span>
                        <ArrowUpRight aria-hidden className="size-3" />
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      {/* 3. 业主四步商业闭环 */}
      <section
        aria-labelledby="home-steps-title"
        data-slot="home-owner-loop"
        className="border-b border-border/60 py-14 sm:py-16"
      >
        <div className="mb-8 space-y-1.5">
          <h2
            id="home-steps-title"
            className="text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl"
          >
            清晰四步，从户型图到落地入住
          </h2>
          <p className="text-sm text-muted-foreground">
            每一步费用透明、随时退出，不绑套餐、不强制代购。
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <article className="flex h-full flex-col gap-3 rounded-2xl border border-border/75 bg-subtle/40 p-5">
            <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
              01
            </span>
            <h3 className="text-base font-semibold tracking-[-0.01em] text-foreground">
              免费 2D 点位图与实时报价
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              上传开发商户型图或手机拍图，自动生成常见品类点位并直连真实在售产品库汇总报价。
            </p>
            <div className="mt-auto pt-3">
              <Link
                href="/express"
                className="inline-flex items-center gap-1 text-xs font-medium text-foreground transition-colors hover:text-primary"
              >
                <span>开始上传户型图</span>
                <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </div>
          </article>

          <article className="flex h-full flex-col gap-3 rounded-2xl border border-border/75 bg-subtle/40 p-5">
            <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
              02
            </span>
            <h3 className="text-base font-semibold tracking-[-0.01em] text-foreground">
              ¥9.9 看自家 3D 实景
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              新用户首单免费体验 1 次，第 2 次起 ¥9.9 / 次。白天日照与夜间暖光实景先看再装。
            </p>
            <div className="mt-auto pt-3">
              <Link
                href="/express"
                className="inline-flex items-center gap-1 text-xs font-medium text-foreground transition-colors hover:text-primary"
              >
                <span>生成我的方案</span>
                <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </div>
          </article>

          <article className="flex h-full flex-col gap-3 rounded-2xl border border-border/75 bg-subtle/40 p-5">
            <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
              03
            </span>
            <h3 className="text-base font-semibold tracking-[-0.01em] text-foreground">
              ¥20 专家审方案 & 微信同步
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              可预约顾问 1 对 1 复核梁位、吊顶与动线，或在微信小程序随时同步看图改单。
            </p>
            <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3">
              <button
                type="button"
                data-action="home-expert-modal"
                onClick={() => openWechatModal('expert')}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-foreground transition-colors hover:text-primary"
              >
                <MessageCircle aria-hidden className="size-3.5" />
                <span>¥20 预约审方案</span>
              </button>
              <button
                type="button"
                data-action="home-wechat-modal"
                onClick={() => openWechatModal('contact')}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>微信 / 小程序</span>
              </button>
            </div>
          </article>

          <article className="flex h-full flex-col gap-3 rounded-2xl border border-border/75 bg-subtle/40 p-5">
            <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
              04
            </span>
            <h3 className="text-base font-semibold tracking-[-0.01em] text-foreground">
              自购比价 + 自主出价找装调
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              京东 / 淘宝透明比价自购设备，脱敏发单并由你填写心理出价挑选合适装调师傅。
            </p>
            <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3">
              <Link
                href="/install-hall"
                className="inline-flex items-center gap-1 text-xs font-medium text-foreground transition-colors hover:text-primary"
              >
                <Wrench aria-hidden className="size-3.5" />
                <span>接单大厅</span>
              </Link>
              <Link
                href="/partners"
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <span>服务商入驻</span>
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* 4. 权威方案手册 + 专业版桌面客户端双卡 */}
      <section
        aria-label="方案手册与专业版入口"
        data-slot="home-guide-pro-section"
        className="py-14 sm:py-16"
      >
        <div className="grid gap-6 md:grid-cols-2">
          <article className="flex h-full flex-col rounded-2xl border border-border/75 bg-card p-6 sm:p-7">
            <div className="inline-flex size-10 items-center justify-center rounded-xl border border-border/70 bg-subtle/70 text-foreground">
              <BookOpen className="size-5" strokeWidth={1.6} aria-hidden />
            </div>
            <h2 className="mt-4 text-lg font-semibold tracking-[-0.015em] text-foreground">
              我应该如何制作我的智能家居方案
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              按真实装修时间线整理的公开实战手册，免登录随时查阅并与在售产品库实时联动。
            </p>
            <ul className="mt-4 space-y-2 text-xs text-muted-foreground">
              {GUIDE_CHAPTER_PREVIEWS.map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <span aria-hidden className="mt-1.5 size-1 shrink-0 rounded-full bg-primary" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <div className="mt-auto pt-6">
              <Button
                as={Link}
                href="/guide?from=/home"
                variant="secondary"
                size="sm"
                className="rounded-full px-4"
                icon={<ArrowRight className="size-3.5" />}
                label="阅读完整方案手册"
              />
            </div>
          </article>

          <article
            id="desktop"
            className="flex h-full flex-col rounded-2xl border border-border/75 bg-card p-6 sm:p-7"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex size-10 items-center justify-center rounded-xl border border-border/70 bg-subtle/70 text-foreground">
                <Laptop className="size-5" strokeWidth={1.6} aria-hidden />
              </div>
              <Badge variant="neutral" label="可选重工具" />
            </div>
            <h2 className="mt-4 text-lg font-semibold tracking-[-0.015em] text-foreground">
              专业版桌面客户端 & 我的工作台
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              日常业主直接在浏览器或微信小程序即可完成全流程规划；如果你习惯高频编辑多套户型、使用全局快捷键与离线高稳打印导出，可选装
              Windows / macOS 桌面客户端。
            </p>
            <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-subtle/50 p-4 text-xs ring-1 ring-border/60">
              <div>
                <dt className="font-medium text-foreground">桌面支持平台</dt>
                <dd className="mt-0.5 text-muted-foreground">Windows · macOS (Apple/Intel)</dd>
              </div>
              <div>
                <dt className="font-medium text-foreground">账号数据互通</dt>
                <dd className="mt-0.5 text-muted-foreground">网页 · 小程序 · 桌面端实时同步</dd>
              </div>
            </dl>
            <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-6">
              {desktopAllowed ? (
                <Button
                  as={Link}
                  href="/projects"
                  variant="primary"
                  size="sm"
                  className="rounded-full px-4"
                  icon={<FolderKanban className="size-3.5" />}
                  label="进入我的工作台"
                />
              ) : (
                <>
                  <Button
                    as={Link}
                    href="/download"
                    variant="secondary"
                    size="sm"
                    className="rounded-full px-4"
                    icon={<Laptop className="size-3.5" />}
                    label="下载专业版（Windows / macOS）"
                  />
                  <Button
                    as={Link}
                    href="/projects"
                    variant="ghost"
                    size="sm"
                    className="rounded-full px-4"
                    icon={<FolderKanban className="size-3.5" />}
                    label="我的项目工作台"
                  />
                </>
              )}
            </div>
          </article>
        </div>
      </section>

      <WechatContactModal open={modalOpen} onOpenChange={setModalOpen} variant={modalVariant} />
    </main>
  )
}

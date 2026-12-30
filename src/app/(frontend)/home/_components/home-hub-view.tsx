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
  Sparkles,
  Wrench,
} from 'lucide-react'

import { EcosystemLogoBadge } from '@/components/editorial/ecosystem-logo-badge'
import { EditorialCtaBand } from '@/components/editorial/editorial-cta-band'
import {
  WechatContactModal,
  type WechatContactModalVariant,
} from '@/components/landing/wechat-contact-modal'
import { ECOSYSTEMS, type EcosystemSlug } from '@/lib/ecosystems-data'

import { HomeDemoCard, type HomeDemoCardData } from './home-demo-card'

export type { HomeDemoCardData }

export type HomeHubViewProps = {
  activeCatalogCount: number
  ecosystemCounts: Record<EcosystemSlug, number>
  demos: readonly HomeDemoCardData[]
  desktopAllowed: boolean
}

const LIVING_SCENES = [
  {
    src: '/editorial/photos/eco-harmony-hero.webp',
    eyebrow: 'LIGHTING ARCHITECTURE',
    title: '无主灯层次光影',
    caption: '昼夜色温随自然光呼吸过渡，归家一瞬从玄关缓缓点亮至客厅幕墙。',
    span: 'md:col-span-7',
  },
  {
    src: '/editorial/photos/eco-harmony-facade.webp',
    eyebrow: 'ARRIVAL & SECURITY',
    title: '归家迎宾与安防',
    caption: '门锁、庭院照明与离家布防联动，每一道入户光瀑都在替你守家。',
    span: 'md:col-span-5',
  },
  {
    src: '/editorial/photos/eco-mijia-kitchen.webp',
    eyebrow: 'KITCHEN & SENSING',
    title: '餐厨与无感传感',
    caption: '隐形灯带、吸顶音箱与水浸烟雾哨兵各就其位，不用拿起手机也被照顾。',
    span: 'md:col-span-5',
  },
  {
    src: '/editorial/photos/scene-tea-lighting.webp',
    eyebrow: 'QUIET RITUALS',
    title: '静谧茶室与场景联动',
    caption: '一键切换会客、阅读与茶歇光氛，让好材质与好灯光一起静下来。',
    span: 'md:col-span-7',
  },
] as const

const GUIDE_HIGHLIGHTS = [
  '五大主流生态对比（米家 / Aqara / Apple Home / 鸿蒙智家 / KNX）',
  '七大核心品类选型参数与真库在售参考价直连',
  '木工吊顶 · 设备安装 · 调试收尾多阶段避坑清单',
  '10 大业主高频决策 FAQ，免登录随时查阅',
] as const

/**
 * 旗舰高定杂志风主首页（`/home`，Issue #813）：
 * Apple.com × Aqara × Architectural Digest 深浅节奏：
 * 满幅深色建筑摄影 Hero → 纯白五大生态摄影 Bento 画廊 → 极浅暖灰 `#F6F5F2` 3D⇄2D 样板展厅 →
 * 四大光影生活摄影墙 → 业主四步闭环 + 手册/专业版双卡 → 深墨行动收尾。
 */
export function HomeHubView({
  activeCatalogCount,
  ecosystemCounts,
  demos,
  desktopAllowed,
}: HomeHubViewProps) {
  const [modalOpen, setModalOpen] = useState(false)
  const [modalVariant, setModalVariant] = useState<WechatContactModalVariant>('contact')

  function openWechatModal(variant: WechatContactModalVariant) {
    setModalVariant(variant)
    setModalOpen(true)
  }

  const heroEcosystems = ECOSYSTEMS.slice(0, 2)
  const secondaryEcosystems = ECOSYSTEMS.slice(2, 5)

  return (
    <main className="w-full overflow-x-clip bg-white text-[#14151A]">
      {/* 1. 满幅建筑摄影沉浸首屏（Full-Bleed Editorial Hero） */}
      <section aria-labelledby="home-hub-title" data-slot="home-hub-hero" className="bg-white">
        <div className="mx-auto max-w-[1440px] px-3 pt-3 sm:px-5 sm:pt-4 lg:px-6">
          <div className="relative flex min-h-[540px] w-full flex-col justify-between overflow-hidden rounded-3xl bg-[#111318] text-white shadow-[0_20px_60px_rgb(0_0_0/0.12)] lg:min-h-[600px]">
            <picture className="contents">
              <source srcSet="/editorial/photos/home-hero-villa.webp" type="image/webp" />
              <img
                src="/editorial/photos/home-hero-villa.jpg"
                alt="暮色现代玻璃独栋暖光全景"
                width={1440}
                height={959}
                fetchPriority="high"
                decoding="async"
                className="absolute inset-0 size-full object-cover object-center"
              />
            </picture>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B0D12]/88 via-[#0B0D12]/54 to-[#0B0D12]/16"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D12]/78 via-transparent to-[#0B0D12]/22"
            />

            <div className="relative z-10 flex flex-1 flex-col justify-center px-6 pt-14 pb-10 sm:px-12 lg:px-16">
              <div className="max-w-2xl space-y-6">
                <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-medium tracking-[0.06em] text-white/95 backdrop-blur-md">
                  <Sparkles aria-hidden className="size-3.5" />
                  <span>繁梦空间 · 业主全屋智能设计台</span>
                </p>

                <h1
                  id="home-hub-title"
                  className="text-3xl leading-[1.16] font-semibold tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.12]"
                >
                  <span className="inline-block">好方案，</span>
                  <br className="hidden sm:inline" />
                  <span className="inline-block">先看清光影与账单，</span>
                  <br />
                  <span className="inline-block">再动第一锤。</span>
                </h1>

                <p className="max-w-xl text-sm leading-relaxed text-white/80 sm:text-base">
                  上传开发商户型图或手机拍图，免费生成全屋 2D 点位图与真实在售商品报价；支持 1:1 3D
                  实景预览、自购比价与自主出价找装调。
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    href="/express"
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-6 text-sm font-medium text-[#111318] shadow-sm transition-all hover:bg-white/92"
                  >
                    <Sparkles aria-hidden className="size-4" />
                    <span>开始创作我家 2D 点位图（免费）</span>
                  </Link>
                  <Link
                    href="/"
                    className="inline-flex h-11 items-center gap-2 rounded-full border border-white/30 bg-white/12 px-5 text-sm font-medium text-white backdrop-blur-md transition-colors hover:bg-white/20"
                  >
                    <Box aria-hidden className="size-4" />
                    <span>沉浸体验 3D 展厅</span>
                  </Link>
                </div>
              </div>
            </div>

            {/* 底部玻璃细条：4 项实时真实指标 */}
            <div className="relative z-10 border-t border-white/14 bg-black/32 px-6 py-4 backdrop-blur-md sm:px-12 lg:px-16">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-xs sm:grid-cols-4">
                <div>
                  <dt className="text-white/60">真实在售商品库</dt>
                  <dd
                    data-slot="home-live-catalog-count"
                    className="mt-0.5 text-sm font-semibold text-white tabular-nums"
                  >
                    {activeCatalogCount > 0 ? `${activeCatalogCount} 款在售真品连通` : '待上架同步'}
                  </dd>
                </div>
                <div>
                  <dt className="text-white/60">深度拆解专题</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-white tabular-nums">
                    5 大主流生态全拆解
                  </dd>
                </div>
                <div>
                  <dt className="text-white/60">规划图纸与清单</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-white">2D 点位与报价免费</dd>
                </div>
                <div>
                  <dt className="text-white/60">3D 实景预览权益</dt>
                  <dd className="mt-0.5 text-sm font-semibold text-white">新用户首单 3D 免费</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 五大主流全屋智能生态 Bento 摄影画廊（2 大 + 3 小） */}
      <section
        aria-labelledby="home-ecosystems-title"
        data-slot="home-ecosystems-section"
        className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8"
      >
        <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
              ECOSYSTEMS
            </p>
            <h2
              id="home-ecosystems-title"
              className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
            >
              先选对生态，少走一半弯路
            </h2>
          </div>
          <Link
            href="/ecosystems"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#14151A] transition-opacity hover:opacity-65"
          >
            <span>查看全部生态对比</span>
            <ArrowRight aria-hidden className="size-4" />
          </Link>
        </div>

        <div className="space-y-5">
          {/* 上排：2 大旗舰摄影卡 */}
          <div className="grid gap-5 md:grid-cols-2">
            {heroEcosystems.map((eco) => {
              const count = ecosystemCounts[eco.slug] ?? 0
              return (
                <Link
                  key={eco.slug}
                  href={`/ecosystems/${eco.slug}`}
                  data-slot={`home-eco-card-${eco.slug}`}
                  className="group relative flex h-[340px] flex-col justify-between overflow-hidden rounded-3xl bg-[#14151A] p-6 text-white shadow-[0_1px_3px_rgb(0_0_0/0.06)] sm:p-8 lg:h-[400px]"
                >
                  <picture className="contents">
                    <source srcSet={eco.heroPhoto.replace(/\.jpg$/i, '.webp')} type="image/webp" />
                    <img
                      src={eco.heroPhoto}
                      alt={`${eco.name} 实景空间`}
                      width={1440}
                      height={960}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                  </picture>
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/84 via-black/30 to-black/14"
                  />

                  <div className="relative z-10 flex items-center justify-between gap-3">
                    <EcosystemLogoBadge logos={eco.logos} />
                    <span className="rounded-full border border-white/20 bg-black/42 px-3 py-1 text-[11px] font-medium text-white/95 tabular-nums backdrop-blur-md">
                      {count > 0 ? `${count} 款在售` : '前装定制'}
                    </span>
                  </div>

                  <div className="relative z-10 space-y-2">
                    <p className="text-[11px] font-medium tracking-[0.12em] text-white/75 uppercase">
                      {eco.protocolBadge}
                    </p>
                    <h3 className="text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">
                      {eco.name}
                    </h3>
                    <p className="max-w-md text-sm text-white/82">{eco.tagline}</p>
                    <div className="flex items-center justify-between gap-4 pt-2 text-xs text-white/75">
                      <span className="tabular-nums">参考预算 {eco.budgetBand}</span>
                      <span className="inline-flex items-center gap-1 font-medium text-white transition-transform duration-300 group-hover:translate-x-0.5">
                        <span>深入阅读</span>
                        <ArrowRight aria-hidden className="size-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>

          {/* 下排：3 张精品摄影卡 */}
          <div className="grid gap-5 md:grid-cols-3">
            {secondaryEcosystems.map((eco) => {
              const count = ecosystemCounts[eco.slug] ?? 0
              return (
                <Link
                  key={eco.slug}
                  href={`/ecosystems/${eco.slug}`}
                  data-slot={`home-eco-card-${eco.slug}`}
                  className="group relative flex h-[300px] flex-col justify-between overflow-hidden rounded-3xl bg-[#14151A] p-6 text-white shadow-[0_1px_3px_rgb(0_0_0/0.06)] lg:h-[340px]"
                >
                  <picture className="contents">
                    <source srcSet={eco.heroPhoto.replace(/\.jpg$/i, '.webp')} type="image/webp" />
                    <img
                      src={eco.heroPhoto}
                      alt={`${eco.name} 实景空间`}
                      width={1440}
                      height={960}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                    />
                  </picture>
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/86 via-black/34 to-black/14"
                  />

                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <EcosystemLogoBadge logos={eco.logos} size="sm" />
                    <span className="rounded-full border border-white/20 bg-black/42 px-2.5 py-0.5 text-[11px] font-medium text-white/95 tabular-nums backdrop-blur-md">
                      {count > 0 ? `${count} 款在售` : '前装定制'}
                    </span>
                  </div>

                  <div className="relative z-10 space-y-1.5">
                    <p className="text-[11px] font-medium tracking-[0.1em] text-white/75 uppercase">
                      {eco.protocolBadge}
                    </p>
                    <h3 className="text-xl font-semibold tracking-[-0.02em] text-white">
                      {eco.name}
                    </h3>
                    <p className="line-clamp-2 text-xs leading-relaxed text-white/80">
                      {eco.tagline}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-2 text-xs text-white/75">
                      <span className="tabular-nums">{eco.budgetBand}</span>
                      <span className="inline-flex items-center gap-1 font-medium text-white transition-transform duration-300 group-hover:translate-x-0.5">
                        <span>深入阅读</span>
                        <ArrowRight aria-hidden className="size-3.5" />
                      </span>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        </div>
      </section>

      {/* 3. 「3D 实景 ⇄ 2D 图纸 ⇄ 实时报价」双样板展厅（极浅暖灰 #F6F5F2） */}
      <section
        aria-labelledby="home-demos-title"
        data-slot="home-demo-section"
        className="w-full border-y border-black/[0.05] bg-[#F6F5F2] py-16 sm:py-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
                LIVE SHOWROOM
              </p>
              <h2
                id="home-demos-title"
                className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
              >
                3D 实景、2D 图纸与实时报价，一张图说清
              </h2>
              <p className="text-sm text-[#6B6E75]">
                免登录切换 3D 实景与 2D
                建筑图纸；总额直读真实在售产品库，与上传自家户型后的体验一致。
              </p>
            </div>
            <Link
              href="/catalog"
              className="inline-flex items-center gap-1 text-sm font-medium text-[#14151A] transition-opacity hover:opacity-65"
            >
              <span>浏览全部在售设备</span>
              <ArrowUpRight aria-hidden className="size-4" />
            </Link>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {demos.map((demo) => (
              <HomeDemoCard key={demo.slug} demo={demo} />
            ))}
          </div>
        </div>
      </section>

      {/* 4. 全屋四大生活与光影体验摄影墙（Editorial Bento Grid） */}
      <section
        aria-labelledby="home-scenes-title"
        data-slot="home-scenes-section"
        className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8"
      >
        <div className="mb-9 max-w-2xl space-y-2">
          <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
            LIVING EXPERIENCE
          </p>
          <h2
            id="home-scenes-title"
            className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
          >
            智能的最高境界，是住进去后忘记技术的存在
          </h2>
        </div>

        <div className="grid gap-5 md:grid-cols-12">
          {LIVING_SCENES.map((scene) => (
            <article
              key={scene.src}
              className={`group relative flex h-[300px] flex-col justify-end overflow-hidden rounded-3xl bg-[#14151A] p-6 text-white sm:p-8 lg:h-[360px] ${scene.span}`}
            >
              <picture className="contents">
                <source srcSet={scene.src.replace(/\.jpg$/i, '.webp')} type="image/webp" />
                <img
                  src={scene.src}
                  alt={scene.title}
                  width={1440}
                  height={960}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
              </picture>
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/82 via-black/26 to-transparent"
              />
              <div className="relative z-10 max-w-md space-y-1.5">
                <p className="text-[10px] font-medium tracking-[0.18em] text-white/70 uppercase">
                  {scene.eyebrow}
                </p>
                <h3 className="text-xl font-semibold tracking-[-0.02em] text-white sm:text-2xl">
                  {scene.title}
                </h3>
                <p className="text-xs leading-relaxed text-white/82 sm:text-sm">{scene.caption}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 5. 业主四步闭环 + 手册 / 专业版双卡 + 深墨收尾 */}
      <section
        aria-labelledby="home-steps-title"
        data-slot="home-owner-loop"
        className="w-full border-t border-black/[0.05] bg-[#F6F5F2] py-16 sm:py-20"
      >
        <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6 lg:px-8">
          <div className="space-y-2">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
              HOW IT WORKS
            </p>
            <h2
              id="home-steps-title"
              className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
            >
              清晰四步，从户型图到落地入住
            </h2>
            <p className="text-sm text-[#6B6E75]">
              每一步费用透明、随时退出，不绑套餐、不强制代购。
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <article className="flex h-full flex-col gap-3 rounded-2xl bg-white p-6 ring-1 ring-black/[0.06]">
              <span className="font-mono text-xs font-medium text-[#6B6E75] tabular-nums">01</span>
              <h3 className="text-base font-semibold tracking-[-0.01em] text-[#14151A]">
                免费 2D 点位图与实时报价
              </h3>
              <p className="text-xs leading-relaxed text-[#6B6E75]">
                上传开发商户型图或手机拍图，自动生成常见品类点位并直连真实在售产品库汇总报价。
              </p>
              <div className="mt-auto pt-3">
                <Link
                  href="/express"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#14151A] transition-opacity hover:opacity-65"
                >
                  <span>开始上传户型图</span>
                  <ArrowRight aria-hidden className="size-3.5" />
                </Link>
              </div>
            </article>

            <article className="flex h-full flex-col gap-3 rounded-2xl bg-white p-6 ring-1 ring-black/[0.06]">
              <span className="font-mono text-xs font-medium text-[#6B6E75] tabular-nums">02</span>
              <h3 className="text-base font-semibold tracking-[-0.01em] text-[#14151A]">
                ¥9.9 看自家 3D 实景
              </h3>
              <p className="text-xs leading-relaxed text-[#6B6E75]">
                新用户首单免费体验 1 次，第 2 次起 ¥9.9 / 次。白天日照与夜间暖光实景先看再装。
              </p>
              <div className="mt-auto pt-3">
                <Link
                  href="/express"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#14151A] transition-opacity hover:opacity-65"
                >
                  <span>生成我的方案</span>
                  <ArrowRight aria-hidden className="size-3.5" />
                </Link>
              </div>
            </article>

            <article className="flex h-full flex-col gap-3 rounded-2xl bg-white p-6 ring-1 ring-black/[0.06]">
              <span className="font-mono text-xs font-medium text-[#6B6E75] tabular-nums">03</span>
              <h3 className="text-base font-semibold tracking-[-0.01em] text-[#14151A]">
                ¥20 专家审方案 & 微信同步
              </h3>
              <p className="text-xs leading-relaxed text-[#6B6E75]">
                预约顾问 1 对 1 复核梁位、吊顶与动线，或在微信小程序随时同步看图改单。
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3">
                <button
                  type="button"
                  data-action="home-expert-modal"
                  onClick={() => openWechatModal('expert')}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#14151A] transition-opacity hover:opacity-65"
                >
                  <MessageCircle aria-hidden className="size-3.5" />
                  <span>¥20 预约审方案</span>
                </button>
                <button
                  type="button"
                  data-action="home-wechat-modal"
                  onClick={() => openWechatModal('contact')}
                  className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#6B6E75] transition-colors hover:text-[#14151A]"
                >
                  <span>微信 / 小程序</span>
                </button>
              </div>
            </article>

            <article className="flex h-full flex-col gap-3 rounded-2xl bg-white p-6 ring-1 ring-black/[0.06]">
              <span className="font-mono text-xs font-medium text-[#6B6E75] tabular-nums">04</span>
              <h3 className="text-base font-semibold tracking-[-0.01em] text-[#14151A]">
                自购比价 + 自主出价找装调
              </h3>
              <p className="text-xs leading-relaxed text-[#6B6E75]">
                京东 / 淘宝透明比价自购设备，脱敏发单并由你填写心理出价挑选合适装调师傅。
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3">
                <Link
                  href="/install-hall"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#14151A] transition-opacity hover:opacity-65"
                >
                  <Wrench aria-hidden className="size-3.5" />
                  <span>接单大厅</span>
                </Link>
                <Link
                  href="/partners"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6E75] transition-colors hover:text-[#14151A]"
                >
                  <span>服务商入驻</span>
                </Link>
              </div>
            </article>
          </div>

          <div data-slot="home-guide-pro-section" className="grid gap-6 md:grid-cols-2">
            <article className="flex h-full flex-col rounded-3xl bg-white p-7 ring-1 ring-black/[0.06]">
              <div className="inline-flex size-10 items-center justify-center rounded-2xl bg-[#F6F5F2] text-[#14151A]">
                <BookOpen className="size-5" strokeWidth={1.6} aria-hidden />
              </div>
              <h3 className="mt-4 text-lg font-semibold tracking-[-0.015em] text-[#14151A]">
                我应该如何制作我的智能家居方案
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#6B6E75]">
                按真实装修时间线整理的公开实战手册，免登录随时查阅并与在售产品库实时联动。
              </p>
              <ul className="mt-4 space-y-2 text-xs text-[#6B6E75]">
                {GUIDE_HIGHLIGHTS.map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <span
                      aria-hidden
                      className="mt-1.5 size-1 shrink-0 rounded-full bg-[#14151A]"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-auto pt-6">
                <Link
                  href="/guide?from=/home"
                  data-slot="home-guide-inline-link"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#F6F5F2] px-4 text-xs font-medium text-[#14151A] ring-1 ring-black/[0.06] transition-colors hover:bg-[#ECEAE4]"
                >
                  <span>阅读完整方案手册</span>
                  <ArrowRight aria-hidden className="size-3.5" />
                </Link>
              </div>
            </article>

            <article
              id="desktop"
              className="flex h-full flex-col rounded-3xl bg-white p-7 ring-1 ring-black/[0.06]"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex size-10 items-center justify-center rounded-2xl bg-[#F6F5F2] text-[#14151A]">
                  <Laptop className="size-5" strokeWidth={1.6} aria-hidden />
                </div>
                <span className="rounded-full bg-[#F6F5F2] px-3 py-1 text-[11px] font-medium text-[#6B6E75]">
                  可选重工具
                </span>
              </div>
              <h3 className="mt-4 text-lg font-semibold tracking-[-0.015em] text-[#14151A]">
                专业版桌面客户端 & 我的工作台
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#6B6E75]">
                日常业主直接在浏览器或微信小程序即可完成全流程规划；如需高频编辑多套户型、使用全局快捷键与离线高稳打印导出，可选装
                Windows / macOS 桌面客户端。
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-2xl bg-[#F6F5F2] p-4 text-xs">
                <div>
                  <dt className="font-medium text-[#14151A]">桌面支持平台</dt>
                  <dd className="mt-0.5 text-[#6B6E75]">Windows · macOS (Apple/Intel)</dd>
                </div>
                <div>
                  <dt className="font-medium text-[#14151A]">账号数据互通</dt>
                  <dd className="mt-0.5 text-[#6B6E75]">网页 · 小程序 · 桌面端实时同步</dd>
                </div>
              </dl>
              <div className="mt-auto flex flex-wrap items-center gap-2.5 pt-6">
                {desktopAllowed ? (
                  <Link
                    href="/projects"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#14151A] px-4 text-xs font-medium text-white transition-opacity hover:opacity-90"
                  >
                    <FolderKanban aria-hidden className="size-3.5" />
                    <span>进入我的工作台</span>
                  </Link>
                ) : (
                  <>
                    <Link
                      href="/download"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#F6F5F2] px-4 text-xs font-medium text-[#14151A] ring-1 ring-black/[0.06] transition-colors hover:bg-[#ECEAE4]"
                    >
                      <Laptop aria-hidden className="size-3.5" />
                      <span>下载专业版（Windows / macOS）</span>
                    </Link>
                    <Link
                      href="/projects"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[#6B6E75] transition-colors hover:text-[#14151A]"
                    >
                      <FolderKanban aria-hidden className="size-3.5" />
                      <span>我的项目工作台</span>
                    </Link>
                  </>
                )}
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* 深墨收尾行动栏 */}
      <div className="bg-white py-14 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <EditorialCtaBand
            eyebrow="START YOUR HOME"
            title="把你家的户型图放上来，几分钟看见全屋光影与真实预算。"
            description="免费生成 2D 点位图与真实在售商品报价清单，新用户首单免费体验 3D 实景；不确定选哪套生态，随时预约顾问把关。"
            onExpertClick={() => openWechatModal('expert')}
          />
        </div>
      </div>

      <WechatContactModal open={modalOpen} onOpenChange={setModalOpen} variant={modalVariant} />
    </main>
  )
}

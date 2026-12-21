'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  MessageCircle,
  Minus,
  Package,
  ShoppingBag,
} from 'lucide-react'

import { EcosystemLogoBadge } from '@/components/editorial/ecosystem-logo-badge'
import { EditorialCtaBand } from '@/components/editorial/editorial-cta-band'
import { WechatContactModal } from '@/components/landing/wechat-contact-modal'
import { ProductBuyLinks } from '@/components/product-buy-links'
import type { EcosystemPublicProduct } from '@/lib/ecosystems-catalog'
import { ECOSYSTEMS, type EcosystemDefinition } from '@/lib/ecosystems-data'
import { yuan } from '@/lib/quotes'

/**
 * 单个生态深度专题页视图（`/ecosystems/[slug]`，Issue #814）：
 * 6 大高定模块：
 * 1. 全幅摄影 Hero + 返回 `/ecosystems` + 官方矢量 Logo + 适合人群
 * 2. 6 格硬核架构与参数一览
 * 3. 四大核心技术与体验护城河（穿插第 2 张实景摄影大图）
 * 4. 真实在售产品库直连橱窗（零假 SKU / 零假价，支持京东/淘宝同域跳转）
 * 5. 实话实说（优势 vs 短板）+ 装修水电施工避坑清单
 * 6. 切换其余 4 大生态 + 深墨业主行动栏（直达对应生态 `/demo/110` 或 `/demo/180`）
 */
export function EcosystemDetailView({
  ecosystem,
  totalMatched,
  products,
}: {
  ecosystem: EcosystemDefinition
  totalMatched: number
  products: readonly EcosystemPublicProduct[]
}) {
  const [expertOpen, setExpertOpen] = useState(false)
  const otherEcosystems = ECOSYSTEMS.filter((e) => e.slug !== ecosystem.slug)
  const demoHref = `/demo/${ecosystem.demoHouse}?eco=${ecosystem.demoEco}&from=/ecosystems/${ecosystem.slug}`

  return (
    <main className="w-full overflow-x-clip bg-white text-[#14151A]">
      {/* ① 全幅摄影 Hero */}
      <section aria-labelledby="eco-hero-title" data-slot="eco-hero" className="bg-white">
        <div className="mx-auto max-w-[1440px] px-3 pt-3 sm:px-5 sm:pt-4 lg:px-6">
          <div className="relative flex min-h-[480px] flex-col justify-between overflow-hidden rounded-3xl bg-[#111318] p-6 text-white shadow-[0_20px_60px_rgb(0_0_0/0.12)] sm:p-10 lg:min-h-[540px] lg:p-14">
            {/* eslint-disable-next-line @next/next/no-img-element -- 生态主视觉实景高清摄影 */}
            <img
              src={ecosystem.heroPhoto}
              alt={`${ecosystem.name} 实景空间`}
              width={1600}
              height={1067}
              fetchPriority="high"
              className="absolute inset-0 size-full object-cover object-center"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0B0D12]/88 via-[#0B0D12]/54 to-[#0B0D12]/18"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0D12]/82 via-transparent to-[#0B0D12]/28"
            />

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2.5">
              <Link
                href="/ecosystems"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/22 bg-black/38 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-black/55"
              >
                <ArrowLeft aria-hidden className="size-3.5" />
                <span>返回智能生态</span>
              </Link>
              <div className="flex items-center gap-2">
                <EcosystemLogoBadge logos={ecosystem.logos} size="sm" />
                <span className="shrink-0 rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-xs font-medium whitespace-nowrap text-white/95 tabular-nums backdrop-blur-md">
                  {totalMatched > 0 ? `产品库 ${totalMatched} 款在售` : '前装按点位定制'}
                </span>
              </div>
            </div>

            <div className="relative z-10 mt-16 max-w-2xl space-y-4">
              <p className="text-xs font-medium tracking-[0.14em] text-white/75 uppercase">
                {ecosystem.englishName}
              </p>
              <h1
                id="eco-hero-title"
                className="text-3xl leading-[1.14] font-semibold tracking-[-0.03em] text-white sm:text-5xl"
              >
                {ecosystem.name}
              </h1>
              <p className="text-base font-medium text-white/95 sm:text-lg">{ecosystem.tagline}</p>
              <p className="text-sm leading-relaxed text-white/78 sm:text-base">
                {ecosystem.summary}
              </p>
              <p className="pt-2 text-xs text-white/72">
                <span className="font-medium text-white">最适合：</span>
                {ecosystem.bestFor}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ② 架构与参数一览卡（6 格硬核指标） */}
      <section
        aria-label="核心架构与参数"
        data-slot="eco-spec-grid"
        className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-16 lg:px-8"
      >
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ecosystem.specGrid.map((spec) => (
            <div key={spec.label} className="rounded-2xl bg-[#F6F5F2] p-5 ring-1 ring-black/[0.04]">
              <dt className="text-[11px] font-semibold tracking-[0.12em] text-[#6B6E75] uppercase">
                {spec.label}
              </dt>
              <dd className="mt-2 text-lg font-semibold tracking-[-0.015em] text-[#14151A] tabular-nums">
                {spec.value}
              </dd>
              <p className="mt-1 text-xs leading-relaxed text-[#6B6E75]">{spec.detail}</p>
            </div>
          ))}
        </dl>
      </section>

      {/* ③ 四大核心技术与体验护城河（穿插第 2 张实景摄影大图） */}
      <section
        aria-labelledby="eco-pillars-title"
        data-slot="eco-pillars"
        className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8"
      >
        <div className="mb-10 max-w-2xl space-y-2">
          <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
            ARCHITECTURE & MOAT
          </p>
          <h2
            id="eco-pillars-title"
            className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
          >
            四大核心技术与体验护城河
          </h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          {ecosystem.pillars.slice(0, 2).map((pillar) => (
            <article
              key={pillar.index}
              className="flex flex-col justify-between gap-4 rounded-3xl bg-white p-7 ring-1 ring-black/[0.06]"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-[#6B6E75] tabular-nums">
                    {pillar.index}
                  </span>
                  <span className="rounded-full bg-[#F6F5F2] px-3 py-1 text-[11px] font-medium text-[#3F424A]">
                    {pillar.highlight}
                  </span>
                </div>
                <h3 className="text-xl font-semibold tracking-[-0.02em] text-[#14151A]">
                  {pillar.title}
                </h3>
                <p className="text-xs font-medium text-[#3F424A]">{pillar.subtitle}</p>
                <p className="text-sm leading-relaxed text-[#6B6E75]">{pillar.body}</p>
              </div>
            </article>
          ))}
        </div>

        {/* 第 2 张精选实景摄影大图穿插 */}
        <figure className="my-6 overflow-hidden rounded-3xl bg-[#14151A]">
          <div className="relative aspect-[16/9] max-h-[460px] w-full overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element -- 第二张实景摄影大图 */}
            <img
              src={ecosystem.secondaryPhoto}
              alt={ecosystem.secondaryPhotoCaption}
              width={1600}
              height={1067}
              className="size-full object-cover"
            />
          </div>
          <figcaption className="border-t border-white/10 bg-[#14151A] px-6 py-3.5 text-xs text-white/75 sm:px-8">
            {ecosystem.secondaryPhotoCaption}
          </figcaption>
        </figure>

        <div className="grid gap-5 md:grid-cols-2">
          {ecosystem.pillars.slice(2, 4).map((pillar) => (
            <article
              key={pillar.index}
              className="flex flex-col justify-between gap-4 rounded-3xl bg-white p-7 ring-1 ring-black/[0.06]"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-[#6B6E75] tabular-nums">
                    {pillar.index}
                  </span>
                  <span className="rounded-full bg-[#F6F5F2] px-3 py-1 text-[11px] font-medium text-[#3F424A]">
                    {pillar.highlight}
                  </span>
                </div>
                <h3 className="text-xl font-semibold tracking-[-0.02em] text-[#14151A]">
                  {pillar.title}
                </h3>
                <p className="text-xs font-medium text-[#3F424A]">{pillar.subtitle}</p>
                <p className="text-sm leading-relaxed text-[#6B6E75]">{pillar.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ④ 真实在售产品库直连橱窗（零假 SKU / 零假价） */}
      <section
        aria-labelledby="eco-products-title"
        data-slot="eco-products-showcase"
        className="w-full border-y border-black/[0.05] bg-[#F6F5F2] py-16 sm:py-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
                LIVE CATALOG
              </p>
              <h2
                id="eco-products-title"
                className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
              >
                产品库真实在售代表单品
              </h2>
              <p className="text-sm text-[#6B6E75]">{ecosystem.catalogSectionSubtitle}</p>
            </div>
            <Link
              href="/catalog"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#14151A] transition-opacity hover:opacity-65"
            >
              <ShoppingBag aria-hidden className="size-4" />
              <span>查看完整产品目录</span>
            </Link>
          </div>

          {products.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {products.map((product) => (
                <article
                  key={product.id}
                  data-slot={`eco-product-card-${product.id}`}
                  className="flex h-full flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-black/[0.06] transition-shadow hover:shadow-md"
                >
                  <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-[#FAF9F7] p-4">
                    {product.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- 真实产品库商品图
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        className="h-auto max-h-full w-auto max-w-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-[#9B9EA6]">
                        <Package aria-hidden className="size-8" strokeWidth={1.3} />
                        <span className="text-[11px]">{product.deviceTypeName}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col gap-2.5 p-4">
                    <div className="space-y-0.5">
                      <p className="truncate text-[11px] text-[#6B6E75]">
                        {product.brandName ? `${product.brandName} · ` : ''}
                        {product.deviceTypeName}
                      </p>
                      <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-[#14151A]">
                        {product.name}
                      </h3>
                    </div>

                    <div className="mt-auto space-y-2.5 pt-2">
                      <p className="font-mono text-base font-semibold text-[#14151A] tabular-nums">
                        {product.price !== null ? (
                          <>
                            {yuan(product.price)}
                            <span className="ml-0.5 font-sans text-[11px] font-normal text-[#6B6E75]">
                              /{product.unit}
                            </span>
                          </>
                        ) : (
                          <span className="font-sans text-xs font-medium text-[#6B6E75]">
                            待定价
                          </span>
                        )}
                      </p>

                      {product.hasJdLink || product.hasTaobaoUrl || product.hasTaobaoTpwd ? (
                        <ProductBuyLinks
                          productId={product.id}
                          productName={product.name}
                          hasJd={product.hasJdLink}
                          hasTaobaoUrl={product.hasTaobaoUrl}
                          hasTaobaoTpwd={product.hasTaobaoTpwd}
                          size="xs"
                        />
                      ) : null}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-start justify-between gap-5 rounded-3xl bg-white p-7 ring-1 ring-black/[0.06] sm:flex-row sm:items-center sm:p-8">
              <div className="max-w-2xl space-y-2">
                <p className="text-sm font-semibold text-[#14151A]">
                  诚实说明 · 暂无零售标准 SKU 展示
                </p>
                <p className="text-sm leading-relaxed text-[#6B6E75]">
                  {ecosystem.catalogEmptyNote}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExpertOpen(true)}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[#14151A] px-5 text-xs font-medium text-white transition-opacity hover:opacity-88"
              >
                <MessageCircle aria-hidden className="size-3.5" />
                <span>¥20 预约顾问出清单</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* ⑤ 实话实说（优势 vs 短板）+ 装修水电施工避坑清单 */}
      <section
        aria-labelledby="eco-honest-title"
        data-slot="eco-pros-cons"
        className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8"
      >
        <div className="mb-9 space-y-2">
          <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
            HONEST REVIEW
          </p>
          <h2
            id="eco-honest-title"
            className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
          >
            实话实说：优点、短板与水电避坑
          </h2>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <article className="rounded-3xl bg-white p-7 ring-1 ring-black/[0.06]">
            <h3 className="text-base font-semibold text-[#14151A]">真实优势</h3>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-[#3F424A]">
              {ecosystem.pros.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check
                    aria-hidden
                    className="mt-1 size-4 shrink-0 text-emerald-700"
                    strokeWidth={2.2}
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>

          <article className="rounded-3xl bg-white p-7 ring-1 ring-black/[0.06]">
            <h3 className="text-base font-semibold text-[#14151A]">真实短板</h3>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-[#6B6E75]">
              {ecosystem.cons.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Minus aria-hidden className="mt-1 size-4 shrink-0 text-[#8A8E96]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>
        </div>

        <article className="mt-6 rounded-3xl bg-[#F6F5F2] p-7 ring-1 ring-black/[0.04]">
          <div className="flex items-center gap-2 text-[#14151A]">
            <AlertTriangle aria-hidden className="size-4 text-amber-700" />
            <h3 className="text-base font-semibold">装修水电 / 施工避坑清单</h3>
          </div>
          <ol className="mt-4 grid gap-3 text-sm leading-relaxed text-[#3F424A] md:grid-cols-2">
            {ecosystem.pitfalls.map((item, idx) => (
              <li key={item} className="flex items-start gap-3 rounded-2xl bg-white p-4">
                <span className="font-mono text-xs font-semibold text-[#6B6E75] tabular-nums">
                  0{idx + 1}
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ol>
        </article>
      </section>

      {/* ⑥ 横向切换其余 4 大生态 + 业主行动栏 */}
      <section
        aria-label="探索其他生态"
        className="w-full border-t border-black/[0.05] bg-white pt-14 pb-16 sm:pb-20"
      >
        <div className="mx-auto max-w-6xl space-y-12 px-4 sm:px-6 lg:px-8">
          <div>
            <div className="mb-6 flex items-end justify-between gap-4">
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-[#14151A]">
                对比其余 4 大主流生态
              </h2>
              <Link
                href="/ecosystems"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#6B6E75] hover:text-[#14151A]"
              >
                <span>返回生态总览</span>
                <ArrowRight aria-hidden className="size-3.5" />
              </Link>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {otherEcosystems.map((other) => (
                <Link
                  key={other.slug}
                  href={`/ecosystems/${other.slug}`}
                  className="group relative flex h-44 flex-col justify-between overflow-hidden rounded-2xl bg-[#14151A] p-4 text-white"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- 其他生态切换卡片缩略摄影 */}
                  <img
                    src={other.heroPhoto}
                    alt={other.name}
                    width={1600}
                    height={1067}
                    className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                  />
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/84 via-black/32 to-black/14"
                  />
                  <div className="relative z-10">
                    <span className="text-[10px] font-medium tracking-[0.12em] text-white/70 uppercase">
                      {other.budgetBand}
                    </span>
                  </div>
                  <div className="relative z-10 space-y-0.5">
                    <p className="text-base font-semibold text-white">{other.name}</p>
                    <p className="line-clamp-1 text-xs text-white/78">{other.tagline}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <EditorialCtaBand
            eyebrow={`${ecosystem.shortName} · NEXT STEP`}
            title={`想看看「${ecosystem.name}」落到你家要多少钱？`}
            description="直接打开同生态示例项目查看 2D 点位与实时报价，或上传你家户型图免费生成专属方案；需要人工定品牌选配可预约顾问 1 对 1 协助。"
            primaryHref="/express"
            primaryLabel="免费画我家 2D 点位图"
            secondaryHref={demoHref}
            secondaryLabel={`看 ${ecosystem.demoHouse}㎡ 真实示例`}
            onExpertClick={() => setExpertOpen(true)}
            expertLabel="¥20 专家 1 对 1 选生态"
          />
        </div>
      </section>

      <WechatContactModal open={expertOpen} onOpenChange={setExpertOpen} variant="expert" />
    </main>
  )
}

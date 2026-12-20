/* eslint-disable @next/next/no-img-element -- 模板中心静态封面缩略图直接使用同源静态资源，零服务端额外开销 */
import Image from 'next/image'

import { EmptyState } from '@astryxdesign/core/EmptyState'
import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { TemplateCard } from '@/components/proposal-template-card'
import { allStyles } from '@/documents/registry'
import { pageTitle } from '@/lib/brand'
import { customizeTheme, DECK_THEMES, isDeckTheme } from '@/plugins/proposal/deck/themes'
import { toPickerTemplate } from '@/plugins/proposal/picker-data'
import { BUILTIN_PROPOSAL_TEMPLATES, type ProposalTemplateDef } from '@/plugins/proposal/templates'

export const metadata = { title: pageTitle('模板中心') }

/**
 * 模板中心封面差异化覆盖（#475）：
 * - 素白极简（mono）：配极简建筑线条封面图，不再留纯白空白块；
 * - 预算速览（quick）：配独立空间封面图与预算聚焦标语，与「栖序雅致」彻底区分。
 */
const TEMPLATE_COVER_OVERRIDES: Partial<
  Record<string, { coverPhoto?: string; headline?: string }>
> = {
  mono: {
    coverPhoto: '/proposal/photos/cover-mono-minimal.svg',
  },
  quick: {
    coverPhoto: '/proposal/photos/thumbs/home.webp',
    headline: '一眼看清配置与总预算。',
  },
}

const KNOWN_PHOTO_THUMBS = new Set([
  'bathroom',
  'bedroom',
  'cover-azure',
  'cover-dawn',
  'cover-grove',
  'cover-jade',
  'cover-noir',
  'cover-qixu',
  'dining',
  'entrance',
  'home',
  'kids',
  'kitchen',
  'leisure',
  'living',
  'stairs',
  'storage',
  'study',
])

function resolveTemplateThumbPhoto(src: string): string {
  const match = /^\/proposal\/photos\/([^/]+)\.webp$/.exec(src)
  if (match && KNOWN_PHOTO_THUMBS.has(match[1]!)) {
    return `/proposal/photos/thumbs/${match[1]}.webp`
  }
  return src
}

function TemplateCoverThumb({ template }: { template: ProposalTemplateDef }) {
  const baseTheme = customizeTheme(
    DECK_THEMES[isDeckTheme(template.theme) ? template.theme : 'qixu'],
    {
      headline: template.headline,
      coverTagline: template.tagline,
      coverPhoto: template.coverPhoto,
      accent: template.accent,
    },
  )
  const override = TEMPLATE_COVER_OVERRIDES[template.value]
  const headline = override?.headline ?? baseTheme.headline
  const coverSrc = override?.coverPhoto
    ? override.coverPhoto
    : template.kind === 'owner'
      ? resolveTemplateThumbPhoto(baseTheme.coverPhoto)
      : null
  const c = baseTheme.style.colors

  return (
    <div
      data-template-cover={template.value}
      className="relative flex aspect-[3/2] w-full flex-col overflow-hidden"
      style={{ background: c.paper, color: c.ink }}
    >
      {coverSrc && template.kind === 'owner' ? (
        <img
          src={coverSrc}
          alt={`${template.label} 模板封面`}
          loading="lazy"
          className="h-3/5 w-full object-cover"
        />
      ) : null}
      <div className="flex flex-1 flex-col justify-center gap-1 px-[6%]">
        <span className="truncate text-[clamp(10px,2.2vw,16px)] font-semibold">
          {template.kind === 'construction' ? '施工交底' : headline}
        </span>
        <span className="h-0.5 w-10" style={{ background: c.accent }} />
      </div>
    </div>
  )
}

/**
 * 模板中心（PROJECT-ARCHITECTURE §7.2）。
 *
 * 设计取舍：本页保持**纯同步静态渲染**，直接读取轻量纯数据模块（templates / themes / picker-data / doc styles），
 * 不再引入包含 Payload 与整套 Deck 渲染器的 preview.tsx，也不查库、不读 searchParams，
 * 避免触发 Suspense 骨架屏与冷启动大模块链阻塞，跨页导航瞬间直出。
 */
export default function TemplateCenterPage() {
  const items = BUILTIN_PROPOSAL_TEMPLATES.map((t) => ({
    template: toPickerTemplate(t, { pages: null }),
    thumb: <TemplateCoverThumb template={t} />,
  }))
  const ownerTemplates = items.filter((entry) => entry.template.kind === 'owner')
  const constructionTemplates = items.filter((entry) => entry.template.kind === 'construction')
  const docStyles = allStyles()

  return (
    <section className={WORKBENCH_PAGE_CLASS}>
      <PageHeader
        title="模板中心"
        description="全部高定方案风格已免费内置在项目「方案」页，支持顶部一键切换；平台统一按 AI 积分按量收费，不再单独售卖模板。"
      />

      {/* 方案模板 */}
      <section className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold tracking-[-0.01em]">方案模板</h2>
          {ownerTemplates.length ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              业主方案 · {ownerTemplates.length} 套
            </span>
          ) : null}
        </div>
        {ownerTemplates.length === 0 && constructionTemplates.length === 0 ? (
          <EmptyState
            title="还没有可用的方案模板"
            description="管理员在后台「方案模板」里添加后，这里会出现。"
          />
        ) : (
          <>
            {ownerTemplates.length ? (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {ownerTemplates.map(({ template, thumb }) => (
                  <TemplateCard key={template.value} t={template} thumb={thumb} compact />
                ))}
              </div>
            ) : null}

            {/* 施工交底：不含价格的 A4 横版，和业主方案分开列。 */}
            {constructionTemplates.length ? (
              <div className="mt-1 flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium text-muted-foreground">
                    施工交底（不含价格）
                  </h3>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {constructionTemplates.length} 套
                  </span>
                </div>
                <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {constructionTemplates.map(({ template, thumb }) => (
                    <TemplateCard key={template.value} t={template} thumb={thumb} compact />
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* 文档风格 */}
      <section className="flex flex-col gap-3.5 border-t border-border/60 pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-[-0.01em]">文档风格</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              报价单与方案书统一采用以下文档风格。
            </p>
          </div>
          {docStyles.length ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {docStyles.length} 套
            </span>
          ) : null}
        </div>
        {docStyles.length === 0 ? (
          <EmptyState title="还没有可用的文档风格" />
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {docStyles.map((s) => (
              <div
                key={s.id}
                className="group flex flex-col overflow-hidden rounded-2xl border-0 bg-card shadow-xs ring-1 ring-border transition-shadow hover:shadow-md"
              >
                <div className="relative aspect-[4/3] overflow-hidden border-b border-border/50 bg-muted/35">
                  <Image
                    src={`/doc-styles/style-${s.id}.webp`}
                    alt={`${s.name} 文档风格样张`}
                    fill
                    sizes="(min-width: 1280px) 23vw, (min-width: 1024px) 30vw, (min-width: 640px) 45vw, 92vw"
                    className="object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                </div>
                <div className="flex flex-1 flex-col gap-1.5 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="truncate text-sm font-semibold tracking-tight">{s.name}</h3>
                    <div className="flex shrink-0 gap-1">
                      {[s.colors.paper, s.colors.ink, s.colors.muted, s.colors.accent].map(
                        (c, i) => (
                          <span
                            key={`${s.id}-${i}`}
                            className="size-3.5 rounded-full ring-1 ring-border"
                            style={{ backgroundColor: c }}
                            aria-label={`色值 ${c}`}
                          />
                        ),
                      )}
                    </div>
                  </div>
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {s.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}

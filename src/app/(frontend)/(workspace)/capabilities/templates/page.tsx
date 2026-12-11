import Image from 'next/image'

import { EmptyState } from '@astryxdesign/core/EmptyState'
import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { TemplateCard } from '@/components/proposal-template-card'
import { pageTitle } from '@/lib/brand'
import { allStyles } from '@/documents/registry'
import { buildTemplateGallery } from '@/plugins/proposal/preview'
import { BUILTIN_PROPOSAL_TEMPLATES } from '@/plugins/proposal/templates'

export const metadata = { title: pageTitle('模板中心') }

/**
 * 模板中心（PROJECT-ARCHITECTURE §7.2）。
 *
 * 侧边栏「模板中心」的正式入口。之前它指向 /templates —— 那是公开营销落地页
 * （带 LandingNav/Footer，给站外访客看的），不是工作台内的模板中心。
 *
 * 设计取舍：本页刻意做成**完全同步的静态页面**，不查库、不读 searchParams。
 * 原因：`(workspace)/plugins/loading.tsx` 是父级路由的骨架屏，任何 async 数据
 * 获取都会让本页挂在 Suspense 里；实测用 async + await searchParams + 查库时，
 * 客户端始终只看到 36 个骨架块、卡片高度为 0。
 * 模板清单用内置常量（BUILTIN_PROPOSAL_TEMPLATES），文档风格用 allStyles()（同步）。
 */
export default function TemplateCenterPage() {
  // 用与 /templates 公开页、插件详情页完全一致的图库构造：
  // buildTemplateGallery 是**同步**函数（传 docs=null 时用内置样张数据），
  // 所以本页仍然不查库、不读 searchParams，不会掉回 Suspense 骨架屏。
  const gallery = buildTemplateGallery(BUILTIN_PROPOSAL_TEMPLATES, null)
  const ownerTemplates = gallery.items.filter((t) => t.kind === 'owner')
  const constructionTemplates = gallery.items.filter((t) => t.kind === 'construction')
  const docStyles = allStyles()

  return (
    <section className={WORKBENCH_PAGE_CLASS}>
      <PageHeader title="模板中心" />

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
                {ownerTemplates.map((t) => (
                  <TemplateCard key={t.value} t={t} thumb={gallery.thumbs[t.value]} compact />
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
                  {constructionTemplates.map((t) => (
                    <TemplateCard key={t.value} t={t} thumb={gallery.thumbs[t.value]} compact />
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

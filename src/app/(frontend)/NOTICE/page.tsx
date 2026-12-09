import type { Metadata } from 'next'

import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { APP_NAME, COMPANY_NAME, pageTitle } from '@/lib/brand'
import {
  HARMONYOS_FONT_NOTICE,
  THIRD_PARTY_ASSETS,
  THIRD_PARTY_SOFTWARE,
} from '@/lib/legal-notices'

export const metadata: Metadata = {
  title: pageTitle('关于与开源声明'),
  description: `${APP_NAME}（Eevee）软件署名、HarmonyOS Sans 字体许可说明及第三方开源软件声明。`,
}

export default function NoticePage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <LandingNav />

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-12 sm:px-6 lg:px-8">
        <header className="border-b border-border/70 pb-8">
          <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
            NOTICE · 关于与第三方许可声明
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {APP_NAME}（Eevee）软件署名与开源声明
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Copyright © 2026 {COMPANY_NAME}。本项目软件代码遵循 MIT 协议发布；以下列出本产品使用的
            字体署名、第三方开源软件及第三方素材权利说明。
          </p>
        </header>

        <div className="mt-8 space-y-8">
          {/* 1. 显著的 HarmonyOS Sans 字体署名与许可说明 */}
          <section
            aria-labelledby="font-notice-title"
            className="rounded-2xl border border-border bg-card p-6 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="font-notice-title" className="text-lg font-semibold text-foreground">
                字体署名声明：HarmonyOS Sans
              </h2>
              <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                {HARMONYOS_FONT_NOTICE.fontFamily}
              </span>
            </div>

            <p className="mt-3 rounded-xl border border-border/70 bg-muted/40 px-4 py-3 text-sm font-medium text-foreground">
              {HARMONYOS_FONT_NOTICE.shortAttribution}。
            </p>

            <dl className="mt-4 space-y-3 text-sm leading-relaxed">
              <div className="grid gap-1 sm:grid-cols-4 sm:gap-4">
                <dt className="font-medium text-muted-foreground">字体版本与字重</dt>
                <dd className="text-foreground sm:col-span-3">{HARMONYOS_FONT_NOTICE.version}</dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-4 sm:gap-4">
                <dt className="font-medium text-muted-foreground">版权归属</dt>
                <dd className="text-foreground sm:col-span-3">{HARMONYOS_FONT_NOTICE.copyright}</dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-4 sm:gap-4">
                <dt className="font-medium text-muted-foreground">官方授权协议</dt>
                <dd className="space-y-1.5 text-foreground sm:col-span-3">
                  <p>{HARMONYOS_FONT_NOTICE.licenseName}</p>
                  <p className="text-xs text-muted-foreground">
                    {HARMONYOS_FONT_NOTICE.licenseTextStatus}
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <a
                      href={HARMONYOS_FONT_NOTICE.localLicensePath}
                      className="font-medium text-foreground underline underline-offset-4 hover:opacity-80"
                    >
                      查看本站点字体目录 LICENSE.txt
                    </a>
                    <a
                      href={HARMONYOS_FONT_NOTICE.officialDocUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    >
                      华为官方 HarmonyOS Sans 发布页
                    </a>
                  </div>
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-4 sm:gap-4">
                <dt className="font-medium text-muted-foreground">分片来源如实披露</dt>
                <dd className="text-muted-foreground sm:col-span-3">
                  {HARMONYOS_FONT_NOTICE.sliceSource}
                </dd>
              </div>
              <div className="grid gap-1 sm:grid-cols-4 sm:gap-4">
                <dt className="font-medium text-muted-foreground">授权范围区分</dt>
                <dd className="text-muted-foreground sm:col-span-3">
                  {HARMONYOS_FONT_NOTICE.unlicenseClarification}
                </dd>
              </div>
            </dl>

            <div className="mt-5 rounded-xl border border-border/70 bg-background p-4">
              <p className="text-xs font-semibold text-foreground">待法务 / 负责人确认事项</p>
              <ul className="mt-2 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-muted-foreground">
                {HARMONYOS_FONT_NOTICE.pendingLegalItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </section>

          {/* 2. 主要第三方开源软件 */}
          <section
            aria-labelledby="oss-notice-title"
            className="rounded-2xl border border-border bg-card p-6 shadow-2xs"
          >
            <h2 id="oss-notice-title" className="text-lg font-semibold text-foreground">
              主要第三方开源软件
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              本产品基于以下主要开源项目构建（完整依赖清单见代码仓库 package.json 与 NOTICE）：
            </p>
            <ul className="mt-4 divide-y divide-border/60 text-sm">
              {THIRD_PARTY_SOFTWARE.map((dep) => (
                <li
                  key={dep.name}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <span className="font-medium text-foreground">{dep.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {dep.license} · {dep.holder}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {/* 3. 第三方素材权利说明 */}
          <section
            aria-labelledby="asset-notice-title"
            className="rounded-2xl border border-border bg-card p-6 shadow-2xs"
          >
            <h2 id="asset-notice-title" className="text-lg font-semibold text-foreground">
              第三方素材与商标说明
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              以下资源的版权或商标权归各自权利人所有，MIT 代码协议不覆盖这些第三方素材：
            </p>
            <ul className="mt-4 space-y-3 text-sm">
              {THIRD_PARTY_ASSETS.map((asset) => (
                <li key={asset.title}>
                  <p className="font-medium text-foreground">{asset.title}</p>
                  <p className="mt-0.5 text-muted-foreground">{asset.detail}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>

      <LandingFooter />
    </div>
  )
}

import Link from 'next/link'

import { Panel } from '@/components/panel'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'
import { HARMONYOS_FONT_NOTICE, NOTICE_PATH, THIRD_PARTY_SOFTWARE } from '@/lib/legal-notices'

/**
 * 工作台「设置 → 关于与声明」面板：
 * 提供面向桌面端与网页工作台用户的显著 HarmonyOS Sans 字体署名及第三方开源声明入口。
 */
export function AboutNotices() {
  return (
    <div className="flex flex-col gap-4">
      <Panel id="about-font-notice" title="字体署名声明（HarmonyOS Sans）">
        <div className="space-y-3 text-sm leading-relaxed">
          <p className="rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5 font-medium text-foreground">
            {HARMONYOS_FONT_NOTICE.shortAttribution}。
          </p>
          <dl className="space-y-2 text-xs text-muted-foreground">
            <div>
              <dt className="inline font-medium text-foreground">字体与版本：</dt>
              <dd className="inline">
                {HARMONYOS_FONT_NOTICE.fontFamily} {HARMONYOS_FONT_NOTICE.version}
              </dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">版权归属：</dt>
              <dd className="inline">{HARMONYOS_FONT_NOTICE.copyright}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">授权协议：</dt>
              <dd className="inline">{HARMONYOS_FONT_NOTICE.licenseName}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">协议原文状态：</dt>
              <dd className="inline">{HARMONYOS_FONT_NOTICE.licenseTextStatus}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">分片来源：</dt>
              <dd className="inline">{HARMONYOS_FONT_NOTICE.sliceSource}</dd>
            </div>
            <div>
              <dt className="inline font-medium text-foreground">授权边界：</dt>
              <dd className="inline">{HARMONYOS_FONT_NOTICE.unlicenseClarification}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1 text-xs">
            <Link
              href={NOTICE_PATH}
              className="font-medium text-foreground underline underline-offset-4 hover:opacity-80"
            >
              打开完整开源与字体声明页（/NOTICE）
            </Link>
            <a
              href={HARMONYOS_FONT_NOTICE.localLicensePath}
              target="_blank"
              rel="noopener noreferrer"
              className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              查看字体目录 LICENSE.txt
            </a>
          </div>
        </div>
      </Panel>

      <Panel id="about-software" title={`关于 ${APP_NAME}（Eevee）与开源软件`}>
        <div className="space-y-3 text-xs leading-relaxed text-muted-foreground">
          <p>Copyright © 2026 {COMPANY_NAME}。本项目软件代码遵循 MIT 协议发布。</p>
          <ul className="divide-y divide-border/60">
            {THIRD_PARTY_SOFTWARE.map((dep) => (
              <li
                key={dep.name}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2 first:pt-0 last:pb-0"
              >
                <span className="font-medium text-foreground">{dep.name}</span>
                <span>
                  {dep.license} · {dep.holder}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Panel>
    </div>
  )
}

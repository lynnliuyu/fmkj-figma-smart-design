import Image from 'next/image'
import Link from 'next/link'

import { Panel } from '@/components/panel'
import { WECHAT_CONTACT_NAME, WECHAT_CONTACT_QR_URL } from '@/components/wechat-contact-dialog'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'
import { HARMONYOS_FONT_NOTICE, NOTICE_PATH, THIRD_PARTY_SOFTWARE } from '@/lib/legal-notices'

const CONTACT_TOPICS = ['技术支持', '方案交流', '商务合作'] as const

/**
 * 工作台「设置 → 关于与声明」面板：
 * 提供联系我们微信二维码卡片，以及面向桌面端与网页工作台用户的显著 HarmonyOS Sans 字体署名及第三方开源声明入口。
 */
export function AboutNotices() {
  return (
    <div className="flex flex-col gap-4">
      <Panel id="about-wechat-contact" title="联系我们 · 微信交流">
        <div
          data-slot="about-wechat-card"
          className="flex flex-col items-start gap-5 sm:flex-row sm:items-center"
        >
          <div className="shrink-0 overflow-hidden rounded-2xl border border-border bg-white p-2.5 shadow-2xs">
            <Image
              src={WECHAT_CONTACT_QR_URL}
              alt={`微信联系二维码 · ${WECHAT_CONTACT_NAME}`}
              width={888}
              height={1131}
              unoptimized
              className="h-auto w-36 rounded-lg object-contain sm:w-40"
            />
          </div>
          <div className="min-w-0 flex-1 space-y-2.5 text-sm leading-relaxed">
            <div className="space-y-1">
              <p className="font-semibold text-foreground">微信扫码咨询 · {WECHAT_CONTACT_NAME}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                使用 {APP_NAME} 过程中如有功能建议、HomeAssistant
                接入协助、私有部署或定制合作需求，欢迎微信扫码直接联系交流。
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CONTACT_TOPICS.map((topic) => (
                <span
                  key={topic}
                  className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
                >
                  {topic}
                </span>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">打开微信扫一扫，即可添加好友</p>
          </div>
        </div>
      </Panel>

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

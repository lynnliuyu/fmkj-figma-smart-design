import Image from 'next/image'
import Link from 'next/link'

import { APP_DESCRIPTION, APP_NAME, COMPANY_NAME, ICP_FILING, ICP_FILING_URL } from '@/lib/brand'
import { NAV } from '@/lib/landing-nav'
import { HARMONYOS_FONT_NOTICE, NOTICE_PATH } from '@/lib/legal-notices'
import { cn } from '@/lib/utils'

/** 公开站点统一工信部 ICP 备案链接（不渲染于打印页与 3D iframe 内） */
export function IcpFilingLink({ className }: { className?: string }) {
  return (
    <a
      href={ICP_FILING_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('tabular-nums transition-colors hover:underline underline-offset-4', className)}
    >
      {ICP_FILING}
    </a>
  )
}

/**
 * 横版标识：
 * - `tone="auto"`：浅色主题用标准墨色版，深色主题用反白版（文件见 public/brand）；
 * - `tone="light-surface"`：用于固定暖白纸面（`#EFEBE2`）的公开页，始终保持炭墨标识。
 */
export function BrandLogo({
  className,
  tone = 'auto',
}: {
  className?: string
  tone?: 'auto' | 'light-surface'
}) {
  if (tone === 'light-surface') {
    return (
      <Image
        src="/brand/fmkj-logo.svg"
        alt={APP_NAME}
        width={436}
        height={120}
        unoptimized
        loading="eager"
        className={className}
      />
    )
  }
  return (
    <>
      <Image
        src="/brand/fmkj-logo.svg"
        alt={APP_NAME}
        width={436}
        height={120}
        unoptimized
        loading="eager"
        className={cn('dark:hidden', className)}
      />
      <Image
        src="/brand/fmkj-logo-white.svg"
        alt={APP_NAME}
        width={436}
        height={120}
        unoptimized
        loading="eager"
        className={cn('hidden dark:block', className)}
      />
    </>
  )
}

export type LandingSurfaceTone = 'default' | 'warm-blueprint'

/**
 * 公开页页脚：
 * - `tone="default"`（默认）：跟随站点浅/深色系统主题令牌，不串染未 opt-in 页面；
 * - `tone="warm-blueprint"`：用于显式采用暖白建筑图纸美学的公开页（`/catalog`、`/download`）。
 */
export function LandingFooter({
  qrCodeUrl = '/brand/wechat-contact-qr.jpg',
  qrCaption = '微信扫码咨询 · 智能玩家-L宇',
  tone = 'default',
}: {
  qrCodeUrl?: string | null
  qrCaption?: string | null
  tone?: LandingSurfaceTone
} = {}) {
  const year = new Date().getFullYear()
  const isWarm = tone === 'warm-blueprint'
  const groups = [
    {
      title: '核心闭环',
      links: NAV.map((item) => ({ label: item.label, href: item.href })),
    },
    {
      title: '业主与服务商入口',
      links: [
        { label: '5 步免费规划', href: '/express' },
        { label: '产品目录', href: '/catalog' },
        { label: '安装接单大厅', href: '/install-hall' },
        { label: '合作服务商入驻', href: '/partners' },
        { label: '业主账号登录', href: '/login' },
        { label: '下载桌面客户端', href: '/download' },
      ],
    },
  ]

  return (
    <footer
      data-warm-blueprint-chrome={isWarm ? '' : undefined}
      className={cn(
        'border-t',
        isWarm
          ? 'border-[#1D1D1F]/12 bg-[#EFEBE2] text-[#1D1D1F]'
          : 'border-border/70 bg-background text-foreground',
      )}
    >
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-12 lg:px-8">
        <div className="md:col-span-5">
          <div className="flex items-center gap-2.5">
            <BrandLogo tone={isWarm ? 'light-surface' : 'auto'} className="h-8 w-auto" />
            {isWarm ? (
              <span
                aria-hidden
                className="inline-flex items-center gap-1 rounded-full border border-[#9E3820]/30 bg-[#9E3820]/8 px-2 py-0.5 font-mono text-[10px] tracking-wider text-[#9E3820] uppercase"
              >
                <span className="size-1.5 rounded-full bg-[#9E3820]" />
                2D → 3D
              </span>
            ) : null}
          </div>
          <p
            className={cn(
              'mt-4 max-w-sm text-sm leading-relaxed',
              isWarm ? 'text-[#57534E]' : 'text-muted-foreground',
            )}
          >
            {APP_DESCRIPTION}
          </p>
        </div>

        {groups.map((group) => (
          <nav key={group.title} aria-label={group.title} className="md:col-span-2">
            <p
              className={cn(
                isWarm
                  ? 'font-mono text-[11px] font-medium tracking-wider text-[#57534E] uppercase'
                  : 'text-sm font-medium text-foreground',
              )}
            >
              {group.title}
            </p>
            <ul
              className={cn(
                'mt-4 space-y-2.5 text-sm',
                isWarm ? 'text-[#1D1D1F]' : 'text-muted-foreground',
              )}
            >
              {group.links.map((link) => (
                <li key={`${group.title}-${link.href}`}>
                  <Link
                    href={link.href}
                    prefetch={link.href === '/express' ? false : undefined}
                    className={cn(
                      'rounded-sm transition-colors',
                      isWarm ? 'hover:text-[#9E3820]' : 'hover:text-foreground',
                    )}
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}

        {qrCodeUrl ? (
          <div
            data-slot="footer-wechat-qr"
            className="flex flex-col items-start gap-2.5 md:col-span-3 md:items-end"
          >
            <div
              className={cn(
                'overflow-hidden rounded-2xl border p-2.5',
                isWarm
                  ? 'border-[#1D1D1F]/15 bg-white shadow-2xs'
                  : 'border-border bg-white shadow-2xs',
              )}
            >
              <Image
                src={qrCodeUrl}
                alt={qrCaption || '微信联系二维码 · 智能玩家-L宇'}
                width={888}
                height={1131}
                unoptimized
                loading="eager"
                decoding="sync"
                className="h-auto w-28 rounded-lg object-contain sm:w-32"
              />
            </div>
            <div className="space-y-0.5 md:text-right">
              <p
                className={cn('text-xs font-medium', isWarm ? 'text-[#1D1D1F]' : 'text-foreground')}
              >
                {qrCaption || '微信扫码咨询 · 智能玩家-L宇'}
              </p>
              <p className={cn('text-[11px]', isWarm ? 'text-[#57534E]' : 'text-muted-foreground')}>
                技术支持 · 方案交流 · 合作咨询
              </p>
            </div>
          </div>
        ) : null}
      </div>

      <div className={cn('border-t', isWarm ? 'border-[#1D1D1F]/12' : 'border-border/70')}>
        <div
          className={cn(
            'mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-xs sm:px-6 lg:px-8',
            isWarm ? 'text-[#57534E]' : 'text-muted-foreground',
          )}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className={isWarm ? 'text-[#57534E]' : 'text-muted-foreground'}>
              © {year} {COMPANY_NAME}
            </p>
            <span aria-hidden className={isWarm ? 'text-[#1D1D1F]/25' : 'text-border'}>
              ·
            </span>
            <IcpFilingLink
              className={
                isWarm
                  ? 'text-[#57534E] hover:text-[#1D1D1F]'
                  : 'text-muted-foreground hover:text-foreground'
              }
            />
            <span aria-hidden className={isWarm ? 'text-[#1D1D1F]/25' : 'text-border'}>
              ·
            </span>
            <Link
              href={NOTICE_PATH}
              className={cn(
                'transition-colors hover:underline underline-offset-4',
                isWarm
                  ? 'text-[#57534E] hover:text-[#1D1D1F]'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {HARMONYOS_FONT_NOTICE.shortAttribution} · 开源声明
            </Link>
          </div>
          <p
            className={cn(
              isWarm
                ? 'font-mono text-[11px] tracking-wide text-[#57534E]'
                : 'text-muted-foreground',
            )}
          >
            {isWarm
              ? `WARM ARCHITECTURAL BLUEPRINT · ${APP_NAME}`
              : '文中品牌名称与标识归各自权利人所有'}
          </p>
        </div>
      </div>
    </footer>
  )
}

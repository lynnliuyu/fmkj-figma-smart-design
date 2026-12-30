import { headers } from 'next/headers'
import type { Metadata } from 'next'

import { CasaSerraHome } from '@/components/home-stage/casa-serra-home'
import { resolveHomeDemo } from '@/components/home-stage/villa-stage-data'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'
import { siteUrl } from '@/lib/site-url'
import { resolveTwin3dExpectedOrigin } from '@/lib/twin3d-payload'
import { buildTwin3dPrehydrationScript } from '@/lib/twin3d-prehydration'

const HOME_TITLE = `${APP_NAME} · 沉浸式 3D 全屋智能空间演示`
const HOME_DESCRIPTION =
  '繁梦空间 3D 全屋智能沉浸展厅：实时切换 110㎡ 平层与 180㎡ 独栋样板，体验物理日照、四季天气、第一人称漫游与三生态手机智控；点击「开启我的旅程」即可上传自家户型图免费生成 2D 点位图与实时报价。'

export const metadata: Metadata = {
  title: HOME_TITLE,
  description: HOME_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: {
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    siteName: APP_NAME,
    locale: 'zh_CN',
    type: 'website',
    images: [
      {
        url: '/brand/fmkj-og.png',
        width: 1200,
        height: 630,
        alt: HOME_TITLE,
      },
    ],
  },
}

export const dynamic = 'force-dynamic'

function resolveInitialHostOrigin(reqHeaders: Headers, canonicalUrl: string): string {
  let canonicalOrigin = 'https://fmkj.top'
  let canonicalHost = 'fmkj.top'
  try {
    const parsed = new URL(canonicalUrl)
    canonicalOrigin = parsed.origin
    canonicalHost = parsed.host.toLowerCase()
  } catch {
    // 使用默认站点规范 origin
  }
  const rawForwardedHost = (reqHeaders.get('x-forwarded-host') ?? '').split(',')[0]?.trim()
  const rawDirectHost = (reqHeaders.get('host') ?? '').split(',')[0]?.trim()
  const rawHost = (rawForwardedHost || rawDirectHost).toLowerCase()
  if (!rawHost || !/^[a-z0-9.:-]+$/.test(rawHost)) return canonicalOrigin
  // 命中规范域名时直接返回规范 origin，绝不采信可被外部伪造的 X-Forwarded-Proto
  if (rawHost === canonicalHost) return canonicalOrigin
  const directHost = rawDirectHost.toLowerCase()
  const isLocal =
    !rawForwardedHost &&
    /^[a-z0-9.:-]+$/.test(directHost) &&
    /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(directHost)
  // 仅信任直连 Host 头的本机回环地址，防止伪造 X-Forwarded-Host 篡改 iframe origin 校验
  if (!isLocal) return canonicalOrigin
  const rawProto = (reqHeaders.get('x-forwarded-proto') ?? '').split(',')[0]?.trim().toLowerCase()
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'http'
  try {
    return new URL(`${proto}://${directHost}`).origin
  } catch {
    return canonicalOrigin
  }
}

type HomePageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const reqHeaders = await headers()
  const isElectronDesktop = isDesktopClient(reqHeaders.get('user-agent'))

  const canonicalUrl = siteUrl()
  const initialHostOrigin = resolveInitialHostOrigin(reqHeaders, canonicalUrl)
  let prehydrationOrigin = initialHostOrigin
  const configuredTwin3dUrl = process.env.NEXT_PUBLIC_TWIN_3D_URL?.trim()
  if (configuredTwin3dUrl) {
    try {
      prehydrationOrigin = resolveTwin3dExpectedOrigin(configuredTwin3dUrl, initialHostOrigin)
    } catch {
      // 使用已校验的 initialHostOrigin 兜底
    }
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        name: COMPANY_NAME,
        alternateName: APP_NAME,
        url: canonicalUrl,
        logo: `${canonicalUrl}/brand/fmkj-app-icon-512.png`,
      },
      {
        '@type': 'SoftwareApplication',
        name: HOME_TITLE,
        applicationCategory: 'DesignApplication',
        operatingSystem: 'Web, Windows, macOS',
        url: canonicalUrl,
        description: HOME_DESCRIPTION,
        featureList: [
          '110㎡ 平层与 180㎡ 单层双车位独栋 3D 全屋智能沉浸展厅',
          '物理日照轨迹、晴阴雨雪四季天气与夜间 3000K 暖光仿真',
          '第一人称 6 幕智能生活漫游与钛金属手机三生态智控',
          '一键进入极简功能首页，上传自家户型图免费生成 2D 点位图与实时在售报价',
          '支持京东/淘宝透明比价与自主出价预约安装调试',
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: '无需登录可以直接体验 3D 样板间吗？',
            acceptedAnswer: {
              '@type': 'Answer',
              text: '可以。在 3D 演示页直接切换 110㎡ 平层与 180㎡ 独栋样板，体验时间、天气、智能场景漫游与设备单体 3D 特写；点击右上角「开启我的旅程」进入功能首页查看真实样板报价与方案手册。',
            },
          },
          {
            '@type': 'Question',
            name: '业主如何为自己家免费生成 2D 点位图与报价？',
            acceptedAnswer: {
              '@type': 'Answer',
              text: '点击右上角「开启我的旅程」进入首页，再点「开始创作我家 2D 点位图」上传户型图即可免费生成 2D 智能点位与实时在售产品报价清单，新用户还可免费体验 1 次自家 3D 实景。',
            },
          },
        ],
      },
    ],
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        dangerouslySetInnerHTML={{ __html: buildTwin3dPrehydrationScript(prehydrationOrigin) }}
      />
      <CasaSerraHome
        initialDemo={resolveHomeDemo(await searchParams)}
        desktopAllowed={isElectronDesktop}
        initialHostOrigin={initialHostOrigin}
      />
    </>
  )
}

import { headers } from 'next/headers'
import type { Metadata } from 'next'

import { CasaSerraHome } from '@/components/home-stage/casa-serra-home'
import { resolveHomeDemo } from '@/components/home-stage/villa-stage-data'
import { APP_NAME, COMPANY_NAME } from '@/lib/brand'
import { isDesktopClient } from '@/lib/desktop-client'
import { getDesktopReleases } from '@/lib/desktop-releases'
import type { DesktopReleaseManifest } from '@/lib/desktop-release-shared'
import { siteUrl } from '@/lib/site-url'

const HOME_TITLE = `${APP_NAME} · 从平面图到 3D 空间与全屋智能报价`
const HOME_DESCRIPTION =
  '繁梦空间将原始 2D 户型图自动规范复刻、布局 8 大全屋智能子系统点位、实时升维为可漫游 3D 空间，并单源生成业主估算与集成商留白报价单及整套交付方案。'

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

const EMPTY_MANIFEST: DesktopReleaseManifest = {
  app: 'fanmeng-space',
  windows: null,
  mac: null,
}

type HomePageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const [desktopReleases, reqHeaders] = await Promise.all([
    getDesktopReleases().catch(() => EMPTY_MANIFEST),
    headers(),
  ])
  const isElectronDesktop = isDesktopClient(reqHeaders.get('user-agent'))

  const canonicalUrl = siteUrl()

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
          '原始 2D 户型图自动纠偏与建筑规范线稿复刻',
          '覆盖智能灯控、开关、窗帘、传感、暖通、网络、门锁与网关 8 大子系统点位布局',
          '平面图实时升维 3D 空间与白天自然光 / 夜间 3000K 暖光仿真',
          '点位单源汇总报价，支持业主参考价与集成商留白报价自由切换',
          '一键输出客户提案、多版式报价单、施工点位图与交底核对清单',
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: '繁梦空间如何从一张平面图生成全屋智能 3D 空间与报价单？',
            acceptedAnswer: {
              '@type': 'Answer',
              text: '上传手机翻拍、物业纸质图或原始 CAD 截图后，系统自动规范化建筑墙体与房间，逐房间落位 8 大全屋智能子系统点位，实时升维生成可交互 3D 空间，并按点位单源汇总为业主参考价或集成商留白报价单。',
            },
          },
          {
            '@type': 'Question',
            name: '无需登录可以直接体验 3D 空间吗？',
            acceptedAnswer: {
              '@type': 'Answer',
              text: '可以。在首页切换平层和独栋样板，选择时间、天气与智能场景，点击设备查看单体 3D 模型。打开「报价 / 方案」可查看和打印平层示例方案。',
            },
          },
        ],
      },
    ],
  }

  return (
    <>
      <link rel="prefetch" href="/twin-3d/index.html" as="document" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <CasaSerraHome
        initialDemo={resolveHomeDemo(await searchParams)}
        desktopAllowed={isElectronDesktop}
        desktopReleases={desktopReleases}
      />
    </>
  )
}

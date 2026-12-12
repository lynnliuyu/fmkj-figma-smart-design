'use client'

import * as React from 'react'
import Link from 'next/link'
import { ArrowRight, Download, Laptop, Monitor, RefreshCw } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Skeleton } from '@astryxdesign/core/Skeleton'
import {
  DESKTOP_DOWNLOADS_PATH,
  DESKTOP_FORMAT_LABELS,
  formatBytes,
  pickDesktopAsset,
  type DesktopArch,
  type DesktopReleaseManifest,
} from '@/lib/desktop-release-shared'
import { trackDesktopDownload } from '@/lib/analytics-client'
import type { DownloadTarget } from '@/lib/analytics-schema'
import { cn } from '@/lib/utils'

/** 桌面客户端预加载脚本暴露的接口（desktop/src/preload.js） */
type DesktopBridge = { isDesktop: true; version: string; checkForUpdates: () => Promise<void> }

declare global {
  interface Window {
    fanmengDesktop?: DesktopBridge
  }
}

type Platform = 'windows' | 'mac' | 'other'
type Detected = { platform: Platform; arch: DesktopArch }

const TARGETS = [
  {
    id: 'windows',
    platform: 'windows',
    arch: 'x64',
    title: 'Windows',
    cta: '下载 Windows 版',
    note: 'Windows 10 / 11 · 64 位',
    icon: Monitor,
  },
  {
    id: 'mac-arm64',
    platform: 'mac',
    arch: 'arm64',
    title: 'macOS · Apple 芯片',
    cta: '下载 Mac 版（Apple 芯片）',
    note: 'M1 – M4 系列 · macOS 12 及以上',
    icon: Laptop,
  },
  {
    id: 'mac-x64',
    platform: 'mac',
    arch: 'x64',
    title: 'macOS · Intel 芯片',
    cta: '下载 Mac 版（Intel）',
    note: 'Intel 处理器 · macOS 12 及以上',
    icon: Laptop,
  },
] as const

type Target = (typeof TARGETS)[number]

let manifestRequest: Promise<DesktopReleaseManifest | null> | null = null

function loadManifest() {
  manifestRequest ??= fetch(`${DESKTOP_DOWNLOADS_PATH}/manifest`, { cache: 'no-store' })
    .then((response) => (response.ok ? (response.json() as Promise<DesktopReleaseManifest>) : null))
    .catch(() => null)
  return manifestRequest
}

function useDesktopReleases() {
  const [state, setState] = React.useState<{
    loading: boolean
    manifest: DesktopReleaseManifest | null
  }>({ loading: true, manifest: null })
  React.useEffect(() => {
    let active = true
    loadManifest().then((manifest) => {
      if (active) setState({ loading: false, manifest })
    })
    return () => {
      active = false
    }
  }, [])
  return state
}

type UADataNavigator = Navigator & {
  userAgentData?: {
    platform?: string
    getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string }>
  }
}

function useDetectedPlatform() {
  const [detected, setDetected] = React.useState<Detected | null>(null)
  React.useEffect(() => {
    const nav = navigator as UADataNavigator
    const source = `${nav.userAgentData?.platform ?? ''} ${navigator.platform} ${navigator.userAgent}`
    const platform: Platform = /windows|win32|win64/i.test(source)
      ? 'windows'
      : /mac/i.test(source) && !/iphone|ipad/i.test(source)
        ? 'mac'
        : 'other'
    // 2020 年后的 Mac 基本都是 Apple 芯片；Chrome / Edge 能读到真实架构时再修正
    setDetected({ platform, arch: platform === 'mac' ? 'arm64' : 'x64' })
    if (platform === 'mac' && nav.userAgentData?.getHighEntropyValues) {
      nav.userAgentData
        .getHighEntropyValues(['architecture'])
        .then((values) => {
          if (values.architecture === 'x86') setDetected({ platform, arch: 'x64' })
        })
        .catch(() => {})
    }
  }, [])
  return detected
}

function useDesktopBridge() {
  const [bridge, setBridge] = React.useState<DesktopBridge | null>(null)
  React.useEffect(() => {
    if (window.fanmengDesktop?.isDesktop) setBridge(window.fanmengDesktop)
  }, [])
  return bridge
}

function recommendedTarget(detected: Detected | null): Target | null {
  if (!detected || detected.platform === 'other') return null
  return (
    TARGETS.find(
      (target) => target.platform === detected.platform && target.arch === detected.arch,
    ) ?? null
  )
}

function assetFor(manifest: DesktopReleaseManifest | null, target: Target) {
  return pickDesktopAsset(manifest?.[target.platform], target.arch, true)
}

function downloadTargetOf(target: Target): DownloadTarget {
  if (target.id === 'windows') return 'win-nsis'
  if (target.id === 'mac-arm64') return 'mac-arm64'
  return 'mac-x64'
}

/** 首屏下载按钮：按访客的系统推荐对应安装包 */
export function DesktopHeroActions() {
  const { loading, manifest } = useDesktopReleases()
  const detected = useDetectedPlatform()
  const bridge = useDesktopBridge()

  if (bridge) {
    return (
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Badge
          variant="neutral"
          className="h-9 rounded-full border border-[#1D1D1F]/15 bg-[#FAF8F4] px-4 text-sm text-[#1D1D1F]"
          label={`你正在使用桌面客户端 v${bridge.version}`}
        />
        <Button
          size="lg"
          className="h-11 rounded-full bg-[#1D1D1F] px-6 text-base text-[#EFEBE2] hover:bg-[#B8452A] hover:text-[#FAF8F4]"
          href="/projects"
          as={Link}
          icon={<ArrowRight />}
          label="进入工作台"
        />
        <Button
          size="lg"
          variant="secondary"
          className="h-11 rounded-full border border-[#1D1D1F]/18 bg-[#FAF8F4] px-6 text-base text-[#1D1D1F] hover:bg-[#E5E0D5]"
          onClick={() => void bridge.checkForUpdates()}
          icon={<RefreshCw />}
          label="检查更新"
        />
      </div>
    )
  }

  if (loading || !detected) {
    return (
      <div className="mt-8 flex flex-col gap-3" aria-hidden>
        <Skeleton data-slot="skeleton" className="block h-11 w-56 rounded-full bg-[#1D1D1F]/10" />
        <Skeleton data-slot="skeleton" className="block h-4 w-72 bg-[#1D1D1F]/10" />
      </div>
    )
  }

  const target = recommendedTarget(detected)
  const asset = target ? assetFor(manifest, target) : null
  const version = target ? manifest?.[target.platform]?.version : null

  if (target && asset) {
    return (
      <div className="mt-8">
        <div className="flex flex-wrap items-center gap-3">
          {/* ⚠️ 安装包链接不能传 as={Link}：那是 next/link，App Router 会把
              /downloads/desktop/<文件> 当站内路由**预取**，进页面就静默拉走整个
              安装包（实测 /download 一次 360 MB）。Button 不传 as 时渲染原生 <a>，
              不会预取。2026-11-14 Windows 客户端「切换很卡」就是这个。 */}
          <Button
            size="lg"
            className="h-11 rounded-full bg-[#1D1D1F] px-6 text-base text-[#EFEBE2] hover:bg-[#B8452A] hover:text-[#FAF8F4]"
            href={asset.url}
            onClick={() =>
              trackDesktopDownload({
                target: downloadTargetOf(target),
                href: asset.url,
                file: asset.file,
                version: version ?? undefined,
                source: 'hero',
              })
            }
            icon={<Download />}
            label={target.cta}
          />
          <Button
            size="lg"
            variant="ghost"
            className="h-11 rounded-full border border-[#1D1D1F]/18 bg-[#FAF8F4]/70 px-5 text-base text-[#1D1D1F] hover:bg-[#FAF8F4]"
            href="#platforms"
            as={Link}
            label="其他平台"
          />
        </div>
        <p className="mt-3 font-mono text-xs text-[#57534E]">
          v{version} · {formatBytes(asset.size)} · {target.note}
        </p>
      </div>
    )
  }

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="lg"
          className="h-11 rounded-full bg-[#1D1D1F] px-6 text-base text-[#EFEBE2] hover:bg-[#B8452A] hover:text-[#FAF8F4]"
          href="#platforms"
          as={Link}
          icon={<ArrowRight />}
          label="查看全部平台与版本说明"
        />
      </div>
    </div>
  )
}

/** 能力带里的一行文字链，和首页其它入口同一视觉重量 */
const inlineLinkClass = 'group inline-flex w-fit items-center gap-1 rounded-sm text-sm font-medium'

/**
 * 首页能力带的桌面端入口：和首屏按钮一样按访客的系统推荐安装包，
 * 但只保留一行文字链，不把整块下载区搬回首页。
 */
export function DesktopInlineDownload() {
  const { loading, manifest } = useDesktopReleases()
  const detected = useDetectedPlatform()

  // 清单和系统识别都很快；先占一行文字的高度，避免卡片高度跳动。
  if (loading || !detected) {
    return <Skeleton data-slot="skeleton" className="block h-5 w-32 rounded-sm" aria-hidden />
  }

  // 推荐的平台有包就用；没包（例如只发布了 Windows）或识别不出系统时，
  // 退到任一有包的目标，保证有发布时首页始终有安装包直链。
  const recommended = recommendedTarget(detected)
  const target =
    (recommended && assetFor(manifest, recommended) ? recommended : null) ??
    TARGETS.find((candidate) => assetFor(manifest, candidate)) ??
    null
  const asset = target ? assetFor(manifest, target) : null

  if (target && asset) {
    return (
      <>
        {/* ⚠️ 安装包必须用原生 <a>，不能换成 next/link：App Router 会把
            /downloads/desktop/<文件> 当站内路由预取，进首页就可能静默拉走整个安装包。 */}
        <a
          href={asset.url}
          onClick={() =>
            trackDesktopDownload({
              target: downloadTargetOf(target),
              href: asset.url,
              file: asset.file,
              version: manifest?.[target.platform]?.version ?? undefined,
              source: 'inline',
            })
          }
          className={inlineLinkClass}
        >
          <Download aria-hidden className="size-3.5" />
          {target.cta}
        </a>
        <Link href="/download" className={inlineLinkClass}>
          其他平台
          <ArrowRight
            aria-hidden
            className="size-3.5 transition-transform group-hover:translate-x-0.5"
          />
        </Link>
      </>
    )
  }

  return (
    <Link href="/download" className={inlineLinkClass}>
      下载桌面客户端
      <ArrowRight
        aria-hidden
        className="size-3.5 transition-transform group-hover:translate-x-0.5"
      />
    </Link>
  )
}

/** 全部平台的下载卡片 */
export function DesktopPlatformCards() {
  const { loading, manifest } = useDesktopReleases()
  const recommended = recommendedTarget(useDetectedPlatform())

  return (
    <div className="mt-12 grid gap-4 md:grid-cols-3">
      {TARGETS.map((target) => {
        const asset = assetFor(manifest, target)
        const release = manifest?.[target.platform]
        const isRecommended = recommended?.id === target.id
        const Icon = target.icon
        return (
          <div
            key={target.id}
            className={cn(
              'flex flex-col rounded-2xl border bg-[#FAF8F4] p-6 transition-colors',
              isRecommended
                ? 'border-[#B8452A]/65 ring-1 ring-[#B8452A]/25'
                : 'border-[#1D1D1F]/14',
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <Icon
                aria-hidden
                className={cn('size-5', isRecommended ? 'text-[#9E3820]' : 'text-[#57534E]')}
              />
              {isRecommended ? (
                <Badge
                  variant="neutral"
                  className="rounded-full border border-[#9E3820]/30 bg-[#9E3820]/10 text-[#9E3820]"
                  label={'推荐你的电脑'}
                />
              ) : null}
            </div>
            <h3 className="mt-6 font-medium text-[#1D1D1F]">{target.title}</h3>
            <p className="mt-1 text-sm text-[#57534E]">{target.note}</p>

            {loading ? (
              <div className="mt-6 flex flex-1 flex-col justify-end gap-3" aria-hidden>
                <Skeleton data-slot="skeleton" className="block h-4 w-2/3 bg-[#1D1D1F]/10" />
                <Skeleton
                  data-slot="skeleton"
                  className="block h-9 w-full rounded-full bg-[#1D1D1F]/10"
                />
              </div>
            ) : asset && release ? (
              <div className="mt-6 flex flex-1 flex-col justify-end gap-4">
                <dl className="grid grid-cols-3 gap-2 border-t border-[#1D1D1F]/10 pt-4 text-xs">
                  <div>
                    <dt className="text-[#57534E]">版本</dt>
                    <dd className="mt-1 font-mono font-medium text-[#1D1D1F] tabular-nums">
                      v{release.version}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#57534E]">大小</dt>
                    <dd className="mt-1 font-mono font-medium text-[#1D1D1F] tabular-nums">
                      {formatBytes(asset.size)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#57534E]">格式</dt>
                    <dd className="mt-1 font-mono font-medium text-[#1D1D1F]">
                      {DESKTOP_FORMAT_LABELS[asset.format]}
                    </dd>
                  </div>
                </dl>
                <Button
                  size="lg"
                  variant={isRecommended ? 'primary' : 'secondary'}
                  className={cn(
                    'w-full rounded-full',
                    isRecommended
                      ? 'border-transparent bg-[#1D1D1F] text-[#EFEBE2] hover:bg-[#9E3820] hover:text-[#FAF8F4]'
                      : 'border border-[#1D1D1F]/18 bg-[#EFEBE2]/75 text-[#1D1D1F] hover:bg-[#E5E0D5]',
                  )}
                  href={asset.url}
                  onClick={() =>
                    trackDesktopDownload({
                      target: downloadTargetOf(target),
                      href: asset.url,
                      file: asset.file,
                      version: release.version,
                      source: 'card',
                    })
                  }
                  icon={<Download />}
                  label="下载"
                />
              </div>
            ) : (
              <div className="mt-6 flex flex-1 flex-col justify-end gap-4">
                <Button
                  size="lg"
                  variant="secondary"
                  className="w-full rounded-full border border-[#1D1D1F]/14 bg-[#EFEBE2]/60 text-[#57534E]"
                  isDisabled
                  label="即将上线"
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

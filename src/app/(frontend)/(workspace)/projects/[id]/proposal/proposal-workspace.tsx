'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BookOpen, Check, Copy, FileDown, Link2, Share2, X } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { useToast } from '@astryxdesign/core/Toast'
import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import { InstallOrderEntry } from '@/components/install-marketplace/order-chips'
import { ScaledDeckIframe } from '@/components/scaled-deck-iframe'
import type { presentShareConfig } from '@/lib/project-access'
import { cn } from '@/lib/utils'

import { setShareSettings } from '../archive/actions'
import { ShareSettings } from '../archive/share-settings'

/**
 * 极简「方案」页工作台（Issue #783 / #845 / #861）：
 * - 全站收口为唯一默认极简模板（`mono` 素白极简），去掉多余风格切换圆点条；
 * - 首屏 80%+ 面积沉浸直出「我的智能家方案」实时画册；
 * - 顶部仅收敛 2 个高频动作：①「导出 PDF」、②「分享给家人 / 电工」（轻弹窗）。
 */
export function ProposalWorkspace({
  projectId,
  projectName,
  hasPoints,
  editable,
  embedUrl,
  fullUrl,
  shareToken,
  shareConfig,
}: {
  projectId: string
  projectName: string
  hasPoints: boolean
  editable: boolean
  embedUrl: string | null
  fullUrl: string | null
  shareToken: string
  shareConfig: ReturnType<typeof presentShareConfig>
}) {
  const router = useRouter()
  const showToast = useToast()
  const [shareOpen, setShareOpen] = useState(false)
  const [shareEnabled, setShareEnabled] = useState(shareConfig.enabled)
  const [togglingShare, startToggleShare] = useTransition()
  const [copiedLink, setCopiedLink] = useState(false)

  useEffect(() => {
    setShareEnabled(shareConfig.enabled)
  }, [shareConfig.enabled])

  function handleToggleShareEnabled() {
    if (!editable || togglingShare) return
    const next = !shareEnabled
    setShareEnabled(next)
    startToggleShare(async () => {
      const res = await setShareSettings(projectId, { enabled: next })
      if (!res.ok) {
        setShareEnabled(!next)
        showToast({ body: res.error, type: 'error' })
        return
      }
      showToast({ body: next ? '已开启免登录只读分享链接' : '已关闭分享链接' })
      router.refresh()
    })
  }

  async function handleCopyShareLink() {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/share/${shareToken}`
        : `/share/${shareToken}`
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopiedLink(true)
      showToast({ body: '已复制业主分享链接，发给微信即可免登录查看方案与 3D' })
      window.setTimeout(() => setCopiedLink(false), 2200)
    } catch {
      showToast({ body: `复制失败，请手动复制：${shareUrl}`, type: 'error' })
    }
  }

  const sharePathPreview = `/share/${shareToken}`

  return (
    <section
      data-slot="proposal-page-root"
      aria-label="项目方案画册"
      className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-3 px-4 pt-2 pb-6 sm:px-6"
    >
      <Card
        padding={0}
        data-slot="proposal-minimal-stage"
        className="overflow-hidden rounded-2xl border-0 bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
      >
        {/* 单行极简顶栏：左侧标题；右侧 2 个高频动作（已移除多余风格切换圆点条） */}
        <div
          data-slot="proposal-toolbar"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5"
        >
          <span className="text-sm font-medium tracking-[-0.01em] text-foreground">
            我的智能家方案
          </span>

          <div
            data-slot="proposal-top-actions"
            className="flex shrink-0 flex-wrap items-center gap-2"
          >
            {hasPoints && fullUrl ? (
              <Button
                variant="primary"
                size="sm"
                as={Link}
                href={fullUrl}
                icon={<FileDown className="size-3.5" />}
                label="导出 PDF"
                data-slot="proposal-export-pdf-btn"
              />
            ) : null}

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShareOpen(true)}
              icon={<Share2 className="size-3.5" />}
              label="分享给家人 / 电工"
              data-slot="proposal-share-trigger"
            />
          </div>
        </div>

        {/* 首屏 80%+ 沉浸实时方案书画册主视口 */}
        <div className="bg-subtle/40 p-3 sm:p-4 dark:bg-subtle/30">
          {hasPoints && embedUrl ? (
            <ScaledDeckIframe
              src={embedUrl}
              nativeWidth={1480}
              title={`${projectName} · 我的智能家方案`}
              dataSlot="proposal-deck-iframe-host"
              className="h-[calc(100svh-11.5rem)] min-h-[540px] max-h-[860px] rounded-xl"
              loadingText="正在加载本项目实时方案书画册…"
            />
          ) : (
            <div
              data-slot="proposal-empty-state"
              className="flex min-h-[460px] flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-card/85 px-6 py-14 text-center"
            >
              <span className="flex size-12 items-center justify-center rounded-2xl bg-subtle text-muted-foreground ring-1 ring-border/70">
                <BookOpen className="size-5" />
              </span>
              <p className="mt-4 text-base font-medium text-foreground">尚未布置设备点位</p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
                完成户型底图上传与点位布置后，这里将实时生成高清「我的智能家方案」，支持一键导出 PDF
                与免登录分享。
              </p>
              <div className="mt-6">
                <Button
                  variant="primary"
                  size="sm"
                  as={Link}
                  href={`/projects/${projectId}/point-map`}
                  label="去布置点位"
                />
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* 底部服务横幅组：内容少时沉稳贴底，内容多时自然跟在最下方滚动 */}
      <div data-slot="page-bottom-service-banners" className="mt-auto flex flex-col gap-3 pt-8">
        <ExpertReviewEntry
          projectId={projectId}
          projectName={projectName}
          shareToken={shareToken}
          shareEnabled={shareEnabled}
          editable={editable}
          variant="banner"
        />

        {editable ? <InstallOrderEntry projectId={projectId} variant="banner" /> : null}
      </div>

      {/* 「分享给家人 / 电工」轻弹窗 */}
      {shareOpen ? (
        <Dialog
          isOpen={shareOpen}
          onOpenChange={(open) => setShareOpen(open)}
          data-no-drag="true"
          aria-label="分享给家人 / 电工"
          width="min(92vw, 520px)"
          padding={0}
        >
          <div
            data-slot="proposal-share-dialog"
            className="flex flex-col bg-card text-card-foreground"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">分享给家人 / 电工</h2>
                <Badge
                  variant={shareEnabled ? 'success' : 'neutral'}
                  label={shareEnabled ? '已开启' : '已关闭'}
                />
              </div>
              <IconButton
                size="sm"
                label="关闭分享设置"
                icon={<X />}
                onClick={() => setShareOpen(false)}
              />
            </div>

            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-subtle/55 px-4 py-3 ring-1 ring-border/70">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">免登录只读分享链接</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    发给家人商量方案，或分享给施工方查看 2D 点位与预算清单
                  </p>
                </div>
                {editable ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={shareEnabled}
                    aria-label="开启或关闭免登录分享"
                    data-slot="proposal-share-toggle"
                    disabled={togglingShare}
                    onClick={handleToggleShareEnabled}
                    className={cn(
                      'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                      shareEnabled ? 'bg-primary' : 'bg-muted-foreground/30',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block size-4.5 rounded-full bg-white shadow-xs transition-transform',
                        shareEnabled ? 'translate-x-5.5' : 'translate-x-1',
                      )}
                    />
                  </button>
                ) : null}
              </div>

              {shareEnabled ? (
                <div className="flex items-center gap-2 rounded-xl bg-muted/45 px-3.5 py-2.5 ring-1 ring-border/70">
                  <Link2 className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                    {sharePathPreview}
                  </span>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void handleCopyShareLink()}
                    icon={
                      copiedLink ? <Check className="size-3.5" /> : <Copy className="size-3.5" />
                    }
                    label={copiedLink ? '已复制' : '复制链接'}
                    data-slot="proposal-share-copy-btn"
                  />
                </div>
              ) : null}

              {editable && shareEnabled ? (
                <div className="border-t border-border/60 pt-1">
                  <ShareSettings
                    projectId={projectId}
                    config={{ ...shareConfig, enabled: shareEnabled }}
                    embedded
                    defaultExpanded
                  />
                </div>
              ) : null}
            </div>
          </div>
        </Dialog>
      ) : null}
    </section>
  )
}

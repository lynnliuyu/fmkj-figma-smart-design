'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  BookOpen,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  FileArchive,
  FileCode2,
  FileDown,
  Layers,
  Link2,
  MapPinned,
  Share2,
  Wrench,
  X,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Dialog } from '@astryxdesign/core/Dialog'
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu'
import { IconButton } from '@astryxdesign/core/IconButton'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useToast } from '@astryxdesign/core/Toast'
import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import { InstallOrderEntry } from '@/components/install-marketplace/order-chips'
import { ScaledDeckIframe } from '@/components/scaled-deck-iframe'
import type { presentShareConfig } from '@/lib/project-access'
import { cn } from '@/lib/utils'

import { setDeliverables, setShareSettings } from '../archive/actions'
import { ShareSettings } from '../archive/share-settings'
import { packProposalDeliveryZip, type ProposalZipDoc } from './pack-delivery-zip'

export type ProposalDeckStyle = {
  value: string
  label: string
  swatch: string
  embedUrl: string
  fullUrl: string
}

type DeckMode = 'owner' | 'construction'

/**
 * 全新极简「方案」页工作台（Issue #783）：
 * - 首屏 80%+ 面积沉浸直出实时方案书画册（1 键切换「业主方案书 / 施工交底版」）；
 * - 顶部 1 行 3–4 套免费高定风格小圆点秒切换（移除臃肿模板弹窗）；
 * - 顶部仅收敛 3 个高频动作：①「导出 PDF」、②「分享给业主」（轻弹窗）、③「施工交付包 ▾」（CAD / 水电交底单 / 一键 ZIP）；
 * - 彻底移除页面底部冗长勾选大表单、合同与售后占位。
 */
export function ProposalWorkspace({
  projectId,
  projectName,
  hasPoints,
  editable,
  activeTemplate,
  styles,
  constructionEmbedUrl,
  constructionFullUrl,
  shareToken,
  shareConfig,
  cadDownloadUrl,
  cadPreviewUrl,
  wiringPrintUrl,
  plansPrintUrl,
  checklistPrintUrl,
  zipDocs,
}: {
  projectId: string
  projectName: string
  hasPoints: boolean
  editable: boolean
  activeTemplate: string | null
  styles: readonly ProposalDeckStyle[]
  constructionEmbedUrl: string | null
  constructionFullUrl: string | null
  shareToken: string
  shareConfig: ReturnType<typeof presentShareConfig>
  cadDownloadUrl: string | null
  cadPreviewUrl: string | null
  wiringPrintUrl: string | null
  plansPrintUrl: string | null
  checklistPrintUrl: string | null
  zipDocs: readonly ProposalZipDoc[]
}) {
  const router = useRouter()
  const showToast = useToast()
  const [mode, setMode] = useState<DeckMode>('owner')
  const [selectedTemplate, setSelectedTemplate] = useState<string>(
    activeTemplate ?? styles[0]?.value ?? '',
  )
  const [savingStyle, startSavingStyle] = useTransition()
  const [shareOpen, setShareOpen] = useState(false)
  const [shareEnabled, setShareEnabled] = useState(shareConfig.enabled)
  const [togglingShare, startToggleShare] = useTransition()
  const [copiedLink, setCopiedLink] = useState(false)
  const [zipProgress, setZipProgress] = useState<{
    done: number
    total: number
    label: string
  } | null>(null)

  useEffect(() => {
    if (activeTemplate) setSelectedTemplate(activeTemplate)
  }, [activeTemplate])

  useEffect(() => {
    setShareEnabled(shareConfig.enabled)
  }, [shareConfig.enabled])

  const activeStyle = useMemo(
    () => styles.find((s) => s.value === selectedTemplate) ?? styles[0] ?? null,
    [styles, selectedTemplate],
  )

  const isConstruction = mode === 'construction' && Boolean(constructionEmbedUrl)
  const activeEmbedUrl = isConstruction ? constructionEmbedUrl : (activeStyle?.embedUrl ?? null)
  const activeFullUrl = isConstruction ? constructionFullUrl : (activeStyle?.fullUrl ?? null)

  function handleSelectStyle(style: ProposalDeckStyle) {
    if (style.value === selectedTemplate || savingStyle) return
    const prev = selectedTemplate
    setSelectedTemplate(style.value)
    if (!editable) return
    startSavingStyle(async () => {
      const res = await setDeliverables(projectId, { proposalTemplate: style.value })
      if (!res.ok) {
        setSelectedTemplate(prev)
        showToast({ body: res.error, type: 'error' })
        return
      }
      showToast({ body: `方案风格已切换为「${style.label}」` })
      router.refresh()
    })
  }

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

  async function handlePackZip() {
    if (zipProgress || zipDocs.length === 0) return
    try {
      setZipProgress({ done: 0, total: zipDocs.length, label: '准备交付文件…' })
      const res = await packProposalDeliveryZip({
        projectName,
        docs: zipDocs,
        onProgress: setZipProgress,
      })
      if (res.failedTitles.length > 0) {
        showToast({
          body: `已打包 ${res.okCount} 份交付文件（跳过 ${res.failedTitles.length} 份：${res.failedTitles.join('、')}）`,
          type: 'info',
        })
      } else {
        showToast({ body: `已下载完整交付资料包（共 ${res.okCount} 份）` })
      }
    } catch (e) {
      showToast({
        body: e instanceof Error ? e.message : '打包失败，请稍后重试',
        type: 'error',
      })
    } finally {
      setZipProgress(null)
    }
  }

  const deliveryMenuItems: DropdownMenuOption[] = [
    ...(cadDownloadUrl
      ? [
          {
            id: 'cad-dxf',
            label: (
              <span className="flex items-center gap-2">
                <FileCode2 className="size-4 text-muted-foreground" />
                <span>下载施工 CAD（.dxf）</span>
              </span>
            ),
            onClick: () => {
              window.location.assign(cadDownloadUrl)
            },
          },
        ]
      : []),
    ...(cadPreviewUrl
      ? [
          {
            id: 'cad-preview',
            label: (
              <span className="flex items-center gap-2">
                <Layers className="size-4 text-muted-foreground" />
                <span>在线编辑 / 预览施工 CAD</span>
              </span>
            ),
            onClick: () => router.push(cadPreviewUrl),
          },
        ]
      : []),
    ...(wiringPrintUrl
      ? [
          {
            id: 'wiring',
            label: (
              <span className="flex items-center gap-2">
                <Wrench className="size-4 text-muted-foreground" />
                <span>水电交底单（含 BOM）</span>
              </span>
            ),
            onClick: () => router.push(wiringPrintUrl),
          },
        ]
      : []),
    ...(plansPrintUrl
      ? [
          {
            id: 'plans',
            label: (
              <span className="flex items-center gap-2">
                <MapPinned className="size-4 text-muted-foreground" />
                <span>点位图打印版</span>
              </span>
            ),
            onClick: () => router.push(plansPrintUrl),
          },
        ]
      : []),
    ...(checklistPrintUrl
      ? [
          {
            id: 'checklist',
            label: (
              <span className="flex items-center gap-2">
                <ClipboardList className="size-4 text-muted-foreground" />
                <span>点位交底清单</span>
              </span>
            ),
            onClick: () => router.push(checklistPrintUrl),
          },
        ]
      : []),
    ...(zipDocs.length > 0
      ? [
          { type: 'divider' as const },
          {
            id: 'zip-all',
            label: (
              <span className="flex items-center gap-2 font-medium text-foreground">
                <FileArchive className="size-4 text-primary" />
                <span>
                  {zipProgress
                    ? `正在打包（${zipProgress.done}/${zipProgress.total}）…`
                    : '一键打包全部交付 ZIP'}
                </span>
              </span>
            ),
            onClick: () => void handlePackZip(),
          },
        ]
      : []),
  ]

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
        {/* 单行极简顶栏：左侧 1 键模式切换 + 免费高定风格小圆点；右侧 3 个高频动作 */}
        <div
          data-slot="proposal-toolbar"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {constructionEmbedUrl ? (
              <div data-slot="proposal-mode-switcher">
                <SegmentedControl
                  size="sm"
                  layout="hug"
                  label="切换我的智能家方案与水电施工交底版"
                  value={mode}
                  onChange={(v) => setMode(v === 'construction' ? 'construction' : 'owner')}
                >
                  <SegmentedControlItem value="owner" label="我的智能家方案" />
                  <SegmentedControlItem value="construction" label="水电施工交底版" />
                </SegmentedControl>
              </div>
            ) : (
              <span className="text-sm font-medium tracking-[-0.01em] text-foreground">
                我的智能家方案
              </span>
            )}

            {!isConstruction && styles.length > 0 ? (
              <div
                role="radiogroup"
                aria-label="切换方案风格"
                data-slot="proposal-style-dots"
                className="flex flex-wrap items-center gap-1 border-l border-border/70 pl-3"
              >
                {styles.map((style) => {
                  const active = style.value === activeStyle?.value
                  return (
                    <button
                      key={style.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-proposal-style={style.value}
                      disabled={savingStyle}
                      onClick={() => handleSelectStyle(style)}
                      className={cn(
                        'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                        active
                          ? 'bg-foreground text-background'
                          : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-2 shrink-0 rounded-full ring-1',
                          active ? 'ring-background/40' : 'ring-foreground/20',
                        )}
                        style={{ backgroundColor: style.swatch }}
                      />
                      <span>{style.label}</span>
                    </button>
                  )
                })}
              </div>
            ) : null}
          </div>

          {/* 顶部 3 个高频动作：导出 PDF · 分享给业主 · 施工交付包 ▾ */}
          <div
            data-slot="proposal-top-actions"
            className="flex shrink-0 flex-wrap items-center gap-2"
          >
            {zipProgress ? (
              <span
                data-slot="proposal-zip-progress"
                className="inline-flex items-center rounded-full bg-subtle px-2.5 py-1 text-xs text-muted-foreground tabular-nums ring-1 ring-border/70"
              >
                打包中 {zipProgress.done}/{zipProgress.total} · {zipProgress.label}
              </span>
            ) : null}

            {hasPoints && activeFullUrl ? (
              <Button
                variant="primary"
                size="sm"
                as={Link}
                href={activeFullUrl}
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

            {deliveryMenuItems.length > 0 ? (
              <DropdownMenu
                placement="below"
                alignment="end"
                menuWidth="14.5rem"
                items={deliveryMenuItems}
                renderTrigger={(triggerProps) => (
                  <Button
                    {...triggerProps}
                    variant="secondary"
                    size="sm"
                    endContent={<ChevronDown className="size-3.5" />}
                    label="施工交付包"
                    data-slot="proposal-delivery-menu"
                  />
                )}
              />
            ) : null}
          </div>
        </div>

        {/* 首屏 80%+ 沉浸实时方案书画册主视口 */}
        <div className="bg-subtle/40 p-3 sm:p-4 dark:bg-subtle/30">
          {hasPoints && activeEmbedUrl ? (
            <ScaledDeckIframe
              src={activeEmbedUrl}
              nativeWidth={isConstruction ? 1160 : 1480}
              title={`${projectName} · ${isConstruction ? '水电施工交底版' : (activeStyle?.label ?? '我的智能家方案')}`}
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
                完成户型底图上传与点位布置后，这里将实时生成高清「我的智能家方案」与「水电施工交底版」，支持免费切换全部高定风格并一键导出。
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
        {/* 克制融入的「¥20 专家 1 对 1 审方案改报价」私域转化入口 */}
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

      {/* 「分享给家人 / 电工」轻弹窗：免登录开关 + 一键复制链接 + 有效期与密码锁（按需挂载，避免隐藏态 focus/layer 开销） */}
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
                    发给家人商量方案，或直接发给电工 / 工长查看 2D 点位、预算与水电交底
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

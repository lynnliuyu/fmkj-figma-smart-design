'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BookOpen, Check, Copy, FileDown, Link2, Play, Printer, Share2, X } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { useToast } from '@astryxdesign/core/Toast'
import { useDesktopBridge } from '@/components/desktop-chrome'
import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import { InstallOrderEntry } from '@/components/install-marketplace/order-chips'
import {
  PdfExportResultDialog,
  savePdfBlobWithPicker,
  uploadExportedPdf,
  type PdfExportResultState,
} from '@/components/pdf-export-dialog'
import { exportPagesAsPdfBundle, waitForPageAssets } from '@/lib/export-pdf'
import type { presentShareConfig } from '@/lib/project-access'
import { cn } from '@/lib/utils'

import { setShareSettings } from '../archive/actions'
import { ShareSettings } from '../archive/share-settings'
import { ProposalSlideshowOverlay } from './proposal-slideshow'

/**
 * 原生全屏「方案」页工作台（Issue #783 / #861 / #871 / #876）：
 * - 拆除 `<iframe>` 套娃与外层嵌套卡片，服务端直出 `DeckRoot` 画册并由 `ScaledStack` 响应式等比缩放；
 * - 吸顶极简顶栏：左 `我的智能家方案`（+ 页数标），右「打印 / 导出 PDF（原地直出）/ 分享」；
 * - 底部服务横幅排在末页画册之后并带 `print:hidden`，绝不打进 PDF。
 */
export function ProposalWorkspace({
  projectId,
  projectName,
  hasPoints,
  pageCount = 0,
  chapters = [],
  slideshowSlides,
  exportName,
  editable,
  shareToken,
  shareConfig,
  children,
}: {
  projectId: string
  projectName: string
  hasPoints: boolean
  pageCount?: number
  chapters?: readonly { id: string; label: string }[]
  slideshowSlides?: readonly React.ReactNode[]
  exportName?: string
  editable: boolean
  shareToken: string
  shareConfig: ReturnType<typeof presentShareConfig>
  children?: React.ReactNode
}) {
  const router = useRouter()
  const showToast = useToast()
  const desktopBridge = useDesktopBridge()
  const [slideshowOpen, setSlideshowOpen] = useState(false)
  const deckWrapperRef = useRef<HTMLDivElement>(null)
  const savedScrollRef = useRef<number>(0)
  const savedDeckHeightRef = useRef<number>(0)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareEnabled, setShareEnabled] = useState(shareConfig.enabled)
  const [togglingShare, startToggleShare] = useTransition()
  const [copiedLink, setCopiedLink] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportResult, setExportResult] = useState<PdfExportResultState | null>(null)
  const [copiedDownloadUrl, setCopiedDownloadUrl] = useState(false)

  const resolvedExportName = exportName || `${projectName}-素白极简`

  useEffect(() => {
    setShareEnabled(shareConfig.enabled)
  }, [shareConfig.enabled])

  const exportPdf = useCallback(async () => {
    setExporting(true)
    try {
      const pages = [...document.querySelectorAll<HTMLElement>('[data-export-page]')]
      if (!pages.length) {
        showToast({ body: '当前没有可导出的方案页面', type: 'error' })
        return
      }
      const bundle = await exportPagesAsPdfBundle(pages, resolvedExportName)
      const fullFileName = `${resolvedExportName}.pdf`
      const { downloadUrl, previewUrl } = await uploadExportedPdf(bundle.blob, fullFileName)
      setCopiedDownloadUrl(false)
      setExportResult({
        kind: 'pdf',
        fileName: fullFileName,
        pageCount: bundle.pageCount,
        sizeKb: Math.max(1, Math.round(bundle.blob.size / 1024)),
        blob: bundle.blob,
        downloadUrl,
        previewUrl,
        previewImages: bundle.previewDataUrls,
      })
      showToast({ body: `已生成 PDF（共 ${bundle.pageCount} 页）` })
    } catch {
      showToast({ body: 'PDF 导出失败，请稍后重试', type: 'error' })
    } finally {
      setExporting(false)
    }
  }, [resolvedExportName, showToast])

  const exportNativePdf = useCallback(async () => {
    if (!desktopBridge?.printToPdf) {
      await exportPdf()
      return
    }
    setExporting(true)
    try {
      await waitForPageAssets()
      const res = await desktopBridge.printToPdf({
        fileName: `${resolvedExportName}.pdf`,
        landscape: true,
        printBackground: true,
      })
      if (res?.canceled) return
      if (res?.ok) {
        showToast({ body: '已保存原生矢量 PDF' })
        return
      }
      showToast({ body: res?.error || '矢量 PDF 保存失败，请重试', type: 'error' })
    } catch {
      showToast({ body: '矢量 PDF 保存失败，请重试', type: 'error' })
    } finally {
      setExporting(false)
    }
  }, [desktopBridge, exportPdf, resolvedExportName, showToast])

  const openSlideshow = useCallback(() => {
    const scroller = document.querySelector<HTMLElement>('[data-slot="workspace-body"]')
    savedScrollRef.current = scroller ? scroller.scrollTop : window.scrollY
    savedDeckHeightRef.current = deckWrapperRef.current?.offsetHeight ?? 0
    setSlideshowOpen(true)
  }, [])

  const closeSlideshow = useCallback(() => {
    setSlideshowOpen(false)
  }, [])

  useEffect(() => {
    if (!slideshowOpen) return
    const onBeforePrint = () => {
      flushSync(() => setSlideshowOpen(false))
    }
    window.addEventListener('beforeprint', onBeforePrint)
    return () => window.removeEventListener('beforeprint', onBeforePrint)
  }, [slideshowOpen])

  useEffect(() => {
    if (slideshowOpen) return
    const targetScroll = savedScrollRef.current
    if (targetScroll <= 0) return
    const scroller = document.querySelector<HTMLElement>('[data-slot="workspace-body"]')
    window.requestAnimationFrame(() => {
      if (scroller) scroller.scrollTop = targetScroll
      else window.scrollTo(0, targetScroll)
    })
  }, [slideshowOpen])

  function handleExportPdf() {
    if (desktopBridge?.printToPdf) {
      void exportNativePdf()
    } else {
      void exportPdf()
    }
  }

  async function handleSavePdfWithPicker() {
    if (!exportResult?.blob) return
    await savePdfBlobWithPicker(exportResult, () => showToast({ body: '已保存到您选择的文件夹' }))
  }

  async function handleCopyDownloadUrl() {
    if (!exportResult?.downloadUrl) return
    try {
      await navigator.clipboard.writeText(exportResult.downloadUrl)
      setCopiedDownloadUrl(true)
      showToast({ body: '已复制 PDF 下载链接，可粘贴到微信或手机浏览器打开保存' })
    } catch {
      showToast({ body: '复制失败，请手动长按链接复制', type: 'error' })
    }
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

  const sharePathPreview = `/share/${shareToken}`

  function handleJumpToChapter(id: string) {
    const target = document.getElementById(id)
    if (!target) return
    const toolbar = document.querySelector<HTMLElement>('[data-slot="proposal-toolbar"]')
    const scroller = document.querySelector<HTMLElement>('[data-slot="workspace-body"]')
    const offsetBottom = toolbar ? toolbar.getBoundingClientRect().bottom : 0
    const delta = target.getBoundingClientRect().top - offsetBottom - 12
    if (scroller) {
      scroller.scrollBy({ top: delta, behavior: 'smooth' })
    } else {
      window.scrollBy({ top: delta, behavior: 'smooth' })
    }
  }

  return (
    <section
      data-slot="proposal-page-root"
      aria-label="项目方案画册"
      className="flex w-full flex-1 flex-col print:block print:p-0"
    >
      {/* 吸顶极简操作条：左标题 + 页数标；中章节一键直跳胶囊；右「打印 / 导出 PDF / 分享」 */}
      <div
        data-slot="proposal-toolbar"
        className="sticky top-19.5 z-20 -mx-6 -mt-6 flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 bg-background/95 px-6 py-2.5 backdrop-blur-xs md:top-0 md:-mx-8 md:-mt-7 md:px-8 print:hidden"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-medium tracking-[-0.01em] text-foreground">
            我的智能家方案
          </span>
          {hasPoints && pageCount > 0 ? (
            <Badge variant="neutral" label={`共 ${pageCount} 页`} data-slot="proposal-page-count" />
          ) : null}
        </div>

        {hasPoints && chapters.length > 0 ? (
          <nav
            aria-label="方案章节快捷跳转"
            data-slot="proposal-chapter-nav"
            className="order-3 flex w-full items-center gap-1 overflow-x-auto [scrollbar-width:none] xl:order-2 xl:w-auto"
          >
            {chapters.map((ch) => (
              <button
                key={ch.id}
                type="button"
                data-chapter-jump={ch.id}
                onClick={() => handleJumpToChapter(ch.id)}
                className="shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-subtle hover:text-foreground"
              >
                {ch.label}
              </button>
            ))}
          </nav>
        ) : null}

        <div
          data-slot="proposal-top-actions"
          className="order-2 flex shrink-0 flex-wrap items-center gap-2 xl:order-3"
        >
          {hasPoints ? (
            <>
              {slideshowSlides && slideshowSlides.length > 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={openSlideshow}
                  icon={<Play className="size-3.5" />}
                  label="幻灯片演示"
                  data-slot="proposal-slideshow-btn"
                />
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isDisabled={exporting}
                onClick={() => window.setTimeout(() => window.print(), 0)}
                icon={<Printer className="size-3.5" />}
                label="打印"
                data-slot="proposal-print-btn"
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                isDisabled={exporting}
                isLoading={exporting}
                onClick={handleExportPdf}
                icon={<FileDown className="size-3.5" />}
                label={exporting ? '生成中…' : '导出 PDF'}
                data-slot="proposal-export-pdf-btn"
              />
            </>
          ) : null}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setShareOpen(true)}
            icon={<Share2 className="size-3.5" />}
            label="分享"
            data-slot="proposal-share-trigger"
          />
        </div>
      </div>

      {/* 原生全屏方案画册主内容（零 iframe、零嵌套卡片、零双滚动条；演示态临时卸载消除重复 DOM ID 与 clipPath） */}
      <div
        ref={deckWrapperRef}
        data-slot="proposal-native-deck"
        className="w-full pt-4 print:!min-h-0 print:pt-0"
        style={
          slideshowOpen && savedDeckHeightRef.current > 0
            ? { minHeight: savedDeckHeightRef.current }
            : undefined
        }
      >
        {hasPoints ? (
          slideshowOpen ? null : (
            children
          )
        ) : (
          <div
            data-slot="proposal-empty-state"
            className="flex min-h-[460px] flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-card/85 px-6 py-14 text-center"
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

      {/* 底部服务横幅组：自然跟在末页画册之后，打印与导出 PDF 时隐藏 */}
      <div
        data-slot="page-bottom-service-banners"
        className="mt-auto flex flex-col gap-3 pt-10 print:hidden"
      >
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

      {/* PDF 导出结果弹窗 */}
      <PdfExportResultDialog
        result={exportResult}
        onClose={() => setExportResult(null)}
        copied={copiedDownloadUrl}
        onSaveWithPicker={() => void handleSavePdfWithPicker()}
        onCopyLink={() => void handleCopyDownloadUrl()}
      />

      {/* 全屏 A4 横版幻灯片演示模式 */}
      {slideshowSlides && slideshowSlides.length > 0 ? (
        <ProposalSlideshowOverlay
          isOpen={slideshowOpen}
          slides={slideshowSlides}
          onClose={closeSlideshow}
        />
      ) : null}

      {/* 「分享」轻弹窗（#870：极简白底编辑风，安全设置默认折叠） */}
      {shareOpen ? (
        <Dialog
          isOpen={shareOpen}
          onOpenChange={(open) => setShareOpen(open)}
          data-no-drag="true"
          aria-label="分享"
          width="min(92vw, 420px)"
          padding={0}
        >
          <div
            data-slot="proposal-share-dialog"
            className="flex flex-col bg-card text-card-foreground"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
                  分享
                </h2>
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

            <div className="space-y-3.5 p-5">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">公开只读链接</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    持链接可免登录查看方案与清单
                  </p>
                </div>
                {editable ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={shareEnabled}
                    aria-label="开启或关闭公开只读链接"
                    data-slot="proposal-share-toggle"
                    disabled={togglingShare}
                    onClick={handleToggleShareEnabled}
                    className={cn(
                      'relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                      shareEnabled ? 'bg-primary' : 'bg-muted-foreground/30',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block size-4.5 rounded-full bg-white shadow-xs transition-transform',
                        shareEnabled ? 'translate-x-4.75' : 'translate-x-0.75',
                      )}
                    />
                  </button>
                ) : null}
              </div>

              {shareEnabled ? (
                <div className="flex items-center gap-2 rounded-xl bg-subtle/70 p-1.5 pl-3 ring-1 ring-border/70">
                  <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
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
                <div className="border-t border-border/60 pt-2">
                  <ShareSettings
                    projectId={projectId}
                    config={{ ...shareConfig, enabled: shareEnabled }}
                    embedded
                    defaultExpanded={false}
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

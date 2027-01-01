'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { FileDown, Lock, Printer } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { useToast } from '@astryxdesign/core/Toast'
import { ContextualBackLink } from '@/components/contextual-back-link'
import { useDesktopBridge } from '@/components/desktop-chrome'
import {
  PdfExportResultDialog,
  savePdfBlobWithPicker,
  uploadExportedPdf,
  type PdfExportResultState,
} from '@/components/pdf-export-dialog'
import { COLLECT_MESSAGE, type CollectResult } from '@/lib/doc-collect'
import { exportPagesAsPdfBundle, renderPagesToJpegs, waitForPageAssets } from '@/lib/export-pdf'
import { A4_LANDSCAPE_PX, A4_PORTRAIT_PX, resolvePrintPreview } from '@/lib/print-preview'
import { cn } from '@/lib/utils'

type Option = { value: string; label: string; href: string }

/**
 * 极简打印 / 导出 PDF 顶栏（#870）：
 * - 左：上下文返回按钮（小程序 WebView 自动隐藏）
 * - 右：「打印」（次按钮）+「导出 PDF」（主按钮，桌面端优先原生矢量 PDF，网页端直出 PDF）
 * - 网址带 auto=pdf 时自动导出；带 auto=collect 时把 PDF 页发回交付资料包页面（见 lib/doc-collect）。
 */
export function PrintToolbar({
  back,
  exportName,
  wide = false,
  locked,
  note,
  localExport = false,
}: {
  back: { href: string; label: string }
  /** @deprecated #870 起不再展示「版式与选项」弹窗，仅保留可选类型兼容旧调用方 */
  groups?: { label: string; value: string; options: Option[] }[]
  exportName: string
  /** 页面比 A4 宽（例如按 1440px 设计稿排版的方案）时，工具条跟着加宽 */
  wide?: boolean
  locked?: { message: string; href: string }
  note?: string
  localExport?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [exportResult, setExportResult] = useState<PdfExportResultState | null>(null)
  const [copied, setCopied] = useState(false)
  const [inMiniProgram, setInMiniProgram] = useState(false)
  const desktopBridge = useDesktopBridge()
  const showToast = useToast()
  const searchParams = useSearchParams()
  const autoTriggered = useRef(false)
  const isMpView = searchParams.get('mp') === '1' || inMiniProgram

  useEffect(() => {
    const ua = navigator.userAgent || ''
    const wxEnv = (window as unknown as { __wxjs_environment?: string }).__wxjs_environment
    if (ua.includes('miniProgram') || wxEnv === 'miniprogram') {
      setInMiniProgram(true)
    }
  }, [])

  // 手机 / 小程序窄屏预览：纵向长文（报价单 / 合同 / 交底）铺满屏宽重排，定宽画布等比缩小。
  // 导出时 export-pdf.ts 会把 zoom 还原为 1，不影响 PDF 尺寸。
  useEffect(() => {
    const root = document.documentElement
    const applyPrintPreview = () => {
      const vw = Math.min(
        window.innerWidth || 9999,
        document.documentElement.clientWidth || 9999,
        window.visualViewport?.width || 9999,
        window.screen?.width || 9999,
      )
      const px = (v: number) => `${(Math.round(v * 10000) / 10000).toFixed(4)}`
      root.style.setProperty(
        '--paper-zoom',
        px(
          resolvePrintPreview({ paperWidth: A4_PORTRAIT_PX, viewportWidth: vw, kind: 'flow' }).zoom,
        ),
      )
      root.style.setProperty(
        '--paper-reflow',
        resolvePrintPreview({ paperWidth: A4_PORTRAIT_PX, viewportWidth: vw, kind: 'flow' }).mode,
      )
      root.style.setProperty(
        '--sheet-zoom',
        px(
          resolvePrintPreview({ paperWidth: A4_LANDSCAPE_PX, viewportWidth: vw, kind: 'sheet' })
            .zoom,
        ),
      )
      root.style.setProperty(
        '--deck-zoom',
        px(resolvePrintPreview({ paperWidth: 1440, viewportWidth: vw, kind: 'sheet' }).zoom),
      )
    }
    applyPrintPreview()
    window.addEventListener('resize', applyPrintPreview)
    return () => {
      window.removeEventListener('resize', applyPrintPreview)
      root.style.removeProperty('--paper-zoom')
      root.style.removeProperty('--paper-reflow')
      root.style.removeProperty('--sheet-zoom')
      root.style.removeProperty('--deck-zoom')
    }
  }, [searchParams])

  const exportPdf = useCallback(async () => {
    setBusy(true)
    try {
      const pages = [...document.querySelectorAll<HTMLElement>('[data-export-page]')]
      if (!pages.length) return
      const bundle = await exportPagesAsPdfBundle(pages, exportName)
      const fullFileName = `${exportName}.pdf`
      const { downloadUrl, previewUrl } = localExport
        ? { downloadUrl: null, previewUrl: null }
        : await uploadExportedPdf(bundle.blob, fullFileName)
      setCopied(false)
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
      setBusy(false)
    }
  }, [exportName, localExport, showToast])

  useEffect(() => {
    const auto = searchParams.get('auto')
    if (autoTriggered.current || (auto !== 'pdf' && auto !== 'collect')) return
    const t = setTimeout(() => {
      autoTriggered.current = true
      if (auto === 'pdf') {
        if (!locked) void exportPdf()
        return
      }
      const key = searchParams.get('collect') ?? ''
      const reply = (msg: CollectResult, transfer: Transferable[] = []) =>
        window.parent.postMessage(msg, window.location.origin, transfer)
      void (async () => {
        try {
          if (locked) throw new Error(locked.message)
          await waitForPageAssets()
          const pages = await renderPagesToJpegs([
            ...document.querySelectorAll<HTMLElement>('[data-export-page]'),
          ])
          if (!pages.length) throw new Error('页面没有可导出的内容')
          reply(
            { type: COLLECT_MESSAGE, key, ok: true, pages },
            pages.map((p) => p.bytes.buffer as ArrayBuffer),
          )
        } catch (e) {
          reply({
            type: COLLECT_MESSAGE,
            key,
            ok: false,
            error: e instanceof Error ? e.message : '生成失败',
          })
        }
      })()
    }, 500)
    return () => clearTimeout(t)
  }, [searchParams, exportPdf, locked])

  const exportNativePdf = useCallback(async () => {
    if (!desktopBridge?.printToPdf) {
      await exportPdf()
      return
    }
    setBusy(true)
    try {
      await waitForPageAssets()
      const res = await desktopBridge.printToPdf({
        fileName: `${exportName}.pdf`,
        landscape: wide,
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
      setBusy(false)
    }
  }, [desktopBridge, exportName, exportPdf, showToast, wide])

  const handleExportPdf = () => {
    if (desktopBridge?.printToPdf) {
      void exportNativePdf()
    } else {
      void exportPdf()
    }
  }

  const savePdfWithPicker = async () => {
    if (!exportResult?.blob) return
    if (isMpView && exportResult.downloadUrl) {
      await copyDownloadUrl()
      return
    }
    await savePdfBlobWithPicker(exportResult, () => showToast({ body: '已保存到您选择的文件夹' }))
  }

  const copyDownloadUrl = async () => {
    if (!exportResult?.downloadUrl) return
    try {
      await navigator.clipboard.writeText(exportResult.downloadUrl)
      setCopied(true)
      showToast({ body: '已复制 PDF 下载链接，可粘贴到微信或手机浏览器打开保存' })
    } catch {
      showToast({ body: '复制失败，请手动长按链接复制', type: 'error' })
    }
  }

  return (
    <>
      <div
        data-slot="print-toolbar"
        className="desktop-drag-region desktop-print-toolbar sticky top-0 z-20 border-b bg-background/95 backdrop-blur-xs print:hidden"
      >
        <div
          className={cn(
            'mx-auto flex h-12 items-center justify-between gap-2 px-3 sm:px-5',
            wide ? 'max-w-[1440px]' : 'max-w-[297mm]',
          )}
        >
          {isMpView ? null : (
            <ContextualBackLink
              from={searchParams.get('from')}
              fallbackHref={back.href}
              fallbackLabel={back.label}
            />
          )}

          <div className={cn('flex min-w-0 items-center gap-2', isMpView && 'w-full justify-end')}>
            {note && !locked ? (
              <span className="hidden rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground sm:inline-block">
                {note}
              </span>
            ) : null}
            {locked ? (
              <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                <Lock className="size-3.5" />
                <span className="hidden sm:inline">{locked.message}</span>
                <Link
                  href={locked.href}
                  className="font-medium text-primary underline-offset-4 hover:underline"
                >
                  升级
                </Link>
              </span>
            ) : null}

            {!isMpView ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-8 shrink-0"
                isDisabled={busy || Boolean(locked)}
                onClick={() => window.setTimeout(() => window.print(), 0)}
                icon={<Printer />}
                label="打印"
                data-slot="print-toolbar-print-btn"
              />
            ) : null}

            <Button
              type="button"
              size="sm"
              variant="primary"
              className="h-8 shrink-0"
              isDisabled={busy || Boolean(locked)}
              isLoading={busy}
              onClick={handleExportPdf}
              icon={<FileDown />}
              label={busy ? '生成中…' : '导出 PDF'}
              data-slot="print-toolbar-export-btn"
            />
          </div>
        </div>
      </div>

      <PdfExportResultDialog
        result={exportResult}
        onClose={() => setExportResult(null)}
        copied={copied}
        onSaveWithPicker={() => void savePdfWithPicker()}
        onCopyLink={() => void copyDownloadUrl()}
        isMpView={isMpView}
      />
    </>
  )
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ChevronDown, FileDown, ImageDown, Lock, Printer, SlidersHorizontal } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu'
import { Popover } from '@astryxdesign/core/Popover'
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
import {
  exportPagesAsPdfBundle,
  renderPagesToJpegs,
  renderPagesToPngDataUrls,
  waitForPageAssets,
} from '@/lib/export-pdf'
import { A4_LANDSCAPE_PX, A4_PORTRAIT_PX, resolvePrintPreview } from '@/lib/print-preview'
import { cn } from '@/lib/utils'

type Option = { value: string; label: string; href: string }

/**
 * 打印页顶部工具条：切换模板 / 选项、直接导出 PDF、导出图片。
 * - locked：当前内容需要更高会员等级（严格模式），可以预览但不能导出；
 * - note：右侧的小提示（例如「专业版模板」）；
 * - 网址带 auto=pdf 时自动导出；带 auto=collect 时把 PDF 页发回交付资料包页面（见 lib/doc-collect）。
 */
export function PrintToolbar({
  back,
  groups,
  exportName,
  wide = false,
  locked,
  note,
  picker,
  extra,
  localExport = false,
}: {
  back: { href: string; label: string }
  groups: { label: string; value: string; options: Option[] }[]
  exportName: string
  /** 页面比 A4 宽（例如按 1440px 设计稿排版的方案）时，工具条跟着加宽 */
  wide?: boolean
  locked?: { message: string; href: string }
  note?: string
  /** 放在「版式与选项」前面的选择器（例如带缩略图的方案模板选择器） */
  picker?: React.ReactNode
  /** 紧邻模板选择器展示的附加操作控件（例如方案显示方案切换） */
  extra?: React.ReactNode
  localExport?: boolean
}) {
  const [busy, setBusy] = useState<'pdf' | 'img' | null>(null)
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

  // 手机 / 小程序窄屏预览：纵向长文（报价单 / 合同 / 交底）**铺满屏宽重排**，不再整页缩放 ——
  // 390 宽下原来的 0.4710 缩放会把 11.5px 正文压到 5.4px，业主在手机上根本读不清。
  // 定宽画布（点位图 / 方案页）仍然等比缩小，重排会破坏构图。
  // 导出时 export-pdf.ts 会把 zoom 还原为 1（<article> 也会临时固定为 210mm），所以不影响 PDF 尺寸。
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
      // 纵向长文：交给 CSS 重排（见 styles.css 的 `[data-export-page='flow']` 窄屏规则），zoom 恒为 1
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
      // 定宽画布：等比缩小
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
    setBusy('pdf')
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
      setBusy(null)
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
      // 交付资料包：渲染 PDF 页并发回打开这个页面的资料包页面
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
    setBusy('pdf')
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
      setBusy(null)
    }
  }, [desktopBridge, exportName, exportPdf, showToast, wide])

  const exportImages = async () => {
    setBusy('img')
    try {
      const pages = [...document.querySelectorAll<HTMLElement>('[data-export-page]')]
      const urls = await renderPagesToPngDataUrls(pages)
      if (!urls.length) return
      const files = urls.map((url, i) => ({
        name:
          urls.length > 1
            ? `${exportName}-${String(i + 1).padStart(2, '0')}.jpg`
            : `${exportName}.jpg`,
        dataUrl: url,
      }))

      // 桌面客户端一次选择目录批量落盘，避免多页导出连弹 N 个系统保存框。
      if (desktopBridge?.saveBatchDirectory) {
        const res = await desktopBridge.saveBatchDirectory({
          title: `选择保存位置（共 ${files.length} 张图片）`,
          files,
        })
        if (res?.canceled) return
        if (!res?.ok) {
          showToast({ body: res?.error || '批量保存图片失败，请重试', type: 'error' })
          return
        }
        showToast({
          body:
            urls.length > 1
              ? `已一次性保存 ${res.count ?? urls.length} 页高清图片到所选目录`
              : '已保存高清图片到所选目录',
        })
        return
      }

      for (const file of files) {
        const a = document.createElement('a')
        a.href = file.dataUrl
        a.download = file.name
        a.style.display = 'none'
        document.body.appendChild(a)
        a.click()
        a.remove()
        await new Promise((r) => setTimeout(r, 250))
      }
      setCopied(false)
      setExportResult({
        kind: 'img',
        fileName: `${exportName}.jpg`,
        pageCount: urls.length,
        sizeKb: 0,
        blob: null,
        downloadUrl: null,
        previewUrl: null,
        previewImages: urls,
      })
      showToast({
        body: urls.length > 1 ? `已生成 ${urls.length} 页高清图片` : '已生成高清图片',
      })
    } catch {
      showToast({ body: '导出失败，请稍后重试', type: 'error' })
    } finally {
      setBusy(null)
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

  // 提取当前选中项摘要（例如「栖序雅致 · 整装」），避免顶栏铺满几十个按钮
  const summaryParts = groups
    .filter((g) => g.label !== '项目')
    .map((g) => g.options.find((o) => o.value === g.value)?.label)
    .filter(Boolean)
    .slice(0, 2)

  const exportItems: DropdownMenuOption[] = [
    ...(desktopBridge?.printToPdf
      ? [
          {
            id: 'native-pdf',
            label: '保存矢量 PDF',
            icon: <FileDown className="size-4" />,
            onClick: () => void exportNativePdf(),
          },
        ]
      : []),
    {
      id: 'pdf',
      label: desktopBridge?.printToPdf ? '生成可分享 PDF' : '导出 PDF',
      icon: <FileDown className="size-4" />,
      onClick: () => void exportPdf(),
    },
    {
      id: 'img',
      label: desktopBridge?.saveBatchDirectory ? '批量导出图片到文件夹' : '导出图片',
      icon: <ImageDown className="size-4" />,
      onClick: () => void exportImages(),
    },
  ]

  return (
    <>
      <div
        data-slot="print-toolbar"
        className="desktop-drag-region desktop-print-toolbar sticky top-0 z-20 border-b bg-background/95 backdrop-blur-xs print:hidden"
      >
        <div
          className={cn(
            'mx-auto flex h-11 items-center justify-between gap-1.5 overflow-x-auto px-2.5 [scrollbar-width:none] sm:gap-2 sm:px-4',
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

          <div
            className={cn(
              'flex min-w-0 items-center gap-1.5 sm:gap-2',
              isMpView && 'w-full justify-between',
            )}
          >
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

            {picker}

            {extra}

            {groups.length > 0 ? (
              <Popover
                alignment="end"
                width={320}
                content={
                  <div className="space-y-3.5">
                    {groups.map((g) => (
                      <div key={g.label} className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">{g.label}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {g.options.map((o) => {
                            const active = o.value === g.value
                            return (
                              <Button
                                key={o.value}
                                size="sm"
                                variant={active ? 'primary' : 'secondary'}
                                className="h-7 rounded-md px-2.5 text-xs"
                                href={o.href}
                                as={Link}
                                label={o.label}
                              />
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                }
              >
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  icon={<SlidersHorizontal />}
                  label={summaryParts.length > 0 ? '版式与选项（已调整）' : '版式与选项'}
                />
              </Popover>
            ) : null}

            {!isMpView ? (
              <Button
                type="button"
                size="sm"
                variant="primary"
                className="h-8 shrink-0"
                isDisabled={busy !== null || Boolean(locked)}
                onClick={() => window.setTimeout(() => window.print(), 0)}
                icon={<Printer />}
                label="直接打印"
              />
            ) : null}

            {isMpView ? (
              <Button
                size="sm"
                className="ml-auto h-8 shrink-0 gap-1.5 px-2.5 text-xs"
                isDisabled={busy !== null || Boolean(locked)}
                isLoading={busy !== null}
                onClick={() => void exportPdf()}
                icon={<FileDown />}
                label={busy ? '生成中…' : '导出 PDF'}
              />
            ) : (
              <DropdownMenu
                alignment="end"
                menuWidth="9rem"
                placement="below"
                items={exportItems}
                renderTrigger={(triggerProps) => (
                  <Button
                    {...triggerProps}
                    size="sm"
                    className="h-8"
                    isDisabled={busy !== null || Boolean(locked)}
                    isLoading={busy !== null}
                    icon={<FileDown />}
                    endContent={<ChevronDown />}
                    label={
                      busy === 'pdf' ? '生成 PDF 中…' : busy === 'img' ? '生成图片中…' : '导出 PDF'
                    }
                  />
                )}
              />
            )}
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

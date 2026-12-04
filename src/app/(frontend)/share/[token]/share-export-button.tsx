'use client'

import { useState } from 'react'
import { Check, Copy, ExternalLink, FileDown, FolderDown } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { useToast } from '@astryxdesign/core/Toast'
import { downloadBlob, exportPagesAsPdfBundle } from '@/lib/export-pdf'

type ExportState = {
  fileName: string
  pageCount: number
  sizeKb: number
  blob: Blob
  downloadUrl: string | null
  previewUrl: string | null
  previewImages: string[]
}

export function ShareExportButton({
  projectName,
  shareToken,
  projectId,
}: {
  projectName: string
  shareToken: string
  projectId: string
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ExportState | null>(null)
  const [copied, setCopied] = useState(false)
  const showToast = useToast()

  const handleExport = async () => {
    if (busy) return
    setBusy(true)
    try {
      const explicit = [...document.querySelectorAll<HTMLElement>('[data-export-page]')]
      const pages = explicit.length
        ? explicit
        : [
            ...document.querySelectorAll<HTMLElement>(
              '#proposal-slide-preview [style*="1440px"], #quote-preview .bg-doc-paper',
            ),
          ]
      if (!pages.length) {
        showToast({ body: '未找到可导出的方案或报价页面', type: 'error' })
        return
      }
      const baseName = `${projectName}-方案与报价`
      const bundle = await exportPagesAsPdfBundle(pages, baseName)
      const fullFileName = `${baseName}.pdf`
      let downloadUrl: string | null = null
      let previewUrl: string | null = null
      try {
        const res = await fetch(`/print/export-file?name=${encodeURIComponent(fullFileName)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/pdf',
            'x-share-token': shareToken,
            'x-share-project': projectId,
          },
          body: bundle.blob,
        })
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean
          url?: string
          previewUrl?: string
        } | null
        if (res.ok && data?.ok && data.url) {
          downloadUrl = new URL(data.url, window.location.origin).toString()
          previewUrl = data.previewUrl
            ? new URL(data.previewUrl, window.location.origin).toString()
            : downloadUrl
        }
      } catch {
        // ignore upload fallback error
      }
      setCopied(false)
      setResult({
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
      showToast({ body: '导出失败，请稍后重试', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const saveWithPicker = async () => {
    if (!result) return
    const picker = (
      window as unknown as {
        showSaveFilePicker?: (opts: unknown) => Promise<{
          createWritable: () => Promise<{
            write: (b: Blob) => Promise<void>
            close: () => Promise<void>
          }>
        }>
      }
    ).showSaveFilePicker
    if (typeof picker === 'function') {
      try {
        const handle = await picker({
          suggestedName: result.fileName,
          types: [{ description: 'PDF 文档', accept: { 'application/pdf': ['.pdf'] } }],
        })
        const writable = await handle.createWritable()
        await writable.write(result.blob)
        await writable.close()
        showToast({ body: '已保存到您选择的文件夹' })
        return
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return
      }
    }
    if (result.downloadUrl) {
      window.location.assign(result.downloadUrl)
    } else {
      downloadBlob(result.blob, result.fileName)
    }
  }

  const copyLink = async () => {
    if (!result?.downloadUrl) return
    try {
      await navigator.clipboard.writeText(result.downloadUrl)
      setCopied(true)
      showToast({ body: '已复制 PDF 下载链接，可在手机浏览器或微信中打开保存' })
    } catch {
      showToast({ body: '复制失败，请手动复制', type: 'error' })
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="primary"
        className="h-8 gap-1.5 text-xs"
        isDisabled={busy}
        isLoading={busy}
        onClick={() => void handleExport()}
        icon={<FileDown />}
        label={busy ? '生成 PDF 中…' : '下载方案与报价 PDF'}
      />

      <Dialog
        isOpen={result !== null}
        onOpenChange={(open) => !open && setResult(null)}
        width={512}
        maxHeight="88vh"
      >
        <Layout
          header={
            <DialogHeader
              title="方案与报价 PDF 已生成"
              subtitle={`${result?.fileName}（共 ${result?.pageCount} 页 · 约 ${result?.sizeKb} KB）`}
              onOpenChange={(open) => !open && setResult(null)}
            />
          }
          content={
            <LayoutContent padding={5}>
              <div className="space-y-2 rounded-xl border bg-muted/35 p-3.5 text-xs leading-relaxed text-muted-foreground">
                <p>
                  <strong className="text-foreground">电脑浏览器</strong>
                  ：已自动保存到浏览器的「下载 (Downloads)」文件夹，也可点击下方「选择位置另存为」。
                </p>
                <p>
                  <strong className="text-foreground">手机 / 微信端</strong>：可点击「复制 PDF
                  下载链接」到手机系统浏览器打开保存，或直接
                  <strong className="text-foreground">长按下方高清图片</strong>保存到手机相册。
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void saveWithPicker()}
                  icon={<FolderDown />}
                  label="下载 / 选择位置另存为"
                />
                {result?.downloadUrl ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void copyLink()}
                    icon={<Check />}
                    endContent={<Copy />}
                    label={copied ? '已复制下载链接' : '复制 PDF 下载链接'}
                  />
                ) : null}
                {result?.previewUrl ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href={result.previewUrl}
                    icon={<ExternalLink />}
                    label="新窗口打开 PDF"
                  />
                ) : null}
              </div>

              {result?.previewImages.length ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    页面高清图预览（手机端可长按图片直接保存到相册）：
                  </p>
                  <div className="max-h-64 space-y-2.5 overflow-y-auto rounded-xl border bg-muted/20 p-2.5">
                    {result.previewImages.map((src, idx) => (
                      <div
                        key={idx}
                        className="overflow-hidden rounded-lg border bg-white shadow-2xs"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={src}
                          alt={`第 ${idx + 1} 页预览`}
                          className="block h-auto w-full"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </LayoutContent>
          }
        />
      </Dialog>
    </>
  )
}

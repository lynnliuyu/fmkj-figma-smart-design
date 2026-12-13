'use client'

import { useState } from 'react'
import { FileDown } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { useToast } from '@astryxdesign/core/Toast'
import {
  PdfExportResultDialog,
  savePdfBlobWithPicker,
  uploadExportedPdf,
  type PdfExportResultState,
} from '@/components/pdf-export-dialog'
import { exportPagesAsPdfBundle } from '@/lib/export-pdf'

export function ShareExportButton({
  projectName,
  shareToken,
  projectId,
  variant = 'primary',
  label = '下载方案与报价 PDF',
}: {
  projectName: string
  shareToken: string
  projectId: string
  variant?: 'primary' | 'secondary' | 'ghost'
  label?: string
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<PdfExportResultState | null>(null)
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
      const { downloadUrl, previewUrl } = await uploadExportedPdf(bundle.blob, fullFileName, {
        'x-share-token': shareToken,
        'x-share-project': projectId,
      })
      setCopied(false)
      setResult({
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
      showToast({ body: '导出失败，请稍后重试', type: 'error' })
    } finally {
      setBusy(false)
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
        variant={variant}
        className="h-8 gap-1.5 text-xs"
        isDisabled={busy}
        isLoading={busy}
        onClick={() => void handleExport()}
        icon={<FileDown className="size-3.5" />}
        label={busy ? '生成 PDF 中…' : label}
      />
      <PdfExportResultDialog
        result={result}
        onClose={() => setResult(null)}
        copied={copied}
        titleOverride="方案与报价 PDF 已生成"
        onSaveWithPicker={() =>
          result &&
          void savePdfBlobWithPicker(result, () => showToast({ body: '已保存到您选择的文件夹' }))
        }
        onCopyLink={() => void copyLink()}
      />
    </>
  )
}

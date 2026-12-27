'use client'

import { Check, Copy, ExternalLink, FolderDown } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { downloadBlob } from '@/lib/export-pdf'
import { cn } from '@/lib/utils'

export type PdfExportResultState = {
  kind: 'pdf' | 'img'
  fileName: string
  pageCount: number
  sizeKb: number
  blob: Blob | null
  downloadUrl: string | null
  previewUrl: string | null
  previewImages: string[]
}

/** 上传已生成的 PDF 以便手机端复制直链或新窗口打开；失败时静默回落到本地 Blob 下载。 */
export async function uploadExportedPdf(
  blob: Blob,
  fullFileName: string,
  extraHeaders?: Record<string, string>,
): Promise<{ downloadUrl: string | null; previewUrl: string | null }> {
  try {
    const res = await fetch(`/print/export-file?name=${encodeURIComponent(fullFileName)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf', ...extraHeaders },
      body: blob,
    })
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean
      url?: string
      previewUrl?: string
    } | null
    if (res.ok && data?.ok && data.url) {
      const downloadUrl = new URL(data.url, window.location.origin).toString()
      const previewUrl = data.previewUrl
        ? new URL(data.previewUrl, window.location.origin).toString()
        : downloadUrl
      return { downloadUrl, previewUrl }
    }
  } catch {
    // ignore upload fallback error
  }
  return { downloadUrl: null, previewUrl: null }
}

/** 优先用 File System Access API 另存为，降级走直链跳转或 Blob 下载。 */
export async function savePdfBlobWithPicker(
  result: Pick<PdfExportResultState, 'blob' | 'fileName' | 'downloadUrl'>,
  onSaved: () => void,
): Promise<void> {
  if (!result.blob) return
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
      onSaved()
      return
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return
    }
  }
  if (result.downloadUrl) window.location.assign(result.downloadUrl)
  else downloadBlob(result.blob, result.fileName)
}

export function PdfExportResultDialog({
  result,
  onClose,
  copied,
  onSaveWithPicker,
  onCopyLink,
  isMpView = false,
  titleOverride,
}: {
  result: PdfExportResultState | null
  onClose: () => void
  copied: boolean
  onSaveWithPicker: () => void
  onCopyLink: () => void
  isMpView?: boolean
  titleOverride?: string
}) {
  const title = titleOverride ?? (result?.kind === 'img' ? '高清图片已生成' : 'PDF 文档已生成')

  return (
    <Dialog
      isOpen={result !== null}
      onOpenChange={(open) => !open && onClose()}
      data-no-drag="true"
      width={512}
      maxHeight="88vh"
    >
      <Layout
        header={
          <DialogHeader
            title={title}
            subtitle={`${result?.fileName}（共 ${result?.pageCount} 页${result?.sizeKb ? ` · 约 ${result.sizeKb} KB` : ''}）`}
            onOpenChange={(open) => !open && onClose()}
          />
        }
        content={
          <LayoutContent padding={5}>
            <div className="space-y-2.5 rounded-xl border bg-muted/35 p-3.5 text-xs leading-relaxed">
              <p className="font-medium text-foreground">文件导出到哪里了？</p>
              <ul className="list-disc space-y-1.5 pl-4 text-muted-foreground">
                {!isMpView ? (
                  <li>
                    <strong className="text-foreground">电脑浏览器</strong>
                    ：已自动下载到系统默认的
                    <strong className="text-foreground">「下载 (Downloads)」文件夹</strong>
                    （可在浏览器右上角下载图标中查看，或点击下方「选择位置另存为」指定目录）。
                  </li>
                ) : null}
                <li>
                  <strong className="text-foreground">微信小程序 / 手机端</strong>
                  {result?.downloadUrl ? (
                    <>
                      ：点击下方<strong className="text-foreground">「复制 PDF 下载链接」</strong>
                      后，可在微信聊天或手机浏览器打开保存。也可
                    </>
                  ) : (
                    '：可以'
                  )}
                  <strong className="text-foreground">长按下方预览图</strong>
                  保存到手机相册、转发给客户。
                </li>
              </ul>
            </div>

            {result?.kind === 'pdf' ? (
              <div className="flex flex-wrap gap-2">
                {!isMpView ? (
                  <Button
                    type="button"
                    size="sm"
                    onClick={onSaveWithPicker}
                    icon={<FolderDown />}
                    label="下载 / 选择位置另存为"
                  />
                ) : null}
                {result.downloadUrl ? (
                  <Button
                    type="button"
                    variant={isMpView ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={onCopyLink}
                    icon={<Check />}
                    endContent={<Copy />}
                    label={copied ? '已复制下载链接' : '复制 PDF 下载链接'}
                  />
                ) : null}
                {!isMpView && result.previewUrl ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href={result.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    icon={<ExternalLink />}
                    label="新窗口打开 PDF"
                  />
                ) : null}
              </div>
            ) : null}

            {result?.previewImages.length ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  页面高清预览（手机 / 小程序内可直接长按下方图片保存到相册或转发给微信好友）：
                </p>
                <div
                  className={cn(
                    'space-y-2.5 overflow-y-auto rounded-xl border bg-muted/20 p-2.5',
                    isMpView ? 'max-h-[48vh]' : 'max-h-64',
                  )}
                >
                  {result.previewImages.map((src, idx) => (
                    <div
                      key={idx}
                      className="overflow-hidden rounded-lg border bg-white shadow-2xs"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`第 ${idx + 1} 页预览`} className="block h-auto w-full" />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </LayoutContent>
        }
      />
    </Dialog>
  )
}

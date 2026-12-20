import { COLLECT_MESSAGE, type CollectResult } from '@/lib/doc-collect'
import { buildPdfFromJpegs, downloadBlob, type PageJpeg } from '@/lib/export-pdf'
import { zipFiles, type ZipEntry } from '@/lib/zip'

export type ProposalZipDoc = {
  key: string
  kind?: 'pdf' | 'dxf'
  title: string
  url: string
}

const DOC_TIMEOUT_MS = 180_000

function collectPrintPages(url: string, key: string): Promise<PageJpeg[]> {
  return new Promise((resolve, reject) => {
    const holder = document.createElement('div')
    holder.setAttribute('aria-hidden', 'true')
    holder.style.cssText =
      'position:fixed;left:-20000px;top:0;width:1600px;height:1200px;overflow:hidden;pointer-events:none'
    const frame = document.createElement('iframe')
    frame.style.cssText = 'width:1600px;height:1200px;border:0'
    frame.src = `${url}${url.includes('?') ? '&' : '?'}auto=collect&collect=${encodeURIComponent(key)}`
    const cleanup = () => {
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
      holder.remove()
    }
    const onMessage = (e: MessageEvent<CollectResult>) => {
      if (
        e.origin !== window.location.origin ||
        e.data?.type !== COLLECT_MESSAGE ||
        e.data.key !== key
      ) {
        return
      }
      cleanup()
      if (e.data.ok) resolve(e.data.pages)
      else reject(new Error(e.data.error))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('生成超时，请单独打开预览导出'))
    }, DOC_TIMEOUT_MS)
    window.addEventListener('message', onMessage)
    holder.appendChild(frame)
    document.body.appendChild(holder)
  })
}

/**
 * 一键打包全部施工与业主交付 ZIP（逐份收集 + 单份失败优雅降级，不因单个附件失败中止整包）。
 */
export async function packProposalDeliveryZip(opts: {
  projectName: string
  docs: readonly ProposalZipDoc[]
  onProgress?: (state: { done: number; total: number; label: string }) => void
}): Promise<{ okCount: number; failedTitles: string[] }> {
  const { projectName, docs, onProgress } = opts
  const entries: ZipEntry[] = []
  const failedTitles: string[] = []
  const total = docs.length

  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i]!
    onProgress?.({ done: i, total, label: doc.title })
    try {
      if (doc.kind === 'dxf') {
        const res = await fetch(doc.url, { cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const bytes = new Uint8Array(await res.arrayBuffer())
        if (bytes.byteLength === 0) throw new Error('空图纸文件')
        entries.push({
          name: `${String(entries.length + 1).padStart(2, '0')}-${doc.title}.dxf`,
          data: bytes,
        })
      } else {
        const pages = await collectPrintPages(doc.url, doc.key)
        const pdfBlob = await buildPdfFromJpegs(pages)
        const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer())
        entries.push({
          name: `${String(entries.length + 1).padStart(2, '0')}-${doc.title}.pdf`,
          data: pdfBytes,
        })
      }
    } catch {
      failedTitles.push(doc.title)
    }
  }

  onProgress?.({ done: total, total, label: '正在打包 ZIP…' })
  if (entries.length === 0) {
    throw new Error('未能生成可打包的交付文件，请稍后重试')
  }
  const zipBlob = zipFiles(entries)
  downloadBlob(zipBlob, `${projectName}-交付资料包.zip`)
  return { okCount: entries.length, failedTitles }
}

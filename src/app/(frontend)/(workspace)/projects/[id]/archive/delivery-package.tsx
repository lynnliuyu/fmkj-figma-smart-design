'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, FileArchive, FileStack } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Selector } from '@astryxdesign/core/Selector'
import { useToast } from '@astryxdesign/core/Toast'
import { COLLECT_MESSAGE, type CollectResult } from '@/lib/doc-collect'
import {
  buildPdfFromJpegs,
  downloadBlob,
  renderPagesToJpegs,
  type PageJpeg,
} from '@/lib/export-pdf'
import { cn } from '@/lib/utils'
import { zipFiles } from '@/lib/zip'

import { setDeliverables } from './actions'

export type DeliveryDoc = {
  key:
    | 'plans'
    | 'checklist'
    | 'quote'
    | 'proposal'
    | 'contract'
    | 'construction'
    | 'cad-dxf'
    | 'wiring'
    | 'procurement'
    | 'survey'
    | 'handover'
    | 'after-sales'
  /** 文档类型：默认 pdf（通过打印页渲染合并），dxf 为二进制矢量 CAD 图纸（仅 ZIP 打包） */
  kind?: 'pdf' | 'dxf'
  title: string
  note: string
  /** 打印页或下载接口地址；null = 还不能生成（例如没有点位、没有合同） */
  url: string | null
  /** 可选行内「预览/打开」链接（未提供时默认使用 url） */
  previewUrl?: string | null
  defaultOn: boolean
}

type Option = { value: string; label: string }

const DOC_TIMEOUT = 180_000

/** 用隐藏框架打开打印页，等它把 PDF 页发回来 */
function collectDoc(url: string, key: string): Promise<PageJpeg[]> {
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
      )
        return
      cleanup()
      if (e.data.ok) resolve(e.data.pages)
      else reject(new Error(e.data.error))
    }
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('生成超时，请单独打开预览导出'))
    }, DOC_TIMEOUT)
    window.addEventListener('message', onMessage)
    holder.appendChild(frame)
    document.body.appendChild(holder)
  })
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

export function DeliveryPackage({
  projectId,
  projectName,
  editable,
  docs,
  quotes,
  finalQuote,
  proposalPicker,
  betaDoc,
  cover,
}: {
  projectId: string
  projectName: string
  /** 能否修改定稿 / 模板（归档或只读协作时为 false） */
  editable: boolean
  docs: DeliveryDoc[]
  quotes: Option[]
  finalQuote: { id: string | null; sourceLabel: string | null; locked: boolean }
  /** 方案行里的模板选择器（带缩略图，见 template-picker-field.tsx） */
  proposalPicker?: React.ReactNode
  /** 还不进资料包的 Beta 单据（场景移交），单独打开打印页 */
  betaDoc?: React.ReactNode
  cover: { company: string; customer: string; address: string; date: string }
}) {
  const router = useRouter()
  const showToast = useToast()
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(docs.map((d) => [d.key, d.defaultOn && Boolean(d.url)])),
  )
  const [saving, startSaving] = useTransition()
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(
    null,
  )
  const [toc, setToc] = useState<{ title: string; pages: string }[] | null>(null)
  const coverRef = useRef<HTMLDivElement>(null)
  const busy = progress !== null
  const chosen = useMemo(() => docs.filter((d) => d.url && selected[d.key]), [docs, selected])

  const save = (patch: { finalQuote?: string | null }, ok: string) =>
    startSaving(async () => {
      const res = await setDeliverables(projectId, patch)
      if (!res.ok) return void showToast({ body: res.error, type: 'error' })
      showToast({ body: ok })
      router.refresh()
    })

  async function build(mode: 'zip' | 'pdf') {
    if (!chosen.length || busy) return
    const pdfDocs = chosen.filter((d) => d.kind !== 'dxf')
    const dxfDocs = chosen.filter((d) => d.kind === 'dxf')

    if (mode === 'pdf' && pdfDocs.length === 0) {
      showToast({
        body: '施工 CAD（.dxf）为矢量图纸，不能合并进 PDF，请点击「下载 ZIP」打包获取',
      })
      return
    }

    const activeDocs = mode === 'pdf' ? pdfDocs : chosen
    const pdfResults: { doc: DeliveryDoc; pages: PageJpeg[] }[] = []
    const dxfResults: { doc: DeliveryDoc; data: Uint8Array }[] = []
    const failedTitles: string[] = []
    try {
      // Y15：单份资料异常时逐项降级并汇总报告失败项，避免单个文件失败拖垮整套交付包
      for (const [i, doc] of activeDocs.entries()) {
        setProgress({ done: i, total: activeDocs.length + 1, label: `正在生成「${doc.title}」` })
        try {
          if (doc.kind === 'dxf') {
            const res = await fetch(doc.url!, { credentials: 'same-origin' })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            dxfResults.push({ doc, data: new Uint8Array(await res.arrayBuffer()) })
          } else {
            pdfResults.push({
              doc,
              pages: await collectDoc(doc.url!, `${doc.key}-${Date.now()}`),
            })
          }
        } catch {
          failedTitles.push(doc.title)
        }
      }
      if (pdfResults.length === 0 && dxfResults.length === 0) {
        throw new Error(`所选资料均生成失败（${failedTitles.join('、')}），请单独打开预览导出`)
      }
      // 封面与目录：合并 PDF 时写页码范围，ZIP 时写文件名
      setProgress({
        done: activeDocs.length,
        total: activeDocs.length + 1,
        label: '正在生成封面与目录',
      })
      let page = 2
      const tocRows: { title: string; pages: string }[] = pdfResults.map(({ doc, pages }, i) => {
        const range =
          pages.length > 1 ? `第 ${page}–${page + pages.length - 1} 页` : `第 ${page} 页`
        page += pages.length
        return {
          title: doc.title,
          pages:
            mode === 'pdf'
              ? range
              : `${String(i + 1).padStart(2, '0')}-${doc.title}.pdf · ${pages.length} 页`,
        }
      })
      if (mode === 'zip') {
        dxfResults.forEach(({ doc }, idx) => {
          const seq = String(pdfResults.length + idx + 1).padStart(2, '0')
          tocRows.push({
            title: doc.title,
            pages: `${seq}-强弱电施工图.dxf · 8 图层 UTF-8 CAD`,
          })
        })
      }
      setToc(tocRows)
      await nextFrame()
      const coverPages = coverRef.current
        ? (await renderPagesToJpegs([coverRef.current])).slice(0, 1)
        : []
      const base = `${projectName}-交付资料包`
      if (mode === 'pdf') {
        downloadBlob(
          buildPdfFromJpegs([...coverPages, ...pdfResults.flatMap((r) => r.pages)]),
          `${base}.pdf`,
        )
      } else {
        const pdfFiles = [
          ...(coverPages.length ? [{ name: '00-封面与目录.pdf', pages: coverPages }] : []),
          ...pdfResults.map((r, i) => ({
            name: `${String(i + 1).padStart(2, '0')}-${r.doc.title}.pdf`,
            pages: r.pages,
          })),
        ]
        const pdfEntries = await Promise.all(
          pdfFiles.map(async (f) => ({
            name: f.name,
            data: new Uint8Array(await buildPdfFromJpegs(f.pages).arrayBuffer()),
          })),
        )
        const dxfEntries = dxfResults.map((r, idx) => ({
          name: `${String(pdfResults.length + idx + 1).padStart(2, '0')}-强弱电施工图.dxf`,
          data: r.data,
        }))
        downloadBlob(zipFiles([...pdfEntries, ...dxfEntries]), `${base}.zip`)
      }
      const totalExported = pdfResults.length + (mode === 'zip' ? dxfResults.length : 0)
      const failSuffix =
        failedTitles.length > 0
          ? `；以下 ${failedTitles.length} 份跳过：${failedTitles.join('、')}`
          : ''
      showToast({
        body:
          mode === 'pdf'
            ? dxfDocs.length > 0
              ? `已生成交付资料包 PDF（${totalExported} 份资料；已自动跳过 .dxf 矢量图纸，如需包含请点「下载 ZIP」${failSuffix}）`
              : `已生成交付资料包 PDF（${totalExported} 份资料${failSuffix}）`
            : `已生成交付资料包 ZIP（${totalExported} 份资料${failSuffix}）`,
      })
    } catch (e) {
      showToast({ body: e instanceof Error ? e.message : '生成失败，请稍后重试', type: 'error' })
    } finally {
      setProgress(null)
      setToc(null)
    }
  }

  return (
    <section
      aria-labelledby="package-title"
      data-slot="archive-delivery-package"
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl bg-card text-card-foreground shadow-2xs ring-1 ring-border/80"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h2 id="package-title" className="text-sm font-medium tracking-[-0.01em] text-foreground">
            交付文件打包导出
          </h2>
          <span className="text-xs text-muted-foreground tabular-nums">
            已选 {chosen.length}/{docs.filter((d) => d.url).length}
          </span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            isDisabled={busy || !chosen.length}
            isLoading={busy}
            onClick={() => void build('zip')}
            icon={<FileArchive />}
            label="下载 ZIP"
          />
          <Button
            variant="primary"
            size="sm"
            isDisabled={busy || !chosen.length}
            isLoading={busy}
            onClick={() => void build('pdf')}
            icon={<FileStack />}
            label="合并 PDF"
          />
        </div>
      </div>

      {progress ? (
        <div
          className="space-y-1.5 border-b border-border/70 bg-subtle/40 px-6 py-3"
          role="status"
          aria-live="polite"
        >
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{progress.label}…</span>
            <span className="tabular-nums">
              {progress.done}/{progress.total}
            </span>
          </div>
          <ProgressBar
            label={progress.label}
            isLabelHidden
            value={(progress.done / progress.total) * 100}
          />
          <p className="text-xs text-muted-foreground">方案页较多时需要几十秒，请保持页面打开。</p>
        </div>
      ) : null}

      <ul className="divide-y divide-border/60">
        {docs.map((d) => (
          <li
            key={d.key}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 px-6 py-3 transition-colors hover:bg-subtle/35"
          >
            <CheckboxInput
              label={'选择'}
              isLabelHidden
              id={`pkg-${d.key}`}
              value={Boolean(d.url && selected[d.key])}
              isDisabled={!d.url || busy}
              onChange={(v) => setSelected((s) => ({ ...s, [d.key]: v === true }))}
              aria-label={`资料包包含${d.title}`}
            />
            <label
              htmlFor={`pkg-${d.key}`}
              className={cn(
                'flex min-w-0 flex-1 items-baseline gap-2',
                !d.url && 'text-muted-foreground',
              )}
            >
              <span className="text-sm font-medium whitespace-nowrap text-foreground">
                {d.title}
              </span>
              {d.note && !(d.key === 'quote' && quotes.length > 1) ? (
                <span className="truncate text-xs text-muted-foreground tabular-nums">
                  {d.note}
                </span>
              ) : null}
            </label>
            {d.key === 'quote' && quotes.length > 1 ? (
              <Selector
                label="选择定稿报价"
                isLabelHidden
                size="sm"
                value={finalQuote.id ?? ''}
                options={quotes}
                isDisabled={!editable || finalQuote.locked || saving || busy}
                onChange={(v) => save({ finalQuote: v }, '已设为定稿报价')}
              />
            ) : null}
            {d.key === 'proposal' && proposalPicker && !busy ? proposalPicker : null}
            {d.url ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                href={d.previewUrl ?? d.url}
                as={Link}
                icon={<ExternalLink />}
                label={d.kind === 'dxf' ? '打开 CAD' : '预览'}
              />
            ) : null}
          </li>
        ))}
      </ul>

      {/* 交付资料区里的 Beta 单据：单独打开打印页，不打勾进资料包 */}
      {betaDoc ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-dashed px-5 py-3">
          <span className="text-sm font-medium text-muted-foreground">其他交付单据</span>
          {betaDoc}
        </div>
      ) : null}

      {/* 封面与目录（导出时才渲染，放在屏幕外，只用于生成 PDF） */}
      {toc ? (
        <div aria-hidden className="pointer-events-none fixed top-0 -left-[20000px]">
          <div
            ref={coverRef}
            className="flex h-[297mm] w-[210mm] flex-col bg-white px-[18mm] py-[20mm] text-neutral-900"
          >
            <div className="flex items-center justify-between border-b border-neutral-900 pb-4">
              <span className="text-lg font-semibold">{cover.company}</span>
              <span className="text-xs tracking-[0.3em] text-neutral-500">DELIVERY PACKAGE</span>
            </div>
            <div className="mt-[30mm]">
              <p className="text-sm tracking-[0.2em] text-neutral-500">交付资料包</p>
              <h1 className="mt-4 text-4xl leading-tight font-bold">{projectName}</h1>
              <p className="mt-4 text-base text-neutral-600">
                {[cover.customer, cover.address].filter(Boolean).join(' · ') || '—'}
              </p>
              <p className="mt-1 text-sm text-neutral-500">出具日期 {cover.date}</p>
            </div>
            <div className="mt-[22mm]">
              <p className="mb-3 text-sm font-semibold">资料目录</p>
              <ol className="divide-y divide-neutral-200 border-y border-neutral-200">
                {toc.map((t, i) => (
                  <li key={t.title} className="flex items-baseline gap-4 py-3 text-sm">
                    <span className="w-6 text-neutral-400 tabular-nums">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="flex-1 font-medium">{t.title}</span>
                    <span className="text-xs text-neutral-500">{t.pages}</span>
                  </li>
                ))}
              </ol>
            </div>
            <p className="mt-auto text-xs text-neutral-400">
              本资料包由 {cover.company} 出具。报价与方案以定稿版本为准，历史版本不作为交付依据。
            </p>
          </div>
        </div>
      ) : null}
    </section>
  )
}

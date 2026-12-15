'use client'

import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Palette, Upload } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { STYLE_TRANSFER_HANDOFF_KEY, type StyleTransferHandoff } from '@/lib/style-templates'
import { cn } from '@/lib/utils'

import { AiImageResultPane, useAiImageTask, type AiImageBaseResult } from '../image-result-pane'

type Template = { id: string; name: string; description: string; file: string }
type Result = AiImageBaseResult & { usedStyle: string }

export function StyleTransfer({
  templates,
  configured,
  cost,
  initialSource = null,
  compact = false,
}: {
  templates: Template[]
  configured: boolean
  cost: number
  /** 弹窗调用方直接带过来的底图（点位图当前楼层），优先于 sessionStorage 交接 */
  initialSource?: StyleTransferHandoff | null
  /** 弹窗内收紧纵向尺寸，让「生成」按钮落在首屏；独立页面保持原尺寸 */
  compact?: boolean
}) {
  const [source, setSource] = useState<string | null>(null)
  const [sourceName, setSourceName] = useState('')
  const [styleId, setStyleId] = useState(templates[0]?.id ?? '')
  const [note, setNote] = useState('')
  const { busy, elapsed, error, setError, result, setResult, run } =
    useAiImageTask<Result>('/api/ai/images/style')
  const inputRef = useRef<HTMLInputElement>(null)

  const pick = (file: File | null) => {
    if (!file) return
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setError('请上传 PNG / JPG / WebP 户型图')
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      setError('户型图不能超过 12MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setSource(String(reader.result || ''))
      setSourceName(file.name)
      setError(null)
      setResult(null)
    }
    reader.readAsDataURL(file)
  }

  /**
   * 把一张户型底图放进上传位。
   *
   * 底图**有两种形态**，都要认：
   *  - `data:image/...` —— 画布内存里的 base64（刚上传、还没保存过）
   *  - `/api/media/file/xxx.png` / `/demo-plans/xxx.png` —— 已保存过的底图，
   *    点位图保存时会把内嵌图传进媒体库、**把 dataURL 字段替换成这个地址**
   *    （见 point-map-editor 的 inlineFileIds 分支）。
   *    只认 base64 会把「已保存的项目」全部交接失败 —— 线上实测踩到过。
   *
   * 官方接口只吃 base64，所以 URL 形态要先取回再转。
   *
   * `isCancelled` 让弹窗关闭时能中断异步取图，避免卸载后 setState。
   */
  const loadHandoff = (
    handoff: Partial<StyleTransferHandoff>,
    isCancelled: () => boolean,
  ): Promise<void> | void => {
    const image = typeof handoff.image === 'string' ? handoff.image : ''
    if (!image) return
    const name = typeof handoff.name === 'string' ? handoff.name : '户型图'

    const apply = (dataURL: string) => {
      if (isCancelled()) return
      setSource(dataURL)
      setSourceName(name)
      setError(null)
      setResult(null)
    }

    // 形态一：已经是 base64，直接用
    if (image.startsWith('data:image/')) return apply(image)

    // 形态二：站内地址（媒体库 / 示例图）→ 取回来转 base64
    if (!image.startsWith('/')) return
    return (async () => {
      try {
        const res = await fetch(image)
        if (!res.ok) throw new Error(String(res.status))
        const blob = await res.blob()
        const dataURL = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result || ''))
          reader.onerror = () => reject(new Error('读取失败'))
          reader.readAsDataURL(blob)
        })
        if (!isCancelled() && dataURL.startsWith('data:image/')) apply(dataURL)
      } catch {
        if (!isCancelled()) setError('没能读取点位图里的户型底图，请手动上传')
      }
    })()
  }

  /**
   * 两种入口，共用同一个 loadHandoff：
   *  1. 弹窗（点位图顶栏「AI 精装彩平」）直接把当前楼层底图作为 props 带过来；
   *  2. 独立 AI 页仍支持旧的「带图跳转」—— sessionStorage 交接。
   *     **只在首次挂载读一次并立刻清掉**，否则回到本页会被塞回上次那张图。
   */
  useEffect(() => {
    let cancelled = false
    const isCancelled = () => cancelled

    if (initialSource) {
      void loadHandoff(initialSource, isCancelled)
    } else {
      try {
        const raw = sessionStorage.getItem(STYLE_TRANSFER_HANDOFF_KEY)
        // 无论成败都先清掉，避免下次回本页又被塞一次
        if (raw) sessionStorage.removeItem(STYLE_TRANSFER_HANDOFF_KEY)
        if (raw) {
          let parsed: Partial<StyleTransferHandoff>
          try {
            parsed = JSON.parse(raw) as Partial<StyleTransferHandoff>
          } catch {
            parsed = {}
          }
          void loadHandoff(parsed, isCancelled)
        }
      } catch {
        // 隐私模式下读不到：静默忽略，用户仍然可以手动上传
      }
    }

    return () => {
      cancelled = true
    }
    // initialSource 是打开弹窗时的快照，只认首次挂载；后续换楼层由弹窗重挂载处理
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const generate = () => {
    if (!source || !styleId || busy) return
    void run({ sourceImage: source, styleId, note })
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="space-y-4 rounded-2xl border bg-card p-4 shadow-xs">
        <div>
          <label className="text-xs font-medium text-muted-foreground">源户型图</label>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={cn(
              'mt-1.5 flex w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border bg-background p-3 text-center hover:bg-muted/40',
              compact ? 'min-h-[120px]' : 'min-h-[180px]',
            )}
          >
            {source ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={source}
                alt="源户型图"
                className={cn('w-full object-contain', compact ? 'max-h-[150px]' : 'max-h-[220px]')}
              />
            ) : (
              <>
                <ImagePlus className="size-8 text-muted-foreground" />
                <span className="text-sm font-medium">点击上传户型图</span>
                <span className="text-xs text-muted-foreground">PNG / JPG / WebP，最多 12MB</span>
              </>
            )}
          </button>
          {sourceName ? (
            <p className="mt-1 truncate text-xs text-muted-foreground">{sourceName}</p>
          ) : null}
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground">风格模板</label>
          <div
            className={cn(
              'mt-2 grid grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3',
              compact ? 'max-h-[196px]' : 'max-h-[330px]',
            )}
          >
            {templates.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setStyleId(t.id)}
                className={cn(
                  'overflow-hidden rounded-xl border bg-background text-left transition hover:border-primary/50',
                  styleId === t.id && 'border-primary ring-2 ring-primary/20',
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={t.file}
                  alt={t.name}
                  className={cn('w-full object-cover', compact ? 'h-16' : 'h-24')}
                />
                <span className="block px-2 py-1.5">
                  <span className="block text-xs font-medium">{t.name}</span>
                  <span className="mt-0.5 line-clamp-1 block text-xs text-muted-foreground">
                    {t.description}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground">补充要求（可选）</label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={400}
            placeholder="例如：儿童房加书桌，主卧保留飘窗，不要改厨房位置"
            className="mt-1.5 w-full resize-y rounded-xl border bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-3 focus:ring-ring/20"
          />
        </div>

        {!configured ? (
          <p className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            服务器未配置 AI_APIKEY_FAN_KEY，暂时不能生成。
          </p>
        ) : null}
        <Button
          type="button"
          onClick={() => void generate()}
          isDisabled={!configured || busy || !source || !styleId}
          className="h-11 w-full gap-2"
          isLoading={busy}
          icon={<Palette />}
          label={busy ? `风格化生成中… ${elapsed}s` : `生成风格化户型图 · ${cost} 积分`}
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          会保留原图墙体做 mask；通常 30–90 秒，成功后扣积分。
        </p>
      </div>

      <AiImageResultPane
        busy={busy}
        elapsed={elapsed}
        error={error}
        result={result}
        onReset={() => setResult(null)}
        className={compact ? 'min-h-[320px]' : 'min-h-[480px]'}
        imgAlt="风格化户型图"
        imgClassName="max-h-[560px]"
        busyTitle="正在按模板风格重绘，已等待 {elapsed}s"
        busyHint="保留墙体 mask，生成后请检查布局"
        emptyIcon={<Upload className="size-8 text-muted-foreground/60" />}
        emptyTitle="风格化结果会在这里显示"
        emptyHint="上传户型图 → 选择模板 → 生成"
      />
    </div>
  )
}

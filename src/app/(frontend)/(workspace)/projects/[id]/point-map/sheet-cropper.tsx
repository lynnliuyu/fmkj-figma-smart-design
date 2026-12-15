'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Crop, Loader2, Maximize, RotateCcw, RotateCw, ScanSearch } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Field } from '@astryxdesign/core/Field'
import { TextInput } from '@astryxdesign/core/TextInput'
import { usePointMapToast } from './point-map-toast'
import {
  clampRect,
  detectPlanBounds,
  fitIntoSheet,
  rotatedDimensions,
  stepQuarterTurns,
  type QuarterTurns,
  type Rect,
} from '@/lib/floor-plan-crop'
import { adaptiveSheetDimensions, SHEET } from '@/lib/sheet-spec'
import { cn } from '@/lib/utils'

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const HANDLES: { h: Handle; className: string }[] = [
  { h: 'nw', className: '-top-1.5 -left-1.5 cursor-nwse-resize' },
  { h: 'n', className: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { h: 'ne', className: '-top-1.5 -right-1.5 cursor-nesw-resize' },
  { h: 'e', className: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
  { h: 'se', className: '-right-1.5 -bottom-1.5 cursor-nwse-resize' },
  { h: 's', className: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { h: 'sw', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
  { h: 'w', className: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
]
const MIN = 60

/** 户型图上传单次超时（45s），防止开启本机系统代理时挂起数百秒无响应 */
export const SHEET_UPLOAD_TIMEOUT_MS = 45_000

/** 将浏览器底层网络异常（含英文 Failed to fetch / 超时中止）转换为清晰中文排障提示 */
export function formatUploadNetworkError(error: unknown, timedOut = false): string {
  if (timedOut || (error instanceof Error && error.name === 'AbortError')) {
    return '图纸上传超时（超过 45 秒），请检查网络连接或关闭本机系统代理后重试'
  }
  if (error instanceof Error) {
    const msg = error.message || ''
    if (
      error.name === 'TypeError' ||
      /failed to fetch|networkerror|load failed|fetch failed|net::err/i.test(msg)
    ) {
      return '图纸上传连接中断，请检查网络或尝试关闭系统代理后重试'
    }
    if (msg.trim()) return msg
  }
  return '图片上传失败，请稍后重试'
}

/** 裁切旋转读数：向左转一次显示「向左旋转 90°」而非反直觉的「已旋转 270°」，实际角度 turns 保持不变。 */
export function formatCropRotationLabel(turns: QuarterTurns): string {
  switch (turns) {
    case 0:
      return '原方向 0°'
    case 1:
      return '向右旋转 90°'
    case 2:
      return '已旋转 180°'
    case 3:
      return '向左旋转 90°'
  }
}

export function formatCropRotationShort(turns: QuarterTurns): string {
  switch (turns) {
    case 0:
      return ''
    case 1:
      return '右转 90°'
    case 2:
      return '180°'
    case 3:
      return '左转 90°'
  }
}

/** 「03-一层开关布置图 1F.PM-10.png」→「一层开关布置图」 */
export function sheetNameFromFile(name: string) {
  const base = name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/^\d+[\s._-]*/, '')
    .replace(/\s+[A-Z0-9][A-Z0-9.\-]*$/i, '')
    .trim()
  return (base || '图纸').slice(0, 40)
}

/** 将源位图按 90° 步进旋转到独立离屏画布，保证舞台显示、自动识别与落盘导出像素完全一致。 */
function buildRotatedCanvas(source: ImageBitmap, turns: QuarterTurns): HTMLCanvasElement {
  const { width, height } = rotatedDimensions(source.width, source.height, turns)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.save()
  ctx.translate(width / 2, height / 2)
  if (turns !== 0) ctx.rotate((turns * Math.PI) / 2)
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  ctx.restore()
  return canvas
}

/** 把裁切区域画进标准图纸（白底 3:2，居中留白）。 */
function renderSheet(
  source: CanvasImageSource,
  crop: Rect,
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
) {
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  const { target } = fitIntoSheet(crop, width, height, SHEET.padding)
  ctx.drawImage(
    source,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    target.x,
    target.y,
    target.width,
    target.height,
  )
}

export const SHEET_EXPORT_MIME = 'image/jpeg'
export const SHEET_EXPORT_QUALITY = 0.92

/** 将裁切画布导出为高质量 JPEG（0.92，体积仅为无损 PNG 的 ~10%），不支持时依次回退 WebP / PNG。 */
export async function exportSheetBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const toBlob = (type: string, quality?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  return (
    (await toBlob(SHEET_EXPORT_MIME, SHEET_EXPORT_QUALITY)) ??
    (await toBlob('image/webp', SHEET_EXPORT_QUALITY)) ??
    (await toBlob('image/png'))
  )
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function SheetCropper({
  file,
  onCancel,
  onConfirm,
}: {
  file: File
  onCancel: () => void
  onConfirm: (png: Blob, name: string) => Promise<void>
}) {
  const showToast = usePointMapToast()
  const [sourceBitmap, setSourceBitmap] = useState<ImageBitmap | null>(null)
  const [turns, setTurns] = useState<QuarterTurns>(0)
  const [rotatedCanvas, setRotatedCanvas] = useState<HTMLCanvasElement | null>(null)
  const [auto, setAuto] = useState<Rect | null>(null)
  const [crop, setCrop] = useState<Rect | null>(null)
  const [name, setName] = useState(() => sheetNameFromFile(file.name))
  const [busy, setBusy] = useState(false)
  const [uploadElapsedSec, setUploadElapsedSec] = useState(0)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const stage = useRef<HTMLDivElement>(null)
  const stageCanvas = useRef<HTMLCanvasElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ h: Handle; x: number; y: number; start: Rect } | null>(null)

  useEffect(() => {
    let alive = true
    let loaded: ImageBitmap | null = null
    setSourceBitmap(null)
    setRotatedCanvas(null)
    setAuto(null)
    setCrop(null)
    setTurns(0)
    createImageBitmap(file)
      .then((bmp) => {
        if (!alive) {
          bmp.close()
          return
        }
        loaded = bmp
        setSourceBitmap(bmp)
      })
      .catch(() => {
        if (!alive) return
        showToast({ body: '图片读取失败，请换一张试试', type: 'error' })
        onCancel()
      })
    return () => {
      alive = false
      loaded?.close()
    }
  }, [file, onCancel, showToast])

  // 每次原图加载或旋转 90° 时，重绘旋转画布并自动重算裁切框与 3:2 适配比例
  useEffect(() => {
    if (!sourceBitmap) return
    const nextCanvas = buildRotatedCanvas(sourceBitmap, turns)
    const ctx = nextCanvas.getContext('2d', { willReadFrequently: true })!
    const { data } = ctx.getImageData(0, 0, nextCanvas.width, nextCanvas.height)
    const detected = detectPlanBounds({
      data,
      width: nextCanvas.width,
      height: nextCanvas.height,
      channels: 4,
    })
    drag.current = null
    setRotatedCanvas(nextCanvas)
    setAuto(detected)
    setCrop(detected)
  }, [sourceBitmap, turns])

  const rotate = useCallback(
    (delta: -1 | 1) => {
      if (!sourceBitmap || busy) return
      setTurns((prev) => stepQuarterTurns(prev, delta))
    },
    [sourceBitmap, busy],
  )

  // 快捷键：[ / Q 逆时针 90°；] / E 顺时针 90°（输入框聚焦时不拦截）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isEditableElement(e.target)) return
      if (e.key === '[' || e.key === 'q' || e.key === 'Q') {
        e.preventDefault()
        rotate(-1)
      } else if (e.key === ']' || e.key === 'e' || e.key === 'E') {
        e.preventDefault()
        rotate(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [rotate])

  // 图片按舞台大小等比显示
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) =>
      setBox({ w: entry.contentRect.width, h: entry.contentRect.height }),
    )
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const scale =
    rotatedCanvas && box.w ? Math.min(box.w / rotatedCanvas.width, box.h / rotatedCanvas.height) : 0
  const hasCrop = Boolean(crop)

  useEffect(() => {
    const canvas = stageCanvas.current
    if (!canvas || !rotatedCanvas) return
    canvas.width = rotatedCanvas.width
    canvas.height = rotatedCanvas.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(rotatedCanvas, 0, 0)
  }, [rotatedCanvas, scale, hasCrop])

  const sheetDims = crop
    ? adaptiveSheetDimensions(crop.width, crop.height)
    : adaptiveSheetDimensions(SHEET.width, SHEET.height)

  useEffect(() => {
    if (!rotatedCanvas || !crop || !preview.current) return
    const maxPreview = 440
    const pw =
      sheetDims.aspect >= 1 ? maxPreview : Math.max(180, Math.round(maxPreview * sheetDims.aspect))
    const ph =
      sheetDims.aspect >= 1 ? Math.max(180, Math.round(maxPreview / sheetDims.aspect)) : maxPreview
    const id = requestAnimationFrame(() =>
      renderSheet(rotatedCanvas, crop, preview.current!, pw, ph),
    )
    return () => cancelAnimationFrame(id)
  }, [rotatedCanvas, crop, sheetDims.aspect])

  const onPointerDown = (h: Handle) => (e: React.PointerEvent) => {
    if (!crop) return
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { h, x: e.clientX, y: e.clientY, start: crop }
  }
  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const d = drag.current
      if (!d || !rotatedCanvas || !scale) return
      const dx = (e.clientX - d.x) / scale
      const dy = (e.clientY - d.y) / scale
      let { x, y, width, height } = d.start
      const right = x + width
      const bottom = y + height
      if (d.h === 'move') {
        x = Math.min(Math.max(0, x + dx), rotatedCanvas.width - width)
        y = Math.min(Math.max(0, y + dy), rotatedCanvas.height - height)
      } else {
        if (d.h.includes('w')) x = Math.min(Math.max(0, x + dx), right - MIN)
        if (d.h.includes('n')) y = Math.min(Math.max(0, y + dy), bottom - MIN)
        if (d.h.includes('w')) width = right - x
        if (d.h.includes('n')) height = bottom - y
        if (d.h.includes('e')) width = Math.min(Math.max(MIN, width + dx), rotatedCanvas.width - x)
        if (d.h.includes('s'))
          height = Math.min(Math.max(MIN, height + dy), rotatedCanvas.height - y)
      }
      setCrop(clampRect({ x, y, width, height }, rotatedCanvas.width, rotatedCanvas.height))
    },
    [rotatedCanvas, scale],
  )
  const onPointerUp = () => {
    drag.current = null
  }

  useEffect(() => {
    if (!busy) {
      setUploadElapsedSec(0)
      return
    }
    const started = Date.now()
    const timer = setInterval(() => {
      setUploadElapsedSec(Math.max(0, Math.floor((Date.now() - started) / 1000)))
    }, 500)
    return () => clearInterval(timer)
  }, [busy])

  const confirm = async () => {
    if (!rotatedCanvas || !crop || busy) return
    if (!name.trim()) return showToast({ body: '请填写图纸名称', type: 'error' })
    setBusy(true)
    try {
      const canvas = document.createElement('canvas')
      renderSheet(rotatedCanvas, crop, canvas, sheetDims.pixelWidth, sheetDims.pixelHeight)
      const exported = await exportSheetBlob(canvas)
      if (!exported) throw new Error('图纸生成失败，请重试')
      await onConfirm(exported, name.trim())
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : ''
      const friendly =
        !rawMsg || /failed to fetch|networkerror|load failed|fetch failed/i.test(rawMsg)
          ? '图纸上传失败，请检查网络连接或尝试关闭系统代理后重试'
          : rawMsg
      showToast({
        body: friendly,
        type: 'error',
      })
      setBusy(false)
    }
  }

  const ratio = crop ? (crop.width / crop.height).toFixed(2) : null
  const rotationLabel = formatCropRotationLabel(turns)
  const rotationShort = formatCropRotationShort(turns)

  return (
    <dialog
      open
      aria-modal="true"
      aria-label="裁切图纸"
      data-slot="sheet-cropper"
      className="relative inset-auto z-50 m-0 flex min-h-0 w-full max-h-none max-w-none flex-1 border-0 bg-background p-0 text-foreground"
    >
      <div className="relative min-w-0 flex-1 bg-muted/50 p-6">
        <div ref={stage} className="relative size-full">
          {rotatedCanvas && crop && scale ? (
            <div
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 touch-none select-none"
              style={{ width: rotatedCanvas.width * scale, height: rotatedCanvas.height * scale }}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
            >
              <canvas
                ref={stageCanvas}
                aria-label="待裁切的户型图"
                className="size-full bg-background shadow-sm"
              />
              {/* 裁切框外变暗 */}
              <div
                className="pointer-events-none absolute inset-x-0 top-0 bg-foreground/45"
                style={{ height: crop.y * scale }}
              />
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 bg-foreground/45"
                style={{ height: (rotatedCanvas.height - crop.y - crop.height) * scale }}
              />
              <div
                className="pointer-events-none absolute left-0 bg-foreground/45"
                style={{ top: crop.y * scale, height: crop.height * scale, width: crop.x * scale }}
              />
              <div
                className="pointer-events-none absolute right-0 bg-foreground/45"
                style={{
                  top: crop.y * scale,
                  height: crop.height * scale,
                  width: (rotatedCanvas.width - crop.x - crop.width) * scale,
                }}
              />
              <div
                role="presentation"
                className="absolute cursor-move border-2 border-primary"
                style={{
                  left: crop.x * scale,
                  top: crop.y * scale,
                  width: crop.width * scale,
                  height: crop.height * scale,
                }}
                onPointerDown={onPointerDown('move')}
              >
                {HANDLES.map(({ h, className }) => (
                  <span
                    key={h}
                    role="presentation"
                    onPointerDown={onPointerDown(h)}
                    className={cn(
                      'absolute size-3 rounded-sm border-2 border-primary bg-background',
                      className,
                    )}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex size-full items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="mr-2 size-4 animate-spin" />
              正在识别图框和标题栏…
            </div>
          )}
        </div>
      </div>

      <aside className="flex w-84 shrink-0 flex-col border-l bg-background">
        <div className="space-y-4 overflow-y-auto p-4">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Crop className="size-4" />
              裁切图纸
            </h2>
            <p className="text-xs text-muted-foreground">
              歪拍/竖排户型图可先旋转 90° 摆正，再拖动边框微调。
            </p>
          </div>
          <Field label="图纸名称" inputID="sheet-name">
            <TextInput
              label={'例如：一层开关布置图'}
              isLabelHidden
              id="sheet-name"
              value={name}
              onChange={(v) => setName(v)}
              placeholder="例如：一层开关布置图"
            />
          </Field>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">旋转摆正</span>
              <span
                data-slot="crop-rotation-angle"
                className={cn(
                  'tabular-nums',
                  turns === 0 ? 'text-muted-foreground' : 'font-medium text-primary',
                )}
              >
                {rotationLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="sm"
                data-slot="crop-rotate-ccw"
                isDisabled={!sourceBitmap || busy}
                onClick={() => rotate(-1)}
                tooltip="逆时针旋转 90°（快捷键 [ 或 Q）"
                icon={<RotateCcw />}
                label="向左转 90°"
              />
              <Button
                variant="secondary"
                size="sm"
                data-slot="crop-rotate-cw"
                isDisabled={!sourceBitmap || busy}
                onClick={() => rotate(1)}
                tooltip="顺时针旋转 90°（快捷键 ] 或 E）"
                icon={<RotateCw />}
                label="向右转 90°"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              size="sm"
              isDisabled={!auto}
              onClick={() => auto && setCrop(auto)}
              icon={<ScanSearch />}
              label="自动识别"
            />
            <Button
              variant="secondary"
              size="sm"
              isDisabled={!rotatedCanvas}
              onClick={() =>
                rotatedCanvas &&
                setCrop({ x: 0, y: 0, width: rotatedCanvas.width, height: rotatedCanvas.height })
              }
              icon={<Maximize />}
              label="整张图"
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span>自适应图纸预览</span>
              <span>{sheetDims.orientation === 'portrait' ? '竖版画幅' : '横版画幅'}</span>
            </div>
            <div className="flex justify-center rounded-md border bg-muted/30 p-2">
              <canvas
                ref={preview}
                className="max-h-44 max-w-full rounded-sm bg-background shadow-xs"
                style={{ aspectRatio: `${sheetDims.sceneWidth} / ${sheetDims.sceneHeight}` }}
              />
            </div>
          </div>
          {rotatedCanvas && crop ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              <dt className="text-muted-foreground">当前方向</dt>
              <dd data-slot="crop-current-size" className="tabular-nums">
                {rotatedCanvas.width} × {rotatedCanvas.height}
                {rotationShort ? `（${rotationShort}）` : ''}
              </dd>
              <dt className="text-muted-foreground">裁切</dt>
              <dd className="tabular-nums">
                {crop.width} × {crop.height}（{ratio}:1）
              </dd>
              <dt className="text-muted-foreground">输出</dt>
              <dd data-slot="crop-output-size" className="tabular-nums">
                {sheetDims.pixelWidth} × {sheetDims.pixelHeight} JPEG
                {sheetDims.orientation === 'portrait' ? '（竖幅）' : ''}
              </dd>
            </dl>
          ) : null}
          {busy ? (
            <div
              data-slot="crop-upload-progress"
              role="status"
              aria-live="polite"
              className="space-y-1.5 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2.5 text-xs text-foreground"
            >
              <div className="flex items-center justify-between gap-2 font-medium">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                  <span>正在压缩并上传图纸…</span>
                </span>
                <span className="tabular-nums text-muted-foreground">{uploadElapsedSec}s</span>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-primary/15">
                <div className="h-full w-2/3 animate-pulse rounded-full bg-primary" />
              </div>
              {uploadElapsedSec >= 8 ? (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  上传耗时较长，如已开启本机系统代理，建议检查代理分流规则或关闭代理后重试。
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="mt-auto flex gap-2 border-t p-4">
          <Button
            variant="secondary"
            className="flex-1"
            isDisabled={busy}
            onClick={onCancel}
            label="取消"
          />
          <Button
            className="flex-1"
            data-slot="crop-confirm-button"
            isDisabled={!crop || busy}
            isLoading={busy}
            onClick={() => void confirm()}
            label={busy ? '上传中…' : '确认并添加'}
          />
        </div>
      </aside>
    </dialog>
  )
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { ArrowLeft, Download, RotateCcw, Upload } from 'lucide-react'
import { Button } from '@astryxdesign/core/Button'
import { Grid } from '@astryxdesign/core/Grid'
import { VStack } from '@astryxdesign/core/Stack'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useToast } from '@astryxdesign/core/Toast'

import { BusinessCard } from '@/components/business-card'
import type { Card3DHandle } from '@/components/card-3d'
import { PageHeader } from '@/components/page-header'
import { ScaledFrame } from '@/components/scaled-frame'
import {
  CARD_DPI,
  CARD_EXPORT_SCALE,
  CARD_FIELDS,
  CARD_H,
  CARD_MM,
  CARD_SIDES,
  CARD_TITLE_PRESETS,
  CARD_VARIANTS,
  CARD_W,
  DEFAULT_CARD_FINISH,
  cardFileName,
  cardPalette,
  type CardField,
  type CardFinish,
  type CardImages,
  type CardInfo,
  type CardSide,
  type CardVariant,
} from '@/lib/business-card'
import { readCardUpload, renderCardPng, renderCardTexture, snapshotCard } from '@/lib/card-export'
import { downloadBlob } from '@/lib/export-pdf'
import { cn } from '@/lib/utils'
import { zipFiles } from '@/lib/zip'

const Card3D = dynamic(() => import('@/components/card-3d').then((module) => module.Card3D), {
  ssr: false,
})
const sideLabel = { front: '正面', back: '背面' }
const imageFields = [
  ['logo', '公司 Logo'],
  ['avatar', '个人头像'],
  ['wechatQr', '微信二维码'],
] as const
const selectClass =
  'h-9 min-w-0 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground shadow-2xs transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring'

type View = 'flat' | '3d' | 'phone'

export function CardStudio({
  defaultInfo,
  defaultName,
}: {
  defaultInfo: CardInfo
  defaultName: string
}) {
  const initial = { ...defaultInfo, name: defaultInfo.name || defaultName }
  const initialImages = { logo: defaultInfo.logo, avatar: '', wechatQr: defaultInfo.wechatQr }
  const [info, setInfo] = useState(initial)
  const [images, setImages] = useState<CardImages>(initialImages)
  const [hidden, setHidden] = useState<Partial<Record<CardField, boolean>>>({})
  const [finish, setFinish] = useState(DEFAULT_CARD_FINISH)
  const [variant, setVariant] = useState<CardVariant>(CARD_VARIANTS[0])
  const [extraTemplates, setExtraTemplates] = useState<CardVariant['key'][]>([])
  const [view, setView] = useState<View>('flat')
  const [side, setSide] = useState<CardSide>('front')
  const [exporting, setExporting] = useState<CardSide | 'zip' | null>(null)
  const [uploadError, setUploadError] = useState('')
  const [textures, setTextures] = useState<{ front: string; back: string } | null>(null)
  const [textureBusy, setTextureBusy] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [spinning, setSpinning] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(false)
  const uploadEpoch = useRef({ logo: 0, avatar: 0, wechatQr: 0 })
  const exportStage = useRef<HTMLElement>(null)
  const front = useRef<HTMLElement>(null)
  const back = useRef<HTMLElement>(null)
  const three = useRef<Card3DHandle>(null)
  const toast = useToast()
  const onWebglError = useCallback(() => setPreviewError('此设备无法开启 3D，已显示平面预览。'), [])

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduceMotion(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (view !== '3d') return
    let cancelled = false
    setTextureBusy(true)
    setPreviewError('')
    const timer = window.setTimeout(async () => {
      try {
        const capture = await snapshotCard([front.current!, back.current!])
        try {
          if (cancelled) return
          const [frontSrc, backSrc] = await Promise.all(capture.nodes.map(renderCardTexture))
          if (!cancelled) setTextures({ front: frontSrc!, back: backSrc! })
        } finally {
          capture.dispose()
        }
      } catch (error) {
        if (!cancelled) setPreviewError(error instanceof Error ? error.message : '无法生成 3D 贴图')
      } finally {
        if (!cancelled) setTextureBusy(false)
      }
    }, 150)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [view, info, hidden, images, variant, finish])

  const selectView = (next: View) => {
    if (next === view) return
    setTextures(null)
    setPreviewError('')
    setView(next)
  }
  const setField = (key: CardField, value: string) =>
    setInfo((current) => ({ ...current, [key]: value }))
  const setFinishValue = <K extends keyof CardFinish>(key: K, value: CardFinish[K]) =>
    setFinish((current) => ({ ...current, [key]: value }))

  async function upload(key: keyof CardImages, file: File) {
    const epoch = ++uploadEpoch.current[key]
    setUploadError('')
    try {
      const src = await readCardUpload(file)
      if (epoch === uploadEpoch.current[key]) setImages((current) => ({ ...current, [key]: src }))
    } catch (error) {
      if (epoch === uploadEpoch.current[key]) {
        setUploadError(error instanceof Error ? error.message : '图片上传失败')
      }
    }
  }

  function reset() {
    for (const [key] of imageFields) uploadEpoch.current[key]++
    setInfo(initial)
    setImages(initialImages)
    setHidden({})
    setFinish(DEFAULT_CARD_FINISH)
    setVariant(CARD_VARIANTS[0])
    setExtraTemplates([])
    setPreviewError('')
    setUploadError('')
    setSide('front')
    setSpinning(false)
    selectView('flat')
  }

  async function exportCard(target: CardSide | 'zip') {
    if (exporting) return
    setExporting(target)
    const selections =
      target === 'zip'
        ? [
            variant,
            ...CARD_VARIANTS.filter(
              (item) => item.key !== variant.key && extraTemplates.includes(item.key),
            ),
          ]
        : [variant]
    const sides = target === 'zip' ? CARD_SIDES : [target]
    const entries = selections.flatMap((item) =>
      sides.map((face) => ({
        name: cardFileName(item, face),
        node: exportStage.current?.querySelector<HTMLElement>(
          `[data-card-template="${item.key}"][data-card-side="${face}"]`,
        ),
      })),
    )
    try {
      const nodes = entries.map(({ node }) => {
        if (!node) throw new Error('名片画布尚未就绪，请重试')
        return node
      })
      const capture = await snapshotCard(nodes)
      try {
        const files = []
        for (const [index, entry] of entries.entries()) {
          files.push({ name: entry.name, data: await renderCardPng(capture.nodes[index]!) })
        }
        if (target === 'zip') {
          const label = selections.length === 1 ? variant.name : `${selections.length}套`
          downloadBlob(zipFiles(files), `繁梦空间-名片-${label}.zip`)
        } else {
          downloadBlob(
            new Blob([files[0]!.data as BlobPart], { type: 'image/png' }),
            files[0]!.name,
          )
        }
        toast({
          body:
            target === 'zip' ? `已打包 ${files.length} 张 PNG` : `${sideLabel[target]} PNG 已导出`,
        })
      } finally {
        capture.dispose()
      }
    } catch (error) {
      toast({ body: error instanceof Error ? error.message : '导出失败，请重试', type: 'error' })
    } finally {
      setExporting(null)
    }
  }

  const card = (face: CardSide) => (
    <BusinessCard
      variant={variant}
      side={face}
      info={info}
      images={images}
      hidden={hidden}
      finish={finish}
    />
  )
  const preview = (face: CardSide) => (
    <ScaledFrame
      width={CARD_W}
      height={CARD_H}
      label={`${variant.name} · ${sideLabel[face]}`}
      className="bg-card shadow-lg"
    >
      {card(face)}
    </ScaledFrame>
  )

  return (
    <section className="@container mx-auto w-full max-w-6xl min-w-0 pb-10">
      <VStack gap={5} width="100%">
        <div className="flex w-full flex-col gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 w-fit text-muted-foreground hover:text-foreground"
            href="/capabilities/tools"
            icon={<ArrowLeft />}
            label="返回全部工具"
          />
          <PageHeader
            title="名片工作室"
            description={`${CARD_MM.w} × ${CARD_MM.h} mm · ${CARD_W * CARD_EXPORT_SCALE} × ${CARD_H * CARD_EXPORT_SCALE} px · ${CARD_DPI} dpi`}
            actions={
              <Button
                variant="ghost"
                size="sm"
                onClick={reset}
                icon={<RotateCcw />}
                label="恢复默认"
              />
            }
          />
        </div>

        <section className="grid w-full min-w-0 grid-cols-1 items-start gap-5 @2xl:grid-cols-[minmax(16rem,0.82fr)_minmax(0,1.18fr)]">
          <aside
            id="card-preview"
            aria-label="实时预览"
            className="order-first min-w-0 scroll-mt-6 overflow-hidden rounded-xl bg-card shadow-2xs ring-1 ring-border @2xl:sticky @2xl:top-4 @2xl:order-last"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3 sm:p-4">
              <h2 className="text-sm font-semibold">实时预览</h2>
              <SegmentedControl
                label="预览方式"
                value={view}
                onChange={(value) => selectView(value as View)}
                size="sm"
                layout="hug"
              >
                <SegmentedControlItem value="flat" label="平面" />
                <SegmentedControlItem value="3d" label="3D" />
                <SegmentedControlItem value="phone" label="手机" />
              </SegmentedControl>
            </header>

            <section className="bg-muted/55 p-3 sm:p-5" data-preview-mode={view}>
              {previewError ? (
                <p role="status" className="mb-3 text-sm text-foreground">
                  {previewError}
                </p>
              ) : null}
              {view === '3d' && !previewError ? (
                <VStack gap={3} width="100%">
                  <section
                    className="relative aspect-[4/3] w-full"
                    data-testid="card-3d-wrap"
                    aria-busy={textureBusy}
                  >
                    {textures ? (
                      <Card3D
                        ref={three}
                        className="h-full"
                        spinning={spinning && !reduceMotion}
                        onSpinningChange={setSpinning}
                        reduceMotion={reduceMotion}
                        frontSrc={textures.front}
                        backSrc={textures.back}
                        edgeColor={cardPalette(variant, 'front', finish).base}
                        onError={onWebglError}
                      />
                    ) : (
                      <section className="mx-auto flex h-full w-full items-center justify-center">
                        {preview(side)}
                      </section>
                    )}
                    {textureBusy ? (
                      <p
                        role="status"
                        className="absolute bottom-0 left-0 text-xs text-muted-foreground"
                      >
                        正在更新贴图…
                      </p>
                    ) : null}
                  </section>
                  <section className="flex w-full flex-wrap items-center justify-center gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      label="正面"
                      isDisabled={!textures}
                      onClick={() => three.current?.flipTo('front')}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      label="背面"
                      isDisabled={!textures}
                      onClick={() => three.current?.flipTo('back')}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      label="复位视角"
                      isDisabled={!textures}
                      onClick={() => three.current?.reset()}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      label={spinning && !reduceMotion ? '暂停旋转' : '自动旋转'}
                      isDisabled={reduceMotion || !textures}
                      onClick={() => setSpinning(!spinning)}
                    />
                  </section>
                </VStack>
              ) : (
                <VStack gap={3} width="100%">
                  {view === 'phone' ? (
                    <section
                      aria-label="手机名片夹效果"
                      className="mx-auto w-full max-w-64 rounded-3xl border-4 border-foreground/75 bg-background p-3 shadow-lg"
                    >
                      <header className="mb-4 flex items-center justify-between border-b border-border pb-3 text-sm font-semibold">
                        名片夹
                        <p className="text-xs font-normal text-muted-foreground">
                          {sideLabel[side]}
                        </p>
                      </header>
                      {preview(side)}
                      <footer className="min-h-16 py-4">
                        {!hidden.name && info.name ? (
                          <p className="wrap-anywhere text-sm font-medium">{info.name}</p>
                        ) : null}
                        {!hidden.company && info.company ? (
                          <p className="wrap-anywhere text-xs text-muted-foreground">
                            {info.company}
                          </p>
                        ) : null}
                      </footer>
                    </section>
                  ) : (
                    preview(side)
                  )}
                  <SegmentedControl
                    label="卡面"
                    value={side}
                    onChange={(value) => setSide(value as CardSide)}
                    size="sm"
                    layout="hug"
                  >
                    <SegmentedControlItem value="front" label="正面" />
                    <SegmentedControlItem value="back" label="背面" />
                  </SegmentedControl>
                </VStack>
              )}
            </section>

            <footer className="flex flex-wrap items-center gap-2 border-t border-border p-3 sm:p-4">
              <Button
                size="sm"
                variant="secondary"
                label="正面 PNG"
                isDisabled={exporting !== null}
                isLoading={exporting === 'front'}
                onClick={() => void exportCard('front')}
              />
              <Button
                size="sm"
                variant="secondary"
                label="背面 PNG"
                isDisabled={exporting !== null}
                isLoading={exporting === 'back'}
                onClick={() => void exportCard('back')}
              />
              <Button
                size="sm"
                variant="primary"
                icon={<Download />}
                label="双面 ZIP"
                isDisabled={exporting !== null}
                isLoading={exporting === 'zip'}
                onClick={() => void exportCard('zip')}
              />
              <details className="w-full text-xs text-muted-foreground">
                <summary className="w-fit cursor-pointer py-1">同时打包其他模板</summary>
                <section className="flex flex-wrap gap-3 pt-2" aria-label="ZIP 额外模板">
                  {CARD_VARIANTS.filter((item) => item.key !== variant.key).map((item) => (
                    <label key={item.key} className="flex cursor-pointer items-center gap-1">
                      <input
                        type="checkbox"
                        checked={extraTemplates.includes(item.key)}
                        onChange={(event) => {
                          const checked = event.target.checked
                          setExtraTemplates((current) =>
                            checked
                              ? [...current, item.key]
                              : current.filter((key) => key !== item.key),
                          )
                        }}
                      />{' '}
                      {item.name}
                    </label>
                  ))}
                </section>
              </details>
            </footer>
          </aside>

          <section
            aria-label="名片编辑"
            className="min-w-0 space-y-5 rounded-xl bg-card p-4 shadow-2xs ring-1 ring-border sm:p-5"
          >
            <fieldset className="min-w-0">
              <legend className="mb-3 text-sm font-semibold">模板</legend>
              <Grid columns={3} gap={2}>
                {CARD_VARIANTS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={variant.key === item.key}
                    onClick={() => setVariant(item)}
                    className={cn(
                      'min-w-0 rounded-md border p-1.5 text-left text-xs focus-visible:outline-2 focus-visible:outline-ring',
                      variant.key === item.key
                        ? 'border-foreground bg-muted'
                        : 'border-border hover:bg-muted/55',
                    )}
                  >
                    <ScaledFrame width={CARD_W} height={CARD_H} className="mb-1.5 rounded-sm">
                      <BusinessCard
                        variant={item}
                        side="front"
                        info={initial}
                        images={initialImages}
                        hidden={{}}
                        finish={DEFAULT_CARD_FINISH}
                      />
                    </ScaledFrame>
                    {item.name}
                  </button>
                ))}
              </Grid>
            </fieldset>

            <fieldset className="min-w-0 space-y-3 border-t border-border/70 pt-4">
              <legend className="sr-only">外观</legend>
              <h2 className="text-sm font-semibold">外观</h2>
              <Grid columns={2} gap={2}>
                {(
                  [
                    ['color', '主色', variant.front.base],
                    ['accent', '强调色', variant.front.accent],
                  ] as const
                ).map(([key, label, fallback]) => (
                  <label
                    key={key}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-2.5 py-1.5 text-xs shadow-2xs"
                  >
                    <span className="font-medium text-fg-secondary">{label}</span>
                    <input
                      type="color"
                      value={finish[key] || fallback}
                      onChange={(event) => setFinishValue(key, event.target.value)}
                      className="h-7 w-9 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-ring"
                    />
                  </label>
                ))}
              </Grid>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="space-y-1 text-xs font-medium text-fg-secondary">
                  背景材质
                  <select
                    className={selectClass}
                    aria-label="背景材质"
                    value={finish.material}
                    onChange={(event) =>
                      setFinishValue('material', event.target.value as CardFinish['material'])
                    }
                  >
                    <option value="template">模板默认</option>
                    <option value="matte">哑面</option>
                    <option value="grain">细纹</option>
                    <option value="satin">缎面</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-fg-secondary">
                  排版密度
                  <select
                    className={selectClass}
                    aria-label="排版密度"
                    value={finish.density}
                    onChange={(event) =>
                      setFinishValue('density', event.target.value as CardFinish['density'])
                    }
                  >
                    <option value="airy">舒展</option>
                    <option value="compact">紧凑</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs font-medium text-fg-secondary">
                  边缘
                  <select
                    className={selectClass}
                    aria-label="边缘"
                    value={finish.edge}
                    onChange={(event) =>
                      setFinishValue('edge', event.target.value as CardFinish['edge'])
                    }
                  >
                    <option value="square">直角</option>
                    <option value="rounded">圆角</option>
                    <option value="framed">细边框</option>
                  </select>
                </label>
              </div>
            </fieldset>

            <fieldset className="min-w-0 border-t border-border pt-4">
              <legend className="sr-only">图片</legend>
              <h2 className="mb-3 text-sm font-semibold">图片</h2>
              <ul className="space-y-2">
                {imageFields.map(([key, label]) => (
                  <li key={key} className="flex flex-wrap items-center gap-2 text-xs">
                    <p className="mr-auto">{label}</p>
                    {images[key] ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        label={`移除${label}`}
                        onClick={() => {
                          uploadEpoch.current[key]++
                          setImages((current) => ({ ...current, [key]: '' }))
                        }}
                      />
                    ) : null}
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-2 py-1.5 hover:bg-muted focus-within:outline-2 focus-within:outline-ring">
                      <Upload aria-hidden className="size-3" /> {images[key] ? '替换' : '上传'}
                      <input
                        type="file"
                        aria-label={`上传${label}`}
                        className="sr-only"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(event) => {
                          const file = event.target.files?.[0]
                          if (file) void upload(key, file)
                          event.target.value = ''
                        }}
                      />
                    </label>
                  </li>
                ))}
              </ul>
              {uploadError ? (
                <p role="alert" className="mt-2 text-xs text-destructive-strong">
                  {uploadError}
                </p>
              ) : null}
            </fieldset>

            <fieldset className="min-w-0 border-t border-border pt-4">
              <legend className="sr-only">名片信息</legend>
              <header className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">名片信息</h2>
                <a
                  className="text-xs underline-offset-4 hover:underline @2xl:hidden"
                  href="#card-preview"
                >
                  查看预览
                </a>
              </header>
              <VStack gap={3} width="100%">
                {CARD_FIELDS.map(({ key, label, maxLength }) => (
                  <section key={key} className="w-full min-w-0 space-y-1">
                    <header className="flex items-center justify-between gap-3 text-xs">
                      <label htmlFor={`card-${key}`}>{label}</label>
                      <label className="flex cursor-pointer items-center gap-1 text-muted-foreground">
                        <input
                          type="checkbox"
                          aria-label={`显示${label}`}
                          checked={!hidden[key]}
                          onChange={(event) =>
                            setHidden((current) => ({ ...current, [key]: !event.target.checked }))
                          }
                          className="size-4 accent-primary"
                        />{' '}
                        显示
                      </label>
                    </header>
                    <input
                      id={`card-${key}`}
                      value={info[key]}
                      maxLength={maxLength}
                      onChange={(event) => setField(key, event.target.value)}
                      className={selectClass}
                    />
                    {key === 'title' ? (
                      <select
                        aria-label="职位预设"
                        className={selectClass}
                        value={CARD_TITLE_PRESETS.includes(info.title) ? info.title : ''}
                        onChange={(event) => {
                          if (event.target.value) setField('title', event.target.value)
                        }}
                      >
                        <option value="">职位预设</option>
                        {CARD_TITLE_PRESETS.map((title) => (
                          <option key={title} value={title}>
                            {title}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </section>
                ))}
              </VStack>
            </fieldset>
          </section>
        </section>
      </VStack>

      <section
        data-card-export-stage
        ref={exportStage}
        aria-hidden="true"
        inert
        className="pointer-events-none fixed top-0 right-full"
      >
        <BusinessCard
          variant={variant}
          side="front"
          info={info}
          images={images}
          hidden={hidden}
          finish={finish}
          canvasRef={front}
        />
        <BusinessCard
          variant={variant}
          side="back"
          info={info}
          images={images}
          hidden={hidden}
          finish={finish}
          canvasRef={back}
        />
        {CARD_VARIANTS.filter(
          (item) => item.key !== variant.key && extraTemplates.includes(item.key),
        ).flatMap((item) =>
          CARD_SIDES.map((face) => (
            <BusinessCard
              key={`${item.key}-${face}`}
              variant={item}
              side={face}
              info={info}
              images={images}
              hidden={hidden}
              finish={finish}
            />
          )),
        )}
      </section>
    </section>
  )
}

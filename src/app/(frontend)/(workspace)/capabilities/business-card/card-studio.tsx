'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import dynamic from 'next/dynamic'
import { ArrowLeft, ChevronDown, Download, ImagePlus, RotateCcw, Upload } from 'lucide-react'
import { Button } from '@astryxdesign/core/Button'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { useToast } from '@astryxdesign/core/Toast'

import { BusinessCard } from '@/components/business-card'
import type { Card3DHandle } from '@/components/card-3d'
import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { ScaledFrame } from '@/components/scaled-frame'
import {
  CARD_DPI,
  CARD_FIELDS,
  CARD_H,
  CARD_LAYOUTS,
  CARD_MM,
  CARD_SIDES,
  CARD_TITLE_PRESETS,
  CARD_TONES,
  CARD_W,
  DEFAULT_CARD_FINISH,
  cardFileName,
  cardPalette,
  type CardField,
  type CardFinish,
  type CardHidden,
  type CardImages,
  type CardInfo,
  type CardLayout,
  type CardSide,
  type CardTone,
} from '@/lib/business-card'
import { readCardUpload, renderCardPng, renderCardTexture, snapshotCard } from '@/lib/card-export'
import { downloadBlob } from '@/lib/export-pdf'
import { cn } from '@/lib/utils'
import { zipFiles } from '@/lib/zip'

const Card3D = dynamic(() => import('@/components/card-3d').then((module) => module.Card3D), {
  ssr: false,
})

const sideLabel = { front: '正面', back: '背面' } as const

const imageFields = [
  ['logo', '公司 Logo'],
  ['avatar', '个人头像'],
  ['wechatQr', '微信二维码'],
] as const

const selectClass =
  'h-8 min-w-0 w-full appearance-none rounded-md border border-input bg-background pr-6 pl-2 text-xs font-normal text-foreground transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring'

const fieldClass =
  'h-8 min-w-0 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground shadow-2xs transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-ring'

type View = 'flat' | '3d' | 'phone'
type Face = CardSide | 'both'
type Panel = 'design' | 'content' | 'assets'

const FACES = [
  { value: 'front', label: '正面' },
  { value: 'back', label: '背面' },
  { value: 'both', label: '双面' },
] as const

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
  const [hidden, setHidden] = useState<CardHidden>({})
  const [finish, setFinish] = useState<CardFinish>(DEFAULT_CARD_FINISH)
  const [layout, setLayout] = useState<CardLayout>(CARD_LAYOUTS[0])
  const [tone, setTone] = useState<CardTone>(CARD_TONES[0])
  const [extraLayouts, setExtraLayouts] = useState<CardLayout['key'][]>([])
  const [view, setView] = useState<View>('flat')
  const [face, setFace] = useState<Face>('front')
  const [panel, setPanel] = useState<Panel>('design')
  const [exporting, setExporting] = useState<CardSide | 'zip' | null>(null)
  const [uploadError, setUploadError] = useState('')
  const [textures, setTextures] = useState<{ front: string; back: string } | null>(null)
  const [textureBusy, setTextureBusy] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [spinning, setSpinning] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(false)
  const [mounted, setMounted] = useState(false)
  const uploadEpoch = useRef({ logo: 0, avatar: 0, wechatQr: 0 })
  const exportStage = useRef<HTMLElement>(null)
  const front = useRef<HTMLElement>(null)
  const back = useRef<HTMLElement>(null)
  const three = useRef<Card3DHandle>(null)
  const toast = useToast()
  const onWebglError = useCallback(() => setPreviewError('此设备无法开启 3D，已显示平面预览。'), [])

  useEffect(() => setMounted(true), [])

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
  }, [view, info, hidden, images, layout, tone, finish])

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
  const toggleField = (key: CardField | keyof CardImages) =>
    setHidden((current) => ({ ...current, [key]: !current[key] }))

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
    setLayout(CARD_LAYOUTS[0])
    setTone(CARD_TONES[0])
    setExtraLayouts([])
    setPreviewError('')
    setUploadError('')
    setFace('front')
    setSpinning(false)
    selectView('flat')
  }

  async function exportCard(target: CardSide | 'zip') {
    if (exporting) return
    setExporting(target)
    const selections =
      target === 'zip'
        ? [
            layout,
            ...CARD_LAYOUTS.filter(
              (item) => item.key !== layout.key && extraLayouts.includes(item.key),
            ),
          ]
        : [layout]
    const sides = target === 'zip' ? CARD_SIDES : [target]
    const entries = selections.flatMap((item) =>
      sides.map((side) => ({
        name: cardFileName(item, side),
        node: exportStage.current?.querySelector<HTMLElement>(
          `[data-card-layout="${item.key}"][data-card-side="${side}"]`,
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
          const label = selections.length === 1 ? layout.name : `${selections.length}套`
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

  const card = (side: CardSide, useLayout: CardLayout = layout, useTone: CardTone = tone) => (
    <BusinessCard
      layout={useLayout}
      tone={useTone}
      side={side}
      info={info}
      images={images}
      hidden={hidden}
      finish={finish}
    />
  )
  const preview = (side: CardSide, label?: string) => (
    <ScaledFrame
      width={CARD_W}
      height={CARD_H}
      label={label ?? `${layout.name} · ${sideLabel[side]}`}
      className="bg-card shadow-lg ring-1 ring-black/5"
    >
      {card(side)}
    </ScaledFrame>
  )
  const soloSide: CardSide = face === 'back' ? 'back' : 'front'

  return (
    <section data-card-studio="" className={cn(WORKBENCH_PAGE_CLASS, 'min-w-0 pb-10')}>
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
          title="名片"
          description={`${layout.name} · ${tone.name} · ${CARD_MM.w}×${CARD_MM.h}mm`}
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

      {/* 主舞台在左、编辑栏在右：视觉重心给预览，编辑区收在 24rem 内不抢戏。 */}
      <section className="mt-5 grid w-full min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(21rem,24rem)]">
        <section
          aria-label="名片预览舞台"
          data-card-stage
          className="order-first min-w-0 overflow-hidden rounded-xl bg-card shadow-2xs ring-1 ring-border"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2.5 sm:px-4">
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
            {view === 'flat' ? (
              <SegmentedControl
                label="卡面"
                value={face}
                onChange={(value) => setFace(value as Face)}
                size="sm"
                layout="hug"
              >
                {FACES.map((item) => (
                  <SegmentedControlItem key={item.value} value={item.value} label={item.label} />
                ))}
              </SegmentedControl>
            ) : (
              <SegmentedControl
                label="卡面"
                value={soloSide}
                onChange={(value) => setFace(value as Face)}
                size="sm"
                layout="hug"
              >
                <SegmentedControlItem value="front" label="正面" />
                <SegmentedControlItem value="back" label="背面" />
              </SegmentedControl>
            )}
          </header>

          <section className="bg-muted/55 px-3 py-4 sm:px-6 sm:py-6" data-preview-mode={view}>
            {previewError ? (
              <p role="status" className="mb-3 text-sm text-foreground">
                {previewError}
              </p>
            ) : null}
            {view === '3d' && !previewError ? (
              <section className="flex flex-col gap-3">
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
                      edgeColor={cardPalette(tone, 'front', finish).base}
                      onError={onWebglError}
                    />
                  ) : (
                    <section className="mx-auto flex h-full w-full items-center justify-center">
                      {preview(soloSide)}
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
              </section>
            ) : view === 'phone' ? (
              <section
                aria-label="手机名片夹效果"
                className="mx-auto w-full max-w-64 rounded-3xl border-4 border-foreground/75 bg-background p-3 shadow-lg"
              >
                <header className="mb-4 flex items-center justify-between border-b border-border pb-3 text-sm font-semibold">
                  名片夹
                  <p className="text-xs font-normal text-muted-foreground">{sideLabel[soloSide]}</p>
                </header>
                {preview(soloSide)}
                <footer className="min-h-16 py-4">
                  {!hidden.name && info.name ? (
                    <p className="wrap-anywhere text-sm font-medium">{info.name}</p>
                  ) : null}
                  {!hidden.company && info.company ? (
                    <p className="wrap-anywhere text-xs text-muted-foreground">{info.company}</p>
                  ) : null}
                </footer>
              </section>
            ) : face === 'both' ? (
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {CARD_SIDES.map((side) => (
                  <figure key={side} className="min-w-0 space-y-1.5">
                    {preview(side)}
                    <figcaption className="text-center text-[11px] tracking-wide text-muted-foreground">
                      {sideLabel[side]}
                    </figcaption>
                  </figure>
                ))}
              </section>
            ) : (
              preview(face)
            )}
          </section>

          <footer
            data-card-export-actions=""
            className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2.5 sm:px-4"
          >
            <Button
              size="sm"
              variant="secondary"
              data-card-export="front"
              icon={<ImagePlus />}
              label="正面 PNG"
              isDisabled={exporting !== null}
              isLoading={exporting === 'front'}
              onClick={() => void exportCard('front')}
            />
            <Button
              size="sm"
              variant="secondary"
              data-card-export="back"
              label="背面 PNG"
              isDisabled={exporting !== null}
              isLoading={exporting === 'back'}
              onClick={() => void exportCard('back')}
            />
            <Button
              size="sm"
              variant="primary"
              data-card-export="zip"
              icon={<Download />}
              label="双面 ZIP"
              isDisabled={exporting !== null}
              isLoading={exporting === 'zip'}
              onClick={() => void exportCard('zip')}
            />
            <p className="ml-auto text-[11px] text-muted-foreground">
              {CARD_DPI} dpi · 4 套色系 · {CARD_LAYOUTS.length} 套版面
            </p>
          </footer>
        </section>

        <section
          aria-label="名片编辑"
          className="min-w-0 rounded-xl bg-card shadow-2xs ring-1 ring-border"
        >
          <TabList
            role="tablist"
            value={panel}
            onChange={(value: string) => setPanel(value as Panel)}
            layout="fill"
            aria-label="编辑分区"
            className="rounded-t-xl border-b border-border p-1.5"
          >
            <Tab value="design" panelId="card-panel-design" label="版面与风格" />
            <Tab value="content" panelId="card-panel-content" label="名片内容" />
            <Tab value="assets" panelId="card-panel-assets" label="素材与导出" />
          </TabList>

          <div className="p-3 sm:p-4">
            {panel === 'design' ? (
              <section id="card-panel-design" role="tabpanel" className="space-y-4">
                <fieldset className="min-w-0">
                  <legend className="mb-2 flex w-full items-baseline justify-between gap-2 text-xs font-semibold">
                    版面布局
                    <span className="font-normal text-muted-foreground">
                      {CARD_LAYOUTS.length} 套 · 正反面独立排版
                    </span>
                  </legend>
                  <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {CARD_LAYOUTS.map((item) => {
                      const active = layout.key === item.key
                      return (
                        <li key={item.key} className="min-w-0">
                          <button
                            type="button"
                            data-card-layout-pick={item.key}
                            aria-pressed={active}
                            aria-label={`${item.name}：${item.summary}`}
                            onClick={() => setLayout(item)}
                            className={cn(
                              'w-full min-w-0 rounded-md border p-1 pb-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                              active
                                ? 'border-foreground bg-muted'
                                : 'border-border hover:bg-muted/55',
                            )}
                          >
                            <ScaledFrame width={CARD_W} height={CARD_H} className="rounded-[3px]">
                              {card('front', item, tone)}
                            </ScaledFrame>
                            <span
                              className={cn(
                                'mt-0.5 block truncate px-0.5 text-[10px] leading-tight',
                                active ? 'font-semibold' : 'text-fg-secondary',
                              )}
                            >
                              {item.name}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                    <span className="text-fg-secondary">正面</span> {layout.front}
                    <br />
                    <span className="text-fg-secondary">背面</span> {layout.back}
                  </p>
                </fieldset>

                <fieldset className="min-w-0 border-t border-border/70 pt-3">
                  <legend className="mb-2 flex w-full items-baseline justify-between gap-2 text-xs font-semibold">
                    色系
                    <span className="font-normal text-muted-foreground">
                      {CARD_TONES.length} 套
                    </span>
                  </legend>
                  <ul className="flex flex-wrap items-center gap-2">
                    {CARD_TONES.map((item) => {
                      const active = tone.key === item.key
                      return (
                        <li key={item.key}>
                          <button
                            type="button"
                            aria-pressed={active}
                            aria-label={`色系：${item.name}`}
                            title={item.name}
                            onClick={() => {
                              setTone(item)
                              setFinishValue('color', '')
                            }}
                            className={cn(
                              'size-7 rounded-full ring-offset-2 ring-offset-card transition-shadow focus-visible:outline-2 focus-visible:outline-ring',
                              active ? 'ring-2 ring-foreground' : 'ring-1 ring-border',
                            )}
                            style={{ backgroundColor: item.swatch }}
                          >
                            <span className="sr-only">{item.name}</span>
                          </button>
                        </li>
                      )
                    })}
                    <li className="ml-auto text-[11px] text-muted-foreground">{tone.name}</li>
                  </ul>
                </fieldset>

                <fieldset className="min-w-0 space-y-2 border-t border-border/70 pt-3">
                  <legend className="sr-only">印刷质感</legend>
                  <section className="grid grid-cols-3 gap-2">
                    <label className="space-y-1 text-[11px] font-medium text-fg-secondary">
                      材质
                      <span className="relative block">
                        <select
                          className={selectClass}
                          aria-label="背景材质"
                          value={finish.material}
                          onChange={(event) =>
                            setFinishValue('material', event.target.value as CardFinish['material'])
                          }
                        >
                          <option value="template">版面默认</option>
                          <option value="matte">哑面</option>
                          <option value="grain">细纹</option>
                          <option value="satin">缎面</option>
                        </select>
                        <ChevronDown
                          className="pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                      </span>
                    </label>
                    <label className="space-y-1 text-[11px] font-medium text-fg-secondary">
                      密度
                      <span className="relative block">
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
                        <ChevronDown
                          className="pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                      </span>
                    </label>
                    <label className="space-y-1 text-[11px] font-medium text-fg-secondary">
                      边缘
                      <span className="relative block">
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
                        <ChevronDown
                          className="pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                      </span>
                    </label>
                  </section>

                  <details className="rounded-md border border-border/70 px-2 py-1.5">
                    <summary className="cursor-pointer text-[11px] text-muted-foreground">
                      自定义主色 / 强调色
                    </summary>
                    <section className="mt-2 grid grid-cols-2 gap-2">
                      {(
                        [
                          ['color', '主色', tone.front.base],
                          ['accent', '强调色', tone.front.accent],
                        ] as const
                      ).map(([key, label, fallback]) => (
                        <label
                          key={key}
                          className="flex min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-background px-2 py-1 text-[11px] shadow-2xs"
                        >
                          <span className="font-medium text-fg-secondary">{label}</span>
                          <input
                            type="color"
                            value={finish[key] || fallback}
                            onChange={(event) => setFinishValue(key, event.target.value)}
                            className="h-6 w-8 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-ring"
                          />
                        </label>
                      ))}
                    </section>
                  </details>
                </fieldset>
              </section>
            ) : null}

            {panel === 'content' ? (
              <section id="card-panel-content" role="tabpanel" className="space-y-3">
                <ul className="grid grid-cols-2 gap-x-2 gap-y-2.5">
                  {CARD_FIELDS.map(({ key, label, maxLength }) => {
                    const on = !hidden[key]
                    return (
                      <li key={key} className="min-w-0 space-y-1">
                        <span className="flex items-baseline justify-between gap-1">
                          <label
                            htmlFor={`card-${key}`}
                            className={cn(
                              'truncate text-[11px]',
                              on ? 'text-fg-secondary' : 'text-muted-foreground line-through',
                            )}
                          >
                            {label}
                          </label>
                          <button
                            type="button"
                            aria-pressed={on}
                            aria-label={`显示${label}`}
                            onClick={() => toggleField(key)}
                            className={cn(
                              'flex-none rounded-full px-1 text-[10px] leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                              on
                                ? 'bg-primary/12 text-primary font-medium'
                                : 'bg-muted text-muted-foreground',
                            )}
                          >
                            {on ? '显示' : '隐藏'}
                          </button>
                        </span>
                        <input
                          id={`card-${key}`}
                          value={info[key]}
                          maxLength={maxLength}
                          disabled={!on}
                          onChange={(event) => setField(key, event.target.value)}
                          className={cn(fieldClass, !on && 'opacity-55')}
                        />
                      </li>
                    )
                  })}
                </ul>
                <section className="border-t border-border/70 pt-2">
                  <p className="mb-1.5 text-[11px] text-muted-foreground">职位常用</p>
                  <ul className="flex flex-wrap gap-1">
                    {CARD_TITLE_PRESETS.map((title) => (
                      <li key={title}>
                        <button
                          type="button"
                          onClick={() => setField('title', title)}
                          className="rounded-full border border-border px-2 py-0.5 text-[11px] text-fg-secondary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          {title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              </section>
            ) : null}

            {panel === 'assets' ? (
              <section id="card-panel-assets" role="tabpanel" className="space-y-4">
                <fieldset className="min-w-0">
                  <legend className="mb-2 text-xs font-semibold">图片素材</legend>
                  <ul className="space-y-1.5">
                    {imageFields.map(([key, label]) => (
                      <li
                        key={key}
                        className="flex min-w-0 items-center gap-2 rounded-md border border-border/70 px-2 py-1.5 text-[11px]"
                      >
                        <span
                          aria-hidden
                          className="size-6 flex-none rounded-[3px] bg-muted bg-cover bg-center ring-1 ring-border"
                          style={
                            images[key] ? { backgroundImage: `url(${images[key]})` } : undefined
                          }
                        />
                        <p className="mr-auto min-w-0 truncate">
                          {label}
                          <span className="ml-1 text-muted-foreground">
                            {hidden[key] ? '已隐藏' : images[key] ? '已上传' : '未上传'}
                          </span>
                        </p>
                        <button
                          type="button"
                          aria-pressed={!hidden[key]}
                          onClick={() => toggleField(key)}
                          className={cn(
                            'flex-none rounded-full px-1.5 text-[10px] leading-tight transition-colors focus-visible:outline-2 focus-visible:outline-ring',
                            hidden[key]
                              ? 'bg-muted text-muted-foreground'
                              : 'bg-primary/12 text-primary font-medium',
                          )}
                        >
                          {hidden[key] ? '已隐藏' : '显示'}
                        </button>
                        {images[key] ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            label="移除"
                            onClick={() => {
                              uploadEpoch.current[key]++
                              setImages((current) => ({ ...current, [key]: '' }))
                            }}
                          />
                        ) : null}
                        <label className="inline-flex flex-none cursor-pointer items-center gap-1 rounded-md border border-border px-1.5 py-1 hover:bg-muted focus-within:outline-2 focus-within:outline-ring">
                          <Upload aria-hidden className="size-3" />
                          {images[key] ? '替换' : '上传'}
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

                <fieldset className="min-w-0 border-t border-border/70 pt-3">
                  <legend className="mb-1 text-xs font-semibold">打包多套版面</legend>
                  <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
                    「双面 ZIP」默认只打包当前版面（{layout.name}）的正反面。勾选其它版面可一次
                    导出多套，方便客户挑。
                  </p>
                  <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
                    {CARD_LAYOUTS.filter((item) => item.key !== layout.key).map((item) => (
                      <li key={item.key} className="min-w-0">
                        <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                          <input
                            type="checkbox"
                            className="size-3.5 accent-primary"
                            checked={extraLayouts.includes(item.key)}
                            onChange={(event) => {
                              const checked = event.target.checked
                              setExtraLayouts((current) =>
                                checked
                                  ? [...current, item.key]
                                  : current.filter((key) => key !== item.key),
                              )
                            }}
                          />
                          <span className="truncate">{item.name}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
              </section>
            ) : null}
          </div>
        </section>
      </section>

      {mounted
        ? createPortal(
            /*
             * 离屏导出画布（#295）。
             *
             * 这里必须 portal 到 body：页面根节点带 `@container`（等价于 layout containment），
             * 入场动画期间还会带上 transform —— 两者都会让它成为 `position: fixed` 后代的
             * **包含块**，于是 `right: 100%` 会把两张 1080×648 的大名片摆到侧边栏上面，
             * 肉眼就是「进页面闪一下」。
             *
             * 挂到 body 之后 fixed 相对视口定位，再用 translate(-200%) 推到左上角两个
             * 自身尺寸之外：任何帧都不会进视口，也不参与文档高度计算。
             * 不能改成 visibility/display 隐藏 —— html-to-image 会把这些样式一起复制进
             * 克隆节点，导出的 PNG 会变成全空白。
             */
            <section
              data-card-export-stage
              ref={exportStage}
              aria-hidden="true"
              inert
              className="pointer-events-none fixed top-0 left-0 -translate-x-[200%] -translate-y-[200%] opacity-100"
              style={{ width: CARD_W, zIndex: -1 }}
            >
              <BusinessCard
                layout={layout}
                tone={tone}
                side="front"
                info={info}
                images={images}
                hidden={hidden}
                finish={finish}
                canvasRef={front}
              />
              <BusinessCard
                layout={layout}
                tone={tone}
                side="back"
                info={info}
                images={images}
                hidden={hidden}
                finish={finish}
                canvasRef={back}
              />
              {CARD_LAYOUTS.filter(
                (item) => item.key !== layout.key && extraLayouts.includes(item.key),
              ).flatMap((item) =>
                CARD_SIDES.map((side) => (
                  <BusinessCard
                    key={`${item.key}-${side}`}
                    layout={item}
                    tone={tone}
                    side={side}
                    info={info}
                    images={images}
                    hidden={hidden}
                    finish={finish}
                  />
                )),
              )}
            </section>,
            document.body,
          )
        : null}
    </section>
  )
}

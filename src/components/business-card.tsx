/* eslint-disable @next/next/no-img-element -- Fixed-pixel print artwork uses the same image nodes for preview and export. */
import type { CSSProperties, Ref } from 'react'

import {
  CARD_ASSETS,
  CARD_H,
  CARD_W,
  cardPalette,
  type CardField,
  type CardFinish,
  type CardImages,
  type CardInfo,
  type CardSide,
  type CardVariant,
} from '@/lib/business-card'
import { cn } from '@/lib/utils'

const finishes = {
  template: '',
  matte: '',
  grain:
    'repeating-linear-gradient(117deg, transparent 0 2px, #88888819 2px 3px, transparent 3px 7px)',
  satin: 'linear-gradient(125deg, transparent 16%, #ffffff21 48%, transparent 72%)',
}

const contactFields = [
  ['phone', '电话'],
  ['wechat', '微信'],
  ['email', '邮箱'],
  ['site', '官网'],
  ['address', '地址'],
] as const

/** 画布保持固定印刷像素，所有预览与导出复用这一个节点结构。 */
export function BusinessCard({
  variant,
  side,
  info,
  images,
  hidden,
  finish,
  canvasRef,
}: {
  variant: CardVariant
  side: CardSide
  info: CardInfo
  images: CardImages
  hidden: Partial<Record<CardField, boolean>>
  finish: CardFinish
  canvasRef?: Ref<HTMLElement>
}) {
  const palette = cardPalette(variant, side, finish)
  const material = finish.material === 'template' ? variant.material : finish.material
  const compact = finish.density === 'compact'
  const front = side === 'front'
  const dark = palette.lightMark
  const mark = images.logo || (dark ? CARD_ASSETS.logoWhite : CARD_ASSETS.logo)
  const value = (key: CardField) => (hidden[key] ? '' : info[key].trim())
  const company = value('company')
  const name = value('name')
  const title = value('title')
  const tagline = value('tagline')
  const contacts = contactFields.filter(([key]) => value(key))
  const centered = variant.key === 'night-gold'
  const forest = variant.key === 'forest'
  const glass = variant.key === 'glass'
  const geometry = {
    'night-gold':
      'linear-gradient(145deg, transparent 62%, #b9966326 62.15%, transparent 62.4%, transparent 69%, #b9966320 69.15%, transparent 69.4%)',
    stone:
      'linear-gradient(90deg, transparent 72%, #6c56442b 72.15%, transparent 72.4%), repeating-linear-gradient(0deg, transparent 0 59px, #7358471d 59px 60px)',
    paper: '',
    glass:
      'radial-gradient(ellipse at 82% 4%, #ffffffa6, transparent 49%), linear-gradient(155deg, transparent 45%, #758bc541 45.2%, #ffffff38 72%, transparent 72.2%)',
    forest:
      'radial-gradient(ellipse at 105% -25%, transparent 54%, #c5c79c40 54.3%, transparent 54.6%, transparent 56%, #c5c79c28 56.3%, transparent 56.6%)',
  }[variant.key]
  const backgroundImage = [finishes[material], geometry].filter(Boolean).join(', ') || undefined
  const style = {
    width: CARD_W,
    height: CARD_H,
    padding: compact ? 54 : 70,
    color: palette.ink,
    backgroundColor: palette.base,
    backgroundImage,
    borderRadius: finish.edge === 'rounded' ? 35 : 0,
    '--card-ink': palette.ink,
    '--card-accent': palette.accent,
    '--card-muted': palette.muted,
  } as CSSProperties

  const logo = (
    <img
      data-card-image="logo"
      src={mark}
      alt=""
      className={cn(
        'block object-contain',
        centered && front ? 'h-[158px] w-[258px]' : 'h-[85px] w-[160px] object-left',
        forest && front ? 'order-last self-end object-right' : '',
        glass && front ? 'self-end object-right' : '',
      )}
    />
  )

  return (
    <article
      ref={canvasRef}
      data-card-side={side}
      data-card-template={variant.key}
      className="relative isolate flex flex-col overflow-hidden font-sans leading-none"
      style={style}
    >
      {finish.edge === 'framed' || variant.key === 'stone' ? (
        <i
          aria-hidden
          className="pointer-events-none absolute inset-[32px] border border-(--card-accent) opacity-45"
        />
      ) : null}
      {variant.key === 'glass' ? (
        <i
          aria-hidden
          className="pointer-events-none absolute -top-[300px] -right-[116px] size-[660px] rounded-full border-2 border-white/65 bg-white/10"
        />
      ) : null}
      {front ? (
        <section
          className={cn(
            'relative flex h-full flex-col',
            centered ? 'items-center justify-center text-center' : 'items-start justify-between',
            forest ? 'justify-end gap-[38px]' : '',
          )}
        >
          {logo}
          <header className={cn('min-w-0 max-w-full', centered ? 'mt-[38px]' : '')}>
            <i
              aria-hidden
              className="mb-[22px] block h-[3px] w-[74px] bg-(--card-accent)"
              style={{ marginInline: centered ? 'auto' : undefined }}
            />
            {company ? (
              <p
                className={cn(
                  'line-clamp-2 leading-[1.16] font-semibold break-all tracking-[-0.025em] text-(--card-ink)',
                  company.length > 30 ? 'text-[42px]' : forest ? 'text-[67px]' : 'text-[56px]',
                )}
              >
                {company}
              </p>
            ) : null}
            {tagline ? (
              <p className="mt-[19px] line-clamp-2 text-[26px] leading-[1.32] break-all text-(--card-muted)">
                {tagline}
              </p>
            ) : null}
          </header>
        </section>
      ) : (
        <section className="relative grid h-full grid-cols-[minmax(0,1fr)_auto] gap-[44px]">
          <section className="flex min-w-0 flex-col justify-between gap-[24px]">
            <header className="flex min-w-0 items-center gap-[24px]">
              {images.avatar ? (
                <img
                  data-card-image="avatar"
                  src={images.avatar}
                  alt=""
                  className="size-[108px] flex-none rounded-full object-cover"
                />
              ) : null}
              <section className="min-w-0 flex-1">
                {name ? (
                  <p
                    className={cn(
                      'line-clamp-2 leading-[1.06] font-semibold break-all text-(--card-ink)',
                      name.length > 16 ? 'text-[35px]' : 'text-[52px]',
                    )}
                  >
                    {name}
                  </p>
                ) : null}
                {title ? (
                  <p className="mt-[9px] line-clamp-2 text-[25px] leading-[1.2] break-all text-(--card-muted)">
                    {title}
                  </p>
                ) : null}
                {company ? (
                  <p className="mt-[9px] line-clamp-2 text-[20px] leading-[1.2] break-all text-(--card-muted)">
                    {company}
                  </p>
                ) : null}
              </section>
            </header>
            {contacts.length > 0 ? (
              <dl
                className={cn(
                  'grid gap-x-[18px] border-t border-(--card-accent) pt-[20px]',
                  compact ? 'gap-y-[9px]' : 'gap-y-[12px]',
                )}
                style={{ gridTemplateColumns: 'auto minmax(0,1fr)' }}
              >
                {contacts.map(([key, label]) => (
                  <section key={key} className="contents">
                    <dt className="text-[19px] leading-[1.3] text-(--card-muted)">{label}</dt>
                    <dd
                      className={cn(
                        'line-clamp-2 leading-[1.16] break-all text-(--card-ink) tabular-nums',
                        value(key).length > 38 ? 'text-[18px]' : 'text-[22px]',
                      )}
                    >
                      {value(key)}
                    </dd>
                  </section>
                ))}
              </dl>
            ) : null}
          </section>
          <aside className="flex flex-col items-end justify-between gap-[20px]">
            {logo}
            {images.wechatQr ? (
              <figure className="flex flex-col items-center gap-[12px]">
                <img
                  data-card-image="wechatQr"
                  src={images.wechatQr}
                  alt=""
                  className="size-[204px] bg-white p-[9px] object-contain"
                />
                <figcaption className="text-[17px] leading-normal text-(--card-muted)">
                  微信扫码
                </figcaption>
              </figure>
            ) : null}
          </aside>
        </section>
      )}
    </article>
  )
}

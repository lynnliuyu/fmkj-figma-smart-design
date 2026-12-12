/* eslint-disable @next/next/no-img-element -- Fixed-pixel print artwork uses the same image nodes for preview and export. */
import type { CSSProperties, Ref } from 'react'

import {
  CARD_ASSETS,
  CARD_H,
  CARD_W,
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
import { cn } from '@/lib/utils'

const materials = {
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

type CardProps = {
  layout: CardLayout
  tone: CardTone
  side: CardSide
  info: CardInfo
  images: CardImages
  hidden: CardHidden
  finish: CardFinish
  canvasRef?: Ref<HTMLElement>
}

/** 画布保持固定印刷像素，所有预览与导出复用这一个节点结构。 */
export function BusinessCard(props: CardProps) {
  const { layout, tone, side, info, images, hidden, finish, canvasRef } = props
  const palette = cardPalette(tone, side, finish)
  const material = finish.material === 'template' ? layout.material : finish.material
  const compact = finish.density === 'compact'
  const dark = palette.lightMark

  const value = (key: CardField) => (hidden[key] ? '' : info[key].trim())
  const fields = {
    name: value('name'),
    title: value('title'),
    company: value('company'),
    tagline: value('tagline'),
    phone: value('phone'),
    wechat: value('wechat'),
    email: value('email'),
    site: value('site'),
    address: value('address'),
  }
  const contacts = contactFields
    .map(([key, label]) => ({ key, label, text: fields[key] }))
    .filter((row) => row.text)
  const qr = hidden.wechatQr ? '' : images.wechatQr
  const mark = images.logo || (dark ? CARD_ASSETS.logoWhite : CARD_ASSETS.logo)
  // 实色色带上的标志要反过来：底色深就印白标，底色浅就印深标。
  const bandMark = images.logo || (dark ? CARD_ASSETS.logo : CARD_ASSETS.logoWhite)
  const avatar = hidden.avatar ? '' : images.avatar

  // 双栏色带要铺到裁切线，所以这一套不要外层内边距，两栏各自排自己的边距。
  const bleed = layout.key === 'split'
  const pad = compact ? 52 : 68
  const backgroundImage =
    [materials[material], geometry(layout.key, palette.accent, side)].filter(Boolean).join(', ') ||
    undefined
  const style = {
    width: CARD_W,
    height: CARD_H,
    padding: bleed ? 0 : pad,
    color: palette.ink,
    backgroundColor: palette.base,
    backgroundImage,
    borderRadius: finish.edge === 'rounded' ? 35 : 0,
    '--card-ink': palette.ink,
    '--card-accent': palette.accent,
    '--card-muted': palette.muted,
    '--card-base': palette.base,
    '--card-tint': withAlpha(palette.accent, 0.12),
    // 色带上要印什么颜色：浅色系的强调色偏深 → 印白；深色系偏亮 → 印深墨。
    '--card-on-accent': dark ? '#14130F' : '#FFFFFF',
    '--card-pad': `${pad}px`,
  } as CSSProperties

  const body = {
    axis: axisLayout,
    grid: gridLayout,
    split: splitLayout,
    editorial: editorialLayout,
    masthead: mastheadLayout,
    minimal: minimalLayout,
  }[layout.key]({ side, fields, contacts, qr, mark, bandMark, avatar, compact })

  return (
    <article
      ref={canvasRef}
      data-card-side={side}
      data-card-layout={layout.key}
      data-card-tone={tone.key}
      className="relative isolate flex flex-col overflow-hidden font-sans leading-none"
      style={style}
    >
      {finish.edge === 'framed' ? (
        <i
          aria-hidden
          className="pointer-events-none absolute inset-[30px] border border-(--card-accent) opacity-45"
        />
      ) : null}
      {body}
    </article>
  )
}

/** 强调色转成带透明度的底色（Tailwind 的 `/12` 不能作用在 `var()` 上）。 */
function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '')
  if (value.length !== 6) return hex
  const r = parseInt(value.slice(0, 2), 16)
  const g = parseInt(value.slice(2, 4), 16)
  const b = parseInt(value.slice(4, 6), 16)
  return `rgb(${r} ${g} ${b} / ${alpha})`
}

/** 每套版面一层极淡的结构底纹；都不靠装饰取胜，只是让白纸有骨。 */
function geometry(key: CardLayout['key'], accent: string, side: CardSide): string {
  switch (key) {
    case 'grid':
      return [
        `linear-gradient(90deg, transparent 71.8%, ${accent}1f 71.8%, ${accent}1f 72%, transparent 72%)`,
        `repeating-linear-gradient(0deg, transparent 0 71px, ${accent}12 71px 72px)`,
      ].join(', ')
    case 'editorial':
      return side === 'front'
        ? `radial-gradient(ellipse at 88% 8%, ${accent}14, transparent 58%)`
        : ''
    case 'masthead':
      return `linear-gradient(0deg, ${accent}0f 0 30%, transparent 30%)`
    default:
      return ''
  }
}

type ContactRow = { key: CardField; label: string; text: string }

type BodyProps = {
  side: CardSide
  fields: Record<CardField, string>
  contacts: ContactRow[]
  qr: string
  mark: string
  /** 实色色带上用的标志（深浅自动反转） */
  bandMark: string
  avatar: string
  compact: boolean
}

const isMultiLineContact = (key: CardField) =>
  key === 'address' || key === 'email' || key === 'site'

function CardLogo({ src, className }: { src: string; className: string }) {
  return (
    <img
      data-card-image="logo"
      src={src}
      alt=""
      className={cn('block object-contain', className)}
    />
  )
}

function CardAvatar({ src, className }: { src: string; className: string }) {
  if (!src) return null
  return (
    <img
      data-card-image="avatar"
      src={src}
      alt=""
      className={cn('flex-none rounded-full object-cover', className)}
    />
  )
}

function CardText({
  value,
  className,
  longAt,
  longClass,
  shortClass,
}: {
  value: string
  className: string
  longAt?: number
  longClass?: string
  shortClass?: string
}) {
  if (!value) return null
  return (
    <p
      className={cn(
        className,
        longAt !== undefined && (value.length > longAt ? longClass : shortClass),
      )}
    >
      {value}
    </p>
  )
}

function CardContactsGrid({
  contacts,
  dlClass,
  dtClass,
  longThreshold,
  longTextClass,
  normalTextClass,
}: {
  contacts: ContactRow[]
  dlClass: string
  dtClass: string
  longThreshold: number
  longTextClass: string
  normalTextClass: string
}) {
  return (
    <dl className={dlClass} style={{ gridTemplateColumns: 'auto minmax(0,1fr)' }}>
      {contacts.map((row) => (
        <section key={row.key} className="contents">
          <dt className={dtClass}>{row.label}</dt>
          <dd
            className={cn(
              'leading-[1.2] break-words text-(--card-ink) tabular-nums',
              isMultiLineContact(row.key) ? 'line-clamp-2' : 'line-clamp-1',
              row.text.length > longThreshold ? longTextClass : normalTextClass,
            )}
          >
            {row.text}
          </dd>
        </section>
      ))}
    </dl>
  )
}

function CardQrFigure({
  qr,
  figureClass,
  imgClass,
  captionClass,
}: {
  qr: string
  figureClass: string
  imgClass: string
  captionClass: string
}) {
  if (!qr) return null
  return (
    <figure className={figureClass}>
      <img
        data-card-image="wechatQr"
        src={qr}
        alt=""
        className={cn('bg-white object-contain', imgClass)}
      />
      <figcaption className={captionClass}>微信扫码</figcaption>
    </figure>
  )
}

/* ───────────────────────────── 1. 经典轴线 ───────────────────────────── */
function axisLayout({ side, fields, contacts, qr, mark, avatar, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col items-center justify-center text-center">
        <CardLogo src={mark} className="h-[96px] w-[220px]" />
        <i aria-hidden className="mt-[36px] mb-[30px] block h-[2px] w-[72px] bg-(--card-accent)" />
        <CardText
          value={fields.company}
          className="line-clamp-2 max-w-full leading-[1.14] font-semibold break-words tracking-[-0.02em] text-(--card-ink)"
          longAt={24}
          longClass="text-[40px]"
          shortClass="text-[54px]"
        />
        <CardText
          value={fields.tagline}
          className="mt-[20px] line-clamp-2 max-w-[76%] text-[24px] leading-[1.35] break-words tracking-[0.06em] text-(--card-muted)"
        />
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
        <CardAvatar src={avatar} className="mb-[24px] size-[92px]" />
        <CardText
          value={fields.name}
          className="line-clamp-2 max-w-full leading-[1.1] font-semibold break-words tracking-[-0.01em] text-(--card-ink)"
          longAt={12}
          longClass="text-[34px]"
          shortClass="text-[50px]"
        />
        <CardText
          value={fields.title}
          className="mt-[12px] line-clamp-1 max-w-full text-[23px] leading-[1.25] break-words tracking-[0.08em] text-(--card-muted)"
        />
        <CardText
          value={fields.company}
          className="mt-[10px] line-clamp-1 max-w-full text-[19px] leading-[1.25] break-words text-(--card-muted)"
        />
      </header>

      <section
        className={cn(
          'flex flex-none items-end justify-between gap-[36px] border-t border-(--card-accent) pt-[22px]',
          compact ? 'pb-[2px]' : 'pb-[6px]',
        )}
      >
        <CardContactsGrid
          contacts={contacts}
          dlClass={cn('grid min-w-0 flex-1 gap-x-[16px]', compact ? 'gap-y-[7px]' : 'gap-y-[10px]')}
          dtClass="text-[18px] leading-[1.3] text-(--card-muted)"
          longThreshold={34}
          longTextClass="text-[17px]"
          normalTextClass="text-[21px]"
        />
        <CardQrFigure
          qr={qr}
          figureClass="flex flex-none flex-col items-center gap-[10px]"
          imgClass="size-[152px] p-[7px]"
          captionClass="text-[16px] leading-normal text-(--card-muted)"
        />
      </section>
    </section>
  )
}

/* ───────────────────────────── 2. 瑞士网格 ───────────────────────────── */
function gridLayout({ side, fields, contacts, qr, mark, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none items-start justify-between gap-[24px]">
          <CardLogo src={mark} className="h-[62px] w-[150px] object-left" />
          <p className="max-w-[42%] text-right text-[17px] leading-[1.5] tracking-[0.16em] text-(--card-muted) uppercase">
            名片 / Front
          </p>
        </header>
        <section className="flex min-h-0 flex-1 flex-col items-end justify-end text-right">
          <CardText
            value={fields.company}
            className="line-clamp-3 max-w-full leading-[1.04] font-semibold break-words tracking-[-0.035em] text-(--card-ink)"
            longAt={26}
            longClass="text-[52px]"
            shortClass="text-[68px]"
          />
          <CardText
            value={fields.tagline}
            className="mt-[18px] line-clamp-1 max-w-full border-t border-(--card-accent) pt-[14px] text-[21px] leading-[1.3] break-words tracking-[0.02em] text-(--card-muted)"
          />
        </section>
      </section>
    )
  }

  return (
    <section className="grid h-full min-h-0 grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)] gap-[38px]">
      <section className="flex min-w-0 flex-col justify-between">
        <header className="min-w-0">
          <CardText
            value={fields.name}
            className="line-clamp-2 leading-[1.06] font-semibold break-words tracking-[-0.02em] text-(--card-ink)"
            longAt={12}
            longClass="text-[30px]"
            shortClass="text-[46px]"
          />
          <CardText
            value={fields.title}
            className="mt-[10px] line-clamp-1 text-[21px] leading-[1.25] break-words text-(--card-muted)"
          />
        </header>
        <CardContactsGrid
          contacts={contacts}
          dlClass={cn(
            'grid min-w-0 gap-x-[14px] border-t border-(--card-accent) pt-[18px]',
            compact ? 'gap-y-[6px]' : 'gap-y-[9px]',
          )}
          dtClass="text-[16px] leading-[1.35] tracking-[0.1em] text-(--card-muted)"
          longThreshold={30}
          longTextClass="text-[16px]"
          normalTextClass="text-[20px]"
        />
      </section>

      <aside className="flex min-w-0 flex-col items-center justify-between border-l border-(--card-accent) pl-[30px]">
        <CardLogo src={mark} className="h-[46px] w-[128px] self-start" />
        <CardQrFigure
          qr={qr}
          figureClass="flex flex-col items-center gap-[9px]"
          imgClass="size-[136px] p-[6px]"
          captionClass="text-[15px] leading-normal text-(--card-muted)"
        />
      </aside>
    </section>
  )
}

/* ───────────────────────────── 3. 双栏色带 ───────────────────────────── */
function splitLayout({ side, fields, contacts, qr, bandMark, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 w-full">
        <section
          aria-hidden
          className="flex w-[36%] flex-none items-center justify-center bg-(--card-accent)"
        >
          <CardLogo src={bandMark} className="h-[86px] w-[196px]" />
        </section>
        <section
          className="flex min-w-0 flex-1 flex-col justify-center"
          style={{ paddingInline: 'var(--card-pad)' }}
        >
          <CardText
            value={fields.company}
            className="line-clamp-3 leading-[1.1] font-semibold break-words tracking-[-0.03em] text-(--card-ink)"
            longAt={24}
            longClass="text-[42px]"
            shortClass="text-[56px]"
          />
          <CardText
            value={fields.tagline}
            className="mt-[20px] line-clamp-2 text-[22px] leading-[1.4] break-words text-(--card-muted)"
          />
          <CardText
            value={fields.site}
            className="mt-[26px] text-[17px] leading-[1.3] tracking-[0.12em] break-words text-(--card-accent) uppercase"
          />
        </section>
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 w-full">
      <section
        className="flex min-w-0 flex-1 flex-col justify-between"
        style={{ paddingBlock: 'var(--card-pad)', paddingInline: 'calc(var(--card-pad) + 6px)' }}
      >
        <header className="min-w-0">
          <CardText
            value={fields.name}
            className="line-clamp-1 leading-[1.06] font-semibold break-words tracking-[-0.02em] text-(--card-ink)"
            longAt={12}
            longClass="text-[38px]"
            shortClass="text-[48px]"
          />
          <CardText
            value={fields.title}
            className="mt-[10px] line-clamp-1 text-[22px] leading-[1.25] break-words text-(--card-muted)"
          />
        </header>
        <CardContactsGrid
          contacts={contacts}
          dlClass={cn('grid min-w-0 gap-x-[16px]', compact ? 'gap-y-[7px]' : 'gap-y-[11px]')}
          dtClass="text-[16px] leading-[1.35] tracking-[0.1em] text-(--card-muted)"
          longThreshold={32}
          longTextClass="text-[17px]"
          normalTextClass="text-[21px]"
        />
      </section>

      <aside
        className="flex w-[30%] flex-none flex-col items-center justify-between bg-(--card-accent)"
        style={{ paddingBlock: 'var(--card-pad)' }}
      >
        <CardQrFigure
          qr={qr}
          figureClass="flex flex-col items-center gap-[10px]"
          imgClass="size-[142px] p-[7px]"
          captionClass="text-[15px] leading-normal text-(--card-on-accent) opacity-80"
        />
        <CardLogo src={bandMark} className="h-[44px] w-[118px]" />
      </aside>
    </section>
  )
}

/* ───────────────────────────── 4. 杂志留白 ───────────────────────────── */
function editorialLayout({ side, fields, contacts, qr, mark, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col justify-between">
        <header className="flex flex-none items-start justify-between gap-[20px]">
          <CardLogo src={mark} className="h-[54px] w-[136px] object-left" />
          <p className="text-[15px] leading-[1.5] tracking-[0.24em] text-(--card-muted) uppercase">
            {fields.site || '名片'}
          </p>
        </header>
        <section className="flex min-h-0 flex-1 flex-col items-end justify-end text-right">
          <CardText
            value={fields.tagline}
            className="line-clamp-3 max-w-[86%] leading-[1.12] font-medium break-words tracking-[-0.02em] text-(--card-ink)"
            longAt={30}
            longClass="text-[34px]"
            shortClass="text-[44px]"
          />
          <CardText
            value={fields.company}
            className="mt-[20px] line-clamp-1 max-w-full text-[21px] leading-[1.3] break-words tracking-[0.06em] text-(--card-muted)"
          />
        </section>
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex min-w-0 flex-none items-end justify-between gap-[24px] border-b border-(--card-accent) pb-[22px]">
        <section className="min-w-0">
          <CardText
            value={fields.name}
            className="line-clamp-2 leading-[1.05] font-semibold break-words tracking-[-0.025em] text-(--card-ink)"
            longAt={12}
            longClass="text-[30px]"
            shortClass="text-[50px]"
          />
          <CardText
            value={fields.title}
            className="mt-[10px] line-clamp-1 text-[21px] leading-[1.25] break-words tracking-[0.06em] text-(--card-muted)"
          />
        </section>
        <CardText
          value={fields.company}
          className="max-w-[38%] flex-none text-right text-[17px] leading-[1.4] break-words text-(--card-muted)"
        />
      </header>

      <section className="flex min-h-0 flex-1 items-end justify-between gap-[36px] pt-[22px]">
        <CardContactsGrid
          contacts={contacts}
          dlClass={cn('grid min-w-0 flex-1 gap-x-[14px]', compact ? 'gap-y-[7px]' : 'gap-y-[10px]')}
          dtClass="text-[15px] leading-[1.4] tracking-[0.12em] text-(--card-muted)"
          longThreshold={32}
          longTextClass="text-[17px]"
          normalTextClass="text-[21px]"
        />
        <CardQrFigure
          qr={qr}
          figureClass="flex flex-none flex-col items-center gap-[9px]"
          imgClass="size-[134px] p-[6px]"
          captionClass="text-[15px] leading-normal text-(--card-muted)"
        />
      </section>
    </section>
  )
}

/* ───────────────────────────── 5. 眉栏名录 ───────────────────────────── */
function mastheadLayout({ side, fields, contacts, qr, mark, avatar, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none items-center justify-between gap-[20px] border-b border-(--card-accent) pb-[18px]">
          <CardLogo src={mark} className="h-[50px] w-[124px] object-left" />
          <CardText
            value={fields.company}
            className="min-w-0 truncate text-[20px] leading-[1.3] font-medium tracking-[0.06em] text-(--card-ink)"
          />
        </header>
        <section className="flex min-h-0 flex-1 flex-col justify-center">
          <CardText
            value={fields.tagline}
            className="line-clamp-3 max-w-[88%] leading-[1.16] font-medium break-words tracking-[-0.02em] text-(--card-ink)"
            longAt={28}
            longClass="text-[36px]"
            shortClass="text-[46px]"
          />
        </section>
        <CardText
          value={fields.site}
          className="flex-none text-[17px] leading-[1.3] tracking-[0.18em] break-words text-(--card-muted) uppercase"
        />
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex min-w-0 flex-none items-center gap-[26px]">
        <CardAvatar src={avatar} className="size-[104px]" />
        <section className="min-w-0 flex-1">
          <CardText
            value={fields.name}
            className="line-clamp-2 leading-[1.06] font-semibold break-words tracking-[-0.02em] text-(--card-ink)"
            longAt={12}
            longClass="text-[30px]"
            shortClass="text-[46px]"
          />
          <CardText
            value={fields.title}
            className="mt-[10px] line-clamp-1 text-[21px] leading-[1.25] break-words text-(--card-muted)"
          />
        </section>
        <CardLogo src={mark} className="h-[46px] w-[118px] flex-none" />
      </header>

      <section
        className={cn(
          'mt-auto flex items-end justify-between gap-[30px] rounded-[3px] bg-(--card-tint) px-[26px]',
          compact ? 'py-[18px]' : 'py-[24px]',
        )}
      >
        <CardContactsGrid
          contacts={contacts}
          dlClass={cn('grid min-w-0 flex-1 gap-x-[16px]', compact ? 'gap-y-[6px]' : 'gap-y-[9px]')}
          dtClass="text-[15px] leading-[1.4] tracking-[0.1em] text-(--card-muted)"
          longThreshold={30}
          longTextClass="text-[16px]"
          normalTextClass="text-[20px]"
        />
        <CardQrFigure
          qr={qr}
          figureClass="flex flex-none flex-col items-center gap-[8px]"
          imgClass="size-[122px] p-[6px]"
          captionClass="text-[14px] leading-normal text-(--card-muted)"
        />
      </section>
    </section>
  )
}

/* ───────────────────────────── 6. 极简纯印 ───────────────────────────── */
function minimalLayout({ side, fields, contacts, qr, mark }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col justify-between">
        <CardLogo src={mark} className="h-[46px] w-[112px] flex-none object-left" />
        <section className="min-h-0 flex-none">
          <CardText
            value={fields.company}
            className="line-clamp-2 max-w-[92%] leading-[1.08] font-semibold break-words tracking-[-0.035em] text-(--card-ink)"
            longAt={26}
            longClass="text-[44px]"
            shortClass="text-[58px]"
          />
          <CardText
            value={fields.tagline}
            className="mt-[18px] line-clamp-2 max-w-[80%] text-[21px] leading-[1.4] break-words text-(--card-muted)"
          />
        </section>
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col justify-between">
      <header className="min-w-0 flex-none">
        <CardText
          value={fields.name}
          className="line-clamp-2 leading-[1.05] font-semibold break-words tracking-[-0.02em] text-(--card-ink)"
          longAt={12}
          longClass="text-[28px]"
          shortClass="text-[42px]"
        />
        <CardText
          value={fields.title}
          className="mt-[8px] line-clamp-1 text-[20px] leading-[1.25] break-words text-(--card-muted)"
        />
      </header>

      <section className="flex min-h-0 flex-1 items-end justify-between gap-[30px]">
        <dl className="flex min-w-0 flex-1 flex-col gap-[10px]">
          {contacts.map((row) => (
            <section key={row.key} className="flex min-w-0 items-baseline gap-[12px]">
              <dt className="w-[46px] flex-none text-[14px] leading-[1.4] tracking-[0.12em] text-(--card-muted)">
                {row.label}
              </dt>
              <dd
                className={cn(
                  'min-w-0 leading-[1.2] font-medium break-words text-(--card-ink) tabular-nums',
                  isMultiLineContact(row.key) ? 'line-clamp-2' : 'line-clamp-1',
                  row.key === 'phone' && row.text.length <= 20
                    ? 'text-[30px]'
                    : row.text.length > 30
                      ? 'text-[16px]'
                      : 'text-[19px]',
                )}
              >
                {row.text}
              </dd>
            </section>
          ))}
        </dl>
        {qr ? (
          <img
            data-card-image="wechatQr"
            src={qr}
            alt=""
            className="size-[116px] flex-none bg-white p-[5px] object-contain"
          />
        ) : null}
      </section>
    </section>
  )
}

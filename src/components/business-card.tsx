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
    case 'axis':
      // 轴线这套靠留白与居中立骨，**不画通高中线** —— 实测它正好穿过公司名和标语，
      // 印出来像印刷缺陷而不是版面。
      return ''
    case 'grid':
      return [
        `linear-gradient(90deg, transparent 71.8%, ${accent}1f 71.8%, ${accent}1f 72%, transparent 72%)`,
        `repeating-linear-gradient(0deg, transparent 0 71px, ${accent}12 71px 72px)`,
      ].join(', ')
    case 'split':
      return ''
    case 'editorial':
      return side === 'front'
        ? `radial-gradient(ellipse at 88% 8%, ${accent}14, transparent 58%)`
        : ''
    case 'masthead':
      return `linear-gradient(0deg, ${accent}0f 0 30%, transparent 30%)`
    case 'minimal':
      return ''
  }
}

type BodyProps = {
  side: CardSide
  fields: Record<CardField, string>
  contacts: { key: CardField; label: string; text: string }[]
  qr: string
  mark: string
  /** 实色色带上用的标志（深浅自动反转） */
  bandMark: string
  avatar: string
  compact: boolean
}

/* ───────────────────────────── 1. 经典轴线 ───────────────────────────── */
/** 正面：正中竖轴，标志 → 细线 → 公司名 → 标语层层收束。
 *  背面：姓名头衔居中压轴，底部一条横线之下左双列联络、右二维码。 */
function axisLayout({ side, fields, contacts, qr, mark, avatar, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col items-center justify-center text-center">
        <img
          data-card-image="logo"
          src={mark}
          alt=""
          className="block h-[96px] w-[220px] object-contain"
        />
        <i aria-hidden className="mt-[36px] mb-[30px] block h-[2px] w-[72px] bg-(--card-accent)" />
        {fields.company ? (
          <p
            className={cn(
              'line-clamp-2 max-w-full leading-[1.14] font-semibold break-words tracking-[-0.02em] text-(--card-ink)',
              fields.company.length > 24 ? 'text-[40px]' : 'text-[54px]',
            )}
          >
            {fields.company}
          </p>
        ) : null}
        {fields.tagline ? (
          <p className="mt-[20px] line-clamp-2 max-w-[76%] text-[24px] leading-[1.35] break-words tracking-[0.06em] text-(--card-muted)">
            {fields.tagline}
          </p>
        ) : null}
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
        {avatar ? (
          <img
            data-card-image="avatar"
            src={avatar}
            alt=""
            className="mb-[24px] size-[92px] flex-none rounded-full object-cover"
          />
        ) : null}
        {fields.name ? (
          <p
            className={cn(
              'line-clamp-2 max-w-full leading-[1.1] font-semibold break-words tracking-[-0.01em] text-(--card-ink)',
              fields.name.length > 12 ? 'text-[34px]' : 'text-[50px]',
            )}
          >
            {fields.name}
          </p>
        ) : null}
        {fields.title ? (
          <p className="mt-[12px] line-clamp-1 max-w-full text-[23px] leading-[1.25] break-words tracking-[0.08em] text-(--card-muted)">
            {fields.title}
          </p>
        ) : null}
        {fields.company ? (
          <p className="mt-[10px] line-clamp-1 max-w-full text-[19px] leading-[1.25] break-words text-(--card-muted)">
            {fields.company}
          </p>
        ) : null}
      </header>

      <section
        className={cn(
          'flex flex-none items-end justify-between gap-[36px] border-t border-(--card-accent) pt-[22px]',
          compact ? 'pb-[2px]' : 'pb-[6px]',
        )}
      >
        <dl
          className={cn(
            'grid min-w-0 flex-1 gap-x-[16px]',
            compact ? 'gap-y-[7px]' : 'gap-y-[10px]',
          )}
          style={{ gridTemplateColumns: 'auto minmax(0,1fr)' }}
        >
          {contacts.map((row) => (
            <section key={row.key} className="contents">
              <dt className="text-[18px] leading-[1.3] text-(--card-muted)">{row.label}</dt>
              <dd
                className={cn(
                  'leading-[1.2] break-words text-(--card-ink) tabular-nums',
                  row.key === 'address' || row.key === 'email' || row.key === 'site'
                    ? 'line-clamp-2'
                    : 'line-clamp-1',
                  row.text.length > 34 ? 'text-[17px]' : 'text-[21px]',
                )}
              >
                {row.text}
              </dd>
            </section>
          ))}
        </dl>
        {qr ? (
          <figure className="flex flex-none flex-col items-center gap-[10px]">
            <img
              data-card-image="wechatQr"
              src={qr}
              alt=""
              className="size-[152px] bg-white p-[7px] object-contain"
            />
            <figcaption className="text-[16px] leading-normal text-(--card-muted)">
              微信扫码
            </figcaption>
          </figure>
        ) : null}
      </section>
    </section>
  )
}

/* ───────────────────────────── 2. 瑞士网格 ───────────────────────────── */
/** 正面：左上标志，右下压角大字号公司名，靠极细参考线立骨。
 *  背面：左右严格分栏，竖线隔开左侧对齐联络表与右侧扫码区。 */
function gridLayout({ side, fields, contacts, qr, mark, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none items-start justify-between gap-[24px]">
          <img
            data-card-image="logo"
            src={mark}
            alt=""
            className="block h-[62px] w-[150px] object-contain object-left"
          />
          <p className="max-w-[42%] text-right text-[17px] leading-[1.5] tracking-[0.16em] text-(--card-muted) uppercase">
            名片 / Front
          </p>
        </header>
        <section className="flex min-h-0 flex-1 flex-col items-end justify-end text-right">
          {fields.company ? (
            <p
              className={cn(
                'line-clamp-3 max-w-full leading-[1.04] font-semibold break-words tracking-[-0.035em] text-(--card-ink)',
                fields.company.length > 26 ? 'text-[52px]' : 'text-[68px]',
              )}
            >
              {fields.company}
            </p>
          ) : null}
          {fields.tagline ? (
            <p className="mt-[18px] line-clamp-1 max-w-full border-t border-(--card-accent) pt-[14px] text-[21px] leading-[1.3] break-words tracking-[0.02em] text-(--card-muted)">
              {fields.tagline}
            </p>
          ) : null}
        </section>
      </section>
    )
  }

  return (
    <section className="grid h-full min-h-0 grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)] gap-[38px]">
      <section className="flex min-w-0 flex-col justify-between">
        <header className="min-w-0">
          {fields.name ? (
            <p
              className={cn(
                'line-clamp-2 leading-[1.06] font-semibold break-words tracking-[-0.02em] text-(--card-ink)',
                fields.name.length > 12 ? 'text-[30px]' : 'text-[46px]',
              )}
            >
              {fields.name}
            </p>
          ) : null}
          {fields.title ? (
            <p className="mt-[10px] line-clamp-1 text-[21px] leading-[1.25] break-words text-(--card-muted)">
              {fields.title}
            </p>
          ) : null}
        </header>
        <dl
          className={cn(
            'grid min-w-0 gap-x-[14px] border-t border-(--card-accent) pt-[18px]',
            compact ? 'gap-y-[6px]' : 'gap-y-[9px]',
          )}
          style={{ gridTemplateColumns: 'auto minmax(0,1fr)' }}
        >
          {contacts.map((row) => (
            <section key={row.key} className="contents">
              <dt className="text-[16px] leading-[1.35] tracking-[0.1em] text-(--card-muted)">
                {row.label}
              </dt>
              <dd
                className={cn(
                  'leading-[1.2] break-words text-(--card-ink) tabular-nums',
                  row.key === 'address' || row.key === 'email' || row.key === 'site'
                    ? 'line-clamp-2'
                    : 'line-clamp-1',
                  row.text.length > 30 ? 'text-[16px]' : 'text-[20px]',
                )}
              >
                {row.text}
              </dd>
            </section>
          ))}
        </dl>
      </section>

      <aside className="flex min-w-0 flex-col items-center justify-between border-l border-(--card-accent) pl-[30px]">
        <img
          data-card-image="logo"
          src={mark}
          alt=""
          className="block h-[46px] w-[128px] object-contain self-start"
        />
        {qr ? (
          <figure className="flex flex-col items-center gap-[9px]">
            <img
              data-card-image="wechatQr"
              src={qr}
              alt=""
              className="size-[136px] bg-white p-[6px] object-contain"
            />
            <figcaption className="text-[15px] leading-normal text-(--card-muted)">
              微信扫码
            </figcaption>
          </figure>
        ) : null}
      </aside>
    </section>
  )
}

/* ───────────────────────────── 3. 双栏色带 ───────────────────────────── */
/** 正面：左侧 36% 实色色带承托标志，右侧留白排公司名与标语。
 *  背面：左侧宽信息区，右侧竖色带收二维码与徽标。 */
function splitLayout({ side, fields, contacts, qr, mark, bandMark, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 w-full">
        <section
          aria-hidden
          className="flex w-[36%] flex-none items-center justify-center bg-(--card-accent)"
        >
          <img
            data-card-image="logo"
            src={bandMark}
            alt=""
            className="block h-[86px] w-[196px] object-contain"
          />
        </section>
        <section
          className="flex min-w-0 flex-1 flex-col justify-center"
          style={{ paddingInline: 'var(--card-pad)' }}
        >
          {fields.company ? (
            <p
              className={cn(
                'line-clamp-3 leading-[1.1] font-semibold break-words tracking-[-0.03em] text-(--card-ink)',
                fields.company.length > 24 ? 'text-[42px]' : 'text-[56px]',
              )}
            >
              {fields.company}
            </p>
          ) : null}
          {fields.tagline ? (
            <p className="mt-[20px] line-clamp-2 text-[22px] leading-[1.4] break-words text-(--card-muted)">
              {fields.tagline}
            </p>
          ) : null}
          {fields.site ? (
            <p className="mt-[26px] text-[17px] leading-[1.3] tracking-[0.12em] break-words text-(--card-accent) uppercase">
              {fields.site}
            </p>
          ) : null}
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
          {fields.name ? (
            <p
              className={cn(
                'line-clamp-1 leading-[1.06] font-semibold break-words tracking-[-0.02em] text-(--card-ink)',
                fields.name.length > 12 ? 'text-[38px]' : 'text-[48px]',
              )}
            >
              {fields.name}
            </p>
          ) : null}
          {fields.title ? (
            <p className="mt-[10px] line-clamp-1 text-[22px] leading-[1.25] break-words text-(--card-muted)">
              {fields.title}
            </p>
          ) : null}
        </header>
        <dl
          className={cn('grid min-w-0 gap-x-[16px]', compact ? 'gap-y-[7px]' : 'gap-y-[11px]')}
          style={{ gridTemplateColumns: 'auto minmax(0,1fr)' }}
        >
          {contacts.map((row) => (
            <section key={row.key} className="contents">
              <dt className="text-[16px] leading-[1.35] tracking-[0.1em] text-(--card-muted)">
                {row.label}
              </dt>
              <dd
                className={cn(
                  'leading-[1.2] break-words text-(--card-ink) tabular-nums',
                  row.key === 'address' || row.key === 'email' || row.key === 'site'
                    ? 'line-clamp-2'
                    : 'line-clamp-1',
                  row.text.length > 32 ? 'text-[17px]' : 'text-[21px]',
                )}
              >
                {row.text}
              </dd>
            </section>
          ))}
        </dl>
      </section>

      <aside
        className="flex w-[30%] flex-none flex-col items-center justify-between bg-(--card-accent)"
        style={{ paddingBlock: 'var(--card-pad)' }}
      >
        {qr ? (
          <figure className="flex flex-col items-center gap-[10px]">
            <img
              data-card-image="wechatQr"
              src={qr}
              alt=""
              className="size-[142px] bg-white p-[7px] object-contain"
            />
            <figcaption className="text-[15px] leading-normal text-(--card-on-accent) opacity-80">
              微信扫码
            </figcaption>
          </figure>
        ) : null}
        <img
          data-card-image="logo"
          src={bandMark}
          alt=""
          className="block h-[44px] w-[118px] object-contain"
        />
      </aside>
    </section>
  )
}

/* ───────────────────────────── 4. 杂志留白 ───────────────────────────── */
/** 正面：左上角标，右下大标语，对角平衡。
 *  背面：顶部通栏姓名职位，细横线分割，底部左右分置联络与扫码。 */
function editorialLayout({ side, fields, contacts, qr, mark, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col justify-between">
        <header className="flex flex-none items-start justify-between gap-[20px]">
          <img
            data-card-image="logo"
            src={mark}
            alt=""
            className="block h-[54px] w-[136px] object-contain object-left"
          />
          <p className="text-[15px] leading-[1.5] tracking-[0.24em] text-(--card-muted) uppercase">
            {fields.site || '名片'}
          </p>
        </header>
        <section className="flex min-h-0 flex-1 flex-col items-end justify-end text-right">
          {fields.tagline ? (
            <p
              className={cn(
                'line-clamp-3 max-w-[86%] leading-[1.12] font-medium break-words tracking-[-0.02em] text-(--card-ink)',
                fields.tagline.length > 30 ? 'text-[34px]' : 'text-[44px]',
              )}
            >
              {fields.tagline}
            </p>
          ) : null}
          {fields.company ? (
            <p className="mt-[20px] line-clamp-1 max-w-full text-[21px] leading-[1.3] break-words tracking-[0.06em] text-(--card-muted)">
              {fields.company}
            </p>
          ) : null}
        </section>
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex min-w-0 flex-none items-end justify-between gap-[24px] border-b border-(--card-accent) pb-[22px]">
        <section className="min-w-0">
          {fields.name ? (
            <p
              className={cn(
                'line-clamp-2 leading-[1.05] font-semibold break-words tracking-[-0.025em] text-(--card-ink)',
                fields.name.length > 12 ? 'text-[30px]' : 'text-[50px]',
              )}
            >
              {fields.name}
            </p>
          ) : null}
          {fields.title ? (
            <p className="mt-[10px] line-clamp-1 text-[21px] leading-[1.25] break-words tracking-[0.06em] text-(--card-muted)">
              {fields.title}
            </p>
          ) : null}
        </section>
        {fields.company ? (
          <p className="max-w-[38%] flex-none text-right text-[17px] leading-[1.4] break-words text-(--card-muted)">
            {fields.company}
          </p>
        ) : null}
      </header>

      <section className="flex min-h-0 flex-1 items-end justify-between gap-[36px] pt-[22px]">
        <dl
          className={cn(
            'grid min-w-0 flex-1 gap-x-[14px]',
            compact ? 'gap-y-[7px]' : 'gap-y-[10px]',
          )}
          style={{ gridTemplateColumns: 'auto minmax(0,1fr)' }}
        >
          {contacts.map((row) => (
            <section key={row.key} className="contents">
              <dt className="text-[15px] leading-[1.4] tracking-[0.12em] text-(--card-muted)">
                {row.label}
              </dt>
              <dd
                className={cn(
                  'leading-[1.2] break-words text-(--card-ink) tabular-nums',
                  row.key === 'address' || row.key === 'email' || row.key === 'site'
                    ? 'line-clamp-2'
                    : 'line-clamp-1',
                  row.text.length > 32 ? 'text-[17px]' : 'text-[21px]',
                )}
              >
                {row.text}
              </dd>
            </section>
          ))}
        </dl>
        {qr ? (
          <figure className="flex flex-none flex-col items-center gap-[9px]">
            <img
              data-card-image="wechatQr"
              src={qr}
              alt=""
              className="size-[134px] bg-white p-[6px] object-contain"
            />
            <figcaption className="text-[15px] leading-normal text-(--card-muted)">
              微信扫码
            </figcaption>
          </figure>
        ) : null}
      </section>
    </section>
  )
}

/* ───────────────────────────── 5. 眉栏名录 ───────────────────────────── */
/** 正面：顶部细眉栏里标志与公司名同排，中部大字标语。
 *  背面：上方头像姓名职位横排，下方浅底分隔条承载联络项与二维码。 */
function mastheadLayout({ side, fields, contacts, qr, mark, avatar, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col">
        <header className="flex flex-none items-center justify-between gap-[20px] border-b border-(--card-accent) pb-[18px]">
          <img
            data-card-image="logo"
            src={mark}
            alt=""
            className="block h-[50px] w-[124px] object-contain object-left"
          />
          {fields.company ? (
            <p className="min-w-0 truncate text-[20px] leading-[1.3] font-medium tracking-[0.06em] text-(--card-ink)">
              {fields.company}
            </p>
          ) : null}
        </header>
        <section className="flex min-h-0 flex-1 flex-col justify-center">
          {fields.tagline ? (
            <p
              className={cn(
                'line-clamp-3 max-w-[88%] leading-[1.16] font-medium break-words tracking-[-0.02em] text-(--card-ink)',
                fields.tagline.length > 28 ? 'text-[36px]' : 'text-[46px]',
              )}
            >
              {fields.tagline}
            </p>
          ) : null}
        </section>
        {fields.site ? (
          <p className="flex-none text-[17px] leading-[1.3] tracking-[0.18em] break-words text-(--card-muted) uppercase">
            {fields.site}
          </p>
        ) : null}
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex min-w-0 flex-none items-center gap-[26px]">
        {avatar ? (
          <img
            data-card-image="avatar"
            src={avatar}
            alt=""
            className="size-[104px] flex-none rounded-full object-cover"
          />
        ) : null}
        <section className="min-w-0 flex-1">
          {fields.name ? (
            <p
              className={cn(
                'line-clamp-2 leading-[1.06] font-semibold break-words tracking-[-0.02em] text-(--card-ink)',
                fields.name.length > 12 ? 'text-[30px]' : 'text-[46px]',
              )}
            >
              {fields.name}
            </p>
          ) : null}
          {fields.title ? (
            <p className="mt-[10px] line-clamp-1 text-[21px] leading-[1.25] break-words text-(--card-muted)">
              {fields.title}
            </p>
          ) : null}
        </section>
        <img
          data-card-image="logo"
          src={mark}
          alt=""
          className="block h-[46px] w-[118px] flex-none object-contain"
        />
      </header>

      <section
        className={cn(
          'mt-auto flex items-end justify-between gap-[30px] rounded-[3px] bg-(--card-tint) px-[26px]',
          compact ? 'py-[18px]' : 'py-[24px]',
        )}
      >
        <dl
          className={cn(
            'grid min-w-0 flex-1 gap-x-[16px]',
            compact ? 'gap-y-[6px]' : 'gap-y-[9px]',
          )}
          style={{ gridTemplateColumns: 'auto minmax(0,1fr)' }}
        >
          {contacts.map((row) => (
            <section key={row.key} className="contents">
              <dt className="text-[15px] leading-[1.4] tracking-[0.1em] text-(--card-muted)">
                {row.label}
              </dt>
              <dd
                className={cn(
                  'leading-[1.2] break-words text-(--card-ink) tabular-nums',
                  row.key === 'address' || row.key === 'email' || row.key === 'site'
                    ? 'line-clamp-2'
                    : 'line-clamp-1',
                  row.text.length > 30 ? 'text-[16px]' : 'text-[20px]',
                )}
              >
                {row.text}
              </dd>
            </section>
          ))}
        </dl>
        {qr ? (
          <figure className="flex flex-none flex-col items-center gap-[8px]">
            <img
              data-card-image="wechatQr"
              src={qr}
              alt=""
              className="size-[122px] bg-white p-[6px] object-contain"
            />
            <figcaption className="text-[14px] leading-normal text-(--card-muted)">
              微信扫码
            </figcaption>
          </figure>
        ) : null}
      </section>
    </section>
  )
}

/* ───────────────────────────── 6. 极简纯印 ───────────────────────────── */
/** 正面：大留白，只有标志、公司名与精炼标语。
 *  背面：大字号核心联系方式，紧凑扫码块贴在右侧。 */
function minimalLayout({ side, fields, contacts, qr, mark, compact }: BodyProps) {
  if (side === 'front') {
    return (
      <section className="flex h-full min-h-0 flex-col justify-between">
        <img
          data-card-image="logo"
          src={mark}
          alt=""
          className="block h-[46px] w-[112px] flex-none object-contain object-left"
        />
        <section className="min-h-0 flex-none">
          {fields.company ? (
            <p
              className={cn(
                'line-clamp-2 max-w-[92%] leading-[1.08] font-semibold break-words tracking-[-0.035em] text-(--card-ink)',
                fields.company.length > 26 ? 'text-[44px]' : 'text-[58px]',
              )}
            >
              {fields.company}
            </p>
          ) : null}
          {fields.tagline ? (
            <p className="mt-[18px] line-clamp-2 max-w-[80%] text-[21px] leading-[1.4] break-words text-(--card-muted)">
              {fields.tagline}
            </p>
          ) : null}
        </section>
      </section>
    )
  }

  return (
    <section className="flex h-full min-h-0 flex-col justify-between">
      <header className="min-w-0 flex-none">
        {fields.name ? (
          <p
            className={cn(
              'line-clamp-2 leading-[1.05] font-semibold break-words tracking-[-0.02em] text-(--card-ink)',
              fields.name.length > 12 ? 'text-[28px]' : 'text-[42px]',
            )}
          >
            {fields.name}
          </p>
        ) : null}
        {fields.title ? (
          <p className="mt-[8px] line-clamp-1 text-[20px] leading-[1.25] break-words text-(--card-muted)">
            {fields.title}
          </p>
        ) : null}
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
                  row.key === 'address' || row.key === 'email' || row.key === 'site'
                    ? 'line-clamp-2'
                    : 'line-clamp-1',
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

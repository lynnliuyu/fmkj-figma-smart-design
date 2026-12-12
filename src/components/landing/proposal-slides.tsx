'use client'

/* eslint-disable @next/next/no-img-element -- 1440×960 方案画布同源静态图片直接渲染以保持与打印导出完全一致 */
import { memo, useMemo } from 'react'

import { effectiveStripWidthScale, sheetSymbolScaleFactor } from '@/board/core/scale'
import { deviceSymbolScale } from '@/board/core/symbols'
import { LightStripSvgGroup, resolveNormStripPoints } from '@/components/light-strip-svg-group'
import { PointMarker } from '@/components/point-marker'
import { brandLatin, DocCheckbox } from '@/documents/parts'
import type { CompanyInfo } from '@/lib/cached-data'
import { DEFAULT_PAYMENTS, paymentAmounts } from '@/lib/contracts'
import { categoryOfType, DEVICE_CATEGORIES } from '@/lib/device-types'
import type { LandingShowcase } from '@/lib/landing-showcase'
import { markerSrc } from '@/lib/point-marker-data'
import { yuan } from '@/lib/quotes'
import { cn } from '@/lib/utils'
import type { DeckTheme } from '@/plugins/proposal/deck/themes'

import { TopologyDiagram, type ShowcaseTopology } from './proposal-topology'
import { money } from './section'
import {
  AP_TYPES,
  buildLineByType,
  codeRange,
  deviceTypeName,
  SWITCH_TYPES,
  type DemoFacts,
} from './showcase-shared'

export type ChapterId = 'cover' | 'plan' | 'system' | 'zone' | 'service'

/**
 * 方案演示单页画布（memoized）：
 * 接收外部预计算的 `facts` 与 `topology`，切换缩略图页码时不会重算数据或重绘未变缩略图。
 */
export const ShowcaseSlide = memo(function ShowcaseSlide({
  data,
  company,
  theme,
  facts,
  topology,
  chapterId,
  pageNo,
  pageTotal,
}: {
  data: LandingShowcase
  company: CompanyInfo
  theme: DeckTheme
  facts: DemoFacts
  topology: ShowcaseTopology
  chapterId: ChapterId
  pageNo: string
  pageTotal: string
}) {
  const totalAmount = data.quote?.total ?? 0
  const place =
    [data.project.community, data.project.address].filter(Boolean).join('') || data.project.name
  const customer = data.project.customer || '业主'
  const layoutText = `${data.sheets.length}层 · ${data.roomCount}个空间`
  const tagline = [brandLatin(company.name), theme.tagline].filter(Boolean).join('  /  ')

  if (chapterId === 'cover') {
    return (
      <CoverSlide
        company={company}
        theme={theme}
        place={place}
        customer={customer}
        layoutText={layoutText}
        pointCount={data.pointCount}
        roomCount={data.roomCount}
        totalAmount={totalAmount}
        tagline={tagline}
        pageNo={pageNo}
        pageTotal={pageTotal}
        isDemo={Boolean(data.isDemo)}
      />
    )
  }

  return (
    <div className="relative flex size-full flex-col gap-[24px] overflow-hidden px-[56px] pt-[36px] pb-[72px]">
      {/* 页眉 */}
      <div className="flex h-[32px] w-full shrink-0 items-center justify-between">
        <SlideBrand company={company} theme={theme} />
        <p
          className={cn(
            'doc-latin text-[11px] text-doc-muted',
            theme.trackedTagline && 'tracking-[0.18em]',
          )}
        >
          {tagline}
        </p>
      </div>

      {chapterId === 'system' ? (
        <SystemSlide data={data} theme={theme} facts={facts} topology={topology} no={pageNo} />
      ) : chapterId === 'plan' ? (
        <PlanSlide data={data} theme={theme} facts={facts} no={pageNo} />
      ) : chapterId === 'zone' ? (
        <ZoneSlide data={data} theme={theme} no={pageNo} />
      ) : (
        <ServiceSlide
          data={data}
          company={company}
          theme={theme}
          facts={facts}
          totalAmount={totalAmount}
          no={pageNo}
        />
      )}

      {/* 页脚 */}
      <div className="absolute inset-x-[56px] top-[906px] flex flex-col gap-[12px]">
        <div className="h-px w-full bg-doc-rule" />
        <div className="flex w-full items-start justify-between text-[11px] text-doc-muted">
          <p>{`${place} / ${customer}　 ·　 ${data.project.platform ? `${data.project.platform} · ` : ''}全屋智能设计方案`}</p>
          <p className="doc-latin">
            {data.isDemo ? 'QX-DEMO / V1.0' : `${brandLatin(company.name) || 'FMKJ'} / V1.0`}
          </p>
          <p className="doc-latin text-[12px] text-doc-ink">{`${pageNo} / ${pageTotal}`}</p>
        </div>
      </div>
    </div>
  )
})

function SystemSlide({
  data,
  theme,
  facts,
  topology,
  no,
}: {
  data: LandingShowcase
  theme: DeckTheme
  facts: DemoFacts
  topology: ShowcaseTopology
  no: string
}) {
  const systemNotes = [
    `同为${facts.protocol}不代表必然兼容；设备接入、场景指令与状态回传均以清单及联调结果确认。`,
    [
      facts.has(...SWITCH_TYPES) ? '开关仅开关灯，不默认支持调光调色' : '',
      facts.has('curtain-track') ? '电动窗帘须复核轨道匹配、行程与窗帘盒供电' : '',
      facts.has(...AP_TYPES) ? 'AP 漫游与无线覆盖须到场实测调优' : '',
    ]
      .filter(Boolean)
      .join('；'),
    '全部设备位置与供电条件以现场勘测复核为准。',
  ].filter(Boolean)

  return (
    <>
      <SlideChapter
        theme={theme}
        no={no}
        title="连接有章法，能力有边界。"
        subtitle="网络、中控与设备架构 / 先确认兼容，再联调场景"
        tag="SYSTEM & DEVICES"
      />
      <div className="flex min-h-0 w-full flex-1 items-start gap-[32px] overflow-hidden">
        <div className="flex w-[604px] shrink-0 flex-col gap-[16px]">
          <div className="flex items-baseline justify-between">
            <p className="doc-display text-[20px]">网络与中控拓扑</p>
            <p className="doc-body text-[13px] text-doc-accent">
              AC 控制 + {topology.apRooms.length} 间 AP 房间拓扑 / 中控架构
            </p>
          </div>
          <TopologyDiagram topology={topology} />
          <div className="flex flex-col gap-[6px] rounded-(--deck-radius-sm) border border-(--deck-panel-border) bg-(--deck-panel) px-[20px] py-[14px]">
            <p className="doc-strong text-[14px]">本地执行 ≠ 无条件断网可用</p>
            <p className="doc-body text-[12.5px] leading-[1.6] text-doc-muted">
              具体是否可用，以现场断网实测为准。
            </p>
          </div>
        </div>

        <div className="flex w-[692px] shrink-0 flex-col gap-[16px] overflow-hidden">
          <div className="flex items-baseline justify-between">
            <p className="doc-display text-[20px]">本次设备清单</p>
            <p className="doc-body text-[13px] text-doc-accent">
              按类别汇总 / 共 {data.pointCount} 台/只设备
            </p>
          </div>
          <div className="overflow-hidden rounded-(--deck-radius-sm) border border-doc-rule">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-doc-head text-left text-doc-head-fg">
                  <th className="w-[88px] px-3 py-2.5 font-medium">条目</th>
                  <th className="w-[160px] px-3 py-2.5 font-medium">系统类别 / 数量</th>
                  <th className="px-3 py-2.5 font-medium">代表产品与品牌</th>
                  <th className="w-[150px] px-3 py-2.5 text-right font-medium">系统小计</th>
                </tr>
              </thead>
              <tbody>
                {DEVICE_CATEGORIES.map((c, idx) => {
                  const lines = (data.quote?.lines ?? []).filter(
                    (l) => categoryOfType(l.type)?.slug === c.slug,
                  )
                  if (!lines.length) return null
                  const count = lines.reduce((s, l) => s + l.qty, 0)
                  const sub = lines.reduce((s, l) => s + l.price * l.qty, 0)
                  return (
                    <tr
                      key={c.slug}
                      className={cn(
                        'h-[42px] border-b border-doc-rule',
                        idx % 2 === 1 && 'bg-(--deck-box)/50',
                      )}
                    >
                      <td className="doc-latin px-3 text-doc-accent">Q0{idx + 1}</td>
                      <td className="doc-body px-3">
                        {c.name} ×{count}
                      </td>
                      <td className="doc-body truncate px-3 text-doc-ink/90">
                        {lines[0]?.name}
                        {lines.length > 1 ? ` 等 ${lines.length} 款` : ''}
                      </td>
                      <td className="doc-latin px-3 text-right tabular-nums">{yuan(sub)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="doc-display mt-[4px] text-[18px]">实施前，逐项确认</p>
          <ol className="doc-body flex flex-col gap-[8px] text-[13.5px] leading-[1.6] text-doc-muted">
            {systemNotes.map((n, i) => (
              <li key={n}>
                {'①②③'[i]} {n.endsWith('。') ? n : `${n}。`}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  )
}

function SlideBrand({
  company,
  theme,
  large = false,
}: {
  company: CompanyInfo
  theme: DeckTheme
  large?: boolean
}) {
  return (
    <div className="flex items-center gap-[10px]">
      {company.logo ? (
        <img
          src={company.logo.url}
          alt={company.name}
          className={cn('w-auto object-contain', large ? 'h-[28px]' : 'h-[22px]')}
        />
      ) : (
        <span
          aria-hidden
          className={cn(
            'shrink-0',
            large ? 'size-[26px]' : 'size-[22px]',
            theme.brandMark === 'outline'
              ? 'border border-doc-accent'
              : 'bg-linear-to-r from-doc-soft to-doc-soft-to',
            theme.rounded && 'rounded-full',
          )}
        />
      )}
      <p
        className={cn(
          'doc-display leading-normal whitespace-nowrap',
          large ? 'text-[21px]' : 'text-[17px]',
        )}
      >
        {company.name}
      </p>
    </div>
  )
}

function SlideChapter({
  theme,
  no,
  title,
  subtitle,
  tag,
}: {
  theme: DeckTheme
  no: string
  title: string
  subtitle: string
  tag: string
}) {
  if (theme.chapter === 'eyebrow') {
    return (
      <div className="flex h-[92px] w-full shrink-0 items-end gap-[24px] overflow-hidden">
        <div className="flex min-w-px flex-1 flex-col gap-[4px] overflow-hidden">
          <p className="doc-latin text-[11px] tracking-[0.32em] text-doc-accent">{`CHAPTER ${no}  ·  ${tag}`}</p>
          <p className="doc-display truncate text-[36px] leading-[1.3]">{title}</p>
          <p className="doc-body truncate text-[14px] text-doc-muted">{subtitle}</p>
        </div>
        <p className="doc-numeral text-[96px] leading-[0.8] text-doc-accent/25">{no}</p>
      </div>
    )
  }
  if (theme.chapter === 'badge') {
    return (
      <div className="flex h-[92px] w-full shrink-0 items-end gap-[22px] overflow-hidden">
        <span className="doc-numeral mb-[2px] flex size-[72px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-doc-accent text-[28px] text-doc-accent">
          {no}
        </span>
        <div className="flex min-w-px flex-1 flex-col gap-[6px] overflow-hidden">
          <p className="doc-display truncate text-[38px] leading-[1.25]">{title}</p>
          <p className="doc-body truncate text-[14px] text-doc-muted">{subtitle}</p>
        </div>
        <p className="doc-latin text-[11px] tracking-[0.22em] text-doc-accent">{tag}</p>
      </div>
    )
  }
  return (
    <div className="flex h-[92px] w-full shrink-0 items-end gap-[24px] overflow-hidden">
      <p className="doc-numeral text-[88px] leading-[0.85] text-doc-accent">{no}</p>
      <div className="flex min-w-px flex-1 flex-col gap-[6px] overflow-hidden">
        <p className="doc-display truncate text-[38px] leading-[1.25]">{title}</p>
        <p className="doc-body truncate text-[14px] text-doc-muted">{subtitle}</p>
      </div>
      <p className="doc-latin text-[11px] tracking-[0.18em] text-doc-muted">{tag}</p>
    </div>
  )
}

function CoverFooter({
  tagline,
  pageNo,
  pageTotal,
}: {
  tagline: string
  pageNo: string
  pageTotal: string
}) {
  return (
    <div className="absolute inset-x-[56px] top-[906px] flex justify-between text-[11px] text-doc-muted">
      <p className="doc-latin">{tagline}</p>
      <p className="doc-latin text-[12px] text-doc-ink">{`${pageNo} / ${pageTotal}`}</p>
    </div>
  )
}

function CoverSlide({
  company,
  theme,
  place,
  customer,
  layoutText,
  pointCount,
  roomCount,
  totalAmount,
  tagline,
  pageNo,
  pageTotal,
  isDemo,
}: {
  company: CompanyInfo
  theme: DeckTheme
  place: string
  customer: string
  layoutText: string
  pointCount: number
  roomCount: number
  totalAmount: number
  tagline: string
  pageNo: string
  pageTotal: string
  isDemo: boolean
}) {
  const tags = ['生活场景', `${pointCount}点位设计`, '透明报价', '安心交付']
  if (theme.cover === 'immersive') {
    return (
      <div className="relative size-full overflow-hidden">
        <img src={theme.coverPhoto} alt="" className="absolute inset-0 size-full object-cover" />
        <div
          aria-hidden
          className="absolute inset-0 bg-linear-to-r from-doc-paper via-doc-paper/80 to-doc-paper/10"
        />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-[420px] bg-linear-to-t from-doc-paper via-doc-paper/85 to-transparent"
        />
        <div className="absolute inset-x-[56px] top-[36px] flex h-[34px] items-center justify-between">
          <SlideBrand company={company} theme={theme} large />
          <p className="doc-latin text-[11px] tracking-[0.28em] text-doc-accent">
            {theme.coverTagline}
          </p>
        </div>
        <div className="absolute top-[250px] left-[56px] w-[760px]">
          <p className="doc-latin text-[12px] tracking-[0.36em] text-doc-accent">
            SMART LIVING PROPOSAL
          </p>
          <h1 className="doc-display mt-[24px] text-[64px] leading-[1.2]">{theme.headline}</h1>
          <span aria-hidden className="mt-[28px] block h-px w-[120px] bg-doc-accent" />
          <p className="doc-body mt-[24px] text-[22px]">全屋智能 · 点位设计与服务报价</p>
          <p className="doc-body mt-[10px] text-[14px] text-doc-muted">{tags.join('　·　')}</p>
        </div>
        <div className="absolute inset-x-[56px] top-[748px] grid grid-cols-4 gap-[32px] border-t border-doc-accent/40 pt-[22px]">
          {[
            ['PROJECT', place],
            ['CLIENT', `${customer} / ${layoutText}`],
            ['SCALE', `${roomCount}个空间 · ${pointCount}个点位`],
            ['INVESTMENT', money(totalAmount)],
          ].map(([k, v]) => (
            <div key={k}>
              <p className="doc-latin text-[10.5px] tracking-[0.3em] text-doc-accent">{k}</p>
              <p
                className={
                  k === 'INVESTMENT'
                    ? 'doc-numeral mt-[8px] text-[24px] text-doc-accent'
                    : 'doc-body mt-[10px] text-[16px]'
                }
              >
                {v}
              </p>
            </div>
          ))}
        </div>
        <CoverFooter tagline={tagline} pageNo={pageNo} pageTotal={pageTotal} />
      </div>
    )
  }

  return (
    <div className="relative size-full overflow-hidden">
      <div className="absolute inset-x-[56px] top-[28px] flex h-[34px] items-center justify-between">
        <SlideBrand company={company} theme={theme} large />
        <p className="doc-latin text-[12px] text-doc-muted">{theme.coverTagline}</p>
      </div>
      <div className="absolute inset-x-0 top-[90px] h-[520px] overflow-hidden">
        <img src={theme.coverPhoto} alt="" className="size-full object-cover" />
        <span className="doc-body absolute bottom-[26px] left-[56px] bg-white px-[12px] py-[5px] text-[11px] text-[#252523]">
          {theme.photoNote}
        </span>
      </div>
      <div className="absolute top-[648px] left-[56px] w-[830px]">
        <h1 className="doc-display text-[56px] leading-[1.25]">{theme.headline}</h1>
        <p className="doc-body mt-[14px] text-[24px]">全屋智能 · 点位设计与服务报价</p>
        <div className="mt-[16px] flex items-center gap-[20px]">
          <span
            aria-hidden
            className="h-[3px] w-[100px] bg-linear-to-r from-doc-soft to-doc-soft-to"
          />
          <p className="doc-body text-[14px] text-doc-muted">{tags.join('　 /　 ')}</p>
        </div>
      </div>
      <div className="absolute top-[650px] left-[930px] flex w-[454px] flex-col gap-[6px] border-l border-doc-rule pl-[28px]">
        <p className="doc-strong truncate text-[24px]">{place}</p>
        <p className="doc-body truncate text-[17px] text-doc-muted">{`${customer}　/　${layoutText}`}</p>
        <p className="doc-latin text-[13px] text-doc-muted">
          {isDemo
            ? `QX-DEMO · V1.0 · 预算 ${money(totalAmount)}`
            : `V1.0 · 预算 ${money(totalAmount)}`}
        </p>
        <p className="doc-body truncate text-[13px] text-doc-accent">{`${pointCount} 个智能点位 · 全屋智能设计方案`}</p>
      </div>
      <CoverFooter tagline={tagline} pageNo={pageNo} pageTotal={pageTotal} />
    </div>
  )
}

function PlanSlide({
  data,
  theme,
  facts,
  no,
}: {
  data: LandingShowcase
  theme: DeckTheme
  facts: DemoFacts
  no: string
}) {
  const sheet = data.sheets[0]
  const needs: [string, string][] = [
    [
      '生活需求',
      facts.has('smart-lock', 'contact-sensor', 'doorbell')
        ? '回家有光，离家少牵挂'
        : facts.has('curtain-track')
          ? '灯光窗帘，一键随心'
          : '常用灯光，触手可及',
    ],
    [
      '休息需求',
      facts.bedrooms
        ? `${facts.bedrooms > 1 ? `${facts.bedrooms} 间卧室` : '卧室'}一键关灯入睡`
        : '夜间起居更安心',
    ],
    ['网络底座', facts.has(...AP_TYPES) ? 'AC 管控 + 全屋 AP 漫游' : '路由覆盖，按需扩展 AP'],
    ['配置原则', '够用、可维护、边界清楚'],
  ]
  const roomSummary = useMemo(() => {
    if (!sheet) return []
    const map = new Map<
      string,
      { name: string; deviceTypes: string[]; types: Set<string>; count: number }
    >()
    for (const p of sheet.points) {
      const r = p.room || '公共区域'
      const cur = map.get(r) ?? { name: r, deviceTypes: [], types: new Set<string>(), count: 0 }
      cur.count += 1
      if (!cur.deviceTypes.includes(p.type)) cur.deviceTypes.push(p.type)
      cur.types.add(deviceTypeName(p.type))
      map.set(r, cur)
    }
    return [...map.values()].slice(0, 8)
  }, [sheet])

  if (!sheet) return null
  const sw = sheet.width && sheet.width > 0 ? sheet.width : 1200
  const sh = sheet.height && sheet.height > 0 ? sheet.height : 800
  const sf = sheetSymbolScaleFactor(sheet.mmPerUnit)
  const stripScale = effectiveStripWidthScale(sheet.mmPerUnit)
  return (
    <>
      <SlideChapter
        theme={theme}
        no={no}
        title={`${sheet.floor} · 住宅平面与点位索引`}
        subtitle={`${sheet.name} / 本层共 ${sheet.points.length} 个点位，图面代号与设备清单、报价单一一对应`}
        tag="RESIDENTIAL PLAN"
      />
      <div className="grid h-[74px] w-full shrink-0 grid-cols-4 overflow-hidden rounded-(--deck-radius-sm) border border-(--deck-panel-border) bg-linear-to-r from-doc-soft to-doc-soft-to">
        {needs.map(([k, v]) => (
          <div key={k} className="flex flex-col justify-center gap-[4px] px-[22px]">
            <p className="doc-body text-[12px] text-doc-muted">{k}</p>
            <p className="doc-strong truncate text-[17px]">{v}</p>
          </div>
        ))}
      </div>
      <div className="flex min-h-0 flex-1 items-stretch gap-[28px] overflow-hidden">
        <div className="relative flex flex-1 items-center justify-center overflow-hidden rounded-(--deck-radius) border border-(--deck-card-border) bg-white p-4">
          <div
            className="relative max-h-full max-w-full"
            style={{
              aspectRatio: `${sw} / ${sh}`,
              width: sw >= sh ? '100%' : 'auto',
              height: sh > sw ? '100%' : 'auto',
            }}
          >
            <img src={sheet.url} alt={sheet.name} className="size-full object-contain opacity-75" />
            <svg
              viewBox={`0 0 ${sw} ${sh}`}
              className="pointer-events-none absolute inset-0 size-full"
              aria-hidden
            >
              {sheet.points
                .filter((p) => p.type === 'light-strip')
                .map((p) => (
                  <LightStripSvgGroup
                    key={p.id}
                    pts={resolveNormStripPoints(p, sw, sh)}
                    widthScale={stripScale}
                    lengthMm={p.stripPath ? (p.stripLengthMm ?? null) : null}
                  />
                ))}
            </svg>
            <div className="pointer-events-none absolute inset-0">
              {sheet.points
                .filter((p) => p.type !== 'light-strip')
                .map((p) => {
                  const px = Math.max(10, Math.round(22 * deviceSymbolScale(p.type) * sf))
                  return (
                    <img
                      key={p.id}
                      src={markerSrc(p.type)}
                      alt=""
                      className="absolute -translate-x-1/2 -translate-y-1/2 object-contain"
                      style={{
                        width: `${px}px`,
                        height: `${px}px`,
                        left: `${(p.rx * 100).toFixed(2)}%`,
                        top: `${(p.ry * 100).toFixed(2)}%`,
                      }}
                    />
                  )
                })}
            </div>
          </div>
        </div>
        <div className="flex w-[520px] shrink-0 flex-col gap-[12px]">
          <div className="flex items-baseline justify-between">
            <p className="doc-display text-[19px]">分房间点位索引</p>
            <p className="doc-body text-[12.5px] text-doc-accent">
              {roomSummary.length} 个主要空间
            </p>
          </div>
          <div className="overflow-hidden rounded-(--deck-radius-sm) border border-doc-rule">
            <table className="w-full border-collapse text-[12.5px]">
              <thead>
                <tr className="bg-doc-head text-left text-doc-head-fg">
                  <th className="w-[96px] px-3 py-2 font-medium">空间</th>
                  <th className="w-[110px] px-3 py-2 font-medium">设备图标</th>
                  <th className="px-3 py-2 font-medium">包含设备</th>
                  <th className="w-[64px] px-3 py-2 text-right font-medium">数量</th>
                </tr>
              </thead>
              <tbody>
                {roomSummary.map((r, i) => (
                  <tr
                    key={r.name}
                    className={cn(
                      'h-[38px] border-b border-doc-rule',
                      i % 2 === 1 && 'bg-(--deck-box)/50',
                    )}
                  >
                    <td className="doc-strong px-3">{r.name}</td>
                    <td className="px-3">
                      <span className="flex items-center -space-x-1">
                        {r.deviceTypes.slice(0, 4).map((dt) => (
                          <PointMarker
                            key={dt}
                            type={dt}
                            className="size-5 rounded-full ring-1 ring-white"
                          />
                        ))}
                      </span>
                    </td>
                    <td className="doc-body truncate px-3 text-doc-muted">
                      {[...r.types].slice(0, 3).join('、')}
                    </td>
                    <td className="doc-latin px-3 text-right tabular-nums">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  )
}

/** 进门章节：一层玄关 / 客厅 / 餐厅里点位最多的两间，只列真实设备与报价型号 */
function ZoneSlide({ data, theme, no }: { data: LandingShowcase; theme: DeckTheme; no: string }) {
  const sheet = data.sheets[0]
  const rooms = useMemo(() => {
    const byRoom = new Map<string, NonNullable<typeof sheet>['points']>()
    for (const p of sheet?.points ?? []) {
      if (!p.room) continue
      const list = byRoom.get(p.room)
      if (list) list.push(p)
      else byRoom.set(p.room, [p])
    }
    const prefer = ['玄关', '客厅', '餐厅']
    const rank = (name: string) => {
      const i = prefer.findIndex((k) => name.includes(k))
      return i === -1 ? prefer.length : i
    }
    return [...byRoom.entries()]
      .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].length - a[1].length)
      .slice(0, 2)
      .map(([name, pts]) => ({ name, pts }))
  }, [sheet])
  const lineByType = useMemo(() => buildLineByType(data.quote?.lines), [data.quote?.lines])
  const composition = useMemo(() => {
    const byType = new Map<string, string[]>()
    for (const r of rooms) {
      for (const p of r.pts) {
        const list = byType.get(p.type)
        if (list) list.push(p.code)
        else byType.set(p.type, [p.code])
      }
    }
    return [...byType.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6)
  }, [rooms])
  if (!sheet || !rooms.length) return null
  const floor = sheet.floor
  return (
    <>
      <SlideChapter
        theme={theme}
        no={no}
        title="进门的那一刻，生活开始切换。"
        subtitle={`${floor} · ${rooms.map((r) => r.name).join('、')} / 共 ${rooms.reduce((s, r) => s + r.pts.length, 0)} 个点位`}
        tag="ARRIVE & LIVING"
      />
      <div className="grid min-h-0 flex-1 grid-cols-12 gap-[28px] overflow-hidden">
        <div className="col-span-7 flex flex-col gap-[16px]">
          <div className="relative h-[440px] shrink-0 overflow-hidden rounded-(--deck-radius)">
            <img src="/proposal/photos/living.webp" alt="" className="size-full object-cover" />
            <span className="doc-body absolute bottom-4 left-4 bg-white/90 px-3 py-1 text-[11px] text-[#252523]">
              {theme.photoNote}
            </span>
          </div>
          <div className="grid grid-cols-2 items-start gap-[16px]">
            {rooms.map((r) => {
              const types = new Map<string, number>()
              for (const p of r.pts) types.set(p.type, (types.get(p.type) ?? 0) + 1)
              return (
                <div
                  key={r.name}
                  className="flex flex-col gap-[12px] rounded-(--deck-radius-sm) border border-doc-rule bg-(--deck-card) p-[18px]"
                >
                  <div className="flex items-baseline justify-between border-b border-doc-rule pb-2">
                    <span className="doc-strong text-[16px]">
                      {floor} · {r.name}
                    </span>
                    <span className="doc-latin text-[12px] text-doc-accent">
                      {r.pts.length} 个点位
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[12px] text-doc-muted">
                    {[...types.entries()].map(([type, n]) => (
                      <span
                        key={type}
                        className="inline-flex items-center gap-1 rounded bg-(--deck-box) px-2 py-0.5"
                      >
                        <PointMarker type={type} className="size-3.5" />
                        <span>{deviceTypeName(type)}</span>
                        <span className="doc-latin text-doc-accent">×{n}</span>
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-doc-muted">
                    点位代号：{codeRange(r.pts.map((p) => p.code))}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
        <div className="col-span-5 flex flex-col gap-[16px]">
          <p className="doc-display text-[20px]">本空间设备与型号</p>
          {composition.map(([type, codes]) => {
            const line = lineByType.get(type)
            return (
              <div
                key={type}
                className="flex items-center gap-[14px] rounded-(--deck-radius-sm) border border-(--deck-panel-border) bg-(--deck-panel) px-[18px] py-[14px]"
              >
                <PointMarker type={type} className="size-[28px] shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="doc-strong truncate text-[15px]">
                    {deviceTypeName(type)} ×{codes.length}
                  </p>
                  <p className="doc-body truncate text-[12.5px] text-doc-muted">
                    {line?.name ?? '待选型'}
                  </p>
                </div>
                <span className="doc-latin shrink-0 text-[12px] text-doc-accent">
                  {codeRange(codes)}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

function ServiceSlide({
  data,
  company,
  theme,
  facts,
  totalAmount,
  no,
}: {
  data: LandingShowcase
  company: CompanyInfo
  theme: DeckTheme
  facts: DemoFacts
  totalAmount: number
  no: string
}) {
  const amounts = paymentAmounts(totalAmount, DEFAULT_PAYMENTS)
  // 共同验收清单：与方案「服务交付」页同一套规则（lib/project-docs acceptanceChecks），按项目实际设备生成
  const switches = facts.count(SWITCH_TYPES)
  const curtains = facts.count(['curtain-track'])
  const tests = [
    switches ? `${switches}只开关` : null,
    curtains ? `${curtains}处窗帘行程` : null,
    facts.count(['contact-sensor']) ? '门磁开合状态' : null,
    facts.count(['smart-lock']) ? '门锁开锁与告警' : null,
  ].filter(Boolean)
  const checks = [
    `核对${data.pointCount}台/只设备的编号、型号、位置与数量。`,
    tests.length ? `测试${tests.join('、')}。` : '测试全部设备的手动与手机控制。',
    facts.has(...AP_TYPES) ? '实测 AC 控制器与各房间 AP 的漫游切换。' : null,
    facts.count(['water-sensor'])
      ? '模拟水浸、复位及手机通知，记录网络依赖。'
      : facts.count(['smoke-sensor'])
        ? '模拟烟雾报警、复位及手机通知，记录网络依赖。'
        : facts.count(['motion-sensor'])
          ? '模拟人体传感器触发、复位及手机通知。'
          : null,
    '测试网络覆盖与断网表现，明确本地可用范围。',
    '账号绑定业主，移交清单、配置备份与维护说明。',
  ].filter((v): v is string => Boolean(v))

  return (
    <>
      <SlideChapter
        theme={theme}
        no={no}
        title="交付有标准，验收有记录。"
        subtitle="四步标准服务流程 / 现场逐项打勾验收 / 合同付款节点清晰透明"
        tag="SERVICE & DELIVERY"
      />
      <div className="grid grid-cols-4 gap-[16px]">
        {[
          ['01', '现场勘测', '复核户型、零火线供电、弱电箱六类网线与安装条件'],
          ['02', '方案确认', `核对 ${data.pointCount} 个点位、网络拓扑、产品型号及报价边界`],
          ['03', '安装联调', '设备到场开箱核验，按图逐点安装、配网与场景联调'],
          ['04', '验收培训', '双方现场逐项打勾测试，移交账号、点位图与质保凭证'],
        ].map(([stepNo, title, sub]) => (
          <div
            key={stepNo}
            className="rounded-(--deck-radius-sm) border border-doc-rule bg-(--deck-card) p-[18px]"
          >
            <p className="doc-latin text-[12px] text-doc-accent">STEP {stepNo}</p>
            <p className="doc-strong mt-1 text-[17px]">{title}</p>
            <p className="doc-body mt-1.5 text-[12.5px] leading-relaxed text-doc-muted">{sub}</p>
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-12 gap-[28px]">
        <div className="col-span-6 flex flex-col gap-[12px]">
          <p className="doc-display text-[19px]">共同验收清单</p>
          <div className="flex flex-col gap-[16px] rounded-(--deck-radius-sm) border border-doc-rule bg-(--deck-card) p-[20px] text-[13px]">
            {checks.map((line) => (
              <div key={line} className="flex items-start gap-3">
                <DocCheckbox className="text-doc-accent" />
                <span>{line}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="col-span-6 flex flex-col gap-[12px]">
          <div className="flex items-baseline justify-between">
            <p className="doc-display text-[19px]">付款节点</p>
            <p className="doc-body text-[13px] text-doc-accent">方案总计 {yuan(totalAmount)}</p>
          </div>
          <div className="overflow-hidden rounded-(--deck-radius-sm) border border-doc-rule">
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-doc-head text-left text-doc-head-fg">
                  <th className="px-3 py-2 font-medium">阶段</th>
                  <th className="w-[80px] px-3 py-2 text-right font-medium">比例</th>
                  <th className="w-[140px] px-3 py-2 text-right font-medium">应付金额</th>
                </tr>
              </thead>
              <tbody>
                {DEFAULT_PAYMENTS.map((p, i) => (
                  <tr key={p.name} className="h-[42px] border-b border-doc-rule">
                    <td className="px-3">{p.name}</td>
                    <td className="doc-latin px-3 text-right tabular-nums">{p.percent}%</td>
                    <td className="doc-latin px-3 text-right font-medium tabular-nums text-doc-accent">
                      {yuan(amounts[i] ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {company.phone || company.address ? (
            <div className="rounded-(--deck-radius-sm) bg-linear-to-r from-doc-soft to-doc-soft-to p-[20px]">
              <p className="doc-strong text-[15px]">{company.name}</p>
              <p className="doc-body mt-1 text-[12.5px] text-doc-muted">
                {[company.phone, company.address].filter(Boolean).join('　·　')}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}

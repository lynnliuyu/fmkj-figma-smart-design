'use client'

import { useMemo, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileText,
  Layers,
  MapPin,
  Move3d,
  Play,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react'

import { APP_NAME } from '@/lib/brand'
import { rmbUpper } from '@/lib/contracts'
import { demoQuoteNumber } from '@/lib/demo-print-docs'
import {
  DESKTOP_DOWNLOADS_PATH,
  formatBytes,
  type DesktopAsset,
} from '@/lib/desktop-release-shared'

import { DemoPrintLinks } from './demo-print-links'
import {
  AUTOMATION_SCRIPTS,
  DELIVERY_PACKAGE_ITEMS,
  LINKABLE_HOME_APPLIANCES,
  PAYMENT_MILESTONES,
  QUOTE_ECOSYSTEM_PLANS,
  REFERENCE_RESIDENCE_META,
  REFERENCE_RESIDENCE_ROOMS,
  ROUGH_IN_STANDARDS,
  SMART_SUBSYSTEMS,
  computeEcosystemGrandTotal,
  computeEcosystemHardwareTotal,
  computeEcosystemPricePerSqm,
  computeEcosystemServiceTotal,
  formatCny,
  getQuoteEcosystemPlan,
  groupEcosystemItemsByRoom,
  groupEcosystemItemsBySystem,
  type AutomationScriptSpec,
  type ProposalDrawerTabId,
  type QuoteEcosystemId,
  type QuoteGroupView,
  type QuoteViewMode,
} from './stage-data'

const SUBSYSTEM_MAP = new Map(SMART_SUBSYSTEMS.map((s) => [s.id, s]))
const ROOM_MAP = new Map(REFERENCE_RESIDENCE_ROOMS.map((r) => [r.id, r]))

const WORKFLOW_PILLARS = [
  ['01', '2D 平面图输入', '支持手机翻拍、物业纸质图与 CAD 截图'],
  ['02', '规范化重建', '自动对齐外墙、门窗洞口与十区尺标'],
  ['03', '智能点位布局', '灯、窗、风、暖、网、锁十区精准落位'],
  ['04', '实时 3D 生长', '家居先于墙面升起，光影与水地暖实时可控'],
  ['05', '单源智能报价', '双品牌生态与业主/留白双版实时联动'],
  ['06', '整套交付方案', '3D 漫游、报价单、水电交底图同步输出'],
] as const

const DRAWER_TABS: readonly {
  id: ProposalDrawerTabId
  label: string
  shortLabel: string
  Icon: typeof FileText
}[] = [
  { id: 'quote', label: '选品与报价单', shortLabel: '选品报价', Icon: FileText },
  { id: 'automation', label: '自动化剧本', shortLabel: '自动剧本', Icon: Zap },
  { id: 'roughin', label: '水电与施工交底', shortLabel: '施工交底', Icon: Wrench },
  { id: 'delivery', label: '十区点位与交付', shortLabel: '十区交付', Icon: ClipboardCheck },
]

const BLUE_CTA_CLS =
  'inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0071E3] px-4 py-1.5 text-[12.5px] font-medium text-white hover:bg-[#0077ED]'
const SECTION_H3_CLS = 'text-[16px] font-semibold tracking-[-0.015em]'

export interface ProposalDrawerProps {
  isDarkChrome: boolean
  referenceSample?: boolean
  ecosystemId: QuoteEcosystemId
  onEcosystemChange: (id: QuoteEcosystemId) => void
  quoteMode: QuoteViewMode
  onQuoteModeChange: (mode: QuoteViewMode) => void
  focusedRoomId: string | null
  onClose: () => void
  onReturnTo3D: () => void
  onFocusRoom: (roomId: string) => void
  onPreviewAutomationScript: (script: AutomationScriptSpec) => void
  desktopVersion: string | null
  hasDesktopRelease: boolean
  winAsset: DesktopAsset | null
  macArmAsset: DesktopAsset | null
  wechatQrUrl: string
  wechatQrCaption: string
}

/** 《全屋智能交付方案书》4 标签滑出式专业抽屉（选品报价 / 自动剧本 / 施工交底 / 十区交付）。 */
export function ProposalDrawer({
  isDarkChrome,
  referenceSample = false,
  ecosystemId,
  onEcosystemChange,
  quoteMode,
  onQuoteModeChange,
  focusedRoomId,
  onClose,
  onReturnTo3D,
  onFocusRoom,
  onPreviewAutomationScript,
  desktopVersion,
  hasDesktopRelease,
  winAsset,
  macArmAsset,
  wechatQrUrl,
  wechatQrCaption,
}: ProposalDrawerProps) {
  const [activeTab, setActiveTab] = useState<ProposalDrawerTabId>('quote')
  const [groupView, setGroupView] = useState<QuoteGroupView>('system')

  const plan = useMemo(() => getQuoteEcosystemPlan(ecosystemId), [ecosystemId])
  const hardwareTotal = useMemo(() => computeEcosystemHardwareTotal(plan), [plan])
  const serviceTotal = useMemo(() => computeEcosystemServiceTotal(plan), [plan])
  const grandTotal = useMemo(() => computeEcosystemGrandTotal(plan), [plan])
  const pricePerSqm = useMemo(
    () => computeEcosystemPricePerSqm(plan, REFERENCE_RESIDENCE_META.areaSqm),
    [plan],
  )
  const systemGroups = useMemo(() => groupEcosystemItemsBySystem(plan), [plan])
  const roomGroups = useMemo(
    () => groupEcosystemItemsByRoom(plan, REFERENCE_RESIDENCE_ROOMS),
    [plan],
  )
  const roomSubtotalMap = useMemo(
    () => new Map(roomGroups.map((rg) => [rg.roomId, rg.subtotal])),
    [roomGroups],
  )

  const isBlank = quoteMode === 'integrator'
  const muted = isDarkChrome ? 'text-[#A1A1A6]' : 'text-[#6E6E73]'
  const accent = isDarkChrome ? 'text-[#2997FF]' : 'text-[#0071E3]'
  const border = isDarkChrome ? 'border-white/[0.1]' : 'border-black/[0.08]'
  const card = isDarkChrome
    ? 'border-white/[0.1] bg-white/[0.03]'
    : 'border-black/[0.08] bg-[#FAFAFC]'
  const pill = isDarkChrome ? 'bg-white/[0.09] text-[#E5E5EA]' : 'bg-black/[0.05] text-[#424245]'
  const headBg = isDarkChrome
    ? 'border-white/[0.08] bg-white/[0.04]'
    : 'border-black/[0.06] bg-[#FAFAFC]'
  const divide = isDarkChrome ? 'divide-white/[0.07]' : 'divide-black/[0.05]'
  const focusCls = `inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${accent} ${
    isDarkChrome
      ? 'bg-white/[0.08] hover:bg-white/[0.14]'
      : 'bg-[#0071E3]/[0.08] hover:bg-[#0071E3]/[0.14]'
  }`
  const pillTrack = `inline-flex self-start rounded-full p-1 ${isDarkChrome ? 'bg-white/10' : 'bg-[#F2F2F5]'}`
  const dlBtnCls = `inline-flex min-h-[36px] items-center gap-1 rounded-full border px-3.5 py-1.5 text-[12px] font-medium ${
    isDarkChrome
      ? 'border-white/15 bg-white/8 text-[#F5F5F7]'
      : 'border-black/10 bg-white text-[#1D1D1F]'
  }`
  const blankTag = (
    <span
      className={`inline-block rounded-md px-2 py-0.5 text-[11.5px] font-medium ${
        isDarkChrome ? 'bg-white/10 text-[#C7C7CC]' : 'bg-[#F5F5F7] text-[#6E6E73]'
      }`}
    >
      待定价
    </span>
  )
  const price = (amount: number): ReactNode => (isBlank ? blankTag : formatCny(amount))
  const priceText = (amount: number) => (isBlank ? '待定价' : formatCny(amount))
  const unitFormula = (unitPrice: number, qty: number, unit: string, blankPrefix: string) =>
    isBlank ? `${blankPrefix} × ${qty} ${unit}` : `${formatCny(unitPrice)}/${unit} × ${qty} ${unit}`
  const renderSection = (
    key: string,
    headerLeft: ReactNode,
    subtotal: number,
    body: ReactNode,
    extraProps?: Record<string, string>,
  ) => (
    <section key={key} {...extraProps} className={`overflow-hidden rounded-2xl border ${border}`}>
      <div className={`flex items-center justify-between gap-2 border-b px-4 py-2.5 ${headBg}`}>
        {headerLeft}
        <div className="text-[13px] font-semibold tabular-nums">{price(subtotal)}</div>
      </div>
      <div className={`divide-y ${divide}`}>{body}</div>
    </section>
  )

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="proposal-drawer-title"
      data-slot="proposal-drawer"
      data-ecosystem={plan.id}
      data-quote-mode={quoteMode}
      data-quote-view={groupView}
      data-active-tab={activeTab}
      className="fixed inset-0 z-50 flex items-end justify-end lg:items-stretch"
    >
      <div
        data-slot="proposal-drawer-backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[4px]"
        aria-hidden="true"
      />

      <div
        data-slot="proposal-drawer-panel"
        className={`relative z-10 flex max-h-[89svh] w-full flex-col overflow-hidden rounded-t-[24px] shadow-[0_24px_80px_rgba(0,0,0,0.34)] lg:h-full lg:max-h-none lg:max-w-[740px] lg:rounded-none lg:rounded-l-[24px] ${
          isDarkChrome
            ? 'border-t border-white/[0.12] bg-[#161618] text-[#F5F5F7] [--color-text-primary:#F5F5F7] [--color-text-secondary:#A1A1A6] lg:border-t-0 lg:border-l'
            : 'border-t border-black/[0.08] bg-white text-[#1D1D1F] [--color-text-primary:#1D1D1F] [--color-text-secondary:#6E6E73] lg:border-t-0 lg:border-l'
        }`}
      >
        <div className={`shrink-0 border-b px-4 pt-4 pb-3 sm:px-7 sm:pt-5 ${border}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className={`text-[11.5px] font-semibold tracking-tight ${accent}`}>
                {REFERENCE_RESIDENCE_META.name} · {REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m² ·{' '}
                {REFERENCE_RESIDENCE_META.roomCount} 间功能区
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h2
                  id="proposal-drawer-title"
                  className="text-[19px] leading-snug font-semibold tracking-[-0.02em] sm:text-[22px]"
                >
                  全屋智能交付方案书
                </h2>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${pill}`}>
                  {plan.shortName}
                </span>
              </div>
              {referenceSample && (
                <p className={`mt-1 text-xs ${accent}`}>
                  报价与打印均来自示例 01 · 110㎡ 现代平层。预览样板房间或剧本时将切换至示例 01。
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="关闭方案抽屉"
              onClick={onClose}
              className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full ${
                isDarkChrome
                  ? 'bg-white/10 text-[#F5F5F7] hover:bg-white/20'
                  : 'bg-black/[0.06] text-[#1D1D1F] hover:bg-black/[0.12]'
              }`}
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="mt-3">
            <DemoPrintLinks ecosystemId={ecosystemId} mode={quoteMode} />
          </div>

          <div
            role="tablist"
            aria-label="交付方案书章节切换"
            className={`mt-3.5 grid grid-cols-4 gap-1 rounded-2xl p-1 ${isDarkChrome ? 'bg-white/[0.06]' : 'bg-[#F2F2F5]'}`}
          >
            {DRAWER_TABS.map(({ id, label, shortLabel, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                data-proposal-tab={id}
                onClick={() => setActiveTab(id)}
                className={`flex min-h-[34px] items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11.5px] font-medium transition-colors sm:gap-1.5 sm:px-2.5 sm:text-[12.5px] ${
                  activeTab === id
                    ? 'bg-white text-[#1D1D1F] shadow-xs'
                    : `${muted} hover:opacity-90`
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="hidden sm:inline">{label}</span>
                <span className="sm:hidden">{shortLabel}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-7 sm:py-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/express" className={`${BLUE_CTA_CLS} shadow-xs`}>
                <Sparkles className="size-3.5" />
                <span>用我的平面图做一套</span>
                <ArrowRight className="size-3.5" />
              </Link>
              <button
                type="button"
                onClick={onReturnTo3D}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium ${
                  isDarkChrome
                    ? 'border-white/15 bg-white/8 text-[#F5F5F7] hover:bg-white/14'
                    : 'border-black/10 bg-[#F5F5F7] text-[#1D1D1F] hover:bg-black/[0.08]'
                }`}
              >
                <Move3d className={`size-3.5 ${accent}`} />
                <span>返回 3D 自由探索</span>
              </button>
            </div>
            <div className="text-left sm:text-right">
              <p className={`font-mono text-[11px] ${muted}`}>{demoQuoteNumber(ecosystemId)}</p>
              <span className={`text-[11px] ${muted}`}>
                {isBlank ? '集成商留白版' : `${plan.shortName} · 单方约 ¥${pricePerSqm}/m²`}
              </span>
              <div className={`text-[15px] font-semibold tabular-nums ${accent}`}>
                {isBlank ? '待填入报价' : formatCny(grandTotal)}
              </div>
              {!isBlank && (
                <p className={`text-[11px] ${muted}`}>人民币大写 {rmbUpper(grandTotal)}</p>
              )}
            </div>
          </div>

          {activeTab === 'quote' && (
            <div data-slot="proposal-tab-quote" className="space-y-5">
              <DemoPrintLinks ecosystemId={ecosystemId} mode={quoteMode} />

              <div
                role="group"
                aria-label="全屋智能品牌生态切换"
                className="grid gap-2.5 sm:grid-cols-2"
              >
                {QUOTE_ECOSYSTEM_PLANS.map((eco) => {
                  const ecoGrand = computeEcosystemGrandTotal(eco)
                  const ecoSqm = computeEcosystemPricePerSqm(eco, REFERENCE_RESIDENCE_META.areaSqm)
                  const active = eco.id === ecosystemId
                  const skuCount = eco.items.filter((i) => Boolean(i.catalogSku)).length
                  return (
                    <button
                      key={eco.id}
                      type="button"
                      data-ecosystem-btn={eco.id}
                      aria-pressed={active}
                      onClick={() => onEcosystemChange(eco.id)}
                      className={`rounded-2xl border p-3.5 text-left transition-colors ${
                        active
                          ? isDarkChrome
                            ? 'border-[#2997FF] bg-[#0071E3]/15'
                            : 'border-[#0071E3] bg-[#0071E3]/[0.05]'
                          : `${card} hover:border-[#0071E3]/40`
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${active ? 'bg-[#0071E3] text-white' : pill}`}
                        >
                          {eco.badge}
                        </span>
                        <span className={`text-[14px] font-semibold tabular-nums ${accent}`}>
                          {isBlank ? '待定价' : formatCny(ecoGrand)}
                        </span>
                      </div>
                      <div className="mt-2 text-[14px] font-semibold leading-snug">{eco.name}</div>
                      <p className={`mt-1 text-[11.5px] leading-relaxed ${muted}`}>{eco.tagline}</p>
                      <div
                        className={`mt-2 flex items-center justify-between text-[11px] ${muted}`}
                      >
                        <span>
                          {skuCount} 项在售 SKU + {eco.items.length - skuCount} 项定制轨道
                        </span>
                        <span className="tabular-nums">
                          {isBlank ? '单方 待定价' : `单方约 ¥${ecoSqm}/m²`}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div role="group" aria-label="报价汇总视角切换" className={pillTrack}>
                  {(
                    [
                      ['system', '按系统汇总', Layers],
                      ['room', '按 10 间房间', Building2],
                    ] as const
                  ).map(([val, label, Icon]) => (
                    <button
                      key={val}
                      type="button"
                      data-quote-view-btn={val}
                      aria-pressed={groupView === val}
                      onClick={() => setGroupView(val)}
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-full px-3 py-1 text-[12px] font-medium ${
                        groupView === val ? 'bg-white text-[#1D1D1F] shadow-xs' : muted
                      }`}
                    >
                      <Icon className="size-3" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                <div role="group" aria-label="报价角色切换" className={pillTrack}>
                  {(
                    [
                      ['owner', '业主透明价'],
                      ['integrator', '集成商留白报价'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      data-quote-mode-btn={val}
                      aria-pressed={quoteMode === val}
                      onClick={() => onQuoteModeChange(val)}
                      className={`min-h-[30px] rounded-full px-3 py-1 text-[12px] font-medium ${
                        quoteMode === val ? 'bg-white text-[#1D1D1F] shadow-xs' : muted
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {groupView === 'system' ? (
                <div data-slot="quote-system-view" className="space-y-3.5">
                  {systemGroups.map((group) =>
                    renderSection(
                      group.systemName,
                      <div className="flex items-center gap-2">
                        <span
                          className="size-2.5 rounded-full"
                          style={{
                            backgroundColor:
                              SUBSYSTEM_MAP.get(group.subsystem)?.colorHex ?? '#0071E3',
                          }}
                          aria-hidden="true"
                        />
                        <h3 className="text-[13.5px] font-semibold">{group.systemName}</h3>
                        <span className={`text-[11px] ${muted}`}>{group.items.length} 项</span>
                      </div>,
                      group.subtotal,
                      group.items.map((row) => {
                        const roomName = ROOM_MAP.get(row.primaryRoomId)?.name
                        return (
                          <div
                            key={row.id}
                            className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                              isDarkChrome ? 'hover:bg-white/[0.03]' : 'hover:bg-[#0071E3]/[0.025]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ${isDarkChrome ? 'bg-white/12 text-[#F5F5F7]' : 'bg-[#1D1D1F]/[0.07] text-[#1D1D1F]'}`}
                                >
                                  {row.brand}
                                </span>
                                <span className="text-[13px] font-medium leading-snug">
                                  {row.productName}
                                </span>
                              </div>
                              <p className={`mt-1 text-[11.5px] leading-relaxed ${muted}`}>
                                {row.spec}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  data-focus-room={row.primaryRoomId}
                                  onClick={() => onFocusRoom(row.primaryRoomId)}
                                  className={focusCls}
                                >
                                  <MapPin className="size-2.5" />
                                  <span>{roomName ? `定位${roomName}` : '定位房间'}</span>
                                </button>
                                <span className={`text-[11px] tabular-nums ${muted}`}>
                                  {unitFormula(
                                    row.referenceUnitPrice,
                                    row.qty,
                                    row.unit,
                                    '单价 待定价',
                                  )}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between border-t border-dashed border-current/10 pt-2 sm:block sm:border-t-0 sm:pt-0 sm:pl-3 sm:text-right">
                              <span className={`text-[11px] sm:hidden ${muted}`}>
                                小计（{row.qty} {row.unit}）
                              </span>
                              <div className="text-[14px] font-semibold whitespace-nowrap tabular-nums">
                                {price(row.qty * row.referenceUnitPrice)}
                              </div>
                            </div>
                          </div>
                        )
                      }),
                    ),
                  )}
                </div>
              ) : (
                <div data-slot="quote-room-view" className="space-y-3">
                  {roomGroups.map((room) =>
                    renderSection(
                      room.roomId,
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[13.5px] font-semibold">{room.roomName}</h3>
                        <span className={`text-[11px] tabular-nums ${muted}`}>
                          {room.areaSqm.toFixed(1)} m² · {room.entries.length} 项配置
                        </span>
                        <button
                          type="button"
                          data-focus-room={room.roomId}
                          onClick={() => onFocusRoom(room.roomId)}
                          className={focusCls}
                        >
                          <MapPin className="size-2.5" />
                          <span>定位房间</span>
                        </button>
                      </div>,
                      room.subtotal,
                      room.entries.map((entry) => (
                        <div
                          key={`${room.roomId}-${entry.itemId}`}
                          className="flex items-start justify-between gap-3 px-4 py-2.5 text-[12.5px]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${pill}`}
                              >
                                {entry.brand}
                              </span>
                              <span className="font-medium">{entry.productName}</span>
                            </div>
                            <div className={`mt-0.5 text-[11px] ${muted}`}>
                              {entry.note ? `${entry.note} · ` : ''}
                              {unitFormula(
                                entry.referenceUnitPrice,
                                entry.qty,
                                entry.unit,
                                '待定价',
                              )}
                            </div>
                          </div>
                          <div className="shrink-0 font-semibold whitespace-nowrap tabular-nums">
                            {price(entry.subtotal)}
                          </div>
                        </div>
                      )),
                      { 'data-room-quote-card': room.roomId },
                    ),
                  )}
                </div>
              )}

              {renderSection(
                'services',
                <div className="flex items-center gap-2">
                  <Wrench className={`size-3.5 ${accent}`} />
                  <h3 className="text-[13.5px] font-semibold">深化设计、安装与联调服务费</h3>
                </div>,
                serviceTotal,
                plan.services.map((srv) => (
                  <div
                    key={srv.id}
                    className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{srv.title}</div>
                      <p className={`mt-0.5 text-[11.5px] leading-relaxed ${muted}`}>
                        {srv.detail}
                      </p>
                    </div>
                    <div className="shrink-0 text-[13.5px] font-semibold tabular-nums sm:pl-4 sm:text-right">
                      {price(srv.referencePrice)}
                    </div>
                  </div>
                )),
                { 'data-slot': 'quote-services-section' },
              )}

              <section
                data-slot="quote-summary-card"
                className={`rounded-2xl border p-4 ${isDarkChrome ? 'border-[#2997FF]/35 bg-[#0071E3]/10' : 'border-[#0071E3]/25 bg-[#0071E3]/[0.04]'}`}
              >
                <div className="space-y-1.5 text-[12.5px]">
                  <div className="flex items-center justify-between">
                    <span className={muted}>设备硬件小计（10 间功能区单源汇总）</span>
                    <span className="font-semibold tabular-nums">{priceText(hardwareTotal)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={muted}>深化交底、安装组网与联调服务费</span>
                    <span className="font-semibold tabular-nums">{priceText(serviceTotal)}</span>
                  </div>
                </div>
                <div
                  className={`mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t pt-3 ${border}`}
                >
                  <div>
                    <div className="text-[14px] font-semibold">
                      {isBlank
                        ? '集成商留白报价合计（可直接填入服务商报价发给业主）'
                        : `${plan.name} · 全案参考总预算`}
                    </div>
                    <p className={`mt-0.5 text-[11.5px] ${muted}`}>
                      {isBlank
                        ? '单方参考价：待定价 · 零第三方电商外链'
                        : `按 ${REFERENCE_RESIDENCE_META.areaSqm.toFixed(1)} m² 折合单方约 ¥${pricePerSqm}/m² · 含 ${plan.warrantyLabel}`}
                    </p>
                  </div>
                  <div className={`text-[20px] font-semibold tabular-nums ${accent}`}>
                    {isBlank ? '待填入报价' : formatCny(grandTotal)}
                  </div>
                </div>
              </section>

              <section
                data-slot="linkable-appliances-box"
                className={`rounded-2xl border p-4 ${card}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13.5px] font-semibold">可联动既有家电（不计入硬装报价）</h3>
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${pill}`}>
                    3D 已支持实景互动演示
                  </span>
                </div>
                <p className={`mt-1 text-[11.5px] leading-relaxed ${muted}`}>
                  以下 5
                  类大家电由业主按品牌偏好自行选购或利旧，方案默认免费预留联动逻辑与网络接入，不计入上述智能硬装预算：
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {LINKABLE_HOME_APPLIANCES.map((app) => (
                    <button
                      key={app.id}
                      type="button"
                      data-focus-room={app.roomId}
                      onClick={() => onFocusRoom(app.roomId)}
                      className={`flex flex-col rounded-xl border p-2.5 text-left transition-colors ${
                        isDarkChrome
                          ? 'border-white/[0.08] bg-white/[0.03] hover:border-white/25'
                          : 'border-black/[0.06] bg-white hover:border-[#0071E3]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-medium">{app.name}</span>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10.5px] ${accent}`}
                        >
                          <MapPin className="size-2.5" />
                          {app.roomName}
                        </span>
                      </div>
                      <p className={`mt-1 text-[11px] leading-snug ${muted}`}>{app.linkageNote}</p>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          )}

          {activeTab === 'automation' && (
            <div data-slot="proposal-tab-automation" className="space-y-3.5">
              <div>
                <h3 className={SECTION_H3_CLS}>6 套真实可落地全屋自动化剧本</h3>
                <p className={`mt-0.5 text-[12px] ${muted}`}>
                  全部剧本依托本地边缘中枢运行，断外网仍毫秒级响应。点击卡片按钮即可收起方案书并在
                  3D 场景实时联动演示。
                </p>
              </div>
              <div className="grid gap-3">
                {AUTOMATION_SCRIPTS.map((script) => (
                  <article
                    key={script.id}
                    data-automation-card={script.id}
                    className={`rounded-2xl border p-4 ${card}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-[12px] font-semibold tabular-nums ${accent}`}>
                          {script.code}
                        </span>
                        <h4 className="text-[15px] font-semibold">{script.title}</h4>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${pill}`}
                        >
                          {script.tag}
                        </span>
                      </div>
                      <button
                        type="button"
                        data-preview-script={script.id}
                        onClick={() => onPreviewAutomationScript(script)}
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-[#0071E3] px-3 py-1 text-[11.5px] font-medium text-white hover:bg-[#0077ED]"
                      >
                        <Play className="size-3" />
                        <span>{script.previewLabel}</span>
                      </button>
                    </div>
                    <div className="mt-3 space-y-2 text-[12px]">
                      <div
                        className={`rounded-xl px-3 py-2 ${isDarkChrome ? 'bg-white/[0.05]' : 'bg-white ring-1 ring-black/[0.05]'}`}
                      >
                        <span className={`font-semibold ${accent}`}>触发条件：</span>
                        <span>{script.trigger}</span>
                      </div>
                      <div>
                        <p className={`mb-1 text-[11px] font-semibold ${muted}`}>
                          执行动作（顺序联动）：
                        </p>
                        <ol className="list-decimal space-y-1 pl-4 text-[12px] leading-relaxed">
                          {script.actions.map((act) => (
                            <li key={act}>{act}</li>
                          ))}
                        </ol>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className={`text-[11px] font-medium ${muted}`}>涉及设备：</span>
                        {script.devices.map((dev) => (
                          <span
                            key={dev}
                            className={`rounded-full px-2 py-0.5 text-[10.5px] ${pill}`}
                          >
                            {dev}
                          </span>
                        ))}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'roughin' && (
            <div data-slot="proposal-tab-roughin" className="space-y-3.5">
              <div>
                <h3 className={SECTION_H3_CLS}>水电预留与木工吊顶施工交底清单</h3>
                <p className={`mt-0.5 text-[12px] ${muted}`}>
                  按水电定位与木工进场节点逐项复核，提前规避零火漏留、窗帘盒过窄、驱动封死等高频返工痛点。
                </p>
              </div>
              <div className="space-y-3">
                {ROUGH_IN_STANDARDS.map((item) => (
                  <article
                    key={item.id}
                    data-roughin-card={item.id}
                    className={`rounded-2xl border p-4 ${card}`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[12px] font-semibold tabular-nums ${accent}`}>
                        {item.code}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${pill}`}
                      >
                        {item.trade}
                      </span>
                      <h4 className="text-[14.5px] font-semibold">{item.title}</h4>
                    </div>
                    <ul className="mt-2.5 space-y-1.5 text-[12.5px] leading-relaxed">
                      {item.hardSpecs.map((specLine) => (
                        <li key={specLine} className="flex items-start gap-2">
                          <CheckCircle2
                            className={`mt-0.5 size-3.5 shrink-0 ${accent}`}
                            aria-hidden="true"
                          />
                          <span>{specLine}</span>
                        </li>
                      ))}
                    </ul>
                    <div
                      className={`mt-3 rounded-xl border px-3 py-2 text-[11.5px] leading-relaxed ${isDarkChrome ? 'border-amber-400/25 bg-amber-400/10 text-amber-200' : 'border-amber-500/25 bg-amber-50 text-amber-900'}`}
                    >
                      {item.pitfallNote}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'delivery' && (
            <div data-slot="proposal-tab-delivery" className="space-y-7">
              <DemoPrintLinks ecosystemId={ecosystemId} mode={quoteMode} />

              <section aria-labelledby="drawer-rooms-heading">
                <h3 id="drawer-rooms-heading" className={SECTION_H3_CLS}>
                  十区空间与智能点位档案
                </h3>
                <p className={`mt-0.5 text-[12px] ${muted}`}>
                  点击任意功能区卡片，自动收起方案书并在 3D 空间平滑飞镜定位该房间。
                </p>
                <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
                  {REFERENCE_RESIDENCE_ROOMS.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      data-focus-room={room.id}
                      onClick={() => onFocusRoom(room.id)}
                      className={`group rounded-2xl border p-3.5 text-left transition-colors ${
                        focusedRoomId === room.id
                          ? 'border-[#0071E3] bg-[#0071E3]/[0.08]'
                          : `${card} hover:border-[#0071E3]/45`
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-1.5">
                          <h4 className="text-[14px] font-semibold">{room.name}</h4>
                          <span className={`text-[11px] tabular-nums ${muted}`}>
                            {room.areaSqm.toFixed(1)} m²
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${accent}`}
                        >
                          <MapPin className="size-3" />
                          <span>定位房间</span>
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                        <span className={`font-medium ${accent}`}>{room.sceneLabel}</span>
                        <span className={`font-semibold tabular-nums ${muted}`}>
                          {isBlank ? '待定价' : formatCny(roomSubtotalMap.get(room.id) ?? 0)}
                        </span>
                      </div>
                      <p className={`mt-1.5 text-[11.5px] leading-relaxed ${muted}`}>
                        {room.sceneSummary}
                      </p>
                      <ul className="mt-2.5 flex flex-wrap gap-1.5">
                        {room.devices.map((dev) => (
                          <li
                            key={`${room.id}-${dev.label}`}
                            className={`rounded-full px-2 py-0.5 text-[10.5px] ${pill}`}
                          >
                            {dev.label} ×{dev.qty}
                          </li>
                        ))}
                      </ul>
                    </button>
                  ))}
                </div>
              </section>

              <section aria-labelledby="drawer-deliverables-heading">
                <h3 id="drawer-deliverables-heading" className={SECTION_H3_CLS}>
                  整套落地交付 4 件套
                </h3>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  {DELIVERY_PACKAGE_ITEMS.map((doc) => (
                    <div key={doc.code} className={`rounded-xl border p-3.5 ${card}`}>
                      <span className={`text-[11px] font-semibold tabular-nums ${accent}`}>
                        交付物 {doc.code}
                      </span>
                      <div className="mt-1 text-[13.5px] font-semibold">{doc.title}</div>
                      <p className={`mt-1 text-[11.5px] leading-relaxed ${muted}`}>{doc.detail}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section aria-labelledby="drawer-payment-heading">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id="drawer-payment-heading" className={SECTION_H3_CLS}>
                    行业三阶段付款与质保参考
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${pill}`}
                  >
                    <ShieldCheck className={`size-3 ${accent}`} />
                    <span>{plan.warrantyLabel}</span>
                  </span>
                </div>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  {PAYMENT_MILESTONES.map((step) => (
                    <div key={step.phase} className={`rounded-xl border p-3.5 ${card}`}>
                      <div className="flex items-baseline justify-between">
                        <span className={`text-[11px] font-medium ${muted}`}>{step.phase}</span>
                        <span className={`text-[18px] font-semibold tabular-nums ${accent}`}>
                          {step.ratio}
                        </span>
                      </div>
                      <div className="mt-1 text-[12.5px] font-semibold">{step.trigger}</div>
                      <p className={`mt-1 text-[11.5px] leading-relaxed ${muted}`}>
                        {step.deliverable}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section aria-labelledby="drawer-pillars-heading">
                <h3 id="drawer-pillars-heading" className={SECTION_H3_CLS}>
                  从一张平面图到整套交付
                </h3>
                <ol className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  {WORKFLOW_PILLARS.map(([code, title, detail]) => (
                    <li key={code} className={`rounded-xl border p-3.5 ${card}`}>
                      <span className={`text-[11px] font-semibold tabular-nums ${accent}`}>
                        {code}
                      </span>
                      <div className="mt-1 text-[13px] font-semibold">{title}</div>
                      <p className={`mt-0.5 text-[11.5px] leading-relaxed ${muted}`}>{detail}</p>
                    </li>
                  ))}
                </ol>
              </section>

              <section
                aria-labelledby="drawer-desktop-heading"
                className={`grid gap-5 rounded-2xl border p-5 sm:grid-cols-[minmax(0,1fr)_164px] sm:items-center ${
                  isDarkChrome
                    ? 'border-white/[0.1] bg-white/[0.03]'
                    : 'border-black/[0.08] bg-[#F5F5F7]'
                }`}
              >
                <div>
                  <p className={`text-[11.5px] font-semibold ${accent}`}>
                    PRO WORKSTATION{desktopVersion ? ` · v${desktopVersion}` : ''}
                  </p>
                  <h3 id="drawer-desktop-heading" className="mt-1 text-[16px] font-semibold">
                    {APP_NAME} 专业桌面端
                  </h3>
                  <p className={`mt-1.5 text-[12.5px] leading-relaxed ${muted}`}>
                    面向全屋智能设计师与系统集成商：本地离线 3D 工作台、自定义价格库、多版式 PDF
                    交付书与施工点位 CAD 一键导出。
                  </p>
                  <div className="mt-3.5 flex flex-wrap items-center gap-2">
                    <Link href="/download" className={BLUE_CTA_CLS}>
                      <Download className="size-3.5" />
                      <span>下载专业版</span>
                    </Link>
                    {hasDesktopRelease && winAsset && (
                      <a href={`${DESKTOP_DOWNLOADS_PATH}/latest/windows`} className={dlBtnCls}>
                        <span>Windows</span>
                        <span className={`text-[11px] ${muted}`}>{formatBytes(winAsset.size)}</span>
                      </a>
                    )}
                    {hasDesktopRelease && macArmAsset && (
                      <a href={`${DESKTOP_DOWNLOADS_PATH}/latest/mac-arm64`} className={dlBtnCls}>
                        <span>macOS (Apple)</span>
                      </a>
                    )}
                  </div>
                </div>
                <div
                  className={`flex flex-col items-center rounded-xl border p-3.5 text-center ${isDarkChrome ? 'border-white/[0.1] bg-[#2C2C2E]' : 'border-black/[0.06] bg-white'}`}
                >
                  <div className="relative size-28 overflow-hidden rounded-lg bg-white p-1">
                    <Image
                      src={wechatQrUrl}
                      alt={wechatQrCaption}
                      fill
                      sizes="112px"
                      className="object-contain"
                      unoptimized
                    />
                  </div>
                  <p className={`mt-2 text-[11.5px] leading-snug ${muted}`}>{wechatQrCaption}</p>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

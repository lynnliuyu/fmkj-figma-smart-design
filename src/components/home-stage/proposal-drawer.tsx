'use client'

import { useCallback, useMemo, useState, type ReactNode } from 'react'
import {
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Layers,
  MapPin,
  Play,
  ShieldCheck,
  Wrench,
  X,
  Zap,
} from 'lucide-react'

import { rmbUpper } from '@/lib/contracts'
import { demoQuoteNumber } from '@/lib/demo-print-docs'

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

const DRAWER_TABS: readonly {
  id: ProposalDrawerTabId
  label: string
  shortLabel: string
  Icon: typeof FileText
}[] = [
  { id: 'quote', label: '选品与报价单', shortLabel: '选品报价', Icon: FileText },
  { id: 'automation', label: '自动化剧本', shortLabel: '自动剧本', Icon: Zap },
  { id: 'roughin', label: '水电与施工交底', shortLabel: '施工交底', Icon: Wrench },
  { id: 'delivery', label: '交付与质保', shortLabel: '交付质保', Icon: ClipboardCheck },
]

const SECTION_H3_CLS = 'text-[16px] font-semibold tracking-[-0.015em]'

export interface ProposalDrawerProps {
  isDarkChrome: boolean
  referenceSample?: boolean
  ecosystemId: QuoteEcosystemId
  onEcosystemChange: (id: QuoteEcosystemId) => void
  quoteMode: QuoteViewMode
  onQuoteModeChange: (mode: QuoteViewMode) => void
  onClose: () => void
  onPreviewAutomationScript: (script: AutomationScriptSpec) => void
}

/** 《全屋智能交付方案书》4 标签滑出式专业抽屉（选品报价 / 自动剧本 / 施工交底 / 交付质保）。 */
export function ProposalDrawer({
  isDarkChrome,
  referenceSample = false,
  ecosystemId,
  onEcosystemChange,
  quoteMode,
  onQuoteModeChange,
  onClose,
  onPreviewAutomationScript,
}: ProposalDrawerProps) {
  const openDialog = useCallback((dialog: HTMLDialogElement | null) => {
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])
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
  const isBlank = quoteMode === 'integrator'
  const muted = isDarkChrome ? 'text-stone-300' : 'text-stone-600'
  const accent = 'text-(--accent)'
  const border = isDarkChrome ? 'border-white/[0.1]' : 'border-black/[0.08]'
  const card = isDarkChrome
    ? 'border-white/[0.1] bg-white/[0.03]'
    : 'border-black/[0.08] bg-[#FAFAFC]'
  const pill = isDarkChrome ? 'bg-white/[0.09] text-[#E5E5EA]' : 'bg-black/[0.05] text-[#424245]'
  const headBg = isDarkChrome
    ? 'border-white/[0.08] bg-white/[0.04]'
    : 'border-black/[0.06] bg-[#FAFAFC]'
  const divide = isDarkChrome ? 'divide-white/[0.07]' : 'divide-black/[0.05]'
  const pillTrack = `inline-flex self-start rounded-full p-1 ${isDarkChrome ? 'bg-white/10' : 'bg-[#F2F2F5]'}`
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
    <dialog
      ref={openDialog}
      onCancel={onClose}
      aria-modal="true"
      aria-labelledby="proposal-drawer-title"
      data-slot="proposal-drawer"
      data-ecosystem={plan.id}
      data-quote-mode={quoteMode}
      data-quote-view={groupView}
      data-active-tab={activeTab}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none items-end justify-end border-0 bg-transparent p-0 open:flex lg:items-stretch"
    >
      <div
        data-slot="proposal-drawer-backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-black/30 backdrop-blur-xs"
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
                  此处报价与打印仅适用于 110㎡ 平层样板。预览剧本将切换至平层。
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
                <Icon className="hidden size-3.5 shrink-0 sm:block" />
                <span className="hidden sm:inline">{label}</span>
                <span className="sm:hidden">{shortLabel}</span>
              </button>
            ))}
          </div>
        </div>

        <div
          key={activeTab}
          className="flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-7 sm:py-6"
        >
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <DemoPrintLinks ecosystemId={ecosystemId} mode={quoteMode} />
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
                          ? 'border-(--accent) bg-(--accent)/10'
                          : `${card} hover:border-(--accent)/40`
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${active ? 'bg-(--accent) text-(--paper)' : pill}`}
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
                        <h3 className="text-[13.5px] font-semibold">{group.systemName}</h3>
                        <span className={`text-[11px] ${muted}`}>{group.items.length} 项</span>
                      </div>,
                      group.subtotal,
                      group.items.map((row) => {
                        return (
                          <div
                            key={row.id}
                            className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                              isDarkChrome ? 'hover:bg-white/[0.03]' : 'hover:bg-black/5'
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
                className="rounded-2xl border border-(--accent)/35 bg-(--accent)/5 p-4"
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
                    <article key={app.id} className={`rounded-xl border p-2.5 ${border}`}>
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
                    </article>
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
                        className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-(--ink) px-3 py-1 text-xs font-medium text-(--paper) hover:opacity-90"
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
            </div>
          )}
        </div>
      </div>
    </dialog>
  )
}

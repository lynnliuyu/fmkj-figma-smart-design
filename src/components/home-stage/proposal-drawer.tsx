'use client'

import { Play, X } from 'lucide-react'
import { useCallback, useState } from 'react'

import { DemoPrintLinks } from './demo-print-links'
import {
  AUTOMATION_SCRIPTS,
  QUOTE_ECOSYSTEM_PLANS,
  REFERENCE_RESIDENCE_ROOMS,
  computeEcosystemGrandTotal,
  computeEcosystemHardwareTotal,
  computeEcosystemServiceTotal,
  formatCny,
  getQuoteEcosystemPlan,
  groupEcosystemItemsByRoom,
  groupEcosystemItemsBySystem,
  type AutomationScriptSpec,
  type QuoteEcosystemId,
  type QuoteGroupView,
  type QuoteViewMode,
} from './stage-data'

const tabs = [
  ['quote', '报价'],
  ['automation', '方案'],
] as const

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

function QuoteDetails({
  ecosystemId,
  quoteMode,
  groupView,
}: Pick<ProposalDrawerProps, 'ecosystemId' | 'quoteMode'> & { groupView: QuoteGroupView }) {
  const plan = getQuoteEcosystemPlan(ecosystemId)
  const price = (amount: number) => (quoteMode === 'integrator' ? '待定价' : formatCny(amount))
  const groups =
    groupView === 'system'
      ? groupEcosystemItemsBySystem(plan).map((group) => ({
          name: group.systemName,
          subtotal: group.subtotal,
          rows: group.items.map((row) => ({ ...row, itemId: row.id, note: row.spec })),
        }))
      : groupEcosystemItemsByRoom(plan, REFERENCE_RESIDENCE_ROOMS).map((room) => ({
          name: room.roomName,
          subtotal: room.subtotal,
          rows: room.entries,
        }))

  return (
    <section data-slot={`quote-${groupView}-view`} className="space-y-7 tabular-nums">
      {groups.map((group) => (
        <section key={group.name}>
          <h3 className="flex justify-between border-b border-(--hairline) pb-3 font-medium text-(--accent)">
            {group.name}
            <strong className="font-medium">{price(group.subtotal)}</strong>
          </h3>
          <ul className="divide-y divide-(--hairline)">
            {group.rows.map((row) => (
              <li key={row.itemId} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-4">
                <p className="font-medium">
                  {row.brand} · {row.productName}
                </p>
                <p className="text-right">{price(row.qty * row.referenceUnitPrice)}</p>
                {row.note && (
                  <p className="col-span-full text-xs leading-relaxed text-(--quiet)">{row.note}</p>
                )}
                <p className="col-span-full text-xs text-(--quiet)">
                  {price(row.referenceUnitPrice)} × {row.qty} {row.unit}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section data-slot="quote-services-section">
        <h3 className="flex justify-between border-b border-(--hairline) pb-3 font-medium text-(--accent)">
          安装与服务费
          <strong className="font-medium">{price(computeEcosystemServiceTotal(plan))}</strong>
        </h3>
        {plan.services.map((service) => (
          <p key={service.id} className="flex justify-between gap-3 py-3">
            {service.id.endsWith('-design') ? '点位深化设计' : '设备安装、组网与联调'}
            <strong className="font-normal">{price(service.referencePrice)}</strong>
          </p>
        ))}
      </section>
    </section>
  )
}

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
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number][0]>('quote')
  const [groupView, setGroupView] = useState<QuoteGroupView>('system')
  const plan = getQuoteEcosystemPlan(ecosystemId)
  const choice =
    'min-h-10 text-xs text-(--quiet) hover:text-(--ink) aria-pressed:font-semibold aria-pressed:text-(--accent) sm:text-sm'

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
      className={`fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none items-end justify-end border-0 bg-transparent p-0 text-(--ink) open:flex ${isDarkChrome ? 'scheme-dark' : 'scheme-light'}`}
    >
      <section
        data-slot="proposal-drawer-backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-black/30"
        aria-hidden="true"
      />
      <section
        data-slot="proposal-drawer-panel"
        className="relative flex h-11/12 w-full flex-col border-t border-(--hairline) bg-(--paper) text-sm lg:h-full lg:max-w-2xl lg:border-t-0 lg:border-l"
      >
        <header className="shrink-0 px-5 pt-4 sm:px-10 sm:pt-7">
          <section className="flex items-center justify-between">
            <h2
              id="proposal-drawer-title"
              className="text-xl font-medium tracking-wide sm:text-2xl"
            >
              报价与方案
            </h2>
            <button
              type="button"
              aria-label="关闭方案抽屉"
              onClick={onClose}
              className="grid size-11 place-items-center hover:text-(--accent)"
            >
              <X className="size-5" />
            </button>
          </section>
          {referenceSample && (
            <p className="mt-2 text-xs leading-relaxed text-(--quiet)">
              此处报价与打印仅适用于 110㎡ 平层样板。演示联动时将切换至平层。
            </p>
          )}
          <nav role="tablist" aria-label="报价与方案" className="mt-3 grid grid-cols-2 sm:mt-6">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`proposal-${id}`}
                aria-controls="proposal-content"
                aria-selected={activeTab === id}
                data-proposal-tab={id}
                onClick={() => setActiveTab(id)}
                onKeyDown={(event) => {
                  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                  event.preventDefault()
                  const first = event.key === 'Home' || (event.key !== 'End' && id === 'automation')
                  const next = first ? 'quote' : 'automation'
                  setActiveTab(next)
                  document.getElementById(`proposal-${next}`)?.focus()
                }}
                tabIndex={activeTab === id ? 0 : -1}
                className="min-h-12 border-b border-(--hairline) text-base tracking-widest text-(--quiet) aria-selected:border-(--accent) aria-selected:text-(--accent)"
              >
                {label}
              </button>
            ))}
          </nav>
        </header>
        <section
          key={activeTab}
          id="proposal-content"
          role="tabpanel"
          aria-labelledby={`proposal-${activeTab}`}
          data-slot={`proposal-tab-${activeTab}`}
          className="flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-10 sm:py-7"
        >
          {activeTab === 'quote' ? (
            <>
              <section
                role="group"
                aria-label="全屋智能品牌生态切换"
                className="grid grid-cols-2 gap-3"
              >
                {QUOTE_ECOSYSTEM_PLANS.map((eco) => (
                  <button
                    key={eco.id}
                    type="button"
                    data-ecosystem-btn={eco.id}
                    aria-pressed={eco.id === ecosystemId}
                    onClick={() => onEcosystemChange(eco.id)}
                    className="min-h-12 rounded-lg border border-(--hairline) text-(--quiet) aria-pressed:border-(--accent) aria-pressed:bg-(--accent)/5 aria-pressed:text-(--accent)"
                  >
                    {eco.id === 'aqara_flagship' ? 'Aqara 专业版' : eco.shortName}
                  </button>
                ))}
              </section>
              <section className="my-4 flex flex-wrap justify-between gap-x-3 sm:my-6">
                <section role="group" aria-label="报价汇总视角切换" className="flex gap-3 sm:gap-5">
                  {(
                    [
                      ['system', '按系统'],
                      ['room', '按房间'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      data-quote-view-btn={value}
                      aria-pressed={groupView === value}
                      onClick={() => setGroupView(value)}
                      className={choice}
                    >
                      {label}
                    </button>
                  ))}
                </section>
                <section role="group" aria-label="报价角色切换" className="flex gap-3 sm:gap-5">
                  {(
                    [
                      ['owner', '业主报价'],
                      ['integrator', '集成商留白报价'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      data-quote-mode-btn={value}
                      aria-pressed={quoteMode === value}
                      onClick={() => onQuoteModeChange(value)}
                      className={choice}
                    >
                      {label}
                    </button>
                  ))}
                </section>
              </section>
              <QuoteDetails ecosystemId={ecosystemId} quoteMode={quoteMode} groupView={groupView} />
            </>
          ) : (
            <ul className="divide-y divide-(--hairline)">
              {AUTOMATION_SCRIPTS.map((script) => (
                <li key={script.id} data-automation-card={script.id} className="py-5 first:pt-0">
                  <button
                    type="button"
                    data-preview-script={script.id}
                    onClick={() => onPreviewAutomationScript(script)}
                    className="flex min-h-11 w-full items-center gap-3 text-left hover:text-(--accent)"
                  >
                    <small className="text-xs text-(--accent) tabular-nums">{script.code}</small>
                    <strong className="flex-1 text-base font-medium">{script.title}</strong>
                    <Play aria-hidden className="size-4 text-(--accent)" />
                    <small className="text-xs text-(--accent)">3D 演示</small>
                  </button>
                  <p className="my-2 text-sm leading-relaxed">{script.trigger}</p>
                  <ol className="list-decimal space-y-1 pl-4 text-xs leading-relaxed text-(--quiet)">
                    {script.actions.map((action) => (
                      <li key={action}>{action}</li>
                    ))}
                  </ol>
                </li>
              ))}
            </ul>
          )}
        </section>
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-(--hairline) px-5 py-4 sm:px-10 sm:py-6">
          {activeTab === 'quote' ? (
            <section data-slot="quote-summary-card" className="tabular-nums">
              <p className="flex flex-wrap items-baseline gap-2">
                合计
                <strong className="text-xl font-medium text-(--accent) sm:text-2xl">
                  {quoteMode === 'integrator'
                    ? '待定价'
                    : formatCny(computeEcosystemGrandTotal(plan))}
                </strong>
              </p>
              {quoteMode === 'owner' && (
                <p className="mt-1 text-xs text-(--quiet)">
                  设备 {formatCny(computeEcosystemHardwareTotal(plan))} · 服务{' '}
                  {formatCny(computeEcosystemServiceTotal(plan))}
                </p>
              )}
            </section>
          ) : (
            <p className="text-xs text-(--quiet)">选择场景，在 3D 中演示</p>
          )}
          <DemoPrintLinks
            ecosystemId={ecosystemId}
            mode={quoteMode}
            document={activeTab === 'quote' ? 'quote' : 'proposal'}
          />
        </footer>
      </section>
    </dialog>
  )
}

'use client'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Divider } from '@astryxdesign/core/Divider'
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer'
import { Heading } from '@astryxdesign/core/Heading'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { Theme } from '@astryxdesign/core/theme'
import { Check, ChevronDown, Info, MessageCircle, Play, X } from 'lucide-react'
import Image from 'next/image'
import { useState } from 'react'

import { defaultThemeSlug, themes } from '@/astryx-themes'
import { TickScrollArea } from '@/components/tick-scrollbar'

import { DemoPrintLinks } from './demo-print-links'
import { WECHAT_CONTACT_QR_URL, WECHAT_CONTACT_TITLE } from './gallery-controls'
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

type DrawerTabId = 'quote' | 'automation'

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
    <VStack as="section" gap={5} data-slot={`quote-${groupView}-view`} className="tabular-nums">
      {groups.map((group) => (
        <Card key={group.name} variant="default" padding={4} className="proposal-group-card">
          <VStack gap={3}>
            <HStack vAlign="center" hAlign="between" gap={3}>
              <HStack vAlign="center" gap={2} className="min-w-0">
                <Heading level={4} weight="semibold">
                  {group.name}
                </Heading>
                <Badge variant="neutral" label={`${group.rows.length} 项`} />
              </HStack>
              <Text type="label" color="accent" weight="semibold" hasTabularNumbers>
                {price(group.subtotal)}
              </Text>
            </HStack>
            <Divider />
            <ul className="proposal-line-list">
              {group.rows.map((row) => (
                <li key={row.itemId} className="proposal-line-item">
                  <HStack vAlign="start" hAlign="between" gap={3}>
                    <VStack gap={1} className="min-w-0 flex-1">
                      <Text type="label" color="primary" weight="medium">
                        {row.brand} · {row.productName}
                      </Text>
                      {row.note && (
                        <Text type="supporting" color="secondary">
                          {row.note}
                        </Text>
                      )}
                      <Text type="supporting" color="disabled" hasTabularNumbers>
                        {price(row.referenceUnitPrice)} × {row.qty} {row.unit}
                      </Text>
                    </VStack>
                    <Text
                      type="label"
                      color="primary"
                      weight="semibold"
                      hasTabularNumbers
                      className="shrink-0 text-right"
                    >
                      {price(row.qty * row.referenceUnitPrice)}
                    </Text>
                  </HStack>
                </li>
              ))}
            </ul>
          </VStack>
        </Card>
      ))}

      <Card
        variant="muted"
        padding={4}
        data-slot="quote-services-section"
        className="proposal-group-card"
      >
        <VStack gap={3}>
          <HStack vAlign="center" hAlign="between" gap={3}>
            <Heading level={4} weight="semibold">
              安装与服务费
            </Heading>
            <Text type="label" color="accent" weight="semibold" hasTabularNumbers>
              {price(computeEcosystemServiceTotal(plan))}
            </Text>
          </HStack>
          <Divider />
          <VStack gap={2}>
            {plan.services.map((service) => (
              <HStack key={service.id} vAlign="center" hAlign="between" gap={3}>
                <Text type="body" color="primary">
                  {service.id.endsWith('-design') ? '点位深化设计' : '设备安装、组网与联调'}
                </Text>
                <Text type="label" color="primary" weight="medium" hasTabularNumbers>
                  {price(service.referencePrice)}
                </Text>
              </HStack>
            ))}
          </VStack>
        </VStack>
      </Card>
    </VStack>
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
  const [activeTab, setActiveTab] = useState<DrawerTabId>('quote')
  const [groupView, setGroupView] = useState<QuoteGroupView>('system')
  const [wechatExpanded, setWechatExpanded] = useState(false)
  const plan = getQuoteEcosystemPlan(ecosystemId)

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={isDarkChrome ? 'dark' : 'light'}>
      <Drawer
        isOpen
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
        label="报价与方案"
        side="end"
        width={640}
        padding={0}
        experimental={{ isFullWidthOnMobile: true }}
        data-slot="proposal-drawer"
        data-ecosystem={plan.id}
        data-quote-mode={quoteMode}
        data-quote-view={groupView}
        data-active-tab={activeTab}
        className="proposal-astryx-drawer"
      >
        <Layout
          header={
            <VStack gap={0} className="proposal-drawer-head">
              <section className="proposal-drawer-header-bar">
                <DrawerHeader
                  title="报价与方案"
                  subtitle={
                    referenceSample
                      ? '110㎡ 平层实景参考报价与自动化方案'
                      : '110㎡ 改善三居 · 10 间功能区单源明细'
                  }
                  endContent={
                    <IconButton
                      variant="ghost"
                      size="sm"
                      label="关闭方案抽屉"
                      icon={<X className="size-4" aria-hidden />}
                      onClick={onClose}
                    />
                  }
                />
              </section>
              {referenceSample && (
                <section className="proposal-reference-notice">
                  <HStack vAlign="start" gap={2}>
                    <Info
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-(--color-icon-accent)"
                    />
                    <Text type="supporting" color="secondary">
                      此处报价与打印仅适用于 110㎡ 平层样板。演示联动时将切换至平层。
                    </Text>
                  </HStack>
                </section>
              )}
              <section className="proposal-drawer-tabs">
                <TabList
                  role="tablist"
                  aria-label="报价与方案"
                  value={activeTab}
                  onChange={(next) => setActiveTab(next as DrawerTabId)}
                  layout="fill"
                  hasDivider
                >
                  <Tab
                    value="quote"
                    label="报价"
                    panelId="proposal-content"
                    data-proposal-tab="quote"
                  />
                  <Tab
                    value="automation"
                    label="方案"
                    panelId="proposal-content"
                    data-proposal-tab="automation"
                  />
                </TabList>
              </section>
            </VStack>
          }
          content={
            <LayoutContent
              key={activeTab}
              id="proposal-content"
              role="tabpanel"
              data-slot={`proposal-tab-${activeTab}`}
              padding={0}
              isScrollable={false}
              className="proposal-drawer-body flex flex-col"
            >
              <TickScrollArea
                className="h-full min-h-0 flex-1"
                viewportClassName="px-5 py-5 sm:p-6"
                label={activeTab === 'quote' ? '报价明细滚动刻度' : '自动化方案滚动刻度'}
              >
                {activeTab === 'quote' ? (
                  <VStack gap={5}>
                    <section
                      role="group"
                      aria-label="全屋智能品牌生态切换"
                      className="proposal-eco-grid"
                    >
                      {QUOTE_ECOSYSTEM_PLANS.map((eco) => {
                        const active = eco.id === ecosystemId
                        const displayTitle =
                          eco.id === 'aqara_flagship' ? 'Aqara 专业版' : eco.shortName
                        const displayNote =
                          eco.id === 'aqara_flagship'
                            ? '旗舰无线 · 工程级稳定响应'
                            : '高性价比 · 全屋实用优选'
                        return (
                          <button
                            key={eco.id}
                            type="button"
                            data-ecosystem-btn={eco.id}
                            aria-pressed={active}
                            onClick={() => onEcosystemChange(eco.id)}
                            className="proposal-eco-card"
                          >
                            <HStack vAlign="center" hAlign="between" gap={2} width="100%">
                              <Text
                                type="label"
                                weight="semibold"
                                color={active ? 'accent' : 'primary'}
                              >
                                {displayTitle}
                              </Text>
                              {active && (
                                <i aria-hidden className="proposal-eco-check">
                                  <Check className="size-3.5" strokeWidth={2.2} />
                                </i>
                              )}
                            </HStack>
                            <Text type="supporting" color="secondary" className="text-left">
                              {displayNote}
                            </Text>
                          </button>
                        )
                      })}
                    </section>

                    <HStack
                      vAlign="center"
                      hAlign="between"
                      gap={3}
                      wrap="wrap"
                      className="proposal-filter-bar"
                    >
                      <SegmentedControl
                        label="报价汇总视角切换"
                        size="sm"
                        value={groupView}
                        onChange={(next) => setGroupView(next as QuoteGroupView)}
                      >
                        <SegmentedControlItem
                          value="system"
                          label="按系统"
                          data-quote-view-btn="system"
                        />
                        <SegmentedControlItem
                          value="room"
                          label="按房间"
                          data-quote-view-btn="room"
                        />
                      </SegmentedControl>

                      <SegmentedControl
                        label="报价角色切换"
                        size="sm"
                        value={quoteMode}
                        onChange={(next) => onQuoteModeChange(next as QuoteViewMode)}
                      >
                        <SegmentedControlItem
                          value="owner"
                          label="业主报价"
                          data-quote-mode-btn="owner"
                        />
                        <SegmentedControlItem
                          value="integrator"
                          label="集成商留白报价"
                          data-quote-mode-btn="integrator"
                        />
                      </SegmentedControl>
                    </HStack>

                    <QuoteDetails
                      ecosystemId={ecosystemId}
                      quoteMode={quoteMode}
                      groupView={groupView}
                    />
                  </VStack>
                ) : (
                  <VStack as="ul" gap={3} className="proposal-script-list">
                    {AUTOMATION_SCRIPTS.map((script) => (
                      <li key={script.id} data-automation-card={script.id}>
                        <Card variant="default" padding={4} className="proposal-script-card">
                          <VStack gap={3}>
                            <HStack vAlign="center" hAlign="between" gap={3}>
                              <HStack vAlign="center" gap={2} className="min-w-0 flex-1">
                                <Badge variant="blue" label={script.code} />
                                <Heading level={4} weight="semibold" className="truncate">
                                  {script.title}
                                </Heading>
                              </HStack>
                              <Button
                                variant="secondary"
                                size="sm"
                                label="3D 演示"
                                icon={<Play className="size-3.5" aria-hidden />}
                                data-preview-script={script.id}
                                onClick={() => onPreviewAutomationScript(script)}
                              />
                            </HStack>
                            <Text type="body" color="primary">
                              {script.trigger}
                            </Text>
                            <Divider />
                            <ol className="proposal-script-steps">
                              {script.actions.map((action, idx) => (
                                <li key={action} className="proposal-script-step">
                                  <Text
                                    type="code"
                                    size="sm"
                                    color="accent"
                                    hasTabularNumbers
                                    className="shrink-0 text-[11px]"
                                  >
                                    0{idx + 1}
                                  </Text>
                                  <Text type="supporting" color="secondary">
                                    {action}
                                  </Text>
                                </li>
                              ))}
                            </ol>
                          </VStack>
                        </Card>
                      </li>
                    ))}
                  </VStack>
                )}
              </TickScrollArea>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider className="proposal-drawer-footer">
              <VStack gap={3} width="100%">
                <HStack vAlign="center" hAlign="between" gap={4} width="100%">
                  {activeTab === 'quote' ? (
                    <VStack gap={0.5} data-slot="quote-summary-card" className="tabular-nums">
                      <HStack vAlign="center" gap={2} wrap="wrap">
                        <Text type="supporting" color="secondary" weight="medium">
                          合计
                        </Text>
                        <Text type="large" color="accent" weight="semibold" hasTabularNumbers>
                          {quoteMode === 'integrator'
                            ? '待定价'
                            : formatCny(computeEcosystemGrandTotal(plan))}
                        </Text>
                      </HStack>
                      {quoteMode === 'owner' && (
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          设备 {formatCny(computeEcosystemHardwareTotal(plan))} · 服务{' '}
                          {formatCny(computeEcosystemServiceTotal(plan))}
                        </Text>
                      )}
                    </VStack>
                  ) : (
                    <Text type="supporting" color="secondary">
                      选择场景，立即在 3D 空间演示联动
                    </Text>
                  )}
                  <DemoPrintLinks
                    ecosystemId={ecosystemId}
                    mode={quoteMode}
                    document={activeTab === 'quote' ? 'quote' : 'proposal'}
                  />
                </HStack>

                <Divider />

                <section
                  data-slot="proposal-wechat-strip"
                  aria-label="微信咨询获取完整方案"
                  className="proposal-wechat-strip"
                >
                  {wechatExpanded && (
                    <figure
                      data-slot="proposal-wechat-qr-expanded"
                      className="proposal-wechat-expanded"
                    >
                      <Image
                        src={WECHAT_CONTACT_QR_URL}
                        alt={WECHAT_CONTACT_TITLE}
                        width={888}
                        height={1131}
                        unoptimized
                        className="proposal-wechat-expanded-img"
                      />
                    </figure>
                  )}
                  <HStack vAlign="center" hAlign="between" gap={3} width="100%">
                    <HStack vAlign="center" gap={3} className="min-w-0 flex-1">
                      <span className="proposal-wechat-thumb">
                        <Image
                          src={WECHAT_CONTACT_QR_URL}
                          alt="微信二维码缩略图"
                          width={888}
                          height={1131}
                          unoptimized
                          className="proposal-wechat-thumb-img"
                        />
                      </span>
                      <VStack gap={0.5} className="min-w-0">
                        <HStack vAlign="center" gap={1.5}>
                          <MessageCircle
                            aria-hidden
                            className="size-3.5 shrink-0 text-(--color-icon-accent)"
                            strokeWidth={1.6}
                          />
                          <Text type="label" color="primary" weight="medium" className="truncate">
                            扫码加微信获取完整方案
                          </Text>
                        </HStack>
                        <Text type="supporting" color="secondary" className="truncate">
                          智能玩家-L宇 · 方案演示 / 定制合作 / 客户端体验
                        </Text>
                      </VStack>
                    </HStack>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-action="proposal-wechat-toggle"
                      aria-expanded={wechatExpanded}
                      label={wechatExpanded ? '收起码' : '展开扫码'}
                      endContent={
                        <ChevronDown
                          aria-hidden
                          className={`size-3.5 transition-transform ${wechatExpanded ? 'rotate-180' : ''}`}
                        />
                      }
                      onClick={() => setWechatExpanded((prev) => !prev)}
                    />
                  </HStack>
                </section>
              </VStack>
            </LayoutFooter>
          }
        />
      </Drawer>
    </Theme>
  )
}

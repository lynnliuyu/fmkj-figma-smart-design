'use client'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Divider } from '@astryxdesign/core/Divider'
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer'
import { Heading } from '@astryxdesign/core/Heading'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { HStack, VStack } from '@astryxdesign/core/Stack'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { Text } from '@astryxdesign/core/Text'
import { Theme } from '@astryxdesign/core/theme'
import { Layers, MessageCircle, Phone, X } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useMemo, useRef } from 'react'

import { defaultThemeSlug, themes } from '@/astryx-themes'
import { money } from '@/components/landing/section'
import { PendingQuotePrices } from '@/components/pending-quote-prices'
import { TickScrollArea } from '@/components/tick-scrollbar'
import type { CompanyInfo } from '@/lib/cached-data'
import type { LandingShowcase } from '@/lib/landing-showcase'
import {
  PENDING_QUOTE_PRICE,
  PENDING_QUOTE_PRICE_BADGE,
  PENDING_QUOTE_PRICE_NOTE,
  yuan,
} from '@/lib/quotes'
import { cn } from '@/lib/utils'

import { ClientDecisionPanel, type CompareQuote } from './client-decision-panel'
import { ShareExportButton } from './share-export-button'
import { groupShareQuoteByRoom, isAllPendingShareQuote } from './share-quote-rooms'

export type ShareDrawerTab = 'quote' | 'proposal'

export interface ShareDrawerProps {
  isOpen: boolean
  activeTab: ShareDrawerTab
  onTabChange: (tab: ShareDrawerTab) => void
  onClose: () => void
  isDarkChrome: boolean
  data: LandingShowcase
  company: CompanyInfo
  compare: CompareQuote[]
  shareToken: string
  projectId: string
  canSubmit: boolean
  focusDecisionNonce: number
  onSwitchTo2d?: () => void
}

function resolveQuoteStatusBadge(quote: NonNullable<LandingShowcase['quote']>) {
  const confirmed =
    quote.status === 'accepted' || quote.status === 'confirmed' || quote.isFinalized === true
  if (confirmed) return { variant: 'success' as const, label: '已确认' }
  if (quote.status === 'sent') return { variant: 'warning' as const, label: '已发送' }
  return { variant: 'neutral' as const, label: '草稿' }
}

/**
 * 业主分享页右侧极简两栏抽屉（与官网同款 Astryx Drawer + TickScrollArea）：
 * - 栏 1「报价」：只给业主看最清晰干净的定稿报价（总额、按房间设备清单、附加费、优惠、轻量导出/打印），零版式/风格切换器；
 * - 栏 2「方案」：只读方案概览 + 直切 2D 点位图入口 + 若 `canSubmit && compare.length > 0` 优雅收纳意向确认与手写签字，零模板/主题切换器。
 */
export function ShareDrawer({
  isOpen,
  activeTab,
  onTabChange,
  onClose,
  isDarkChrome,
  data,
  company,
  compare,
  shareToken,
  projectId,
  canSubmit,
  focusDecisionNonce,
  onSwitchTo2d,
}: ShareDrawerProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const roomGroups = useMemo(() => groupShareQuoteByRoom(data), [data])
  const quote = data.quote
  const allPendingQuote = isAllPendingShareQuote(quote)
  const hasPendingLines = Boolean(quote?.pendingPriceLines?.length)
  const quoteBadge = quote ? resolveQuoteStatusBadge(quote) : null
  const address = [data.project.community, data.project.address].filter(Boolean).join(' ')

  const subtitle = [
    address || data.project.customer,
    data.project.platform,
    data.roomCount > 0 || data.pointCount > 0
      ? `${data.roomCount} 间功能区 · ${data.pointCount} 点位`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')

  // 从顶栏点「确认意向」时自动滚动定位到意向确认区
  useEffect(() => {
    if (!isOpen || activeTab !== 'proposal' || focusDecisionNonce <= 0) return
    const timer = window.setTimeout(() => {
      const target = viewportRef.current?.querySelector<HTMLElement>('#decide')
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [isOpen, activeTab, focusDecisionNonce])

  if (!isOpen) return null

  return (
    <Theme theme={themes[defaultThemeSlug]} mode={isDarkChrome ? 'dark' : 'light'}>
      <Drawer
        isOpen
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
        label="报价与方案"
        side="end"
        width={600}
        padding={0}
        experimental={{ isFullWidthOnMobile: true }}
        data-slot="share-proposal-drawer"
        data-active-tab={activeTab}
        data-dark-chrome={isDarkChrome ? 'true' : 'false'}
        className={cn('share-astryx-drawer', isDarkChrome && 'dark')}
      >
        <Layout
          header={
            <VStack gap={0} className="share-drawer-head">
              <section className="share-drawer-header-bar">
                <DrawerHeader
                  title={data.project.name}
                  subtitle={subtitle || company.name}
                  endContent={
                    <IconButton
                      variant="ghost"
                      size="sm"
                      label="关闭报价与方案抽屉"
                      icon={<X className="size-4" aria-hidden />}
                      onClick={onClose}
                    />
                  }
                />
              </section>
              <section className="share-drawer-tabs">
                <TabList
                  role="tablist"
                  aria-label="报价与方案"
                  value={activeTab}
                  onChange={(next) => onTabChange(next as ShareDrawerTab)}
                  layout="fill"
                  hasDivider
                >
                  <Tab
                    value="quote"
                    label="报价"
                    panelId="share-drawer-panel"
                    data-share-tab="quote"
                  />
                  <Tab
                    value="proposal"
                    label="方案"
                    panelId="share-drawer-panel"
                    data-share-tab="proposal"
                  />
                </TabList>
              </section>
            </VStack>
          }
          content={
            <LayoutContent
              key={activeTab}
              id="share-drawer-panel"
              role="tabpanel"
              data-slot={`share-drawer-tab-${activeTab}`}
              padding={0}
              isScrollable={false}
              className={cn('share-drawer-body flex flex-col', isDarkChrome && 'dark')}
            >
              <TickScrollArea
                viewportRef={viewportRef}
                className="h-full min-h-0 flex-1"
                viewportClassName="px-5 py-5 sm:p-6"
                label={activeTab === 'quote' ? '报价明细滚动刻度' : '方案概览滚动刻度'}
              >
                {activeTab === 'quote' ? (
                  quote ? (
                    <article
                      data-export-page="flow"
                      data-slot="share-quote-content"
                      className="tabular-nums"
                    >
                      <VStack gap={4}>
                        {/* 项目总额摘要卡片 */}
                        <Card
                          variant="default"
                          padding={4}
                          data-pdf-block=""
                          data-slot="share-quote-summary"
                          className="share-quote-card"
                        >
                          <VStack gap={2}>
                            <HStack vAlign="center" hAlign="between" gap={2} wrap="wrap">
                              <Text type="supporting" color="secondary" weight="medium">
                                {quote.title || (hasPendingLines ? '已定价合计' : '项目总额')}
                              </Text>
                              {quoteBadge && (
                                <Badge variant={quoteBadge.variant} label={quoteBadge.label} />
                              )}
                            </HStack>
                            <HStack vAlign="center" gap={2} wrap="wrap">
                              <Text
                                type="large"
                                size="lg"
                                color="accent"
                                weight="semibold"
                                hasTabularNumbers
                                data-slot="share-quote-grand-total"
                              >
                                {allPendingQuote ? PENDING_QUOTE_PRICE_BADGE : money(quote.total)}
                              </Text>
                              <Text type="supporting" color="secondary">
                                {hasPendingLines ? '已定价合计' : '项目总额'}
                              </Text>
                            </HStack>
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              设备小计{' '}
                              {allPendingQuote
                                ? PENDING_QUOTE_PRICE_BADGE
                                : money(quote.productTotal)}
                              {quote.fees.length > 0
                                ? ` · 附加费 ${money(quote.fees.reduce((s, f) => s + f.amount, 0))}`
                                : ''}
                              {quote.discount > 0 ? ` · 优惠 −${money(quote.discount)}` : ''}
                            </Text>
                            {hasPendingLines && (
                              <Text type="supporting" color="secondary">
                                {PENDING_QUOTE_PRICE_NOTE}
                              </Text>
                            )}
                          </VStack>
                        </Card>

                        {/* 按房间分组的设备清单 */}
                        {roomGroups.map((group) => (
                          <Card
                            key={group.roomName}
                            variant="default"
                            padding={4}
                            data-pdf-block=""
                            data-slot="share-quote-room-group"
                            data-room-name={group.roomName}
                            className="share-quote-card"
                          >
                            <VStack gap={3}>
                              <HStack vAlign="center" hAlign="between" gap={3}>
                                <HStack vAlign="center" gap={2} className="min-w-0">
                                  <Heading level={4} weight="semibold">
                                    {group.roomName}
                                  </Heading>
                                  <Badge variant="neutral" label={`${group.itemCount} 项`} />
                                </HStack>
                                <Text
                                  type="label"
                                  color="accent"
                                  weight="semibold"
                                  hasTabularNumbers
                                >
                                  {group.allPendingPrice
                                    ? PENDING_QUOTE_PRICE_BADGE
                                    : group.hasPendingPrice
                                      ? `${yuan(group.subtotal)} + ${PENDING_QUOTE_PRICE}`
                                      : yuan(group.subtotal)}
                                </Text>
                              </HStack>
                              <Divider />
                              <ul className="share-quote-line-list">
                                {group.rows.map((row) => (
                                  <li key={row.key} className="share-quote-line-item">
                                    <HStack vAlign="start" hAlign="between" gap={3}>
                                      <VStack gap={1} className="min-w-0 flex-1">
                                        <Text type="label" color="primary" weight="medium">
                                          {row.brandName
                                            ? `${row.brandName} · ${row.name}`
                                            : row.name}
                                        </Text>
                                        {row.sku && (
                                          <Text type="supporting" color="secondary">
                                            型号：{row.sku}
                                          </Text>
                                        )}
                                        <HStack vAlign="center" gap={2} wrap="wrap">
                                          <Text
                                            type="supporting"
                                            color="disabled"
                                            hasTabularNumbers
                                          >
                                            {row.pendingPrice
                                              ? `${PENDING_QUOTE_PRICE_BADGE} · ${row.qty} ${row.unit}`
                                              : `${yuan(row.price)} × ${row.qty} ${row.unit}`}
                                          </Text>
                                          {row.productId && row.hasJdLink && (
                                            <a
                                              href={`/go/p/${row.productId}`}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="text-xs font-medium text-(--color-text-accent) hover:underline"
                                            >
                                              去京东查看
                                            </a>
                                          )}
                                        </HStack>
                                      </VStack>
                                      <Text
                                        type="label"
                                        color={row.pendingPrice ? 'secondary' : 'primary'}
                                        weight="semibold"
                                        hasTabularNumbers
                                        className="shrink-0 text-right"
                                      >
                                        {row.pendingPrice
                                          ? PENDING_QUOTE_PRICE_BADGE
                                          : yuan(row.subtotal)}
                                      </Text>
                                    </HStack>
                                  </li>
                                ))}
                              </ul>
                            </VStack>
                          </Card>
                        ))}

                        {/* 待定价设备单列摘要（#378：已删除产品缺快照或待查价项单列提示，绝不折算 ¥0.00） */}
                        {hasPendingLines && (
                          <Card
                            variant="muted"
                            padding={4}
                            data-pdf-block=""
                            data-slot="share-quote-pending-section"
                            className="share-quote-card"
                          >
                            <PendingQuotePrices
                              lines={quote.pendingPriceLines ?? []}
                              className="text-sm"
                            />
                          </Card>
                        )}

                        {/* 附加费与优惠 */}
                        {(quote.fees.length > 0 || quote.discount > 0) && (
                          <Card
                            variant="muted"
                            padding={4}
                            data-pdf-block=""
                            data-slot="share-quote-fees-section"
                            className="share-quote-card"
                          >
                            <VStack gap={2}>
                              <Heading level={4} weight="semibold">
                                附加费与优惠
                              </Heading>
                              <Divider />
                              <VStack gap={2}>
                                {quote.fees.map((fee, idx) => (
                                  <HStack
                                    key={`${fee.name}-${idx}`}
                                    vAlign="center"
                                    hAlign="between"
                                    gap={3}
                                  >
                                    <Text type="body" color="primary">
                                      {fee.name || '附加服务费'}
                                    </Text>
                                    <Text
                                      type="label"
                                      color="primary"
                                      weight="medium"
                                      hasTabularNumbers
                                    >
                                      {yuan(fee.amount)}
                                    </Text>
                                  </HStack>
                                ))}
                                {quote.discount > 0 && (
                                  <HStack vAlign="center" hAlign="between" gap={3}>
                                    <Text type="body" color="primary">
                                      方案优惠
                                    </Text>
                                    <Text
                                      type="label"
                                      color="accent"
                                      weight="medium"
                                      hasTabularNumbers
                                    >
                                      −{yuan(quote.discount)}
                                    </Text>
                                  </HStack>
                                )}
                              </VStack>
                            </VStack>
                          </Card>
                        )}
                      </VStack>
                    </article>
                  ) : (
                    <Card variant="muted" padding={5} className="share-quote-card">
                      <Text type="body" color="secondary">
                        当前方案暂未生成报价清单，请联系对接设计师获取最新报价。
                      </Text>
                    </Card>
                  )
                ) : (
                  <VStack gap={5} data-slot="share-proposal-overview">
                    {/* 精炼只读方案概览 */}
                    <Card variant="default" padding={4} className="share-quote-card">
                      <VStack gap={3}>
                        <HStack vAlign="center" hAlign="between" gap={2}>
                          <Heading level={4} weight="semibold">
                            方案概览
                          </Heading>
                          {data.sheets.length > 0 && onSwitchTo2d && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              icon={<Layers className="size-3.5" aria-hidden />}
                              label="查看 2D 点位图"
                              data-action="drawer-switch-2d"
                              onClick={() => {
                                onSwitchTo2d()
                                onClose()
                              }}
                            />
                          )}
                        </HStack>
                        <Divider />
                        <dl className="share-overview-dl">
                          {data.project.customer && (
                            <section>
                              <dt>业主</dt>
                              <dd>{data.project.customer}</dd>
                            </section>
                          )}
                          {address && (
                            <section>
                              <dt>项目地址</dt>
                              <dd>{address}</dd>
                            </section>
                          )}
                          {data.project.platform && (
                            <section>
                              <dt>主控平台</dt>
                              <dd>{data.project.platform}</dd>
                            </section>
                          )}
                          <section>
                            <dt>空间与点位</dt>
                            <dd className="tabular-nums">
                              {data.roomCount} 个功能区 · {data.pointCount} 个智能点位
                              {data.sheets.length > 1 ? ` · ${data.sheets.length} 层` : ''}
                            </dd>
                          </section>
                        </dl>
                      </VStack>
                    </Card>

                    {/* 专属服务团队联系信息 */}
                    <Card variant="muted" padding={4} className="share-quote-card">
                      <HStack vAlign="center" hAlign="between" gap={4} wrap="wrap">
                        <VStack gap={1.5} className="min-w-0 flex-1">
                          <Text type="supporting" color="secondary">
                            设计及交付服务商
                          </Text>
                          <Heading level={4} weight="semibold">
                            {company.name}
                          </Heading>
                          {company.slogan && (
                            <Text type="supporting" color="secondary">
                              {company.slogan}
                            </Text>
                          )}
                          {company.phone && (
                            <HStack vAlign="center" gap={1.5}>
                              <Phone
                                className="size-3.5 text-(--color-icon-secondary)"
                                aria-hidden
                              />
                              <Text type="supporting" color="primary" hasTabularNumbers>
                                {company.phone}
                              </Text>
                            </HStack>
                          )}
                          {company.address && (
                            <Text type="supporting" color="secondary">
                              {company.address}
                            </Text>
                          )}
                        </VStack>
                        {company.qrCode?.url && (
                          <VStack vAlign="center" gap={1} className="shrink-0">
                            <Image
                              src={company.qrCode.url}
                              alt={company.qrCaption || '微信联系二维码'}
                              width={84}
                              height={84}
                              unoptimized
                              className="size-20 rounded-lg border border-(--color-border) bg-white object-contain p-1"
                            />
                            <HStack vAlign="center" gap={1}>
                              <MessageCircle
                                className="size-3 text-(--color-icon-accent)"
                                aria-hidden
                              />
                              <Text type="supporting" color="secondary">
                                {company.qrCaption || '扫码添加微信'}
                              </Text>
                            </HStack>
                          </VStack>
                        )}
                      </HStack>
                    </Card>

                    {/* 意向确认与手写签字（仅真实可提交分享链接展示，/share/demo 不显示） */}
                    {canSubmit && compare.length > 0 && (
                      <ClientDecisionPanel
                        shareToken={shareToken}
                        quotes={compare}
                        companyName={company.name}
                        defaultName={data.project.customer}
                        canSubmit={canSubmit}
                        compact
                      />
                    )}
                  </VStack>
                )}
              </TickScrollArea>
            </LayoutContent>
          }
          footer={
            activeTab === 'quote' && quote ? (
              <LayoutFooter hasDivider className="share-drawer-footer">
                <HStack vAlign="center" hAlign="between" gap={3} width="100%">
                  <VStack gap={0.5} data-slot="share-drawer-total" className="tabular-nums">
                    <HStack vAlign="center" gap={2} wrap="wrap">
                      <Text type="supporting" color="secondary" weight="medium">
                        {hasPendingLines ? '已定价合计' : '合计'}
                      </Text>
                      <Text type="large" color="accent" weight="semibold" hasTabularNumbers>
                        {allPendingQuote ? PENDING_QUOTE_PRICE_BADGE : money(quote.total)}
                      </Text>
                    </HStack>
                  </VStack>
                  <ShareExportButton
                    projectName={data.project.name}
                    shareToken={shareToken}
                    projectId={projectId}
                    variant="secondary"
                    label="导出 / 打印"
                  />
                </HStack>
              </LayoutFooter>
            ) : undefined
          }
        />
      </Drawer>
    </Theme>
  )
}

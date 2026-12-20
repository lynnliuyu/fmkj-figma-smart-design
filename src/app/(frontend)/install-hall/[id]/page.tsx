import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Lock, MapPin, ShieldCheck } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Card } from '@astryxdesign/core/Card'
import { MaskedPlanPreview } from '@/components/install-marketplace/masked-plan-preview'
import {
  MarketplaceLinkButton,
  OrderStatusBadge,
  ProcurementBadge,
  WarrantyText,
} from '@/components/install-marketplace/order-chips'
import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { formatYuan, INSTALL_CATEGORY_LABELS } from '@/lib/install-marketplace'
import { getPublicInstallOrderDetail } from '@/lib/install-marketplace-server'

import { InstallHallBidForm } from './install-hall-bid-form'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: pageTitle('安装调试需求详情'),
}

export default async function InstallHallDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const viewer = await appAuth.getCurrentUser().catch(() => null)
  const outcome = await getPublicInstallOrderDetail(id, viewer)
  if (!outcome.ok) notFound()

  const { order, viewerApprovalStatus, canBid, isOwner, myBid } = outcome.data

  return (
    <div className="flex min-h-svh flex-col bg-canvas text-foreground">
      <LandingNav />
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/install-hall"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            返回接单大厅
          </Link>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 text-primary" />
            已隐藏业主姓名、电话、微信与精确门牌号
          </span>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
          {/* 左：脱敏需求与 2D 点位图 */}
          <div className="space-y-5">
            <Card
              padding={0}
              data-slot="install-hall-detail-card"
              className="space-y-5 rounded-2xl border-0 bg-card p-6 shadow-2xs ring-1 ring-border/80"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="flex items-center gap-1.5 text-xl font-semibold text-foreground">
                      <MapPin className="size-4 text-primary" />
                      {order.city} · {order.district}
                    </h1>
                    <OrderStatusBadge status={order.status} />
                    <ProcurementBadge mode={order.procurementMode} />
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {order.areaSqm ? `建筑面积 ${order.areaSqm}㎡ · ` : ''}
                    点位总数 {order.pointCount} 个 · 质保要求：
                    <WarrantyText period={order.warrantyPeriod} />
                    {order.includeFirstCommissioning ? ' · 含首次全屋调试' : ' · 不含首次调试'}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-[11px] text-muted-foreground">业主心理出价</p>
                  <p className="font-mono text-3xl font-semibold text-foreground tabular-nums">
                    {formatYuan(order.budgetYuan)}
                  </p>
                </div>
              </div>

              <div className="space-y-2 border-t border-border/60 pt-4">
                <p className="text-xs font-medium text-muted-foreground">需安装调试品类</p>
                <div className="flex flex-wrap gap-1.5">
                  {order.installCategories.map((cat) => (
                    <Badge key={cat} variant="neutral" label={INSTALL_CATEGORY_LABELS[cat]} />
                  ))}
                </div>
              </div>

              {order.categorySummary.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">脱敏点位品类统计</p>
                  <div className="flex flex-wrap gap-2">
                    {order.categorySummary.map((item) => (
                      <span
                        key={item.key}
                        className="rounded-full bg-subtle px-2.5 py-1 text-xs text-foreground tabular-nums ring-1 ring-border/70"
                      >
                        {item.label} × {item.count}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {order.expectedSchedule ? (
                <div className="space-y-1 text-xs">
                  <p className="font-medium text-muted-foreground">期望进场时间</p>
                  <p className="text-foreground">{order.expectedSchedule}</p>
                </div>
              ) : null}

              {order.notes ? (
                <div className="space-y-1 text-xs">
                  <p className="font-medium text-muted-foreground">业主补充要求</p>
                  <p className="leading-relaxed whitespace-pre-wrap text-foreground/90">
                    {order.notes}
                  </p>
                </div>
              ) : null}
            </Card>

            {/* 脱敏 2D 几何快照：仅已认证合作服务商或发布者本人可见 */}
            <Card
              padding={0}
              className="space-y-3 rounded-2xl border-0 bg-card p-6 shadow-2xs ring-1 ring-border/80"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">脱敏 2D 点位示意图</h2>
                <span className="text-xs text-muted-foreground tabular-nums">
                  共 {order.pointCount} 个点位
                </span>
              </div>

              {order.canViewPlanSnapshot ? (
                <MaskedPlanPreview snapshot={order.maskedPointMapSnapshot} />
              ) : (
                <div
                  data-slot="masked-plan-locked"
                  className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/25 px-6 py-12 text-center"
                >
                  <span className="flex size-10 items-center justify-center rounded-xl bg-card text-muted-foreground ring-1 ring-border/70">
                    <Lock className="size-4" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-foreground">
                    认证合作服务商可查看完整 2D 点位几何图
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                    为保护业主户型隐私，仅通过平台审核的合作服务商可预览脱敏几何点位分布并提交应标。
                  </p>
                  <MarketplaceLinkButton
                    href="/partners"
                    variant="primary"
                    size="sm"
                    className="mt-4"
                    label={
                      viewerApprovalStatus === 'pending' ? '查看入驻审核进度' : '申请成为合作服务商'
                    }
                  />
                </div>
              )}
            </Card>
          </div>

          {/* 右：接单应标区 */}
          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <Card
              padding={0}
              className="rounded-2xl border-0 bg-card p-6 shadow-2xs ring-1 ring-border/80"
            >
              {isOwner ? (
                <div className="space-y-3 text-sm">
                  <h2 className="font-semibold text-foreground">这是你发布的需求单</h2>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    以上为服务商在接单大厅看到的脱敏展示效果（不包含你的联系方式、姓名与门牌号）。
                  </p>
                  <MarketplaceLinkButton
                    href="/install-orders"
                    variant="primary"
                    size="sm"
                    label="前往我的安装需求单管理"
                  />
                </div>
              ) : canBid ? (
                <InstallHallBidForm
                  orderId={order.id}
                  defaultBudgetYuan={order.budgetYuan}
                  initialBid={myBid}
                />
              ) : (
                <div data-slot="bid-gate-card" className="space-y-3">
                  <h2 className="text-sm font-semibold text-foreground">愿意接单 / 申请承接</h2>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {viewerApprovalStatus === 'guest'
                      ? '请先登录并申请入驻合作服务商，审核通过后即可对本单提交报价与接单意向。'
                      : viewerApprovalStatus === 'pending'
                        ? '你的合作服务商申请正在审核中，审核通过后即可点击「愿意接单」应标。'
                        : viewerApprovalStatus === 'suspended'
                          ? '当前服务商合作资格已暂停，暂不可参与应标。'
                          : '你尚未提交合作服务商入驻申请，完成申请并审核通过后即可应标接单。'}
                  </p>
                  <MarketplaceLinkButton
                    href={
                      viewerApprovalStatus === 'guest'
                        ? `/login?from=${encodeURIComponent(`/install-hall/${order.id}`)}`
                        : '/partners'
                    }
                    variant="primary"
                    size="sm"
                    label={
                      viewerApprovalStatus === 'guest'
                        ? '登录并申请接单'
                        : viewerApprovalStatus === 'pending'
                          ? '查看入驻审核进度'
                          : '申请入驻成为合作服务商'
                    }
                  />
                </div>
              )}
            </Card>
          </aside>
        </div>
      </main>
      <LandingFooter />
    </div>
  )
}

'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Pencil, ShieldCheck, Wrench, XCircle } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Field } from '@astryxdesign/core/Field'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import {
  formatYuan,
  OrderStatusBadge,
  ProcurementBadge,
  WarrantyText,
} from '@/components/install-marketplace/order-chips'
import { WORKBENCH_PAGE_CLASS, WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import {
  INSTALL_BID_STATUS_LABELS,
  INSTALL_CATEGORY_LABELS,
  PARTNER_ECOSYSTEM_LABELS,
  type OwnerInstallOrderDTO,
} from '@/lib/install-marketplace'

export function MyInstallOrdersClient({
  initialOrders,
}: {
  initialOrders: OwnerInstallOrderDTO[]
}) {
  const showToast = useToast()
  const [orders, setOrders] = useState<OwnerInstallOrderDTO[]>(initialOrders)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editBudget, setEditBudget] = useState('')
  const [editSchedule, setEditSchedule] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  function beginEdit(order: OwnerInstallOrderDTO) {
    setEditingId(order.id)
    setEditBudget(String(order.budgetYuan))
    setEditSchedule(order.expectedSchedule ?? '')
    setEditNotes(order.notes ?? '')
  }

  async function patchOrder(orderId: string, payload: Record<string, unknown>, successMsg: string) {
    setBusyId(orderId)
    try {
      const res = await fetch(`/api/my/install-orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        order?: OwnerInstallOrderDTO
        error?: string
      } | null
      if (!res.ok || !data?.ok || !data.order) {
        showToast({ body: data?.error || '更新失败，请稍后重试', type: 'error' })
        return
      }
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order! : o)))
      setEditingId(null)
      showToast({ body: successMsg })
    } catch {
      showToast({ body: '网络异常，请稍后重试', type: 'error' })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className={WORKBENCH_PAGE_CLASS}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className={WORKBENCH_SECTION_HEADING_CLASS}>我的安装需求单</h1>
          <p className="text-sm text-muted-foreground">
            管理你自主出价发布的安装调试需求，查看已收到的脱敏服务商应标意向。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            as={Link}
            href="/install-hall"
            variant="secondary"
            size="sm"
            label="浏览接单大厅"
          />
          <Button as={Link} href="/projects" variant="primary" size="sm" label="从项目发布新单" />
        </div>
      </header>

      {orders.length === 0 ? (
        <Card
          padding={0}
          className="rounded-2xl border-0 bg-card p-10 shadow-2xs ring-1 ring-border/80"
        >
          <EmptyState
            icon={<Wrench className="size-5" />}
            title="还没有发布安装调试需求单"
            description="在任意项目的「我家」「预算」或「方案」页点击「找师傅装调」，自动带入点位即可免费发布。"
            actions={
              <Button as={Link} href="/projects" variant="primary" size="sm" label="前往我的项目" />
            }
          />
        </Card>
      ) : (
        <div className="space-y-4" data-slot="my-install-orders-list">
          {orders.map((order) => {
            const isEditing = editingId === order.id
            const canEdit = order.status === 'open' || order.status === 'closed'
            return (
              <Card
                key={order.id}
                padding={0}
                data-slot="my-install-order-card"
                className="overflow-hidden rounded-2xl border-0 bg-card shadow-2xs ring-1 ring-border/80"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 sm:px-6">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-foreground">
                        {order.city} · {order.district}
                      </h2>
                      <OrderStatusBadge status={order.status} />
                      <ProcurementBadge mode={order.procurementMode} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {order.projectName ? `关联项目：${order.projectName} · ` : ''}
                      {order.areaSqm ? `${order.areaSqm}㎡ · ` : ''}
                      {order.pointCount} 个点位 · 质保：
                      <WarrantyText period={order.warrantyPeriod} />
                      {order.includeFirstCommissioning ? ' · 含首次全屋调试' : ''}
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {order.installCategories.map((cat) => (
                        <Badge key={cat} variant="neutral" label={INSTALL_CATEGORY_LABELS[cat]} />
                      ))}
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-[11px] text-muted-foreground">我的心理出价</p>
                    <p className="font-mono text-2xl font-semibold text-foreground tabular-nums">
                      {formatYuan(order.budgetYuan)}
                    </p>
                    <div className="mt-2 flex flex-wrap justify-end gap-2">
                      <Link
                        href={`/install-hall/${encodeURIComponent(order.id)}`}
                        className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      >
                        <span>脱敏预览</span>
                        <ArrowUpRight className="size-3.5" />
                      </Link>
                      {canEdit ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => (isEditing ? setEditingId(null) : beginEdit(order))}
                            icon={<Pencil className="size-3.5" />}
                            label={isEditing ? '取消编辑' : '修改出价'}
                          />
                          {order.status === 'open' ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              isDisabled={busyId === order.id}
                              onClick={() =>
                                void patchOrder(order.id, { status: 'closed' }, '已关闭该需求单')
                              }
                              icon={<XCircle className="size-3.5" />}
                              label="关闭需求单"
                            />
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-3 border-t border-border/70 bg-subtle/35 px-5 py-4 sm:px-6">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="心理出价（元）" inputID={`budget-${order.id}`}>
                        <TextInput
                          id={`budget-${order.id}`}
                          label="心理出价"
                          isLabelHidden
                          value={editBudget}
                          onChange={setEditBudget}
                        />
                      </Field>
                      <Field label="期望进场时间" inputID={`sched-${order.id}`}>
                        <TextInput
                          id={`sched-${order.id}`}
                          label="期望进场时间"
                          isLabelHidden
                          value={editSchedule}
                          onChange={setEditSchedule}
                        />
                      </Field>
                    </div>
                    <Field label="补充说明" inputID={`notes-${order.id}`}>
                      <TextArea
                        id={`notes-${order.id}`}
                        label="补充说明"
                        isLabelHidden
                        rows={2}
                        value={editNotes}
                        onChange={setEditNotes}
                      />
                    </Field>
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setEditingId(null)}
                        label="取消"
                      />
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        isDisabled={busyId === order.id}
                        isLoading={busyId === order.id}
                        onClick={() =>
                          void patchOrder(
                            order.id,
                            {
                              budgetYuan: Number(editBudget),
                              expectedSchedule: editSchedule,
                              notes: editNotes,
                            },
                            '需求单已更新',
                          )
                        }
                        label="保存修改"
                      />
                    </div>
                  </div>
                ) : null}

                {/* 隐私与收到的脱敏报名摘要 */}
                <div className="border-t border-border/60 bg-subtle/25 px-5 py-3.5 sm:px-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="size-3.5 text-primary" />
                      我的留联仅平台可见：{order.contactName}
                      {order.contactPhone ? ` · ${order.contactPhone}` : ''}
                      {order.contactWechat ? ` · 微信 ${order.contactWechat}` : ''}
                    </span>
                    <span className="tabular-nums">
                      已收到 <strong className="text-foreground">{order.bids.length}</strong>{' '}
                      位服务商意向
                    </span>
                  </div>

                  {order.bids.length > 0 ? (
                    <div className="mt-3 divide-y divide-border/60 rounded-xl bg-card ring-1 ring-border/70">
                      {order.bids.map((bid) => (
                        <div
                          key={bid.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{bid.partnerName}</span>
                              <Badge
                                variant={bid.status === 'selected' ? 'success' : 'neutral'}
                                label={INSTALL_BID_STATUS_LABELS[bid.status]}
                              />
                              {bid.canFullManaged ? (
                                <Badge variant="info" label="可全托管代买" />
                              ) : null}
                            </div>
                            <p className="text-muted-foreground">
                              {bid.partnerCities.length
                                ? `覆盖：${bid.partnerCities.join(' / ')} · `
                                : ''}
                              {bid.partnerExperienceYears != null
                                ? `${bid.partnerExperienceYears} 年经验 · `
                                : ''}
                              {bid.partnerEcosystems
                                .map((e) => PARTNER_ECOSYSTEM_LABELS[e])
                                .join('、')}
                            </p>
                            {bid.message ? (
                              <p className="pt-0.5 text-foreground/85">{bid.message}</p>
                            ) : null}
                          </div>
                          <div className="text-right font-mono text-sm font-semibold text-foreground tabular-nums">
                            {formatYuan(bid.proposedPriceYuan)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}

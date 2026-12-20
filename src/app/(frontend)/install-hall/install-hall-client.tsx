'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowRight, MapPin, ShieldCheck, Wrench } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { TextInput } from '@astryxdesign/core/TextInput'
import {
  formatYuan,
  partnerApprovalVariant,
  ProcurementBadge,
  WarrantyText,
} from '@/components/install-marketplace/order-chips'
import {
  INSTALL_CATEGORY_LABELS,
  PARTNER_APPROVAL_LABELS,
  type PartnerApprovalStatus,
  type PublicInstallOrderSummary,
} from '@/lib/install-marketplace'
import { cn } from '@/lib/utils'

const BUDGET_PRESETS = [
  { id: 'all', label: '全部预算', min: '', max: '' },
  { id: 'low', label: '¥2,000 以下', min: '', max: '2000' },
  { id: 'mid', label: '¥2,000–5,000', min: '2000', max: '5000' },
  { id: 'high', label: '¥5,000 以上', min: '5000', max: '' },
] as const

export function InstallHallClient({
  initialOrders,
  viewerStatus,
}: {
  initialOrders: PublicInstallOrderSummary[]
  viewerStatus: PartnerApprovalStatus | 'guest' | 'not_applied'
}) {
  const [orders, setOrders] = useState<PublicInstallOrderSummary[]>(initialOrders)
  const [city, setCity] = useState('')
  const [mode, setMode] = useState<'all' | 'self_buy' | 'full_managed'>('all')
  const [budgetPreset, setBudgetPreset] = useState<(typeof BUDGET_PRESETS)[number]['id']>('all')
  const [loading, setLoading] = useState(false)

  async function applyFilters(next: {
    city?: string
    mode?: 'all' | 'self_buy' | 'full_managed'
    preset?: (typeof BUDGET_PRESETS)[number]['id']
  }) {
    const useCity = next.city !== undefined ? next.city : city
    const useMode = next.mode !== undefined ? next.mode : mode
    const usePreset = next.preset !== undefined ? next.preset : budgetPreset
    const presetObj = BUDGET_PRESETS.find((p) => p.id === usePreset) ?? BUDGET_PRESETS[0]

    const params = new URLSearchParams()
    if (useCity.trim()) params.set('city', useCity.trim())
    if (useMode !== 'all') params.set('procurementMode', useMode)
    if (presetObj.min) params.set('minBudget', presetObj.min)
    if (presetObj.max) params.set('maxBudget', presetObj.max)

    setLoading(true)
    try {
      const res = await fetch(`/api/install-hall?${params.toString()}`, { cache: 'no-store' })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        orders?: PublicInstallOrderSummary[]
      } | null
      if (res.ok && data?.ok && Array.isArray(data.orders)) {
        setOrders(data.orders)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              安装调试接单大厅
            </h1>
            {viewerStatus === 'approved' ||
            viewerStatus === 'pending' ||
            viewerStatus === 'suspended' ? (
              <Badge
                variant={partnerApprovalVariant(viewerStatus)}
                label={PARTNER_APPROVAL_LABELS[viewerStatus]}
              />
            ) : null}
          </div>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0 text-primary" />
            <span>
              全部需求单均已严格脱敏，隐藏业主姓名、手机号、微信号与精确门牌号，仅平台撮合时对接。
            </span>
          </p>
        </div>

        <Button
          as={Link}
          href="/partners"
          variant={viewerStatus === 'approved' ? 'secondary' : 'primary'}
          size="sm"
          label={
            viewerStatus === 'approved'
              ? '管理我的合作资料'
              : viewerStatus === 'pending'
                ? '查看入驻审核进度'
                : '申请入驻接单'
          }
        />
      </header>

      {/* 极简筛选条 */}
      <Card
        padding={0}
        className="flex flex-wrap items-center gap-3 rounded-2xl border-0 bg-card px-4 py-3.5 shadow-2xs ring-1 ring-border/80 sm:px-5"
      >
        <div className="w-full sm:w-44">
          <TextInput
            label="按城市筛选"
            isLabelHidden
            value={city}
            onChange={(val) => {
              setCity(val)
              void applyFilters({ city: val })
            }}
            placeholder="输入城市（如上海）"
            controlClassName="h-8 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: '全部模式' },
              { id: 'self_buy', label: '设备自购' },
              { id: 'full_managed', label: '全托管代买' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMode(item.id)
                void applyFilters({ mode: item.id })
              }}
              className={cn(
                'cursor-pointer rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors',
                mode === item.id
                  ? 'bg-foreground text-background ring-foreground'
                  : 'bg-subtle/50 text-foreground ring-border/80 hover:bg-muted',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
          {BUDGET_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setBudgetPreset(preset.id)
                void applyFilters({ preset: preset.id })
              }}
              className={cn(
                'cursor-pointer rounded-full px-2.5 py-1 text-xs ring-1 transition-colors',
                budgetPreset === preset.id
                  ? 'bg-primary/12 font-medium text-primary ring-primary/35'
                  : 'bg-subtle/40 text-muted-foreground ring-border/70 hover:text-foreground',
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </Card>

      {/* 脱敏需求单列表 */}
      {orders.length === 0 ? (
        <Card
          padding={0}
          className="rounded-2xl border-0 bg-card p-10 shadow-2xs ring-1 ring-border/80"
        >
          <EmptyState
            icon={<Wrench className="size-5" />}
            title={loading ? '正在筛选需求单…' : '暂无符合条件的开放需求单'}
            description="可以清空城市或预算筛选条件查看全部开放单，或先前往入驻页面完成认证。"
          />
        </Card>
      ) : (
        <div data-slot="install-hall-grid" className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {orders.map((order) => (
            <Link
              key={order.id}
              href={`/install-hall/${encodeURIComponent(order.id)}`}
              className="group block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <Card
                padding={0}
                data-slot="install-hall-card"
                className="flex h-full flex-col justify-between rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 transition-all group-hover:ring-primary/50"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 text-sm font-semibold text-foreground">
                        <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">
                          {order.city} · {order.district}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {order.areaSqm ? `${order.areaSqm}㎡ · ` : ''}
                        {order.pointCount} 个点位
                        {order.includeFirstCommissioning ? ' · 含首次调试' : ''}
                      </p>
                    </div>
                    <ProcurementBadge mode={order.procurementMode} />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {order.installCategories.slice(0, 5).map((cat) => (
                      <Badge key={cat} variant="neutral" label={INSTALL_CATEGORY_LABELS[cat]} />
                    ))}
                    {order.installCategories.length > 5 ? (
                      <Badge variant="neutral" label={`+${order.installCategories.length - 5}`} />
                    ) : null}
                  </div>

                  {order.expectedSchedule ? (
                    <p className="truncate text-xs text-muted-foreground">
                      期望排期：{order.expectedSchedule}
                    </p>
                  ) : null}
                </div>

                <div className="mt-5 flex items-end justify-between border-t border-border/60 pt-3.5">
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      业主出价 · <WarrantyText period={order.warrantyPeriod} />
                    </p>
                    <p className="font-mono text-xl font-semibold text-foreground tabular-nums">
                      {formatYuan(order.budgetYuan)}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                    <span>{order.bidCount > 0 ? `${order.bidCount} 人应标` : '查看详情'}</span>
                    <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

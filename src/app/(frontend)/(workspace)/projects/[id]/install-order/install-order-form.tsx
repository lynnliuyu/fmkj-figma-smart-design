'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CheckCircle2, ShieldCheck, Wrench } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Field } from '@astryxdesign/core/Field'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import { MaskedPlanPreview } from '@/components/install-marketplace/masked-plan-preview'
import { WORKBENCH_PAGE_CLASS, WORKBENCH_SECTION_HEADING_CLASS } from '@/components/page-header'
import {
  INSTALL_CATEGORY_OPTIONS,
  PROCUREMENT_MODE_LABELS,
  PROCUREMENT_MODES,
  WARRANTY_PERIOD_LABELS,
  WARRANTY_PERIODS,
  type CategorySummaryItem,
  type InstallCategory,
  type MaskedPointMapSnapshot,
  type ProcurementMode,
  type WarrantyPeriod,
} from '@/lib/install-marketplace'
import { cn } from '@/lib/utils'

export type InstallOrderDraftData = {
  projectId: string
  projectName: string
  community: string | null
  defaultContactName: string
  pointCount: number
  categorySummary: CategorySummaryItem[]
  suggestedCategories: InstallCategory[]
  maskedPointMapSnapshot: MaskedPointMapSnapshot | null
}

export function InstallOrderForm({
  draft,
  initialAreaSqm = '',
  initialCategories = [],
  backHref,
}: {
  draft: InstallOrderDraftData
  initialAreaSqm?: string
  initialCategories?: InstallCategory[]
  backHref?: string
}) {
  const router = useRouter()
  const showToast = useToast()
  const safeBackHref = backHref || `/projects/${encodeURIComponent(draft.projectId)}`
  const backLabel = safeBackHref.startsWith('/express') ? '返回规划台' : '返回我家'

  const [procurementMode, setProcurementMode] = useState<ProcurementMode>('self_buy')
  const [installCategories, setInstallCategories] = useState<InstallCategory[]>(
    initialCategories.length > 0
      ? initialCategories
      : draft.suggestedCategories.length > 0
        ? draft.suggestedCategories
        : ['switches', 'network'],
  )
  const [includeFirstCommissioning, setIncludeFirstCommissioning] = useState(true)
  const [warrantyPeriod, setWarrantyPeriod] = useState<WarrantyPeriod>('1y')
  const [city, setCity] = useState('')
  const [district, setDistrict] = useState('')
  const [areaSqm, setAreaSqm] = useState(initialAreaSqm)
  const [budgetYuan, setBudgetYuan] = useState('')
  const [expectedSchedule, setExpectedSchedule] = useState('')
  const [notes, setNotes] = useState('')
  const [contactName, setContactName] = useState(draft.defaultContactName)
  const [contactPhone, setContactPhone] = useState('')
  const [contactWechat, setContactWechat] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdOrderId, setCreatedOrderId] = useState<string | null>(null)

  function toggleCategory(cat: InstallCategory) {
    setInstallCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat],
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting) return
    setError(null)
    setSubmitting(true)
    try {
      const res = await fetch('/api/my/install-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: draft.projectId,
          procurementMode,
          installCategories,
          includeFirstCommissioning,
          warrantyPeriod,
          city,
          district,
          areaSqm: areaSqm.trim() ? Number(areaSqm) : null,
          budgetYuan: Number(budgetYuan),
          expectedSchedule,
          notes,
          contactName,
          contactPhone,
          contactWechat,
        }),
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        order?: { id: string }
        error?: string
      } | null
      if (!res.ok || !data?.ok || !data.order) {
        setError(data?.error || '发布失败，请检查填写内容后重试')
        return
      }
      setCreatedOrderId(data.order.id)
      showToast({ body: '安装调试需求单已发布，将严格脱敏展示在接单大厅' })
      router.refresh()
    } catch {
      setError('网络异常，发布失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  if (createdOrderId) {
    return (
      <div className={WORKBENCH_PAGE_CLASS}>
        <Card
          padding={0}
          data-slot="install-order-created-card"
          className="mx-auto max-w-xl rounded-2xl border-0 bg-card p-8 text-center shadow-2xs ring-1 ring-border/80"
        >
          <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-success/12 text-success">
            <CheckCircle2 className="size-6" />
          </span>
          <h1 className="mt-4 text-lg font-semibold text-foreground">安装调试需求单已发布</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            已自动生成脱敏 2D
            点位示意图并开放给已认证合作服务商查看。你的姓名、手机与微信仅平台撮合可见，对服务商严格隐藏。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              as={Link}
              href="/install-orders"
              variant="primary"
              size="sm"
              label="查看我的安装需求单"
            />
            <Button
              as={Link}
              href={`/install-hall/${encodeURIComponent(createdOrderId)}`}
              variant="secondary"
              size="sm"
              label="预览大厅脱敏效果"
            />
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className={WORKBENCH_PAGE_CLASS}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link
              href={safeBackHref}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              {backLabel}
            </Link>
          </div>
          <h1 className={WORKBENCH_SECTION_HEADING_CLASS}>发布安装调试单 · 自主出价</h1>
          <p className="text-sm text-muted-foreground">
            关联项目「{draft.projectName}」· 自动带入 {draft.pointCount}{' '}
            个点位分布（发布完全免费，不消耗积分）
          </p>
        </div>
        <Button
          as={Link}
          href="/install-orders"
          variant="secondary"
          size="sm"
          label="我的安装需求单"
        />
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.85fr)]">
        <form onSubmit={handleSubmit} className="space-y-5">
          {/* 1. 采购方式与售后 */}
          <Card
            padding={0}
            className="space-y-5 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 sm:p-6"
          >
            <div className="space-y-2">
              <p className="text-sm font-semibold text-foreground">设备采购方式</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {PROCUREMENT_MODES.map((mode) => {
                  const active = procurementMode === mode
                  return (
                    <button
                      key={mode}
                      type="button"
                      data-procurement-mode={mode}
                      onClick={() => setProcurementMode(mode)}
                      className={cn(
                        'cursor-pointer rounded-xl px-4 py-3 text-left ring-1 transition-colors',
                        active
                          ? 'bg-primary/[0.06] text-foreground ring-primary'
                          : 'bg-subtle/40 text-muted-foreground ring-border/70 hover:bg-subtle/80',
                      )}
                    >
                      <p className="text-sm font-medium text-foreground">
                        {PROCUREMENT_MODE_LABELS[mode]}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {mode === 'self_buy'
                          ? '自己按清单买设备，师傅上门安装调试'
                          : '委托服务商代采购并包干安装调试'}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold text-foreground">需安装调试的设备品类</p>
              <div className="flex flex-wrap gap-2">
                {INSTALL_CATEGORY_OPTIONS.map((opt) => {
                  const active = installCategories.includes(opt.value)
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleCategory(opt.value)}
                      className={cn(
                        'cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition-colors',
                        active
                          ? 'bg-foreground text-background ring-foreground'
                          : 'bg-subtle/50 text-foreground ring-border/80 hover:bg-muted',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">首次全屋调试与自动化</p>
                <button
                  type="button"
                  role="switch"
                  aria-checked={includeFirstCommissioning}
                  onClick={() => setIncludeFirstCommissioning((v) => !v)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-medium ring-1 transition-colors',
                    includeFirstCommissioning
                      ? 'bg-primary/[0.06] text-foreground ring-primary/50'
                      : 'bg-subtle/40 text-muted-foreground ring-border/70',
                  )}
                >
                  <span>
                    {includeFirstCommissioning
                      ? '需要首次全屋调试与场景配置'
                      : '仅硬件安装，不含自动化配置'}
                  </span>
                  <span
                    className={cn(
                      'inline-flex h-5 w-9 items-center rounded-full transition-colors',
                      includeFirstCommissioning ? 'bg-primary' : 'bg-muted-foreground/30',
                    )}
                  >
                    <span
                      className={cn(
                        'size-4 rounded-full bg-white shadow-xs transition-transform',
                        includeFirstCommissioning ? 'translate-x-4.5' : 'translate-x-0.5',
                      )}
                    />
                  </span>
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold text-foreground">期望售后质保周期</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {WARRANTY_PERIODS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setWarrantyPeriod(p)}
                      className={cn(
                        'cursor-pointer rounded-lg px-2 py-2 text-xs font-medium ring-1 transition-colors',
                        warrantyPeriod === p
                          ? 'bg-foreground text-background ring-foreground'
                          : 'bg-subtle/40 text-foreground ring-border/70 hover:bg-muted',
                      )}
                    >
                      {WARRANTY_PERIOD_LABELS[p].replace('质保', '').replace('无额外售后', '无')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          {/* 2. 城市片区、面积与自主出价 */}
          <Card
            padding={0}
            className="space-y-4 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 sm:p-6"
          >
            <p className="text-sm font-semibold text-foreground">区域与心理出价</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="所在城市 *" inputID="install-city">
                <TextInput
                  id="install-city"
                  label="所在城市"
                  isLabelHidden
                  value={city}
                  onChange={setCity}
                  placeholder="例如：上海"
                />
              </Field>
              <Field label="区 / 片区（勿填门牌）*" inputID="install-district">
                <TextInput
                  id="install-district"
                  label="区或片区"
                  isLabelHidden
                  value={district}
                  onChange={setDistrict}
                  placeholder="例如：浦东张江"
                />
              </Field>
              <Field label="建筑面积（㎡）" inputID="install-area">
                <TextInput
                  id="install-area"
                  label="建筑面积"
                  isLabelHidden
                  value={areaSqm}
                  onChange={setAreaSqm}
                  placeholder="例如：128"
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="自主心理出价（元，正整数）*" inputID="install-budget">
                <TextInput
                  id="install-budget"
                  label="自主心理出价"
                  isLabelHidden
                  value={budgetYuan}
                  onChange={setBudgetYuan}
                  placeholder="例如：2800"
                />
              </Field>
              <Field label="期望进场时间" inputID="install-schedule">
                <TextInput
                  id="install-schedule"
                  label="期望进场时间"
                  isLabelHidden
                  value={expectedSchedule}
                  onChange={setExpectedSchedule}
                  placeholder="例如：元旦后一周 / 周末优先"
                />
              </Field>
            </div>

            <Field label="补充要求（勿填手机、微信或门牌号）" inputID="install-notes">
              <TextArea
                id="install-notes"
                label="补充要求"
                isLabelHidden
                rows={3}
                value={notes}
                onChange={setNotes}
                placeholder="例如：油漆阶段已完工，希望师傅自带梯子与剥线工具，调试时教家人使用 App 场景。"
              />
            </Field>
          </Card>

          {/* 3. 平台撮合联系方式（严格隐藏） */}
          <Card
            padding={0}
            className="space-y-4 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 sm:p-6"
          >
            <div className="flex items-start gap-2.5 rounded-xl bg-primary/[0.06] p-3.5 text-xs leading-relaxed text-foreground ring-1 ring-primary/20">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
              <p>
                <strong>隐私保护承诺：</strong>
                手机号/微信仅平台撮合可见，对服务商严格隐藏防骚扰。接单大厅仅展示脱敏后的城市片区、面积、点位几何示意图与你的出价。
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="联系人称呼 *" inputID="install-contact-name">
                <TextInput
                  id="install-contact-name"
                  label="联系人称呼"
                  isLabelHidden
                  value={contactName}
                  onChange={setContactName}
                  placeholder="例如：林先生"
                />
              </Field>
              <Field label="联系手机号（二选一或都填）" inputID="install-contact-phone">
                <TextInput
                  id="install-contact-phone"
                  label="联系手机号"
                  isLabelHidden
                  value={contactPhone}
                  onChange={setContactPhone}
                  placeholder="138xxxxxxxx"
                />
              </Field>
              <Field label="微信号（二选一或都填）" inputID="install-contact-wechat">
                <TextInput
                  id="install-contact-wechat"
                  label="微信号"
                  isLabelHidden
                  value={contactWechat}
                  onChange={setContactWechat}
                  placeholder="方便平台顾问沟通"
                />
              </Field>
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {error}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-3 pt-1">
              <Button as={Link} href={safeBackHref} variant="secondary" size="sm" label="取消" />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                data-slot="install-order-submit-btn"
                isDisabled={submitting}
                isLoading={submitting}
                icon={<Wrench className="size-3.5" />}
                label={submitting ? '正在发布…' : '发布安装调试需求单'}
              />
            </div>
          </Card>
        </form>

        {/* 右侧：自动生成的脱敏大厅预览 */}
        <aside className="space-y-4">
          <Card
            padding={0}
            className="space-y-4 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80"
          >
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">服务商看到的脱敏预览</h2>
              <p className="text-xs text-muted-foreground">
                以下内容同步生成至接单大厅，不含你的姓名、电话、微信、门牌号或原始户型图链接。
              </p>
            </div>

            <MaskedPlanPreview snapshot={draft.maskedPointMapSnapshot} />

            {draft.categorySummary.length > 0 ? (
              <div className="space-y-2 border-t border-border/60 pt-3">
                <p className="text-xs font-medium text-muted-foreground">自动带入点位品类统计</p>
                <div className="flex flex-wrap gap-1.5">
                  {draft.categorySummary.map((item) => (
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
          </Card>
        </aside>
      </div>
    </div>
  )
}

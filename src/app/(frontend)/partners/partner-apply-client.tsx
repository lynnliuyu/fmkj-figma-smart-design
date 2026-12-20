'use client'

import { useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Field } from '@astryxdesign/core/Field'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { partnerApprovalVariant } from '@/components/install-marketplace/order-chips'
import {
  INSTALL_CATEGORY_OPTIONS,
  PARTNER_APPROVAL_LABELS,
  PARTNER_ECOSYSTEM_OPTIONS,
  type InstallCategory,
  type PartnerEcosystem,
  type PartnerProfileDTO,
} from '@/lib/install-marketplace'
import { cn } from '@/lib/utils'

const BENEFITS = [
  {
    icon: Layers,
    title: '免反复量房沟通',
    text: '每张单自带标准化 2D 点位示意图与设备品类清单，进场前看清工作量。',
  },
  {
    icon: ClipboardCheck,
    title: '业主自主明码出价',
    text: '业主发布心理出价与期望排期，避免无意义比价内耗，成交预期清晰透明。',
  },
  {
    icon: ShieldCheck,
    title: '平台撮合保护双方',
    text: '审核认证后即可浏览大厅并提交接单意向，平台居中核验并协助撮合交付。',
  },
] as const

export function PartnerApplyClient({
  loggedIn,
  userName,
  initialPartner,
}: {
  loggedIn: boolean
  userName: string | null
  initialPartner: PartnerProfileDTO | null
}) {
  const [partner, setPartner] = useState<PartnerProfileDTO | null>(initialPartner)
  const [companyOrName, setCompanyOrName] = useState(
    initialPartner?.companyOrName ?? userName ?? '',
  )
  const [citiesText, setCitiesText] = useState(initialPartner?.cityList.join('、') ?? '')
  const [ecosystems, setEcosystems] = useState<PartnerEcosystem[]>(
    initialPartner?.ecosystems ?? ['aqara', 'mijia'],
  )
  const [serviceScopes, setServiceScopes] = useState<InstallCategory[]>(
    initialPartner?.serviceScopes ?? ['switches', 'curtain_tracks', 'sensors', 'network'],
  )
  const [experienceYears, setExperienceYears] = useState(
    initialPartner?.experienceYears != null ? String(initialPartner.experienceYears) : '',
  )
  const [contactPhone, setContactPhone] = useState(initialPartner?.contactPhone ?? '')
  const [contactWechat, setContactWechat] = useState(initialPartner?.contactWechat ?? '')
  const [intro, setIntro] = useState(initialPartner?.intro ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  function toggleEcosystem(eco: PartnerEcosystem) {
    setEcosystems((prev) => (prev.includes(eco) ? prev.filter((x) => x !== eco) : [...prev, eco]))
  }

  function toggleScope(cat: InstallCategory) {
    setServiceScopes((prev) =>
      prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting) return
    setError(null)
    setSavedNotice(null)
    setSubmitting(true)
    try {
      const res = await fetch('/api/partners/me', {
        method: partner ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyOrName,
          cityList: citiesText,
          ecosystems,
          serviceScopes,
          experienceYears: experienceYears.trim() ? Number(experienceYears) : null,
          contactPhone,
          contactWechat,
          intro,
        }),
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        partner?: PartnerProfileDTO
        error?: string
      } | null
      if (!res.ok || !data?.ok || !data.partner) {
        setError(data?.error || '提交失败，请核对填写内容后重试')
        return
      }
      setPartner(data.partner)
      setSavedNotice(
        data.partner.approvalStatus === 'approved'
          ? '合作资料已更新。'
          : '入驻申请已提交，平台将在 1 个工作日内完成审核。',
      )
    } catch {
      setError('网络异常，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-8">
      {/* 招募主视觉 */}
      <section className="space-y-4">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary ring-1 ring-primary/20">
          <Sparkles className="size-3.5" />
          <span>全国合作安装调试服务商招募</span>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              自带清晰 2D 点位图，
              <br className="hidden sm:block" />
              <span className="whitespace-nowrap">让每一次上门装调都高效透明</span>
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
              繁梦空间连接真实全屋智能业主与专业装调师傅。审核通过后即可在接单大厅查看脱敏点位图与业主出价，自主选择顺手好单应标承接。
            </p>
          </div>
          <Button
            as={Link}
            href="/install-hall"
            variant="secondary"
            size="sm"
            endContent={<ArrowRight className="size-3.5" />}
            label="前往接单大厅"
          />
        </div>
      </section>

      {/* 三大优势 */}
      <section className="grid gap-4 md:grid-cols-3">
        {BENEFITS.map((item) => {
          const Icon = item.icon
          return (
            <Card
              key={item.title}
              padding={0}
              className="rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80"
            >
              <span className="flex size-9 items-center justify-center rounded-xl bg-subtle text-foreground ring-1 ring-border/70">
                <Icon className="size-4" />
              </span>
              <h2 className="mt-3.5 text-sm font-semibold text-foreground">{item.title}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
            </Card>
          )
        })}
      </section>

      {/* 当前状态提示 */}
      {partner ? (
        <Card
          padding={0}
          data-slot="partner-status-card"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-0 bg-card px-5 py-4 shadow-2xs ring-1 ring-border/80 sm:px-6"
        >
          <div className="flex items-start gap-3">
            {partner.approvalStatus === 'approved' ? (
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" />
            ) : (
              <Clock className="mt-0.5 size-5 shrink-0 text-warning" />
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-foreground">{partner.companyOrName}</p>
                <Badge
                  variant={partnerApprovalVariant(partner.approvalStatus)}
                  label={PARTNER_APPROVAL_LABELS[partner.approvalStatus]}
                />
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {partner.approvalStatus === 'approved'
                  ? '你已通过合作认证，现在可以前往接单大厅查看完整 2D 脱敏示意图并提交应标意向。'
                  : partner.approvalStatus === 'suspended'
                    ? '当前合作资格已暂停，如有疑问请联系平台客服。'
                    : '你的入驻申请正在平台人工审核中，通过后将自动开放接单大厅应标权限。'}
              </p>
            </div>
          </div>
          <Button
            as={Link}
            href="/install-hall"
            variant={partner.approvalStatus === 'approved' ? 'primary' : 'secondary'}
            size="sm"
            label={partner.approvalStatus === 'approved' ? '立即去接单' : '先浏览脱敏大厅'}
          />
        </Card>
      ) : null}

      {/* 入驻申请表 / 登录引导 */}
      {!loggedIn ? (
        <Card
          padding={0}
          data-slot="partner-login-gate"
          className="rounded-2xl border-0 bg-card p-8 text-center shadow-2xs ring-1 ring-border/80"
        >
          <h2 className="text-lg font-semibold text-foreground">登录或注册账号，提交入驻申请</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            提交服务城市、擅长生态与联系方式后，平台审核通过即可开放接单大厅应标权限。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              as={Link}
              href="/login?from=%2Fpartners"
              variant="primary"
              size="sm"
              label="登录并申请入驻"
            />
            <Button
              as={Link}
              href="/login?mode=register&from=%2Fpartners"
              variant="secondary"
              size="sm"
              label="注册新账号"
            />
          </div>
        </Card>
      ) : partner?.approvalStatus === 'suspended' ? null : (
        <Card
          padding={0}
          className="rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 sm:p-7"
        >
          <div className="mb-5 space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              {partner ? '更新合作服务商资料' : '提交合作服务商入驻申请'}
            </h2>
            <p className="text-xs text-muted-foreground">
              你的手机号与微信号仅平台审核与撮合时可见，绝不向外部公开展示。
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="师傅 / 团队名称 *" inputID="partner-name">
                <TextInput
                  id="partner-name"
                  label="师傅或团队名称"
                  isLabelHidden
                  value={companyOrName}
                  onChange={setCompanyOrName}
                  placeholder="例如：极客智家安装团队 / 张师傅"
                />
              </Field>
              <Field label="可覆盖城市（逗号或顿号分隔）*" inputID="partner-cities">
                <TextInput
                  id="partner-cities"
                  label="可覆盖城市"
                  isLabelHidden
                  value={citiesText}
                  onChange={setCitiesText}
                  placeholder="例如：上海、苏州、昆山"
                />
              </Field>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">擅长智能生态 *</p>
              <div className="flex flex-wrap gap-2">
                {PARTNER_ECOSYSTEM_OPTIONS.map((opt) => {
                  const active = ecosystems.includes(opt.value)
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleEcosystem(opt.value)}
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

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">可承接设备品类</p>
              <div className="flex flex-wrap gap-2">
                {INSTALL_CATEGORY_OPTIONS.map((opt) => {
                  const active = serviceScopes.includes(opt.value)
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleScope(opt.value)}
                      className={cn(
                        'cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition-colors',
                        active
                          ? 'bg-primary text-primary-foreground ring-primary'
                          : 'bg-subtle/50 text-foreground ring-border/80 hover:bg-muted',
                      )}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="从业年限（年）" inputID="partner-years">
                <TextInput
                  id="partner-years"
                  label="从业年限"
                  isLabelHidden
                  value={experienceYears}
                  onChange={setExperienceYears}
                  placeholder="例如：5"
                />
              </Field>
              <Field label="联系手机号（二选一或都填）" inputID="partner-phone">
                <TextInput
                  id="partner-phone"
                  label="联系手机号"
                  isLabelHidden
                  value={contactPhone}
                  onChange={setContactPhone}
                  placeholder="138xxxxxxxx"
                />
              </Field>
              <Field label="微信号（二选一或都填）" inputID="partner-wechat">
                <TextInput
                  id="partner-wechat"
                  label="微信号"
                  isLabelHidden
                  value={contactWechat}
                  onChange={setContactWechat}
                  placeholder="便于撮合联系"
                />
              </Field>
            </div>

            <Field label="服务优势与代表案例简介" inputID="partner-intro">
              <TextArea
                id="partner-intro"
                label="服务优势与代表案例简介"
                isLabelHidden
                rows={3}
                value={intro}
                onChange={setIntro}
                placeholder="简要介绍你的电工资质、擅长户型、自有工具以及历史完工案例数量。"
              />
            </Field>

            {error ? (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {error}
              </p>
            ) : null}
            {savedNotice ? (
              <p
                role="status"
                data-slot="partner-apply-success"
                className="rounded-lg bg-success/12 px-3 py-2 text-xs text-success"
              >
                {savedNotice}
              </p>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                data-slot="partner-apply-submit-btn"
                isDisabled={submitting}
                isLoading={submitting}
                label={submitting ? '提交中…' : partner ? '保存合作资料' : '提交入驻申请'}
              />
            </div>
          </form>
        </Card>
      )}
    </div>
  )
}

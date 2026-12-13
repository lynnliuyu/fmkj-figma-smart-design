import { PageHeader } from '@/components/page-header'
import { loadAdminAnalyticsOverview, parseOverviewRange } from '@/lib/admin-analytics'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { redirectToLogin } from '@/lib/login-redirect'
import { isPlatformOperator } from '@/lib/platform-operator'
import { loadCustomerUsageReport } from '@/lib/usage-diagnostics'

import { UsageReportsClient } from './reports-client'

export const metadata = { title: pageTitle('宣传期作战诊断与客户报告') }

export default async function CustomerUsageReportsPage({
  searchParams,
}: {
  searchParams?: Promise<{ range?: string }>
}) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  // 报告包含全体客户的使用与诊断数据：只对平台运营人员开放，普通成员不加载任何数据
  if (!(await isPlatformOperator(user))) {
    return (
      <section className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <PageHeader
          title="客户使用与运维诊断报告"
          description="汇总全体客户的使用数据，仅对平台运营人员开放"
        />
        <div className="rounded-[var(--radius-container)] border bg-card px-5 py-6 text-sm text-muted-foreground shadow-2xs">
          当前账号没有平台运营权限，无法查看跨客户的使用报告。你自己的项目、报价与 AI
          用量可以在对应页面查看。
        </div>
      </section>
    )
  }

  const resolvedParams = searchParams ? await searchParams : {}
  const range = parseOverviewRange(resolvedParams.range)
  const report = await loadCustomerUsageReport()
  const overview = await loadAdminAnalyticsOverview(range, { report })

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader
        title="宣传期作战诊断与客户报告"
        description="实时追踪宣传期 8 步转化漏斗、高频报错 Top 10 指纹聚合、AI 动作成功率与耗时、积分拦截及客户项目明细"
      />
      <UsageReportsClient report={report} overview={overview} />
    </section>
  )
}

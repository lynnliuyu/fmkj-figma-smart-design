import Link from 'next/link'
import { Activity, ArrowRight } from 'lucide-react'

import { PageHeader } from '@/components/page-header'
import { Button } from '@astryxdesign/core/Button'
import { Section } from '@astryxdesign/core/Section'
import { allStyles, availableStyles, DOC_KIND_LIST, DOC_KINDS } from '@/documents/registry'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getBrands, getCatalog, getCompanyInfo } from '@/lib/cached-data'
import { listMcpKeys } from '@/lib/mcp-keys'
import { getPayloadClient } from '@/lib/payload'
import { DEFAULT_CONTRACT_TERMS } from '@/lib/contracts'
import { isPlatformOperator } from '@/lib/platform-operator'
import { loadCostSettings } from '@/lib/services/cost-settings-service'
import { PLUGIN_CATEGORIES, PLUGINS } from '@/plugins'
import { getPluginFlags } from '@/plugins/state'

import { AppearanceSettings } from './appearance-settings'
import { CompanyForm } from './company-form'
import { CostSettingsCard, type CostBrandOption } from './cost-settings'
import { SettingsTabs } from './settings-tabs'
import { McpAccess } from './mcp-access'
import { redirectToLogin } from '@/lib/login-redirect'

export const metadata = { title: pageTitle('设置') }

export default async function SettingsPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const sessionUser = await appAuth.getCurrentUser(false)
  const [company, flags, costSettings, brands, catalog, operator, mcpKeys] = await Promise.all([
    getCompanyInfo(user.id),
    getPluginFlags(user.id),
    loadCostSettings(user),
    getBrands(),
    getCatalog(),
    isPlatformOperator(user),
    sessionUser
      ? getPayloadClient()
          .then((payload) => listMcpKeys(payload, sessionUser))
          .catch(() => null)
      : null,
  ])
  const enabledStyles = new Set(availableStyles(flags).map((s) => s.id))
  // 品牌按在售产品数排序：常用品牌排在前面
  const productCount = new Map<string, number>()
  for (const p of catalog)
    if (p.brand && (p.status ?? 'active') === 'active')
      productCount.set(p.brand.slug, (productCount.get(p.brand.slug) ?? 0) + 1)
  const costBrands: CostBrandOption[] = brands
    .map((b) => ({
      slug: b.slug,
      name: b.name,
      logo: b.logo,
      products: productCount.get(b.slug) ?? 0,
    }))
    .filter((b) => b.products > 0 || costSettings.brandRates.some((r) => r.brand === b.slug))
    .sort((a, b) => b.products - a.products || a.name.localeCompare(b.name, 'zh'))

  return (
    <section className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader
        title="设置"
        description="外观主题、报价单与合同抬头、联系方式，以及报价内部成本与毛利规则"
      />

      {operator ? (
        <Link
          href="/settings/reports"
          className="group flex items-center justify-between gap-3 rounded-[var(--radius-container)] border bg-card px-4 py-3 shadow-2xs transition-colors hover:border-primary/40 hover:bg-muted/40"
        >
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Activity className="size-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-foreground">客户使用与运维诊断报告</div>
              <div className="text-xs text-muted-foreground">
                查看客户活跃漏斗、户型图 CAD 识别复盘、AI 模型 Auto 路由统计与异常排障日志
              </div>
            </div>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </Link>
      ) : null}
      {/* 长表单拆成 Tab（#291）：一次只显示一块，切 Tab 不再划过好几屏；
          所有面板保持挂载，同属 CompanyForm 的字段切 Tab 后仍能提交。 */}
      <SettingsTabs
        tabs={[
          {
            id: 'settings-appearance',
            label: '外观',
            panel: (
              <Section variant="transparent" padding={0}>
                <AppearanceSettings />
              </Section>
            ),
          },
          {
            id: 'settings-brand',
            label: '公司与报价',
            panel: (
              <Section variant="transparent" padding={0}>
                <CompanyForm
                  initial={{
                    name: company.name ?? '',
                    slogan: company.slogan ?? '',
                    phone: company.phone ?? '',
                    email: company.email ?? '',
                    address: company.address ?? '',
                    qrCaption: company.qrCaption ?? '',
                    quoteNotes: company.quoteNotes ?? '',
                    contractTerms: company.contractTerms ?? DEFAULT_CONTRACT_TERMS,
                    printProductImages: company.printProductImages !== false,
                    logoUrl: company.logo?.url ?? null,
                    qrCodeUrl: company.qrCode?.url ?? null,
                  }}
                  plugins={PLUGINS.map((p) => ({
                    id: p.id,
                    name: p.name,
                    description: p.description,
                    categoryLabel:
                      PLUGIN_CATEGORIES.find((c) => c.key === p.category)?.label ?? '其他',
                    status: p.status,
                    enabled: flags[p.id],
                  }))}
                  documents={{
                    kinds: DOC_KIND_LIST.map((kind) => ({
                      kind,
                      label: DOC_KINDS[kind].label,
                      layouts: DOC_KINDS[kind].layouts.map((l) => ({
                        value: l.value,
                        label: l.label,
                      })),
                    })),
                    styles: allStyles().map((s) => ({
                      id: s.id,
                      name: s.name,
                      description: s.description,
                      swatch: [s.colors.paper, s.colors.accent, s.colors.headBg],
                      enabled: enabledStyles.has(s.id),
                    })),
                    defaults: company.documentDefaults,
                  }}
                />
              </Section>
            ),
          },
          {
            id: 'settings-cost',
            label: '成本与毛利',
            panel: (
              <Section variant="transparent" padding={0}>
                <CostSettingsCard initial={costSettings} brands={costBrands} />
              </Section>
            ),
          },
          ...(sessionUser
            ? [
                {
                  id: 'settings-mcp',
                  label: 'MCP 接入',
                  panel: (
                    <Section variant="transparent" padding={0}>
                      <McpAccess initialKeys={mcpKeys} />
                    </Section>
                  ),
                },
              ]
            : []),
        ]}
      />
    </section>
  )
}

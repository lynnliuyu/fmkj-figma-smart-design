import { notFound } from 'next/navigation'

import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { INSTALL_CATEGORIES, type InstallCategory } from '@/lib/install-marketplace'
import { getProjectInstallOrderDraft } from '@/lib/install-marketplace-server'
import { redirectToLogin } from '@/lib/login-redirect'
import { safeRedirectPath } from '@/lib/safe-redirect'

import { InstallOrderForm } from './install-order-form'

export const metadata = { title: pageTitle('发布安装调试需求单') }

export default async function ProjectInstallOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<{ area?: string; cats?: string; from?: string }>
}) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  const { id } = await params
  const sp = (await searchParams) ?? {}
  const draftOutcome = await getProjectInstallOrderDraft(user, id)
  if (!draftOutcome.ok) {
    if (draftOutcome.status === 404) notFound()
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <h1 className="text-lg font-semibold text-foreground">无法为该项目发布安装需求单</h1>
        <p className="mt-2 text-sm text-muted-foreground">{draftOutcome.error}</p>
      </div>
    )
  }

  const areaNum = sp.area ? Number(sp.area) : NaN
  const initialAreaSqm =
    Number.isFinite(areaNum) && areaNum >= 10 && areaNum <= 5000 ? String(Math.round(areaNum)) : ''
  const allowedCats = new Set<string>(INSTALL_CATEGORIES)
  const initialCategories = (sp.cats ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter((x): x is InstallCategory => allowedCats.has(x))
  const backHref = safeRedirectPath(sp.from, `/projects/${encodeURIComponent(id)}`)

  return (
    <InstallOrderForm
      draft={draftOutcome.data}
      initialAreaSqm={initialAreaSqm}
      initialCategories={initialCategories}
      backHref={backHref}
    />
  )
}

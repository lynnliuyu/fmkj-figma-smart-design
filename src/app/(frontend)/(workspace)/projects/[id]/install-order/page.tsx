import { notFound } from 'next/navigation'

import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getProjectInstallOrderDraft } from '@/lib/install-marketplace-server'
import { redirectToLogin } from '@/lib/login-redirect'

import { InstallOrderForm } from './install-order-form'

export const metadata = { title: pageTitle('发布安装调试需求单') }

export default async function ProjectInstallOrderPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  const { id } = await params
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

  return <InstallOrderForm draft={draftOutcome.data} />
}

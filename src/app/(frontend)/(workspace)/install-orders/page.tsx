import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { listOwnerInstallOrders } from '@/lib/install-marketplace-server'
import { redirectToLogin } from '@/lib/login-redirect'

import { MyInstallOrdersClient } from './my-install-orders-client'

export const metadata = { title: pageTitle('我的安装需求单') }

export default async function MyInstallOrdersPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  const orders = await listOwnerInstallOrders(user)

  return <MyInstallOrdersClient initialOrders={orders} />
}

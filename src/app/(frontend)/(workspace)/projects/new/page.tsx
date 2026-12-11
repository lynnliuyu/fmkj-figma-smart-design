import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { redirectToLogin } from '@/lib/login-redirect'

import { InstantProjectCreator } from './instant-project-creator'

export const metadata = { title: pageTitle('新建项目') }

export default async function NewProjectPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  return <InstantProjectCreator />
}

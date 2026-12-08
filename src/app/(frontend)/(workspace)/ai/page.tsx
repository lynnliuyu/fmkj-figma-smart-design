import { AiPageFallback } from '@/components/ai/ai-panel'
import { getWorkspaceAiModels } from '@/lib/ai-models-cache'
import { appAuth } from '@/lib/app-auth'
import { getCompanyInfo } from '@/lib/cached-data'
import { aiSessionPlugins, loadAiProjects } from '@/lib/ai-session'
import { aiConfigured } from '@/plugins/ai-copilot/server'
import { enabledAiModels } from '@/plugins/ai-copilot/templates'
import { redirectToLogin } from '@/lib/login-redirect'

export const metadata = { title: 'AI 对话' }

/** 独立会话页面，供直接链接访问。 */
export default async function AiPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const [company, aiModels, projects] = await Promise.all([
    getCompanyInfo(user.id),
    getWorkspaceAiModels(),
    loadAiProjects(user),
  ])
  const plugins = aiSessionPlugins(company.disabledPlugins)
  const activeAiModels = enabledAiModels(aiModels)

  return (
    <AiPageFallback
      plugins={plugins}
      projects={projects}
      credits={user.aiCredits ?? 0}
      configured={aiConfigured(activeAiModels)}
      models={activeAiModels}
      userId={user.id}
    />
  )
}

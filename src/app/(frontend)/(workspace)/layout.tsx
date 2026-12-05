import { WorkspaceShell } from '@/components/workspace-shell'
import { appAuth } from '@/lib/app-auth'
import { getCompanyInfo } from '@/lib/cached-data'
import { aiSessionPlugins, loadAiProjects } from '@/lib/ai-session'
import { isPlatformOperator } from '@/lib/platform-operator'
import { aiConfigured } from '@/plugins/ai-copilot/server'
import { enabledAiModels } from '@/plugins/ai-copilot/templates'
import { redirectToLogin } from '@/lib/login-redirect'

/** 需要成员登录的系统页面。 */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const [company, projects, operator] = await Promise.all([
    getCompanyInfo(user.id),
    loadAiProjects(user),
    isPlatformOperator(user),
  ])
  const plugins = aiSessionPlugins(company.disabledPlugins)
  const activeAiModels = enabledAiModels(company.aiModels)

  const aiCopilotEnabled = plugins.some(
    (p) => p.id === 'ai-copilot' && p.status === 'ready' && p.enabled,
  )

  return (
    <WorkspaceShell
      user={{ name: user.name, email: user.email }}
      brand={{ name: company.name, logo: company.logo?.url ?? null }}
      plugins={plugins}
      ai={{ credits: user.aiCredits ?? 0 }}
      projects={projects}
      showOperatorReports={operator}
      aiSession={
        aiCopilotEnabled
          ? {
              plugins: plugins.filter((plugin) => plugin.id !== 'ai-copilot'),
              projects,
              credits: user.aiCredits ?? 0,
              configured: aiConfigured(activeAiModels),
              models: activeAiModels,
              userId: user.id,
            }
          : undefined
      }
    >
      {children}
    </WorkspaceShell>
  )
}

import { AiFloatingBubble } from '@/components/ai/ai-floating-bubble'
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
    /* #274：AI 会话不再常驻右侧挤占画布宽度，改为全站右下角悬浮气泡 + 浮层会话窗。 */
    <WorkspaceShell
      user={{ name: user.name, email: user.email }}
      brand={{ name: company.name, logo: company.logo?.url ?? null }}
      plugins={plugins}
      ai={{ credits: user.aiCredits ?? 0 }}
      showOperatorReports={operator}
      floatingAi={
        <AiFloatingBubble
          localOnly={!aiCopilotEnabled}
          session={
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
        />
      }
    >
      {children}
    </WorkspaceShell>
  )
}

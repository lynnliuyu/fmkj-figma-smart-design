'use client'

import * as React from 'react'

import type { ProjectRole } from '@/lib/project-access'

export type RightPanelMode = 'none' | 'ai' | 'detail'

export type ProjectChromeInfo = {
  projectId: string
  name: string
  demo?: boolean
  archived?: boolean
  role?: ProjectRole
  collaboratorCount?: number
}

/**
 * 工作区外壳的共享状态（侧栏折叠态 + 右侧互斥面板 + 融合顶栏项目上下文）。
 *
 * 右侧详情面板与 AI 副驾严格互斥（同屏最多展开 1 个，默认均为 'none' 关闭），
 * 避免四栏并开或文字塞满屏幕（历史设计稿见 `docs/archive/DESIGN.md`）。
 */
type WorkspaceChromeValue = {
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  activeRightPanel: RightPanelMode
  setActiveRightPanel: React.Dispatch<React.SetStateAction<RightPanelMode>>
  toggleRightPanel: (panel: Exclude<RightPanelMode, 'none'>) => void
  closeRightPanel: () => void
  projectChrome: ProjectChromeInfo | null
  setProjectChrome: React.Dispatch<React.SetStateAction<ProjectChromeInfo | null>>
  immersiveFullscreen: boolean
  setImmersiveFullscreen: React.Dispatch<React.SetStateAction<boolean>>
}

const WorkspaceChromeContext = React.createContext<WorkspaceChromeValue>({
  sidebarCollapsed: false,
  setSidebarCollapsed: () => {},
  activeRightPanel: 'none',
  setActiveRightPanel: () => {},
  toggleRightPanel: () => {},
  closeRightPanel: () => {},
  projectChrome: null,
  setProjectChrome: () => {},
  immersiveFullscreen: false,
  setImmersiveFullscreen: () => {},
})

const STORAGE_KEY = 'fmkj:sidebar-collapsed'

export function WorkspaceChromeProvider({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false)
  const [activeRightPanel, setActiveRightPanel] = React.useState<RightPanelMode>('none')
  const [projectChrome, setProjectChrome] = React.useState<ProjectChromeInfo | null>(null)
  const [immersiveFullscreen, setImmersiveFullscreen] = React.useState(false)

  // 首帧固定展开（SSR 一致），挂载后读回上次选择。
  React.useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem(STORAGE_KEY) === '1')
    } catch {
      // 隐私模式下读不到就保持默认
    }
  }, [])

  const setSidebarCollapsedPersisted = React.useCallback((collapsed: boolean) => {
    setSidebarCollapsed(collapsed)
    try {
      window.localStorage.setItem(STORAGE_KEY, collapsed ? '1' : '0')
    } catch {
      // 写失败不影响本次会话
    }
  }, [])

  const toggleRightPanel = React.useCallback((panel: Exclude<RightPanelMode, 'none'>) => {
    setActiveRightPanel((prev) => (prev === panel ? 'none' : panel))
  }, [])

  const closeRightPanel = React.useCallback(() => {
    setActiveRightPanel('none')
  }, [])

  const value = React.useMemo(
    () => ({
      sidebarCollapsed,
      setSidebarCollapsed: setSidebarCollapsedPersisted,
      activeRightPanel,
      setActiveRightPanel,
      toggleRightPanel,
      closeRightPanel,
      projectChrome,
      setProjectChrome,
      immersiveFullscreen,
      setImmersiveFullscreen,
    }),
    [
      sidebarCollapsed,
      setSidebarCollapsedPersisted,
      activeRightPanel,
      toggleRightPanel,
      closeRightPanel,
      projectChrome,
      immersiveFullscreen,
    ],
  )
  return <WorkspaceChromeContext.Provider value={value}>{children}</WorkspaceChromeContext.Provider>
}

export function useWorkspaceChrome() {
  return React.useContext(WorkspaceChromeContext)
}

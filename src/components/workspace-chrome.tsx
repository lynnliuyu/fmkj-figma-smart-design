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

export const AI_PANE_DEFAULT_WIDTH = 400
export const AI_PANE_MIN_WIDTH = 320
export const AI_PANE_MAX_WIDTH = 560

export function clampAiPaneWidth(width: number): number {
  if (!Number.isFinite(width)) return AI_PANE_DEFAULT_WIDTH
  return Math.round(Math.min(AI_PANE_MAX_WIDTH, Math.max(AI_PANE_MIN_WIDTH, width)))
}

/**
 * 工作区外壳的共享状态（侧栏折叠态 + 可拖拽 AI 分屏宽度 + 右侧互斥面板 + 顶栏项目上下文 + 全屏沉浸态）。
 *
 * 右侧详情面板与 AI 副驾严格互斥（同屏最多展开 1 个，默认均为 'none' 关闭），
 * 避免四栏并开或文字塞满屏幕（历史设计稿见 `docs/archive/DESIGN.md`）。
 */
type WorkspaceChromeValue = {
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  aiPaneWidth: number
  setAiPaneWidth: (width: number) => void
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
  aiPaneWidth: AI_PANE_DEFAULT_WIDTH,
  setAiPaneWidth: () => {},
  activeRightPanel: 'none',
  setActiveRightPanel: () => {},
  toggleRightPanel: () => {},
  closeRightPanel: () => {},
  projectChrome: null,
  setProjectChrome: () => {},
  immersiveFullscreen: false,
  setImmersiveFullscreen: () => {},
})

export const SIDEBAR_STORAGE_KEY = 'fmkj:sidebar-collapsed'
export const AI_PANE_WIDTH_STORAGE_KEY = 'fmkj:ai-pane-width'

export function WorkspaceChromeProvider({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false)
  const [aiPaneWidth, setAiPaneWidth] = React.useState(AI_PANE_DEFAULT_WIDTH)
  const [activeRightPanel, setActiveRightPanel] = React.useState<RightPanelMode>('none')
  const [projectChrome, setProjectChrome] = React.useState<ProjectChromeInfo | null>(null)
  const [immersiveFullscreen, setImmersiveFullscreen] = React.useState(false)

  // 首帧固定默认态（SSR 一致），挂载后从 localStorage 恢复侧栏折叠态与 AI 分屏宽度。
  React.useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1')
      const rawWidth = window.localStorage.getItem(AI_PANE_WIDTH_STORAGE_KEY)
      if (rawWidth) {
        const parsed = Number(rawWidth)
        if (Number.isFinite(parsed) && parsed > 0) {
          setAiPaneWidth(clampAiPaneWidth(parsed))
        }
      }
    } catch {
      // 隐私模式下读不到就保持默认
    }
  }, [])

  const setSidebarCollapsedPersisted = React.useCallback((collapsed: boolean) => {
    setSidebarCollapsed(collapsed)
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0')
    } catch {
      // 写失败不影响本次会话
    }
  }, [])

  const setAiPaneWidthPersisted = React.useCallback((width: number) => {
    const next = clampAiPaneWidth(width)
    setAiPaneWidth(next)
    try {
      window.localStorage.setItem(AI_PANE_WIDTH_STORAGE_KEY, String(next))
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
      aiPaneWidth,
      setAiPaneWidth: setAiPaneWidthPersisted,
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
      aiPaneWidth,
      setAiPaneWidthPersisted,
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

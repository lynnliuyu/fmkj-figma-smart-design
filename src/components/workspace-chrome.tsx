'use client'

import * as React from 'react'

import type { AiProjectContext } from '@/components/ai/ai-elements'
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
 * 将 AI 新建/更新的即时项目与服务端下发的侧栏项目列表合并（新项目置顶去重、同步更新总数）。
 */
export function mergeSidebarProjects(
  serverProjects: readonly AiProjectContext[],
  serverTotalCount: number | undefined,
  liveProjects: readonly AiProjectContext[],
): { projects: AiProjectContext[]; totalCount: number } {
  const baseTotal = serverTotalCount ?? serverProjects.length
  if (!liveProjects.length) return { projects: [...serverProjects], totalCount: baseTotal }
  const liveById = new Map(liveProjects.map((p) => [p.id, p]))
  const serverIds = new Set(serverProjects.map((p) => p.id))
  const unseenLive = liveProjects.filter((p) => !serverIds.has(p.id))
  const updatedServer = serverProjects.map((p) => {
    const live = liveById.get(p.id)
    if (!live) return p
    // 以服务端最新名称/元数据为准，点数保留两者最大值避免刷新瞬间回退（#838）
    return { ...live, ...p, pointCount: Math.max(p.pointCount, live.pointCount) }
  })
  return {
    projects: [...unseenLive, ...updatedServer],
    totalCount: baseTotal + unseenLive.length,
  }
}

/**
 * 工作区外壳的共享状态（侧栏折叠态 + 可拖拽 AI 分屏宽度 + 右侧互斥面板 + 顶栏项目上下文 + 全屏沉浸态 + 侧栏即时项目同步）。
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
  liveProjects: AiProjectContext[]
  upsertSidebarProject: (project: AiProjectContext) => void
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
  liveProjects: [],
  upsertSidebarProject: () => {},
})

export const SIDEBAR_STORAGE_KEY = 'fmkj:sidebar-collapsed'
export const AI_PANE_WIDTH_STORAGE_KEY = 'fmkj:ai-pane-width'

export function WorkspaceChromeProvider({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false)
  const [aiPaneWidth, setAiPaneWidth] = React.useState(AI_PANE_DEFAULT_WIDTH)
  const [activeRightPanel, setActiveRightPanel] = React.useState<RightPanelMode>('none')
  const [projectChrome, setProjectChrome] = React.useState<ProjectChromeInfo | null>(null)
  const [immersiveFullscreen, setImmersiveFullscreen] = React.useState(false)
  const [liveProjects, setLiveProjects] = React.useState<AiProjectContext[]>([])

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

  const upsertSidebarProject = React.useCallback((project: AiProjectContext) => {
    setLiveProjects((prev) =>
      [project, ...prev.filter((item) => item.id !== project.id)].slice(0, 20),
    )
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
      liveProjects,
      upsertSidebarProject,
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
      liveProjects,
      upsertSidebarProject,
    ],
  )
  return <WorkspaceChromeContext.Provider value={value}>{children}</WorkspaceChromeContext.Provider>
}

export function useWorkspaceChrome() {
  return React.useContext(WorkspaceChromeContext)
}

import type { ProjectAutomationScript } from '@/lib/project-automation-scripts'
import type {
  EeveeProjectTwinPayload,
  Twin3dDeviceCommand,
  Twin3dSceneId,
} from '@/lib/twin3d-payload'

export type StandardTwin3dSceneKey = 'welcome' | 'guest' | 'cinema' | 'night' | 'away'
export type StandardTwin3dSceneIconKey = 'home' | 'sparkles' | 'film' | 'moon' | 'shield'

export interface StandardTwin3dSceneSpec {
  id: StandardTwin3dSceneKey
  sceneId: Twin3dSceneId
  label: string
  summary: string
  iconKey: StandardTwin3dSceneIconKey
  turnsOffFloorHeating?: boolean
}

/**
 * 全平台 3D 生成标准 · 5 套标准全屋场景（官网示例 02 别墅、真实项目 `/projects/[id]/twin-3d`
 * 与业主只读分享页 `/share/[token]` 统一单源共享，直接映射 `twin-3d` `eevee:set_scene` 协议）。
 */
export const STANDARD_TWIN3D_SCENES: readonly StandardTwin3dSceneSpec[] = [
  {
    id: 'welcome',
    sceneId: 'home',
    label: '归家欢迎',
    summary: '迎宾暖白光渐亮 · 窗帘舒展 · 客厅空调巡航',
    iconKey: 'home',
  },
  {
    id: 'guest',
    sceneId: 'bright',
    label: '亲友会客',
    summary: '全屋照明通透明亮 · 窗帘全开 · 客厅新风待客',
    iconKey: 'sparkles',
  },
  {
    id: 'cinema',
    sceneId: 'cinema',
    label: '家庭影院',
    summary: '主灯压暗 · 窗帘静音合拢 · 氛围灯带与影音开启',
    iconKey: 'film',
  },
  {
    id: 'night',
    sceneId: 'night',
    label: '柔和起夜',
    summary: '2700K 起夜微光 · 卫浴与踢脚线柔光防眩',
    iconKey: 'moon',
  },
  {
    id: 'away',
    sceneId: 'away',
    label: '离家布防',
    summary: '灯光窗帘全闭 · 节能待机 · 全屋安防巡航',
    iconKey: 'shield',
    turnsOffFloorHeating: true,
  },
] as const

export const STANDARD_TWIN3D_SCENE_BY_SCENE_ID: ReadonlyMap<
  Twin3dSceneId,
  StandardTwin3dSceneSpec
> = new Map(STANDARD_TWIN3D_SCENES.map((scene) => [scene.sceneId, scene]))

export const CAR_HOME_AUTOMATION_SCRIPT_IDS: ReadonlySet<string> = new Set([
  'script-ev-charge',
  'script-car-arrive-home',
  'script-car-depart-away',
  'script-car-precondition',
])

export function isCarHomeAutomationScript(script: Pick<ProjectAutomationScript, 'id'>): boolean {
  return CAR_HOME_AUTOMATION_SCRIPT_IDS.has(script.id)
}

export function detectProjectHasGarage(
  payload: Pick<EeveeProjectTwinPayload, 'shell' | 'points'> | null | undefined,
): boolean {
  if (!payload) return false
  const { shell, points } = payload
  if (shell.rooms?.some((room) => room.type === 'garage')) return true
  if (shell.openings.some((opening) => opening.type === 'garage_door')) return true
  if (shell.furniture?.some((item) => item.assetId === 'car_sedan')) return true
  if (points?.some((point) => point.deviceType === 'ev-charger')) return true
  return false
}

export const STANDARD_MORPH_DURATION_SEC = 2.8
export const STANDARD_MORPH_STEP_MS = 3400
export const STANDARD_SCENE_STEP_MS = 2200
export const STANDARD_SCRIPT_STEP_MS = 1600

export type StandardAutoDemoStep =
  | {
      id: 'morph-laser-rise'
      kind: 'morph'
      label: string
      detail: string
      durationMs: number
      morphDurationSec: number
    }
  | {
      id: string
      kind: 'scene'
      label: string
      detail: string
      durationMs: number
      sceneId: Twin3dSceneId
    }
  | {
      id: string
      kind: 'script_step'
      label: string
      detail: string
      durationMs: number
      scriptId: string
      scriptTitle: string
      commands: Twin3dDeviceCommand[]
    }

export interface BuildStandardAutoDemoOptions {
  scripts?: readonly ProjectAutomationScript[]
  hasGarage?: boolean
  morphDurationSec?: number
  morphStepMs?: number
  sceneStepMs?: number
  scriptStepMs?: number
}

/**
 * 构建全平台标准「一键自动演示」编排步骤：
 * 1. 先触发 2D→3D 激光全息扫描升起（`eevee:set_view_mode` + `animate: true`）；
 * 2. 依次轮播 5 套全屋标准场景（归家欢迎 → 亲友会客 → 家庭影院 → 柔和起夜 → 离家布防）；
 * 3. 若项目含车库/充电桩并生成了人·车·家剧本，自动衔接演示核心车家联动步骤。
 */
export function buildStandardAutoDemoSteps(
  options: BuildStandardAutoDemoOptions = {},
): StandardAutoDemoStep[] {
  const morphDurationSec = options.morphDurationSec ?? STANDARD_MORPH_DURATION_SEC
  const morphStepMs = options.morphStepMs ?? STANDARD_MORPH_STEP_MS
  const sceneStepMs = options.sceneStepMs ?? STANDARD_SCENE_STEP_MS
  const scriptStepMs = options.scriptStepMs ?? STANDARD_SCRIPT_STEP_MS

  const steps: StandardAutoDemoStep[] = [
    {
      id: 'morph-laser-rise',
      kind: 'morph',
      label: '2D→3D 激光扫描升起',
      detail: '建筑线稿激光全息扫描拉升墙体、家具落定与全屋照明点亮',
      durationMs: morphStepMs,
      morphDurationSec,
    },
    ...STANDARD_TWIN3D_SCENES.map((scene): StandardAutoDemoStep => ({
      id: `scene-${scene.id}`,
      kind: 'scene',
      label: scene.label,
      detail: scene.summary,
      durationMs: sceneStepMs,
      sceneId: scene.sceneId,
    })),
  ]

  const scripts = options.scripts ?? []
  const carHomeScripts = scripts.filter(isCarHomeAutomationScript)
  if (options.hasGarage !== false && carHomeScripts.length > 0) {
    const featured =
      carHomeScripts.find((script) => script.id === 'script-car-arrive-home') ?? carHomeScripts[0]
    for (const [index, scriptStep] of featured.steps.entries()) {
      if (scriptStep.commands.length === 0) continue
      steps.push({
        id: `car-home-${featured.id}-${index}`,
        kind: 'script_step',
        label: `${featured.title} · ${scriptStep.label}`,
        detail: `人·车·家联动：${scriptStep.label}`,
        durationMs: scriptStepMs,
        scriptId: featured.id,
        scriptTitle: featured.title,
        commands: scriptStep.commands,
      })
    }
  }

  return steps
}

export type StandardAutoDemoStatus = 'idle' | 'waiting_3d' | 'playing' | 'paused' | 'done'

export interface StandardAutoDemoSnapshot {
  status: StandardAutoDemoStatus
  stepIndex: number
  totalSteps: number
  currentStep: StandardAutoDemoStep | null
  activeSceneId: Twin3dSceneId | null
}

export interface StandardAutoDemoHandlers {
  triggerMorphLaser: (durationSec: number) => void
  applyScene: (sceneId: Twin3dSceneId) => void
  sendCommands: (commands: Twin3dDeviceCommand[]) => void
  onStateChange?: (snapshot: StandardAutoDemoSnapshot) => void
}

export interface StandardAutoDemoOrchestrator {
  start: () => void
  pause: () => void
  resume: () => void
  toggle: () => void
  replay: () => void
  stop: () => void
  notifyReady: () => void
  getSnapshot: () => StandardAutoDemoSnapshot
  dispose: () => void
}

export interface CreateStandardAutoDemoOptions {
  steps: readonly StandardAutoDemoStep[]
  handlers: StandardAutoDemoHandlers
  isReady?: () => boolean
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void
}

/**
 * 纯逻辑标准自动演示编排器：支持等待 3D 就绪队列、暂停/继续、重播、停止与零泄漏销毁。
 */
export function createStandardAutoDemoOrchestrator({
  steps,
  handlers,
  isReady = () => true,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (handle) => clearTimeout(handle),
}: CreateStandardAutoDemoOptions): StandardAutoDemoOrchestrator {
  let status: StandardAutoDemoStatus = 'idle'
  let stepIndex = -1
  let activeSceneId: Twin3dSceneId | null = null
  let stepDispatched = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const clearPendingTimer = () => {
    if (timer !== null) {
      clearTimer(timer)
      timer = null
    }
  }

  const getSnapshot = (): StandardAutoDemoSnapshot => ({
    status,
    stepIndex,
    totalSteps: steps.length,
    currentStep: stepIndex >= 0 && stepIndex < steps.length ? steps[stepIndex] : null,
    activeSceneId,
  })

  const emit = () => {
    if (!disposed) {
      handlers.onStateChange?.(getSnapshot())
    }
  }

  const runStep = (index: number) => {
    clearPendingTimer()
    if (disposed || steps.length === 0) return
    if (index >= steps.length) {
      status = 'done'
      stepIndex = steps.length - 1
      stepDispatched = true
      emit()
      return
    }

    stepIndex = index
    const step = steps[index]

    if (!isReady()) {
      status = 'waiting_3d'
      stepDispatched = false
      emit()
      return
    }

    status = 'playing'
    stepDispatched = true
    if (step.kind === 'morph') {
      activeSceneId = null
      handlers.triggerMorphLaser(step.morphDurationSec)
    } else if (step.kind === 'scene') {
      activeSceneId = step.sceneId
      handlers.applyScene(step.sceneId)
    } else {
      handlers.sendCommands(step.commands)
    }
    emit()

    timer = setTimer(() => {
      timer = null
      if (disposed || status !== 'playing') return
      runStep(index + 1)
    }, step.durationMs)
  }

  const start = () => {
    if (disposed || steps.length === 0) return
    runStep(0)
  }

  const pause = () => {
    if (disposed || (status !== 'playing' && status !== 'waiting_3d')) return
    clearPendingTimer()
    status = 'paused'
    emit()
  }

  const resume = () => {
    if (disposed || status !== 'paused' || steps.length === 0) return
    const nextIndex = stepDispatched ? stepIndex + 1 : Math.max(0, stepIndex)
    if (nextIndex >= steps.length) {
      runStep(0)
      return
    }
    runStep(nextIndex)
  }

  const replay = () => {
    if (disposed || steps.length === 0) return
    clearPendingTimer()
    activeSceneId = null
    stepDispatched = false
    runStep(0)
  }

  const toggle = () => {
    if (status === 'playing' || status === 'waiting_3d') {
      pause()
    } else if (status === 'paused') {
      resume()
    } else {
      start()
    }
  }

  const stop = () => {
    if (disposed) return
    clearPendingTimer()
    status = 'idle'
    stepIndex = -1
    activeSceneId = null
    stepDispatched = false
    emit()
  }

  const notifyReady = () => {
    if (disposed || status !== 'waiting_3d') return
    runStep(Math.max(0, stepIndex))
  }

  const dispose = () => {
    disposed = true
    clearPendingTimer()
  }

  return {
    start,
    pause,
    resume,
    toggle,
    replay,
    stop,
    notifyReady,
    getSnapshot,
    dispose,
  }
}

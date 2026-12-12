import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

import type { Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import type { Twin3dDeviceCommand, Twin3dOutboundDeviceToggled } from '@/lib/twin3d-payload'

import type { AutomationScriptSpec } from './proposal-catalog'
import {
  INITIAL_VILLA_CONTROLS,
  projectVillaControls,
  VILLA_CHARGE_OFF,
  VILLA_CHARGING_SCRIPT_ID,
} from './villa-stage-data'

export const AUTOMATION_3D_READY_THRESHOLD = 0.94

export interface AutomationPlaybackState {
  scriptId: string
  currentStepIndex: number
  status: 'waiting_3d' | 'running' | 'done' | 'rejected'
  rejection?: string
}

export function useStageAutomation(
  twinHostRef: RefObject<Twin3dIframeHandle | null>,
  engineReadyRef: RefObject<boolean>,
  visualProgressRef: RefObject<number>,
) {
  const [automationPlayback, setAutomationPlayback] = useState<AutomationPlaybackState | null>(null)
  const [activeAutomationScriptId, setActiveAutomationScriptId] = useState<string | null>(null)
  const [automationPlayerExpanded, setAutomationPlayerExpanded] = useState(false)
  const [villaControls, setVillaControls] = useState(INITIAL_VILLA_CONTROLS)
  const recordVillaCommand = useCallback((command: Twin3dDeviceCommand) => {
    setVillaControls((state) => projectVillaControls(state, command))
  }, [])
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<AutomationScriptSpec | null>(null)
  const chargeDemoActiveRef = useRef(false)
  const preconditionStepRef = useRef(false)

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const cancel = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    pendingRef.current = null
    preconditionStepRef.current = false
    if (chargeDemoActiveRef.current) {
      twinHostRef.current?.sendCommands([VILLA_CHARGE_OFF])
      recordVillaCommand(VILLA_CHARGE_OFF)
      chargeDemoActiveRef.current = false
    }
  }, [recordVillaCommand, twinHostRef])

  const canPlay = useCallback(
    () =>
      engineReadyRef.current &&
      twinHostRef.current?.isReady() &&
      visualProgressRef.current >= AUTOMATION_3D_READY_THRESHOLD,
    [engineReadyRef, twinHostRef, visualProgressRef],
  )

  const execute = useCallback(
    (script: AutomationScriptSpec, stepIndex: number) => {
      const step = script.steps[stepIndex]
      const host = twinHostRef.current
      if (!step || !host?.isReady()) return

      setAutomationPlayback({ scriptId: script.id, currentStepIndex: stepIndex, status: 'running' })
      if (script.id === VILLA_CHARGING_SCRIPT_ID) chargeDemoActiveRef.current = stepIndex === 0
      preconditionStepRef.current = step.commands.some(
        (command) => command.type === 'vehicle.precondition',
      )
      if (script.id.startsWith('villa-')) step.commands.forEach(recordVillaCommand)
      host.sendCommands([...step.commands])
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        preconditionStepRef.current = false
        if (stepIndex + 1 < script.steps.length) {
          execute(script, stepIndex + 1)
        } else {
          setAutomationPlayback({
            scriptId: script.id,
            currentStepIndex: stepIndex,
            status: 'done',
          })
        }
      }, step.durationMs)
    },
    [recordVillaCommand, twinHostRef],
  )

  const flush = useCallback(() => {
    if (!pendingRef.current || !canPlay()) return
    const script = pendingRef.current
    pendingRef.current = null
    execute(script, 0)
  }, [canPlay, execute])

  const play = useCallback(
    (script: AutomationScriptSpec, preserveExpanded = false) => {
      cancel()
      setActiveAutomationScriptId(script.id)
      if (!preserveExpanded) setAutomationPlayerExpanded(false)
      if (canPlay()) {
        execute(script, 0)
      } else {
        pendingRef.current = script
        setAutomationPlayback({ scriptId: script.id, currentStepIndex: 0, status: 'waiting_3d' })
      }
    },
    [canPlay, cancel, execute],
  )

  const close = useCallback(() => {
    cancel()
    setAutomationPlayerExpanded(false)
    setAutomationPlayback(null)
  }, [cancel])

  const onVehicleCommandFeedback = useCallback(
    (message: Twin3dOutboundDeviceToggled) => {
      if (message.category === 'garage_door' && message.entityId === 'OP_GARAGE')
        setVillaControls((state) => ({ ...state, open: message.active }))
      if (message.category === 'ev_charger' && message.entityId === 'ev_charger_1')
        setVillaControls((state) => ({ ...state, charging: message.active }))
      if (message.category !== 'vehicle' || message.active) return
      setVillaControls((state) => ({ ...state, cabin: 'off' }))
      if (!preconditionStepRef.current) return
      cancel()
      setAutomationPlayback(
        (current) => current && { ...current, status: 'rejected', rejection: message.actionText },
      )
    },
    [cancel],
  )

  const resetVillaControls = useCallback(() => setVillaControls(INITIAL_VILLA_CONTROLS), [])

  return {
    villaControls,
    recordVillaCommand,
    resetVillaControls,
    automationPlayback,
    activeAutomationScriptId,
    setActiveAutomationScriptId,
    automationPlayerExpanded,
    setAutomationPlayerExpanded,
    flush,
    play,
    close,
    onVehicleCommandFeedback,
  }
}

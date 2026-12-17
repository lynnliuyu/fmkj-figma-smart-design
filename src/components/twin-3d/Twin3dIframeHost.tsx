'use client'

import { forwardRef, useMemo } from 'react'

import { generateProjectAutomationScripts } from '@/lib/project-automation-scripts'
import { detectProjectHasGarage } from '@/lib/twin3d-standard-scenes'

import { ProjectAutomationPlayer } from './ProjectAutomationPlayer'
import {
  Twin3dIframeViewport,
  type Twin3dIframeHandle,
  type Twin3dIframeViewportProps,
} from './Twin3dIframeViewport'

export type { Twin3dIframeHandle }

export const Twin3dIframeHost = forwardRef<
  Twin3dIframeHandle,
  Omit<Twin3dIframeViewportProps, 'payloadDigest' | 'hasFooter' | 'renderFooter'> & {
    automation?: boolean
  }
>(function Twin3dIframeHost({ automation, hud, mode, payload, ...rest }, ref) {
  const payloadDigest = useMemo(() => (payload ? JSON.stringify(payload) : null), [payload])
  const isFrameless = hud === 'frameless'
  const enableStandardBar = !isFrameless && mode !== 'hero' && Boolean(payload)
  const enableAutomation = !isFrameless && (automation ?? mode !== 'hero') && Boolean(payload)
  const hasGarage = useMemo(() => detectProjectHasGarage(payload), [payload])
  const scripts = useMemo(
    () => (enableAutomation && payload ? generateProjectAutomationScripts(payload) : []),
    [enableAutomation, payload],
  )

  return (
    <Twin3dIframeViewport
      ref={ref}
      mode={mode}
      hud={hud}
      payload={payload}
      payloadDigest={payloadDigest}
      hasFooter={enableStandardBar}
      renderFooter={
        payloadDigest && enableStandardBar
          ? ({ readyProjectKey, setScene, setViewMode, sendCommands }) => (
              <ProjectAutomationPlayer
                key={payloadDigest}
                scripts={scripts}
                hasGarage={hasGarage}
                readOnly={mode === 'share' && Boolean(rest.readonly)}
                sandbox={mode === 'share' && !rest.readonly && rest.sharePermission !== 'view'}
                ready={readyProjectKey === `${mode}:${payloadDigest}`}
                setScene={setScene}
                setViewMode={setViewMode}
                sendCommands={sendCommands}
              />
            )
          : undefined
      }
      {...rest}
    />
  )
})

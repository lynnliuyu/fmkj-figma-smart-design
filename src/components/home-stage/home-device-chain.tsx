import { ChevronRight } from 'lucide-react'

import type { AutomationScriptSpec } from './proposal-catalog'
import type { AutomationPlaybackState } from './use-stage-automation'

const STEP_LABELS: Record<string, string> = {
  'welcome-unlock': '门锁解锁',
  'welcome-lights': '灯光渐亮',
  'welcome-curtains': '开帘',
  'welcome-hvac': '空调 24°C',
  'cinema-lights': '主灯渐暗',
  'cinema-curtains': '窗帘闭合',
  'cinema-tv': '电视点亮',
  'guest-bright-4000k': '灯光 4000K',
  'guest-curtains-open': '窗帘全开',
  'guest-purifier-ac': '净化送风',
  'night-quiet-base': '全屋静音',
  'night-soft-2700k': '夜灯微亮',
  'night-presence-radar': '雷达感应',
  'away-lights-tv-off': '关灯息屏',
  'away-curtain-hvac': '闭帘节能',
  'away-lock-arm': '落锁布防',
  'safety-hazard-alarm': '水浸烟感',
  'safety-escape-lights': '应急照明',
  'safety-hood-boost': '烟机强排',
  'open-garage': '车库开门',
  arrive: '入库亮灯',
  'close-garage': '车库闭门',
  charge: '快充 11kW',
  'stop-charge': '停充归零',
  depart: '停充出库',
  arm: '落锁布防',
  preheat: '预热 26°C',
  precool: '预冷 21°C',
}

export function HomeDeviceChain({
  script,
  playback,
  headline,
}: {
  script: AutomationScriptSpec
  playback: AutomationPlaybackState
  headline?: string
}) {
  const running = playback.status === 'running'
  return (
    <section
      data-slot="home-device-chain"
      className="fm-hud-chain"
      role="status"
      aria-atomic="true"
    >
      <p className="sr-only">
        {script.title} · {headline}
      </p>
      {running || playback.status === 'done' ? (
        <ol aria-hidden="true" className="flex items-center justify-center">
          {script.steps.map((step, index) => (
            <li
              key={step.id}
              aria-current={running && index === playback.currentStepIndex ? 'step' : undefined}
              className="inline-flex items-center whitespace-nowrap"
              title={step.label}
            >
              {index > 0 && <ChevronRight className="mx-1 size-3 opacity-50" />}
              {STEP_LABELS[step.id] ?? step.label}
            </li>
          ))}
        </ol>
      ) : (
        <p aria-hidden="true">{headline}</p>
      )}
    </section>
  )
}

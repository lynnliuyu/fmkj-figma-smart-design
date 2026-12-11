import { describe, expect, it, vi } from 'vitest'

import { generateProjectAutomationScripts } from '@/lib/project-automation-scripts'
import type {
  EeveeProjectTwinPayload,
  Twin3dDeviceCommand,
  Twin3dSceneId,
} from '@/lib/twin3d-payload'
import {
  STANDARD_TWIN3D_SCENES,
  STANDARD_TWIN3D_SCENE_BY_SCENE_ID,
  buildStandardAutoDemoSteps,
  createStandardAutoDemoOrchestrator,
  detectProjectHasGarage,
  isCarHomeAutomationScript,
  type StandardAutoDemoSnapshot,
} from '@/lib/twin3d-standard-scenes'

const BASE_POLYGON: [number, number][] = [
  [0, 0],
  [5000, 0],
  [5000, 4000],
  [0, 4000],
]

const GARAGE_PAYLOAD: EeveeProjectTwinPayload = {
  projectId: 'villa-proj',
  projectName: '独栋别墅项目',
  points: [
    { id: 'pt-light', code: 'L1', deviceType: 'downlight', areaId: 'living' },
    { id: 'pt-ev', code: 'EV1', deviceType: 'ev-charger', areaId: 'garage' },
  ],
  shell: {
    walls: [{ id: 'w-garage', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 240 }],
    openings: [
      {
        id: 'OP_GARAGE',
        wallId: 'w-garage',
        type: 'garage_door',
        offsetAlongWall: 3000,
        width: 5200,
      },
    ],
    rooms: [
      { id: 'living', name: '客厅', type: 'living', polygon: BASE_POLYGON },
      {
        id: 'garage',
        name: '双车位车库',
        type: 'garage',
        polygon: [
          [0, 0],
          [6000, 0],
          [6000, 6000],
          [0, 6000],
        ],
      },
    ],
    furniture: [
      {
        id: 'car_1',
        roomId: 'garage',
        assetId: 'car_sedan',
        placement: { mode: 'world', position: [3000, 3000] },
      },
    ],
  },
}

describe('twin3d-standard-scenes', () => {
  it('defines all 5 canonical whole-house standard scenes mapped to twin-3d sceneIds', () => {
    expect(STANDARD_TWIN3D_SCENES.map((s) => s.label)).toEqual([
      '归家欢迎',
      '亲友会客',
      '家庭影院',
      '柔和起夜',
      '离家布防',
    ])
    expect(STANDARD_TWIN3D_SCENES.map((s) => s.sceneId)).toEqual([
      'home',
      'bright',
      'cinema',
      'night',
      'away',
    ])
    expect(STANDARD_TWIN3D_SCENE_BY_SCENE_ID.get('cinema')?.label).toBe('家庭影院')
    expect(STANDARD_TWIN3D_SCENE_BY_SCENE_ID.get('away')?.turnsOffFloorHeating).toBe(true)
  })

  it('detects garage / car-home capability across rooms, openings, vehicles and EV chargers', () => {
    expect(detectProjectHasGarage(null)).toBe(false)
    expect(
      detectProjectHasGarage({
        shell: {
          walls: [],
          openings: [],
          rooms: [{ id: 'r1', name: '客厅', type: 'living', polygon: BASE_POLYGON }],
        },
        points: [],
      }),
    ).toBe(false)
    expect(detectProjectHasGarage(GARAGE_PAYLOAD)).toBe(true)
    expect(
      detectProjectHasGarage({
        shell: { walls: [], openings: [] },
        points: [{ id: 'ev1', code: 'EV1', deviceType: 'ev-charger' }],
      }),
    ).toBe(true)
    expect(
      detectProjectHasGarage({
        shell: {
          walls: [],
          openings: [{ id: 'op1', wallId: 'w1', type: 'garage_door', offsetAlongWall: 1000 }],
        },
        points: [],
      }),
    ).toBe(true)
    expect(
      detectProjectHasGarage({
        shell: {
          walls: [],
          openings: [],
          furniture: [
            { id: 'c1', assetId: 'car_sedan', placement: { mode: 'world', position: [0, 0] } },
          ],
        },
        points: [],
      }),
    ).toBe(true)
  })

  it('builds laser morph + 5 standard scenes and appends car-home steps for garage projects', () => {
    const basicSteps = buildStandardAutoDemoSteps()
    expect(basicSteps).toHaveLength(6)
    expect(basicSteps[0].kind).toBe('morph')
    expect(
      basicSteps.slice(1).map((step) => (step.kind === 'scene' ? step.sceneId : null)),
    ).toEqual(['home', 'bright', 'cinema', 'night', 'away'])

    const scripts = generateProjectAutomationScripts(GARAGE_PAYLOAD)
    expect(scripts.some(isCarHomeAutomationScript)).toBe(true)

    const villaSteps = buildStandardAutoDemoSteps({ scripts, hasGarage: true })
    expect(villaSteps.length).toBeGreaterThan(6)
    const carSteps = villaSteps.filter((step) => step.kind === 'script_step')
    expect(carSteps.length).toBeGreaterThan(0)
    expect(carSteps[0].kind === 'script_step' && carSteps[0].scriptId).toBe(
      'script-car-arrive-home',
    )
  })

  it('orchestrates waiting_3d -> laser morph -> scenes -> car-home, with pause/resume/replay/stop', () => {
    vi.useFakeTimers()
    try {
      const scripts = generateProjectAutomationScripts(GARAGE_PAYLOAD)
      const steps = buildStandardAutoDemoSteps({
        scripts,
        hasGarage: true,
        morphStepMs: 1000,
        sceneStepMs: 500,
        scriptStepMs: 400,
      })

      let engineReady = false
      const events: string[] = []
      const snapshots: StandardAutoDemoSnapshot[] = []
      const orchestrator = createStandardAutoDemoOrchestrator({
        steps,
        isReady: () => engineReady,
        handlers: {
          triggerMorphLaser: (dur) => events.push(`morph:${dur}`),
          applyScene: (sceneId: Twin3dSceneId) => events.push(`scene:${sceneId}`),
          sendCommands: (cmds: Twin3dDeviceCommand[]) =>
            events.push(`cmd:${cmds.map((c) => c.type).join(',')}`),
          onStateChange: (snap) => snapshots.push(snap),
        },
      })

      orchestrator.toggle()
      expect(orchestrator.getSnapshot().status).toBe('waiting_3d')
      expect(events).toEqual([])

      engineReady = true
      orchestrator.notifyReady()
      expect(orchestrator.getSnapshot().status).toBe('playing')
      expect(events).toEqual(['morph:2.8'])

      // Pause during morph, verify timer does not advance while paused
      orchestrator.toggle()
      expect(orchestrator.getSnapshot().status).toBe('paused')
      vi.advanceTimersByTime(5000)
      expect(events).toEqual(['morph:2.8'])

      // Resume advances cleanly into scene 0 ('home') without re-triggering morph
      orchestrator.toggle()
      expect(orchestrator.getSnapshot().status).toBe('playing')
      expect(orchestrator.getSnapshot().activeSceneId).toBe('home')
      expect(events).toEqual(['morph:2.8', 'scene:home'])

      // Let remaining scenes + car-home steps complete
      vi.advanceTimersByTime(20_000)
      expect(orchestrator.getSnapshot().status).toBe('done')
      expect(events.slice(0, 6)).toEqual([
        'morph:2.8',
        'scene:home',
        'scene:bright',
        'scene:cinema',
        'scene:night',
        'scene:away',
      ])
      expect(events.some((e) => e.startsWith('cmd:'))).toBe(true)

      // Replay restarts from step 0 laser morph
      const beforeReplayCount = events.length
      orchestrator.replay()
      expect(orchestrator.getSnapshot().status).toBe('playing')
      expect(events[beforeReplayCount]).toBe('morph:2.8')

      // Stop resets to idle and cancels pending timers
      orchestrator.stop()
      expect(orchestrator.getSnapshot().status).toBe('idle')
      const countAfterStop = events.length
      vi.advanceTimersByTime(10_000)
      expect(events).toHaveLength(countAfterStop)

      orchestrator.dispose()
      expect(snapshots.length).toBeGreaterThan(4)
    } finally {
      vi.useRealTimers()
    }
  })
})

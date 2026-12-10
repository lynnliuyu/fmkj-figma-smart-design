import { describe, expect, it } from 'vitest'

import { generateProjectAutomationScripts } from '@/lib/project-automation-scripts'
import type { EeveePointPayload, Twin3dRoomSpec, Twin3dShell } from '@/lib/twin3d-payload'

function room(
  id: string,
  type: Twin3dRoomSpec['type'],
  name: string,
  offset: number,
): Twin3dRoomSpec {
  return {
    id,
    type,
    name,
    polygon: [
      [offset, 0],
      [offset + 4000, 0],
      [offset + 4000, 4000],
      [offset, 4000],
    ],
  }
}

const shell: Twin3dShell = {
  rooms: [
    room('living', 'living', '起居室', 0),
    room('bed', 'bedroom', '次卧', 4000),
    room('kit', 'kitchen', '厨房', 8000),
  ],
  walls: [{ id: 'north', start: [0, 0], end: [12000, 0] }],
  openings: [
    { id: 'window', wallId: 'north', type: 'standard_window', offsetAlongWall: 1000, width: 1600 },
    {
      id: 'tiny-window',
      wallId: 'north',
      type: 'standard_window',
      offsetAlongWall: 3000,
      width: 700,
    },
    { id: 'door', wallId: 'north', type: 'entry_door', offsetAlongWall: 2500 },
  ],
  furniture: [
    {
      id: 'tv',
      roomId: 'living',
      assetId: 'tv_wall',
      placement: { mode: 'world', position: [2000, 1000] },
    },
  ],
}

function point(deviceType: string, areaId: string): EeveePointPayload {
  return {
    id: `${areaId}-${deviceType}`,
    code: deviceType,
    deviceType,
    areaId,
    productId: 'private-sku',
    unitPrice: 1234,
  }
}

describe('generateProjectAutomationScripts', () => {
  it('produces applicable scenes with real room and engine entity IDs', () => {
    const points = [
      point('downlight', 'living'),
      point('curtain-track', 'living'),
      point('vrf-controller', 'living'),
      point('smart-lock', 'living'),
      point('ceiling-light', 'bed'),
      point('smoke-sensor', 'kit'),
      point('camera', 'missing-room'),
    ]
    const scripts = generateProjectAutomationScripts({ shell, points })
    expect(scripts.map(({ id }) => id)).toEqual([
      'welcome',
      'cinema',
      'night',
      'away',
      'wet-area',
      'daylight',
    ])
    expect(scripts).toEqual(generateProjectAutomationScripts({ shell, points }))
    const steps = scripts.flatMap(({ steps }) => steps)
    expect(
      steps.every(
        ({ roomId, commands }) => shell.rooms?.some(({ id }) => id === roomId) && commands.length,
      ),
    ).toBe(true)
    expect(steps.flatMap(({ commands }) => commands)).toEqual(
      expect.arrayContaining([
        { type: 'curtain', id: 'curtain_window', openPercent: 0 },
        { type: 'light', id: 'light_bed', on: true, brightness: 15, kelvin: 2700 },
        { type: 'ac', id: 'ac_central_living', on: true, mode: 'cool', targetTemp: 25 },
        { type: 'tv', id: 'tv_tv', on: true },
        { type: 'security.lock', id: 'lock_door', locked: true },
        { type: 'security.arm', armMode: 'away_armed' },
        { type: 'security.hazard', id: 'smoke_kit', triggered: false },
      ]),
    )
    expect(JSON.stringify(scripts)).not.toMatch(
      /tiny-window|missing-room|leak_kit|unitPrice|private-sku/,
    )
  })

  it('skips unconfigured devices even when the engine could simulate them', () => {
    const bareShell = { ...shell, furniture: [] }
    expect(generateProjectAutomationScripts({ shell: bareShell })).toEqual([])
    const scripts = generateProjectAutomationScripts({
      shell: bareShell,
      points: [point('downlight', 'bed'), point('curtain-track', 'bed'), point('socket', 'kit')],
    })
    expect(scripts.map(({ id }) => id)).toEqual(['night', 'away'])
    expect(
      scripts
        .flatMap(({ steps }) => steps)
        .every(
          ({ roomId, commands }) =>
            roomId === 'bed' && commands.every(({ type }) => type === 'light'),
        ),
    ).toBe(true)
    expect(
      generateProjectAutomationScripts({
        shell: { ...shell, rooms: [] },
        points: [point('downlight', 'bed')],
      }),
    ).toEqual([])
  })
})

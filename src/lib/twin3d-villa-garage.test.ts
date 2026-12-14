import { expect, it } from 'vitest'

import { inferDeviceType } from '@/lib/device-types'
import { nextPointCode } from '@/lib/point-scene'
import { generateProjectAutomationScripts } from '@/lib/project-automation-scripts'
import { resolveTwin3dFurnitureAssetId, resolveTwin3dOpeningType } from '@/lib/twin3d-assets'
import { furnishEmptyTwin3dRooms } from '@/lib/twin3d-furnishing-fallback'
import type { Twin3dRoomSpec, Twin3dVec2Mm } from '@/lib/twin3d-payload'
import {
  mapEeveeAreaTypeToTwinRoomType,
  parseAndAlignTwin3dVisionResult,
} from '@/lib/twin3d-vision-core'

const villaRooms = [
  ['Прихожая', 'entry', [7405, 12522, 10076, 16566]],
  ['Кухня-гостиная', 'living_dining', [8500, 4514, 14638, 16566]],
  ['Холл', 'hallway', [6500, 6504, 8500, 12522]],
  ['Санузел', 'bathroom', [6217, 9842, 7405, 12522]],
  ['Постирочная', 'laundry', [5100, 8322, 6500, 9842]],
  ['Ванная комната', 'bathroom', [3000, 9842, 6217, 12522]],
  ['Котельная', 'utility', [560, 9842, 3000, 12522]],
  ['Спальня', 'bedroom', [560, 6049, 4350, 9842]],
  ['Спальня', 'master_bedroom', [560, 549, 3812, 6049]],
  ['Коридор', 'hallway', [3812, 4012, 6500, 9842]],
  ['Гардероб', 'closet', [5100, 4012, 7405, 6504]],
  ['Спальня', 'bedroom', [3812, 549, 7405, 4012]],
  ['Гараж', 'garage', [560, 12522, 7217, 19073]],
  ['Крыльцо', 'porch', [7217, 16566, 10076, 19500]],
  ['Веранда', 'terrace', [7405, 0, 15200, 4514]],
] as const

const villaVision = {
  walls: [
    { id: 'north', start: [0, 0], end: [15200, 0], type: 'exterior', thickness: 560 },
    { id: 'west', start: [0, 0], end: [0, 19350], type: 'exterior', thickness: 560 },
    { id: 'garage_south', start: [0, 19350], end: [7500, 19350], thickness: 560 },
  ],
  openings: [
    {
      id: 'OP_GARAGE',
      wallId: 'garage_south',
      type: 'sectional_door',
      offsetAlongWall: 3835,
      width: 5890,
      height: 2300,
    },
  ],
  rooms: villaRooms.map(([name, expected, [x0, y0, x1, y1]], index) => ({
    id: `room_${index + 1}`,
    name,
    ...(expected === 'master_bedroom' ? { type: expected } : {}),
    isWetArea: true,
    polygon: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
  })),
  furniture: [
    {
      id: 'vanity',
      roomId: 'room_6',
      assetId: 'bathroom_vanity',
      placement: { mode: 'world', position: [5600, 10050] },
    },
  ],
}

it('解析 15 房图例、保留 5890mm 门洞并按空间和已有家具补齐软装', () => {
  const shell = parseAndAlignTwin3dVisionResult(JSON.stringify(villaVision), {
    imageUrl: '/villa.png',
    sourceWidth: 1200,
    sourceHeight: 1498,
    areas: [],
  })
  expect(shell.rooms?.map(({ type }) => type)).toEqual(villaRooms.map(([, type]) => type))
  expect(mapEeveeAreaTypeToTwinRoomType('Спальня')).toBe('bedroom')
  expect(shell.rooms?.filter(({ isWetArea }) => isWetArea).map(({ id }) => id)).toEqual([
    'room_4',
    'room_5',
    'room_6',
  ])
  expect(shell.openings).toMatchObject([{ id: 'OP_GARAGE', type: 'garage_door', width: 5890 }])
  const furnishings = (room: number) =>
    shell.furniture?.filter(({ roomId }) => roomId === `room_${room}`) ?? []
  expect(furnishings(4).some(({ assetId }) => assetId === 'bathtub')).toBe(false)
  expect(furnishings(5).map(({ assetId }) => assetId)).toEqual(['washer_dryer'])
  expect(furnishings(6).map(({ assetId }) => assetId)).toEqual([
    'bathroom_vanity',
    'bathtub',
    'mirror_cabinet',
  ])
  expect(furnishings(7).map(({ assetId }) => assetId)).toEqual(['wall_boiler'])
  expect(furnishings(8).map(({ assetId }) => assetId)).toEqual(['bed_double', 'nightstand'])
  expect(furnishings(9).map(({ assetId }) => assetId)).toEqual(['bed_master_king', 'nightstand'])
  expect(furnishings(12).map(({ assetId }) => assetId)).toEqual(['bed_guest_minimal', 'nightstand'])
  expect(furnishings(1).map(({ assetId }) => assetId)).toEqual(['entry_cabinet', 'shoe_bench'])
  expect(furnishings(15).map(({ assetId }) => assetId)).toEqual([
    'outdoor_dining_table',
    'outdoor_armchair',
  ])
  const cars = furnishings(13)
  expect(cars.map(({ assetId }) => assetId)).toEqual(['car_sedan', 'car_sedan'])
  const [first, second] = cars.map(({ placement }) => {
    if (placement.mode !== 'world') throw new Error('Expected world placement')
    expect(placement.rotationDeg ?? 0).toBe(0)
    expect(placement.position[1] + 2300).toBeLessThan(19350 - 850)
    expect(placement.position[1] - 2300).toBeGreaterThan(12522)
    return placement.position
  })
  expect(second[0] - first[0] - 1850).toBeGreaterThanOrEqual(850)
  expect(second[1]).toBe(first[1])

  const points = [
    {
      id: 'charger-bay-a',
      areaId: 'room_13',
      deviceType: 'ev-charger',
      code: 'EV1',
    },
  ]
  const scripts = generateProjectAutomationScripts({ shell, points }).filter(({ id }) =>
    id.startsWith('script-'),
  )
  expect(scripts.map(({ title }) => title)).toEqual([
    '车位智能充电',
    '车辆回家入库联动全屋',
    '车辆离家出库自动布防',
    '远程备车座舱预温',
  ])
  expect(
    scripts.map(({ steps }) => steps.flatMap(({ commands }) => commands.map(({ type }) => type))),
  ).toEqual([
    ['ev_charger'],
    ['garage_door', 'vehicle.arrive', 'garage_door'],
    ['ev_charger', 'garage_door', 'vehicle.depart', 'garage_door'],
    ['vehicle.precondition'],
  ])
  expect(
    scripts
      .flatMap(({ steps }) => steps.flatMap(({ commands }) => commands))
      .filter((command) => 'id' in command)
      .every((command) =>
        [
          'ev_charger_eevee_pt_charger-bay-a',
          'garage_door_OP_GARAGE',
          `vehicle_${cars[0].id}`,
        ].includes(command.id),
      ),
  ).toBe(true)
  expect(
    generateProjectAutomationScripts({
      shell: { ...shell, rooms: shell.rooms?.filter(({ type }) => type !== 'garage') },
      points,
    }).filter(({ id }) => id.startsWith('script-')),
  ).toEqual([])
})

it('窄车库只放一辆车，门洞方向改变时同步转动车身', () => {
  const room: Twin3dRoomSpec = {
    id: 'garage',
    type: 'garage',
    name: '车库',
    polygon: [
      [0, 0],
      [6500, 0],
      [6500, 3200],
      [0, 3200],
    ],
  }
  const start: Twin3dVec2Mm = [0, 0]
  const end: Twin3dVec2Mm = [0, 3200]
  const [car, ...others] = furnishEmptyTwin3dRooms(
    [room],
    [{ id: 'wall', start, end }],
    [{ id: 'door', wallId: 'wall', type: 'garage_door', offsetAlongWall: 1600, width: 2900 }],
    [],
  )
  expect(others).toEqual([])
  expect(car.placement).toMatchObject({ mode: 'world', rotationDeg: -90 })
})

it('俄文家具词与车家设备词典沿用生产解析和点位编号', () => {
  expect(['sectional_door', 'roll_up_door', 'roller_door'].map(resolveTwin3dOpeningType)).toEqual(
    Array(3).fill('garage_door'),
  )
  expect(
    ['Диван', 'Кровать', 'Стол', 'Ванна', 'СМ', 'Авто', 'Гараж', 'Котёл'].map((label) =>
      resolveTwin3dFurnitureAssetId({ label }),
    ),
  ).toEqual([
    'sofa_3seat',
    'bed_double',
    'dining_table',
    'bathtub',
    'washer_dryer',
    'car_sedan',
    'car_sedan',
    'wall_boiler',
  ])
  expect(
    [
      'king_bed',
      'master_bed',
      '主卧大床',
      'guest_bed',
      'platform_bed',
      '次卧床',
      '客房床',
      'single_bed',
      'kids_bed',
      '单人床',
    ].map((label) => resolveTwin3dFurnitureAssetId({ label })),
  ).toEqual([
    'bed_master_king',
    'bed_master_king',
    'bed_master_king',
    'bed_guest_minimal',
    'bed_guest_minimal',
    'bed_guest_minimal',
    'bed_guest_minimal',
    'bed_single',
    'bed_single',
    'bed_single',
  ])
  expect(inferDeviceType('Wallbox 家用充电桩')).toBe('ev-charger')
  expect(inferDeviceType('车库门中控')).toBe('garage-door-ctrl')
  expect(nextPointCode('ev-charger', ['EV1', 'EV3', 'Q8'])).toBe('EV4')
})

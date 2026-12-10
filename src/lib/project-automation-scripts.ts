import { categoryOfType, isDeviceType } from '@/lib/device-types'
import type {
  EeveeProjectTwinPayload,
  Twin3dDeviceCommand,
  Twin3dRoomSpec,
  Twin3dShell,
  Twin3dVec2Mm,
} from '@/lib/twin3d-payload'

export type ProjectAutomationStep = {
  label: string
  roomId: string
  commands: Twin3dDeviceCommand[]
}

export type ProjectAutomationScript = {
  id: string
  title: string
  steps: ProjectAutomationStep[]
}

function centroid(polygon: Twin3dVec2Mm[]): Twin3dVec2Mm {
  let area = 0
  let xMoment = 0
  let yMoment = 0
  for (const [index, [x, y]] of polygon.entries()) {
    const [nextX, nextY] = polygon[(index + 1) % polygon.length]
    const cross = x * nextY - nextX * y
    area += cross
    xMoment += (x + nextX) * cross
    yMoment += (y + nextY) * cross
  }
  return Math.abs(area) < 0.001
    ? [
        polygon.reduce((total, point) => total + point[0], 0) / polygon.length,
        polygon.reduce((total, point) => total + point[1], 0) / polygon.length,
      ]
    : [xMoment / (3 * area), yMoment / (3 * area)]
}

function openingsByRoom(shell: Twin3dShell, rooms: Twin3dRoomSpec[]) {
  const walls = new Map(shell.walls.map((wall) => [wall.id, wall]))
  const centers = rooms.map((room) => ({ id: room.id, center: centroid(room.polygon) }))
  const openings = new Map<string, Twin3dShell['openings']>()
  for (const opening of shell.openings) {
    const wall = walls.get(opening.wallId)
    if (!wall) continue
    const dx = wall.end[0] - wall.start[0]
    const dy = wall.end[1] - wall.start[1]
    const ratio = opening.offsetAlongWall / Math.hypot(dx, dy)
    const x = wall.start[0] + dx * ratio
    const y = wall.start[1] + dy * ratio
    let roomId = ''
    let nearest = Infinity
    for (const { id, center } of centers) {
      const distance = Math.hypot(center[0] - x, center[1] - y)
      if (distance >= nearest) continue
      roomId = id
      nearest = distance
    }
    if (!roomId) continue
    const list = openings.get(roomId) ?? []
    openings.set(roomId, [...list, opening])
  }
  return openings
}

export function generateProjectAutomationScripts({
  shell,
  points = [],
}: Pick<EeveeProjectTwinPayload, 'shell' | 'points'>): ProjectAutomationScript[] {
  const rooms = shell.rooms ?? []
  const openings = openingsByRoom(shell, rooms)
  const coveRoom =
    rooms.find(({ type }) => type === 'living' || type === 'living_dining') ?? rooms[0]
  let derivedLeakCount = 0
  const inventory = rooms.map((room, index) => {
    const roomPoints = points.filter((point) => point.areaId === room.id)
    const has = (deviceType: string) => roomPoints.some((point) => point.deviceType === deviceType)
    const furniture = (shell.furniture ?? []).filter((item) => item.roomId === room.id)
    const roomOpenings = openings.get(room.id) ?? []
    const wet = room.type === 'kitchen' || room.type === 'bathroom'
    const engineHasLeak =
      room.type === 'kitchen' || (room.type === 'bathroom' && derivedLeakCount < 2)
    if (engineHasLeak) derivedLeakCount += 1
    return {
      room,
      living: room.type === 'living' || room.type === 'living_dining',
      night: ['bedroom', 'master_bedroom', 'hallway', 'bathroom'].includes(room.type),
      light: roomPoints.some(
        ({ deviceType }) =>
          isDeviceType(deviceType) &&
          categoryOfType(deviceType)?.slug === 'lighting' &&
          deviceType !== 'light-strip',
      ),
      strip: has('light-strip') && room.id === coveRoom?.id,
      curtains:
        !wet && has('curtain-track')
          ? roomOpenings
              .filter(
                ({ type, width }) =>
                  type === 'bay_window' ||
                  type === 'floor_window' ||
                  (type === 'standard_window' && (width ?? 1500) >= 1300),
              )
              .slice(
                0,
                roomPoints.filter(({ deviceType }) => deviceType === 'curtain-track').length,
              )
              .map(({ id }) => `curtain_${id}`)
          : [],
      ac: [
        ...furniture
          .filter(({ assetId }) => assetId === 'ac_wall_indoor')
          .map(({ id }) => `ac_${id}`),
        ...(has('vrf-controller') &&
        !furniture.some(({ assetId }) => assetId === 'ac_wall_indoor') &&
        (room.type === 'living' || room.type === 'living_dining' || room.type === 'master_bedroom')
          ? [`ac_central_${room.id}`]
          : []),
      ],
      locks: has('smart-lock')
        ? roomOpenings
            .filter(({ type }) => type === 'entry_door')
            .slice(0, 1)
            .map(({ id }) => `lock_${id}`)
        : [],
      cameras: roomPoints
        .filter(({ deviceType }) => deviceType === 'camera')
        .map(({ id }) => `cam_eevee_pt_${id}`),
      tvs: furniture.filter(({ assetId }) => assetId === 'tv_wall').map(({ id }) => `tv_${id}`),
      hazards: [
        ...(room.type === 'kitchen' && has('smoke-sensor')
          ? [{ id: `smoke_${room.id}`, name: '烟雾' }]
          : []),
        ...(engineHasLeak && has('water-sensor') ? [{ id: `leak_${room.id}`, name: '水浸' }] : []),
      ],
      entry: room.type === 'entry' || room.type === 'hallway',
      index,
    }
  })

  type RoomDevices = (typeof inventory)[number]
  const step = (
    devices: RoomDevices,
    label: string,
    commands: Twin3dDeviceCommand[],
  ): ProjectAutomationStep => ({
    roomId: devices.room.id,
    label: `${devices.room.name} · ${label}`,
    commands,
  })
  const lighting = (
    devices: RoomDevices,
    brightness: number,
    kelvin = 3000,
  ): Twin3dDeviceCommand[] => [
    ...(devices.light
      ? [
          {
            type: 'light' as const,
            id: `light_${devices.room.id}`,
            on: brightness > 0,
            brightness,
            kelvin,
          },
        ]
      : []),
    ...(devices.strip
      ? [
          {
            type: 'light_strip' as const,
            id: 'strip_ceiling_cove',
            on: brightness > 0,
            brightness,
            kelvin,
          },
        ]
      : []),
  ]
  const curtains = (devices: RoomDevices, openPercent: number): Twin3dDeviceCommand[] =>
    devices.curtains.map((id) => ({ type: 'curtain', id, openPercent }))
  const cooling = (devices: RoomDevices, on: boolean): Twin3dDeviceCommand[] =>
    devices.ac.map((id) => ({ type: 'ac', id, on, mode: 'cool', targetTemp: 25 }))
  const security = inventory.find(({ locks, cameras }) => locks.length || cameras.length)
  const living = inventory.filter((devices) => devices.living)
  const welcome = inventory
    .filter((devices) => devices.entry || devices.living)
    .sort(
      (first, second) => Number(second.entry) - Number(first.entry) || first.index - second.index,
    )

  const scripts: ProjectAutomationScript[] = [
    {
      id: 'welcome',
      title: '归家欢迎',
      steps: [
        ...(security
          ? [step(security, '解除布防', [{ type: 'security.arm', armMode: 'disarmed' }])]
          : []),
        ...inventory.map((devices) =>
          step(
            devices,
            '开启入户门锁',
            devices.locks.map((id) => ({ type: 'security.lock', id, locked: false })),
          ),
        ),
        ...welcome.flatMap((devices) => [
          step(devices, '点亮迎宾灯', lighting(devices, 75)),
          step(devices, '打开窗帘', curtains(devices, 75)),
          step(devices, '开启空调', cooling(devices, true)),
        ]),
      ],
    },
    {
      id: 'cinema',
      title: '观影沉浸',
      steps: living
        .filter(({ tvs }) => tvs.length)
        .flatMap((devices) => [
          step(devices, '合上窗帘', curtains(devices, 0)),
          step(devices, '调暗灯光', lighting(devices, 18, 2700)),
          step(
            devices,
            '打开电视',
            devices.tvs.map((id) => ({ type: 'tv', id, on: true })),
          ),
        ]),
    },
    {
      id: 'night',
      title: '柔光起夜',
      steps: inventory
        .filter((devices) => devices.night)
        .flatMap((devices) => [
          step(devices, '点亮柔光', lighting(devices, 15, 2700)),
          step(devices, '熄灭柔光', lighting(devices, 0, 2700)),
        ]),
    },
    {
      id: 'away',
      title: security ? '离家布防' : '离家节能',
      steps: [
        ...inventory.flatMap((devices) => [
          step(devices, '关闭灯光', lighting(devices, 0)),
          step(devices, '关闭空调', cooling(devices, false)),
          step(
            devices,
            '锁好入户门',
            devices.locks.map((id) => ({ type: 'security.lock', id, locked: true })),
          ),
          step(
            devices,
            '开启摄像头',
            devices.cameras.map((id) => ({ type: 'security.camera', id, on: true })),
          ),
        ]),
        ...(security
          ? [step(security, '开启离家布防', [{ type: 'security.arm', armMode: 'away_armed' }])]
          : []),
      ],
    },
    {
      id: 'wet-area',
      title: '厨卫守护',
      steps: inventory.flatMap((devices) =>
        devices.hazards.flatMap(({ id, name }) => [
          step(devices, `模拟${name}告警`, [{ type: 'security.hazard', id, triggered: true }]),
          step(devices, `清除${name}告警`, [{ type: 'security.hazard', id, triggered: false }]),
        ]),
      ),
    },
    {
      id: 'daylight',
      title: '晨间采光',
      steps: inventory
        .filter(({ curtains }) => curtains.length)
        .flatMap((devices) => [
          step(devices, '打开窗帘', curtains(devices, 100)),
          step(devices, '关闭灯光', lighting(devices, 0)),
        ]),
    },
  ]
  return scripts
    .map((script) => ({ ...script, steps: script.steps.filter(({ commands }) => commands.length) }))
    .filter(({ steps }) => steps.length)
}

import type { Twin3dDeviceCommand, Twin3dSceneId } from '@/lib/twin3d-payload'

import type { AutomationScriptSpec } from './proposal-catalog'
import {
  HOME_WEATHER_PRESETS,
  REFERENCE_RESIDENCE_PLAN_ID,
  TIME_OF_DAY_PRESETS,
  type HomeWeatherPreset,
  type TimeOfDayPreset,
} from './stage-data'

export const VILLA_PLAN_ID = 'villa_garage_180'
export type HomeDemoId = typeof REFERENCE_RESIDENCE_PLAN_ID | typeof VILLA_PLAN_ID

export const HOME_DEMOS = [
  { id: REFERENCE_RESIDENCE_PLAN_ID, code: '01', label: '110㎡ 现代平层' },
  { id: VILLA_PLAN_ID, code: '02', label: '180㎡ 车家独栋' },
] as const

export function resolveHomeDemo(query: { demo?: unknown; plan?: unknown }): HomeDemoId {
  return (query.demo ?? query.plan) === VILLA_PLAN_ID ? VILLA_PLAN_ID : REFERENCE_RESIDENCE_PLAN_ID
}

export const VILLA_CAMERAS = [
  { id: 'overview', label: '全景沙盘' },
  { id: 'villa_garage', label: '双车位车库' },
  { id: 'villa_terrace', label: '32.6㎡ 木露台' },
  { id: 'villa_master_bath', label: '主卫浴缸' },
] as const

export const VILLA_METRICS = [
  { value: '180 m²', label: '独栋别墅', activeFromStage: 0 },
  { value: '15 区', label: '功能分区', activeFromStage: 0 },
  { value: '2 席', label: '独立车位', activeFromStage: 0 },
  { value: '32.6 m²', label: '户外木露台', activeFromStage: 0 },
] as const

export const VILLA_TIME_PRESETS: readonly TimeOfDayPreset[] = [
  ...TIME_OF_DAY_PRESETS,
  {
    id: 'dawn',
    label: '晨曦',
    timeLabel: '06:24 晨间天光',
    theme: 'sunny',
    solarHour: 6.4,
    darkChrome: false,
    toastMessage: '晨曦 · 06:24 晨光照入木露台',
  },
]

export const VILLA_WEATHER_PRESETS: readonly HomeWeatherPreset[] = [
  ...HOME_WEATHER_PRESETS.map((preset) => ({
    ...preset,
    commands: preset.commands.filter((command) => command.type !== 'ac'),
    telemetry: {
      rooms: {
        villa_living_dining: { tempC: preset.indoorTempC, humidityPct: preset.humidityPct },
      },
    },
    ...(preset.id === 'rain'
      ? {
          climateNote: '雨丝涟漪 · 别墅雨景',
          toastMessage: '细雨 28°C · 雨丝落在露台，庭院泛起涟漪',
        }
      : {}),
  })),
  {
    id: 'cloudy',
    label: '多云',
    climateTitle: '云层漫射',
    outdoorTempC: 19,
    indoorTempC: 22.5,
    humidityPct: 57,
    weather: 'cloudy',
    autoFloorHeatingXray: false,
    climateNote: '多云漫射 · 室内柔光',
    toastMessage: '多云 19°C · 云层柔化室内外天光',
    commands: [{ type: 'floor_heating_all', on: false }],
    telemetry: { rooms: { villa_living_dining: { tempC: 22.5, humidityPct: 57 } } },
  },
]

const PRIMARY_VEHICLE = 'car_bay_1'
const GARAGE_OPEN: Twin3dDeviceCommand = { type: 'garage_door', id: 'OP_GARAGE', openPercent: 100 }
const GARAGE_CLOSE: Twin3dDeviceCommand = { type: 'garage_door', id: 'OP_GARAGE', openPercent: 0 }
const CHARGE_ON: Twin3dDeviceCommand = {
  type: 'ev_charger',
  id: 'ev_charger_1',
  charging: true,
  powerKw: 11,
}
export const VILLA_CHARGE_OFF: Twin3dDeviceCommand = {
  type: 'ev_charger',
  id: 'ev_charger_1',
  charging: false,
  powerKw: 0,
}
const PREHEAT: Twin3dDeviceCommand = {
  type: 'vehicle.precondition',
  id: PRIMARY_VEHICLE,
  mode: 'heating',
  targetTempC: 26,
}
const PRECOOL: Twin3dDeviceCommand = {
  type: 'vehicle.precondition',
  id: PRIMARY_VEHICLE,
  mode: 'cooling',
  targetTempC: 21,
}

const VILLA_CMD_MAP: Record<string, Twin3dDeviceCommand> = {
  open: GARAGE_OPEN,
  close: GARAGE_CLOSE,
  charge: CHARGE_ON,
  stopCharge: VILLA_CHARGE_OFF,
  arrive: { type: 'vehicle.arrive', id: PRIMARY_VEHICLE },
  depart: { type: 'vehicle.depart', id: PRIMARY_VEHICLE },
  away: { type: 'scene', sceneId: 'away' },
  preheat: PREHEAT,
  precool: PRECOOL,
}

export const VILLA_QUICK_CONTROLS = [
  {
    label: '车库门',
    actions: [
      { label: '开门', command: GARAGE_OPEN },
      { label: '关门', command: GARAGE_CLOSE },
    ],
  },
  {
    label: '11kW 车位',
    actions: [
      { label: '启动充电', command: CHARGE_ON },
      { label: '停止充电', command: VILLA_CHARGE_OFF },
    ],
  },
  {
    label: '座舱备车',
    actions: [
      { label: '备车预热', command: PREHEAT },
      { label: '备车预冷', command: PRECOOL },
    ],
  },
] as const

export type VillaControls = {
  scene: Twin3dSceneId
  open: boolean
  charging: boolean
  cabin: 'off' | 'heating' | 'cooling'
}

export const INITIAL_VILLA_CONTROLS: VillaControls = {
  scene: 'home',
  open: false,
  charging: false,
  cabin: 'off',
}

export function projectVillaControls(
  state: VillaControls,
  command: Twin3dDeviceCommand,
): VillaControls {
  switch (command.type) {
    case 'scene':
      return { ...state, scene: command.sceneId }
    case 'garage_door':
      return { ...state, open: command.openPercent > 0 }
    case 'ev_charger':
      return { ...state, charging: command.charging }
    case 'vehicle.precondition':
      return { ...state, cabin: command.mode }
    case 'vehicle.depart':
      return { ...state, open: true, charging: false, cabin: 'off' }
    case 'vehicle.arrive':
      return { ...state, scene: 'home' }
    default:
      return state
  }
}

export function isVillaActionSelected(state: VillaControls, command: Twin3dDeviceCommand) {
  switch (command.type) {
    case 'garage_door':
      return state.open ? command.openPercent > 0 : command.openPercent === 0
    case 'ev_charger':
      return state.charging === command.charging
    case 'vehicle.precondition':
      return state.cabin === command.mode
    default:
      return false
  }
}

export const VILLA_CHARGING_SCRIPT_ID = 'villa-ev-charging'

export const VILLA_AUTOMATION_SCRIPTS: readonly AutomationScriptSpec[] = `
villa-arrive|01|车辆回家 · 迎宾联动|车辆回家|迎宾联动|车辆抵达车库入口|开启车库门;车辆入库并联动全屋欢迎;车辆停稳后闭门|分段车库门;1 号车位车辆;门锁;全屋灯光|预览欢迎回家|open-garage:车库门升起:5.89 米分段车库门开启。:open:1800;arrive:入库 · 撤防亮灯:车灯亮起，车辆驶入。车库内门解锁，全屋撤防，客餐厅灯光亮起。:arrive:4600;close-garage:停稳 · 车库闭门:车辆回到车位，引擎执行车库门防夹闭合。:close:1800
${VILLA_CHARGING_SCRIPT_ID}|02|车位快充 · 11kW 能量流|11kW 快充|车位快充|1 号车位启动充电|开启 11kW 充电;安全停充并归零|1 号车位壁挂充电桩|预览车位快充|charge:11kW · 充电中:充电桩点亮能量流，实时功率增加 11kW。:charge:6500;stop-charge:安全停充 · 0kW:能量流关闭，充电桩功率归零。:stopCharge:1500
villa-depart|03|车辆离家 · 一键布防|车辆离家|一键布防|发出车辆离家指令|自动停充并开门驶离;闭合车库门;全屋布防|车辆;充电桩;车库门;全屋安防|预览离家布防|depart:自动停充 · 开门出库:充电功率归零，车库门升起后车辆驶出。:depart:5600;close-garage:出库完毕 · 车库闭门:车辆驶离门洞，车库门开始闭合。:close:2000;arm:离家布防 · 摄像头巡检:关灯、关帘、落锁，开启摄像头扇形巡检。:away:1800
villa-precondition|04|远程备车 · 闭门预温|远程备车|闭门预温|离家前远程备车，车库门须完全闭合|闭合车库门;预热座舱;预冷座舱|车库门;1 号车位座舱空调|预览闭门备车|close-garage:闭门准备 · 0%:等待车库门闭合，由引擎检查实际开度。:close:3200;preheat:暖琥珀 · 座舱预热:门保持 0% 开度，预热至 26°C。:preheat:2600;precool:冰青气流 · 座舱预冷:门保持 0% 开度，切换预冷至 21°C。:precool:2200
`
  .trim()
  .split('\n')
  .map((row) => {
    const [id, code, title, shortTitle, tag, trigger, actions, devices, previewLabel, stepsRaw] =
      row.split('|')
    return {
      id,
      code,
      title,
      shortTitle,
      tag,
      trigger,
      actions: actions.split(';'),
      devices: devices.split(';'),
      focusRoomId: 'villa_garage',
      previewLabel,
      steps: stepsRaw.split(';').map((s) => {
        const [stepId, label, detail, cmdKey, durationMs] = s.split(':')
        return {
          id: stepId,
          label,
          detail,
          commands: [VILLA_CMD_MAP[cmdKey]],
          durationMs: Number(durationMs),
        }
      }),
    }
  })

import type { Twin3dDeviceCommand } from '@/lib/twin3d-payload'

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
  { id: REFERENCE_RESIDENCE_PLAN_ID, label: '示例 01 · 110㎡ 现代平层' },
  { id: VILLA_PLAN_ID, label: '示例 02 · 180㎡ 车家别墅' },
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

export const VILLA_CHARGING_SCRIPT_ID = 'villa-ev-charging'

export const VILLA_AUTOMATION_SCRIPTS: readonly AutomationScriptSpec[] = [
  {
    id: 'villa-arrive',
    code: '01',
    title: '车辆回家 · 迎宾联动',
    shortTitle: '车辆回家',
    tag: '迎宾联动',
    trigger: '车辆抵达车库入口',
    actions: ['开启车库门', '车辆入库并联动全屋欢迎', '车辆停稳后闭门'],
    devices: ['分段车库门', '1 号车位车辆', '门锁', '全屋灯光'],
    focusRoomId: 'villa_garage',
    previewLabel: '预览欢迎回家',
    steps: [
      {
        id: 'open-garage',
        label: '车库门升起',
        detail: '5.89 米分段车库门开启。',
        commands: [GARAGE_OPEN],
        durationMs: 1800,
      },
      {
        id: 'arrive',
        label: '入库 · 撤防亮灯',
        detail: '车灯亮起，车辆驶入。车库内门解锁，全屋撤防，客餐厅灯光亮起。',
        commands: [{ type: 'vehicle.arrive', id: PRIMARY_VEHICLE }],
        durationMs: 4600,
      },
      {
        id: 'close-garage',
        label: '停稳 · 车库闭门',
        detail: '车辆回到车位，引擎执行车库门防夹闭合。',
        commands: [GARAGE_CLOSE],
        durationMs: 1800,
      },
    ],
  },
  {
    id: VILLA_CHARGING_SCRIPT_ID,
    code: '02',
    title: '车位快充 · 11kW 能量流',
    shortTitle: '11kW 快充',
    tag: '车位快充',
    trigger: '1 号车位启动充电',
    actions: ['开启 11kW 充电', '安全停充并归零'],
    devices: ['1 号车位壁挂充电桩'],
    focusRoomId: 'villa_garage',
    previewLabel: '预览车位快充',
    steps: [
      {
        id: 'charge',
        label: '11kW · 充电中',
        detail: '充电桩点亮能量流，实时功率增加 11kW。',
        commands: [CHARGE_ON],
        durationMs: 6500,
      },
      {
        id: 'stop-charge',
        label: '安全停充 · 0kW',
        detail: '能量流关闭，充电桩功率归零。',
        commands: [VILLA_CHARGE_OFF],
        durationMs: 1500,
      },
    ],
  },
  {
    id: 'villa-depart',
    code: '03',
    title: '车辆离家 · 一键布防',
    shortTitle: '车辆离家',
    tag: '一键布防',
    trigger: '发出车辆离家指令',
    actions: ['自动停充并开门驶离', '闭合车库门', '全屋布防'],
    devices: ['车辆', '充电桩', '车库门', '全屋安防'],
    focusRoomId: 'villa_garage',
    previewLabel: '预览离家布防',
    steps: [
      {
        id: 'depart',
        label: '自动停充 · 开门出库',
        detail: '充电功率归零，车库门升起后车辆驶出。',
        commands: [{ type: 'vehicle.depart', id: PRIMARY_VEHICLE }],
        durationMs: 5600,
      },
      {
        id: 'close-garage',
        label: '出库完毕 · 车库闭门',
        detail: '车辆驶离门洞，车库门开始闭合。',
        commands: [GARAGE_CLOSE],
        durationMs: 2000,
      },
      {
        id: 'arm',
        label: '离家布防 · 摄像头巡检',
        detail: '关灯、关帘、落锁，开启摄像头扇形巡检。',
        commands: [{ type: 'scene', sceneId: 'away' }],
        durationMs: 1800,
      },
    ],
  },
  {
    id: 'villa-precondition',
    code: '04',
    title: '远程备车 · 闭门预温',
    shortTitle: '远程备车',
    tag: '闭门预温',
    trigger: '离家前远程备车，车库门须完全闭合',
    actions: ['闭合车库门', '预热座舱', '预冷座舱'],
    devices: ['车库门', '1 号车位座舱空调'],
    focusRoomId: 'villa_garage',
    previewLabel: '预览闭门备车',
    steps: [
      {
        id: 'close-garage',
        label: '闭门准备 · 0%',
        detail: '等待车库门闭合，由引擎检查实际开度。',
        commands: [GARAGE_CLOSE],
        durationMs: 3200,
      },
      {
        id: 'preheat',
        label: '暖琥珀 · 座舱预热',
        detail: '门保持 0% 开度，预热至 26°C。',
        commands: [PREHEAT],
        durationMs: 2600,
      },
      {
        id: 'precool',
        label: '冰青气流 · 座舱预冷',
        detail: '门保持 0% 开度，切换预冷至 21°C。',
        commands: [PRECOOL],
        durationMs: 2200,
      },
    ],
  },
]

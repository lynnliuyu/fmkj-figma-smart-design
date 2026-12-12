/** 内置场景原图及其独立标注位置；产品图片由项目点位选型实时匹配。 */
export type SceneAnchor = {
  id: string
  label: string
  deviceType: string
  deviceTypes?: string[]
  x: number
  y: number
  labelX: number
  labelY: number
  note?: string
}

export type SceneVisual = {
  key: string
  file: string
  url: string
  label: string
  roomTypes: string[]
  sceneUses: string[]
  width: number
  height: number
  anchors: SceneAnchor[]
}

const SWITCH_TYPES = ['switch-1', 'switch-2', 'switch-3', 'switch-4']
const AP_TYPES = ['ceiling-ap', 'ap-node']
const CEILING_SENSOR_NOTE =
  '顶面小圆盘所在区域示意；仅标传感器位，不据外观断言人体或烟感型号。实际设备类型以项目配置为准。'

type AnchorTuple = [
  label: string,
  deviceType: string,
  x: number,
  y: number,
  labelX: number,
  labelY: number,
  note?: string,
  deviceTypes?: string[],
  /** 仅用于保持原字段顺序与快照字节等价 */
  deviceTypesFirst?: boolean,
]

function buildScene(
  key: string,
  file: string,
  label: string,
  roomTypes: string[],
  sceneUses: string[],
  rows: AnchorTuple[],
): SceneVisual {
  return {
    key,
    file,
    url: `/proposal/scenes/${file}`,
    label,
    roomTypes,
    sceneUses,
    width: 1600,
    height: 900,
    anchors: rows.map(
      ([aLabel, deviceType, x, y, labelX, labelY, note, deviceTypes, dtFirst], i) =>
        dtFirst
          ? {
              id: `${key}-${i + 1}`,
              label: aLabel,
              deviceType,
              ...(deviceTypes ? { deviceTypes } : {}),
              x,
              y,
              labelX,
              labelY,
              ...(note ? { note } : {}),
            }
          : {
              id: `${key}-${i + 1}`,
              label: aLabel,
              deviceType,
              x,
              y,
              labelX,
              labelY,
              ...(note ? { note } : {}),
              ...(deviceTypes ? { deviceTypes } : {}),
            },
    ),
  }
}

export const SCENE_VISUALS: SceneVisual[] = [
  buildScene(
    'entry-arrival',
    '01-entry-arrival.jpg',
    '玄关回家',
    ['entrance'],
    ['回家', '离家', '门锁与门磁'],
    [
      [
        '智能门锁',
        'smart-lock',
        0.731,
        0.56,
        0.82,
        0.6,
        '图中入户门黑色智能锁及把手示意，未指定产品型号。',
      ],
      [
        '门磁位置',
        'contact-sensor',
        0.708,
        0.214,
        0.812,
        0.27,
        '图中门扇上沿左侧可见白色小件，作为门磁位置示意。',
      ],
      [
        '玄关场景面板',
        'switch-4',
        0.655,
        0.485,
        0.544,
        0.426,
        '图中石材墙上的四键面板，实际场景绑定以客户配置为准。',
        SWITCH_TYPES,
      ],
      ['顶面传感器位', 'motion-sensor', 0.576, 0.05, 0.55, 0.13, CEILING_SENSOR_NOTE],
      ['玄关筒灯', 'downlight', 0.406, 0.155, 0.325, 0.245, '图中顶面发光筒灯位置。'],
      ['换鞋区灯带', 'light-strip', 0.549, 0.803, 0.418, 0.87, '图中悬浮换鞋凳下沿的照明灯带。'],
    ],
  ),
  buildScene(
    'living-lighting',
    '02-living-lighting.jpg',
    '客厅灯光',
    ['living'],
    ['会客', '回家', '灯光分层'],
    [
      ['客厅筒灯', 'downlight', 0.462, 0.053, 0.355, 0.122, '图中客厅顶面发光筒灯。'],
      ['氛围灯带', 'light-strip', 0.79, 0.08, 0.79, 0.181, '图中吊顶边缘的连续灯带。'],
      [
        '客厅中控屏',
        'touch-panel',
        0.905,
        0.418,
        0.885,
        0.298,
        '图中电视右侧墙上的独立黑色小屏，未指定产品型号。',
      ],
      [
        '灯光开关',
        'switch-3',
        0.908,
        0.504,
        0.906,
        0.628,
        '图中中控屏下方的三键墙壁开关。',
        SWITCH_TYPES,
      ],
      [
        '窗帘电轨位',
        'curtain-track',
        0.525,
        0.235,
        0.568,
        0.37,
        '窗帘顶部隐蔽轨道区域；电机与轨道型号未展示，以真实选型为准。',
      ],
    ],
  ),
  buildScene(
    'dining-gathering',
    '03-dining-gathering.jpg',
    '餐厅会客',
    ['dining'],
    ['会客', '用餐', '窗帘与灯光'],
    [
      ['餐桌吊灯', 'pendant-light', 0.464, 0.319, 0.46, 0.193, '图中餐桌上方的线性吊灯。'],
      [
        '窗帘电轨位',
        'curtain-track',
        0.776,
        0.139,
        0.675,
        0.104,
        '窗帘上沿的隐蔽轨道区域；不据画面断言电机产品型号。',
      ],
      [
        '餐厅场景面板',
        'switch-2',
        0.945,
        0.48,
        0.91,
        0.361,
        '图中靠窗右侧墙面的双键开关。',
        SWITCH_TYPES,
      ],
      ['餐边柜灯带', 'light-strip', 0.3, 0.42, 0.28, 0.31, '图中餐边柜开放层板下的连续灯带。'],
      ['餐厅筒灯', 'downlight', 0.717, 0.105, 0.836, 0.075, '图中餐厅顶面可见筒灯。'],
    ],
  ),
  buildScene(
    'kitchen-safety',
    '04-kitchen-safety.jpg',
    '厨房安全',
    ['kitchen'],
    ['厨房照明', '水浸提醒', '安全监测'],
    [
      [
        '厨房灯光开关',
        'switch-2',
        0.187,
        0.479,
        0.185,
        0.363,
        '图中厨房入口墙面的双键开关。',
        SWITCH_TYPES,
      ],
      ['顶面传感器位', 'motion-sensor', 0.547, 0.034, 0.619, 0.118, CEILING_SENSOR_NOTE],
      ['厨房筒灯', 'downlight', 0.368, 0.084, 0.286, 0.09, '图中厨房入口上方可见筒灯。'],
      [
        '操作台灯带',
        'light-strip',
        0.603,
        0.44,
        0.552,
        0.354,
        '图中吊柜下沿连续照明，照亮操作台。',
      ],
      [
        '水浸监测区域',
        'water-sensor',
        0.415,
        0.903,
        0.425,
        0.803,
        '水槽下柜及近地面监测区域。该点为安装区域示意，画面未展示水浸传感器，不代表精确施工位置；实际位置需现场复核。',
      ],
    ],
  ),
  buildScene(
    'bedroom-sleep',
    '05-bedroom-sleep.jpg',
    '卧室睡眠',
    ['bedroom'],
    ['睡眠', '晨起', '床边控制'],
    [
      [
        '窗帘电轨位',
        'curtain-track',
        0.455,
        0.229,
        0.367,
        0.35,
        '图中落地帘顶部的隐蔽轨道区域，电机未展示。',
      ],
      [
        '床边场景面板',
        'switch-2',
        0.923,
        0.569,
        0.917,
        0.46,
        '图中右侧床头墙面的双键控制面板，场景功能以客户配置为准。',
        SWITCH_TYPES,
      ],
      ['床头阅读灯', 'wall-light', 0.868, 0.416, 0.779, 0.35, '图中右侧独立阅读壁灯。'],
      ['床头氛围灯带', 'light-strip', 0.691, 0.52, 0.65, 0.411, '图中床头软包背后可见的连续光带。'],
      ['顶面传感器位', 'motion-sensor', 0.669, 0.043, 0.613, 0.127, CEILING_SENSOR_NOTE],
    ],
  ),
  buildScene(
    'kids-room',
    '06-kids-room.jpg',
    '儿童房',
    ['kids'],
    ['阅读', '睡眠', '窗帘控制'],
    [
      [
        '房间灯光开关',
        'switch-2',
        0.11,
        0.462,
        0.115,
        0.345,
        '图中进门侧墙面的双键灯光开关。',
        SWITCH_TYPES,
      ],
      [
        '阅读照明位',
        'other-light',
        0.689,
        0.47,
        0.741,
        0.365,
        '图中书桌台灯位置，智能控制或调光能力需按实际灯具配置确认。',
      ],
      [
        '窗帘电轨位',
        'curtain-track',
        0.674,
        0.191,
        0.72,
        0.113,
        '图中窗帘上方轨道区域，电机未展示。',
      ],
      ['顶面传感器位', 'motion-sensor', 0.609, 0.05, 0.56, 0.112, CEILING_SENSOR_NOTE],
      ['房间筒灯', 'downlight', 0.535, 0.15, 0.469, 0.23, '图中床与书桌之间上方的发光筒灯。'],
    ],
  ),
  buildScene(
    'bathroom-care',
    '07-bathroom-care.jpg',
    '卫浴关怀',
    ['bathroom'],
    ['感应照明', '水浸提醒', '夜间低亮'],
    [
      [
        '卫浴灯光开关',
        'switch-2',
        0.142,
        0.479,
        0.14,
        0.365,
        '图中门边石材墙上的双键开关；非湿区设备安装指引。',
        SWITCH_TYPES,
      ],
      ['镜前照明灯带', 'light-strip', 0.383, 0.24, 0.35, 0.305, '图中镜面顶部边缘的连续照明。'],
      ['顶面传感器位', 'motion-sensor', 0.561, 0.045, 0.653, 0.123, CEILING_SENSOR_NOTE],
      [
        '水浸监测区域',
        'water-sensor',
        0.535,
        0.867,
        0.536,
        0.752,
        '浴室柜下方近地面的监测区域。该点为安装区域示意，画面未展示水浸传感器，不代表精确施工位置；实际位置需现场复核。',
      ],
      ['卫浴筒灯', 'downlight', 0.446, 0.127, 0.42, 0.076, '图中干区顶面发光筒灯。'],
    ],
  ),
  buildScene(
    'balcony-laundry',
    '08-balcony-laundry.jpg',
    '阳台洗衣',
    ['balcony', 'utility'],
    ['水浸提醒', '阳台照明', '家务'],
    [
      [
        '晾衣设备预留位',
        'other',
        0.524,
        0.07,
        0.52,
        0.228,
        '图中顶面晾衣架区域；电动晾衣机选型和供电需按客户实际配置确认。',
      ],
      [
        '阳台灯光开关',
        'switch-2',
        0.792,
        0.48,
        0.802,
        0.377,
        '图中洗衣区右侧墙面双键开关。',
        SWITCH_TYPES,
      ],
      [
        '洗衣区插座',
        'socket',
        0.794,
        0.768,
        0.814,
        0.65,
        '图中右侧墙面可见插座；电气条件以现场复核为准。',
      ],
      [
        '水浸监测区域',
        'water-sensor',
        0.675,
        0.884,
        0.594,
        0.914,
        '水槽下柜前近地漏区域。该点为安装区域示意，画面未展示水浸传感器，不代表精确施工位置；实际位置需现场复核。',
      ],
      ['阳台筒灯', 'downlight', 0.542, 0.167, 0.652, 0.213, '图中洗衣区顶面发光筒灯。'],
    ],
  ),
  buildScene(
    'study-focus',
    '09-study-focus.jpg',
    '书房专注',
    ['study'],
    ['专注', '阅读', '语音控制'],
    [
      [
        '书房场景面板',
        'touch-panel',
        0.091,
        0.447,
        0.157,
        0.345,
        '图中门边蓝灰墙面上的小型控制面板，未指定型号。',
      ],
      [
        '智能音箱位',
        'speaker',
        0.6,
        0.588,
        0.653,
        0.497,
        '图中桌面右侧的小型音箱示意，产品型号以真实清单为准。',
      ],
      [
        '阅读照明位',
        'other-light',
        0.576,
        0.431,
        0.546,
        0.331,
        '图中桌面阅读台灯；智能控制能力以实际灯具配置为准。',
      ],
      [
        '窗帘电轨位',
        'curtain-track',
        0.682,
        0.148,
        0.763,
        0.24,
        '图中窗帘顶部轨道区域，电机未展示。',
      ],
      ['顶面传感器位', 'motion-sensor', 0.596, 0.045, 0.545, 0.113, CEILING_SENSOR_NOTE],
      ['书柜氛围灯带', 'light-strip', 0.272, 0.315, 0.429, 0.26, '图中木质书柜层板下方连续照明。'],
    ],
  ),
  buildScene(
    'corridor-night',
    '10-corridor-night.jpg',
    '走廊起夜',
    ['corridor', 'stairs'],
    ['起夜', '人来灯亮', '网络与摄像头'],
    [
      [
        '顶面感应位',
        'motion-sensor',
        0.5,
        0.097,
        0.465,
        0.194,
        '图中顶面圆形透镜小件所在的感应位置示意，实际型号以项目配置为准。',
      ],
      [
        '无线 AP',
        'ceiling-ap',
        0.69,
        0.119,
        0.7,
        0.22,
        '图中顶面独立圆角矩形无线设备示意，未指定型号。',
        AP_TYPES,
        true,
      ],
      [
        '走廊摄像头',
        'camera',
        0.762,
        0.408,
        0.853,
        0.354,
        '图中远端门洞上方可见带镜头的摄像头示意。',
      ],
      [
        '起夜低位灯',
        'wall-light',
        0.803,
        0.773,
        0.866,
        0.68,
        '图中右侧墙脚低位灯，不代表施工安装高度。',
      ],
      ['楼梯照明灯带', 'light-strip', 0.192, 0.814, 0.296, 0.682, '图中楼梯踏步下沿连续光带。'],
      ['走廊筒灯', 'downlight', 0.331, 0.089, 0.256, 0.166, '图中走廊顶面发光筒灯。'],
    ],
  ),
]

export const sceneVisualByKey = (key: string) =>
  SCENE_VISUALS.find((visual) => visual.key === key) ?? null
export const sceneVisualForRoom = (roomType: string) =>
  SCENE_VISUALS.find((visual) => visual.roomTypes.includes(roomType)) ?? null

/** 全屋场景采用明确的代表空间；房间场景仍以实际房间类型优先。 */
const SCENE_VISUAL_KEYS: Record<string, string> = {
  回家模式: 'entry-arrival',
  离家模式: 'entry-arrival',
  会客模式: 'living-lighting',
  观影模式: 'living-lighting',
  起夜模式: 'corridor-night',
  睡眠模式: 'bedroom-sleep',
  厨房安全: 'kitchen-safety',
  卫生间防水: 'bathroom-care',
  老人看护: 'bedroom-sleep',
  安防报警: 'entry-arrival',
  '全屋 WiFi': 'corridor-night',
  家庭传声: 'study-focus',
}

export function sceneVisualForScene(name: string, roomType?: string) {
  const byName = sceneVisualByKey(SCENE_VISUAL_KEYS[name] ?? '')
  if (byName && (!roomType || !byName.roomTypes.length || byName.roomTypes.includes(roomType))) {
    return byName
  }
  return (roomType ? sceneVisualForRoom(roomType) : null) ?? byName
}

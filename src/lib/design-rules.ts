import { deviceTypeOf } from './device-types'

/**
 * AI 点位设计规范（识别户型图、导入点位、AI 助手布点共用）。
 *
 * 1. 原图已有的开关、插座、灯具符号 100% 忠实保留（source 标为 "drawing"）；
 * 2. 纯户型图或原图缺失时，默认允许视觉模型完整规划开关（switch-1/2/3/4）、灯具
 *    （downlight/spotlight/ceiling-light/pendant-light/light-strip/track-light/wall-light/panel-light）
 *    以及全屋 WiFi、窗帘电轨、网关、中控屏、VRF 控制器、传感器、音箱、摄像头（source 标为 "design"）；
 *    插座（socket）仍仅照图识别，不凭空生成。
 * 3. 空间与数量规范：
 *    - 开关必须贴各房间真实门洞锁侧墙面，禁止落在门弧正中、墙芯、衣柜内、半空、沙发缝或推拉门玻璃上；
 *    - 灯具居中或沿墙吊顶排布（灯带贴墙/背景墙轮廓）；
 *    - 中控屏 touch-panel 仅放玄关、客厅或走廊主入口墙面，严禁落卫生间，且需有开关点位配套；
 *    - VRF 控制器每层只放 1 个，放在客厅；
 *    - 智能音箱与中控屏每个区域只放其中一种、且只放 1 个，不共存；
 *    - 智能音箱一般只考虑客厅和书房；
 *    - 摄像头一般只放 2 个：客厅 1 个、入户门口 1 个。
 */
export const DRAWING_ONLY_CATEGORIES = new Set(['socket'])

export const AUTO_DESIGN_TYPES = [
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'light-strip',
  'track-light',
  'wall-light',
  'panel-light',
  'ap-node',
  'network-panel',
  'curtain-track',
  'gateway',
  'vrf-controller',
  'motion-sensor',
  'speaker',
  'camera',
] as const

/** 中控屏对照开关点位布置：同一张图纸上（已有或同批规划）没有开关点位时不加入设计 */
export const NEEDS_SWITCH_TYPES = new Set(['touch-panel'])

/** 智能音箱一般只放在这些区域类型（客厅、书房） */
export const SPEAKER_AREA_TYPES = new Set(['living', 'study'])
export const isSpeakerArea = (areaType: string | null | undefined, name = '') =>
  SPEAKER_AREA_TYPES.has(areaType ?? '') || /客厅|起居|书房/.test(name)

/** 该设备类型是否只能照图识别（不能由 AI 凭空设计） */
export const isDrawingOnlyType = (deviceType: string) =>
  DRAWING_ONLY_CATEGORIES.has(deviceTypeOf(deviceType)?.category ?? '')

export const DESIGN_RULE_TEXT =
  '原图已有开关、插座、灯具点位符号时 100% 忠实保留（source 标为 "drawing"）；纯户型图或原图缺失时，默认允许视觉模型补齐开关（switch-1/2/3/4）、灯具（downlight/spotlight/ceiling-light/pendant-light/light-strip/track-light/wall-light/panel-light）以及弱电智能设备（ap-node、network-panel、curtain-track、gateway、vrf-controller、motion-sensor、speaker、camera，source 标为 "design"）；插座仍仅照图识别，不凭空生成。' +
  '位置规范：开关紧贴各房间真实门洞锁侧（把手侧）实墙内侧，严禁落门弧正中、墙芯、衣柜内、半空、沙发缝或阳台推拉门玻璃上；灯具居中或沿墙吊顶排布；中控屏 touch-panel 仅放玄关、客厅或走廊主入口墙面，严禁落卫生间，且需有开关点位配套。' +
  '数量规范：VRF 控制器每层只放 1 个且放在客厅；智能音箱与中控屏每个区域只放其中一种、只放 1 个，不能共存；智能音箱一般只放客厅和书房；摄像头一般只放 2 个——客厅 1 个、入户门口 1 个。'

/** 每层 VRF 控制器上限 */
export const VRF_PER_FLOOR = 1
/** 每层摄像头上限（客厅 + 入户门口） */
export const CAMERA_PER_FLOOR = 2
/** 同一区域内互斥、只放一个的设备 */
export const ONE_PER_AREA_TYPES = new Set(['speaker', 'touch-panel'])

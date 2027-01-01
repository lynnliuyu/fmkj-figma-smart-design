/**
 * 仓内 13 张高定现代智能家居实景图统一索引与真数据匹配器（Issue #892）：
 * - 全部来自 `public/proposal/scenes/*.jpg`（82–234KB 同源静态图，PDF/打印 100% 内嵌不跨域）；
 * - 严格依据本屋/本页/本房间实有 `deviceType` 选择图片与撰写图注，绝不虚构未配置设备。
 */
import type { AreaType } from '@/lib/area-types'
import { resolveRoomType } from '@/components/room-icon-badge'

import type { OwnerDeckPoint, OwnerSubsystemKey } from './model'

export const PROPOSAL_SCENES = {
  entry: '/proposal/scenes/01-entry-arrival.jpg',
  livingDay: '/proposal/scenes/02-living-lighting.jpg',
  dining: '/proposal/scenes/03-dining-gathering.jpg',
  kitchen: '/proposal/scenes/04-kitchen-safety.jpg',
  bedroom: '/proposal/scenes/05-bedroom-sleep.jpg',
  kids: '/proposal/scenes/06-kids-room.jpg',
  bathroom: '/proposal/scenes/07-bathroom-care.jpg',
  balcony: '/proposal/scenes/08-balcony-laundry.jpg',
  study: '/proposal/scenes/09-study-focus.jpg',
  corridor: '/proposal/scenes/10-corridor-night.jpg',
  movieNight: '/proposal/scenes/11-movie-night.jpg',
  bedroomNight: '/proposal/scenes/12-bedroom-night.jpg',
  corridorNight: '/proposal/scenes/13-corridor-night.jpg',
} as const

export type ScenePhotoCard = {
  src: string
  alt: string
  badge: string
  caption: string
}

const hasType = (points: readonly OwnerDeckPoint[], ...types: string[]): boolean => {
  const set = new Set(types)
  return points.some((p) => set.has(p.deviceType))
}

const countType = (points: readonly OwnerDeckPoint[], ...types: string[]): number => {
  const set = new Set(types)
  return points.filter((p) => set.has(p.deviceType)).length
}

const MAIN_LIGHT_TYPES = [
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'track-light',
  'wall-light',
  'panel-light',
  'other-light',
]
const SWITCH_TYPES = ['switch-1', 'switch-2', 'switch-3', 'switch-4']
const NET_TYPES = ['ac-router', 'ap-node', 'ceiling-ap', 'network-panel']

/** P01 杂志级封面右侧实景大图 */
export function pickCoverHeroPhoto(allPoints: readonly OwnerDeckPoint[]): ScenePhotoCard {
  const hasLight = hasType(allPoints, ...MAIN_LIGHT_TYPES, 'light-strip')
  const hasCurtain = hasType(allPoints, 'curtain-track')
  const hasPanel = hasType(allPoints, 'touch-panel')
  const parts: string[] = [hasLight ? '柔和灯光氛围' : '居家空间氛围参考']
  if (hasCurtain) parts.push('电动窗帘')
  if (hasPanel) parts.push('墙面中控')
  return {
    src: PROPOSAL_SCENES.livingDay,
    alt: hasLight ? '现代客厅灯光与居家实景氛围示意' : '现代客厅居家实景氛围参考',
    badge: '实景氛围示意',
    caption: parts.join(' · '),
  }
}

/** P02 全屋总图右上归家印象实景图 */
export function pickOverviewEntryPhoto(sheetPoints: readonly OwnerDeckPoint[]): ScenePhotoCard {
  const hasLock = hasType(sheetPoints, 'smart-lock')
  const hasStrip = hasType(sheetPoints, 'light-strip')
  const hasMotion = hasType(sheetPoints, 'motion-sensor')
  const parts: string[] = []
  if (hasLock) parts.push('智能门锁开启迎宾')
  if (hasStrip) parts.push('玄关与鞋柜柔和灯带')
  if (hasMotion) parts.push('有人即亮感应动线')
  const altParts = ['玄关归家动线实景参考']
  if (hasLock) altParts.push('智能门锁')
  if (hasStrip) altParts.push('灯带氛围')
  return {
    src: PROPOSAL_SCENES.entry,
    alt: altParts.join('：'),
    badge: '归家印象示意',
    caption: parts.length > 0 ? parts.join(' · ') : '玄关照明与日常归家动线质感参考',
  }
}

/** 动态 2D 系统专图页右上角实景素材（严格按本页实有设备挑选 1–2 张，绝不虚构） */
export function pickSubsystemPhotos(
  key: OwnerSubsystemKey,
  sheetPoints: readonly OwnerDeckPoint[],
  allPoints: readonly OwnerDeckPoint[],
): ScenePhotoCard[] {
  const hasCurtain = hasType(allPoints, 'curtain-track')
  const hasStrip = hasType(sheetPoints, 'light-strip')
  const hasNet = hasType(sheetPoints, ...NET_TYPES)
  const hasRealCamera = hasType(sheetPoints, 'camera')
  const hasLock = hasType(sheetPoints, 'smart-lock')
  const hasSmoke = hasType(sheetPoints, 'smoke-sensor')
  const hasWater = hasType(sheetPoints, 'water-sensor')
  const hasMotion = hasType(sheetPoints, 'motion-sensor')
  const hasSheetCurtain = hasType(sheetPoints, 'curtain-track')
  const hasPanel = hasType(sheetPoints, 'touch-panel')
  const hasSpeaker = hasType(sheetPoints, 'speaker')
  const hasVrf = hasType(sheetPoints, 'vrf-controller')

  if (key === 'switch-lighting') {
    const nightCaption = hasCurtain
      ? hasStrip
        ? '主灯退场 · 氛围灯带与窗帘合拢'
        : '观影柔光 · 电动窗帘同步合拢'
      : hasStrip
        ? '观影模式 · 主灯退场仅留暖色灯带'
        : '夜间柔光 · 降低刺眼主光保留暖氛围'
    return [
      {
        src: PROPOSAL_SCENES.livingDay,
        alt: '客厅日常明亮通透灯光效果',
        badge: '日常模式',
        caption: hasStrip ? '明亮通透 · 筒射灯与灯带均匀补光' : '日常起居 · 光线通透均匀',
      },
      {
        src: PROPOSAL_SCENES.movieNight,
        alt: '客厅观影模式暖光氛围效果',
        badge: '观影 / 夜间',
        caption: nightCaption,
      },
    ]
  }

  if (key === 'wifi-security') {
    let caption = '过道实景安装参考'
    let alt = '走廊公共动线安装实景参考'
    if (hasNet && hasRealCamera) {
      caption = '吸顶 AP 隐形融入吊顶，配合看护视角'
      alt = '走廊吸顶 AP 与摄像机安装实景示意'
    } else if (hasNet && !hasRealCamera) {
      caption = '吸顶 AP 隐形融入吊顶（本方案未配摄像机）'
      alt = '走廊吸顶 AP 隐形安装实景参考'
    } else if (!hasNet && hasRealCamera) {
      caption = '公共动线看护安装视角示意'
      alt = '走廊摄像机看护视角实景参考'
    }
    return [
      {
        src: PROPOSAL_SCENES.corridor,
        alt,
        badge:
          hasNet && hasRealCamera ? '隐形组网与看护' : hasNet ? '吸顶 AP 隐形参考' : '安防看护视角',
        caption,
      },
    ]
  }

  if (key === 'sensor-lock-curtain') {
    const cards: ScenePhotoCard[] = []
    if (hasLock) {
      cards.push({
        src: PROPOSAL_SCENES.entry,
        alt: '入户智能门锁与玄关迎宾动线',
        badge: '入户与迎宾',
        caption: hasMotion ? '门锁联动迎宾亮灯，离家一键布防' : '门锁安心防护，出门不用带钥匙',
      })
    }
    if (hasSmoke || hasWater) {
      const kitchenSafety = [hasSmoke ? '烟雾预警' : '', hasWater ? '渗漏监测' : '']
        .filter(Boolean)
        .join('与')
      const hasBathSafety = sheetPoints.some(
        (p) =>
          (p.deviceType === 'water-sensor' || p.deviceType === 'motion-sensor') &&
          resolveRoomType(p.room ?? '') === 'bathroom',
      )
      if (hasSmoke || !hasBathSafety) {
        cards.push({
          src: PROPOSAL_SCENES.kitchen,
          alt: `厨房${kitchenSafety}实景参考`,
          badge: '厨房安全',
          caption: `${kitchenSafety}实时盯防，异常秒推手机`,
        })
      } else {
        cards.push({
          src: PROPOSAL_SCENES.bathroom,
          alt: `卫浴${kitchenSafety}实景参考`,
          badge: '卫浴守护',
          caption: `${kitchenSafety}与防滑夜灯联动，住得更安心`,
        })
      }
    }
    if (hasSheetCurtain && cards.length < 2) {
      cards.push({
        src: PROPOSAL_SCENES.bedroom,
        alt: '卧室电动窗帘开合实景参考',
        badge: '电动窗帘',
        caption: '晨起柔和拉开迎光，夜晚静音合拢',
      })
    }
    if (cards.length === 0) {
      cards.push({
        src: hasMotion ? PROPOSAL_SCENES.corridorNight : PROPOSAL_SCENES.bedroomNight,
        alt: '夜间动线微光感应实景参考',
        badge: '夜间感应',
        caption: hasMotion ? '起夜轻柔微光自动点亮，离开后静默熄灭' : '柔和低位光环境参考',
      })
    }
    return cards.slice(0, 2)
  }

  // gateway-climate-other
  const hubParts: string[] = []
  if (hasPanel) hubParts.push('墙面中控屏')
  if (hasSpeaker) hubParts.push('语音音箱')
  if (hasVrf) hubParts.push('空调预控温')
  if (hubParts.length === 0) hubParts.push('本地中枢稳控全屋')
  const hubAlt =
    hubParts.length > 0 && (hasPanel || hasSpeaker || hasVrf)
      ? `书房实景参考：${hubParts.join('与')}`
      : '书房居家与本地中枢稳控实景参考'
  return [
    {
      src: PROPOSAL_SCENES.study,
      alt: hubAlt,
      badge: hasPanel || hasSpeaker || hasVrf ? '全屋中枢与交互' : '全屋本地中枢',
      caption: hubParts.join(' · '),
    },
  ]
}

/** 动态 2D 系统专图右下「为什么这么配 · 住起来多省心」大白话解读（100% 真设备派生） */
export function buildSubsystemStoryBullets(
  key: OwnerSubsystemKey,
  sheetPoints: readonly OwnerDeckPoint[],
  allPoints: readonly OwnerDeckPoint[],
): string[] {
  const bullets: string[] = []
  const hasMain = hasType(sheetPoints, ...MAIN_LIGHT_TYPES)
  const hasStrip = hasType(sheetPoints, 'light-strip')
  const hasSwitch = hasType(sheetPoints, ...SWITCH_TYPES)
  const hasMultiSwitch = hasType(sheetPoints, 'switch-3', 'switch-4')
  const hasCurtainAll = hasType(allPoints, 'curtain-track')
  const hasMotionAll = hasType(allPoints, 'motion-sensor')
  const hasSpeakerAll = hasType(allPoints, 'speaker')
  const hasAp = hasType(sheetPoints, 'ceiling-ap', 'ap-node')
  const hasNetPanel = hasType(sheetPoints, 'network-panel')
  const hasRouter = hasType(sheetPoints, 'ac-router')
  const hasRealCamera = hasType(sheetPoints, 'camera')
  const hasDoorbell = hasType(sheetPoints, 'doorbell')
  const hasLock = hasType(sheetPoints, 'smart-lock')
  const hasMotion = hasType(sheetPoints, 'motion-sensor')
  const hasWater = hasType(sheetPoints, 'water-sensor')
  const hasSmoke = hasType(sheetPoints, 'smoke-sensor')
  const hasContact = hasType(sheetPoints, 'contact-sensor')
  const hasCurtain = hasType(sheetPoints, 'curtain-track')
  const hasGateway = hasType(sheetPoints, 'gateway')
  const hasPanel = hasType(sheetPoints, 'touch-panel')
  const hasSpeaker = hasType(sheetPoints, 'speaker')
  const hasVrf = hasType(sheetPoints, 'vrf-controller')

  if (key === 'switch-lighting') {
    if (hasMain && hasStrip) {
      bullets.push('主灯负责明亮通透，灯带负责柔和氛围——白天干活不费眼，晚上看片或睡前不刺眼。')
    } else if (hasMain) {
      bullets.push('按生活区合理分区布光，把亮度留在真正需要的位置，告别一开灯全屋晃眼。')
    }
    if (hasSwitch) {
      bullets.push(
        hasMultiSwitch
          ? '门厅与床头改用多键智能开关，保留熟悉的实体按键手感，还能一键全关或切场景，免跑腿关灯。'
          : '墙壁开关保留长辈最熟悉的物理按压体验，习惯按墙就按墙，不用强制掏手机。',
      )
    }
    if (hasCurtainAll || hasMotionAll) {
      const extras = [
        hasCurtainAll ? '联动窗帘观影自动合拢' : '',
        hasMotionAll ? '深夜起夜感应柔和微光' : '',
      ]
        .filter(Boolean)
        .join('、')
      bullets.push(`与本屋已配设备打通：${extras}，日常少按几十次开关。`)
    }
    if (bullets.length === 0) {
      bullets.push('已按实有灯具与灯带点位完成布局，白天自然通透、夜晚柔光不刺眼。')
    }
    return bullets.slice(0, 3)
  }

  if (key === 'wifi-security') {
    if (hasAp || hasRouter || hasNetPanel) {
      const apCount = countType(sheetPoints, 'ceiling-ap', 'ap-node')
      bullets.push(
        apCount >= 2
          ? `${apCount} 台 AP 按承重墙体分点覆盖，端着手机从客厅走到卧室视频会议无缝漫游不卡顿。`
          : '网线与 AP 预留在居室中心动线，比把路由器塞弱电箱信号更稳、穿墙衰减更小。',
      )
      bullets.push('全屋灯光、传感与中枢同走局域网，刷剧、打游戏与智能响应互不抢宽带。')
    }
    if (hasRealCamera) {
      bullets.push('摄像机只盯关键动线与出入口，支持异常提醒与居家隐私遮挡，出门放心、在家安心。')
    }
    return bullets.slice(0, 3)
  }

  if (key === 'sensor-lock-curtain') {
    if (hasLock || hasDoorbell || hasContact) {
      const parts = [
        hasLock ? '门锁反锁/开启自动识别回家与离家' : '',
        hasDoorbell ? '门前访客动态及时推送' : '',
        hasContact ? '门窗未关严及时提醒' : '',
      ]
        .filter(Boolean)
        .join('，')
      bullets.push(`守护从入户开始：${parts}。`)
    }
    if (hasMotion) {
      bullets.push('人体存在传感器感应微动，卫生间、玄关与起夜通道有人就亮、久留不误关。')
    }
    if (hasWater || hasSmoke) {
      const items = [hasWater ? '厨卫渗漏' : '', hasSmoke ? '厨房异常浓烟' : '']
        .filter(Boolean)
        .join('与')
      bullets.push(`贴地与顶面全天值守${items}，上班出差不在家也能第一时间收到手机告警。`)
    }
    if (hasCurtain) {
      bullets.push(
        hasSpeakerAll
          ? '电动窗帘按日出日落或语音静音开合，观影自动合拢、晨起用自然光叫醒。'
          : '电动窗帘按日出日落自动开合，不用每天走到窗边手动扯纱拉布。',
      )
    }
    if (bullets.length === 0) {
      bullets.push('已按本屋实有传感与守护设备完成点位分布，实时掌握居家状态更安心。')
    }
    return bullets.slice(0, 3)
  }

  // gateway-climate-other
  if (hasGateway) {
    bullets.push('本地中枢网线直插主路由，即便偶尔宽带断网，屋内的开关与感应联动依然稳健执行。')
  }
  if (hasPanel) {
    bullets.push('墙面中控屏装在日常动线黄金视线高度，一屏看清房间状态，老人小孩一点就能切模式。')
  }
  if (hasSpeaker) {
    bullets.push('做饭端菜或抱着孩子腾不出手时，随口一句语音就能开关灯具与常用场景。')
  }
  if (hasVrf) {
    bullets.push('中央空调接入统一控制，支持到家前提前预冷预热、出门一键调入节能模式。')
  }
  if (bullets.length === 0) {
    bullets.push('已按实有拓展设备预留独立位置与供电条件，后期按家庭需求灵活扩展。')
  }
  return bullets.slice(0, 3)
}

/** 极简一句水电/安装预留关键提醒（按本页实有设备动态生成，不啰嗦） */
export function buildSubsystemCompactTip(
  key: OwnerSubsystemKey,
  sheetPoints: readonly OwnerDeckPoint[],
): string {
  if (key === 'switch-lighting') {
    const hasSwitch = hasType(sheetPoints, ...SWITCH_TYPES)
    const hasStrip = hasType(sheetPoints, 'light-strip')
    if (hasSwitch && hasStrip) {
      return '开关底盒统一引零线并选净深 ≥50mm 86 深盒；灯带变压器提前预留隐藏检修口。'
    }
    if (hasSwitch) return '所有开关底盒务必引零火线并选净深 ≥50mm 86 深盒，取消物理双控改无线联动。'
    return '提前与木工核对灯具开孔尺寸与供电回路，保证收边利落。'
  }
  if (key === 'wifi-security') {
    const hasNet = hasType(sheetPoints, ...NET_TYPES)
    const hasRealCamera = hasType(sheetPoints, 'camera')
    if (hasNet && hasRealCamera) {
      return 'AP 点位各放独立 CAT6A 网线回弱电箱；摄像机位置确认供电/PoE 走线与无遮挡视野。'
    }
    if (hasNet) return '每个 AP 点位单独直放 CAT6A 超六类网线回弱电箱，箱体预留散热与五孔供电。'
    return '确认摄像机安装高度与电源/网线位置，避开强逆光与遮挡物。'
  }
  if (key === 'sensor-lock-curtain') {
    const parts: string[] = []
    if (hasType(sheetPoints, 'curtain-track')) parts.push('窗帘盒留足单轨≥15/双轨≥20cm 宽并备电源')
    if (hasType(sheetPoints, 'motion-sensor')) parts.push('存在感应避开空调直吹')
    if (hasType(sheetPoints, 'water-sensor')) parts.push('水浸贴地安装')
    if (hasType(sheetPoints, 'smoke-sensor')) parts.push('烟感距风口≥50cm')
    return parts.length > 0 ? `${parts.join('；')}。` : '安装前核对门体厚度与传感避障位置。'
  }
  const parts: string[] = []
  if (hasType(sheetPoints, 'gateway')) parts.push('有线网关直连主路由 LAN 口')
  if (hasType(sheetPoints, 'touch-panel')) parts.push('中控屏距地 1.3–1.4m 用 ≥55mm 深底盒')
  if (hasType(sheetPoints, 'vrf-controller')) parts.push('提前与暖通核对空调协议与供电总线')
  return parts.length > 0 ? `${parts.join('；')}。` : '提前与工长核对本区拓展设备供电位置。'
}

/** 空间实景卡片专属高清照片映射（同页出现第二间卧室/过道时自动切换夜景图避免撞图） */
export function pickRoomScenePhoto(
  roomName: string,
  areaType: AreaType,
  usedSrcOnPage: Set<string>,
): string {
  const resolved = resolveRoomType(roomName)
  const effective: AreaType = areaType && areaType !== 'other' ? areaType : resolved

  const tryPick = (primary: string, fallback?: string): string => {
    if (!usedSrcOnPage.has(primary)) {
      usedSrcOnPage.add(primary)
      return primary
    }
    if (fallback && !usedSrcOnPage.has(fallback)) {
      usedSrcOnPage.add(fallback)
      return fallback
    }
    return primary
  }

  if (effective === 'entrance' || effective === 'porch') {
    return tryPick(PROPOSAL_SCENES.entry, PROPOSAL_SCENES.corridor)
  }
  if (effective === 'theater') {
    return tryPick(PROPOSAL_SCENES.movieNight, PROPOSAL_SCENES.livingDay)
  }
  if (effective === 'living') {
    return tryPick(PROPOSAL_SCENES.livingDay, PROPOSAL_SCENES.movieNight)
  }
  if (effective === 'dining') {
    return tryPick(PROPOSAL_SCENES.dining, PROPOSAL_SCENES.livingDay)
  }
  if (effective === 'kitchen') {
    return tryPick(PROPOSAL_SCENES.kitchen)
  }
  if (effective === 'kids') {
    return tryPick(PROPOSAL_SCENES.kids, PROPOSAL_SCENES.bedroom)
  }
  if (effective === 'bedroom') {
    if (roomName.includes('南次') || roomName.includes('南卧')) {
      return tryPick(PROPOSAL_SCENES.kids, PROPOSAL_SCENES.bedroomNight)
    }
    if (roomName.includes('次') || roomName.includes('客卧')) {
      return tryPick(PROPOSAL_SCENES.bedroomNight, PROPOSAL_SCENES.kids)
    }
    return tryPick(PROPOSAL_SCENES.bedroom, PROPOSAL_SCENES.bedroomNight)
  }
  if (effective === 'study' || roomName.includes('多功能')) {
    return tryPick(PROPOSAL_SCENES.study, PROPOSAL_SCENES.livingDay)
  }
  if (effective === 'bathroom') {
    return tryPick(PROPOSAL_SCENES.bathroom)
  }
  if (effective === 'balcony' || effective === 'laundry' || effective === 'utility') {
    return tryPick(PROPOSAL_SCENES.balcony, PROPOSAL_SCENES.corridor)
  }
  if (effective === 'corridor' || effective === 'stairs') {
    return tryPick(PROPOSAL_SCENES.corridor, PROPOSAL_SCENES.corridorNight)
  }
  if (effective === 'closet' || roomName.includes('衣帽') || roomName.includes('鞋帽')) {
    return tryPick(PROPOSAL_SCENES.entry, PROPOSAL_SCENES.corridorNight)
  }
  if (effective === 'terrace' || roomName.includes('露台') || roomName.includes('庭院')) {
    return tryPick(PROPOSAL_SCENES.balcony, PROPOSAL_SCENES.livingDay)
  }
  if (
    effective === 'garage' ||
    roomName.includes('车库') ||
    roomName.includes('设备') ||
    roomName.includes('锅炉')
  ) {
    return tryPick(PROPOSAL_SCENES.corridorNight, PROPOSAL_SCENES.corridor)
  }
  return tryPick(PROPOSAL_SCENES.corridorNight, PROPOSAL_SCENES.study)
}

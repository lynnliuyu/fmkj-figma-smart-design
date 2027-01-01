/**
 * 纯业主极简真数据方案书模型（Issue #807）：
 * - 完全基于真实 `ProjectDocsData`（用户项目与 110㎡/180㎡ 示例项目 100% 同源）；
 * - 严格按「当前已勾选启用点位集合」动态派生 2D 分品类专图，没有某类设备绝不生成空页；
 * - 严格按实有设备类型动态生成本屋水电预留与安装提醒；
 * - 零假数据、零硬编码价格/型号、零顾问抬头与 B2B 话术、零敏感成本/联盟链接泄露。
 */
import { categoryOfType, DEVICE_TYPE_ORDER, deviceTypeOf } from '@/lib/device-types'
import type { AreaInfo, SheetInfo } from '@/lib/point-scene'
import type { ProjectDocsData } from '@/lib/project-docs'

import { buildDeck, codeRange, type DeckItem, type DeckModel, type DeckPoint } from '../deck/model'
import { OWNER_ANCHORS, ownerSubsystemAnchor } from './label-utils'
import {
  buildBudgetBuckets,
  buildDayMoments,
  buildDesignPrinciples,
  buildRoomStories,
  buildValuePillars,
  pickTopFourChecklist,
  resolveQuoteDocumentHref,
  type OwnerBudgetBucket,
  type OwnerDayMoment,
  type OwnerDesignPrinciple,
  type OwnerRoomStory,
  type OwnerValuePillar,
} from './story-model'

const DEVICE_TYPE_ORDER_INDEX = new Map<string, number>(DEVICE_TYPE_ORDER.map((t, i) => [t, i]))
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i
const SAME_ORIGIN_MEDIA_PREFIXES = ['/api/media/', '/media/', '/demo-', '/proposal/', '/brand/']

function configuredPublicOrigins(): Set<string> {
  const origins = new Set<string>()
  for (const raw of [process.env.PUBLIC_URL, process.env.NEXT_PUBLIC_SITE_URL]) {
    if (!raw) continue
    try {
      origins.add(new URL(raw).origin)
    } catch {
      // ignore invalid env value
    }
  }
  return origins
}

/**
 * 仅放行同源相对路径或安全 `data:image/*` 内联图，杜绝跨域外链在导出 PDF / Canvas 时造成污染或漏图。
 * 若服务端绝对地址指向本站配置的 PUBLIC_URL 或本机媒体路径，则自动规整为同源相对路径。
 */
export function safeOwnerProductImageUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/') && !/^\/[/\\]/.test(trimmed)) return trimmed
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return trimmed
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
      const isConfiguredOrigin = configuredPublicOrigins().has(parsed.origin)
      const isKnownMediaPath = SAME_ORIGIN_MEDIA_PREFIXES.some((prefix) =>
        parsed.pathname.startsWith(prefix),
      )
      if ((isLocalHost || isConfiguredOrigin) && isKnownMediaPath) {
        return `${parsed.pathname}${parsed.search}`
      }
    } catch {
      return null
    }
  }
  return null
}

function resolvePointProductImageUrl(
  point: DeckPoint,
  d: ProjectDocsData,
  deck: DeckModel,
): string | null {
  const candidateIds: string[] = []
  if (point.productId) candidateIds.push(point.productId)
  if (point.ref) {
    const itemPid = deck.itemOf.get(point.ref)?.productId
    if (itemPid && !candidateIds.includes(itemPid)) candidateIds.push(itemPid)
  }
  for (const pid of candidateIds) {
    const prod = d.productById.get(pid)
    if (!prod) continue
    if (prod.deviceType && prod.deviceType !== point.deviceType) continue
    const safeUrl = safeOwnerProductImageUrl(prod.image?.url)
    if (safeUrl) return safeUrl
  }
  return null
}

export type OwnerSubsystemKey =
  | 'switch-lighting'
  | 'wifi-security'
  | 'sensor-lock-curtain'
  | 'gateway-climate-other'

export type OwnerSubsystemDef = {
  key: OwnerSubsystemKey
  title: string
  shortTitle: string
  tag: string
  subtitle: string
  /** 静态默认说明（保留导出兼容；实际专图页面渲染 100% 使用按本页实有设备动态派生的 `sheet.tips`） */
  tips: readonly string[]
}

export const OWNER_SUBSYSTEM_DEFS: readonly OwnerSubsystemDef[] = [
  {
    key: 'switch-lighting',
    title: '开关与灯光 2D 专图',
    shortTitle: '开关与灯光',
    tag: 'SWITCHES & LIGHTING',
    subtitle: '灯具与灯控回路',
    tips: [],
  },
  {
    key: 'wifi-security',
    title: '全屋 Wi-Fi 与安防监控 2D 专图',
    shortTitle: 'Wi-Fi 与监控',
    tag: 'WI-FI & SECURITY',
    subtitle: 'AP 覆盖与看护视野',
    tips: [],
  },
  {
    key: 'sensor-lock-curtain',
    title: '传感与居家守护 2D 专图',
    shortTitle: '传感守护',
    tag: 'SENSING, LOCK & CURTAIN',
    subtitle: '传感器 · 门锁 · 窗帘',
    tips: [],
  },
  {
    key: 'gateway-climate-other',
    title: '中枢与拓展设备 2D 专图',
    shortTitle: '中枢与拓展',
    tag: 'HUB, CLIMATE & OTHERS',
    subtitle: '中枢与拓展点位',
    tips: [],
  },
] as const

const WIFI_SECURITY_TYPES = new Set([
  'ac-router',
  'ap-node',
  'ceiling-ap',
  'network-panel',
  'camera',
])

const SWITCH_LIGHTING_SLUGS = new Set(['switch', 'lighting'])
const SENSOR_LOCK_CURTAIN_SLUGS = new Set(['sensor', 'lock', 'curtain'])

export function classifyOwnerSubsystem(deviceType: string): OwnerSubsystemKey {
  if (WIFI_SECURITY_TYPES.has(deviceType)) return 'wifi-security'
  const slug = categoryOfType(deviceType)?.slug ?? ''
  if (SWITCH_LIGHTING_SLUGS.has(slug)) return 'switch-lighting'
  if (SENSOR_LOCK_CURTAIN_SLUGS.has(slug)) return 'sensor-lock-curtain'
  return 'gateway-climate-other'
}

export type OwnerDeckPoint = DeckPoint & {
  /** 同源安全的真实在售产品图片地址；无实图时为 null，渲染层回退矢量设备图标 */
  imageUrl: string | null
}

export type OwnerDeviceSummaryRow = {
  key: string
  deviceType: string
  typeName: string
  modelLabel: string
  brand: string | null
  imageUrl: string | null
  count: number
  unit: string
  codesLabel: string
  roomsLabel: string
  pending: boolean
  productId: string | null
  hasJdLink: boolean
  hasTaobaoUrl: boolean
  hasTaobaoTpwd: boolean
  ref: string | null
}

export type OwnerSubsystemRoomTypeCount = {
  deviceType: string
  typeName: string
  count: number
  codes: string[]
}

export type OwnerSubsystemRoomGroup = {
  roomName: string
  count: number
  types: OwnerSubsystemRoomTypeCount[]
  summaryLabel: string
  codesLabel: string
}

export type OwnerSubsystemSheet = {
  sheet: SheetInfo
  floorName: string
  areas: AreaInfo[]
  points: OwnerDeckPoint[]
  stats: { label: string; count: number }[]
  deviceRows: OwnerDeviceSummaryRow[]
  roomGroups: OwnerSubsystemRoomGroup[]
  deviceImageByType: Readonly<Record<string, string>>
  /** 100% 按本页实有 deviceType 动态派生的核心注意点（没配摄像头绝不提摄像头） */
  tips: string[]
}

export type OwnerSubsystemSection = OwnerSubsystemDef & {
  totalPoints: number
  points: OwnerDeckPoint[]
  sheets: OwnerSubsystemSheet[]
  unmappedPoints: OwnerDeckPoint[]
  unmappedRows: OwnerDeviceSummaryRow[]
}

export type OwnerOverviewSheet = {
  sheet: SheetInfo
  floorName: string
  areas: AreaInfo[]
  points: OwnerDeckPoint[]
  /** 完整单列清单（P02 新版 70%+ 大图 + 右侧全品类列表，绝不丢弃超 16 类） */
  rows: OwnerDeviceSummaryRow[]
  leftRows: OwnerDeviceSummaryRow[]
  rightRows: OwnerDeviceSummaryRow[]
  deviceImageByType: Readonly<Record<string, string>>
  roomCount: number
  typeCount: number
}

export type OwnerCategoryPill = {
  slug: string
  label: string
  color: string
  count: number
}

export type OwnerWiringReminder = {
  id: string
  phase: '水电阶段' | '木工阶段' | '安装复核'
  title: string
  detail: string
  matchedLabel: string
  critical: boolean
}

export type OwnerBudgetItemMeta = {
  imageUrl: string | null
  shortName: string | null
}

export type OwnerChapterJump = {
  id: string
  label: string
}

export type OwnerDeckModel = {
  deck: DeckModel
  projectName: string
  layoutSummary: string
  /** 真实生态标签（如 `米家生态`）；项目未指定平台时为 `null`，避免生硬露出 `通用智能方案` */
  platformText: string | null
  /** 兼容旧调用方的展示文案 */
  platformLabel: string
  floorCount: number
  pointCount: number
  pendingLineCount: number
  allPendingZero: boolean
  categoryPills: OwnerCategoryPill[]
  overviewSheets: OwnerOverviewSheet[]
  subsystems: OwnerSubsystemSection[]
  oneLiner: string
  valuePillars: OwnerValuePillar[]
  dayMoments: OwnerDayMoment[]
  roomStories: OwnerRoomStory[]
  designPrinciples: OwnerDesignPrinciple[]
  budgetBuckets: OwnerBudgetBucket[]
  wiringReminders: OwnerWiringReminder[]
  topFourChecklist: OwnerWiringReminder[]
  quoteDocumentHref: string
  /** 预算行按 item.ref 对应的同源产品实图与可选 shortName */
  budgetMetaByRef: Readonly<Record<string, OwnerBudgetItemMeta>>
  chapters: OwnerChapterJump[]
  tocEntries: { label: string; detail: string; pageNo: number; anchorId: string }[]
}

function buildDeviceRows(points: OwnerDeckPoint[], deck: DeckModel): OwnerDeviceSummaryRow[] {
  const buckets = new Map<
    string,
    { deviceType: string; ref: string | null; pts: OwnerDeckPoint[] }
  >()
  for (const p of points) {
    const bucketKey = `${p.deviceType}\0${p.ref ?? 'unlinked'}`
    let entry = buckets.get(bucketKey)
    if (!entry) {
      entry = { deviceType: p.deviceType, ref: p.ref, pts: [] }
      buckets.set(bucketKey, entry)
    }
    entry.pts.push(p)
  }

  const rows: OwnerDeviceSummaryRow[] = []
  for (const [key, bucket] of buckets.entries()) {
    const item: DeckItem | undefined = bucket.ref ? deck.itemOf.get(bucket.ref) : undefined
    const typeName = deviceTypeOf(bucket.deviceType)?.name ?? '智能设备'
    const hasNamed = item && Boolean(item.sku || (item.name && !item.name.endsWith('（待选型）')))
    const modelLabel = hasNamed ? item.name : '待选型'
    const rooms = [...new Set(bucket.pts.map((p) => p.room).filter(Boolean))]
    const imageUrl = bucket.pts.find((p) => Boolean(p.imageUrl))?.imageUrl ?? null
    rows.push({
      key,
      deviceType: bucket.deviceType,
      typeName,
      modelLabel,
      brand: hasNamed ? item.brand : null,
      imageUrl,
      count: bucket.pts.length,
      unit: item?.unit ?? '个',
      codesLabel: codeRange(bucket.pts.map((p) => p.code)) || '待编号',
      roomsLabel:
        rooms.length <= 2
          ? rooms.join('、') || '见图纸'
          : `${rooms.slice(0, 2).join('、')}等${rooms.length}处`,
      pending: !item || item.pending,
      productId: item?.productId ?? null,
      hasJdLink: Boolean(item?.hasJdLink),
      hasTaobaoUrl: Boolean(item?.hasTaobaoUrl),
      hasTaobaoTpwd: Boolean(item?.hasTaobaoTpwd),
      ref: bucket.ref,
    })
  }

  rows.sort((a, b) => b.count - a.count || a.typeName.localeCompare(b.typeName, 'zh-CN'))
  return rows
}

function buildDeviceImageByType(
  rows: readonly OwnerDeviceSummaryRow[],
  points: readonly OwnerDeckPoint[],
): Record<string, string> {
  const map: Record<string, string> = {}
  for (const row of rows) {
    if (row.imageUrl && !map[row.deviceType]) {
      map[row.deviceType] = row.imageUrl
    }
  }
  for (const pt of points) {
    if (pt.imageUrl && !map[pt.deviceType]) {
      map[pt.deviceType] = pt.imageUrl
    }
  }
  return map
}

function buildSubsystemRoomGroups(points: readonly OwnerDeckPoint[]): OwnerSubsystemRoomGroup[] {
  const byRoom = new Map<string, OwnerDeckPoint[]>()
  for (const p of points) {
    const roomName = p.room?.trim() || '公共区域'
    const list = byRoom.get(roomName)
    if (list) list.push(p)
    else byRoom.set(roomName, [p])
  }

  const groups: OwnerSubsystemRoomGroup[] = []
  for (const [roomName, roomPoints] of byRoom.entries()) {
    const byType = new Map<string, OwnerDeckPoint[]>()
    for (const p of roomPoints) {
      const list = byType.get(p.deviceType)
      if (list) list.push(p)
      else byType.set(p.deviceType, [p])
    }
    const types: OwnerSubsystemRoomTypeCount[] = [...byType.entries()]
      .map(([deviceType, pts]) => ({
        deviceType,
        typeName: deviceTypeOf(deviceType)?.name ?? pts[0]?.typeName ?? '智能设备',
        count: pts.length,
        codes: pts.map((p) => p.code).filter(Boolean),
      }))
      .sort((a, b) => {
        const oa = DEVICE_TYPE_ORDER_INDEX.get(a.deviceType) ?? 999
        const ob = DEVICE_TYPE_ORDER_INDEX.get(b.deviceType) ?? 999
        return oa - ob || b.count - a.count || a.typeName.localeCompare(b.typeName, 'zh-CN')
      })

    groups.push({
      roomName,
      count: roomPoints.length,
      types,
      summaryLabel: types.map((t) => `${t.typeName}×${t.count}`).join(' · '),
      codesLabel: codeRange(roomPoints.map((p) => p.code)),
    })
  }

  groups.sort(
    (a, b) =>
      (a.roomName === '公共区域' ? 1 : 0) - (b.roomName === '公共区域' ? 1 : 0) ||
      b.count - a.count ||
      a.roomName.localeCompare(b.roomName, 'zh-CN'),
  )
  return groups
}

function buildSubsystemStats(
  key: OwnerSubsystemKey,
  points: DeckPoint[],
): { label: string; count: number }[] {
  const countBy = (pred: (p: DeckPoint) => boolean) => points.filter(pred).length
  if (key === 'switch-lighting') {
    return [
      { label: '智能开关', count: countBy((p) => categoryOfType(p.deviceType)?.slug === 'switch') },
      {
        label: '灯具灯带',
        count: countBy((p) => categoryOfType(p.deviceType)?.slug === 'lighting'),
      },
    ].filter((s) => s.count > 0)
  }
  if (key === 'wifi-security') {
    return [
      {
        label: '网络 / AP',
        count: countBy((p) =>
          ['ac-router', 'ap-node', 'ceiling-ap', 'network-panel'].includes(p.deviceType),
        ),
      },
      { label: '安防监控', count: countBy((p) => p.deviceType === 'camera') },
    ].filter((s) => s.count > 0)
  }
  if (key === 'sensor-lock-curtain') {
    const hasDoorbell = points.some((p) => p.deviceType === 'doorbell')
    const hasSmartLock = points.some((p) => p.deviceType === 'smart-lock')
    const lockLabel =
      hasSmartLock && hasDoorbell ? '门锁与门铃' : hasDoorbell ? '可视门铃' : '智能门锁'
    return [
      { label: '传感器', count: countBy((p) => categoryOfType(p.deviceType)?.slug === 'sensor') },
      {
        label: lockLabel,
        count: countBy((p) => categoryOfType(p.deviceType)?.slug === 'lock'),
      },
      {
        label: '电动窗帘',
        count: countBy((p) => categoryOfType(p.deviceType)?.slug === 'curtain'),
      },
    ].filter((s) => s.count > 0)
  }
  return [
    {
      label: '中枢 / 中控',
      count: countBy((p) => categoryOfType(p.deviceType)?.slug === 'gateway'),
    },
    { label: '空调暖通', count: countBy((p) => categoryOfType(p.deviceType)?.slug === 'vrf') },
    {
      label: '其他拓展',
      count: countBy((p) => !['gateway', 'vrf'].includes(categoryOfType(p.deviceType)?.slug ?? '')),
    },
  ].filter((s) => s.count > 0)
}

function buildDynamicWiringReminders(points: readonly DeckPoint[]): OwnerWiringReminder[] {
  const countOf = (pred: (p: DeckPoint) => boolean) => points.filter(pred).length
  const list: OwnerWiringReminder[] = []

  const switchCount = countOf((p) =>
    ['switch-1', 'switch-2', 'switch-3', 'switch-4'].includes(p.deviceType),
  )
  if (switchCount > 0) {
    list.push({
      id: 'switch-neutral',
      phase: '水电阶段',
      title: '开关预留零线 + 86 深盒',
      detail: '引零火线，净深 ≥50mm，取消物理双控。',
      matchedLabel: `${switchCount} 个开关`,
      critical: true,
    })
  }

  const panelCount = countOf((p) => p.deviceType === 'touch-panel')
  if (panelCount > 0) {
    list.push({
      id: 'touch-panel',
      phase: '水电阶段',
      title: '中控屏 55–60mm 深底盒',
      detail: '距地 1.3–1.4m，预留零火线与深底盒。',
      matchedLabel: `${panelCount} 个中控屏`,
      critical: true,
    })
  }

  const curtainCount = countOf((p) => p.deviceType === 'curtain-track')
  if (curtainCount > 0) {
    list.push({
      id: 'curtain-box',
      phase: '木工阶段',
      title: '电动窗帘盒净宽与电源',
      detail: '单轨 ≥15cm / 双轨 ≥20cm，深 ≥18cm，一端留五孔。',
      matchedLabel: `${curtainCount} 套窗帘`,
      critical: true,
    })
  }

  const presenceCount = countOf((p) => p.deviceType === 'motion-sensor')
  if (presenceCount > 0) {
    list.push({
      id: 'mmwave-power',
      phase: '水电阶段',
      title: '人感传感器预留常供电',
      detail: '顶装/高墙留 220V 零火，避开空调直吹。',
      matchedLabel: `${presenceCount} 个人感`,
      critical: true,
    })
  }

  const wifiCount = countOf((p) =>
    ['ac-router', 'ap-node', 'ceiling-ap', 'network-panel'].includes(p.deviceType),
  )
  const hasApPoint = countOf((p) => ['ap-node', 'ceiling-ap'].includes(p.deviceType)) > 0
  if (wifiCount > 0) {
    list.push({
      id: 'wifi-cat6a',
      phase: '水电阶段',
      title: hasApPoint ? 'AP 直放超六类网线' : '弱电网络直放超六类网线',
      detail: 'CAT6A 单根直回弱电箱，箱体 ≥400×300 留供电。',
      matchedLabel: `${wifiCount} 个网络点`,
      critical: true,
    })
  }

  const realCameraCount = countOf((p) => p.deviceType === 'camera')
  const doorbellCount = countOf((p) => p.deviceType === 'doorbell')
  if (realCameraCount > 0 || doorbellCount > 0) {
    if (realCameraCount > 0) {
      list.push({
        id: 'camera-power',
        phase: '水电阶段',
        title: doorbellCount > 0 ? '监控 / 门铃供电与视野' : '安防监控供电与视野',
        detail: '预留 PoE 或 220V 电源，确认无遮挡角度。',
        matchedLabel: `${realCameraCount + doorbellCount} 个视频点`,
        critical: false,
      })
    } else {
      list.push({
        id: 'camera-power',
        phase: '安装复核',
        title: '可视门铃点位与供电',
        detail: '门外避直晒与遮挡，确认电池或低压常电。',
        matchedLabel: `${doorbellCount} 个门铃`,
        critical: false,
      })
    }
  }

  const lightCount = countOf((p) => categoryOfType(p.deviceType)?.slug === 'lighting')
  if (lightCount > 0) {
    list.push({
      id: 'lighting-cutout',
      phase: '木工阶段',
      title: '灯具开孔与驱动检修口',
      detail: '按真实灯具开孔；变压器藏于检修口。',
      matchedLabel: `${lightCount} 个灯具`,
      critical: false,
    })
  }

  const gatewayCount = countOf((p) => p.deviceType === 'gateway')
  if (gatewayCount > 0) {
    list.push({
      id: 'gateway-lan',
      phase: '安装复核',
      title: '中枢网关直插局域网',
      detail: '居室中心直插路由 LAN，避免关在金属箱内。',
      matchedLabel: `${gatewayCount} 台网关`,
      critical: false,
    })
  }

  const safetySensorCount = countOf((p) =>
    ['water-sensor', 'smoke-sensor', 'contact-sensor', 'temp-sensor'].includes(p.deviceType),
  )
  const safetyTypes = [
    countOf((p) => p.deviceType === 'water-sensor') > 0 ? 'water' : null,
    countOf((p) => p.deviceType === 'smoke-sensor') > 0 ? 'smoke' : null,
    countOf((p) => p.deviceType === 'contact-sensor') > 0 ? 'contact' : null,
    countOf((p) => p.deviceType === 'temp-sensor') > 0 ? 'temp' : null,
  ].filter(Boolean) as string[]
  if (safetyTypes.length > 0) {
    const labelMap: Record<string, string> = {
      water: '水浸',
      smoke: '烟感',
      contact: '门磁',
      temp: '温湿度',
    }
    const detailMap: Record<string, string> = {
      water: '水浸探头贴地置于厨卫净水器与洗衣机旁',
      smoke: '烟感吸顶距梁边及风口 ≥50cm',
      contact: '门磁预留 ≤1cm 平行贴合间隙',
      temp: '温湿度避开阳光直射与空调出风口',
    }
    list.push({
      id: 'safety-sensors',
      phase: '安装复核',
      title: `${safetyTypes.map((k) => labelMap[k]).join(' / ')}定位验收`,
      detail: `${safetyTypes.map((k) => detailMap[k]).join('；')}。`,
      matchedLabel: `检测到 ${safetySensorCount} 个环境安防传感`,
      critical: false,
    })
  }

  const lockCount = countOf((p) => p.deviceType === 'smart-lock')
  if (lockCount > 0) {
    list.push({
      id: 'smart-lock-door',
      phase: '安装复核',
      title: '智能门锁门体与天地钩复核',
      detail: '下单前拍门锁导向片尺寸、门厚与门缝照片核对兼容性，提前确认是否需要拆除机械天地钩。',
      matchedLabel: `检测到 ${lockCount} 把智能门锁`,
      critical: false,
    })
  }

  const vrfCount = countOf((p) => p.deviceType === 'vrf-controller')
  if (vrfCount > 0) {
    list.push({
      id: 'vrf-bus',
      phase: '水电阶段',
      title: '中央空调 VRF 通讯总线与电源',
      detail:
        '与暖通安装方确认内机品牌与通讯协议接口，按网关要求预留独立供电与双绞通讯线引至外机/分控处。',
      matchedLabel: `检测到 ${vrfCount} 个空调网关`,
      critical: false,
    })
  }

  return list
}

export function buildOwnerDeckModel(d: ProjectDocsData): OwnerDeckModel {
  const deck = buildDeck(d)
  const enrichPoint = (p: DeckPoint): OwnerDeckPoint => ({
    ...p,
    imageUrl: resolvePointProductImageUrl(p, d, deck),
  })
  const enrichedSheets = deck.sheets.map((s) => ({
    ...s,
    points: s.points.map(enrichPoint),
  }))
  const allPoints = enrichedSheets.flatMap((s) => s.points)
  const mappedIds = new Set(allPoints.map((p) => p.id))
  const unmappedAll = d.points
    .filter((p) => !mappedIds.has(p.id))
    .map((p) => enrichPoint(deck.deckPoint(p)))
  const everyPoint = [...allPoints, ...unmappedAll]

  // 启用品类胶囊摘要（仅显示真实存在点位的类别）
  const catBuckets = new Map<string, OwnerCategoryPill>()
  for (const p of everyPoint) {
    const cat = categoryOfType(p.deviceType)
    const slug = cat?.slug ?? 'other'
    const existing = catBuckets.get(slug)
    if (existing) {
      existing.count += 1
    } else {
      catBuckets.set(slug, {
        slug,
        label: cat?.name ?? '其他',
        color: cat?.color ?? '#525252',
        count: 1,
      })
    }
  }
  const categoryPills = [...catBuckets.values()].sort((a, b) => b.count - a.count)

  // 核心板块 A：按楼层汇总全屋 2D 总图 + 完整单栏全品类清单（同时保留 leftRows/rightRows 兼容旧类型）
  const overviewSheets: OwnerOverviewSheet[] = enrichedSheets.map((s) => {
    const rows = buildDeviceRows(s.points, deck)
    const mid = Math.ceil(rows.length / 2)
    return {
      sheet: s.sheet,
      floorName: s.floorName,
      areas: s.areas,
      points: s.points,
      rows,
      leftRows: rows.slice(0, mid),
      rightRows: rows.slice(mid),
      deviceImageByType: buildDeviceImageByType(rows, s.points),
      roomCount: s.groups.length,
      typeCount: s.types,
    }
  })

  // 核心板块 B：严格按点位图实有品类动态生成 2D 分品类专图（0 点位绝不出页）
  const subsystems: OwnerSubsystemSection[] = []
  for (const def of OWNER_SUBSYSTEM_DEFS) {
    const matchingAll = everyPoint.filter((p) => classifyOwnerSubsystem(p.deviceType) === def.key)
    if (matchingAll.length === 0) continue

    const subSheets: OwnerSubsystemSheet[] = []
    for (const s of enrichedSheets) {
      const sp = s.points.filter((p) => classifyOwnerSubsystem(p.deviceType) === def.key)
      if (sp.length === 0) continue
      const deviceRows = buildDeviceRows(sp, deck)
      subSheets.push({
        sheet: s.sheet,
        floorName: s.floorName,
        areas: s.areas,
        points: sp,
        stats: buildSubsystemStats(def.key, sp),
        deviceRows,
        roomGroups: buildSubsystemRoomGroups(sp),
        deviceImageByType: buildDeviceImageByType(deviceRows, sp),
        tips: [],
      })
    }

    const subUnmapped = unmappedAll.filter((p) => classifyOwnerSubsystem(p.deviceType) === def.key)
    let resolvedDef: OwnerSubsystemDef = def
    if (def.key === 'wifi-security') {
      const hasNet = matchingAll.some((p) =>
        ['ac-router', 'ap-node', 'ceiling-ap', 'network-panel'].includes(p.deviceType),
      )
      const hasCamera = matchingAll.some((p) => p.deviceType === 'camera')
      if (hasNet && !hasCamera) {
        resolvedDef = {
          ...def,
          title: '全屋 Wi-Fi 网络覆盖 2D 专图',
          shortTitle: '全屋 Wi-Fi',
          tag: 'WI-FI COVERAGE',
          subtitle: 'AP 与网络点位覆盖',
        }
      } else if (!hasNet && hasCamera) {
        resolvedDef = {
          ...def,
          title: '安防监控 2D 专图',
          shortTitle: '安防监控',
          tag: 'SECURITY CAMERA',
          subtitle: '摄像机点位与视野',
        }
      }
    } else if (def.key === 'sensor-lock-curtain') {
      const hasSensor = matchingAll.some((p) => categoryOfType(p.deviceType)?.slug === 'sensor')
      const hasSmartLock = matchingAll.some((p) => p.deviceType === 'smart-lock')
      const hasDoorbell = matchingAll.some((p) => p.deviceType === 'doorbell')
      const hasCurtain = matchingAll.some((p) => categoryOfType(p.deviceType)?.slug === 'curtain')
      const parts: string[] = []
      if (hasSensor) parts.push('传感安防')
      if (hasSmartLock && hasDoorbell) parts.push('门锁门铃')
      else if (hasSmartLock) parts.push('门锁')
      else if (hasDoorbell) parts.push('门铃')
      if (hasCurtain) parts.push('电动窗帘')
      const label = parts.length > 0 ? parts.join('、') : '传感守护'
      const shortParts: string[] = []
      if (hasSensor) shortParts.push('传感')
      if (hasSmartLock) shortParts.push('门锁')
      else if (hasDoorbell) shortParts.push('门铃')
      if (hasCurtain) shortParts.push('窗帘')
      resolvedDef = {
        ...def,
        title: `${label} 2D 专图`,
        shortTitle: shortParts.length > 0 ? shortParts.join(' · ') : '传感守护',
        subtitle: label,
      }
    } else if (def.key === 'gateway-climate-other') {
      const hasGateway = matchingAll.some((p) => p.deviceType === 'gateway')
      const hasPanel = matchingAll.some((p) => p.deviceType === 'touch-panel')
      const hasSpeaker = matchingAll.some((p) => p.deviceType === 'speaker')
      const hasVrf = matchingAll.some((p) => p.deviceType === 'vrf-controller')
      const hubSet = new Set(['gateway', 'touch-panel', 'speaker', 'vrf-controller'])
      const hasOther = matchingAll.some((p) => !hubSet.has(p.deviceType))
      const parts: string[] = []
      if (hasGateway && hasPanel) parts.push('网关中控')
      else if (hasGateway) parts.push('中枢网关')
      else if (hasPanel) parts.push('中控屏')
      if (hasSpeaker) parts.push('智能音箱')
      if (hasVrf) parts.push('空调控制')
      if (hasOther) parts.push('拓展设备')
      const label = parts.length > 0 ? parts.join('、') : '中枢设备'
      const shortParts: string[] = []
      if (hasGateway || hasPanel)
        shortParts.push(hasGateway && hasPanel ? '中枢中控' : hasPanel ? '中控' : '中枢')
      if (hasSpeaker) shortParts.push('音箱')
      if (hasVrf) shortParts.push('空调')
      if (hasOther) shortParts.push('拓展')
      resolvedDef = {
        ...def,
        title: `${label} 2D 专图`,
        shortTitle: shortParts.length > 0 ? shortParts.join(' · ') : '中枢设备',
        subtitle: label,
      }
    }
    subsystems.push({
      ...resolvedDef,
      totalPoints: matchingAll.length,
      points: matchingAll,
      sheets: subSheets,
      unmappedPoints: subUnmapped,
      unmappedRows: buildDeviceRows(subUnmapped, deck),
    })
  }

  // 预算行真实产品缩略图与 shortName 映射（严守同源安全 + deviceType 一致校验）
  const fallbackImageByType = buildDeviceImageByType([], everyPoint)
  const budgetMetaByRef: Record<string, OwnerBudgetItemMeta> = {}
  for (const item of deck.items) {
    const prod = item.productId ? d.productById.get(item.productId) : undefined
    const matchedProd =
      prod && (!prod.deviceType || prod.deviceType === item.deviceType) ? prod : undefined
    const imageUrl =
      safeOwnerProductImageUrl(matchedProd?.image?.url) ??
      fallbackImageByType[item.deviceType] ??
      null
    budgetMetaByRef[item.ref] = {
      imageUrl,
      shortName: matchedProd?.shortName?.trim() || null,
    }
  }

  // 《未来智能家蓝图》全人话真数据叙事与严格守恒预算桶（#890）
  const sheetFloorById = new Map<string, string>()
  for (const f of d.floors) {
    if (!sheetFloorById.has(f.sheetId)) sheetFloorById.set(f.sheetId, f.floorName)
  }
  for (const s of deck.sheets) {
    if (!sheetFloorById.has(s.sheet.id)) sheetFloorById.set(s.sheet.id, s.floorName)
  }
  const floorCount = Math.max(1, deck.sheets.length || d.floors.length)
  const roomCountSet = new Set(
    everyPoint.map((p) => {
      const r = p.room?.trim() || '公共区域'
      const fn = floorCount > 1 && p.sheetId ? (sheetFloorById.get(p.sheetId) ?? '') : ''
      return fn ? `${fn}\0${r}` : r
    }),
  )
  const { oneLiner, pillars: valuePillars } = buildValuePillars(everyPoint, roomCountSet.size)
  const dayMoments = buildDayMoments(everyPoint, fallbackImageByType)
  const roomStories = buildRoomStories(everyPoint, fallbackImageByType, floorCount, sheetFloorById)
  const designPrinciples = buildDesignPrinciples(everyPoint)
  const budgetBuckets = buildBudgetBuckets(deck)
  const wiringReminders = buildDynamicWiringReminders(everyPoint)
  const topFourChecklist = pickTopFourChecklist(wiringReminders)
  const quoteDocumentHref = resolveQuoteDocumentHref(d)
  const platformText = deck.platform ? `${deck.platform}生态` : null

  const dynamicSubsystemShortLabel = (sub: OwnerSubsystemSection): string => {
    if (sub.key === 'switch-lighting') return '灯光开关'
    if (sub.key === 'wifi-security') {
      const hasNet = sub.points.some((p) =>
        ['ac-router', 'ap-node', 'ceiling-ap', 'network-panel'].includes(p.deviceType),
      )
      const hasVideo = sub.points.some((p) => p.deviceType === 'camera')
      if (hasNet && !hasVideo) return 'Wi-Fi覆盖'
      if (!hasNet && hasVideo) return '安防监控'
      return 'Wi-Fi监控'
    }
    if (sub.key === 'sensor-lock-curtain') {
      const hasCurtain = sub.points.some((p) => p.deviceType === 'curtain-track')
      const hasLock = sub.points.some((p) => p.deviceType === 'smart-lock')
      if (hasCurtain) return '传感窗帘'
      if (hasLock) return '门锁传感'
      return '传感守护'
    }
    if (sub.key === 'gateway-climate-other') {
      const hasVrf = sub.points.some((p) => p.deviceType === 'vrf-controller')
      const hasGateway = sub.points.some((p) => p.deviceType === 'gateway')
      const hasPanel = sub.points.some((p) => p.deviceType === 'touch-panel')
      const hasSpeaker = sub.points.some((p) => p.deviceType === 'speaker')
      const hubSet = new Set(['gateway', 'touch-panel', 'speaker', 'vrf-controller'])
      const hasOther = sub.points.some((p) => !hubSet.has(p.deviceType))
      if (hasVrf) return '中枢空调'
      if (hasOther) return '中枢拓展'
      if (hasGateway && hasPanel) return '中枢中控'
      if (hasPanel) return '墙面中控'
      if (hasSpeaker) return '智能音箱'
      return '中枢网关'
    }
    return '中枢网关'
  }

  const chapters: OwnerChapterJump[] = [
    { id: OWNER_ANCHORS.cover, label: '封面' },
    ...(overviewSheets.length > 0 ? [{ id: OWNER_ANCHORS.overview, label: '全屋总图' }] : []),
    ...subsystems
      .filter((sub) => sub.sheets.length > 0)
      .map((sub) => ({
        id: ownerSubsystemAnchor(sub.key, 0),
        label: dynamicSubsystemShortLabel(sub),
      })),
    ...(roomStories.length > 0 ? [{ id: OWNER_ANCHORS.rooms, label: '空间实景' }] : []),
    { id: OWNER_ANCHORS.summary, label: '预算与开工' },
  ]

  const pendingLineCount = deck.items.filter((i) => i.pending).length
  const allPendingZero =
    deck.items.length > 0 &&
    pendingLineCount === deck.items.length &&
    deck.fees.length === 0 &&
    deck.finalAmount === 0

  return {
    deck,
    projectName: deck.place,
    layoutSummary: deck.layoutText,
    platformText,
    platformLabel: platformText ?? '',
    floorCount,
    pointCount: everyPoint.length,
    pendingLineCount,
    allPendingZero,
    categoryPills,
    overviewSheets,
    subsystems,
    oneLiner,
    valuePillars,
    dayMoments,
    roomStories,
    designPrinciples,
    budgetBuckets,
    wiringReminders,
    topFourChecklist,
    quoteDocumentHref,
    budgetMetaByRef,
    chapters,
    tocEntries: [],
  }
}

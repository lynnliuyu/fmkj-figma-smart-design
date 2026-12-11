/**
 * 繁梦空间官网首页《全屋智能交付方案书》单源数据目录（严格对齐 reference_residence_110 113.4m² 10 间功能区）。
 *
 * 硬约束：
 * 1. 两套生态（米家·易来·领普实战版 / Aqara绿米旗舰·易来Pro·锐捷专业版）100% 取自繁梦空间正式在售产品库公开零售价；
 * 2. 严禁出现成本价、进货价、底价、电商外链或内部枚举名；
 * 3. 每条硬件明细均带 roomAllocations（之和严格等于 qty），保证「按系统」与「按房间」设备总额 0 元偏差；
 * 4. 电视/冰箱/洗烘/烟机/净化器作为「可联动既有家电」单列说明，绝不混入硬装预算。
 */

import type { Twin3dDeviceCommand } from '@/lib/twin3d-payload'

import type { HomeModeId, HomeWeatherId, SubsystemId, TimeOfDayId } from './stage-data'

export type QuoteEcosystemId = 'mijia_practical' | 'aqara_flagship'

export type QuoteGroupView = 'system' | 'room'

export type ProposalDrawerTabId = 'quote' | 'automation' | 'roughin' | 'delivery'

export interface RoomAllocation {
  /** 严格对应 REFERENCE_RESIDENCE_ROOMS 中的 room.id */
  roomId: string
  qty: number
  note?: string
}

export interface StageQuoteLineItem {
  id: string
  subsystem: SubsystemId
  systemName: string
  /** 品牌名（展示品牌徽标） */
  brand: string
  /** 繁梦空间正式在售产品库公开脱敏 SKU 编码（定制轨道辅材不填） */
  catalogSku?: string
  /** 非标定制辅材说明（如按实测窗宽米数核算的定制轨道） */
  catalogNote?: string
  /** 公开在售产品名称与核心规格 */
  productName: string
  spec: string
  qty: number
  unit: string
  /** 点击报价行时用于在真 3D 引擎中聚焦展示的主房间 ID */
  primaryRoomId: string
  /** 仅在「业主透明价」视图展示的公开零售参考单价（元）；集成商留白模式全量展示「待定价」 */
  referenceUnitPrice: number
  /** 精确分摊到 10 间功能区的单源分配表，所有项 qty 之和必须严格等于本行 qty */
  roomAllocations: readonly RoomAllocation[]
}

export interface EngineeringServiceItem {
  id: string
  title: string
  detail: string
  unitLabel: string
  referencePrice: number
}

export interface QuoteEcosystemPlan {
  id: QuoteEcosystemId
  name: string
  shortName: string
  badge: string
  tagline: string
  warrantyLabel: string
  highlights: readonly string[]
  items: readonly StageQuoteLineItem[]
  services: readonly EngineeringServiceItem[]
}

/** 两套生态共享的 23 项物理点位槽位基线（单源维护系统归属、总数量与默认聚焦房） */
const QUOTE_SLOT_META = {
  'light-downlight': ['lighting', '无主灯控', 22, 'living_room'],
  'light-strip': ['lighting', '无主灯控', 36, 'multifunction_room'],
  'light-driver': ['lighting', '无主灯控', 6, 'living_room'],
  'panel-10': ['switch', '中控智屏', 1, 'dining_room'],
  'panel-4': ['switch', '中控智屏', 2, 'master_bedroom'],
  'sw-1': ['switch', '智能开关', 4, 'master_bath'],
  'sw-2': ['switch', '智能开关', 3, 'kitchen'],
  'sw-3': ['switch', '智能开关', 3, 'dining_room'],
  'sw-4': ['switch', '智能开关', 2, 'entrance_art'],
  'curtain-motor': ['curtain', '电动窗帘', 6, 'living_room'],
  'curtain-track': ['curtain', '电动窗帘', 18, 'living_room'],
  'sensor-presence': ['sensor', '传感安防', 5, 'entrance_art'],
  'sensor-leak': ['sensor', '传感安防', 2, 'kitchen'],
  'sensor-smoke': ['sensor', '传感安防', 1, 'kitchen'],
  'sensor-contact': ['sensor', '传感安防', 2, 'living_room'],
  'hvac-vrf': ['hvac', '暖通地暖', 1, 'living_room'],
  'heating-zone': ['heating', '暖通地暖', 5, 'master_bedroom'],
  'net-router': ['wifi', '全屋网络', 1, 'living_room'],
  'net-poe': ['wifi', '全屋网络', 1, 'entrance_art'],
  'net-ceiling-ap': ['wifi', '全屋网络', 2, 'dining_room'],
  'net-panel-ap': ['wifi', '全屋网络', 4, 'master_bedroom'],
  lock: ['lock', '门锁中枢', 1, 'entrance_art'],
  hub: ['gateway', '门锁中枢', 1, 'dining_room'],
} as const satisfies Record<string, readonly [SubsystemId, string, number, string]>

type QuoteSlotId = keyof typeof QUOTE_SLOT_META

/** 紧凑分配行解析：格式 roomId:qty[:说明] */
function parseAllocs(rows: readonly string[]): RoomAllocation[] {
  return rows.map((row) => {
    const first = row.indexOf(':')
    const second = row.indexOf(':', first + 1)
    if (second === -1) {
      return { roomId: row.slice(0, first), qty: Number(row.slice(first + 1)) }
    }
    return {
      roomId: row.slice(0, first),
      qty: Number(row.slice(first + 1, second)),
      note: row.slice(second + 1),
    }
  })
}

function item(
  prefix: 'mj' | 'aq',
  slot: QuoteSlotId,
  brand: string,
  skuOrNote: string | { note: string },
  productName: string,
  spec: string,
  unit: string,
  referenceUnitPrice: number,
  allocs: readonly string[],
  primaryRoomOverride?: string,
): StageQuoteLineItem {
  const [subsystem, systemName, qty, defaultRoomId] = QUOTE_SLOT_META[slot]
  return {
    id: `${prefix}-${slot}`,
    subsystem,
    systemName,
    brand,
    ...(typeof skuOrNote === 'string'
      ? { catalogSku: skuOrNote }
      : { catalogNote: skuOrNote.note }),
    productName,
    spec,
    qty,
    unit,
    primaryRoomId: primaryRoomOverride ?? defaultRoomId,
    referenceUnitPrice,
    roomAllocations: parseAllocs(allocs),
  }
}

function svc(
  id: string,
  title: string,
  detail: string,
  unitLabel: string,
  referencePrice: number,
): EngineeringServiceItem {
  return { id, title, detail, unitLabel, referencePrice }
}

export const DEFAULT_QUOTE_ECOSYSTEM_ID: QuoteEcosystemId = 'mijia_practical'

export const QUOTE_ECOSYSTEM_PLANS: readonly QuoteEcosystemPlan[] = [
  {
    id: 'mijia_practical',
    name: '米家 · 易来 · 领普 实战版',
    shortName: '米家实战版',
    badge: '默认主推',
    tagline: '高性价比主力实战方案 · 米家 App + 本地蓝牙 Mesh 2.0 极速稳定',
    warrantyLabel: '2 年整机安装与联调质保',
    highlights: [
      '易来 T3 Ra97 防眩主灯 + A1 低压灯带分米计价',
      '单/双/三/四开零火开关严格对齐 3D 12 只物理点位',
      'H3C 小贝 7 节点 AC+AP 拓扑，客餐卧厨卫满格漫游',
    ],
    items: [
      item(
        'mj',
        'light-downlight',
        'Yeelight',
        'XLSX-CLEAN-0268',
        'Yeelight T3 智能筒灯 2.0（12W / Ra97）',
        '2700K–6500K 无级调色温 · 普瑞芯片 UGR＜15 深度防眩 Φ75 开孔 · 蓝牙 Mesh 2.0',
        '套',
        129,
        [
          'living_room:6:沙发区与电视墙洗墙射灯',
          'dining_room:2:岛台上方重点照明',
          'master_bedroom:4:床尾与衣帽间防眩筒灯',
          'multifunction_room:2:书桌与地台主照明',
          'bedroom_2:2:次卧护眼主照明',
          'kitchen:2:U 型操作台防潮筒灯',
          'entrance_art:1:玄关端景重点光',
          'master_bath:1:主卫防雾筒灯',
          'public_bath:1:公卫防雾筒灯',
          'homemaking_cloak:1:家政区基础照明',
        ],
      ),
      item(
        'mj',
        'light-strip',
        'Yeelight',
        'XLSX-CLEAN-0032',
        'Yeelight A1 真色彩低压灯带 L4（24V / Ra98）',
        '1 米/套（共 36 米）· 196 珠/米无极调光 · 吊顶回字槽 / 电视背景 / 床头悬浮 / 橱柜无影灯',
        '套',
        42,
        [
          'living_room:10:客厅双眼皮灯槽与电视背墙（10 米）',
          'dining_room:4:餐边柜与岛台悬浮灯槽（4 米）',
          'master_bedroom:8:床头洗墙与衣柜感应灯槽（8 米）',
          'multifunction_room:6:抬高地台与展柜氛围灯带（6 米）',
          'bedroom_2:3:次卧衣柜与书桌灯带（3 米）',
          'kitchen:3:吊柜底部台面无影补光（3 米）',
          'master_bath:1:主卫镜柜底部柔光（1 米）',
          'public_bath:1:公卫镜柜底部柔光（1 米）',
        ],
      ),
      item(
        'mj',
        'light-driver',
        'Yeelight',
        'XLSX-CLEAN-0034',
        'Yeelight A1 智能电源驱动 60W',
        '单台 60W 24V 恒压无频闪深度调光驱动（官方计量单位：盏）',
        '盏',
        159,
        [
          'living_room:2:客厅主槽与电视墙独立驱动',
          'dining_room:1:餐区与双卫镜柜供电回路',
          'master_bedroom:1:主卧床头与衣帽间驱动',
          'multifunction_room:1:地台与展柜驱动',
          'kitchen:1:厨房与次卧灯带驱动',
        ],
      ),
      item(
        'mj',
        'panel-10',
        '小米',
        'XIAOMI-CONTROL-PANEL-MAX',
        'Xiaomi 智能中控屏 Max（10寸）',
        '客餐厅中心位横屏总控 · 内置小爱语音与全屋情景/暖通/安防一屏掌控',
        '台',
        2099,
        ['dining_room:1:客餐厅中心墙面主控位'],
      ),
      item(
        'mj',
        'panel-4',
        '小米',
        'XIAOMI-CONTROL-PANEL',
        'Xiaomi 智能中控屏（4寸86盒）',
        '标准 86 盒直装 · 3 路继电器控灯 + 语音对讲 + 温湿度状态显示',
        '台',
        438,
        ['master_bedroom:1:主卧入口墙面', 'multifunction_room:1:多功能房入口墙面'],
      ),
      item(
        'mj',
        'sw-1',
        '小米',
        'MI-SWITCH-1G-NEUTRAL',
        '小米智能开关（零火单开）',
        '零火稳定供电 · 支持转无线情景模式 · 防误关智能灯',
        '个',
        139,
        [
          'master_bedroom:1:主卧床头控光',
          'bedroom_2:1:次卧床头控光',
          'master_bath:1:主卫门口控制',
          'homemaking_cloak:1:家政间门口控制',
        ],
      ),
      item(
        'mj',
        'sw-2',
        '小米',
        'MI-SWITCH-2G-NEUTRAL',
        '小米智能开关（零火双开）',
        '零火版 · 双路独立继电器 · 哑光抗指纹微动按键',
        '个',
        159,
        [
          'bedroom_2:1:次卧门口主控',
          'kitchen:1:U 型厨房门口双控',
          'public_bath:1:公卫照明与排风控制',
        ],
      ),
      item(
        'mj',
        'sw-3',
        '领普',
        'LINPTECH-SWITCH-3G-NEUTRAL',
        '领普墙壁开关（零火三开）',
        '极简大面板零火三键 · 凌动/无线双模式 · 毫秒级响应',
        '个',
        179,
        [
          'dining_room:1:餐厅岛台区控光',
          'master_bedroom:1:主卧入口三路控光',
          'multifunction_room:1:多功能房三路控光',
        ],
      ),
      item(
        'mj',
        'sw-4',
        '领普',
        'LINPTECH-SWITCH-4G-NEUTRAL',
        '领普墙壁开关（零火四开情景）',
        '四键情景大面板 · 玄关一键归家/离家 + 客厅会客/影院直切',
        '个',
        209,
        ['living_room:1:客厅主力情景控制', 'entrance_art:1:入户玄关一键离家/归家'],
      ),
      item(
        'mj',
        'curtain-motor',
        '领普',
        'LINPTECH-OFFICIAL-C4',
        '领普智能窗帘电机 C4',
        '24dB 静音直流电机 · 对应 3D 4 组窗帘洞口（客/主卧双轨×2 + 次卧/多功能房单轨×1）',
        '套',
        399,
        [
          'living_room:2:全景落地窗布+纱双轨（WIN_LIVING）',
          'master_bedroom:2:主卧飘窗布+纱双轨（WIN_MASTER）',
          'multifunction_room:1:东窗单轨电机（WIN_MULTI）',
          'bedroom_2:1:次卧单轨电机（WIN_BED2）',
        ],
      ),
      item(
        'mj',
        'curtain-track',
        '定制',
        { note: '定制轨道辅材 · 按实测窗宽米数核算，非标准商品 SKU' },
        '定制静音铝合金窗帘轨道',
        '定制轨道辅材 · 按实测窗宽米数核算（非标准商品 SKU）· 电泳加厚铝材配静音滑轮',
        '米',
        98,
        [
          'living_room:6:双轨各 3.0 米',
          'master_bedroom:6:双轨各 3.0 米',
          'multifunction_room:3:单轨 3.0 米',
          'bedroom_2:3:单轨 3.0 米',
        ],
      ),
      item(
        'mj',
        'sensor-presence',
        '领普',
        'XLSX-CLEAN-0369',
        '领普顶装人体存在传感器（窄边框）',
        '24GHz 呼吸级静止识别 · 220V 嵌入式吸顶免换电池 · 人来灯亮人走缓灭',
        '个',
        278,
        [
          'living_room:1:客厅静坐不断电感应',
          'entrance_art:1:玄关进门迎宾感应',
          'master_bath:1:主卫防潮存在感应',
          'public_bath:1:公卫起夜柔和微光感应',
          'homemaking_cloak:1:家政/鞋帽间入室即亮',
        ],
      ),
      item(
        'mj',
        'sensor-leak',
        '领普',
        'LINPTECH-OFFICIAL-RS1BB',
        '领普水浸及雨水传感器 RS1BB',
        'IP67 级防水探针 · 橱柜水槽与洗衣机区浸水 1 秒本地告警推送',
        '个',
        42,
        ['kitchen:1:厨房水槽下防溢水监测', 'homemaking_cloak:1:洗衣区排水口防漏水监测'],
      ),
      item(
        'mj',
        'sensor-smoke',
        '小米',
        'MI-SMOKE-ALARM-2',
        '小米烟雾报警器 2',
        '国家消防认证 · 高分贝本地声光蜂鸣 + 中控屏远程联动预警',
        '个',
        149,
        ['kitchen:1:厨房吊顶火灾烟雾监测'],
      ),
      item(
        'mj',
        'sensor-contact',
        '小米',
        'MI-DOOR-SENSOR-2',
        '小米门窗传感器 2',
        '霍尔磁感应 + 光照检测 · 联动开窗关空调与离家布防入侵提醒',
        '个',
        59,
        ['entrance_art:1:入户门开合状态检测', 'living_room:1:客厅落地窗开窗停空调联动'],
      ),
      item(
        'mj',
        'hvac-vrf',
        '苏米',
        'SUMI-MESH2-0-4',
        '苏米中央空调控制器 Mesh 2.0（多联机 VRF 网关）',
        '直连大金/日立/格力/美的等主流多联机 485 总线 · 接管全屋内机分区控温',
        '台',
        1799,
        ['living_room:1:全屋多联机中央空调总线中枢'],
      ),
      item(
        'mj',
        'heating-zone',
        '苏米',
        'SUMI-MESH2-0-5',
        '苏米温控器 Mesh 2.0（三合一分室地暖温控）',
        '86 盒玻璃面板 · 5 区独立控温 + 离家低温防冻节能 + 飘雪自动预热',
        '个',
        299,
        [
          'living_room:1:客厅水地暖独立温控区',
          'dining_room:1:餐厅水地暖独立温控区',
          'master_bedroom:1:主卧水地暖独立温控区',
          'multifunction_room:1:多功能房地台温控区',
          'bedroom_2:1:次卧水地暖独立温控区',
        ],
      ),
      item(
        'mj',
        'net-router',
        'H3C',
        'H3C-BR3000W',
        'H3C 小贝 BR3000W 无线路由 AC 一体机',
        'Wi-Fi 6 主路由 + 内置 AC 漫游控制器 · 统一管理全屋 AP 无缝切换',
        '台',
        599,
        ['living_room:1:客厅弱电/影音区主路由节点'],
      ),
      item(
        'mj',
        'net-poe',
        'H3C',
        'H3C-MINI-S8G-P',
        'H3C Mini S8G-P PoE 交换机',
        '内置于玄关弱电箱（mep_weak_box）· 8 路全千兆稳定驱动全部吸顶与面板 AP',
        '台',
        349,
        ['entrance_art:1:内置于玄关 3D 弱电箱集中供电'],
      ),
      item(
        'mj',
        'net-ceiling-ap',
        'H3C',
        'H3C-BE1800-CEILING',
        'H3C 小贝 BE1800 吸顶 AP',
        '吊顶隐形双频 Wi-Fi · PoE 单线供电 · 覆盖客餐厅与厨房西翼核心区',
        '台',
        499,
        ['dining_room:1:客餐厅中央吸顶主节点', 'kitchen:1:厨房与西翼过道吸顶节点'],
      ),
      item(
        'mj',
        'net-panel-ap',
        'H3C',
        'H3C-BA3000L',
        'H3C 小贝 BA3000L 面板 AP',
        '86 盒入墙超薄千兆 Wi-Fi 6 面板 · 卧室与玄关零穿墙死角满格覆盖',
        '台',
        329,
        [
          'master_bedroom:1:主卧墙面 86 面板 AP',
          'multifunction_room:1:多功能房 86 面板 AP',
          'bedroom_2:1:次卧 86 面板 AP',
          'entrance_art:1:玄关走廊 86 面板 AP',
        ],
      ),
      item(
        'mj',
        'lock',
        '小米',
        'MI-LOCK-4-PRO',
        '小米智能门锁 4 Pro（3D 人脸）',
        '3D 结构光人脸 + 掌静脉 + 室内猫眼大屏 · 开锁即触发玄关归家剧本',
        '套',
        2499,
        ['entrance_art:1:入户大门智能锁'],
      ),
      item(
        'mj',
        'hub',
        '小米',
        'XIAOMI-GATEWAY-ZHONGSHU',
        '小米中枢网关（本地边缘中枢）',
        'RJ45 有线直连 · 断外网仍稳定执行本地自动化与全屋蓝牙 Mesh 调度',
        '台',
        314,
        ['dining_room:1:全屋核心边缘中枢'],
      ),
    ],
    services: [
      svc(
        'mj-srv-design',
        '深化点位施工图与 2 次现场水电 / 木工交底',
        '输出全屋强弱电/灯位/窗帘盒/AP 预埋深化图，水电定位与吊顶木工阶段各到场交底 1 次',
        '1 项',
        1200,
      ),
      svc(
        'mj-srv-install',
        '全屋安装、组网、自动化编程联调与 2 年质保',
        '含全部智能设备安装、全屋 Wi-Fi 漫游调优、6 大场景剧本编写验收与 2 年售后质保',
        '1 项',
        2800,
      ),
    ],
  },
  {
    id: 'aqara_flagship',
    name: 'Aqara 绿米旗舰 · 易来 Pro · 锐捷 专业版',
    shortName: 'Aqara 旗舰版',
    badge: '旗舰升级',
    tagline: '原生 Apple Home + Matter/Thread 旗舰生态 · 博物馆级 Ra99 光学与 Wi-Fi 7 组网',
    warrantyLabel: '3 年精装级上门联调质保',
    highlights: [
      '易来 T4 3.0 Ra99 高显指光学 + A1 COB 608珠无光斑灯带',
      'Aqara S1 Plus + H1 Pro + FP2 毫米波空间分区 + Apple Home Key',
      '锐捷商用级 PoE AC 网关 + Wi-Fi 7 吸顶 AP 与企业级面板 AP',
    ],
    items: [
      item(
        'aq',
        'light-downlight',
        'Yeelight Pro',
        'XLSX-CLEAN-0070',
        'Yeelight T4 3.0 智能筒灯（12W / Ra99）',
        '博物馆级 Ra99 显色 · 普瑞芯片 50° 哑黑防眩杯 · 0.1% 深度丝滑调光',
        '盏',
        229,
        [
          'living_room:6:客厅主洗墙与聚焦射灯',
          'dining_room:2:岛台重点餐桌光学射灯',
          'master_bedroom:4:主卧与衣帽间防眩射灯',
          'multifunction_room:2:书桌与地台护眼射灯',
          'bedroom_2:2:次卧无主灯射灯',
          'kitchen:2:厨房操作台防油雾射灯',
          'entrance_art:1:时光一隅端景重点洗墙',
          'master_bath:1:主卫防潮高显指射灯',
          'public_bath:1:公卫防潮高显指射灯',
          'homemaking_cloak:1:家政区高显指筒灯',
        ],
      ),
      item(
        'aq',
        'light-strip',
        'Yeelight Pro',
        'XLSX-CLEAN-0033',
        'Yeelight A1 COB 608珠灯带（24V / Ra97）',
        '1 米/套（共 36 米）· 高密度 608 珠/米无颗粒光斑 · 2700K–6500K 柔和线性洗墙',
        '套',
        42,
        [
          'living_room:10:客厅悬浮吊顶与电视墙灯槽（10 米）',
          'dining_room:4:岛台与餐边柜线性光带（4 米）',
          'master_bedroom:8:主卧床头与衣帽间展柜（8 米）',
          'multifunction_room:6:地台悬浮与书架线性光（6 米）',
          'bedroom_2:3:次卧衣柜与学习区灯带（3 米）',
          'kitchen:3:吊柜底部台面补光（3 米）',
          'master_bath:1:主卫镜柜氛围灯带（1 米）',
          'public_bath:1:公卫镜柜氛围灯带（1 米）',
        ],
      ),
      item(
        'aq',
        'light-driver',
        'Yeelight Pro',
        'XLSX-CLEAN-0035',
        'Yeelight A1 智能电源驱动 150W',
        '单台 150W 大功率深度调光驱动 · 电影级缓亮缓灭曲线（官方计量单位：盏）',
        '盏',
        352,
        [
          'living_room:2:客厅主槽与电视墙独立驱动',
          'dining_room:1:餐区与双卫镜柜驱动',
          'master_bedroom:1:主卧套房驱动',
          'multifunction_room:1:多功能房地台驱动',
          'kitchen:1:厨房与次卧驱动',
        ],
      ),
      item(
        'aq',
        'panel-10',
        'Aqara',
        'AQ-MAGIC-S1-PLUS',
        'Aqara 妙控屏 S1 Plus（全景中控屏）',
        '6.9 寸全面屏 + 接近唤醒 + 3 路控灯 · 原生接入 Apple Home 与全屋可视化总控',
        '台',
        3280,
        ['dining_room:1:客餐厅中心主控墙'],
      ),
      item(
        'aq',
        'panel-4',
        'Aqara',
        'AQARA-妙控开关-S1E',
        'Aqara 妙控开关 S1E（4寸触控屏）',
        '标准 86 盒直装 · 3 路实体负载 + 6 组无线情景卡片 + 自定义主题',
        '个',
        289,
        ['master_bedroom:1:主卧入口妙控屏', 'multifunction_room:1:多功能房入口妙控屏'],
      ),
      item(
        'aq',
        'sw-1',
        'Aqara',
        'AQARA-智能墙壁开关-H1-PRO-零火-单键版',
        'Aqara 智能墙壁开关 H1 Pro（零火·单键版）',
        'Zigbee 3.0 极速本地响应 · 火星技术防断电 · AG 亲肤防眩玻璃面板',
        '个',
        489,
        [
          'master_bedroom:1:主卧床头控光',
          'bedroom_2:1:次卧床头控光',
          'master_bath:1:主卫门口控制',
          'homemaking_cloak:1:家政间门口控制',
        ],
      ),
      item(
        'aq',
        'sw-2',
        'Aqara',
        'AQARA-智能墙壁开关-H1-PRO-零火-双键版',
        'Aqara 智能墙壁开关 H1 Pro（零火·双键版）',
        'Zigbee 3.0 双路继电器 · 电量统计与安全过温保护',
        '个',
        499,
        ['bedroom_2:1:次卧门口双控', 'kitchen:1:厨房门口双控', 'public_bath:1:公卫照明与排风双控'],
      ),
      item(
        'aq',
        'sw-3',
        'Aqara',
        'AQ-H1PRO-3G-NEUTRAL',
        'Aqara 智能墙壁开关 H1 Pro 三键零火',
        'Zigbee 3.0 三路负载 · 支持无线情景模式与渐变微光指示',
        '个',
        429,
        [
          'dining_room:1:餐厅岛台三路控光',
          'master_bedroom:1:主卧入口三路控光',
          'multifunction_room:1:多功能房三路控光',
        ],
      ),
      item(
        'aq',
        'sw-4',
        'Aqara',
        'AQARA-妙控开关-S1E',
        'Aqara 妙控开关 S1E（情景主控）',
        '3 路零火继电器 + 6 无线情景键 · 客厅与玄关一键触发归家、影院与离家布防',
        '个',
        289,
        ['living_room:1:客厅情景主控', 'entrance_art:1:玄关一键归家/离家'],
      ),
      item(
        'aq',
        'curtain-motor',
        'Aqara',
        'AQARA-智能窗帘电机-C2',
        'Aqara 智能窗帘电机 C2',
        '大扭力 2.0N·m 静音直驱 · 对应 3D 4 组窗帘洞口（客/主卧双轨×2 + 次卧/多功能房单轨×1）',
        '个',
        819,
        [
          'living_room:2:客厅落地窗布+纱双轨（WIN_LIVING）',
          'master_bedroom:2:主卧飘窗布+纱双轨（WIN_MASTER）',
          'multifunction_room:1:多功能房单轨电机（WIN_MULTI）',
          'bedroom_2:1:次卧单轨电机（WIN_BED2）',
        ],
      ),
      item(
        'aq',
        'curtain-track',
        '定制',
        { note: '定制轨道辅材 · 按实测窗宽米数核算，非标准商品 SKU' },
        '定制静音铝合金窗帘轨道（重型顺滑款）',
        '定制轨道辅材 · 按实测窗宽米数核算（非标准商品 SKU）· 静音纳米走珠适配厚遮光帘',
        '米',
        118,
        [
          'living_room:6:双轨各 3.0 米',
          'master_bedroom:6:双轨各 3.0 米',
          'multifunction_room:3:单轨 3.0 米',
          'bedroom_2:3:单轨 3.0 米',
        ],
      ),
      item(
        'aq',
        'sensor-presence',
        'Aqara',
        'AQ-PRESENCE-FP2',
        '绿米人体传感器 FP2（毫米波分区定位）',
        '60GHz 毫米波雷达 · 最多划分 30 个微区域 + 多目标追踪 + 原生 HomeKit',
        '个',
        599,
        [
          'living_room:1:沙发/茶几多区域存在定位',
          'entrance_art:1:玄关进出门方向精准识别',
          'master_bath:1:主卫如厕/淋浴分区防熄灯',
          'public_bath:1:公卫柔和起夜感应',
          'homemaking_cloak:1:家政/鞋帽间存在感应',
        ],
        'living_room',
      ),
      item(
        'aq',
        'sensor-leak',
        'Aqara',
        'AQ-WATER-T1',
        'Aqara 水浸传感器 T1',
        'IP67 级防护 · 0.5mm 积水触发声光报警并联动远程告警',
        '个',
        119,
        ['kitchen:1:厨房水槽底部监测', 'homemaking_cloak:1:家政间洗烘排水监测'],
      ),
      item(
        'aq',
        'sensor-smoke',
        '小米',
        'MI-SMOKE-ALARM-2',
        '小米烟雾报警器 2（跨生态联防）',
        '国家消防认证 · 通过 Matter / 本地联动接入，异常触发声光告警与逃生照明',
        '个',
        149,
        ['kitchen:1:厨房吊顶烟雾预警'],
      ),
      item(
        'aq',
        'sensor-contact',
        '小米',
        'MI-DOOR-SENSOR-2',
        '小米门窗传感器 2（跨生态联动）',
        '霍尔磁感应 + 光照检测 · 跨生态桥接开窗自动停空调与周界安防告警',
        '个',
        59,
        ['entrance_art:1:入户门状态监测', 'living_room:1:客厅落地窗节能联动'],
      ),
      item(
        'aq',
        'hvac-vrf',
        '苏米',
        'SUMI-VRF-PRO',
        '苏米 VRF 空调网关 Pro（多联机 485 总线）',
        '专业多联机 485 总线桥接 · 原生支持 HomeKit 与全屋分区恒温调度',
        '台',
        1999,
        ['living_room:1:全屋中央空调多联机总线网关'],
      ),
      item(
        'aq',
        'heating-zone',
        '苏米',
        'SUMI-MESH2-0-5',
        '苏米温控器 Mesh 2.0（三合一分室地暖温控）',
        '86 盒玻璃面板 · 与 VRF 网关协同分室水地暖控温，支持 Matter / 跨生态接入',
        '个',
        299,
        [
          'living_room:1:客厅水地暖独立温控',
          'dining_room:1:餐厅水地暖独立温控',
          'master_bedroom:1:主卧水地暖独立温控',
          'multifunction_room:1:多功能房地台温控',
          'bedroom_2:1:次卧水地暖独立温控',
        ],
      ),
      item(
        'aq',
        'net-router',
        '锐捷',
        'RUIJIE-EG210G-P-V2',
        '锐捷 PoE 网关 RG-EG210G-P V2',
        '企业级 10 口千兆路由 + 内置 AC 控制器 + 8 口 PoE 供电，带机量 200+',
        '台',
        1253,
        ['living_room:1:全屋核心 AC 路由与主控节点'],
      ),
      item(
        'aq',
        'net-poe',
        '锐捷',
        'RUIJIE-ES205GC-P-E',
        '锐捷 5口千兆 PoE 交换机 RG-ES205GC-P-E',
        '内置于玄关弱电箱（mep_weak_box）· 扩展千兆 PoE 端口保障 Wi-Fi 7 AP 与中控回程',
        '台',
        520,
        ['entrance_art:1:内置于玄关 3D 弱电箱 PoE 扩展'],
      ),
      item(
        'aq',
        'net-ceiling-ap',
        '锐捷',
        'RUIJIE-EAP272-MG',
        '锐捷 Wi-Fi 7 吸顶 AP RG-EAP272(MG)',
        '2.5G 上行双频 Wi-Fi 7 · 毫秒级 AI 漫游 · 覆盖客餐厅与西翼核心区',
        '台',
        860,
        ['dining_room:1:客餐厅中央 Wi-Fi 7 吸顶节点', 'kitchen:1:厨房与西翼过道 Wi-Fi 7 吸顶节点'],
      ),
      item(
        'aq',
        'net-panel-ap',
        '锐捷',
        'RUIJIE-AP180-L-A-V3',
        '锐捷 企业级面板 AP RG-AP180-L-A V3',
        '商用级 86 入墙双频面板 AP · 带下方千兆网口 · 卧室满格高速不掉线',
        '台',
        1188,
        [
          'master_bedroom:1:主卧企业级面板 AP',
          'multifunction_room:1:多功能房企业级面板 AP',
          'bedroom_2:1:次卧企业级面板 AP',
          'entrance_art:1:玄关走廊企业级面板 AP',
        ],
      ),
      item(
        'aq',
        'lock',
        'Aqara',
        'AQ-D200I',
        'Aqara 智能门锁 D200i（3D 结构光人脸）',
        '3D 人脸 + 原生 Apple 家庭钥匙（iPhone/Watch 一碰即开）+ 推拉全自动',
        '套',
        4299,
        ['entrance_art:1:入户门旗舰智能锁'],
      ),
      item(
        'aq',
        'hub',
        'Aqara',
        'AQARA-HUB-M3',
        'Aqara 网关 M3（方舟本地中枢）',
        'Matter Controller + Thread 边界路由 + Zigbee 3.0 + 红外遥控 · 断网容灾',
        '台',
        989,
        ['dining_room:1:全屋 Matter/Zigbee 本地边缘中枢'],
      ),
    ],
    services: [
      svc(
        'aq-srv-design',
        '深化点位施工图与 3 次现场水电 / 木工 / 油漆交底',
        '含强弱电、无主灯光学定位、窗帘盒、485 暖通总线深化图及 3 个关键节点现场复核',
        '1 项',
        1500,
      ),
      svc(
        'aq-srv-install',
        '全屋精装级安装、Apple Home / Aqara 联调与 3 年质保',
        '含设备安装、锐捷 Wi-Fi 7 漫游实测调优、自动化本地容灾联调与 3 年售后质保',
        '1 项',
        3300,
      ),
    ],
  },
] as const

export const QUOTE_ECOSYSTEM_MAP = new Map<QuoteEcosystemId, QuoteEcosystemPlan>(
  QUOTE_ECOSYSTEM_PLANS.map((plan) => [plan.id, plan]),
)

export function getQuoteEcosystemPlan(id: QuoteEcosystemId): QuoteEcosystemPlan {
  return QUOTE_ECOSYSTEM_MAP.get(id) ?? QUOTE_ECOSYSTEM_PLANS[0]!
}

export function computeEcosystemHardwareTotal(plan: QuoteEcosystemPlan): number {
  return plan.items.reduce((sum, line) => sum + line.qty * line.referenceUnitPrice, 0)
}

export function computeEcosystemServiceTotal(plan: QuoteEcosystemPlan): number {
  return plan.services.reduce((sum, s) => sum + s.referencePrice, 0)
}

export function computeEcosystemGrandTotal(plan: QuoteEcosystemPlan): number {
  return computeEcosystemHardwareTotal(plan) + computeEcosystemServiceTotal(plan)
}

export function computeEcosystemPricePerSqm(plan: QuoteEcosystemPlan, areaSqm: number): number {
  if (areaSqm <= 0) return 0
  return Math.round(computeEcosystemGrandTotal(plan) / areaSqm)
}

export interface SystemQuoteGroup {
  systemName: string
  subsystem: SubsystemId
  items: StageQuoteLineItem[]
  subtotal: number
}

export function groupEcosystemItemsBySystem(plan: QuoteEcosystemPlan): SystemQuoteGroup[] {
  const order: string[] = []
  const map = new Map<string, SystemQuoteGroup>()
  for (const line of plan.items) {
    let group = map.get(line.systemName)
    if (!group) {
      group = {
        systemName: line.systemName,
        subsystem: line.subsystem,
        items: [],
        subtotal: 0,
      }
      map.set(line.systemName, group)
      order.push(line.systemName)
    }
    group.items.push(line)
    group.subtotal += line.qty * line.referenceUnitPrice
  }
  return order.map((name) => map.get(name)!)
}

export interface RoomQuoteLineEntry {
  itemId: string
  systemName: string
  brand: string
  catalogSku?: string
  catalogNote?: string
  productName: string
  qty: number
  unit: string
  referenceUnitPrice: number
  subtotal: number
  note?: string
}

export interface RoomQuoteGroup {
  roomId: string
  roomName: string
  areaSqm: number
  deviceCount: number
  subtotal: number
  entries: RoomQuoteLineEntry[]
}

export function groupEcosystemItemsByRoom(
  plan: QuoteEcosystemPlan,
  rooms: readonly { id: string; name: string; areaSqm: number }[],
): RoomQuoteGroup[] {
  const map = new Map<string, RoomQuoteGroup>()
  for (const room of rooms) {
    map.set(room.id, {
      roomId: room.id,
      roomName: room.name,
      areaSqm: room.areaSqm,
      deviceCount: 0,
      subtotal: 0,
      entries: [],
    })
  }
  for (const line of plan.items) {
    for (const alloc of line.roomAllocations) {
      const group = map.get(alloc.roomId)
      if (!group) continue
      const subtotal = alloc.qty * line.referenceUnitPrice
      group.deviceCount += alloc.qty
      group.subtotal += subtotal
      group.entries.push({
        itemId: line.id,
        systemName: line.systemName,
        brand: line.brand,
        catalogSku: line.catalogSku,
        catalogNote: line.catalogNote,
        productName: line.productName,
        qty: alloc.qty,
        unit: line.unit,
        referenceUnitPrice: line.referenceUnitPrice,
        subtotal,
        note: alloc.note,
      })
    }
  }
  return rooms.map((r) => map.get(r.id)!).filter((g) => g.entries.length > 0)
}

export interface LinkableHomeAppliance {
  id: string
  name: string
  roomId: string
  roomName: string
  linkageNote: string
}

/** 3D 样板内已联动展示的既有家电（单列说明，绝不混入硬装预算） */
export const LINKABLE_HOME_APPLIANCES: readonly LinkableHomeAppliance[] = [
  {
    id: 'app-tv',
    name: '75 寸客厅智能电视',
    roomId: 'living_room',
    roomName: '客厅',
    linkageNote: '接入影院模式：自动息灯闭帘并点亮电视背墙氛围光',
  },
  {
    id: 'app-fridge',
    name: 'U 型厨房双开门智能冰箱',
    roomId: 'kitchen',
    roomName: 'U 型厨房',
    linkageNote: '支持离家节能状态同步与门未关严语音播报提醒',
  },
  {
    id: 'app-washer',
    name: '家政间滚筒洗烘一体机',
    roomId: 'homemaking_cloak',
    roomName: '家政 / 鞋帽间',
    linkageNote: '洗烘完成全屋中控屏播报，配合水浸传感漏水即时预警',
  },
  {
    id: 'app-hood',
    name: '厨房超薄智能抽油烟机',
    roomId: 'kitchen',
    roomName: 'U 型厨房',
    linkageNote: '烟灶联动自动强排，同步拉升吊柜手扫补光亮度',
  },
  {
    id: 'app-purifier',
    name: '客厅智能空气净化器',
    roomId: 'living_room',
    roomName: '客厅',
    linkageNote: 'PM2.5 超标自动启动净风循环，与中央空调新风协同',
  },
] as const

export type SceneBindingKind =
  | 'point_item'
  | 'curtain_opening_group'
  | 'enclosure_mount'
  | 'opening_lock'

export interface SceneEntityBinding {
  /** 对应 twin-3d/src/demos/referenceResidence.ts 中的真实实体 ID（item.id 或 opening.id） */
  sceneEntityId: string
  /** 对应 3D 场景中的房间 ID */
  roomId: string
  /** 绑定方式：点位一对一 / 窗洞单双轨电机组 / 弱电箱内嵌承载 / 入户门洞智能锁 */
  bindingKind: SceneBindingKind
  /** 该 3D 实体对应的报价硬件件数（如双轨窗洞 = 2 台电机，单轨窗洞 = 1 台电机） */
  units: number
  /** 简明工程说明 */
  note: string
}

function bind(
  sceneEntityId: string,
  roomId: string,
  note: string,
  bindingKind: SceneBindingKind = 'point_item',
  units = 1,
): SceneEntityBinding {
  return { sceneEntityId, roomId, bindingKind, units, note }
}

/**
 * 示范户型（reference_residence_110）报价行后缀到 3D 实景实体的确定性映射表。
 * 两套生态（mj-* / aq-*）共享同一套物理建筑与 3D 场景点位，确保 12 开关、3 智屏、
 * 7 无线 Wi-Fi 节点、1 台弱电箱内 PoE 交换机、4 组窗洞（2 双轨 + 2 单轨 = 6 台窗帘电机）
 * 与 1 套入户智能锁均可被单测与独立验收脚本机器复核。
 */
export const SCENE_ENTITY_BINDINGS_BY_LINE_SUFFIX: Readonly<
  Record<string, readonly SceneEntityBinding[]>
> = {
  '-panel-10': [bind('mep_living_panel_10', 'dining_room', '客餐厅中心位 10 寸总控屏')],
  '-panel-4': [
    bind('mep_master_panel_4', 'master_bedroom', '主卧入口 4 寸智慧屏'),
    bind('mep_multi_panel_4', 'multifunction_room', '多功能房入口 4 寸智慧屏'),
  ],
  '-sw-1': [
    bind('mep_master_bed_switch', 'master_bedroom', '主卧床头单开'),
    bind('mep_bed2_bedside_switch', 'bedroom_2', '次卧床头单开'),
    bind('mep_mbath_switch', 'master_bath', '主卫单开'),
    bind('mep_home_switch', 'homemaking_cloak', '家政/鞋帽间单开'),
  ],
  '-sw-2': [
    bind('mep_bed2_switch', 'bedroom_2', '次卧入口双开'),
    bind('mep_kit_switch', 'kitchen', '厨房入口双开'),
    bind('mep_pbath_switch', 'public_bath', '公卫双开'),
  ],
  '-sw-3': [
    bind('mep_dining_switch', 'dining_room', '餐厅三开'),
    bind('mep_master_switch', 'master_bedroom', '主卧入口三开'),
    bind('mep_multi_switch', 'multifunction_room', '多功能房入口三开'),
  ],
  '-sw-4': [
    bind('mep_living_switch', 'living_room', '客厅四开情景主控'),
    bind('mep_entry_switch', 'entrance_art', '玄关四开归家/离家总控'),
  ],
  '-curtain-motor': [
    bind(
      'WIN_LIVING',
      'living_room',
      '客厅 2710mm 落地窗双轨（布+纱 2 台电机，对应 3D 窗帘组 curtain_WIN_LIVING）',
      'curtain_opening_group',
      2,
    ),
    bind(
      'WIN_MASTER',
      'master_bedroom',
      '主卧 2065mm 飘窗双轨（布+纱 2 台电机，对应 3D 窗帘组 curtain_WIN_MASTER）',
      'curtain_opening_group',
      2,
    ),
    bind(
      'WIN_MULTI',
      'multifunction_room',
      '多功能房 1765mm 东窗单轨（1 台电机，对应 3D 窗帘组 curtain_WIN_MULTI）',
      'curtain_opening_group',
      1,
    ),
    bind(
      'WIN_BED2',
      'bedroom_2',
      '次卧 1485mm 西窗单轨（1 台电机，对应 3D 窗帘组 curtain_WIN_BED2）',
      'curtain_opening_group',
      1,
    ),
  ],
  '-net-router': [bind('mep_living_wifi_router', 'living_room', '客厅主路由 / AC 核心网关')],
  '-net-poe': [
    bind(
      'mep_weak_box',
      'entrance_art',
      '内置于玄关 3D 弱电信息箱（mep_weak_box），集中为全屋 6 台 AP 供电',
      'enclosure_mount',
      1,
    ),
  ],
  '-net-ceiling-ap': [
    bind('mep_dining_wifi_ap', 'dining_room', '餐厅吊顶吸顶 AP'),
    bind('mep_kitchen_wifi_ap', 'kitchen', '厨房/西翼过道吸顶 AP'),
  ],
  '-net-panel-ap': [
    bind('mep_master_wifi_panel', 'master_bedroom', '主卧 86 面板 AP'),
    bind('mep_multi_wifi_panel', 'multifunction_room', '多功能房 86 面板 AP'),
    bind('mep_bed2_wifi_panel', 'bedroom_2', '次卧 86 面板 AP'),
    bind('mep_entry_wifi_panel', 'entrance_art', '玄关 86 面板 AP'),
  ],
  '-lock': [
    bind(
      'D_ENTRY',
      'entrance_art',
      '入户大门 3D 人脸智能锁（对应 3D 锁实体 lock_D_ENTRY）',
      'opening_lock',
      1,
    ),
  ],
}

export function getSceneEntityBindingsForQuoteLine(lineId: string): readonly SceneEntityBinding[] {
  for (const [suffix, bindings] of Object.entries(SCENE_ENTITY_BINDINGS_BY_LINE_SUFFIX)) {
    if (lineId.endsWith(suffix)) return bindings
  }
  return []
}

export interface AutomationScriptStep {
  id: string
  /** 简短动作名（展示在逐条演示步骤行标题） */
  label: string
  /** 一句话大白话说明（当前步正在执行的具体效果） */
  detail: string
  /** 该步骤专属的真实 3D 指令（推进到该步时即时下发，严禁提前合并下发） */
  commands: readonly Twin3dDeviceCommand[]
  /** 本步骤演播停留时长（约 1150–1350ms，便于人眼清晰看懂联动反馈） */
  durationMs: number
}

export interface AutomationScriptSpec {
  id: string
  code: string
  title: string
  /** 主页 2×3 控台紧凑 4 字按钮标题 */
  shortTitle: string
  tag: string
  trigger: string
  actions: readonly string[]
  /** 逐条可视演示引擎驱动的结构化步骤列表 */
  steps: readonly AutomationScriptStep[]
  devices: readonly string[]
  /** 一键在 3D 场景触发对应模式/天气或精确设备指令序列预览 */
  previewMode?: HomeModeId
  previewTimeOfDay?: TimeOfDayId
  previewWeather?: HomeWeatherId
  previewCommands?: readonly Twin3dDeviceCommand[]
  /** 执行自定义指令剧本后在首页状态卡同步展示的实景运行摘要 */
  previewSummary?: string
  focusRoomId: string
  previewLabel: string
}

const ALL_ROOM_LIGHT_IDS = [
  'light_living_room',
  'light_dining_room',
  'light_master_bedroom',
  'light_multifunction_room',
  'light_bedroom_2',
  'light_kitchen',
  'light_entrance_art',
  'light_master_bath',
  'light_public_bath',
  'light_homemaking_cloak',
] as const

const ALL_STRIP_IDS = [
  'strip_ceiling_cove',
  'strip_tv_backdrop',
  'strip_bed_headboard',
  'strip_cabinet_under',
] as const

const ALL_CURTAIN_IDS = [
  'curtain_WIN_LIVING',
  'curtain_WIN_MASTER',
  'curtain_WIN_MULTI',
  'curtain_WIN_BED2',
] as const

const lightCmd = (
  id: string,
  on: boolean,
  brightness?: number,
  kelvin?: number,
): Twin3dDeviceCommand => ({
  type: 'light',
  id,
  on,
  ...(brightness !== undefined ? { brightness } : {}),
  ...(kelvin !== undefined ? { kelvin } : {}),
})

const stripCmd = (
  id: string,
  on: boolean,
  brightness?: number,
  kelvin?: number,
): Twin3dDeviceCommand => ({
  type: 'light_strip',
  id,
  on,
  ...(brightness !== undefined ? { brightness } : {}),
  ...(kelvin !== undefined ? { kelvin } : {}),
})

const curtainCmd = (id: string, openPercent: number): Twin3dDeviceCommand => ({
  type: 'curtain',
  id,
  openPercent,
})

const allLightsOff = (): Twin3dDeviceCommand[] =>
  ALL_ROOM_LIGHT_IDS.map((id) => lightCmd(id, false))
const allStripsOff = (): Twin3dDeviceCommand[] => ALL_STRIP_IDS.map((id) => stripCmd(id, false))
const allCurtains = (openPercent: number): Twin3dDeviceCommand[] =>
  ALL_CURTAIN_IDS.map((id) => curtainCmd(id, openPercent))
const hazardsClear = (): Twin3dDeviceCommand[] => [
  { type: 'security.hazard', id: 'leak_kitchen', triggered: false },
  { type: 'security.hazard', id: 'smoke_kitchen', triggered: false },
]

function step(
  id: string,
  label: string,
  detail: string,
  durationMs: number,
  commands: readonly Twin3dDeviceCommand[],
): AutomationScriptStep {
  return { id, label, detail, durationMs, commands }
}

/** 6 套真实可落地全屋自动化联动剧本（主页 2×3 控台与方案抽屉 Tab 2 单源共享，支持逐条实时联动演示） */
export const AUTOMATION_SCRIPTS: readonly AutomationScriptSpec[] = [
  {
    id: 'script-welcome-home',
    code: '01',
    title: '归家欢迎',
    shortTitle: '归家欢迎',
    tag: '高频日常',
    trigger: '室外 3D 人脸门锁识别开锁 + 日落时段（18:00 后）',
    actions: [
      '3D 人脸门锁解锁开门并自动撤防',
      '玄关与客餐厅无主灯及灯槽 2 秒缓亮至 3500K 迎宾暖白光',
      '客厅与主卧双轨电动窗帘平滑拉开至舒适采光位',
      '中央空调启动 24°C 舒适送风，空气净化器自动进入巡航',
    ],
    steps: [
      step(
        'welcome-unlock',
        '3D 人脸门锁解锁开门',
        '入户门锁核验通过，安防自动撤防并平开入户门迎宾',
        1200,
        [
          { type: 'security.arm', armMode: 'disarmed' },
          ...hazardsClear(),
          { type: 'security.lock', id: 'lock_D_ENTRY', locked: false },
          { type: 'security.contact', id: 'contact_D_ENTRY', open: true },
        ],
      ),
      step(
        'welcome-lights',
        '客餐厅无主灯缓亮 3500K',
        '玄关端景、吊顶灯槽与餐厨防眩射灯柔和渐亮至迎宾暖白光',
        1300,
        [
          lightCmd('light_entrance_art', true, 86, 3500),
          lightCmd('light_living_room', true, 78, 3500),
          lightCmd('light_dining_room', true, 76, 3400),
          stripCmd('strip_ceiling_cove', true, 76, 3400),
          stripCmd('strip_tv_backdrop', true, 72, 3200),
          stripCmd('strip_cabinet_under', true, 78, 3300),
          { type: 'baseboard', on: true, brightness: 46 },
        ],
      ),
      step(
        'welcome-curtains',
        '双轨电动窗帘拉开',
        '客厅落地窗与主卧飘窗电动窗帘平滑展开至通透采光位',
        1300,
        [
          curtainCmd('curtain_WIN_LIVING', 85),
          curtainCmd('curtain_WIN_MASTER', 72),
          curtainCmd('curtain_WIN_MULTI', 80),
        ],
      ),
      step(
        'welcome-hvac',
        '中央空调 24°C 舒适送风',
        '客厅多联机 VRF 空调与空气净化器启动，入户门随后关闭归位',
        1200,
        [
          { type: 'ac', id: 'ac_central_living_room', on: true, mode: 'cool', targetTemp: 24 },
          { type: 'appliance', id: 'appliance_living_air_purifier', on: true, mode: 'auto' },
          { type: 'security.contact', id: 'contact_D_ENTRY', open: false },
        ],
      ),
    ],
    devices: ['3D 人脸智能门锁', '玄关存在传感器', '客餐厅灯槽/射灯', '电动窗帘', 'VRF 空调网关'],
    previewMode: 'home',
    previewSummary: '归家欢迎 · 开锁撤防 · 3500K 迎宾暖白光 · 双轨窗帘展开 · 24°C 舒适送风',
    focusRoomId: 'entrance_art',
    previewLabel: '3D 逐条演示归家欢迎',
  },
  {
    id: 'script-cinema',
    code: '02',
    title: '家庭影院',
    shortTitle: '家庭影院',
    tag: '影音氛围',
    trigger: '中控屏 / 客厅四开一键「影院」或语音「我要看电影」',
    actions: [
      '客餐厅防眩主射灯平滑渐暗关闭，保留电视背墙 2700K 氛围灯带',
      '客厅落地窗与主卧飘窗双轨窗帘静音合拢遮光',
      '联动点亮 75 寸客厅电视并切换净化器静音观影档',
    ],
    steps: [
      step(
        'cinema-lights',
        '主灯渐暗，保留背墙氛围灯',
        '关闭客餐厅顶面防眩射灯防屏幕反光，保留 2700K 电视背墙与踢脚线柔光',
        1250,
        [
          { type: 'security.arm', armMode: 'disarmed' },
          ...hazardsClear(),
          lightCmd('light_living_room', false),
          lightCmd('light_dining_room', false),
          lightCmd('light_entrance_art', false),
          lightCmd('light_kitchen', false),
          stripCmd('strip_ceiling_cove', true, 18, 2700),
          stripCmd('strip_tv_backdrop', true, 60, 2700),
          { type: 'baseboard', on: true, brightness: 22 },
        ],
      ),
      step(
        'cinema-curtains',
        '双轨电动窗帘静音闭合',
        '客厅落地窗与主卧遮光帘自动合拢，隔绝外部杂散光干扰',
        1350,
        [
          curtainCmd('curtain_WIN_LIVING', 0),
          curtainCmd('curtain_WIN_MASTER', 0),
          curtainCmd('curtain_WIN_MULTI', 0),
        ],
      ),
      step(
        'cinema-tv',
        '75 寸客厅电视点亮观影',
        '客厅 75 寸电视光屏开启，空气净化器同步切入静音低噪档位',
        1250,
        [
          { type: 'tv', id: 'tv_living_tv_wall', on: true },
          { type: 'appliance', id: 'appliance_living_air_purifier', on: true, mode: 'quiet' },
        ],
      ),
    ],
    devices: ['10 寸中控屏', '客厅四开情景开关', '电视墙低压灯带', '双轨窗帘电机', '客厅电视'],
    previewMode: 'cinema',
    previewSummary: '家庭影院 · 主灯渐暗留背墙氛围灯 · 窗帘静音闭合 · 75 寸客厅电视点亮',
    focusRoomId: 'living_room',
    previewLabel: '3D 逐条演示家庭影院',
  },
  {
    id: 'script-guest-welcome',
    code: '03',
    title: '亲友会客',
    shortTitle: '亲友会客',
    tag: '明朗待客',
    trigger: '10 寸中控屏一键「亲友会客」或客厅情景面板触发',
    actions: [
      '客餐厅、玄关与展柜无主灯拉升至全景明亮 4000K 通透色温',
      '全屋客厅与卧区双轨电动窗帘 100% 全开引入开阔视野',
      '客厅空气净化器强效净风 + 中央空调 23.5°C 清爽送风',
    ],
    steps: [
      step(
        'guest-bright-4000k',
        '客餐全景明亮 4000K',
        '客餐厅防眩射灯、吊顶灯槽与展柜灯带同步提亮至 4000K 清澈待客光',
        1250,
        [
          { type: 'security.arm', armMode: 'disarmed' },
          ...hazardsClear(),
          lightCmd('light_living_room', true, 96, 4000),
          lightCmd('light_dining_room', true, 94, 4000),
          lightCmd('light_entrance_art', true, 90, 4000),
          lightCmd('light_kitchen', true, 85, 4000),
          stripCmd('strip_ceiling_cove', true, 92, 4000),
          stripCmd('strip_cabinet_under', true, 92, 4000),
          { type: 'tv', id: 'tv_living_tv_wall', on: false },
        ],
      ),
      step(
        'guest-curtains-open',
        '全屋电动窗帘 100% 全开',
        '客厅落地窗、主卧飘窗与多功能房窗帘全部展开，放大空间通透感',
        1300,
        [
          curtainCmd('curtain_WIN_LIVING', 100),
          curtainCmd('curtain_WIN_MASTER', 100),
          curtainCmd('curtain_WIN_MULTI', 100),
        ],
      ),
      step(
        'guest-purifier-ac',
        '空气净化器强效净风 + 新风空调',
        '启动客厅净化器强效净风循环，中央空调稳定输出 23.5°C 鲜风',
        1250,
        [
          { type: 'appliance', id: 'appliance_living_air_purifier', on: true, mode: 'boost' },
          { type: 'ac', id: 'ac_central_living_room', on: true, mode: 'cool', targetTemp: 23.5 },
        ],
      ),
    ],
    devices: ['10 寸中控屏', '客餐厅防眩射灯', '双轨电动窗帘', '空气净化器', 'VRF 空调网关'],
    previewMode: 'guest',
    previewSummary: '亲友会客 · 全景明亮 4000K · 窗帘 100% 全开 · 净化器强效净风与 23.5°C 空调',
    focusRoomId: 'living_room',
    previewLabel: '3D 逐条演示亲友会客',
  },
  {
    id: 'script-gentle-night',
    code: '04',
    title: '柔和起夜',
    shortTitle: '柔和起夜',
    tag: '无感呵护',
    trigger: '23:00–06:00 期间，主卧 / 公卫毫米波存在传感触发',
    actions: [
      '全屋进入静音夜态并维持居家布防，关闭全部刺眼顶面射灯',
      '自动开启床头底槽、踢脚线与卫浴镜柜 20% 2700K 防刺眼微光',
      '主卧存在感应持续亮起追踪动线，回床 3 分钟后自动缓灭归暗',
    ],
    steps: [
      step(
        'night-quiet-base',
        '全屋转入静音夜态与居家布防',
        '关闭顶面主灯、卫浴强光与客厅电视，切入安静低耗夜间守候态',
        1200,
        [
          { type: 'scene', sceneId: 'night' },
          ...hazardsClear(),
          lightCmd('light_master_bath', false),
          lightCmd('light_public_bath', false),
          { type: 'tv', id: 'tv_living_tv_wall', on: false },
          { type: 'ac', id: 'ac_central_living_room', on: false },
        ],
      ),
      step(
        'night-soft-2700k',
        '床头 / 踢脚线 / 卫浴 20% 2700K 微光',
        '点亮低位柔和夜灯引导动线，不打扰家人睡眠、彻底告别刺眼眩光',
        1300,
        [
          stripCmd('strip_bed_headboard', true, 20, 2700),
          stripCmd('strip_cabinet_under', true, 20, 2700),
          { type: 'baseboard', on: true, brightness: 20 },
        ],
      ),
      step(
        'night-presence-radar',
        '主卧毫米波存在感应亮起守护',
        '24GHz/60GHz 雷达持续感知起夜人影，人员返回卧床后自动平滑缓灭',
        1200,
        [{ type: 'security.presence', id: 'presence_master_bedroom', occupied: true }],
      ),
    ],
    devices: ['顶装毫米波存在传感器', '低压调光驱动与灯带', '踢脚线夜灯', '本地边缘中枢网关'],
    previewCommands: [
      { type: 'scene', sceneId: 'night' },
      lightCmd('light_master_bath', false),
      lightCmd('light_public_bath', false),
      stripCmd('strip_bed_headboard', true, 20, 2700),
      stripCmd('strip_cabinet_under', true, 20, 2700),
      { type: 'baseboard', on: true, brightness: 20 },
      { type: 'security.presence', id: 'presence_master_bedroom', occupied: true },
    ],
    previewSummary: '柔和起夜 · 床头与卫浴灯带 20% 2700K 微光 · 顶灯全关 · 居家布防',
    focusRoomId: 'master_bedroom',
    previewLabel: '3D 逐条演示柔和起夜',
  },
  {
    id: 'script-away-guard',
    code: '05',
    title: '离家布防',
    shortTitle: '离家布防',
    tag: '安全节能',
    trigger: '玄关四开「离家」键或门外反锁上提锁舌',
    actions: [
      '全屋 10 区所有筒射灯、线性灯带与客厅电视一键熄灭',
      '全屋 4 组电动窗帘统一合拢，中央空调与水地暖切换节能待机',
      '入户门锁落锁反锁，安防布防警戒与摄像头巡航全面激活',
    ],
    steps: [
      step(
        'away-lights-tv-off',
        '全屋熄灯并关闭电视',
        '熄灭 10 间功能区所有主灯、暗藏灯带、踢脚线微光与客厅电视',
        1200,
        [
          ...hazardsClear(),
          ...allLightsOff(),
          ...allStripsOff(),
          { type: 'baseboard', on: false, brightness: 0 },
          { type: 'tv', id: 'tv_living_tv_wall', on: false },
        ],
      ),
      step(
        'away-curtain-hvac',
        '窗帘闭合 + 空调地暖待机',
        '全屋 4 组电动窗帘合拢防晒护隐私，空调、地暖与净化器转入节能待机',
        1300,
        [
          ...allCurtains(0),
          { type: 'ac', id: 'ac_central_living_room', on: false },
          { type: 'ac', id: 'ac_mep_master_ac', on: false },
          { type: 'floor_heating_all', on: false },
          { type: 'appliance', id: 'appliance_living_air_purifier', on: false },
          { type: 'appliance', id: 'appliance_kit_hood', on: false },
        ],
      ),
      step(
        'away-lock-arm',
        '入户门锁反锁布防',
        '入户大门关闭反锁，翡翠绿安防摄像头巡航视锥与周界防线全面开启',
        1250,
        [
          { type: 'security.contact', id: 'contact_D_ENTRY', open: false },
          { type: 'security.lock', id: 'lock_D_ENTRY', locked: true },
          { type: 'security.arm', armMode: 'away_armed' },
        ],
      ),
    ],
    devices: ['入户门锁', '玄关四开情景开关', '全屋开关与窗帘', '门窗传感器', '暖通温控系统'],
    previewMode: 'away',
    previewSummary: '离家布防 · 全屋熄灯关电视 · 闭帘节能待机 · 门锁反锁与安防巡航开启',
    focusRoomId: 'entrance_art',
    previewLabel: '3D 逐条演示离家布防',
  },
  {
    id: 'script-kitchen-safety',
    code: '06',
    title: '厨卫守护',
    shortTitle: '厨卫守护',
    tag: '7×24 守护',
    trigger: '厨房水浸传感器检测到渗水，或吊顶烟雾报警器触发',
    actions: [
      '水浸与烟感红光声光告警毫秒级触发，无外网照常本地执行',
      '厨房与玄关逃生通道照明强制拉亮至 100% 4500K 应急白光',
      '智能抽油烟机自动切换强排档位排烟并同步弹窗通知业主',
    ],
    steps: [
      step(
        'safety-hazard-alarm',
        '水浸 / 烟感红光告警触发',
        '本地边缘中枢毫秒级拉响厨房渗水与烟雾红色告警光效，断网照常生效',
        1250,
        [
          { type: 'security.hazard', id: 'leak_kitchen', triggered: true },
          { type: 'security.hazard', id: 'smoke_kitchen', triggered: true },
        ],
      ),
      step(
        'safety-escape-lights',
        '厨房 / 玄关逃生照明 100%',
        '强制拉满厨房与入户逃生路径 4500K 应急照明，确保视线无盲区',
        1250,
        [
          lightCmd('light_kitchen', true, 100, 4500),
          lightCmd('light_entrance_art', true, 100, 4500),
          lightCmd('light_dining_room', true, 85, 4500),
        ],
      ),
      step(
        'safety-hood-boost',
        '抽油烟机强排启动',
        '厨房超薄油烟机切至爆炒强排档位快速抽烟，同步推送手机告警',
        1250,
        [{ type: 'appliance', id: 'appliance_kit_hood', on: true, mode: 'boost' }],
      ),
    ],
    devices: ['水浸传感器', '烟雾报警器', '10 寸中控屏', '本地边缘中枢网关', '抽油烟机'],
    previewCommands: [
      { type: 'security.hazard', id: 'leak_kitchen', triggered: true },
      { type: 'security.hazard', id: 'smoke_kitchen', triggered: true },
      lightCmd('light_kitchen', true, 100, 4500),
      lightCmd('light_entrance_art', true, 100, 4500),
      { type: 'appliance', id: 'appliance_kit_hood', on: true, mode: 'boost' },
    ],
    previewSummary: '厨卫守护 · 水浸/烟感声光告警 · 厨房玄关逃生照明 100% · 油烟机强排',
    focusRoomId: 'kitchen',
    previewLabel: '3D 逐条演示厨卫守护',
  },
] as const

export interface RoughInStandardSpec {
  id: string
  code: string
  trade: string
  title: string
  hardSpecs: readonly string[]
  pitfallNote: string
}

/** Tab 3 · 5 大真实水电预留与施工交底硬参数 */
export const ROUGH_IN_STANDARDS: readonly RoughInStandardSpec[] = [
  {
    id: 'ri-switch-box',
    code: '01',
    trade: '强电电工',
    title: '86 底盒零火线与加深预埋',
    hardSpecs: [
      '全屋 12 处开关位与 3 处智屏位必须预留「零线 + 火线」（零火布线，严禁单火）',
      '统一采用深度 ≥ 50mm 加深 86 底盒，便于隐藏继电器与理线散热',
      '餐厅 10 寸中控屏按双 86 底盒水平紧贴预埋，下沿距完成面 1,350mm',
    ],
    pitfallNote:
      '避坑提示：油漆腻子前务必用盒盖保护底盒，防止水泥灰塞满导致智能面板卡扣无法平贴墙面。',
  },
  {
    id: 'ri-curtain-box',
    code: '02',
    trade: '木工 + 电工',
    title: '电动窗帘盒净宽与 220V 供电位',
    hardSpecs: [
      '单轨窗帘盒净宽 ≥ 150mm（次卧、多功能房）；双轨布+纱净宽 ≥ 220mm（客厅、主卧建议留 240mm）',
      '窗帘盒净深 ≥ 180mm，顶板内衬 18mm 欧松板/木工板加固便于直装轨道码',
      '每处窗帘盒侧端内顶预留 220V 三孔暗装插座（距端头 150mm 内），电源线隐藏不外露',
    ],
    pitfallNote:
      '避坑提示：窗帘盒内插座必须与空调/照明分回路或独立控制，严禁与房间照明主开关串联，否则关灯即断电。',
  },
  {
    id: 'ri-lighting-cutout',
    code: '03',
    trade: '木工吊顶',
    title: '无主灯 Φ75 开孔与驱动电源检修口',
    hardSpecs: [
      '22 盏防眩深杯筒射灯统一按 Φ75mm 标准开孔，吊顶净空预留 ≥ 120mm',
      '36 米低压灯带沿双眼皮吊顶、电视墙与床头预埋 20×15mm 嵌入式铝槽',
      '6 套 24V 智能调光驱动电源须集中置于空调回风口或预留 300×300mm 检修口内',
    ],
    pitfallNote:
      '避坑提示：严禁将灯带驱动电源直接封死在石膏板吊顶内部，后期免拆顶维护全靠检修口位置。',
  },
  {
    id: 'ri-network-ap',
    code: '04',
    trade: '弱电布线',
    title: '弱电箱扩容与 6 路六类网线 AP 预埋',
    hardSpecs: [
      '玄关弱电箱净空建议 ≥ 400×300×120mm，箱内预留至少 2 位 220V 强电插座与散热孔',
      '弱电箱直放 6 路纯铜六类（Cat6）非屏蔽网线至 2 处吸顶 AP（餐厅、厨房过道）与 4 处 86 面板 AP（主卧、次卧、多功能房、玄关）',
      '客厅电视柜额外预留 2 路 Cat6 网线（主路由回程 + 边缘中枢有线直连）',
    ],
    pitfallNote:
      '避坑提示：2 处吸顶 AP 吊顶位预留 400mm 网线余量即可，无需在顶面额外装强电插座（走 PoE 单线供电）。',
  },
  {
    id: 'ri-hvac-heating',
    code: '05',
    trade: '暖通地暖',
    title: '中央空调 485 通讯线与地暖分集水器供电',
    hardSpecs: [
      '中央空调主机/首台室内机检修口放 1 路 RVVP 2×1.0mm² 屏蔽双绞 485 通讯线至 VRF 网关并预留 220V 供电',
      '水地暖分集水器箱内预留 220V 强电，便于集中给 5 路常闭电热执行器供电',
      '从分集水器箱分别放 5×1.0mm² 多芯控制线至客/餐/主卧/次卧/多功能房 5 处温控 86 底盒',
    ],
    pitfallNote:
      '避坑提示：水地暖温控器与旁边智能开关应保持同高齐平联排预埋，避免墙面高低错落影响精装观感。',
  },
] as const

export interface DeliveryPackageItem {
  code: string
  title: string
  detail: string
}

export const DELIVERY_PACKAGE_ITEMS: readonly DeliveryPackageItem[] = [
  {
    code: '01',
    title: '全屋 3D 实景交互漫游提案',
    detail: '支持手机/电脑免安装打开，直观演示日/昏/夜无主灯氛围、水地暖透视与全屋设备联动',
  },
  {
    code: '02',
    title: '品牌明细与分室报价书（双版）',
    detail: '按系统与按 10 间房间双向精准对账；集成商一键切留白报价直接交付业主',
  },
  {
    code: '03',
    title: '深化点位与水电施工交底图',
    detail: '标注全部底盒标高、零火回路、窗帘盒净宽、AP 网线与暖通 485 预留硬参数',
  },
  {
    code: '04',
    title: '现场联调验收单与质保承诺书',
    detail: '逐项核验 Wi-Fi 漫游信号、6 套自动化剧本与本地断网容灾，交付质保档案',
  },
] as const

export interface PaymentMilestoneSpec {
  phase: string
  ratio: string
  trigger: string
  deliverable: string
}

export const PAYMENT_MILESTONES: readonly PaymentMilestoneSpec[] = [
  {
    phase: '第一阶段',
    ratio: '30%',
    trigger: '方案确认与水电深化进场前',
    deliverable: '交付全套深化点位施工图，安排现场水电定位交底',
  },
  {
    phase: '第二阶段',
    ratio: '50%',
    trigger: '油漆/木工完工，硬件备货进场前',
    deliverable: '全套品牌正品设备封箱进场验货，开启安装与组网施工',
  },
  {
    phase: '第三阶段',
    ratio: '20%',
    trigger: '全屋联调验收合格后付清尾款',
    deliverable: '完成 6 套场景剧本交付、业主 App 移交与质保生效',
  },
] as const

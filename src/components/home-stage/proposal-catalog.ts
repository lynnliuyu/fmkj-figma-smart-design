/**
 * 繁梦空间官网首页《全屋智能交付方案书》单源数据目录（严格对齐 reference_residence_110 113.4m² 10 间功能区）。
 *
 * 硬约束：
 * 1. 两套生态（米家·易来·领普实战版 / Aqara绿米旗舰·易来Pro·锐捷专业版）100% 取自繁梦空间正式在售产品库公开零售价；
 * 2. 严禁出现成本价、进货价、底价、电商外链或内部枚举名；
 * 3. 每条硬件明细均带 roomAllocations（之和严格等于 qty），保证「按系统」与「按房间」设备总额 0 元偏差；
 * 4. 电视/冰箱/洗烘/烟机/净化器作为「可联动既有家电」单列说明，绝不混入硬装预算。
 */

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
      // ── 1. 灯光系统（易来 Yeelight）──
      {
        id: 'mj-light-downlight',
        subsystem: 'lighting',
        systemName: '无主灯控',
        brand: 'Yeelight',
        productName: 'Yeelight T3 智能筒灯 2.0（12W / Ra97）',
        spec: '2700K–6500K 无级调色温 · 深度防眩 Φ75 开孔 · 蓝牙 Mesh 2.0',
        qty: 22,
        unit: '盏',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 129,
        roomAllocations: [
          { roomId: 'living_room', qty: 6, note: '沙发区与电视墙洗墙射灯' },
          { roomId: 'dining_room', qty: 2, note: '岛台上方重点照明' },
          { roomId: 'master_bedroom', qty: 4, note: '床尾与衣帽间防眩筒灯' },
          { roomId: 'multifunction_room', qty: 2, note: '书桌与地台主照明' },
          { roomId: 'bedroom_2', qty: 2, note: '次卧护眼主照明' },
          { roomId: 'kitchen', qty: 2, note: 'U 型操作台防潮筒灯' },
          { roomId: 'entrance_art', qty: 1, note: '玄关端景重点光' },
          { roomId: 'master_bath', qty: 1, note: '主卫防雾筒灯' },
          { roomId: 'public_bath', qty: 1, note: '公卫防雾筒灯' },
          { roomId: 'homemaking_cloak', qty: 1, note: '家政区基础照明' },
        ],
      },
      {
        id: 'mj-light-strip',
        subsystem: 'lighting',
        systemName: '无主灯控',
        brand: 'Yeelight',
        productName: 'Yeelight A1 真色彩低压灯带 L4（24V / Ra98）',
        spec: '按米精算 · 吊顶回字槽 / 电视背景 / 床头悬浮 / 橱柜手扫无影灯',
        qty: 36,
        unit: '米',
        primaryRoomId: 'multifunction_room',
        referenceUnitPrice: 42,
        roomAllocations: [
          { roomId: 'living_room', qty: 10, note: '客厅双眼皮灯槽与电视背墙' },
          { roomId: 'dining_room', qty: 4, note: '餐边柜与岛台悬浮灯槽' },
          { roomId: 'master_bedroom', qty: 8, note: '床头洗墙与衣柜感应灯槽' },
          { roomId: 'multifunction_room', qty: 6, note: '抬高地台与展柜氛围灯带' },
          { roomId: 'bedroom_2', qty: 3, note: '次卧衣柜与书桌灯带' },
          { roomId: 'kitchen', qty: 3, note: '吊柜底部台面无影补光' },
          { roomId: 'master_bath', qty: 1, note: '主卫镜柜底部柔光' },
          { roomId: 'public_bath', qty: 1, note: '公卫镜柜底部柔光' },
        ],
      },
      {
        id: 'mj-light-driver',
        subsystem: 'lighting',
        systemName: '无主灯控',
        brand: 'Yeelight',
        productName: 'Yeelight 60W 智能调光驱动电源与配件',
        spec: '24V 恒压无频闪深度调光 · 含嵌入式型材铝槽与接头',
        qty: 6,
        unit: '套',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 146,
        roomAllocations: [
          { roomId: 'living_room', qty: 2, note: '客厅主槽与电视墙独立驱动' },
          { roomId: 'dining_room', qty: 1, note: '餐区与双卫镜柜供电回路' },
          { roomId: 'master_bedroom', qty: 1, note: '主卧床头与衣帽间驱动' },
          { roomId: 'multifunction_room', qty: 1, note: '地台与展柜驱动' },
          { roomId: 'kitchen', qty: 1, note: '厨房与次卧灯带驱动' },
        ],
      },

      // ── 2. 中控智屏（小米）──
      {
        id: 'mj-panel-10',
        subsystem: 'switch',
        systemName: '中控智屏',
        brand: '小米',
        productName: 'Xiaomi 智能中控屏 Max（10寸）',
        spec: '客餐厅中心位横屏总控 · 内置小爱语音与全屋情景/暖通/安防一屏掌控',
        qty: 1,
        unit: '台',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 2099,
        roomAllocations: [{ roomId: 'dining_room', qty: 1, note: '客餐厅中心墙面主控位' }],
      },
      {
        id: 'mj-panel-4',
        subsystem: 'switch',
        systemName: '中控智屏',
        brand: '小米',
        productName: 'Xiaomi 智能中控屏（4寸86盒）',
        spec: '标准 86 盒直装 · 3 路继电器控灯 + 语音对讲 + 温湿度状态显示',
        qty: 2,
        unit: '台',
        primaryRoomId: 'master_bedroom',
        referenceUnitPrice: 438,
        roomAllocations: [
          { roomId: 'master_bedroom', qty: 1, note: '主卧入口墙面' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房入口墙面' },
        ],
      },

      // ── 3. 智能开关（单/双/三/四开严格分 4 行，合计 12 只）──
      {
        id: 'mj-sw-1',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: '小米',
        productName: '小米智能开关（零火单开）',
        spec: '零火稳定供电 · 支持转无线情景模式 · 防误关智能灯',
        qty: 4,
        unit: '只',
        primaryRoomId: 'master_bath',
        referenceUnitPrice: 139,
        roomAllocations: [
          { roomId: 'master_bedroom', qty: 1, note: '主卧床头控光' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧床头控光' },
          { roomId: 'master_bath', qty: 1, note: '主卫门口控制' },
          { roomId: 'homemaking_cloak', qty: 1, note: '家政间门口控制' },
        ],
      },
      {
        id: 'mj-sw-2',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: '小米',
        productName: '小米智能开关（零火双开）',
        spec: '零火版 · 双路独立继电器 · 哑光抗指纹微动按键',
        qty: 3,
        unit: '只',
        primaryRoomId: 'kitchen',
        referenceUnitPrice: 159,
        roomAllocations: [
          { roomId: 'bedroom_2', qty: 1, note: '次卧门口主控' },
          { roomId: 'kitchen', qty: 1, note: 'U 型厨房门口双控' },
          { roomId: 'public_bath', qty: 1, note: '公卫照明与排风控制' },
        ],
      },
      {
        id: 'mj-sw-3',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: '领普',
        productName: '领普智能开关（零火三开）',
        spec: '极简大面板零火三键 · 凌动/无线双模式 · 毫秒级响应',
        qty: 3,
        unit: '只',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 179,
        roomAllocations: [
          { roomId: 'dining_room', qty: 1, note: '餐厅岛台区控光' },
          { roomId: 'master_bedroom', qty: 1, note: '主卧入口三路控光' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房三路控光' },
        ],
      },
      {
        id: 'mj-sw-4',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: '领普',
        productName: '领普智能开关（零火四开情景）',
        spec: '四键情景大面板 · 玄关一键归家/离家 + 客厅会客/影院直切',
        qty: 2,
        unit: '只',
        primaryRoomId: 'entrance_art',
        referenceUnitPrice: 209,
        roomAllocations: [
          { roomId: 'living_room', qty: 1, note: '客厅主力情景控制' },
          { roomId: 'entrance_art', qty: 1, note: '入户玄关一键离家/归家' },
        ],
      },

      // ── 4. 电动窗帘（电机与轨道米数严格分列）──
      {
        id: 'mj-curtain-motor',
        subsystem: 'curtain',
        systemName: '电动窗帘',
        brand: '领普',
        productName: '领普智能窗帘电机 C4',
        spec: '24dB 静音直流电机 · 遇阻即停 · 停电手拉 · 客厅/主卧双轨 + 次卧/多功能房单轨',
        qty: 6,
        unit: '台',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 399,
        roomAllocations: [
          { roomId: 'living_room', qty: 2, note: '全景落地窗布+纱双轨' },
          { roomId: 'master_bedroom', qty: 2, note: '主卧飘窗布+纱双轨' },
          { roomId: 'multifunction_room', qty: 1, note: '东窗单轨电机' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧单轨电机' },
        ],
      },
      {
        id: 'mj-curtain-track',
        subsystem: 'curtain',
        systemName: '电动窗帘',
        brand: '定制',
        productName: '定制静音铝合金窗帘轨道',
        spec: '按实测米数计价 · 电泳加厚铝材 · 含静音纳米滑轮与传动皮带',
        qty: 18,
        unit: '米',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 98,
        roomAllocations: [
          { roomId: 'living_room', qty: 6, note: '双轨各 3.0 米' },
          { roomId: 'master_bedroom', qty: 6, note: '双轨各 3.0 米' },
          { roomId: 'multifunction_room', qty: 3, note: '单轨 3.0 米' },
          { roomId: 'bedroom_2', qty: 3, note: '单轨 3.0 米' },
        ],
      },

      // ── 5. 传感安防（存在 / 水浸 / 烟雾 / 门窗严格分 4 行）──
      {
        id: 'mj-sensor-presence',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: '领普',
        productName: '领普顶装毫米波存在传感器（窄边框）',
        spec: '24GHz 呼吸级静止识别 · 220V 嵌入式吸顶免换电池 · 人来灯亮人走缓灭',
        qty: 5,
        unit: '只',
        primaryRoomId: 'entrance_art',
        referenceUnitPrice: 278,
        roomAllocations: [
          { roomId: 'living_room', qty: 1, note: '客厅静坐不断电感应' },
          { roomId: 'entrance_art', qty: 1, note: '玄关进门迎宾感应' },
          { roomId: 'master_bath', qty: 1, note: '主卫防潮存在感应' },
          { roomId: 'public_bath', qty: 1, note: '公卫起夜柔和微光感应' },
          { roomId: 'homemaking_cloak', qty: 1, note: '家政/鞋帽间入室即亮' },
        ],
      },
      {
        id: 'mj-sensor-leak',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: '领普',
        productName: '领普水浸传感器 RS1BB',
        spec: 'IP67 级防水探针 · 橱柜水槽与洗衣机区浸水 1 秒本地告警推送',
        qty: 2,
        unit: '只',
        primaryRoomId: 'kitchen',
        referenceUnitPrice: 42,
        roomAllocations: [
          { roomId: 'kitchen', qty: 1, note: '厨房水槽下防溢水监测' },
          { roomId: 'homemaking_cloak', qty: 1, note: '洗衣区排水口防漏水监测' },
        ],
      },
      {
        id: 'mj-sensor-smoke',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: '小米',
        productName: '小米烟雾报警器 2',
        spec: '国家消防认证 · 高分贝本地声光蜂鸣 + 中控屏远程联动预警',
        qty: 1,
        unit: '只',
        primaryRoomId: 'kitchen',
        referenceUnitPrice: 149,
        roomAllocations: [{ roomId: 'kitchen', qty: 1, note: '厨房吊顶火灾烟雾监测' }],
      },
      {
        id: 'mj-sensor-contact',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: '小米',
        productName: '小米门窗传感器 2',
        spec: '霍尔磁感应 + 光照检测 · 联动开窗关空调与离家布防入侵提醒',
        qty: 2,
        unit: '只',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 59,
        roomAllocations: [
          { roomId: 'entrance_art', qty: 1, note: '入户门开合状态检测' },
          { roomId: 'living_room', qty: 1, note: '客厅落地窗开窗停空调联动' },
        ],
      },

      // ── 6. 暖通地暖（VRF 网关 + 分室水地暖温控分列）──
      {
        id: 'mj-hvac-vrf',
        subsystem: 'hvac',
        systemName: '暖通地暖',
        brand: '苏米',
        productName: '苏米中央空调控制器 Mesh 2.0（多联机 VRF 网关）',
        spec: '直连大金/日立/格力/美的等主流多联机 485 总线 · 接管全屋内机分区控温',
        qty: 1,
        unit: '台',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 1799,
        roomAllocations: [{ roomId: 'living_room', qty: 1, note: '全屋多联机中央空调总线中枢' }],
      },
      {
        id: 'mj-heating-zone',
        subsystem: 'heating',
        systemName: '暖通地暖',
        brand: '苏米',
        productName: '苏米三合一智能温控器（含水地暖执行器）',
        spec: '86 盒玻璃面板 · 分室控温 + 离家低温防冻节能 + 飘雪自动预热',
        qty: 5,
        unit: '区',
        primaryRoomId: 'master_bedroom',
        referenceUnitPrice: 299,
        roomAllocations: [
          { roomId: 'living_room', qty: 1, note: '客厅水地暖独立温控区' },
          { roomId: 'dining_room', qty: 1, note: '餐厅水地暖独立温控区' },
          { roomId: 'master_bedroom', qty: 1, note: '主卧水地暖独立温控区' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房地台温控区' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧水地暖独立温控区' },
        ],
      },

      // ── 7. 全屋网络（主路由 / PoE 交换机 / 吸顶 AP / 面板 AP 严格分 4 行，对齐 7 无线节点）──
      {
        id: 'mj-net-router',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: 'H3C',
        productName: 'H3C 小贝 BR3000W AC 一体路由',
        spec: 'Wi-Fi 6 主路由 + 内置 AC 漫游控制器 · 统一管理全屋 AP 无缝切换',
        qty: 1,
        unit: '台',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 599,
        roomAllocations: [{ roomId: 'living_room', qty: 1, note: '客厅弱电/影音区主路由节点' }],
      },
      {
        id: 'mj-net-poe',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: 'H3C',
        productName: 'H3C Mini S8G-P 8口千兆 PoE 交换机',
        spec: '弱电箱集中网线供电 · 8 路全千兆稳定驱动全部吸顶与面板 AP',
        qty: 1,
        unit: '台',
        primaryRoomId: 'entrance_art',
        referenceUnitPrice: 349,
        roomAllocations: [{ roomId: 'entrance_art', qty: 1, note: '玄关弱电箱内 PoE 集中供电' }],
      },
      {
        id: 'mj-net-ceiling-ap',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: 'H3C',
        productName: 'H3C 小贝 BE1800 吸顶 AP',
        spec: '吊顶隐形双频 Wi-Fi · PoE 单线供电 · 覆盖客餐厅与厨房西翼核心区',
        qty: 2,
        unit: '台',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 499,
        roomAllocations: [
          { roomId: 'dining_room', qty: 1, note: '客餐厅中央吸顶主节点' },
          { roomId: 'kitchen', qty: 1, note: '厨房与西翼过道吸顶节点' },
        ],
      },
      {
        id: 'mj-net-panel-ap',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: 'H3C',
        productName: 'H3C 小贝 BA3000L 面板 AP',
        spec: '86 盒入墙超薄千兆 Wi-Fi 6 面板 · 卧室与玄关零穿墙死角满格覆盖',
        qty: 4,
        unit: '台',
        primaryRoomId: 'master_bedroom',
        referenceUnitPrice: 329,
        roomAllocations: [
          { roomId: 'master_bedroom', qty: 1, note: '主卧墙面 86 面板 AP' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房 86 面板 AP' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧 86 面板 AP' },
          { roomId: 'entrance_art', qty: 1, note: '玄关走廊 86 面板 AP' },
        ],
      },

      // ── 8. 门锁与本地中枢 ──
      {
        id: 'mj-lock',
        subsystem: 'lock',
        systemName: '门锁中枢',
        brand: '小米',
        productName: '小米智能门锁 4 Pro（3D 人脸）',
        spec: '3D 结构光人脸 + 掌静脉 + 室内猫眼大屏 · 开锁即触发玄关归家剧本',
        qty: 1,
        unit: '套',
        primaryRoomId: 'entrance_art',
        referenceUnitPrice: 2499,
        roomAllocations: [{ roomId: 'entrance_art', qty: 1, note: '入户大门智能锁' }],
      },
      {
        id: 'mj-hub',
        subsystem: 'gateway',
        systemName: '门锁中枢',
        brand: '小米',
        productName: '小米中枢网关（本地边缘中枢）',
        spec: 'RJ45 有线直连 · 断外网仍稳定执行本地自动化与全屋蓝牙 Mesh 调度',
        qty: 1,
        unit: '台',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 314,
        roomAllocations: [{ roomId: 'dining_room', qty: 1, note: '全屋核心边缘中枢' }],
      },
    ],
    services: [
      {
        id: 'mj-srv-design',
        title: '深化点位施工图与 2 次现场水电 / 木工交底',
        detail: '输出全屋强弱电/灯位/窗帘盒/AP 预埋深化图，水电定位与吊顶木工阶段各到场交底 1 次',
        unitLabel: '1 项',
        referencePrice: 1200,
      },
      {
        id: 'mj-srv-install',
        title: '全屋安装、组网、自动化编程联调与 2 年质保',
        detail: '含全部智能设备安装、全屋 Wi-Fi 漫游调优、6 大场景剧本编写验收与 2 年售后质保',
        unitLabel: '1 项',
        referencePrice: 2800,
      },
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
      // ── 1. 灯光系统（易来 Pro）──
      {
        id: 'aq-light-downlight',
        subsystem: 'lighting',
        systemName: '无主灯控',
        brand: 'Yeelight Pro',
        productName: 'Yeelight T4 3.0 智能筒射灯（Ra99）',
        spec: '博物馆级 Ra99 显色 · 极深防眩黑光杯 · 0.1% 深度丝滑调光',
        qty: 22,
        unit: '盏',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 229,
        roomAllocations: [
          { roomId: 'living_room', qty: 6, note: '客厅主洗墙与聚焦射灯' },
          { roomId: 'dining_room', qty: 2, note: '岛台重点餐桌光学射灯' },
          { roomId: 'master_bedroom', qty: 4, note: '主卧与衣帽间防眩射灯' },
          { roomId: 'multifunction_room', qty: 2, note: '书桌与地台护眼射灯' },
          { roomId: 'bedroom_2', qty: 2, note: '次卧无主灯射灯' },
          { roomId: 'kitchen', qty: 2, note: '厨房操作台防油雾射灯' },
          { roomId: 'entrance_art', qty: 1, note: '时光一隅端景重点洗墙' },
          { roomId: 'master_bath', qty: 1, note: '主卫防潮高显指射灯' },
          { roomId: 'public_bath', qty: 1, note: '公卫防潮高显指射灯' },
          { roomId: 'homemaking_cloak', qty: 1, note: '家政区高显指筒灯' },
        ],
      },
      {
        id: 'aq-light-strip',
        subsystem: 'lighting',
        systemName: '无主灯控',
        brand: 'Yeelight Pro',
        productName: 'Yeelight A1 COB 608珠灯带（24V）',
        spec: '高密度 608 珠/米无颗粒光斑 · 2700K–6500K 柔和线性洗墙',
        qty: 36,
        unit: '米',
        primaryRoomId: 'multifunction_room',
        referenceUnitPrice: 42,
        roomAllocations: [
          { roomId: 'living_room', qty: 10, note: '客厅悬浮吊顶与电视墙灯槽' },
          { roomId: 'dining_room', qty: 4, note: '岛台与餐边柜线性光带' },
          { roomId: 'master_bedroom', qty: 8, note: '主卧床头与衣帽间展柜' },
          { roomId: 'multifunction_room', qty: 6, note: '地台悬浮与书架线性光' },
          { roomId: 'bedroom_2', qty: 3, note: '次卧衣柜与学习区灯带' },
          { roomId: 'kitchen', qty: 3, note: '吊柜底部台面补光' },
          { roomId: 'master_bath', qty: 1, note: '主卫镜柜氛围灯带' },
          { roomId: 'public_bath', qty: 1, note: '公卫镜柜氛围灯带' },
        ],
      },
      {
        id: 'aq-light-driver',
        subsystem: 'lighting',
        systemName: '无主灯控',
        brand: 'Yeelight Pro',
        productName: 'Yeelight Pro 100W 深度调光驱动电源与铝槽',
        spec: 'Pro 蓝牙网关协议 · 缓亮缓灭电影级渐暗曲线 · 含预埋铝槽套件',
        qty: 6,
        unit: '套',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 228,
        roomAllocations: [
          { roomId: 'living_room', qty: 2, note: '客厅主槽与电视墙独立驱动' },
          { roomId: 'dining_room', qty: 1, note: '餐区与双卫镜柜驱动' },
          { roomId: 'master_bedroom', qty: 1, note: '主卧套房驱动' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房地台驱动' },
          { roomId: 'kitchen', qty: 1, note: '厨房与次卧驱动' },
        ],
      },

      // ── 2. 中控智屏（Aqara）──
      {
        id: 'aq-panel-10',
        subsystem: 'switch',
        systemName: '中控智屏',
        brand: 'Aqara',
        productName: 'Aqara 妙控屏 S1 Plus（全景中控屏）',
        spec: '6.9 寸全面屏 + 接近唤醒 + 3 路控灯 · 原生接入 Apple Home 与全屋可视化总控',
        qty: 1,
        unit: '台',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 3280,
        roomAllocations: [{ roomId: 'dining_room', qty: 1, note: '客餐厅中心主控墙' }],
      },
      {
        id: 'aq-panel-4',
        subsystem: 'switch',
        systemName: '中控智屏',
        brand: 'Aqara',
        productName: 'Aqara 妙控开关 S1E（4寸触控屏）',
        spec: '标准 86 盒直装 · 3 路实体负载 + 6 组无线情景卡片 + 自定义主题',
        qty: 2,
        unit: '台',
        primaryRoomId: 'master_bedroom',
        referenceUnitPrice: 289,
        roomAllocations: [
          { roomId: 'master_bedroom', qty: 1, note: '主卧入口妙控屏' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房入口妙控屏' },
        ],
      },

      // ── 3. 智能开关（Aqara H1 Pro 单/双/三/四键严格分 4 行，合计 12 只）──
      {
        id: 'aq-sw-1',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: 'Aqara',
        productName: 'Aqara H1 Pro 零火单键开关（AG 磨砂玻璃）',
        spec: 'Zigbee 3.0 极速本地响应 · 火星技术防断电 · AG 亲肤防眩玻璃面板',
        qty: 4,
        unit: '只',
        primaryRoomId: 'master_bath',
        referenceUnitPrice: 259,
        roomAllocations: [
          { roomId: 'master_bedroom', qty: 1, note: '主卧床头控光' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧床头控光' },
          { roomId: 'master_bath', qty: 1, note: '主卫门口控制' },
          { roomId: 'homemaking_cloak', qty: 1, note: '家政间门口控制' },
        ],
      },
      {
        id: 'aq-sw-2',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: 'Aqara',
        productName: 'Aqara H1 Pro 零火双键开关（AG 磨砂玻璃）',
        spec: 'Zigbee 3.0 双路继电器 · 电量统计与安全过温保护',
        qty: 3,
        unit: '只',
        primaryRoomId: 'kitchen',
        referenceUnitPrice: 279,
        roomAllocations: [
          { roomId: 'bedroom_2', qty: 1, note: '次卧门口双控' },
          { roomId: 'kitchen', qty: 1, note: '厨房门口双控' },
          { roomId: 'public_bath', qty: 1, note: '公卫照明与排风双控' },
        ],
      },
      {
        id: 'aq-sw-3',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: 'Aqara',
        productName: 'Aqara H1 Pro 零火三键开关（AG 磨砂玻璃）',
        spec: 'Zigbee 3.0 三路负载 · 支持无线情景模式与渐变微光指示',
        qty: 3,
        unit: '只',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 299,
        roomAllocations: [
          { roomId: 'dining_room', qty: 1, note: '餐厅岛台三路控光' },
          { roomId: 'master_bedroom', qty: 1, note: '主卧入口三路控光' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房三路控光' },
        ],
      },
      {
        id: 'aq-sw-4',
        subsystem: 'switch',
        systemName: '智能开关',
        brand: 'Aqara',
        productName: 'Aqara H1 Pro 零火四键情景开关',
        spec: '四键金属质感/AG 玻璃情景联排 · 一键触发全屋归家、影院与离家布防',
        qty: 2,
        unit: '只',
        primaryRoomId: 'entrance_art',
        referenceUnitPrice: 349,
        roomAllocations: [
          { roomId: 'living_room', qty: 1, note: '客厅情景主控' },
          { roomId: 'entrance_art', qty: 1, note: '玄关一键归家/离家' },
        ],
      },

      // ── 4. 电动窗帘（Aqara C2 电机 + 重型静音轨道分列）──
      {
        id: 'aq-curtain-motor',
        subsystem: 'curtain',
        systemName: '电动窗帘',
        brand: 'Aqara',
        productName: 'Aqara 窗帘电机 C2（旗舰静音版）',
        spec: '大扭力 2.0N·m 静音直驱 · 支持自定义开合比例与日出曲线缓缓唤醒',
        qty: 6,
        unit: '台',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 819,
        roomAllocations: [
          { roomId: 'living_room', qty: 2, note: '客厅落地窗布+纱双轨' },
          { roomId: 'master_bedroom', qty: 2, note: '主卧飘窗布+纱双轨' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房单轨电机' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧单轨电机' },
        ],
      },
      {
        id: 'aq-curtain-track',
        subsystem: 'curtain',
        systemName: '电动窗帘',
        brand: 'Aqara',
        productName: '定制静音铝合金窗帘轨道（重型顺滑款）',
        spec: '按实测米数定制 · 降噪静音纳米走珠 · 适配高垂感厚遮光帘',
        qty: 18,
        unit: '米',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 118,
        roomAllocations: [
          { roomId: 'living_room', qty: 6, note: '双轨各 3.0 米' },
          { roomId: 'master_bedroom', qty: 6, note: '双轨各 3.0 米' },
          { roomId: 'multifunction_room', qty: 3, note: '单轨 3.0 米' },
          { roomId: 'bedroom_2', qty: 3, note: '单轨 3.0 米' },
        ],
      },

      // ── 5. 传感安防（FP2 + 水浸 T1 + 烟雾 + 门窗分 4 行）──
      {
        id: 'aq-sensor-presence',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: 'Aqara',
        productName: 'Aqara 人体存在传感器 FP2（毫米波分区定位）',
        spec: '60GHz 毫米波雷达 · 最多划分 30 个微区域 + 多目标追踪 + 原生 HomeKit',
        qty: 5,
        unit: '只',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 599,
        roomAllocations: [
          { roomId: 'living_room', qty: 1, note: '沙发/茶几多区域存在定位' },
          { roomId: 'entrance_art', qty: 1, note: '玄关进出门方向精准识别' },
          { roomId: 'master_bath', qty: 1, note: '主卫如厕/淋浴分区防熄灯' },
          { roomId: 'public_bath', qty: 1, note: '公卫柔和起夜感应' },
          { roomId: 'homemaking_cloak', qty: 1, note: '家政/鞋帽间存在感应' },
        ],
      },
      {
        id: 'aq-sensor-leak',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: 'Aqara',
        productName: 'Aqara 水浸传感器 T1',
        spec: 'IP67 级防护 · 0.5mm 积水触发声光报警并联动远程告警',
        qty: 2,
        unit: '只',
        primaryRoomId: 'kitchen',
        referenceUnitPrice: 119,
        roomAllocations: [
          { roomId: 'kitchen', qty: 1, note: '厨房水槽底部监测' },
          { roomId: 'homemaking_cloak', qty: 1, note: '家政间洗烘排水监测' },
        ],
      },
      {
        id: 'aq-sensor-smoke',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: 'Aqara',
        productName: 'Aqara 烟雾报警器（Zigbee 本地联动）',
        spec: '多网关群组联动蜂鸣 · 异常自动点亮逃生照明并推送手机预警',
        qty: 1,
        unit: '只',
        primaryRoomId: 'kitchen',
        referenceUnitPrice: 219,
        roomAllocations: [{ roomId: 'kitchen', qty: 1, note: '厨房吊顶烟雾预警' }],
      },
      {
        id: 'aq-sensor-contact',
        subsystem: 'sensor',
        systemName: '传感安防',
        brand: 'Aqara',
        productName: 'Aqara 门窗传感器 P2（Matter / Thread）',
        spec: '超低延迟 Thread 直连 · 开窗自动停空调与周界安防告警',
        qty: 2,
        unit: '只',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 169,
        roomAllocations: [
          { roomId: 'entrance_art', qty: 1, note: '入户门状态监测' },
          { roomId: 'living_room', qty: 1, note: '客厅落地窗节能联动' },
        ],
      },

      // ── 6. 暖通地暖 ──
      {
        id: 'aq-hvac-vrf',
        subsystem: 'hvac',
        systemName: '暖通地暖',
        brand: '苏米',
        productName: '苏米 VRF 空调网关 Pro（多联机 485 总线）',
        spec: '专业多联机 485 总线桥接 · 原生支持 HomeKit 与全屋分区恒温调度',
        qty: 1,
        unit: '台',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 1999,
        roomAllocations: [{ roomId: 'living_room', qty: 1, note: '全屋中央空调多联机总线网关' }],
      },
      {
        id: 'aq-heating-zone',
        subsystem: 'heating',
        systemName: '暖通地暖',
        brand: 'Aqara',
        productName: 'Aqara 分室水地暖温控器与电热执行器套装',
        spec: 'Zigbee 3.0 本地温控 · 分集水器精准阀控 · 支持日程预热与节能曲线',
        qty: 5,
        unit: '区',
        primaryRoomId: 'master_bedroom',
        referenceUnitPrice: 499,
        roomAllocations: [
          { roomId: 'living_room', qty: 1, note: '客厅水地暖独立温控' },
          { roomId: 'dining_room', qty: 1, note: '餐厅水地暖独立温控' },
          { roomId: 'master_bedroom', qty: 1, note: '主卧水地暖独立温控' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房地台温控' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧水地暖独立温控' },
        ],
      },

      // ── 7. 全屋网络（锐捷商用级 4 行拓扑，对齐 7 无线节点）──
      {
        id: 'aq-net-router',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: '锐捷',
        productName: '锐捷 PoE AC 网关 RG-EG210G-P V2',
        spec: '企业级 10 口千兆路由 + 内置 AC 控制器 + 8 口 PoE 供电，带机量 200+',
        qty: 1,
        unit: '台',
        primaryRoomId: 'living_room',
        referenceUnitPrice: 1253,
        roomAllocations: [{ roomId: 'living_room', qty: 1, note: '全屋核心 AC 路由与主控节点' }],
      },
      {
        id: 'aq-net-poe',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: '锐捷',
        productName: '锐捷 8口千兆 PoE+ 扩展交换机 RG-ES209GC-P',
        spec: '弱电箱冗余千兆 PoE+ 端口扩展 · 保障全部 Wi-Fi 7 AP 与中控有线回程',
        qty: 1,
        unit: '台',
        primaryRoomId: 'entrance_art',
        referenceUnitPrice: 489,
        roomAllocations: [{ roomId: 'entrance_art', qty: 1, note: '玄关弱电箱 PoE+ 扩展交换' }],
      },
      {
        id: 'aq-net-ceiling-ap',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: '锐捷',
        productName: '锐捷 Wi-Fi 7 吸顶 AP RG-EAP272(MG)',
        spec: '2.5G 上行双频 Wi-Fi 7 · 毫秒级 AI 漫游 · 覆盖客餐厅与西翼核心区',
        qty: 2,
        unit: '台',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 860,
        roomAllocations: [
          { roomId: 'dining_room', qty: 1, note: '客餐厅中央 Wi-Fi 7 吸顶节点' },
          { roomId: 'kitchen', qty: 1, note: '厨房与西翼过道 Wi-Fi 7 吸顶节点' },
        ],
      },
      {
        id: 'aq-net-panel-ap',
        subsystem: 'wifi',
        systemName: '全屋网络',
        brand: '锐捷',
        productName: '锐捷企业级面板 AP RG-AP180-L-A V3',
        spec: '商用级 86 入墙双频面板 AP · 带下方千兆网口 · 卧室满格高速不掉线',
        qty: 4,
        unit: '台',
        primaryRoomId: 'master_bedroom',
        referenceUnitPrice: 1188,
        roomAllocations: [
          { roomId: 'master_bedroom', qty: 1, note: '主卧企业级面板 AP' },
          { roomId: 'multifunction_room', qty: 1, note: '多功能房企业级面板 AP' },
          { roomId: 'bedroom_2', qty: 1, note: '次卧企业级面板 AP' },
          { roomId: 'entrance_art', qty: 1, note: '玄关走廊企业级面板 AP' },
        ],
      },

      // ── 8. 门锁与中枢（Aqara D200i + M3）──
      {
        id: 'aq-lock',
        subsystem: 'lock',
        systemName: '门锁中枢',
        brand: 'Aqara',
        productName: 'Aqara 智能门锁 D200i（3D 结构光人脸）',
        spec: '3D 人脸 + 原生 Apple 家庭钥匙（iPhone/Watch 一碰即开）+ 推拉全自动',
        qty: 1,
        unit: '套',
        primaryRoomId: 'entrance_art',
        referenceUnitPrice: 4299,
        roomAllocations: [{ roomId: 'entrance_art', qty: 1, note: '入户门旗舰智能锁' }],
      },
      {
        id: 'aq-hub',
        subsystem: 'gateway',
        systemName: '门锁中枢',
        brand: 'Aqara',
        productName: 'Aqara 网关 M3（方舟本地中枢）',
        spec: 'Matter Controller + Thread 边界路由 + Zigbee 3.0 + 红外遥控 · 断网容灾',
        qty: 1,
        unit: '台',
        primaryRoomId: 'dining_room',
        referenceUnitPrice: 989,
        roomAllocations: [
          { roomId: 'dining_room', qty: 1, note: '全屋 Matter/Zigbee 本地边缘中枢' },
        ],
      },
    ],
    services: [
      {
        id: 'aq-srv-design',
        title: '深化点位施工图与 3 次现场水电 / 木工 / 油漆交底',
        detail: '含强弱电、无主灯光学定位、窗帘盒、485 暖通总线深化图及 3 个关键节点现场复核',
        unitLabel: '1 项',
        referencePrice: 1500,
      },
      {
        id: 'aq-srv-install',
        title: '全屋精装级安装、Apple Home / Aqara 联调与 3 年质保',
        detail: '含设备安装、锐捷 Wi-Fi 7 漫游实测调优、自动化本地容灾联调与 3 年售后质保',
        unitLabel: '1 项',
        referencePrice: 3300,
      },
    ],
  },
] as const

export const QUOTE_ECOSYSTEM_MAP = new Map<QuoteEcosystemId, QuoteEcosystemPlan>(
  QUOTE_ECOSYSTEM_PLANS.map((p) => [p.id, p]),
)

export function getQuoteEcosystemPlan(id: QuoteEcosystemId): QuoteEcosystemPlan {
  return QUOTE_ECOSYSTEM_MAP.get(id) ?? QUOTE_ECOSYSTEM_PLANS[0]
}

export function computeEcosystemHardwareTotal(plan: QuoteEcosystemPlan): number {
  return plan.items.reduce((sum, item) => sum + item.qty * item.referenceUnitPrice, 0)
}

export function computeEcosystemServiceTotal(plan: QuoteEcosystemPlan): number {
  return plan.services.reduce((sum, srv) => sum + srv.referencePrice, 0)
}

export function computeEcosystemGrandTotal(plan: QuoteEcosystemPlan): number {
  return computeEcosystemHardwareTotal(plan) + computeEcosystemServiceTotal(plan)
}

export function computeEcosystemPricePerSqm(plan: QuoteEcosystemPlan, areaSqm: number): number {
  if (!Number.isFinite(areaSqm) || areaSqm <= 0) return 0
  return Math.round(computeEcosystemGrandTotal(plan) / areaSqm)
}

export interface SystemQuoteGroup {
  systemName: string
  subsystem: SubsystemId
  items: readonly StageQuoteLineItem[]
  subtotal: number
}

export function groupEcosystemItemsBySystem(plan: QuoteEcosystemPlan): SystemQuoteGroup[] {
  const map = new Map<
    string,
    { systemName: string; subsystem: SubsystemId; items: StageQuoteLineItem[]; subtotal: number }
  >()
  for (const item of plan.items) {
    let entry = map.get(item.systemName)
    if (!entry) {
      entry = {
        systemName: item.systemName,
        subsystem: item.subsystem,
        items: [],
        subtotal: 0,
      }
      map.set(item.systemName, entry)
    }
    entry.items.push(item)
    entry.subtotal += item.qty * item.referenceUnitPrice
  }
  return Array.from(map.values())
}

export interface RoomQuoteLineEntry {
  itemId: string
  subsystem: SubsystemId
  systemName: string
  brand: string
  productName: string
  unit: string
  qty: number
  referenceUnitPrice: number
  subtotal: number
  note?: string
}

export interface RoomQuoteGroup {
  roomId: string
  roomName: string
  areaSqm: number
  entries: readonly RoomQuoteLineEntry[]
  subtotal: number
}

export function groupEcosystemItemsByRoom(
  plan: QuoteEcosystemPlan,
  rooms: readonly { id: string; name: string; areaSqm: number }[],
): RoomQuoteGroup[] {
  const byRoom = new Map<string, { entries: RoomQuoteLineEntry[]; subtotal: number }>()
  for (const r of rooms) {
    byRoom.set(r.id, { entries: [], subtotal: 0 })
  }

  for (const item of plan.items) {
    for (const alloc of item.roomAllocations) {
      const bucket = byRoom.get(alloc.roomId)
      if (!bucket) continue
      const subtotal = alloc.qty * item.referenceUnitPrice
      bucket.entries.push({
        itemId: item.id,
        subsystem: item.subsystem,
        systemName: item.systemName,
        brand: item.brand,
        productName: item.productName,
        unit: item.unit,
        qty: alloc.qty,
        referenceUnitPrice: item.referenceUnitPrice,
        subtotal,
        note: alloc.note,
      })
      bucket.subtotal += subtotal
    }
  }

  return rooms.map((r) => {
    const bucket = byRoom.get(r.id) ?? { entries: [], subtotal: 0 }
    return {
      roomId: r.id,
      roomName: r.name,
      areaSqm: r.areaSqm,
      entries: bucket.entries,
      subtotal: bucket.subtotal,
    }
  })
}

export interface LinkableHomeAppliance {
  id: string
  name: string
  roomId: string
  roomName: string
  linkageNote: string
}

/** 可联动既有家电清单：在 3D 中可实景交互演示，但按行业规范不计入硬装智能报价单 */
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

export interface AutomationScriptSpec {
  id: string
  code: string
  title: string
  tag: string
  trigger: string
  actions: readonly string[]
  devices: readonly string[]
  /** 一键在 3D 场景触发对应模式/天气预览 */
  previewMode?: HomeModeId
  previewTimeOfDay?: TimeOfDayId
  previewWeather?: HomeWeatherId
  focusRoomId: string
  previewLabel: string
}

/** Tab 2 · 6 套真实可落地自动化联动剧本 */
export const AUTOMATION_SCRIPTS: readonly AutomationScriptSpec[] = [
  {
    id: 'script-welcome-home',
    code: '01',
    title: '归家欢迎',
    tag: '高频日常',
    trigger: '室外 3D 人脸门锁开锁 + 室内日落时段（18:00 后）',
    actions: [
      '玄关与客餐厅灯槽 2 秒缓亮至 3500K 迎宾暖白光',
      '客厅双轨窗帘自动拉开至舒适采光位',
      '客厅中央空调启动舒适温控（24°C），全屋安防自动撤防',
    ],
    devices: ['3D 人脸智能门锁', '玄关存在传感器', '客餐厅灯槽/射灯', '电动窗帘', 'VRF 空调网关'],
    previewMode: 'home',
    previewTimeOfDay: 'night',
    focusRoomId: 'entrance_art',
    previewLabel: '3D 演示归家模式',
  },
  {
    id: 'script-cinema',
    code: '02',
    title: '家庭影院',
    tag: '影音氛围',
    trigger: '中控屏 / 客厅四开一键「影院」或语音指令「我要看电影」',
    actions: [
      '客餐厅防眩主射灯平滑渐暗关闭，保留电视背墙 2700K 氛围灯带',
      '客厅落地窗与主卧飘窗双轨窗帘静音合拢遮光',
      '联动点亮 75 寸客厅电视进入沉浸观影态',
    ],
    devices: ['10 寸中控屏', '客厅四开情景开关', '电视墙低压灯带', '双轨窗帘电机', '客厅电视'],
    previewMode: 'cinema',
    previewTimeOfDay: 'night',
    focusRoomId: 'living_room',
    previewLabel: '3D 演示影院模式',
  },
  {
    id: 'script-gentle-night',
    code: '03',
    title: '柔和起夜',
    tag: '无感呵护',
    trigger: '23:00–06:00 期间，公卫 / 主卫或走廊毫米波存在传感触发',
    actions: [
      '自动开启主卧床头底槽与卫生间镜柜 20% 亮度 2700K 防刺眼微光',
      '全程不触发顶面强光射灯，避免影响家人睡眠',
      '人员离开 3 分钟后平滑缓灭归暗',
    ],
    devices: ['顶装毫米波存在传感器', '低压调光驱动与灯带', '本地边缘中枢网关'],
    previewMode: 'home',
    previewTimeOfDay: 'night',
    focusRoomId: 'master_bedroom',
    previewLabel: '3D 聚焦主卧夜景',
  },
  {
    id: 'script-away-guard',
    code: '04',
    title: '一键离家',
    tag: '安全节能',
    trigger: '玄关四开「离家」键或门外反锁上提锁舌',
    actions: [
      '全屋 10 区所有筒射灯与线性灯带一键关闭',
      '全屋 6 组电动窗帘统一合拢保护隐私与家具防晒',
      '中央空调与 5 区水地暖切换节能待机，门窗传感与安防警戒全开',
    ],
    devices: ['入户门锁', '玄关四开情景开关', '全屋开关与窗帘', '门窗传感器', '暖通温控系统'],
    previewMode: 'away',
    focusRoomId: 'entrance_art',
    previewLabel: '3D 演示离家布防',
  },
  {
    id: 'script-kitchen-safety',
    code: '05',
    title: '厨卫安全守护',
    tag: '7×24 守护',
    trigger: '厨房 / 家政间水浸传感器检测到渗水，或烟雾报警器触发',
    actions: [
      '本地边缘中枢毫秒级触发高分贝声光告警，无外网照常生效',
      '10 寸中控屏与业主手机同步弹窗标注具体泄漏房间',
      '烟雾告警时自动拉亮厨房与玄关逃生照明并启动抽排',
    ],
    devices: ['水浸传感器', '烟雾报警器', '10 寸中控屏', '本地边缘中枢网关', '抽油烟机'],
    focusRoomId: 'kitchen',
    previewLabel: '3D 定位厨卫安防',
  },
  {
    id: 'script-climate-eco',
    code: '06',
    title: '恒温节能防浪费',
    tag: '绿建节能',
    trigger: '客厅落地窗门窗传感器开启超过 3 分钟，或冬季低温飘雪天气',
    actions: [
      '开窗通风超时自动暂停对应区域中央空调，杜绝冷暖气白白流失',
      '严寒飘雪天自动激活 5 区水地暖恒温 23°C，维持地面温润舒适',
      '室内温湿度气泡实时回传，按房间独立控温不互相牵连',
    ],
    devices: ['门窗传感器', 'VRF 中央空调网关', '5 区水地暖温控器与执行器', '中控屏'],
    previewWeather: 'snow',
    focusRoomId: 'living_room',
    previewLabel: '3D 演示飘雪地暖',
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

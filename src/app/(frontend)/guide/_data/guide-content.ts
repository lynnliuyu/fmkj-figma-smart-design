/**
 * 《我应该如何制作我的智能家居方案》权威静态知识结构（Issue #802）。
 *
 * 严格约束：
 * - 只存放纯静态行业知识、尺寸/布线参数、避坑清单与 FAQ；
 * - 严禁硬编码任何假商品、假单价或假外链；真实参考商品全部由服务端从 Postgres `Products` 实时投影。
 */

export type GuideSectionId = 'ecosystems' | 'categories' | 'construction' | 'faq' | 'next-steps'

export type GuideSectionMeta = {
  id: GuideSectionId
  chapter: string
  shortLabel: string
  title: string
}

export const GUIDE_SECTIONS: readonly GuideSectionMeta[] = [
  {
    id: 'ecosystems',
    chapter: '01',
    shortLabel: '五大生态对比',
    title: '五大主流生态对比与必备条件',
  },
  {
    id: 'categories',
    chapter: '02',
    shortLabel: '七大核心品类',
    title: '七大核心品类拆解与参考选品',
  },
  {
    id: 'construction',
    chapter: '03',
    shortLabel: '水电布线与调试',
    title: '安装、布线、水电对接与调试避坑清单',
  },
  {
    id: 'faq',
    chapter: '04',
    shortLabel: '10 大高频 FAQ',
    title: '业主最常踩坑的 10 个高频问题',
  },
  {
    id: 'next-steps',
    chapter: '05',
    shortLabel: '开始制作方案',
    title: '把这份手册落成你家自己的方案',
  },
] as const

export type GuideStageFilter = 'all' | 'rough' | 'finished'

export type GuideEcosystem = {
  id: string
  name: string
  subtitle: string
  stages: readonly ('rough' | 'finished')[]
  protocol: string
  prerequisites: string
  coreHardware: string
  budgetRange: string
  offlineLocal: string
  pros: readonly string[]
  cons: readonly string[]
  recommendedFor: string
}

export const GUIDE_ECOSYSTEMS: readonly GuideEcosystem[] = [
  {
    id: 'mijia',
    name: '小米米家（Mi Home）',
    subtitle: '品类最全 · 高性价比全屋联动首选',
    stages: ['rough', 'finished'],
    protocol: 'Wi-Fi + 蓝牙 Mesh 2.0 + Zigbee（多协议混合）',
    prerequisites: '全屋开关底盒预留零火线；独立高带机量主路由或 AC+AP（2.4G/5G 合理分频）',
    coreHardware: '小米中枢网关（核心本地自动化大脑）+ 蓝牙 Mesh 从网关',
    budgetRange: '¥5,000 – ¥15,000（高定无主灯约 2–3 万）',
    offlineLocal: '配小米中枢网关后，纯蓝牙 Mesh / 局域网核心联动断网照常执行（1 秒内响应）',
    pros: [
      'SKU 与家电生态最丰富，空调、电视、扫地机、净水器原生一站式联动',
      '单品价格透明、替换门槛低，水电期与精装升级均可灵活落地',
      '极客版自动化支持复杂条件与变量，可玩性与性价比最高',
    ],
    cons: [
      '高度依赖路由带机量与中枢网关摆位，弱电箱闷罐极易导致掉线',
      '若单条规则混入云端第三方设备，该规则会自动降级为云端执行',
    ],
    recommendedFor: '追求高性价比、全屋大家电联动、希望后续自由扩展的年轻与改善家庭',
  },
  {
    id: 'apple-home',
    name: 'Apple Home（HomeKit / Matter）',
    subtitle: '端侧隐私加密 · 苹果全家桶丝滑原生交互',
    stages: ['rough', 'finished'],
    protocol: 'Thread + Matter + 局域网 HAP 桥接（常搭 Aqara）',
    prerequisites: '家庭中枢必备（HomePod / HomePod mini / Apple TV 4K）+ 支持桥接的稳定内网',
    coreHardware: 'HomePod / Apple TV 家庭中枢 + Aqara M3 等 HomeKit / Matter 桥接网关',
    budgetRange: '¥15,000 – ¥40,000',
    offlineLocal: '所有指令默认走局域网端侧加密直连，无外网也可直接通过家庭 App 控灯与跑本地场景',
    pros: [
      'iPhone 控制中心、iPad、Apple Watch 与 Siri 原生零学习门槛，动效顺滑',
      '端到端隐私安全标准高，局域网本地控制非常纯粹',
      '通过 Matter / Aqara 桥接可平滑接入主流高性价比开关与传感器',
    ],
    cons: [
      '纯原生认证单品可选范围窄且溢价偏高',
      '复杂多条件自动化与国内大家电深度联动弱于米家，需合理跨接',
    ],
    recommendedFor: '苹果全家桶深度用户、重视隐私安全与极简原生操作体验的家庭',
  },
  {
    id: 'huawei',
    name: '华为鸿蒙智家（PLC）',
    subtitle: '电力线载波抗干扰 · 官方前装省心交付',
    stages: ['rough'],
    protocol: 'PLC-IoT 电力线载波 + Wi-Fi 6 骨干网',
    prerequisites:
      '必须水电前介入；照明强电回路独立空开，严禁与大功率压缩机混接或跨回路乱借零线；大号弱电箱配全屋网线',
    coreHardware: '华为智能主机（SE / EZ / Pro）+ PLC 照明模块 + 中控屏 S2',
    budgetRange: '¥40,000 – ¥100,000+',
    offlineLocal:
      '主机直接部署在本地配电/弱电端，断外网时照明、遮阳与核心本地场景依旧毫秒级稳态运行',
    pros: [
      '「网随电通」走强电载波传输，穿墙衰减极小、无线拥堵抗干扰能力强',
      '鸿蒙手机、车机与中控屏分布式协同体验统一，官方前装交付省心',
    ],
    cons: [
      '前装预算与改造成本明显高于无线方案，精装房几乎无法后装 PLC',
      '生态相对封闭，第三方小众设备接入自由度较低，对电工回路规范要求极严',
    ],
    recommendedFor: '毛坯大平层/新房、华为生态重度用户、希望官方前装一体交付的业主',
  },
  {
    id: 'knx',
    name: 'KNX（国际有线总线）',
    subtitle: '工业/金融级物理稳定 · 20 年生命周期',
    stages: ['rough'],
    protocol: '专用 EIB / KNX 双绞屏蔽总线（2×2×0.8 绿线）',
    prerequisites:
      '毛坯期手拉手串联或树形布专用总线（严禁首尾闭环）；预留超大号 DIN 导轨智能强电箱',
    coreHardware: 'KNX 总线电源 + 开关/调光执行器 + IP 网关 + 智能面板（ETS 编程调试）',
    budgetRange: '¥100,000 – ¥300,000+',
    offlineLocal: '分布式去中心化硬件总线，无主机单点故障，彻底断网仍维持工业级毫秒响应',
    pros: [
      '国际标准跨品牌互通（ABB/施耐德/永诺等），物理线缆免受 Wi-Fi/蓝牙干扰',
      '单个面板损坏不影响整屋系统，运行寿命可达 20 年以上',
    ],
    cons: [
      '设备与施工总预算高昂，水电封槽后几乎无法更改总线拓扑',
      '强依赖专业集成商与 ETS 工程师现场编程，后期调整需要服务支持',
    ],
    recommendedFor: '独栋别墅、顶豪大平层及把物理级稳定性置于首位的长期自住业主',
  },
  {
    id: 'others',
    name: '其他生态（Aqara 绿米 / Home Assistant / 涂鸦）',
    subtitle: '跨平台桥梁与发烧级全本地化',
    stages: ['rough', 'finished'],
    protocol: 'Aqara：Zigbee 3.0 + Thread + Matter；HA：开源多协议统一中枢',
    prerequisites:
      'Aqara 需配 M3 / E1 等 Zigbee/Matter 网关；HA 需常驻迷你主机/软路由及一定运维能力',
    coreHardware: 'Aqara 方舟 2.0 网关 / Home Assistant 迷你主机 + USB Zigbee/Thread 协调器',
    budgetRange: 'Aqara ¥15,000 – ¥40,000；HA 硬件丰俭由人',
    offlineLocal:
      'Aqara 方舟 2.0 支持局域网容灾；Home Assistant 可实现彻底脱离厂商云端的全本地控制',
    pros: [
      'Aqara 是精装/旧房接入 Apple Home 最成熟的桥梁，人体存在传感器与面板质感出众',
      'Home Assistant 打破一切品牌围墙，可把米家、苹果、KNX 与空调新风统一编排',
    ],
    cons: [
      'Home Assistant 长期升级与插件维护有一定学习门槛，不适合完全不想折腾的业主',
      '涂鸦系贴牌 OEM 较多，选购时务必确认统一 App 与本地网关支持，避免碎片化',
    ],
    recommendedFor: '苹果用户兼顾稳态选 Aqara；跨品牌整合与硬核极客选 Home Assistant',
  },
] as const

export type GuideCategoryId =
  | 'switches'
  | 'lighting'
  | 'appliances'
  | 'sensors'
  | 'security'
  | 'network'
  | 'extension'

export type GuideCategorySpec = {
  id: GuideCategoryId
  indexLabel: string
  title: string
  shortLabel: string
  subtitle: string
  principle: string
  specs: readonly string[]
  pitfalls: readonly string[]
  emptyCatalogSpecHint: string
}

export const GUIDE_CATEGORY_GUIDES: readonly GuideCategorySpec[] = [
  {
    id: 'switches',
    indexLabel: '01',
    title: '智能开关与中控屏',
    shortLabel: '开关中控',
    subtitle: '全屋交互基石 · 优先全屋零火线 + 86 深底盒',
    principle:
      '零火版开关由独立零线持续取电，稳定性、带载能力和离线率远胜单火版；搭配智能灯时开启「凌动 / 转无线模式」，可实现物理按键控灯且灯具永不断电离线。',
    specs: [
      '全屋所有开关底盒统一预留零火线（L + N + 控制线）',
      '86 底盒净深 ≥ 50mm（中控屏 / 零火多键建议 55–60mm）',
      '取消传统水电物理双控穿线，改用单控 + 无线贴装开关或场景联动',
      '客厅玄关或餐边柜留 1–2 个 86 中控屏点位，兼顾老人小孩直觉操作',
    ],
    pitfalls: [
      '不要在毛坯期为了省工钱留单火线，后期小瓦数灯具极易鬼火闪烁',
      '物理双控电线不仅多花工钱，还会与智能开关逻辑冲突，水电交底务必提前取消',
    ],
    emptyCatalogSpecHint:
      '选购关注：零火供电、继电器过零保护、支持「转无线/凌动」模式、86 标准尺寸与阻燃 PC 壳体。',
  },
  {
    id: 'lighting',
    indexLabel: '02',
    title: '智能灯具（无主灯 vs 有主灯）',
    shortLabel: '智能灯具',
    subtitle: '氛围核心 · 智能可调光灯具 + 凌动/转无线开关',
    principle:
      '无主灯（射灯、筒灯、磁吸轨道、线性灯带）通过冷暖色温（2700K–5700K）与 1%–100% 缓亮缓灭营造电影级层次感；有主灯（智能吸顶灯/吊灯）预算友好，补足局部氛围灯带同样出彩。',
    specs: [
      '显色指数 Ra ≥ 95（R9 > 80），深杯防眩遮光角 ≥ 30°，见光不见灯',
      '智能灯具配凌动开关或智能开关转无线模式，避免关墙开关后灯具失联',
      '灯带驱动电源务必放在可触及的 ≥40×40cm 吊顶检修口或窗帘盒内',
      '优先同协议（如全屋蓝牙 Mesh 2.0 或 Zigbee）编组，确保多灯齐亮齐灭不同步差',
    ],
    pitfalls: [
      '切忌把普通不可调光灯带接在智能开关上却指望调色温——普通灯只能做通断开关',
      '吊顶灯带变压器封死在石膏板里，日后坏一个驱动就得破拆吊顶',
    ],
    emptyCatalogSpecHint:
      '选购关注：蓝牙 Mesh 2.0 / Zigbee 协议、Ra≥95、深杯防眩（UGR<19）、支持 1% 深度无频闪调光与断电记忆。',
  },
  {
    id: 'appliances',
    indexLabel: '03',
    title: '智能大家电与生活设备',
    shortLabel: '窗帘家电',
    subtitle: '电视 / 扫地机上下水 / 电动窗帘 / 空调新风地暖',
    principle:
      '大家电和电动遮阳决定日常幸福感，但 90% 的遗憾都出在水电与木工尺寸没提前给够——只要尺寸与电源/上下水/协议接口到位，入住后随时按预算分批添置。',
    specs: [
      '电动窗帘盒：单轨宽 15–20cm、双轨宽 25–30cm，盒内距顶 15–20cm 留单/双五孔插座',
      '扫地机上下水：柜内净宽 50–60cm、净高 ≥60cm，进水 ≤65cm、排水 ≤30cm（带存水弯/止逆阀防臭）',
      '智能电视背景墙：预埋 50mm 穿线管 + 2 根 Cat6A 网线 + 多孔插座，彻底隐藏明线',
      '中央空调/地暖/新风：下单前确认设备型号是否支持 VRF 485 网关接入目标生态',
    ],
    pitfalls: [
      '双层帘只留 15cm 窗帘盒会导致布帘与纱帘互相摩擦卡顿',
      '扫地机排水口高于 30cm 或缺防臭存水弯，极易反味或排污不畅',
    ],
    emptyCatalogSpecHint:
      '选购关注：电动窗帘优选静音电机（<30dB）+ 断电手拉；扫地机核对超薄上下水基站净空；中央空调核对 VRF 485 网关品牌协议。',
  },
  {
    id: 'sensors',
    indexLabel: '04',
    title: '传感器与主动感知',
    shortLabel: '传感器',
    subtitle: '从「语音/手机控」迈向「无感主动智能」的分水岭',
    principle:
      '真正的全屋智能不是天天喊语音，而是人在灯亮、人走延时关、开窗自动关空调、漏水秒级报警。毫米波人体存在雷达与门窗磁是性价比最高的体验倍增器。',
    specs: [
      '卫生间 / 书房 / 客厅核心区优先毫米波人体存在雷达，解决静止看书或洗澡误关灯',
      '顶装/墙装存在雷达水电期预留 220V 或 5V/12V 常供电点位，免去频繁换电池',
      '门窗传感器装于入户门、阳台推拉门及高频开窗处，联动欢迎灯光与空调节能',
      '厨下净水器、阳台洗衣机、卫生间干区必放水浸传感器，小钱防大灾',
    ],
    pitfalls: [
      '红外人体传感器只能检测大幅移动，卫生间与书房单靠红外一定会出现“坐着不动灯灭了”',
      '毫米波雷达对着落地风扇、飘动窗帘或玻璃隔断外的走廊安装会频繁误触发',
    ],
    emptyCatalogSpecHint:
      '选购关注：24GHz 毫米波人体存在雷达（带独立光照度探测）、门窗磁、温湿度及 IP67 防水等级水浸传感器。',
  },
  {
    id: 'security',
    indexLabel: '05',
    title: '家庭安防与智能门锁',
    shortLabel: '门锁安防',
    subtitle: '「回家 / 离家」全屋场景的黄金触发源头',
    principle:
      '一把接入同生态的全自动智能门锁，能精准区分“室外开锁回家”和“室内反锁/离家布防”，联动玄关亮灯、窗帘开启、关闭警戒摄像头，比任何手动按键都自然。',
    specs: [
      '全自动锁体 + 生物识别（3D 结构光人脸 / 指静脉 / 指纹）+ 室内电子反锁',
      '支持同生态本地蓝牙 Mesh / Zigbee 联动，实时回报开锁身份与门虚掩状态',
      '室内外 2.5K 摄像头优先吊顶边角或门楣高位预留电源，注意镜头避开直射灯具',
      '室内摄像头配合「回家自动物理遮蔽 / 休眠」规则，兼顾安全与居家隐私',
    ],
    pitfalls: [
      '只买便宜纯 Wi-Fi 独立门锁不入全屋生态，往往无法精准触发回家/离家自动化',
      '安装门锁前先核对门厚、天地钩与霸王锁体尺寸，避免现场扩孔返工',
    ],
    emptyCatalogSpecHint:
      '选购关注：C 级直插锁芯、全自动静音锁体、双电池/锂电续航、支持米家/HomeKit 原生场景事件与门未关告警。',
  },
  {
    id: 'network',
    indexLabel: '06',
    title: '全屋网络与网关中枢',
    shortLabel: '网络网关',
    subtitle: '全屋智能的隐形地基 · 90% 掉线都源起于网络',
    principle:
      '智能设备本身流量极小，但并发连接数高（百平户型轻松 60–120 台设备）。稳定比极限跑分重要得多：光猫改桥接、主路由独立拨号、AP/Mesh 有线回程、中枢网关移出金属弱电箱。',
    specs: [
      '全屋每个房间 + 客厅电视墙预埋超六类 Cat6A 无氧铜网线，汇聚至大号弱电箱',
      '光猫切「桥接模式」，由独立高性能主路由或 AC+AP 承担拨号与 DHCP 带机',
      '为传统 2.4G IoT 设备保留清晰兼容的 2.4G SSID（避免全屋强开双频合一导致配网失败）',
      '无线路由器与小米/Aqara 中枢网关严禁闷在金属弱电箱内，须用网线引出至客厅开阔处',
    ],
    pitfalls: [
      '只靠运营商赠送光猫一体机带 80+ 智能设备，几乎必然出现随机离线与延迟卡顿',
      '金属弱电箱是天然法拉第笼，把中枢网关关在里面会让蓝牙 Mesh / Zigbee 信号折半',
    ],
    emptyCatalogSpecHint:
      '选购关注：带机量 ≥128 台的 Wi-Fi 6/7 主路由或 PoE AC+AP 套装、有线回程 Mesh、专用本地中枢网关。',
  },
  {
    id: 'extension',
    indexLabel: '07',
    title: '其他拓展与节能设备',
    shortLabel: '拓展节能',
    subtitle: '计量插座 / 浴霸 / 晾衣架 / 家充桩与车库联动',
    principle:
      '基础照明、遮阳、网络和安防稳态运行后，可按生活习惯逐步拓展厨房小家电计量监控、卫浴恒温浴霸、阳台电动晾衣架，以及别墅车库的充电桩与车库门联动。',
    specs: [
      '计量智能插座：监测非智能老家电功率状态（如洗衣机洗完提醒、咖啡机定时预热）',
      '智能浴霸：预留 1 路 2.5mm² 独立强电电源（非传统 5–6 根控制线，看具体型号确认）',
      '电动晾衣架：阳台顶面中心留 1 路零火电源，核对内推窗开启高度避免干涉',
      '家充桩 / 车库门：独立 6mm² 专线回路 + 车库稳定 Wi-Fi 覆盖，支持归家车库联动',
    ],
    pitfalls: [
      '大功率电器（电热水器、烤箱、壁挂空调）必须选用 16A 规格计量插座，严禁 10A 过载',
      '阳台电动晾衣架若未提前核对吊顶龙骨承重，后期容易下坠异响',
    ],
    emptyCatalogSpecHint:
      '选购关注：10A/16A 区分与过载断电保护、浴霸风暖 PTC 功率与机身厚度、电动晾衣架承重与遇阻即停。',
  },
] as const

export type GuideChecklistItem = {
  id: string
  label: string
  detail: string
  critical?: boolean
}

export type GuideConstructionPhase = {
  id: string
  stepLabel: string
  title: string
  timing: string
  summary: string
  items: readonly GuideChecklistItem[]
}

export const GUIDE_CONSTRUCTION_PHASES: readonly GuideConstructionPhase[] = [
  {
    id: 'pre-mep',
    stepLabel: '阶段 01',
    title: '水电改造前（黄金避坑窗口）',
    timing: '水电开槽放线前完成交底',
    summary:
      '全屋智能 80% 的成败在水电封槽前就已经决定，以下 10 条建议直接带去现场和电工逐项画线确认。',
    items: [
      {
        id: 'mep-neutral',
        label: '全屋所有开关底盒统一留零火线',
        detail: '含走廊、阳台、储物间与卫生间，保证后续零火开关与中控屏免返工。',
        critical: true,
      },
      {
        id: 'mep-no-2way',
        label: '取消传统物理双控穿线',
        detail: '卧室床头与楼梯口改单控 + 无线贴装开关或场景联动，更省线且不打架。',
        critical: true,
      },
      {
        id: 'mep-deep-box',
        label: '86 开关底盒净深 ≥ 50mm',
        detail: '智能开关背面电路模块较厚，浅底盒极难塞线，中控屏位建议 55–60mm 深盒。',
        critical: true,
      },
      {
        id: 'mep-cat6a',
        label: '每房及客厅预埋超六类 Cat6A 网线',
        detail: '客厅电视墙留双网线（主路由 + 中枢/机顶盒），所有网线直通弱电箱。',
      },
      {
        id: 'mep-weak-box',
        label: '换装大号弱电箱并内置 2–3 个强电插座',
        detail: '预留光猫、PoE 交换机散热空间；注意无线路由与网关稍后需放箱外。',
      },
      {
        id: 'mep-curtain',
        label: '窗帘盒宽度与电源预留到位',
        detail: '单轨 15–20cm、双轨 25–30cm，盒内侧墙距顶 15–20cm 留插座，紧贴滑轨端头。',
        critical: true,
      },
      {
        id: 'mep-robot',
        label: '扫地机器人上下水尺寸与防臭存水弯',
        detail: '净宽 50–60cm、净高 ≥60cm，进水 ≤65cm、排水 ≤30cm 加装止逆阀/存水弯与独立插座。',
      },
      {
        id: 'mep-radar',
        label: '卫生间/书房/客厅顶面预留毫米波雷达电源',
        detail: '从就近灯线常火常零引出（不受墙面机械断电影响），实现真存在感应。',
      },
      {
        id: 'mep-plc-knx',
        label: '华为 PLC / KNX 专用强电回路与总线交底',
        detail: 'PLC 照明回路独立空开不混压缩机电器；KNX 2×2×0.8 绿线手拉手串联严禁闭环。',
      },
      {
        id: 'mep-photo',
        label: '水电封槽前全屋管线高清拍照录像存档',
        detail: '标注墙面尺寸与强弱电走向，避免后期打孔装窗帘/挂画打穿暗线。',
      },
    ],
  },
  {
    id: 'ceiling',
    stepLabel: '阶段 02',
    title: '木工吊顶阶段',
    timing: '龙骨与石膏板封板前核验',
    summary: '确保灯具开孔、驱动检修与窗帘箱承重一次到位，避免装灯时才发现无法检修。',
    items: [
      {
        id: 'ceil-hatch',
        label: '灯带驱动 / 空调内机 / 窗帘尾端 / 浴霸必留 ≥40×40cm 检修口',
        detail: '变压器严禁封死在石膏板吊顶内，可优先借用筒灯大开孔或空调回风口检修。',
        critical: true,
      },
      {
        id: 'ceil-cutout',
        label: '核对射灯/筒灯开孔尺寸与灯带藏光槽',
        detail: '先定灯具开孔径（常见 75mm）再开孔，灯带槽内壁批灰刷白避免露灯珠颗粒。',
      },
      {
        id: 'ceil-reinforce',
        label: '窗帘箱与电动晾衣架位置提前打木工板/龙骨加固',
        detail: '大落地窗重窗帘与晾衣架满载需可靠吃钉基层，严禁仅靠石膏板承重。',
      },
    ],
  },
  {
    id: 'install-order',
    stepLabel: '阶段 03',
    title: '油漆后安装与入网顺序',
    timing: '乳胶漆完工、室内粉尘清理后执行',
    summary: '严格按「网络 → 中枢 → 执行层 → 感知层」四步依次上电配网，可避开 90% 莫名掉线与重绑。',
    items: [
      {
        id: 'inst-net',
        label: '① 网络先通：光猫桥接 → 主路由/AC+AP → 2.4G/5G 合理分频',
        detail: '先用手机满屋测速与漫游切换，确保每个房间和卫生间 2.4G 信号 ≥ -65dBm。',
        critical: true,
      },
      {
        id: 'inst-hub',
        label: '② 中枢网关上电：放在客厅开阔台面或吊顶外，绝不塞进金属弱电箱',
        detail: '优先有线网口直连主路由，确定它成为全屋唯一核心本地中枢。',
        critical: true,
      },
      {
        id: 'inst-actuators',
        label: '③ 安装执行层：零火开关、智能灯、电动窗帘与智能门锁',
        detail:
          '配智能灯的开关立刻开启「凌动 / 转无线模式」，并在 App 内完成无主灯分组与房间归属。',
      },
      {
        id: 'inst-sensors',
        label: '④ 安装感知层：毫米波人体雷达、门窗磁、水浸与温湿度',
        detail: '毫米波雷达需现场微调探测距离与干扰屏蔽区间，避开空调出风口与窗帘摆动区。',
      },
    ],
  },
  {
    id: 'commissioning',
    stepLabel: '阶段 04',
    title: '本地自动化与「拔线测试法」验收',
    timing: '交付入住前最终验收',
    summary:
      '不要一口气写 50 条炫技规则，先把每天必用的 4 条核心场景做成「断外网也能秒响应」的真本地化。',
    items: [
      {
        id: 'comm-4scenes',
        label: '先跑通 4 个高频刚需场景',
        detail:
          '① 开门回家迎宾 ② 离家一键全关布防 ③ 卫生间人来灯亮人走延时关 ④ 夜间起夜 10% 暖光。',
      },
      {
        id: 'comm-no-cloud-mix',
        label: '单条核心自动化严禁混入云端第三方设备',
        detail: '若把云端插座或非本地单品塞进回家灯光规则，会导致整条链路退回云端转发变慢。',
      },
      {
        id: 'comm-unplug-test',
        label: '执行「拔线测试法」真本地化验收',
        detail:
          '拔掉光猫外网光纤/WAN 线（保持家中路由器与中枢通电），实测开关、感应灯与核心场景在 1–2 秒内正常触发即验收合格！',
        critical: true,
      },
    ],
  },
] as const

export type GuideFaqItem = {
  id: string
  question: string
  answer: string
  takeaway: string
}

export const GUIDE_FAQS: readonly GuideFaqItem[] = [
  {
    id: 'faq-no-neutral',
    question: '1. 精装房 / 二手老房底盒没留零线，还能做全屋智能吗？',
    answer:
      '完全可以，有三种成熟路线：① 优先让电工检查灯口零线能否从暗管顺穿进开关底盒（能穿线最稳）；② 无法穿线时，若打算换智能灯具，直接把底盒火线与控制线短接常通，墙面换装免布线的无线贴装开关或凌动方案；③ 保留原普通灯具则选用大牌单火版智能开关（选配防闪烁电容适配低瓦数 LED）。',
    takeaway: '精装改造优先顺序：穿零线 > 智能灯+无线/凌动 > 单火开关。',
  },
  {
    id: 'faq-smart-light-vs-switch',
    question: '2. 无主灯到底选「智能灯 + 凌动/转无线开关」，还是「普通灯 + 智能开关」？',
    answer:
      '核心看你是否需要调光调色温。「智能灯 + 凌动/转无线开关」能实现色温随昼夜变化、1% 柔光起夜和影院/会客多氛围切换，是无主灯的完全体；而玄关储物间、阳台晾衣灯或吊灯不需要调光时，用「普通灯 + 零火智能开关」更省预算且换灯自由。全屋混搭性价比最高。',
    takeaway: '客餐厅主卧无主灯用智能灯+转无线；功能间用普通灯+零火开关。',
  },
  {
    id: 'faq-offline',
    question: '3. 家里断网了，灯还能开、自动化还能跑吗？怎么判断是不是真本地化？',
    answer:
      '首先，合规的智能开关在任何情况下都支持物理按键本地控灯；其次，自动化能否断网运行取决于是否走「本地中枢网关 + 本地协议（蓝牙 Mesh / Zigbee / Thread / PLC / KNX）」。最简单靠谱的验收方法就是上文的「拔线测试法」：拔掉外网网线、保留局域网通电，触发人体感应和无线开关看 1–2 秒内是否正常动作。',
    takeaway: '用「拔掉外网线、保局域网通电」实测 1–2 秒触发即可验明真本地化。',
  },
  {
    id: 'faq-wifi-drop',
    question: '4. 为什么手机看 Wi-Fi 满格，智能设备还是经常掉线？',
    answer:
      '常见有四大元凶：① 路由器或光猫带机量太低（老路由器超过 30–40 台设备就开始踢设备）；② 蓝牙 Mesh / Zigbee 中枢被闷在金属弱电箱里信号被屏蔽；③ 2.4G 频段未独立或信道拥堵；④ 开关未开启凌动/转无线，家人随手按断墙开关导致智能灯物理断电。按这 4 项逐一排查基本都能根治。',
    takeaway: '90% 掉线来自：光猫直带、网关关进铁箱、2.4G 拥堵、智能灯被硬断电。',
  },
  {
    id: 'faq-apple-budget',
    question: '5. 用 iPhone 一定要花大价钱全买原生 Apple HomeKit 设备吗？',
    answer:
      '不需要。最主流高性价比的落地方案是：买一台 HomePod mini 或 Apple TV 当家庭中枢，全屋开关、窗帘与传感器采用支持原生 HomeKit / Matter 桥接的 Aqara 绿米（或支持 Matter 的设备），既能把预算控制在合理区间，又能直接在 iPhone 控制中心与 Siri 丝滑控全屋；若还要联动小米高性价比大家电，也可在米家内并行使用。',
    takeaway: 'HomePod mini + Aqara/Matter 桥接是苹果用户最省心的高性价比路线。',
  },
  {
    id: 'faq-budget-allocation',
    question: '6. 不同预算（5 千 / 1.5 万 / 4 万 / 10 万+）应该优先把钱花在哪些刀刃上？',
    answer:
      '• 5 千档：优先解决刚需高频——全屋零火开关、中枢网关、智能门锁、客厅主卧电动窗帘与 2–3 个毫米波雷达；\n• 1.5 万档：在基础版上叠加客餐厅与主卧无主灯智能调光、全屋 AC+AP 稳定网络与水浸安防；\n• 4 万档：可选华为鸿蒙智家 PLC 前装或 Aqara / Apple Home 高定中控屏 + 全屋无主灯深度调光；\n• 10 万+档：独栋别墅/大平层可直接上 KNX 有线总线 + 专业灯光设计 + 影音暖通全集成。',
    takeaway: '钱永远优先花在「稳定网络 + 零火开关 + 门锁窗帘 + 高频房间调光与存在感知」。',
  },
  {
    id: 'faq-bathroom-radar',
    question: '7. 卫生间装红外人体传感器，洗澡或上厕所不动就关灯怎么解决？',
    answer:
      '红外传感器（PIR）只认“热源移动”，人坐着看手机或隔着淋浴玻璃洗澡就会判定无人而关灯。标准解法是换用「毫米波人体存在雷达」（支持侦测微动甚至静止呼吸，并可设延时关灯），同时配合卫生间门磁做“门关着不轻易关灯”的双重保险逻辑，从此彻底告别挥手续灯。',
    takeaway: '卫生间直接上毫米波人体存在雷达（优先顶装常供电），别只用普通红外。',
  },
  {
    id: 'faq-four-switches',
    question: '8. 零火开关、单火开关、凌动开关、无线开关到底怎么区分？',
    answer:
      '• 零火开关：需要零线+火线，最稳最主流，可当传统通断开关也可软件切「转无线」控智能灯；\n• 单火开关：底盒无零线时的妥协方案，仅靠微弱漏电待机，低瓦数灯具可能闪烁；\n• 凌动开关：自带回弹机械结构，按一下发出瞬断脉冲让支持凌动的智能灯翻转开关，灯具始终通电在线；\n• 无线开关：纯电池/免布线贴墙，不接强电，专门放在床头、门口做双控或一键离家场景按钮。',
    takeaway: '新装修无脑选零火开关 + 必要位置补无线贴装开关。',
  },
  {
    id: 'faq-diy-vs-pro',
    question: '9. 设备自购（京东/淘宝）找本地电工装，还是找专业智能调试师傅？',
    answer:
      '完全可以「自己按方案在京东/淘宝比价自购设备 + 按需发单找靠谱调试师傅」：水电与强电开关安装由装修电工按点位图与水电交底单完成；油漆后的网络桥接、中枢入网、无主灯编组、毫米波调参和本地自动化验收，如果自己没时间折腾，可以在繁梦空间「安装接单大厅」自主出价匹配本地专业调试师傅上门一次调稳。',
    takeaway: '设备透明自购不吃差价，复杂入网调试按需自主出价请专业师傅把关。',
  },
  {
    id: 'faq-how-eevee',
    question: '10. 如何在繁梦空间 10 分钟生成自家 2D 智能点位图、预算清单和水电参考？',
    answer:
      '点击页面任意「开始创作」入口进入 `/express`：上传你家户型图（支持手机拍照或开发商平面图）→ 一键生成全屋常见智能设备点位图 → 在项目详情页自由勾选/取消不需要的品类、切换无主灯/有主灯与生态、按需替换真实在售型号（附京东/淘宝直达买）→ 导出点位图与水电参考；如拿不准，还可花 ¥20 请专属顾问 1 对 1 把关微调。',
    takeaway: '上传户型图 → 勾选品类与型号 → 导出点位与报价 → 按需请顾问把关或发单安装。',
  },
] as const

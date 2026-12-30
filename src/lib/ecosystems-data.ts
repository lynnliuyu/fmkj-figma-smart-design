/**
 * 五大主流全屋智能生态单一数据源（Issue #814）。
 *
 * 严格约束：
 * - 所有技术指标基于 2025/2026 公开真实架构（无夸张参数、无编造假 SKU / 假价格）；
 * - 真实代表单品一律由 `src/lib/ecosystems-catalog.ts` 在服务端直读 Postgres `Products` 表投影；
 * - 图片与矢量标识全部使用已合规入仓的 `/editorial/` 本地高清素材。
 */

export type EcosystemSlug = 'mijia' | 'aqara' | 'apple-home' | 'harmony' | 'knx'

export type EcosystemFilterTag = 'prewire' | 'retrofit' | 'flagship'

export type EcosystemLogoSpec =
  | { kind: 'svg'; src: string; alt: string; width: number; height: number }
  | { kind: 'wordmark'; text: string }

export type EcosystemSpecCell = {
  label: string
  value: string
  detail: string
}

export type EcosystemPillar = {
  index: string
  title: string
  subtitle: string
  body: string
  highlight: string
}

export type EcosystemDefinition = {
  slug: EcosystemSlug
  name: string
  shortName: string
  englishName: string
  heroPhoto: string
  secondaryPhoto: string
  secondaryPhotoCaption: string
  logos: readonly EcosystemLogoSpec[]
  filterTags: readonly EcosystemFilterTag[]
  protocolBadge: string
  budgetBand: string
  tagline: string
  summary: string
  bestFor: string
  demoEco: 'mijia' | 'aqara'
  demoHouse: '110' | '180'
  specGrid: readonly EcosystemSpecCell[]
  pillars: readonly EcosystemPillar[]
  pros: readonly string[]
  cons: readonly string[]
  pitfalls: readonly string[]
  comparison: {
    protocol: string
    hub: string
    offline: string
    wiring: string
    budget: string
    fit: string
  }
  catalogSectionSubtitle: string
  catalogEmptyNote: string
}

export const ECOSYSTEM_FILTER_OPTIONS: ReadonlyArray<{
  key: 'all' | EcosystemFilterTag
  label: string
}> = [
  { key: 'all', label: '全部生态' },
  { key: 'prewire', label: '毛坯前装优选' },
  { key: 'retrofit', label: '精装与旧房改造' },
  { key: 'flagship', label: '大平层与独栋高定' },
]

export const ECOSYSTEMS: readonly EcosystemDefinition[] = [
  {
    slug: 'mijia',
    name: '小米米家',
    shortName: '米家',
    englishName: 'Xiaomi Mijia · HyperOS Connect',
    heroPhoto: '/editorial/photos/eco-mijia-hero.webp',
    secondaryPhoto: '/editorial/photos/eco-mijia-kitchen.webp',
    secondaryPhotoCaption: '客餐厨一体化无主灯、隐形灯带与吸顶音箱统一接入米家本地自动化。',
    logos: [
      { kind: 'svg', src: '/editorial/logos/xiaomi.svg', alt: 'Xiaomi', width: 28, height: 28 },
    ],
    filterTags: ['prewire', 'retrofit'],
    protocolBadge: '蓝牙 Mesh 2.0 · Wi-Fi',
    budgetBand: '¥8k – ¥25k',
    tagline: '国民级高性价比与最强大家电生态',
    summary:
      '依托小米中枢网关与蓝牙 Mesh 2.0 实现本地毫秒级闭环，覆盖灯光、开关、窗帘、传感到冰洗空厨全屋大家电，是目前中国家庭落地门槛最低、配件最齐全的实用首选。',
    bestFor: '100–160㎡ 刚需/改善平层、精装房零破墙改造、预算务实且重视大家电联动的业主',
    demoEco: 'mijia',
    demoHouse: '110',
    specGrid: [
      { label: '核心中枢', value: '小米中枢网关', detail: '支持多中枢主备容灾与本地极速引擎' },
      { label: '通信协议', value: '蓝牙 Mesh 2.0', detail: '秒级批量配网 · 超低功耗 · 同步调光' },
      { label: '断网本地执行', value: '原生支持', detail: '中枢网关内运行自动化，断外网不瘫痪' },
      {
        label: '布线门槛',
        value: '零火优先 / 单火兼容',
        detail: '精装旧房免重排线，毛坯预留零线更稳',
      },
      { label: '参考预算带', value: '¥8,000 – ¥25,000', detail: '100–180㎡ 常见全屋基础智能点位' },
      {
        label: '主交互入口',
        value: '米家 App / 小爱音箱',
        detail: '支持语音、实体开关与人车家流转',
      },
    ],
    pillars: [
      {
        index: '01',
        title: '中枢网关本地毫秒级闭环',
        subtitle: '断外网不停摆，关键场景本地直达',
        body: '与早期依赖云端转发不同，配备小米中枢网关后，回家开灯、起夜感应、过道人来灯亮等高频自动化均在局域网内直接执行，延迟显著降低，宽带波动或外网中断时核心照明与开关仍保持稳定响应。',
        highlight: '局域网直连 · 断网可用',
      },
      {
        index: '02',
        title: '蓝牙 Mesh 2.0 升级',
        subtitle: '秒级配网、更低功耗、灯光齐亮齐灭',
        body: '蓝牙 Mesh 2.0 在组网效率、广播抗干扰与电池续航上全面进化：全屋数十盏筒射灯下发调光与色温指令时同步性明显提升，开关按压反馈干脆利落，大幅减少传统无线灯光“逐个点亮”的割裂感。',
        highlight: '高并发群控 · 低功耗传感',
      },
      {
        index: '03',
        title: '澎湃智联 HyperOS Connect',
        subtitle: '把空调、扫地机、厨电真正编进生活剧本',
        body: '米家最大壁垒不仅是开关和灯，而是海量高性价比大家电与生活小电原生入网：空调、加湿器、新风、蒸烤箱、扫地机器人与门锁传感器无需折腾第三方插件，一套 App 即可完成离家一键休眠与归家环境预调。',
        highlight: '大家电原生覆盖 · 人车家协同',
      },
      {
        index: '04',
        title: '单中枢 200+ 节点与多中枢主备',
        subtitle: '从两居小户型到复式平层的弹性扩容',
        body: '单台小米中枢网关可稳定纳管大量蓝牙子设备与从网关，多房间或大面积住宅可采用有线回程部署从网关扩展覆盖，并启用多中枢自动选举主备容灾机制，避免单点离线影响全屋自动化。',
        highlight: '有线回程 · 主备自动接管',
      },
    ],
    pros: [
      '同档位硬件价格极具优势，第三方生态链（Yeelight / 领普 / 杜亚等）选择极其丰富',
      '大家电原生联动体验断档领先，空调/地暖/扫拖/洗烘一屏统管',
      '蓝牙 Mesh 2.0 调试门槛低，业主自买自装或找当地师傅调试成本低',
    ],
    cons: [
      '高定设计师款金属拨杆面板、线性艺术灯带与酒店级深度调光方案选择相对有限',
      '跨生态接入 Apple Home 需依赖特定带桥接能力的第三方产品或 Home Assistant',
      '大户型必须规划有线回程从网关，单靠 Wi-Fi 堆叠易出现信号死角',
    ],
    pitfalls: [
      '所有开关底盒强烈建议水电阶段预留零线（零火版稳定性与继电器寿命远胜单火版）',
      '100㎡ 以上户型务必在弱电箱或客厅预留网线直连小米中枢网关，避免中枢走无线',
      '同一空间筒射灯尽量选用同一调光协议与驱动品牌，防止低亮度频闪与色温不一致',
      '卫浴与厨房吊顶务必提前确认浴霸/凉霸/烟机的智能控制接口与独立供电回路',
    ],
    comparison: {
      protocol: '蓝牙 Mesh 2.0 / Wi-Fi',
      hub: '小米中枢网关（有线优先）',
      offline: '支持（中枢内本地执行）',
      wiring: '精装可装 / 毛坯留零线',
      budget: '¥8k – ¥25k',
      fit: '务实改善家庭 · 大家电党',
    },
    catalogSectionSubtitle:
      '实时从产品库筛选适用米家生态且已上架的在售正价代表单品（价格随库实时变动）。',
    catalogEmptyNote: '当前产品库暂未上架匹配的米家生态单品，可先浏览全部目录或预约顾问选型。',
  },
  {
    slug: 'aqara',
    name: 'Aqara 绿米',
    shortName: 'Aqara',
    englishName: 'Aqara · HomeKit & Matter Pioneer',
    heroPhoto: '/editorial/photos/eco-aqara-hero.webp',
    secondaryPhoto: '/editorial/photos/eco-aqara-salon.webp',
    secondaryPhotoCaption: '金属质感墙面开关、柔和洗墙灯与低调隐蔽的人体存在传感器相得益彰。',
    logos: [{ kind: 'wordmark', text: 'Aqara' }],
    filterTags: ['prewire', 'retrofit', 'flagship'],
    protocolBadge: 'Zigbee 3.0 · Thread · Matter',
    budgetBand: '¥18k – ¥55k',
    tagline: '苹果用户首选 · 质感、稳健与跨生态桥梁',
    summary:
      'Aqara 以方舟技术 2.0 防断网容灾、质感出众的妙控开关矩阵和极佳的 Apple Home 原生兼容著称，是兼顾设计美学、高端稳健性与未来 Matter 演进的中高端全屋主力方案。',
    bestFor: 'iPhone / Apple 全家桶家庭、注重面板工业设计与稳定度、预算充裕的改善平层及复式业主',
    demoEco: 'aqara',
    demoHouse: '180',
    specGrid: [
      { label: '核心中枢', value: '方舟智慧中枢 M3', detail: 'Zigbee 3.0 + Thread 边界路由 + PoE' },
      { label: '通信协议', value: 'Zigbee 3.0 / Thread', detail: '双协议抗干扰 · Matter 双向桥接' },
      {
        label: '断网本地执行',
        value: '方舟 2.0 容灾',
        detail: '集中与分布式双备份，单网关离线不断控',
      },
      { label: '布线门槛', value: '零火 + PoE 网线', detail: '建议网关与中控屏预留网线直连' },
      {
        label: '参考预算带',
        value: '¥18,000 – ¥55,000',
        detail: '100–180㎡ 质感开关、无主灯与窗帘',
      },
      {
        label: '主交互入口',
        value: 'Aqara / Apple 家庭',
        detail: '妙控旋钮盲操 + Siri 语音 + 场景屏',
      },
    ],
    pillars: [
      {
        index: '01',
        title: '方舟技术 2.0 集中-分布式容灾',
        subtitle: '网关宕机或断外网，全屋依然井然有序',
        body: '方舟技术 2.0 在局域网内构建“中枢 + 边缘节点”容灾拓扑：即使外网断开、云端波动甚至某一台从网关异常，主备中枢与本地自动化链路仍能接管灯光、窗帘与安防传感联动，稳定性对标专业商用级标准。',
        highlight: '双层容灾 · 异常自动切换',
      },
      {
        index: '02',
        title: '方舟智慧中枢 M3',
        subtitle: 'PoE 供电、6 路大功率红外与无损迁移',
        body: '作为旗舰跨协议大脑，M3 集成 Zigbee 3.0 与 Thread 边界路由，支持标准 PoE 与 Type-C 供电以摆脱杂乱插座；内置强穿透多向红外发射器接管传统空调影音，并支持从旧款 Aqara 网关一键无损迁移设备与场景。',
        highlight: 'Thread 边界路由 · 一键迁移',
      },
      {
        index: '03',
        title: '妙控开关与 3D 旋钮去面板化',
        subtitle: '告别满墙“密集恐惧症”，直觉盲操灯光窗帘',
        body: 'Aqara 在墙面工业设计上长期领先：妙控开关与带屏旋钮把繁杂的多回路灯光、色温微调与窗帘开合浓缩进极简金属/磨砂面板，既保留机械手感的可靠确认，又极大减少墙面开孔与视觉噪音。',
        highlight: '高定质感 · 减少墙面面板',
      },
      {
        index: '04',
        title: '顶级 Apple Home 与 Matter 桥接',
        subtitle: '一套硬件同时无缝服务苹果、安卓与未来生态',
        body: 'Aqara 长期深耕 Apple Home 原生认证，配合 M3 的 Matter 桥接能力，可将 Zigbee 传感器、开关乃至传统红外空调映射进 Matter 网络，让不同品牌手机与中枢都能共享同一套干净稳定的全屋硬件底座。',
        highlight: 'HomeKit 原生 · 红外转 Matter',
      },
    ],
    pros: [
      '墙面开关、人体存在传感器（mmWave）与电动窗帘质感优异、长期故障率极低',
      '对 iPhone / Apple Watch / HomePod 生态最友好，原生体验几乎无需折腾',
      '方舟技术 2.0 + PoE 中枢让多楼层独栋无线组网也能保持极高稳定度',
    ],
    cons: [
      '单品售价显著高于米家同类型设备，全屋预算需提前留出 1.5–2 倍弹性',
      '大家电（冰箱/洗衣机/扫地机）需跨品牌接入或搭配米家/Matter 互补',
      '部分高端系列需授权服务商调光对色，纯小白自行精调学习曲线略高于米家',
    ],
    pitfalls: [
      'M3 网关安装位务必提前布设六类网线（支持 PoE 更省插座，避免塞进全金属弱电箱）',
      '妙控屏与带屏旋钮需预留标准深底盒（≥ 50mm）与零火供电',
      '毫米波存在传感器应避开空调出风口、落地扇与大面积摇晃窗帘，减少误触发',
      '混用 Apple Home 与 Aqara 自动化时，建议同类逻辑只在一端配置，避免规则互相打架',
    ],
    comparison: {
      protocol: 'Zigbee 3.0 / Thread / Matter',
      hub: '方舟智慧中枢 M3（PoE）',
      offline: '支持（方舟 2.0 本地容灾）',
      wiring: '预留零线 + 网关网线',
      budget: '¥18k – ¥55k',
      fit: 'Apple 生态 · 质感美学派',
    },
    catalogSectionSubtitle:
      '实时筛选产品库内 Aqara 在售正价代表单品（价格与购买入口均直连真实数据库）。',
    catalogEmptyNote: '当前产品库暂未上架匹配的 Aqara 生态单品，可先浏览全部目录或预约顾问选型。',
  },
  {
    slug: 'apple-home',
    name: 'Apple Home',
    shortName: 'Apple Home',
    englishName: 'Apple Home · Matter & Thread',
    heroPhoto: '/editorial/photos/eco-apple-hero.webp',
    secondaryPhoto: '/editorial/photos/scene-warm-living.webp',
    secondaryPhotoCaption: '极简克制的窗帘采光与柔和暖光，原生融入 iPhone 控制中心与 Siri 交互。',
    logos: [
      {
        kind: 'svg',
        src: '/editorial/logos/homekit.svg',
        alt: 'Apple Home',
        width: 22,
        height: 22,
      },
      { kind: 'svg', src: '/editorial/logos/matter.svg', alt: 'Matter', width: 58, height: 14 },
    ],
    filterTags: ['retrofit', 'flagship'],
    protocolBadge: 'Matter · Thread · IPv6',
    budgetBand: '¥15k – ¥45k',
    tagline: '极致隐私、统一原生与 Matter + Thread 未来标准',
    summary:
      '不绑定单一硬件厂商，以 iPhone/iPad/Mac 原生「家庭」App 为中枢入口，依靠 Matter 统一协议与 Thread 低功耗自愈网络，在端到端加密下打造最克制、最尊重隐私的智能体验。',
    bestFor: '重度苹果设备用户、高度重视家庭视频隐私、希望跨品牌自由组合不锁死单一厂家的业主',
    demoEco: 'aqara',
    demoHouse: '110',
    specGrid: [
      {
        label: '核心中枢',
        value: 'Apple TV 4K / HomePod',
        detail: '内置 Thread 边界路由与本地家庭中枢',
      },
      { label: '通信协议', value: 'Matter / Thread', detail: 'IPv6 低功耗自愈 Mesh，跨品牌互通' },
      { label: '断网本地执行', value: '原生局域网', detail: '控制与自动化不经云端绕路，本地直达' },
      {
        label: '布线门槛',
        value: '轻度前装 / 精装友好',
        detail: '常电设备自动充当 Thread 中继节点',
      },
      {
        label: '参考预算带',
        value: '¥15,000 – ¥45,000',
        detail: '多为 Aqara / 飞利浦 / Nanoleaf 组合',
      },
      {
        label: '主交互入口',
        value: '家庭 App / Siri / 手表',
        detail: 'Home Key 轻触门锁与控制中心即点即控',
      },
    ],
    pillars: [
      {
        index: '01',
        title: 'Matter 统一语言跨品牌互通',
        subtitle: '一次扫码配对，多生态共享不锁死',
        body: 'Matter 由行业主流厂商共同推进，让开关、灯具、窗帘与传感器摆脱“一家一 App”的碎片化困境：只要硬件标注 Matter 认证，即可直接加入 Apple Home，并在未来随时与其他合规平台并行共享。',
        highlight: '跨生态兼容 · 长期不过时',
      },
      {
        index: '02',
        title: 'Thread IPv6 低功耗自愈 Mesh',
        subtitle: '常电节点自动接力，断一条自动绕路',
        body: 'Thread 基于标准 IPv6 构建低功耗网状网络：插电插座、开关与灯带天然作为路由节点互为中继，单节点失联时网络自动重算最优路径，电池门磁与传感器的待机时间与响应速度远优于传统 Wi-Fi 方案。',
        highlight: '无中心单点 · 自愈网状网',
      },
      {
        index: '03',
        title: '本地家庭中枢零云端绕路',
        subtitle: 'Apple TV 4K / HomePod 就近接管全屋规则',
        body: '所有家庭自动化逻辑均存储在你的 Apple TV 4K（优先有线版）或 HomePod 家庭中枢本地，而非公有云。内网直连响应快、外网断开不影响定时日出日落与回家触发，更杜绝因厂商服务器停运导致全屋变砖。',
        highlight: '本地计算 · 有线更稳',
      },
      {
        index: '04',
        title: '端到端加密与 HKSV 隐私壁垒',
        subtitle: '安防视频只有你能看，零数据出售',
        body: 'HomeKit 安全视频（HKSV）在本地中枢完成人形、宠物与车辆 AI 识别后再经端到端加密存入 iCloud，不计入云空间且厂商无法偷窥原片；门锁支持 Apple Wallet Home Key，抬手轻触 iPhone/Watch 秒速开锁。',
        highlight: 'E2EE 加密 · Home Key 门锁',
      },
    ],
    pros: [
      '交互克制清爽、零开屏广告、隐私保护处于消费级智能家居绝对天花板',
      'iPhone / Watch / Mac / CarPlay 跨端体验丝滑，Home Key 门锁与对讲体验独一档',
      '基于 Matter + Thread 开放标准，不被任何单一硬件品牌永久绑定',
    ],
    cons: [
      '原生可选的国产大家电（空调/扫地机/油烟机）少于米家，常需桥接方案补齐',
      '「家庭」App 内置自动化规则偏简洁，复杂条件嵌套需借助快捷指令或第三方 App',
      'Siri 复杂中文自然语言理解与长上下文场景能力弱于国内大模型语音助手',
    ],
    pitfalls: [
      '务必购置带以太网口的有线版 Apple TV 4K 或固定位置的 HomePod 作为主家庭中枢',
      '客厅到卧室跨承重墙时，在中间过道布置常电 Thread 设备（插座/智能开关）强化中继',
      '购买带 Matter/HomeKit 标识的第三方配件前，确认是否需保留原厂网关做固件升级与高级调光',
      '家用路由器需开启 IPv6 并确保 mDNS/组播在同一 VLAN 内畅通，避免配件频繁“无响应”',
    ],
    comparison: {
      protocol: 'Matter / Thread / IPv6',
      hub: 'Apple TV 4K（有线）/ HomePod',
      offline: '支持（家庭中枢本地执行）',
      wiring: '精装友好 / 预留网口与零线',
      budget: '¥15k – ¥45k',
      fit: '苹果全家桶 · 极致隐私派',
    },
    catalogSectionSubtitle: '实时从产品库筛选标明支持 Apple Home 或 Matter 的在售正价代表单品。',
    catalogEmptyNote:
      '当前产品库暂未上架标明 Apple Home / Matter 的单品，可先查阅 Aqara 生态或预约顾问按清单选配。',
  },
  {
    slug: 'harmony',
    name: '华为鸿蒙智家',
    shortName: '鸿蒙智家',
    englishName: 'Huawei HarmonyOS Home · PLC',
    heroPhoto: '/editorial/photos/eco-harmony-hero.webp',
    secondaryPhoto: '/editorial/photos/eco-harmony-facade.webp',
    secondaryPhotoCaption: '建筑感穿孔钛金属与温润格栅立面，主机级稳态覆盖贯穿入户到起居。',
    logos: [
      { kind: 'svg', src: '/editorial/logos/huawei.svg', alt: 'Huawei', width: 64, height: 12 },
    ],
    filterTags: ['prewire', 'flagship'],
    protocolBadge: '凌霄 PLC 电力线 · HarmonyOS',
    budgetBand: '¥40k – ¥120k+',
    tagline: '有电即有网 · 大平层与高端前装级系统方案',
    summary:
      '以「1+3+N」系统级架构为核心，依托凌霄 PLC 电力线载波打破钢筋混凝土穿墙衰减难题，配合全屋智能主机 X2 与星环智能中控屏 S2，提供高集成度、强交互与统一交付的前装体验。',
    bestFor: '140㎡+ 毛坯大平层、叠拼与独栋别墅、重视统一品牌售后交付及华为人车家体验的业主',
    demoEco: 'aqara',
    demoHouse: '180',
    specGrid: [
      { label: '核心中枢', value: '全屋智能主机 X2', detail: '边端 AI 算力 + 有线 PLC 集中调度' },
      { label: '通信协议', value: '凌霄 PLC 电力线', detail: '有电即有网，穿墙与跨层几乎无衰减' },
      {
        label: '断网本地执行',
        value: '高可靠本地闭环',
        detail: '主机直控全屋照明遮阳与环境子系统',
      },
      {
        label: '布线门槛',
        value: '强前装（毛坯同步）',
        detail: '配电箱预留主机安装位与独立零火回路',
      },
      {
        label: '参考预算带',
        value: '¥40,000 – ¥120,000+',
        detail: '按面积与子系统点位前装定制交付',
      },
      {
        label: '主交互入口',
        value: '智能中控屏 S2 / 小艺',
        detail: '多形态空间识别 + 星环旋钮 + 车家流转',
      },
    ],
    pillars: [
      {
        index: '01',
        title: '「1+3+N」系统级全屋架构',
        subtitle: '从单品拼装跃升为统一工程级系统',
        body: '以 1 台全屋智能主机统筹大脑，协同中控屏/智能语音/开关面板交互系统、网络与 PLC 通信底座，统一纳管照明、遮阳、冷暖新风、安防、影音与用水用电等 N 大子系统，大幅减少跨厂家扯皮与割裂感。',
        highlight: '系统级统筹 · 统一售后交付',
      },
      {
        index: '02',
        title: '凌霄 PLC 电力线载波',
        subtitle: '有电即有网，混凝土承重墙再厚也稳如磐石',
        body: '区别于依赖无线穿墙的常规方案，PLC 直接利用住宅既有强电铜线传输控制指令：在三层别墅、钢混厚墙及金属吊顶空间内依然具备极高连通率与抗干扰表现，同时避免额外部署大量控制信号线。',
        highlight: '有电即有网 · 抗穿墙衰减',
      },
      {
        index: '03',
        title: '全屋智能主机 X2 与主动 AI',
        subtitle: '边端本地计算，让家从“被动指令”走向“主动调节”',
        body: '主机集成高性能边端计算单元，结合空间存在传感与温湿光照数据，主动协同空调、新风、除湿与窗帘开合维持体感舒适；本地引擎保障高可靠响应，并支持鸿蒙系统持续 OTA 拓展新场景能力。',
        highlight: '边端 AI 感知 · 持续 OTA',
      },
      {
        index: '04',
        title: '智能中控屏 S2 与人车家流转',
        subtitle: '自动空间识别、星环按键与小艺大模型',
        body: '中控屏 S2 支持壁挂与桌面多形态自由切换，取下走到不同房间即可自动识别所在空间并切换对应控制界面；星环实体按键兼具盲操质感，搭配小艺大模型语音与鸿蒙智行车家联动，归家前即提前备好温度与迎宾光影。',
        highlight: '空间自动识别 · 车家互联',
      },
    ],
    pros: [
      'PLC 在厚墙大平层与多层独栋场景下通信稳定性远超纯无线堆叠方案',
      '统一品牌体验、工业设计高度协调，小艺语音与鸿蒙智行车家生态衔接自然',
      '前装方案从配电箱到调试验收流程规范，适合没精力自己折腾的繁忙业主',
    ],
    cons: [
      '前期投入门槛较高，整套系统通常需毛坯水电前入场，精装已完工住宅改造成本大',
      '生态相对闭环，外部高性价比第三方单品选择自由度不如米家或 Home Assistant',
      '后续维护与增配高度依赖授权服务商，DIY 自主折腾空间有限',
    ],
    pitfalls: [
      '水电交底阶段必须为全屋主机预留配电箱旁的独立安装空间与通风散热条件',
      'PLC 依赖强电回路洁净度，大功率杂牌电源适配器或滤波器可能引入干扰，需提前规划回路',
      '提前确认空调、地暖、新风协议网关型号（如 VRF 集中控制器接口），避免封顶后补线',
      '中控屏底盒建议按设计图预留标准深度与网线备份，保障后期升级无忧',
    ],
    comparison: {
      protocol: '凌霄 PLC 电力线 / HarmonyOS',
      hub: '全屋智能主机 X2',
      offline: '支持（主机级本地闭环）',
      wiring: '强前装（毛坯水电同步）',
      budget: '¥40k – ¥120k+',
      fit: '大平层 · 独栋 · 华为生态',
    },
    catalogSectionSubtitle:
      '展示库内实时匹配华为/鸿蒙生态的在售单品；主机与 PLC 子系统按户型点位前装定制。',
    catalogEmptyNote:
      '全屋智能主机 X2、凌霄 PLC 模块与前装子系统按户型点位表定制交付（绝不编造假 SKU / 假价）；可预约 ¥20 顾问出前装配置清单。',
  },
  {
    slug: 'knx',
    name: 'KNX + Home Assistant',
    shortName: 'KNX + HA',
    englishName: 'KNX Bus · Home Assistant',
    heroPhoto: '/editorial/photos/eco-knx-hero.webp',
    secondaryPhoto: '/editorial/photos/eco-knx-villa.webp',
    secondaryPhotoCaption:
      '极简建筑与无主灯木吊顶深处，双绞线总线以 15 年生命周期默默驱动全屋基础系统。',
    logos: [
      { kind: 'svg', src: '/editorial/logos/knx.svg', alt: 'KNX', width: 52, height: 18 },
      {
        kind: 'svg',
        src: '/editorial/logos/home-assistant.svg',
        alt: 'Home Assistant',
        width: 24,
        height: 24,
      },
    ],
    filterTags: ['prewire', 'flagship'],
    protocolBadge: 'KNX 总线 · DALI-2 · HA',
    budgetBand: '¥60k – ¥200k+',
    tagline: '30 年国际有线总线基座 × 开源万物互联大脑',
    summary:
      '被公认为大宅与别墅的“黄金终局组合”：欧洲 30 年去中心化 KNX 有线总线稳稳托底照明、调光、窗帘与暖通基础，再通过本地 Home Assistant 优雅接管传感、语音、新能源车与全球跨品牌设备。',
    bestFor: '毛坯独栋别墅、200㎡+ 高定大平层、追求 15 年稳定免折腾且不想被任何单一厂家锁死的业主',
    demoEco: 'aqara',
    demoHouse: '180',
    specGrid: [
      { label: '核心中枢', value: 'KNX 模块 + HA 主机', detail: '去中心化执行，HA 仅负责高阶联动' },
      {
        label: '通信协议',
        value: 'KNX 双绞线 + DALI-2',
        detail: '强电箱导轨模块直控，千级调光曲线',
      },
      {
        label: '断网本地执行',
        value: '物理级绝对可靠',
        detail: '断网甚至断中枢，墙面开关照常控灯',
      },
      {
        label: '布线门槛',
        value: '顶级前装（专用总线）',
        detail: '需提前布放绿色 KNX 双绞线与大电箱',
      },
      {
        label: '参考预算带',
        value: '¥60,000 – ¥200,000+',
        detail: '视回路数、面板品牌与 DALI 调光密度',
      },
      {
        label: '主交互入口',
        value: '欧洲高定面板 / HA / Siri',
        detail: '同时桥接 Apple Home 与多品牌语音',
      },
    ],
    pillars: [
      {
        index: '01',
        title: '欧洲 30 年去中心化国际标准',
        subtitle: '没有任何“唯一主机”，不怕厂家倒闭停服',
        body: 'KNX 是全球建筑电气领域唯一统一的开放总线标准（ISO/IEC 14543），数百个国际大牌（ABB / 西门子 / 施耐德 / GIRA / JUNG 等）完全互联互通。每个执行模块独立保存逻辑，无单点故障，设计生命周期长达 15–20 年。',
        highlight: '开放国际标准 · 15 年+寿命',
      },
      {
        index: '02',
        title: '断网断中枢，物理面板照常毫秒控灯',
        subtitle: '这是所有纯无线方案都难以复制的建筑级底气',
        body: '即使家里宽带断开、路由器重启甚至 Home Assistant 服务器完全关机，墙面 KNX 面板仍通过双绞线直达配电箱执行器完成开灯、DALI 丝滑调光与窗帘升降，家里老人孩子永远不需要担心“智能变瘫痪”。',
        highlight: '零云依赖 · 毫秒级直驱',
      },
      {
        index: '03',
        title: '「有线管基础 + 无线 HA 管末端」黄金架构',
        subtitle: '用 KNX 的绝对稳健，配 HA 的无限想象力',
        body: '基础硬装层（照明回路、调光色温、窗帘电机、地暖空调）100% 交给有线 KNX 总线保障底线；灵活变化层（人体存在传感、影音、扫地机、新能源车充电桩、电价谷峰与多生态语音）交给本地 HA 编排，兼顾传世稳定与前沿玩法。',
        highlight: '分层解耦 · 进退自如',
      },
      {
        index: '04',
        title: 'ETS 专业点位工程化与 UPS 冗余',
        subtitle: '每根线、每个群地址留档清晰，未来十年可维护',
        body: '项目交付时必须保存完整的 ETS 工程文件与配电箱端子排图；Home Assistant 宿主建议使用工控小主机有线直连并配置小型 UPS 保护，同时通过 HomeKit Bridge 导出极简纯净的控制卡片给全家手机使用。',
        highlight: 'ETS 留档 · 有线 + UPS',
      },
    ],
    pros: [
      '行业公认的最高稳定性与最长寿命，适合打算居住 10–15 年以上的别墅与大平层',
      '可自由选用全球顶级金属/玻璃/石材高定面板，DALI-2 酒店级线性深调光效果惊艳',
      '叠加 Home Assistant 后彻底打通品牌孤岛，支持最细颗粒度的能源与场景自动化',
    ],
    cons: [
      '毛坯水电前必须介入并由专业工程师画回路图、排大配电箱，前期规划与造价最高',
      '纯 KNX 调试依赖 ETS 授权工具与专业知识，务必与施工方约定移交完整工程源文件',
      'Home Assistant 进阶自动化需要一定学习成本或可靠运维顾问长期托管',
    ],
    pitfalls: [
      '签合同前写死条款：竣工验收必须移交完整 ETS `.knxproj` 工程文件与配电箱编号表',
      '强电配电箱必须按导轨模数预留 1.5 倍冗余空间（切忌挤得无法散热或后期扩回路）',
      'KNX 总线遵循“树形/线形/星形”拓扑，严禁头尾相接形成闭合环路，并做好弱电防干扰',
      '提前决定哪些灯光走 DALI-2 调光总线（客厅/主卧/餐厅），哪些普通开关回路即可，精准控预算',
    ],
    comparison: {
      protocol: 'KNX 双绞线 / DALI-2 / HA',
      hub: '去中心化（可选 HA 编排）',
      offline: '物理级（断中枢照常控）',
      wiring: '顶级前装（专用总线+大电箱）',
      budget: '¥60k – ¥200k+',
      fit: '独栋别墅 · 200㎡+ 终局派',
    },
    catalogSectionSubtitle:
      '展示库内实时匹配的 KNX / 通用高定在售单品；配电箱导轨模块与 ETS 调试按点位工程化报价。',
    catalogEmptyNote:
      'KNX 导轨执行器、DALI-2 调光电源与 ETS 工程编程按户型回路数定制报价（绝不编造假 SKU / 假价）；可预约 ¥20 顾问输出回路预算框架。',
  },
]

export const ECOSYSTEM_MAP: Record<EcosystemSlug, EcosystemDefinition> = {
  mijia: ECOSYSTEMS[0],
  aqara: ECOSYSTEMS[1],
  'apple-home': ECOSYSTEMS[2],
  harmony: ECOSYSTEMS[3],
  knx: ECOSYSTEMS[4],
}

export function getEcosystemBySlug(slug: string): EcosystemDefinition | null {
  return (ECOSYSTEM_MAP as Record<string, EcosystemDefinition | undefined>)[slug] ?? null
}

export function isEcosystemSlug(slug: string): slug is EcosystemSlug {
  return slug in ECOSYSTEM_MAP
}

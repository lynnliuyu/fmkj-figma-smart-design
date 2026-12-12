import type * as THREE from 'three';

/** 2D 平面坐标，单位：毫米 (mm)。映射规则：(x, y) -> Three.js (x/1000, elevation/1000, y/1000) */
export type Vec2Mm = [number, number];

/** 3D 尺寸，单位：毫米 (mm) */
export interface DimensionsMm {
  width: number;
  depth: number;
  height: number;
}

/** 资产主分类 */
export type AssetCategory =
  | 'architectural'
  | 'living'
  | 'dining'
  | 'bedroom'
  | 'study'
  | 'kitchen'
  | 'bathroom'
  | 'balcony'
  | 'entry'
  | 'mep'
  | 'decor';

/** 资产挂载类型 */
export type MountType = 'floor' | 'wall' | 'ceiling' | 'opening' | 'surface';

/** 模型本地 Y 轴原点约定 */
export type PivotY = 'bottom' | 'center' | 'top';

/** 模型本地 Z 轴原点约定（+Z 恒为模型正前方/朝向室内方向） */
export type PivotZ = 'back' | 'center';

/** 净距要求（单位 mm），用于动线与规范校验 */
export interface ClearanceMm {
  front?: number;
  back?: number;
  left?: number;
  right?: number;
}

/** 白模语义材质槽位（细分全屋品类独立材质：建筑/窗框/灯具/卫浴/家电/床品/沙发/地毯/台面/原木/分区柜体） */
export type WhiteMaterialRole =
  | 'wall'
  | 'wallCutCap'
  | 'floor'
  | 'floorWood'
  | 'floorWet'
  | 'floorGarage'
  | 'floorDeck'
  | 'floorPorch'
  | 'plinth'
  | 'baseboard'
  | 'windowFrame'
  | 'windowFrameUtility'
  | 'doorEntry'
  | 'doorInterior'
  | 'lightingMetal'
  | 'lightingDiffuser'
  | 'sanitaryCeramic'
  | 'sanitaryMetal'
  | 'fridgeBody'
  | 'fridgeTrim'
  | 'applianceMist'
  | 'applianceGunmetal'
  | 'bedFrame'
  | 'bedLinens'
  | 'bedThrowMaster'
  | 'bedThrowGuest'
  | 'sofaFabric'
  | 'sofaPillow'
  | 'rugFabric'
  | 'stoneCounter'
  | 'woodLight'
  | 'woodWalnut'
  | 'cabinet'
  | 'cabinetKitchen'
  | 'cabinetWardrobe'
  | 'cabinetWood'
  | 'cabinetAccent'
  | 'furniture'
  | 'furnitureSoft'
  | 'furnitureAccent'
  | 'device'
  | 'deviceAccent'
  | 'glass'
  | 'metal'
  | 'mep'
  | 'mepHighlight'
  | 'plant';

/** 材质调色板接口 */
export interface WhiteModelMaterials {
  get(role: WhiteMaterialRole): THREE.Material;
  edgeLine: THREE.LineBasicMaterial;
  edgeLineSubtle: THREE.LineBasicMaterial;
  mepEdgeLine: THREE.LineBasicMaterial;
  clearanceLine: THREE.LineBasicMaterial;
  selectionMaterial: THREE.MeshStandardMaterial;
  setTheme(theme: StudioTheme): void;
  setMepHighlight(enabled: boolean): void;
  /** 智控通透模式：墙体与普通家具变为轻盈半透明磨砂白模，突出智能设备与光效主角 */
  setTranslucentMode(enabled: boolean): void;
  /** 0 = 实体建筑白墙，1 = 通透水晶磨砂玻璃墙（支持 0..1 连续丝滑插值过渡，零 1 帧硬切） */
  setTranslucentBlend?(factor: number): void;
  dispose(): void;
}

export type StudioTheme = 'night' | 'mist' | 'sunny' | 'sunset';
export type WeatherType = 'clear' | 'cloudy' | 'rain' | 'snow';
export type WallDisplayMode = 'cutaway' | 'full' | 'low';
export type CameraPreset = 'iso' | 'perspective' | 'top';
export type CinemaCameraPresetId = 'overview' | 'living_golden' | 'master_mood' | 'kitchen_bath';
/** 室内照明设计方案：有主灯（吸顶/吊灯+辅助灯带） | 无主灯（防眩筒射灯+磁吸轨道+线性灯带） */
export type LightingDesignMode = 'main_light' | 'no_main_light';
/** 室内空调配置方案：中央空调（吊顶隐藏线性风口） | 挂机空调（壁挂式分体室内机） */
export type AcDesignMode = 'central' | 'wall_split';

/** 构建资产几何体时传入的上下文 */
export interface AssetBuildContext {
  size: DimensionsMm;
  materials: WhiteModelMaterials;
  params?: Record<string, number | string | boolean>;
  showEdges?: boolean;
}

/** 资产库 16 大类用电/智控设备统一特效分类 */
export type PoweredFxCategoryId =
  | 'hvac_ac'
  | 'air_purifier'
  | 'range_hood'
  | 'washer_dryer'
  | 'fridge'
  | 'tv_media'
  | 'curtain'
  | 'lock_door'
  | 'smart_switch'
  | 'smart_panel'
  | 'smart_bath'
  | 'network_sensor_light'
  | 'ev_vehicle'
  | 'garage_door'
  | 'ev_charger'
  | 'swimming_pool';

/** 统一模型中心五态交互生命周期（待机 / 悬停 / 选中 / 点击脉冲 / 渐进启动 -> 运行） */
export type PoweredFxLifecycleState =
  | 'idle'
  | 'hover'
  | 'selected'
  | 'click'
  | 'starting'
  | 'running';

/** 资产级统一五态（待机 / 悬停 / 选中 / 点击脉冲 / 渐进启动与运行）元数据规范 */
export interface PoweredFxSpec {
  /** 所属 16 大类智控设备分类 */
  category: PoweredFxCategoryId;
  /** 特效主视觉色（十六进制） */
  accentColor: number;
  /** 备选或待机提示色（如空调制热暖橙 / 净化器待机琥珀） */
  secondaryColor?: number;
  /** 悬停态中文操作提示 */
  actionHintZh: string;
  /** 运行态中文状态描述 */
  runningLabelZh: string;
  /** 待机态中文状态描述 */
  standbyLabelZh: string;
  /** 运行态是否持续驱动动态粒子/旋转动画 */
  animated?: boolean;
  /** 默认开机运行参考态 */
  defaultActive?: boolean;
}

/** 标准低多边形资产定义 */
export interface AssetDefinition {
  id: string;
  nameZh: string;
  nameEn: string;
  category: AssetCategory;
  mountType: MountType;
  pivotY: PivotY;
  pivotZ: PivotZ;
  defaultSize: DimensionsMm;
  minSize?: Partial<DimensionsMm>;
  maxSize?: Partial<DimensionsMm>;
  /** 关联的标准标高键名（对应 standards.ts 中的路径，例如 'mep.switchHeight'） */
  defaultElevationKey?: string;
  /** 无法查到键时的兜底离地高度（mm） */
  defaultElevationMm?: number;
  clearance?: ClearanceMm;
  /** 中英文别名，供未来 AI 识别映射 */
  tags: string[];
  description: string;
  /** 是否在碰撞检测中跳过（例如地毯、窗帘、吸顶灯、墙面开关等） */
  ignoreFloorCollision?: boolean;
  /** 用电设备资产级三态特效定义（悬停高亮 + 点击脉冲 + 高辨识运行特效） */
  poweredFx?: PoweredFxSpec;
  /** 构建 Three.js Group（坐标单位已换算为米，严格遵循 pivotY/pivotZ 约定） */
  build: (ctx: AssetBuildContext) => THREE.Group;
}

/** 墙体类型 */
export type WallType = 'exterior' | 'interior' | 'partition' | 'half';

export interface WallSpec {
  id: string;
  start: Vec2Mm;
  end: Vec2Mm;
  type?: WallType;
  thickness?: number;
  height?: number;
  /** 可强制指定剖切策略，未指定则根据视角与外墙属性智能判断 */
  cutawayPriority?: 'auto' | 'always_cut' | 'never_cut';
}

export type OpeningType =
  | 'entry_door'
  | 'interior_door'
  | 'sliding_door'
  | 'garage_door'
  | 'archway'
  | 'standard_window'
  | 'bay_window'
  | 'floor_window';

/** 门窗洞口规格（挂接在墙段上，渲染时自动开洞） */
export interface OpeningSpec {
  id: string;
  wallId: string;
  type: OpeningType;
  /** 洞口中心沿墙体 start -> end 方向的距离（mm） */
  offsetAlongWall: number;
  width?: number;
  height?: number;
  sillHeight?: number;
  /** 门扇开启朝向哪一侧（与墙段 left/right 一致） */
  swingSide?: 'left' | 'right';
  /** 门合页位置：靠近 start 端还是 end 端（决定锁侧，用于自动摆放开关） */
  hingeAt?: 'start' | 'end';
  /** 展示时门扇打开角度（度，默认 35° 便于看清动线） */
  openAngleDeg?: number;
}

export type RoomType =
  | 'living'
  | 'dining'
  | 'living_dining'
  | 'bedroom'
  | 'master_bedroom'
  | 'study'
  | 'kitchen'
  | 'bathroom'
  | 'entry'
  | 'balcony'
  | 'hallway'
  | 'garage'
  | 'terrace'
  | 'porch'
  | 'laundry'
  | 'utility'
  | 'closet'
  | 'pool';

export interface RoomSpec {
  id: string;
  name: string;
  type: RoomType;
  polygon: Vec2Mm[];
  ceilingHeight?: number;
  /** 可选地台抬高（mm），例如多功能房抬高地台 */
  floorElevationMm?: number;
  /** 是否湿区（用于地面微灰区分与默认厨卫吊顶标高） */
  isWetArea?: boolean;
}

/** 面向 AI 的四种语义化定位方式 */
export type PlacementSpec =
  | {
      mode: 'wall_attach';
      wallId: string;
      /** 墙的哪一侧：可直接写 left/right，或提供 roomId 自动朝向该房间内部 */
      side?: 'left' | 'right';
      roomId?: string;
      /** 沿墙定位方式：距起点、距终点、居中、或紧邻某门窗锁侧/合页侧 */
      anchor?: 'start' | 'end' | 'center' | 'opening_latch' | 'opening_hinge' | 'opening_center';
      openingId?: string;
      /** 沿基准点偏移（mm）；对 opening_latch/opening_hinge 为距洞口边缘净距，正值远离洞口 */
      offsetAlongWall?: number;
      /** 离墙面的额外间隙（mm），默认 0 表示紧贴墙面 */
      wallGap?: number;
      /** 覆盖标准离地高度（mm） */
      elevation?: number;
      /** 在墙面法线基础上额外旋转角度（度） */
      extraRotationDeg?: number;
    }
  | {
      mode: 'corner_attach';
      wallAId: string;
      wallBId: string;
      /** 主背靠墙（默认 wallAId） */
      primaryWall?: 'A' | 'B';
      roomId?: string;
      /** 沿主墙离开墙角的间距（mm） */
      offsetAlongPrimary?: number;
      /** 离次墙的间距（mm） */
      offsetFromSecondary?: number;
      elevation?: number;
    }
  | {
      mode: 'relative_to';
      targetItemId: string;
      /** 相对目标物体的方位（按目标物体的局部朝向定义） */
      relation: 'front' | 'back' | 'left' | 'right' | 'above' | 'on_top' | 'center_above';
      /** 边到边的净距（mm，center_above 为 0） */
      gap?: number;
      /** 沿垂直轴偏移（mm） */
      lateralOffset?: number;
      /** 相对目标物体的旋转增量（度，例如面对面传 180） */
      rotationOffsetDeg?: number;
      elevation?: number;
    }
  | {
      mode: 'world';
      position: Vec2Mm;
      /** 朝向角度（度）：0 = +Z(南), 90 = +X(东), 180 = -Z(北), -90 = -X(西) */
      rotationDeg?: number;
      elevation?: number;
    };

/** 单体资产摆放声明 */
export interface ItemSpec {
  id: string;
  assetId: string;
  label?: string;
  roomId?: string;
  placement: PlacementSpec;
  size?: Partial<DimensionsMm>;
  params?: Record<string, number | string | boolean>;
  /** 标记来源（如来自某个 Zone 套组） */
  sourceZoneId?: string;
}

/** 常用功能区场景套组调用声明 */
export interface ZonePresetInvocation {
  id: string;
  presetId: string;
  roomId: string;
  /** 主基准墙 ID（如沙发背墙、床头墙、厨房主台面墙） */
  primaryWallId: string;
  /** 可选次基准墙（如 L 型厨房转角墙、衣柜侧墙） */
  secondaryWallId?: string;
  /** 可选对侧墙（如客厅电视背景墙） */
  oppositeWallId?: string;
  /** 沿主墙偏移（mm） */
  offsetAlongWall?: number;
  /** 镜像翻转布置 */
  mirror?: boolean;
  /** 套组级参数覆写（如 bedWidth: 1800, diningSeats: 6） */
  options?: Record<string, number | string | boolean>;
}

/** 标准覆盖项（允许每个户型按需微调层高、墙厚或点位标高） */
export interface StandardsOverride {
  architecture?: Partial<ResidentialStandards['architecture']>;
  mep?: Partial<ResidentialStandards['mep']>;
  ergonomics?: Partial<ResidentialStandards['ergonomics']>;
}

/** 完整住宅标准参数表 */
export interface ResidentialStandards {
  architecture: {
    ceilingHeight: number;
    wetAreaCeilingHeight: number;
    exteriorWallThickness: number;
    interiorWallThickness: number;
    lightPartitionThickness: number;
    halfWallHeight: number;
    baseboardHeight: number;
    baseboardThickness: number;
    entryDoorWidth: number;
    entryDoorHeight: number;
    bedroomDoorWidth: number;
    bedroomDoorHeight: number;
    kitchenBathDoorWidth: number;
    kitchenBathDoorHeight: number;
    garageDoorWidth: number;
    garageDoorHeight: number;
    garageCeilingHeight: number;
    standardWindowSill: number;
    standardWindowHeight: number;
    bayWindowSill: number;
    bayWindowHeight: number;
    floorWindowSill: number;
    floorWindowHeight: number;
    cutawayWallHeight: number;
    plinthThickness: number;
    plinthMargin: number;
  };
  mep: {
    switchHeight: number;
    switchDoorOffset: number;
    generalSocketHeight: number;
    bedsideSocketHeight: number;
    deskCounterSocketHeight: number;
    tvWallSocketHeight: number;
    tvCabinetSocketHeight: number;
    acWallSocketHeight: number;
    acIndoorBottomHeight: number;
    fridgeSocketHeight: number;
    washerSocketHeight: number;
    vanitySocketHeight: number;
    toiletSocketHeight: number;
    distributionBoxBottomHeight: number;
    weakCurrentBoxBottomHeight: number;
    rangeHoodBottomHeight: number;
    evChargerElevation: number;
  };
  ergonomics: {
    kitchenCounterHeight: number;
    kitchenCounterDepth: number;
    kitchenWallCabinetBottom: number;
    kitchenWallCabinetDepth: number;
    diningTableHeight: number;
    chairSeatHeight: number;
    deskHeight: number;
    sofaSeatHeight: number;
    coffeeTableGap: number;
    tvCenterHeight: number;
    vanityHeight: number;
    mirrorCabinetBottom: number;
    showerValveHeight: number;
    showerHeadHeight: number;
    artworkCenterHeight: number;
    mainWalkwayMinWidth: number;
    secondaryWalkwayMinWidth: number;
    doorSwingClearance: number;
  };
}

/** 2D 户型原图底图与外墙轴线标定信息（用于 2D 原图 ⇄ 3D 空间 1:1 亚毫米级无缝转换，兼容 Eevee SheetObj） */
export interface Backdrop2dCalibration {
  /** 2D 户型底图地址（支持 Eevee Media URL、静态资源 URL 或 dataURL） */
  imageUrl: string;
  /** 原图原始像素宽高 */
  sourceWidth: number;
  sourceHeight: number;
  /** 可选裁剪区域（像素坐标；省略则使用整图） */
  cropPx?: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
  /** 原图上外墙中心线（或内容边界）对应的像素位置，用于精确像素-毫米标定 */
  wallBoundsPx?: {
    west: number;
    east: number;
    north: number;
    south: number;
  };
  /** 与 wallBoundsPx 对应的真实世界毫米坐标（省略时默认取 compiled.boundsMm） */
  wallBoundsMm?: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
}

/** 面向 AI 的完整户型声明式 JSON 协议 */
export interface FloorPlanSpec {
  meta: {
    id: string;
    name: string;
    description?: string;
    unit: 'mm';
    /** 可选预设照明方案参数：有主灯 / 无主灯 */
    lightingDesignMode?: LightingDesignMode;
    /** 可选预设空调方案参数：中央空调 / 挂机空调 */
    acDesignMode?: AcDesignMode;
    /** 可选 2D 原始户型底图标定参数（任意项目上传的平面图均可直接参与 2D ⇄ 3D 转换） */
    backdrop2d?: Backdrop2dCalibration;
    standards?: StandardsOverride;
  };
  walls: WallSpec[];
  openings: OpeningSpec[];
  rooms: RoomSpec[];
  zones?: ZonePresetInvocation[];
  items: ItemSpec[];
}

/** 求解后的具体 3D 位姿与元信息（单位 mm + 弧度） */
export interface ResolvedItem {
  spec: ItemSpec;
  asset: AssetDefinition;
  /** 世界平面中心/原点坐标（mm） */
  xMm: number;
  yMm: number;
  /** 标高（mm），含义由 asset.pivotY 决定 */
  elevationMm: number;
  /** 绕 Three.js Y 轴旋转角（弧度） */
  rotationRad: number;
  /** 最终应用尺寸（mm） */
  size: DimensionsMm;
  /** 2D 平面上的有向包围盒四角（mm），用于校验穿模 */
  footprintCornersMm: Vec2Mm[];
  /** 包围盒世界中心（mm） */
  worldCenterMm: { x: number; y: number; z: number };
  /** 人类可读的定位与标准来源说明（用于 UI 展示） */
  placementSummary: string;
  elevationSource: string;
  /** 仅当存在解析告警时填充 */
  warning?: string;
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code:
    | 'ITEM_COLLISION'
    | 'DOOR_SWING_BLOCKED'
    | 'SWITCH_ON_HINGE_SIDE'
    | 'OUT_OF_WALL_BOUNDS'
    | 'UNKNOWN_ASSET'
    | 'PLACEMENT_FALLBACK'
    | 'CLEARANCE_TIGHT';
  message: string;
  itemIds: string[];
  positionMm?: { x: number; y: number; z: number };
}

/** 编译后的完整结果 */
export interface CompiledFloorPlan {
  spec: FloorPlanSpec;
  standards: ResidentialStandards;
  resolvedItems: ResolvedItem[];
  issues: ValidationIssue[];
  roomMetrics: Array<{
    id: string;
    name: string;
    type: RoomType;
    areaSqm: number;
    centroidMm: Vec2Mm;
    ceilingHeightMm: number;
  }>;
  boundsMm: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    depth: number;
    centerX: number;
    centerY: number;
  };
}

/** 场景组合套组定义 */
export interface ZonePresetDefinition {
  id: string;
  nameZh: string;
  nameEn: string;
  roomTypes: RoomType[];
  description: string;
  defaultOptions?: Record<string, number | string | boolean>;
  expand: (
    invocation: ZonePresetInvocation,
    plan: FloorPlanSpec,
    standards: ResidentialStandards
  ) => ItemSpec[];
}

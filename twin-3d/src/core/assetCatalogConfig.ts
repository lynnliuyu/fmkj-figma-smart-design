import type { GlbAssetMapping, GlbMaterialMode } from './glbAdapter';

/**
 * 视觉与资产风格配置中心（按品类分层：纤薄烟熏水晶墙 / 高通透柜体 / 暗夜轻奢软装 / 100% 实心科技设备）
 */
export type VisualStyleProfile = 'q_soft' | 'architectural';

export interface StudioVisualConfig {
  styleProfile: VisualStyleProfile;
  wallTranslucentOpacity: number;
  cabinetTranslucentOpacity: number;
  furnitureTranslucentOpacity: number;
  softFurnitureTranslucentOpacity: number;
  deviceOpacity: number;
  /** 外部 GLB 资产默认材质模式：'luxury_dark'（保留源 PBR 贴图或赋予暗夜轻奢质感）| 'white_sculpture'（统一白模） */
  glbMaterialMode: GlbMaterialMode;
  /**
   * 外部高精 .glb 模型热替换表（支持 Meshopt 与本地 Draco 压缩）：
   * 1. 将 .glb 放入 twin-3d/public/models/<assetId>.glb
   * 2. 在此登记相对路径 `./models/<assetId>.glb`（自动兼容 /、/twin-3d、/projects/[id]/twin-3d、?mode=asset-lab）
   * 3. 引擎自动归一化原点/朝向/毫米包围盒，并在加载失败时静默回退至程序化几何体
   */
  glbOverrides: Record<string, GlbAssetMapping>;
}

export const DEFAULT_STUDIO_VISUAL_CONFIG: StudioVisualConfig = {
  styleProfile: 'q_soft',
  wallTranslucentOpacity: 0.34,
  cabinetTranslucentOpacity: 0.28,
  furnitureTranslucentOpacity: 0.86,
  softFurnitureTranslucentOpacity: 0.9,
  deviceOpacity: 1.0,
  glbMaterialMode: 'luxury_dark',
  glbOverrides: {
    // 17 件 Windows Blender 5.2 Meshopt 高压缩精模（总计 795 KB，严格校准 +Z 正向与暗夜轻奢语义材质槽）
    // 客厅 & 餐厅软装
    sofa_curved: {
      url: './models/sofa_curved.glb',
      materialSlot: 'fabric_sofa',
      preserveAspect: false,
      castShadow: true,
    },
    armchair: {
      url: './models/armchair.glb',
      materialSlot: 'fabric_sofa',
      preserveAspect: true,
      castShadow: true,
    },
    coffee_table_round_set: {
      url: './models/coffee_table_round_set.glb',
      materialSlot: 'warm_wood',
      preserveAspect: true,
      castShadow: true,
    },
    side_table_round: {
      url: './models/side_table_round.glb',
      materialSlot: 'warm_wood',
      preserveAspect: true,
      castShadow: true,
    },
    dining_chair: {
      url: './models/dining_chair.glb',
      materialSlot: 'fabric_sofa',
      preserveAspect: true,
      castShadow: true,
    },

    // 卧室 & 书房
    bed_double: {
      url: './models/bed_double.glb',
      materialSlot: 'fabric_sofa',
      preserveAspect: false,
      castShadow: true,
    },
    nightstand: {
      url: './models/nightstand.glb',
      materialSlot: 'warm_wood',
      preserveAspect: true,
      castShadow: true,
    },
    desk_study: {
      url: './models/desk_study.glb',
      materialSlot: 'warm_wood',
      preserveAspect: false,
      castShadow: true,
    },
    office_chair: {
      url: './models/office_chair.glb',
      // 源模型椅背偏向 (+X, +Z) 对角，绕 Y 旋转 +130° 使椅背正对 -Z、座面正朝 +Z
      sourceForwardRotationDeg: 130,
      materialSlot: 'fabric_sofa',
      preserveAspect: true,
      castShadow: true,
    },

    // 景观绿植 & 艺术摆件
    potted_plant: {
      url: './models/potted_plant.glb',
      materialSlot: 'foliage',
      preserveAspect: true,
      castShadow: false,
    },
    indoor_planter: {
      url: './models/indoor_planter.glb',
      materialSlot: 'foliage',
      preserveAspect: true,
      castShadow: false,
    },
    art_pedestal: {
      url: './models/art_pedestal.glb',
      materialSlot: 'ceramic',
      preserveAspect: true,
      castShadow: false,
    },

    // 厨卫 & 智能大家电（完整保留 #387 悬停/点击/运行三态特效对齐）
    fridge_double: {
      url: './models/fridge_double.glb',
      // 源模型门面朝向 +X（0.74m 进深沿 X，0.94m 门宽沿 Z），绕 Y 旋转 -90° 对正 +Z 室内方向
      sourceForwardRotationDeg: -90,
      materialSlot: 'appliance_glass',
      preserveAspect: false,
      castShadow: true,
    },
    range_hood: {
      url: './models/range_hood.glb',
      // 6cm 超薄嵌入式烟机保持真实纵横比，避免垂直拉伸变形，贴合吊柜底部与 #387 灶台光锥对齐
      materialSlot: 'appliance_glass',
      preserveAspect: true,
      castShadow: false,
    },
    tv_wall: {
      url: './models/tv_wall.glb',
      // 源模型屏幕面朝向 +Z 但法线内翻，开启 doubleSided 渲染完整黑曜玻璃屏并遮蔽背面接口
      materialSlot: 'appliance_glass',
      preserveAspect: false,
      castShadow: false,
      doubleSided: true,
    },
    toilet_standard: {
      url: './models/toilet_standard.glb',
      // 源模型墙面冲水背板在 -X、坐便器主体朝 +X，绕 Y 旋转 -90° 对正 +Z 室内方向
      sourceForwardRotationDeg: -90,
      materialSlot: 'ceramic',
      preserveAspect: true,
      castShadow: false,
    },
    shower_set: {
      url: './models/shower_set.glb',
      // 源模型立管阀体在 -X、顶喷花洒伸向 +X，绕 Y 旋转 -90° 对正 +Z 淋浴区方向
      sourceForwardRotationDeg: -90,
      materialSlot: 'brushed_metal',
      preserveAspect: true,
      castShadow: false,
    },
    // 注：washer_dryer / ac_wall_indoor / air_purifier 及 Issue #439 新增 35 件精模在 glbAdapter.ts 的 GLB_ASSET_OVERRIDES 中合并注册
  },
};

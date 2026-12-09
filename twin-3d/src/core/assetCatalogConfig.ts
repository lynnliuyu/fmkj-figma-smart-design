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
    // Phase 2 高精 Blender/CC0 GLB 资产接入口（统一使用相对路径 `./models/<assetId>.glb`）：
    // sofa_curved: { url: './models/sofa_curved.glb', materialSlot: 'fabric_sofa', preserveAspect: true },
    // bed_double: { url: './models/bed_double.glb', materialSlot: 'fabric_sofa', preserveAspect: true },
    // dining_table: { url: './models/dining_table.glb', materialSlot: 'warm_wood', preserveAspect: true },
    // armchair: { url: './models/armchair.glb', materialSlot: 'fabric_sofa', preserveAspect: true },
    // indoor_planter: { url: './models/indoor_planter.glb', materialSlot: 'foliage', preserveAspect: true },
    // toilet_standard: { url: './models/toilet_standard.glb', materialSlot: 'ceramic', preserveAspect: true },
    // washer_dryer: { url: './models/washer_dryer.glb', materialSlot: 'appliance_glass', preserveAspect: true },
    // fridge_double: { url: './models/fridge_double.glb', materialSlot: 'appliance_glass', preserveAspect: true },
  },
};

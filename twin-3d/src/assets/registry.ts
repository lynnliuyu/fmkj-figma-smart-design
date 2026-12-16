import { BEDROOM_STUDY_ASSETS } from './bedroomStudy';
import { BLENDER_FURNITURE_ASSETS } from './blenderFurnitureAssets';
import { BLENDER_PACK_CATALOG_ASSETS, BLENDER_PACK_SCENE_HARDWARE_ASSETS } from './blenderPackAssets';
import { KITCHEN_BATH_ASSETS } from './kitchenBath';
import { LIVING_DINING_ASSETS } from './livingDining';
import { LUXURY_PENTHOUSE_ASSETS } from './luxuryPenthouseAssets';
import { MEP_ASSETS } from './mep';
import { OUTDOOR_ARCH_ASSETS } from './outdoorArch';
import { attachPoweredFxMetadata } from './poweredEffects';
import type { AssetCategory, AssetDefinition } from '../core/types';

export const ALL_ASSETS: AssetDefinition[] = [
  ...LIVING_DINING_ASSETS,
  ...BEDROOM_STUDY_ASSETS,
  ...KITCHEN_BATH_ASSETS,
  ...OUTDOOR_ARCH_ASSETS,
  ...LUXURY_PENTHOUSE_ASSETS,
  ...BLENDER_FURNITURE_ASSETS,
  ...BLENDER_PACK_CATALOG_ASSETS,
  ...MEP_ASSETS,
];

// 自动将 12 大类用电设备统一三态特效声明绑定到注册表中的对应 AssetDefinition
attachPoweredFxMetadata(ALL_ASSETS);

const assetMap = new Map<string, AssetDefinition>();
for (const asset of [...ALL_ASSETS, ...BLENDER_PACK_SCENE_HARDWARE_ASSETS]) {
  assetMap.set(asset.id, asset);
}

export function getAssetDefinition(assetId: string): AssetDefinition | undefined {
  return assetMap.get(assetId);
}

export const CATEGORY_LABELS: Record<AssetCategory | 'all', string> = {
  all: '全部标准资产',
  architectural: '建筑构件',
  living: '客厅家具',
  dining: '餐厅家具',
  entry: '玄关收纳',
  bedroom: '卧室家具',
  study: '书房办公',
  kitchen: '厨房设备',
  bathroom: '卫浴洁具',
  balcony: '家政阳台',
  mep: '强弱电点位',
  decor: '软装景观',
};

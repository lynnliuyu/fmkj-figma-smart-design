import type { AssetCategory, AssetDefinition } from '../core/types';
import { ALL_ASSETS } from './registry';

export const CATALOG_SECTIONS = {
  living: '客厅', bedroom: '卧室', kitchen: '餐厨', bathroom: '卫浴', outdoor: '车家与户外', mep: '智控机电',
} as const;

export type CatalogSection = keyof typeof CATALOG_SECTIONS;

const sectionByCategory: Record<AssetCategory, CatalogSection> = {
  living: 'living', entry: 'living', decor: 'living',
  bedroom: 'bedroom', study: 'bedroom',
  dining: 'kitchen', kitchen: 'kitchen',
  bathroom: 'bathroom',
  architectural: 'outdoor', balcony: 'outdoor',
  mep: 'mep',
};

export function catalogSection(asset: AssetDefinition): CatalogSection {
  if (asset.id === 'ev_charger_wallbox' || asset.id === 'entry_steps') return 'outdoor';
  if (asset.id === 'pantry_shelving') return 'kitchen';
  if (asset.id === 'washer_dryer' || asset.id === 'laundry_sink_cabinet') return 'bathroom';
  if (asset.id === 'walnut_slat_wall_panel' || asset.id === 'stone_tv_feature_wall') return 'living';
  return sectionByCategory[asset.category];
}

const normalize = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

export const catalogGroups = (Object.keys(CATALOG_SECTIONS) as CatalogSection[]).map((id) => ({
  id, label: CATALOG_SECTIONS[id], assets: ALL_ASSETS.filter((asset) => catalogSection(asset) === id),
}));

export function filterCatalog(query: string, section: CatalogSection | 'all') {
  const q = normalize(query);
  return catalogGroups
    .filter((group) => section === 'all' || group.id === section)
    .map((group) => ({
      ...group,
      assets: group.assets.filter((asset) =>
        !q || [asset.nameZh, asset.nameEn, asset.id, group.label, ...asset.tags].some((value) => normalize(value).includes(q))
      ),
    }))
    .filter((group) => group.assets.length > 0);
}

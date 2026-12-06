import React, { useMemo, useState } from 'react';
import {
  ALL_ASSETS,
  CATEGORY_LABELS,
  getAssetDefinition,
  listAssetsByCategory,
} from '../assets/registry';
import { DEFAULT_RESIDENTIAL_STANDARDS, lookupStandardValue } from '../core/standards';
import type { AssetCategory, DimensionsMm, StudioTheme } from '../core/types';
import { CatalogViewport } from './CatalogViewport';

export interface CatalogWorkspaceProps {
  theme: StudioTheme;
  mepHighlight: boolean;
}

export const CatalogWorkspace: React.FC<CatalogWorkspaceProps> = ({ theme, mepHighlight }) => {
  const [catalogCat, setCatalogCat] = useState<AssetCategory | 'all'>('all');
  const [selectedAssetId, setSelectedAssetId] = useState<string>(
    ALL_ASSETS[0]?.id ?? 'sofa_curved'
  );
  const [customSize, setCustomSize] = useState<DimensionsMm | null>(null);
  const [showAxes, setShowAxes] = useState(true);
  const [showClearance, setShowClearance] = useState(true);

  const catalogAssets = useMemo(() => listAssetsByCategory(catalogCat), [catalogCat]);
  const activeAsset = useMemo(
    () => getAssetDefinition(selectedAssetId) ?? ALL_ASSETS[0],
    [selectedAssetId]
  );
  const activeCatalogSize: DimensionsMm = customSize ?? activeAsset.defaultSize;
  const activeAssetElevInfo = lookupStandardValue(
    DEFAULT_RESIDENTIAL_STANDARDS,
    activeAsset.defaultElevationKey
  );

  const handleSelectCatalogAsset = (id: string) => {
    setSelectedAssetId(id);
    setCustomSize(null);
  };

  return (
    <div className="catalog-layout">
      <CatalogViewport
        asset={activeAsset}
        size={activeCatalogSize}
        theme={theme}
        showAxes={showAxes}
        showClearance={showClearance}
        mepHighlight={mepHighlight}
      />

      <div className="catalog-sidebar glass-card">
        <div className="catalog-cats">
          {(
            [
              'all',
              'living',
              'dining',
              'bedroom',
              'study',
              'kitchen',
              'bathroom',
              'entry',
              'mep',
              'decor',
            ] as const
          ).map((cat) => (
            <button
              key={cat}
              className={catalogCat === cat ? 'cat-chip active' : 'cat-chip'}
              onClick={() => setCatalogCat(cat)}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
        <div className="catalog-list">
          {catalogAssets.map((a) => (
            <button
              key={a.id}
              className={a.id === activeAsset.id ? 'asset-row active' : 'asset-row'}
              onClick={() => handleSelectCatalogAsset(a.id)}
            >
              <div className="asset-row-name">{a.nameZh}</div>
              <div className="asset-row-meta">
                <code>{a.id}</code> · {a.defaultSize.width}×{a.defaultSize.depth}×
                {a.defaultSize.height}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="catalog-inspector glass-card">
        <div className="inspector-cat">
          {CATEGORY_LABELS[activeAsset.category]} · {activeAsset.mountType}
        </div>
        <div className="inspector-title">{activeAsset.nameZh}</div>
        <div className="catalog-desc">{activeAsset.description}</div>

        <div className="inspector-grid">
          <div className="kv">
            <span>原点约定</span>
            <strong>
              Y:{activeAsset.pivotY} / Z:{activeAsset.pivotZ}
            </strong>
          </div>
          <div className="kv">
            <span>默认标高</span>
            <strong className="accent-text">
              {activeAssetElevInfo
                ? `${activeAssetElevInfo.value} mm`
                : activeAsset.mountType === 'ceiling'
                  ? '2800 mm 顶面'
                  : '0 mm 地面'}
            </strong>
          </div>
        </div>

        <div className="param-sliders">
          {(['width', 'depth', 'height'] as const).map((axis) => {
            const base = activeAsset.defaultSize[axis];
            const min = Math.max(20, Math.round(base * 0.5));
            const max = Math.round(base * 1.8);
            const val = activeCatalogSize[axis];
            const label = axis === 'width' ? '宽 W' : axis === 'depth' ? '深 D' : '高 H';
            return (
              <label key={axis} className="slider-row">
                <span>
                  {label}: <strong>{val} mm</strong>
                </span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={10}
                  value={val}
                  onChange={(e) =>
                    setCustomSize({
                      ...activeCatalogSize,
                      [axis]: Number(e.target.value),
                    })
                  }
                />
              </label>
            );
          })}
          {customSize && (
            <button className="btn-secondary small-btn" onClick={() => setCustomSize(null)}>
              恢复国标默认尺寸
            </button>
          )}
        </div>

        <div className="catalog-toggles">
          <button
            className={showAxes ? 'dock-pill active' : 'dock-pill'}
            onClick={() => setShowAxes((v) => !v)}
          >
            原点轴 & +Z 朝向
          </button>
          <button
            className={showClearance ? 'dock-pill active' : 'dock-pill'}
            onClick={() => setShowClearance((v) => !v)}
          >
            安全净距框
          </button>
        </div>
      </div>
    </div>
  );
};

export default CatalogWorkspace;

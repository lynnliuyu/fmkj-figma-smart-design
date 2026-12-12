import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Box,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Orbit,
  Power,
  Search,
  Sparkles,
} from 'lucide-react';
import { GLB_ASSET_OVERRIDES } from '../core/glbAdapter';
import type { AssetDefinition } from '../core/types';
import { ALL_ASSETS } from './registry';
import { catalogGroups, filterCatalog, type CatalogSection } from './assetLabCatalog';
import type { ModelSource } from './assetLabModel';
import { createCatalogStudio } from './assetLabStudio';

interface Props {
  onExitLab: () => void;
  slotCount: number;
  children: ReactNode;
}

export function AssetLabGallery({ onExitLab, slotCount, children }: Props) {
  const [catalog, setCatalog] = useState(false);
  return (
    <section className="asset-lab-shell" data-slot="asset-fx-lab">
      <header className="asset-lab-topbar">
        <strong className="asset-lab-badge">
          <Sparkles size={14} /> ASSET FX LAB
        </strong>
        <nav aria-label="资产库视图">
          <button
            type="button"
            data-action="lab-showcase"
            aria-pressed={!catalog}
            onClick={() => setCatalog(false)}
          >
            智控特效展台 ({slotCount})
          </button>
          <button
            type="button"
            data-action="lab-catalog"
            aria-pressed={catalog}
            onClick={() => setCatalog(true)}
          >
            全屋模型总库 ({ALL_ASSETS.length})
          </button>
        </nav>
        <button type="button" className="asset-lab-exit-btn" onClick={onExitLab} title="返回 3D 户型空间">
          <ArrowLeft size={13} /> 返回空间
        </button>
      </header>
      <section className="asset-lab-view" hidden={catalog}>
        {children}
      </section>
      {catalog && <Catalog />}
    </section>
  );
}

function Catalog() {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<CatalogSection | 'all'>('all');
  const [selection, setSelection] = useState(ALL_ASSETS[0]);
  const groups = filterCatalog(query, section);
  const matches = groups.flatMap((group) => group.assets);
  const index = Math.max(0, matches.indexOf(selection));
  const asset = matches[index];
  const list = useRef<HTMLElement>(null);

  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [asset, section, query]);

  return (
    <section className="asset-lab-view asset-catalog" data-slot="lab-catalog">
      <aside className="asset-lab-sidebar" aria-label="全屋模型列表">
        <header className="asset-lab-header">
          <label className="catalog-search">
            <Search size={15} />
            <input
              type="search"
              data-slot="catalog-search"
              placeholder="搜索模型、别名或编号"
              aria-label="搜索模型"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <nav className="catalog-filters" aria-label="按空间筛选">
            <button
              type="button"
              data-catalog-category="all"
              aria-pressed={section === 'all'}
              onClick={() => setSection('all')}
            >
              全部
            </button>
            {catalogGroups.map((group) => (
              <button
                type="button"
                key={group.id}
                data-catalog-category={group.id}
                aria-pressed={section === group.id}
                onClick={() => setSection(group.id)}
              >
                {group.label}
              </button>
            ))}
          </nav>
        </header>
        <section ref={list} className="asset-lab-list">
          {groups.map((group) => (
            <section key={group.id} className="asset-lab-group">
              <h2 className="asset-lab-group-title">
                {group.label} · {group.assets.length}
              </h2>
              <section className="asset-lab-group-items">
                {group.assets.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-lab-model={item.id}
                    className={item === asset ? 'asset-lab-item selected' : 'asset-lab-item'}
                    onClick={() => setSelection(item)}
                    aria-current={item === asset}
                  >
                    {item.nameZh}
                    <small>{GLB_ASSET_OVERRIDES[item.id] ? 'GLB' : '程序化'}</small>
                  </button>
                ))}
              </section>
            </section>
          ))}
        </section>
      </aside>
      {asset ? (
        <CatalogStage
          asset={asset}
          index={index}
          count={matches.length}
          step={(offset) => setSelection(matches[(index + offset + matches.length) % matches.length])}
        />
      ) : (
        <main className="catalog-empty">
          <p role="status">没有找到匹配的模型</p>
          <button
            className="asset-lab-btn"
            type="button"
            onClick={() => {
              setQuery('');
              setSection('all');
            }}
          >
            清除筛选
          </button>
        </main>
      )}
    </section>
  );
}

const sourceLabels: Record<ModelSource, string> = {
  glb: '高精度 GLB',
  procedural: '程序化精雕模型',
  loading: '正在载入 GLB…',
  fallback: 'GLB 加载失败 · 已显示程序化模型',
};

function CatalogStage({
  asset,
  index,
  count,
  step,
}: {
  asset: AssetDefinition;
  index: number;
  count: number;
  step: (offset: number) => void;
}) {
  const host = useRef<HTMLElement>(null);
  const studio = useRef<ReturnType<typeof createCatalogStudio> | null>(null);
  const [loaded, setLoaded] = useState<{ id: string; source: ModelSource }>();
  const source = loaded?.id === asset.id ? loaded.source : 'loading';
  const [powered, setPowered] = useState(false);
  const [rotating, setRotating] = useState(false);
  const { width, depth, height } = asset.defaultSize;

  useLayoutEffect(() => {
    const stage = createCatalogStudio(host.current!);
    studio.current = stage;
    return () => {
      stage.dispose();
      studio.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    setPowered(false);
    studio.current?.select(asset, (next) => setLoaded({ id: asset.id, source: next }));
  }, [asset]);

  return (
    <main className="catalog-stage" data-slot="catalog-stage" data-asset-id={asset.id} data-source={source}>
      <header>
        <section aria-live="polite">
          <h1>{asset.nameZh}</h1>
          <p>
            <Box size={14} /> {sourceLabels[source]}
          </p>
        </section>
        <nav aria-label="切换模型">
          <button type="button" aria-label="上一个模型" disabled={count < 2} onClick={() => step(-1)}>
            <ChevronLeft size={17} />
          </button>
          <output>
            {index + 1} / {count}
          </output>
          <button type="button" aria-label="下一个模型" disabled={count < 2} onClick={() => step(1)}>
            <ChevronRight size={17} />
          </button>
        </nav>
      </header>
      <figure ref={host} aria-label={asset.nameZh + '，可拖动旋转、滚轮或双指缩放'} />
      <footer>
        <section className="catalog-spec">
          <small>宽 × 深 × 高</small>
          <strong>
            {width} × {depth} × {height} mm
          </strong>
        </section>
        <nav aria-label="模型赏鉴">
          {asset.poweredFx && (
            <button
              type="button"
              data-action="catalog-power"
              aria-pressed={powered}
              onClick={() => {
                studio.current?.power(!powered);
                setPowered(!powered);
              }}
            >
              <Power size={14} />
              {powered ? '关闭特效' : '启动特效'}
            </button>
          )}
          <button
            type="button"
            data-action="catalog-rotate"
            aria-pressed={rotating}
            onClick={() => {
              studio.current?.rotate(!rotating);
              setRotating(!rotating);
            }}
          >
            <Orbit size={14} />
            {rotating ? '暂停旋转' : '360° 旋转'}
          </button>
          <button type="button" data-action="catalog-reset" onClick={() => studio.current?.reset()}>
            <Maximize2 size={14} />
            复位
          </button>
        </nav>
      </footer>
    </main>
  );
}

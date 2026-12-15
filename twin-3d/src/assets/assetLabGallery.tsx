import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Box,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Eye,
  Maximize2,
  Orbit,
  Power,
  Search,
  Sparkles,
  ZoomIn,
} from 'lucide-react';
import { GLB_ASSET_OVERRIDES } from '../core/glbAdapter';
import type { AssetDefinition } from '../core/types';
import { ALL_ASSETS } from './registry';
import { catalogGroups, filterCatalog, type CatalogSection } from './assetLabCatalog';
import type { ModelSource } from './assetLabModel';
import { createCatalogStudio } from './assetLabStudio';
import {
  BLENDER_HARDWARE_GLBS,
  findBlenderHardwareById,
  type BlenderHardwareAsset,
} from './blenderHardwareCatalog';
import {
  createBlenderHardwareStudio,
  type HardwareCameraViewKey,
  type HardwareStudioTelemetry,
} from './blenderHardwareStudio';

type LabViewMode = 'showcase' | 'catalog' | 'hardware';

function readInitialLabParams(): {
  view: LabViewMode;
  hardwareModelId: string | null;
  catalogModelId: string | null;
} {
  if (typeof window === 'undefined') {
    return { view: 'showcase', hardwareModelId: null, catalogModelId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  const model = params.get('model');
  if (tab === 'hardware') return { view: 'hardware', hardwareModelId: model, catalogModelId: null };
  if (tab === 'catalog') return { view: 'catalog', hardwareModelId: null, catalogModelId: model };
  return { view: 'showcase', hardwareModelId: model, catalogModelId: null };
}

interface Props {
  onExitLab: () => void;
  slotCount: number;
  children: ReactNode;
}

export function AssetLabGallery({ onExitLab, slotCount, children }: Props) {
  const initial = readInitialLabParams();
  const [view, setView] = useState<LabViewMode>(initial.view);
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
            aria-pressed={view === 'showcase'}
            onClick={() => setView('showcase')}
          >
            智控特效展台 ({slotCount})
          </button>
          <button
            type="button"
            data-action="lab-catalog"
            aria-pressed={view === 'catalog'}
            onClick={() => setView('catalog')}
          >
            全屋模型总库 ({ALL_ASSETS.length})
          </button>
          <button
            type="button"
            data-action="lab-hardware"
            aria-pressed={view === 'hardware'}
            onClick={() => setView('hardware')}
          >
            <Cpu size={13} />
            产品库精模硬件 ({BLENDER_HARDWARE_GLBS.length})
          </button>
        </nav>
        <button type="button" className="asset-lab-exit-btn" onClick={onExitLab} title="返回 3D 户型空间">
          <ArrowLeft size={13} /> 返回空间
        </button>
      </header>
      <section className="asset-lab-view" hidden={view !== 'showcase'}>
        {children}
      </section>
      {view === 'catalog' && <Catalog initialModelId={initial.catalogModelId} />}
      {view === 'hardware' && <BlenderHardwareGallery initialModelId={initial.hardwareModelId} />}
    </section>
  );
}

function Catalog({ initialModelId }: { initialModelId: string | null }) {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<CatalogSection | 'all'>('all');
  const [selection, setSelection] = useState(
    () => (initialModelId ? ALL_ASSETS.find((item) => item.id === initialModelId) : undefined) ?? ALL_ASSETS[0]
  );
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

  useEffect(() => {
    window.__CATALOG_LAB__ = {
      assetId: asset.id,
      source,
    };
    return () => {
      delete window.__CATALOG_LAB__;
    };
  }, [asset.id, source]);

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

declare global {
  interface Window {
    __CATALOG_LAB__?: {
      assetId: string;
      source: ModelSource;
    };
    __BLENDER_HARDWARE_LAB__?: {
      telemetry: HardwareStudioTelemetry;
      catalogIds: string[];
      selectModel: (id: string) => void;
      setPreset: (preset: HardwareCameraViewKey) => void;
    };
  }
}

function BlenderHardwareGallery({ initialModelId }: { initialModelId: string | null }) {
  const [selected, setSelected] = useState<BlenderHardwareAsset>(() => findBlenderHardwareById(initialModelId));
  const [preset, setPreset] = useState<HardwareCameraViewKey>('hero');
  const [rotating, setRotating] = useState(false);
  const [telemetry, setTelemetry] = useState<HardwareStudioTelemetry>({
    modelId: selected.id,
    glbUrl: selected.glbUrl,
    status: 'loading',
    meshes: 0,
    triangles: 0,
    materials: 0,
    drawCalls: 0,
    loadMs: 0,
  });

  const hostRef = useRef<HTMLElement>(null);
  const studioRef = useRef<ReturnType<typeof createBlenderHardwareStudio> | null>(null);
  const index = Math.max(0, BLENDER_HARDWARE_GLBS.findIndex((item) => item.id === selected.id));

  useLayoutEffect(() => {
    const studio = createBlenderHardwareStudio(hostRef.current!);
    studioRef.current = studio;
    return () => {
      studio.dispose();
      studioRef.current = null;
      delete window.__BLENDER_HARDWARE_LAB__;
    };
  }, []);

  useEffect(() => {
    setPreset('hero');
    setRotating(false);
    void studioRef.current?.select(selected, (next) => {
      setTelemetry(next);
    });
  }, [selected]);

  useEffect(() => {
    window.__BLENDER_HARDWARE_LAB__ = {
      telemetry,
      catalogIds: BLENDER_HARDWARE_GLBS.map((item) => item.id),
      selectModel: (id: string) => setSelected(findBlenderHardwareById(id)),
      setPreset: (nextPreset: HardwareCameraViewKey) => {
        setPreset(nextPreset);
        setRotating(false);
        studioRef.current?.setPreset(nextPreset);
      },
    };
  }, [telemetry]);

  const stepModel = (offset: number) => {
    const nextIdx = (index + offset + BLENDER_HARDWARE_GLBS.length) % BLENDER_HARDWARE_GLBS.length;
    setSelected(BLENDER_HARDWARE_GLBS[nextIdx]);
  };

  const applyPreset = (nextPreset: HardwareCameraViewKey) => {
    setPreset(nextPreset);
    setRotating(false);
    studioRef.current?.setPreset(nextPreset);
  };

  const { width, height, depth } = selected.dimensionsMm;

  return (
    <section className="asset-lab-view asset-catalog hardware-lab-view" data-slot="lab-hardware">
      <aside className="asset-lab-sidebar" aria-label="产品库精模硬件列表">
        <header className="asset-lab-header">
          <h1 className="asset-lab-title">产品库精模硬件</h1>
          <p className="asset-lab-subtitle">Blender 原生 PBR · 本地离线 Draco GLB</p>
        </header>
        <section className="asset-lab-list">
          <section className="asset-lab-group">
            <h2 className="asset-lab-group-title">
              智能中控 · 开关 · 窗帘电机 · {BLENDER_HARDWARE_GLBS.length}
            </h2>
            <section className="asset-lab-group-items">
              {BLENDER_HARDWARE_GLBS.map((item) => {
                const isSelected = item.id === selected.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-hardware-model={item.id}
                    className={isSelected ? 'asset-lab-item hardware-card selected' : 'asset-lab-item hardware-card'}
                    aria-current={isSelected}
                    onClick={() => setSelected(item)}
                  >
                    <span className="hardware-card-main">
                      <span className="hardware-card-meta">
                        <strong>{item.brand}</strong> · {item.categoryZh}
                      </span>
                      <span className="hardware-card-title">{item.nameZh}</span>
                      <span className="hardware-card-dims">
                        {item.dimensionsMm.width}×{item.dimensionsMm.height}×{item.dimensionsMm.depth} mm ·{' '}
                        {item.fileSizeKb} KB Draco
                      </span>
                    </span>
                    <small className="hardware-card-badge">GLB</small>
                  </button>
                );
              })}
            </section>
          </section>
          <section className="hardware-ext-slot-note" aria-label="扩展槽说明">
            <strong>可扩展产线槽位</strong>
            <p>
              放入 <code>models/hardware/*.glb</code> 并在 <code>BLENDER_HARDWARE_GLBS</code> 追加 1
              项即可接入新精模，严格零外部 CDN。
            </p>
          </section>
        </section>
      </aside>
      <main
        className="catalog-stage hardware-softbox-stage"
        data-slot="hardware-glb-stage"
        data-model-id={selected.id}
        data-status={telemetry.status}
      >
        <header>
          <section aria-live="polite">
            <span className="hardware-eyebrow">
              {selected.brand} · {selected.sku} · {selected.categoryZh}
            </span>
            <h1>{selected.nameZh}</h1>
            <p>
              <Cpu size={14} />
              {telemetry.status === 'ready'
                ? `Blender 原生 PBR · 本地 Draco 离线解码 · ${telemetry.materials} 材质 / ${telemetry.triangles.toLocaleString()} 三角面 / ${telemetry.drawCalls} DC`
                : telemetry.status === 'error'
                  ? `GLB 载入失败：${telemetry.errorMessage ?? '未知错误'}`
                  : '正在通过本地 Draco 解码器载入 Blender GLB…'}
            </p>
          </section>
          <nav aria-label="切换硬件模型">
            <button
              type="button"
              aria-label="上一款硬件"
              disabled={BLENDER_HARDWARE_GLBS.length < 2}
              onClick={() => stepModel(-1)}
            >
              <ChevronLeft size={17} />
            </button>
            <output>
              {index + 1} / {BLENDER_HARDWARE_GLBS.length}
            </output>
            <button
              type="button"
              aria-label="下一款硬件"
              disabled={BLENDER_HARDWARE_GLBS.length < 2}
              onClick={() => stepModel(1)}
            >
              <ChevronRight size={17} />
            </button>
          </nav>
        </header>
        <figure ref={hostRef} aria-label={`${selected.nameZh} 柔光箱 3D 转台，可拖动旋转、滚轮缩放`} />
        <footer>
          <section className="catalog-spec hardware-spec-block">
            <small>
              物理尺寸（宽 × 高 × 厚） · {selected.materialNote}
            </small>
            <strong>
              {width} × {height} × {depth} mm
            </strong>
            <span className="hardware-finish-tags">
              {selected.finishTags.map((tag) => (
                <em key={tag}>{tag}</em>
              ))}
            </span>
          </section>
          <nav aria-label="影棚镜头与转台控制">
            <button
              type="button"
              data-action="hardware-preset-hero"
              aria-pressed={preset === 'hero' && !rotating}
              onClick={() => applyPreset('hero')}
            >
              <Eye size={14} />
              3/4 精修
            </button>
            <button
              type="button"
              data-action="hardware-preset-front"
              aria-pressed={preset === 'front' && !rotating}
              onClick={() => applyPreset('front')}
            >
              <Box size={14} />
              正面平视
            </button>
            <button
              type="button"
              data-action="hardware-preset-macro"
              aria-pressed={preset === 'macro' && !rotating}
              onClick={() => applyPreset('macro')}
            >
              <ZoomIn size={14} />
              微距细节
            </button>
            <button
              type="button"
              data-action="hardware-rotate"
              aria-pressed={rotating}
              onClick={() => {
                const next = !rotating;
                setRotating(next);
                studioRef.current?.setAutoRotate(next);
              }}
            >
              <Orbit size={14} />
              {rotating ? '暂停旋转' : '360° 旋转'}
            </button>
            <button
              type="button"
              data-action="hardware-reset"
              onClick={() => {
                setPreset('hero');
                setRotating(false);
                studioRef.current?.reset();
              }}
            >
              <Maximize2 size={14} />
              复位
            </button>
          </nav>
        </footer>
      </main>
    </section>
  );
}

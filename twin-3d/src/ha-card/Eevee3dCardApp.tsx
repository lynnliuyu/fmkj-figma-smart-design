import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ResolvedItem, StudioTheme, WallDisplayMode } from '../core/types';
import { FloorPlanStudioEngine, type StudioEngineSnapshot } from '../sdk/FloorPlanStudioEngine';
import type { ViewDimensionMode } from '../smart/blueprintMorph3D';
import type { SelectedSmartDevice } from '../smart/smartEffects3D';
import { FloorPlanViewport } from '../viewer/FloorPlanViewport';
import type { createViewportPerfProbe } from '../viewer/viewportPerfProbe';
import {
  buildBoundEntityLiveViews,
  buildHaServiceCallForBinding,
  resolveClicked3dTargetToBinding,
  type HaBindingIndex,
  type HaCardControlAction,
} from './haCardBridge';
import type {
  BoundEntityLiveView,
  EeveeHaCardConfig,
  EeveeHaSnapshot,
  HomeAssistantLike,
  ResolvedHaBinding,
} from './haCardTypes';

const CARD_LAYERS = { architecture: true, furniture: true, mep: true };

export interface Eevee3dCardAppProps {
  engine: FloorPlanStudioEngine;
  bindingIndex: HaBindingIndex;
  config: EeveeHaCardConfig;
  snapshot: EeveeHaSnapshot | null;
  hass: HomeAssistantLike | null;
  liveViews: BoundEntityLiveView[];
  syncing: boolean;
  statusMessage: string | null;
  isPanelMode: boolean;
  onSyncNow: () => void;
  onCallService: (binding: ResolvedHaBinding, action?: HaCardControlAction) => Promise<void>;
  onRegisterPerfProbe?: (probe: ReturnType<typeof createViewportPerfProbe> | null) => void;
  onRegisterSelectBinding?: (fn: ((entityId: string | null) => void) | null) => void;
}

export const Eevee3dCardApp: React.FC<Eevee3dCardAppProps> = ({
  engine,
  bindingIndex,
  config,
  snapshot,
  hass,
  liveViews,
  syncing,
  statusMessage,
  isPanelMode,
  onSyncNow,
  onCallService,
  onRegisterPerfProbe,
  onRegisterSelectBinding,
}) => {
  const [snap, setSnap] = useState<StudioEngineSnapshot>(() => engine.getSnapshot());
  const [wallMode, setWallMode] = useState<WallDisplayMode>(() => config.wallMode ?? 'cutaway');
  const [viewDim, setViewDim] = useState<ViewDimensionMode>('3d');
  const [sleeping, setSleeping] = useState(false);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedSmartDev, setSelectedSmartDev] = useState<SelectedSmartDevice | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number>(0);

  useEffect(() => engine.subscribe(setSnap), [engine]);

  useEffect(() => {
    if (config.wallMode) setWallMode(config.wallMode);
  }, [config.wallMode]);

  useEffect(() => {
    onRegisterSelectBinding?.((entityId) => setSelectedEntityId(entityId));
    return () => onRegisterSelectBinding?.(null);
  }, [onRegisterSelectBinding]);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = 0;
      setToast(null);
    }, 1800);
  }, []);

  useEffect(() => () => { if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current); }, []);

  const demandRender = config.demandRender ?? true;
  const showHeader = config.show_header !== false;
  const showDeviceBar = config.show_device_bar !== false && liveViews.length > 0;
  const title = config.title || snapshot?.projectName || 'Eevee 3D 全屋';
  const isDayTheme = snap.theme === 'sunny' || snap.theme === 'mist';

  const selectedView = useMemo(
    () => (selectedEntityId ? liveViews.find((v) => v.binding.entityId === selectedEntityId) ?? null : null),
    [selectedEntityId, liveViews],
  );

  const dispatchAction = useCallback(
    async (binding: ResolvedHaBinding, action: HaCardControlAction = { type: 'toggle' }) => {
      const current = hass?.states?.[binding.entityId];
      const preview = buildHaServiceCallForBinding(binding, current, action);
      if (!preview) {
        setSelectedEntityId(binding.entityId);
        return;
      }
      try {
        await onCallService(binding, action);
        showToast(`${binding.label} · 指令已发送`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : `${binding.label} 控制失败`);
      }
    },
    [hass, onCallService, showToast],
  );

  const handleSelectItem = useCallback(
    (item: ResolvedItem | null) => {
      setSelectedItemId(item?.spec.id ?? null);
      if (!item) return;
      const binding = resolveClicked3dTargetToBinding({
        item,
        smartDevice: null,
        index: bindingIndex,
        pointMetaByItemId: snap.eeveePointMetaByItemId,
      });
      if (!binding) return;
      setSelectedEntityId(binding.entityId);
      if (binding.domain === 'light' || binding.domain === 'switch' || binding.domain === 'cover' || binding.domain === 'fan') {
        void dispatchAction(binding, { type: 'toggle' });
      }
    },
    [bindingIndex, snap.eeveePointMetaByItemId, dispatchAction],
  );

  const handleSelectSmartDevice = useCallback(
    (dev: SelectedSmartDevice | null) => {
      setSelectedSmartDev(dev);
      if (!dev) return;
      const binding = resolveClicked3dTargetToBinding({
        item: null,
        smartDevice: dev,
        index: bindingIndex,
        pointMetaByItemId: snap.eeveePointMetaByItemId,
      });
      if (!binding) return;
      setSelectedEntityId(binding.entityId);
      if (binding.domain === 'light' || binding.domain === 'switch' || binding.domain === 'cover' || binding.domain === 'fan') {
        void dispatchAction(binding, { type: 'toggle' });
      }
    },
    [bindingIndex, snap.eeveePointMetaByItemId, dispatchAction],
  );

  const onlineCount = useMemo(() => liveViews.filter((v) => v.available).length, [liveViews]);
  const orderedLiveViews = useMemo(() => {
    if (!liveViews.some((v) => v.alert)) return liveViews;
    return [...liveViews].sort((a, b) => Number(b.alert) - Number(a.alert));
  }, [liveViews]);
  const heightStyle = useMemo<React.CSSProperties>(() => {
    if (isPanelMode) return {};
    if (typeof config.height === 'number') return { ['--eevee-card-height' as string]: `${config.height}px` };
    if (typeof config.height === 'string') return { ['--eevee-card-height' as string]: config.height };
    return {};
  }, [config.height, isPanelMode]);

  const nextTheme: StudioTheme = isDayTheme ? 'night' : 'sunny';

  return (
    <div
      className={`eevee-ha-root${isDayTheme ? ' is-day' : ''}${isPanelMode ? ' is-panel' : ''}`}
      data-demand-render={demandRender ? 'true' : 'false'}
      data-demand-sleeping={sleeping ? 'true' : 'false'}
      style={heightStyle}
    >
      <div className="eevee-ha-viewport">
        <FloorPlanViewport
          compiled={snap.compiled}
          smartState={snap.smartState}
          theme={snap.theme}
          weather={snap.weather}
          solarHour={snap.solarHour}
          translucentMode={snap.translucentMode}
          wallMode={wallMode}
          cameraPreset={snap.cameraPreset}
          cameraTrigger={snap.cameraRequestSeq}
          viewportActive={snap.viewportActive}
          showEdges={false}
          showAnnotations={false}
          mepHighlight={false}
          showWifiCoverage={false}
          qualityProfile="balanced"
          layers={CARD_LAYERS}
          selectedItemId={selectedItemId}
          activeRoomId={snap.activeRoomId}
          selectedSmartDevice={selectedSmartDev}
          onSelectItem={handleSelectItem}
          onSelectSmartDevice={handleSelectSmartDevice}
          viewDimension={viewDim}
          onViewDimensionChange={setViewDim}
          autoPlayMorph={false}
          embedMode="live"
          demandRender={demandRender}
          onDemandSleepChange={setSleeping}
          disableRemoteGlbs={config.disable_remote_glbs ?? true}
          onRegisterPerfProbe={onRegisterPerfProbe}
        />
      </div>

      {showHeader && (
        <header className="eevee-ha-topbar" data-slot="ha-card-header">
          <div className="eevee-ha-glass">
            <span className="eevee-ha-title" title={title}>{title}</span>
            {liveViews.length > 0 && (
              <>
                <span className="eevee-ha-sep" aria-hidden="true" />
                <span className="eevee-ha-meta" data-slot="ha-bound-count">
                  {onlineCount}/{liveViews.length} 实体
                </span>
              </>
            )}
            {demandRender && (
              <span className="eevee-ha-gpu-pill" data-slot="ha-gpu-status">
                <span className={`eevee-ha-dot ${sleeping ? 'is-sleep' : 'is-active'}`} />
                <span>{sleeping ? '0% GPU 休眠' : '实时渲染'}</span>
              </span>
            )}
          </div>

          <div className="eevee-ha-actions">
            <button
              type="button"
              className="eevee-ha-btn"
              data-action="toggle-theme"
              onClick={() => engine.setTheme(nextTheme)}
            >
              {isDayTheme ? '夜间' : '日间'}
            </button>
            <button
              type="button"
              className="eevee-ha-btn"
              data-action="toggle-view"
              aria-pressed={viewDim === '2d'}
              onClick={() => setViewDim((v) => (v === '3d' ? '2d' : '3d'))}
            >
              {viewDim === '3d' ? '2D' : '3D'}
            </button>
            <button
              type="button"
              className="eevee-ha-btn"
              data-action="toggle-wall"
              aria-pressed={wallMode === 'cutaway'}
              onClick={() => setWallMode((w) => (w === 'cutaway' ? 'full' : 'cutaway'))}
            >
              {wallMode === 'cutaway' ? '半切墙' : '全墙'}
            </button>
            <button
              type="button"
              className="eevee-ha-btn"
              data-action="sync-now"
              disabled={syncing}
              onClick={onSyncNow}
            >
              {syncing ? '同步中…' : '同步'}
            </button>
          </div>
        </header>
      )}

      {statusMessage && (
        <div className="eevee-ha-banner" role="status" data-slot="ha-status-banner">
          {statusMessage}
        </div>
      )}

      {selectedView && (
        <aside className="eevee-ha-popover" data-slot="ha-device-popover" data-entity-id={selectedView.binding.entityId}>
          <div className="eevee-ha-pop-head">
            <div>
              <div className="eevee-ha-pop-title">{selectedView.binding.label}</div>
              <div className="eevee-ha-pop-sub">
                {selectedView.binding.room} · {selectedView.binding.entityId}
              </div>
            </div>
            <button
              type="button"
              className="eevee-ha-pop-close"
              aria-label="关闭设备控制"
              onClick={() => setSelectedEntityId(null)}
            >
              ×
            </button>
          </div>

          <div className="eevee-ha-pop-row">
            <span>当前状态</span>
            <strong>{selectedView.summaryText}</strong>
          </div>

          {selectedView.binding.domain === 'light' && (
            <>
              <button
                type="button"
                className={`eevee-ha-pop-primary${selectedView.active ? ' is-secondary' : ''}`}
                data-action="popover-toggle"
                onClick={() => void dispatchAction(selectedView.binding, { type: 'toggle' })}
              >
                {selectedView.active ? '关闭灯光' : '开启灯光'}
              </button>
              <label className="eevee-ha-pop-row">
                <span>亮度</span>
                <span>{selectedView.brightnessPct ?? (selectedView.active ? 100 : 0)}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                className="eevee-ha-slider"
                aria-label="亮度调节"
                value={selectedView.brightnessPct ?? (selectedView.active ? 100 : 0)}
                onChange={(e) =>
                  void dispatchAction(selectedView.binding, {
                    type: 'set_brightness',
                    brightnessPct: Number(e.target.value),
                  })
                }
              />
              <div className="eevee-ha-seg">
                {([
                  [2700, '2700K 暖'],
                  [4000, '4000K 中'],
                  [5500, '5500K 冷'],
                ] as const).map(([k, txt]) => (
                  <button
                    key={k}
                    type="button"
                    className={Math.abs((selectedView.kelvin ?? 0) - k) < 400 ? 'is-active' : ''}
                    onClick={() => void dispatchAction(selectedView.binding, { type: 'set_kelvin', kelvin: k })}
                  >
                    {txt}
                  </button>
                ))}
              </div>
            </>
          )}

          {(selectedView.binding.domain === 'switch' || selectedView.binding.domain === 'fan') && (
            <button
              type="button"
              className={`eevee-ha-pop-primary${selectedView.active ? ' is-secondary' : ''}`}
              data-action="popover-toggle"
              onClick={() => void dispatchAction(selectedView.binding, { type: 'toggle' })}
            >
              {selectedView.binding.domain === 'fan'
                ? selectedView.active ? '关闭风扇' : '开启风扇'
                : selectedView.active ? '关闭开关' : '开启开关'}
            </button>
          )}

          {selectedView.binding.domain === 'cover' && (
            <>
              <div className="eevee-ha-seg">
                <button type="button" onClick={() => void dispatchAction(selectedView.binding, { type: 'set_position', positionPct: 100 })}>
                  全开
                </button>
                <button type="button" onClick={() => void dispatchAction(selectedView.binding, { type: 'set_position', positionPct: 50 })}>
                  半开
                </button>
                <button type="button" onClick={() => void dispatchAction(selectedView.binding, { type: 'set_position', positionPct: 0 })}>
                  闭合
                </button>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                className="eevee-ha-slider"
                aria-label="窗帘开度"
                value={selectedView.positionPct ?? (selectedView.active ? 100 : 0)}
                onChange={(e) =>
                  void dispatchAction(selectedView.binding, {
                    type: 'set_position',
                    positionPct: Number(e.target.value),
                  })
                }
              />
            </>
          )}

          {selectedView.binding.domain === 'climate' && (
            <>
              {selectedView.currentTempC !== undefined && (
                <div className="eevee-ha-pop-row">
                  <span>室内实测</span>
                  <span>{selectedView.currentTempC}°C</span>
                </div>
              )}
              <div className="eevee-ha-seg">
                {([
                  ['off', '关闭'],
                  ['cool', '制冷'],
                  ['heat', '制热'],
                ] as const).map(([m, txt]) => (
                  <button
                    key={m}
                    type="button"
                    className={selectedView.hvacMode === m ? 'is-active' : ''}
                    onClick={() => void dispatchAction(selectedView.binding, { type: 'set_climate_mode', hvacMode: m })}
                  >
                    {txt}
                  </button>
                ))}
              </div>
              <div className="eevee-ha-pop-row">
                <span>目标温度</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="eevee-ha-btn"
                    onClick={() =>
                      void dispatchAction(selectedView.binding, {
                        type: 'set_temperature',
                        temperature: (selectedView.targetTempC ?? 24) - 1,
                      })
                    }
                  >
                    −
                  </button>
                  <strong>{selectedView.targetTempC ?? 24}°C</strong>
                  <button
                    type="button"
                    className="eevee-ha-btn"
                    onClick={() =>
                      void dispatchAction(selectedView.binding, {
                        type: 'set_temperature',
                        temperature: (selectedView.targetTempC ?? 24) + 1,
                      })
                    }
                  >
                    +
                  </button>
                </div>
              </div>
            </>
          )}

          {selectedView.binding.domain === 'lock' && (
            <button
              type="button"
              className={`eevee-ha-pop-primary${selectedView.active ? ' is-secondary' : ''}`}
              data-action="popover-lock-toggle"
              onClick={() => void dispatchAction(selectedView.binding, { type: 'set_lock', locked: !selectedView.active })}
            >
              {selectedView.active ? '远程开锁' : '立即反锁'}
            </button>
          )}
        </aside>
      )}

      {showDeviceBar && (
        <nav className="eevee-ha-bottom" aria-label="已绑定设备" data-slot="ha-device-bar">
          {orderedLiveViews.map((v) => {
            const dotClass = v.alert ? 'is-alert' : v.active ? 'is-on' : '';
            const isSelected = selectedEntityId === v.binding.entityId;
            return (
              <button
                key={v.binding.entityId}
                type="button"
                className={`eevee-ha-chip${isSelected ? ' is-selected' : ''}${v.alert ? ' is-alert' : ''}`}
                data-entity-id={v.binding.entityId}
                onClick={() => {
                  setSelectedEntityId(v.binding.entityId);
                  if (v.binding.domain === 'light' || v.binding.domain === 'switch' || v.binding.domain === 'cover' || v.binding.domain === 'fan') {
                    void dispatchAction(v.binding, { type: 'toggle' });
                  }
                }}
              >
                <span className={`eevee-ha-dot ${dotClass}`} />
                <span className="eevee-ha-chip-label">{v.binding.label}</span>
                <span className="eevee-ha-chip-state">{v.summaryText}</span>
              </button>
            );
          })}
        </nav>
      )}

      {toast && (
        <div className="eevee-ha-toast" role="status" data-slot="ha-toast">
          {toast}
        </div>
      )}
    </div>
  );
};

export { buildBoundEntityLiveViews };

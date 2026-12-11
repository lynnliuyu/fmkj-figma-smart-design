import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AcDesignMode,
  CameraPreset,
  CinemaCameraPresetId,
  FloorPlanSpec,
  LightingDesignMode,
  ResolvedItem,
  StudioTheme,
  WallDisplayMode,
  WeatherType,
} from './core/types';
import type { GlbLoadingProgressSnapshot } from './core/glbAdapter';
import { DEMO_FLOOR_PLANS } from './demos';
import {
  FloorPlanStudioEngine,
  MockLocalTransport,
  PostMessageTransport,
  WebSocketTransport,
  type EeveeDeviceCommand,
  type EeveeEmbedMode,
  type EeveeInboundMessage,
  type EeveeProjectTwinPayload,
  type EngineSyncMode,
  type EntitySlotDescriptor,
  type StudioEngineSnapshot,
} from './eevee';
import type { ViewDimensionMode } from './smart/blueprintMorph3D';
import type { SelectedSmartDevice } from './smart/smartEffects3D';
import type {
  AcMode,
  SecurityArmMode,
  SmartHomeState,
  SmartSceneId,
} from './smart/smartHomeTypes';
import { AssetFxLab } from './viewer/AssetFxLab';
import { DeviceShowcaseModal } from './viewer/DeviceShowcaseModal';
import {
  resolveDeviceShowcaseSnapshot,
  type DeviceShowcaseSource,
} from './viewer/deviceShowcaseState';
import {
  FloorPlanViewport,
  type FocusTargetMm,
  type RenderQualityProfile,
  type SnapshotCaptureResult,
} from './viewer/FloorPlanViewport';
import { HudOverlay, type ShareViewMode } from './viewer/HudOverlay';
import { SmartControlPanel } from './viewer/SmartControlPanel';

declare global {
  interface Window {
    __EEVEE_3D__?: {
      engine: FloorPlanStudioEngine;
      dispatch: (cmd: EeveeDeviceCommand) => string;
      receiveMessage: (msg: EeveeInboundMessage | unknown) => { ok: true } | { ok: false; error: string };
      connectWebSocket: (url: string) => void;
      exportEntitySlots: () => EntitySlotDescriptor[];
      exportAiManifest: () => ReturnType<FloorPlanStudioEngine['exportAiManifest']>;
      getState: () => SmartHomeState;
      loadEeveeProject: (payload: EeveeProjectTwinPayload) => void;
      replayMorph: (durationSec?: number) => void;
      setViewDimension: (mode: ViewDimensionMode, durationSec?: number) => void;
      setCinemaCamera: (preset: CinemaCameraPresetId) => void;
      setViewportActive: (active: boolean) => void;
    };
  }
}

const DEFAULT_VIEWPORT_LAYERS = {
  architecture: true,
  furniture: true,
  mep: true,
};

function parseInitialUrlConfig() {
  if (typeof window === 'undefined') {
    return {
      shareMode: 'none' as ShareViewMode,
      shareTitle: undefined as string | undefined,
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialTheme: 'night' as StudioTheme,
      initialWeather: 'clear' as WeatherType,
      initialSolarHour: undefined as number | undefined,
      initialLightingDesignMode: undefined as LightingDesignMode | undefined,
      initialAcDesignMode: undefined as AcDesignMode | undefined,
      initialQuality: 'auto' as RenderQualityProfile,
      initialViewDimension: '3d' as ViewDimensionMode,
      autoPlayMorph: true,
      syncMode: 'optimistic_confirmed' as 'optimistic' | 'optimistic_confirmed' | 'authoritative',
      wsUrl: null as string | null,
      embed: null as string | null,
      embedMode: 'standalone' as EeveeEmbedMode,
      originParam: null as string | null,
      initialAssetLab: false,
    };
  }

  const params = new URLSearchParams(window.location.search);
  const shareToken = params.get('share');
  const perm = params.get('perm');
  const shareMode: ShareViewMode = shareToken
    ? perm === 'view' || params.get('readonly') === '1'
      ? 'view'
      : 'control'
    : 'none';

  const planParam = params.get('plan');
  const initialPlan =
    (planParam ? DEMO_FLOOR_PLANS.find((p) => p.meta.id === planParam) : undefined) ??
    DEMO_FLOOR_PLANS[0];

  const embedRaw = params.get('embed') ?? params.get('transport');
  const embedMode: EeveeEmbedMode =
    embedRaw === 'design' ||
    embedRaw === 'share' ||
    embedRaw === 'live' ||
    embedRaw === 'hero'
      ? embedRaw
      : embedRaw === 'iframe' || embedRaw === 'postmessage'
        ? 'design'
        : 'standalone';

  const themeParam = params.get('theme');
  const initialTheme: StudioTheme =
    themeParam === 'night' ||
    themeParam === 'mist' ||
    themeParam === 'sunny' ||
    themeParam === 'sunset'
      ? themeParam
      : embedMode === 'hero'
        ? 'sunny'
        : 'night';

  const weatherParam = params.get('weather');
  const initialWeather: WeatherType =
    weatherParam === 'clear' ||
    weatherParam === 'cloudy' ||
    weatherParam === 'rain' ||
    weatherParam === 'snow'
      ? weatherParam
      : 'clear';

  const hourParam = params.get('hour');
  const parsedHour = hourParam !== null ? Number(hourParam) : NaN;
  const initialSolarHour =
    Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 24 ? parsedHour : undefined;

  const lightingParam = params.get('lighting');
  const initialLightingDesignMode: LightingDesignMode | undefined =
    lightingParam === 'no_main_light' || lightingParam === 'main_light'
      ? lightingParam
      : undefined;

  const acParam = params.get('ac');
  const initialAcDesignMode: AcDesignMode | undefined =
    acParam === 'central' || acParam === 'wall_split' ? acParam : undefined;

  const perfParam = params.get('perf');
  const initialQuality: RenderQualityProfile =
    perfParam === 'high' || perfParam === 'balanced' || perfParam === 'lite' || perfParam === 'auto'
      ? perfParam
      : 'auto';

  const syncParam = params.get('sync');
  const syncMode: EngineSyncMode =
    syncParam === 'authoritative'
      ? 'authoritative'
      : syncParam === 'optimistic' || embedMode === 'hero'
        ? 'optimistic'
        : 'optimistic_confirmed';

  const introParam = params.get('intro');
  const viewParam = params.get('view');
  const initialViewDimension: ViewDimensionMode =
    viewParam === '2d'
      ? '2d'
      : viewParam === '3d'
        ? '3d'
        : embedMode === 'hero'
          ? '2d'
          : '3d';
  const autoPlayMorph = initialViewDimension === '3d' && introParam !== '0' && introParam !== 'false';

  return {
    shareMode,
    shareTitle: params.get('title') ?? undefined,
    initialPlan,
    initialTheme,
    initialWeather,
    initialSolarHour,
    initialLightingDesignMode,
    initialAcDesignMode,
    initialQuality,
    initialViewDimension,
    autoPlayMorph,
    syncMode,
    wsUrl: params.get('ws'),
    embed: embedRaw,
    embedMode,
    originParam: params.get('origin'),
    initialAssetLab: params.get('mode') === 'asset-lab',
  };
}

export const App: React.FC = () => {
  const urlConfig = useMemo(() => parseInitialUrlConfig(), []);
  const { shareMode, shareTitle } = urlConfig;
  const isReadOnlyShare = shareMode === 'view';

  const [plans, setPlans] = useState<FloorPlanSpec[]>(DEMO_FLOOR_PLANS);
  const [assetLabOpen, setAssetLabOpen] = useState<boolean>(urlConfig.initialAssetLab);
  const [qualityProfile, setQualityProfile] = useState<RenderQualityProfile>(
    urlConfig.initialQuality
  );

  // 单一无头引擎实例（默认采用「先触发 3D 动效 + 等待 Eevee/HA 回执确认 + 失败/超时自动回滚」）
  const engineRef = useRef<FloorPlanStudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new FloorPlanStudioEngine({
      initialPlan: urlConfig.initialPlan,
      initialScene: 'home',
      initialLightingDesignMode: urlConfig.initialLightingDesignMode,
      initialAcDesignMode: urlConfig.initialAcDesignMode,
      initialTheme: urlConfig.initialTheme,
      initialWeather: urlConfig.initialWeather,
      initialSolarHour: urlConfig.initialSolarHour,
      initialTranslucent: false,
      syncMode: urlConfig.syncMode,
      ackTimeoutMs: 5000,
    });
    if (urlConfig.embedMode === 'hero') {
      engineRef.current.setWifiCoverageVisible(false);
    }
  }
  const engine = engineRef.current;

  const [snapshot, setSnapshot] = useState<StudioEngineSnapshot>(() => engine.getSnapshot());

  // 视口本地展示状态
  const [wallMode, setWallMode] = useState<WallDisplayMode>('full');
  const [showEdges, setShowEdges] = useState(false);
  const [showAnnotations, setShowAnnotations] = useState(() => urlConfig.embedMode !== 'hero');
  const [mepHighlight, setMepHighlight] = useState(false);
  const lastVisualFlagsSeqRef = useRef<number>(0);
  const [selectedItem, setSelectedItem] = useState<ResolvedItem | null>(null);
  const [selectedSmartDevice, setSelectedSmartDevice] = useState<SelectedSmartDevice | null>(null);
  const [showcaseSource, setShowcaseSource] = useState<DeviceShowcaseSource | null>(null);
  const [itemColorOverrides, setItemColorOverrides] = useState<Record<string, string>>({});
  const [focusPointMm, setFocusPointMm] = useState<FocusTargetMm | null>(null);
  const [smartCollapsed, setSmartCollapsed] = useState(() => urlConfig.embedMode === 'design');
  const [viewDimension, setViewDimension] = useState<ViewDimensionMode>(
    urlConfig.initialViewDimension
  );
  const [morphSeq, setMorphSeq] = useState(0);
  const [morphDurationSec, setMorphDurationSec] = useState<number | undefined>(undefined);
  const exportRenderRef = useRef<(() => void) | null>(null);
  const captureSnapshotRef = useRef<((maxWidth?: number) => SnapshotCaptureResult | null) | null>(
    null
  );
  const heroProgressRef = useRef<number | null>(urlConfig.embedMode === 'hero' ? 0 : null);
  const heroWakeRef = useRef<(() => void) | null>(null);
  const lastViewModeReqSeqRef = useRef<number>(0);
  const lastSnapshotReqSeqRef = useRef<number>(0);

  // 快捷键 T 随时平滑切换 2D 建筑平面图 ⇄ 3D 智控空间（借鉴 wy51ai/floorplan-3d）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        setSelectedItem(null);
        setSelectedSmartDevice(null);
        setShowcaseSource(null);
        setFocusPointMm(null);
        setMorphDurationSec(undefined);
        setViewDimension((prev) => (prev === '3d' ? '2d' : '3d'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 订阅无头引擎状态 + 按 URL 自动挂接 Eevee / Home Assistant 传输通道
  const lastFocusedRoomIdRef = useRef<string | 'all'>('all');
  useEffect(() => {
    const unsubscribe = engine.subscribe((nextSnap) => {
      setSnapshot(nextSnap);
      if (nextSnap.activeRoomId !== lastFocusedRoomIdRef.current) {
        lastFocusedRoomIdRef.current = nextSnap.activeRoomId;
        if (nextSnap.activeRoomId !== 'all') {
          const rm = nextSnap.compiled.roomMetrics.find((r) => r.id === nextSnap.activeRoomId);
          if (rm) {
            setFocusPointMm({ x: rm.centroidMm[0], y: 400, z: rm.centroidMm[1] });
          }
        } else {
          setFocusPointMm(null);
        }
      }
    });

    if (urlConfig.wsUrl) {
      engine.connectTransport(new WebSocketTransport({ url: urlConfig.wsUrl }));
    } else if (
      urlConfig.embed === 'iframe' ||
      urlConfig.embed === 'postmessage' ||
      urlConfig.embed === 'design' ||
      urlConfig.embed === 'share' ||
      urlConfig.embed === 'live' ||
      urlConfig.embed === 'hero'
    ) {
      engine.connectTransport(
        new PostMessageTransport({
          targetOrigin: urlConfig.originParam || '*',
          allowedOrigins: urlConfig.originParam ? [urlConfig.originParam] : undefined,
        })
      );
    } else {
      // 本地演示模式自动模拟 160ms 的 HA 回执确认，体现「先触发动效、再确认」的无卡顿体验
      engine.connectTransport(new MockLocalTransport({ autoAckDelayMs: 160 }));
    }

    window.__EEVEE_3D__ = {
      engine,
      dispatch: (cmd) => engine.dispatchUserIntent(cmd),
      receiveMessage: (msg) => engine.receiveRawMessage(msg),
      connectWebSocket: (url) => engine.connectTransport(new WebSocketTransport({ url })),
      exportEntitySlots: () => engine.exportEntitySlots(),
      exportAiManifest: () => engine.exportAiManifest(),
      getState: () => engine.getSnapshot().smartState,
      loadEeveeProject: (payload) => {
        engine.loadEeveeProject(payload);
      },
      replayMorph: (durationSec?: number) => {
        setViewDimension('3d');
        setMorphDurationSec(durationSec);
        setMorphSeq((v) => v + 1);
      },
      setViewDimension: (nextMode: ViewDimensionMode, durationSec?: number) => {
        setMorphDurationSec(durationSec);
        setViewDimension(nextMode);
      },
      setCinemaCamera: (preset: CinemaCameraPresetId) => {
        setSelectedItem(null);
        setSelectedSmartDevice(null);
        setShowcaseSource(null);
        setFocusPointMm(null);
        engine.setCinemaCameraPreset(preset);
      },
      setViewportActive: (active: boolean) => {
        engine.setViewportActive(active);
      },
    };

    return () => {
      unsubscribe();
      engine.disconnectTransport();
      delete window.__EEVEE_3D__;
    };
  }, [engine, urlConfig]);

  // 官网连续滚轮零 React 重渲染直通订阅：收到 eevee:set_hero_progress 直接写 ref 并唤醒 WebGL rAF
  useEffect(() => {
    const unsubHero = engine.subscribeHeroProgress((p) => {
      heroProgressRef.current = p;
      heroWakeRef.current?.();
    });
    return unsubHero;
  }, [engine]);

  // 自动在 4.5s 后淡出回滚提示
  useEffect(() => {
    if (!snapshot.lastCommandNotice) return;
    const t = setTimeout(() => engine.clearCommandNotice(), 4500);
    return () => clearTimeout(t);
  }, [snapshot.lastCommandNotice, engine]);

  // 响应 Eevee 宿主下发的强弱电高亮 / 线框 / 标注状态
  useEffect(() => {
    if (snapshot.visualFlagsSeq === lastVisualFlagsSeqRef.current) return;
    lastVisualFlagsSeqRef.current = snapshot.visualFlagsSeq;
    setMepHighlight(snapshot.mepHighlight);
    setShowEdges(snapshot.showEdges);
    setShowAnnotations(snapshot.showAnnotations);
  }, [
    snapshot.visualFlagsSeq,
    snapshot.mepHighlight,
    snapshot.showEdges,
    snapshot.showAnnotations,
  ]);

  // 响应 Eevee 宿主下发的 2D/3D 视图切换请求
  useEffect(() => {
    const req = snapshot.viewModeRequest;
    if (!req || req.seq === lastViewModeReqSeqRef.current) return;
    lastViewModeReqSeqRef.current = req.seq;
    setSelectedItem(null);
    setSelectedSmartDevice(null);
    setShowcaseSource(null);
    setFocusPointMm(null);
    setMorphDurationSec(req.durationSec);
    setViewDimension((prev) => {
      // 若此前已在 3D 态且宿主显式请求重播动画，则通过 morphSeq 触发；
      // 若是从 2D -> 3D 首次切换，仅更新 viewDimension 即可由 2a 自动触发单次平滑扫光生长，避免重复重置
      if (prev === '3d' && req.viewMode === '3d' && req.animate) {
        setMorphSeq((v) => v + 1);
      }
      return req.viewMode;
    });
  }, [snapshot.viewModeRequest]);

  // 响应 Eevee 宿主下发的 2K 渲染图抓取请求（供插入横版方案 PDF）
  useEffect(() => {
    const req = snapshot.snapshotRequest;
    if (!req || req.seq === lastSnapshotReqSeqRef.current) return;
    lastSnapshotReqSeqRef.current = req.seq;
    const captured = captureSnapshotRef.current?.(req.maxWidth);
    if (captured) {
      engine.emitSnapshotResult({
        requestId: req.requestId,
        ok: true,
        dataUrl: captured.dataUrl,
        width: captured.width,
        height: captured.height,
      });
    } else {
      engine.emitSnapshotResult({
        requestId: req.requestId,
        ok: false,
        error: '3D 视口尚未就绪，无法抓取渲染图',
      });
    }
  }, [snapshot.snapshotRequest, engine]);

  // 响应 Eevee 宿主下发的点位高亮联动（2D 点位图 / 报价行 → 3D 选中与产品特写聚焦）
  useEffect(() => {
    const ids = snapshot.highlightedPointIds;
    if (!ids.length) return;
    const firstMeta = snapshot.eeveePointMetaByPointId[ids[0]];
    if (!firstMeta) return;
    const found = firstMeta.itemId
      ? snapshot.compiled.resolvedItems.find((i) => i.spec.id === firstMeta.itemId)
      : undefined;
    if (found) {
      const matchedCam =
        found.asset.id === 'smart_camera'
          ? snapshot.smartState.security.cameras.find((c) => c.itemId === found.spec.id)
          : undefined;
      if (matchedCam) {
        setSelectedSmartDevice({
          kind: 'camera',
          entityId: matchedCam.id,
          itemId: found.spec.id,
        });
        setSelectedItem(null);
      } else {
        setSelectedItem(found);
        setSelectedSmartDevice(null);
      }
    }
    if (snapshot.highlightedPointFocus) {
      setFocusPointMm({
        x: found ? found.worldCenterMm.x : firstMeta.xMm,
        y: found ? found.worldCenterMm.y : 1200,
        z: found ? found.worldCenterMm.z : firstMeta.yMm,
        closeUp: true,
        rotationRad: found?.rotationRad,
      });
    }
  }, [
    snapshot.highlightSeq,
    snapshot.highlightedPointIds,
    snapshot.highlightedPointFocus,
    snapshot.eeveePointMetaByPointId,
    snapshot.compiled,
    snapshot.smartState.security.cameras,
  ]);

  // 响应 Eevee 项目壳下发的软装单件配色覆写
  useEffect(() => {
    setItemColorOverrides(snapshot.shellItemColorOverrides);
  }, [snapshot.shellItemColorOverrides]);

  const effectiveEmbedMode: EeveeEmbedMode = snapshot.embedModeOverride ?? urlConfig.embedMode;
  const selectedEeveePoint = selectedItem
    ? (snapshot.eeveePointMetaByItemId[selectedItem.spec.id] ?? null)
    : selectedSmartDevice?.itemId
      ? (snapshot.eeveePointMetaByItemId[selectedSmartDevice.itemId] ?? null)
      : null;

  const {
    plan: activePlan,
    compiled,
    smartState,
    theme,
    weather,
    solarHour,
    translucentMode,
    wifiCoverageVisible,
    activeRoomId,
    cameraPreset,
    cameraRequestSeq,
    cinemaCameraPreset,
    cinemaCameraRequestSeq,
    viewportActive,
    pendingCount,
    lastCommandNotice,
    quoteContext,
  } = snapshot;

  const dispatchIfAllowed = (cmd: EeveeDeviceCommand) => {
    if (isReadOnlyShare) return;
    engine.dispatchUserIntent(cmd);
  };

  const handleSelectDemo = (id: string) => {
    const target = plans.find((p) => p.meta.id === id);
    if (!target) return;
    setSelectedItem(null);
    setSelectedSmartDevice(null);
    setShowcaseSource(null);
    setFocusPointMm(null);
    engine.loadFloorPlan(target, { initialScene: 'home' });
  };

  const handleApplyCustomPlan = (spec: FloorPlanSpec) => {
    setPlans((prev) => {
      const idx = prev.findIndex((p) => p.meta.id === spec.meta.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = spec;
        return copy;
      }
      return [spec, ...prev];
    });
    setSelectedItem(null);
    setSelectedSmartDevice(null);
    setShowcaseSource(null);
    setFocusPointMm(null);
    engine.loadFloorPlan(spec, { initialScene: 'home' });
  };

  const handleSelectItem = (item: ResolvedItem | null) => {
    if (!item) {
      setSelectedItem(null);
      setSelectedSmartDevice(null);
      engine.notifyItemSelected(null, null, null);
      return;
    }

    // 官网首页 embed=hero 模式下，点击 3D 画布内的智能家电/电视/卫浴/网络节点/开关/中控屏/空调直接原地切换状态并触发真实 3D 动画与中文反馈
    if (isHeroEmbed) {
      const aid = item.asset.id;
      const roomName =
        compiled.spec.rooms.find((r) => r.id === item.spec.roomId)?.name ?? '空间';
      if (aid === 'air_purifier' || aid === 'washer_dryer' || aid === 'range_hood') {
        const curApp = smartState.appliances.find((a) => a.itemId === item.spec.id);
        if (curApp) {
          const nextOn = !curApp.on;
          dispatchIfAllowed({ type: 'appliance', id: curApp.id, on: nextOn });
          const category =
            aid === 'air_purifier' ? 'purifier' : aid === 'washer_dryer' ? 'washer' : 'hood';
          const actionText =
            aid === 'air_purifier'
              ? nextOn
                ? `${curApp.name}已开启 · AQI 优 (PM2.5 12) · 顶部层流净化启动`
                : `${curApp.name}已切至低噪待机`
              : aid === 'washer_dryer'
                ? nextOn
                  ? `${curApp.name}已启动 · 滚筒运转 + 进度光环亮起`
                  : `${curApp.name}已停止运转`
                : nextOn
                  ? `${curApp.name}已启动 · 灶台照明 + 强力吸排气流`
                  : `${curApp.name}已关闭`;
          engine.notifyDeviceToggled({
            category,
            entityId: curApp.id,
            label: curApp.name,
            actionText,
            active: nextOn,
          });
          return;
        }
      }
      if (aid === 'fridge_double') {
        const curApp = smartState.appliances.find((a) => a.itemId === item.spec.id);
        if (curApp) {
          const nextOn = !curApp.on;
          const nextMode = nextOn ? 'boost' : 'quiet';
          dispatchIfAllowed({ type: 'appliance', id: curApp.id, on: nextOn, mode: nextMode });
          engine.notifyDeviceToggled({
            category: 'fridge',
            entityId: curApp.id,
            label: curApp.name,
            actionText: nextOn
              ? `${curApp.name}已开启零度速冷保鲜 · 冰蓝状态条 + 冷雾微飘`
              : `${curApp.name}已切至节能静默恒温 · 冷藏 4°C / 冷冻 -18°C`,
            active: nextOn,
          });
          return;
        }
      }
      if (aid === 'tv_wall') {
        const curTv =
          smartState.tvs.find((t) => t.itemId === item.spec.id) ??
          smartState.tvs.find((t) => t.roomId === item.spec.roomId) ??
          smartState.tvs[0];
        if (curTv) {
          const nextOn = !curTv.on;
          dispatchIfAllowed({ type: 'tv', id: curTv.id, on: nextOn });
          engine.notifyDeviceToggled({
            category: 'tv',
            entityId: curTv.id,
            label: curTv.name,
            actionText: nextOn
              ? `${curTv.name}已开机 · 智慧屏画面与背景溢彩点亮`
              : `${curTv.name}已息屏待机`,
            active: nextOn,
          });
          return;
        }
      }
      if (aid === 'shower_set' || aid === 'toilet_standard') {
        const curApp = smartState.appliances.find((a) => a.itemId === item.spec.id);
        if (curApp) {
          const nextOn = !curApp.on;
          dispatchIfAllowed({ type: 'appliance', id: curApp.id, on: nextOn });
          engine.notifyDeviceToggled({
            category: 'bathroom',
            entityId: curApp.id,
            label: curApp.name,
            actionText:
              aid === 'shower_set'
                ? nextOn
                  ? `${curApp.name}已开启恒温淋浴 (38°C) · 顶喷水雾与落滴波环启动`
                  : `${curApp.name}已关闭出水`
                : nextOn
                  ? `${curApp.name}已唤醒 · 座圈恒温 36°C + 底部感应夜灯亮起`
                  : `${curApp.name}已切至节能待机`,
            active: nextOn,
          });
          return;
        }
      }
      if (
        aid === 'wifi_ac_router' ||
        aid === 'wifi_ceiling_ap' ||
        aid === 'wifi_ap_panel' ||
        aid === 'smart_gateway' ||
        aid === 'network_panel'
      ) {
        const curApp = smartState.appliances.find((a) => a.itemId === item.spec.id);
        if (curApp) {
          const nextOn = !curApp.on;
          const nextMode = nextOn ? 'boost' : 'quiet';
          dispatchIfAllowed({ type: 'appliance', id: curApp.id, on: nextOn, mode: nextMode });
          const actionText =
            aid === 'wifi_ac_router'
              ? nextOn
                ? `${curApp.name}已开启高速组网自检 · Mesh 信号脉冲发射`
                : `${curApp.name}已切回稳态低功耗在线 · 双频守护`
              : aid === 'wifi_ceiling_ap' || aid === 'wifi_ap_panel'
                ? nextOn
                  ? `${curApp.name}已开启漫游信号脉冲 · 5GHz 满格发射`
                  : `${curApp.name}已切回稳态漫游在线`
                : nextOn
                  ? `${curApp.name}已唤醒链路自检 · 本地网关高速心跳`
                  : `${curApp.name}已切回稳态守卫`;
          engine.notifyDeviceToggled({
            category: 'network',
            entityId: curApp.id,
            label: curApp.name,
            actionText,
            active: nextOn,
          });
          return;
        }
      }
      if (
        aid.startsWith('switch_') ||
        aid === 'smart_panel_10' ||
        aid === 'smart_panel_4' ||
        aid === 'smart_control_panel'
      ) {
        const targetRoomId = item.spec.roomId;
        const roomLights = smartState.lights.filter((l) => !targetRoomId || l.roomId === targetRoomId);
        const anyOn = roomLights.some((l) => l.on);
        const nextOn = !anyOn;
        for (const l of roomLights) {
          dispatchIfAllowed({
            type: 'light',
            id: l.id,
            on: nextOn,
            brightness: nextOn ? Math.max(l.brightness, 84) : undefined,
            kelvin: nextOn ? 3000 : undefined,
          });
        }
        const label = item.spec.label ?? item.asset.nameZh;
        engine.notifyDeviceToggled({
          category: 'switch_panel',
          entityId: item.spec.id,
          label,
          actionText: `${label}已联动 · ${roomName}无主灯氛围${nextOn ? '点亮' : '关闭'}`,
          active: nextOn,
        });
        return;
      }
      if (aid === 'ac_wall_indoor') {
        const curAc =
          smartState.acs.find((a) => a.itemId === item.spec.id) ??
          smartState.acs.find((a) => a.roomId === item.spec.roomId) ??
          smartState.acs[0];
        if (curAc) {
          const nextOn = !curAc.on;
          dispatchIfAllowed({ type: 'ac', id: curAc.id, on: nextOn });
          engine.notifyDeviceToggled({
            category: 'ac',
            entityId: curAc.id,
            label: curAc.name,
            actionText: nextOn
              ? `${curAc.name}已开启 · ${curAc.mode === 'heat' ? '制热暖流' : '制冷气流'} ${curAc.targetTemp}°C`
              : `${curAc.name}已关闭`,
            active: nextOn,
          });
          return;
        }
      }
      if (aid === 'ev_charger_wallbox') {
        const ch = smartState.evChargers.find((c) => c.itemId === item.spec.id);
        if (ch && !isReadOnlyShare) {
          handleToggleEvCharger(ch.id, ch.ratedKw || 11);
          engine.notifyDeviceToggled({
            category: 'ev_charger',
            entityId: ch.id,
            label: ch.name,
            actionText: !ch.charging ? `${ch.name}开始 ${ch.ratedKw || 11}kW 充电` : `${ch.name}已停止充电`,
            active: !ch.charging,
          });
        }
        return;
      }
      if (aid === 'car_sedan') {
        const veh = smartState.vehicles.find((v) => v.itemId === item.spec.id);
        const ch = veh
          ? smartState.evChargers.find((c) => c.bayIndex === veh.bayIndex)
          : undefined;
        if (veh) {
          engine.notifyDeviceToggled({
            category: 'vehicle',
            entityId: veh.id,
            label: veh.name,
            actionText: ch?.charging
              ? `${veh.name} · 正在 ${ch.powerKw || ch.ratedKw || 11}kW 充电中`
              : `${veh.name} · 已在车位 0${veh.bayIndex} 停稳就绪`,
            active: Boolean(ch?.charging || veh.headlightsOn || veh.cabinPrecondition !== 'off'),
          });
        }
        return;
      }
      if (aid === 'smart_camera') {
        const cam =
          smartState.security.cameras.find((c) => c.itemId === item.spec.id) ??
          smartState.security.cameras.find((c) => c.roomId === item.spec.roomId) ??
          smartState.security.cameras[0];
        if (cam) {
          const nextOn = !cam.on;
          dispatchIfAllowed({ type: 'security.camera', id: cam.id, on: nextOn });
          engine.notifyDeviceToggled({
            category: 'lock_door_window',
            entityId: cam.id,
            label: cam.name,
            actionText: nextOn ? `${cam.name}已开启扇形巡检扫描` : `${cam.name}已切至隐私休眠`,
            active: nextOn,
          });
        }
        return;
      }
      if (aid === 'smart_speaker') {
        const label = item.spec.label ?? item.asset.nameZh;
        engine.notifyDeviceToggled({
          category: 'switch_panel',
          entityId: item.spec.id,
          label,
          actionText: `${label}已唤醒 · 音乐律动与全屋语音中枢在线`,
          active: true,
        });
        return;
      }
    }

    const matchedCam =
      item.asset.id === 'smart_camera'
        ? smartState.security.cameras.find((c) => c.itemId === item.spec.id)
        : undefined;
    if (matchedCam) {
      setSelectedSmartDevice({
        kind: 'camera',
        entityId: matchedCam.id,
        itemId: item.spec.id,
      });
      setSelectedItem(null);
    } else {
      setSelectedItem(item);
      setSelectedSmartDevice(null);
    }

    setFocusPointMm({
      x: item.worldCenterMm.x,
      y: item.worldCenterMm.y,
      z: item.worldCenterMm.z,
      closeUp: true,
      rotationRad: item.rotationRad,
    });

    engine.notifyItemSelected(
      item.spec.id,
      item.asset.id,
      item.spec.roomId ?? null
    );
  };

  const handleSelectSmartDevice = (device: SelectedSmartDevice | null) => {
    if (device && isHeroEmbed) {
      if (device.kind === 'lock') {
        const lock =
          smartState.security.locks.find((l) => l.id === device.entityId) ??
          smartState.security.locks[0];
        if (lock) {
          const nextLocked = !lock.locked;
          dispatchIfAllowed({ type: 'security.lock', id: lock.id, locked: nextLocked });
          engine.notifyDeviceToggled({
            category: 'lock_door_window',
            entityId: lock.id,
            label: lock.name,
            actionText: nextLocked
              ? '入户智能门锁已反锁 · 入户门关闭'
              : '入户智能门锁已开锁 · 入户门开启 · 玄关迎宾灯亮起',
            active: !nextLocked,
          });
          return;
        }
      }
      if (device.kind === 'contact') {
        const contact = smartState.security.contacts.find(
          (c) => c.id === device.entityId || c.openingId === device.entityId
        );
        if (contact) {
          const nextOpen = !contact.open;
          dispatchIfAllowed({ type: 'security.contact', id: contact.id, open: nextOpen });
          engine.notifyDeviceToggled({
            category: 'lock_door_window',
            entityId: contact.id,
            label: contact.name,
            actionText: `${contact.name}${nextOpen ? '已平滑开启' : '已关闭合拢'}`,
            active: nextOpen,
          });
          return;
        }
      }
      if (device.kind === 'curtain') {
        const curtain = smartState.curtains.find(
          (c) => c.id === device.entityId || c.openingId === device.entityId
        );
        if (curtain) {
          const nextOpenPct = curtain.openPercent > 50 ? 0 : 100;
          dispatchIfAllowed({ type: 'curtain', id: curtain.id, openPercent: nextOpenPct });
          engine.notifyDeviceToggled({
            category: 'curtain',
            entityId: curtain.id,
            label: curtain.name,
            actionText: `${curtain.name}${nextOpenPct > 50 ? '已平滑拉开' : '已静音合拢'}`,
            active: nextOpenPct > 50,
          });
          return;
        }
      }
      if (device.kind === 'ac_unit') {
        const ac = smartState.acs.find(
          (a) => a.id === device.entityId || a.roomId === device.entityId
        );
        if (ac) {
          const nextOn = !ac.on;
          dispatchIfAllowed({ type: 'ac', id: ac.id, on: nextOn });
          engine.notifyDeviceToggled({
            category: 'ac',
            entityId: ac.id,
            label: ac.name,
            actionText: nextOn
              ? `${ac.name}已开启 · ${ac.mode === 'heat' ? '暖风气流' : '冷风气流'} ${ac.targetTemp}°C`
              : `${ac.name}已关闭`,
            active: nextOn,
          });
          return;
        }
      }
      if (device.kind === 'no_main_light' || device.kind === 'light_strip') {
        if (device.kind === 'light_strip') {
          const strip = smartState.lightStrips.find((s) => s.id === device.entityId);
          if (strip) {
            const nextOn = !strip.on;
            dispatchIfAllowed({ type: 'light_strip', id: strip.id, on: nextOn });
            engine.notifyDeviceToggled({
              category: 'switch_panel',
              entityId: strip.id,
              label: strip.name,
              actionText: `${strip.name}${nextOn ? '已点亮' : '已关闭'}`,
              active: nextOn,
            });
            return;
          }
        } else {
          const targetRoomId = device.kind === 'no_main_light' ? device.entityId : undefined;
          const matchedLights = targetRoomId
            ? smartState.lights.filter((l) => l.roomId === targetRoomId)
            : smartState.lights.filter((l) => l.id === device.entityId);
          if (matchedLights.length > 0) {
            const nextOn = !matchedLights.some((l) => l.on);
            for (const l of matchedLights) {
              dispatchIfAllowed({ type: 'light', id: l.id, on: nextOn, brightness: nextOn ? 84 : undefined });
            }
            const label = matchedLights[0].name;
            engine.notifyDeviceToggled({
              category: 'switch_panel',
              entityId: device.entityId,
              label,
              actionText: `${label}${nextOn ? '已点亮' : '已关闭'}`,
              active: nextOn,
            });
            return;
          }
        }
      }
      if (device.kind === 'garage_door') {
        const gd =
          smartState.garageDoors.find(
            (d) => d.id === device.entityId || d.openingId === device.entityId
          ) ?? smartState.garageDoors[0];
        if (gd) {
          const nextOpenPct = gd.openPercent > 50 ? 0 : 100;
          handleChangeGarageDoor(gd.id, nextOpenPct);
          engine.notifyDeviceToggled({
            category: 'garage_door',
            entityId: gd.id,
            label: gd.name,
            actionText: `${gd.name}${nextOpenPct > 50 ? '已升起开启' : '已安全关闭'}`,
            active: nextOpenPct > 50,
          });
          return;
        }
      }
      if (device.kind === 'camera') {
        const cam =
          smartState.security.cameras.find(
            (c) => c.id === device.entityId || (device.itemId && c.itemId === device.itemId)
          ) ?? smartState.security.cameras[0];
        if (cam) {
          const nextOn = !cam.on;
          dispatchIfAllowed({ type: 'security.camera', id: cam.id, on: nextOn });
          engine.notifyDeviceToggled({
            category: 'lock_door_window',
            entityId: cam.id,
            label: cam.name,
            actionText: nextOn ? `${cam.name}已开启扇形巡检扫描` : `${cam.name}已切至隐私休眠`,
            active: nextOn,
          });
          return;
        }
      }
      if (device.kind === 'floor_heating') {
        const zone =
          smartState.floorHeating.find(
            (f) => f.id === device.entityId || f.roomId === device.entityId
          ) ?? smartState.floorHeating[0];
        if (zone) {
          const nextOn = !zone.on;
          dispatchIfAllowed({ type: 'floor_heating', id: zone.id, on: nextOn });
          engine.notifyDeviceToggled({
            category: 'ac',
            entityId: zone.id,
            label: zone.name,
            actionText: nextOn ? `${zone.name}已开启 · 暖流升腾中` : `${zone.name}已关闭`,
            active: nextOn,
          });
          return;
        }
      }
    }

    setSelectedSmartDevice(device);
    if (device) {
      setSelectedItem(null);
      if (device.itemId) {
        const found = compiled.resolvedItems.find((i) => i.spec.id === device.itemId);
        if (found) {
          setFocusPointMm({
            x: found.worldCenterMm.x,
            y: found.worldCenterMm.y,
            z: found.worldCenterMm.z,
            closeUp: true,
            rotationRad: found.rotationRad,
          });
        }
        engine.notifyItemSelected(
          device.itemId,
          found?.asset.id ?? null,
          found?.spec.roomId ?? null
        );
      }
    }
  };

  const handleChangeItemColor = (itemId: string, hex: string | null) => {
    setItemColorOverrides((prev) => {
      const next = { ...prev };
      if (!hex) {
        delete next[itemId];
      } else {
        next[itemId] = hex;
      }
      return next;
    });
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    engine.setCameraPreset(preset);
  };

  const handleCinemaCameraPreset = (preset: CinemaCameraPresetId) => {
    setSelectedItem(null);
    setSelectedSmartDevice(null);
    setShowcaseSource(null);
    setFocusPointMm(null);
    engine.setCinemaCameraPreset(preset);
  };

  const handleLoadingProgress = useCallback(
    (progress: GlbLoadingProgressSnapshot) => {
      engine.emitLoadingProgress(progress);
    },
    [engine]
  );

  const handleSelectRoom = (roomId: string | 'all') => {
    engine.selectRoom(roomId);
  };

  const handleThemeChange = (nextTheme: StudioTheme) => {
    engine.setTheme(nextTheme);
  };

  const handleWeatherChange = (nextWeather: WeatherType) => {
    engine.setWeather(nextWeather);
  };

  const handleSolarHourChange = (nextHour: number) => {
    engine.setSolarHour(nextHour);
  };

  const handleToggleTranslucent = () => {
    engine.setTranslucentMode(!translucentMode);
  };

  const handleApplyScene = (sceneId: SmartSceneId) => {
    dispatchIfAllowed({ type: 'scene', sceneId });
  };

  const handleChangeLightingDesignMode = (nextMode: LightingDesignMode) => {
    dispatchIfAllowed({ type: 'lighting_design', mode: nextMode });
    if (
      nextMode === 'no_main_light' &&
      selectedItem &&
      (selectedItem.asset.id === 'ceiling_light' || selectedItem.asset.id === 'pendant_light')
    ) {
      handleSelectItem(null);
    }
    if (nextMode === 'main_light' && selectedSmartDevice?.kind === 'no_main_light') {
      handleSelectSmartDevice(null);
    }
  };

  const handleChangeAcDesignMode = (nextMode: AcDesignMode) => {
    dispatchIfAllowed({ type: 'ac_design', mode: nextMode });
    if (nextMode === 'central' && selectedItem?.asset.id === 'ac_wall_indoor') {
      const acInRoom = smartState.acs.find((a) => a.roomId === selectedItem.spec.roomId);
      handleSelectItem(null);
      if (acInRoom) {
        handleSelectSmartDevice({
          kind: 'ac_unit',
          entityId: acInRoom.roomId,
        });
      }
    }
    if (nextMode === 'wall_split' && selectedSmartDevice?.kind === 'ac_unit') {
      const jsonSplitInRoom = compiled.resolvedItems.find(
        (it) => it.asset.id === 'ac_wall_indoor' && it.spec.roomId === selectedSmartDevice.entityId
      );
      if (jsonSplitInRoom) {
        handleSelectSmartDevice(null);
        handleSelectItem(jsonSplitInRoom);
      }
    }
  };

  const handleToggleLightStrip = (stripId: string) => {
    const cur = smartState.lightStrips.find((s) => s.id === stripId);
    if (!cur) return;
    dispatchIfAllowed({
      type: 'light_strip',
      id: stripId,
      on: !cur.on,
      brightness: !cur.on && cur.brightness < 15 ? 72 : undefined,
    });
  };

  const handleChangeLightStrip = (
    stripId: string,
    patch: { brightness?: number; kelvin?: number }
  ) => {
    dispatchIfAllowed({
      type: 'light_strip',
      id: stripId,
      brightness: patch.brightness,
      kelvin: patch.kelvin,
      on: patch.brightness !== undefined ? patch.brightness > 0 : undefined,
    });
  };

  const handleToggleBaseboard = () => {
    const nextOn = !smartState.baseboardStrip.on;
    dispatchIfAllowed({
      type: 'baseboard',
      on: nextOn,
      brightness: nextOn && smartState.baseboardStrip.brightness < 15 ? 80 : undefined,
    });
  };

  const handleChangeBaseboardBrightness = (brightness: number) => {
    dispatchIfAllowed({ type: 'baseboard', on: brightness > 0, brightness });
  };

  const handleToggleAllLights = (on: boolean) => {
    for (const l of smartState.lights) {
      dispatchIfAllowed({
        type: 'light',
        id: l.id,
        on,
        brightness: on && l.brightness < 20 ? 82 : undefined,
      });
    }
  };

  const handleToggleLight = (lightId: string) => {
    const cur = smartState.lights.find((l) => l.id === lightId);
    if (!cur) return;
    dispatchIfAllowed({
      type: 'light',
      id: lightId,
      on: !cur.on,
      brightness: !cur.on && cur.brightness < 15 ? 80 : undefined,
    });
  };

  const handleChangeLight = (
    lightId: string,
    patch: { brightness?: number; kelvin?: number }
  ) => {
    dispatchIfAllowed({
      type: 'light',
      id: lightId,
      brightness: patch.brightness,
      kelvin: patch.kelvin,
      on: patch.brightness !== undefined ? patch.brightness > 0 : undefined,
    });
  };

  const handleChangeCurtain = (curtainId: string, openPercent: number) => {
    dispatchIfAllowed({ type: 'curtain', id: curtainId, openPercent });
  };

  const handleToggleAllCurtains = (openPercent: number) => {
    for (const c of smartState.curtains) {
      dispatchIfAllowed({ type: 'curtain', id: c.id, openPercent });
    }
  };

  const handleToggleAc = (acId: string) => {
    const cur = smartState.acs.find((a) => a.id === acId);
    if (!cur) return;
    dispatchIfAllowed({ type: 'ac', id: acId, on: !cur.on });
  };

  const handleChangeAc = (acId: string, patch: { targetTemp?: number; mode?: AcMode }) => {
    dispatchIfAllowed({
      type: 'ac',
      id: acId,
      mode: patch.mode,
      targetTemp:
        patch.targetTemp !== undefined
          ? Math.max(16, Math.min(30, patch.targetTemp))
          : undefined,
    });
  };

  const handleToggleFloorHeating = (zoneId: string) => {
    const cur = smartState.floorHeating.find((f) => f.id === zoneId);
    if (!cur) return;
    dispatchIfAllowed({ type: 'floor_heating', id: zoneId, on: !cur.on });
  };

  const handleChangeFloorHeatingTemp = (zoneId: string, targetTemp: number) => {
    dispatchIfAllowed({
      type: 'floor_heating',
      id: zoneId,
      targetTemp: Math.max(16, Math.min(30, Math.round(targetTemp))),
    });
  };

  const handleToggleAllFloorHeating = (on: boolean) => {
    dispatchIfAllowed({ type: 'floor_heating_all', on });
  };

  const handleToggleFloorHeatingPipeVisible = (visible: boolean) => {
    dispatchIfAllowed({ type: 'floor_heating_xray', visible });
  };

  const handleToggleTv = (tvId: string) => {
    const cur = smartState.tvs.find((t) => t.id === tvId);
    if (!cur) return;
    dispatchIfAllowed({ type: 'tv', id: tvId, on: !cur.on });
  };

  const handleSetArmMode = (armMode: SecurityArmMode) => {
    dispatchIfAllowed({ type: 'security.arm', armMode });
  };

  const handleToggleLock = (lockId: string) => {
    const cur = smartState.security.locks.find((l) => l.id === lockId);
    if (!cur) return;
    dispatchIfAllowed({ type: 'security.lock', id: lockId, locked: !cur.locked });
  };

  const handleToggleContact = (contactId: string) => {
    const cur = smartState.security.contacts.find((c) => c.id === contactId);
    if (!cur) return;
    dispatchIfAllowed({ type: 'security.contact', id: contactId, open: !cur.open });
  };

  const handleToggleCamera = (cameraId: string) => {
    const cur = smartState.security.cameras.find((c) => c.id === cameraId);
    if (!cur) return;
    dispatchIfAllowed({ type: 'security.camera', id: cameraId, on: !cur.on });
  };

  const handleTogglePresence = (presenceId: string) => {
    const cur = smartState.security.presence.find((p) => p.id === presenceId);
    if (!cur) return;
    dispatchIfAllowed({
      type: 'security.presence',
      id: presenceId,
      occupied: !cur.occupied,
    });
  };

  const handleToggleHazardAlert = (hazardId?: string) => {
    const target = hazardId
      ? smartState.security.hazards.find((h) => h.id === hazardId)
      : smartState.security.hazards.find((h) => h.kind === 'water_leak') ??
        smartState.security.hazards[0];
    if (!target) return;
    const nextTriggered = !target.triggered;
    dispatchIfAllowed({
      type: 'security.hazard',
      id: target.id,
      triggered: nextTriggered,
    });
    if (nextTriggered && !isReadOnlyShare) {
      const rm = compiled.roomMetrics.find((r) => r.id === target.roomId);
      if (rm) setFocusPointMm({ x: rm.centroidMm[0], y: 400, z: rm.centroidMm[1] });
    }
  };

  const handleClearAlert = () => {
    for (const c of smartState.security.contacts) {
      if (c.open) dispatchIfAllowed({ type: 'security.contact', id: c.id, open: false });
    }
    for (const h of smartState.security.hazards) {
      if (h.triggered) {
        dispatchIfAllowed({ type: 'security.hazard', id: h.id, triggered: false });
      }
    }
  };

  const carSequenceTimerRef = useRef<number | null>(null);
  const clearCarSequenceTimer = useCallback(() => {
    if (carSequenceTimerRef.current !== null) {
      window.clearTimeout(carSequenceTimerRef.current);
      carSequenceTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearCarSequenceTimer, [clearCarSequenceTimer, activePlan.meta.id]);

  const handleChangeGarageDoor = (doorId: string, openPercent: number) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'garage_door', id: doorId, openPercent });
  };

  const handleToggleEvCharger = (chargerId: string, powerKw = 11) => {
    const cur = smartState.evChargers.find((c) => c.id === chargerId);
    if (!cur) return;
    const nextCharging = !cur.charging;
    dispatchIfAllowed({
      type: 'ev_charger',
      id: chargerId,
      charging: nextCharging,
      powerKw: nextCharging ? powerKw : 0,
    });
  };

  const handleVehicleArrive = (vehicleId: string) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'vehicle.arrive', id: vehicleId });
    const gd = smartState.garageDoors[0];
    if (gd) {
      carSequenceTimerRef.current = window.setTimeout(() => {
        dispatchIfAllowed({ type: 'garage_door', id: gd.id, openPercent: 0 });
        carSequenceTimerRef.current = null;
      }, 3400);
    }
  };

  const handleVehicleDepart = (vehicleId: string) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'vehicle.depart', id: vehicleId });
    const gd = smartState.garageDoors[0];
    carSequenceTimerRef.current = window.setTimeout(() => {
      if (gd) {
        dispatchIfAllowed({ type: 'garage_door', id: gd.id, openPercent: 0 });
      }
      dispatchIfAllowed({ type: 'scene', sceneId: 'away' });
      carSequenceTimerRef.current = null;
    }, 3000);
  };

  const handleVehiclePrecondition = (
    vehicleId: string,
    mode: 'off' | 'cooling' | 'heating',
    targetTempC?: number
  ) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({
      type: 'vehicle.precondition',
      id: vehicleId,
      mode,
      targetTempC,
    });
  };

  const isHeroEmbed = effectiveEmbedMode === 'hero';
  const handleRegisterHeroWake = useCallback((wakeFn: (() => void) | null) => {
    heroWakeRef.current = wakeFn;
  }, []);

  // 仅当用户在 3D 视口内手动点击设备时打开/原位切换「设备 3D 特写橱窗」；自动演进/情景切换/剧本回放绝不自动弹窗
  const handleViewportManualSelectItem = (item: ResolvedItem | null) => {
    if (!item) {
      setShowcaseSource(null);
    } else {
      const matchedCam =
        item.asset.id === 'smart_camera'
          ? smartState.security.cameras.find((c) => c.itemId === item.spec.id)
          : undefined;
      if (matchedCam) {
        setShowcaseSource({
          source: 'smart_device',
          device: { kind: 'camera', entityId: matchedCam.id, itemId: item.spec.id },
        });
      } else {
        setShowcaseSource({ source: 'item', itemId: item.spec.id });
      }
    }
    handleSelectItem(item);
  };

  const handleViewportManualSelectSmartDevice = (device: SelectedSmartDevice | null) => {
    if (device) {
      setShowcaseSource({ source: 'smart_device', device });
    }
    handleSelectSmartDevice(device);
  };

  const showcaseSnapshot = useMemo(
    () =>
      showcaseSource
        ? resolveDeviceShowcaseSnapshot(showcaseSource, compiled, smartState, {
            readOnly: isReadOnlyShare,
          })
        : null,
    [showcaseSource, compiled, smartState, isReadOnlyShare]
  );

  const handleCloseShowcase = useCallback(() => {
    setShowcaseSource(null);
    setSelectedItem(null);
    setSelectedSmartDevice(null);
    engine.notifyItemSelected(null, null, null);
  }, [engine]);

  const handleToggleShowcaseDevice = () => {
    if (!showcaseSnapshot?.togglePlan || !showcaseSnapshot.canToggle) return;
    for (const cmd of showcaseSnapshot.togglePlan.commands) {
      if (cmd.type === 'garage_door') {
        handleChangeGarageDoor(cmd.id, cmd.openPercent);
      } else {
        dispatchIfAllowed(cmd);
      }
    }
    engine.notifyDeviceToggled(showcaseSnapshot.togglePlan.notification);
  };

  if (assetLabOpen) {
    return (
      <AssetFxLab
        onExitLab={() => {
          setAssetLabOpen(false);
          if (typeof window !== 'undefined') {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.delete('mode');
            window.history.replaceState({}, '', nextUrl.toString());
          }
        }}
      />
    );
  }

  return (
    <div
      className={`app-shell theme-${theme} weather-${weather}${effectiveEmbedMode === 'design' ? ' embed-design' : ''}${isHeroEmbed ? ' embed-hero' : ''}`}
    >
      <FloorPlanViewport
        compiled={compiled}
        smartState={smartState}
        theme={theme}
        weather={weather}
        solarHour={solarHour}
        translucentMode={translucentMode}
        wallMode={wallMode}
        cameraPreset={cameraPreset}
        cameraTrigger={cameraRequestSeq}
        cinemaCameraPreset={cinemaCameraPreset}
        cinemaCameraTrigger={cinemaCameraRequestSeq}
        viewportActive={viewportActive}
        onLoadingProgress={handleLoadingProgress}
        showEdges={showEdges}
        showAnnotations={showAnnotations}
        mepHighlight={mepHighlight}
        showWifiCoverage={wifiCoverageVisible}
        qualityProfile={qualityProfile}
        layers={DEFAULT_VIEWPORT_LAYERS}
        selectedItemId={selectedItem?.spec.id ?? selectedSmartDevice?.itemId ?? null}
        selectedSmartDevice={selectedSmartDevice}
        itemColorOverrides={itemColorOverrides}
        focusPointMm={focusPointMm}
        onSelectItem={handleViewportManualSelectItem}
        onSelectSmartDevice={handleViewportManualSelectSmartDevice}
        onSelectRoom={handleSelectRoom}
        viewDimension={viewDimension}
        onViewDimensionChange={(nextDim) => {
          setMorphDurationSec(undefined);
          setViewDimension(nextDim);
          engine.notifyViewModeChanged(nextDim);
        }}
        morphTrigger={morphSeq}
        morphDurationSec={morphDurationSec}
        autoPlayMorph={urlConfig.autoPlayMorph}
        embedHero={isHeroEmbed}
        heroProgress={isHeroEmbed ? (snapshot.heroProgress ?? 0) : null}
        heroProgressRef={isHeroEmbed ? heroProgressRef : undefined}
        onRegisterHeroWake={isHeroEmbed ? handleRegisterHeroWake : undefined}
        onHeroWheel={isHeroEmbed ? (deltaY) => engine.notifyHeroWheel(deltaY) : undefined}
        onRegisterExportPng={(fn) => {
          exportRenderRef.current = fn;
        }}
        onRegisterCaptureSnapshot={(fn) => {
          captureSnapshotRef.current = fn;
        }}
        onGarageDoorPhysicalOpenChange={(openingId, openPercent) => {
          engine.reportGarageDoorPhysicalOpenPercent(openingId, openPercent);
        }}
        onVehicleDoorwayStatusesChange={(statuses) => {
          engine.reportVehicleDoorwayStatuses(statuses);
        }}
      />
      {!isHeroEmbed && (
      <SmartControlPanel
        compiled={compiled}
        smartState={smartState}
        activeRoomId={activeRoomId}
        onSelectRoom={handleSelectRoom}
        onApplyScene={handleApplyScene}
        onChangeLightingDesignMode={handleChangeLightingDesignMode}
        onChangeAcDesignMode={handleChangeAcDesignMode}
        onToggleLightStrip={handleToggleLightStrip}
        onChangeLightStrip={handleChangeLightStrip}
        onToggleBaseboard={handleToggleBaseboard}
        onChangeBaseboardBrightness={handleChangeBaseboardBrightness}
        onToggleAllLights={handleToggleAllLights}
        onToggleLight={handleToggleLight}
        onChangeLight={handleChangeLight}
        onChangeCurtain={handleChangeCurtain}
        onToggleAllCurtains={handleToggleAllCurtains}
        onToggleAc={handleToggleAc}
        onChangeAc={handleChangeAc}
        onToggleFloorHeating={handleToggleFloorHeating}
        onChangeFloorHeatingTemp={handleChangeFloorHeatingTemp}
        onToggleAllFloorHeating={handleToggleAllFloorHeating}
        onToggleFloorHeatingPipeVisible={handleToggleFloorHeatingPipeVisible}
        onToggleTv={handleToggleTv}
        onSetArmMode={handleSetArmMode}
        onToggleLock={handleToggleLock}
        onToggleContact={handleToggleContact}
        onToggleCamera={handleToggleCamera}
        onTogglePresence={handleTogglePresence}
        onToggleHazardAlert={handleToggleHazardAlert}
        onClearAlert={handleClearAlert}
        onChangeGarageDoor={handleChangeGarageDoor}
        onToggleEvCharger={handleToggleEvCharger}
        onVehicleArrive={handleVehicleArrive}
        onVehicleDepart={handleVehicleDepart}
        onVehiclePrecondition={handleVehiclePrecondition}
        collapsed={smartCollapsed}
        onToggleCollapsed={() => setSmartCollapsed((v) => !v)}
        readOnly={isReadOnlyShare}
        quoteContext={quoteContext}
        pendingCount={pendingCount}
      />
      )}

      {!isHeroEmbed && (
      <HudOverlay
        demos={plans}
        activeDemoId={activePlan.meta.id}
        onSelectDemo={handleSelectDemo}
        compiled={compiled}
        smartState={smartState}
        theme={theme}
        onThemeChange={handleThemeChange}
        weather={weather}
        onWeatherChange={handleWeatherChange}
        solarHour={solarHour}
        onSolarHourChange={handleSolarHourChange}
        translucentMode={translucentMode}
        onToggleTranslucent={handleToggleTranslucent}
        wallMode={wallMode}
        onWallModeChange={setWallMode}
        cameraPreset={cameraPreset}
        onCameraPreset={handleCameraPreset}
        cinemaCameraPreset={cinemaCameraPreset ?? 'overview'}
        onCinemaCameraPreset={handleCinemaCameraPreset}
        showEdges={showEdges}
        onToggleEdges={() => setShowEdges((v) => !v)}
        showAnnotations={showAnnotations}
        onToggleAnnotations={() => setShowAnnotations((v) => !v)}
        mepHighlight={mepHighlight}
        onToggleMepHighlight={() => setMepHighlight((v) => !v)}
        showWifiCoverage={wifiCoverageVisible}
        onToggleWifiCoverage={() => engine.setWifiCoverageVisible(!wifiCoverageVisible)}
        selectedItem={selectedItem}
        selectedSmartDevice={selectedSmartDevice}
        selectedItemColor={selectedItem ? (itemColorOverrides[selectedItem.spec.id] ?? null) : null}
        onChangeItemColor={handleChangeItemColor}
        onClearSelection={() => {
          setShowcaseSource(null);
          handleSelectItem(null);
          handleSelectSmartDevice(null);
        }}
        deviceControls={!isReadOnlyShare ? {
          onToggleLight: handleToggleLight,
          onChangeLight: handleChangeLight,
          onToggleLightStrip: handleToggleLightStrip,
          onChangeLightStrip: handleChangeLightStrip,
          onToggleBaseboard: handleToggleBaseboard,
          onChangeBaseboardBrightness: handleChangeBaseboardBrightness,
          onChangeLightingDesignMode: handleChangeLightingDesignMode,
          onChangeAcDesignMode: handleChangeAcDesignMode,
          onChangeCurtain: handleChangeCurtain,
          onToggleAc: handleToggleAc,
          onChangeAc: handleChangeAc,
          onToggleFloorHeating: handleToggleFloorHeating,
          onChangeFloorHeatingTemp: handleChangeFloorHeatingTemp,
          onToggleFloorHeatingPipeVisible: handleToggleFloorHeatingPipeVisible,
          onToggleTv: handleToggleTv,
          onToggleLock: handleToggleLock,
          onToggleCamera: handleToggleCamera,
          onToggleContact: handleToggleContact,
          onToggleHazardAlert: handleToggleHazardAlert,
        } : undefined}
        onApplyCustomPlan={handleApplyCustomPlan}
        shareMode={shareMode}
        shareTitle={shareTitle}
        embedMode={effectiveEmbedMode}
        selectedEeveePoint={selectedEeveePoint}
        quoteContext={quoteContext}
        onOpenQuoteItem={(meta) => engine.notifyOpenQuoteItem(meta)}
        qualityProfile={qualityProfile}
        onQualityProfileChange={setQualityProfile}
        pendingCount={pendingCount}
        commandNotice={lastCommandNotice}
        onDismissCommandNotice={() => engine.clearCommandNotice()}
        viewDimension={viewDimension}
        onViewDimensionChange={(nextDim) => {
          setSelectedItem(null);
          setSelectedSmartDevice(null);
          setShowcaseSource(null);
          setFocusPointMm(null);
          setMorphDurationSec(undefined);
          setViewDimension(nextDim);
          engine.notifyViewModeChanged(nextDim);
        }}
        onReplayMorph={() => {
          setSelectedItem(null);
          setSelectedSmartDevice(null);
          setShowcaseSource(null);
          setFocusPointMm(null);
          setMorphDurationSec(undefined);
          setViewDimension('3d');
          setMorphSeq((v) => v + 1);
        }}
        onExportRenderPng={() => exportRenderRef.current?.()}
        onOpenAssetLab={() => {
          setAssetLabOpen(true);
          if (typeof window !== 'undefined') {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.set('mode', 'asset-lab');
            window.history.replaceState({}, '', nextUrl.toString());
          }
        }}
      />
      )}

      {showcaseSnapshot && (
        <DeviceShowcaseModal
          snapshot={showcaseSnapshot}
          onToggleDevice={handleToggleShowcaseDevice}
          onClose={handleCloseShowcase}
        />
      )}
    </div>
  );
};

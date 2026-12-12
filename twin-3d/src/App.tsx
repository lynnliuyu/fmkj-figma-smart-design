import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  findLightStripStateForItem,
  FloorPlanStudioEngine,
  getCanonicalLightStripItemId,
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
import type { AcMode, SecurityArmMode, SmartHomeState, SmartSceneId } from './smart/smartHomeTypes';
const AssetFxLab = lazy(() => import('./viewer/AssetFxLab').then((m) => ({ default: m.AssetFxLab })));
import { DeviceShowcaseModal } from './viewer/DeviceShowcaseModal';
import { buildItemFocusTargetMm } from './viewer/deviceFocusCamera';
import {
  isClientStandbyPlanId,
  resolveInitialBootPlan,
} from './viewer/client3dBootPolicy';
import { resolveDeviceShowcaseSnapshot, type DeviceShowcaseSource } from './viewer/deviceShowcaseState';
import {
  FloorPlanViewport,
  type FocusTargetMm,
  type RenderQualityProfile,
  type SnapshotCaptureResult,
} from './viewer/FloorPlanViewport';
import { HudOverlay, type ShareViewMode } from './viewer/HudOverlay';
import {
  computeSceneBounds,
  normalizeDirectorCameraPose,
  normalizeStudioOptionsPatch,
  resolveInitialUrlDirectorFlags,
  type CarScriptId,
  type CarScriptTriggerResult,
  type DirectorCameraPoseInput,
  type NormalizedDirectorCameraPose,
  type SceneBoundsSnapshot,
  type StudioOptionsPatch,
} from './viewer/reelDirector';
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
      setCameraPose: (opts: DirectorCameraPoseInput | null) => void;
      getSceneBounds: () => SceneBoundsSnapshot;
      setStudioOptions: (opts: StudioOptionsPatch) => void;
      triggerCarScript: (scriptId: CarScriptId) => CarScriptTriggerResult;
    };
  }
}

const DEFAULT_VIEWPORT_LAYERS = { architecture: true, furniture: true, mep: true };
const EMBED_MODES = new Set<string>(['design', 'share', 'live', 'hero']);
const THEMES = new Set<string>(['night', 'mist', 'sunny', 'sunset']);
const WEATHERS = new Set<string>(['clear', 'cloudy', 'rain', 'snow']);
const PERF_PROFILES = new Set<string>(['high', 'balanced', 'lite', 'auto']);

function parseInitialUrlConfig() {
  if (typeof window === 'undefined') {
    return {
      shareMode: 'none' as ShareViewMode,
      shareTitle: undefined as string | undefined,
      initialPlan: DEMO_FLOOR_PLANS[0],
      awaitHostProject: false,
      initialTheme: 'night' as StudioTheme,
      initialWeather: 'clear' as WeatherType,
      initialSolarHour: undefined as number | undefined,
      initialTranslucent: false,
      initialShowAnnotations: true,
      initialLightingDesignMode: undefined as LightingDesignMode | undefined,
      initialAcDesignMode: undefined as AcDesignMode | undefined,
      initialQuality: 'auto' as RenderQualityProfile,
      initialViewDimension: '3d' as ViewDimensionMode,
      autoPlayMorph: true,
      syncMode: 'optimistic_confirmed' as EngineSyncMode,
      wsUrl: null as string | null,
      embed: null as string | null,
      embedMode: 'standalone' as EeveeEmbedMode,
      originParam: null as string | null,
      initialAssetLab: false,
    };
  }

  const params = new URLSearchParams(window.location.search);
  const shareMode: ShareViewMode = params.get('share')
    ? params.get('perm') === 'view' || params.get('readonly') === '1' ? 'view' : 'control'
    : 'none';
  const embedRaw = params.get('embed') ?? params.get('transport');
  const embedMode: EeveeEmbedMode =
    embedRaw && EMBED_MODES.has(embedRaw)
      ? (embedRaw as EeveeEmbedMode)
      : embedRaw === 'iframe' || embedRaw === 'postmessage' ? 'design' : 'standalone';
  const initialAssetLab = params.get('mode') === 'asset-lab';
  const bootPlan = resolveInitialBootPlan(params, embedMode, DEMO_FLOOR_PLANS, initialAssetLab);
  const initialPlan = bootPlan.initialPlan;
  const themeParam = params.get('theme');
  const initialTheme: StudioTheme =
    themeParam && THEMES.has(themeParam) ? (themeParam as StudioTheme) : embedMode === 'hero' ? 'sunny' : 'night';
  const weatherParam = params.get('weather');
  const initialWeather: WeatherType = weatherParam && WEATHERS.has(weatherParam) ? (weatherParam as WeatherType) : 'clear';
  const parsedHour = params.get('hour') !== null ? Number(params.get('hour')) : NaN;
  const initialSolarHour = Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 24 ? parsedHour : undefined;
  const lightingParam = params.get('lighting');
  const initialLightingDesignMode: LightingDesignMode | undefined =
    lightingParam === 'no_main_light' || lightingParam === 'main_light' ? lightingParam : undefined;
  const acParam = params.get('ac');
  const initialAcDesignMode: AcDesignMode | undefined =
    acParam === 'central' || acParam === 'wall_split' ? acParam : undefined;
  const perfParam = params.get('perf');
  const initialQuality: RenderQualityProfile =
    perfParam && PERF_PROFILES.has(perfParam) ? (perfParam as RenderQualityProfile) : 'auto';
  const syncParam = params.get('sync');
  const syncMode: EngineSyncMode =
    syncParam === 'authoritative' ? 'authoritative'
      : syncParam === 'optimistic' || embedMode === 'hero' ? 'optimistic' : 'optimistic_confirmed';
  const viewParam = params.get('view');
  const initialViewDimension: ViewDimensionMode =
    viewParam === '2d' || viewParam === '3d' ? viewParam : embedMode === 'hero' ? '2d' : '3d';
  const introParam = params.get('intro');
  const directorFlags = resolveInitialUrlDirectorFlags(params, embedMode);

  return {
    shareMode,
    shareTitle: params.get('title') ?? undefined,
    initialPlan,
    awaitHostProject: bootPlan.awaitHostProject,
    initialTheme,
    initialWeather,
    initialSolarHour,
    initialTranslucent: directorFlags.initialTranslucent,
    initialShowAnnotations: directorFlags.initialShowAnnotations,
    initialLightingDesignMode,
    initialAcDesignMode,
    initialQuality,
    initialViewDimension,
    autoPlayMorph: initialViewDimension === '3d' && introParam !== '0' && introParam !== 'false',
    syncMode,
    wsUrl: params.get('ws'),
    embed: embedRaw,
    embedMode,
    originParam: params.get('origin'),
    initialAssetLab,
  };
}

type NotifyPayload = Parameters<FloorPlanStudioEngine['notifyDeviceToggled']>[0];

export const App: React.FC = () => {
  const urlConfig = useMemo(() => parseInitialUrlConfig(), []);
  const { shareMode, shareTitle } = urlConfig;
  const isReadOnlyShare = shareMode === 'view';

  const [plans, setPlans] = useState<FloorPlanSpec[]>(DEMO_FLOOR_PLANS);
  const [assetLabOpen, setAssetLabOpen] = useState<boolean>(urlConfig.initialAssetLab);
  const [qualityProfile, setQualityProfile] = useState<RenderQualityProfile>(urlConfig.initialQuality);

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
      initialTranslucent: urlConfig.initialTranslucent,
      initialShowAnnotations: urlConfig.initialShowAnnotations,
      syncMode: urlConfig.syncMode,
      ackTimeoutMs: 5000,
    });
    if (urlConfig.embedMode === 'hero') engineRef.current.setWifiCoverageVisible(false);
  }
  const engine = engineRef.current;

  const [snapshot, setSnapshot] = useState<StudioEngineSnapshot>(() => engine.getSnapshot());
  const [wallMode, setWallMode] = useState<WallDisplayMode>('full');
  const [showEdges, setShowEdges] = useState(false);
  const [showAnnotations, setShowAnnotations] = useState(() => urlConfig.initialShowAnnotations);
  const [mepHighlight, setMepHighlight] = useState(false);
  const lastVisualFlagsSeqRef = useRef(0);
  const [selectedItem, setSelectedItem] = useState<ResolvedItem | null>(null);
  const [selectedSmartDevice, setSelectedSmartDevice] = useState<SelectedSmartDevice | null>(null);
  const [showcaseSource, setShowcaseSource] = useState<DeviceShowcaseSource | null>(null);
  const [itemColorOverrides, setItemColorOverrides] = useState<Record<string, string>>({});
  const [focusPointMm, setFocusPointMm] = useState<FocusTargetMm | null>(null);
  const [smartCollapsed, setSmartCollapsed] = useState(() => urlConfig.embedMode === 'design');
  const [viewDimension, setViewDimension] = useState<ViewDimensionMode>(urlConfig.initialViewDimension);
  const [morphSeq, setMorphSeq] = useState(0);
  const [morphDurationSec, setMorphDurationSec] = useState<number | undefined>(undefined);
  const exportRenderRef = useRef<(() => void) | null>(null);
  const captureSnapshotRef = useRef<((maxWidth?: number) => SnapshotCaptureResult | null) | null>(null);
  const [heroScrubEnabled, setHeroScrubEnabled] = useState<boolean>(
    () => urlConfig.embedMode === 'hero' && urlConfig.initialViewDimension === '2d'
  );
  const heroScrubEnabledRef = useRef<boolean>(heroScrubEnabled);
  heroScrubEnabledRef.current = heroScrubEnabled;
  const heroProgressRef = useRef<number | null>(
    urlConfig.embedMode === 'hero' && urlConfig.initialViewDimension === '2d' ? 0 : null
  );
  const heroWakeRef = useRef<(() => void) | null>(null);
  const directorCameraSetterRef = useRef<((pose: NormalizedDirectorCameraPose | null) => void) | null>(null);
  const pendingDirectorPoseRef = useRef<NormalizedDirectorCameraPose | null | undefined>(undefined);
  const carSequenceTimerRef = useRef<number | null>(null);
  const clearCarSequenceTimer = useCallback(() => {
    if (carSequenceTimerRef.current !== null) {
      window.clearTimeout(carSequenceTimerRef.current);
      carSequenceTimerRef.current = null;
    }
  }, []);
  const lastViewModeReqSeqRef = useRef(0);
  const lastSnapshotReqSeqRef = useRef(0);
  const lastFocusedRoomIdRef = useRef<string | 'all'>('all');
  const wasAwaitingHostPlanRef = useRef<boolean>(urlConfig.awaitHostProject);
  const [introCurtainVisible, setIntroCurtainVisible] = useState<boolean>(() => urlConfig.awaitHostProject);
  const [introCurtainMounted, setIntroCurtainMounted] = useState<boolean>(() => urlConfig.awaitHostProject);
  const handleIntroCurtainChange = useCallback((visible: boolean) => {
    if (visible) {
      setIntroCurtainMounted(true);
      setIntroCurtainVisible(true);
    } else {
      setIntroCurtainVisible(false);
    }
  }, []);

  useEffect(() => {
    if (introCurtainVisible || !introCurtainMounted) return;
    const t = window.setTimeout(() => setIntroCurtainMounted(false), 320);
    return () => window.clearTimeout(t);
  }, [introCurtainVisible, introCurtainMounted]);

  const clearSelectionState = useCallback(() => {
    setSelectedItem(null);
    setSelectedSmartDevice(null);
    setShowcaseSource(null);
    setFocusPointMm(null);
  }, []);

  // 快捷键 T 随时平滑切换 2D 建筑平面图 ⇄ 3D 智控空间
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        clearSelectionState();
        setMorphDurationSec(undefined);
        setViewDimension((prev) => (prev === '3d' ? '2d' : '3d'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelectionState]);

  useEffect(() => {
    const unsubscribe = engine.subscribe((nextSnap) => {
      setSnapshot(nextSnap);
      if (nextSnap.activeRoomId !== lastFocusedRoomIdRef.current) {
        lastFocusedRoomIdRef.current = nextSnap.activeRoomId;
        const rm = nextSnap.activeRoomId !== 'all' ? nextSnap.compiled.roomMetrics.find((r) => r.id === nextSnap.activeRoomId) : undefined;
        setFocusPointMm(rm ? { x: rm.centroidMm[0], y: 400, z: rm.centroidMm[1] } : null);
      }
    });

    if (urlConfig.wsUrl) {
      engine.connectTransport(new WebSocketTransport({ url: urlConfig.wsUrl }));
    } else if (urlConfig.embed && (EMBED_MODES.has(urlConfig.embed) || urlConfig.embed === 'iframe' || urlConfig.embed === 'postmessage')) {
      engine.connectTransport(
        new PostMessageTransport({
          targetOrigin: urlConfig.originParam || '*',
          allowedOrigins: urlConfig.originParam ? [urlConfig.originParam] : undefined,
        })
      );
    } else {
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
      loadEeveeProject: (payload) => engine.loadEeveeProject(payload),
      replayMorph: (durationSec?: number) => {
        heroProgressRef.current = null;
        if (heroScrubEnabledRef.current) setHeroScrubEnabled(false);
        setViewDimension('3d');
        setMorphDurationSec(durationSec);
        setMorphSeq((v) => v + 1);
      },
      setViewDimension: (nextMode: ViewDimensionMode, durationSec?: number) => {
        heroProgressRef.current = null;
        if (heroScrubEnabledRef.current) setHeroScrubEnabled(false);
        setMorphDurationSec(durationSec);
        setViewDimension(nextMode);
      },
      setCinemaCamera: (preset: CinemaCameraPresetId) => {
        clearSelectionState();
        engine.setCinemaCameraPreset(preset);
      },
      setViewportActive: (active: boolean) => engine.setViewportActive(active),
      setCameraPose: (opts: DirectorCameraPoseInput | null) => {
        const normalized = opts === null ? null : normalizeDirectorCameraPose(opts);
        if (opts !== null && !normalized) return;
        if (directorCameraSetterRef.current) {
          pendingDirectorPoseRef.current = undefined;
          directorCameraSetterRef.current(normalized);
        } else {
          pendingDirectorPoseRef.current = normalized;
        }
      },
      getSceneBounds: () => {
        const curSnap = engine.getSnapshot();
        return computeSceneBounds(curSnap.compiled, { smartState: curSnap.smartState });
      },
      setStudioOptions: (opts: StudioOptionsPatch) => {
        const normalized = normalizeStudioOptionsPatch(opts);
        engine.applyStudioOptions(normalized);
        if (normalized.wallMode !== undefined) setWallMode(normalized.wallMode);
        if (normalized.showAnnotations !== undefined) setShowAnnotations(normalized.showAnnotations);
      },
      triggerCarScript: (scriptId: CarScriptId) => {
        clearCarSequenceTimer();
        return engine.executeCarScript(scriptId);
      },
    };

    return () => {
      unsubscribe();
      engine.disconnectTransport();
      delete window.__EEVEE_3D__;
    };
  }, [engine, urlConfig, clearSelectionState, clearCarSequenceTimer]);

  useEffect(() => {
    return engine.subscribeHeroProgress((p) => {
      heroProgressRef.current = p;
      if (!heroScrubEnabledRef.current) setHeroScrubEnabled(true);
      heroWakeRef.current?.();
    });
  }, [engine]);

  useEffect(() => {
    if (!snapshot.lastCommandNotice) return;
    const t = setTimeout(() => engine.clearCommandNotice(), 4500);
    return () => clearTimeout(t);
  }, [snapshot.lastCommandNotice, engine]);

  useEffect(() => {
    if (snapshot.visualFlagsSeq === lastVisualFlagsSeqRef.current) return;
    lastVisualFlagsSeqRef.current = snapshot.visualFlagsSeq;
    setMepHighlight(snapshot.mepHighlight);
    setShowEdges(snapshot.showEdges);
    setShowAnnotations(snapshot.showAnnotations);
  }, [snapshot.visualFlagsSeq, snapshot.mepHighlight, snapshot.showEdges, snapshot.showAnnotations]);

  useEffect(() => {
    const req = snapshot.viewModeRequest;
    const stillStandby = isClientStandbyPlanId(snapshot.plan.meta.id);
    const justLeftStandby = wasAwaitingHostPlanRef.current && !stillStandby;
    wasAwaitingHostPlanRef.current = stillStandby;
    if (!req || req.seq === lastViewModeReqSeqRef.current) return;
    lastViewModeReqSeqRef.current = req.seq;
    clearSelectionState();
    setMorphDurationSec(req.durationSec);
    setViewDimension((prev) => {
      if (
        prev === '3d' &&
        req.viewMode === '3d' &&
        req.animate &&
        !(justLeftStandby && urlConfig.autoPlayMorph)
      ) {
        setMorphSeq((v) => v + 1);
      }
      return req.viewMode;
    });
  }, [snapshot.viewModeRequest, snapshot.plan.meta.id, clearSelectionState, urlConfig.autoPlayMorph]);

  useEffect(() => {
    const req = snapshot.snapshotRequest;
    if (!req || req.seq === lastSnapshotReqSeqRef.current) return;
    lastSnapshotReqSeqRef.current = req.seq;
    const captured = captureSnapshotRef.current?.(req.maxWidth);
    engine.emitSnapshotResult(
      captured
        ? { requestId: req.requestId, ok: true, dataUrl: captured.dataUrl, width: captured.width, height: captured.height }
        : { requestId: req.requestId, ok: false, error: '3D 视口尚未就绪，无法抓取渲染图' }
    );
  }, [snapshot.snapshotRequest, engine]);

  useEffect(() => {
    const ids = snapshot.highlightedPointIds;
    if (!ids.length) return;
    const firstMeta = snapshot.eeveePointMetaByPointId[ids[0]];
    if (!firstMeta) return;
    // 抽屉下发点位高亮时互斥关闭 3D 特写窗，确保右下角始终仅渲染 1 张点位卡片
    setShowcaseSource(null);
    const found = firstMeta.itemId ? snapshot.compiled.resolvedItems.find((i) => i.spec.id === firstMeta.itemId) : undefined;
    if (found) {
      const matchedCam = found.asset.id === 'smart_camera' ? snapshot.smartState.security.cameras.find((c) => c.itemId === found.spec.id) : undefined;
      if (matchedCam) {
        setSelectedSmartDevice({ kind: 'camera', entityId: matchedCam.id, itemId: found.spec.id });
        setSelectedItem(null);
      } else {
        setSelectedItem(found);
        setSelectedSmartDevice(null);
      }
    }
    if (snapshot.highlightedPointFocus) {
      setFocusPointMm(
        found
          ? buildItemFocusTargetMm(found, snapshot.compiled)
          : {
              x: firstMeta.xMm,
              y: 1200,
              z: firstMeta.yMm,
              closeUp: true,
            }
      );
    }
  }, [snapshot.highlightSeq, snapshot.highlightedPointIds, snapshot.highlightedPointFocus, snapshot.eeveePointMetaByPointId, snapshot.compiled, snapshot.smartState.security.cameras]);

  useEffect(() => {
    setItemColorOverrides(snapshot.shellItemColorOverrides);
  }, [snapshot.shellItemColorOverrides]);

  const effectiveEmbedMode: EeveeEmbedMode = snapshot.embedModeOverride ?? urlConfig.embedMode;
  const isHeroEmbed = effectiveEmbedMode === 'hero';
  const isAwaitingHostPlan = isClientStandbyPlanId(snapshot.plan.meta.id);
  const shouldWarmupClientMorph = effectiveEmbedMode === 'design' || effectiveEmbedMode === 'share';
  const pendingViewModeReq =
    snapshot.viewModeRequest && snapshot.viewModeRequest.seq !== lastViewModeReqSeqRef.current
      ? snapshot.viewModeRequest
      : null;
  const effectiveViewDimension: ViewDimensionMode = pendingViewModeReq
    ? pendingViewModeReq.viewMode
    : viewDimension;
  const showBootCurtain = isAwaitingHostPlan || introCurtainVisible;
  const mountBootCurtain = isAwaitingHostPlan || introCurtainMounted;
  const selectedEeveePoint = selectedItem
    ? (snapshot.eeveePointMetaByItemId[selectedItem.spec.id] ?? null)
    : selectedSmartDevice?.itemId
      ? (snapshot.eeveePointMetaByItemId[selectedSmartDevice.itemId] ?? null)
      : null;

  const {
    plan: activePlan, compiled, smartState, theme, weather, solarHour, translucentMode,
    wifiCoverageVisible, activeRoomId, cameraPreset, cameraRequestSeq, cinemaCameraPreset,
    cinemaCameraRequestSeq, viewportActive, pendingCount, lastCommandNotice, quoteContext,
  } = snapshot;

  const dispatchIfAllowed = (cmd: EeveeDeviceCommand) => {
    if (!isReadOnlyShare) engine.dispatchUserIntent(cmd);
  };

  useEffect(() => clearCarSequenceTimer, [clearCarSequenceTimer, activePlan.meta.id]);

  const handleChangeGarageDoor = (doorId: string, openPercent: number) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'garage_door', id: doorId, openPercent });
  };

  const handleToggleEvCharger = (chargerId: string, powerKw = 11) => {
    const cur = smartState.evChargers.find((c) => c.id === chargerId);
    if (!cur) return;
    const nextCharging = !cur.charging;
    dispatchIfAllowed({ type: 'ev_charger', id: chargerId, charging: nextCharging, powerKw: nextCharging ? powerKw : 0 });
  };

  const emitHeroToggle = (
    category: NotifyPayload['category'],
    entityId: string,
    label: string,
    actionText: string,
    active: boolean,
    cmd?: EeveeDeviceCommand
  ) => {
    if (cmd) dispatchIfAllowed(cmd);
    engine.notifyDeviceToggled({ category, entityId, label, actionText, active });
  };

  const handleSelectDemo = (id: string) => {
    const target = plans.find((p) => p.meta.id === id);
    if (!target) return;
    clearSelectionState();
    engine.loadFloorPlan(target, { initialScene: 'home' });
  };

  const handleApplyCustomPlan = (spec: FloorPlanSpec) => {
    setPlans((prev) => {
      const idx = prev.findIndex((p) => p.meta.id === spec.meta.id);
      if (idx < 0) return [spec, ...prev];
      const copy = [...prev];
      copy[idx] = spec;
      return copy;
    });
    clearSelectionState();
    engine.loadFloorPlan(spec, { initialScene: 'home' });
  };

  const handleSelectItem = (item: ResolvedItem | null) => {
    if (!item) {
      setSelectedItem(null);
      setSelectedSmartDevice(null);
      engine.notifyItemSelected(null, null, null);
      return;
    }

    if (isHeroEmbed) {
      const aid = item.asset.id;
      const roomName = compiled.spec.rooms.find((r) => r.id === item.spec.roomId)?.name ?? '空间';
      const curApp = smartState.appliances.find((a) => a.itemId === item.spec.id);

      if (curApp && (aid === 'air_purifier' || aid === 'washer_dryer' || aid === 'range_hood' || aid === 'fridge_double' || aid === 'shower_set' || aid === 'toilet_standard' || aid === 'wifi_ac_router' || aid === 'wifi_ceiling_ap' || aid === 'wifi_ap_panel' || aid === 'smart_gateway' || aid === 'network_panel')) {
        const nextOn = !curApp.on;
        const isModeAppliance = aid === 'fridge_double' || aid === 'wifi_ac_router' || aid === 'wifi_ceiling_ap' || aid === 'wifi_ap_panel' || aid === 'smart_gateway' || aid === 'network_panel';
        const cmd: EeveeDeviceCommand = { type: 'appliance', id: curApp.id, on: nextOn, ...(isModeAppliance ? { mode: nextOn ? 'boost' : 'quiet' } : {}) };
        const copyMap: Record<string, [NotifyPayload['category'], string, string]> = {
          air_purifier: ['purifier', `${curApp.name}已开启 · AQI 优 (PM2.5 12) · 顶部层流净化启动`, `${curApp.name}已切至低噪待机`],
          washer_dryer: ['washer', `${curApp.name}已启动 · 滚筒运转 + 进度光环亮起`, `${curApp.name}已停止运转`],
          range_hood: ['hood', `${curApp.name}已启动 · 灶台照明 + 强力吸排气流`, `${curApp.name}已关闭`],
          fridge_double: ['fridge', `${curApp.name}已开启零度速冷保鲜 · 冰蓝状态条 + 冷雾微飘`, `${curApp.name}已切至节能静默恒温 · 冷藏 4°C / 冷冻 -18°C`],
          shower_set: ['bathroom', `${curApp.name}已开启恒温淋浴 (38°C) · 顶喷水雾与落滴波环启动`, `${curApp.name}已关闭出水`],
          toilet_standard: ['bathroom', `${curApp.name}已唤醒 · 座圈恒温 36°C + 底部感应夜灯亮起`, `${curApp.name}已切至节能待机`],
          wifi_ac_router: ['network', `${curApp.name}已开启高速组网自检 · Mesh 信号脉冲发射`, `${curApp.name}已切回稳态低功耗在线 · 双频守护`],
          wifi_ceiling_ap: ['network', `${curApp.name}已开启漫游信号脉冲 · 5GHz 满格发射`, `${curApp.name}已切回稳态漫游在线`],
          wifi_ap_panel: ['network', `${curApp.name}已开启漫游信号脉冲 · 5GHz 满格发射`, `${curApp.name}已切回稳态漫游在线`],
        };
        const [cat, onTxt, offTxt] = copyMap[aid] ?? ['network', `${curApp.name}已唤醒链路自检 · 本地网关高速心跳`, `${curApp.name}已切回稳态守卫`];
        emitHeroToggle(cat, curApp.id, curApp.name, nextOn ? onTxt : offTxt, nextOn, cmd);
        return;
      }
      if (aid === 'tv_wall') {
        const curTv = smartState.tvs.find((t) => t.itemId === item.spec.id) ?? smartState.tvs.find((t) => t.roomId === item.spec.roomId) ?? smartState.tvs[0];
        if (curTv) {
          const nextOn = !curTv.on;
          emitHeroToggle('tv', curTv.id, curTv.name, nextOn ? `${curTv.name}已开机 · 智慧屏画面与背景溢彩点亮` : `${curTv.name}已息屏待机`, nextOn, { type: 'tv', id: curTv.id, on: nextOn });
          return;
        }
      }
      if (aid === 'light_strip_bar') {
        const curStrip = findLightStripStateForItem(item, smartState.lightStrips);
        if (curStrip) {
          const nextOn = !curStrip.on;
          emitHeroToggle('switch_panel', curStrip.id, curStrip.name, `${curStrip.name}${nextOn ? '已点亮' : '已关闭'}`, nextOn, { type: 'light_strip', id: curStrip.id, on: nextOn });
          return;
        }
      }
      if (aid.startsWith('switch_') || aid === 'smart_panel_10' || aid === 'smart_panel_4' || aid === 'smart_control_panel') {
        const roomLights = smartState.lights.filter((l) => !item.spec.roomId || l.roomId === item.spec.roomId);
        const nextOn = !roomLights.some((l) => l.on);
        for (const l of roomLights) dispatchIfAllowed({ type: 'light', id: l.id, on: nextOn, brightness: nextOn ? Math.max(l.brightness, 84) : undefined, kelvin: nextOn ? 3000 : undefined });
        const label = item.spec.label ?? item.asset.nameZh;
        emitHeroToggle('switch_panel', item.spec.id, label, `${label}已联动 · ${roomName}无主灯氛围${nextOn ? '点亮' : '关闭'}`, nextOn);
        return;
      }
      if (aid === 'ac_wall_indoor') {
        const curAc = smartState.acs.find((a) => a.itemId === item.spec.id) ?? smartState.acs.find((a) => a.roomId === item.spec.roomId) ?? smartState.acs[0];
        if (curAc) {
          const nextOn = !curAc.on;
          emitHeroToggle('ac', curAc.id, curAc.name, nextOn ? `${curAc.name}已开启 · ${curAc.mode === 'heat' ? '制热暖流' : '制冷气流'} ${curAc.targetTemp}°C` : `${curAc.name}已关闭`, nextOn, { type: 'ac', id: curAc.id, on: nextOn });
          return;
        }
      }
      if (aid === 'ev_charger_wallbox') {
        const ch = smartState.evChargers.find((c) => c.itemId === item.spec.id);
        if (ch && !isReadOnlyShare) {
          handleToggleEvCharger(ch.id, ch.ratedKw || 11);
          emitHeroToggle('ev_charger', ch.id, ch.name, !ch.charging ? `${ch.name}开始 ${ch.ratedKw || 11}kW 充电` : `${ch.name}已停止充电`, !ch.charging);
        }
        return;
      }
      if (aid === 'car_sedan') {
        const veh = smartState.vehicles.find((v) => v.itemId === item.spec.id);
        const ch = veh ? smartState.evChargers.find((c) => c.bayIndex === veh.bayIndex) : undefined;
        if (veh) {
          emitHeroToggle('vehicle', veh.id, veh.name, ch?.charging ? `${veh.name} · 正在 ${ch.powerKw || ch.ratedKw || 11}kW 充电中` : `${veh.name} · 已在车位 0${veh.bayIndex} 停稳就绪`, Boolean(ch?.charging || veh.headlightsOn || veh.cabinPrecondition !== 'off'));
        }
        return;
      }
      if (aid === 'smart_camera') {
        const cam = smartState.security.cameras.find((c) => c.itemId === item.spec.id) ?? smartState.security.cameras.find((c) => c.roomId === item.spec.roomId) ?? smartState.security.cameras[0];
        if (cam) {
          const nextOn = !cam.on;
          emitHeroToggle('lock_door_window', cam.id, cam.name, nextOn ? `${cam.name}已开启扇形巡检扫描` : `${cam.name}已切至隐私休眠`, nextOn, { type: 'security.camera', id: cam.id, on: nextOn });
        }
        return;
      }
      if (aid === 'smart_speaker') {
        const label = item.spec.label ?? item.asset.nameZh;
        emitHeroToggle('switch_panel', item.spec.id, label, `${label}已唤醒 · 音乐律动与全屋语音中枢在线`, true);
        return;
      }
    }

    const canonicalId = getCanonicalLightStripItemId(item.spec);
    const canonicalItem =
      canonicalId !== item.spec.id
        ? (compiled.resolvedItems.find((i) => i.spec.id === canonicalId) ?? item)
        : item;
    const matchedCam = canonicalItem.asset.id === 'smart_camera' ? smartState.security.cameras.find((c) => c.itemId === canonicalItem.spec.id) : undefined;
    if (matchedCam) {
      setSelectedSmartDevice({ kind: 'camera', entityId: matchedCam.id, itemId: canonicalItem.spec.id });
      setSelectedItem(null);
    } else {
      setSelectedItem(canonicalItem);
      setSelectedSmartDevice(null);
    }
    setFocusPointMm(buildItemFocusTargetMm(canonicalItem, compiled));
    engine.notifyItemSelected(canonicalItem.spec.id, canonicalItem.asset.id, canonicalItem.spec.roomId ?? null);
  };

  const handleSelectSmartDevice = (device: SelectedSmartDevice | null) => {
    if (device && isHeroEmbed) {
      if (device.kind === 'lock') {
        const lock = smartState.security.locks.find((l) => l.id === device.entityId) ?? smartState.security.locks[0];
        if (lock) {
          const nextLocked = !lock.locked;
          emitHeroToggle('lock_door_window', lock.id, lock.name, nextLocked ? '入户智能门锁已反锁 · 入户门关闭' : '入户智能门锁已开锁 · 入户门开启 · 玄关迎宾灯亮起', !nextLocked, { type: 'security.lock', id: lock.id, locked: nextLocked });
          return;
        }
      } else if (device.kind === 'contact') {
        const c = smartState.security.contacts.find((x) => x.id === device.entityId || x.openingId === device.entityId);
        if (c) {
          const nextOpen = !c.open;
          emitHeroToggle('lock_door_window', c.id, c.name, `${c.name}${nextOpen ? '已平滑开启' : '已关闭合拢'}`, nextOpen, { type: 'security.contact', id: c.id, open: nextOpen });
          return;
        }
      } else if (device.kind === 'curtain') {
        const c = smartState.curtains.find((x) => x.id === device.entityId || x.openingId === device.entityId);
        if (c) {
          const pct = c.openPercent > 50 ? 0 : 100;
          emitHeroToggle('curtain', c.id, c.name, `${c.name}${pct > 50 ? '已平滑拉开' : '已静音合拢'}`, pct > 50, { type: 'curtain', id: c.id, openPercent: pct });
          return;
        }
      } else if (device.kind === 'ac_unit') {
        const ac = smartState.acs.find((a) => a.id === device.entityId || a.roomId === device.entityId);
        if (ac) {
          const nextOn = !ac.on;
          emitHeroToggle('ac', ac.id, ac.name, nextOn ? `${ac.name}已开启 · ${ac.mode === 'heat' ? '暖风气流' : '冷风气流'} ${ac.targetTemp}°C` : `${ac.name}已关闭`, nextOn, { type: 'ac', id: ac.id, on: nextOn });
          return;
        }
      } else if (device.kind === 'light_strip') {
        const s = smartState.lightStrips.find((x) => x.id === device.entityId);
        if (s) {
          const nextOn = !s.on;
          emitHeroToggle('switch_panel', s.id, s.name, `${s.name}${nextOn ? '已点亮' : '已关闭'}`, nextOn, { type: 'light_strip', id: s.id, on: nextOn });
          return;
        }
      } else if (device.kind === 'no_main_light') {
        const matched = smartState.lights.filter((l) => l.roomId === device.entityId);
        if (matched.length > 0) {
          const nextOn = !matched.some((l) => l.on);
          for (const l of matched) dispatchIfAllowed({ type: 'light', id: l.id, on: nextOn, brightness: nextOn ? 84 : undefined });
          emitHeroToggle('switch_panel', device.entityId, matched[0].name, `${matched[0].name}${nextOn ? '已点亮' : '已关闭'}`, nextOn);
          return;
        }
      } else if (device.kind === 'garage_door') {
        const gd = smartState.garageDoors.find((d) => d.id === device.entityId || d.openingId === device.entityId) ?? smartState.garageDoors[0];
        if (gd) {
          const pct = gd.openPercent > 50 ? 0 : 100;
          handleChangeGarageDoor(gd.id, pct);
          emitHeroToggle('garage_door', gd.id, gd.name, `${gd.name}${pct > 50 ? '已升起开启' : '已安全关闭'}`, pct > 50);
          return;
        }
      } else if (device.kind === 'camera') {
        const cam = smartState.security.cameras.find((c) => c.id === device.entityId || (device.itemId && c.itemId === device.itemId)) ?? smartState.security.cameras[0];
        if (cam) {
          const nextOn = !cam.on;
          emitHeroToggle('lock_door_window', cam.id, cam.name, nextOn ? `${cam.name}已开启扇形巡检扫描` : `${cam.name}已切至隐私休眠`, nextOn, { type: 'security.camera', id: cam.id, on: nextOn });
          return;
        }
      } else if (device.kind === 'floor_heating') {
        const z = smartState.floorHeating.find((f) => f.id === device.entityId || f.roomId === device.entityId) ?? smartState.floorHeating[0];
        if (z) {
          const nextOn = !z.on;
          emitHeroToggle('ac', z.id, z.name, nextOn ? `${z.name}已开启 · 暖流升腾中` : `${z.name}已关闭`, nextOn, { type: 'floor_heating', id: z.id, on: nextOn });
          return;
        }
      }
    }

    setSelectedSmartDevice(device);
    if (device) {
      setSelectedItem(null);
      if (device.itemId) {
        const found = compiled.resolvedItems.find((i) => i.spec.id === device.itemId);
        if (found) setFocusPointMm(buildItemFocusTargetMm(found, compiled));
        engine.notifyItemSelected(device.itemId, found?.asset.id ?? null, found?.spec.roomId ?? null);
      }
    }
  };

  const handleChangeItemColor = (itemId: string, hex: string | null) => {
    setItemColorOverrides((prev) => {
      const next = { ...prev };
      if (!hex) delete next[itemId];
      else next[itemId] = hex;
      return next;
    });
  };

  const handleLoadingProgress = useCallback((progress: GlbLoadingProgressSnapshot) => engine.emitLoadingProgress(progress), [engine]);
  const handleRegisterHeroWake = useCallback((wakeFn: (() => void) | null) => {
    heroWakeRef.current = wakeFn;
  }, []);
  const handleRegisterDirectorCamera = useCallback(
    (setter: ((pose: NormalizedDirectorCameraPose | null) => void) | null) => {
      directorCameraSetterRef.current = setter;
      if (setter && pendingDirectorPoseRef.current !== undefined) {
        const queued = pendingDirectorPoseRef.current;
        pendingDirectorPoseRef.current = undefined;
        setter(queued);
      }
    },
    []
  );

  const handleChangeLightingDesignMode = (nextMode: LightingDesignMode) => {
    dispatchIfAllowed({ type: 'lighting_design', mode: nextMode });
    if (nextMode === 'no_main_light' && selectedItem && (selectedItem.asset.id === 'ceiling_light' || selectedItem.asset.id === 'pendant_light')) handleSelectItem(null);
    if (nextMode === 'main_light' && selectedSmartDevice?.kind === 'no_main_light') handleSelectSmartDevice(null);
  };

  const handleChangeAcDesignMode = (nextMode: AcDesignMode) => {
    dispatchIfAllowed({ type: 'ac_design', mode: nextMode });
    if (nextMode === 'central' && selectedItem?.asset.id === 'ac_wall_indoor') {
      const acInRoom = smartState.acs.find((a) => a.roomId === selectedItem.spec.roomId);
      handleSelectItem(null);
      if (acInRoom) handleSelectSmartDevice({ kind: 'ac_unit', entityId: acInRoom.roomId });
    }
    if (nextMode === 'wall_split' && selectedSmartDevice?.kind === 'ac_unit') {
      const splitItem = compiled.resolvedItems.find((it) => it.asset.id === 'ac_wall_indoor' && it.spec.roomId === selectedSmartDevice.entityId);
      if (splitItem) {
        handleSelectSmartDevice(null);
        handleSelectItem(splitItem);
      }
    }
  };

  const handleToggleLightStrip = (id: string) => {
    const cur = smartState.lightStrips.find((s) => s.id === id);
    if (cur) dispatchIfAllowed({ type: 'light_strip', id, on: !cur.on, brightness: !cur.on && cur.brightness < 15 ? 72 : undefined });
  };
  const handleChangeLightStrip = (id: string, patch: { brightness?: number; kelvin?: number }) =>
    dispatchIfAllowed({ type: 'light_strip', id, brightness: patch.brightness, kelvin: patch.kelvin, on: patch.brightness !== undefined ? patch.brightness > 0 : undefined });
  const handleToggleBaseboard = () => {
    const nextOn = !smartState.baseboardStrip.on;
    dispatchIfAllowed({ type: 'baseboard', on: nextOn, brightness: nextOn && smartState.baseboardStrip.brightness < 15 ? 80 : undefined });
  };
  const handleChangeBaseboardBrightness = (brightness: number) => dispatchIfAllowed({ type: 'baseboard', on: brightness > 0, brightness });
  const handleToggleAllLights = (on: boolean) => {
    for (const l of smartState.lights) dispatchIfAllowed({ type: 'light', id: l.id, on, brightness: on && l.brightness < 20 ? 82 : undefined });
  };
  const handleToggleLight = (id: string) => {
    const cur = smartState.lights.find((l) => l.id === id);
    if (cur) dispatchIfAllowed({ type: 'light', id, on: !cur.on, brightness: !cur.on && cur.brightness < 15 ? 80 : undefined });
  };
  const handleChangeLight = (id: string, patch: { brightness?: number; kelvin?: number }) =>
    dispatchIfAllowed({ type: 'light', id, brightness: patch.brightness, kelvin: patch.kelvin, on: patch.brightness !== undefined ? patch.brightness > 0 : undefined });
  const handleChangeCurtain = (id: string, openPercent: number) => dispatchIfAllowed({ type: 'curtain', id, openPercent });
  const handleToggleAllCurtains = (openPercent: number) => {
    for (const c of smartState.curtains) dispatchIfAllowed({ type: 'curtain', id: c.id, openPercent });
  };
  const handleToggleAc = (id: string) => {
    const cur = smartState.acs.find((a) => a.id === id);
    if (cur) dispatchIfAllowed({ type: 'ac', id, on: !cur.on });
  };
  const handleChangeAc = (id: string, patch: { targetTemp?: number; mode?: AcMode }) =>
    dispatchIfAllowed({ type: 'ac', id, mode: patch.mode, targetTemp: patch.targetTemp !== undefined ? Math.max(16, Math.min(30, patch.targetTemp)) : undefined });
  const handleToggleFloorHeating = (id: string) => {
    const cur = smartState.floorHeating.find((f) => f.id === id);
    if (cur) dispatchIfAllowed({ type: 'floor_heating', id, on: !cur.on });
  };
  const handleChangeFloorHeatingTemp = (id: string, targetTemp: number) =>
    dispatchIfAllowed({ type: 'floor_heating', id, targetTemp: Math.max(16, Math.min(30, Math.round(targetTemp))) });
  const handleToggleFloorHeatingPipeVisible = (visible: boolean) => dispatchIfAllowed({ type: 'floor_heating_xray', visible });
  const handleToggleTv = (id: string) => {
    const cur = smartState.tvs.find((t) => t.id === id);
    if (cur) dispatchIfAllowed({ type: 'tv', id, on: !cur.on });
  };
  const handleToggleLock = (id: string) => {
    const cur = smartState.security.locks.find((l) => l.id === id);
    if (cur) dispatchIfAllowed({ type: 'security.lock', id, locked: !cur.locked });
  };
  const handleToggleContact = (id: string) => {
    const cur = smartState.security.contacts.find((c) => c.id === id);
    if (cur) dispatchIfAllowed({ type: 'security.contact', id, open: !cur.open });
  };
  const handleToggleCamera = (id: string) => {
    const cur = smartState.security.cameras.find((c) => c.id === id);
    if (cur) dispatchIfAllowed({ type: 'security.camera', id, on: !cur.on });
  };
  const handleTogglePresence = (id: string) => {
    const cur = smartState.security.presence.find((p) => p.id === id);
    if (cur) dispatchIfAllowed({ type: 'security.presence', id, occupied: !cur.occupied });
  };
  const handleToggleHazardAlert = (hazardId?: string) => {
    const target = hazardId
      ? smartState.security.hazards.find((h) => h.id === hazardId)
      : smartState.security.hazards.find((h) => h.kind === 'water_leak') ?? smartState.security.hazards[0];
    if (!target) return;
    const nextTriggered = !target.triggered;
    dispatchIfAllowed({ type: 'security.hazard', id: target.id, triggered: nextTriggered });
    if (nextTriggered && !isReadOnlyShare) {
      const rm = compiled.roomMetrics.find((r) => r.id === target.roomId);
      if (rm) setFocusPointMm({ x: rm.centroidMm[0], y: 400, z: rm.centroidMm[1] });
    }
  };
  const handleClearAlert = () => {
    for (const c of smartState.security.contacts) if (c.open) dispatchIfAllowed({ type: 'security.contact', id: c.id, open: false });
    for (const h of smartState.security.hazards) if (h.triggered) dispatchIfAllowed({ type: 'security.hazard', id: h.id, triggered: false });
  };
  const handleVehicleArrive = (id: string) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'vehicle.arrive', id });
    const gd = smartState.garageDoors[0];
    if (gd) {
      carSequenceTimerRef.current = window.setTimeout(() => {
        dispatchIfAllowed({ type: 'garage_door', id: gd.id, openPercent: 0 });
        carSequenceTimerRef.current = null;
      }, 3400);
    }
  };
  const handleVehicleDepart = (id: string) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'vehicle.depart', id });
    const gd = smartState.garageDoors[0];
    carSequenceTimerRef.current = window.setTimeout(() => {
      if (gd) dispatchIfAllowed({ type: 'garage_door', id: gd.id, openPercent: 0 });
      dispatchIfAllowed({ type: 'scene', sceneId: 'away' });
      carSequenceTimerRef.current = null;
    }, 3000);
  };
  const handleVehiclePrecondition = (id: string, mode: 'off' | 'cooling' | 'heating', targetTempC?: number) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'vehicle.precondition', id, mode, targetTempC });
  };

  const handleViewportManualSelectItem = (item: ResolvedItem | null) => {
    if (!item) {
      setShowcaseSource(null);
    } else {
      const canonicalId = getCanonicalLightStripItemId(item.spec);
      const matchedCam = item.asset.id === 'smart_camera' ? smartState.security.cameras.find((c) => c.itemId === item.spec.id) : undefined;
      setShowcaseSource(
        matchedCam
          ? { source: 'smart_device', device: { kind: 'camera', entityId: matchedCam.id, itemId: item.spec.id } }
          : { source: 'item', itemId: canonicalId }
      );
    }
    handleSelectItem(item);
  };

  const handleViewportManualSelectSmartDevice = (device: SelectedSmartDevice | null) => {
    if (device) setShowcaseSource({ source: 'smart_device', device });
    handleSelectSmartDevice(device);
  };

  const showcaseSnapshot = useMemo(
    () => (showcaseSource ? resolveDeviceShowcaseSnapshot(showcaseSource, compiled, smartState, { readOnly: isReadOnlyShare }) : null),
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
      if (cmd.type === 'garage_door') handleChangeGarageDoor(cmd.id, cmd.openPercent);
      else dispatchIfAllowed(cmd);
    }
    engine.notifyDeviceToggled(showcaseSnapshot.togglePlan.notification);
  };

  const updateUrlMode = (modeValue: string | null) => {
    if (typeof window === 'undefined') return;
    const nextUrl = new URL(window.location.href);
    if (modeValue) nextUrl.searchParams.set('mode', modeValue);
    else nextUrl.searchParams.delete('mode');
    window.history.replaceState({}, '', nextUrl.toString());
  };

  if (assetLabOpen) {
    return (
      <Suspense fallback={null}>
        <AssetFxLab
          onExitLab={() => {
            setAssetLabOpen(false);
            updateUrlMode(null);
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className={`app-shell theme-${theme} weather-${weather}${effectiveEmbedMode === 'design' ? ' embed-design' : ''}${isHeroEmbed ? ' embed-hero' : ''}`}>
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
        onSelectRoom={(id) => engine.selectRoom(id)}
        viewDimension={effectiveViewDimension}
        onViewDimensionChange={(nextDim) => {
          setMorphDurationSec(undefined);
          setViewDimension(nextDim);
          engine.notifyViewModeChanged(nextDim);
        }}
        morphTrigger={morphSeq}
        morphDurationSec={morphDurationSec}
        autoPlayMorph={urlConfig.autoPlayMorph}
        embedHero={isHeroEmbed}
        standby={isAwaitingHostPlan}
        warmupBeforeMorph={shouldWarmupClientMorph}
        onIntroCurtainChange={shouldWarmupClientMorph ? handleIntroCurtainChange : undefined}
        heroProgress={isHeroEmbed && heroScrubEnabled ? (snapshot.heroProgress ?? 0) : null}
        heroProgressRef={isHeroEmbed && heroScrubEnabled ? heroProgressRef : undefined}
        onRegisterHeroWake={isHeroEmbed ? handleRegisterHeroWake : undefined}
        onRegisterDirectorCamera={handleRegisterDirectorCamera}
        onHeroWheel={isHeroEmbed ? (deltaY) => engine.notifyHeroWheel(deltaY) : undefined}
        onRegisterExportPng={(fn) => { exportRenderRef.current = fn; }}
        onRegisterCaptureSnapshot={(fn) => { captureSnapshotRef.current = fn; }}
        onGarageDoorPhysicalOpenChange={(openingId, openPercent) => engine.reportGarageDoorPhysicalOpenPercent(openingId, openPercent)}
        onVehicleDoorwayStatusesChange={(statuses) => engine.reportVehicleDoorwayStatuses(statuses)}
      />
      {mountBootCurtain && (
        <div
          className={`client-3d-boot-curtain${showBootCurtain ? ' is-visible' : ' is-hidden'}`}
          data-stage={isAwaitingHostPlan ? 'awaiting-project' : 'warming-up'}
          aria-live="polite"
        >
          <div className="client-3d-boot-pill">
            <span className="client-3d-boot-dot" />
            <span className="client-3d-boot-text">
              {isAwaitingHostPlan ? '正在连接项目 3D 空间…' : '正在准备 3D 场景与模型…'}
            </span>
          </div>
        </div>
      )}
      {!isHeroEmbed && !isAwaitingHostPlan && (
        <SmartControlPanel
          compiled={compiled}
          smartState={smartState}
          activeRoomId={activeRoomId}
          onSelectRoom={(id) => engine.selectRoom(id)}
          onApplyScene={(sceneId: SmartSceneId) => dispatchIfAllowed({ type: 'scene', sceneId })}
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
          onToggleAllFloorHeating={(on) => dispatchIfAllowed({ type: 'floor_heating_all', on })}
          onToggleFloorHeatingPipeVisible={handleToggleFloorHeatingPipeVisible}
          onToggleTv={handleToggleTv}
          onSetArmMode={(armMode: SecurityArmMode) => dispatchIfAllowed({ type: 'security.arm', armMode })}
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

      {!isHeroEmbed && !isAwaitingHostPlan && (
        <HudOverlay
          demos={plans}
          activeDemoId={activePlan.meta.id}
          onSelectDemo={handleSelectDemo}
          compiled={compiled}
          smartState={smartState}
          theme={theme}
          onThemeChange={(t: StudioTheme) => engine.setTheme(t)}
          weather={weather}
          onWeatherChange={(w: WeatherType) => engine.setWeather(w)}
          solarHour={solarHour}
          onSolarHourChange={(h: number) => engine.setSolarHour(h)}
          translucentMode={translucentMode}
          onToggleTranslucent={() => engine.setTranslucentMode(!translucentMode)}
          wallMode={wallMode}
          onWallModeChange={setWallMode}
          cameraPreset={cameraPreset}
          onCameraPreset={(p: CameraPreset) => engine.setCameraPreset(p)}
          cinemaCameraPreset={cinemaCameraPreset ?? 'overview'}
          onCinemaCameraPreset={(preset: CinemaCameraPresetId) => {
            clearSelectionState();
            engine.setCinemaCameraPreset(preset);
          }}
          showEdges={showEdges}
          onToggleEdges={() => setShowEdges((v) => !v)}
          showAnnotations={showAnnotations}
          onToggleAnnotations={() => setShowAnnotations((v) => !v)}
          mepHighlight={mepHighlight}
          onToggleMepHighlight={() => setMepHighlight((v) => !v)}
          showWifiCoverage={wifiCoverageVisible}
          onToggleWifiCoverage={() => engine.setWifiCoverageVisible(!wifiCoverageVisible)}
          selectedItem={showcaseSnapshot ? null : selectedItem}
          selectedSmartDevice={showcaseSnapshot ? null : selectedSmartDevice}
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
            clearSelectionState();
            setMorphDurationSec(undefined);
            setViewDimension(nextDim);
            engine.notifyViewModeChanged(nextDim);
          }}
          onReplayMorph={() => {
            clearSelectionState();
            setMorphDurationSec(undefined);
            setViewDimension('3d');
            setMorphSeq((v) => v + 1);
          }}
          onExportRenderPng={() => exportRenderRef.current?.()}
          onOpenAssetLab={() => {
            setAssetLabOpen(true);
            updateUrlMode('asset-lab');
          }}
        />
      )}

      {showcaseSnapshot && (
        <DeviceShowcaseModal
          snapshot={showcaseSnapshot}
          eeveePoint={selectedEeveePoint}
          onOpenQuoteItem={
            !isReadOnlyShare && effectiveEmbedMode === 'design'
              ? (meta) => engine.notifyOpenQuoteItem(meta)
              : undefined
          }
          onToggleDevice={handleToggleShowcaseDevice}
          onClose={handleCloseShowcase}
        />
      )}
    </div>
  );
};

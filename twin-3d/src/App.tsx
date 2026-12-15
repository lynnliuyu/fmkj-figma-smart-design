import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clamp } from './core/geometryUtils';
import type {
  AcDesignMode, CameraPreset, CinemaCameraPresetId, FloorPlanSpec,
  LightingDesignMode, ResolvedItem, StudioTheme, WallDisplayMode, WeatherType,
} from './core/types';
import type { GlbLoadingProgressSnapshot } from './core/glbAdapter';
import { DEMO_FLOOR_PLANS } from './demos';
import {
  findLightStripStateForItem, FloorPlanStudioEngine, getCanonicalLightStripItemId,
  MockLocalTransport, PostMessageTransport, WebSocketTransport,
  type EeveeDeviceCommand, type EeveeEmbedMode, type EeveeInboundMessage,
  type EeveeProjectTwinPayload, type EngineSyncMode, type EntitySlotDescriptor, type StudioEngineSnapshot,
} from './eevee';
import type { ViewDimensionMode } from './smart/blueprintMorph3D';
import {
  buildTourActCommands,
  type FirstPersonTourHudSnapshot,
  type FirstPersonTourSmartCueKey,
} from './smart/firstPersonTour';
import type { FirstPersonRoomJumpId } from './viewer/firstPersonFreeWalk';
import {
  publishGlobalFirstPersonTourState,
  type EeveeFirstPersonTourGlobalState,
  type FirstPersonTourControlPayload,
  type FirstPersonTourMode,
} from './viewer/firstPersonTourController';
import type { SelectedSmartDevice } from './smart/smartEffects3D';
import type { AcMode, SecurityArmMode, SmartHomeState } from './smart/smartHomeTypes';
import { buildItemFocusTargetMm } from './viewer/deviceFocusCamera';
import {
  HERO_PANEL_EXPAND_BREAKPOINT_PX,
  isClientStandbyPlanId,
  isSandboxZeroWritebackMode,
  MOBILE_PANEL_COLLAPSE_BREAKPOINT_PX,
  resolveEngineSyncMode,
  resolveHudChromeMode,
  resolveInitialBootPlan,
  resolveShareViewMode,
  shouldCollapseSmartPanelByDefault,
  shouldFadeHideSmartControlPanel,
  shouldHideAllUiControls,
  shouldHideOwnSmartPanelTrigger,
  shouldHideWifiCoverageByDefault,
  shouldRenderLegacyHudOverlay,
  shouldRenderSmartControlPanel,
  type HudChromeMode,
} from './viewer/client3dBootPolicy';
import { resolveDeviceShowcaseSnapshot, type DeviceShowcaseSource } from './viewer/deviceShowcaseState';
import {
  FloorPlanViewport, type FocusTargetMm, type RenderQualityProfile, type SnapshotCaptureResult,
} from './viewer/FloorPlanViewport';
import { FirstPersonTourHud } from './viewer/FirstPersonTourHud';
import type { DirectDeviceControls, ShareViewMode } from './viewer/HudOverlay';
import {
  computeSceneBounds, normalizeDirectorCameraPose, normalizeStudioOptionsPatch,
  resolveInitialUrlDirectorFlags, type CarScriptId, type CarScriptTriggerResult,
  type DirectorCameraPoseInput, type NormalizedDirectorCameraPose,
  type SceneBoundsSnapshot, type StudioOptionsPatch,
} from './viewer/reelDirector';

const AssetFxLab = lazy(() => import('./viewer/AssetFxLab').then((m) => ({ default: m.AssetFxLab })));
const DeviceShowcaseModal = lazy(() => import('./viewer/DeviceShowcaseModal').then((m) => ({ default: m.DeviceShowcaseModal })));
const HudOverlay = lazy(() => import('./viewer/HudOverlay').then((m) => ({ default: m.HudOverlay })));
const SmartControlPanel = lazy(() => import('./viewer/SmartControlPanel').then((m) => ({ default: m.SmartControlPanel })));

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
      startFirstPersonTour: () => void;
      stopFirstPersonTour: () => void;
      pauseFirstPersonTour: () => void;
      resumeFirstPersonTour: () => void;
      jumpFirstPersonTourAct: (actIndex: number) => void;
      seekFirstPersonTour: (timeSec: number) => void;
      setFirstPersonMode: (mode: FirstPersonTourMode) => void;
      jumpFirstPersonRoom: (roomId: FirstPersonRoomJumpId) => void;
    };
    __EEVEE_FP_TOUR_STATE__?: EeveeFirstPersonTourGlobalState;
  }
}

const DEFAULT_VIEWPORT_LAYERS = { architecture: true, furniture: true, mep: true };
const EMBED_MODES = new Set<string>(['design', 'share', 'live', 'hero']);
const THEMES = new Set<string>(['night', 'mist', 'sunny', 'sunset']);
const WEATHERS = new Set<string>(['clear', 'cloudy', 'rain', 'snow']);
const PERF_PROFILES = new Set<string>(['high', 'balanced', 'lite', 'auto']);
const HERO_MODE_APPLIANCES = new Set([
  'fridge_double', 'wifi_ac_router', 'wifi_ceiling_ap', 'wifi_ap_panel', 'smart_gateway', 'network_panel',
]);
const HERO_APPLIANCE_ASSETS = new Set([
  'air_purifier', 'washer_dryer', 'range_hood', 'shower_set', 'toilet_standard', ...HERO_MODE_APPLIANCES,
]);

type NotifyPayload = Parameters<FloorPlanStudioEngine['notifyDeviceToggled']>[0];

function heroApplianceCopy(aid: string, name: string): [NotifyPayload['category'], string, string] {
  const map: Record<string, [NotifyPayload['category'], string, string]> = {
    air_purifier: ['purifier', `${name}已开启 · AQI 优 (PM2.5 12) · 顶部层流净化启动`, `${name}已切至低噪待机`],
    washer_dryer: ['washer', `${name}已启动 · 滚筒运转 + 进度光环亮起`, `${name}已停止运转`],
    range_hood: ['hood', `${name}已启动 · 灶台照明 + 强力吸排气流`, `${name}已关闭`],
    fridge_double: ['fridge', `${name}已开启零度速冷保鲜 · 冰蓝状态条 + 冷雾微飘`, `${name}已切至节能静默恒温 · 冷藏 4°C / 冷冻 -18°C`],
    shower_set: ['bathroom', `${name}已开启恒温淋浴 (38°C) · 顶喷水雾与落滴波环启动`, `${name}已关闭出水`],
    toilet_standard: ['bathroom', `${name}已唤醒 · 座圈恒温 36°C + 底部感应夜灯亮起`, `${name}已切至节能待机`],
    wifi_ac_router: ['network', `${name}已开启高速组网自检 · Mesh 信号脉冲发射`, `${name}已切回稳态低功耗在线 · 双频守护`],
    wifi_ceiling_ap: ['network', `${name}已开启漫游信号脉冲 · 5GHz 满格发射`, `${name}已切回稳态漫游在线`],
    wifi_ap_panel: ['network', `${name}已开启漫游信号脉冲 · 5GHz 满格发射`, `${name}已切回稳态漫游在线`],
  };
  return map[aid] ?? ['network', `${name}已唤醒链路自检 · 本地网关高速心跳`, `${name}已切回稳态守卫`];
}

function parseInitialUrlConfig() {
  if (typeof window === 'undefined') {
    return {
      shareMode: 'none' as ShareViewMode, shareTitle: undefined as string | undefined,
      initialPlan: DEMO_FLOOR_PLANS[0], awaitHostProject: false,
      initialTheme: 'night' as StudioTheme, initialWeather: 'clear' as WeatherType,
      initialSolarHour: undefined as number | undefined, initialTranslucent: false, initialShowAnnotations: true,
      initialWifiCoverageVisible: true,
      initialLightingDesignMode: undefined as LightingDesignMode | undefined,
      initialAcDesignMode: undefined as AcDesignMode | undefined,
      initialQuality: 'auto' as RenderQualityProfile, initialViewDimension: '3d' as ViewDimensionMode,
      autoPlayMorph: true, syncParam: null as string | null, syncMode: 'optimistic_confirmed' as EngineSyncMode,
      sandboxMode: false, rawSearch: '',
      hudMode: 'default' as HudChromeMode, hideAllUi: false,
      fpClean: false, autoTour: false,
      wsUrl: null as string | null, embed: null as string | null,
      embedMode: 'standalone' as EeveeEmbedMode, originParam: null as string | null, initialAssetLab: false,
    };
  }
  const p = new URLSearchParams(window.location.search);
  const embedRaw = p.get('embed') ?? p.get('transport');
  const embedMode: EeveeEmbedMode = embedRaw && EMBED_MODES.has(embedRaw)
    ? (embedRaw as EeveeEmbedMode) : embedRaw === 'iframe' || embedRaw === 'postmessage' ? 'design' : 'standalone';
  const shareMode: ShareViewMode = resolveShareViewMode(p, embedMode);
  const hudMode: HudChromeMode = resolveHudChromeMode(p);
  const fpClean = p.get('fpClean') === '1' || p.get('fpClean') === 'true';
  const autoTour = p.get('autoTour') === '1' || p.get('autoTour') === 'true';
  const hideAllUi = shouldHideAllUiControls(p) || (fpClean && autoTour);
  const initialAssetLab = p.get('mode') === 'asset-lab';
  const bootPlan = resolveInitialBootPlan(p, embedMode, DEMO_FLOOR_PLANS, initialAssetLab);
  const themeParam = p.get('theme');
  const weatherParam = p.get('weather');
  const parsedHour = p.get('hour') !== null ? Number(p.get('hour')) : NaN;
  const lightingParam = p.get('lighting');
  const acParam = p.get('ac');
  const perfParam = p.get('perf');
  const syncParam = p.get('sync');
  const wsUrl = p.get('ws');
  const viewParam = p.get('view');
  const initialViewDimension: ViewDimensionMode = autoTour
    ? '3d'
    : viewParam === '2d' || viewParam === '3d'
      ? viewParam
      : embedMode === 'hero'
        ? '2d'
        : '3d';
  const directorFlags = resolveInitialUrlDirectorFlags(p, embedMode);
  const syncMode: EngineSyncMode = resolveEngineSyncMode({ syncParam, embedMode, wsUrl, shareMode });
  const sandboxMode = isSandboxZeroWritebackMode({ embedMode, shareMode, wsUrl });
  const initialWifiCoverageVisible = autoTour ? false : !shouldHideWifiCoverageByDefault({ embedMode, shareMode });

  return {
    shareMode, shareTitle: p.get('title') ?? undefined,
    initialPlan: bootPlan.initialPlan, awaitHostProject: bootPlan.awaitHostProject,
    initialTheme: (themeParam && THEMES.has(themeParam) ? themeParam : autoTour ? 'night' : embedMode === 'hero' ? 'sunny' : 'night') as StudioTheme,
    initialWeather: (weatherParam && WEATHERS.has(weatherParam) ? weatherParam : 'clear') as WeatherType,
    initialSolarHour: Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 24 ? parsedHour : autoTour ? 21.3 : undefined,
    ...directorFlags,
    initialShowAnnotations: autoTour || fpClean ? false : directorFlags.initialShowAnnotations,
    initialWifiCoverageVisible,
    initialLightingDesignMode: (lightingParam === 'no_main_light' || lightingParam === 'main_light' ? lightingParam : undefined) as LightingDesignMode | undefined,
    initialAcDesignMode: (acParam === 'central' || acParam === 'wall_split' ? acParam : undefined) as AcDesignMode | undefined,
    initialQuality: (perfParam && PERF_PROFILES.has(perfParam) ? perfParam : 'auto') as RenderQualityProfile,
    initialViewDimension,
    autoPlayMorph: !autoTour && initialViewDimension === '3d' && p.get('intro') !== '0' && p.get('intro') !== 'false',
    syncParam, syncMode, sandboxMode, rawSearch: window.location.search,
    hudMode, hideAllUi, fpClean, autoTour,
    wsUrl, embed: embedRaw, embedMode, originParam: p.get('origin'), initialAssetLab,
  };
}

export const App: React.FC = () => {
  const urlConfig = useMemo(() => parseInitialUrlConfig(), []);
  const { shareTitle } = urlConfig;

  const [plans, setPlans] = useState<FloorPlanSpec[]>(DEMO_FLOOR_PLANS);
  const [assetLabOpen, setAssetLabOpen] = useState<boolean>(urlConfig.initialAssetLab);
  const [qualityProfile, setQualityProfile] = useState<RenderQualityProfile>(urlConfig.initialQuality);

  const engineRef = useRef<FloorPlanStudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new FloorPlanStudioEngine({
      initialPlan: urlConfig.initialPlan, initialScene: 'home',
      initialLightingDesignMode: urlConfig.initialLightingDesignMode,
      initialAcDesignMode: urlConfig.initialAcDesignMode,
      initialTheme: urlConfig.initialTheme, initialWeather: urlConfig.initialWeather,
      initialSolarHour: urlConfig.initialSolarHour, initialTranslucent: urlConfig.initialTranslucent,
      initialWifiCoverageVisible: urlConfig.initialWifiCoverageVisible,
      initialShowAnnotations: urlConfig.initialShowAnnotations,
      syncMode: urlConfig.syncMode,
      sandboxMode: urlConfig.sandboxMode,
      ackTimeoutMs: 5000,
    });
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
  const userToggledSmartPanelRef = useRef(false);
  const userToggledWifiRef = useRef(false);
  const [smartCollapsed, setSmartCollapsed] = useState(() =>
    shouldCollapseSmartPanelByDefault({
      embedMode: urlConfig.embedMode,
      shareMode: urlConfig.shareMode,
      hudMode: urlConfig.hudMode,
    })
  );
  const [isMorphing, setIsMorphing] = useState(false);
  const [heroInBlueprintOrMorph, setHeroInBlueprintOrMorph] = useState<boolean>(
    () => urlConfig.embedMode === 'hero' && urlConfig.initialViewDimension === '2d'
  );
  const heroInBlueprintOrMorphRef = useRef(heroInBlueprintOrMorph);
  heroInBlueprintOrMorphRef.current = heroInBlueprintOrMorph;
  const lastSmartPanelToggleSeqRef = useRef(0);
  const lastNotifiedSmartPanelOpenRef = useRef<boolean | null>(null);
  const [viewDimension, setViewDimension] = useState<ViewDimensionMode>(urlConfig.initialViewDimension);
  const [morphSeq, setMorphSeq] = useState(0);
  const [morphDurationSec, setMorphDurationSec] = useState<number | undefined>(undefined);
  const exportRenderRef = useRef<(() => void) | null>(null);
  const captureSnapshotRef = useRef<((maxWidth?: number) => SnapshotCaptureResult | null) | null>(null);
  const [heroScrubEnabled, setHeroScrubEnabled] = useState<boolean>(() => urlConfig.embedMode === 'hero' && urlConfig.initialViewDimension === '2d');
  const heroScrubEnabledRef = useRef(heroScrubEnabled);
  heroScrubEnabledRef.current = heroScrubEnabled;
  const heroProgressRef = useRef<number | null>(urlConfig.embedMode === 'hero' && urlConfig.initialViewDimension === '2d' ? 0 : null);
  const heroWakeRef = useRef<(() => void) | null>(null);
  const directorCameraSetterRef = useRef<((pose: NormalizedDirectorCameraPose | null) => void) | null>(null);
  const pendingDirectorPoseRef = useRef<NormalizedDirectorCameraPose | null | undefined>(undefined);
  const firstPersonTourHandlerRef = useRef<((cmd: FirstPersonTourControlPayload) => void) | null>(null);
  const pendingFirstPersonCmdRef = useRef<FirstPersonTourControlPayload | null>(null);
  const autoTourStartedRef = useRef(false);
  const [glbReadyForAutoTour, setGlbReadyForAutoTour] = useState(false);
  const lastTourReqSeqRef = useRef(0);
  const [tourHud, setTourHud] = useState<FirstPersonTourHudSnapshot | null>(null);
  const tourPreSnapshotRef = useRef<{
    wallMode: WallDisplayMode;
    translucentMode: boolean;
    theme: StudioTheme;
    solarHour: number;
    weather: WeatherType;
    wifiCoverageVisible: boolean;
    showAnnotations: boolean;
    mepHighlight: boolean;
    viewDimension: ViewDimensionMode;
    smartCollapsed: boolean;
    smartState: SmartHomeState;
    heroScrubEnabled: boolean;
    heroProgress: number | null;
  } | null>(null);
  const carSequenceTimerRef = useRef<number | null>(null);
  const lastViewModeReqSeqRef = useRef(0);
  const lastSnapshotReqSeqRef = useRef(0);
  const lastFocusedRoomIdRef = useRef<string | 'all'>('all');
  const wasAwaitingHostPlanRef = useRef<boolean>(urlConfig.awaitHostProject);
  const [introCurtainVisible, setIntroCurtainVisible] = useState<boolean>(() => urlConfig.awaitHostProject);
  const [introCurtainMounted, setIntroCurtainMounted] = useState<boolean>(() => urlConfig.awaitHostProject);

  // 预取面板与（按需）HUD 分包：hero 与 hud=frameless 绝不拉取旧版带框 HudOverlay
  useEffect(() => {
    if (!urlConfig.initialAssetLab && !urlConfig.awaitHostProject && !urlConfig.hideAllUi) {
      void import('./viewer/SmartControlPanel');
      if (urlConfig.embedMode !== 'hero' && urlConfig.hudMode !== 'frameless') {
        void import('./viewer/HudOverlay');
      }
    }
  }, [urlConfig]);

  const clearCarSequenceTimer = useCallback(() => {
    if (carSequenceTimerRef.current !== null) {
      window.clearTimeout(carSequenceTimerRef.current);
      carSequenceTimerRef.current = null;
    }
  }, []);

  const handleIntroCurtainChange = useCallback((visible: boolean) => {
    if (visible) { setIntroCurtainMounted(true); setIntroCurtainVisible(true); }
    else setIntroCurtainVisible(false);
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

  const dispatchTourControl = useCallback((cmd: FirstPersonTourControlPayload) => {
    if (firstPersonTourHandlerRef.current) {
      pendingFirstPersonCmdRef.current = null;
      firstPersonTourHandlerRef.current(cmd);
    } else {
      pendingFirstPersonCmdRef.current = cmd;
    }
  }, []);

  const handleRegisterFirstPersonTour = useCallback(
    (handler: ((cmd: FirstPersonTourControlPayload) => void) | null) => {
      firstPersonTourHandlerRef.current = handler;
      if (handler && pendingFirstPersonCmdRef.current) {
        const queued = pendingFirstPersonCmdRef.current;
        pendingFirstPersonCmdRef.current = null;
        handler(queued);
      }
    },
    [],
  );

  const handleFirstPersonTourModeChange = useCallback(
    (active: boolean) => {
      if (active) {
        const curSnap = engine.getSnapshot();
        tourPreSnapshotRef.current = {
          wallMode,
          translucentMode: curSnap.translucentMode,
          theme: curSnap.theme,
          solarHour: curSnap.solarHour,
          weather: curSnap.weather,
          wifiCoverageVisible: curSnap.wifiCoverageVisible,
          showAnnotations,
          mepHighlight,
          viewDimension,
          smartCollapsed,
          smartState: curSnap.smartState,
          heroScrubEnabled: heroScrubEnabledRef.current,
          heroProgress: heroProgressRef.current,
        };
        clearSelectionState();
        setSmartCollapsed(true);
        setWallMode('full');
        setMepHighlight(false);
        setShowAnnotations(false);
        if (!heroScrubEnabledRef.current) {
          setViewDimension('3d');
        }
        if (heroInBlueprintOrMorphRef.current) {
          heroInBlueprintOrMorphRef.current = false;
          setHeroInBlueprintOrMorph(false);
        }
        engine.applyStudioOptions({
          theme: 'night',
          solarHour: 21.3,
          weather: 'clear',
          translucent: false,
          wifi: false,
          showAnnotations: false,
        });
      } else {
        const saved = tourPreSnapshotRef.current;
        tourPreSnapshotRef.current = null;
        setTourHud(null);
        if (saved) {
          setWallMode(saved.wallMode);
          setMepHighlight(saved.mepHighlight);
          setShowAnnotations(saved.showAnnotations);
          if (!saved.heroScrubEnabled) {
            setViewDimension(saved.viewDimension);
          }
          setSmartCollapsed(saved.smartCollapsed);
          if (saved.heroScrubEnabled && saved.heroProgress !== null) {
            heroProgressRef.current = saved.heroProgress;
            const inBp = saved.heroProgress < 0.985;
            heroInBlueprintOrMorphRef.current = inBp;
            setHeroInBlueprintOrMorph(inBp);
          }
          engine.applyStudioOptions({
            theme: saved.theme,
            solarHour: saved.solarHour,
            weather: saved.weather,
            translucent: saved.translucentMode,
            wifi: saved.wifiCoverageVisible,
            showAnnotations: saved.showAnnotations,
          });
          engine.restoreSmartStateSnapshot(saved.smartState);
        }
      }
    },
    [engine, wallMode, showAnnotations, mepHighlight, viewDimension, smartCollapsed, clearSelectionState],
  );

  const handleFirstPersonTourHudChange = useCallback(
    (hud: FirstPersonTourHudSnapshot) => {
      setTourHud(hud.active ? hud : null);
      engine.notifyFirstPersonTourState({
        active: hud.active,
        status: hud.status,
        actIndex: hud.actIndex,
        actTitle: hud.actTitle,
        actSubtitle: hud.actSubtitle,
        elapsedSec: hud.elapsedSec,
        durationSec: hud.durationSec,
      });
    },
    [engine],
  );

  const handleFirstPersonTourActTrigger = useCallback(
    (actKey: FirstPersonTourSmartCueKey) => {
      const cur = engine.getSnapshot();
      const cmds = buildTourActCommands(actKey, cur.compiled, cur.smartState);
      engine.applyLocalTourCommands(cmds);
    },
    [engine],
  );

  // 快捷键 T 平滑切换 2D ⇄ 3D；Esc 收起已展开的智控面板
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.key === 'Escape') {
        setSmartCollapsed((prev) => {
          if (prev) return prev;
          userToggledSmartPanelRef.current = true;
          return true;
        });
        return;
      }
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

    if (urlConfig.wsUrl) engine.connectTransport(new WebSocketTransport({ url: urlConfig.wsUrl }));
    else if (urlConfig.embed && (EMBED_MODES.has(urlConfig.embed) || urlConfig.embed === 'iframe' || urlConfig.embed === 'postmessage')) {
      engine.connectTransport(new PostMessageTransport({ targetOrigin: urlConfig.originParam || '*', allowedOrigins: urlConfig.originParam ? [urlConfig.originParam] : undefined }));
    } else engine.connectTransport(new MockLocalTransport({ autoAckDelayMs: 160 }));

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
      setCinemaCamera: (preset: CinemaCameraPresetId) => { clearSelectionState(); engine.setCinemaCameraPreset(preset); },
      setViewportActive: (active: boolean) => engine.setViewportActive(active),
      setCameraPose: (opts: DirectorCameraPoseInput | null) => {
        const normalized = opts === null ? null : normalizeDirectorCameraPose(opts);
        if (opts !== null && !normalized) return;
        if (directorCameraSetterRef.current) { pendingDirectorPoseRef.current = undefined; directorCameraSetterRef.current(normalized); }
        else pendingDirectorPoseRef.current = normalized;
      },
      getSceneBounds: () => { const cur = engine.getSnapshot(); return computeSceneBounds(cur.compiled, { smartState: cur.smartState }); },
      setStudioOptions: (opts: StudioOptionsPatch) => {
        const norm = normalizeStudioOptionsPatch(opts);
        engine.applyStudioOptions(norm);
        if (norm.wallMode !== undefined) setWallMode(norm.wallMode);
        if (norm.showAnnotations !== undefined) setShowAnnotations(norm.showAnnotations);
      },
      triggerCarScript: (scriptId: CarScriptId) => { clearCarSequenceTimer(); return engine.executeCarScript(scriptId); },
      startFirstPersonTour: () => dispatchTourControl({ action: 'start' }),
      stopFirstPersonTour: () => dispatchTourControl({ action: 'stop' }),
      pauseFirstPersonTour: () => dispatchTourControl({ action: 'pause' }),
      resumeFirstPersonTour: () => dispatchTourControl({ action: 'resume' }),
      jumpFirstPersonTourAct: (actIndex: number) => dispatchTourControl({ action: 'jump', actIndex }),
      seekFirstPersonTour: (timeSec: number) => dispatchTourControl({ action: 'seek', timeSec }),
      setFirstPersonMode: (mode: FirstPersonTourMode) => dispatchTourControl({ action: 'set_mode', mode }),
      jumpFirstPersonRoom: (roomId: FirstPersonRoomJumpId) => dispatchTourControl({ action: 'jump_room', roomId }),
    };

    return () => { unsubscribe(); engine.disconnectTransport(); delete window.__EEVEE_3D__; };
  }, [engine, urlConfig, clearSelectionState, clearCarSequenceTimer, dispatchTourControl]);

  useEffect(() => engine.subscribeHeroProgress((p) => {
    heroProgressRef.current = p;
    if (!heroScrubEnabledRef.current) setHeroScrubEnabled(true);
    const inBlueprintOrMorph = p < 0.985;
    if (inBlueprintOrMorph !== heroInBlueprintOrMorphRef.current) {
      heroInBlueprintOrMorphRef.current = inBlueprintOrMorph;
      setHeroInBlueprintOrMorph(inBlueprintOrMorph);
    }
    heroWakeRef.current?.();
  }), [engine]);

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
      if (prev === '3d' && req.viewMode === '3d' && req.animate && !(justLeftStandby && urlConfig.autoPlayMorph)) setMorphSeq((v) => v + 1);
      return req.viewMode;
    });
  }, [snapshot.viewModeRequest, snapshot.plan.meta.id, clearSelectionState, urlConfig.autoPlayMorph]);

  useEffect(() => {
    const req = snapshot.firstPersonTourRequest;
    if (!req || req.seq === lastTourReqSeqRef.current) return;
    lastTourReqSeqRef.current = req.seq;
    dispatchTourControl({
      action: req.action,
      actIndex: req.actIndex,
      timeSec: req.timeSec,
    });
  }, [snapshot.firstPersonTourRequest, dispatchTourControl]);

  useEffect(() => {
    const req = snapshot.snapshotRequest;
    if (!req || req.seq === lastSnapshotReqSeqRef.current) return;
    lastSnapshotReqSeqRef.current = req.seq;
    const captured = captureSnapshotRef.current?.(req.maxWidth);
    engine.emitSnapshotResult(
      captured
        ? { requestId: req.requestId, ok: true, dataUrl: captured.dataUrl, width: captured.width, height: captured.height }
        : { requestId: req.requestId, ok: false, error: '3D 视口尚未就绪，无法抓取渲染图' },
    );
  }, [snapshot.snapshotRequest, engine]);

  useEffect(() => {
    const ids = snapshot.highlightedPointIds;
    if (!ids.length) return;
    const firstMeta = snapshot.eeveePointMetaByPointId[ids[0]];
    if (!firstMeta) return;
    setShowcaseSource(null);
    const found = firstMeta.itemId ? snapshot.compiled.resolvedItems.find((i) => i.spec.id === firstMeta.itemId) : undefined;
    if (found) {
      const matchedCam = found.asset.id === 'smart_camera' ? snapshot.smartState.security.cameras.find((c) => c.itemId === found.spec.id) : undefined;
      setSelectedSmartDevice(matchedCam ? { kind: 'camera', entityId: matchedCam.id, itemId: found.spec.id } : null);
      setSelectedItem(matchedCam ? null : found);
    }
    if (snapshot.highlightedPointFocus) {
      setFocusPointMm(found ? buildItemFocusTargetMm(found, snapshot.compiled) : { x: firstMeta.xMm, y: 1200, z: firstMeta.yMm, closeUp: true });
    }
  }, [snapshot.highlightSeq, snapshot.highlightedPointIds, snapshot.highlightedPointFocus, snapshot.eeveePointMetaByPointId, snapshot.compiled, snapshot.smartState.security.cameras]);

  useEffect(() => { setItemColorOverrides(snapshot.shellItemColorOverrides); }, [snapshot.shellItemColorOverrides]);

  const effectiveEmbedMode: EeveeEmbedMode = snapshot.embedModeOverride ?? urlConfig.embedMode;
  const effectiveHudMode: HudChromeMode = snapshot.hudModeOverride ?? urlConfig.hudMode;
  const effectiveShareMode: ShareViewMode = useMemo(() => {
    if (snapshot.embedModeOverride === null) return urlConfig.shareMode;
    return resolveShareViewMode(new URLSearchParams(urlConfig.rawSearch), effectiveEmbedMode);
  }, [snapshot.embedModeOverride, urlConfig.shareMode, urlConfig.rawSearch, effectiveEmbedMode]);
  const isReadOnlyShare = effectiveShareMode === 'view';
  const effectiveSyncMode: EngineSyncMode = useMemo(
    () =>
      resolveEngineSyncMode({
        syncParam: urlConfig.syncParam,
        embedMode: effectiveEmbedMode,
        wsUrl: urlConfig.wsUrl,
        shareMode: effectiveShareMode,
      }),
    [urlConfig.syncParam, effectiveEmbedMode, urlConfig.wsUrl, effectiveShareMode]
  );
  const effectiveSandboxMode = useMemo(
    () =>
      isSandboxZeroWritebackMode({
        embedMode: effectiveEmbedMode,
        shareMode: effectiveShareMode,
        wsUrl: urlConfig.wsUrl,
      }),
    [effectiveEmbedMode, effectiveShareMode, urlConfig.wsUrl]
  );

  // 宿主动态切换 embedMode（如 eevee:init_from_project 下发 share/design/live）时同步策略
  useEffect(() => {
    engine.setSyncMode(effectiveSyncMode);
    engine.setSandboxMode(effectiveSandboxMode);
    if (
      !userToggledWifiRef.current &&
      shouldHideWifiCoverageByDefault({ embedMode: effectiveEmbedMode, shareMode: effectiveShareMode })
    ) {
      engine.setWifiCoverageVisible(false);
    }
    if (!userToggledSmartPanelRef.current) {
      setSmartCollapsed(
        shouldCollapseSmartPanelByDefault({
          embedMode: effectiveEmbedMode,
          shareMode: effectiveShareMode,
          hudMode: effectiveHudMode,
        })
      );
    }
  }, [engine, effectiveSyncMode, effectiveSandboxMode, effectiveEmbedMode, effectiveShareMode, effectiveHudMode]);

  // 宿主 postMessage 触发全屋智控面板展开/收起（eevee:set_smart_panel_open / eevee:toggle_smart_panel）
  useEffect(() => {
    const req = snapshot.smartPanelToggleRequest;
    if (!req || req.seq === lastSmartPanelToggleSeqRef.current) return;
    lastSmartPanelToggleSeqRef.current = req.seq;
    userToggledSmartPanelRef.current = true;
    setSmartCollapsed((prev) => {
      const nextCollapsed = req.collapsed !== undefined ? req.collapsed : !prev;
      if (!nextCollapsed) {
        setShowcaseSource(null);
      }
      return nextCollapsed;
    });
  }, [snapshot.smartPanelToggleRequest]);

  // 窄屏自动收起全屋智控面板（hero/frameless 为 < 1024px，其余为 <= 768px；用户手动操作后尊重用户意图）
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      if (userToggledSmartPanelRef.current) return;
      const shouldCollapse =
        effectiveEmbedMode === 'hero' || effectiveHudMode === 'frameless'
          ? window.innerWidth < HERO_PANEL_EXPAND_BREAKPOINT_PX
          : window.innerWidth <= MOBILE_PANEL_COLLAPSE_BREAKPOINT_PX;
      if (shouldCollapse) {
        setSmartCollapsed(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [effectiveEmbedMode, effectiveHudMode]);

  const isHeroEmbed = effectiveEmbedMode === 'hero';
  const isAwaitingHostPlan = isClientStandbyPlanId(snapshot.plan.meta.id);
  const shouldWarmupClientMorph = effectiveEmbedMode === 'design' || effectiveEmbedMode === 'share';
  const pendingViewModeReq = snapshot.viewModeRequest && snapshot.viewModeRequest.seq !== lastViewModeReqSeqRef.current ? snapshot.viewModeRequest : null;
  const effectiveViewDimension: ViewDimensionMode = pendingViewModeReq ? pendingViewModeReq.viewMode : viewDimension;
  const showBootCurtain = isAwaitingHostPlan || introCurtainVisible;
  const mountBootCurtain = isAwaitingHostPlan || introCurtainMounted;
  const selectedEeveePoint = selectedItem
    ? (snapshot.eeveePointMetaByItemId[selectedItem.spec.id] ?? null)
    : selectedSmartDevice?.itemId ? (snapshot.eeveePointMetaByItemId[selectedSmartDevice.itemId] ?? null) : null;

  const {
    plan: activePlan, compiled, smartState, theme, weather, solarHour, translucentMode,
    wifiCoverageVisible, activeRoomId, cameraPreset, cameraRequestSeq, cinemaCameraPreset,
    cinemaCameraRequestSeq, viewportActive, pendingCount, lastCommandNotice, quoteContext,
  } = snapshot;

  const dispatchIfAllowed = useCallback((cmd: EeveeDeviceCommand) => {
    if (!isReadOnlyShare) engine.dispatchUserIntent(cmd);
  }, [engine, isReadOnlyShare]);

  useEffect(() => clearCarSequenceTimer, [clearCarSequenceTimer, activePlan.meta.id]);

  const handleChangeGarageDoor = useCallback((doorId: string, openPercent: number) => {
    clearCarSequenceTimer();
    dispatchIfAllowed({ type: 'garage_door', id: doorId, openPercent });
  }, [clearCarSequenceTimer, dispatchIfAllowed]);

  const handleToggleEvCharger = useCallback((chargerId: string, powerKw = 11) => {
    const cur = smartState.evChargers.find((c) => c.id === chargerId);
    if (!cur) return;
    const next = !cur.charging;
    dispatchIfAllowed({ type: 'ev_charger', id: chargerId, charging: next, powerKw: next ? powerKw : 0 });
  }, [smartState.evChargers, dispatchIfAllowed]);

  const emitHeroToggle = (category: NotifyPayload['category'], entityId: string, label: string, actionText: string, active: boolean, cmd?: EeveeDeviceCommand) => {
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
      return idx < 0 ? [spec, ...prev] : prev.map((p, i) => (i === idx ? spec : p));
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
      if (curApp && HERO_APPLIANCE_ASSETS.has(aid)) {
        const nextOn = !curApp.on;
        const [cat, onTxt, offTxt] = heroApplianceCopy(aid, curApp.name);
        emitHeroToggle(cat, curApp.id, curApp.name, nextOn ? onTxt : offTxt, nextOn, {
          type: 'appliance', id: curApp.id, on: nextOn, ...(HERO_MODE_APPLIANCES.has(aid) ? { mode: nextOn ? 'boost' : 'quiet' } : {}),
        });
        return;
      }
      if (aid === 'tv_wall') {
        const tv = smartState.tvs.find((t) => t.itemId === item.spec.id) ?? smartState.tvs.find((t) => t.roomId === item.spec.roomId) ?? smartState.tvs[0];
        if (tv) { emitHeroToggle('tv', tv.id, tv.name, !tv.on ? `${tv.name}已开机 · 智慧屏画面与背景溢彩点亮` : `${tv.name}已息屏待机`, !tv.on, { type: 'tv', id: tv.id, on: !tv.on }); return; }
      }
      if (aid === 'light_strip_bar') {
        const s = findLightStripStateForItem(item, smartState.lightStrips);
        if (s) { emitHeroToggle('switch_panel', s.id, s.name, `${s.name}${!s.on ? '已点亮' : '已关闭'}`, !s.on, { type: 'light_strip', id: s.id, on: !s.on }); return; }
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
        const ac = smartState.acs.find((a) => a.itemId === item.spec.id) ?? smartState.acs.find((a) => a.roomId === item.spec.roomId) ?? smartState.acs[0];
        if (ac) { emitHeroToggle('ac', ac.id, ac.name, !ac.on ? `${ac.name}已开启 · ${ac.mode === 'heat' ? '制热暖流' : '制冷气流'} ${ac.targetTemp}°C` : `${ac.name}已关闭`, !ac.on, { type: 'ac', id: ac.id, on: !ac.on }); return; }
      }
      if (aid === 'ev_charger_wallbox') {
        const ch = smartState.evChargers.find((c) => c.itemId === item.spec.id);
        if (ch && !isReadOnlyShare) { handleToggleEvCharger(ch.id, ch.ratedKw || 11); emitHeroToggle('ev_charger', ch.id, ch.name, !ch.charging ? `${ch.name}开始 ${ch.ratedKw || 11}kW 充电` : `${ch.name}已停止充电`, !ch.charging); }
        return;
      }
      if (aid === 'car_sedan') {
        const veh = smartState.vehicles.find((v) => v.itemId === item.spec.id);
        const ch = veh ? smartState.evChargers.find((c) => c.bayIndex === veh.bayIndex) : undefined;
        if (veh) emitHeroToggle('vehicle', veh.id, veh.name, ch?.charging ? `${veh.name} · 正在 ${ch.powerKw || ch.ratedKw || 11}kW 充电中` : `${veh.name} · 已在车位 0${veh.bayIndex} 停稳就绪`, Boolean(ch?.charging || veh.headlightsOn || veh.cabinPrecondition !== 'off'));
        return;
      }
      if (aid === 'smart_camera') {
        const cam = smartState.security.cameras.find((c) => c.itemId === item.spec.id) ?? smartState.security.cameras.find((c) => c.roomId === item.spec.roomId) ?? smartState.security.cameras[0];
        if (cam) emitHeroToggle('lock_door_window', cam.id, cam.name, !cam.on ? `${cam.name}已开启扇形巡检扫描` : `${cam.name}已切至隐私休眠`, !cam.on, { type: 'security.camera', id: cam.id, on: !cam.on });
        return;
      }
      if (aid === 'smart_speaker') {
        const label = item.spec.label ?? item.asset.nameZh;
        emitHeroToggle('switch_panel', item.spec.id, label, `${label}已唤醒 · 音乐律动与全屋语音中枢在线`, true);
        return;
      }
    }

    const canonicalId = getCanonicalLightStripItemId(item.spec);
    const canonicalItem = canonicalId !== item.spec.id ? (compiled.resolvedItems.find((i) => i.spec.id === canonicalId) ?? item) : item;
    const matchedCam = canonicalItem.asset.id === 'smart_camera' ? smartState.security.cameras.find((c) => c.itemId === canonicalItem.spec.id) : undefined;
    setSelectedSmartDevice(matchedCam ? { kind: 'camera', entityId: matchedCam.id, itemId: canonicalItem.spec.id } : null);
    setSelectedItem(matchedCam ? null : canonicalItem);
    setFocusPointMm(buildItemFocusTargetMm(canonicalItem, compiled));
    engine.notifyItemSelected(canonicalItem.spec.id, canonicalItem.asset.id, canonicalItem.spec.roomId ?? null);
  };

  const handleSelectSmartDevice = (device: SelectedSmartDevice | null) => {
    if (device && isHeroEmbed) {
      const snap = resolveDeviceShowcaseSnapshot({ source: 'smart_device', device }, compiled, smartState, { readOnly: isReadOnlyShare });
      if (snap?.togglePlan) {
        for (const cmd of snap.togglePlan.commands) {
          if (cmd.type === 'garage_door') handleChangeGarageDoor(cmd.id, cmd.openPercent);
          else dispatchIfAllowed(cmd);
        }
        engine.notifyDeviceToggled(snap.togglePlan.notification);
        return;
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

  // 挂载即暴露初始只读 window.__EEVEE_FP_TOUR_STATE__，供 4080 录制脚本从 t=0 精准轮询
  useEffect(() => {
    publishGlobalFirstPersonTourState({
      active: false,
      actIndex: 0,
      progress: 0,
      done: false,
      elapsedSec: 0,
      durationSec: 32,
      status: 'idle',
      mode: 'story',
      fpClean: urlConfig.fpClean,
    });
  }, [urlConfig.fpClean]);

  // ?autoTour=1 纯享录片模式：场景与 GLB 预热就绪后自动切入夜晚 21:18 第 1→6 幕平滑播放并定格
  useEffect(() => {
    if (!urlConfig.autoTour || autoTourStartedRef.current) return;
    const triggerStart = () => {
      if (autoTourStartedRef.current) return;
      autoTourStartedRef.current = true;
      dispatchTourControl({ action: 'start' });
    };
    const delayMs = glbReadyForAutoTour ? 320 : 1200;
    const timer = window.setTimeout(triggerStart, delayMs);
    return () => window.clearTimeout(timer);
  }, [urlConfig.autoTour, glbReadyForAutoTour, dispatchTourControl]);

  const handleLoadingProgress = useCallback(
    (progress: GlbLoadingProgressSnapshot) => {
      engine.emitLoadingProgress(progress);
      if (progress.percent >= 100) {
        setGlbReadyForAutoTour(true);
      }
    },
    [engine],
  );
  const handleRegisterHeroWake = useCallback((wakeFn: (() => void) | null) => { heroWakeRef.current = wakeFn; }, []);
  const handleRegisterExportPng = useCallback((fn: (() => void) | null) => { exportRenderRef.current = fn; }, []);
  const handleRegisterCaptureSnapshot = useCallback((fn: ((maxWidth?: number) => SnapshotCaptureResult | null) | null) => { captureSnapshotRef.current = fn; }, []);
  const handleSelectRoom = useCallback((id: string | 'all') => engine.selectRoom(id), [engine]);
  const handleHeroWheel = useCallback((deltaY: number) => engine.notifyHeroWheel(deltaY), [engine]);
  const handleGarageDoorPhysicalOpen = useCallback((openingId: string, openPercent: number) => engine.reportGarageDoorPhysicalOpenPercent(openingId, openPercent), [engine]);
  const handleVehicleDoorwayStatuses = useCallback((statuses: Parameters<FloorPlanStudioEngine['reportVehicleDoorwayStatuses']>[0]) => engine.reportVehicleDoorwayStatuses(statuses), [engine]);
  const handleRegisterDirectorCamera = useCallback((setter: ((pose: NormalizedDirectorCameraPose | null) => void) | null) => {
    directorCameraSetterRef.current = setter;
    if (setter && pendingDirectorPoseRef.current !== undefined) {
      const queued = pendingDirectorPoseRef.current;
      pendingDirectorPoseRef.current = undefined;
      setter(queued);
    }
  }, []);

  const handleChangeLightingDesignMode = (nextMode: LightingDesignMode) => {
    dispatchIfAllowed({ type: 'lighting_design', mode: nextMode });
    if (nextMode === 'no_main_light' && selectedItem && (selectedItem.asset.id === 'ceiling_light' || selectedItem.asset.id === 'pendant_light')) handleSelectItem(null);
    if (nextMode === 'main_light' && selectedSmartDevice?.kind === 'no_main_light') handleSelectSmartDevice(null);
  };
  const handleChangeAcDesignMode = (nextMode: AcDesignMode) => {
    dispatchIfAllowed({ type: 'ac_design', mode: nextMode });
    if (nextMode === 'central' && selectedItem?.asset.id === 'ac_wall_indoor') {
      const ac = smartState.acs.find((a) => a.roomId === selectedItem.spec.roomId);
      handleSelectItem(null);
      if (ac) handleSelectSmartDevice({ kind: 'ac_unit', entityId: ac.roomId });
    } else if (nextMode === 'wall_split' && selectedSmartDevice?.kind === 'ac_unit') {
      const splitItem = compiled.resolvedItems.find((it) => it.asset.id === 'ac_wall_indoor' && it.spec.roomId === selectedSmartDevice.entityId);
      if (splitItem) { handleSelectSmartDevice(null); handleSelectItem(splitItem); }
    }
  };

  const handleToggleLightStrip = (id: string) => { const cur = smartState.lightStrips.find((s) => s.id === id); if (cur) dispatchIfAllowed({ type: 'light_strip', id, on: !cur.on, brightness: !cur.on && cur.brightness < 15 ? 72 : undefined }); };
  const handleChangeLightStrip = (id: string, patch: { brightness?: number; kelvin?: number }) => dispatchIfAllowed({ type: 'light_strip', id, ...patch, on: patch.brightness !== undefined ? patch.brightness > 0 : undefined });
  const handleToggleBaseboard = () => { const next = !smartState.baseboardStrip.on; dispatchIfAllowed({ type: 'baseboard', on: next, brightness: next && smartState.baseboardStrip.brightness < 15 ? 80 : undefined }); };
  const handleChangeBaseboardBrightness = (brightness: number) => dispatchIfAllowed({ type: 'baseboard', on: brightness > 0, brightness });
  const handleToggleAllLights = (on: boolean) => { for (const l of smartState.lights) dispatchIfAllowed({ type: 'light', id: l.id, on, brightness: on && l.brightness < 20 ? 82 : undefined }); };
  const handleToggleLight = (id: string) => { const cur = smartState.lights.find((l) => l.id === id); if (cur) dispatchIfAllowed({ type: 'light', id, on: !cur.on, brightness: !cur.on && cur.brightness < 15 ? 80 : undefined }); };
  const handleChangeLight = (id: string, patch: { brightness?: number; kelvin?: number }) => dispatchIfAllowed({ type: 'light', id, ...patch, on: patch.brightness !== undefined ? patch.brightness > 0 : undefined });
  const handleChangeCurtain = (id: string, openPercent: number) => dispatchIfAllowed({ type: 'curtain', id, openPercent });
  const handleToggleAllCurtains = (openPercent: number) => { for (const c of smartState.curtains) dispatchIfAllowed({ type: 'curtain', id: c.id, openPercent }); };
  const handleToggleAc = (id: string) => { const cur = smartState.acs.find((a) => a.id === id); if (cur) dispatchIfAllowed({ type: 'ac', id, on: !cur.on }); };
  const handleChangeAc = (id: string, patch: { targetTemp?: number; mode?: AcMode }) => dispatchIfAllowed({ type: 'ac', id, mode: patch.mode, targetTemp: patch.targetTemp !== undefined ? clamp(patch.targetTemp, 16, 30) : undefined });
  const handleToggleFloorHeating = (id: string) => { const cur = smartState.floorHeating.find((f) => f.id === id); if (cur) dispatchIfAllowed({ type: 'floor_heating', id, on: !cur.on }); };
  const handleChangeFloorHeatingTemp = (id: string, targetTemp: number) => dispatchIfAllowed({ type: 'floor_heating', id, targetTemp: Math.round(clamp(targetTemp, 16, 30)) });
  const handleToggleFloorHeatingPipeVisible = (visible: boolean) => dispatchIfAllowed({ type: 'floor_heating_xray', visible });
  const handleToggleTv = (id: string) => { const cur = smartState.tvs.find((t) => t.id === id); if (cur) dispatchIfAllowed({ type: 'tv', id, on: !cur.on }); };
  const handleToggleLock = (id: string) => { const cur = smartState.security.locks.find((l) => l.id === id); if (cur) dispatchIfAllowed({ type: 'security.lock', id, locked: !cur.locked }); };
  const handleToggleContact = (id: string) => { const cur = smartState.security.contacts.find((c) => c.id === id); if (cur) dispatchIfAllowed({ type: 'security.contact', id, open: !cur.open }); };
  const handleToggleCamera = (id: string) => { const cur = smartState.security.cameras.find((c) => c.id === id); if (cur) dispatchIfAllowed({ type: 'security.camera', id, on: !cur.on }); };
  const handleToggleHazardAlert = (hazardId?: string) => {
    const target = hazardId ? smartState.security.hazards.find((h) => h.id === hazardId) : (smartState.security.hazards.find((h) => h.kind === 'water_leak') ?? smartState.security.hazards[0]);
    if (!target) return;
    const next = !target.triggered;
    dispatchIfAllowed({ type: 'security.hazard', id: target.id, triggered: next });
    if (next && !isReadOnlyShare) {
      const rm = compiled.roomMetrics.find((r) => r.id === target.roomId);
      if (rm) setFocusPointMm({ x: rm.centroidMm[0], y: 400, z: rm.centroidMm[1] });
    }
  };
  const handleClearAlert = () => {
    for (const c of smartState.security.contacts) if (c.open) dispatchIfAllowed({ type: 'security.contact', id: c.id, open: false });
    for (const h of smartState.security.hazards) if (h.triggered) dispatchIfAllowed({ type: 'security.hazard', id: h.id, triggered: false });
  };

  const handleViewportManualSelectItem = (item: ResolvedItem | null) => {
    if (!item) setShowcaseSource(null);
    else {
      const canonicalId = getCanonicalLightStripItemId(item.spec);
      const matchedCam = item.asset.id === 'smart_camera' ? smartState.security.cameras.find((c) => c.itemId === item.spec.id) : undefined;
      setShowcaseSource(matchedCam ? { source: 'smart_device', device: { kind: 'camera', entityId: matchedCam.id, itemId: item.spec.id } } : { source: 'item', itemId: canonicalId });
    }
    handleSelectItem(item);
  };
  const handleViewportManualSelectSmartDevice = (device: SelectedSmartDevice | null) => {
    if (device) setShowcaseSource({ source: 'smart_device', device });
    handleSelectSmartDevice(device);
  };

  const showcaseSnapshot = useMemo(
    () =>
      showcaseSource
        ? resolveDeviceShowcaseSnapshot(showcaseSource, compiled, smartState, {
            readOnly: isReadOnlyShare,
            eeveePoint: selectedEeveePoint,
          })
        : null,
    [showcaseSource, compiled, smartState, isReadOnlyShare, selectedEeveePoint],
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

  const deviceControls: DirectDeviceControls | undefined = !isReadOnlyShare ? {
    onToggleLight: handleToggleLight, onChangeLight: handleChangeLight, onToggleLightStrip: handleToggleLightStrip,
    onChangeLightStrip: handleChangeLightStrip, onToggleBaseboard: handleToggleBaseboard,
    onChangeBaseboardBrightness: handleChangeBaseboardBrightness, onChangeLightingDesignMode: handleChangeLightingDesignMode,
    onChangeAcDesignMode: handleChangeAcDesignMode, onChangeCurtain: handleChangeCurtain, onToggleAc: handleToggleAc,
    onChangeAc: handleChangeAc, onToggleFloorHeating: handleToggleFloorHeating,
    onChangeFloorHeatingTemp: handleChangeFloorHeatingTemp, onToggleFloorHeatingPipeVisible: handleToggleFloorHeatingPipeVisible,
    onToggleTv: handleToggleTv, onToggleLock: handleToggleLock, onToggleCamera: handleToggleCamera,
    onToggleContact: handleToggleContact, onToggleHazardAlert: handleToggleHazardAlert,
  } : undefined;

  const isFirstPersonTourActive = Boolean(tourHud?.active);
  const suppressUiForFpClean = urlConfig.fpClean && (isFirstPersonTourActive || urlConfig.autoTour);
  const renderSmartPanel =
    !isFirstPersonTourActive &&
    !suppressUiForFpClean &&
    shouldRenderSmartControlPanel({
      embedMode: effectiveEmbedMode,
      awaitHostProject: isAwaitingHostPlan,
      hideAllUi: urlConfig.hideAllUi,
    });
  const renderLegacyHud =
    !isFirstPersonTourActive &&
    !suppressUiForFpClean &&
    shouldRenderLegacyHudOverlay({
      embedMode: effectiveEmbedMode,
      hudMode: effectiveHudMode,
      awaitHostProject: isAwaitingHostPlan,
      hideAllUi: urlConfig.hideAllUi,
    });
  const effectivePanelViewDimension: ViewDimensionMode =
    heroScrubEnabled ? (heroInBlueprintOrMorph ? '2d' : '3d') : effectiveViewDimension;
  const hideSmartPanelForTransition = shouldFadeHideSmartControlPanel({
    embedMode: effectiveEmbedMode,
    hudMode: effectiveHudMode,
    viewDimension: effectivePanelViewDimension,
    isMorphing,
    heroInBlueprintOrMorph,
  });
  const hideOwnSmartTrigger = shouldHideOwnSmartPanelTrigger({
    embedMode: effectiveEmbedMode,
    hudMode: effectiveHudMode,
  });
  const isSmartPanelOpen = renderSmartPanel && !smartCollapsed && !hideSmartPanelForTransition;

  // 进入 2D 蓝图、2D→3D 升维期间，或打开右下全息单品特写时自动收起智控面板，绝不遮挡
  useEffect(() => {
    if ((hideSmartPanelForTransition || Boolean(showcaseSource)) && !smartCollapsed) {
      setSmartCollapsed(true);
    }
  }, [hideSmartPanelForTransition, showcaseSource, smartCollapsed]);

  // 面板内部状态变化时向宿主回传 eevee:smart_panel_state，保证宿主右侧「智控」激活态 100% 同步
  useEffect(() => {
    if (lastNotifiedSmartPanelOpenRef.current === null) {
      lastNotifiedSmartPanelOpenRef.current = isSmartPanelOpen;
      return;
    }
    if (lastNotifiedSmartPanelOpenRef.current !== isSmartPanelOpen) {
      lastNotifiedSmartPanelOpenRef.current = isSmartPanelOpen;
      engine.notifySmartPanelState(isSmartPanelOpen);
    }
  }, [engine, isSmartPanelOpen]);

  const notifyPanelAction = (
    category: NotifyPayload['category'],
    entityId: string,
    label: string,
    actionText: string,
    active: boolean,
  ) => {
    if (!isReadOnlyShare) {
      engine.notifyDeviceToggled({ category, entityId, label, actionText, active });
    }
  };

  if (assetLabOpen) {
    return (
      <Suspense fallback={null}>
        <AssetFxLab onExitLab={() => { setAssetLabOpen(false); updateUrlMode(null); }} />
      </Suspense>
    );
  }

  return (
    <div className={`app-shell theme-${theme} weather-${weather}${effectiveEmbedMode === 'design' ? ' embed-design' : ''}${isHeroEmbed ? ' embed-hero' : ''}${effectiveHudMode === 'frameless' ? ' hud-frameless' : ''}`}>
      <FloorPlanViewport
        compiled={compiled} smartState={smartState} theme={theme} weather={weather} solarHour={solarHour}
        translucentMode={translucentMode} wallMode={wallMode} cameraPreset={cameraPreset} cameraTrigger={cameraRequestSeq}
        cinemaCameraPreset={cinemaCameraPreset} cinemaCameraTrigger={cinemaCameraRequestSeq} viewportActive={viewportActive}
        onLoadingProgress={handleLoadingProgress} showEdges={showEdges} showAnnotations={showAnnotations}
        mepHighlight={mepHighlight} showWifiCoverage={wifiCoverageVisible} qualityProfile={qualityProfile}
        layers={DEFAULT_VIEWPORT_LAYERS} selectedItemId={selectedItem?.spec.id ?? selectedSmartDevice?.itemId ?? null}
        selectedSmartDevice={selectedSmartDevice} itemColorOverrides={itemColorOverrides} focusPointMm={focusPointMm}
        onSelectItem={handleViewportManualSelectItem} onSelectSmartDevice={handleViewportManualSelectSmartDevice}
        onSelectRoom={handleSelectRoom} viewDimension={effectiveViewDimension}
        onViewDimensionChange={(nextDim) => { setMorphDurationSec(undefined); setViewDimension(nextDim); engine.notifyViewModeChanged(nextDim); }}
        morphTrigger={morphSeq} morphDurationSec={morphDurationSec} autoPlayMorph={urlConfig.autoPlayMorph}
        embedHero={isHeroEmbed} embedMode={effectiveEmbedMode} standby={isAwaitingHostPlan} warmupBeforeMorph={shouldWarmupClientMorph}
        onIntroCurtainChange={shouldWarmupClientMorph ? handleIntroCurtainChange : undefined}
        onMorphActiveChange={setIsMorphing}
        heroProgress={isHeroEmbed && heroScrubEnabled ? (snapshot.heroProgress ?? 0) : null}
        heroProgressRef={isHeroEmbed && heroScrubEnabled ? heroProgressRef : undefined}
        onRegisterHeroWake={isHeroEmbed ? handleRegisterHeroWake : undefined}
        onRegisterDirectorCamera={handleRegisterDirectorCamera}
        onHeroWheel={isHeroEmbed ? handleHeroWheel : undefined}
        onRegisterExportPng={handleRegisterExportPng}
        onRegisterCaptureSnapshot={handleRegisterCaptureSnapshot}
        onGarageDoorPhysicalOpenChange={handleGarageDoorPhysicalOpen}
        onVehicleDoorwayStatusesChange={handleVehicleDoorwayStatuses}
        onRegisterFirstPersonTour={handleRegisterFirstPersonTour}
        onFirstPersonTourHudChange={handleFirstPersonTourHudChange}
        onFirstPersonTourActTrigger={handleFirstPersonTourActTrigger}
        onFirstPersonTourModeChange={handleFirstPersonTourModeChange}
        fpClean={urlConfig.fpClean}
      />
      {mountBootCurtain && (
        <div className={`client-3d-boot-curtain${showBootCurtain ? ' is-visible' : ' is-hidden'}`} data-stage={isAwaitingHostPlan ? 'awaiting-project' : 'warming-up'} aria-live="polite">
          <div className="client-3d-boot-pill">
            <span className="client-3d-boot-dot" />
            <span className="client-3d-boot-text">{isAwaitingHostPlan ? '正在连接项目 3D 空间…' : '正在准备 3D 场景与模型…'}</span>
          </div>
        </div>
      )}
      {renderSmartPanel && (
        <Suspense fallback={null}>
          <SmartControlPanel
            compiled={compiled} smartState={smartState} theme={theme}
            hidden={hideSmartPanelForTransition} hideOwnTrigger={hideOwnSmartTrigger}
            activeRoomId={activeRoomId} onSelectRoom={handleSelectRoom}
            onApplyScene={(sceneId) => {
              dispatchIfAllowed({ type: 'scene', sceneId });
            }}
            wifiCoverageVisible={wifiCoverageVisible}
            onToggleWifiCoverage={() => {
              const next = !wifiCoverageVisible;
              userToggledWifiRef.current = true;
              engine.setWifiCoverageVisible(next);
              notifyPanelAction('network', 'wifi_coverage', 'Wi-Fi 7 覆盖', next ? 'Wi-Fi 7 信号覆盖已开启' : 'Wi-Fi 7 信号覆盖已隐藏', next);
            }}
            translucentMode={translucentMode}
            onToggleTranslucent={() => {
              const next = !translucentMode;
              engine.setTranslucentMode(next);
              notifyPanelAction('switch_panel', 'wall_translucent', '建筑墙体', next ? '已切换透明玻璃墙' : '已切换实体建筑墙', next);
            }}
            onToggleAppliance={(id) => {
              const cur = smartState.appliances.find((a) => a.id === id);
              if (!cur) return;
              const nextOn = !cur.on;
              dispatchIfAllowed({ type: 'appliance', id, on: nextOn });
              notifyPanelAction('purifier', id, cur.name, nextOn ? '已开启净化运转' : '已切至低噪待机', nextOn);
            }}
            onToggleLightStrip={(id) => {
              const cur = smartState.lightStrips.find((s) => s.id === id);
              handleToggleLightStrip(id);
              if (cur) notifyPanelAction('switch_panel', id, cur.name, !cur.on ? '已点亮' : '已关闭', !cur.on);
            }}
            onChangeLightStrip={handleChangeLightStrip}
            onToggleAllLights={(on) => {
              handleToggleAllLights(on);
              for (const s of smartState.lightStrips) dispatchIfAllowed({ type: 'light_strip', id: s.id, on, brightness: on && s.brightness < 20 ? 72 : undefined });
              notifyPanelAction('switch_panel', 'all_lights', '全屋灯光', on ? '全屋灯光已全开' : '全屋灯光已全关', on);
            }}
            onToggleLight={(id) => {
              const cur = smartState.lights.find((l) => l.id === id);
              handleToggleLight(id);
              if (cur) notifyPanelAction('switch_panel', id, cur.name, !cur.on ? '已点亮' : '已关闭', !cur.on);
            }}
            onChangeLight={handleChangeLight}
            onChangeCurtain={(id, openPercent) => {
              const cur = smartState.curtains.find((c) => c.id === id);
              handleChangeCurtain(id, openPercent);
              if (cur) notifyPanelAction('curtain', id, cur.name, openPercent > 0 ? '已开启' : '已闭合', openPercent > 0);
            }}
            onToggleAllCurtains={(openPercent) => {
              handleToggleAllCurtains(openPercent);
              notifyPanelAction('curtain', 'all_curtains', '全屋窗帘', openPercent > 0 ? '全屋窗帘已全开' : '全屋窗帘已全关', openPercent > 0);
            }}
            onToggleAc={(id) => {
              const cur = smartState.acs.find((a) => a.id === id);
              handleToggleAc(id);
              if (cur) notifyPanelAction('ac', id, cur.name, !cur.on ? `已开启 · ${cur.targetTemp}°C` : '已关闭', !cur.on);
            }}
            onChangeAc={(id, patch) => {
              const cur = smartState.acs.find((a) => a.id === id);
              handleChangeAc(id, patch);
              if (cur) notifyPanelAction('ac', id, cur.name, patch.targetTemp !== undefined ? `温度调至 ${patch.targetTemp}°C` : `切换${patch.mode === 'heat' ? '制热' : patch.mode === 'fan' ? '送风' : '制冷'}`, cur.on);
            }}
            onToggleFloorHeating={(id) => {
              const cur = smartState.floorHeating.find((f) => f.id === id);
              handleToggleFloorHeating(id);
              if (cur) notifyPanelAction('ac', id, cur.name, !cur.on ? `地暖已开启 · ${cur.targetTemp}°C` : '地暖已关闭', !cur.on);
            }}
            onChangeFloorHeatingTemp={handleChangeFloorHeatingTemp}
            onToggleAllFloorHeating={(on) => {
              dispatchIfAllowed({ type: 'floor_heating_all', on });
              notifyPanelAction('ac', 'all_floor_heating', '全屋地暖', on ? '全屋地暖已全开' : '全屋地暖已全关', on);
            }}
            onToggleTv={(id) => {
              const cur = smartState.tvs.find((t) => t.id === id);
              handleToggleTv(id);
              if (cur) notifyPanelAction('tv', id, cur.name, !cur.on ? '已开启' : '已待机', !cur.on);
            }}
            onSetArmMode={(armMode: SecurityArmMode) => {
              dispatchIfAllowed({ type: 'security.arm', armMode });
              notifyPanelAction('lock_door_window', 'security_arm', '全屋安防', armMode === 'disarmed' ? '已撤防' : armMode === 'away_armed' ? '离家布防' : '居家布防', armMode !== 'disarmed');
            }}
            onToggleLock={(id) => {
              const cur = smartState.security.locks.find((l) => l.id === id);
              handleToggleLock(id);
              if (cur) notifyPanelAction('lock_door_window', id, cur.name, !cur.locked ? '已反锁' : '已解锁', !cur.locked);
            }}
            onToggleCamera={(id) => {
              const cur = smartState.security.cameras.find((c) => c.id === id);
              handleToggleCamera(id);
              if (cur) notifyPanelAction('lock_door_window', id, cur.name, !cur.on ? '已开启巡航' : '已切至休眠', !cur.on);
            }}
            onClearAlert={handleClearAlert}
            onChangeGarageDoor={(id, openPercent) => {
              const cur = smartState.garageDoors.find((g) => g.id === id);
              handleChangeGarageDoor(id, openPercent);
              if (cur) notifyPanelAction('garage_door', id, cur.name || '车库门', openPercent > 0 ? '已开启' : '已关闭', openPercent > 0);
            }}
            onToggleEvCharger={(id, powerKw) => {
              const cur = smartState.evChargers.find((c) => c.id === id);
              handleToggleEvCharger(id, powerKw);
              if (cur) notifyPanelAction('ev_charger', id, cur.name || '充电桩', !cur.charging ? `开始 ${powerKw || cur.ratedKw || 11}kW 充电` : '已停止充电', !cur.charging);
            }}
            collapsed={smartCollapsed}
            onToggleCollapsed={() => { userToggledSmartPanelRef.current = true; setSmartCollapsed((v) => !v); }}
            readOnly={isReadOnlyShare} sandboxMode={effectiveSandboxMode && !isReadOnlyShare}
            quoteContext={quoteContext} pendingCount={pendingCount}
          />
        </Suspense>
      )}
      {renderLegacyHud && (
        <Suspense fallback={null}>
          <HudOverlay
            demos={plans} activeDemoId={activePlan.meta.id} onSelectDemo={handleSelectDemo}
            compiled={compiled} smartState={smartState} theme={theme}
            onThemeChange={(t: StudioTheme) => engine.setTheme(t)} weather={weather}
            onWeatherChange={(w: WeatherType) => engine.setWeather(w)} solarHour={solarHour}
            onSolarHourChange={(h: number) => engine.setSolarHour(h)} translucentMode={translucentMode}
            onToggleTranslucent={() => engine.setTranslucentMode(!translucentMode)} wallMode={wallMode}
            onWallModeChange={setWallMode} cameraPreset={cameraPreset}
            onCameraPreset={(p: CameraPreset) => engine.setCameraPreset(p)}
            cinemaCameraPreset={cinemaCameraPreset ?? 'overview'}
            onCinemaCameraPreset={(preset: CinemaCameraPresetId) => { clearSelectionState(); engine.setCinemaCameraPreset(preset); }}
            showEdges={showEdges} onToggleEdges={() => setShowEdges((v) => !v)}
            showAnnotations={showAnnotations} onToggleAnnotations={() => setShowAnnotations((v) => !v)}
            mepHighlight={mepHighlight} onToggleMepHighlight={() => setMepHighlight((v) => !v)}
            showWifiCoverage={wifiCoverageVisible}
            onToggleWifiCoverage={() => {
              userToggledWifiRef.current = true;
              engine.setWifiCoverageVisible(!wifiCoverageVisible);
            }}
            selectedItem={showcaseSnapshot ? null : selectedItem}
            selectedSmartDevice={showcaseSnapshot ? null : selectedSmartDevice}
            selectedItemColor={selectedItem ? (itemColorOverrides[selectedItem.spec.id] ?? null) : null}
            onChangeItemColor={handleChangeItemColor}
            onClearSelection={() => { setShowcaseSource(null); handleSelectItem(null); handleSelectSmartDevice(null); }}
            deviceControls={deviceControls} onApplyCustomPlan={handleApplyCustomPlan}
            shareMode={effectiveShareMode} shareTitle={shareTitle} embedMode={effectiveEmbedMode}
            selectedEeveePoint={selectedEeveePoint} quoteContext={quoteContext}
            onOpenQuoteItem={(meta) => engine.notifyOpenQuoteItem(meta)} qualityProfile={qualityProfile}
            onQualityProfileChange={setQualityProfile} pendingCount={pendingCount} commandNotice={lastCommandNotice}
            onDismissCommandNotice={() => engine.clearCommandNotice()} viewDimension={viewDimension}
            onViewDimensionChange={(nextDim) => { clearSelectionState(); setMorphDurationSec(undefined); setViewDimension(nextDim); engine.notifyViewModeChanged(nextDim); }}
            onReplayMorph={() => { clearSelectionState(); setMorphDurationSec(undefined); setViewDimension('3d'); setMorphSeq((v) => v + 1); }}
            onExportRenderPng={() => exportRenderRef.current?.()}
            onOpenAssetLab={() => { setAssetLabOpen(true); updateUrlMode('asset-lab'); }}
            onStartFirstPersonTour={() => dispatchTourControl({ action: 'start' })}
          />
        </Suspense>
      )}
      {tourHud && tourHud.active && !urlConfig.fpClean && (
        <FirstPersonTourHud
          hud={tourHud}
          isHeroEmbed={isHeroEmbed}
          onPauseToggle={() => dispatchTourControl({ action: tourHud.status === 'playing' ? 'pause' : 'resume' })}
          onJumpAct={(idx) => dispatchTourControl({ action: 'jump', actIndex: idx })}
          onReplay={() => dispatchTourControl({ action: 'restart' })}
          onExit={() => dispatchTourControl({ action: 'stop' })}
          onSetMode={(mode) => dispatchTourControl({ action: 'set_mode', mode })}
          onJumpRoom={(roomId) => dispatchTourControl({ action: 'jump_room', roomId })}
        />
      )}
      {showcaseSnapshot && (
        <Suspense fallback={null}>
          <DeviceShowcaseModal
            snapshot={showcaseSnapshot}
            smartState={smartState}
            controls={deviceControls}
            eeveePoint={selectedEeveePoint}
            onOpenQuoteItem={
              !isReadOnlyShare && effectiveEmbedMode === 'design'
                ? (meta) => engine.notifyOpenQuoteItem(meta)
                : undefined
            }
            onJumpTo2dPoint={
              !isReadOnlyShare && effectiveEmbedMode === 'design'
                ? (meta) => {
                    clearSelectionState();
                    engine.notifyPointSelected(meta);
                    setMorphDurationSec(undefined);
                    setViewDimension('2d');
                    engine.notifyViewModeChanged('2d');
                  }
                : undefined
            }
            onToggleDevice={handleToggleShowcaseDevice}
            onClose={handleCloseShowcase}
          />
        </Suspense>
      )}
    </div>
  );
};

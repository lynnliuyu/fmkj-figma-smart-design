import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createArchitecturalStudioEnvironment, resolveStudioEnvIntensity } from '../core/studioSoftboxEnv';
import {
  createPoweredResidenceFxController, createSceneInteractionFxOverlay,
  type PoweredResidenceFxController, type SceneInteractionFxOverlay,
} from '../assets/poweredEffects';
import { applyBreathingCameraPose, computeCinemaCameraPose } from '../core/cinemaCameras';
import { createCyclesLightmapController, type CyclesLightmapController } from '../core/cyclesLightmapSystem';
import { mm } from '../core/geometryUtils';
import { GLB_ASSET_OVERRIDES, type GlbLoadingProgressSnapshot } from '../core/glbAdapter';
import { createWhiteModelMaterials } from '../core/materials';
import { buildThreeFloorPlan, type BuiltThreeFloorPlan, type VehiclePhysicalDoorwayStatus } from '../core/sceneCompiler';
import type { CameraPreset, CinemaCameraPresetId, CompiledFloorPlan, ResolvedItem, StudioTheme, WallDisplayMode, WeatherType } from '../core/types';
import { createBlueprintMorphController, tweenCameraSpherical, type BlueprintMorphController, type ViewDimensionMode } from '../smart/blueprintMorph3D';
import { createPedestalShadow, createSandboxPedestal, createStudioBackdrop, fitPedestalShadow, type SandboxPedestalController, type StudioBackdropController } from '../smart/sandboxPedestal3D';
import { createFirstPersonCeilingController, type FirstPersonCeilingController } from '../smart/firstPersonCeiling3D';
import { createFirstPersonLuxuryStageController, type FirstPersonLuxuryStageController } from '../smart/firstPersonLuxuryStage3D';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { FirstPersonTourHudSnapshot, FirstPersonTourSmartCueKey } from '../smart/firstPersonTour';
import { resolveFreeWalkRoomJumps, type FirstPersonRoomJumpId } from './firstPersonFreeWalk';
import { FirstPersonRadarMinimap, type FirstPersonRadarHandle } from './FirstPersonRadarMinimap';
import { FirstPersonReticleOverlay, type FirstPersonReticleHandle } from './FirstPersonReticleOverlay';
import {
  buildFreeWalkInteractionPlan, buildFreeWalkSpatialIndex, FREEWALK_CLICK_MAX_DRAG_PX, inferCurrentSceneCycle, resolveFreeWalkTarget,
  type FreeWalkInteractTarget, type FreeWalkSceneCycleId, type FreeWalkSpatialIndex,
} from './freeWalkDeviceInteraction';
import { createSmartEffectsController, type SelectedSmartDevice, type SmartEffectsController, type SolarBeamContext } from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import { computePhysicalSolarLighting, createPhysicalSolarLightingScratch, defaultSolarHourForTheme } from '../smart/solarLighting';
import { createWeatherSystem, type WeatherSystemController } from '../smart/weatherSystem3D';
import { createCarHomeFxController, type CarHomeFxController } from '../smart/vehicleFxShaders';
import { computeDeviceFocusPose, type DeviceFocusPose, type FocusTargetMm } from './deviceFocusCamera';
import { applyOrbitControlsDirectorLock, type NormalizedDirectorCameraPose, type SavedOrbitControlsInteractionState } from './reelDirector';
import type { ViewportReelBridge } from './reelRecorder';
import {
  CLIENT_MORPH_WARMUP_MAX_MS, MORPH_SHADOW_THROTTLE_MS, computeTailGlbRevealBudget,
  resolveTailGlbSwapAction, shouldAllowScenePrecompile, shouldWarmupBeforeClientMorph,
} from './client3dBootPolicy';
import {
  computeAdaptiveFirstPersonFov, FirstPersonTourRuntime, publishGlobalFirstPersonTourState,
  type FirstPersonTourControlPayload, type FirstPersonTourRuntimeCallbacks,
} from './firstPersonTourController';
import { isAnyTransitionMorphActive, prewarmMorphScene } from './morphPrewarm';
import { createAnnotationsOverlayController } from './viewportAnnotationsOverlay';
import {
  buildDarkMorphState, captureViewportSnapshot, computeHeroIsoPose, detectSoftwareWebGLRenderer,
  hasStaticSmartFxActive, HERO_ISO_DESKTOP_MAX_HALF_X, HERO_ISO_DESKTOP_MAX_HALF_Y, type HeroIsoPose, type SnapshotCaptureResult,
} from './viewportHeroFraming';
import { collectSmartStatePulseTargets, resolvePickTargetMeta, resolveViewportRaycastTarget } from './viewportInteraction';
import {
  applyOrbitRotate, buildClosedDoorOverridesMap, clearTimerRef, disposeBuiltRef, disposeSubsystemRef,
  resolveInitialHeroTranslucentFactor, resolveSelectedTargetHighlight, snapCameraPose,
} from './viewportSceneHelpers';
import {
  createAdaptiveDprState, createShadowBakeThrottle, evaluateShadowBakeThrottle, isStandaloneViewDimensionMorphAllowed,
  resolveLiveHeroProgress, resolveRenderQuality, shouldEnableSettledBatch, stepAdaptiveDpr,
  type AdaptiveDprState, type ResolvedQualityConfig, type ShadowBakeThrottleState, type ViewportQualityProfile,
} from './viewportPerfPolicy';
import {
  createDemandRenderLoop, createDemandRenderState, evaluateDemandRenderContinuation, resolveDemandBurstMs,
} from './demandRenderScheduler';
import { createViewportPerfProbe } from './viewportPerfProbe';

export {
  computeDeviceFocusPose, computeHeroIsoPose, HERO_ISO_DESKTOP_MAX_HALF_X, HERO_ISO_DESKTOP_MAX_HALF_Y,
  type DeviceFocusPose, type FocusTargetMm, type HeroIsoPose, type SnapshotCaptureResult,
};
export type RenderQualityProfile = ViewportQualityProfile;

export interface FloorPlanViewportProps {
  compiled: CompiledFloorPlan; smartState: SmartHomeState; theme: StudioTheme; weather?: WeatherType; solarHour?: number;
  translucentMode: boolean; wallMode: WallDisplayMode; cameraPreset: CameraPreset; cameraTrigger: number;
  cinemaCameraPreset?: CinemaCameraPresetId | null; cinemaCameraTrigger?: number; viewportActive?: boolean;
  onLoadingProgress?: (snapshot: GlbLoadingProgressSnapshot) => void;
  showEdges: boolean; showAnnotations: boolean; mepHighlight: boolean; showWifiCoverage?: boolean;
  qualityProfile?: RenderQualityProfile; layers: { architecture: boolean; furniture: boolean; mep: boolean };
  selectedItemId: string | null; activeRoomId?: string; selectedSmartDevice?: SelectedSmartDevice | null;
  itemColorOverrides?: Record<string, string>; focusPointMm?: FocusTargetMm | null;
  onSelectItem: (item: ResolvedItem | null) => void; onSelectSmartDevice?: (device: SelectedSmartDevice | null) => void;
  onSelectRoom?: (roomId: string) => void; viewDimension?: ViewDimensionMode; onViewDimensionChange?: (mode: ViewDimensionMode) => void;
  morphTrigger?: number; morphDurationSec?: number; autoPlayMorph?: boolean;
  onRegisterExportPng?: (exporter: (() => void) | null) => void;
  onRegisterCaptureSnapshot?: (capturer: ((maxWidth?: number) => SnapshotCaptureResult | null) | null) => void;
  onRegisterReelBridge?: (bridge: ViewportReelBridge | null) => void;
  embedHero?: boolean; embedMode?: 'standalone' | 'design' | 'share' | 'live' | 'hero';
  heroProgress?: number | null; heroProgressRef?: React.MutableRefObject<number | null>;
  onRegisterHeroWake?: (wakeFn: (() => void) | null) => void;
  onRegisterDirectorCamera?: (setter: ((pose: NormalizedDirectorCameraPose | null) => void) | null) => void;
  onHeroWheel?: (deltaY: number) => void; standby?: boolean; warmupBeforeMorph?: boolean;
  onIntroCurtainChange?: (visible: boolean) => void; onMorphActiveChange?: (active: boolean) => void;
  onGarageDoorPhysicalOpenChange?: (openingId: string, openPercent: number) => void;
  onVehicleDoorwayStatusesChange?: (statuses: ReadonlyArray<VehiclePhysicalDoorwayStatus>) => void;
  onRegisterFirstPersonTour?: (handler: ((cmd: FirstPersonTourControlPayload) => void) | null) => void;
  onFirstPersonTourHudChange?: (hud: FirstPersonTourHudSnapshot) => void;
  onFirstPersonTourActTrigger?: (actKey: FirstPersonTourSmartCueKey, actIndex: number) => void;
  onFirstPersonTourModeChange?: (active: boolean) => void;
  fpClean?: boolean;
  /** Issue #903: 高性能仪表盘按需渲染模式（静置 0 RAF / 0% Idle GPU，交互或状态变更零延迟唤醒）。默认 false 保持既有行为零回归。 */
  demandRender?: boolean;
  onDemandSleepChange?: (sleeping: boolean) => void;
  /** 离线/HA 卡片独立嵌入时禁用远端 GLB 请求，直接使用内置程序化 PBR 精模零 404 渲染。 */
  disableRemoteGlbs?: boolean;
  onRegisterPerfProbe?: (probe: ReturnType<typeof createViewportPerfProbe> | null) => void;
}

export const FloorPlanViewport: React.FC<FloorPlanViewportProps> = ({
  compiled, smartState, theme, weather = 'clear', solarHour, translucentMode, wallMode,
  cameraPreset, cameraTrigger, cinemaCameraPreset = null, cinemaCameraTrigger = 0,
  viewportActive = true, onLoadingProgress, showEdges, showAnnotations, mepHighlight,
  showWifiCoverage = true, qualityProfile = 'auto', layers, selectedItemId, activeRoomId = 'all',
  selectedSmartDevice = null, itemColorOverrides, focusPointMm, onSelectItem,
  onSelectSmartDevice, onSelectRoom, viewDimension = '3d', onViewDimensionChange,
  morphTrigger = 0, morphDurationSec, autoPlayMorph = true, onRegisterExportPng,
  onRegisterCaptureSnapshot, onRegisterReelBridge, embedHero = false, embedMode = 'standalone', heroProgress = null, heroProgressRef,
  onRegisterHeroWake, onRegisterDirectorCamera, onHeroWheel,
  standby = false, warmupBeforeMorph = false, onIntroCurtainChange, onMorphActiveChange,
  onGarageDoorPhysicalOpenChange, onVehicleDoorwayStatusesChange,
  onRegisterFirstPersonTour, onFirstPersonTourHudChange, onFirstPersonTourActTrigger,
  onFirstPersonTourModeChange, fpClean = false,
  demandRender = false, onDemandSleepChange, disableRemoteGlbs = false, onRegisterPerfProbe,
}) => {
  const effectiveSolarHour = solarHour ?? defaultSolarHourForTheme(theme);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgOverlayRef = useRef<SVGSVGElement | null>(null);
  const labelsContainerRef = useRef<HTMLDivElement | null>(null);
  const morphBarRef = useRef<HTMLDivElement | null>(null);
  const [morphHud, setMorphHud] = useState<{ active: boolean; viewMode: ViewDimensionMode; direction: 'to_3d' | 'to_2d'; stageLabel: string }>({ active: false, viewMode: viewDimension, direction: 'to_3d', stageLabel: '' });
  const lastMorphHudRef = useRef({ active: false, viewMode: viewDimension, direction: 'to_3d' as 'to_3d' | 'to_2d', stageId: 'complete' });

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const materialsRef = useRef<ReturnType<typeof createWhiteModelMaterials> | null>(null);
  const builtRef = useRef<BuiltThreeFloorPlan | null>(null);
  const smartEffectsRef = useRef<SmartEffectsController | null>(null);
  const blueprintMorphRef = useRef<BlueprintMorphController | null>(null);
  const darkMorphSmartStateRef = useRef<SmartHomeState | null>(null);
  const pedestalRef = useRef<SandboxPedestalController | null>(null);
  const cyclesLightmapRef = useRef<CyclesLightmapController | null>(null);
  const weatherRef = useRef<WeatherSystemController | null>(null);
  const autoPlayMorphRef = useRef(autoPlayMorph); autoPlayMorphRef.current = autoPlayMorph;
  const viewDimensionRef = useRef<ViewDimensionMode>(viewDimension); viewDimensionRef.current = viewDimension;
  const prevViewDimensionRef = useRef<ViewDimensionMode>(viewDimension);
  const morphDurationRef = useRef(morphDurationSec); morphDurationRef.current = morphDurationSec;
  const lastCamPresetTriggerRef = useRef({ preset: cameraPreset, trigger: cameraTrigger });
  const lastCinemaTriggerRef = useRef(cinemaCameraTrigger);
  const cinemaCameraPresetRef = useRef<CinemaCameraPresetId | null>(cinemaCameraPreset); cinemaCameraPresetRef.current = cinemaCameraPreset;
  const viewportActiveRef = useRef(viewportActive); viewportActiveRef.current = viewportActive;
  const containerIntersectingRef = useRef(true);
  const resumeRafRef = useRef<(() => void) | null>(null);
  const pauseRafRef = useRef<(() => void) | null>(null);
  const wakeDemandRafRef = useRef<(() => void) | null>(null);
  const demandRenderRef = useRef(demandRender); demandRenderRef.current = demandRender;
  const onDemandSleepChangeRef = useRef(onDemandSleepChange); onDemandSleepChangeRef.current = onDemandSleepChange;
  const disableRemoteGlbsRef = useRef(disableRemoteGlbs); disableRemoteGlbsRef.current = disableRemoteGlbs;
  const onRegisterPerfProbeRef = useRef(onRegisterPerfProbe); onRegisterPerfProbeRef.current = onRegisterPerfProbe;
  const onLoadingProgressRef = useRef(onLoadingProgress); onLoadingProgressRef.current = onLoadingProgress;
  const onIntroCurtainChangeRef = useRef(onIntroCurtainChange); onIntroCurtainChangeRef.current = onIntroCurtainChange;
  const onMorphActiveChangeRef = useRef(onMorphActiveChange); onMorphActiveChangeRef.current = onMorphActiveChange;
  const onGarageDoorPhysicalOpenRef = useRef(onGarageDoorPhysicalOpenChange); onGarageDoorPhysicalOpenRef.current = onGarageDoorPhysicalOpenChange;
  const onVehicleDoorwayStatusesRef = useRef(onVehicleDoorwayStatusesChange); onVehicleDoorwayStatusesRef.current = onVehicleDoorwayStatusesChange;
  const onFirstPersonTourHudRef = useRef(onFirstPersonTourHudChange); onFirstPersonTourHudRef.current = onFirstPersonTourHudChange;
  const onFirstPersonTourActRef = useRef(onFirstPersonTourActTrigger); onFirstPersonTourActRef.current = onFirstPersonTourActTrigger;
  const onFirstPersonTourModeRef = useRef(onFirstPersonTourModeChange); onFirstPersonTourModeRef.current = onFirstPersonTourModeChange;
  const firstPersonCeilingRef = useRef<FirstPersonCeilingController | null>(null);
  const luxuryStageRef = useRef<FirstPersonLuxuryStageController | null>(null);
  const firstPersonTourRef = useRef<FirstPersonTourRuntime | null>(null);
  const firstPersonActiveRef = useRef(false);
  const fpCleanRef = useRef(fpClean); fpCleanRef.current = fpClean;
  const radarRef = useRef<FirstPersonRadarHandle | null>(null);
  const reticleRef = useRef<FirstPersonReticleHandle | null>(null);
  const [fpRadarVisible, setFpRadarVisible] = useState(false);
  const [fpFreeWalkVisible, setFpFreeWalkVisible] = useState(false);
  const freeWalkSpatialCacheRef = useRef<{ compiled: CompiledFloorPlan; index: FreeWalkSpatialIndex } | null>(null);
  const freeWalkSceneCycleRef = useRef<FreeWalkSceneCycleId>('home');
  const freeWalkLocalTogglesRef = useRef<Map<string, boolean>>(new Map());
  const freeWalkAimedTargetRef = useRef<FreeWalkInteractTarget | null>(null);
  const freeWalkProbeCenterRef = useRef<(() => void) | null>(null);
  const freeWalkLastCenterProbeMsRef = useRef(0);
  const [glbSwapSeq, setGlbSwapSeq] = useState(0);
  const glbFadeInsRef = useRef<Array<{ group: THREE.Group; startMs: number; durationMs: number }>>([]);
  const tailGlbRevealQueueRef = useRef<Array<{ itemId: string; glbGroup: THREE.Group; fromCache: boolean }>>([]);
  const tailGlbDeferredCountRef = useRef(0);
  const morphWarmupActiveRef = useRef(false);
  const morphWarmupTimerRef = useRef(0);
  const deferredPrecompileAfterMorphRef = useRef(false);
  const deferredPrecompileTimerRef = useRef(0);
  const hasTailGlbSwappedAfterPrecompileRef = useRef(false);
  const standbyEnvWarmupTimerRef = useRef(0);
  const sceneBuildCountRef = useRef(0);
  const builtPlanIdsRef = useRef<string[]>([]);
  const precompileCountRef = useRef(0);
  const precompileCountDuringMorphRef = useRef(0);
  const morphFrameDeltasRef = useRef<number[]>([]);
  const wasMorphActiveRef = useRef(false);
  const lastMorphFrameNowRef = useRef(0);
  const breathingPermYieldedRef = useRef(false);
  const breathingActiveRef = useRef(false);
  const breathingBasePosRef = useRef<THREE.Vector3 | null>(null);
  const breathingBaseTargetRef = useRef<THREE.Vector3 | null>(null);
  const cutWallIdsRef = useRef<Set<string>>(new Set());
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const groundPlaneRef = useRef<THREE.Mesh | null>(null);
  const studioBackdropRef = useRef<StudioBackdropController | null>(null);
  const interactionFxRef = useRef<SceneInteractionFxOverlay | null>(null);
  const poweredResidenceFxRef = useRef<PoweredResidenceFxController | null>(null);
  const carHomeFxRef = useRef<CarHomeFxController | null>(null);
  const hoverTipRef = useRef<HTMLDivElement | null>(null);
  const prevSmartStateForPulseRef = useRef<SmartHomeState | null>(null);
  const suppressNextSmartPulseRef = useRef(false);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);

  const curSolarHourRef = useRef(effectiveSolarHour);
  const initialLiveHeroP = resolveLiveHeroProgress(heroProgressRef?.current, heroProgress);
  const smoothedHeroProgressRef = useRef(initialLiveHeroP ?? 0);
  const heroVelocityRef = useRef(0);
  const curTranslucentFactorRef = useRef(resolveInitialHeroTranslucentFactor(embedHero, initialLiveHeroP, translucentMode));
  const directorLockedRef = useRef(false);
  const savedDirectorControlsStateRef = useRef<SavedOrbitControlsInteractionState | null>(null);
  const camAnimIsDirectorRef = useRef(false);
  const setDirectorCameraLock = useCallback((locked: boolean) => {
    directorLockedRef.current = locked;
    const ctrl = controlsRef.current;
    if (ctrl) savedDirectorControlsStateRef.current = applyOrbitControlsDirectorLock(ctrl, locked, savedDirectorControlsStateRef.current);
  }, []);
  const precompileMsRef = useRef<number | null>(null);
  const heroUserOrbitRef = useRef(false);
  const heroResetOrbitOnArriveRef = useRef(false);
  const heroFreeExploreRef = useRef(false);
  const heroExternalProgressRef = useRef(heroProgressRef); heroExternalProgressRef.current = heroProgressRef;
  const qualityCfgRef = useRef<ResolvedQualityConfig>(resolveRenderQuality(qualityProfile, embedHero, { embedMode }));
  const envRTRef = useRef<THREE.WebGLRenderTarget | null>(null);
  const isSoftwareRendererRef = useRef(false);
  const activeDprRef = useRef(1);
  const adaptiveDprRef = useRef<AdaptiveDprState | null>(null);
  const shadowThrottleRef = useRef<ShadowBakeThrottleState>(createShadowBakeThrottle());
  const isOrbitDraggingRef = useRef(false);
  const needsRenderRef = useRef(true);
  const shadowsDirtyRef = useRef(true);
  const ensureDeferredReadyRef = useRef<(() => void) | null>(null);
  const deferredInitTimerRef = useRef(0);
  const compiledGenRef = useRef(0);
  const activeBurstUntilRef = useRef(typeof performance !== 'undefined' ? performance.now() + (demandRender ? 350 : embedHero ? 450 : 2500) : 0);

  const markNeedsRender = useCallback((burstMs = 0) => {
    needsRenderRef.current = true;
    const effectiveBurst = demandRenderRef.current && burstMs > 0 ? Math.min(burstMs, 750) : burstMs;
    if (effectiveBurst > 0 && typeof performance !== 'undefined') activeBurstUntilRef.current = Math.max(activeBurstUntilRef.current, performance.now() + effectiveBurst);
    wakeDemandRafRef.current?.();
  }, []);
  const markShadowsDirty = useCallback(() => { shadowsDirtyRef.current = true; needsRenderRef.current = true; wakeDemandRafRef.current?.(); }, []);
  const heroBurstMs = useCallback((activeMs: number) => {
    const liveP = resolveLiveHeroProgress(heroExternalProgressRef.current?.current, stateRef.current.heroProgress) ?? 0;
    return stateRef.current.embedHero && liveP < 0.05 ? 350 : activeMs;
  }, []);

  const staticSmartFxActiveRef = useRef(false);
  const hasActiveCameraRef = useRef(false);
  staticSmartFxActiveRef.current = hasStaticSmartFxActive(smartState, showWifiCoverage);
  hasActiveCameraRef.current = smartState.security.cameras.some((c) => c.on);

  const latestState = {
    compiled, smartState, theme, weather, solarHour: effectiveSolarHour, translucentMode, wallMode,
    showEdges, showAnnotations, mepHighlight, showWifiCoverage, layers, selectedItemId, activeRoomId,
    selectedSmartDevice, focusPointMm, onSelectItem, onSelectSmartDevice, onSelectRoom,
    onViewDimensionChange, embedHero, heroProgress, standby, warmupBeforeMorph,
  };
  const stateRef = useRef(latestState); stateRef.current = latestState;

  const ensureStudioEnvReady = useCallback(() => {
    if (envRTRef.current || !rendererRef.current || !sceneRef.current) return false;
    const studioEnv = createArchitecturalStudioEnvironment(rendererRef.current);
    sceneRef.current.environment = studioEnv.texture;
    sceneRef.current.environmentIntensity = resolveStudioEnvIntensity(stateRef.current.theme, 0.28);
    envRTRef.current = studioEnv.renderTarget;
    return true;
  }, []);

  const precompileCurrentScene = useCallback((options?: { force?: boolean }) => {
    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
    const cur = stateRef.current;
    const liveHeroP = resolveLiveHeroProgress(heroExternalProgressRef.current?.current, cur.heroProgress);
    const isHeroScrub = cur.embedHero && liveHeroP !== null;
    const morphActive = Boolean(blueprintMorphRef.current?.isActive()) || (isHeroScrub && smoothedHeroProgressRef.current > 0.02 && smoothedHeroProgressRef.current < 0.985);
    const decision = shouldAllowScenePrecompile({ morphActive, warmingUp: morphWarmupActiveRef.current, force: options?.force });
    if (!decision.allowNow) { if (decision.deferUntilAfterMorph) deferredPrecompileAfterMorphRef.current = true; return; }
    const solar = computePhysicalSolarLighting(cur.solarHour, cur.weather);
    const solarBeamCtx: SolarBeamContext = { sunDir: solar.sunDir.clone(), elevationDeg: solar.elevationDeg, colorHex: solar.beamColorHex, intensity: solar.beamIntensity, weatherFactor: solar.weatherFactor };
    const restoreHero2dPose = isHeroScrub && smoothedHeroProgressRef.current < 0.18;
    const holdDarkNow = restoreHero2dPose || (isHeroScrub && smoothedHeroProgressRef.current < 0.72) || (!isHeroScrub && viewDimensionRef.current === '2d');
    const res = prewarmMorphScene({
      renderer: rendererRef.current, scene: sceneRef.current, camera: cameraRef.current, compiled: cur.compiled, built: builtRef.current,
      blueprintMorph: blueprintMorphRef.current, materials: materialsRef.current, pedestal: pedestalRef.current, studioBackdrop: studioBackdropRef.current,
      smartFx: smartEffectsRef.current, poweredResidenceFx: poweredResidenceFxRef.current, carHomeFx: carHomeFxRef.current, weatherFx: weatherRef.current,
      firstPersonCeiling: firstPersonCeilingRef.current, luxuryStage: luxuryStageRef.current, litSmartState: cur.smartState, darkSmartState: darkMorphSmartStateRef.current,
      theme: cur.theme, cutWallIds: cutWallIdsRef.current, solarBeamCtx, showWifiCoverage: cur.showWifiCoverage,
      holdDarkNow, restoreHero2dPose, targetTranslucentMode: cur.translucentMode, curTranslucentFactor: curTranslucentFactorRef.current, isHeroBlend: cur.embedHero,
    });
    precompileMsRef.current = res.compileMs;
    precompileCountRef.current += 1;
    if (morphActive) precompileCountDuringMorphRef.current += 1;
    hasTailGlbSwappedAfterPrecompileRef.current = false;
    deferredPrecompileAfterMorphRef.current = false;
  }, []);

  const yieldBreathingAndExit2D = useCallback((exitMorphInStandalone = true) => {
    breathingPermYieldedRef.current = true;
    breathingActiveRef.current = false;
    if (exitMorphInStandalone && !stateRef.current.embedHero && (blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d')) {
      blueprintMorphRef.current?.skip(builtRef.current, '3d');
      stateRef.current.onViewDimensionChange?.('3d');
    }
  }, []);

  const camAnimRef = useRef({
    active: false, startPos: new THREE.Vector3(), startTarget: new THREE.Vector3(), startFov: 32,
    pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: 32, startTimeMs: 0, durationMs: 1180,
  });

  const startCameraFlight = useCallback((destPos: THREE.Vector3, destTarget: THREE.Vector3, destFov: number, durationMs = 1180) => {
    const cam = cameraRef.current, ctrl = controlsRef.current, anim = camAnimRef.current;
    anim.active = true;
    if (cam) anim.startPos.copy(cam.position); else anim.startPos.copy(destPos);
    if (ctrl) anim.startTarget.copy(ctrl.target); else anim.startTarget.copy(destTarget);
    anim.startFov = cam ? cam.fov : destFov;
    anim.pos.copy(destPos); anim.target.copy(destTarget); anim.fov = destFov;
    anim.startTimeMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    anim.durationMs = durationMs;
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const quality = qualityCfgRef.current;
    const scene = new THREE.Scene();
    sceneRef.current = scene;
    let cachedVpW = container.clientWidth || window.innerWidth;
    let cachedVpH = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(32, cachedVpW / Math.max(1, cachedVpH), 0.4, 160);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: false, powerPreference: 'high-performance' });
    const isSoftware = detectSoftwareWebGLRenderer(renderer);
    isSoftwareRendererRef.current = isSoftware;
    const initialDprState = createAdaptiveDprState(window.devicePixelRatio || 1, quality, isSoftware, stateRef.current.embedHero);
    adaptiveDprRef.current = initialDprState;
    activeDprRef.current = initialDprState.currentDpr;
    renderer.setPixelRatio(initialDprState.currentDpr);
    renderer.setSize(cachedVpW, cachedVpH);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = isSoftware ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    let disposed = false;
    const ensureEnvironmentReady = () => { if (ensureStudioEnvReady()) markNeedsRender(); };
    if (!stateRef.current.embedHero) {
      if (stateRef.current.standby) {
        standbyEnvWarmupTimerRef.current = window.setTimeout(() => { standbyEnvWarmupTimerRef.current = 0; if (!disposed) ensureEnvironmentReady(); }, 16);
      } else ensureEnvironmentReady();
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI / 2 - 0.05; controls.minPolarAngle = 0.08;
    controls.minDistance = 0.75; controls.maxDistance = 110;
    controlsRef.current = controls;

    const yieldBreathingPermanently = () => { breathingPermYieldedRef.current = true; breathingActiveRef.current = false; };
    const stopAnim = () => {
      isOrbitDraggingRef.current = true; camAnimRef.current.active = false; yieldBreathingPermanently();
      if (stateRef.current.embedHero && smoothedHeroProgressRef.current >= 0.94) heroUserOrbitRef.current = true;
      const morph = blueprintMorphRef.current;
      if (morph?.isActive()) morph.skip(builtRef.current, morph.getViewMode());
      markNeedsRender(2400);
    };
    const onControlEnd = () => { isOrbitDraggingRef.current = false; markNeedsRender(600); };
    const onControlChange = () => markNeedsRender(1400);
    controls.addEventListener('start', stopAnim); controls.addEventListener('end', onControlEnd); controls.addEventListener('change', onControlChange);

    const hemi = new THREE.HemisphereLight(0xb4b8c0, 0x16171a, 0.56);
    hemi.position.set(0, 24, 0); scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfafbfc, 0.62);
    keyLight.castShadow = true;
    const effectiveShadowSize = isSoftware ? Math.min(1024, quality.shadowMapSize) : quality.shadowMapSize;
    keyLight.shadow.mapSize.set(effectiveShadowSize, effectiveShadowSize);
    keyLight.shadow.radius = quality.shadowRadius;
    keyLight.shadow.bias = effectiveShadowSize >= 2048 ? -0.00032 : -0.00052;
    keyLight.shadow.normalBias = effectiveShadowSize >= 2048 ? 0.028 : 0.045;
    keyLight.shadow.camera.near = 1; keyLight.shadow.camera.far = 68;
    scene.add(keyLight); scene.add(keyLight.target); keyLightRef.current = keyLight;

    const fillLight = new THREE.DirectionalLight(0xc9d1dc, 0.22);
    fillLight.target = keyLight.target; fillLight.position.set(-14, 10, -10); scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.28);
    rimLight.target = keyLight.target; rimLight.position.set(0, 9, -18); scene.add(rimLight);

    const ground = createPedestalShadow(); scene.add(ground); groundPlaneRef.current = ground;
    const studioBackdrop = createStudioBackdrop(); scene.add(studioBackdrop.root); studioBackdropRef.current = studioBackdrop;

    const materials = createWhiteModelMaterials(stateRef.current.theme, { slimMaterials: stateRef.current.embedHero });
    if (stateRef.current.embedHero) materials.setTranslucentBlend?.(curTranslucentFactorRef.current);
    else materials.setTranslucentMode(stateRef.current.translucentMode);
    materialsRef.current = materials;

    const raycaster = new THREE.Raycaster();
    raycaster.params.Line.threshold = 0.01; raycaster.layers.enable(2);
    const pointerDownPos = new THREE.Vector2(), pointerNdc = new THREE.Vector2(), pickablesBuf: THREE.Object3D[] = [];
    let isPointerDragging = false, lastHoverCheckMs = 0;

    const interactionFx = createSceneInteractionFxOverlay(scene); interactionFxRef.current = interactionFx;
    const openingOpenMap = new Map<string, boolean | number>(), lastReportedGaragePct = new Map<string, number>();
    let lastReportedVehiclesRef: SmartHomeState['vehicles'] | null = null, prevBuiltForCallbacks: BuiltThreeFloorPlan | null = null;
    let openingsAnimating = false, vehiclesAnimating = false;

    const hideHoverTip = () => { if (hoverTipRef.current) { hoverTipRef.current.style.opacity = '0'; hoverTipRef.current.style.visibility = 'hidden'; } };
    let tipTitleNode: Element | null = null, tipHintNode: Element | null = null;
    const showHoverTip = (clientX: number, clientY: number, title: string, hint: string) => {
      const tip = hoverTipRef.current, rootEl = containerRef.current;
      if (!tip || !rootEl) return;
      if (!tipTitleNode || !tip.contains(tipTitleNode)) { tipTitleNode = tip.querySelector('[data-role="title"]'); tipHintNode = tip.querySelector('[data-role="hint"]'); }
      const rect = rootEl.getBoundingClientRect();
      const x = Math.max(12, Math.min(rect.width - 210, clientX - rect.left + 16));
      const y = Math.max(12, Math.min(rect.height - 64, clientY - rect.top - 48));
      if (tipTitleNode) tipTitleNode.textContent = title;
      if (tipHintNode) tipHintNode.textContent = hint;
      tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      tip.style.visibility = 'visible'; tip.style.opacity = '1';
    };
    const clearHover = (renderMs = 0) => {
      if (interactionFx.getHoverActive()) { interactionFx.setHoverTarget(null); if (renderMs > 0) markNeedsRender(renderMs); }
      hideHoverTip();
    };
    const pickAt = (clientX: number, clientY: number) => resolveViewportRaycastTarget({
      clientX, clientY, domElement: renderer.domElement, camera, raycaster, pointerNdc, pickablesBuf,
      built: builtRef.current, smartFx: smartEffectsRef.current, poweredResFx: poweredResidenceFxRef.current, smartState: stateRef.current.smartState,
      mepHighlight: stateRef.current.mepHighlight, selectedItemId: stateRef.current.selectedItemId,
    });

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.set(e.clientX, e.clientY);
      if (directorLockedRef.current) return;
      isPointerDragging = true; yieldBreathingPermanently(); clearHover(); markNeedsRender(resolveDemandBurstMs(demandRenderRef.current, 2000, 600));
    };
    const onCanvasWheel = () => {
      if (!directorLockedRef.current && (!stateRef.current.embedHero || heroFreeExploreRef.current)) yieldBreathingPermanently();
      markNeedsRender(resolveDemandBurstMs(demandRenderRef.current, 1400, 500));
    };
    const onPointerLeave = () => clearHover(120);
    const onPointerMove = (e: PointerEvent) => {
      if (firstPersonActiveRef.current) {
        if (firstPersonTourRef.current?.getMode() === 'freewalk') return;
        renderer.domElement.style.cursor = 'default'; clearHover(); return;
      }
      if (isPointerDragging) { renderer.domElement.style.cursor = 'grabbing'; clearHover(); return; }
      const now = performance.now();
      if (now - lastHoverCheckMs < 60) return;
      lastHoverCheckMs = now;
      const target = pickAt(e.clientX, e.clientY);
      renderer.domElement.style.cursor = target ? 'pointer' : 'grab';
      if (target) {
        const meta = resolvePickTargetMeta(target, builtRef.current, smartEffectsRef.current, stateRef.current.smartState);
        if (meta.hostObj) { interactionFx.setHoverTarget(meta.hostObj, meta.accentColor); showHoverTip(e.clientX, e.clientY, meta.title, meta.hint); markNeedsRender(220); return; }
      }
      clearHover(120);
    };
    const onPointerUp = (e: PointerEvent) => {
      isPointerDragging = false;
      if (firstPersonActiveRef.current) return;
      renderer.domElement.style.cursor = 'grab';
      if (e.button !== 0 || Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      const hit = pickAt(e.clientX, e.clientY);
      if (!hit) { stateRef.current.onSelectItem(null); stateRef.current.onSelectSmartDevice?.(null); return; }
      const meta = resolvePickTargetMeta(hit, builtRef.current, smartEffectsRef.current, stateRef.current.smartState);
      if (meta.hostObj) { builtRef.current?.setSettledBatchEnabled?.(false); interactionFx.triggerClickPulse(meta.hostObj, meta.accentColor); markNeedsRender(650); }
      stateRef.current.onSelectItem(hit.kind === 'item' ? hit.resolved : null);
      stateRef.current.onSelectSmartDevice?.(hit.kind === 'smart_device' ? hit.device : null);
    };
    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('wheel', onCanvasWheel, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth, h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      cachedVpW = w; cachedVpH = h;
      camera.aspect = w / h; camera.updateProjectionMatrix();
      const capDpr = isSoftwareRendererRef.current ? 1.0 : Math.min(window.devicePixelRatio || 1, qualityCfgRef.current.maxDpr);
      activeDprRef.current = Math.min(activeDprRef.current, capDpr);
      renderer.setPixelRatio(activeDprRef.current); renderer.setSize(w, h);
      markNeedsRender(600);
    });
    resizeObserver.observe(container);

    const annotationsOverlay = createAnnotationsOverlayController();
    const demandState = createDemandRenderState();
    let demandLoop: ReturnType<typeof createDemandRenderLoop> | null = null;
    let lastCutCamX = Number.NaN, lastCutCamZ = Number.NaN;
    let frameCounter = 0, rafTickCount = 0, renderedFrames = 0, shadowBakes = 0, dprResizeCount = 0;
    let lastFrameShadowPasses = 0, ewmaRenderMs = 8, prevSmoothedHeroP = -1, prevSolarForShadow = curSolarHourRef.current, lastMorphBarPct = -1;
    const startMs = performance.now();
    let prevRenderMs = startMs;

    const finalIsoPosVec = new THREE.Vector3(), finalIsoTargetVec = new THREE.Vector3(), breathingPosVec = new THREE.Vector3();
    const tourPosVec = new THREE.Vector3(), tourTargetVec = new THREE.Vector3(), prevOrbitCamPos = new THREE.Vector3(), prevOrbitTarget = new THREE.Vector3();
    const solarScratch = createPhysicalSolarLightingScratch();
    let lastSolarEvalHour = Number.NaN, lastSolarEvalWeather: WeatherType | null = null, lastSyncedTheme: StudioTheme | null = null;
    let lastSyncedBuiltSmartState: SmartHomeState | null = null, lastSyncedBuiltTheme: StudioTheme | null = null, lastSyncedBuiltMep: boolean | null = null, lastSyncedBuiltRef: BuiltThreeFloorPlan | null = null;
    const solarBeamCtx: SolarBeamContext = { sunDir: new THREE.Vector3(0, 1, 0), elevationDeg: 0, colorHex: 0xffffff, intensity: 0, weatherFactor: 1 };
    const settledBatchInput = {
      isHeroScrub: false, smoothedHeroProgress: 0, isMorphRunning: false, activeViewMode: '3d' as ViewDimensionMode,
      selectedItemId: null as string | null, mepHighlight: false, showEdges: false, translucentMoving: false,
      activePulseCount: 0, glbFadeInCount: 0, wallMode: 'full' as WallDisplayMode,
    };
    const shadowBakeInput = { nowMs: 0, shadowsDirty: false, isContinuousChange: false, skipInPure2D: false, minIntervalMs: undefined as number | undefined, minFramesBetweenContinuousBakes: 1 };
    const dprStepInput = { nowMs: 0, frameCostMs: 0, ewmaRenderMs: 8, devicePixelRatio: 1, quality: qualityCfgRef.current, isSoftware: false, isInteracting: false };
    const smartFxUpdateOpts = {
      holdDark: false,
      freezePointLightShadows: false,
      cyclesLightmapBlend: 0,
      mepHighlight: false,
      selectedItemId: null as string | null,
      mepLayerVisible: true,
    };
    const lmUpdateInput = {
      dtSec: 0.016,
      indoorWarmBalance: 1,
      theme: stateRef.current.theme as StudioTheme,
      smartState: stateRef.current.smartState,
    };
    const annotationsInput = {
      svg: null as SVGSVGElement | null,
      labelRoot: null as HTMLDivElement | null,
      camera,
      target: controls.target,
      compiled: stateRef.current.compiled,
      smartState: stateRef.current.smartState,
      built: null as BuiltThreeFloorPlan | null,
      morph: null as BlueprintMorphController | null,
      viewportW: 0,
      viewportH: 0,
      showAnnotations: false,
      mepHighlight: false,
      selectedItemId: null as string | null,
      activeRoomId: 'all' as string | undefined,
      isHeroScrub: false,
      isOrbitDragging: false,
    };

    const isPausedByViewport = () => !viewportActiveRef.current || !containerIntersectingRef.current;
    const scheduleDeferredPrecompile = () => {
      if (!deferredPrecompileAfterMorphRef.current || !hasTailGlbSwappedAfterPrecompileRef.current || deferredPrecompileTimerRef.current) return;
      deferredPrecompileTimerRef.current = window.setTimeout(() => {
        deferredPrecompileTimerRef.current = 0;
        if (!disposed && !blueprintMorphRef.current?.isActive() && hasTailGlbSwappedAfterPrecompileRef.current) precompileCurrentScene();
      }, 180);
    };

    const perfProbe = createViewportPerfProbe({
      renderer, camera, controls, keyLight,
      getViewportSize: () => ({ width: cachedVpW, height: cachedVpH }),
      getCompiled: () => stateRef.current.compiled, getStandby: () => stateRef.current.standby,
      getBuilt: () => builtRef.current, getSmartEffects: () => smartEffectsRef.current,
      getPoweredResidenceFx: () => poweredResidenceFxRef.current, getPedestal: () => pedestalRef.current,
      getWeather: () => weatherRef.current, getMorph: () => blueprintMorphRef.current, getQualityCfg: () => qualityCfgRef.current,
      getCyclesLightmapStatus: () => cyclesLightmapRef.current?.getStatus() ?? null,
      getCounters: () => ({
        pausedByViewport: isPausedByViewport(), rafRunning: Boolean(demandLoop?.isRunning()), rafTickCount, renderedFrames, shadowBakes, dprResizeCount,
        lastFrameShadowPasses, ewmaRenderMs, breathingActive: breathingActiveRef.current, breathingYielded: breathingPermYieldedRef.current,
        directorCameraLocked: directorLockedRef.current, activeCinemaPreset: cinemaCameraPresetRef.current ?? 'overview',
        isSoftwareRenderer: isSoftwareRendererRef.current, precompileMs: precompileMsRef.current,
        precompileCount: precompileCountRef.current, precompileCountDuringMorph: precompileCountDuringMorphRef.current,
        warmingUp: morphWarmupActiveRef.current, sceneBuildCount: sceneBuildCountRef.current, builtPlanIds: builtPlanIdsRef.current,
        tailGlbDeferredCount: tailGlbDeferredCountRef.current, tailGlbQueueLength: tailGlbRevealQueueRef.current.length,
        morphFrameDeltas: morphFrameDeltasRef.current, camAnimActive: camAnimRef.current.active, heroUserOrbit: heroUserOrbitRef.current,
        demandRender: demandRenderRef.current, demandSleeping: Boolean(demandLoop?.isSleeping()),
        demandWakeCount: demandLoop?.getWakeCount() ?? 0, demandSleepCount: demandLoop?.getSleepCount() ?? 0,
      }),
    });
    onRegisterPerfProbeRef.current?.(perfProbe);
    if (typeof window !== 'undefined' && !onRegisterPerfProbeRef.current) {
      (window as unknown as Record<string, unknown>).__EEVEE_PERF__ = perfProbe;
      (window as unknown as Record<string, unknown>).__TWIN3D_PERF__ = perfProbe;
    }

    let skippedForStandbyOrWarmup = false;

    const animateFrame = (): boolean => {
      if (disposed || document.hidden || isPausedByViewport()) return false;
      rafTickCount += 1;

      const now = performance.now(), q = qualityCfgRef.current, curState = stateRef.current;
      const isDemand = demandRenderRef.current;
      if (curState.standby || morphWarmupActiveRef.current) {
        skippedForStandbyOrWarmup = true;
        return evaluateDemandRenderContinuation(demandState, {
          demandRender: isDemand, isInteractiveActive: false, openingsAnimating: false, vehiclesAnimating: false,
          lightmapBlending: false, controlsMoved: false, hasAlert: false, standbyOrWarmup: true, renderedFrames,
        }).shouldScheduleNextRaf;
      }
      if (skippedForStandbyOrWarmup) { prevRenderMs = now; skippedForStandbyOrWarmup = false; }

      const morph = blueprintMorphRef.current;
      const liveHeroProgress = resolveLiveHeroProgress(heroExternalProgressRef.current?.current, curState.heroProgress);
      const isHeroScrub = curState.embedHero && liveHeroProgress !== null;
      const morphActiveNow = !isHeroScrub && Boolean(morph?.isActive());
      const heroScrubMoving = isHeroScrub && (Math.abs((liveHeroProgress ?? 0) - smoothedHeroProgressRef.current) >= 0.0001 || Math.abs(heroVelocityRef.current) >= 0.0001);
      const solarMoving = Math.abs(curSolarHourRef.current - curState.solarHour) > 0.008;
      const curPPreview = isHeroScrub ? smoothedHeroProgressRef.current : 1;
      const targetTranslucentFactor = !curState.translucentMode ? 0 : isHeroScrub
        ? (() => { const u = Math.max(0, Math.min(1, (curPPreview - 0.24) / 0.14)); return u * u * (3 - 2 * u); })()
        : 1;
      const translucentMoving = Math.abs(targetTranslucentFactor - curTranslucentFactorRef.current) > 0.004;
      const heroFxAllowed = !isHeroScrub || smoothedHeroProgressRef.current >= 0.72;
      const weatherAnimating = !isDemand && heroFxAllowed && curState.weather !== 'clear';
      const hasActiveSmartFx = !isDemand && heroFxAllowed && (
        staticSmartFxActiveRef.current ||
        (hasActiveCameraRef.current && (isHeroScrub ? smoothedHeroProgressRef.current >= 0.72 : viewDimensionRef.current === '3d')) ||
        openingsAnimating || vehiclesAnimating || Boolean(builtRef.current?.hasSwimmingPool)
      );
      const hasAlert = Boolean(curState.smartState.security.activeAlert);

      if (isHeroScrub && ((liveHeroProgress ?? 0) > 0.02 || smoothedHeroProgressRef.current > 0.02) && ensureDeferredReadyRef.current) {
        ensureEnvironmentReady(); ensureDeferredReadyRef.current();
      }

      const hasGlbFadeIn = glbFadeInsRef.current.length > 0 || tailGlbRevealQueueRef.current.length > 0;
      const canBreathNight = !isDemand && curState.theme === 'night' && !directorLockedRef.current && !breathingPermYieldedRef.current && !camAnimRef.current.active && !morphActiveNow && !isPointerDragging && !curState.focusPointMm && (!isHeroScrub ? viewDimensionRef.current === '3d' : smoothedHeroProgressRef.current >= 0.99 && !heroUserOrbitRef.current);

      const tourRuntime = firstPersonTourRef.current;
      const isTourActive = Boolean(tourRuntime?.isActive());
      const isTourPlaying = tourRuntime?.getStatus() === 'playing' || (isTourActive && tourRuntime?.getMode() === 'freewalk');
      const hasInteractionFx = interactionFx.getHoverActive() || interactionFx.getSelectedActive() || interactionFx.getActivePulseCount() > 0;
      const isInteractiveActive = isTourPlaying || morphActiveNow || heroScrubMoving || camAnimRef.current.active || solarMoving || translucentMoving || isPointerDragging || hasInteractionFx || hasGlbFadeIn || now < activeBurstUntilRef.current || needsRenderRef.current;
      const isAmbientFxActive = weatherAnimating || hasActiveSmartFx || hasAlert || canBreathNight;

      if (!isInteractiveActive) {
        if (isDemand && !openingsAnimating && !vehiclesAnimating && !hasAlert && renderedFrames > 0) {
          const decision = evaluateDemandRenderContinuation(demandState, {
            demandRender: true, isInteractiveActive: false, openingsAnimating: false, vehiclesAnimating: false,
            lightmapBlending: false, controlsMoved: false, hasAlert: false, standbyOrWarmup: false, renderedFrames,
          });
          if (!decision.shouldScheduleNextRaf) return false;
        }
        if (isAmbientFxActive) { if (isSoftwareRendererRef.current && now - prevRenderMs < 33) return true; }
        else if (q.idleFps <= 0) return !isDemand;
        else if (q.idleFps < 60 && now - prevRenderMs < 1000 / q.idleFps) return true;
      }

      needsRenderRef.current = false;
      const dt = Math.min(0.08, Math.max(0.001, (now - prevRenderMs) / 1000));
      const elapsed = (now - startMs) / 1000;
      prevRenderMs = now; frameCounter += 1;

      const tourPoseNow = isTourActive && tourRuntime
        ? tourRuntime.step(dt, {
            onHudChange: (hud) => onFirstPersonTourHudRef.current?.(hud),
            onTriggerActSmartState: (actKey, actIndex) => onFirstPersonTourActRef.current?.(actKey, actIndex),
            onEnterTour: () => {}, onExitTour: () => {},
          })
        : null;

      const built = builtRef.current;
      if (built) {
        if (built !== prevBuiltForCallbacks) { prevBuiltForCallbacks = built; lastReportedGaragePct.clear(); lastReportedVehiclesRef = null; }
        openingOpenMap.clear();
        for (const c of curState.smartState.security.contacts) openingOpenMap.set(c.openingId, c.open);
        for (const l of curState.smartState.security.locks) if (!openingOpenMap.has(l.openingId)) openingOpenMap.set(l.openingId, !l.locked);
        for (const gd of curState.smartState.garageDoors) openingOpenMap.set(gd.openingId, gd.openPercent / 100);
        if (tourPoseNow) for (const [openingId, openScale] of tourPoseNow.doorOverrides.entries()) openingOpenMap.set(openingId, openScale);
        openingsAnimating = built.syncOpeningStates(openingOpenMap, Math.min(0.32, dt * (tourPoseNow ? 10 : 8)));
        if (curState.smartState.garageDoors.length > 0 && onGarageDoorPhysicalOpenRef.current) {
          for (const gd of curState.smartState.garageDoors) {
            const actualPct = built.getGarageDoorActualOpenFraction(gd.openingId) * 100;
            const prevPct = lastReportedGaragePct.get(gd.openingId);
            if (prevPct === undefined || Math.abs(prevPct - actualPct) > 0.01) {
              lastReportedGaragePct.set(gd.openingId, actualPct);
              onGarageDoorPhysicalOpenRef.current(gd.openingId, actualPct);
            }
          }
        }
        const wasVehAnim = vehiclesAnimating;
        vehiclesAnimating = built.syncVehicleStates(curState.smartState.vehicles, dt, false);
        if (curState.smartState.vehicles.length > 0 && onVehicleDoorwayStatusesRef.current && (vehiclesAnimating || wasVehAnim || lastReportedVehiclesRef !== curState.smartState.vehicles)) {
          lastReportedVehiclesRef = curState.smartState.vehicles;
          onVehicleDoorwayStatusesRef.current(built.getVehicleDoorwayStatuses());
        }
        built.syncEvChargerStates(curState.smartState.evChargers, elapsed);
      }

      const cx = mm(curState.compiled.boundsMm.centerX), cz = mm(curState.compiled.boundsMm.centerY);
      const span = Math.max(mm(curState.compiled.boundsMm.width), mm(curState.compiled.boundsMm.depth), 6);
      const viewportAspect = cachedVpW / Math.max(1, cachedVpH);
      const overview = computeHeroIsoPose(curState.compiled, viewportAspect);
      finalIsoPosVec.copy(overview.pos); finalIsoTargetVec.copy(overview.target);

      let morphSmartIgnition = 1, isMorphRunning = false, activeViewMode: ViewDimensionMode = '3d';
      if (isTourActive) {
        isMorphRunning = false; activeViewMode = '3d'; morphSmartIgnition = 1;
      } else if (morph && isHeroScrub) {
        const targetP = Math.max(0, Math.min(1, liveHeroProgress ?? 0));
        const x = smoothedHeroProgressRef.current - targetP;
        if (Math.abs(x) < 0.0001 && Math.abs(heroVelocityRef.current) < 0.0001) {
          smoothedHeroProgressRef.current = targetP; heroVelocityRef.current = 0;
        } else {
          const omega = 16.0, expTerm = Math.exp(-omega * dt), v = heroVelocityRef.current;
          smoothedHeroProgressRef.current = Math.max(0, Math.min(1, targetP + (x + (v + omega * x) * dt) * expTerm));
          heroVelocityRef.current = (v - omega * (v + omega * x) * dt) * expTerm;
        }
        const curP = smoothedHeroProgressRef.current;
        if (curP < 0.94 && heroUserOrbitRef.current) heroUserOrbitRef.current = false;
        const mStatus = morph.applyHeroProgress(curP, curState.theme, built, camera, controls.target, finalIsoPosVec, finalIsoTargetVec, 32, {
          aspect: viewportAspect, userOrbitOverride: heroUserOrbitRef.current, directorCameraLocked: directorLockedRef.current, pedestalRoot: pedestalRef.current?.root ?? null,
        });
        activeViewMode = mStatus.viewMode; morphSmartIgnition = mStatus.smartIgnition;
      } else if (morph) {
        const mStatus = morph.update(dt, curState.theme, built, directorLockedRef.current ? null : camera, directorLockedRef.current ? null : controls.target, finalIsoPosVec, finalIsoTargetVec, 32);
        isMorphRunning = mStatus.active; activeViewMode = mStatus.viewMode; morphSmartIgnition = mStatus.smartIgnition;
        if (morphBarRef.current) {
          const pct = Math.round(mStatus.progress * 100);
          if (pct !== lastMorphBarPct) { lastMorphBarPct = pct; morphBarRef.current.style.width = `${pct}%`; }
        }
        const prevHud = lastMorphHudRef.current;
        if (prevHud.active !== mStatus.active || prevHud.viewMode !== mStatus.viewMode || prevHud.direction !== mStatus.direction || prevHud.stageId !== mStatus.stageId) {
          prevHud.active = mStatus.active; prevHud.viewMode = mStatus.viewMode; prevHud.direction = mStatus.direction; prevHud.stageId = mStatus.stageId;
          setMorphHud({ active: mStatus.active, viewMode: mStatus.viewMode, direction: mStatus.direction, stageLabel: mStatus.stageLabel });
        }
      }

      const isHeroFreeExplore = isHeroScrub && smoothedHeroProgressRef.current >= 0.94;
      heroFreeExploreRef.current = isHeroFreeExplore;
      if (directorLockedRef.current) {
        if (controls.enabled) controls.enabled = false;
        if (controls.enableRotate) controls.enableRotate = false;
        if (controls.enableZoom) controls.enableZoom = false;
        if (controls.enablePan) controls.enablePan = false;
      } else {
        if (!controls.enabled) controls.enabled = true;
        const allowRotateNow = isHeroScrub ? isHeroFreeExplore : !(!isMorphRunning && activeViewMode === '2d');
        if (controls.enableRotate !== allowRotateNow) { controls.enableRotate = allowRotateNow; controls.mouseButtons.LEFT = allowRotateNow ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN; }
        const allowZoomPanNow = isHeroScrub ? isHeroFreeExplore : true;
        if (controls.enableZoom !== allowZoomPanNow) controls.enableZoom = allowZoomPanNow;
        if (controls.enablePan !== allowZoomPanNow) controls.enablePan = allowZoomPanNow;
      }

      if (tourPoseNow) {
        const adaptedFov = computeAdaptiveFirstPersonFov(tourPoseNow.fov, viewportAspect);
        tourPosVec.set(tourPoseNow.position[0], tourPoseNow.position[1], tourPoseNow.position[2]);
        tourTargetVec.set(tourPoseNow.target[0], tourPoseNow.target[1], tourPoseNow.target[2]);
        snapCameraPose(camera, controls, tourPosVec, tourTargetVec, adaptedFov, true);
        if (!fpCleanRef.current) {
          radarRef.current?.updatePose(tourPoseNow.position[0], tourPoseNow.position[2], Math.atan2(tourPoseNow.target[0] - tourPoseNow.position[0], -(tourPoseNow.target[2] - tourPoseNow.position[2])), adaptedFov);
        }
        if (tourRuntime) {
          publishGlobalFirstPersonTourState(tourRuntime.getTelemetryState(fpCleanRef.current));
          if (tourRuntime.getMode() === 'freewalk' && !fpCleanRef.current && now - freeWalkLastCenterProbeMsRef.current >= 120) {
            freeWalkLastCenterProbeMsRef.current = now; freeWalkProbeCenterRef.current?.();
          }
        }
      } else if ((!isMorphRunning || camAnimIsDirectorRef.current) && camAnimRef.current.active) {
        const anim = camAnimRef.current;
        const rawT = Math.max(0, Math.min(1, (now - anim.startTimeMs) / Math.max(camAnimIsDirectorRef.current ? 16 : 120, anim.durationMs)));
        const easedT = rawT < 0.5 ? 16 * rawT ** 5 : 1 - Math.pow(-2 * rawT + 2, 5) / 2;
        tweenCameraSpherical(camera, controls.target, anim.startPos, anim.startTarget, anim.startFov, anim.pos, anim.target, anim.fov, easedT);
        if (rawT >= 1) {
          if (camAnimIsDirectorRef.current) { snapCameraPose(camera, controls, anim.pos, anim.target, anim.fov, true); camAnimIsDirectorRef.current = false; }
          anim.active = false;
          if (heroResetOrbitOnArriveRef.current) { heroResetOrbitOnArriveRef.current = false; heroUserOrbitRef.current = false; }
        }
      }

      const transNext = Math.abs(targetTranslucentFactor - curTranslucentFactorRef.current) < 0.003
        ? targetTranslucentFactor
        : curTranslucentFactorRef.current + (targetTranslucentFactor - curTranslucentFactorRef.current) * (1 - Math.exp(-8.5 * dt));
      if (Math.abs(transNext - curTranslucentFactorRef.current) > 0.0005) { curTranslucentFactorRef.current = transNext; materialsRef.current?.setTranslucentBlend?.(transNext); }

      if (isMorphRunning) {
        if (!wasMorphActiveRef.current) {
          wasMorphActiveRef.current = true; onMorphActiveChangeRef.current?.(true);
          morphFrameDeltasRef.current = []; lastMorphFrameNowRef.current = now;
        } else if (lastMorphFrameNowRef.current > 0) {
          if (morphFrameDeltasRef.current.length < 300) morphFrameDeltasRef.current.push(Number((now - lastMorphFrameNowRef.current).toFixed(2)));
          lastMorphFrameNowRef.current = now;
        }
      } else if (wasMorphActiveRef.current) {
        wasMorphActiveRef.current = false; onMorphActiveChangeRef.current?.(false); lastMorphFrameNowRef.current = 0; shadowsDirtyRef.current = true;
        if (tailGlbRevealQueueRef.current.length === 0) scheduleDeferredPrecompile();
      }

      const tailQueue = tailGlbRevealQueueRef.current;
      if (tailQueue.length > 0) {
        const count = Math.min(computeTailGlbRevealBudget(isMorphRunning), tailQueue.length);
        for (let i = 0; i < count; i++) {
          const item = tailQueue.shift()!;
          item.glbGroup.visible = true;
          if (!isMorphRunning && !item.fromCache) { item.glbGroup.scale.set(0.94, 0.88, 0.94); item.glbGroup.updateMatrix(); glbFadeInsRef.current.push({ group: item.glbGroup, startMs: now, durationMs: 260 }); }
          else { item.glbGroup.scale.set(1, 1, 1); item.glbGroup.updateMatrix(); }
          if (curState.selectedItemId === item.itemId) setGlbSwapSeq((v) => v + 1);
        }
        needsRenderRef.current = true;
        if (tailQueue.length === 0 && !isMorphRunning) { shadowsDirtyRef.current = true; scheduleDeferredPrecompile(); }
      }

      const fadeList = glbFadeInsRef.current;
      if (fadeList.length > 0) {
        let writeIdx = 0;
        for (let i = 0; i < fadeList.length; i++) {
          const entry = fadeList[i], u = Math.max(0, Math.min(1, (now - entry.startMs) / entry.durationMs));
          if (u < 1) { const eased = 1 - Math.pow(1 - u, 3), sXZ = 0.94 + 0.06 * eased; entry.group.scale.set(sXZ, 0.88 + 0.12 * eased, sXZ); entry.group.updateMatrix(); fadeList[writeIdx++] = entry; }
          else { entry.group.scale.set(1, 1, 1); entry.group.updateMatrix(); }
        }
        fadeList.length = writeIdx;
      }

      if (built) {
        settledBatchInput.isHeroScrub = isHeroScrub; settledBatchInput.smoothedHeroProgress = smoothedHeroProgressRef.current;
        settledBatchInput.isMorphRunning = isMorphRunning; settledBatchInput.activeViewMode = activeViewMode;
        settledBatchInput.selectedItemId = curState.selectedItemId; settledBatchInput.mepHighlight = curState.mepHighlight;
        settledBatchInput.showEdges = curState.showEdges; settledBatchInput.translucentMoving = translucentMoving;
        settledBatchInput.activePulseCount = interactionFx.getActivePulseCount();
        settledBatchInput.glbFadeInCount = glbFadeInsRef.current.length + tailGlbRevealQueueRef.current.length;
        settledBatchInput.wallMode = curState.wallMode;
        built.setSettledBatchEnabled?.(shouldEnableSettledBatch(settledBatchInput));
      }

      let controlsMoved = false;
      const shouldBreathNow = canBreathNight && !isMorphRunning && activeViewMode === '3d' && !camAnimRef.current.active && !heroUserOrbitRef.current;
      breathingActiveRef.current = shouldBreathNow;
      if (shouldBreathNow) {
        if (!breathingBasePosRef.current || !breathingBaseTargetRef.current) {
          breathingBasePosRef.current = finalIsoPosVec.clone(); breathingBaseTargetRef.current = finalIsoTargetVec.clone();
        } else { breathingBasePosRef.current.copy(finalIsoPosVec); breathingBaseTargetRef.current.copy(finalIsoTargetVec); }
        applyBreathingCameraPose(breathingBasePosRef.current, breathingBaseTargetRef.current, elapsed, breathingPosVec);
        camera.position.copy(breathingPosVec); controls.target.copy(breathingBaseTargetRef.current); camera.lookAt(breathingBaseTargetRef.current);
      } else if (!directorLockedRef.current && (!isHeroScrub || isHeroFreeExplore)) {
        prevOrbitCamPos.copy(camera.position); prevOrbitTarget.copy(controls.target);
        controls.update();
        if (prevOrbitCamPos.distanceToSquared(camera.position) > 1e-6 || prevOrbitTarget.distanceToSquared(controls.target) > 1e-6) {
          controlsMoved = true;
          needsRenderRef.current = true;
        }
      }

      if (built && curState.wallMode === 'cutaway') {
        const qx = Math.round(camera.position.x * 2), qz = Math.round(camera.position.z * 2);
        if (qx !== lastCutCamX || qz !== lastCutCamZ) {
          lastCutCamX = qx; lastCutCamZ = qz;
          const cutWalls = built.architecture.setWallDisplayMode('cutaway', camera.position);
          cutWallIdsRef.current = cutWalls;
          built.syncCutawayWallAttachments(cutWalls, curState.compiled.standards.architecture.cutawayWallHeight);
          shadowsDirtyRef.current = true;
        }
      }

      const hourDiff = curState.solarHour - curSolarHourRef.current;
      if (Math.abs(hourDiff) > 0.004) curSolarHourRef.current += hourDiff * Math.min(1, dt * 5.2);
      else curSolarHourRef.current = curState.solarHour;

      const effectiveWeather = heroFxAllowed ? curState.weather : 'clear';
      if (weatherRef.current) weatherRef.current.root.visible = heroFxAllowed && effectiveWeather !== 'clear';
      const lightningFlash = weatherRef.current?.update(effectiveWeather, curState.theme, dt, elapsed, scene)?.lightningFlash ?? 0;

      if (curSolarHourRef.current !== lastSolarEvalHour || effectiveWeather !== lastSolarEvalWeather) {
        lastSolarEvalHour = curSolarHourRef.current; lastSolarEvalWeather = effectiveWeather;
        computePhysicalSolarLighting(curSolarHourRef.current, effectiveWeather, solarScratch);
      }
      const solar = solarScratch, sunDist = span * 1.95, lightAlpha = renderedFrames === 0 ? 1 : 1 - Math.exp(-2.1 * dt);
      keyLight.position.set(cx + solar.sunDir.x * sunDist, Math.max(2.1, solar.sunDir.y * sunDist), cz + solar.sunDir.z * sunDist);
      keyLight.target.position.set(cx, 0, cz);
      keyLight.color.lerp(solar.keyColor, lightAlpha);
      keyLight.intensity += (solar.keyIntensity + lightningFlash * 1.9 - keyLight.intensity) * lightAlpha;

      const lmBlendNow = cyclesLightmapRef.current?.uniforms.uLmBlend.value ?? 0;
      const lmHemiScale = 1 - lmBlendNow * 0.32;
      const lmFillScale = 1 - lmBlendNow * 0.42;
      // Issue #778: Cycles 烘焙替换的是漫反射而非镜面反射，保留室内环境反射强度以防止卫浴镜面与金属变暗
      const lmNightEnvScale = 1 - lmBlendNow * solar.indoorWarmBalance * 0.08;
      const isFreeWalkDark = isTourActive && tourRuntime?.getMode() === 'freewalk' && curState.smartState.lights.every((l) => !l.on || l.brightness <= 8);
      const sleepEnvScale = tourRuntime?.isSleepMoodActive() || isFreeWalkDark ? 0.34 : 1;
      hemi.color.lerp(solar.hemiSkyColor, lightAlpha); hemi.groundColor.lerp(solar.hemiGroundColor, lightAlpha);
      hemi.intensity += (solar.hemiIntensity * sleepEnvScale * lmHemiScale + lightningFlash * 0.48 - hemi.intensity) * lightAlpha;
      fillLight.color.lerp(solar.fillColor, lightAlpha); fillLight.intensity += (solar.fillIntensity * lmFillScale - fillLight.intensity) * lightAlpha;
      fillLight.position.set(cx - solar.sunDir.x * span * 1.4, span * 0.9, cz + (0.86 - solar.sunDir.z * 1.4) * span);
      rimLight.color.lerp(solar.rimColor, lightAlpha); rimLight.intensity += (solar.rimIntensity - rimLight.intensity) * lightAlpha;
      rimLight.position.set(cx + solar.sunDir.z * span * 1.1, span * 0.65, cz - solar.sunDir.x * span * 1.5);

      const deck = pedestalRef.current?.root;
      ground.visible = Boolean(deck?.visible);
      ground.material.opacity = solar.shadowOpacity * (deck?.scale.y ?? 0);
      const backdropOpacity = isHeroScrub ? Math.max(0, Math.min(1, (smoothedHeroProgressRef.current - 0.16) / 0.26))
        : activeViewMode === '2d' ? 0 : isMorphRunning ? Math.max(0, Math.min(1, ((morph?.getStatus().progress ?? 1) - 0.12) / 0.3)) : 1;
      studioBackdrop.update(solar, cx, cz, backdropOpacity, lightAlpha, elapsed);
      renderer.toneMappingExposure += (solar.exposure - renderer.toneMappingExposure) * lightAlpha;
      const continuousEnvTarget = Math.max(0.318 + (1 - solar.indoorWarmBalance) * 0.34, solar.envIntensity);
      scene.environmentIntensity += (Math.min(resolveStudioEnvIntensity(curState.theme, solar.envIntensity), continuousEnvTarget) * sleepEnvScale * lmNightEnvScale - scene.environmentIntensity) * lightAlpha;
      if (curState.theme !== lastSyncedTheme || built !== lastSyncedBuiltRef) {
        lastSyncedTheme = curState.theme;
        built?.architecturalPolish.updateTheme(curState.theme);
        firstPersonCeilingRef.current?.updateTheme(curState.theme);
        luxuryStageRef.current?.updateTheme(curState.theme);
      }
      if (luxuryStageRef.current) {
        luxuryStageRef.current.alwaysGroup.visible = isTourActive || (activeViewMode === '3d' && (!isHeroScrub || smoothedHeroProgressRef.current >= 0.42));
      }
      pedestalRef.current?.update(curState.theme, curState.weather, elapsed);

      solarBeamCtx.sunDir.copy(solar.sunDir); solarBeamCtx.elevationDeg = solar.elevationDeg;
      solarBeamCtx.colorHex = solar.beamColorHex; solarBeamCtx.intensity = solar.beamIntensity; solarBeamCtx.weatherFactor = solar.weatherFactor;

      const curPForShadow = isHeroScrub ? smoothedHeroProgressRef.current : 1;
      const heroMorphChanged = isHeroScrub && curPForShadow >= 0.18 && Math.abs(curPForShadow - prevSmoothedHeroP) > 0.0005;
      const isAnyMorphChanging = isAnyTransitionMorphActive(morphActiveNow, heroMorphChanged);
      const smartFx = smartEffectsRef.current;
      const syncBuiltLive = (st: SmartHomeState) => {
        if (st !== lastSyncedBuiltSmartState || curState.theme !== lastSyncedBuiltTheme || curState.mepHighlight !== lastSyncedBuiltMep || built !== lastSyncedBuiltRef) {
          lastSyncedBuiltSmartState = st; lastSyncedBuiltTheme = curState.theme; lastSyncedBuiltMep = curState.mepHighlight; lastSyncedBuiltRef = built;
          built?.syncFixtureLights(st.lights, curState.theme, curState.mepHighlight);
          built?.syncEmbeddedLightStrips(st.lightStrips, curState.theme);
          firstPersonCeilingRef.current?.updateSmartState(st);
          luxuryStageRef.current?.updateSmartState(st);
        }
        built?.syncPoolWater?.(elapsed, curState.theme, st.lights);
      };
      let effectiveSmartStateForLm = curState.smartState;
      if (smartFx) {
        const holdDark = !isTourActive && (activeViewMode === '2d' || ((isMorphRunning || isHeroScrub) && morphSmartIgnition < 0.02));
        if (!smartFx.root.visible) smartFx.root.visible = true;
        const effectiveSmartState = holdDark && darkMorphSmartStateRef.current ? darkMorphSmartStateRef.current : curState.smartState;
        effectiveSmartStateForLm = effectiveSmartState;
        smartFxUpdateOpts.holdDark = holdDark;
        smartFxUpdateOpts.freezePointLightShadows = isMorphRunning;
        smartFxUpdateOpts.cyclesLightmapBlend = lmBlendNow;
        smartFxUpdateOpts.mepHighlight = curState.mepHighlight;
        smartFxUpdateOpts.selectedItemId = curState.selectedItemId;
        smartFxUpdateOpts.mepLayerVisible = curState.layers.mep;
        smartFx.update(effectiveSmartState, dt, elapsed, curState.theme, cutWallIdsRef.current, solarBeamCtx, curState.showWifiCoverage, undefined, smartFxUpdateOpts);
        if (smartFx.consumeShadowDirty?.()) shadowsDirtyRef.current = true;
        syncBuiltLive(effectiveSmartState);
        const allowLateFx = isTourActive || (!holdDark && (!isHeroScrub || smoothedHeroProgressRef.current >= 0.88));
        const pRes = poweredResidenceFxRef.current;
        if (pRes) { pRes.root.visible = allowLateFx; if (allowLateFx) pRes.update(effectiveSmartState, dt, elapsed); }
        const carFx = carHomeFxRef.current;
        if (carFx) { carFx.root.visible = allowLateFx; if (allowLateFx) carFx.update(effectiveSmartState, dt, elapsed); }
      } else syncBuiltLive(curState.smartState);

      let lightmapBlending = false;
      const lmCtrl = cyclesLightmapRef.current;
      if (lmCtrl) {
        lmUpdateInput.dtSec = dt;
        lmUpdateInput.indoorWarmBalance = solar.indoorWarmBalance;
        lmUpdateInput.theme = curState.theme;
        lmUpdateInput.smartState = effectiveSmartStateForLm;
        if (lmCtrl.update(lmUpdateInput)) {
          lightmapBlending = true;
          needsRenderRef.current = true;
        }
        built?.architecturalPolish.setCyclesLightmapBlend?.(lmCtrl.uniforms.uLmBlend.value);
      }

      if (interactionFx.update(dt, elapsed)) needsRenderRef.current = true;
      if (heroMorphChanged) { prevSmoothedHeroP = curPForShadow; shadowsDirtyRef.current = true; }
      if (Math.abs(curSolarHourRef.current - prevSolarForShadow) > 0.02) { prevSolarForShadow = curSolarHourRef.current; shadowsDirtyRef.current = true; }

      shadowBakeInput.nowMs = now; shadowBakeInput.shadowsDirty = shadowsDirtyRef.current;
      shadowBakeInput.isContinuousChange = heroMorphChanged || solarMoving || morphActiveNow;
      shadowBakeInput.skipInPure2D = (curPForShadow < 0.18 && isHeroScrub) || (morphActiveNow && (morph?.getStatus().progress ?? 1) < 0.12);
      shadowBakeInput.minIntervalMs = isAnyMorphChanging ? MORPH_SHADOW_THROTTLE_MS : undefined;
      shadowBakeInput.minFramesBetweenContinuousBakes = isSoftwareRendererRef.current || ewmaRenderMs > 16 ? 3 : isAnyMorphChanging ? 2 : 1;
      const bakeDecision = evaluateShadowBakeThrottle(shadowThrottleRef.current, shadowBakeInput);
      if (bakeDecision.shouldBake) {
        renderer.shadowMap.needsUpdate = true;
        if (bakeDecision.clearDirty) shadowsDirtyRef.current = false;
        shadowBakes += 1; lastFrameShadowPasses = 1;
      } else { renderer.shadowMap.needsUpdate = false; lastFrameShadowPasses = 0; }

      const tRenderStart = performance.now();
      renderer.render(scene, camera);
      const renderCostMs = performance.now() - tRenderStart;
      renderedFrames += 1;
      ewmaRenderMs = renderedFrames === 1 ? renderCostMs : ewmaRenderMs * 0.88 + renderCostMs * 0.12;

      if (!adaptiveDprRef.current) adaptiveDprRef.current = createAdaptiveDprState(window.devicePixelRatio || 1, q, isSoftwareRendererRef.current, stateRef.current.embedHero);
      dprStepInput.nowMs = now; dprStepInput.frameCostMs = renderCostMs; dprStepInput.ewmaRenderMs = ewmaRenderMs;
      dprStepInput.devicePixelRatio = window.devicePixelRatio || 1; dprStepInput.quality = q; dprStepInput.isSoftware = isSoftwareRendererRef.current;
      dprStepInput.isInteracting = isOrbitDraggingRef.current || heroMorphChanged || solarMoving || morphActiveNow || camAnimRef.current.active || breathingActiveRef.current;
      const dprStep = stepAdaptiveDpr(adaptiveDprRef.current, dprStepInput);
      if (dprStep.changed) { activeDprRef.current = dprStep.nextDpr; dprResizeCount += 1; renderer.setPixelRatio(dprStep.nextDpr); markNeedsRender(120); }

      if (isInteractiveActive || frameCounter % q.overlaySkipFrames === 0) {
        annotationsInput.svg = svgOverlayRef.current;
        annotationsInput.labelRoot = labelsContainerRef.current;
        annotationsInput.compiled = curState.compiled;
        annotationsInput.smartState = curState.smartState;
        annotationsInput.built = built;
        annotationsInput.morph = morph;
        annotationsInput.viewportW = cachedVpW;
        annotationsInput.viewportH = cachedVpH;
        annotationsInput.showAnnotations = curState.showAnnotations;
        annotationsInput.mepHighlight = curState.mepHighlight;
        annotationsInput.selectedItemId = curState.selectedItemId;
        annotationsInput.activeRoomId = curState.activeRoomId;
        annotationsInput.isHeroScrub = isHeroScrub;
        annotationsInput.isOrbitDragging = isOrbitDraggingRef.current;
        annotationsOverlay.update(annotationsInput);
      }

      const nextActiveNow =
        isTourPlaying || morphActiveNow || heroScrubMoving || camAnimRef.current.active ||
        solarMoving || translucentMoving || isPointerDragging ||
        interactionFx.getHoverActive() || interactionFx.getSelectedActive() || interactionFx.getActivePulseCount() > 0 ||
        glbFadeInsRef.current.length > 0 || tailGlbRevealQueueRef.current.length > 0 ||
        now < activeBurstUntilRef.current || needsRenderRef.current;

      return evaluateDemandRenderContinuation(demandState, {
        demandRender: isDemand,
        isInteractiveActive: nextActiveNow,
        openingsAnimating,
        vehiclesAnimating,
        lightmapBlending,
        controlsMoved,
        hasAlert,
        standbyOrWarmup: false,
        renderedFrames,
      }).shouldScheduleNextRaf;
    };

    demandLoop = createDemandRenderLoop({
      canRun: () => !disposed && !document.hidden && !isPausedByViewport(),
      onFrame: animateFrame,
      onSleepStateChange: (sleeping) => onDemandSleepChangeRef.current?.(sleeping),
    });

    const pauseLoop = () => { demandLoop?.pause(); };
    const wakeDemandLoop = () => {
      if (disposed || document.hidden || isPausedByViewport()) return;
      if (demandLoop?.isSleeping()) prevRenderMs = performance.now();
      demandLoop?.wake();
    };
    const resumeLoop = () => { if (disposed || document.hidden || isPausedByViewport()) return; prevRenderMs = performance.now(); markNeedsRender(resolveDemandBurstMs(demandRenderRef.current, 600, 350)); demandLoop?.wake(); };
    pauseRafRef.current = pauseLoop; resumeRafRef.current = resumeLoop; wakeDemandRafRef.current = wakeDemandLoop;

    const onVisibilityChange = () => { if (!disposed) { if (document.hidden || isPausedByViewport()) pauseLoop(); else resumeLoop(); } };
    document.addEventListener('visibilitychange', onVisibilityChange);

    let containerObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      containerObserver = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (!entry || containerIntersectingRef.current === entry.isIntersecting) return;
        containerIntersectingRef.current = entry.isIntersecting;
        if (!entry.isIntersecting) pauseLoop(); else resumeLoop();
      }, { threshold: 0.01 });
      containerObserver.observe(container);
    }

    if (!isPausedByViewport()) demandLoop.wake();

    return () => {
      disposed = true; demandLoop?.dispose(); demandLoop = null;
      pauseRafRef.current = null; resumeRafRef.current = null; wakeDemandRafRef.current = null;
      onRegisterPerfProbeRef.current?.(null);
      clearTimerRef(deferredInitTimerRef); clearTimerRef(morphWarmupTimerRef);
      clearTimerRef(deferredPrecompileTimerRef); clearTimerRef(standbyEnvWarmupTimerRef);
      morphWarmupActiveRef.current = false; tailGlbRevealQueueRef.current = []; glbFadeInsRef.current = []; ensureDeferredReadyRef.current = null;
      freeWalkSpatialCacheRef.current = null; darkMorphSmartStateRef.current = null;
      if (firstPersonTourRef.current?.isActive()) {
        firstPersonTourRef.current.stop({ onHudChange: () => {}, onTriggerActSmartState: () => {}, onEnterTour: () => {}, onExitTour: () => {} });
      }
      firstPersonTourRef.current = null;
      if (typeof window !== 'undefined') { delete (window as unknown as Record<string, unknown>).__EEVEE_PERF__; delete (window as unknown as Record<string, unknown>).__TWIN3D_PERF__; }
      containerObserver?.disconnect(); document.removeEventListener('visibilitychange', onVisibilityChange); resizeObserver.disconnect();
      interactionFx.dispose(); interactionFxRef.current = null;
      disposeSubsystemRef(scene, poweredResidenceFxRef); disposeSubsystemRef(scene, carHomeFxRef);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown); renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp); renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('wheel', onCanvasWheel);
      controls.removeEventListener('start', stopAnim); controls.removeEventListener('end', onControlEnd); controls.removeEventListener('change', onControlChange);
      controls.dispose(); annotationsOverlay.clear();
      cyclesLightmapRef.current?.dispose(); cyclesLightmapRef.current = null;
      disposeBuiltRef(scene, builtRef); disposeSubsystemRef(scene, firstPersonCeilingRef); disposeSubsystemRef(scene, luxuryStageRef);
      disposeSubsystemRef(scene, smartEffectsRef); disposeSubsystemRef(scene, blueprintMorphRef);
      disposeSubsystemRef(scene, pedestalRef); disposeSubsystemRef(scene, weatherRef);
      keyLight.shadow.dispose(); ground.geometry.dispose(); ground.material.dispose();
      studioBackdrop.dispose(); studioBackdropRef.current = null;
      envRTRef.current?.dispose(); envRTRef.current = null; scene.environment = null;
      materials.dispose(); renderer.dispose(); rendererRef.current = null;
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [markNeedsRender, ensureStudioEnvReady, precompileCurrentScene]);

  useEffect(() => {
    viewportActiveRef.current = viewportActive;
    if (!viewportActive) pauseRafRef.current?.(); else resumeRafRef.current?.();
  }, [viewportActive]);

  const prevDemandRenderPropRef = useRef(demandRender);
  useEffect(() => {
    const prev = prevDemandRenderPropRef.current;
    prevDemandRenderPropRef.current = demandRender;
    if (prev && !demandRender) {
      markNeedsRender(400);
      resumeRafRef.current?.();
    }
  }, [demandRender, markNeedsRender]);

  useEffect(() => {
    const nextQ = resolveRenderQuality(qualityProfile, embedHero, { embedMode });
    qualityCfgRef.current = nextQ;
    const renderer = rendererRef.current, keyLight = keyLightRef.current;
    if (renderer) {
      const nextDprState = createAdaptiveDprState(window.devicePixelRatio || 1, nextQ, isSoftwareRendererRef.current, embedHero);
      adaptiveDprRef.current = nextDprState; activeDprRef.current = nextDprState.currentDpr; renderer.setPixelRatio(nextDprState.currentDpr);
    }
    const targetShadowSize = isSoftwareRendererRef.current ? Math.min(1024, nextQ.shadowMapSize) : nextQ.shadowMapSize;
    if (keyLight) {
      keyLight.shadow.radius = nextQ.shadowRadius;
      keyLight.shadow.bias = targetShadowSize >= 2048 ? -0.00032 : -0.00052;
      keyLight.shadow.normalBias = targetShadowSize >= 2048 ? 0.028 : 0.045;
      if (keyLight.shadow.mapSize.x !== targetShadowSize) {
        keyLight.shadow.mapSize.set(targetShadowSize, targetShadowSize); keyLight.shadow.map?.dispose(); keyLight.shadow.map = null; markShadowsDirty();
      }
    }
    markNeedsRender(900);
  }, [qualityProfile, embedHero, embedMode, markNeedsRender, markShadowsDirty]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const isHeroScrubNow = embedHero && resolveLiveHeroProgress(heroExternalProgressRef.current?.current, stateRef.current.heroProgress) !== null;
    const allow = !isHeroScrubNow || heroFreeExploreRef.current;
    if (directorLockedRef.current) {
      if (savedDirectorControlsStateRef.current) { savedDirectorControlsStateRef.current.enableZoom = allow; savedDirectorControlsStateRef.current.enablePan = allow; }
      return;
    }
    controls.enableZoom = allow; controls.enablePan = allow;
  }, [embedHero]);

  useEffect(() => {
    if (!onRegisterHeroWake) return;
    onRegisterHeroWake(() => markNeedsRender(450));
    return () => onRegisterHeroWake(null);
  }, [onRegisterHeroWake, markNeedsRender]);

  useEffect(() => {
    if (!onRegisterDirectorCamera) return;
    const applyDirectorPose = (pose: NormalizedDirectorCameraPose | null) => {
      if (!pose) {
        setDirectorCameraLock(false);
        if (camAnimRef.current.active && camAnimIsDirectorRef.current) camAnimRef.current.active = false;
        camAnimIsDirectorRef.current = false; heroUserOrbitRef.current = false; markNeedsRender(300); return;
      }
      if (ensureDeferredReadyRef.current) { ensureStudioEnvReady(); ensureDeferredReadyRef.current(); }
      setDirectorCameraLock(true); breathingPermYieldedRef.current = true; breathingActiveRef.current = false; heroResetOrbitOnArriveRef.current = false;
      if (stateRef.current.embedHero) heroUserOrbitRef.current = true;
      const cam = cameraRef.current, ctrl = controlsRef.current;
      const destPos = new THREE.Vector3(...pose.position), destTarget = new THREE.Vector3(...pose.target), destFov = pose.fov ?? cam?.fov ?? 32;
      if (pose.durationMs <= 0) {
        camAnimRef.current.active = false; camAnimIsDirectorRef.current = false;
        if (cam && ctrl) snapCameraPose(cam, ctrl, destPos, destTarget, destFov, true);
        markNeedsRender(300);
      } else { camAnimIsDirectorRef.current = true; startCameraFlight(destPos, destTarget, destFov, pose.durationMs); markNeedsRender(pose.durationMs + 400); }
    };
    onRegisterDirectorCamera(applyDirectorPose);
    return () => onRegisterDirectorCamera(null);
  }, [onRegisterDirectorCamera, ensureStudioEnvReady, startCameraFlight, markNeedsRender, setDirectorCameraLock]);

  useEffect(() => {
    if (!onRegisterFirstPersonTour) return;
    const makeCallbacks = (): FirstPersonTourRuntimeCallbacks => ({
      onHudChange: (hud) => { setFpFreeWalkVisible(hud.active && hud.mode === 'freewalk'); onFirstPersonTourHudRef.current?.(hud); },
      onTriggerActSmartState: (actKey, actIndex) => onFirstPersonTourActRef.current?.(actKey, actIndex),
      onEnterTour: () => {
        firstPersonActiveRef.current = true; setDirectorCameraLock(true);
        breathingPermYieldedRef.current = true; breathingActiveRef.current = false;
        camAnimRef.current.active = false; camAnimIsDirectorRef.current = false;
        if (cameraRef.current) { cameraRef.current.near = 0.08; cameraRef.current.updateProjectionMatrix(); }
        firstPersonCeilingRef.current?.setActive(true); firstPersonCeilingRef.current?.updateTheme('night');
        builtRef.current?.setFirstPersonCeilingMode?.(true);
        luxuryStageRef.current?.setFirstPersonActive(true); luxuryStageRef.current?.updateTheme('night');
        smartEffectsRef.current?.setFirstPersonCeilingMode?.(true);
        freeWalkSceneCycleRef.current = inferCurrentSceneCycle(stateRef.current.smartState);
        setFpRadarVisible(true); onFirstPersonTourModeRef.current?.(true);
      },
      onExitTour: () => {
        firstPersonActiveRef.current = false;
        firstPersonCeilingRef.current?.setActive(false); luxuryStageRef.current?.setFirstPersonActive(false);
        builtRef.current?.setFirstPersonCeilingMode?.(false);
        smartEffectsRef.current?.setFirstPersonCeilingMode?.(false);
        setFpRadarVisible(false); setFpFreeWalkVisible(false);
        freeWalkAimedTargetRef.current = null; freeWalkLocalTogglesRef.current.clear(); reticleRef.current?.clear();
        interactionFxRef.current?.setHoverTarget(null); interactionFxRef.current?.setSelectedTarget(null);
        suppressNextSmartPulseRef.current = true; setDirectorCameraLock(false); onFirstPersonTourModeRef.current?.(false);
      },
    });
    const handleTourControl = (cmd: FirstPersonTourControlPayload) => {
      const cam = cameraRef.current, ctrl = controlsRef.current;
      if (!cam || !ctrl) return;
      if (!firstPersonTourRef.current) firstPersonTourRef.current = new FirstPersonTourRuntime(stateRef.current.compiled);
      const tour = firstPersonTourRef.current, cbs = makeCallbacks();
      const applyPoseNow = (snapDoors: boolean) => {
        const pose = tour.getLatestPose();
        snapCameraPose(cam, ctrl, new THREE.Vector3(...pose.position), new THREE.Vector3(...pose.target), computeAdaptiveFirstPersonFov(pose.fov, cam.aspect || 1.6), true);
        if (snapDoors && builtRef.current) builtRef.current.syncOpeningStates(pose.doorOverrides, 1);
        publishGlobalFirstPersonTourState(tour.getTelemetryState(fpCleanRef.current));
      };

      if (cmd.action === 'start') {
        if (ensureDeferredReadyRef.current) { ensureStudioEnvReady(); ensureDeferredReadyRef.current(); }
        tour.start(cam, ctrl.target, cbs);
        if (heroExternalProgressRef.current) heroExternalProgressRef.current.current = 1;
        smoothedHeroProgressRef.current = 1; heroVelocityRef.current = 0;
        blueprintMorphRef.current?.skip(builtRef.current, '3d');
        if (pedestalRef.current) { pedestalRef.current.root.visible = true; pedestalRef.current.root.scale.set(1, 1, 1); }
        curTranslucentFactorRef.current = 0; materialsRef.current?.setTranslucentBlend?.(0);
        applyPoseNow(true); markShadowsDirty(); markNeedsRender(2600); return;
      }
      if (cmd.action === 'stop') {
        const preStopOverrides = tour.getLatestPose().doorOverrides;
        const saved = tour.stop(cbs);
        const closedDoors = buildClosedDoorOverridesMap(preStopOverrides, tour.getLatestPose().doorOverrides);
        if (closedDoors.size > 0 && builtRef.current) builtRef.current.syncOpeningStates(closedDoors, 1);
        publishGlobalFirstPersonTourState(tour.getTelemetryState(fpCleanRef.current));
        const restoredHeroP = resolveLiveHeroProgress(heroExternalProgressRef.current?.current, stateRef.current.heroProgress);
        if (restoredHeroP === null || restoredHeroP >= 0.985) { smoothedHeroProgressRef.current = restoredHeroP ?? 1; heroVelocityRef.current = 0; blueprintMorphRef.current?.skip(builtRef.current, '3d'); }
        if (saved) { cam.near = saved.near; snapCameraPose(cam, ctrl, saved.pos, saved.target, saved.fov, true); ctrl.update(); }
        markShadowsDirty(); markNeedsRender(2600); return;
      }
      if (!tour.isActive()) return;
      if (cmd.action === 'pause') tour.pause(cbs);
      else if (cmd.action === 'resume') tour.resume(cbs);
      else if (cmd.action === 'restart') { tour.restart(cbs); applyPoseNow(true); }
      else if (cmd.action === 'jump' && typeof cmd.actIndex === 'number') { tour.jumpToAct(cmd.actIndex, cbs); applyPoseNow(true); }
      else if (cmd.action === 'seek' && typeof cmd.timeSec === 'number') { tour.seekTo(cmd.timeSec, cbs, true); applyPoseNow(true); }
      else if (cmd.action === 'set_mode' && cmd.mode) { tour.setMode(cmd.mode, cbs); applyPoseNow(false); }
      else if (cmd.action === 'jump_room' && cmd.roomId) { tour.jumpToRoom(cmd.roomId, cbs); applyPoseNow(false); }
      const pNow = tour.getLatestPose();
      if (!fpCleanRef.current) radarRef.current?.updatePose(pNow.position[0], pNow.position[2], Math.atan2(pNow.target[0] - pNow.position[0], -(pNow.target[2] - pNow.position[2])), pNow.fov);
      publishGlobalFirstPersonTourState(tour.getTelemetryState(fpCleanRef.current));
      markShadowsDirty(); markNeedsRender(1600);
    };
    onRegisterFirstPersonTour(handleTourControl);
    return () => onRegisterFirstPersonTour(null);
  }, [onRegisterFirstPersonTour, ensureStudioEnvReady, markNeedsRender, markShadowsDirty, setDirectorCameraLock]);

  useEffect(() => {
    if (!fpRadarVisible) { freeWalkProbeCenterRef.current = null; return; }
    const el = containerRef.current;
    const walkKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    const raycaster = new THREE.Raycaster();
    raycaster.layers.enable(1); raycaster.layers.enable(2);
    const pointerNdc = new THREE.Vector2(), pickBuf: THREE.Object3D[] = [];

    const getSpatialIndex = (): FreeWalkSpatialIndex => {
      const curCompiled = stateRef.current.compiled;
      if (!freeWalkSpatialCacheRef.current || freeWalkSpatialCacheRef.current.compiled !== curCompiled) {
        freeWalkSpatialCacheRef.current = { compiled: curCompiled, index: buildFreeWalkSpatialIndex(curCompiled) };
      }
      return freeWalkSpatialCacheRef.current.index;
    };

    const pickFreeWalkAtNdc = (ndcX: number, ndcY: number): FreeWalkInteractTarget | null => {
      const cam = cameraRef.current, tour = firstPersonTourRef.current;
      if (!cam || !tour?.isActive() || tour.getMode() !== 'freewalk' || fpCleanRef.current) return null;
      return resolveFreeWalkTarget({
        ndcX, ndcY, camera: cam, raycaster, pointerNdc, pickablesBuf: pickBuf, compiled: stateRef.current.compiled,
        spatialIndex: getSpatialIndex(), built: builtRef.current, smartFx: smartEffectsRef.current,
        poweredResFx: poweredResidenceFxRef.current, smartState: stateRef.current.smartState, sceneCycleId: freeWalkSceneCycleRef.current,
        doorOpenLookup: (opId) => tour.getFreeWalkDoorOpen(opId), localToggleStates: freeWalkLocalTogglesRef.current,
      });
    };

    const pickFreeWalkAtClient = (clientX: number, clientY: number): FreeWalkInteractTarget | null => {
      const canvas = rendererRef.current?.domElement;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return pickFreeWalkAtNdc(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    };

    const applyHoveredTarget = (target: FreeWalkInteractTarget | null, updateCursor: boolean) => {
      freeWalkAimedTargetRef.current = target;
      reticleRef.current?.setTarget(target ? { key: target.key, category: target.category, promptText: target.promptText, compactPromptText: target.compactPromptText } : null);
      if (updateCursor && rendererRef.current?.domElement) rendererRef.current.domElement.style.cursor = target ? 'pointer' : 'grab';
      const fx = interactionFxRef.current;
      if (fx) {
        if (target?.hostObj) fx.setHoverTarget(target.hostObj, target.accentColor);
        else if (fx.getHoverActive()) fx.setHoverTarget(null);
      }
    };

    let hoverReprobeRafId = 0;

    const executeInteraction = (target: FreeWalkInteractTarget, probeClient?: [number, number]) => {
      const tour = firstPersonTourRef.current;
      if (!tour?.isActive() || tour.getMode() !== 'freewalk') return;
      const plan = buildFreeWalkInteractionPlan({
        target, compiled: stateRef.current.compiled, smartState: stateRef.current.smartState,
        sceneCycleId: freeWalkSceneCycleRef.current, doorOpenLookup: (opId) => tour.getFreeWalkDoorOpen(opId), localToggleStates: freeWalkLocalTogglesRef.current,
      });
      if (plan.commands.length > 0) {
        (window as Window & { __EEVEE_3D__?: { engine?: { applyLocalTourCommands?: (cmds: ReadonlyArray<EeveeDeviceCommand>) => void } } }).__EEVEE_3D__?.engine?.applyLocalTourCommands?.(plan.commands);
      }
      if (plan.manualDoorToggle) tour.setFreeWalkDoorOpen(plan.manualDoorToggle.openingId, plan.manualDoorToggle.nextOpen);
      if (plan.nextSceneCycleId) freeWalkSceneCycleRef.current = plan.nextSceneCycleId;
      if (plan.localToggleKey) freeWalkLocalTogglesRef.current.set(plan.localToggleKey, !(freeWalkLocalTogglesRef.current.get(plan.localToggleKey) ?? false));
      if (target.hostObj && interactionFxRef.current) interactionFxRef.current.triggerClickPulse(target.hostObj, target.accentColor);
      reticleRef.current?.showFeedback(plan.feedbackText, 1800);
      if (hoverReprobeRafId) window.cancelAnimationFrame(hoverReprobeRafId);
      hoverReprobeRafId = window.requestAnimationFrame(() => {
        hoverReprobeRafId = 0;
        applyHoveredTarget(probeClient ? pickFreeWalkAtClient(probeClient[0], probeClient[1]) ?? pickFreeWalkAtNdc(0, 0) : pickFreeWalkAtNdc(0, 0), Boolean(probeClient));
      });
      markNeedsRender(1800);
    };

    let lastMouseHoverMs = 0, pointerHoverActive = false;
    freeWalkProbeCenterRef.current = () => { if (!pointerHoverActive) applyHoveredTarget(pickFreeWalkAtNdc(0, 0), false); };

    const onKeyDown = (e: KeyboardEvent) => {
      const tour = firstPersonTourRef.current;
      if (!tour?.isActive() || tour.getMode() !== 'freewalk') return;
      const elTarget = e.target as HTMLElement | null;
      if (elTarget && (elTarget.tagName === 'INPUT' || elTarget.tagName === 'TEXTAREA' || elTarget.tagName === 'SELECT' || elTarget.isContentEditable)) return;
      if (walkKeys.has(e.code)) { e.preventDefault(); pointerHoverActive = false; tour.setWalkKey(e.code, true); markNeedsRender(1200); return; }
      if (e.code === 'KeyE' && !e.repeat && !fpCleanRef.current) {
        e.preventDefault();
        const target = pickFreeWalkAtNdc(0, 0) ?? freeWalkAimedTargetRef.current;
        if (target) executeInteraction(target);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => { if (walkKeys.has(e.code)) firstPersonTourRef.current?.setWalkKey(e.code, false); };
    const onBlur = () => { for (const k of walkKeys) firstPersonTourRef.current?.setWalkKey(k, false); };

    let dragging = false, startedOnCanvas = false, downX = 0, downY = 0, lastX = 0, lastY = 0, maxDragPx = 0;
    const onPointerDown = (e: PointerEvent) => {
      const tour = firstPersonTourRef.current;
      if (!tour?.isActive() || tour.getMode() !== 'freewalk' || (e.button !== 0 && e.pointerType === 'mouse')) return;
      const canvas = rendererRef.current?.domElement;
      startedOnCanvas = Boolean(canvas && e.target === canvas);
      if (!startedOnCanvas) return;
      dragging = true; downX = lastX = e.clientX; downY = lastY = e.clientY; maxDragPx = 0;
    };
    const onPointerMove = (e: PointerEvent) => {
      const tour = firstPersonTourRef.current;
      if (!tour?.isActive() || tour.getMode() !== 'freewalk') { dragging = false; return; }
      if (dragging) {
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX; lastY = e.clientY;
        maxDragPx = Math.max(maxDragPx, Math.hypot(e.clientX - downX, e.clientY - downY));
        if (maxDragPx > FREEWALK_CLICK_MAX_DRAG_PX) {
          pointerHoverActive = false;
          if (rendererRef.current?.domElement) rendererRef.current.domElement.style.cursor = 'grabbing';
          tour.applyFreeLookDelta(dx, dy); markNeedsRender(800);
        }
        return;
      }
      if (e.pointerType !== 'mouse' || fpCleanRef.current) return;
      const nowMs = performance.now();
      if (nowMs - lastMouseHoverMs < 65) return;
      lastMouseHoverMs = nowMs;
      const canvas = rendererRef.current?.domElement;
      if (!canvas || e.target !== canvas) { pointerHoverActive = false; return; }
      const directHit = pickFreeWalkAtClient(e.clientX, e.clientY);
      if (directHit) { pointerHoverActive = true; applyHoveredTarget(directHit, true); }
      else { pointerHoverActive = false; applyHoveredTarget(pickFreeWalkAtNdc(0, 0), true); }
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasDragging = dragging, wasCanvas = startedOnCanvas;
      const finalDist = Math.max(maxDragPx, Math.hypot(e.clientX - downX, e.clientY - downY));
      dragging = false; startedOnCanvas = false;
      if (!wasDragging || !wasCanvas || fpCleanRef.current) return;
      const tour = firstPersonTourRef.current;
      if (!tour?.isActive() || tour.getMode() !== 'freewalk') return;
      if (finalDist <= FREEWALK_CLICK_MAX_DRAG_PX) {
        const hit = pickFreeWalkAtClient(e.clientX, e.clientY) ?? (e.pointerType === 'mouse' ? pickFreeWalkAtNdc(0, 0) : null);
        if (hit) executeInteraction(hit, [e.clientX, e.clientY]);
      } else applyHoveredTarget(pickFreeWalkAtNdc(0, 0), true);
    };

    window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); window.addEventListener('blur', onBlur);
    el?.addEventListener('pointerdown', onPointerDown); window.addEventListener('pointermove', onPointerMove); window.addEventListener('pointerup', onPointerUp);
    return () => {
      if (hoverReprobeRafId) { window.cancelAnimationFrame(hoverReprobeRafId); hoverReprobeRafId = 0; }
      freeWalkProbeCenterRef.current = null;
      window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('blur', onBlur);
      el?.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('pointermove', onPointerMove); window.removeEventListener('pointerup', onPointerUp);
    };
  }, [fpRadarVisible, markNeedsRender]);

  const didMountStateSyncRef = useRef(false);
  useEffect(() => {
    if (!didMountStateSyncRef.current) { didMountStateSyncRef.current = true; markNeedsRender(embedHero ? 260 : 1800); return; }
    const liveHeroP = resolveLiveHeroProgress(heroExternalProgressRef.current?.current, heroProgress);
    if (embedHero && liveHeroP !== null && liveHeroP < 0.05) return;
    if (embedHero && ensureDeferredReadyRef.current) ensureDeferredReadyRef.current();
    markNeedsRender(3500);
  }, [smartState, weather, effectiveSolarHour, heroProgress, embedHero, markNeedsRender]);

  useEffect(() => { markShadowsDirty(); }, [weather, effectiveSolarHour, heroProgress, markShadowsDirty]);

  useEffect(() => {
    const scene = sceneRef.current, materials = materialsRef.current, camera = cameraRef.current;
    const controls = controlsRef.current, keyLight = keyLightRef.current, ground = groundPlaneRef.current;
    if (!scene || !materials || !camera || !controls || !keyLight) return;

    const myGen = ++compiledGenRef.current;
    clearTimerRef(deferredInitTimerRef); clearTimerRef(morphWarmupTimerRef); clearTimerRef(deferredPrecompileTimerRef);
    morphWarmupActiveRef.current = false; deferredPrecompileAfterMorphRef.current = false; hasTailGlbSwappedAfterPrecompileRef.current = false;
    tailGlbRevealQueueRef.current = []; wasMorphActiveRef.current = false; lastMorphFrameNowRef.current = 0; ensureDeferredReadyRef.current = null;

    if (standby) { onIntroCurtainChangeRef.current?.(true); return; }

    sceneBuildCountRef.current += 1; builtPlanIdsRef.current.push(compiled.spec.meta.id);
    cyclesLightmapRef.current?.dispose(); cyclesLightmapRef.current = null;
    disposeBuiltRef(scene, builtRef); disposeSubsystemRef(scene, firstPersonCeilingRef); disposeSubsystemRef(scene, luxuryStageRef); disposeSubsystemRef(scene, smartEffectsRef);
    firstPersonActiveRef.current = false; setFpRadarVisible(false);
    if (firstPersonTourRef.current) firstPersonTourRef.current.setCompiled(compiled); else firstPersonTourRef.current = new FirstPersonTourRuntime(compiled);
    disposeSubsystemRef(scene, blueprintMorphRef); disposeSubsystemRef(scene, pedestalRef);
    if (materials.cyclesLightmapUniforms && !disableRemoteGlbsRef.current) {
      cyclesLightmapRef.current = createCyclesLightmapController(compiled, materials.cyclesLightmapUniforms, {
        onLoaded: () => markNeedsRender(900),
      });
    }
    disposeSubsystemRef(scene, weatherRef); disposeSubsystemRef(scene, poweredResidenceFxRef); disposeSubsystemRef(scene, carHomeFxRef);

    const isHero = stateRef.current.embedHero;
    const liveInitHeroP = resolveLiveHeroProgress(heroExternalProgressRef.current?.current, stateRef.current.heroProgress);
    const isHeroScrubInit = isHero && liveInitHeroP !== null;
    const useClientWarmup = shouldWarmupBeforeClientMorph({ warmupBeforeMorph: stateRef.current.warmupBeforeMorph, standby: false, isHeroScrub: isHeroScrubInit, viewDimension: viewDimensionRef.current });
    const blueprintMorph = createBlueprintMorphController(compiled, {
      paperStyle: isHero ? 'apple' : 'warm', maxAnisotropy: Math.min(16, rendererRef.current?.capabilities.getMaxAnisotropy() ?? 16),
      planLeftOffsetRatio: 0, lazyPlanTextures: !isHero && viewDimensionRef.current === '3d', onPhotoLoaded: () => markNeedsRender(120),
    });
    scene.add(blueprintMorph.root); blueprintMorphRef.current = blueprintMorph;
    if (isHero && liveInitHeroP !== null) { smoothedHeroProgressRef.current = liveInitHeroP; heroUserOrbitRef.current = false; }
    darkMorphSmartStateRef.current = buildDarkMorphState(stateRef.current.smartState);

    const cx = mm(compiled.boundsMm.centerX), cz = mm(compiled.boundsMm.centerY);
    const halfFrustum = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6) * 0.86;
    keyLight.target.position.set(cx, 0, cz);
    keyLight.shadow.camera.left = -halfFrustum; keyLight.shadow.camera.right = halfFrustum;
    keyLight.shadow.camera.top = halfFrustum; keyLight.shadow.camera.bottom = -halfFrustum;
    keyLight.shadow.camera.updateProjectionMatrix();

    const planPose = blueprintMorph.getPlanCameraPose();
    let heavySubsystemsReady = false, glbAlreadyDoneDuringInit = false, warmupFinished = false;

    const finishWarmupAndLaunchMorph = () => {
      if (warmupFinished || compiledGenRef.current !== myGen || !sceneRef.current) return;
      warmupFinished = true; clearTimerRef(morphWarmupTimerRef); morphWarmupActiveRef.current = false;
      const curView = viewDimensionRef.current, shouldPlayMorph = curView === '3d' && autoPlayMorphRef.current;
      if (curView === '2d' || shouldPlayMorph) {
        snapCameraPose(camera, controls, planPose.pos, planPose.target, planPose.fov);
        camAnimRef.current.active = false; blueprintMorph.skip(builtRef.current, '2d');
      } else {
        const overview = computeHeroIsoPose(compiled, camera.aspect);
        snapCameraPose(camera, controls, overview.pos, overview.target, overview.fov);
        blueprintMorph.skip(builtRef.current, '3d');
      }
      applyOrbitRotate(controls, curView !== '2d', directorLockedRef.current, savedDirectorControlsStateRef.current);
      camera.updateProjectionMatrix();
      if (!directorLockedRef.current) controls.update();
      const smartFx = smartEffectsRef.current, { smartState: sState, theme: sTheme, showWifiCoverage: sWifi } = stateRef.current;
      if (curView === '2d' || shouldPlayMorph) blueprintMorph.skip(builtRef.current, '3d');
      smartFx?.update(sState, 0, 0, sTheme, cutWallIdsRef.current, undefined, sWifi);
      precompileCurrentScene({ force: true });
      if (smartFx) {
        smartFx.root.visible = true;
        if (shouldPlayMorph || curView !== '3d') smartFx.update(darkMorphSmartStateRef.current ?? sState, 0, 0, sTheme, cutWallIdsRef.current, undefined, sWifi, undefined, { holdDark: true });
      }
      if (curView === '2d' || shouldPlayMorph) blueprintMorph.skip(builtRef.current, '2d');
      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        try { rendererRef.current.shadowMap.needsUpdate = true; rendererRef.current.render(sceneRef.current, cameraRef.current); shadowsDirtyRef.current = false; } catch { /* headless */ }
      }
      if (shouldPlayMorph) {
        morphFrameDeltasRef.current = []; lastMorphFrameNowRef.current = 0; wasMorphActiveRef.current = false;
        blueprintMorph.enter3D(stateRef.current.theme, { durationSec: morphDurationRef.current, holdPlanSec: 0.28 });
        markNeedsRender(Math.round((morphDurationRef.current ?? 1.95) * 1000) + 1200);
      } else { markShadowsDirty(); markNeedsRender(1200); }
      onIntroCurtainChangeRef.current?.(false);
    };

    if (useClientWarmup) { morphWarmupActiveRef.current = true; onIntroCurtainChangeRef.current?.(true); }

    const initHeavySubsystems = () => {
      if (compiledGenRef.current !== myGen || !sceneRef.current) return;
      ensureDeferredReadyRef.current = null;
      if (!builtRef.current) {
        glbFadeInsRef.current = [];
        const pendingExternalCount = compiled.resolvedItems.filter((it) => Boolean(GLB_ASSET_OVERRIDES[it.asset.id])).length;
        if (pendingExternalCount > 0) {
          onLoadingProgressRef.current?.({ percent: 12, stage: '正在载入建筑与软装 3D 资产…', loadedCount: 0, totalCount: pendingExternalCount, loadedBytes: 0, totalBytes: 0, done: false, failedCount: 0 });
        }
        const built = buildThreeFloorPlan(compiled, materials, {
          skipEdges: !stateRef.current.showEdges, skipCutGroup: stateRef.current.wallMode === 'full',
          ...(disableRemoteGlbsRef.current ? { glbOverrides: {}, mepGlbOverrides: {}, skipOpeningGlbs: true } : {}),
          onGlbProgress: (snap) => {
            if (compiledGenRef.current !== myGen) return;
            if (snap.done) {
              if (!heavySubsystemsReady) glbAlreadyDoneDuringInit = true;
              else if (morphWarmupActiveRef.current) finishWarmupAndLaunchMorph();
              else if (isHero && smoothedHeroProgressRef.current < 0.05) precompileCurrentScene({ force: true });
            }
            if (snap.done || snap.loadedCount > 0) markNeedsRender(240);
            onLoadingProgressRef.current?.(snap);
          },
          onGlbAssetSwapped: ({ itemId, glbGroup, fromCache }) => {
            if (compiledGenRef.current !== myGen) return;
            const action = resolveTailGlbSwapAction({ warmingUp: morphWarmupActiveRef.current, morphActive: Boolean(blueprintMorphRef.current?.isActive()) });
            if (action === 'immediate_silent') {
              glbGroup.visible = true; glbGroup.scale.set(1, 1, 1); glbGroup.updateMatrix();
              if (stateRef.current.selectedItemId === itemId) setGlbSwapSeq((v) => v + 1);
              return;
            }
            if (action === 'queue_throttled') {
              glbGroup.visible = false; tailGlbDeferredCountRef.current += 1; hasTailGlbSwappedAfterPrecompileRef.current = true;
              tailGlbRevealQueueRef.current.push({ itemId, glbGroup, fromCache }); return;
            }
            hasTailGlbSwappedAfterPrecompileRef.current = true;
            if (!fromCache && isHero) {
              glbGroup.scale.set(0.94, 0.88, 0.94); glbGroup.updateMatrix();
              glbFadeInsRef.current.push({ group: glbGroup, startMs: typeof performance !== 'undefined' ? performance.now() : Date.now(), durationMs: 260 });
            } else { glbGroup.scale.set(1, 1, 1); glbGroup.updateMatrix(); }
            if (stateRef.current.selectedItemId === itemId) setGlbSwapSeq((v) => v + 1);
            markShadowsDirty(); markNeedsRender(480);
          },
        });
        sceneRef.current.add(built.root); builtRef.current = built;
        if (firstPersonActiveRef.current) built.setFirstPersonCeilingMode?.(true);
        if (!firstPersonCeilingRef.current) {
          const ceiling = createFirstPersonCeilingController(compiled);
          ceiling.updateTheme(stateRef.current.theme); ceiling.updateSmartState(stateRef.current.smartState);
          sceneRef.current.add(ceiling.root); firstPersonCeilingRef.current = ceiling;
        }
        if (!luxuryStageRef.current) {
          const luxury = createFirstPersonLuxuryStageController(compiled);
          luxury.updateTheme(stateRef.current.theme); luxury.updateSmartState(stateRef.current.smartState);
          if (isHeroScrubInit && smoothedHeroProgressRef.current < 0.18) luxury.alwaysGroup.visible = false;
          sceneRef.current.add(luxury.root); luxuryStageRef.current = luxury;
        }
        const cur = stateRef.current;
        const cutWalls = built.architecture.setWallDisplayMode(cur.wallMode, camera.position);
        cutWallIdsRef.current = cutWalls;
        built.syncCutawayWallAttachments(cutWalls, compiled.standards.architecture.cutawayWallHeight);
        built.setLightingDesignMode(cur.smartState.lightingDesignMode); built.setAcDesignMode(cur.smartState.acDesignMode);
        built.setLayerVisibility({ ...cur.layers, edges: cur.showEdges });
        built.syncFixtureLights(cur.smartState.lights, cur.theme, cur.mepHighlight);
        built.syncEmbeddedLightStrips(cur.smartState.lightStrips, cur.theme);
        built.architecturalPolish.updateTheme(cur.theme); built.architecturalPolish.setWallMode(cur.wallMode);
        if (isHeroScrubInit && smoothedHeroProgressRef.current < 0.18) {
          built.architecturalPolish.setMorphState(0, 0);
          const fg = built.architecture.group.getObjectByName('room_floors'); if (fg) fg.visible = false;
          const wg = built.architecture.group.getObjectByName('walls_group'); if (wg) wg.visible = false;
          for (const { group } of built.itemGroups.values()) { group.scale.set(0.0001, 0.0001, 0.0001); group.updateMatrix(); }
        }
      }
      if (!pedestalRef.current) {
        const pedestal = createSandboxPedestal(compiled, materials.cyclesLightmapUniforms);
        pedestal.root.updateMatrixWorld(true);
        pedestal.root.traverse((o) => { if (o !== pedestal.root) o.matrixAutoUpdate = false; });
        if (isHeroScrubInit && smoothedHeroProgressRef.current < 0.18) pedestal.root.visible = false;
        sceneRef.current.add(pedestal.root); pedestalRef.current = pedestal;
        if (ground) fitPedestalShadow(ground, compiled);
      }
      ensureStudioEnvReady();
      const mountFx = <T extends { root: THREE.Object3D }>(ref: React.MutableRefObject<T | null>, factory: () => T, heroMinP: number) => {
        if (ref.current) return;
        const inst = factory();
        if (isHero && smoothedHeroProgressRef.current < heroMinP) inst.root.visible = false;
        sceneRef.current!.add(inst.root); ref.current = inst;
      };
      mountFx(smartEffectsRef, () => createSmartEffectsController(compiled, { heroMode: isHero, qualityTier: qualityCfgRef.current.tier }), 0);
      if (builtRef.current) {
        mountFx(poweredResidenceFxRef, () => createPoweredResidenceFxController(compiled, builtRef.current!, smartEffectsRef.current?.root), 0.88);
        mountFx(carHomeFxRef, () => createCarHomeFxController(compiled, builtRef.current!), 0.88);
      }
      mountFx(weatherRef, () => createWeatherSystem(compiled), 0.72);
      heavySubsystemsReady = true;
      if (!useClientWarmup) {
        precompileCurrentScene(); markShadowsDirty();
        if (!isHero || smoothedHeroProgressRef.current >= 0.05) markNeedsRender(120);
      }
    };

    if (isHeroScrubInit && liveInitHeroP <= 0.05) {
      const pendingExternalCount = compiled.resolvedItems.filter((it) => Boolean(GLB_ASSET_OVERRIDES[it.asset.id])).length;
      onLoadingProgressRef.current?.({
        percent: pendingExternalCount > 0 ? 10 : 100, stage: pendingExternalCount > 0 ? '正在启动 3D 引擎' : '正在点亮暗夜无主灯',
        loadedCount: 0, totalCount: pendingExternalCount, loadedBytes: 0, totalBytes: 0, done: pendingExternalCount === 0, failedCount: 0,
      });
      ensureDeferredReadyRef.current = initHeavySubsystems;
      deferredInitTimerRef.current = window.setTimeout(() => { deferredInitTimerRef.current = 0; initHeavySubsystems(); }, 20);
    } else initHeavySubsystems();

    if (useClientWarmup) {
      morphWarmupTimerRef.current = window.setTimeout(finishWarmupAndLaunchMorph, glbAlreadyDoneDuringInit ? 16 : CLIENT_MORPH_WARMUP_MAX_MS);
      return;
    }

    if (isHeroScrubInit || viewDimensionRef.current === '2d' || autoPlayMorphRef.current) {
      snapCameraPose(camera, controls, planPose.pos, planPose.target, planPose.fov);
      camAnimRef.current.active = false;
      applyOrbitRotate(controls, !isHeroScrubInit && viewDimensionRef.current !== '2d', directorLockedRef.current, savedDirectorControlsStateRef.current);
      if (!isHeroScrubInit && viewDimensionRef.current === '2d') blueprintMorph.skip(builtRef.current, '2d');
      else if (!isHeroScrubInit && autoPlayMorphRef.current) blueprintMorph.enter3D(stateRef.current.theme, { durationSec: morphDurationRef.current, holdPlanSec: 0.55 });
    } else {
      const overview = computeHeroIsoPose(compiled, camera.aspect);
      snapCameraPose(camera, controls, overview.pos, overview.target, overview.fov);
      applyOrbitRotate(controls, true, directorLockedRef.current, savedDirectorControlsStateRef.current);
      if (builtRef.current && stateRef.current.wallMode === 'cutaway') {
        const cutWalls = builtRef.current.architecture.setWallDisplayMode('cutaway', camera.position);
        cutWallIdsRef.current = cutWalls;
        builtRef.current.syncCutawayWallAttachments(cutWalls, compiled.standards.architecture.cutawayWallHeight);
      }
    }
    camera.updateProjectionMatrix();
    if (!isHeroScrubInit && !directorLockedRef.current) controls.update();
    if (stateRef.current.warmupBeforeMorph) onIntroCurtainChangeRef.current?.(false);
    markShadowsDirty(); markNeedsRender(isHero ? 250 : autoPlayMorphRef.current ? 3200 : 1800);
  }, [compiled, standby, markNeedsRender, markShadowsDirty, ensureStudioEnvReady, precompileCurrentScene]);

  const prepareStandaloneMorph = useCallback(() => {
    darkMorphSmartStateRef.current = buildDarkMorphState(stateRef.current.smartState);
    camAnimRef.current.active = false;
    if (isStandaloneViewDimensionMorphAllowed(heroExternalProgressRef.current?.current, stateRef.current.heroProgress)) {
      if (ensureDeferredReadyRef.current) { ensureStudioEnvReady(); ensureDeferredReadyRef.current(); }
      if (pedestalRef.current) { pedestalRef.current.root.visible = true; pedestalRef.current.root.scale.set(1, 1, 1); }
    }
  }, [ensureStudioEnvReady]);

  useEffect(() => {
    if (prevViewDimensionRef.current === viewDimension) return;
    prevViewDimensionRef.current = viewDimension;
    if (directorLockedRef.current) {
      blueprintMorphRef.current?.skip(builtRef.current, viewDimension);
      markNeedsRender(200);
      return;
    }
    if (!isStandaloneViewDimensionMorphAllowed(heroExternalProgressRef.current?.current, stateRef.current.heroProgress)) return;
    const morph = blueprintMorphRef.current, camera = cameraRef.current, controls = controlsRef.current;
    if (!morph || !camera || !controls) return;
    prepareStandaloneMorph();
    if (viewDimension === '2d') {
      if (morphWarmupActiveRef.current) {
        clearTimerRef(morphWarmupTimerRef); morphWarmupActiveRef.current = false;
        const planPose = morph.getPlanCameraPose();
        snapCameraPose(camera, controls, planPose.pos, planPose.target, planPose.fov); camera.updateProjectionMatrix();
        morph.skip(builtRef.current, '2d'); precompileCurrentScene({ force: true });
        onIntroCurtainChangeRef.current?.(false); markNeedsRender(600); return;
      }
      morph.exitTo2D(stateRef.current.theme, camera.position, controls.target, camera.fov, { durationSec: morphDurationRef.current });
      markNeedsRender(Math.round((morphDurationRef.current ?? 1.4) * 1000) + 600);
    } else {
      if (morphWarmupActiveRef.current) return;
      applyOrbitRotate(controls, true, directorLockedRef.current, savedDirectorControlsStateRef.current);
      morph.enter3D(stateRef.current.theme, { durationSec: morphDurationRef.current, holdPlanSec: 0.08 });
      markNeedsRender(Math.round((morphDurationRef.current ?? 1.95) * 1000) + 900);
    }
  }, [viewDimension, prepareStandaloneMorph, markNeedsRender, precompileCurrentScene]);

  useEffect(() => {
    if (morphTrigger <= 0 || morphWarmupActiveRef.current || directorLockedRef.current) return;
    const morph = blueprintMorphRef.current, controls = controlsRef.current;
    if (!morph) return;
    prepareStandaloneMorph();
    if (controls) applyOrbitRotate(controls, true, directorLockedRef.current, savedDirectorControlsStateRef.current);
    morph.enter3D(stateRef.current.theme, { durationSec: morphDurationRef.current, holdPlanSec: 0.45 });
    markNeedsRender(Math.round((morphDurationRef.current ?? 2.4) * 1000) + 900);
  }, [morphTrigger, prepareStandaloneMorph, markNeedsRender]);

  const appliedOverridesRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const built = builtRef.current;
    if (!built) return;
    const nextMap = itemColorOverrides ?? {}, prevMap = appliedOverridesRef.current;
    for (const prevId of Object.keys(prevMap)) if (!(prevId in nextMap)) built.setItemColorOverride(prevId, null);
    for (const [id, hex] of Object.entries(nextMap)) built.setItemColorOverride(id, hex);
    appliedOverridesRef.current = { ...nextMap };
    markNeedsRender(800);
  }, [itemColorOverrides, compiled, markNeedsRender]);

  const prevThemeEffectRef = useRef<StudioTheme | null>(null);
  useEffect(() => {
    const changed = prevThemeEffectRef.current !== null && prevThemeEffectRef.current !== theme;
    prevThemeEffectRef.current = theme;
    materialsRef.current?.setTheme(theme);
    if (changed) builtRef.current?.invalidateSettledBatch?.();
    markShadowsDirty(); markNeedsRender(heroBurstMs(1800));
  }, [theme, markShadowsDirty, markNeedsRender, heroBurstMs]);

  const prevTranslucentEffectRef = useRef<boolean | null>(null);
  useEffect(() => {
    const changed = prevTranslucentEffectRef.current !== null && prevTranslucentEffectRef.current !== translucentMode;
    prevTranslucentEffectRef.current = translucentMode;
    if (!stateRef.current.embedHero) { curTranslucentFactorRef.current = translucentMode ? 1 : 0; materialsRef.current?.setTranslucentMode(translucentMode); }
    if (changed) builtRef.current?.invalidateSettledBatch?.();
    markShadowsDirty(); markNeedsRender(heroBurstMs(900));
  }, [translucentMode, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => { materialsRef.current?.setMepHighlight(mepHighlight); markNeedsRender(heroBurstMs(600)); }, [mepHighlight, activeRoomId, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    const built = builtRef.current, camera = cameraRef.current;
    if (!built || !camera) return;
    const cutWalls = built.architecture.setWallDisplayMode(wallMode, camera.position);
    cutWallIdsRef.current = cutWalls;
    built.syncCutawayWallAttachments(cutWalls, compiled.standards.architecture.cutawayWallHeight);
    markShadowsDirty(); markNeedsRender(heroBurstMs(900));
  }, [wallMode, compiled, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => { builtRef.current?.setLayerVisibility({ ...layers, edges: showEdges }); markShadowsDirty(); markNeedsRender(heroBurstMs(600)); }, [layers, showEdges, markShadowsDirty, markNeedsRender, heroBurstMs]);
  useEffect(() => { builtRef.current?.setLightingDesignMode(smartState.lightingDesignMode); markShadowsDirty(); markNeedsRender(heroBurstMs(900)); }, [smartState.lightingDesignMode, compiled, markShadowsDirty, markNeedsRender, heroBurstMs]);
  useEffect(() => { builtRef.current?.setAcDesignMode(smartState.acDesignMode); markShadowsDirty(); markNeedsRender(heroBurstMs(900)); }, [smartState.acDesignMode, compiled, markShadowsDirty, markNeedsRender, heroBurstMs]);
  useEffect(() => { markNeedsRender(heroBurstMs(400)); }, [showAnnotations, showWifiCoverage, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    const prev = lastCamPresetTriggerRef.current;
    const userTriggered = prev.preset !== cameraPreset || prev.trigger !== cameraTrigger;
    lastCamPresetTriggerRef.current = { preset: cameraPreset, trigger: cameraTrigger };
    if (!userTriggered && (stateRef.current.embedHero || blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d')) return;
    if (userTriggered) { setDirectorCameraLock(false); camAnimIsDirectorRef.current = false; yieldBreathingAndExit2D(true); }
    const cx = mm(compiled.boundsMm.centerX), cz = mm(compiled.boundsMm.centerY);
    const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
    if (cameraPreset === 'iso') {
      const overview = computeHeroIsoPose(compiled, cameraRef.current?.aspect ?? 1.6);
      if (stateRef.current.embedHero) { heroUserOrbitRef.current = true; heroResetOrbitOnArriveRef.current = true; }
      startCameraFlight(overview.pos, overview.target, overview.fov, 1180);
    } else if (cameraPreset === 'perspective') {
      const dist = span * 1.05;
      startCameraFlight(new THREE.Vector3(cx + dist * 0.76, dist * 0.44, cz + dist * 0.84), new THREE.Vector3(cx, 0.55, cz), 46, 1180);
    } else startCameraFlight(new THREE.Vector3(cx, span * 2.68, cz + 0.08), new THREE.Vector3(cx, 0, cz), 22, 1180);
    markNeedsRender(2400);
  }, [cameraPreset, cameraTrigger, compiled, markNeedsRender, startCameraFlight, yieldBreathingAndExit2D, setDirectorCameraLock]);

  useEffect(() => {
    if (!cinemaCameraPreset || cinemaCameraTrigger <= 0 || cinemaCameraTrigger === lastCinemaTriggerRef.current) return;
    lastCinemaTriggerRef.current = cinemaCameraTrigger;
    setDirectorCameraLock(false); camAnimIsDirectorRef.current = false; yieldBreathingAndExit2D(true);
    const c = containerRef.current;
    const pose = computeCinemaCameraPose(compiled, cinemaCameraPreset, { overviewOverride: computeHeroIsoPose(compiled, c ? c.clientWidth / Math.max(1, c.clientHeight) : 1.6) });
    if (stateRef.current.embedHero) { heroUserOrbitRef.current = true; heroResetOrbitOnArriveRef.current = cinemaCameraPreset === 'overview'; }
    startCameraFlight(pose.pos, pose.target, pose.fov, pose.durationMs);
    markNeedsRender(2400);
  }, [cinemaCameraPreset, cinemaCameraTrigger, compiled, markNeedsRender, startCameraFlight, yieldBreathingAndExit2D, setDirectorCameraLock]);

  useEffect(() => {
    if (!focusPointMm || !cameraRef.current) return;
    setDirectorCameraLock(false); camAnimIsDirectorRef.current = false; yieldBreathingAndExit2D(true);
    if (stateRef.current.embedHero) { heroUserOrbitRef.current = true; heroResetOrbitOnArriveRef.current = false; }
    const focusPose = computeDeviceFocusPose(focusPointMm);
    startCameraFlight(focusPose.pos, focusPose.target, focusPose.fov, focusPose.durationMs);
    markNeedsRender(2600);
  }, [focusPointMm, markNeedsRender, startCameraFlight, yieldBreathingAndExit2D, setDirectorCameraLock]);

  useEffect(() => {
    const prev = prevSmartStateForPulseRef.current;
    prevSmartStateForPulseRef.current = smartState;
    if (suppressNextSmartPulseRef.current) { suppressNextSmartPulseRef.current = false; return; }
    if (firstPersonActiveRef.current) return;
    if (prev && prev.activeScene !== smartState.activeScene) { breathingPermYieldedRef.current = true; breathingActiveRef.current = false; return; }
    const fx = interactionFxRef.current, built = builtRef.current;
    if (!prev || !fx || !built || (embedHero && smoothedHeroProgressRef.current < 0.72)) return;
    const pulseTargets = collectSmartStatePulseTargets(prev, smartState, built, smartEffectsRef.current);
    if (pulseTargets.length > 0 && pulseTargets.length <= 4) {
      built.setSettledBatchEnabled?.(false);
      for (const t of pulseTargets) fx.triggerClickPulse(t.obj, t.color);
      markNeedsRender(650);
    }
  }, [smartState, embedHero, markNeedsRender]);

  useEffect(() => {
    const fx = interactionFxRef.current, built = builtRef.current;
    if (!fx || !built) return;
    const { targetObj, accentColor } = resolveSelectedTargetHighlight(selectedItemId, selectedSmartDevice, built, smartEffectsRef.current);
    fx.setSelectedTarget(targetObj, accentColor);
    markNeedsRender(targetObj ? 1200 : 600);
  }, [selectedItemId, selectedSmartDevice, compiled, glbSwapSeq, markNeedsRender]);

  useEffect(() => {
    if (!onRegisterExportPng && !onRegisterCaptureSnapshot) return;
    const captureSnapshot = (maxWidth = 2560): SnapshotCaptureResult | null => {
      const renderer = rendererRef.current, scene = sceneRef.current, camera = cameraRef.current, container = containerRef.current;
      return renderer && scene && camera && container ? captureViewportSnapshot(renderer, scene, camera, container, stateRef.current.theme, maxWidth) : null;
    };
    const exportPng = () => {
      const result = captureSnapshot(2560);
      if (!result) return;
      const cur = stateRef.current, a = document.createElement('a');
      a.href = result.dataUrl; a.download = `eevee-3d-${cur.theme}-${cur.weather}-${Math.round(cur.solarHour)}h.png`; a.click();
    };
    onRegisterExportPng?.(exportPng); onRegisterCaptureSnapshot?.(captureSnapshot);
    return () => { onRegisterExportPng?.(null); onRegisterCaptureSnapshot?.(null); };
  }, [onRegisterExportPng, onRegisterCaptureSnapshot]);

  useEffect(() => {
    if (!onRegisterReelBridge) return;
    const posScratch = new THREE.Vector3(), targetScratch = new THREE.Vector3();
    const bridge: ViewportReelBridge = {
      getCanvas: () => rendererRef.current?.domElement ?? null,
      getViewportSize: () => ({ width: containerRef.current?.clientWidth || window.innerWidth, height: containerRef.current?.clientHeight || window.innerHeight }),
      getCameraPose: () => {
        const cam = cameraRef.current, ctrl = controlsRef.current;
        if (!cam || !ctrl) return null;
        return { position: [cam.position.x, cam.position.y, cam.position.z], target: [ctrl.target.x, ctrl.target.y, ctrl.target.z], fov: cam.fov };
      },
      setCameraPose: (pose) => {
        const cam = cameraRef.current, ctrl = controlsRef.current;
        if (!cam || !ctrl) return;
        camAnimRef.current.active = false; camAnimIsDirectorRef.current = false;
        snapCameraPose(cam, ctrl, posScratch.set(...pose.position), targetScratch.set(...pose.target), pose.fov, true);
      },
      setRecordingLock: (locked) => {
        setDirectorCameraLock(locked);
        if (locked) { breathingPermYieldedRef.current = true; breathingActiveRef.current = false; camAnimRef.current.active = false; camAnimIsDirectorRef.current = false; }
        markNeedsRender(locked ? 600 : 800);
      },
      ensure3dReady: () => {
        if (ensureDeferredReadyRef.current) { ensureStudioEnvReady(); ensureDeferredReadyRef.current(); }
        if (blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d') {
          blueprintMorphRef.current?.skip(builtRef.current, '3d');
        }
        prevViewDimensionRef.current = '3d';
        viewDimensionRef.current = '3d';
      },
      restoreViewDimension: (dim) => {
        if (blueprintMorphRef.current?.isActive() || viewDimensionRef.current !== dim) {
          blueprintMorphRef.current?.skip(builtRef.current, dim);
        }
        prevViewDimensionRef.current = dim;
        viewDimensionRef.current = dim;
        markNeedsRender(400);
      },
      renderFrameNow: (forceShadows = false) => {
        const r = rendererRef.current, s = sceneRef.current, c = cameraRef.current;
        if (!r || !s || !c) return;
        markNeedsRender(400);
        if (forceShadows) { r.shadowMap.needsUpdate = true; shadowsDirtyRef.current = false; }
        r.render(s, c);
      },
    };
    onRegisterReelBridge(bridge);
    return () => onRegisterReelBridge(null);
  }, [onRegisterReelBridge, ensureStudioEnvReady, markNeedsRender, setDirectorCameraLock]);

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const roomId = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-room-id]')?.dataset.roomId;
    if (roomId && onSelectRoom) onSelectRoom(roomId);
  };

  const handleSkipMorph = () => {
    const morph = blueprintMorphRef.current;
    if (!morph?.isActive()) return;
    const targetMode = morph.getViewMode();
    morph.skip(builtRef.current, targetMode);
    const pose = targetMode === '2d' ? morph.getPlanCameraPose() : computeHeroIsoPose(compiled, cameraRef.current?.aspect ?? 1.6);
    startCameraFlight(pose.pos, pose.target, pose.fov, 650);
    const dir = morph.getStatus().direction;
    lastMorphHudRef.current = { active: false, viewMode: targetMode, direction: dir, stageId: targetMode === '2d' ? 'plan_2d' : 'complete' };
    setMorphHud({ active: false, viewMode: targetMode, direction: dir, stageLabel: '' });
    markNeedsRender(1800);
  };

  return (
    <div className="viewport-root" onWheel={embedHero && onHeroWheel ? (e) => { if (!heroFreeExploreRef.current && !firstPersonActiveRef.current) onHeroWheel(e.deltaY); } : undefined}>
      <div ref={containerRef} className="viewport-canvas" />
      <div ref={hoverTipRef} className="powered-hover-tip" role="tooltip" style={{ opacity: 0, visibility: 'hidden', display: fpClean && fpRadarVisible ? 'none' : undefined }}>
        <span data-role="title" className="powered-hover-tip-title" />
        <span data-role="hint" className="powered-hover-tip-hint" />
      </div>
      <svg ref={svgOverlayRef} className="callout-svg" style={fpClean && fpRadarVisible ? { display: 'none' } : undefined} />
      <div ref={labelsContainerRef} className="callout-layer" onClick={handleOverlayClick} style={fpClean && fpRadarVisible ? { display: 'none' } : undefined} />
      <FirstPersonReticleOverlay ref={reticleRef} visible={fpFreeWalkVisible && !fpClean} />
      <FirstPersonRadarMinimap
        ref={radarRef} compiled={compiled} visible={fpRadarVisible && !fpClean} roomJumps={resolveFreeWalkRoomJumps(compiled)}
        onSelectRoom={(roomId: FirstPersonRoomJumpId) => {
          const tour = firstPersonTourRef.current;
          if (!tour?.isActive()) return;
          tour.jumpToRoom(roomId, {
            onHudChange: (hud) => { setFpFreeWalkVisible(hud.active && hud.mode === 'freewalk'); onFirstPersonTourHudRef.current?.(hud); },
            onTriggerActSmartState: (actKey, actIndex) => onFirstPersonTourActRef.current?.(actKey, actIndex),
            onEnterTour: () => {}, onExitTour: () => {},
          });
          markNeedsRender(1600);
        }}
      />
      {!embedHero && !fpClean && morphHud.active && (
        <div className="morph-stage-hud glass-pill" role="status" aria-live="polite">
          <span className="morph-stage-dot" />
          <span className="morph-stage-badge">{morphHud.direction === 'to_2d' ? '3D → 2D' : '2D → 3D'}</span>
          <span className="morph-stage-label">{morphHud.stageLabel}</span>
          <div className="morph-progress-track"><div ref={morphBarRef} className="morph-progress-fill" /></div>
          <button type="button" className="morph-skip-btn" onClick={handleSkipMorph} title="跳过过渡动画">跳过</button>
        </div>
      )}
      {!embedHero && !morphHud.active && morphHud.viewMode === '2d' && (
        <div className="morph-stage-hud morph-2d-bar glass-pill">
          <span className="morph-stage-badge">2D 建筑平面图</span>
          <span className="morph-stage-hint">拖动平移 · 滚轮缩放 · 快捷键 T</span>
          <button type="button" className="morph-enter-3d-btn" onClick={() => onViewDimensionChange?.('3d')}>升维进入 3D →</button>
        </div>
      )}
    </div>
  );
};

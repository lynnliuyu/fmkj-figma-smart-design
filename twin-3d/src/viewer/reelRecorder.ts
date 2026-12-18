import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { computeCinemaCameraPose } from '../core/cinemaCameras';
import type { CompiledFloorPlan, StudioTheme, WallDisplayMode, WeatherType } from '../core/types';
import type { FloorPlanStudioEngine, StudioEngineSnapshot } from '../sdk/FloorPlanStudioEngine';
import type { ViewDimensionMode } from '../smart/blueprintMorph3D';
import type { SmartHomeState, SmartSceneId } from '../smart/smartHomeTypes';
import { computeHeroIsoPose, SNAPSHOT_BG_STOPS } from './viewportHeroFraming';

export const DEFAULT_REEL_DURATION_SEC = 10;
export const DEFAULT_REEL_FPS = 30;
const REEL_PROGRESS_THROTTLE_MS = 100;
const REEL_MAX_WIDTH = 1600;
const REEL_MAX_HEIGHT = 1080;
const REEL_MIN_DIM = 320;
const REEL_VIDEO_BITRATE = 4_500_000;

export type ReelStageId = 'orbit' | 'focus' | 'pullback';
export type ReelExtension = 'mp4' | 'webm';
export type ReelErrorCode = 'unsupported' | 'cancelled' | 'busy' | 'not_ready' | 'failed';

export interface ReelMimeSelection {
  mimeType: string;
  extension: ReelExtension;
}

export const REEL_MIME_CANDIDATES: readonly ReelMimeSelection[] = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
] as const;

export interface ViewportCameraPoseSnapshot {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface ViewportReelBridge {
  getCanvas: () => HTMLCanvasElement | null;
  getViewportSize: () => { width: number; height: number };
  getCameraPose: () => ViewportCameraPoseSnapshot | null;
  setCameraPose: (pose: ViewportCameraPoseSnapshot) => void;
  setRecordingLock: (locked: boolean) => void;
  ensure3dReady: () => void;
  restoreViewDimension?: (dim: ViewDimensionMode) => void;
  renderFrameNow: (forceShadows?: boolean) => void;
}

export interface ReelChoreographySample {
  pose: ViewportCameraPoseSnapshot;
  stage: ReelStageId;
  sceneCue: SmartSceneId;
}

export interface MediaRecorderLike {
  readonly state: string;
  readonly mimeType?: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  onerror: ((ev: unknown) => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface MediaRecorderCtorLike {
  new (stream: MediaStream, options?: MediaRecorderOptions): MediaRecorderLike;
  isTypeSupported?: (mimeType: string) => boolean;
}

export interface ReelRecorderDeps {
  getBridge: () => ViewportReelBridge | null;
  getCompiled: () => CompiledFloorPlan;
  getTheme: () => StudioTheme;
  onEnterRecording: () => void;
  onExitRecording: () => void;
  onApplySceneCue: (sceneId: SmartSceneId) => void;
  onProgress: (payload: {
    requestId: string;
    elapsedSec: number;
    durationSec: number;
    progress: number;
    stage: ReelStageId;
    sceneCue?: string;
  }) => void;
  onReady: (payload: {
    requestId: string;
    mimeType: string;
    extension: ReelExtension;
    durationSec: number;
    width: number;
    height: number;
    sizeBytes: number;
    buffer: ArrayBuffer;
  }) => void;
  onError: (payload: { requestId: string; code: ReelErrorCode; error: string }) => void;
  mediaRecorderCtor?: MediaRecorderCtorLike | null;
  createCanvas?: () => HTMLCanvasElement;
  now?: () => number;
}

export function selectSupportedReelMimeType(
  recorderCtor: Pick<MediaRecorderCtorLike, 'isTypeSupported'> | null | undefined =
    typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined,
): ReelMimeSelection | null {
  if (!recorderCtor) return null;
  if (typeof recorderCtor.isTypeSupported !== 'function') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }
  for (const candidate of REEL_MIME_CANDIDATES) {
    try {
      if (recorderCtor.isTypeSupported(candidate.mimeType)) return candidate;
    } catch {
      /* continue probing */
    }
  }
  return null;
}

export function inferReelExtension(mimeType: string, fallback: ReelExtension = 'webm'): ReelExtension {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  return fallback;
}

export function computeReelDimensions(
  rawWidth: number,
  rawHeight: number,
  maxWidth = REEL_MAX_WIDTH,
  maxHeight = REEL_MAX_HEIGHT,
): { width: number; height: number } {
  const safeW = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 1280;
  const safeH = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : 800;
  const scale = Math.min(1, maxWidth / safeW, maxHeight / safeH);
  const even = (val: number) => Math.max(REEL_MIN_DIM, Math.round((val * scale) / 2) * 2);
  return { width: even(safeW), height: even(safeH) };
}

function smootherstep(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

function rotateAroundTargetXZ(
  pos: THREE.Vector3,
  target: THREE.Vector3,
  yawDeg: number,
  heightScale = 1,
): THREE.Vector3 {
  const dx = pos.x - target.x;
  const dz = pos.z - target.z;
  const rad = THREE.MathUtils.degToRad(yawDeg);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return new THREE.Vector3(
    target.x + dx * c - dz * s,
    target.y + (pos.y - target.y) * heightScale,
    target.z + dx * s + dz * c,
  );
}

function lerpPose(
  aPos: THREE.Vector3,
  aTarget: THREE.Vector3,
  aFov: number,
  bPos: THREE.Vector3,
  bTarget: THREE.Vector3,
  bFov: number,
  u: number,
): ViewportCameraPoseSnapshot {
  const k = smootherstep(u);
  const pos = aPos.clone().lerp(bPos, k);
  const target = aTarget.clone().lerp(bTarget, k);
  const fov = aFov + (bFov - aFov) * k;
  return {
    position: [Number(pos.x.toFixed(4)), Number(pos.y.toFixed(4)), Number(pos.z.toFixed(4))],
    target: [Number(target.x.toFixed(4)), Number(target.y.toFixed(4)), Number(target.z.toFixed(4))],
    fov: Number(fov.toFixed(2)),
  };
}

/**
 * 10 秒 3D 电影级三段运镜编排（纯函数，可直接单测验证）：
 * - 0.0s–3.5s (orbit)：黄金俯瞰角顺滑环绕（暖光归家情景展示全屋精装与洗墙光影）；
 * - 3.5s–7.0s (focus)：平滑推镜聚焦主客厅核心区，并在 ~4.0s 触发「影院」真实灯光氛围切换；
 * - 7.0s–10.0s (pullback)：优雅拉升全景收尾定格。
 */
export function evaluateReelChoreography(
  compiled: CompiledFloorPlan,
  aspect: number,
  elapsedSec: number,
  durationSec = DEFAULT_REEL_DURATION_SEC,
): ReelChoreographySample {
  const total = Math.max(3, durationSec);
  const tNorm = Math.max(0, Math.min(1, elapsedSec / total));
  const overview = computeHeroIsoPose(compiled, aspect);
  const living = computeCinemaCameraPose(compiled, 'living_golden', { overviewOverride: overview });

  const act1End = 0.35;
  const act2End = 0.7;
  const cueThreshold = 0.4;
  const sceneCue: SmartSceneId = tNorm >= cueThreshold ? 'cinema' : 'home';

  const orbitStartPos = rotateAroundTargetXZ(overview.pos, overview.target, -18, 1.03);
  const orbitEndPos = rotateAroundTargetXZ(overview.pos, overview.target, 14, 0.98);
  const focusArrivePos = rotateAroundTargetXZ(living.pos, living.target, -8, 0.97);
  const focusEndPos = rotateAroundTargetXZ(living.pos, living.target, 12, 0.94);

  if (tNorm < act1End) {
    const localU = tNorm / act1End;
    const yawDeg = -18 + 32 * smootherstep(localU);
    const heightScale = 1.03 - 0.05 * smootherstep(localU);
    const pos = rotateAroundTargetXZ(overview.pos, overview.target, yawDeg, heightScale);
    return {
      stage: 'orbit',
      sceneCue,
      pose: {
        position: [Number(pos.x.toFixed(4)), Number(pos.y.toFixed(4)), Number(pos.z.toFixed(4))],
        target: [
          Number(overview.target.x.toFixed(4)),
          Number(overview.target.y.toFixed(4)),
          Number(overview.target.z.toFixed(4)),
        ],
        fov: overview.fov,
      },
    };
  }

  if (tNorm < act2End) {
    const localU = (tNorm - act1End) / (act2End - act1End);
    const dollySplit = 0.48;
    if (localU < dollySplit) {
      return {
        stage: 'focus',
        sceneCue,
        pose: lerpPose(
          orbitEndPos,
          overview.target,
          overview.fov,
          focusArrivePos,
          living.target,
          living.fov,
          localU / dollySplit,
        ),
      };
    }
    const glideU = (localU - dollySplit) / (1 - dollySplit);
    const yawDeg = -8 + 20 * smootherstep(glideU);
    const heightScale = 0.97 - 0.03 * smootherstep(glideU);
    const pos = rotateAroundTargetXZ(living.pos, living.target, yawDeg, heightScale);
    return {
      stage: 'focus',
      sceneCue,
      pose: {
        position: [Number(pos.x.toFixed(4)), Number(pos.y.toFixed(4)), Number(pos.z.toFixed(4))],
        target: [
          Number(living.target.x.toFixed(4)),
          Number(living.target.y.toFixed(4)),
          Number(living.target.z.toFixed(4)),
        ],
        fov: living.fov,
      },
    };
  }

  const pullU = (tNorm - act2End) / (1 - act2End);
  const closingPose = lerpPose(
    focusEndPos,
    living.target,
    living.fov,
    overview.pos,
    overview.target,
    overview.fov,
    pullU,
  );
  // Subtle opening/closing elegance — ensure orbitStartPos is not unused while keeping Act 3 iconic
  void orbitStartPos;
  return { stage: 'pullback', sceneCue, pose: closingPose };
}

function paintCompositeFrame(
  ctx: CanvasRenderingContext2D,
  webglCanvas: HTMLCanvasElement,
  width: number,
  height: number,
  theme: StudioTheme,
): void {
  const [c0, c1, c2] = SNAPSHOT_BG_STOPS[theme] ?? SNAPSHOT_BG_STOPS.night;
  const grad = ctx.createRadialGradient(
    width * 0.52,
    height * 0.44,
    width * 0.04,
    width * 0.52,
    height * 0.48,
    width * 0.78,
  );
  grad.addColorStop(0, c0);
  grad.addColorStop(0.55, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(webglCanvas, 0, 0, width, height);
}

interface ActiveReelSession {
  requestId: string;
  durationSec: number;
  width: number;
  height: number;
  mimeSelection: ReelMimeSelection;
  recordCanvas: HTMLCanvasElement;
  stream: MediaStream;
  recorder: MediaRecorderLike;
  chunks: Blob[];
  savedPose: ViewportCameraPoseSnapshot | null;
  rafId: number;
  backupTimerId: ReturnType<typeof setTimeout> | null;
  cancelled: boolean;
  settled: boolean;
  appliedCue: SmartSceneId | null;
  shadowBoostUntilMs: number;
  lastProgressEmitMs: number;
}

export class ReelRecorderController {
  private session: ActiveReelSession | null = null;

  constructor(private readonly deps: ReelRecorderDeps) {}

  isRecording(): boolean {
    return this.session !== null;
  }

  start(opts: { requestId: string; durationSec?: number; fps?: number }): void {
    const { requestId } = opts;
    if (this.session) {
      this.deps.onError({ requestId, code: 'busy', error: '当前正在录制 3D 漫游视频，请先等待完成或取消' });
      return;
    }

    const bridge = this.deps.getBridge();
    const webglCanvas = bridge?.getCanvas() ?? null;
    if (!bridge || !webglCanvas) {
      this.deps.onError({ requestId, code: 'not_ready', error: '3D 视口尚未就绪，请稍后再试' });
      return;
    }

    const recorderCtor =
      this.deps.mediaRecorderCtor !== undefined
        ? this.deps.mediaRecorderCtor
        : typeof MediaRecorder !== 'undefined'
          ? (MediaRecorder as unknown as MediaRecorderCtorLike)
          : null;
    const mimeSelection = selectSupportedReelMimeType(recorderCtor);
    const makeCanvas =
      this.deps.createCanvas ?? (() => document.createElement('canvas'));
    const recordCanvas = makeCanvas();
    const hasCaptureStream = typeof recordCanvas.captureStream === 'function';

    if (!recorderCtor || !mimeSelection || !hasCaptureStream) {
      this.deps.onError({
        requestId,
        code: 'unsupported',
        error: '当前浏览器暂不支持本地视频录制，建议使用 Eevee 桌面客户端或新版 Chrome / Edge',
      });
      return;
    }

    const ctx = recordCanvas.getContext('2d');
    if (!ctx) {
      this.deps.onError({
        requestId,
        code: 'unsupported',
        error: '当前环境无法初始化视频合成画布，请刷新后重试',
      });
      return;
    }

    const durationSec = Math.max(3, Math.min(20, opts.durationSec ?? DEFAULT_REEL_DURATION_SEC));
    const fps = Math.max(15, Math.min(60, opts.fps ?? DEFAULT_REEL_FPS));
    const vpSize = bridge.getViewportSize();
    const { width, height } = computeReelDimensions(vpSize.width, vpSize.height);
    recordCanvas.width = width;
    recordCanvas.height = height;

    let stream: MediaStream | null = null;
    let recorder: MediaRecorderLike;
    try {
      stream = recordCanvas.captureStream(fps);
      const recOpts: MediaRecorderOptions = {
        mimeType: mimeSelection.mimeType,
        videoBitsPerSecond: REEL_VIDEO_BITRATE,
      };
      try {
        recorder = new recorderCtor(stream, recOpts);
      } catch {
        recorder = new recorderCtor(stream, { mimeType: mimeSelection.mimeType });
      }
    } catch {
      if (stream) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            /* ignore track stop error */
          }
        }
      }
      recordCanvas.width = 0;
      recordCanvas.height = 0;
      this.deps.onError({
        requestId,
        code: 'unsupported',
        error: '当前环境启动视频编码器失败，建议使用 Eevee 桌面客户端或新版 Chrome / Edge',
      });
      return;
    }

    const savedPose = bridge.getCameraPose();
    this.deps.onEnterRecording();
    bridge.ensure3dReady();
    bridge.setRecordingLock(true);

    const aspect = width / Math.max(1, height);
    const initialSample = evaluateReelChoreography(this.deps.getCompiled(), aspect, 0, durationSec);
    this.deps.onApplySceneCue(initialSample.sceneCue);
    bridge.setCameraPose(initialSample.pose);
    bridge.renderFrameNow(true);
    paintCompositeFrame(ctx, webglCanvas, width, height, this.deps.getTheme());

    const nowFn = this.deps.now ?? (() => performance.now());
    const startMs = nowFn();
    const session: ActiveReelSession = {
      requestId,
      durationSec,
      width,
      height,
      mimeSelection,
      recordCanvas,
      stream,
      recorder,
      chunks: [],
      savedPose,
      rafId: 0,
      backupTimerId: null,
      cancelled: false,
      settled: false,
      appliedCue: initialSample.sceneCue,
      shadowBoostUntilMs: startMs + 450,
      lastProgressEmitMs: startMs,
    };
    this.session = session;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0 && !session.cancelled) {
        session.chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      if (session.settled) return;
      this.teardownSession(session, true);
      this.deps.onError({ requestId, code: 'failed', error: '录制过程中编码器异常中断，请重试' });
    };

    recorder.onstop = () => {
      void this.finalizeStoppedSession(session);
    };

    try {
      recorder.start(250);
    } catch {
      this.teardownSession(session, true);
      this.deps.onError({ requestId, code: 'failed', error: '无法启动本地视频录制，请刷新页面后重试' });
      return;
    }

    this.deps.onProgress({
      requestId,
      elapsedSec: 0,
      durationSec,
      progress: 0,
      stage: initialSample.stage,
      sceneCue: initialSample.sceneCue,
    });

    const stopRecording = () => {
      if (session.settled) return;
      if (session.rafId) {
        cancelAnimationFrame(session.rafId);
        session.rafId = 0;
      }
      if (session.backupTimerId !== null) {
        clearTimeout(session.backupTimerId);
        session.backupTimerId = null;
      }
      try {
        if (session.recorder.state !== 'inactive') session.recorder.stop();
        else void this.finalizeStoppedSession(session);
      } catch {
        this.teardownSession(session, true);
        this.deps.onError({ requestId, code: 'failed', error: '结束视频录制失败，请重试' });
      }
    };

    const tick = () => {
      if (this.session !== session || session.settled || session.cancelled) return;
      const curMs = nowFn();
      const elapsedSec = Math.min(durationSec, Math.max(0, (curMs - startMs) / 1000));
      const curBridge = this.deps.getBridge();
      const curWebgl = curBridge?.getCanvas() ?? null;
      if (!curBridge || !curWebgl) {
        this.cancel(requestId, 'failed', '3D 画布已卸载，录制已中断');
        return;
      }

      const sample = evaluateReelChoreography(this.deps.getCompiled(), aspect, elapsedSec, durationSec);
      if (sample.sceneCue !== session.appliedCue) {
        session.appliedCue = sample.sceneCue;
        session.shadowBoostUntilMs = curMs + 700;
        this.deps.onApplySceneCue(sample.sceneCue);
      }

      curBridge.setCameraPose(sample.pose);
      curBridge.renderFrameNow(curMs <= session.shadowBoostUntilMs);
      paintCompositeFrame(ctx, curWebgl, width, height, this.deps.getTheme());

      if (curMs - session.lastProgressEmitMs >= REEL_PROGRESS_THROTTLE_MS || elapsedSec >= durationSec) {
        session.lastProgressEmitMs = curMs;
        this.deps.onProgress({
          requestId,
          elapsedSec: Number(elapsedSec.toFixed(1)),
          durationSec,
          progress: Number(Math.min(1, elapsedSec / durationSec).toFixed(3)),
          stage: sample.stage,
          sceneCue: sample.sceneCue,
        });
      }

      if (elapsedSec >= durationSec) {
        stopRecording();
        return;
      }
      session.rafId = requestAnimationFrame(tick);
    };

    session.rafId = requestAnimationFrame(tick);
    session.backupTimerId = setTimeout(stopRecording, durationSec * 1000 + 450);
  }

  cancel(requestId?: string, code: ReelErrorCode = 'cancelled', error = '已取消录制 3D 漫游视频'): void {
    const session = this.session;
    if (!session) return;
    if (requestId && session.requestId !== requestId) return;
    session.cancelled = true;
    this.teardownSession(session, true);
    this.deps.onError({ requestId: session.requestId, code, error });
  }

  dispose(): void {
    const session = this.session;
    if (!session) return;
    session.cancelled = true;
    this.teardownSession(session, false);
  }

  private restoreViewport(bridge: ViewportReelBridge | null, savedPose: ViewportCameraPoseSnapshot | null): void {
    if (bridge) {
      bridge.setRecordingLock(false);
      if (savedPose) bridge.setCameraPose(savedPose);
      bridge.renderFrameNow(true);
    }
    this.deps.onExitRecording();
  }

  private teardownSession(session: ActiveReelSession, restoreState: boolean): void {
    if (session.settled) return;
    session.settled = true;
    if (this.session === session) this.session = null;
    if (session.rafId) {
      cancelAnimationFrame(session.rafId);
      session.rafId = 0;
    }
    if (session.backupTimerId !== null) {
      clearTimeout(session.backupTimerId);
      session.backupTimerId = null;
    }
    session.recorder.ondataavailable = null;
    session.recorder.onstop = null;
    session.recorder.onerror = null;
    try {
      if (session.recorder.state !== 'inactive') session.recorder.stop();
    } catch {
      /* ignore stop error on teardown */
    }
    for (const track of session.stream.getTracks()) {
      try {
        track.stop();
      } catch {
        /* ignore track stop error */
      }
    }
    session.chunks.length = 0;
    if (restoreState) {
      this.restoreViewport(this.deps.getBridge(), session.savedPose);
    }
    session.recordCanvas.width = 0;
    session.recordCanvas.height = 0;
  }

  private async finalizeStoppedSession(session: ActiveReelSession): Promise<void> {
    if (session.settled || session.cancelled) return;
    const chunks = [...session.chunks];
    const actualMime = session.recorder.mimeType || session.mimeSelection.mimeType || 'video/webm';
    const extension = inferReelExtension(actualMime, session.mimeSelection.extension);
    this.teardownSession(session, true);

    const blob = new Blob(chunks, { type: actualMime });
    if (blob.size <= 0) {
      this.deps.onError({
        requestId: session.requestId,
        code: 'failed',
        error: '未能生成有效视频帧，请稍后重试',
      });
      return;
    }

    try {
      const buffer = await blob.arrayBuffer();
      this.deps.onReady({
        requestId: session.requestId,
        mimeType: actualMime,
        extension,
        durationSec: session.durationSec,
        width: session.width,
        height: session.height,
        sizeBytes: buffer.byteLength,
        buffer,
      });
    } catch {
      this.deps.onError({
        requestId: session.requestId,
        code: 'failed',
        error: '导出视频数据失败，请重试',
      });
    }
  }
}

interface SavedAppReelState {
  wallMode: WallDisplayMode;
  mepHighlight: boolean;
  showAnnotations: boolean;
  viewDimension: ViewDimensionMode;
  smartCollapsed: boolean;
  theme: StudioTheme;
  solarHour: number;
  weather: WeatherType;
  translucentMode: boolean;
  wifiCoverageVisible: boolean;
  smartState: SmartHomeState;
}

export function useAppReelRecorder(opts: {
  engine: FloorPlanStudioEngine;
  reelRequest: StudioEngineSnapshot['reelRequest'];
  wallMode: WallDisplayMode;
  mepHighlight: boolean;
  showAnnotations: boolean;
  viewDimension: ViewDimensionMode;
  smartCollapsed: boolean;
  setWallMode: (v: WallDisplayMode) => void;
  setMepHighlight: (v: boolean) => void;
  setShowAnnotations: (v: boolean) => void;
  setViewDimension: (v: ViewDimensionMode) => void;
  setSmartCollapsed: (v: boolean) => void;
  clearSelectionState: () => void;
  stopFirstPersonTour: () => void;
}) {
  const [isReelRecording, setIsReelRecording] = useState(false);
  const bridgeRef = useRef<ViewportReelBridge | null>(null);
  const savedAppStateRef = useRef<SavedAppReelState | null>(null);
  const lastReqSeqRef = useRef(0);
  const latestRef = useRef(opts);
  latestRef.current = opts;

  const controllerRef = useRef<ReelRecorderController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new ReelRecorderController({
      getBridge: () => bridgeRef.current,
      getCompiled: () => latestRef.current.engine.getSnapshot().compiled,
      getTheme: () => latestRef.current.engine.getSnapshot().theme,
      onEnterRecording: () => {
        const cur = latestRef.current;
        const snap = cur.engine.getSnapshot();
        savedAppStateRef.current = {
          wallMode: cur.wallMode,
          mepHighlight: cur.mepHighlight,
          showAnnotations: cur.showAnnotations,
          viewDimension: cur.viewDimension,
          smartCollapsed: cur.smartCollapsed,
          theme: snap.theme,
          solarHour: snap.solarHour,
          weather: snap.weather,
          translucentMode: snap.translucentMode,
          wifiCoverageVisible: snap.wifiCoverageVisible,
          smartState: snap.smartState,
        };
        cur.stopFirstPersonTour();
        cur.clearSelectionState();
        cur.setSmartCollapsed(true);
        cur.setMepHighlight(false);
        cur.setShowAnnotations(false);
        cur.setViewDimension('3d');
        cur.engine.applyStudioOptions({ wifi: false, showAnnotations: false });
        setIsReelRecording(true);
      },
      onExitRecording: () => {
        setIsReelRecording(false);
        const saved = savedAppStateRef.current;
        savedAppStateRef.current = null;
        if (!saved) return;
        const cur = latestRef.current;
        cur.setWallMode(saved.wallMode);
        cur.setMepHighlight(saved.mepHighlight);
        cur.setShowAnnotations(saved.showAnnotations);
        cur.setViewDimension(saved.viewDimension);
        if (saved.viewDimension === '2d') {
          bridgeRef.current?.restoreViewDimension?.('2d');
        }
        cur.setSmartCollapsed(saved.smartCollapsed);
        cur.engine.applyStudioOptions({
          theme: saved.theme,
          solarHour: saved.solarHour,
          weather: saved.weather,
          translucent: saved.translucentMode,
          wifi: saved.wifiCoverageVisible,
          showAnnotations: saved.showAnnotations,
        });
        cur.engine.restoreSmartStateSnapshot(saved.smartState);
      },
      onApplySceneCue: (sceneId) => {
        latestRef.current.engine.applyLocalTourCommands([{ type: 'scene', sceneId }]);
      },
      onProgress: (payload) => latestRef.current.engine.emitReelProgress(payload),
      onReady: (payload) => latestRef.current.engine.emitReelReady(payload),
      onError: (payload) => latestRef.current.engine.emitReelError(payload),
    });
  }

  useEffect(() => {
    const req = opts.reelRequest;
    if (!req || req.seq === lastReqSeqRef.current) return;
    lastReqSeqRef.current = req.seq;
    if (req.action === 'start') {
      controllerRef.current?.start({
        requestId: req.requestId,
        durationSec: req.durationSec,
        fps: req.fps,
      });
    } else {
      controllerRef.current?.cancel(req.requestId);
    }
  }, [opts.reelRequest]);

  useEffect(() => () => controllerRef.current?.dispose(), []);

  const handleRegisterReelBridge = useCallback((bridge: ViewportReelBridge | null) => {
    bridgeRef.current = bridge;
  }, []);

  const cancelReelRecording = useCallback(() => {
    controllerRef.current?.cancel();
  }, []);

  return { isReelRecording, handleRegisterReelBridge, cancelReelRecording };
}

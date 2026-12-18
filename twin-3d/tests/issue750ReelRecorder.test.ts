import { describe, expect, it, vi } from 'vitest';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import {
  EEVEE_PROTOCOL_VERSION,
  FloorPlanStudioEngine,
  PostMessageTransport,
  parseEeveeInboundMessage,
} from '../src/eevee';
import { getZonePreset } from '../src/presets';
import {
  REEL_MIME_CANDIDATES,
  ReelRecorderController,
  computeReelDimensions,
  evaluateReelChoreography,
  selectSupportedReelMimeType,
  type MediaRecorderCtorLike,
  type MediaRecorderLike,
  type ViewportCameraPoseSnapshot,
  type ViewportReelBridge,
} from '../src/viewer/reelRecorder';

const DEMO_COMPILED = compileFloorPlan(DEMO_FLOOR_PLANS[0], {
  getAsset: getAssetDefinition,
  getPreset: getZonePreset,
});
void ALL_ASSETS;

function makeMockCanvas(withCaptureStream = true) {
  const stopTrack = vi.fn();
  const drawImage = vi.fn();
  const fillRect = vi.fn();
  const addColorStop = vi.fn();
  const createRadialGradient = vi.fn(() => ({ addColorStop }));
  const ctx = {
    createRadialGradient,
    fillStyle: '',
    fillRect,
    drawImage,
  };
  const stream = {
    getTracks: () => [{ stop: stopTrack }],
  } as unknown as MediaStream;
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
    ...(withCaptureStream ? { captureStream: vi.fn(() => stream) } : {}),
  } as unknown as HTMLCanvasElement;
  return { canvas, ctx, drawImage, stopTrack, stream };
}

function makeFakeRecorderCtor(opts: {
  supportedMimes: string[];
  chunkBytes?: Uint8Array<ArrayBuffer>;
  onStart?: (rec: MediaRecorderLike) => void;
}) {
  const instances: Array<{
    rec: MediaRecorderLike;
    stopMock: ReturnType<typeof vi.fn>;
    startMock: ReturnType<typeof vi.fn>;
    options?: MediaRecorderOptions;
  }> = [];

  class FakeMediaRecorder implements MediaRecorderLike {
    static isTypeSupported = (m: string) => opts.supportedMimes.includes(m);
    state = 'inactive';
    mimeType: string;
    ondataavailable: ((ev: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    private readonly stopMock: ReturnType<typeof vi.fn>;
    private readonly startMock: ReturnType<typeof vi.fn>;

    constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
      this.mimeType = options?.mimeType ?? 'video/webm';
      this.startMock = vi.fn(() => {
        this.state = 'recording';
        opts.onStart?.(this);
      });
      this.stopMock = vi.fn(() => {
        if (this.state === 'inactive') return;
        this.state = 'inactive';
        const payload = opts.chunkBytes ?? new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);
        this.ondataavailable?.({ data: new Blob([payload], { type: this.mimeType }) });
        this.onstop?.();
      });
      instances.push({ rec: this, stopMock: this.stopMock, startMock: this.startMock, options });
    }

    start(timeslice?: number): void {
      this.startMock(timeslice);
    }
    stop(): void {
      this.stopMock();
    }
  }

  return { Ctor: FakeMediaRecorder as unknown as MediaRecorderCtorLike, instances };
}

describe('Issue #750 · 客户端 3D 一键录制 10 秒漫游视频（协议、MIME 优先级、三段运镜与录制器闭环）', () => {
  it('协议校验：接受合法 eevee:record_reel / eevee:cancel_reel，拦截非法参数，并以 Transferable 零拷贝发送 eevee:reel_ready', () => {
    const okStart = parseEeveeInboundMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:record_reel',
      requestId: 'reel_1',
      durationSec: 10,
      fps: 30,
    });
    expect(okStart.ok).toBe(true);

    const okCancel = parseEeveeInboundMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:cancel_reel',
      requestId: 'reel_1',
    });
    expect(okCancel.ok).toBe(true);

    const badDur = parseEeveeInboundMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:record_reel',
      requestId: 'reel_bad',
      durationSec: 99,
    });
    expect(badDur.ok).toBe(false);

    const postMessage = vi.fn();
    const transport = new PostMessageTransport({
      targetOrigin: 'https://eevee.local',
      targetWindow: { postMessage } as unknown as Pick<Window, 'postMessage'>,
      listenWindow: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
    });
    const engine = new FloorPlanStudioEngine({ initialPlan: DEMO_FLOOR_PLANS[0] });
    engine.connectTransport(transport);

    expect(
      engine.receiveRawMessage({
        protocol: EEVEE_PROTOCOL_VERSION,
        kind: 'eevee:record_reel',
        requestId: 'reel_req_1',
        durationSec: 10,
        fps: 30,
      }),
    ).toEqual({ ok: true });
    expect(engine.getSnapshot().reelRequest).toMatchObject({
      action: 'start',
      requestId: 'reel_req_1',
      durationSec: 10,
      fps: 30,
    });

    const buf = new ArrayBuffer(16);
    engine.emitReelReady({
      requestId: 'reel_req_1',
      mimeType: 'video/mp4;codecs=avc1.42E01E',
      extension: 'mp4',
      durationSec: 10,
      width: 1440,
      height: 900,
      sizeBytes: 16,
      buffer: buf,
    });
    const readyCall = postMessage.mock.calls.find(
      (c) => (c[0] as { kind?: string })?.kind === 'eevee:reel_ready',
    );
    expect(readyCall).toBeDefined();
    expect(readyCall?.[1]).toBe('https://eevee.local');
    expect(readyCall?.[2]).toEqual([buf]);
    engine.dispose();
  });

  it('MIME 优先级探测严格遵循微信直发 MP4 优先，降级 WebM，全不支持返回 null；分辨率保持 H.264 偶数尺寸', () => {
    expect(REEL_MIME_CANDIDATES.map((c) => c.mimeType)).toEqual([
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm',
    ]);

    expect(
      selectSupportedReelMimeType({
        isTypeSupported: (m) => m === 'video/mp4;codecs=avc1.42E01E' || m === 'video/webm',
      }),
    ).toEqual({ mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' });

    expect(
      selectSupportedReelMimeType({
        isTypeSupported: (m) => m === 'video/mp4' || m === 'video/webm;codecs=vp9',
      }),
    ).toEqual({ mimeType: 'video/mp4', extension: 'mp4' });

    expect(
      selectSupportedReelMimeType({
        isTypeSupported: (m) => m === 'video/webm;codecs=vp9' || m === 'video/webm',
      }),
    ).toEqual({ mimeType: 'video/webm;codecs=vp9', extension: 'webm' });

    expect(selectSupportedReelMimeType({ isTypeSupported: () => false })).toBeNull();
    expect(selectSupportedReelMimeType(null)).toBeNull();

    const d1 = computeReelDimensions(1441, 901);
    expect(d1.width % 2).toBe(0);
    expect(d1.height % 2).toBe(0);
    expect(d1.width).toBeLessThanOrEqual(1600);
    expect(d1.height).toBeLessThanOrEqual(1080);

    const d2 = computeReelDimensions(3840, 2160);
    expect(d2).toEqual({ width: 1600, height: 900 });
  });

  it('三段 10 秒电影运镜编排覆盖黄金环绕 / 客厅推镜+真实情景切换 / 全景拉升收尾', () => {
    const s0 = evaluateReelChoreography(DEMO_COMPILED, 16 / 10, 0, 10);
    const s2 = evaluateReelChoreography(DEMO_COMPILED, 16 / 10, 2.0, 10);
    const s35 = evaluateReelChoreography(DEMO_COMPILED, 16 / 10, 3.5, 10);
    const s55 = evaluateReelChoreography(DEMO_COMPILED, 16 / 10, 5.5, 10);
    const s95 = evaluateReelChoreography(DEMO_COMPILED, 16 / 10, 9.5, 10);

    expect(s0.stage).toBe('orbit');
    expect(s0.sceneCue).toBe('home');
    expect(s2.stage).toBe('orbit');
    expect(s2.sceneCue).toBe('home');
    expect(s35.stage).toBe('focus');
    expect(s35.sceneCue).toBe('home');
    expect(s55.stage).toBe('focus');
    expect(s55.sceneCue).toBe('cinema');
    expect(s95.stage).toBe('pullback');
    expect(s95.sceneCue).toBe('cinema');

    // 相邻关键帧存在真实位移与镜头推拉，绝不静止卡帧
    expect(s0.pose.position).not.toEqual(s2.pose.position);
    expect(s35.pose.position).not.toEqual(s55.pose.position);
    expect(s55.pose.position).not.toEqual(s95.pose.position);
    // 聚焦客厅阶段镜头应显著靠近（更低视角）
    expect(s55.pose.position[1]).toBeLessThan(s0.pose.position[1]);
  });

  it('ReelRecorderController 完整 10 秒录制：同步渲染零黑帧、情景切换、导出 ArrayBuffer 并 100% 复原相机与流轨道', async () => {
    vi.useFakeTimers();
    const rafQueue: Array<FrameRequestCallback> = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    try {
      let curMs = 1000;
      const savedPose: ViewportCameraPoseSnapshot = {
        position: [12, 10, 12],
        target: [1, 0.5, 2],
        fov: 32,
      };
      const poseHistory: ViewportCameraPoseSnapshot[] = [];
      const setRecordingLock = vi.fn();
      const renderFrameNow = vi.fn();
      const ensure3dReady = vi.fn();
      const bridge: ViewportReelBridge = {
        getCanvas: () => ({ width: 1440, height: 900 }) as unknown as HTMLCanvasElement,
        getViewportSize: () => ({ width: 1440, height: 900 }),
        getCameraPose: () => savedPose,
        setCameraPose: (p) => poseHistory.push(p),
        setRecordingLock,
        ensure3dReady,
        renderFrameNow,
      };

      const { canvas, drawImage, stopTrack } = makeMockCanvas(true);
      const { Ctor } = makeFakeRecorderCtor({
        supportedMimes: ['video/mp4;codecs=avc1.42E01E'],
      });

      const onEnterRecording = vi.fn();
      const onExitRecording = vi.fn();
      const appliedCues: string[] = [];
      const progressEvents: Array<{ elapsedSec: number; stage: string }> = [];
      let readyPayload: Parameters<ConstructorParameters<typeof ReelRecorderController>[0]['onReady']>[0] | null = null;
      const onError = vi.fn();

      const ctrl = new ReelRecorderController({
        getBridge: () => bridge,
        getCompiled: () => DEMO_COMPILED,
        getTheme: () => 'night',
        onEnterRecording,
        onExitRecording,
        onApplySceneCue: (cue) => appliedCues.push(cue),
        onProgress: (p) => progressEvents.push({ elapsedSec: p.elapsedSec, stage: p.stage }),
        onReady: (p) => {
          readyPayload = p;
        },
        onError,
        mediaRecorderCtor: Ctor,
        createCanvas: () => canvas,
        now: () => curMs,
      });

      ctrl.start({ requestId: 'reel_full', durationSec: 10, fps: 30 });
      expect(ctrl.isRecording()).toBe(true);
      expect(onEnterRecording).toHaveBeenCalledTimes(1);
      expect(ensure3dReady).toHaveBeenCalledTimes(1);
      expect(setRecordingLock).toHaveBeenCalledWith(true);
      expect(appliedCues).toEqual(['home']);
      expect(renderFrameNow).toHaveBeenCalledTimes(1);
      expect(drawImage).toHaveBeenCalledTimes(1);

      // 模拟推进至 3.5s -> 5.0s（触发 cinema）-> 10.0s（自动结束）
      for (const nextElapsedMs of [3500, 5000, 7500, 10_000]) {
        curMs = 1000 + nextElapsedMs;
        const cb = rafQueue.shift();
        cb?.(curMs);
      }

      // 等 blob.arrayBuffer() 微任务落定
      await Promise.resolve();
      await Promise.resolve();

      expect(appliedCues).toEqual(['home', 'cinema']);
      expect(progressEvents.length).toBeGreaterThanOrEqual(4);
      expect(onError).not.toHaveBeenCalled();
      expect(readyPayload).not.toBeNull();
      expect(readyPayload!.extension).toBe('mp4');
      expect(readyPayload!.mimeType).toBe('video/mp4;codecs=avc1.42E01E');
      expect(readyPayload!.sizeBytes).toBeGreaterThan(0);
      expect(readyPayload!.buffer.byteLength).toBe(readyPayload!.sizeBytes);

      // 100% 释放流轨道、清零离屏画布、解除锁定、复原原始相机视角与场景状态
      expect(stopTrack).toHaveBeenCalledTimes(1);
      expect(canvas.width).toBe(0);
      expect(canvas.height).toBe(0);
      expect(setRecordingLock).toHaveBeenLastCalledWith(false);
      expect(poseHistory[poseHistory.length - 1]).toEqual(savedPose);
      expect(onExitRecording).toHaveBeenCalledTimes(1);
      expect(ctrl.isRecording()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('中途取消录制与不支持环境降级：取消 100% 停轨复原且不导出，不支持环境不崩页并给出清晰中文提示', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 7));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    try {
      const savedPose: ViewportCameraPoseSnapshot = {
        position: [9, 8, 9],
        target: [0, 0.5, 0],
        fov: 32,
      };
      const setCameraPose = vi.fn();
      const setRecordingLock = vi.fn();
      const bridge: ViewportReelBridge = {
        getCanvas: () => ({ width: 1280, height: 720 }) as unknown as HTMLCanvasElement,
        getViewportSize: () => ({ width: 1280, height: 720 }),
        getCameraPose: () => savedPose,
        setCameraPose,
        setRecordingLock,
        ensure3dReady: vi.fn(),
        renderFrameNow: vi.fn(),
      };

      // 1. 不支持环境（无 MediaRecorder）：不进入录制态、不锁相机、友好中文降级
      const unsupportedErr = vi.fn();
      const unsupportedEnter = vi.fn();
      const ctrlUnsupported = new ReelRecorderController({
        getBridge: () => bridge,
        getCompiled: () => DEMO_COMPILED,
        getTheme: () => 'night',
        onEnterRecording: unsupportedEnter,
        onExitRecording: vi.fn(),
        onApplySceneCue: vi.fn(),
        onProgress: vi.fn(),
        onReady: vi.fn(),
        onError: unsupportedErr,
        mediaRecorderCtor: null,
        createCanvas: () => makeMockCanvas(false).canvas,
      });
      ctrlUnsupported.start({ requestId: 'reel_unsup' });
      expect(unsupportedEnter).not.toHaveBeenCalled();
      expect(unsupportedErr).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: 'reel_unsup',
          code: 'unsupported',
          error: expect.stringContaining('暂不支持本地视频录制'),
        }),
      );

      // 2. 录制中途取消：立刻停轨道、复原相机与 UI、不触发 onReady
      const { canvas, stopTrack } = makeMockCanvas(true);
      const { Ctor } = makeFakeRecorderCtor({ supportedMimes: ['video/webm'] });
      const onReady = vi.fn();
      const onError = vi.fn();
      const onExit = vi.fn();
      const ctrlCancel = new ReelRecorderController({
        getBridge: () => bridge,
        getCompiled: () => DEMO_COMPILED,
        getTheme: () => 'night',
        onEnterRecording: vi.fn(),
        onExitRecording: onExit,
        onApplySceneCue: vi.fn(),
        onProgress: vi.fn(),
        onReady,
        onError,
        mediaRecorderCtor: Ctor,
        createCanvas: () => canvas,
      });

      ctrlCancel.start({ requestId: 'reel_cancel' });
      expect(ctrlCancel.isRecording()).toBe(true);
      ctrlCancel.cancel('reel_cancel');
      expect(ctrlCancel.isRecording()).toBe(false);
      expect(stopTrack).toHaveBeenCalledTimes(1);
      expect(setRecordingLock).toHaveBeenLastCalledWith(false);
      expect(setCameraPose).toHaveBeenLastCalledWith(savedPose);
      expect(onExit).toHaveBeenCalledTimes(1);
      expect(onReady).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ requestId: 'reel_cancel', code: 'cancelled' }),
      );
      expect(canvas.width).toBe(0);
      expect(canvas.height).toBe(0);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('Issue #760：captureStream 成功但两次 MediaRecorder 构造均失败时停轨防泄漏并清零离屏画布；teardown 必清画布缓冲', () => {
    const savedPose: ViewportCameraPoseSnapshot = {
      position: [10, 9, 10],
      target: [0, 0.5, 0],
      fov: 32,
    };
    const bridge: ViewportReelBridge = {
      getCanvas: () => ({ width: 1280, height: 720 }) as unknown as HTMLCanvasElement,
      getViewportSize: () => ({ width: 1280, height: 720 }),
      getCameraPose: () => savedPose,
      setCameraPose: vi.fn(),
      setRecordingLock: vi.fn(),
      ensure3dReady: vi.fn(),
      renderFrameNow: vi.fn(),
    };

    // 1. captureStream 成功返回带 track 的流，但两次 new MediaRecorder 均抛出异常
    const { canvas: failCanvas, stopTrack: failStopTrack } = makeMockCanvas(true);
    let ctorAttempts = 0;
    class AlwaysThrowRecorder implements MediaRecorderLike {
      static isTypeSupported = () => true;
      state = 'inactive';
      ondataavailable = null;
      onstop = null;
      onerror = null;
      constructor() {
        ctorAttempts += 1;
        throw new Error('codec init failed');
      }
      start() {}
      stop() {}
    }

    const onEnterFail = vi.fn();
    const onErrorFail = vi.fn();
    const ctrlFail = new ReelRecorderController({
      getBridge: () => bridge,
      getCompiled: () => DEMO_COMPILED,
      getTheme: () => 'night',
      onEnterRecording: onEnterFail,
      onExitRecording: vi.fn(),
      onApplySceneCue: vi.fn(),
      onProgress: vi.fn(),
      onReady: vi.fn(),
      onError: onErrorFail,
      mediaRecorderCtor: AlwaysThrowRecorder as unknown as MediaRecorderCtorLike,
      createCanvas: () => failCanvas,
    });

    ctrlFail.start({ requestId: 'reel_ctor_fail' });
    expect(ctorAttempts).toBe(2);
    expect(failStopTrack).toHaveBeenCalledTimes(1);
    expect(failCanvas.width).toBe(0);
    expect(failCanvas.height).toBe(0);
    expect(onEnterFail).not.toHaveBeenCalled();
    expect(ctrlFail.isRecording()).toBe(false);
    expect(onErrorFail).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'reel_ctor_fail',
        code: 'unsupported',
      }),
    );

    // 2. MediaRecorder.start() 抛异常走 teardownSession：同样停轨、复原并把 recordCanvas 置 0×0
    const { canvas: startErrCanvas, stopTrack: startErrStopTrack } = makeMockCanvas(true);
    class ThrowOnStartRecorder implements MediaRecorderLike {
      static isTypeSupported = () => true;
      state = 'inactive';
      ondataavailable = null;
      onstop = null;
      onerror = null;
      start() {
        throw new Error('start failed');
      }
      stop() {}
    }

    const onExitStartErr = vi.fn();
    const onErrStartErr = vi.fn();
    const ctrlStartErr = new ReelRecorderController({
      getBridge: () => bridge,
      getCompiled: () => DEMO_COMPILED,
      getTheme: () => 'night',
      onEnterRecording: vi.fn(),
      onExitRecording: onExitStartErr,
      onApplySceneCue: vi.fn(),
      onProgress: vi.fn(),
      onReady: vi.fn(),
      onError: onErrStartErr,
      mediaRecorderCtor: ThrowOnStartRecorder as unknown as MediaRecorderCtorLike,
      createCanvas: () => startErrCanvas,
    });

    ctrlStartErr.start({ requestId: 'reel_start_fail' });
    expect(startErrStopTrack).toHaveBeenCalledTimes(1);
    expect(startErrCanvas.width).toBe(0);
    expect(startErrCanvas.height).toBe(0);
    expect(onExitStartErr).toHaveBeenCalledTimes(1);
    expect(onErrStartErr).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'reel_start_fail', code: 'failed' }),
    );
  });
});
